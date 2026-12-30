/**
 * A re-call of a pending entry that changes its quantity re-creates it, as a re-call that moves its price does
 * (xorder_created_first_tv.test.ts): the quantity counts the position it would reverse, and a default size the
 * equity the call sizes it with. At one price, the order created later fills second.
 *
 * TradingView probes _probes/r4e2-2026-12/xorderJ, BINANCE:BTCUSDT 1h from 2025-01-01: stop entries "up" (stop at the
 * 10-bar high) and "dn" (the 10-bar low) and exits "upx" / "dnx" (stops at the low / high of the bar the position last
 * changed on), all re-called on every bar.
 *   J1 (qty 1; v1 to v6): "dn", placed while flat at the low a long's exit also sits at, is re-called after the long opens:
 *     now a reversal of it, a new order, it fills after the exit (2025-01-28 20:00: the exit closes the long, then
 *     "dn" opens 2). The engine kept "dn" as created while flat and reversed with it first.
 *   J2 (100% of equity; v2 to v6, margins 0 in v6): "up", re-called while a short is open, is a new order on every bar its size follows the
 *     equity, so it fills after the short's exit moved bars before (2025-01-10 17:00).
 * Every closed trade to 2025-02-14 is compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDERJ_CANDLES, R4E2_XORDERJ_TV } from "./fixtures/btcusdt_1h_r4e2_xorderj";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDERJ_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, variant: string): string {
  const ta = v >= 5 ? "ta." : "";
  const props = variant === "J1"
    ? `, initial_capital=${v === 4 ? 10000 : 10000000}`
    : `, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=100${v === 6 ? ", margin_long=0, margin_short=0" : ""}`;
  const q = variant === "J1" ? ", qty=1" : "";
  return `//@version=${v}
strategy("xorder ${variant}", overlay=true${props})
lo = ${ta}lowest(low, 10)
hi = ${ta}highest(high, 10)
chg = strategy.position_size != strategy.position_size[1]
lstop = ${ta}valuewhen(chg, lo, 0)
sstop = ${ta}valuewhen(chg, hi, 0)
strategy.entry("up", strategy.long${q}, stop=hi)
strategy.entry("dn", strategy.short${q}, stop=lo)
strategy.exit("upx", "up", stop=lstop)
strategy.exit("dnx", "dn", stop=sstop)
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_XORDERJ_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("a re-call that changes an entry's quantity re-creates it (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4E2_XORDERJ_TV[key]);
  });
});
