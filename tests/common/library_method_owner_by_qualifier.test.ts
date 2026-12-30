/**
 * Two imported libraries exporting a method of the same name: the call goes to the library the receiver's type is
 * qualified with, not the one imported last.
 *
 * TradingView ran two published v6 scripts (03955a2d, 3ce55686) importing jason5480/chrono_utils (exports
 * `method init(DateTimeWindow this)`) and, later, a library with its own `init` for another type; the scripts call
 * `chr.DateTimeWindow.new().init()`. The engine sent that call to the later library: "'.init()' cannot be called on
 * this value". A library cannot be published for a probe, so this rests on those TradingView runs.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const A = `//@version=6
// @description a
library("A")
export type Win
    int n = 0
export method init(Win this) =>
    this.n := 7
    this
`;
const B = `//@version=6
// @description b
library("B")
export type Tab
    string s = ""
export method init(Tab this) =>
    this.s := "b"
    this
`;

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("library method routed by the receiver's qualifier", () => {
  it("a.Win.new().init() calls A's init though B is imported later", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=6
indicator("t")
import me/A/1 as a
import me/B/1 as b
var w = a.Win.new().init()
var t = b.Tab.new().init()
plot(w.n, "n")
plot(t.s == "b" ? 1 : 0, "s")
`, { libraries: { "me/A/1": A, "me/B/1": B } } as any);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series.find((p: any) => p.title === "n").data.map((p: any) => p.value)).toEqual([7, 7, 7]);
    expect(r.series.find((p: any) => p.title === "s").data.map((p: any) => p.value)).toEqual([1, 1, 1]);
  });
});
