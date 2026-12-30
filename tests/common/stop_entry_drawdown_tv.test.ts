/**
 * Per-trade drawdown of a stop entry (TradingView, v2 to v6; probes vprobe-final1-2026-12 dd/ and the stopsz captures):
 * the entry fill point itself is not a sample. The drawdown is the largest adverse open P&L, entry fee included, over the
 * path points after the fill, clamped at 0 (so a trade that never trades below its entry shows 0, not the entry fee).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function trade(exitOpen: number, exitLow: number): any {
  // bar 1: O 100 H 105 L 99.5 C 104, path O, L, H, C; the stop at 101 fills on the leg up from the low
  const src = `//@version=6
strategy("t", overlay = true, commission_type = strategy.commission.percent, commission_value = 1)
if bar_index == 0
    strategy.entry("L", strategy.long, qty = 1, stop = 101)
if bar_index == 1
    strategy.close_all()
`;
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  const r = s.runHistory([bar(0, 100, 100, 100, 100), bar(1, 100, 105, 99.5, 104), bar(2, exitOpen, exitOpen + 1, exitLow, exitOpen), bar(3, exitOpen, exitOpen, exitOpen, exitOpen)]);
  expect(r.errors).toEqual([]);
  return (s as any).ctx.trades[0];
}

describe("drawdown of a stop-entry trade", () => {
  it("never trades below the entry: drawdown 0, run-up unchanged", () => {
    const t = trade(103, 103);
    expect(t.entryPrice).toBe(101);
    expect(t.exitPrice).toBe(103);
    expect(t.runup).toBeCloseTo(2.99, 8);
    expect(t.drawdown).toBe(0);
  });

  it("stays above the entry less than the fee: drawdown is the fee less the cushion", () => {
    const t = trade(101.5, 101.5);
    expect(t.runup).toBeCloseTo(2.99, 8);
    expect(t.drawdown).toBeCloseTo(0.51, 8);
  });
});
