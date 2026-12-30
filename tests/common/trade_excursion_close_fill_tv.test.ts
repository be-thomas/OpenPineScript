/**
 * Per-trade drawdown of an entry filled at the bar's close with slippage (TradingView, fx2 pooc probes, v4 to v6:
 * process_orders_on_close, slippage 2, 1 per contract).
 *
 * The close is the fill's tick, and the slipped fill is worse than it: a long of 2 bought at the close plus 2 ticks
 * draws down 0.04 + the fee 2 = 2.04 even when the next bar opens at the fill price or better (the engine started
 * measuring at the next open and gave 2.02 or 2). v1 to v3 have no process_orders_on_close.
 *
 * Every trade of each capture matches (434); the fixture keeps three days, each 6-hour cycle starting flat.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_POOC_CANDLES, FX2_POOC_TV } from "./fixtures/btcusdt_1h_fx2_pooc_slip";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_POOC_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const SRC = (v: number) => `//@version=${v}
strategy("pooc slip", overlay=true, initial_capital=1000000, process_orders_on_close=true, slippage=2, commission_type=strategy.commission.cash_per_contract, commission_value=1)
k = hour
if k % 6 == 0
    strategy.entry("L", strategy.long, qty=2)
if k % 6 == 2
    strategy.close_all()
if k % 6 == 3
    strategy.entry("S", strategy.short, qty=2)
if k % 6 == 5
    strategy.close_all()
plot(strategy.position_size)
`;

describe.each([4, 5, 6])("v%i: excursion of an entry filled at the close", (v) => {
  it("matches TradingView's run-up and drawdown on every trade", () => {
    const r: any = runScript(SRC(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = FX2_POOC_TV[`v${v}`];
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.runup, t.drawdown]);
    expect(got.length).toBe(tv.length);
    const bad = tv.map((t, i) => [t, got[i]]).filter(([a, b]: any) => a.slice(0, 4).some((x: number, j: number) => Math.abs(x - b[j]) > 1e-6)
      || Math.abs(a[4] - b[4]) > 0.005 || Math.abs(a[5] - b[5]) > 0.005);
    expect(bad).toEqual([]);
  });
});
