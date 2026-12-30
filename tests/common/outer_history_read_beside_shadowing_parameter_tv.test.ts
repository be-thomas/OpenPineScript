/**
 * A function's `x[30]` of a script-scope `x` keeps its history even when ANOTHER function has a parameter named x.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch7 e6-e2-shadowhist, v3-v6):
 * `x = bar_index * 2`, `g(x) => x + 1`, and `f(c)` reading `x[30]` only inside `if c`, first taken on bar 17000:
 * 33940 there, then 34140, 34340, 34540 every hundred bars. The engine took the parameter of `g` for a local of
 * every function, so `f`'s read was not recorded and the first one found no history (na here; RE10041 in a
 * published script whose `b[i]` read beside a `method eB(box[] b)` first ran on bar 626).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 1150 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100, volume: 1,
}));

describe("an outer series read in a function, beside a parameter of the same name elsewhere", () => {
  it.each([3, 4, 5, 6])("v%i", (v) => {
    const bi = v === 3 ? "n" : "bar_index";
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}
${v >= 5 ? "indicator" : "study"}("r3a e6 shadowhist2 v${v}")
x = ${bi} * 2
g(x) => x + 1
f(c) =>
    r = 0.0
    r := na
    if c
        r := x[30]
    r
v = f(${bi} >= 1000 and ${bi} % 100 == 0)
plot(v, title="v")
plot(g(1), title="g")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const col = r.series.find((p: any) => p.title === "v").data;
    expect([col[1000].value, col[1100].value]).toEqual([1940, 2140]);
  });
});
