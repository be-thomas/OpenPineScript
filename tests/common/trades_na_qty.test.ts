/**
 * An explicit na qty is the default size, for market, limit/stop and strategy.order placements, and the
 * supertrend is 0 (not na) on bar 0, so a size built from it is 0 there. TradingView probe
 * _probes/trades-2026-12/naqty-v6 (default cash 1000: a series na qty, a literal qty = na and an omitted qty
 * all fill the default; ta.supertrend(4.6, 92) logs s=0 d=1 on bar 0, s=NaN on bars 1-2), captures 58ea1ef5
 * (v4, fixed 1, 271 trades of qty 1) and 53adbb2b.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({
  time: Date.UTC(2020, 0, 1) + i * 86_400_000, open: 100, high: 101, low: 99, close: 100, volume: 1,
}));
function run(src: string, n = 30): any {
  const s = new Session();
  const c = s.compile(src);
  if (c.errors.length) throw new Error(c.errors[0].message);
  return s.runHistory(mk(n));
}

describe("qty = na is the default size", () => {
  const body = (call: string) => `//@version=4
strategy("t", default_qty_type=strategy.fixed, default_qty_value=3, pyramiding=3)
n = bar_index
float z = na
if n == 10
    ${call}
if n == 15
    strategy.close_all()
`;
  for (const [name, call] of [
    ["entry", 'strategy.entry("L", strategy.long, qty=na)'],
    ["entry series", 'strategy.entry("L", strategy.long, qty=z)'],
    ["order", 'strategy.order("L", strategy.long, qty=na)'],
    ["limit entry", 'strategy.entry("L", strategy.long, qty=na, limit=close + 1)'],
  ]) {
    it(`${name}: one trade of the default 3`, () => {
      const r = run(body(call));
      expect(r.errors).toEqual([]);
      expect(r.trades.map((t: any) => t.qty)).toEqual([3]);
    });
  }
});

describe("ta.supertrend on bar 0", () => {
  it("is 0 on bar 0 and na after", () => {
    const r = run(`//@version=6
strategy("t")
[s, d] = ta.supertrend(4.6, 5)
if bar_index < 3
    log.info("b={0} s={1}", bar_index, s)
`, 5);
    const logs = (r.logs ?? []).map((l: any) => String(l.message ?? l));
    expect(logs[0]).toMatch(/s=0$/);
    expect(logs[1]).not.toMatch(/s=0$/);
  });
});
