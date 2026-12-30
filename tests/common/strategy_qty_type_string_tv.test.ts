/**
 * default_qty_type given as the constant's value typed as a string ("percent_of_equity") is that type (TradingView,
 * _probes/r2t-2026-12/qtystr, v2 to v6: 50% of 100,000 with a 0.1% commission typed as "percent" buys 1.06659 at
 * 46831.35, the same as strategy.percent_of_equity; the engine bought 50 contracts).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_QTYSTR_CANDLES, R2T_QTYSTR_TV } from "./fixtures/btcusdt_1h_r2t_qtystr";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_QTYSTR_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("qtystr", overlay=true, initial_capital=100000, default_qty_type="percent_of_equity", default_qty_value=50, commission_type="percent", commission_value=0.1)
k = time >= 1796688000000 ? hour : -1
if k == 2
    strategy.entry("L", strategy.long)
if k == 6
    strategy.close("L")
if k == 10
    strategy.entry("S", strategy.short)
if k == 14
    strategy.close("S")
plot(strategy.position_size)
`;

describe.each([2, 3, 4, 5, 6])("v%i: default_qty_type as a string", (v) => {
  it("sizes as the constant does", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_QTYSTR_TV["v2+v3+v4+v5+v6"];
    expect(tv.length).toBeGreaterThan(10);
    const got = r.trades.slice(0, tv.length).map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(5), Math.round(t.pnl * 100) / 100]);
    expect(got).toEqual(tv.map(([e, x, , , q, p]) => [e, x, q, Math.round(p * 100) / 100]));
  });
});
