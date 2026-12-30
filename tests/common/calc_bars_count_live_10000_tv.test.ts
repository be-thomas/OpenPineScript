/**
 * `indicator(calc_bars_count = N)` on a live chart: below N = 10,000 the live bar is one of the N (history runs
 * N - 1 closed bars, the live bar is bar_index N - 1); from N = 10,000 on it is not (N closed bars, the live bar
 * is bar_index N).
 *
 * TradingView probes r4e4-2026-12 cbc, cbc2, cbc3 (BINANCE:BTCUSDT 1h, live chart, `plot(bar_index)`), bar_index
 * on the live bar at load:
 * - v5 and v6: N = 50 -> 49, 5000 -> 4999; v6: 5500 -> 5499, 7500 -> 7499, 9000 -> 8999, 9999 -> 9998;
 *   v5: 9999 -> 9998; v6: 9990 -> 9989.
 * - v5 and v6: N = 10000 -> 10000, 15000 -> 15000; v6: 10001 -> 10001; v5: 12000 -> 12000.
 * - v4 (cbc4, cbc5): N = 9999 -> 9998; 10000 -> 10000, 12000 -> 12000.
 * The same with a request.security_lower_tf in the script (cbcl, v5 and v6). The chart held ~17,400 bars.
 * (N = 6000 read 6000 only because a new bar opened during that capture: 5999 at load, +1.)
 * Seen first in b3dc7e01's table (calc_bars_count = 10000): TradingView "10001 bars" (bar_index + 1), engine 10000.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000, t0 = Date.UTC(2025, 0, 1);
const bars = (n: number) => Array.from({ length: n }, (_, i) => ({ time: t0 + i * H, open: 1, high: 2, low: 0, close: 1 + (i % 7), volume: 1 }));

function liveBarIndex(v: number, n: number, total: number): { first: number; live: number } {
  const s = new Session();
  expect(s.compile(`//@version=${v}\n${v < 5 ? "study" : "indicator"}("t", calc_bars_count = ${n})\nplot(bar_index, "bi")\n`).errors).toEqual([]);
  const hist = bars(total);
  const r: any = s.runHistory(hist, { realtimeFollows: true });
  expect(r.errors).toEqual([]);
  const bi = r.series.find((x: any) => x.title === "bi").data.map((p: any) => p?.value ?? null);
  const first = bi.findIndex((x: any) => x !== null);
  const d = s.tick({ time: hist[total - 1].time + H, open: 1, high: 2, low: 0, close: 3, volume: 1 });
  return { first, live: d.series[0].value };
}

describe.each([4, 5, 6])("calc_bars_count with a live bar, v%i", (v) => {
  it.each([50, 5000, 9999])("N = %i: the live bar is one of the N", (n) => {
    const total = 17_400;
    const { first, live } = liveBarIndex(v, n, total);
    expect(live).toBe(n - 1);
    expect(first).toBe(total - (n - 1));
  });

  it.each([10_000, 10_001, 12_000, 15_000])("N = %i: N closed bars, then the live bar", (n) => {
    const total = 17_400;
    const { first, live } = liveBarIndex(v, n, total);
    expect(live).toBe(n);
    expect(first).toBe(total - n);
  });

  it("N above the history runs every bar", () => {
    const { first, live } = liveBarIndex(v, 20_000, 17_400);
    expect(first).toBe(0);
    expect(live).toBe(17_400);
  });
});
