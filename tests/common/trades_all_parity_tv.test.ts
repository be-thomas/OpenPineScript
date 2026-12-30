/**
 * Trades and na-string rules TradingView showed v1 to v6 (probes dev-docs/tv-parity/_probes/vprobe-tradesfix-2026-12, BINANCE:BTCUSDT 1h;
 * the captures b1-out, b2r-out, b3-out). Synthetic scripts and candles; the expected values are the rules those runs measured:
 *   D1  margin admission converts at the rate the size was computed with (BTC account, v5 margin args and v6 defaults)
 *   D2  entry commission converts at the entry bar's rate in netprofit / grossloss / max_drawdown (BTC account)
 *   D3  v4 enforces margin_long / margin_short like v5 and v6
 *   D4  a pending trailing exit does not stop the margin call at the adverse high
 *   D5  pyramiding is judged when a stop / limit entry is PLACED, counting market entries queued in the same run
 *   D6  entries of one fill pass are all admitted, then margin-called
 *   D7  v1 sizes a market order at the placing close
 *   D9/D11 compile refusals; D10 fractional offset in a variable; D12 na string; D13 a parameter named like `hour`
 * And, when the local captures are present, the whole ord0 cycle against TradingView's trades.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { readFileSync } from "node:fs";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const H = 3600000;
const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * H, open: o, high: h, low: l, close: c, volume: 1 });
const flat = (n: number, px = 100) => Array.from({ length: n }, (_, i) => bar(i, px, px, px, px));
const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" } as any;
const n = (v: number) => (v < 4 ? "n" : "bar_index");

function session(src: string, candles: Candle[], rates?: Array<{ time: number; value: number }>, to = "BTC") {
  const s = new Session();
  s.setChart(CHART);
  const c = s.compile(src);
  if (c.errors.length) throw new Error(c.errors[0].message);
  if (rates) s.provideCurrencyRate("USDT", to, rates);
  const r: any = s.runHistory(candles);
  expect(r.errors).toEqual([]);
  return { r, ctx: (s as any).ctx, trades: (s as any).ctx.trades as any[] };
}
const row = (t: any) => [t.entryId, t.entryPrice, t.exitPrice, t.qty, t.exitComment ?? ""];
const plot = (r: any, title: string): number[] => r.series.find((x: any) => x.title === title).data.map((d: any) => d?.value ?? NaN);
const errors = (src: string) => new Session().compile(src).errors.map((e: any) => e.message as string);

describe("D1 margin admission in the account currency (BTC account)", () => {
  // 95% of 1 BTC sized at day 1's rate (1 / 50000) is 0.95 BTC of contracts; day 2's rate is 1.2 times higher, which makes the
  // order 1.14 BTC at the fill bar's rate. TradingView admits it (the size's own rate) and the margin call takes it back at the open.
  const rates = [{ time: T0, value: 1 / 50000 }, { time: T0 + 24 * H, value: 1.2 / 50000 }];
  for (const v of [5, 6]) {
    it(`v${v}: an order sized at the placing bar's rate is admitted although the fill bar's rate makes it dearer; the margin call follows`, () => {
      const margin = v === 5 ? ", margin_long = 100, margin_short = 100" : "";
      const src = `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 1, currency = currency.BTC, default_qty_type = strategy.percent_of_equity, default_qty_value = 95${margin})\n` +
        `if bar_index == 23\n    strategy.entry("L", strategy.long)\n`;
      const { trades } = session(src, flat(30, 50000), rates);
      expect(trades).toHaveLength(1);
      expect(trades[0].entryId).toBe("L");
      expect(trades[0].exitComment).toBe("Margin call");
      expect(trades[0].entryPrice).toBe(50000);
    });
  }
});

describe("D2 entry commission in the account currency (BTC account)", () => {
  for (const v of [4, 5, 6]) {
    it(`v${v}: strategy.netprofit and grossloss hold the fee at the entry bar's rate, not in USDT`, () => {
      const src = `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 1, currency = currency.BTC, default_qty_type = strategy.fixed, default_qty_value = 1, commission_type = strategy.commission.percent, commission_value = 1${v === 6 ? ", margin_long = 0, margin_short = 0" : ""})\n` +
        `if ${n(v)} == 2\n    strategy.entry("L", strategy.long)\nplot(strategy.netprofit, "np")\nplot(strategy.grossloss, "gl")\n`;
      const { r } = session(src, flat(8, 50000), [{ time: T0, value: 1 / 50000 }]);
      // the fee of one contract at 1%: 500 USDT = 0.01 BTC, charged when the entry fills (the bar after the call)
      expect(plot(r, "np")[3]).toBeCloseTo(-0.01, 12);
      expect(plot(r, "gl")[3]).toBeCloseTo(0.01, 12);
    });
  }
});

describe("D3 v4 enforces margin_long / margin_short", () => {
  const body = (v: number, qty: number) => `if ${n(v)} == 1\n    strategy.entry("L", strategy.long, qty = ${qty})\n`;
  const head = (v: number, margin: string) => `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 100000${margin})\n`;
  it("v4: an entry the declared margin cannot fund is refused, and one it can is admitted", () => {
    const m = ", margin_long = 100, margin_short = 100";
    expect(session(head(4, m) + body(4, 1100), flat(5)).ctx.position.size).toBe(0);
    expect(session(head(4, m) + body(4, 800), flat(5)).ctx.position.size).toBe(800);
  });
  it("v4: without margin arguments (the default is 0) nothing is checked; v3 never is", () => {
    expect(session(head(4, "") + body(4, 1100), flat(5)).ctx.position.size).toBe(1100);
    expect(session(head(3, "") + body(3, 1100), flat(5)).ctx.position.size).toBe(1100);
  });
  it("v4: a position the margin cannot carry is margin-called at the adverse extreme, as at v5", () => {
    // short 9.8 at 100 on 1,000: the high 104 leaves 960.8 of equity against 1019.2 of margin
    const src = (v: number) => `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 1000, margin_long = 100, margin_short = 100)\n` +
      `if ${n(v)} == 1\n    strategy.entry("S", strategy.short, qty = 9.8)\n`;
    const candles = [...flat(3), bar(3, 100, 104, 99, 100), bar(4, 100, 100, 100, 100)];
    const at = (v: number) => session(src(v), candles).trades.map(row);
    expect(at(4)).toEqual(at(5));
    expect(at(4)).toHaveLength(1);
    expect(at(4)[0][4]).toBe("Margin call");
  });
});

describe("D4 a pending trailing exit does not stop the margin call at the adverse high (v6)", () => {
  it("the call is at the high first, the trail closes the rest on the way down", () => {
    // short 9.8 at 100 (equity 1000, margin 100%); the bar goes open 100, high 104, low 90, close 95 (the high is nearer the open? no:
    // |104 - 100| = 4 <= |100 - 90| = 10, so the high comes first). The trail starts after a 2.0 fall and follows with offset 0.
    const src = `//@version=6\nstrategy("t", overlay = true, initial_capital = 1000)\n` +
      `if bar_index == 1\n    strategy.entry("S", strategy.short, qty = 9.8)\nif bar_index == 2\n    strategy.exit("x", "S", trail_points = 200, trail_offset = 0)\n`;
    const candles = [...flat(4), bar(4, 100, 104, 90, 95), bar(5, 95, 95, 95, 95)];
    const t = session(src, candles).trades;
    expect(t.map((x: any) => x.exitComment)[0]).toBe("Margin call");
    expect(t[0].exitPrice).toBe(104);
    expect(t.length).toBe(2);
  });
});

describe("D5 pyramiding is judged when a stop entry is placed", () => {
  const cases: Array<[number, string]> = [[2, "n"], [3, "n"], [4, "bar_index"], [5, "bar_index"], [6, "bar_index"]];
  for (const [v, k] of cases) {
    const head = `//@version=${v}\nstrategy("t", overlay = true, pyramiding = 0, default_qty_type = strategy.fixed, default_qty_value = 1, initial_capital = 1000000${v >= 4 ? ", margin_long = 0, margin_short = 0" : ""})\n`;
    const cond = (at: number) => `if ${k} == ${at}`;
    it(`v${v}: a stop placed beside another while flat fills on a LATER bar after the first has filled`, () => {
      // bar 3: E1 stop below the close (through the market: fills at the next open), E2 stop 3 above (bar 4 high 101.5 misses it, bar 5 high 104 reaches it)
      const src = head + `${cond(3)}\n    strategy.entry("E1", strategy.long, stop = close - 1)\n    strategy.entry("E2", strategy.long, stop = close + 3)\n`;
      const candles = [...flat(4), bar(4, 100, 101.5, 100, 101), bar(5, 101, 104, 101, 103), ...flat(3, 103)];
      const { ctx } = session(src, candles);
      expect(ctx.position.size).toBe(2);
      expect(ctx.position.entries.map((e: any) => [e.id, e.price, e.bar])).toEqual([["E1", 100, 4], ["E2", 103, 5]]);
    });
    it(`v${v}: a stop placed beside a market entry never fills, not even when flat again`, () => {
      // bar 3: F1 (market) and F2 (stop 0.5 above the close, reached on bar 4); close_all at bar 7, bar 8 opens above F2
      const src = head + `${cond(3)}\n    strategy.entry("F1", strategy.long)\n    strategy.entry("F2", strategy.long, stop = close + 0.5)\n${cond(7)}\n    strategy.close_all()\n`;
      const candles = [...flat(4), bar(4, 100, 101, 100, 100.5), flat(1, 100)[0], flat(1, 100)[0], flat(1, 100)[0], bar(8, 102, 103, 102, 102.5), bar(9, 102.5, 103, 102, 102.5), bar(10, 102.5, 103, 102, 102.5)].map((c, i) => ({ ...c, time: T0 + i * H }));
      const { trades, ctx } = session(src, candles);
      expect(trades.map((t: any) => t.entryId)).toEqual(["F1"]);
      expect(ctx.position.size).toBe(0);
    });
  }
  it("v4: a stop placed while the position is full is refused at placement and is gone when the slot frees", () => {
    const src = `//@version=4\nstrategy("t", overlay = true, pyramiding = 1, initial_capital = 1000000, margin_long = 0)\n` +
      `if bar_index == 1\n    strategy.entry("A", strategy.long)\nif bar_index == 3\n    strategy.entry("B", strategy.long, stop = close + 5)\nif bar_index == 5\n    strategy.close_all()\n`;
    const candles = [...flat(8, 100)].map((c, i) => i >= 6 ? { ...c, high: 110 } : c);
    const { trades, ctx } = session(src, candles);
    expect(trades.map((t: any) => t.entryId)).toEqual(["A"]);
    expect(ctx.position.size).toBe(0);
  });
});

describe("D6 v6: entries of one fill pass are all admitted, then margin-called", () => {
  it("two market entries of 800 on 100,000 both fill at the open and are both called", () => {
    const src = `//@version=6\nstrategy("t", overlay = true, initial_capital = 100000, pyramiding = 5)\n` +
      `if bar_index == 1\n    strategy.entry("A", strategy.long, qty = 800)\n    strategy.entry("B", strategy.long, qty = 800)\n`;
    const { trades, ctx } = session(src, flat(5));
    expect(ctx.position.size).toBe(0);
    expect(trades.map(row)).toEqual([["A", 100, 100, 800, "Margin call"], ["B", 100, 100, 800, "Margin call"]]);
  });
  it("two stops placed while flat and reached on one bar both fill; the call is at the next point of the bar's path", () => {
    // E1 stop below the close fills at the open 100; E2 stop 0.3 above fills on the way up (low first: |100 - 99.7| < |101 - 100|)
    const src = `//@version=6\nstrategy("t", overlay = true, initial_capital = 100000, pyramiding = 0)\n` +
      `if bar_index == 1\n    strategy.entry("E1", strategy.long, qty = 800, stop = close - 1)\n    strategy.entry("E2", strategy.long, qty = 800, stop = close + 0.3)\n`;
    const candles = [...flat(2), bar(2, 100, 101, 99.7, 100.5), bar(3, 100.5, 100.5, 100.5, 100.5), bar(4, 100.5, 100.5, 100.5, 100.5)];
    const { trades, ctx } = session(src, candles);
    expect(ctx.position.size).toBe(0);
    expect(trades.map((t: any) => [t.entryId, t.entryPrice, t.exitPrice, t.exitComment])).toEqual([["E1", 100, 101, "Margin call"], ["E2", 100.3, 101, "Margin call"]]);
  });
});

describe("D7 v1 sizes a market order at the placing close", () => {
  it("50% of 1,000 with the close 100 and the next open 110 is 5 contracts, as at v2", () => {
    const head = (v: number) => `${v === 1 ? "" : `//@version=${v}\n`}strategy("t", default_qty_type = strategy.percent_of_equity, default_qty_value = 50, initial_capital = 1000)\n`;
    const body = `strategy.entry("L", true, when = n == 2)\nstrategy.close("L", when = n == 4)\n`;
    const candles = [...flat(3), bar(3, 110, 110, 110, 110), bar(4, 110, 110, 110, 110), bar(5, 110, 110, 110, 110)];
    for (const v of [1, 2]) expect(session(head(v) + body, candles).trades.map((t: any) => t.qty)).toEqual([5]);
  });
});

describe("D10 a fractional offset held in a variable (v1 to v4)", () => {
  for (const v of [1, 2, 3, 4]) {
    it(`v${v}: close[o] with o = 2.5 reads close[2]`, () => {
      const src = `${v === 1 ? "" : `//@version=${v}\n`}${v < 4 ? "study" : "study"}("t")\no = 2.5\nplot(close[o], "x")\n`;
      const candles = [0, 1, 2, 3, 4, 5].map(i => bar(i, 10 + i, 10 + i, 10 + i, 10 + i));
      expect(plot(session(src, candles).r, "x").slice(2)).toEqual([10, 11, 12, 13]);
    });
  }
});

describe("D12 an na string is the empty string (v4 to v6)", () => {
  const head = (v: number) => `//@version=${v}\n${v < 5 ? "study" : "indicator"}("t")\n`;
  for (const v of [4, 5, 6]) {
    it(`v${v}: string s = na compares, measures, concatenates and formats as ""`, () => {
      const cmp = v < 6 ? `plot(s == na ? 1 : 0, "eq")\nplot(s != na ? 1 : 0, "ne")\n` : "";
      const strs = v < 5 ? "" : `plot(str.length(s), "len")\nplot(str.length(s + "ab"), "cat")\nplot(str.length(str.tostring(s)), "tostr")\n` +
        `plot(str.length(str.format("{0}", s)), "fmt")\nplot(str.contains("abc", s) ? 1 : 0, "contains")\n`;
      const { r } = session(head(v) + `string s = na\n${cmp}${strs}plot(1, "one")\n`, flat(3));
      if (v < 6) { expect(plot(r, "eq")).toEqual([1, 1, 1]); expect(plot(r, "ne")).toEqual([0, 0, 0]); }
      if (v < 5) return;
      expect(plot(r, "len")).toEqual([0, 0, 0]);
      expect(plot(r, "cat")).toEqual([2, 2, 2]);
      expect(plot(r, "tostr")).toEqual([0, 0, 0]);
      expect(plot(r, "fmt")).toEqual([0, 0, 0]);
      expect(plot(r, "contains")).toEqual([1, 1, 1]);
    });
    if (v >= 5) it(`v${v}: an untaken switch / ternary / if of strings is the empty string`, () => {
      const src = head(v) + `t = switch\n    close > 1e12 => "a"\ns2 = close > 1e12 ? "q" : na\nu = if close > 1e12\n    "z"\n` +
        `plot(str.length(t), "sw")\nplot(str.length(s2), "tern")\nplot(str.length(u), "if")\n`;
      const { r } = session(src, flat(3));
      expect(plot(r, "sw")).toEqual([0, 0, 0]);
      expect(plot(r, "tern")).toEqual([0, 0, 0]);
      expect(plot(r, "if")).toEqual([0, 0, 0]);
    });
  }
});

describe("D13 a parameter named like a calendar variable", () => {
  const candles = Array.from({ length: 30 }, (_, i) => bar(i, 100, 100, 100, 100));
  const src = (v: number) => `//@version=${v}\n${v < 5 ? "study" : "indicator"}("t")\nnyHour(hour) => (hour - 5) % 24\nplot(nyHour(3), "ny3")\nplot(nyHour(hour), "ny")\n`;
  for (const v of [4, 5, 6]) {
    it(`v${v}: reads the built-in hour inside the function, the argument is ignored`, () => {
      const { r } = session(src(v), candles);
      expect(plot(r, "ny3")).toEqual(plot(r, "ny"));
      expect(plot(r, "ny3")).toEqual(candles.map((_, i) => ((i % 24) - 5) % 24));
    });
  }
  it("v3: the parameter is used", () => {
    const { r } = session(src(3), candles);
    expect(new Set(plot(r, "ny3"))).toEqual(new Set([-2]));
  });
});

describe("D9 / D11 compile refusals (TradingView's texts)", () => {
  const h = (v: number, decl = "strategy") => `//@version=${v}\n${decl}("t")\n`;
  it("v2, v3: strategy.close(id, qty = ...)", () => {
    expect(errors(h(2) + `strategy.close("E", qty = 1)\n`).join("\n")).toContain("Unknown argument `qty`;");
    expect(errors(h(3) + `strategy.close("E", qty = 1)\n`).join("\n")).toContain("Unknown argument `qty` of type literal integer;");
  });
  it("v4: a string in the `when` slot of strategy.close; v5: a direction there", () => {
    expect(errors(h(4) + `strategy.close("S", "S TP")\n`).join("\n")).toContain("Cannot call 'strategy.close' with 'when'=literal string. The argument should be of type: series[bool]");
    expect(errors(h(5) + `strategy.close("Buy", strategy.long)\n`).join("\n")).toContain("Invalid argument 'when' in 'strategy.close' call");
    // the same call is fine at v2 to v4, and a comment string is fine at v5 and v6
    for (const v of [2, 3, 4]) expect(errors(h(v) + `strategy.close("Buy", when = strategy.long)\n`)).toEqual([]);
    expect(errors(h(5) + `strategy.close("Buy", "why")\n`)).toEqual([]);
    expect(errors(h(6) + `strategy.close("Buy", "why")\n`)).toEqual([]);
  });
  it("v5: time(tf, 0, 1) and timeframe_bars_back; v6 takes them", () => {
    const ind = (v: number, e: string) => `//@version=${v}\nindicator("t")\nplot(${e})\n`;
    expect(errors(ind(5, `time("D", 0, 1)`)).join("\n")).toContain("Cannot call 'time' with argument 'session'='0'");
    expect(errors(ind(5, `time("D", timeframe_bars_back = 1)`)).join("\n")).toContain("timeframe_bars_back");
    expect(errors(ind(5, `time("D", 1)`))).toEqual([]);
    expect(errors(ind(6, `time("D", 0, "", 1)`))).toEqual([]);
  });
  it("v5, v6: nz of a string", () => {
    for (const v of [5, 6]) expect(errors(`//@version=${v}\nindicator("t")\ns = "zz"\nplot(str.length(nz(s, "yy")))\n`).join("\n")).toContain("nz");
    expect(errors(`//@version=5\nindicator("t")\nplot(nz(close, 0))\n`)).toEqual([]);
  });
  const study = (v: number, body: string) => `${v === 1 ? "" : `//@version=${v}\n`}study("t")\n${body}`;
  for (const v of [1, 2, 3]) {
    it(`v${v}: na(string), string == na and cond ? na : "a" are refused`, () => {
      const kind = v === 3 ? "const string" : "string";
      expect(errors(study(v, `e = ""\nplot(na(e) ? 1 : 0)\n`)).join("\n")).toContain(`Cannot call \`na\` with arguments (${kind}); available overloads: na(float) => bool;`);
      expect(errors(study(v, `e = ""\nplot(e == na ? 1 : 0)\n`)).join("\n")).toContain(`Cannot call \`operator ==\` with arguments (${kind}, na); available overloads: ==(string, string) => bool;`);
      expect(errors(study(v, `sn = close > 0 ? na : "a"\nplot(sn == "a" ? 1 : 0)\n`)).join("\n")).toContain(`Cannot call \`operator ?:\` with arguments (${v === 3 ? "series[bool], na, literal string" : "series__bool, na, literal__string"}); available overloads:`);
      // numbers are untouched
      expect(errors(study(v, `x = close > 0 ? na : 1\nplot(na(x) ? 1 : 0)\nplot(close == na ? 1 : 0)\n`))).toEqual([]);
    });
  }
});

describe("ord0 cycle against TradingView's trades (captures vprobe-tradesfix-2026-12)", () => {
  const caps: Array<[string]> = [["b1-out/42_v2_ord0"], ["b1-out/43_v3_ord0"], ["b1-out/44_v4_ord0"], ["b1-out/45_v5_ord0"], ["b3-out/12_v6_ord0m"]];
  const round = "vprobe-tradesfix-2026-12";
  if (!caps.some(([c]) => probeDir(c, round))) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const [cap] of caps) {
    const dir = probeDir(cap, round);
    if (!dir) continue;
    it(`${cap}: every trade of the window after the first full cycle matches (stop pair, market + stop, close_all, cancel_all)`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      // TradingView's history starts at 2025-01-01 00:00 and `bar_index` counts from there: the capture's first bar is bar N
      const first = Number(readFileSync(`${dir}/ohlcv.csv`, "utf8").split("\n")[1].split(",")[0]) * 1000;
      const mine = runProbe(dir, { warmupBars: Math.round((first - Date.UTC(2025, 0, 1)) / H) % 100 }).trades;
      // The state of the first cycle depends on the bars before the window: compare from the second cycle.
      const from = first + 100 * H;
      const key = (t: any) => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.qty, t.entryId];
      const a = tv.filter(t => t.entryTime >= from).map(key);
      const b = mine.filter(t => t.entryTime >= from).map(key);
      // the capture's last trade closes on the live bar, which the engine's history does not hold
      expect(b.length).toBeGreaterThan(150);
      expect(a.length - b.length).toBeLessThanOrEqual(1);
      expect(b).toEqual(a.slice(0, b.length));
    });
  }
});
