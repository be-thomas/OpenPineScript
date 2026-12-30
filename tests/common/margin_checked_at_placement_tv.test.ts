/**
 * The margin admits a stop or limit order when a call creates it, at the placing bar's close: a call it refuses places
 * nothing and leaves an order already working as it was.
 *
 * TradingView probes _probes/r4s2-2026-12/mgnplace, BINANCE:BTCUSDT 1h, December 2026 (v4 and v5 declare
 * margin_long = margin_short = 100; v6 has it by default). From 2026-12-01, while flat, every bar:
 *   M1 (v4, v5, v6): strategy.order short stop at the 11-bar lowest low, 99% of equity: placed only on a close within
 *      1/0.99 of the level (the engine filled every touch of the level).
 *   M2 (v4, v5, v6): the same with a long limit at that low.
 *   M2a (v6): M2 at 100% of equity: never fills.
 *   M3 (v5, v6): a short stop at close * 0.996 every fourth call, at close * 0.97 (refused) on the others: the first
 *      one still fills two and three bars later.
 *   M5 (v6): margin_short = 50 at 199% of equity.
 * Everything closes at hours divisible by 6. Every closed trade of each capture is compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S2_MGN_CANDLES, R4S2_MGN_TV } from "./fixtures/btcusdt_1h_r4s2_mgnplace";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4S2_MGN_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(variant: string, v: number): string {
  const pct = variant === "M2a" ? 100 : variant === "M5" ? 199 : 99;
  const margin = variant === "M5" ? ", margin_short=50" : v < 6 ? ", margin_long=100, margin_short=100" : "";
  const ta = v >= 5 ? "ta." : "";
  const math = v >= 5 ? "math." : "";
  const head = `//@version=${v}
strategy("mgn ${variant}", overlay=true, pyramiding=1, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=${pct}${margin})
on = time >= timestamp(2026, 12, 1, 0, 0)
`;
  const tail = `if strategy.position_size != 0 and hour % 6 == 0
    strategy.close_all()
`;
  if (variant === "M3") return head + `var float A = na
var int k = 0
if on and strategy.position_size == 0
    k := k + 1
    if k % 4 == 1
        A := ${math}round_to_mintick(close * 0.996)
        strategy.order("S", strategy.short, stop=A)
    else
        strategy.order("S", strategy.short, stop=${math}round_to_mintick(close * 0.97))
if strategy.position_size != 0 and hour % 6 == 0
    strategy.close_all()
    k := 0
`;
  const order = variant.startsWith("M2") ? `strategy.order("BuyLim", strategy.long, limit=ll)` : `strategy.order("SellStop", strategy.short, stop=ll)`;
  return head + `ll = ${ta}lowest(low, 11)
if on and strategy.position_size == 0
    ${order}
` + tail;
}

const CASES = Object.keys(R4S2_MGN_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("a stop or limit order is admitted by the margin when a call creates it (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(variant, v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const last = candles[candles.length - 1].time;
    const got = r.trades.filter((t: any) => t.exitTime <= last)
      .map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4S2_MGN_TV[key]);
  });
});
