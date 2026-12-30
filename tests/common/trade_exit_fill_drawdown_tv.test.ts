/**
 * A closed trade's exit fill is the last point of its path (TradingView, v2 to v6): a trade whose entry and exit fill at the
 * same path point still shows the slipped loss as its drawdown, not 0.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function run(version: number): any {
  const src = `//@version=${version}
strategy("x", slippage=2)
if ${version >= 4 ? "bar_index" : "n"} == 2
    strategy.entry("S", strategy.short, qty=1, limit=100)
    strategy.exit("X", "S", stop=100.001)
`;
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  const r = s.runHistory([0, 1, 2, 3, 4, 5].map(i => i === 3 ? bar(i, 99, 101, 98, 100.5) : bar(i, 100, 100, 100, 100)));
  expect(r.errors).toEqual([]);
  return (s as any).ctx.trades[0];
}

describe("drawdown of a trade closed at its entry's own path point", () => {
  for (const v of [2, 3, 4, 5, 6]) {
    it(`v${v}: reports the slipped loss`, () => {
      const t = run(v);
      expect(t.entryPrice).toBe(100);
      expect(t.exitPrice).toBeCloseTo(100.03, 8);
      // the stop 100.001 rounds to 100.00 and fills 2 ticks of slippage worse; main reported 0.03
      expect(t.drawdown).toBeCloseTo(0.03, 8);
      expect(t.drawdown).toBeGreaterThan(0);
    });
  }
});
