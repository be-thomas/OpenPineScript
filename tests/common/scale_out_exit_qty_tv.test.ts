/**
 * Scale-out follow-ups to scale_out_order_exit_tv.test.ts (TradingView, v1 to v6, identical rows in every version, with and
 * without process_orders_on_close: probes dev-docs/tv-parity/_probes/vprobe-open2-2026-12/B sc5 and sc6, captures b1-out/08-21).
 * Long A 1, B 2 and C 4 on consecutive bars; on one bar a market order and a `strategy.exit`, in either call order:
 *  - `strategy.close("A")` is a reducing order like `strategy.order`: exit after it, each unit sells min(its trade, the position
 *    left) and the excess reverses; exit before it, the units are re-sized, the cut one last;
 *  - an exit with no `from_entry` called before a same-bar `strategy.entry("D")` closes D too;
 *  - `qty` / `qty_percent` exits: the same rules, each unit's size the call's (min(qty, its trade), or that share of it);
 *  - an exit that is NOT breached when the order fills: whatever the call order, the units are re-sized to their trades'
 *    remaining size, the cut trade's unit last, selling oldest trades first, no reversal, and they keep those sizes
 *    until they are hit (with pooc, on the next bar).
 * Rows are "entry id qty exit id"; "so" is the order's rows, "cp" a trade closed by the final close_all.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const candles: Candle[] = Array.from({ length: 10 }, (_, i) => ({ time: T0 + i * 3600000, open: 100, high: 101, low: 99, close: 100, volume: 1 }));

const BREACHED = "stop = high * 2";
const OPEN = "limit = close * 1.004, stop = close * 0.996";

function rows(version: number, pooc: boolean, calls: string[], extra = ""): string[] {
  const src = `//@version=${version}\nstrategy("t", overlay = true, pyramiding = 4, initial_capital = 10000000${pooc ? ", process_orders_on_close = true" : ""})\n` +
    'if bar_index == 0\n    strategy.entry("A", strategy.long, qty = 1)\n' +
    'if bar_index == 1\n    strategy.entry("B", strategy.long, qty = 2)\n' +
    'if bar_index == 2\n    strategy.entry("C", strategy.long, qty = 4)\n' +
    `if bar_index == 4\n${calls.map(c => `    ${c}\n`).join("")}` + extra +
    'if bar_index == 7\n    strategy.cancel_all()\n    strategy.close_all()\n';
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  return (s as any).ctx.trades.map((t: any) => `${t.entryId} ${t.qty} ${t.exitId}`);
}

const R = (spec: string): string[] => spec.split(",").map(r => r.trim()).filter(Boolean);
const CP = "Close position order";

interface Cycle { name: string; order: string; exit: string; orderFirst: string[]; exitFirst?: string[] }
const so = (q: number) => `strategy.order("so", strategy.short, qty = ${q})`;
const xs = (args: string) => `strategy.exit("xs", ${args})`;

const cycles: Cycle[] = [
  // (g) strategy.close("A") as the same-bar order
  { name: "close A, breached exit", order: 'strategy.close("A")', exit: xs(BREACHED),
    orderFirst: R(`A 1 Close entry(s) order A, B 1 xs, B 1 xs, C 1 xs, C 3 xs, xs 1 ${CP}`),
    exitFirst: R("A 1 Close entry(s) order A, B 2 xs, C 4 xs") },
  // (i) exits with qty / qty_percent
  { name: "order 1.5, exit qty 2", order: so(1.5), exit: xs(`qty = 2, ${BREACHED}`),
    orderFirst: R(`A 1 so, B 0.5 so, B 1 xs, B 0.5 xs, C 1.5 xs, C 2 xs, C 0.5 ${CP}`),
    exitFirst: R(`A 1 so, B 0.5 so, B 1.5 xs, C 0.5 xs, C 1.5 xs, C 2 ${CP}`) },
  { name: "order 1.5, exit qty_percent 50", order: so(1.5), exit: xs(`qty_percent = 50, ${BREACHED}`),
    orderFirst: R(`A 1 so, B 0.5 so, B 0.5 xs, B 1 xs, C 2 xs, C 2 ${CP}`),
    exitFirst: R(`A 1 so, B 0.5 so, B 1.5 xs, C 0.5 xs, C 1 xs, C 2.5 ${CP}`) },
  { name: "order 0.5, exit qty 6", order: so(0.5), exit: xs(`qty = 6, ${BREACHED}`),
    orderFirst: R(`A 0.5 so, A 0.5 xs, B 0.5 xs, B 1.5 xs, C 0.5 xs, C 3.5 xs, xs 0.5 ${CP}`) },
  // (j) an exit that is not breached when the order fills
  { name: "order 1.5, exit not breached", order: so(1.5), exit: xs(OPEN),
    orderFirst: R("A 1 so, B 0.5 so, B 1.5 xs, C 2.5 xs, C 1.5 xs"),
    exitFirst: R("A 1 so, B 0.5 so, B 1.5 xs, C 2.5 xs, C 1.5 xs") },
  { name: "order 0.5, exit not breached", order: so(0.5), exit: xs(OPEN),
    orderFirst: R("A 0.5 so, A 0.5 xs, B 1.5 xs, B 0.5 xs, C 3.5 xs, C 0.5 xs"),
    exitFirst: R("A 0.5 so, A 0.5 xs, B 1.5 xs, B 0.5 xs, C 3.5 xs, C 0.5 xs") },
];

const perEntry = ["xa", "xb", "xc"].map((x, i) => `strategy.exit("${x}", "${"ABC"[i]}", ${OPEN})`);

describe("scale-out with strategy.close, qty exits and exits not breached (v4 to v6)", () => {
  for (const v of [4, 5, 6]) {
    for (const pooc of [false, true]) {
      for (const c of cycles) {
        it(`v${v}${pooc ? " pooc" : ""}: ${c.name}, order first`, () => {
          expect(rows(v, pooc, [c.order, c.exit])).toEqual(c.orderFirst);
        });
        if (c.exitFirst) it(`v${v}${pooc ? " pooc" : ""}: ${c.name}, exit first`, () => {
          expect(rows(v, pooc, [c.exit, c.order])).toEqual(c.exitFirst);
        });
      }
      const perEntryRows = R("A 1 so, B 0.5 so, B 1.5 xc, C 2.5 xc, C 1.5 xb");
      it(`v${v}${pooc ? " pooc" : ""}: order 1.5, per-entry exits not breached, order first`, () => {
        expect(rows(v, pooc, [so(1.5), ...perEntry])).toEqual(perEntryRows);
      });
      it(`v${v}${pooc ? " pooc" : ""}: order 1.5, per-entry exits not breached, exits first`, () => {
        expect(rows(v, pooc, [...perEntry, so(1.5)])).toEqual(perEntryRows);
      });
      // (g7) strategy.entry("D") on the exit's bar, before or after it: D is closed by the exit.
      const dRows = R("A 1 xs, B 2 xs, C 4 xs, D 1 xs");
      it(`v${v}${pooc ? " pooc" : ""}: entry D then exit`, () => {
        expect(rows(v, pooc, ['strategy.entry("D", strategy.long, qty = 1)', xs(BREACHED)])).toEqual(dRows);
      });
      it(`v${v}${pooc ? " pooc" : ""}: exit then entry D`, () => {
        expect(rows(v, pooc, [xs(BREACHED), 'strategy.entry("D", strategy.long, qty = 1)'])).toEqual(dRows);
      });
    }
  }
});

describe("exit re-issued after a re-sized exit takes its own place (v6)", () => {
  // The exit is not breached on the order's bar (call 1), is called again on the next bar and is hit then.
  it("re-issued on the next bar: units back in trade order", () => {
    const again = 'if bar_index == 5\n    strategy.exit("xs", limit = close * 1.004, stop = close * 0.996)\n';
    const r = rows(6, false, [so(1.5), xs(OPEN)], again);
    expect(r.slice(0, 2)).toEqual(R("A 1 so, B 0.5 so"));
    // the bar-4 exit is hit on bar 5 (the order fills at the open): the re-issue is after that
    expect(r.slice(2)).toEqual(R("B 1.5 xs, C 2.5 xs, C 1.5 xs"));
  });
});

describe("scale-out probe captures (vprobe-open2-2026-12)", () => {
  const round = "vprobe-open2-2026-12";
  const caps: Array<[string, number, number]> = [
    // [capture, trades, pnl sum]
    ...["08_v1_sc5", "10_v2_sc5", "12_v3_sc5", "14_v4_sc5", "16_v5_sc5", "18_v6_sc5"].map(c => [`b1-out/${c}`, 66, -4028.91] as [string, number, number]),
    ["b1-out/19_v6_sc5_pooc", 66, -4033.38],
    ...["09_v1_sc6", "11_v2_sc6", "13_v3_sc6", "15_v4_sc6", "17_v5_sc6", "20_v6_sc6"].map(c => [`b1-out/${c}`, 54, -18959.28] as [string, number, number]),
    ["b1-out/21_v6_sc6_pooc", 54, -18960.77],
  ];
  for (const [cap, n, pnl] of caps) {
    const dir = probeDir(cap, round);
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
