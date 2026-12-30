/**
 * An untaken `if` as a loop's value (TradingView, v2 to v6, 2316/2316 bars each; probes
 * dev-docs/tv-parity/_probes/vprobe-trades-2026-12/loopif and loopif2, captures b2-out/{27_v2,28_v3,29_v4,30_v5,31_v6}_loopif and
 * b3-out/{17_v2,18_v3}_loopif2): a `for` loop's value is the value of the LAST statement of the LAST iteration. When that
 * statement is an `if` that is not taken, the iteration's value is `na` (`false` for a bool), not the value of an earlier
 * iteration; an `if / else if` chain with no branch taken is `na` too. A declaration in a branch is the branch's value.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
// a deterministic up/down pattern with runs of every length
const pattern = [1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1];
const candles: Candle[] = pattern.map((u, i) => ({ time: T0 + i * 3600000, open: 100, high: 102, low: 98, close: u ? 101 : 99, volume: 1 }));
const up = pattern.map(Boolean);

const body = (v: number) => {
  const elseIf = v >= 4
    ? "        else if x[i + 1]\n            20 + i\n"
    : "        else\n            if x[i + 1]\n                20 + i\n";
  return `f1(x) =>
    for i = 0 to 2
        if x[i]
            i + 1
f2(x, n) =>
    r = false
    for i = 0 to n
        if x[i] == true
            r = true
f3(x) =>
    for i = 0 to 2
        if x[i]
            10 + i
${elseIf}f4(x) =>
    s = 0
    for i = 0 to 2
        s := s + 1
        if x[i]
            100 + i
plot(f1(up), "f1")
plot(f2(up, 2) ? 1 : 0, "f2")
plot(f3(up), "f3")
plot(f4(up), "f4")
`;
};

function plots(v: number): Record<string, Array<number | undefined>> {
  const head = v >= 5 ? `//@version=${v}\nindicator("t", overlay = false)` : `//@version=${v}\nstudy("t", overlay = false)`;
  const s = new Session();
  const c = s.compile(`${head}\nup = close > open\n${body(v)}`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors).toEqual([]);
  const out: Record<string, Array<number | undefined>> = {};
  for (const t of ["f1", "f2", "f3", "f4"]) out[t] = r.series.find((x: any) => x.title === t).data.map((d: any) => d?.value);
  return out;
}

describe("a loop whose last statement is an `if` that is not taken is na", () => {
  for (const v of [2, 3, 4, 5, 6]) {
    it(`v${v}: f1 f2 f3 f4 on every bar from bar 3`, () => {
      const p = plots(v);
      const na = (x: number | undefined) => x === undefined || Number.isNaN(x);
      for (let i = 3; i < up.length; i++) {
        const u2 = up[i - 2], u3 = up[i - 3];
        const at = (t: string) => p[t][i];
        if (u2) expect(at("f1")).toBe(3); else expect(na(at("f1"))).toBe(true);
        expect(at("f2")).toBe(u2 ? 1 : 0);
        if (u2) expect(at("f3")).toBe(12); else if (u3) expect(at("f3")).toBe(22); else expect(na(at("f3"))).toBe(true);
        if (u2) expect(at("f4")).toBe(102); else expect(na(at("f4"))).toBe(true);
      }
    });
  }
});

describe("the same rule for `for ... in`, and break still works inside the valued `if`", () => {
  it("v5 for-in: the last item's untaken `if` is na; a break leaves the loop", () => {
    const src = `//@version=5
indicator("t")
f(x) =>
    a = array.from(1, 2, 3)
    for item in a
        if x and item == 1
            item * 10
g(x) =>
    r = 0.0
    for i = 0 to 5
        if i == 2
            r := x
            break
    r
plot(f(close > open), "f")
plot(g(close), "g")
`;
    const s = new Session();
    expect(s.compile(src).errors).toEqual([]);
    const r: any = s.runHistory(candles);
    expect(r.errors).toEqual([]);
    const f = r.series.find((x: any) => x.title === "f").data.map((d: any) => d?.value);
    // the last item is 3: `item == 1` is untaken in the last iteration
    expect(f.every((x: any) => x === undefined || Number.isNaN(x))).toBe(true);
    const g = r.series.find((x: any) => x.title === "g").data.map((d: any) => d?.value);
    expect(g[5]).toBe(candles[5].close);
  });
});
