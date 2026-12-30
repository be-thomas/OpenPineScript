/**
 * A global built from the script's state, read by a request.security that runs the script in the requested
 * context, is the value its own statement computed in that run, not its definition recomputed at the call.
 *
 *     var int last = -100000
 *     ok = (bar_index - last) >= 3
 *     det = close > open and ok
 *     if det
 *         last := bar_index
 *     plot(request.security(syminfo.tickerid, "60", det ? 1 : 0), "ctx60")
 *
 * TradingView probe r4e4-2026-12 varctx (BINANCE:BTCUSDT 1h, v5 and v6): ctx60 equals the chart's own
 * `det ? 1 : 0` on all 1,373 bars (333 of them 1). The engine inlined `det` and `ok` into the requested
 * expression, so they were recomputed after `last := bar_index` had run: always 0.
 * v4 refuses the script ("Cannot use a mutable variable as an argument of the security function"; probe varctx
 * v4 failed to load, as the engine), and v2/v3 refuse the `:=` form (probe varctx2); v1 has neither.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000;
const t0 = Date.UTC(2025, 0, 1);
const up = [1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1, 1];
const bars = (step: number, pattern: number[]) => pattern.map((u, i) => ({ time: t0 + i * step, open: 1, high: 3, low: 0, close: u ? 2 : 0.5, volume: 1 }));

function run(v: number, call: string, at: "after" | "before", chart = bars(H, up), data: Array<[string, any[]]> = []) {
  const req = `plot(${call}(syminfo.tickerid, "60", det ? 1 : 0), "ctx")`;
  const src = `//@version=${v}
indicator("t")
var int last = -100000
ok = (bar_index - last) >= 3
det = close > open and ok
${at === "before" ? req + "\n" : ""}if det
    last := bar_index
${at === "after" ? req + "\n" : ""}plot(det ? 1 : 0, "own")
`;
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" });
  for (const [tf, c] of data) s.provideData("BINANCE:BTCUSDT", tf, c);
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(chart);
  expect(r.errors).toEqual([]);
  const col = (t: string) => r.series.find((x: any) => x.title === t).data.map((p: any) => p?.value ?? null);
  return { ctx: col("ctx"), own: col("own") };
}

describe("request.security reads a state-built global as its own statement left it (probe varctx)", () => {
  for (const v of [5, 6]) {
    it(`v${v}: same-timeframe request equals the chart's own value, the request after the update`, () => {
      const { ctx, own } = run(v, "request.security", "after");
      expect(own.filter((x: number) => x === 1).length).toBeGreaterThan(3);
      expect(ctx).toEqual(own);
    });
    it(`v${v}: and with the request before the update`, () => {
      const { ctx, own } = run(v, "request.security", "before");
      expect(ctx).toEqual(own);
    });
  }

  it("v4, v3, v2 refuse a mutable variable in security(), as TradingView", () => {
    const v4 = new Session().compile(`//@version=4
study("t")
var int last = -100000
ok = (bar_index - last) >= 3
det = close > open and ok
if det
    last := bar_index
plot(security(syminfo.tickerid, "60", det ? 1 : 0))
`);
    expect(v4.errors.map((e: any) => e.message).join()).toMatch(/mutable variable/);
    for (const v of [2, 3]) {
      const c = new Session().compile(`//@version=${v}
study("t")
last = -100000
last := nz(last[1], -100000)
ok = (n - last) >= 3
det = close > open and ok
last := det ? n : last
plot(security(tickerid, "60", det ? 1 : 0))
`);
      expect(c.errors.map((e: any) => e.message).join()).toMatch(/mutable variable/);
    }
  });
});
