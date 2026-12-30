/**
 * A stop-limit entry becomes a limit order only when its stop is reached; the limit is then checked on the rest of
 * the bar's path from that point. A limit already reached at the trigger fills at the trigger point.
 *
 * TradingView probes _probes/r4e2-2026-12/stoplim, BINANCE:BTCUSDT 1h, December 2026: each day from 03:00 to 07:00
 * while flat, `strategy.entry("E", qty=1, stop=st, limit=lm)`, levels fixed at 03:00; everything is closed at 08:00.
 *   SL1 (v1 to v6): long, stop = limit = the 03:00 high + 0.01. A bar opening below the levels and rising through
 *     them fills at the level; the engine used to fill such a bar at its open (the buy limit was "touched" there
 *     before the stop had triggered).
 *   SL2 (v2, v4, v6): long, stop = the 03:00 high + 100, limit = the 03:00 high + 0.01: after the trigger the price
 *     must come back down to the limit.
 *   SL3 (v2, v4, v6): short, stop = limit = the 03:00 low - 0.01.
 * Every closed trade of each capture is compared, with its entry and exit prices.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES } from "./fixtures/btcusdt_1h_r4e2_xorder";
import { R4E2_STOPLIM_TV } from "./fixtures/btcusdt_1h_r4e2_stoplim";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, variant: string): string {
  const [dir, st, lm] = variant === "SL1" ? ["long", "high + 0.01", "high + 0.01"]
    : variant === "SL2" ? ["long", "high + 100", "high + 0.01"] : ["short", "low - 0.01", "low - 0.01"];
  const decl = (n: string, e: string) => (v >= 3 ? `${n} = 0.0\n${n} := hour == 3 ? ${e} : nz(${n}[1])\n` : `${n} = hour == 3 ? ${e} : nz(${n}[1])\n`);
  const head = `//@version=${v}
strategy("stoplim ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
` + decl("st", st) + decl("lm", lm);
  const cond = "on and hour >= 3 and hour < 8 and strategy.position_size == 0";
  if (v >= 5) return head + `if ${cond}
    strategy.entry("E", strategy.${dir}, qty=1, stop=st, limit=lm)
if on and hour == 8
    strategy.cancel("E")
    strategy.close_all()
plot(strategy.position_size, "pos")
`;
  return head + `strategy.entry("E", strategy.${dir}, qty=1, stop=st, limit=lm, when=${cond})
strategy.cancel("E", when=on and hour == 8)
strategy.close_all(when=on and hour == 8)
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_STOPLIM_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("a stop-limit entry checks its limit only after its stop triggers (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4E2_STOPLIM_TV[key]);
  });
});
