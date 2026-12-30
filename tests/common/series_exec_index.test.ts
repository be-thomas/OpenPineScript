/**
 * Series.getExec (a block-local's `x[n]`: n runs of its block back) reads through an index of the written slots,
 * not by walking back over the bars the block skipped. Checked against that walk on random run patterns,
 * with live-bar rollback, and timed on a long sparse history.
 */
import { describe, it, expect } from "vitest";
import { Series } from "../../runtime/v1/Series";

function fakeCtx() {
  return { currentBarIndex: 0, main: null, isForming: false, keepsHistory: () => true } as any;
}

/** The written values in order, and the n-th execution back as the walk finds it. */
function reference(writes: Array<[number, number]>, bar: number, offset: number, writtenNow: boolean): number {
  const upto = writes.filter(([b]) => b <= bar).map(([, v]) => v);
  const at = upto.length - 1 - (writtenNow ? offset : offset - 1);
  return at >= 0 && at < upto.length ? upto[at] : NaN;
}

/** na either way: null before the first write, NaN after. */
const norm = (v: any) => (v === null ? NaN : v);

describe("Series.getExec through the index of written slots", () => {
  it("matches the walk back over the holes on random patterns", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let trial = 0; trial < 200; trial++) {
      const ctx = fakeCtx();
      const s = new Series<number>(ctx, "x");
      const writes: Array<[number, number]> = [];
      const p = 0.1 + rnd() * 0.9;
      for (let bar = 0; bar < 80; bar++) {
        ctx.currentBarIndex = bar;
        // Read before and after this bar's write, as `y = nz(y[1]) + 1` and `q := y[1]` do.
        for (const off of [1, 2, 5]) expect(norm(s.getExec(off))).toEqual(reference(writes, bar, off, false));
        if (rnd() < p) {
          const v = bar * 10 + trial;
          s.update(v);
          writes.push([bar, v]);
          for (const off of [0, 1, 2, 5]) {
            const want = off === 0 ? v : reference(writes, bar, off, true);
            expect(norm(s.getExec(off))).toEqual(want);
          }
        }
      }
    }
  });

  it("a rolled-back live bar forgets its write", () => {
    const ctx = fakeCtx();
    const s = new Series<number>(ctx, "x");
    for (const bar of [0, 3, 6]) { ctx.currentBarIndex = bar; s.update(bar); }
    ctx.currentBarIndex = 9;
    const snap = s.snapshotMeta();
    s.update(9);
    expect(s.getExec(1)).toBe(6);
    s.restoreTo(snap);
    expect(s.getExec(1)).toBe(6);
    expect(s.getExec(2)).toBe(3);
    s.update(90);
    expect(s.getExec(0)).toBe(90);
    expect(s.getExec(1)).toBe(6);
  });

  it("reads in constant time on a long sparse history", () => {
    const ctx = fakeCtx();
    const s = new Series<number>(ctx, "x");
    ctx.currentBarIndex = 0; s.update(0);
    for (let bar = 2; bar < 200000; bar++) { ctx.currentBarIndex = bar; if (bar % 50000 === 0) s.update(bar); }
    ctx.currentBarIndex = 199999;
    const t0 = performance.now();
    let sum = 0;
    for (let i = 0; i < 20000; i++) sum += s.getExec(2) as number;
    expect(sum).toBe(100000 * 20000);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it("keeps the index right when a requested context drops its oldest bars", () => {
    const ctx = { ...fakeCtx(), main: {} };
    const s = new Series<number>(ctx, "x");
    const writes: number[] = [];
    for (let bar = 0; bar < 25000; bar++) {
      ctx.currentBarIndex = bar;
      if (bar % 3 === 0) { s.update(bar); writes.push(bar); }
    }
    ctx.currentBarIndex = 25000;
    for (const off of [1, 2, 100, 3000]) expect(s.getExec(off)).toBe(writes[writes.length - off]);
  });
});
