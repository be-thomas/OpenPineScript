/**
 * strategy.exit trailing-stop tick rules, from TradingView captures (trades stream 2026-12):
 *   trail_offset is truncated to whole ticks             2de6ccc7 (TV 59827.29, engine 59827.31), 1df0e1dd
 *   the activation level is on the tick away from entry  847cd9ca (level 68502.43792 fills at 68502.43)
 *   an na trail_offset is 0, and a zero-offset trail fills the moment its activation is touched
 *                                                        8f9ccaa7, 6d4ac6bf, 1d0087e7 (exit at entry - 100 ticks)
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function exitOf(exitArgs: string, candles: Candle[]): number {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  const c = s.compile(`//@version=6
strategy("t", default_qty_type = strategy.fixed, default_qty_value = 1)
if bar_index == 2
    strategy.entry("S", strategy.short)
    strategy.exit("X", "S", ${exitArgs})
`);
  expect(c.errors).toEqual([]);
  s.runHistory(candles);
  const t = (s as any).ctx.trades;
  expect(t.length).toBe(1);
  return t[0].exitPrice;
}

// bars 0-2 flat at 1000 (the short fills at bar 3's open 1000); bar 3 drops to 990; bar 4 rallies to 1010
const bars = (b3: Candle, b4: Candle): Candle[] => [bar(0, 1000, 1000, 1000, 1000), bar(1, 1000, 1000, 1000, 1000), bar(2, 1000, 1000, 1000, 1000), b3, b4, bar(5, 1005, 1005, 1005, 1005)];

describe("strategy.exit trailing stop ticks", () => {
  it("trail_offset is truncated to whole ticks (2de6ccc7)", () => {
    const x = exitOf("trail_points = 100.7, trail_offset = 1234.9",
      bars(bar(3, 1000, 1000, 990, 990), bar(4, 990, 1010, 990, 1005)));
    // low since activation 990 + 1234 ticks = 1002.34 (not 1002.349 -> 1002.35)
    expect(x).toBe(1002.34);
  });

  it("the activation level is on the tick away from the entry (847cd9ca)", () => {
    // 100.1 ticks below 1000 is 998.999: the tick below it is 998.99 (rounding to the nearest would be 999.00)
    const x = exitOf("trail_points = 100.1", bars(bar(3, 1000, 1000, 998, 999), bar(4, 999, 1000, 999, 999)));
    expect(x).toBe(998.99);
  });

  it("an na trail_offset fills at the activation level on the first bar that touches it (8f9ccaa7)", () => {
    // the path O -> H -> L -> C never comes back up to 999: TradingView fills there anyway
    const x = exitOf("trail_points = 100, trail_offset = na", bars(bar(3, 1000, 1000, 990, 990), bar(4, 990, 990, 990, 990)));
    expect(x).toBe(999);
  });
});
