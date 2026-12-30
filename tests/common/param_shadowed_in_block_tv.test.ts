/**
 * A block inside a function may declare a local with a parameter's name and reassign it.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e1 l-shadowparam, v2-v6):
 * `f(x) => ... for i = 0 to 1 / x = 5.0 / x += 1` (`x := x + 1` before v4) compiles and plots 12. A published
 * library does the same (`profitTargets = ""` then `profitTargets += t` beside a `float[] profitTargets`
 * parameter). The engine refused it: "Function arguments cannot be mutable".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 5 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("a parameter's name declared again in a block", () => {
  it.each([2, 3, 4, 5, 6])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
${v <= 4 ? "study" : "indicator"}("r3a e1 shadowparam v${v}")
f(x) =>
    r = 0.0
    for i = 0 to 1
        x = 5.0
        x ${v <= 3 ? ":= x +" : "+="} 1
        r := r + x
    r
plot(f(close), title="r")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series.find((p: any) => p.title === "r").data.every((p: any) => p.value === 12)).toBe(true);
  });

  it("v5: the parameter itself still cannot be reassigned", () => {
    const s = new Session();
    const c: any = s.compile(`//@version=5\nindicator("x")\nf(x) =>\n    x += 1\n    x\nplot(f(close))\n`);
    expect(c.errors.length).toBeGreaterThan(0);
  });
});
