/**
 * barstate.islast and barstate.islastconfirmedhistory inside request.security, lookahead on.
 *
 * TradingView, BINANCE:BTCUSDT 1h with a realtime bar (probe dev-docs/tv-parity/_probes/r3a-2026-12/batch11
 * e6-s-bslast v6; v5's run hit an automation error): the requested series is evaluated to its end, so
 *   "240": 1 on every chart bar of the last 4h bar, 2 on those of the 4h bar before it (12:00..15:00), 0 before;
 *   "60" (the chart's own timeframe): 2 on the bar before the live one, 1 on the live bar;
 * with the expression in a function holding a `var` too. The engine had 0 everywhere in the 4h context, and 0 on
 * the bar before the live one in the 1h context: 0520a708 stopped with its own runtime.error ("Confirmed pivot
 * history is unavailable") because `barstate.islast or barstate.islastconfirmedhistory ? history : na` was na.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const t0 = Date.UTC(2026, 11, 25, 0);
const bars = Array.from({ length: 44 }, (_, i) => ({
  time: t0 + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + (i % 5), volume: 1,
}));

describe("barstate inside a requested context", () => {
  it.each([5, 6])("v%i", (v) => {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
indicator("r3a e6 bslast v${v}")
f() =>
    var int k = 0
    k += 1
    barstate.islast ? 1 : barstate.islastconfirmedhistory ? 2 : 0
a = request.security(syminfo.tickerid, "240", f(), lookahead = barmerge.lookahead_on)
b = request.security(syminfo.tickerid, "240", barstate.islast ? 1 : barstate.islastconfirmedhistory ? 2 : 0, lookahead = barmerge.lookahead_on)
c = request.security(syminfo.tickerid, "60", f(), lookahead = barmerge.lookahead_on)
plot(a, title="a")
plot(b, title="b")
plot(c, title="c")
plot(barstate.islast ? 1 : barstate.islastconfirmedhistory ? 2 : 0, title="m")
`);
    expect(c.errors).toEqual([]);
    const last = bars.at(-1)!; // 19:00 on 12-26: the live bar, in the 16:00 4h bar
    const r: any = s.runHistory(bars.slice(0, -1), { realtimeFollows: { time: last.time } });
    expect(r.errors).toEqual([]);
    s.tick(last);
    const out = s.render();
    const seq = (t: string) => out.series.find((x: any) => x.title === t).data.slice(-12).map((d: any) => d.value).join("");
    // Chart bars 08:00..19:00 of 12-26.
    expect(seq("a")).toBe("000022221111");
    expect(seq("b")).toBe("000022221111");
    expect(seq("c")).toBe("000000000021");
    expect(seq("m")).toBe("000000000021");
  });
});
