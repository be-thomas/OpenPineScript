/**
 * An overloaded user method whose declarations take more arguments than a call passes, called on a built-in
 * collection the emitter could not type where the call is: the call is the built-in method.
 *
 * Alien_Algorithms/PineCanvas/1 exports `get(ValueField self, int row, int column)`, and its own
 * `lookup.get(key)` on a map<int, int> (read from a field) went to that declaration, which read the map as a
 * ValueField and raised "'.get()' cannot be called on this value" (ed694af3, once its matmul ran).
 * TradingView probe r4e8-2026-12/b7 ov_v5 / ov_v6 (BINANCE:BTCUSDT 1h): m = 42 and fd = 4 on every bar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const SRC = (v: number) => `//@version=${v}
indicator("ov")
type Field
    array<float> values
type Grid
    array<float> cells
type Scratch
    map<int, int> lookup
method get(Field self, int row, int column) =>
    self.values.get(row * 2 + column)
method get(Grid self, int row, int column) =>
    self.cells.get(row + column)
f(Scratch s) =>
    lookup = s.lookup
    lookup.get(7)
var Scratch s = Scratch.new(map.new<int, int>())
if barstate.isfirst
    s.lookup.put(7, 42)
Field fd = Field.new(array.from(1.0, 2.0, 3.0, 4.0))
plot(f(s), "m")
plot(fd.get(1, 1), "fd")
`;

describe.each([5, 6])("user method overloads and a built-in receiver, v%i", (v) => {
  it("map.get on a map from a field is the built-in; the user method still serves its own type", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
    const c = s.compile(SRC(v));
    expect(c.errors).toEqual([]);
    const bars = Array.from({ length: 5 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? null);
    expect(col("m")).toEqual([42, 42, 42, 42, 42]);
    expect(col("fd")).toEqual([4, 4, 4, 4, 4]);
  });
});
