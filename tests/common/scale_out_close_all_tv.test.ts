/**
 * Same-bar `strategy.order` scale-outs, `strategy.close_all` and a breached `strategy.exit` (TradingView, v4 to v6, with and
 * without process_orders_on_close: probes dev-docs/tv-parity/_probes/vprobe-trades-2026-12/scale, captures
 * b2-out/{23_v4,24_v5}_scale and b3-out/{10_v6_scale_cap,11_v6_scale_nopooc_cap}: 21 trades each):
 *  - `order(so, short, 1.5)` then `close_all()` on one bar: the close_all does not fill (it is placed after an order that
 *    changed the position); the rest closes later;
 *  - v4 with process_orders_on_close fills an already breached strategy.exit at that bar's close, as v5 and v6 do.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function run(src: string, candles: Candle[]): any[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  return (s as any).ctx.trades.map((t: any) => [t.entryId, t.qty, t.exitPrice, t.exitBarIndex]);
}

describe("close_all placed after a strategy.order of the same bar", () => {
  for (const v of [4, 5, 6]) {
    for (const first of ["order", "close_all"]) {
      it(`v${v}: ${first === "order" ? "order then close_all: the close_all does nothing" : "close_all then order: the close_all closes everything first"}`, () => {
        const calls = first === "order"
          ? '    strategy.order("so", strategy.short, qty = 1.5)\n    strategy.close_all()\n'
          : '    strategy.close_all()\n    strategy.order("so", strategy.short, qty = 1.5)\n';
        const src = `//@version=${v}\nstrategy("t", overlay = true, pyramiding = 4)\n` +
          'if strategy.position_size == 0 and strategy.closedtrades == 0\n    strategy.entry("A", strategy.long, qty = 1)\n    strategy.entry("B", strategy.long, qty = 2)\n    strategy.entry("C", strategy.long, qty = 4)\n' +
          'if strategy.position_size == 7 and strategy.closedtrades == 0\n' + calls;
        const r = run(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 101, 101, 101, 101), bar(3, 102, 102, 102, 102)]);
        // bar 1 places the calls; bar 2's open fills them. Scale-out takes A 1 then B 0.5 (FIFO).
        expect(r).toEqual(first === "order"
          ? [["A", 1, 101, 2], ["B", 0.5, 101, 2]]
          : [["A", 1, 101, 2], ["B", 2, 101, 2], ["C", 4, 101, 2]]);
      });
    }

    it(`v${v}: process_orders_on_close fills an already breached strategy.exit at that bar's close`, () => {
      const src = `//@version=${v}\nstrategy("t", overlay = true, process_orders_on_close = true)\n` +
        'if strategy.position_size == 0 and strategy.closedtrades == 0\n    strategy.entry("L", strategy.long, qty = 1)\n' +
        'if strategy.position_size > 0\n    strategy.exit("X", "L", stop = high * 2)\n';
      const r = run(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 102, 100, 101), bar(2, 105, 105, 105, 105)]);
      expect(r).toEqual([["L", 1, 101, 1]]);
    });
  }
});

describe("scale-out probe captures (vprobe-trades-2026-12)", () => {
  for (const cap of ["b2-out/23_v4_scale", "b2-out/24_v5_scale", "b3-out/10_v6_scale_cap", "b3-out/11_v6_scale_nopooc_cap"]) {
    const dir = probeDir(cap);
    if (!dir) { it.skip(`${cap} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`${cap}: TradingView's 21 trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      const mine = runProbe(dir).trades;
      expect(tv).toHaveLength(21);
      const row = (t: any) => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.qty, t.entryId];
      expect(mine.map(row)).toEqual(tv.map(row));
    });
  }
});
