/**
 * An array.slice view after its source changes shape.
 *
 * TradingView, BINANCE:BTCUSDT 1h (_probes/r3rev2-2026-12/slice4, slice5, slice6; v4, v5 and v6 give the same texts):
 * `s = array.slice(a, 1, 4)` of `a = [1, 2, 3, 4, 5]`, then one change of `a`. The view shows the elements of `a` at
 * positions 1..3 that exist NOW: an insert or unshift at 0 shifts other elements into its span, a removal before it
 * likewise, and after `clear` then three pushes it shows two elements (positions 1 and 2), not none. A later set on `a`
 * shows through. The engine pinned the span's length to the smallest it had seen, so after clear-and-push the view
 * stayed empty for good.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

// [operation on a, TradingView's three labels]
const CASES: [string, string, string[]][] = [
  ["insert0", "array.insert(a, 0, -1.0)", ["n=3", "a=[-1,1,2,3,4,5] s=[1,2,3]", "after set: a=[100,101,102,3,4,5] s=[101,102,3]"]],
  ["remove0", "array.remove(a, 0)", ["n=3", "a=[2,3,4,5] s=[3,4,5]", "after set: a=[100,101,102,5] s=[101,102,5]"]],
  ["remove2", "array.remove(a, 2)", ["n=3", "a=[1,2,4,5] s=[2,4,5]", "after set: a=[100,101,102,5] s=[101,102,5]"]],
  ["clearpush", "array.clear(a)\n    array.push(a, 7.0)\n    array.push(a, 8.0)\n    array.push(a, 9.0)", ["n=2", "a=[7,8,9] s=[8,9]", "after set: a=[100,101,102] s=[101,102]"]],
  ["clear", "array.clear(a)", ["n=0", "a=[] s=[]", "after set: a=[] s=[]"]],
  ["pop2", "array.pop(a)\n    array.pop(a)", ["n=2", "a=[1,2,3] s=[2,3]", "after set: a=[100,101,102] s=[101,102]"]],
  ["shift", "array.shift(a)", ["n=3", "a=[2,3,4,5] s=[3,4,5]", "after set: a=[100,101,102,5] s=[101,102,5]"]],
  ["unshift", "array.unshift(a, -1.0)", ["n=3", "a=[-1,1,2,3,4,5] s=[1,2,3]", "after set: a=[100,101,102,3,4,5] s=[101,102,3]"]],
  ["sort", "array.sort(a, order.descending)", ["n=3", "a=[5,4,3,2,1] s=[4,3,2]", "after set: a=[100,101,102,2,1] s=[101,102,2]"]],
  ["reverse", "array.reverse(a)", ["n=3", "a=[5,4,3,2,1] s=[4,3,2]", "after set: a=[100,101,102,2,1] s=[101,102,2]"]],
  ["push", "array.push(a, 6.0)", ["n=3", "a=[1,2,3,4,5,6] s=[2,3,4]", "after set: a=[100,101,102,4,5,6] s=[101,102,4]"]],
];

const session = () => {
  const s: any = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", timezone: "Etc/UTC", session: "24x7", type: "crypto", currency: "USDT" } as any);
  return s;
};
const labels = (r: any) => r.drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text);

describe.each([4, 5, 6])("v%i: a slice after its source changes shape", (v) => {
  it.each(CASES)("%s", (_n, op, tv) => {
    const ts = v === 4 ? "tostring" : "str.tostring";
    const s = session();
    const c: any = s.compile(`//@version=${v}
${v === 4 ? "study" : "indicator"}("t", overlay=true)
f(arr) =>
    s = ""
    for i = 0 to array.size(arr) - 1
        s := s + (i > 0 ? "," : "") + ${ts}(array.get(arr, i))
    "[" + s + "]"
g(arr) => array.size(arr) == 0 ? "[]" : f(arr)
if barstate.islast
    a = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s = array.slice(a, 1, 4)
    ${op}
    label.new(bar_index, high, "n=" + ${ts}(array.size(s)))
    label.new(bar_index, low, "a=" + g(a) + " s=" + g(s))
    if array.size(a) > 0
        array.set(a, 0, 100.0)
    if array.size(a) > 1
        array.set(a, 1, 101.0)
    if array.size(a) > 2
        array.set(a, 2, 102.0)
    label.new(bar_index - 1, high, "after set: a=" + g(a) + " s=" + g(s))
plot(close)
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(labels(r)).toEqual(tv);
  });
});
