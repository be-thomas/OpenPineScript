/**
 * An imported library's own top-level code (its demo) does not stop the importing script.
 *
 * TradingView ran two published v6 scripts (3565050c, d92bb85b) importing RezzoRedPriest/signalLib_yashgode9/1,
 * whose top level draws `line.new(zee1.time, zee1.price, ...)` from a `chart.point` tuple element that is na on
 * the first bar. The engine stopped at compile with "Cannot access the 'time' field of an undefined object".
 * A library cannot be published for a probe, so this rests on those two TradingView runs; `runtime.error` in a
 * library's top level was already muted on the same evidence (jason5480/tts_convention/7).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const LIB = `//@version=6
library("L", overlay = true)
export f(float x) => x * 2
var chart.point p = na
line l = line.new(p.time, p.price, time, close, xloc.bar_time)
`;

const bars = Array.from({ length: 5 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("library demo code reading a field of na", () => {
  it("does not stop the importing script", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=6\nindicator("t")\nimport me/L/1 as l\nplot(l.f(close), "p")\n`, { libraries: { "me/L/1": LIB } } as any);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.series.find((p: any) => p.title === "p").data.map((p: any) => p.value)).toEqual([200, 202, 204, 206, 208]);
  });

  it("a field of na in the script itself still stops it", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    s.compile(`//@version=6\nindicator("t")\nvar chart.point p = na\nplot(p.price)\n`);
    expect(s.runHistory(bars).errors.length).toBeGreaterThan(0);
  });
});
