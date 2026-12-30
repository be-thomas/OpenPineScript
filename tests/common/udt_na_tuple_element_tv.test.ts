/**
 * An na object handed back in a tuple stays na.
 *
 * TradingView, BINANCE:BTCUSDT 1h, v5 and v6 identical (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch2 a2-udtsec):
 *   h() => [live[1], live] with `S live = S.new(close, true)`; `[u1, u2] = h()`
 *   bar 0: na(u1) = true (no error from `na(u1) ? -1 : u1.a`); from bar 1 u1.a is the previous close.
 * The engine turned the null element into 0: na(u1) was false and `u1.a` raised "Cannot access the 'a' field
 * of an undefined object".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 4 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("na object in a tuple", () => {
  it.each([5, 6])("v%i: the element is na on bar 0, then the previous object", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
indicator("r3a e6 udt tuple v${v}")
type S
    float a = 1
    bool ready = false
h() =>
    S live = S.new(close, true)
    [live[1], live]
[u1, u2] = h()
plot(na(u1) ? -1 : u1.a, title="u1")
log.info("bar={0} na(u1)={1}", bar_index, na(u1))
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.logs.map((l: any) => l.message).slice(0, 2)).toEqual(["bar=0 na(u1)=true", "bar=1 na(u1)=false"]);
    expect(r.series.find((x: any) => x.title === "u1").data.map((p: any) => p.value)).toEqual([-1, 100, 101, 102]);
  });
});
