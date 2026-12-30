/**
 * A re-run of the live bar rolls back what a `var` collection holds, not only which collection the `var` names.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch14 e6-u-livepush, v4-v6):
 * `var a = array.new<float>()` / `if barstate.islast` / `a.push(close)` plots size 1 on the live bar however many
 * ticks it has had, like the `var int k` counted beside it. The engine put the variable back but not the array's
 * contents, so it grew by one per tick: a monthly-returns table built on `barstate.islast` had a row too many.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000, t0 = Date.UTC(2026, 11, 20);
const bar = (i: number, close = 100 + i) => ({ time: t0 + i * H, open: 100, high: 200, low: 50, close, volume: 1 });
const hist = Array.from({ length: 30 }, (_, i) => bar(i));

function script(v: number): string {
  const v4 = v === 4;
  return `//@version=${v}
${v4 ? "study" : "indicator"}("r3a e6 livepush v${v}")
var a = ${v4 ? "array.new_float(0)" : "array.new<float>()"}
var m = ${v4 ? "array.new_float(0)" : "map.new<string, float>()"}
var int k = 0
if barstate.islast
    ${v4 ? "array.push(a, close)" : "a.push(close)"}
    ${v4 ? "array.push(m, close)" : "m.put(str.tostring(close), close)"}
    k := k + 1
plot(${v4 ? "array.size(a)" : "a.size()"}, title="sz")
plot(${v4 ? "array.size(m)" : "m.size()"}, title="msz")
plot(k, title="k")
`;
}

describe.each([4, 5, 6])("v%i: a var collection on the live bar", (v) => {
  it("holds what it held before the bar on every tick", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    expect(s.compile(script(v)).errors).toEqual([]);
    const r: any = s.runHistory(hist, { realtimeFollows: { time: t0 + 30 * H } });
    expect(r.errors).toEqual([]);
    const last = (t: string) => ((s.render() as any).series.find((p: any) => p.title === t).data.at(-1)?.value);
    for (const [i, opts] of [[131, { loadPass: true }], [132, {}], [133, {}]] as const) {
      s.tick({ ...bar(30), close: i }, opts);
      expect([last("sz"), last("msz"), last("k")]).toEqual([1, 1, 1]);
    }
  });
});
