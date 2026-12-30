/**
 * An entry keeps the point of the bar's path it filled at (`fillPoint`), apart from `exAt`, the point its excursion
 * has been measured to: a later exit on the same bar moves `exAt` forward, and the margin check of a fresh entry
 * (V4Broker.checkMarginCall) has to start from where the entry filled.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

describe.each([4, 5, 6])("v%i entry fill point", (v) => {
  it("stays where the entry filled when another trade's exit later on the path moves exAt", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    const c = s.compile(`//@version=${v}
strategy("t", initial_capital = 100000, pyramiding = 2, margin_long = 100, margin_short = 100, default_qty_type = strategy.fixed, default_qty_value = 1)
if bar_index == 1
    strategy.entry("A", strategy.long)
if bar_index == 2
    strategy.entry("B", strategy.long, stop = 102)
    strategy.exit("xa", "A", stop = 95)
`);
    expect(c.errors).toEqual([]);
    // bar 3 goes open, high, low, close: B fills at 102 on the way up (0.2 of the way to the high), A is stopped at 95 on the way down (1.5)
    expect(s.runHistory([bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 100, 100, 100), bar(3, 100, 110, 80, 105)]).errors).toEqual([]);
    const ctx = (s as any).ctx;
    expect(ctx.trades.map((t: any) => [t.entryId, t.exitPrice])).toEqual([["A", 95]]);
    const [b] = ctx.position.entries;
    expect(b.id ?? b.entryId).toBe("B");
    expect(b.fillPoint).toBeCloseTo(0.2, 6);
    expect(b.exAt).toBeGreaterThan(1.5); // carried on past A's exit (to the close)
  });
});
