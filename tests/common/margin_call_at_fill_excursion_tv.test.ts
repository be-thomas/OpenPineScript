/**
 * The run-up and drawdown of a piece margin-called at the very price its entry filled at (TradingView, fx2 mcfee
 * probes, v5 and v6: 100%-of-equity reversals every hour, margin 100%, 40 per order).
 *
 * The entry's commission leaves the funds short at the fill, and part of the new position is called at once at the
 * fill price. The call values the position there, so that price is a sample of the piece: drawdown = its share of the
 * entry commission (1 BTC called at 2026-11-11 11:00: drawdown 18.863743, run-up 0), not 0 as for an exit order filled
 * where the entry did (tests/common/trade_excursion_open_fill_tv.test.ts).
 *
 * Every trade closed by 2026-11-14 06:00 matches (later the engine sizes one margin call at a bar's high differently:
 * see the fx2 report).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_MCFEE_CANDLES, FX2_MCFEE_TV } from "./fixtures/btcusdt_1h_fx2_mcfee";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_MCFEE_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const SRC = (v: number) => `//@version=${v}
strategy("mcfee", overlay=true, initial_capital=100000, margin_long=100, margin_short=100, default_qty_type=strategy.percent_of_equity, default_qty_value=100, commission_type=strategy.commission.cash_per_order, commission_value=40)
k = time >= timestamp("UTC", 2026, 11, 1, 0, 0) ? hour : -1
if k >= 0 and k % 2 == 0
    strategy.entry("L", strategy.long)
if k >= 0 and k % 2 == 1
    strategy.entry("S", strategy.short)
plot(strategy.position_size)
`;

describe.each([5, 6])("v%i: margin call at the entry's fill price", (v) => {
  it("matches TradingView's trades, run-up and drawdown included", () => {
    const r: any = runScript(SRC(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = FX2_MCFEE_TV[`v${v}`];
    expect(tv.filter((t) => t[5] === "Margin call" && t[0] === t[1]).length).toBeGreaterThan(0);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(8), t.runup, t.drawdown, t.exitComment ?? t.exitId]);
    expect(got.length).toBe(tv.length);
    const bad = tv.map((t, i) => [t, got[i]]).filter(([a, b]: any) => a[0] !== b[0] || a[1] !== b[1] || Math.abs(a[2] - b[2]) > 1e-9
      || Math.abs(a[3] - b[3]) > 0.011 || Math.abs(a[4] - b[4]) > 0.011 || a[5] !== b[5]);
    expect(bad).toEqual([]);
  });
});
