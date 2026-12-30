/**
 * The broker emulator's path through a bar when the high and the low are equally far from the open.
 *
 * TradingView, v2 to v6 (_probes/r3s-2026-12/tie, BINANCE:USDCUSDT 1m, a long of 1 entered every bar with a 1-tick
 * target and a 1-tick stop, both reached on most bars): the path is open, the nearer extreme, the other, close, with the
 * distances compared in float64. On every bar whose distances were EXACTLY equal (69 bars at v3, 114 at v6) the stop at
 * the low filled: the low comes first. A bar equal only in decimals follows the smaller float difference (1.00064 /
 * 1.00062 / 1.0006: high first). The engine sent exact ties to the high (BINANCE:BTCUSDT 1h 2026-08-28 08:00, O 79660
 * H 79840 L 79480, in user strategies: TradingView's short took its 10-point target, the engine its stop).
 * The bars and trades below are TradingView's, 2026-12-26 01:09 to 01:39 (identical at v3 and v6).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const CANDLES: [number, number, number, number, number][] = [[1798247340000, 1.0006, 1.00062, 1.0006, 1.00061],
  [1798247400000, 1.0006, 1.00061, 1.0006, 1.00061],
  [1798247460000, 1.00061, 1.00062, 1.0006, 1.00062],
  [1798247520000, 1.00062, 1.00064, 1.0006, 1.00064],
  [1798247580000, 1.00063, 1.00064, 1.00063, 1.00064],
  [1798247640000, 1.00064, 1.00064, 1.00063, 1.00064],
  [1798247700000, 1.00064, 1.00065, 1.00063, 1.00064],
  [1798247760000, 1.00064, 1.00065, 1.00063, 1.00063],
  [1798247820000, 1.00064, 1.00065, 1.00063, 1.00064],
  [1798247880000, 1.00064, 1.00065, 1.00063, 1.00064],
  [1798247940000, 1.00064, 1.00065, 1.00063, 1.00064],
  [1798248000000, 1.00065, 1.00065, 1.00063, 1.00063],
  [1798248060000, 1.00064, 1.00064, 1.00063, 1.00064],
  [1798248120000, 1.00063, 1.00065, 1.00063, 1.00065],
  [1798248180000, 1.00065, 1.00082, 1.00064, 1.0007],
  [1798248240000, 1.00068, 1.0007, 1.00064, 1.00068],
  [1798248300000, 1.00069, 1.0007, 1.00068, 1.00069],
  [1798248360000, 1.00068, 1.0007, 1.00068, 1.00069],
  [1798248420000, 1.00069, 1.00069, 1.00068, 1.00069],
  [1798248480000, 1.00068, 1.00069, 1.00067, 1.00068],
  [1798248540000, 1.00067, 1.00068, 1.00067, 1.00067],
  [1798248600000, 1.00068, 1.00069, 1.00067, 1.00069],
  [1798248660000, 1.00068, 1.00069, 1.00068, 1.00068],
  [1798248720000, 1.00069, 1.00069, 1.00067, 1.00068],
  [1798248780000, 1.00068, 1.00069, 1.00068, 1.00068],
  [1798248840000, 1.00069, 1.00069, 1.00068, 1.00069],
  [1798248900000, 1.00069, 1.00069, 1.00067, 1.00068],
  [1798248960000, 1.00067, 1.00069, 1.00067, 1.00068],
  [1798249020000, 1.00068, 1.00069, 1.00067, 1.00069],
  [1798249080000, 1.00069, 1.00069, 1.00067, 1.00068],
  [1798249140000, 1.00068, 1.00069, 1.00067, 1.00068]];
/** TradingView's trades over those bars: [entry time, exit time, entry price, exit price] */
const TV: [number, number, number, number][] = [[1798247400000, 1798247400000, 1.0006, 1.00061],
  [1798247460000, 1798247460000, 1.00061, 1.0006],
  [1798247520000, 1798247520000, 1.00062, 1.00063],
  [1798247580000, 1798247580000, 1.00063, 1.00064],
  [1798247640000, 1798247640000, 1.00064, 1.00063],
  [1798247700000, 1798247700000, 1.00064, 1.00063],
  [1798247760000, 1798247760000, 1.00064, 1.00063],
  [1798247820000, 1798247820000, 1.00064, 1.00063],
  [1798247880000, 1798247880000, 1.00064, 1.00063],
  [1798247940000, 1798247940000, 1.00064, 1.00063],
  [1798248000000, 1798248000000, 1.00065, 1.00064],
  [1798248060000, 1798248060000, 1.00064, 1.00063],
  [1798248120000, 1798248120000, 1.00063, 1.00064],
  [1798248180000, 1798248180000, 1.00065, 1.00064],
  [1798248240000, 1798248240000, 1.00068, 1.00069],
  [1798248300000, 1798248300000, 1.00069, 1.0007],
  [1798248360000, 1798248360000, 1.00068, 1.00069],
  [1798248420000, 1798248420000, 1.00069, 1.00068],
  [1798248480000, 1798248480000, 1.00068, 1.00067],
  [1798248540000, 1798248540000, 1.00067, 1.00068],
  [1798248600000, 1798248600000, 1.00068, 1.00067],
  [1798248660000, 1798248660000, 1.00068, 1.00069],
  [1798248720000, 1798248720000, 1.00069, 1.00068],
  [1798248780000, 1798248780000, 1.00068, 1.00069],
  [1798248840000, 1798248840000, 1.00069, 1.00068],
  [1798248900000, 1798248900000, 1.00069, 1.00068],
  [1798248960000, 1798248960000, 1.00067, 1.00068],
  [1798249020000, 1798249020000, 1.00068, 1.00067],
  [1798249080000, 1798249080000, 1.00069, 1.00068],
  [1798249140000, 1798249140000, 1.00068, 1.00067]];

const head = (v: number) => `//@version=${v}\n`;
describe.each([2, 3, 4, 5, 6])("v%i: equal distances to the high and the low take the low first", (v) => {
  it("every trade exits where TradingView's did", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:USDCUSDT", timeframe: "1", mintick: 0.00001, mincontract: 1, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`${head(v)}strategy("t", overlay=true, initial_capital=1000000)
strategy.entry("L", strategy.long, qty=1)
strategy.exit("x", "L", profit=1, loss=1)
`);
    expect(c.errors).toEqual([]);
    s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
    const out: any = s.render();
    const got = out.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, +t.exitPrice.toFixed(5)]);
    expect(got).toEqual(TV);
  });
  it("a synthetic exact tie: a short's target below the open fills before its stop above", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`${head(v)}strategy("t", overlay=true, initial_capital=1000000)
if time == 1787900400000
    strategy.entry("S", strategy.short, qty=1)
strategy.exit("x", "S", profit=1000, loss=1000)
`);
    expect(c.errors).toEqual([]);
    const H = 3600_000, T0 = Date.UTC(2026, 7, 28, 7);
    s.runHistory([
      { time: T0, open: 79904.21, high: 79904.21, low: 79573.36, close: 79660, volume: 1 },
      { time: T0 + H, open: 79660, high: 79840, low: 79480, close: 79516.78, volume: 1 },
    ]);
    const out: any = s.render();
    expect(out.trades.map((t: any) => [t.entryPrice, t.exitPrice])).toEqual([[79660, 79650]]);
  });
});
