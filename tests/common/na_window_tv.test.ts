/**
 * ta.sma / math.sum / ta.stdev / ta.highest / ta.lowest leave an na source out of their window, and ta.wma holds
 * the last non-na value in an na bar's place (every version). Read off TradingView plots of
 * dev-docs/tv-parity/_probes/plots-2026-12/nawin-v1 .. nawin-v6 and nalead-v5 (BINANCE:BTCUSDT 1h,
 * `src = close > open ? (open + close) / 2 : na`); the data here is synthetic.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 40 }, (_, i) => ({ time: T0 + i * H, open: 100, high: 101, low: 99, close: 100, volume: 1 }));

function run(src: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const series = (r: any, title: string) => r.series.find((x: any) => x.title === title).data
  .map((p: any) => p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN));
const at = (xs: number[], from: number, to: number) => xs.slice(from, to + 1);

const src = (version: number, ns: string, mathNs: string) => `//@version=${version}
indicator("na window")
y = bar_index >= 20 and bar_index < 23 ? na : bar_index
plot(${ns}highest(y, 5), "h")
plot(${ns}lowest(y, 5), "l")
plot(${ns}sma(y, 3), "s")
plot(${ns}wma(y, 3), "w")
plot(${ns}stdev(y, 3), "d")
plot(${mathNs}sum(y, 3), "m")
`;

describe("an na source in a windowed ta function", () => {
  for (const [version, ns, mathNs] of [[5, "ta.", "math."], [6, "ta.", "math."]] as const) {
    it(`v${version}: sma/sum/stdev/highest/lowest hold their value on na bars, wma is na there`, () => {
      const r = run(src(version, ns, mathNs));
      expect(at(series(r, "h"), 19, 24)).toEqual([19, 19, 19, 19, 23, 24]);
      expect(at(series(r, "l"), 19, 24)).toEqual([15, 15, 15, 15, 16, 17]);
      expect(at(series(r, "s"), 19, 24)).toEqual([18, 18, 18, 18, 20, 22]);
      expect(at(series(r, "m"), 19, 24)).toEqual([54, 54, 54, 54, 60, 66]);
      const d = series(r, "d");   // stdev of 17, 18, 19, held on the na bars; then of 18, 19, 23
      expect(d[19]).toBeCloseTo(Math.sqrt(2 / 3), 12);
      expect(at(d, 20, 22)).toEqual([d[19], d[19], d[19]]);
      expect(d[23]).toBeCloseTo(Math.sqrt((18 ** 2 + 19 ** 2 + 23 ** 2) / 3 - 20 ** 2), 12);
      // wma: na bars are na; bar 23 weighs the last non-na value (19) in the two na places.
      expect(at(series(r, "w"), 20, 22).every(Number.isNaN)).toBe(true);
      expect(series(r, "w")[23]).toBeCloseTo((19 * 1 + 19 * 2 + 23 * 3) / 6, 12);
    });
  }

  // TradingView v1-v3 behave exactly like v4 (probes vprobe-plots-2026-12 b1-out/nawin-v1, nawin-v2, nawin-v3).
  for (const version of [1, 2, 3, 4]) {
   it(`v${version} (plain names): the same`, () => {
    const bi = version < 4 ? "n" : "bar_index";
    const r = run(`//@version=${version}
study("na window")
y = ${bi} >= 20 and ${bi} < 23 ? na : ${bi}
plot(highest(y, 5), title="h")
plot(sma(y, 3), title="s")
plot(wma(y, 3), title="w")
`);
    expect(at(series(r, "h"), 19, 24)).toEqual([19, 19, 19, 19, 23, 24]);
    expect(at(series(r, "s"), 19, 24)).toEqual([18, 18, 18, 18, 20, 22]);
    expect(at(series(r, "w"), 20, 22).every(Number.isNaN)).toBe(true);
    expect(series(r, "w")[23]).toBeCloseTo(21, 12);
   });
  }

  it("highest has a value once `length` bars have passed, na ones included (nalead-v5)", () => {
    const r = run(`//@version=5\nindicator("t")\nx = bar_index < 3 ? na : bar_index\nplot(ta.highest(x, 3), "h")\nplot(ta.sma(x, 3), "s")`);
    // bars 0-2 are na: highest is warm from bar 2 (3 bars passed) but has no value yet; sma needs 3 non-na values.
    expect(at(series(r, "h"), 0, 5)).toEqual([NaN, NaN, NaN, 3, 4, 5]);
    expect(at(series(r, "s"), 0, 5)).toEqual([NaN, NaN, NaN, NaN, NaN, 4]);
  });
});
