/**
 * A trailing stop re-issued every bar (TradingView, v3 to v6, with and without process_orders_on_close;
 * probes dev-docs/tv-parity/_probes/vprobe-trades-2026-12/trail, captures b2-out/{16_v3,17_v4,18_v4_pooc,19_v5,20_v6,21_v6_pooc}_trail:
 * 43 closed trades each):
 *  - `trail_offset` is read again on every call, truncated to whole ticks;
 *  - a call with a different `trail_price` restarts the trail (activation and peak); the same one lets the peak carry on;
 *  - an activation level the close has already reached makes the trail active at once, with the peak at that close.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function run(v: number, trailPrice: string, candles: Candle[], offset = "250.7"): any[] {
  const when = (cond: string, call: string) => v >= 6 ? `if ${cond}\n    ${call}\n` : `${call.replace(/\)$/, `, when = ${cond})`)}\n`;
  const src = `//@version=${v}\nstrategy("t", overlay = true)\n` +
    when("strategy.position_size == 0", 'strategy.entry("L", strategy.long, qty = 1)') +
    when("strategy.position_size > 0", `strategy.exit("T", "L", trail_price = ${trailPrice}, trail_offset = ${offset})`);
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  return (s as any).ctx.trades.map((t: any) => [t.entryPrice, t.exitPrice]);
}

describe("a trail re-issued every bar", () => {
  for (const v of [3, 4, 5, 6]) {
    it(`v${v}: an activation level the close has reached is active at once, the offset truncated to ticks`, () => {
      // long at 100; at the close of 100 the call has trail_price = close, trail_offset = 250.7 ticks (2.50): peak 100,
      // stop 97.50. The next bar (O 99.99 H 108 L 95, low first) is stopped out on the way down.
      const r = run(v, "close", [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 99.99, 108, 95, 100)]);
      expect(r[0]).toEqual([100, 97.5]);
    });

    it(`v${v}: a different trail_price restarts the peak, the same one carries it on`, () => {
      const bars = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 105, 100, 104), bar(3, 104, 104, 100, 100)];
      // trail_price = close: the call on bar 2 (close 104) restarts the trail at 104, so its stop is 101.50 on bar 3
      expect(run(v, "close", bars)[0]).toEqual([100, 101.5]);
      // a constant trail_price: the peak of bar 2's high (105) carries on and its stop 102.50 is hit on bar 3
      expect(run(v, "100", bars)[0]).toEqual([100, 102.5]);
    });
  }
});

describe("a trail re-issued every bar, TradingView's probe captures", () => {
  for (const cap of ["b2-out/16_v3_trail", "b2-out/17_v4_trail", "b2-out/18_v4_trail_pooc", "b2-out/19_v5_trail", "b2-out/20_v6_trail", "b2-out/21_v6_trail_pooc"]) {
    const dir = probeDir(cap);
    if (!dir) { it.skip(`${cap} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`${cap}: TradingView's 43 closed trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      const mine = runProbe(dir).trades;
      expect(tv).toHaveLength(43);
      expect(mine.map(t => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice])).toEqual(tv.map(t => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice]));
    });
  }
});
