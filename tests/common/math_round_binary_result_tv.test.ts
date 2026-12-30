/**
 * math.round(x, digits) builds its result as the rounded integer times 10^-digits in binary, as TradingView does
 * (confirmed with TradingView probes): math.round(0.0001406, 5) is 14 * 1e-5 = 0.00014000000000000001, one ulp above
 * the decimal 0.00014, so 0.00014 + 0.00002 is 0.00016 and a strategy quantity built from it trades 0.00016, where the
 * exact decimal result 0.00014 gave 0.00015999999999999999 and floored to 0.00015.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { round } from "../../runtime/v1/stdlib/core";

const T0 = Date.UTC(2026, 0, 1);
const bars: Candle[] = Array.from({ length: 4 }, (_, i) => ({ time: T0 + i * 3600000, open: 90000, high: 90100, low: 89900, close: 90000, volume: 1 }));

describe("round(x, digits) result", () => {
  it("is the rounded integer times 10^-digits", () => {
    expect(round(0.0001406, 5)).toBe(14 * 1e-5);
    expect(round(0.0001406, 5) - 0.00014).toBeGreaterThan(0);
    expect(round(0.1536, 3)).toBe(0.154);
    // TradingView probes (v4-v6): the divisor is 1 / 10^-p, so p = 1, 2, 3 and 8 give the decimal exactly while
    // p = 5 and p = 9 land one ulp above it.
    expect(round(0.31, 1)).toBe(0.3);
    expect(round(0.71, 1)).toBe(0.7);
    expect(round(1.1512, 2)).toBe(1.15);
    expect(round(2.675, 2)).toBe(2.68);
    expect(round(1.13, 3)).toBe(1.13);
    expect(round(0.12345678, 8)).toBe(0.12345678);
    expect((round(0.123456789, 5) - 0.12346) * 1e18).toBeCloseTo(13.877787807814457, 9);
    expect((round(0.000123456789, 9) - 0.000123457) * 1e22).toBeCloseTo(271.0505431213761, 9);
    expect(round(1.005, 2)).toBe(1.01);
    expect(round(272.3649999999999, 2)).toBe(272.37);
  });

  it("rounds negatives half away from zero, symmetric with positives", () => {
    expect(round(-0.0001406, 5)).toBe(-(14 * 1e-5));
    expect(round(-1.005, 2)).toBe(-1.01);
    expect(round(-2.675, 2)).toBe(-2.68);
    expect(round(-0.1536, 3)).toBe(-0.154);
  });
});

describe("strategy quantity from math.round", () => {
  const exprs: [number, string][] = [[4, "round(0.0001406, 5)"], [5, "math.round(0.0001406, 5)"], [6, "math.round(0.0001406, 5)"]];
  for (const [v, e] of exprs) {
    it(`v${v}: ${e} + 0.00002 fills 0.00016`, () => {
      const q = `${e} + 0.00002`;
      const src = `//@version=${v}
strategy("q", overlay = true)
if bar_index == 1
    strategy.entry("L", strategy.long, qty = ${q})
`;
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001 } as any);
      expect(s.compile(src).errors).toEqual([]);
      const r: any = s.runHistory(bars);
      expect(r.errors).toEqual([]);
      expect(r.position.size).toBe(0.00016);
    });
  }
});
