/**
 * array.slice() is a view of its source: a change through the slice changes the source, and a change to the
 * source inside the slice's span shows in the slice.
 *
 * The reference: "If an object from the slice changes, the changes are applied to both the new and the original
 * arrays." TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch6 e6-p-slice,
 * v4-v6). The engine returned a copy, so a published library's `prices.slice(0, k).clear()` left `prices` whole
 * and its next `prices.get(prices.size() - 1 - n)` read index -1.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 5 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

const TV = "a=[1,20,3,4,5] s=[20,3]\na=[1,4,5] s=[]\nb=[1,2,9,3,4,5] u=[1,2,9]\nc=[1,3,4,40] w=[3,4]";

describe("array.slice is a view", () => {
  it.each([4, 5, 6])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const tostr = v === 4 ? "tostring" : "str.tostring";
    const c: any = s.compile(`//@version=${v}
${v === 4 ? "study" : "indicator"}("r3a e6 slice v${v}", overlay=true)
f(arr) =>
    s = ""
    for i = 0 to array.size(arr) - 1
        s := s + (i > 0 ? "," : "") + ${tostr}(array.get(arr, i))
    "[" + s + "]"
g(arr) => array.size(arr) == 0 ? "[]" : f(arr)
if barstate.islast
    a = array.from(1, 2, 3, 4, 5)
    s = array.slice(a, 1, 3)
    array.set(s, 0, 20)
    t1 = "a=" + g(a) + " s=" + g(s)
    array.clear(s)
    t2 = "a=" + g(a) + " s=" + g(s)
    b = array.from(1, 2, 3, 4, 5)
    u = array.slice(b, 0, 2)
    array.push(u, 9)
    t3 = "b=" + g(b) + " u=" + g(u)
    c = array.from(1, 2, 3, 4, 5)
    w = array.slice(c, 1, 4)
    array.remove(w, 0)
    array.set(c, 3, 40)
    t4 = "c=" + g(c) + " w=" + g(w)
    label.new(bar_index, high, t1 + "\\n" + t2 + "\\n" + t3 + "\\n" + t4)
plot(close)
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const label = r.drawings.find((d: any) => d.kind === "label");
    expect(label.props.text).toBe(TV);
  });
});

describe("array.slice view: reads its source again only after a change", () => {
  const session = () => {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    return s;
  };

  it("a loop over a long slice does not copy the slice on every read", () => {
    const s = session();
    const c: any = s.compile(`//@version=6
indicator("t")
var src = array.new<float>(20000, 1.0)
v = src.slice(0, 20000)
sum = 0.0
for i = 0 to 19999
    sum += v.get(i)
plot(sum, title="n")
`);
    expect(c.errors).toEqual([]);
    const t0 = performance.now();
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series[0].data.map((d: any) => d.value)).toEqual([20000, 20000, 20000, 20000, 20000]);
    // A copy of the span per get is 20,000 x 20,000 per bar: tens of seconds.
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it("a source grown or changed between reads shows in the slice", () => {
    const s = session();
    const c: any = s.compile(`//@version=6
indicator("t")
var a = array.from(1.0, 2.0, 3.0)
var v = a.slice(0, 3)
x = v.get(2)
a.set(2, a.get(2) + 1)
plot(x, title="x")
plot(v.get(2), title="y")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series[0].data.map((d: any) => d.value)).toEqual([3, 4, 5, 6, 7]);
    expect(r.series[1].data.map((d: any) => d.value)).toEqual([4, 5, 6, 7, 8]);
  });

  it("a live tick's rollback of the source shows in the slice", () => {
    const s = session();
    const c: any = s.compile(`//@version=6
indicator("t")
var a = array.from(1.0, 2.0, 3.0)
var v = a.slice(0, 3)
varip int ticks = 0
x = v.get(1)
if barstate.isrealtime
    ticks += 1
    if ticks == 1
        a.set(1, 12.0)
        y = v.get(1)
plot(x, title="x")
`);
    expect(c.errors).toEqual([]);
    s.runHistory(bars.slice(0, 4), { realtimeFollows: { time: bars[4].time } });
    const at = () => s.render().series[0].data.at(-1)?.value;
    s.tick(bars[4]);
    expect(at()).toBe(2);
    s.tick(bars[4]);
    expect(at()).toBe(2);
  });

  // PR #45 review: one global mutation counter made every view copy its whole span again after a write to ANY array.
  // The view now reads its source again only when that source (or its own source) changed, and a lone set on the
  // source moves one element. 5,000-element slice, 5,000 reads per bar: the counter made these ~11 s and ~4.6 s for
  // 200 bars.
  const many = Array.from({ length: 60 }, (_, i) => ({
    time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100, volume: 1,
  }));
  it.each([
    ["a write to an unrelated array", "array.push(b, i)", 5000],
    ["a set on the source", "array.set(a, i, i)", 12497500],
  ])("%s does not make the view copy its span again", (_n, write, sum) => {
    const s = session();
    const c: any = s.compile(`//@version=6
indicator("t")
var a = array.new<float>(5000, 1.0)
v = array.slice(a, 0, 5000)
b = array.new<float>(0)
t = 0.0
for i = 0 to 4999
    ${write}
    t += array.get(v, i)
plot(t, title="t")
`);
    expect(c.errors).toEqual([]);
    const t0 = performance.now();
    const r: any = s.runHistory(many);
    const ms = performance.now() - t0;
    expect(r.errors).toEqual([]);
    expect(r.series[0].data.at(-1).value).toBe(sum);
    expect(ms).toBeLessThan(800);
  });
});
