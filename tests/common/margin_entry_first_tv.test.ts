/**
 * A pending entry the bar's path reaches before the adverse extreme fills ahead of the margin call (TradingView, v4, v5 and v6;
 * BINANCE:BTCUSDT 1h, probe dev-docs/tv-parity/_probes/vprobe-pr41-margin/a, m1_S1, m1_S2, m1_L1, m1_L2, identical in the three versions):
 *  - a short of 2.0921 at 47064 whose margin call level (47431) is below the bar's high 47478, with a long stop entry of 0.01 at
 *    47314.94 (or 47459.36, past the level) on the way up to it: the short closes whole at the stop and a long of 0.01 opens;
 *    no margin call;
 *  - a long of 4.62722 at 42883.94 (margin 50%) with a short stop entry on the way down to the low 42507: the same, at the stop.
 * The engine called the position at the extreme first, then filled the entry at a price the path had left behind.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });
const flat = (i: number) => bar(i, 100, 100, 100, 100);

function run(v: number, body: string, last: Candle) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  const c = s.compile(`//@version=${v}\nstrategy("t", initial_capital = 1000, margin_long = 50, margin_short = 100, default_qty_type = strategy.fixed, default_qty_value = 1)\n${body}`);
  expect(c.errors).toEqual([]);
  expect(s.runHistory([flat(0), flat(1), flat(2), last]).errors).toEqual([]);
  const ctx = (s as any).ctx;
  return { trades: ctx.trades.map((t: any) => [t.entryId, t.qty, t.entryPrice, t.exitPrice, t.exitId, t.exitComment ?? ""]), size: ctx.position.size };
}

describe.each([4, 5, 6])("v%i pending entry before the adverse extreme", (v) => {
  // 9 short at 100 on 1000 of equity is called at the high 110; the bar goes open, high, low, close (the high is nearer)
  const short = `if bar_index == 1\n    strategy.entry("S", strategy.short, qty = 9)\nif bar_index == 2\n    strategy.entry("L", strategy.long, qty = 1, stop = STOP)\n`;
  it("a long stop reached on the way up reverses the short, no margin call", () => {
    const r = run(v, short.replace("STOP", "102"), bar(3, 100, 110, 80, 105));
    expect(r.trades).toEqual([["S", 9, 100, 102, "L", ""]]);
    expect(r.size).toBe(1);
  });
  it("so does one close to the high", () => {
    const r = run(v, short.replace("STOP", "109"), bar(3, 100, 110, 80, 105));
    expect(r.trades).toEqual([["S", 9, 100, 109, "L", ""]]);
    expect(r.size).toBe(1);
  });
  // 18 long at 100 with margin 50% is called at the low 85; the low is nearer the open
  it("a short stop reached on the way down reverses the long, no margin call", () => {
    const r = run(v, `if bar_index == 1\n    strategy.entry("L", strategy.long, qty = 18)\nif bar_index == 2\n    strategy.entry("S", strategy.short, qty = 1, stop = 98)\n`, bar(3, 100, 130, 85, 105));
    expect(r.trades).toEqual([["L", 18, 100, 98, "S", ""]]);
    expect(r.size).toBe(-1);
  });
});

/**
 * The other order of the same bar: an entry the path reaches only AFTER the adverse extreme (a limit on the way back) fills after the
 * margin call (TradingView, v4, v5 and v6, vprobe-pr41-margin/bc m1c_S, m1c_L): the short of 2.0921 is called 0.0164 at the high
 * 47478, then the long limit of 0.01 at 47130.14 closes the 2.0757 left and opens 0.0264 (0.01 + 2.0921 - 2.0757, which floating
 * point makes 0.026399999999999996: the opening part is the size placed plus the position then, less what is held).
 */
describe.each([4, 5, 6])("v%i pending entry after the adverse extreme", (v) => {
  it("margin call first, the placed reversal after it", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT" } as any);
    const cur = v === 4 ? "" : ", currency = currency.USDT";
    const c = s.compile(`//@version=${v}
strategy("t", overlay = true, initial_capital = 100000, margin_long = 100, margin_short = 100, default_qty_type = strategy.fixed, default_qty_value = 1${cur})
if bar_index == 0
    strategy.entry("S", strategy.short, qty = 2.0921)
if bar_index == 1
    strategy.entry("L", strategy.long, qty = 0.01, limit = 47130.14)
`);
    expect(c.errors).toEqual([]);
    const rows = [[47047.99, 47214.27, 46890.22, 47063.99], [47064, 47380, 47020.58, 47245.06], [47245.06, 47478, 46861.99, 47024.46]];
    expect(s.runHistory(rows.map((r, i) => bar(i, r[0], r[1], r[2], r[3]))).errors).toEqual([]);
    const ctx = (s as any).ctx;
    expect(ctx.trades.map((t: any) => [t.entryId, t.qty, t.entryPrice, t.exitPrice, t.exitComment ?? t.exitId])).toEqual([
      ["S", 0.0164, 47064, 47478, "Margin call"],
      ["S", 2.0757, 47064, 47130.14, "L"],
    ]);
    expect(ctx.position.size).toBe(0.0264);
  });
});
