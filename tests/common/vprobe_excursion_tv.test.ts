/**
 * Run-up and drawdown of each trade as TradingView measures them (v1 to v6; probes
 * dev-docs/tv-parity/_probes/vprobe-excursion-2026-12 p1/p2, FINDINGS.md in its model/ folder; the rule reproduces 5955 of
 * the 5970 trades of every capture in the probe tree). A trade is one entry, or the piece of it a partial exit or a margin
 * call split off. It is measured from its own entry price, scaled by its own quantity, along the bar path (open, the
 * extreme nearer the open, the other, close) from its entry fill to its exit fill. The entry commission counts
 * (`run_up = max(0, best - fee)`, `drawdown = worst + fee`), the exit's does not. In another currency every bar's move is
 * converted at that bar's rate and the largest kept. The percentages divide by the entry value plus the entry commission,
 * in the symbol's currency. The synthetic goldens are the values of FINDINGS.md "Golden values"; the captures are
 * TradingView's trades.csv and logs.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });
const B = [bar(0, 100, 100, 100, 100), bar(1, 100, 104, 98, 102), bar(2, 102, 103, 95, 96), bar(3, 97, 99, 96, 98), bar(4, 99, 99, 99, 99)];

type Step = [number, string];

/** The script of one version: `strategy(...)` and the calls, each on the bar it names (`when` before v6). */
function source(v: number, decl: string, steps: Step[]): string {
  const n = v >= 4 ? "bar_index" : "n";
  const head = v === 1 ? "" : `//@version=${v}\n`;
  const body = steps.map(([at, call]) => v >= 6 ? `if ${n} == ${at}\n    ${call}\n` : `${call.replace(/\(?\)$/, m => `${m === "()" ? "(" : ", "}when = ${n} == ${at})`)}\n`).join("");
  return `${head}${decl}\n${body}`;
}

function trades(src: string, bars: Candle[], rates?: Array<{ time: number; value: number }>): any[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, ...(rates ? { currency: "USDT" } : {}) } as any);
  if (rates) s.provideCurrencyRate("USDT", "EUR", rates);
  expect(s.compile(src).errors).toEqual([]);
  expect(s.runHistory(bars).errors ?? []).toEqual([]);
  return (s as any).ctx.trades;
}

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const row = (t: any) => [t.entryId, t.qty, t.entryPrice, t.exitPrice, t.runup, t.drawdown];
const pct = (t: any) => [t.runupPercent, t.drawdownPercent];

describe("per-trade excursion, synthetic goldens (FINDINGS.md)", () => {
  for (const v of [3, 4, 5, 6]) {
    const long = (extra = "") => source(v, `strategy("t", pyramiding = 2${extra})`, [[0, 'strategy.entry("A", strategy.long, qty = 1)'], [1, 'strategy.entry("B", strategy.long, qty = 2)'], [2, 'strategy.close("A")'], [3, "strategy.close_all()"]]);

    it(`v${v} S1 pyramid: each entry from its own price, not the position's average`, () => {
      const t = trades(long(), B);
      expect(t.map(row)).toEqual([["A", 1, 100, 97, 4, 5], ["B", 2, 102, 99, 2, 14]]);
      expect(t[0].runupPercent).toBeCloseTo(4, 6);
      expect(t[0].drawdownPercent).toBeCloseTo(5, 6);
      expect(t[1].runupPercent).toBeCloseTo(0.980392, 5);
      expect(t[1].drawdownPercent).toBeCloseTo(6.862745, 5);
    });

    it(`v${v} S1c with 1% commission: the entry fee is taken off the run-up and added to the drawdown`, () => {
      const t = trades(long(", commission_type = strategy.commission.percent, commission_value = 1"), B);
      expect(t.map(row).map(r => r.map((x: any) => typeof x === "number" ? Number(x.toFixed(6)) : x))).toEqual([["A", 1, 100, 97, 3, 6], ["B", 2, 102, 99, 0, 16.04]]);
      expect(pct(t[0])[0]).toBeCloseTo(2.970297, 5);
      expect(pct(t[0])[1]).toBeCloseTo(5.940594, 5);
      expect(pct(t[1])[0]).toBe(0);
      expect(pct(t[1])[1]).toBeCloseTo(7.784896, 5);
    });

    // TradingView refuses `strategy.close(id, qty = ...)` before v4 ("Unknown argument `qty`", vprobe-tradesfix-2026-12/b1 26_v2_cpo, 28_v3_cpo).
    (v < 4 ? it.skip : it)(`v${v} S2 partial exit: the piece takes its own share, the remainder keeps the entry's extremes`, () => {
      const src = source(v, 'strategy("t")', [[0, 'strategy.entry("A", strategy.long, qty = 4)'], [1, 'strategy.close("A", qty = 1)'], [3, "strategy.close_all()"]]);
      const t = trades(src, B);
      expect(t.map(row)).toEqual([["A", 1, 100, 102, 4, 2], ["A", 3, 100, 99, 12, 15]]);
      expect(pct(t[1])[0]).toBeCloseTo(4, 6);
      expect(pct(t[1])[1]).toBeCloseTo(5, 6);
    });

    it(`v${v} S3 limit entry filled after the high: the high before the fill does not count`, () => {
      const src = source(v, 'strategy("t")', [[0, 'strategy.entry("L", strategy.long, qty = 1, limit = 97)'], [1, 'strategy.close("L")']]);
      const t = trades(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 101, 94, 95), bar(2, 96, 96, 96, 96)]);
      expect(t.map(row)).toEqual([["L", 1, 97, 96, 0, 3]]);
      expect(t[0].drawdownPercent).toBeCloseTo(3.092784, 5);
    });

    it(`v${v} S4 stop exit after the high: the exit bar counts up to the fill`, () => {
      const src = source(v, 'strategy("t")', [[0, 'strategy.entry("L", strategy.long, qty = 1)'], [0, 'strategy.exit("X", "L", stop = 95)']]);
      const t = trades(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 100.5, 99, 100), bar(2, 99, 101, 94, 96), bar(3, 96, 96, 96, 96)]);
      expect(t.map(row)).toEqual([["L", 1, 100, 95, 1, 5]]);
    });

    it(`v${v} S5 short pyramid`, () => {
      const src = source(v, 'strategy("t", pyramiding = 2)', [[0, 'strategy.entry("A", strategy.short, qty = 1)'], [1, 'strategy.entry("B", strategy.short, qty = 2)'], [2, 'strategy.close("A")'], [3, "strategy.close_all()"]]);
      const t = trades(src, B);
      expect(t.map(row)).toEqual([["A", 1, 100, 97, 5, 4], ["B", 2, 102, 99, 14, 2]]);
      expect(t[1].runupPercent).toBeCloseTo(6.862745, 5);
      expect(t[1].drawdownPercent).toBeCloseTo(0.980392, 5);
    });
  }

  for (const v of [1, 2]) {
    it(`v${v} S1 pyramid`, () => {
      const src = source(v, 'strategy("t", pyramiding = 2)', [[0, 'strategy.entry("A", strategy.long, qty = 1)'], [1, 'strategy.entry("B", strategy.long, qty = 2)'], [2, 'strategy.close("A")'], [3, "strategy.close_all()"]]);
      expect(trades(src, B).map(row)).toEqual([["A", 1, 100, 97, 4, 5], ["B", 2, 102, 99, 2, 14]]);
    });
  }

  it("v6 a market order filled at the close (process_orders_on_close) adds nothing on that bar", () => {
    // A long filled at bar 1's close (102) and closed at bar 3's open (97): the bar-1 range does not count, bar 2 does
    // (high 103 = 1, low 95 = 7), the open gap to 97 is inside it.
    const src = source(6, 'strategy("t", process_orders_on_close = true)', [[1, 'strategy.entry("L", strategy.long, qty = 1)'], [2, 'strategy.close("L")']]);
    const t = trades(src, B);
    expect(t.map(row)).toEqual([["L", 1, 102, 96, 1, 7]]);
  });

  it("v6 a margin-called piece and the remainder: each piece measures to its own exit, the remainder keeps the earlier extremes", () => {
    // 15 long at 100 on 1000 with 60% margin. Bar 1 (O 100 H 100 L 70 C 80) goes open, high, low: the margin call at the low
    // (70) closes 4 units there, 30 under the entry and never above it. Bar 2 (O 80 H 105 L 80) reaches 5 above it, after
    // the call: only the 11 left see it. They close at bar 3's open, 100.
    const src = source(6, 'strategy("t", initial_capital = 1000, margin_long = 60, default_qty_type = strategy.fixed)', [[0, 'strategy.entry("L", strategy.long, qty = 15)'], [3, "strategy.close_all()"]]);
    const t = trades(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 70, 80), bar(2, 80, 105, 80, 100), bar(3, 100, 100, 100, 100), bar(4, 100, 100, 100, 100)]);
    expect(t.map((x: any) => [x.exitComment ?? x.exitId, x.qty, x.exitPrice, x.runup, x.drawdown])).toEqual([
      ["Margin call", 4, 70, 0, 120],
      ["Close position order", 11, 100, 55, 330],
    ]);
  });

  it("v6 EUR account with 1% commission: each bar's move at that bar's rate, the fee at the entry bar's", () => {
    // Long 1 at 100 (bar 1's open, rate 0.9), fee 1 USDT = 0.9 EUR. Bar 1 (H 101 L 99): 1 * 0.9. Bar 2 (rate 0.8, O 100 H 104
    // L 98): best 4 * 0.8 = 3.2, worst 2 * 0.8 = 1.6. Closed at bar 3's open 102 (rate 0.7): 2 * 0.7 = 1.4 is less.
    // run_up = 3.2 - 0.9, drawdown = 1.6 + 0.9, percent = value / the rate of that extreme / (100 + 1) * 100.
    const rates = [0.95, 0.9, 0.8, 0.7, 0.7].map((value, i) => ({ time: T0 + i * 3600000, value }));
    const src = source(6, 'strategy("t", currency = currency.EUR, commission_type = strategy.commission.percent, commission_value = 1)', [[0, 'strategy.entry("L", strategy.long, qty = 1)'], [2, 'strategy.close("L")']]);
    const t = trades(src, [bar(0, 100, 100, 100, 100), bar(1, 100, 101, 99, 100), bar(2, 100, 104, 98, 102), bar(3, 102, 102, 102, 102), bar(4, 102, 102, 102, 102)], rates);
    expect(t.length).toBe(1);
    expect(t[0].runup).toBeCloseTo(2.3, 9);
    expect(t[0].drawdown).toBeCloseTo(2.5, 9);
    expect(t[0].runupPercent).toBeCloseTo(2.3 / 0.8 / 101 * 100, 9);
    expect(t[0].drawdownPercent).toBeCloseTo(2.5 / 0.8 / 101 * 100, 9);
  });

  it("v6 strategy.closedtrades.max_runup / max_drawdown and the percents read the trade's own figures; opentrades follow through the bar's close", () => {
    const src = source(6, 'strategy("t", pyramiding = 2, commission_type = strategy.commission.percent, commission_value = 1)', [[0, 'strategy.entry("A", strategy.long, qty = 1)'], [1, 'strategy.entry("B", strategy.long, qty = 2)'], [2, 'strategy.close("A")']])
      + `f(x) => str.tostring(x, "#.##########")\n`
      + `if bar_index == 2 and strategy.opentrades == 2\n    for i = 0 to 1\n        log.info("O" + str.tostring(i) + "|" + f(strategy.opentrades.max_runup(i)) + "|" + f(strategy.opentrades.max_drawdown(i)) + "|" + f(strategy.opentrades.max_runup_percent(i)) + "|" + f(strategy.opentrades.max_drawdown_percent(i)))\n`
      + `if bar_index == 4\n    log.info("C0|" + f(strategy.closedtrades.max_runup(0)) + "|" + f(strategy.closedtrades.max_drawdown(0)) + "|" + f(strategy.closedtrades.max_runup_percent(0)) + "|" + f(strategy.closedtrades.max_drawdown_percent(0)))\n`;
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    expect(s.compile(src).errors).toEqual([]);
    const r: any = s.runHistory(B);
    expect(r.errors ?? []).toEqual([]);
    const m: Record<string, number[]> = {};
    for (const l of r.logs as any[]) { const p = String(l.message).split("|"); m[p[0]] = p.slice(1).map(Number); }
    // At bar 2's close A (1 at 100, fee 1) has run up 4 (bar 1's high) and drawn down 5 (bar 2's low): 4 - 1 and 5 + 1.
    expect(m.O0.slice(0, 2)).toEqual([3, 6]);
    expect(m.O0[2]).toBeCloseTo(2.970297, 5);
    expect(m.O0[3]).toBeCloseTo(5.940594, 5);
    // B (2 at 102, fee 2.04) filled at bar 2's open: best 1 * 2 is less than its fee, worst 7 * 2 = 14, plus the fee.
    expect(m.O1[0]).toBe(0);
    expect(m.O1[1]).toBeCloseTo(16.04, 9);
    expect(m.O1[2]).toBe(0);
    expect(m.O1[3]).toBeCloseTo(7.784896, 5);
    // A closed at bar 3's open (97) inside the range already seen: the closed trade reads the same figures.
    expect(m.C0.slice(0, 2)).toEqual([3, 6]);
    expect(m.C0[2]).toBeCloseTo(2.970297, 5);
    expect(m.C0[3]).toBeCloseTo(5.940594, 5);
  });
});

/** The engine's trades against trades.csv by entry and exit time, price and size, as TradingView lists them. */
function excursionMisses(dir: string, opts: Parameters<typeof runProbe>[1] = {}): { total: number; aligned: number; bad: string[] } {
  const tv = tvTrades(dir);
  const mine = runProbe(dir, opts).trades;
  const key = (t: { entryTime: number; exitTime: number; entryPrice: number; qty: number }) => `${t.entryTime}|${t.exitTime}|${t.entryPrice.toFixed(2)}|${t.qty.toFixed(6)}`;
  const pool = new Map<string, any[]>();
  for (const t of mine) { const k = key(t); (pool.get(k) ?? pool.set(k, []).get(k)!).push(t); }
  let aligned = 0; const bad: string[] = [];
  tv.forEach((t, i) => {
    const e = pool.get(key(t))?.shift();
    if (!e) { bad.push(`${i + 1} not found`); return; }
    aligned++;
    const tol = Math.max(0.011, 1e-6 * Math.max(t.runup, t.drawdown));
    if (Math.abs(e.runup - t.runup) > tol || Math.abs(e.drawdown - t.drawdown) > tol) bad.push(`${i + 1} ru ${e.runup} vs ${t.runup}, dd ${e.drawdown} vs ${t.drawdown}`);
  });
  return { total: tv.length, aligned, bad };
}

const ROUND = "vprobe-excursion-2026-12";

describe("per-trade excursion, TradingView's P_pyrx captures (pyramiding 3, calc_on_order_fills; vprobe-trades2-2026-12 b1-out)", () => {
  const caps: Array<[number, string, number]> = [[1, "08_v1_P_pyrx", 207], [2, "10_v2_P_pyrx", 207], [3, "12_v3_P_pyrx", 207], [4, "14_v4_P_pyrx", 206], [5, "16_v5_P_pyrx", 206], [6, "18_v6_P_pyrx", 92]];
  for (const [v, name, n] of caps) {
    const dir = probeDir(`b1-out/${name}`, "vprobe-trades2-2026-12");
    if (!dir) { it.skip(`v${v} ${name} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`v${v}: run_up and drawdown of all ${n} trades`, () => {
      const r = excursionMisses(dir);
      expect(r.total).toBe(n);
      expect(r.aligned).toBe(n);
      expect(r.bad).toEqual([]);
    });
  }
});

describe("per-trade excursion, TradingView's G_cycle captures (single entry, limit / stop exits, calc_on_order_fills)", () => {
  for (const [v, name] of [[3, "01_v3_G_cycle"], [4, "03_v4_G_cycle"], [5, "06_v5_G_cycle"], [6, "09_v6_G_cycle"]] as const) {
    const dir = probeDir(`b3-out/${name}`);
    if (!dir) { it.skip(`v${v} ${name} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`v${v}: all 354 trades, including the exit that gaps through its level at the open`, () => {
      const r = excursionMisses(dir);
      expect(r.total).toBe(354);
      expect(r.bad).toEqual([]);
    });
  }
});

describe("per-trade excursion, TradingView's excursion probes (p1-out, p2-out: pyramiding, FIFO / ANY partial exits, cof, pooc, commission, margin calls)", () => {
  const dirs = probeDir("p1-out/23_v6_X1", ROUND) ? [
    ...readdirSync(`${probeDir("p1-out/23_v6_X1", ROUND)}/..`).filter(d => /^\d\d_/.test(d)).map(d => `p1-out/${d}`),
    ...readdirSync(`${probeDir("p1-out/23_v6_X1", ROUND)}/../../p2-out`).filter(d => /^\d\d_/.test(d)).map(d => `p2-out/${d}`),
  ] : [];
  if (!dirs.length) it.skip("the excursion probe captures need the local dev-docs probe (PINE_PROBES)", () => {});
  for (const rel of dirs) {
    const dir = probeDir(rel, ROUND);
    // the error probes have no trades; X7mceur logged no currency rates, so the engine has none to convert with
    if (!dir || /X7mceur/.test(rel)) continue;
    // the rates the probe logged (X8mceurc, hourly)
    const rates: Array<{ time: number; value: number }> = [];
    if (/X8mceurc/.test(rel)) {
      for (const l of readFileSync(`${dir}/pine_logs.txt`, "utf8").split("\n")) {
        const m = /^(\S+) \[info\] tn=\d+ r=([\d.]+)/.exec(l);
        if (m) rates.push({ time: Date.parse(m[1].replace(/-00:00$/, "Z")), value: Number(m[2]) });
      }
    }
    it(`${rel}: every trade's run_up and drawdown`, () => {
      const r = excursionMisses(dir, rates.length ? { rates, to: "EUR" } : {});
      expect(r.total).toBeGreaterThan(0);
      expect(r.aligned).toBe(r.total);
      expect(r.bad).toEqual([]);
    });
  }
});

describe("per-trade excursion in the scripts' own logs (closedtrades.* and opentrades.*, v5 and v6)", () => {
  const numbers = (msg: string) => msg.split(/\s+/).map(p => p.split("=")).filter(p => p.length === 2 && p[1] !== "" && !Number.isNaN(Number(p[1]))).map(p => [p[0], Number(p[1])] as const);
  for (const rel of ["p1-out/23_v6_X1", "p1-out/24_v6_X2any", "p1-out/28_v6_X5cpo", "p1-out/29_v6_X6comm", "p1-out/30_v6_X7mc", "p2-out/01_v5_O1open", "p2-out/03_v6_O1open"]) {
    const dir = probeDir(rel, ROUND);
    if (!dir) { it.skip(`${rel} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`${rel}: every logged run-up, drawdown and percent`, () => {
      const tv = readFileSync(`${dir}/pine_logs.txt`, "utf8").split("\n").filter(l => /\[info\]/.test(l)).map(l => l.replace(/^.*\[info\] /, ""));
      const mine = (runProbe(dir).result.logs as any[]).map(l => String(l.message));
      expect(mine.length).toBe(tv.length);
      let compared = 0;
      tv.forEach((line, i) => {
        const a = new Map(numbers(mine[i]));
        for (const [k, x] of numbers(line)) {
          if (!/^(ru|dd|rup|ddp)$/.test(k)) continue;
          const y = a.get(k);
          expect(y, `${line} | ${mine[i]}`).toBeDefined();
          expect(Math.abs(y! - x), `${k}: ${line} | ${mine[i]}`).toBeLessThanOrEqual(Math.max(1e-4, 1e-7 * Math.abs(x)));
          compared++;
        }
      });
      expect(compared).toBeGreaterThan(0);
    });
  }
});

describe("v4 refuses strategy.closedtrades.max_runup (p1-out/08_v4_E1err)", () => {
  it("compile error, as on TradingView", () => {
    const s = new Session();
    expect(s.compile(`//@version=4\nstrategy("t")\nplot(strategy.closedtrades.max_runup(0))\n`).errors.length).toBeGreaterThan(0);
  });
});
