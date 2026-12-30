/**
 * math.avg / avg with an infinite argument, or a sum past the largest double.
 *
 * The Kahan correction turns into inf - inf = NaN there; TradingView returns the plain sum's infinity instead.
 * TradingView probes r2rev-2026-12/i5b (BINANCE:BTCUSDT 1h, v1 to v6 identical; the infinity is made at run time,
 * since a literal 1.0 / 0.0 does not compile there, "Division by zero"). Each case plots na(x) and its sign
 * (1 above 1e300, -1 below -1e300, else 0); na(inf) is true on TradingView, but the comparisons still see it.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

// [name, expression with AVG for avg / math.avg, TradingView's na(x), TradingView's sign]
const CASES: [string, string, number, number][] = [
  ["a1", "AVG(inf, 1)", 1, 1],
  ["a2", "AVG(1, inf)", 1, 1],
  ["a3", "AVG(-inf, 1)", 1, -1],
  ["a4", "AVG(inf, inf)", 1, 1],
  ["a5", "AVG(inf, -inf)", 1, 0],
  ["a6", "AVG(big, 1)", 0, 1],
  ["a7", "AVG(1, inf, 2)", 1, 1],
  ["a8", "AVG(close * 1e307, close * 1e307)", 1, 1],
  ["a9", "AVG(-inf, 1, 2)", 1, -1],
];

function script(v: number): string {
  const avg = v >= 5 ? "math.avg" : "avg";
  let s = (v > 1 ? `//@version=${v}\n` : "") + `${v >= 5 ? "indicator" : "study"}("t")\ninf = close * 1e300 * 1e300\nbig = close * 1e303\n`;
  for (const [name, e] of CASES) {
    s += `${name} = ${e.replace("AVG", avg)}\nplot(na(${name}) ? 1 : 0, "${name}_na")\nplot(${name} > 1e300 ? 1 : ${name} < -1e300 ? -1 : 0, "${name}_sgn")\n`;
  }
  return s;
}

describe.each([1, 2, 3, 4, 5, 6])("avg with infinities, v%i", (v) => {
  it("is the plain sum's infinity where the compensated sum is NaN", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    expect(s.compile(script(v)).errors).toEqual([]);
    s.runHistory([{ time: 1798506000000, open: 48900, high: 49100, low: 48700, close: 48968.74, volume: 1 }]);
    const out = (s.render() as any).series.map((x: any) => (typeof x.data[0] === "number" ? x.data[0] : x.data[0]?.value));
    expect(out).toEqual(CASES.flatMap(([, , na, sgn]) => [na, sgn]));
  });
});
