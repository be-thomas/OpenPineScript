/**
 * strategy.risk.max_drawdown and strategy.risk.max_cons_loss_days: when they halt, what the halt does to the position and
 * to orders placed while halted, in every version with strategies.
 *
 * TradingView probes r2review-2026-12 (BINANCE:BTCUSDT 1h from 2026-10-01; the same trades in v2, v3, v4, v5 and v6):
 * - f3dd, max_drawdown(2, percent): measured on REALIZED equity. A long held through a 2.55% open-equity drawdown
 *   (10-08 17:00) ran to its 21:00 close; the strategy stopped for good once a closed trade took the realized drawdown
 *   past 2% (10-09 21:00). The entry placed at 23:00 that day, and every one after, never filled (13 trades in all).
 * - f3cl, max_cons_loss_days(2), flat after two losing days (10-01, 10-02): the entry placed at 10-02 23:00 opened at
 *   10-03 00:00 and stayed open to the end, its daily strategy.close_all never filling, and nothing traded again.
 * - f3cl2, the same rule with a long held across midnight after two losing days: closed at 10-03 00:00's open as
 *   "Close Position (Max consecutive loss days)", and nothing traded again.
 * The engine closed the f3cl entry at that open, resumed trading the next day (a flat day reset the count), and
 * measured max_drawdown on open equity before v5. Synthetic hourly bars shaped like the probes' days.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000, T0 = Date.UTC(2026, 9, 1);
/** hourly bars from 2026-10-01 00:00 through `prices` (one per bar: the bar opens at the previous close) */
function bars(prices: number[]) {
  let prev = prices[0];
  return prices.map((c, i) => { const b = { time: T0 + i * H, open: prev, high: Math.max(prev, c), low: Math.min(prev, c), close: c, volume: 1 }; prev = c; return b; });
}
const ramp = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 1)) / n);

function run(src: string, b: ReturnType<typeof bars>) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(b);
  expect(r.errors ?? []).toEqual([]);
  const out: any = s.render();
  const iso = (t: number) => new Date(t).toISOString().slice(5, 16);
  return {
    trades: out.trades.map((t: any) => [t.entryId, iso(t.entryTime), t.exitId, iso(t.exitTime)]),
    pos: (r.series.find((p: any) => p.title === "pos")?.data ?? []).map((d: any) => d?.value ?? d),
  };
}
const head = (v: number) => (v > 1 ? `//@version=${v}\n` : "");
const VERSIONS = [2, 3, 4, 5, 6];

describe.each(VERSIONS)("v%i: max_cons_loss_days (r2review f3cl, f3cl2)", (v) => {
  it("f3cl: halted when flat, the entry queued for the halt day's open fills and is never closed", () => {
    const src = `${head(v)}strategy("t", overlay=true, initial_capital=100000)
strategy.risk.max_cons_loss_days(2)
h = hour
d = dayofmonth % 2 == 0
if h == 0 and d
    strategy.entry("L", strategy.long, qty=1)
if h == 0 and not d
    strategy.entry("S", strategy.short, qty=1)
if h == 20
    strategy.close_all()
if h == 23
    strategy.entry("N", strategy.long, qty=1)
plot(strategy.position_size, "pos")
`;
    // 10-01 rises (the short loses), 10-02 falls (N's long loses), then five days up and down
    const p = [...ramp(100, 110, 24), ...ramp(110, 100, 24), ...ramp(100, 104, 24), ...ramp(104, 98, 24), ...ramp(98, 105, 24), ...ramp(105, 99, 24), ...ramp(99, 103, 24)];
    const r = run(src, bars(p));
    expect(r.trades).toEqual([
      ["S", "10-01T01:00", "Close position order", "10-01T21:00"],
      ["N", "10-02T00:00", "Close position order", "10-02T21:00"],
    ]);
    // N from 10-03 00:00 stays open to the last bar
    expect(r.pos.slice(48)).toEqual(Array(p.length - 48).fill(1));
  });
  it("f3cl2: a position held into the halt day is closed at its open, and nothing trades again", () => {
    const src = `${head(v)}strategy("t", overlay=true, initial_capital=100000)
strategy.risk.max_cons_loss_days(2)
h = hour
d = dayofmonth % 2 == 0
if h == 1
    strategy.close_all()
if h == 2 and d
    strategy.entry("L", strategy.long, qty=1)
if h == 2 and not d
    strategy.entry("S", strategy.short, qty=1)
plot(strategy.position_size, "pos")
`;
    // up from 10-01 00:00 to 10-02 03:00 (the short loses), then down through 10-03 (the long loses), then up and down
    const p = [...ramp(100, 110, 27), ...ramp(110, 101, 45), ...ramp(101, 106, 24), ...ramp(106, 100, 24), ...ramp(100, 104, 24)];
    const r = run(src, bars(p));
    expect(r.trades).toEqual([
      ["S", "10-01T03:00", "Close position order", "10-02T02:00"],
      ["L", "10-02T03:00", "Close Position (Max consecutive loss days)", "10-03T00:00"],
    ]);
    expect(r.pos.slice(48)).toEqual(Array(p.length - 48).fill(0));
  });
});

describe.each(VERSIONS)("v%i: max_drawdown is measured on realized equity and halts for good (r2review f3dd)", (v) => {
  it("an open drawdown past the limit does not halt; a closed one does, and later entries never fill", () => {
    const src = `${head(v)}strategy("t", overlay=true, initial_capital=100000)
strategy.risk.max_drawdown(2, strategy.percent_of_equity)
h = hour
if h == 0
    strategy.entry("L", strategy.long, qty=50)
if h == 20
    strategy.close_all()
if h == 23
    strategy.entry("N", strategy.long, qty=50)
plot(strategy.position_size, "pos")
`;
    // 10-01: L (50) dips 2.5% of equity below its fill, then ends up (no halt on realized equity); 10-02: N at 00:00,
    // the day ends with a realized drawdown past 2% at 21:00 (halted); 10-03 on: days nothing trades on
    const day1 = [...ramp(1000, 950, 10), ...ramp(950, 1005, 14)];
    const day2 = [...ramp(1005, 960, 24)];
    const p = [...day1, ...day2, ...ramp(960, 1010, 24), ...ramp(1010, 990, 24)];
    const r = run(src, bars(p));
    expect(r.trades).toEqual([
      ["L", "10-01T01:00", "Close position order", "10-01T21:00"],
      ["N", "10-02T00:00", "Close position order", "10-02T21:00"],
    ]);
    expect(r.pos.slice(45)).toEqual(Array(p.length - 45).fill(0));
  });
});

/**
 * A risk rule's "day" is the calendar day, not the day of the month: on a monthly chart every bar is the 1st, and each
 * one is a new day. TradingView probe r2review-2026-12 f3mo (BINANCE:BTCUSDT 1M, max_intraday_loss(3000, cash), a long
 * of 1 entered on every bar; v3 to v6): the long from 2017-09 is liquidated at 2018-01's low (9035), the entry placed on
 * that halted bar never fills, the one placed in 2018-02 fills at 2018-03's open and is liquidated there (6600.1), and
 * the one placed in 2018-04 opens at 2018-05's open; 28 such trades to 2026. Keyed by the day of the month, the engine
 * stayed halted after the first liquidation (and traded nothing on the probe's history). The probe's bars.
 */
describe.each([3, 4, 5, 6])("v%i: max_intraday_loss on a monthly chart, every bar a new day (r2review f3mo)", (v) => {
  it("trades again the month after the one a halt dropped the entry on", () => {
    const M = [
      [1501545600, 4261.48, 4745.42, 3400.0, 4724.89], [1504224000, 4689.89, 4939.19, 2817.0, 4378.51],
      [1506816000, 4378.49, 6498.01, 4110.0, 6463.0], [1509494400, 6463.0, 11300.03, 5325.01, 9838.96],
      [1512086400, 9837.0, 19798.68, 9380.0, 13716.36], [1514764800, 13715.65, 17176.24, 9035.0, 10285.1],
      [1517443200, 10285.1, 11786.01, 6000.01, 10326.76], [1519862400, 10325.64, 11710.0, 6600.1, 6923.91],
      [1522540800, 6922.0, 9759.82, 6430.0, 9246.01], [1525132800, 9246.01, 10020.0, 7032.95, 7485.01],
      [1527811200, 7485.01, 7786.69, 5750.0, 6390.07],
    ].map(([t, o, h, l, c]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: 1 }));
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "M", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`${head(v)}strategy("t", overlay=true, initial_capital=100000)
strategy.risk.max_intraday_loss(3000, strategy.cash)
strategy.entry("L", strategy.long, qty=1)
plot(strategy.position_size, "pos")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(M);
    expect(r.errors ?? []).toEqual([]);
    const out: any = s.render();
    expect(out.trades.map((t: any) => [new Date(t.entryTime).toISOString().slice(0, 7), t.entryPrice, t.exitId,
      new Date(t.exitTime).toISOString().slice(0, 7), t.exitPrice])).toEqual([
      ["2017-09", 4689.89, "Close Position (Max intraday Loss)", "2018-01", 9035],
      ["2018-03", 10325.64, "Close Position (Max intraday Loss)", "2018-03", 6600.1],
    ]);
    // the long from 2018-05's open is held to the end
    expect(r.series.find((p: any) => p.title === "pos").data.slice(-2).map((d: any) => d?.value ?? d)).toEqual([1, 1]);
  });
});
