/**
 * `trail_offset` is truncated to whole ticks as it is, float noise included: 0.29 / 0.01 is 28.999999999999996, so 28 ticks.
 *
 * TradingView, v2 to v6 (_probes/r3s-2026-12/troff, BINANCE:BTCUSDT 1h): a long of 1 with `strategy.exit(trail_points = 10,
 * trail_offset = 0.29 / 0.01)` closes at its bar's high less 0.28, all 53 trades of every version. The engine nudged the
 * offset up before truncating (29 ticks), one tick off TradingView in strategies that compute the offset (880d868e:
 * close * 1% / mintick = 65215.99999999999 trailed 65215 ticks). The bars and trades below are TradingView's for 2026-12-24.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const CANDLES: [number, number, number, number, number][] = [[1798070400000, 47067.7, 47168.45, 46889.68, 47024.43],
  [1798074000000, 47024.43, 47241.61, 46910.82, 47113.61],
  [1798077600000, 47113.6, 47282.48, 47105.76, 47171.81],
  [1798081200000, 47171.82, 47205.41, 47000.47, 47168.4],
  [1798084800000, 47168.43, 47296.92, 47132.78, 47199.45],
  [1798088400000, 47199.46, 47905.44, 47182.44, 47743.94],
  [1798092000000, 47743.94, 47987.9, 47546.5, 47624.14],
  [1798095600000, 47624.14, 47889.99, 47620.01, 47820.59],
  [1798099200000, 47820.6, 48282.4, 47802.3, 48089.55],
  [1798102800000, 48089.55, 48354.99, 48048.39, 48248.32],
  [1798106400000, 48248.32, 48400.0, 48105.27, 48223.17],
  [1798110000000, 48223.18, 48486.66, 48080.84, 48318.37],
  [1798113600000, 48318.37, 48560.4, 48220.0, 48505.62],
  [1798117200000, 48505.44, 48762.73, 48459.51, 48579.28],
  [1798120800000, 48579.29, 49146.67, 48155.23, 49049.29],
  [1798124400000, 49049.29, 49907.81, 49014.3, 49370.35],
  [1798128000000, 49370.82, 49964.84, 49348.62, 49793.51],
  [1798131600000, 49793.52, 49897.35, 49433.16, 49602.81],
  [1798135200000, 49602.81, 49608.24, 48485.0, 48693.46],
  [1798138800000, 48693.45, 48729.71, 48287.03, 48363.15],
  [1798142400000, 48363.14, 48643.14, 48201.01, 48593.35],
  [1798146000000, 48593.34, 48622.82, 48417.86, 48598.96],
  [1798149600000, 48600.1, 49499.08, 48547.45, 49055.1],
  [1798153200000, 49055.1, 49380.0, 49005.46, 49212.94]];
const TV: [string, string, string, string, number][] = [["L", "12-24T01:00", "X", "12-24T01:00", 47241.33],
  ["L", "12-24T04:00", "X", "12-24T04:00", 47296.64],
  ["L", "12-24T07:00", "X", "12-24T07:00", 47889.71],
  ["L", "12-24T10:00", "X", "12-24T10:00", 48399.72],
  ["L", "12-24T13:00", "X", "12-24T13:00", 48762.45],
  ["L", "12-24T16:00", "X", "12-24T16:00", 49964.56],
  ["L", "12-24T19:00", "X", "12-24T19:00", 48729.43],
  ["L", "12-24T22:00", "X", "12-24T22:00", 49498.8]];

const SRC = `strategy("t", overlay=true, initial_capital=10000000)
off = 0.29 / 0.01
if hour % 3 == 0 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=1)
strategy.exit("X", "L", trail_points=10, trail_offset=off)
`;

describe.each([2, 3, 4, 5, 6])("v%i: trail_offset truncates its float value", (v) => {
  it("matches TradingView's trades", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}\n` + SRC);
    expect(c.errors).toEqual([]);
    s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
    const iso = (t: number) => new Date(t).toISOString().slice(5, 16);
    const out: any = s.render();
    expect(out.trades.map((t: any) => [t.entryId, iso(t.entryTime), t.exitId, iso(t.exitTime), t.exitPrice])).toEqual(TV);
  });
});
