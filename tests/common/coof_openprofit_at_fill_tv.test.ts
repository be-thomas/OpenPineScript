/**
 * calc_on_order_fills: on the re-run after a fill, strategy.openprofit is marked at that tick's price, while
 * `close` is still the bar's close (TradingView, _probes/r2t-2026-12/coofop, v2 to v6, all 165 trades per version):
 * - entry at the open, `close_all(when = openprofit != 0)`: openprofit is 0 on the re-run, the close comes from
 *   the bar's last run and fills at the next open;
 * - the same for a short with `openprofit < 0` / `> 0`;
 * - `close_all(when = close != open)` on the fill bar: closes on the re-run, at the entry price.
 * The engine marked openprofit at the bar's close and closed every trade at its entry price.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_COOFOP_CANDLES, R2T_COOFOP_TV } from "./fixtures/btcusdt_1h_r2t_coofop";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_COOFOP_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const whenSrc = (v: number) => {
  const L = v <= 3 ? "true" : "strategy.long", S = v <= 3 ? "false" : "strategy.short";
  return `//@version=${v}
strategy("coofop", overlay=true, initial_capital=1000000, calc_on_order_fills=true, calc_on_every_tick=true)
k = time >= timestamp(2026, 11, 1, 0, 0) ? hour : -1
op = strategy.openprofit
strategy.entry("L", ${L}, qty=1, when = k == 2)
strategy.close_all(when = (k == 3 or k == 4) and op != 0)
strategy.entry("S", ${S}, qty=1, when = k == 8)
strategy.close("S", when = (k == 9 or k == 10) and op < 0)
strategy.close("S", when = (k == 9 or k == 10) and op > 0)
strategy.entry("M", ${L}, qty=1, when = k == 14)
strategy.close_all(when = k == 15 and close != open)
strategy.close_all(when = k == 18)
plot(op)
`;
};
const v6Src = `//@version=6
strategy("coofop", overlay=true, initial_capital=1000000, calc_on_order_fills=true, calc_on_every_tick=true)
k = time >= timestamp(2026, 11, 1, 0, 0) ? hour : -1
op = strategy.openprofit
if k == 2
    strategy.entry("L", strategy.long, qty=1)
if (k == 3 or k == 4) and op != 0
    strategy.close_all()
if k == 8
    strategy.entry("S", strategy.short, qty=1)
if (k == 9 or k == 10) and op < 0
    strategy.close("S")
if (k == 9 or k == 10) and op > 0
    strategy.close("S")
if k == 14
    strategy.entry("M", strategy.long, qty=1)
if k == 15 and close != open
    strategy.close_all()
if k == 18
    strategy.close_all()
plot(op)
`;

describe.each([2, 3, 4, 5, 6])("v%i: calc_on_order_fills re-run sees openprofit at the fill", (v) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(v === 6 ? v6Src : whenSrc(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_COOFOP_TV["v2+v3+v4+v5+v6"];
    expect(tv.length).toBeGreaterThan(10);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
  });
});
