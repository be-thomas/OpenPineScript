/**
 * Order semantics from the trades stream (2026-12), each from a TradingView probe or capture:
 *   _probes/trades-2026-12/pooc-entry-breach   a stop/limit entry already through the close fills at that close (pooc)
 *   _probes/trades-2026-12/pyr-stops, pyr-placed   pyramiding judges one bar's stop entries against the bar-start position
 *   c7259ec6   two same-id market entries on one bar are one order
 *   8698feec   a stop entry placed beside a queued close_all is not blocked by pyramiding (v3)
 *   bd10b4f3   an entry of qty 0 against the opposite position closes it
 *   7cd9d9f4 / 7515f3c1 (v3 strategy.long as `when`), 63de2571 (v5 close(id, "comment")),
 *   dfb3d915 (allow_entry_in does not bind strategy.order), 1541308e (cancel_all(when))
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
// bar i opens at 100 + i, closes 0.5 above its open, and spans open - 1 .. close + 1
const bars = (n: number): Candle[] => Array.from({ length: n }, (_, i) => {
  const o = 100 + i;
  return { time: T0 + i * 3600000, open: o, high: o + 1.5, low: o - 1, close: o + 0.5, volume: 1 };
});
function run(src: string, candles = bars(12)): any {
  const s = new Session();
  const c = s.compile(src);
  if (c.errors.length) throw new Error(c.errors[0].message);
  const r = s.runHistory(candles);
  return { r, ctx: (s as any).ctx, trades: (s as any).ctx.trades };
}
const head = (v: number, extra = "") => `//@version=${v}\nstrategy("t", default_qty_type = strategy.fixed, default_qty_value = 1${extra})\n`;

describe("process_orders_on_close: a stop/limit entry through the close fills at that close", () => {
  const cases: Array<[string, string, string, number]> = [
    ["short stop above the high", "strategy.entry(\"SS\", strategy.short, stop = high + 50)", "short", 103.5],
    ["long limit above the close", "strategy.entry(\"LL\", strategy.long, limit = close + 50)", "long", 103.5],
    ["long stop below the low", "strategy.entry(\"LS\", strategy.long, stop = low - 50)", "long", 103.5],
    ["short limit below the close", "strategy.entry(\"SL\", strategy.short, limit = close - 50)", "short", 103.5],
  ];
  for (const [name, order, dir, px] of cases) {
    it(name, () => {
      const x = run(head(5, ", process_orders_on_close = true") + `if bar_index == 3\n    ${order}\nif bar_index == 8\n    strategy.close_all()\n`);
      expect(x.trades.length).toBe(1);
      expect([x.trades[0].direction, x.trades[0].entryBarIndex, x.trades[0].entryPrice]).toEqual([dir, 3, px]);
    });
  }
});

describe("pyramiding and stop entries on one bar", () => {
  it("two long stops placed while flat both fill with pyramiding = 0 (pyr-stops)", () => {
    // E1 is already through the market (fills at the next open), E2 is reached later on that bar
    const x = run(head(5, ", pyramiding = 0") + `if bar_index == 3\n    strategy.entry("E1", strategy.long, stop = close * 0.999)\n    strategy.entry("E2", strategy.long, stop = close + 0.2)\nif bar_index == 8\n    strategy.close_all()\n`);
    expect(x.trades.map((t: any) => [t.entryId, t.entryBarIndex])).toEqual([["E1", 4], ["E2", 4]]);
  });

  it("a stop placed with a market entry is refused once the market order has filled (pyr-placed)", () => {
    const x = run(head(5, ", pyramiding = 0") + `if bar_index == 3\n    strategy.entry("E1", strategy.long)\n    strategy.entry("E2", strategy.long, stop = close + 0.2)\nif bar_index == 8\n    strategy.close_all()\n`);
    expect(x.trades.map((t: any) => t.entryId)).toEqual(["E1"]);
  });

  it("two same-id market entries on one bar are one order (c7259ec6)", () => {
    const x = run(head(6, ", pyramiding = 5") + `if bar_index == 3\n    strategy.entry("Buy", strategy.long)\n    strategy.entry("Buy", strategy.long)\nif bar_index == 8\n    strategy.close_all()\n`);
    expect(x.trades.map((t: any) => t.qty)).toEqual([1]);
  });

  it("v3: a stop entry placed beside a queued close_all is not blocked by pyramiding (8698feec)", () => {
    const x = run(head(3) + `if n == 2\n    strategy.entry("S", strategy.short)\nif n == 6\n    strategy.cancel_all()\n    strategy.close_all()\n    strategy.entry("S2", strategy.short, stop = close - 0.2)\nif n == 10\n    strategy.close_all()\n`);
    // S closes at bar 7's open; S2's stop (below the close 106.5 ... the bar's low) fills later that bar
    expect(x.trades.map((t: any) => [t.entryId, t.entryBarIndex, t.exitBarIndex])).toEqual([["S", 3, 7], ["S2", 7, 11]]);
  });
});

describe("small order semantics", () => {
  it("an entry of qty 0 against the opposite position closes it (bd10b4f3)", () => {
    const x = run(head(4) + `if bar_index == 2\n    strategy.entry("L", strategy.long)\nif bar_index == 5\n    strategy.entry("Short", strategy.short, qty = 0)\n`);
    expect(x.trades.map((t: any) => [t.direction, t.entryBarIndex, t.exitBarIndex])).toEqual([["long", 3, 6]]);
    expect(x.ctx.position.size).toBe(0);
  });

  it("v3: strategy.long / strategy.short as `when` are true / false (7cd9d9f4)", () => {
    const x = run(head(3) + `if n == 2\n    strategy.entry("Buy", strategy.long)\nif n == 5\n    strategy.close("Buy", strategy.long)\nif n == 8\n    strategy.entry("Buy", strategy.long)\nif n == 10\n    strategy.close("Buy", strategy.short)\n`);
    // the true `when` closes at bar 6's open; the false one never closes the second long
    expect(x.trades.map((t: any) => [t.entryBarIndex, t.exitBarIndex])).toEqual([[3, 6]]);
    expect(x.ctx.position.size).toBe(1);
  });

  it('v5: strategy.close(id, "comment") closes with that comment (63de2571)', () => {
    const x = run(head(5) + `if bar_index == 2\n    strategy.entry("Short", strategy.short)\nif bar_index == 5\n    strategy.close("Short", "Short TP")\n`);
    expect(x.trades.map((t: any) => [t.exitBarIndex, t.exitComment])).toEqual([[6, "Short TP"]]);
  });

  it("allow_entry_in does not bind strategy.order (dfb3d915)", () => {
    const x = run(head(3) + `strategy.risk.allow_entry_in(strategy.direction.short)\nif n == 2\n    strategy.order("buy", strategy.long)\nif n == 5\n    strategy.order("sell", strategy.short)\n`);
    expect(x.ctx.position.size).toBe(0);
    expect(x.trades.map((t: any) => [t.direction, t.entryId])).toEqual([["long", "buy"]]);
  });

  it("cancel_all(when) cancels only on the bars it is true (1541308e)", () => {
    const src = (when: string) => head(3) + `if n == 2\n    strategy.entry("L", strategy.long, stop = close + 0.2)\nstrategy.cancel_all(when = ${when})\nif n == 9\n    strategy.close_all()\n`;
    expect(run(src("n > 100")).trades.length).toBe(1);
    expect(run(src("n == 2")).trades.length).toBe(0);
  });
});
