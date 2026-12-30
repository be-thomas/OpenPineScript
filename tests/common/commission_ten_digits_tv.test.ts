/**
 * Each fill's commission is rounded to 10 significant digits, in every version.
 *
 * TradingView probe _probes/r4e7-2026-12/c2 (v1 to v6, BINANCE:BTCUSDT 1h, initial capital 1,000,000, commission 0.055%):
 * from 2026-12-10, a long of 0.00123, 0.0123, 0.123, 1.23, 12.3, 9.87, 0.00087 or 3.7 BTC (by floor(bar_index / 4) % 8)
 * opens every fourth bar and closes two bars later. strategy.netprofit and strategy.equity are bit for bit the same in
 * all six versions; with fees rounded to 10 significant digits the engine is within 1e-9 of them on every bar (fees
 * rounded to 8 decimals were 1e-7 off from the 12th trade on). The rounding at an exact half and the order the fees
 * add up in are not settled, so the values are compared to 1e-9, not exactly.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E7_C2_CANDLES, R4E7_C2_TV } from "./fixtures/btcusdt_1h_r4e7_c2";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E7_C2_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number): string {
  const head = v === 1 ? "" : `//@version=${v}\n`;
  const bi = v <= 3 ? "n" : "bar_index";
  const floor = v >= 5 ? "math.floor" : "floor";
  return head + `strategy("c2 v${v}", initial_capital=1000000, commission_type=strategy.commission.percent, commission_value=0.055)
on = time >= timestamp(2026, 12, 10, 0, 0)
k = ${floor}(${bi} / 4) % 8
qq = k == 0 ? 0.00123 : k == 1 ? 0.0123 : k == 2 ? 0.123 : k == 3 ? 1.23 : k == 4 ? 12.3 : k == 5 ? 9.87 : k == 6 ? 0.00087 : 3.7
${v >= 6 ? `if on and ${bi} % 4 == 0
    strategy.entry("L", strategy.long, qty=qq)
if on and ${bi} % 4 == 2
    strategy.close("L")` : `strategy.entry("L", strategy.long, qty=qq, when=on and ${bi} % 4 == 0)
strategy.close("L", when=on and ${bi} % 4 == 2)`}
plot(strategy.netprofit, title="np")
plot(strategy.equity, title="eq")
`;
}

describe("commission is rounded to 10 significant digits per fill (TradingView)", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i: netprofit and equity within 1e-9 on every bar", (v) => {
    const r: any = runScript(source(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const series: any[] = Array.isArray(r.series) ? r.series : Object.values(r.series);
    const col = (t: string) => series.find((s) => (s.title ?? s.name) === t).data.map((d: any) => d?.value ?? d);
    const np = col("np"), eq = col("eq");
    const off: string[] = [];
    R4E7_C2_TV.forEach(([tnp, teq], i) => {
      if (Math.abs(np[i] - tnp) > 1e-9 * Math.max(1, Math.abs(tnp))) off.push(`np bar ${i}: ${np[i]} vs ${tnp}`);
      if (Math.abs(eq[i] - teq) > 1e-9 * Math.abs(teq)) off.push(`eq bar ${i}: ${eq[i]} vs ${teq}`);
    });
    expect(off.slice(0, 5)).toEqual([]);
    expect(np[np.length - 1]).not.toBe(0);
  });
});
