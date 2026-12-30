/**
 * strategy.close_all acts only on the position it saw when it was placed. TradingView probe
 * _probes/trades-2026-12/dup-close (v5, 1h; 30 trades in 3 phases, each repeated with the same fill bars):
 *   A  close_all(); entry("S", short); close_all()    -> long closes at the next open, the short stays
 *   B  entry("S2", short); close_all()                -> the short reversal fills first, close_all leaves it
 *   C  close_all(); entry("S3", short)                -> long closes, the short stays
 * and captures 24cf6dc6 (v2) / c1777a00: an entry queued on the bar of a close_all stays open, a close_all
 * placed while flat closes nothing.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bars = (n: number): Candle[] => Array.from({ length: n }, (_, i) => {
  const o = 100 + i;
  return { time: T0 + i * 3600000, open: o, high: o + 1, low: o - 1, close: o, volume: 1 };
});
function trades(src: string, n: number): Array<[string, number, number, string | undefined]> {
  const s = new Session();
  const c = s.compile(src);
  if (c.errors.length) throw new Error(c.errors[0].message);
  s.runHistory(bars(n));
  return (s as any).ctx.trades.map((t: any) => [t.direction, t.entryBarIndex, t.exitBarIndex, t.entryId]);
}

describe("strategy.close_all placement", () => {
  it("dup-close probe: the long closes, the reversal stays open until the next close_all", () => {
    const src = `//@version=5
strategy("dup-close", pyramiding=0, default_qty_type=strategy.fixed, default_qty_value=1)
n = last_bar_index - bar_index
ph = n % 40
if ph == 31 or ph == 11 or ph == 21
    strategy.entry("L", strategy.long, qty=1)
if ph == 30
    strategy.close_all()
    strategy.entry("S", strategy.short, qty=1)
    strategy.close_all()
if ph == 10
    strategy.entry("S2", strategy.short, qty=1)
    strategy.close_all()
if ph == 20
    strategy.close_all()
    strategy.entry("S3", strategy.short, qty=1)
if ph == 25 or ph == 5 or ph == 15
    strategy.close_all()
`;
    expect(trades(src, 41)).toEqual([
      ["long", 10, 11, "L"], ["short", 11, 16, "S"],
      ["long", 20, 21, "L"], ["short", 21, 26, "S3"],
      ["long", 30, 31, "L"], ["short", 31, 36, "S2"],
    ]);
  });

  it("an entry queued on the bar of a close_all stays open (24cf6dc6)", () => {
    const src = `//@version=4
strategy("t", pyramiding=5, default_qty_type=strategy.fixed, default_qty_value=1)
if bar_index == 2
    strategy.entry("L", strategy.long)
if bar_index == 5
    strategy.entry("L", strategy.long)
    strategy.close_all()
`;
    // the first long closes at bar 6's open; the second, placed on the same bar, is still open
    expect(trades(src, 12)).toEqual([["long", 3, 6, "L"]]);
  });

  it("placed while flat it closes nothing, even when an entry fills first", () => {
    const src = `//@version=4
strategy("t", default_qty_type=strategy.fixed, default_qty_value=1)
if bar_index == 2
    strategy.close_all()
    strategy.entry("L", strategy.long)
`;
    const s = new Session();
    s.compile(src);
    s.runHistory(bars(8));
    expect((s as any).ctx.trades).toEqual([]);
    expect((s as any).ctx.position.size).toBe(1);
  });
});

describe("a reversal stop keeps its size after a market close at the open (84465540)", () => {
  it("long stop qty 1 placed against a short 1 with close_all opens 2", () => {
    const src = `//@version=4
strategy("t", pyramiding=0, default_qty_type=strategy.fixed, default_qty_value=1)
if bar_index == 1
    strategy.entry("S", strategy.short)
if bar_index == 4
    strategy.entry("L", strategy.long, qty=1, stop=close + 0.5)
    strategy.close_all()
`;
    // bar 5 opens at 105, above the stop 104.5: close_all closes the short at the open,
    // then the stop (through at the open) fills the size it was placed with: 1 + the short's 1
    const s = new Session();
    s.compile(src);
    s.runHistory(bars(9));
    expect((s as any).ctx.trades.map((t: any) => [t.direction, t.qty])).toEqual([["short", 1]]);
    expect((s as any).ctx.position.size).toBe(2);
  });
});
