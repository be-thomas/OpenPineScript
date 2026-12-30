/**
 * ta.stdev / ta.variance with biased = false (v5+), against TradingView (probes _probes/r2s-2026-12 k3,
 * BINANCE:BTCUSDT 1h, 2026-12-26): TradingView divides by n - 1 as sumsq / (n - 1) - mean * sum / (n - 1),
 * both sums compensated. Bit-identical on every bar of ta.variance(close, 30, false), ta.stdev(close, 80, false)
 * and ta.stdev(close * 1000, 800, false); the engine ignored the argument and returned the biased value.
 * Length 1 is na (n - 1 = 0); the cancelling window 1e8 + bar_index % 4 gives variance exactly 2.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

// 45 closes from the probe's chart (2026-11-30 onwards) and TradingView's values on them.
const CLOSES = [60189.24, 59922.01, 60419.49, 60437.61, 60337.46, 60106.86, 60078.31, 59702.45, 59558.21, 59271.31, 59700.0, 59384.77, 59613.99, 59170.56, 59101.95, 58894.67, 58946.7, 58918.01, 58290.62, 58104.01, 58315.52, 59011.62, 59329.89, 59612.76, 59529.63, 59397.46, 60229.07, 60567.19, 60551.45, 60451.33, 60585.4, 60697.85, 60901.61, 60953.91, 61300.59, 61222.53, 61210.64, 60650.0, 61091.39, 61035.67, 60716.98, 60511.83, 60768.47, 60660.9, 60490.0];
const VAR30U = [477816.7159938812, 499926.42380714417, 538040.0899524689, 572685.4437332153, 610448.1954436302, 687442.3907194138, 762090.4982743263, 833348.4546780586, 860113.5292210579, 914758.743080616, 950111.2041201591, 971094.7044229507, 971347.8395075798, 987921.4747691154, 976469.5651664734, 949747.4487957954];
const VAR2U = [35705.93645000458, 123743.17519950867, 164.16719913482666, 5015.011249542236, 26588.179998397827, 407.55124950408936, 70635.36979961395, 10402.58879852295, 41155.80500125885, 91887.55805015564, 49684.976450920105];

function run(src: string): Record<string, number[]> {
  const bars = CLOSES.map((c, i) => ({ time: 1_796_000_000_000 + i * 3_600_000, open: c, high: c, low: c, close: c, volume: 1 }));
  const s = new Session();
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return Object.fromEntries(r.series.map((x: any) => [x.title, x.data.map((p: any) => (p == null ? NaN : p.value ?? p))]));
}

describe.each(["5", "6"])("ta.stdev / ta.variance biased = false, v%s", (v) => {
  const out = run(`//@version=${v}
indicator("t")
plot(ta.variance(close, 30, false), "var30u")
plot(ta.variance(close, 2, biased = false), "var2u")
plot(ta.stdev(close, 30, false), "sd30u")
plot(ta.variance(close, 30), "var30b")
plot(ta.stdev(close, 1, false), "sd1u")
plot(ta.stdev(1e8 + bar_index % 4, 4, false), "sdcanc")
plot(ta.variance(1e8 + bar_index % 4, 4, false), "varcanc")
`);
  it("variance over n - 1, bit for bit", () => {
    expect(out.var30u.slice(29)).toEqual(VAR30U);
    expect(out.var2u.slice(1, 12)).toEqual(VAR2U);
    expect(out.sd30u.slice(29)).toEqual(VAR30U.map(Math.sqrt));
  });
  it("biased (the default) is unchanged", () => {
    expect(out.var30b[29]).not.toEqual(VAR30U[0]);
  });
  it("length 1 is na; the cancelling window is exact", () => {
    expect(out.sd1u.every(Number.isNaN)).toBe(true);
    expect(out.varcanc.slice(3).every((x) => x === 2)).toBe(true);
    expect(out.sdcanc.slice(3).every((x) => x === 1.4142135623730951)).toBe(true);
  });
});
