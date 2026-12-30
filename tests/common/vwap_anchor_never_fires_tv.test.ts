/**
 * ta.vwap's sums start at the first bar its anchor is true. TradingView probes r2s-2026-12 k17
 * (BINANCE:BTCUSDT 1h, 1,372 bars, v5 and v6): `ta.vwap(close, false)` and `ta.vwap(close, false, 1)` are
 * na on every bar, the bands too; anchored at `bar_index == 100` they have values; the default anchor
 * (a new day) has values. Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3, T0 = Date.UTC(2026, 0, 5);
const bars = Array.from({ length: 60 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + (i % 7), volume: 1 + (i % 3) }));

function run(v: number) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(`//@version=${v}
indicator("t")
[v1, u1, l1] = ta.vwap(close, false, 1)
v2 = ta.vwap(close, false)
[v3, u3, l3] = ta.vwap(close, bar_index == 10, 1)
v4 = ta.vwap(close, bar_index == 10)
v5 = ta.vwap(close)
plot(v1, "v1")
plot(u1, "u1")
plot(l1, "l1")
plot(v2, "v2")
plot(v3, "v3")
plot(u3, "u3")
plot(v4, "v4")
plot(v5, "v5")`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? NaN) as number[];
  return col;
}

describe("ta.vwap: na until the anchor first fires (TradingView probe r2s k17)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const col = run(v);
      for (const t of ["v1", "u1", "l1", "v2"]) expect(col(t).every(Number.isNaN), t).toBe(true);
      for (const t of ["v3", "u3", "v4"]) {
        expect(col(t).slice(0, 10).every(Number.isNaN), t).toBe(true);
        expect(col(t).slice(10).every(Number.isFinite), t).toBe(true);
      }
      expect(col("v3")[10]).toBe(bars[10].close);
      expect(col("v5").every(Number.isFinite)).toBe(true);
    });
  }
});
