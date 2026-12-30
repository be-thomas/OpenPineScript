/**
 * process_orders_on_close: a strategy.exit whose stop or limit the close has already passed fills at that close
 * even when the exit also has a trailing stop (TradingView, _probes/r2t-2026-12/pooctrail, v4, v5, v6, all 220
 * trades per version matched; v3 has no process_orders_on_close):
 * - long, limit below the close + trail_points: closed at the placing bar's close;
 * - long, stop above the close + trail_points: closed at the placing bar's close;
 * - long, trail_price only, activated at the close: left to the bar walk, filled on the next bar;
 * - short entry and limit above the close + trail placed together: a zero-length trade at the entry's close.
 * The engine skipped exits with a trail in the close-of-bar pass and filled them at the next open.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_POOCTRAIL_CANDLES, R2T_POOCTRAIL_TV } from "./fixtures/btcusdt_1h_r2t_pooctrail";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_POOCTRAIL_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("pooctrail", overlay=true, initial_capital=1000000, process_orders_on_close=true)
k = time >= timestamp(2026, 11, 1, 0, 0) ? hour : -1
if k == 2
    strategy.entry("A", strategy.long, qty=1)
if k == 3
    strategy.exit("XA", "A", limit=close * 0.99, trail_points=100, trail_offset=100)
if k == 6
    strategy.close_all()
if k == 8
    strategy.entry("B", strategy.long, qty=1)
if k == 9
    strategy.exit("XB", "B", stop=close * 1.01, trail_points=100, trail_offset=100)
if k == 12
    strategy.close_all()
if k == 13
    strategy.entry("C", strategy.long, qty=1)
if k == 14
    strategy.exit("XC", "C", trail_price=close * 0.98, trail_offset=100)
if k == 17
    strategy.close_all()
if k == 18
    strategy.entry("D", strategy.short, qty=1)
    strategy.exit("XD", "D", limit=close * 1.01, trail_points=50, trail_offset=50)
if k == 21
    strategy.close_all()
plot(strategy.position_size)
`;

describe.each([4, 5, 6])("v%i: process_orders_on_close, exit with a trail beyond the close", (v) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_POOCTRAIL_TV["v4+v5+v6"];
    expect(tv.length).toBeGreaterThan(10);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
  });
});
