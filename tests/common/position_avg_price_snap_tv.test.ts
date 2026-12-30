/**
 * strategy.position_avg_price carries the fill price as round(p / mintick) * mintick, float noise and all, times the
 * size over the size: 85865.43 plots as 85865.43000000001.
 *
 * TradingView probes _probes/r4s2-2026-12/snap a2 (v1 to v5) and _probes/r4e7-2026-12 a2 (v6), BINANCE:BTCUSDT 1h:
 * a market long of 0.00123 when bar_index % 6 == 0 and a market short when it is 3, so every fill reverses. Every
 * bar's average is compared exactly (the engine plotted the clean price, 1 ulp off on 209 of 2019 bars at v6).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S2_SNAP_CANDLES, R4S2_SNAP_TV } from "./fixtures/btcusdt_1h_r4s2_snap";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4S2_SNAP_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number): string {
  const head = `${v === 1 ? "" : `//@version=${v}\n`}strategy("a2 v${v}", overlay=true, initial_capital=1000000, default_qty_type=strategy.fixed, default_qty_value=0.00123)\n`;
  const bi = v <= 3 ? "n" : "bar_index";
  const body = v === 1
    ? `strategy.entry("L", strategy.long, when = n % 6 == 0)\nstrategy.entry("S", strategy.short, when = n % 6 == 3)\n`
    : `if ${bi} % 6 == 0\n    strategy.entry("L", strategy.long)\nif ${bi} % 6 == 3\n    strategy.entry("S", strategy.short)\n`;
  return head + body + `plot(strategy.position_avg_price, title="avg")\n`;
}

describe("position_avg_price keeps the float noise of round(p / mintick) * mintick (TradingView)", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
    const r: any = runScript(source(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const series: any[] = Array.isArray(r.series) ? r.series : Object.values(r.series);
    const avg = series.find((s) => (s.title ?? s.name) === "avg").data.map((d: any) => d?.value ?? d);
    // From the first fill on (the capture held a position from before the fixture's first bar).
    const off = R4S2_SNAP_TV.map((x, i) => [i, x, avg[i]]).filter(([i, x, a]) => (i as number) >= 1 && !Object.is(x, a));
    expect(off.slice(0, 5)).toEqual([]);
  });
});
