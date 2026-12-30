/**
 * The margin call along the bar's path. TradingView captures (trades stream 2026-12):
 *   637c71f5 2026-10-07 02:00, path O -> H -> L: a short of 1.19 is called 0.02 at the HIGH, before the
 *            take-profit on the way down closes the remaining 1.17
 *   60018997 2026-12-08 15:00: a position carried into the bar is checked at the OPEN first
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function run(src: string, candles: Candle[]): any[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.01 } as any);
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  s.runHistory(candles);
  return (s as any).ctx.trades;
}

describe("margin call timing", () => {
  it("is called at the adverse extreme before a take-profit later on the path (637c71f5)", () => {
    // short 9 at 100 with 1000 of capital (margin 100%); the bar O 100 H 110 L 89 runs O -> H -> L
    // (the high nearer the open; L 90 would be a tie, which takes the low first: path_equal_extremes_low_first_tv)
    const src = `//@version=6
strategy("t", initial_capital = 1000, default_qty_type = strategy.fixed, default_qty_value = 9)
if bar_index == 1
    strategy.entry("S", strategy.short)
    strategy.exit("X", "S", limit = 92)
`;
    const t = run(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 100, 100, 100), bar(3, 100, 110, 89, 95), bar(4, 95, 95, 95, 95)]);
    // 100% margin: at 110 the funds are 1000 - 90 - 990 = -80, so 4 * trunc(80 / 110 / 0.01) * 0.01 = 2.88 contracts
    expect(t.map((x: any) => [x.qty, x.exitComment ?? x.exitId, x.exitPrice, x.exitBarIndex])).toEqual([
      [2.88, "Margin call", 110, 3], [6.12, "X", 92, 3],
    ]);
  });

  it("a position carried into the bar is checked at the open first (60018997)", () => {
    // short 9 at 100, carried; bar 3 gaps up: O 108 H 120 L 108 (path O -> H). Funds at the open 1000 - 72 - 972 = -44:
    // 4 * 0.40 = 1.6 contracts are called at 108, then more at the high
    const src = `//@version=6
strategy("t", initial_capital = 1000, default_qty_type = strategy.fixed, default_qty_value = 9)
if bar_index == 1
    strategy.entry("S", strategy.short)
`;
    const t = run(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 100, 100, 100), bar(3, 108, 120, 108, 110), bar(4, 110, 110, 110, 110)]);
    expect(t[0].qty).toBe(1.6);
    expect(t[0].exitPrice).toBe(108);
    expect(t[1].exitPrice).toBe(120);
  });
});
