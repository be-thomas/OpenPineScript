/**
 * `copied = bands.get(i).values.copy()` is an `array<int>`, not an element of `bands`.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e1 m-getchain, v5 and v6):
 * with `method get` declared for two user types, `copied.get(2)` is `array.get` (9), and `f1.get(0)` /
 * `f2.get(0)` take their own methods (7, 8). The engine typed `copied` from the `bands.get(i)` prefix and refused:
 * "'get' is declared for 'F1', 'F2', and this receiver is 'Band', which none of them takes" (Alien_Algorithms/
 * PineCanvas/1, imported by a published script, has the same line).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("type of a chained initialiser", () => {
  it.each([5, 6])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
indicator("r3a e1 getchain v${v}")
type Band
    array<int> values
type F1
    array<Band> bands
type F2
    array<Band> bands
method get(F1 self, int i) =>
    self.bands.get(i).values.get(0)
method get(F2 self, int i) =>
    self.bands.get(i).values.get(1)
bands = array.from(Band.new(array.from(7, 8, 9)))
copied = bands.get(0).values.copy()
f1 = F1.new(bands)
f2 = F2.new(bands)
plot(copied.get(2), title="c")
plot(f1.get(0), title="f1")
plot(f2.get(0), title="f2")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const last = (t: string) => r.series.find((p: any) => p.title === t).data.at(-1).value;
    expect([last("c"), last("f1"), last("f2")]).toEqual([9, 7, 8]);
  });
});
