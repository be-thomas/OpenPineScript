/**
 * An exit of a trade opened earlier on the bar still fills when an entry nets that trade away at the exit's price: it
 * sells (buys) its size, opening a trade the other way under the exit's id.
 *
 * TradingView probes _probes/r4e2-2026-12/xorderJ J1 (v4), _probes/r4s2-2026-12/xnet J1 (v1 to v5) and xnet2 J1m (v6, margin 0;
 * at the default 100% margin the 10,000 of capital funds no trade of 1 BTC), BINANCE:BTCUSDT 1h:
 * stop entries "up" (long, at the 10-bar high) and "dn" (short, at the 10-bar low), qty 1, and exits "upx" / "dnx" at
 * the opposite extreme as of the last position change, all called every bar. 2025-06-10 13:00, flat: "up" fills at
 * 109851.8, then on the way down "dn" (placed flat, so a plain order of 1) nets the long at 109056.9 and "upx", at the
 * same price, sells 1: a short "upx" held to 19:00 (the engine dropped the exit and opened the short at 14:00 from "dn").
 * The trades from 2025-06-05 to 2025-06-12 are compared (the run converges on TradingView's well before).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S2_XNET_CANDLES, R4S2_XNET_TV } from "./fixtures/btcusdt_1h_r4s2_xnet";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S2_XNET_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number): string {
  const ta = v >= 5 ? "ta." : "";
  return `${v === 1 ? "" : `//@version=${v}\n`}strategy("xnet J1 v${v}", overlay=true, initial_capital=10000${v >= 6 ? ", margin_long=0, margin_short=0" : ""})
lo = ${ta}lowest(low, 10)
hi = ${ta}highest(high, 10)
chg = strategy.position_size != strategy.position_size[1]
lstop = ${ta}valuewhen(chg, lo, 0)
sstop = ${ta}valuewhen(chg, hi, 0)
strategy.entry("up", strategy.long, qty=1, stop=hi)
strategy.entry("dn", strategy.short, qty=1, stop=lo)
strategy.exit("upx", "up", stop=lstop)
strategy.exit("dnx", "dn", stop=sstop)
`;
}

describe("an exit still fills after an entry netted its trade at the same price (TradingView)", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
    const r: any = runScript(source(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const [from, to] = [R4S2_XNET_TV[0][0], R4S2_XNET_TV[R4S2_XNET_TV.length - 1][1]];
    const got = r.trades.filter((t: any) => t.entryTime >= from && t.exitTime <= to)
      .map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4S2_XNET_TV);
  });
});
