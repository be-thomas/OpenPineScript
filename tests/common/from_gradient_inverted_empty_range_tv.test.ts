/**
 * `color.from_gradient` with an inverted range (top_value < bottom_value) or an empty one (top == bottom).
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch2 p8, v4, v5 and v6):
 *   inverted: (-150 | -100 | -50 | 0 | 50, 0, -100) and (30 | 100 | 0 | -5, 100, 0) are bottom_color, with its
 *             transparency (color.new(color.red, 40): t 40), whatever the value;
 *   empty:    (40 | 50 | 60, 50, 50) is r = g = b = 0 at transparency 100;
 *   normal ranges interpolate as before (37 in 0..100 between red/40 and blue/80: t 55).
 * The engine interpolated the inverted range and gave top_color for the empty one.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

const CASES: Array<[string, number, number, number]> = [
  ["i0", -150, 0, -100], ["i1", -50, 0, -100], ["i2", 50, 0, -100], ["i3", 30, 100, 0], ["i4", 100, 100, 0], ["i5", -5, 100, 0],
  ["e0", 40, 50, 50], ["e1", 50, 50, 50], ["e2", 60, 50, 50],
  ["n0", 37, 0, 100],
];

describe("color.from_gradient edge ranges", () => {
  it.each([4, 5, 6])("v%i: TradingView's colours", (v) => {
    const lines = CASES.map(([k, x, lo, hi]) =>
      `${k} = color.from_gradient(${x} * one, ${lo}, ${hi}, color.new(color.red, 40), color.new(color.blue, 80))\n` +
      `plot(color.r(${k}) * 1e6 + color.g(${k}) * 1e3 + color.b(${k}), title="${k}")\nplot(color.t(${k}), title="${k}t")`).join("\n");
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}\n${v >= 5 ? "indicator" : "study"}("p8")\none = close / close\n${lines}\n`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const at = (t: string) => r.series.find((x: any) => x.title === t).data[2].value;
    const red = v === 6 ? 242054069 : 255082082;
    for (const k of ["i0", "i1", "i2", "i3", "i4", "i5"]) { expect(at(k)).toBe(red); expect(at(k + "t")).toBe(40); }
    for (const k of ["e0", "e1", "e2"]) { expect(at(k)).toBe(0); expect(at(k + "t")).toBe(100); }
    expect(at("n0t")).toBe(55);
  });
});
