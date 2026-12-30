/**
 * A margin call is one of the day's filled orders for `strategy.risk.max_intraday_filled_orders`.
 *
 * TradingView probe _probes/r4s3-2026-12/b7 M2, v4 to v6 (the same trades in each), BINANCE:BTCUSDT 1h: 100% of equity
 * at 100% margin, a limit of 4 a day; a short at 02:00 is margin-called on its first bar, close_all at 06:00, then a
 * long at 10:00 is the day's 4th fill and is closed at once as "Close Position (Max number of filled orders in one
 * day)". The engine did not count the margin call and kept the long to 14:00. 0c5dff02 (v6) hits it.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_MCFILLED_CANDLES, R4S3_MCFILLED_TV } from "./fixtures/btcusdt_1h_r4s3_mcfilled";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_MCFILLED_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const source = (v: number) => `//@version=${v}
strategy("M2 v${v}", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, margin_long=100, margin_short=100)
strategy.risk.max_intraday_filled_orders(4)
on = time >= 1796083200000
if on and hour == 2 and strategy.position_size == 0
    strategy.entry("S", strategy.short)
if on and hour == 6
    strategy.close_all()
if on and hour == 10 and strategy.position_size == 0
    strategy.entry("L", strategy.long)
if on and hour == 14
    strategy.close_all()
`;

describe("a margin call counts toward max_intraday_filled_orders (TradingView)", () => {
  it.each([4, 5, 6])("v%i", (v) => {
    const r: any = runScript(source(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4S3_MCFILLED_TV[`M2_v${v}`]);
  });
});
