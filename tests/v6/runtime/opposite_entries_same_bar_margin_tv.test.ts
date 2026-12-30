/**
 * Two market entries the opposite way placed on one bar while flat, under v6's default 100% margin: the first fills,
 * the second is refused and the first position stays.
 *
 * TradingView, v6 defaults (_probes/r3s-2026-12/btc2 rev2a, BINANCE:BTCUSDT 1h, 100% of equity each): `entry("L")` then
 * `entry("S")` at 01:00 leave a long until close_all at 06:00; `entry("S")` then `entry("L")` at 08:00 leave a short
 * (margin-called in part at 09:00's high) until 13:00. The position the first one opened keeps its margin: the second
 * was placed flat, so it is not a reversal the script asked for. With qty 1 on 10,000,000 (rev2b) the second reverses
 * the first, as at v2 to v5 where there is no margin by default. The engine freed the first position's margin and
 * reversed it (user strategies that enter both ways on one bar, e.g. 2c4ed7db).
 * The bars and trades below are TradingView's for 2026-12-24 (its sizes follow its own equity, so they are not compared).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../../runtime/v1/session";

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
const TV: [string, string, string, string, number][] = [["L", "12-24T02:00", "Close position order", "12-24T06:00", 47743.94],
  ["S", "12-24T09:00", "Margin call", "12-24T09:00", 48354.99],
  ["S", "12-24T09:00", "Close position order", "12-24T13:00", 48505.44]];

const SRC = `//@version=6
strategy("t", overlay=true, default_qty_type=strategy.percent_of_equity, default_qty_value=100, initial_capital=100000)
h = hour
if h == 1
    strategy.entry("L", strategy.long)
    strategy.entry("S", strategy.short)
if h == 5
    strategy.close_all()
if h == 8
    strategy.entry("S", strategy.short)
    strategy.entry("L", strategy.long)
if h == 12
    strategy.close_all()
`;

describe("v6: an opposite entry placed flat beside another is refused for the margin the first one holds", () => {
  it("matches TradingView's trades", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(SRC);
    expect(c.errors).toEqual([]);
    s.runHistory(CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 })));
    const iso = (t: number) => new Date(t).toISOString().slice(5, 16);
    const out: any = s.render();
    const exitName = (t: any) => (t.exitComment === "Margin call" || t.exitId === "Margin call") ? "Margin call" : t.exitId;
    expect(out.trades.map((t: any) => [t.entryId, iso(t.entryTime), exitName(t), iso(t.exitTime), t.exitPrice])).toEqual(TV);
  });
});
