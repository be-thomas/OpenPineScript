/**
 * A `request.security_lower_tf` first reached on the live bar's load pass (inside `if bar_index >= ${N - 1}`) catches up
 * on every intrabar before that bar; its expression runs in the requested context there too, as it does on every
 * other path (request_nested_value_context_tv.test.ts: TradingView probes r3m-2026-12/J and O). The catch-up ran
 * the intrabars outside it, so a `var` counter read through the request lost the intrabars before the live bar,
 * and a request of another request's value read the chart's.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const N = 40, M = 12;
const ltf: any[] = [];
let p = 100;
for (let i = 0; i < N * M; i++) {
  const o = p;
  p += Math.sin(i * 0.37) * 0.8 + Math.cos(i * 0.11) * 0.5;
  ltf.push({ time: Date.UTC(2026, 0, 1) + i * 300_000, open: o, high: Math.max(o, p) + 0.2, low: Math.min(o, p) - 0.2, close: p, volume: 1 });
}
const bars = Array.from({ length: N }, (_, k) => {
  const g = ltf.slice(k * M, k * M + M);
  return { time: g[0].time, open: g[0].open, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)), close: g[M - 1].close, volume: M };
});

function live(src: string) {
  const s: any = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", session: "24x7", timezone: "Etc/UTC" });
  s.provideData("BINANCE:BTCUSDT", "5", ltf);
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  s.runHistory(bars.slice(0, N - 1), { realtimeFollows: { time: bars[N - 1].time } });
  const at = (t: string) => s.render().series.find((x: any) => x.title === t).data.at(-1)?.value;
  s.tick(bars[N - 1], { loadPass: true });
  const first = { a0: at("a0"), alast: at("alast") };
  s.tick(bars[N - 1]);
  return { first, then: { a0: at("a0"), alast: at("alast") } };
}

describe.each([5, 6])("security_lower_tf first reached on the live bar, v%i", (v) => {
  it("a var counter read through it counts every intrabar", () => {
    const r = live(`//@version=${v}
indicator("t"${v === 5 ? ", dynamic_requests = true" : ""})
var float acc = 0.0
acc += 1
getAcc() => acc
float a0 = na
float alast = na
if bar_index >= ${N - 1}
    a = request.security_lower_tf(syminfo.tickerid, "5", getAcc())
    a0 := array.size(a) > 0 ? array.get(a, 0) : na
    alast := array.size(a) > 0 ? array.last(a) : na
plot(a0, "a0")
plot(alast, "alast")
`);
    expect(r.first).toEqual({ a0: (N - 1) * M + 1, alast: N * M });
    expect(r.then).toEqual(r.first);
  });

  it("a request of another request's value reads the requested one", () => {
    const r = live(`//@version=${v}
indicator("t"${v === 5 ? ", dynamic_requests = true" : ""})
x = request.security(syminfo.tickerid, "5", ta.rsi(close, 14))
float a0 = na
float alast = na
if bar_index >= ${N - 1}
    a = request.security_lower_tf(syminfo.tickerid, "5", x)
    b = request.security_lower_tf(syminfo.tickerid, "5", ta.rsi(close, 14))
    if array.size(a) > 0 and array.size(b) > 0
        a0 := array.get(a, 0) - array.get(b, 0)
        alast := array.last(a) - array.last(b)
plot(a0, "a0")
plot(alast, "alast")
`);
    expect(r.first).toEqual({ a0: 0, alast: 0 });
    // The tick after the load pass is not checked: there `a` holds the chart's x on every intrabar, as it does
    // with the request at script scope too (not this path; open).
  });
});
