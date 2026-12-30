/**
 * strategy.cancel_all() and strategy.cancel(id) take the market orders queued on the bar (TradingView,
 * _probes/r2t-2026-12/cancelmkt, v3 to v6, every trade of 110 matched):
 * - close("L") then cancel_all(): the close is cancelled, the long stays open until close_all() three bars later;
 * - entry("A") then cancel_all(): A never opens;
 * - entry("B") then cancel("B"): B never opens;
 * - close("C") then cancel("C"): the close is NOT cancelled, C closes on the next bar.
 * The engine cancelled only stop/limit entries and exits.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_CANCELMKT_CANDLES, R2T_CANCELMKT_TV } from "./fixtures/btcusdt_1h_r2t_cancelmkt";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_CANCELMKT_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("cancelmkt", overlay=true, initial_capital=1000000)
k = time >= timestamp(2026, 11, 1, 0, 0) ? hour : -1
if k == 0
    strategy.entry("L", strategy.long, qty=1)
if k == 2
    strategy.close("L")
    strategy.cancel_all()
if k == 5
    strategy.close_all()
if k == 7
    strategy.entry("A", strategy.long, qty=1)
    strategy.cancel_all()
if k == 9
    strategy.entry("B", strategy.long, qty=1)
    strategy.cancel("B")
if k == 11
    strategy.close_all()
if k == 13
    strategy.entry("C", strategy.long, qty=1)
if k == 15
    strategy.close("C")
    strategy.cancel("C")
if k == 18
    strategy.close_all()
if k == 21
    strategy.close_all()
plot(strategy.position_size)
`;

describe.each([3, 4, 5, 6])("v%i: cancelling queued market orders", (v) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_CANCELMKT_TV["v3+v4+v5+v6"];
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
  });
});
