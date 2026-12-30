/**
 * A `var` first reached on the live bar is initialised again on every tick: the rollback that takes its value back to
 * before the bar takes its "already initialised" mark back too.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch13 e6-t-livevar, v4-v6):
 * `if barstate.islast` / `var a = array.new<float>()` / `a.push(close)` plots size 1 on the live bar, tick after tick,
 * and a `var gb = array.new<box>(20)` handed to a method that calls `gb.first()` runs. The engine kept the mark and
 * rolled the value back to na, so the second tick threw "'.first()' cannot be called on this value: it is na" (a
 * published library's `gradBoxes`, which stopped four scripts' live bar).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000, t0 = Date.UTC(2026, 11, 20);
const bar = (i: number, close = 100 + i) => ({ time: t0 + i * H, open: 100, high: 200, low: 50, close, volume: 1 });
const hist = Array.from({ length: 30 }, (_, i) => bar(i));
const liveT = t0 + 30 * H;

function script(v: number): string {
  if (v === 4) {
    return `//@version=4
study("r3a e6 livevar v4", overlay=true)
f() =>
    int r = 0
    if barstate.islast
        var a = array.new_float(0)
        array.push(a, close)
        r := array.size(a)
    r
plot(f(), title="sz")
`;
  }
  return `//@version=${v}
indicator("r3a e6 livevar v${v}", overlay=true)
method grad(array<box> bs, int t) =>
    if not na(bs.first())
        for b in bs
            b.delete()
    bs.set(0, box.new(t, high, t + 1, low))
f() =>
    int r = 0
    if barstate.islast
        var gb = array.new<box>(20)
        gb.grad(bar_index)
        var a = array.new<float>()
        a.push(close)
        r := a.size()
    r
plot(f(), title="sz")
`;
}

describe.each([4, 5, 6])("v%i: a var first reached on the live bar", (v) => {
  it("is initialised again after each rollback", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    expect(s.compile(script(v)).errors).toEqual([]);
    const r: any = s.runHistory(hist, { realtimeFollows: { time: liveT } });
    expect(r.errors).toEqual([]);
    const sz = () => ((s.render() as any).series.find((p: any) => p.title === "sz").data.at(-1)?.value);
    s.tick({ ...bar(30), close: 131 }, { loadPass: true });
    expect(sz()).toBe(1);
    s.tick({ ...bar(30), close: 132 });
    expect(sz()).toBe(1);
    s.tick({ ...bar(30), close: 133 });
    expect(sz()).toBe(1);
  });
});
