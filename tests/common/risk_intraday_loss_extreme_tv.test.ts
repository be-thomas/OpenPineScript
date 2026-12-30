/**
 * strategy.risk.max_intraday_loss: the position is closed at the breaching bar's worst price (the low for a long,
 * the high for a short), not at the level where the loss reached the limit, and the exit is named
 * "Close Position (Max intraday Loss)". TradingView, _probes/r2t-2026-12/mil, v2 to v6: a long or short of 1 BTC
 * from every day's 01:00 open, reversed at 13:00, closed at 23:00, limit 1% of the day's starting equity; all 101
 * trades on the captured candles matched in each version (33 liquidations, every one at the bar's extreme).
 * TradingView's run starts 2026-10-15, before these candles: its equity at 2026-10-24 is 98040.06, used here as
 * the initial capital so that each day's 1% is the same.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_MIL_CANDLES, R2T_MIL_TV } from "./fixtures/btcusdt_1h_r2t_mil";
import { R2T_MIL2_CANDLES, R2T_MIL2_TV } from "./fixtures/btcusdt_1h_r2t_mil2";
import { R2T_MIL3_CANDLES, R2T_MIL3_TV } from "./fixtures/btcusdt_1h_r2t_mil3";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_MIL_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const head = (v: number) => `//@version=${v}
strategy("mil", overlay=true, initial_capital=98040.06)
strategy.risk.max_intraday_loss(1, strategy.percent_of_equity)
k = time >= timestamp(2026, 10, 15, 0, 0) ? hour : -1
d = dayofmonth % 2 == 0
`;
const whenSrc = (v: number) => head(v) + `strategy.entry("L", strategy.long, qty=1, when = k == 0 and d)
strategy.entry("S", strategy.short, qty=1, when = k == 0 and not d)
strategy.entry("S", strategy.short, qty=1, when = k == 12 and d)
strategy.entry("L", strategy.long, qty=1, when = k == 12 and not d)
strategy.close_all(when = k == 22)
`;
const ifSrc = (v: number) => head(v) + `if k == 0
    strategy.entry(d ? "L" : "S", d ? strategy.long : strategy.short, qty=1)
if k == 12
    strategy.entry(d ? "S" : "L", d ? strategy.short : strategy.long, qty=1)
if k == 22
    strategy.close_all()
`;

describe.each([2, 3, 4, 5, 6])("v%i: max_intraday_loss closes at the bar's worst price", (v) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(v >= 4 ? ifSrc(v) : whenSrc(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_MIL_TV["v2+v3+v4+v5+v6"].filter((t) => t[0] >= candles[0].time);
    expect(tv.filter((t) => t[6] === "Close Position (Max intraday Loss)").length).toBeGreaterThan(5);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId ?? t.id]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
  });
});

const toCandles = (rows: [number, number, number, number, number][]): Candle[] =>
  rows.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const trades = (r: any) => r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId ?? t.id]);
const expected = (tv: any[], from: number) => tv.filter((t) => t[0] >= from).map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]);

/**
 * _probes/r2t-2026-12/mil2 (v2 to v6, 0.5% limit, identical trades in every version): positions held overnight, reversed
 * or closed the next morning. The day starts at its first bar's open (a loss reached on 12-08 00:00 halts there); an
 * open that already breaches closes the position at that open, a zero-length trade when a reversal filled there; and the
 * profit a trade closed at that open realized is not counted for the check on its bar (11-12 05:00: 477 counted
 * against a 460 limit, 283 with the profit). TradingView's equity at these candles' start is 99403.4.
 */
const mil2 = (v: number) => `//@version=${v}
strategy("mil2", overlay=true, initial_capital=99403.4)
strategy.risk.max_intraday_loss(0.5, strategy.percent_of_equity)
on = time >= timestamp(2026, 10, 15, 0, 0)
h = hour
dn = ${v >= 5 ? "math.floor" : "floor"}(time / 86400000)
c = dn % 4
up = ${v >= 5 ? "math.floor" : "floor"}(dn / 4) % 2 == 0
` + (v === 6 ? `if on and (c == 0 or c == 2) and h == 0
    strategy.entry(up ? "L" : "S", up ? strategy.long : strategy.short, qty=1)
if on and c == 1 and h == 4
    strategy.entry(up ? "S" : "L", up ? strategy.short : strategy.long, qty=1)
if on and c == 3 and h == 4
    strategy.close_all()
if on and c == 3 and h == 6
    strategy.entry(up ? "S" : "L", up ? strategy.short : strategy.long, qty=1)
if on and (c == 1 or c == 3) and h == 19
    strategy.close_all()
` : `strategy.entry("L", strategy.long, qty=1, when = on and (c == 0 or c == 2) and h == 0 and up)
strategy.entry("S", strategy.short, qty=1, when = on and (c == 0 or c == 2) and h == 0 and not up)
strategy.entry("S", strategy.short, qty=1, when = on and c == 1 and h == 4 and up)
strategy.entry("L", strategy.long, qty=1, when = on and c == 1 and h == 4 and not up)
strategy.close_all(when = on and c == 3 and h == 4)
strategy.entry("S", strategy.short, qty=1, when = on and c == 3 and h == 6 and up)
strategy.entry("L", strategy.long, qty=1, when = on and c == 3 and h == 6 and not up)
strategy.close_all(when = on and (c == 1 or c == 3) and h == 19)
`);

/**
 * _probes/r2t-2026-12/mil3 (v2 to v6, 1% limit, identical trades): an entry placed at 23:00 of a halted day never fills
 * at the next open, while after a day not halted it does; and a loss a reversal realized at the open counts (12-14
 * 13:00: halted at that bar's high). TradingView's equity at these candles' start (10-23 22:00, flat) is 100389.04.
 */
const mil3 = (v: number) => `//@version=${v}
strategy("mil3", overlay=true, initial_capital=100389.04)
strategy.risk.max_intraday_loss(1, strategy.percent_of_equity)
k = time >= timestamp(2026, 10, 15, 0, 0) ? hour : -1
d = dayofmonth % 2 == 0
` + (v === 6 ? `if k == 0
    strategy.entry(d ? "L" : "S", d ? strategy.long : strategy.short, qty=1)
if k == 12
    strategy.entry(d ? "S" : "L", d ? strategy.short : strategy.long, qty=1)
if k == 20
    strategy.close_all()
if k == 23
    strategy.entry("N", strategy.long, qty=1)
` : `strategy.entry("L", strategy.long, qty=1, when = k == 0 and d)
strategy.entry("S", strategy.short, qty=1, when = k == 0 and not d)
strategy.entry("S", strategy.short, qty=1, when = k == 12 and d)
strategy.entry("L", strategy.long, qty=1, when = k == 12 and not d)
strategy.close_all(when = k == 20)
strategy.entry("N", strategy.long, qty=1, when = k == 23)
`);

describe.each([2, 3, 4, 5, 6])("v%i: max_intraday_loss, day start, open breach, realized P&L, halted orders", (v) => {
  it("mil2 matches TradingView's trades", () => {
    const c = toCandles(R2T_MIL2_CANDLES);
    const r: any = runScript(mil2(v), { candles: c, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    expect(trades(r)).toEqual(expected(R2T_MIL2_TV["v2+v3+v4+v5+v6"], c[0].time));
  });
  it("mil3 matches TradingView's trades", () => {
    const c = toCandles(R2T_MIL3_CANDLES);
    const r: any = runScript(mil3(v), { candles: c, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    expect(trades(r)).toEqual(expected(R2T_MIL3_TV["v2+v3+v4+v5+v6"], c[0].time));
  });
});
