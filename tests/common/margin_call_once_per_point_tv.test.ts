/**
 * One margin call per point of the bar's path (TradingView, _probes/r2t-2026-12/mcfee, v4, v5 and v6: a 100%-of-equity
 * reversal every bar, margin_long = margin_short = 100, a cash_per_order fee of 40, 100,000 of capital).
 *
 * The fee a margin call itself pays leaves the funds short again, and TradingView does not call again at the same price:
 * - a short entered at the open 65742 is called 0.00072 at the high 65747.57, once (2026-11-14 16:00);
 * - a long entered at the open 60440.9 is called 0.00004 there, then 0.00252 at the high 60534.01, the path's next
 *   point, not 0.00256 at the open again (2026-11-24 15:00);
 * - a short entered at the open 59832 and called 0.0004 at the high 59835.38 is not called again at the open (2026-11-25).
 *
 * BINANCE:BTCUSDT 1h from 2026-11-01: every one of the 1960 closed trades of each capture matches; the fixture keeps the
 * 889 that close within the first 600 bars (the same list in all three versions).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_MCFEE_CANDLES, R2T_MCFEE_TV } from "./fixtures/btcusdt_1h_r2t_mcfee";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_MCFEE_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("mcfee", overlay=true, initial_capital=100000, margin_long=100, margin_short=100, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.cash_per_order, commission_value=40)
k = time >= timestamp("UTC", 2026, 11, 1, 0, 0) ? hour : -1
if k >= 0 and k % 2 == 0
    strategy.entry("L", strategy.long)
if k >= 0 and k % 2 == 1
    strategy.entry("S", strategy.short)
plot(strategy.position_size)
`;

describe.each([4, 5, 6])("v%i: a margin call is not repeated at the same point of the path", (v) => {
  it("matches TradingView's trades, margin calls included", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_MCFEE_TV["v4+v5+v6"];
    const got = r.trades.slice(0, tv.length).map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, +t.exitPrice.toFixed(2), +t.qty.toFixed(5), t.exitComment || t.exitId]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
    r.trades.slice(0, tv.length).forEach((t: any, i: number) => expect(Math.abs(t.pnl - tv[i][5])).toBeLessThan(0.0051));
  });
});
