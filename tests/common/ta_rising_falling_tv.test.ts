/**
 * ta.rising / ta.falling count consecutive rises and falls, each bar against the bar before (TradingView,
 * _probes/r2t-2026-12/rising, v2 to v6, BINANCE:BTCUSDT 1h: 8052 values per version, all matched):
 * - a rise adds to the rise count and clears the fall count, a fall the other way round, an unchanged value clears both;
 * - a bar where the value or the one before it is na changes neither count: `rising(x, 3)` stays true through a run of na
 *   that follows three rises, and the falls on each side of an na gap do not add up across it.
 * A window of `length` bars compared pairwise passed wherever na sat in it, so `rising(cci(close, 200), 12)` was true at
 * cci's first value.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_RISING_CANDLES, R2T_RISING_TV } from "./fixtures/btcusdt_1h_r2t_rising";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, type: "crypto", currency: "USDT" };
const candles: Candle[] = R2T_RISING_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const SKIP = 10; // the counts start from nothing on the first bar here; TradingView's had history before it

const src = (v: number) => {
  const ta = v >= 5 ? "ta." : "";
  const bi = v <= 3 ? "n" : "bar_index";
  return `//@version=${v}
${v >= 5 ? "indicator" : "study"}("rising")
i = ${bi} + 160
x = i % 20 < 5 ? na : close
y = i % 9 < 2 ? na : (i % 4 == 0 ? close * 1.01 : close)
plot(${ta}rising(close, 3) ? 1 : 0, "r1")
plot(${ta}falling(close, 3) ? 1 : 0, "f1")
plot(${ta}rising(x, 3) ? 1 : 0, "r2")
plot(${ta}falling(x, 3) ? 1 : 0, "f2")
plot(${ta}rising(y, 4) ? 1 : 0, "r3")
plot(${ta}falling(y, 4) ? 1 : 0, "f3")
`;
};

describe.each([2, 3, 4, 5, 6])("v%i: rising and falling", (v) => {
  it("match TradingView's, na bars included", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    for (const k of ["r1", "f1", "r2", "f2", "r3", "f3"]) {
      const ser = r.series.find((s: any) => s.title === k);
      const got = ser.data.map((p: any) => String(typeof p === "number" ? p : p?.value)).join("");
      expect([k, got.slice(SKIP)]).toEqual([k, R2T_RISING_TV[k].slice(SKIP)]);
    }
  });
});
