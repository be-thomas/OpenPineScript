/**
 * A pending reversal is one order: a cash_per_order fee is split between the part that closes and the part that opens, by
 * quantity, also when the position has changed since the order was placed (TradingView, v4, v5 and v6; BINANCE:BTCUSDT 1h,
 * probe dev-docs/tv-parity/_probes/vprobe-pr41-margin/bc, m4_A_exit, m4_B_ctl, m4_C_add; cash_per_order 10):
 *  - A: a long stop of 1 placed against a short of 2, which an exit then cut to 1, fills 1 + 2 as one order: the closed 1 pays
 *    10 * 1/3 = 3.333, the opened 2 pays 10 * 2/3 = 6.667 (the engine booked two fees of 10);
 *  - B: the same without the exit: the short of 2 closes and 1 opens, 10 * 2/3 and 10 * 1/3 (already right);
 *  - C: the short grown to 3 by a pyramided add: the order of 1 + 2 closes all 3 and opens nothing, one fee of 10.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });
const flat = (i: number) => bar(i, 100, 100, 100, 100);

function run(v: number, pyramiding: number, body: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  const c = s.compile(`//@version=${v}
strategy("t", overlay = true, initial_capital = 1000000, pyramiding = ${pyramiding}, margin_long = 0, margin_short = 0, default_qty_type = strategy.fixed, default_qty_value = 1, commission_type = strategy.commission.cash_per_order, commission_value = 10)
if bar_index == 0
    strategy.entry("S", strategy.short, qty = 2)
if bar_index == 2
    strategy.entry("L", strategy.long, qty = 1, stop = 105)
${body}if bar_index == 5
    strategy.close_all()
`);
  expect(c.errors).toEqual([]);
  // bar 4 rises through the stop at 105; bar 6 is where the close_all fills
  expect(s.runHistory([flat(0), flat(1), flat(2), flat(3), bar(4, 100, 110, 100, 100), flat(5), flat(6), flat(7)]).errors).toEqual([]);
  const ctx = (s as any).ctx;
  return { trades: ctx.trades.map((t: any) => [t.entryId, t.qty, t.entryPrice, t.exitPrice, t.exitId, Math.round(t.commission * 1e6) / 1e6]), size: ctx.position.size };
}

describe.each([4, 5, 6])("v%i pending reversal fee", (v) => {
  it("A: the position changed by an exit since placement: one fee, split by quantity", () => {
    const r = run(v, 1, `if bar_index == 3\n    strategy.exit("X", "S", qty = 1, stop = 99)\n`);
    expect(r.trades).toEqual([
      ["S", 1, 100, 100, "X", 15],               // 5 of the entry + 10 of the exit
      ["S", 1, 100, 105, "L", 8.333333],         // 5 + 10 * 1/3
      ["L", 2, 105, 100, "Close position order", 16.666667], // 10 * 2/3 + 10
    ]);
    expect(r.size).toBe(0);
  });
  it("B: unchanged since placement", () => {
    const r = run(v, 1, "");
    expect(r.trades).toEqual([
      ["S", 2, 100, 105, "L", 16.666667],        // 10 + 10 * 2/3
      ["L", 1, 105, 100, "Close position order", 13.333333], // 10 * 1/3 + 10
    ]);
  });
  it("C: grown by a pyramided add: closes all of it, one fee", () => {
    const r = run(v, 3, `if bar_index == 3\n    strategy.entry("S2", strategy.short, qty = 1)\n`);
    expect(r.trades).toEqual([
      ["S", 2, 100, 105, "L", 16.666667],        // 10 + 10 * 2/3
      ["S2", 1, 100, 105, "L", 13.333333],       // 10 + 10 * 1/3
    ]);
    expect(r.size).toBe(0);
  });
});
