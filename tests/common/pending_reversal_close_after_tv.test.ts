/**
 * A strategy.entry stop placed against a position, with strategy.close of that position called AFTER it on the same bar,
 * keeps the size it was placed with (its own plus the position's) however many bars after the close it fills
 * (TradingView, _probes/r2t-2026-12/revstop2 A, v3 to v6, strategy.cash 100,000 on 10,000,000: two longs of ~1.29, then
 * entry("S", stop = close * 0.999) and close("L"); the short opens ~3.86 whether it fills on the next bar beside the close
 * or three bars later, 3.86414 at 77534.38 on 2026-11-03 23:00). The engine kept the reversal only when the close and the
 * stop filled on the same bar. With close("L") called before the entry the stop opens its own size (fx2 revstop B, see
 * pending_reversal_after_close_tv.test.ts).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_REVSTOP2_CANDLES, R2T_REVSTOP2_TV } from "./fixtures/btcusdt_1h_r2t_revstop2";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_REVSTOP2_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("revstop2", overlay=true, initial_capital=10000000, pyramiding=2, default_qty_type=strategy.cash, default_qty_value=100000)
k = time >= timestamp(2026, 11, 1, 0, 0) ? hour : -1
if k >= 0 and k % 8 == 0
    strategy.entry("L", strategy.long)
if k >= 0 and k % 8 == 1
    strategy.entry("L", strategy.long)
if k >= 0 and k % 8 == 3
    strategy.entry("S", strategy.short, stop=close * 0.999)
    strategy.close("L")
if k >= 0 and k % 8 == 6
    strategy.close_all()
plot(strategy.position_size)
`;

describe.each([3, 4, 5, 6])("v%i: a stop placed before the close of the position it reverses", (v) => {
  it("opens the size it was placed with when it fills bars later", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_REVSTOP2_TV["v3+v4+v5+v6"];
    expect(tv.some(t => t[0] === 1793746800000 && t[4] === 3.86414)).toBe(true);
    const got = r.trades.slice(0, tv.length).map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, +t.exitPrice.toFixed(2), +t.qty.toFixed(5)]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q]) => [e, x, ep, xp, q]));
  });
});
