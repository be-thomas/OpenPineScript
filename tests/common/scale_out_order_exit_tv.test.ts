/**
 * A same-bar `strategy.order` scale-out and a breached `strategy.exit` (TradingView, v4 to v6, with and without
 * process_orders_on_close: probes dev-docs/tv-parity/_probes/vprobe-trades-2026-12/scale3 and scale4, captures
 * b4-out and b5-out, and scale2, b3-out/14-16). Long A 1, B 2 and C 4; on one bar `order("so", short, q)` and
 * `exit("xs", stop = high * 2)`, in either call order:
 *  - the order fills first, oldest trade first;
 *  - exit called BEFORE the order: each unit is re-sized to what its trade holds after the fill, a unit left at nothing is dropped,
 *    the unit of the trade the order cut partly goes last; no reversal;
 *  - exit called AFTER the order: each unit sells min(what its trade held at the call, the position the order left), also when
 *    its trade is closed, and what is beyond the position opens a short per unit named by the exit id; an order
 *    that flattened the position leaves the exit nothing.
 * Rows are "entry id, qty, exit signal"; the shorts the exit opened close later (close_all).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const candles: Candle[] = Array.from({ length: 10 }, (_, i) => ({ time: T0 + i * 3600000, open: 100, high: 101, low: 99, close: 100, volume: 1 }));

function rows(version: number, pooc: boolean, q: number, exitFirst: boolean): string[] {
  const so = `    strategy.order("so", strategy.short, qty = ${q})\n`;
  const xs = '    strategy.exit("xs", stop = high * 2)\n';
  const src = `//@version=${version}\nstrategy("t", overlay = true, pyramiding = 4, initial_capital = 10000000${pooc ? ", process_orders_on_close = true" : ""})\n` +
    'if bar_index == 0\n    strategy.entry("A", strategy.long, qty = 1)\n' +
    'if bar_index == 1\n    strategy.entry("B", strategy.long, qty = 2)\n' +
    'if bar_index == 2\n    strategy.entry("C", strategy.long, qty = 4)\n' +
    `if bar_index == 4\n${exitFirst ? xs + so : so + xs}` +
    'if bar_index == 7\n    strategy.cancel_all()\n    strategy.close_all()\n';
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  return (s as any).ctx.trades.map((t: any) => `${t.entryId} ${t.qty} ${t.exitId}`);
}

// "A1o" is a row of the order (exit signal so), "A1" a row of the exit (xs), "S1" a short the exit opened (entry id xs).
// "O1" is a short the order opened (entry id so).
const expand = (spec: string): string[] => spec.split(" ").map(r => {
  const m = /^([ABCSO])([\d.]+)(o?)$/.exec(r)!;
  const [, id, qty, o] = m;
  if (id === "S") return `xs ${qty} Close position order`;
  if (id === "O") return `so ${qty} Close position order`;
  return `${id} ${qty} ${o ? "so" : "xs"}`;
});

const AFTER: Record<number, string> = {
  0.5: "A0.5o A0.5 B0.5 B1.5 C0.5 C3.5 S0.5",
  1: "A1o B1 B1 C1 C3 S1",
  1.5: "A1o B0.5o B1 B0.5 C1.5 C2.5 S1.5",
  2.5: "A1o B1.5o B0.5 C0.5 C2 C1.5 S2.5",
  3: "A1o B2o C1 C2 C1 S3",
  4: "A1o B2o C1o C1 C2 S3",
  5: "A1o B2o C2o C1 C1 S1 S2",
  6: "A1o B2o C3o C1 S1 S1",
  7: "A1o B2o C4o",
  8: "A1o B2o C4o O1",
  10: "A1o B2o C4o O3",
};
const BEFORE: Record<number, string> = {
  0.5: "A0.5o A0.5 B1.5 B0.5 C3.5 C0.5",
  1: "A1o B2 C4",
  1.5: "A1o B0.5o B1.5 C2.5 C1.5",
  2.5: "A1o B1.5o B0.5 C3.5 C0.5",
  3: "A1o B2o C4",
  4: "A1o B2o C1o C3",
  5: "A1o B2o C2o C2",
  6: "A1o B2o C3o C1",
  7: "A1o B2o C4o",
  8: "A1o B2o C4o O1",
  10: "A1o B2o C4o O3",
};

describe("strategy.order and a breached strategy.exit on one bar", () => {
  for (const v of [4, 5, 6]) {
    for (const pooc of [false, true]) {
      for (const [name, table, exitFirst] of [["exit after the order", AFTER, false], ["exit before the order", BEFORE, true]] as const) {
        for (const q of Object.keys(table).map(Number)) {
          it(`v${v}${pooc ? " pooc" : ""}: ${name}, q = ${q}`, () => {
            expect(rows(v, pooc, q, exitFirst)).toEqual(expand(table[q]));
          });
        }
      }
    }
  }
});

describe("scale-out probe captures with a breached exit (vprobe-trades-2026-12)", () => {
  const caps: Array<[string, number, number]> = [
    // [capture, trades, pnl sum]
    ...["01_v4_scale3", "03_v5_scale3", "05_v6_scale3"].map(c => [`b4-out/${c}`, 51, -11514.61] as [string, number, number]),
    ...["02_v4_scale3_pooc", "04_v5_scale3_pooc", "06_v6_scale3_pooc"].map(c => [`b4-out/${c}`, 51, -11514.72] as [string, number, number]),
    ...["01_v4_scale4", "03_v5_scale4", "05_v6_scale4"].map(c => [`b5-out/${c}`, 72, -605.49] as [string, number, number]),
    ...["02_v4_scale4_pooc", "04_v5_scale4_pooc", "06_v6_scale4_pooc"].map(c => [`b5-out/${c}`, 72, -607.77] as [string, number, number]),
    ...["14_v4_scale2", "15_v5_scale2", "16_v6_scale2"].map(c => [`b3-out/${c}`, 26, 10677.63] as [string, number, number]),
  ];
  for (const [cap, n, pnl] of caps) {
    const dir = probeDir(cap);
    if (!dir) { it.skip(`${cap} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`${cap}: TradingView's ${n} trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      const mine = runProbe(dir).trades;
      expect(tv).toHaveLength(n);
      const row = (t: any) => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.qty, t.entryId, t.exitId];
      expect(mine.map(row)).toEqual(tv.map(row));
      expect(mine.reduce((s, t) => s + t.pnl, 0)).toBeCloseTo(pnl, 1);
    });
  }
});
