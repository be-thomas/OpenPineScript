/**
 * `array.get(id, na)` is na with no error. TradingView capture, popular-author
 * batch 2026-11-21 (v6). `array.set(id, na, x)` does nothing as well, and so does a v4
 * script's `array.get` (errors stream 2026-12: eleven v4-v6 scripts whose index came
 * from ta.lowest/ta.highest, na on bar 0, ran on TradingView with no error; e.g. 517ef94ed2, 0ec9ce1dcd).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = [0, 1].map((i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

describe.each(["5", "6"])("array.get with an na index, v%s", (v) => {
  it("returns na, by function and by method", () => {
    const s = new Session();
    expect(s.compile(`//@version=${v}
indicator("t")
a = array.from(1.0, 2.0)
int i = na
x = array.get(a, i)
y = a.get(i)
z = a.get(1)
log.info("{0} {1} {2}", na(x), na(y), z)
plot(close)
`).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.logs[0].message).toBe("true true 2");
  });

  it("array.set with an na index does nothing, and raises no error", () => {
    const s = new Session();
    expect(s.compile(`//@version=${v}\nindicator("t")\na = array.from(1.0)\nint i = na\narray.set(a, i, 5.0)\nplot(array.get(a, 0))\n`).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series[0].data.map((d: any) => d.value)).toEqual([1, 1]);
  });

  it("an index that is na only on the first bars writes nothing there, then writes", () => {
    const s = new Session();
    expect(s.compile(`//@version=${v}\nindicator("t")\nvar a = array.new_float(3, 0.0)\nint i = bar_index < 2 ? na : 1\narray.set(a, i, 1.0)\nfloat g = array.get(a, i)\nplot(array.sum(a), "sum")\nplot(na(g) ? 1 : 0, "g_na")\n`).errors).toEqual([]);
    const r: any = s.runHistory([0, 1, 2, 3].map((i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 })));
    expect(r.errors).toEqual([]);
    expect(r.series.find((p: any) => p.title === "sum").data.map((d: any) => d.value)).toEqual([0, 0, 1, 1]);
    expect(r.series.find((p: any) => p.title === "g_na").data.map((d: any) => d.value)).toEqual([1, 1, 0, 0]);
  });
});

describe("array.get with an na index, v4", () => {
  it("returns na with no error", () => {
    const s = new Session();
    expect(s.compile(`//@version=4\nstudy("t")\na = array.from(1.0, 2.0)\nint i = na\nx = array.get(a, i)\nplot(na(x) ? 1 : 0, "n")\n`).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series[0].data.map((d: any) => d.value)).toEqual([1, 1]);
  });
});
