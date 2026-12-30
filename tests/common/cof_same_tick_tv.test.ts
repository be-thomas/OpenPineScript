/**
 * `calc_on_order_fills`: the orders the path reaches in one tick interval all fill before the re-run (TradingView, v1 to v6;
 * probe dev-docs/tv-parity/_probes/vprobe-trades2-2026-12/coft, captures b1-out/{08_v1,10_v2,12_v3,14_v4,16_v5,18_v6}_P_pyrx:
 * pyramiding 3, an entry on every execution, one exit with limit avg * 1.002 and stop avg * 0.998 for all the entries).
 * Two entries held with the same exit level, reached on one leg of the path, both exit at that level: the fill of the first
 * does not re-issue the exit for the second (at the position's new average, already through) before it fills.
 * Before: v1 to v3 filled the first at the level and the second at the price of the next tick (bar 12-20 16:00 of the capture:
 * 46848.77 where TradingView exits both at 46512.88).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

describe("two entries with one exit level, reached on one leg of the path", () => {
  // Bar 4 (O 100.39 H 100.91 L 100.37 C 100.47): the three entries held (100.29, 100.29, 100.36) share the exit limit
  // avg * 1.002 = 100.52, reached on the leg up to the high: all three leave at that limit (before: the second and
  // third at the next tick's price, the high 100.91).
  // Bar 2's low is 99.37, not 99.38: an open exactly midway between the high and the low takes the low first
  // (path_equal_extremes_low_first_tv), and this bar is meant to take the high first.
  const candles = [
    [99.85, 99.99, 99.6, 99.72], [99.73, 100.52, 99.31, 100.01], [100.13, 100.88, 99.37, 100.22],
    [100.29, 100.36, 100.17, 100.26], [100.39, 100.91, 100.37, 100.47], [100.55, 101.18, 99.97, 100.93],
  ].map((b, i) => bar(i, b[0], b[1], b[2], b[3]));
  for (const v of [1, 2, 3]) {
    it(`v${v}: the three entries held all exit at the limit, not at the high`, () => {
      const src = `//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true, pyramiding = 3)\n`
        + `strategy.entry("L", strategy.long, when = n >= 1 and n <= 3)\n`
        + `strategy.exit("X", "L", limit = strategy.position_avg_price * 1.002, stop = strategy.position_avg_price * 0.998)\n`;
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
      expect(s.compile(src).errors).toEqual([]);
      expect(s.runHistory(candles).errors).toEqual([]);
      const trades = (s as any).ctx.trades.map((t: any) => [t.entryPrice, t.exitPrice]);
      expect(trades).toEqual([[100.13, 100.34], [100.13, 100.34], [100.88, 99.37], [99.37, 99.37], [100.29, 100.52], [100.29, 100.52], [100.36, 100.52]]);
    });
  }
});

describe("the same entries and exits, TradingView's probe captures", () => {
  const caps: Array<[string, number]> = [["08_v1", 207], ["10_v2", 207], ["12_v3", 207], ["14_v4", 206], ["16_v5", 206], ["18_v6", 92]]
    .map(([c, n]) => [`b1-out/${c}_P_pyrx`, n as number]);
  if (!caps.some(([c]) => probeDir(c, "vprobe-trades2-2026-12"))) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const [cap, count] of caps) {
    const dir = probeDir(cap, "vprobe-trades2-2026-12");
    if (!dir) continue;
    it(`${cap}: TradingView's ${count} closed trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      expect(tv).toHaveLength(count);
      const mine = runProbe(dir).trades;
      expect(mine).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect([mine[i].entryTime, mine[i].entryPrice, mine[i].exitTime, mine[i].exitPrice]).toEqual(
          [tv[i].entryTime, tv[i].entryPrice, tv[i].exitTime, tv[i].exitPrice]);
      }
    });
  }
});
