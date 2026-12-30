/**
 * A strategy.close placed on the fill a margin call then follows closes the size it was placed for, and what the
 * position no longer holds opens a trade the other way, named after the close.
 *
 * TradingView probe _probes/r4s3-2026-12/b12 R2, v4 to v6 (the same trades in each), BINANCE:BTCUSDT 1h:
 * calc_on_order_fills and calc_on_every_tick, 100% of equity at 100% margin. On 2026-12-01 03:00 the short "S" is closed
 * on its own fill, re-entered at 60207.9, margin-called 0.09204 at 60628.04, then "Close entry(s) order S" sells 1.56887
 * and buys 0.09204 as a long "Close entry(s) order S", closed by close_all at 07:00. The engine placed the close in the
 * re-run the margin call triggered and sized it at what was left, so the long never opened. 793da8b2 (v6) hits it.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_MCCLOSE_CANDLES, R4S3_MCCLOSE_TV } from "./fixtures/btcusdt_1h_r4s3_mcclose";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_MCCLOSE_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const source = (v: number) => `//@version=${v}
strategy("R2 v${v}", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, margin_long=100, margin_short=100, calc_on_order_fills=true, calc_on_every_tick=true)
on = time >= 1796083200000
if on and (hour == 2 or hour == 3) and strategy.position_size == 0
    strategy.entry("S", strategy.short)
if strategy.position_size < 0
    strategy.close("S")
if on and hour == 6
    strategy.close_all()
`;

describe("a close placed before a margin call keeps its placed size (TradingView)", () => {
  it.each([4, 5, 6])("v%i", (v) => {
    const r: any = runScript(source(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4S3_MCCLOSE_TV[`R2_v${v}`]);
  });
});
