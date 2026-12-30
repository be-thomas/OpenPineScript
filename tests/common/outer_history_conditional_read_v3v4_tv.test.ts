/**
 * A function reading an outer variable's history only inside an `if` still sees that variable's bar history,
 * v3 and v4 as v5 and v6.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch2 d-condhist, v3-v6
 * identical): x = bar_index * 2; f(n, c) reads x[n] when c; called on every bar, c true every 50th bar.
 * At bar 16050: f(5) = 32090 = x 5 bars back, f(120) = 31860 = x 120 bars back.
 * The engine's v3/v4 kept x's history per READ, so f(5) at bar 300 gave x at bar 250 (500), not 590.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 360 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100, volume: 1,
}));

const src = (v: number) => {
  const bi = v === 3 ? "n" : "bar_index";
  return `//@version=${v}
${v >= 5 ? "indicator" : "study"}("r3a e6 condhist v${v}")
x = ${bi} * 2
f(k, c) =>
    r = 0.0
    r := na
    if c
        r := x[k]
    r
v5 = f(5, ${bi} % 50 == 0)
v120 = f(120, ${bi} % 50 == 0 and ${bi} >= 300)
plot(v5, title="v5")
plot(v120, title="v120")
`;
};

describe("outer history read inside a conditional branch", () => {
  it.each([3, 4, 5, 6])("v%i: x[n] is n bars back", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(src(v));
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const at = (t: string, i: number) => r.series.find((x: any) => x.title === t).data[i].value;
    expect(at("v5", 50)).toBe(90);
    expect(at("v5", 300)).toBe(590);
    expect(at("v5", 350)).toBe(690);
    expect(at("v120", 300)).toBe(360);
    expect(at("v120", 350)).toBe(460);
  });
});
