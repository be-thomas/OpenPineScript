/**
 * A series of a requested context (request.security) keeps the newest 10,001+ bars, the chart's keeps all.
 * The script runs in the requested context on every requested bar (a lower timeframe has several times the
 * chart's), so the history of every series of every such context is what ran long scripts out of memory.
 */
import { describe, it, expect } from "vitest";
import { Series } from "../../../runtime/v1/Series";

const fakeCtx = (main: object | null) => ({ currentBarIndex: 0, main, isForming: false, keepsHistory: () => true }) as any;

function fill(ctx: any, n: number) {
  const s = new Series<number>(ctx, "x");
  for (let i = 0; i < n; i++) { ctx.currentBarIndex = i; s.update(i); }
  return s;
}

describe("Series history in a requested context", () => {
  it("is bounded: the newest bars read back, older ones are na", () => {
    const ctx = fakeCtx({});
    const s = fill(ctx, 60_000);
    expect(s.get(0)).toBe(59_999);
    expect(s.get(10_000)).toBe(59_999 - 10_000);
    expect(Number.isNaN(s.get(30_000) as number)).toBe(true);
    expect((s as any).buffer.length).toBeLessThanOrEqual(20_003);
  });

  it("is whole on the chart's own context", () => {
    const ctx = fakeCtx(null);
    const s = fill(ctx, 40_000);
    expect(s.get(30_000)).toBe(9_999);
    expect((s as any).buffer.length).toBe(40_000);
  });

  it("a forming bar's rollback point is not moved by a trim", () => {
    const ctx = fakeCtx({});
    const s = fill(ctx, 20_002);
    ctx.isForming = true;
    const snap = s.snapshotMeta();
    ctx.currentBarIndex = 20_002; s.update(-1);
    expect((s as any).buffer.length).toBe(20_003);
    s.restoreTo(snap);
    ctx.currentBarIndex = 20_001;
    expect(s.get(0)).toBe(20_001);
    expect(s.get(20_001)).toBe(0);
  });
});
