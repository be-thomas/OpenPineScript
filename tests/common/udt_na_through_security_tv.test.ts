/**
 * An na object returned by request.security is na, not a zero-filled value.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e6 a-udtsec, v5 and v6):
 * `g() => S none = na; none` requested as `S st3 = request.security(syminfo.tickerid, "240", g())` gives
 * `na(st3) = true` on every bar (17,392 bars logged, first, last and live). The engine turned the null object
 * An na object that comes from a UDT's history (`live[1]` on the requested context's first bar) reached
 * request.security as null, which the engine turned into Number(null) = 0: `na(st)` was false and reading
 * a field of it raised RE10041 ("Cannot access the 'S.a' field of an undefined object"; a published v6
 * script, 4d9ee683, matches TradingView once it is na).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 60 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("na UDT through request.security", () => {
  it.each([5, 6])("v%i: na, and its field is not read", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
indicator("r3a e6 udtsec v${v}")
type S
    float a = 1
    bool ready = false
g() =>
    S none = na
    none
f() =>
    S live = S.new(close, true)
    live[1]
S st3 = request.security(syminfo.tickerid, "240", g())
S st = request.security(syminfo.tickerid, "D", f(), lookahead = barmerge.lookahead_on)
plot(na(st3) ? -1 : 1, title="st3")
plot(na(st3) ? -1 : st3.a, title="st3a")
plot(na(st) ? -1 : st.a, title="st")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    for (const t of ["st3", "st3a"]) {
      expect(r.series.find((p: any) => p.title === t).data.every((p: any) => p.value === -1)).toBe(true);
    }
    // The first day has no previous object: na. From the next day on, the previous day's last close.
    const st = r.series.find((p: any) => p.title === "st").data.map((p: any) => p.value);
    expect(st.slice(0, 24).every((x: number) => x === -1)).toBe(true);
    expect(st[24]).toBe(123);
  });
});
