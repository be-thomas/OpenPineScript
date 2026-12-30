/**
 * `pyramiding` judges a pending entry when the script places it, with the market orders it queued earlier in the
 * same run filled: a `strategy.close(id)` queued before the entry sells the oldest trades, and the trades it empties
 * no longer count.
 *
 * TradingView probes _probes/r4s3-2026-12/b5 P1 and P2, v1 to v6 (the same trades in each), BINANCE:BTCUSDT 1h,
 * pyramiding 2: long A 1 at 02:00 and B 1 at 03:00; at 04:00 strategy.close("A") and a stop entry C of 0.5 at the
 * close.
 *  - P1, close first: C fills at 05:00 beside B. The engine counted two trades at C's placement and refused it;
 *  - P2, entry first: C is refused (two trades were open when it was placed).
 * 1ef11a6b and 3cddb6f3 (v3, pyramiding 4) hit P1.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_PLACECLOSE_CANDLES, R4S3_PLACECLOSE_TV } from "./fixtures/btcusdt_1h_r4s3_placeclose";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_PLACECLOSE_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

// Each case's calls as [condition, call], written with `when` up to v3 and with `if` from v4.
const CASES: Record<string, { pyramiding: number; calls: [string, string][] }> = {
  P1: {
    pyramiding: 2, calls: [
      ["on and hour == 1 and strategy.position_size == 0", 'strategy.entry("A", strategy.long, qty=1)'],
      ["on and hour == 2 and strategy.position_size > 0", 'strategy.entry("B", strategy.long, qty=1)'],
      ["on and hour == 4", 'strategy.close("A")'],
      ["on and hour == 4", 'strategy.entry("C", strategy.long, qty=0.5, stop=close)'],
      ["on and hour == 9", "strategy.close_all()"],
    ],
  },
  P2: {
    pyramiding: 2, calls: [
      ["on and hour == 1 and strategy.position_size == 0", 'strategy.entry("A", strategy.long, qty=1)'],
      ["on and hour == 2 and strategy.position_size > 0", 'strategy.entry("B", strategy.long, qty=1)'],
      ["on and hour == 4", 'strategy.entry("C", strategy.long, qty=0.5, stop=close)'],
      ["on and hour == 4", 'strategy.close("A")'],
      ["on and hour == 9", "strategy.close_all()"],
    ],
  },
};

function source(name: string, v: number): string {
  const c = CASES[name];
  let s = `${v === 1 ? "" : `//@version=${v}\n`}strategy("${name} v${v}", overlay=true, pyramiding=${c.pyramiding}, initial_capital=1000000${v === 6 ? ", margin_long=0, margin_short=0" : ""})\non = time >= 1796083200000\n`;
  for (const [cond, call] of c.calls) {
    s += v <= 3 ? `${call.slice(0, -1)}${call.endsWith("()") ? "" : ", "}when=${cond})\n` : `if ${cond}\n    ${call}\n`;
  }
  return s;
}

describe("a strategy.close(id) queued before a stop entry frees its trades for pyramiding at placement (TradingView)", () => {
  for (const name of Object.keys(CASES)) {
    it.each([1, 2, 3, 4, 5, 6])(`${name} v%i`, (v) => {
      const r: any = runScript(source(name, v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_PLACECLOSE_TV[`${name}_v${v}`]);
    });
  }
});
