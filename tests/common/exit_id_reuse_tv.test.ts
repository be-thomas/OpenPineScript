/**
 * One exit id reused across entries: `strategy.exit(id, from_entry = E, ...)` is a separate order for each
 * (id, from_entry) pair, with its own levels, whatever the call order (TradingView, v3 to v6: probes
 * dev-docs/tv-parity/_probes/vprobe-trades-2026-12/xreuse, captures b2-out/{11_v3,12_v4,13_v5}_xreuse and
 * b3-out/{12_v6_xreuse_cap,13_v6_xreuse_pooc_cap}). `strategy.cancel(id)` cancels every variant.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

function script(v: number, exits: string[], extra = ""): string {
  const when = (cond: string, call: string) => v >= 6 ? `if ${cond}\n    ${call}\n` : `${call.replace(/\)$/, `, when = ${cond})`)}\n`;
  return `//@version=${v}\nstrategy("t", overlay = true, pyramiding = 3, initial_capital = 1000000)\n` +
    when("strategy.position_size == 0", 'strategy.entry("A", strategy.long, qty = 1)') +
    when("strategy.position_size == 0", 'strategy.entry("B", strategy.long, qty = 2)') +
    when("strategy.position_size == 0", 'strategy.entry("C", strategy.long, qty = 3)') +
    exits.map(e => when("strategy.position_size > 0", e)).join("") + extra;
}
const exitOf = (e: string, k: number) => `strategy.exit("X", "${e}", limit = close * ${k}, stop = close * 0.97)`;
const A = exitOf("A", 1.002), B = exitOf("B", 1.004), C = exitOf("C", 1.006);
const candles = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 101, 99.9, 100)];

function run(src: string): any[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  return (s as any).ctx.trades.map((t: any) => [t.entryId, t.qty, t.exitPrice, t.exitId]);
}

describe("an exit id reused across entries keeps one order per from_entry", () => {
  for (const v of [3, 4, 5, 6]) {
    for (const [name, order] of [["A, B, C", [A, B, C]], ["C, B, A", [C, B, A]]] as const) {
      it(`v${v}: called ${name}, A, B and C exit at their own limits, in three rows`, () => {
        expect(run(script(v, [...order]))).toEqual([["A", 1, 100.2, "X"], ["B", 2, 100.4, "X"], ["C", 3, 100.6, "X"]]);
      });
    }
    it(`v${v}: strategy.cancel(id) cancels every from_entry variant`, () => {
      const cancel = v >= 6 ? 'if strategy.position_size > 0\n    strategy.cancel("X")\n' : 'strategy.cancel("X", when = strategy.position_size > 0)\n';
      expect(run(script(v, [A, B, C], cancel))).toEqual([]);
    });
  }
});

describe("exit id reuse, TradingView's probe captures", () => {
  for (const cap of ["b2-out/11_v3_xreuse", "b2-out/12_v4_xreuse", "b2-out/13_v5_xreuse", "b3-out/12_v6_xreuse_cap", "b3-out/13_v6_xreuse_pooc_cap"]) {
    const dir = probeDir(cap);
    if (!dir) { it.skip(`${cap} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`${cap}: TradingView's 9 trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      const mine = runProbe(dir).trades;
      expect(tv).toHaveLength(9);
      expect(mine.map(t => [t.entryId, t.qty, t.exitPrice, t.exitTime])).toEqual(tv.map(t => [t.entryId, t.qty, t.exitPrice, t.exitTime]));
    });
  }
});
