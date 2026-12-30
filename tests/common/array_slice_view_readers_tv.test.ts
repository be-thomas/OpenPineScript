/**
 * An array.slice view read outside the array functions sees its source's change.
 *
 * TradingView, BINANCE:BTCUSDT 1h (_probes/r3rev2-2026-12/slice5, slice6 "readers", v5 and v6 the same): after
 * `array.set(a, 1, 99)` on the source of `s = array.slice(a, 1, 4)`, `for x in s`, `for [i, x] in s`, `str.tostring(s)`
 * and `matrix.add_row(m, 0, s)` all read 99. The engine refreshed a view only inside `array.*`, so those read its stale
 * copy (PR #45 review: `forin=9 sum=106`).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

const session = () => {
  const s: any = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", timezone: "Etc/UTC", session: "24x7", type: "crypto", currency: "USDT" } as any);
  return s;
};
const labels = (r: any) => r.drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text);

describe.each([5, 6])("v%i: a slice read outside the array functions", (v) => {
  it("sees its source's change", () => {
    const s = session();
    const c: any = s.compile(`//@version=${v}
indicator("t", overlay=true)
if barstate.islast
    a1 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s1 = array.slice(a1, 1, 4)
    array.set(a1, 1, 99.0)
    t = 0.0
    for x in s1
        t += x
    a2 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s2 = array.slice(a2, 1, 4)
    array.set(a2, 1, 99.0)
    t2 = 0.0
    for [i, x] in s2
        t2 += x * (i + 1)
    a3 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s3 = array.slice(a3, 1, 4)
    array.set(a3, 1, 99.0)
    ts3 = str.tostring(s3)
    a4 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s4 = array.slice(a4, 1, 4)
    array.set(a4, 1, 99.0)
    m = matrix.new<float>(0, 3)
    matrix.add_row(m, 0, s4)
    a5 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s5 = array.slice(a5, 1, 4)
    array.set(a5, 1, 99.0)
    sm5 = array.sum(s5)
    t5 = 0.0
    for x in s5
        t5 += x
    a6 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s6 = array.slice(a6, 1, 4)
    array.set(a6, 1, 99.0)
    c6 = array.concat(array.new_float(0), s6)
    cp6 = array.copy(s6)
    a7 = array.from(1.0, 2.0, 3.0, 4.0, 5.0)
    s7 = array.slice(a7, 1, 4)
    array.push(s7, 50.0)
    ts7 = str.tostring(a7) + " " + str.tostring(s7)
    label.new(bar_index, high, "forin=" + str.tostring(t) + " forin2=" + str.tostring(t2) + " tostr=" + ts3 + " mrow=" + str.tostring(matrix.get(m, 0, 0)) + " sum=" + str.tostring(sm5) + " forin5=" + str.tostring(t5) + " concat=" + str.tostring(c6) + " copy=" + str.tostring(cp6) + " push=" + ts7)
plot(close)
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    // TradingView's label, less its `array.join` part (float formatting there is a separate matter).
    expect(labels(r)).toEqual(["forin=106 forin2=117 tostr=[99, 3, 4] mrow=99 sum=106 forin5=106 concat=[99, 3, 4] copy=[99, 3, 4] push=[1, 2, 3, 4, 50, 5] [2, 3, 4, 50]"]);
  });
});
