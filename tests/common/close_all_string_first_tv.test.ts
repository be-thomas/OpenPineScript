/**
 * `strategy.close_all("EOD")`: a string as the only argument.
 *
 * TradingView, BINANCE:BTCUSDT 1h (_probes/r3rev2-2026-12/closeall, entry at 02:00, close_all("EOD") at 05:00):
 * - v2, v3 and v4 refuse it at compile time (`when` is first there and takes a bool), with the texts below;
 * - v5 compiles it and closes at the next bar's open with the exit signal "EOD" (728 trades, every one "EOD"), as v6.
 * The engine bound the string to v5's `when` and never closed, and ran v2-v4 the same way with no error.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const src = (v: number) => `//@version=${v}
strategy("t", overlay=true)
if hour == 2
    strategy.entry("L", strategy.long)
if hour == 5
    strategy.close_all("EOD")
`;
// TradingView's BINANCE:BTCUSDT 1h bars, 2026-11-03 00:00 to 07:00.
const CANDLES: [number, number, number, number, number][] = [[1793664000000, 76816.01, 77253.58, 76663.9, 77128.01],
  [1793667600000, 77128.0, 77314.01, 77052.0, 77114.01], [1793671200000, 77114.0, 77122.01, 76682.02, 76705.58],
  [1793674800000, 76705.58, 76981.18, 76541.6, 76937.05], [1793678400000, 76937.06, 77156.01, 76764.97, 76944.26],
  [1793682000000, 76944.27, 76961.99, 76584.68, 76656.71], [1793685600000, 76656.72, 76840.01, 76388.88, 76579.76],
  [1793689200000, 76579.76, 76979.37, 76502.63, 76829.55]];
const session = () => {
  const s: any = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
  return s;
};

describe.each([
  [2, "Cannot call `strategy.close_all` with arguments (literal__string); available overloads: strategy.close_all(series__bool) => void"],
  [3, "Cannot call `strategy.close_all` with arguments (literal string); available overloads: strategy.close_all(series[bool]) => void"],
  [4, "Cannot call 'strategy.close_all' with 'when'=literal string. The argument should be of type: series[bool]"],
])("v%i", (v, text) => {
  it("is a compile error", () => {
    const errs = session().compile(src(v)).errors.map((e: any) => e.message);
    expect(errs.join("\n")).toContain(text);
  });
});

describe.each([5, 6])("v%i", (v) => {
  it('closes at the next open with the exit signal "EOD"', () => {
    const s = session();
    expect(s.compile(src(v)).errors).toEqual([]);
    s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
    const t = s.render().trades.map((x: any) => [new Date(x.entryTime).getUTCHours(), x.entryPrice, new Date(x.exitTime).getUTCHours(), x.exitPrice, x.exitComment]);
    // TradingView's trade of 2026-11-03, the same at v5 and v6.
    expect(t).toEqual([[3, 76705.58, 6, 76656.72, "EOD"]]);
  });
});
