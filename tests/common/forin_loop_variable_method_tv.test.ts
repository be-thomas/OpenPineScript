/**
 * A `for … in` loop variable has the collection's element type: `_b.delete()` over `array<box>` is box.delete,
 * not a user `method delete(W this)` the loop sits in.
 *
 * TradingView, BINANCE:BTCUSDT 1h, v5 and v6 identical (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch2
 * c-forin-method): boxes=6 labels=3 on every bar from bar 3 on. The engine dispatched `_b.delete()` to the user
 * method, which read `_b.boxes` and stopped with "Cannot access the 'W.boxes' field of an undefined object".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 8 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("for … in loop variable type", () => {
  it.each([5, 6])("v%i: a built-in method on the loop variable is the built-in", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
indicator("r3a e6 forin method v${v}", overlay = true, max_boxes_count = 500)
type W
    array<box> boxes
    map<string, label> labs
method delete(W this) =>
    for _b in this.boxes
        _b.delete()
    for [k, _l] in this.labs
        _l.delete()
var ws = array.new<W>()
w = W.new(array.from(box.new(bar_index, high, bar_index + 1, low), box.new(bar_index, high, bar_index + 2, low)), map.new<string, label>())
w.labs.put("a", label.new(bar_index, high, "a"))
ws.push(w)
if ws.size() > 3
    ws.shift().delete()
plot(box.all.size(), title="boxes")
plot(label.all.size(), title="labels")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series.find((x: any) => x.title === "boxes").data.map((p: any) => p.value)).toEqual([2, 4, 6, 6, 6, 6, 6, 6]);
    expect(r.series.find((x: any) => x.title === "labels").data.map((p: any) => p.value)).toEqual([1, 2, 3, 3, 3, 3, 3, 3]);
  });
});
