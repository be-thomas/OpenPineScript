/**
 * A keyword argument given twice: TradingView v1 to v5 use the FIRST (probe _probes/r4e7-2026-12/dk, 2026-12-28).
 * `plot(close, title="A1", color=red, title="B1", color=blue)` is the plot "A1" in red and
 * `plot(close * 2, title="A2", linewidth=3, title="B2")` is "A2" in every version from v1 to v5 (TradingView's
 * outputs: A1 #FF0000 before v4, #FF5252 from v4; A2 linewidth 3). v5 warns "More than one 'title' arguments are
 * supplied. Only the first one will be used."; v6 rejects the call ("Two or more arguments are passed to the
 * ... parameter").
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const src = (v: number) => {
  const red = v >= 4 ? "color.red" : "red", blue = v >= 4 ? "color.blue" : "blue";
  return `${v > 1 ? `//@version=${v}\n` : ""}${v >= 5 ? "indicator" : "study"}("t")
plot(close, title="A1", color=${red}, title="B1", color=${blue})
plot(close * 2, title="A2", linewidth=3, title="B2")
`;
};
const bars = Array.from({ length: 5 }, (_, i) => ({ time: (1_790_000_000 + i * 3600) * 1000, open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 1 }));

describe.each([1, 2, 3, 4, 5])("a repeated keyword argument takes the first value (v%s)", (v) => {
  it("titles, colour and width as TradingView", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" } as any);
    expect(s.compile(src(v)).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.series.map((x: any) => [x.title, x.color ?? null, x.linewidth ?? null])).toEqual([
      ["A1", v >= 4 ? "#FF5252" : "#FF0000", 1],
      ["A2", null, 3],
    ]);
  });
});

describe("v6", () => {
  it("rejects a repeated keyword argument", () => {
    const s = new Session();
    expect(s.compile(src(6)).errors.length).toBeGreaterThan(0);
  });
});
