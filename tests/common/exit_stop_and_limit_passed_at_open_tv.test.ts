/**
 * A strategy.exit whose stop and limit the bar's open has BOTH passed fills the stop, at the open, slipped as a stop.
 *
 * TradingView (_probes/r4e1-2026-12/b6, BINANCE:BTCUSDT 1h, slippage = 2): a long of 1 entered at the open with
 * exit(stop = close + so, limit = close - lo) placed on the same bar (bothx, v1 to v6), or three bars later on a held
 * position (bothxh, v2, v4, v6), with so/lo = 10/20, 20/10 and 10/10 by day: every exit sells at the open less 2 ticks
 * (a stop, slipped), whichever level is nearer the open; the short mirrors it. The engine filled the limit at the open,
 * unslipped (4fe5b66e, 2025-12-21 17:00: 88359.18 where TradingView has 88359.2; d54a0365, 2026-12-07 03:00).
 * All 108 trades of each capture match; the bars and trades below are TradingView's for 2026-12-20 to 22.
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
  [1797894000000, 45127.27, 45127.27, 44855.53, 45047.52],
  [1797897600000, 45047.52, 45166.66, 44950.0, 45025.52],
  [1797901200000, 45025.52, 45159.12, 44802.6, 45085.88],
  [1797904800000, 45085.89, 45611.57, 45020.0, 45475.12],
  [1797908400000, 45475.12, 45893.06, 45407.05, 45854.77],
  [1797912000000, 45854.99, 45917.13, 45581.82, 45623.16],
  [1797915600000, 45623.16, 45655.66, 44717.17, 44809.43],
  [1797919200000, 44809.65, 45014.86, 44640.09, 44858.66],
  [1797922800000, 44858.67, 44990.63, 44729.86, 44956.43],
  [1797926400000, 44957.14, 45637.97, 44836.09, 45533.89],
  [1797930000000, 45533.89, 45678.9, 45295.03, 45377.22],
  [1797933600000, 45377.22, 45737.97, 45290.01, 45612.01],
  [1797937200000, 45612.02, 45652.91, 45240.06, 45277.53],
  [1797940800000, 45277.53, 45555.0, 45189.57, 45224.98],
  [1797944400000, 45224.98, 45285.78, 45072.9, 45156.0],
  [1797948000000, 45155.99, 45539.54, 45142.75, 45486.19],
  [1797951600000, 45486.19, 45653.1, 45284.41, 45562.22],
  [1797955200000, 45562.22, 45666.0, 45250.02, 45370.63],
  [1797958800000, 45370.63, 45372.45, 44952.53, 45065.7],
  [1797962400000, 45065.7, 45337.07, 45002.94, 45313.47],
  [1797966000000, 45313.47, 45570.0, 45183.53, 45443.09],
  [1797969600000, 45443.1, 47093.33, 45424.73, 47054.6],
  [1797973200000, 47054.61, 48253.04, 46864.71, 48042.62],
  [1797976800000, 48042.61, 49588.0, 47961.97, 48754.86],
  [1797980400000, 48754.86, 48795.62, 47929.74, 48033.77]];
const TV_SAME_BAR: [string, string, number, number, number, string][] = [["12-20T02:00", "12-20T02:00", 47002.32, 47002.28, 1.0, "XL"],
  ["12-20T14:00", "12-20T14:00", 47082.98, 47083.02, 1.0, "XS"],
  ["12-21T02:00", "12-21T02:00", 46093.8, 46093.76, 1.0, "XL"],
  ["12-21T14:00", "12-21T14:00", 45166.19, 45166.23, 1.0, "XS"],
  ["12-22T02:00", "12-22T02:00", 45085.91, 45085.87, 1.0, "XL"],
  ["12-22T14:00", "12-22T14:00", 45155.97, 45156.01, 1.0, "XS"]];
const TV_HELD: [string, string, number, number, number, string][] = [["12-20T02:00", "12-20T05:00", 47002.32, 46398.97, 1.0, "XL"],
  ["12-20T14:00", "12-20T17:00", 47082.98, 46756.64, 1.0, "XS"],
  ["12-21T02:00", "12-21T05:00", 46093.8, 45683.56, 1.0, "XL"],
  ["12-21T14:00", "12-21T17:00", 45166.19, 45240.16, 1.0, "XS"],
  ["12-22T02:00", "12-22T05:00", 45085.91, 45623.14, 1.0, "XL"],
  ["12-22T14:00", "12-22T17:00", 45155.97, 45370.65, 1.0, "XS"]];

const SRC: Record<string, string> = {
  "bothx_v1": `strategy("e1 bothx v1", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 1)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 13)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothx_v2": `//@version=2
strategy("e1 bothx v2", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 1)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 13)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothx_v3": `//@version=3
strategy("e1 bothx v3", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 1)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 13)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothx_v4": `//@version=4
strategy("e1 bothx v4", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 1)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 13)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothx_v5": `//@version=5
strategy("e1 bothx v5", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 1)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 13)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothx_v6": `//@version=6
strategy("e1 bothx v6", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
if hour == 1
    strategy.entry("L", strategy.long, qty=1)
    strategy.exit("XL", "L", stop=close + so, limit=close - lo)
if hour == 11
    strategy.close_all()
if hour == 13
    strategy.entry("S", strategy.short, qty=1)
    strategy.exit("XS", "S", stop=close - so, limit=close + lo)
if hour == 23
    strategy.close_all()
plot(strategy.position_size, "pos")
`,
  "bothxh_v2": `//@version=2
strategy("e1 bothxh v2", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 4)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 16)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothxh_v4": `//@version=4
strategy("e1 bothxh v4", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
strategy.entry("L", strategy.long, qty=1, when=hour == 1)
strategy.exit("XL", "L", stop=close + so, limit=close - lo, when=hour == 4)
strategy.close_all(when=hour == 11)
strategy.entry("S", strategy.short, qty=1, when=hour == 13)
strategy.exit("XS", "S", stop=close - so, limit=close + lo, when=hour == 16)
strategy.close_all(when=hour == 23)
plot(strategy.position_size, "pos")
`,
  "bothxh_v6": `//@version=6
strategy("e1 bothxh v6", overlay=true, initial_capital=100000000, slippage=2)
k = dayofmonth % 3
so = k == 0 ? 10 : k == 1 ? 20 : 10
lo = k == 0 ? 20 : k == 1 ? 10 : 10
if hour == 1
    strategy.entry("L", strategy.long, qty=1)
if hour == 4
    strategy.exit("XL", "L", stop=close + so, limit=close - lo)
if hour == 11
    strategy.close_all()
if hour == 13
    strategy.entry("S", strategy.short, qty=1)
if hour == 16
    strategy.exit("XS", "S", stop=close - so, limit=close + lo)
if hour == 23
    strategy.close_all()
plot(strategy.position_size, "pos")
`
};

function run(src: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
  const iso = (t: number) => new Date(t).toISOString().slice(5, 16);
  const out: any = s.render();
  return out.trades.filter((t: any) => t.exitTime <= CANDLES[CANDLES.length - 1][0])
    .map((t: any) => [iso(t.entryTime), iso(t.exitTime), t.entryPrice, t.exitPrice, t.qty, t.exitId]);
}

describe.each(Object.keys(SRC))("%s: stop and limit both passed by the open", (name) => {
  it("fills the stop at the open, slipped, as TradingView", () => {
    expect(run(SRC[name])).toEqual(name.startsWith("bothxh") ? TV_HELD : TV_SAME_BAR);
  });
});
