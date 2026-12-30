/**
 * Margin admission of a market `strategy.order` (TradingView, v5 and v6 identical; probe
 * dev-docs/tv-parity/_probes/vprobe-trades2-2026-12/ordm, captures b2-out/{01_v5,02_v6,03_v6_pooc}_ordm, and
 * vprobe-trades-2026-12 b2-out/{25_v6_scale,26_v6_scale_nopooc}; 100,000 USDT, margin 100%):
 *  - a market order is checked against the position and the equity of the bar that PLACED it: two orders placed on one bar
 *    do not see each other, so both fill, and whatever is over-margined after the fills is margin-called at the open
 *    (ordm: `order(long, 1.5)` twice at ~44.6k fills both, then the margin call closes both at that open, pnl 0);
 *  - against an opposite position only the part the order opens beyond it needs margin.
 * Before: the second order of a bar was checked against the position the first one had left, and refused.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });
const flat = (n: number, px = 100) => Array.from({ length: n }, (_, i) => bar(i, px, px + 1, px - 1, px));

function run(v: number, body: string, candles: Candle[]) {
  const src = `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 100000, pyramiding = 4, margin_long = 100, margin_short = 100)\n${body}`;
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  const ctx = (s as any).ctx;
  return { trades: ctx.trades.map((t: any) => [t.entryId, t.entryPrice, t.exitPrice, t.qty]), size: ctx.position.size };
}

describe("strategy.order margin admission, v5 and v6", () => {
  for (const v of [5, 6]) {
    it(`v${v}: two orders of one bar are each checked against the bar's position, both fill, the margin call closes both`, () => {
      // 800 at 100 is 80,000 of 100,000: each is fundable; together 160,000 is not (the margin call takes four times the deficit: all of it)
      const r = run(v, `if bar_index == 1\n    strategy.order("a", strategy.long, qty = 800)\n    strategy.order("b", strategy.long, qty = 800)\n`, flat(5));
      expect(r.size).toBe(0);
      expect(r.trades).toHaveLength(2);
      for (const t of r.trades) { expect(t[1]).toBe(100); expect(t[2]).toBe(100); expect(t[3]).toBe(800); }
    });

    it(`v${v}: an order that reverses a position needs margin only for the part beyond it`, () => {
      // long 600 (60,000); order(short 1100): 600 closes the long, 500 (50,000) opens the short. The whole 110,000 is not asked.
      const r = run(v, `if bar_index == 1\n    strategy.entry("L", strategy.long, qty = 600)\nif bar_index == 3\n    strategy.order("S", strategy.short, qty = 1100)\n`, flat(6));
      expect(r.size).toBe(-500);
      expect(r.trades).toHaveLength(1);
    });

    it(`v${v}: an order to open more than the equity from flat is refused`, () => {
      const r = run(v, `if bar_index == 1\n    strategy.order("a", strategy.long, qty = 1100)\n`, flat(5));
      expect(r.size).toBe(0);
      expect(r.trades).toHaveLength(0);
    });

    it(`v${v}: reversing into a short the equity cannot carry is refused`, () => {
      // long 600, order(short 1700): 1100 beyond the long needs 110,000
      const r = run(v, `if bar_index == 1\n    strategy.entry("L", strategy.long, qty = 600)\nif bar_index == 3\n    strategy.order("S", strategy.short, qty = 1700)\n`, flat(6));
      expect(r.size).toBe(600);
      expect(r.trades).toHaveLength(0);
    });
  }
});

describe("strategy.order margin admission, TradingView's probe captures", () => {
  const caps: Array<[string, string, number]> = [
    ["vprobe-trades2-2026-12", "b2-out/01_v5_ordm", 5], ["vprobe-trades2-2026-12", "b2-out/02_v6_ordm", 5], ["vprobe-trades2-2026-12", "b2-out/03_v6_ordm_pooc", 5],
    ["vprobe-trades-2026-12", "b2-out/25_v6_scale", 11], ["vprobe-trades-2026-12", "b2-out/26_v6_scale_nopooc", 11],
  ];
  if (!caps.some(([r, c]) => probeDir(c, r))) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const [round, cap, count] of caps) {
    const dir = probeDir(cap, round);
    if (!dir) continue;
    it(`${cap}: TradingView's ${count} closed trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      expect(tv).toHaveLength(count);
      const mine = runProbe(dir).trades;
      expect(mine).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect([mine[i].entryTime, mine[i].entryPrice, mine[i].exitTime, mine[i].exitPrice, mine[i].qty]).toEqual(
          [tv[i].entryTime, tv[i].entryPrice, tv[i].exitTime, tv[i].exitPrice, tv[i].qty]);
      }
    });
  }
});
