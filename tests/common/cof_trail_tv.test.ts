/**
 * A trailing exit with `calc_on_order_fills` (TradingView, v1 to v6 identical; probe
 * dev-docs/tv-parity/_probes/vprobe-trades2-2026-12/coft, captures b1-out/{09_v1,11_v2,13_v3,15_v4,17_v5,19_v6}_T_trail,
 * 33 trades each): a long entered at the open that carries a `strategy.exit` with `trail_points` / `trail_offset` does not
 * trail-stop at once. The re-runs of the bar walk the trail along the bar's path only as far as the path has gone: the
 * peak is the highest price reached so far (not the bar's high from the first tick), and the activation test reads the
 * tick's price (not the bar's close). Before: the walk of the rest of the bar left the peak at the bar's high, so the trail
 * "hit" at the entry bar's open and every later trade shifted.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function run(v: number, candles: Candle[]): number[][] {
  const n = v >= 4 ? "bar_index" : "n";
  const entry = v >= 6 ? `if ${n} == 0\n    strategy.entry("L", strategy.long)\n` : `strategy.entry("L", strategy.long, when = ${n} == 0)\n`;
  const src = `//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true)\n${entry}strategy.exit("T", "L", trail_points = 50, trail_offset = 100)\n`;
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  return (s as any).ctx.trades.map((t: any) => [t.entryPrice, t.exitPrice, t.exitBarIndex]);
}

describe("a trailing exit with calc_on_order_fills", () => {
  // long 100 (entered at bar 1's open); the trail activates at 100.50 (50 ticks), offset 1.00 (100 ticks).
  // bar 1: O 100 H 101 L 99.5 C 100.5, path O, L, H, C: the low comes before the peak, the trade holds.
  // bar 2: O 100.5 H 101.5 L 99, path O, H, L, C: the peak 101.5 puts the stop at 100.5, hit on the way down.
  const candles = [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99.5, 100.5), bar(2, 100.5, 101.5, 99, 100), bar(3, 100, 100.2, 99.8, 100)];
  for (const v of [1, 2, 3, 4, 5, 6]) {
    it(`v${v}: the trail is walked along the path, the trade is not stopped at the entry bar's open`, () => {
      expect(run(v, candles)).toEqual([[100, 100.5, 2]]);
    });
  }
});

describe("a trailing exit with calc_on_order_fills, TradingView's probe captures", () => {
  const caps = ["09_v1", "11_v2", "13_v3", "15_v4", "17_v5", "19_v6"].map(c => `b1-out/${c}_T_trail`);
  if (!caps.some(c => probeDir(c, "vprobe-trades2-2026-12"))) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const cap of caps) {
    const dir = probeDir(cap, "vprobe-trades2-2026-12");
    if (!dir) continue;
    it(`${cap}: TradingView's 33 closed trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      expect(tv).toHaveLength(33);
      const mine = runProbe(dir).trades;
      expect(mine).toHaveLength(33);
      for (let i = 0; i < 33; i++) {
        expect([mine[i].entryTime, mine[i].entryPrice, mine[i].exitTime, mine[i].exitPrice]).toEqual(
          [tv[i].entryTime, tv[i].entryPrice, tv[i].exitTime, tv[i].exitPrice]);
      }
    });
  }
});
