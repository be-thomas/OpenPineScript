/**
 * An input's default written both positionally and as `defval =`: the positional one is used.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch4 p8-a-indup, v2-v5; v6 refuses to compile it,
 * marking the `defval` values):
 * `b1 = input(true, defval = false)` plots 1 and `i1 = input(20, defval = 5)` plots 20. The engine let the keyword
 * replace the positional value (0 and 5), so a v2 script's switch read false and coloured every bar the other way.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 5 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("input(positional, defval = other)", () => {
  it.each([2, 3, 4, 5])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}
${v <= 4 ? "study" : "indicator"}("r3a p8 indup v${v}")
b1 = input(true, defval = false, title = "B1")
i1 = input(20, defval = 5, title = "I1")
plot(b1 ? 1 : 0, title="b1")
plot(i1, title="i1")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const last = (t: string) => r.series.find((p: any) => p.title === t).data.at(-1).value;
    expect([last("b1"), last("i1")]).toEqual([1, 20]);
  });
});
