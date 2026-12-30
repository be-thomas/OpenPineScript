/**
 * ta.mfi and ta.correlation sum their windows with `windowSum` (an exact running sum that answers with Neumaier's
 * bits, see runtime/v1/windowSum.ts) instead of a fresh compensated sum per bar. The results must not move by a bit:
 * the fresh sum is what matches TradingView (correlation_tv, mfi probes). Here the two are compared on every bar, at
 * lengths up to 5000, on data built to stress the last bits (cancellation, mixed signs, mixed magnitudes, zeros, na
 * and infinities), and through the built-ins over 12,000 bars at length 5000.
 */
import { describe, it, expect } from "vitest";
import { compensatedSum, windowSum, newWindowAcc, windowAccDrop } from "../../runtime/v1/windowSum";
import { Session } from "../../runtime/v1/session";

/** A small deterministic generator (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Slides a window of `length` over `values` as the built-ins do (dropping from the front past 5000), comparing bits. */
function compare(values: number[], length: number): number {
  const buf: number[] = [];
  const acc = newWindowAcc();
  let checked = 0;
  for (const v of values) {
    buf.push(v);
    if (buf.length > 5000) {
      const keep = length + 500;
      if (buf.length > keep) { windowAccDrop(acc, buf.length - keep); buf.splice(0, buf.length - keep); }
    }
    if (buf.length < length) continue;
    const start = buf.length - length;
    const want = compensatedSum(buf, start, (x) => x);
    const got = windowSum(buf, start, acc);
    if (!Object.is(got, want)) throw new Error(`length ${length}, bar ${checked}: ${got} != ${want}`);
    checked++;
  }
  return checked;
}

describe("windowSum gives compensatedSum's bits", () => {
  const R = rng(12345);
  const gen: Record<string, (i: number) => number> = {
    prices: (i) => 60000 + 5000 * Math.sin(i / 50) + R() * 300,
    flows: (i) => (R() < 0.5 ? 0 : (60000 + R() * 100) * R() * 1000),
    mixed: () => (R() - 0.5) * Math.pow(10, Math.floor(R() * 30) - 15),
    cancelling: (i) => (i % 2 ? 1e16 : -1e16) + R(),
    tiny: () => R() * 1e-300,
    zeros: (i) => (i % 97 < 60 ? 0 : i % 2 ? -0 : R()),
    squares: () => { const x = 0.3 + R() * 1e-6; return x * x; },
  };
  for (const [name, f] of Object.entries(gen)) {
    it(name, () => {
      const values = Array.from({ length: 7000 }, (_, i) => f(i));
      for (const length of [1, 2, 3, 10, 50, 333, 4999, 5000]) expect(compare(values, length)).toBeGreaterThan(0);
    });
  }

  it("na and infinite values in the window, and a length that changes", () => {
    const values = Array.from({ length: 3000 }, (_, i) => (i % 211 === 5 ? Infinity : i % 307 === 9 ? -Infinity : i % 101 === 3 ? NaN : 100 + R()));
    for (const length of [5, 100, 1000]) compare(values, length);
    // A varying length re-reads the window when it cannot slide.
    const buf: number[] = [];
    const acc = newWindowAcc();
    for (let i = 0; i < 2000; i++) {
      buf.push(100 + R() * 10);
      const length = 1 + ((i * 7) % 300);
      if (buf.length < length) continue;
      const start = buf.length - length;
      expect(Object.is(windowSum(buf, start, acc), compensatedSum(buf, start, (x) => x))).toBe(true);
    }
  });
});

describe("ta.mfi and ta.correlation at length 5000 match the fresh sums bit for bit", () => {
  const R = rng(777);
  let p = 60000;
  const bars = Array.from({ length: 12000 }, (_, i) => {
    const o = p;
    p = Math.max(1000, p + (R() - 0.5) * 400);
    const c = Math.round(p * 100) / 100;
    return { time: Date.UTC(2025, 0, 1) + i * 3600e3, open: o, high: Math.max(o, c) + R() * 50, low: Math.min(o, c) - R() * 50, close: c, volume: Math.round(R() * 1e5) / 100 };
  });

  it("v5 and v6", () => {
    for (const v of [5, 6]) {
      const s = new Session();
      const src = `//@version=${v}\nindicator("t")\nplot(ta.mfi(hlc3, 5000))\nplot(ta.correlation(close, volume, 5000))\nplot(ta.correlation(close, bar_index % 7 == 0 ? na : volume, 4000))\n`;
      expect(s.compile(src).errors).toEqual([]);
      const r: any = s.runHistory(bars);
      expect(r.errors).toEqual([]);
      const col = (k: number) => r.series[k].data.map((d: any) => d?.value ?? NaN);

      // The same built-ins with every window summed afresh (the implementation before windowSum).
      const pos: number[] = [], neg: number[] = [], mfi: number[] = [];
      let prev = NaN;
      bars.forEach((b, i) => {
        const src = (b.high + b.low + b.close) / 3, mf = src * b.volume;
        let up = 0, dn = 0;
        if (Number.isNaN(prev)) { /* first value: see the engine's rule */ } else if (src - prev > 1e-10) up = mf; else if (src - prev < -1e-10) dn = mf;
        prev = src;
        pos.push(up); neg.push(dn);
        if (i + 1 < 5000) { mfi.push(NaN); return; }
        const ps = compensatedSum(pos, pos.length - 5000, (x) => x), ns = compensatedSum(neg, neg.length - 5000, (x) => x);
        mfi.push(ns === 0 ? 100 : 100 - 100 / (1 + ps / ns));
      });
      const corr = (len: number, na: (i: number) => boolean) => {
        const bx: number[] = [], by: number[] = [], bxy: number[] = [], bxx: number[] = [], byy: number[] = [];
        return bars.map((b, i) => {
          const x = b.close, y = na(i) ? NaN : b.volume;
          for (const [arr, val] of [[bx, x], [by, y], [bxy, x * y], [bxx, x * x], [byy, y * y]] as [number[], number][]) if (!Number.isNaN(val)) arr.push(val);
          const mean = (a: number[]) => (a.length < len ? NaN : compensatedSum(a, a.length - len, (q) => q) / len);
          const mx = mean(bx), my = mean(by), cov = mean(bxy) - mx * my, vx = mean(bxx) - mx * mx, vy = mean(byy) - my * my;
          if (Number.isNaN(cov) || Number.isNaN(vx) || Number.isNaN(vy)) return NaN;
          if (Math.abs(cov) <= 1e-10) return 0;
          const rr = cov / Math.sqrt(vx * vy);
          return Number.isFinite(rr) ? rr : NaN;
        });
      };
      // mfi's first value has its own rule; compare from the second full window on.
      const m = col(0);
      for (let i = 5001; i < bars.length; i++) expect(Object.is(m[i], mfi[i]) || (Number.isNaN(m[i]) && Number.isNaN(mfi[i]))).toBe(true);
      const c1 = corr(5000, () => false), c2 = corr(4000, (i) => i % 7 === 0);
      const e1 = col(1), e2 = col(2);
      for (let i = 0; i < bars.length; i++) {
        expect(Object.is(e1[i], c1[i]) || (Number.isNaN(e1[i]) && Number.isNaN(c1[i]))).toBe(true);
        expect(Object.is(e2[i], c2[i]) || (Number.isNaN(e2[i]) && Number.isNaN(c2[i]))).toBe(true);
      }
    }
  }, 120_000);
});
