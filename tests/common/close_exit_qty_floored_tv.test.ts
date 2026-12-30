/**
 * An explicit `qty` of `strategy.close` and `strategy.exit` is floored to the quantity step, like an entry's.
 *
 * TradingView (_probes/r3s-2026-12/cqfloor, BINANCE:BTCUSDT 1h, mincontract 0.00001): long 1 at 02:00, then
 * `close("L", qty = position_size / 3)` at 03:00 and 05:00 (v4 to v6; v3 has no qty there), or the same as
 * `exit(qty = position_size / 3, limit = close * 0.9)` (v3 to v6), and close_all at 07:00: 0.33333, then 0.22222 of the
 * 0.66667 left, then 0.44445. The engine sold 0.33333333, 0.22222222, 0.44444444 (2f43c2b2, v4: halves of what such
 * closes left). The bars and trades below are TradingView's for 2026-12-20 and 21 (the same in all seven runs).
 *
 * The exit form in v1 (`when =`) and v2 trades the same (_probes/r3rev-2026-12/strat b_cqx_v1, b_cqx_v2; v1 to v3 have no
 * qty on strategy.close, c_cqc_v2 and r3s c_v3 are compile errors). A qty that floors to nothing (0.000004 of the
 * 0.00001 step) sells everything: exit v1 to v6 (d_tinyx, strat3 for v1) and close v4 to v6 (e_tinyc), the 1 BTC at 04:00, where
 * the engine sold nothing and 0.00001 at 06:00.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const CANDLES: [number, number, number, number, number][] = [[1797724800000, 47076.65, 47076.66, 46806.89, 46979.92],
  [1797728400000, 46979.92, 47079.2, 46910.0, 47002.31],
  [1797732000000, 47002.3, 47005.25, 46588.23, 46670.94],
  [1797735600000, 46670.94, 46670.94, 46147.98, 46503.28],
  [1797739200000, 46503.28, 46530.0, 46362.19, 46398.99],
  [1797742800000, 46398.99, 46494.07, 46288.08, 46470.1],
  [1797746400000, 46470.09, 46704.14, 46470.09, 46532.54],
  [1797750000000, 46532.54, 46625.15, 46408.24, 46556.09],
  [1797753600000, 46556.06, 46667.86, 46491.49, 46589.47],
  [1797757200000, 46589.48, 46655.14, 46343.05, 46476.03],
  [1797760800000, 46476.03, 46493.27, 46262.51, 46389.37],
  [1797764400000, 46389.36, 46566.33, 46350.0, 46505.68],
  [1797768000000, 46505.68, 46600.67, 46418.02, 46511.36],
  [1797771600000, 46511.37, 47442.16, 46500.0, 47083.0],
  [1797775200000, 47083.0, 47083.01, 45900.0, 46176.95],
  [1797778800000, 46176.95, 46457.2, 46130.88, 46382.87],
  [1797782400000, 46382.87, 46848.77, 46331.43, 46756.63],
  [1797786000000, 46756.62, 46884.15, 46663.86, 46718.52],
  [1797789600000, 46718.52, 46999.8, 46683.42, 46871.27],
  [1797793200000, 46871.27, 46947.6, 46825.7, 46873.06],
  [1797796800000, 46873.05, 46959.0, 46589.2, 46589.21],
  [1797800400000, 46589.21, 46719.25, 46159.84, 46399.29],
  [1797804000000, 46399.29, 46504.67, 45738.0, 45982.8],
  [1797807600000, 45982.79, 46472.46, 45970.08, 46442.97],
  [1797811200000, 46442.96, 46472.66, 45917.65, 45993.58],
  [1797814800000, 45993.58, 46135.89, 45775.0, 46093.78],
  [1797818400000, 46093.78, 46227.51, 45510.72, 45644.5],
  [1797822000000, 45644.5, 45825.39, 45522.01, 45580.63],
  [1797825600000, 45580.0, 45722.01, 45391.25, 45683.58],
  [1797829200000, 45683.58, 45847.1, 45535.11, 45773.54],
  [1797832800000, 45773.54, 46055.84, 45673.12, 45857.7],
  [1797836400000, 45857.7, 46085.11, 45815.1, 45977.76],
  [1797840000000, 45977.76, 45983.57, 45260.0, 45297.6],
  [1797843600000, 45297.61, 45476.12, 45297.61, 45341.18],
  [1797847200000, 45341.18, 45371.71, 45100.01, 45120.01],
  [1797850800000, 45120.0, 45282.73, 44900.01, 45159.03],
  [1797854400000, 45159.03, 45174.59, 44966.0, 45062.17],
  [1797858000000, 45062.18, 45186.19, 44931.95, 45167.11],
  [1797861600000, 45166.21, 45367.35, 44673.05, 45074.73],
  [1797865200000, 45074.72, 45326.6, 44912.21, 45185.4],
  [1797868800000, 45185.41, 45480.0, 44964.74, 45240.12],
  [1797872400000, 45240.14, 45270.35, 44828.0, 44869.59],
  [1797876000000, 44869.59, 44924.54, 44743.0, 44826.73],
  [1797879600000, 44826.74, 44898.54, 44712.33, 44814.72],
  [1797883200000, 44814.72, 44837.61, 44468.0, 44716.56],
  [1797886800000, 44716.56, 44970.6, 44673.27, 44924.29],
  [1797890400000, 44924.29, 45244.76, 44909.7, 45127.27],
  [1797894000000, 45127.27, 45127.27, 44855.53, 45047.52]];
const TV: [string, string, number, number][] = [["12-20T02:00", "12-20T04:00", 46503.28, 0.33333],
  ["12-20T02:00", "12-20T06:00", 46470.09, 0.22222],
  ["12-20T02:00", "12-20T08:00", 46556.06, 0.44445],
  ["12-21T02:00", "12-21T04:00", 45580.0, 0.33333],
  ["12-21T02:00", "12-21T06:00", 45773.54, 0.22222],
  ["12-21T02:00", "12-21T08:00", 45977.76, 0.44445]];

const v1Src = `strategy("t", overlay=true, initial_capital=10000000)
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("X1", "L", qty=strategy.position_size / 3, limit=close * 0.9, when=hour == 3)
strategy.exit("X2", "L", qty=strategy.position_size / 3, limit=close * 0.9, when=hour == 5)
strategy.close_all(when=hour == 7)
`;
const src = (v: number, exit: boolean) => v === 1 ? v1Src : `//@version=${v}
strategy("t", overlay=true, initial_capital=10000000)
if hour == 1
    strategy.entry("L", strategy.long, qty=1)
if hour == 3
    ${exit ? 'strategy.exit("X1", "L", qty=strategy.position_size / 3, limit=close * 0.9)' : 'strategy.close("L", qty=strategy.position_size / 3)'}
if hour == 5
    ${exit ? 'strategy.exit("X2", "L", qty=strategy.position_size / 3, limit=close * 0.9)' : 'strategy.close("L", qty=strategy.position_size / 3)'}
if hour == 7
    strategy.close_all()
`;

describe.each([[1, true], [2, true], [3, true], [4, true], [5, true], [6, true], [4, false], [5, false], [6, false]] as const)("v%i (exit %s): an explicit qty is floored", (v, exit) => {
  it("matches TradingView's trades", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(src(v, exit));
    expect(c.errors).toEqual([]);
    s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
    const iso = (t: number) => new Date(t).toISOString().slice(5, 16);
    const out: any = s.render();
    const closed = out.trades.filter((t: any) => t.exitTime <= CANDLES[CANDLES.length - 1][0]);
    expect(closed.map((t: any) => [iso(t.entryTime), iso(t.exitTime), t.exitPrice, t.qty])).toEqual(TV);
  });
});

const TV_TINY: [string, string, number, number][] = [["12-20T02:00", "12-20T04:00", 46503.28, 1], ["12-21T02:00", "12-21T04:00", 45580.0, 1]];
const tiny = (v: number, exit: boolean) => v === 1 ? `strategy("t", overlay=true, initial_capital=10000000)
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("X1", "L", qty=0.000004, limit=close * 0.9, when=hour == 3)
strategy.exit("X2", "L", qty=0.000014, limit=close * 0.9, when=hour == 5)
strategy.close_all(when=hour == 7)
` : `//@version=${v}
strategy("t", overlay=true, initial_capital=10000000)
if hour == 1
    strategy.entry("L", strategy.long, qty=1)
if hour == 3
    ${exit ? 'strategy.exit("X1", "L", qty=0.000004, limit=close * 0.9)' : 'strategy.close("L", qty=0.000004)'}
if hour == 5
    ${exit ? 'strategy.exit("X2", "L", qty=0.000014, limit=close * 0.9)' : 'strategy.close("L", qty=0.000014)'}
if hour == 7
    strategy.close_all()
`;

describe.each([[1, true], [2, true], [3, true], [4, true], [5, true], [6, true], [4, false], [5, false], [6, false]] as const)("v%i (exit %s): a qty below the step", (v, exit) => {
  it("sells the whole position, as TradingView", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(tiny(v, exit));
    expect(c.errors).toEqual([]);
    s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
    const iso = (t: number) => new Date(t).toISOString().slice(5, 16);
    const out: any = s.render();
    const closed = out.trades.filter((t: any) => t.exitTime <= CANDLES[CANDLES.length - 1][0]);
    expect(closed.map((t: any) => [iso(t.entryTime), iso(t.exitTime), t.exitPrice, t.qty])).toEqual(TV_TINY);
  });
});
