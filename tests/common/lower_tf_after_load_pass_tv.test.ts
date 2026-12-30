/**
 * `request.security_lower_tf` on the live bar, on the tick after the bar's load pass.
 *
 * TradingView computes the forming bar once as part of history (the load pass) and re-runs it on each tick. Its
 * capture of ab15f0e7 (BINANCE:BTCUSDT 1h, drawings.json drawn on a tick after the load pass) holds the live bar's
 * footprint boxes, built from the 1-minute intrabars: 242 boxes. The engine's load pass used the intrabars up in
 * the request's per-site state, which a rollback does not touch, so the tick got an empty array and drew 134.
 *
 * The rollback must also put back the requested context's bar counter: it did not, so the first intrabar after it
 * was written one slot per rolled-back intrabar too far on and its `close[1]` read na. 7faae966 (BINANCE:BTCUSDT 1h,
 * `volume * math.sign(close - close[1])` over the 1-minute intrabars) matches TradingView's export on the live bar
 * without a load pass and lost the first intrabar's sign after one.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3, M = 60e3, t0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 5 }, (_, i) => ({ time: t0 + i * H, open: 100, high: 101, low: 99, close: 100 + i, volume: 60 }));
const mins = Array.from({ length: 5 * 60 }, (_, i) => ({ time: t0 + i * M, open: 100, high: 101, low: 99, close: 100 + i / 60, volume: 1 }));

describe("lower-timeframe request after the load pass", () => {
  it.each([5, 6])("v%i: the tick after the load pass still gets the live bar's intrabars", (v) => {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    s.provideData("BINANCE:BTCUSDT", "1", mins);
    const c: any = s.compile(`//@version=${v}
indicator("ltf live")
arr = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(arr), title = "n")
plot(array.size(arr) > 0 ? array.last(arr) : na, title = "last")
`);
    expect(c.errors).toEqual([]);
    s.runHistory(bars.slice(0, 4), { realtimeFollows: { time: bars[4].time } });
    const at = (t: string) => s.render().series.find((x: any) => x.title === t).data.at(-1)?.value;
    s.tick({ ...bars[4], close: 103.5 }, { loadPass: true });
    expect(at("n")).toBe(60);
    s.tick(bars[4]);
    expect(at("n")).toBe(60);
    expect(at("last")).toBeCloseTo(100 + 299 / 60, 10);
  });

  it.each([5, 6])("v%i: an intrabar's history reads the same after the rollback", (v) => {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    s.provideData("BINANCE:BTCUSDT", "1", mins);
    const c: any = s.compile(`//@version=${v}
indicator("ltf prev")
prev = request.security_lower_tf(syminfo.tickerid, "1", close[1])
plot(array.size(prev) > 0 ? array.first(prev) : na, title = "first")
`);
    expect(c.errors).toEqual([]);
    s.runHistory(bars.slice(0, 4), { realtimeFollows: { time: bars[4].time } });
    const at = (t: string) => s.render().series.find((x: any) => x.title === t).data.at(-1)?.value;
    s.tick({ ...bars[4], close: 103.5 }, { loadPass: true });
    expect(at("first")).toBeCloseTo(100 + 239 / 60, 10);
    s.tick(bars[4]);
    expect(at("first")).toBeCloseTo(100 + 239 / 60, 10);
  });
});
