/**
 * Exits reached at one point fill in the order they were last placed: created, or re-created with other levels, and a
 * unit for a trade filled after the call dates from that fill.
 *
 * TradingView probes _probes/r4s3-2026-12/b6 O1 and O3, v1 to v6 (the same trades in each), BINANCE:BTCUSDT 1h,
 * pyramiding 2: long A 1 at 02:00 and B 0.5 at 03:00; exit("XB", "B") at 02:00 (before B fills) and exit("XA", "A")
 * at 03:00, both with the limit 400 over the 02:00 close.
 *  - O1: both hit at one point; XB fills first (B's unit dates from B's fill, before XA's call), selling 0.5 of A's
 *    trade, then XA sells the rest;
 *  - O3: at 04:00 both are called again with the limit 300 over that close, XA first. On the days they are hit
 *    together after that, XA fills first and closes A's trade of 1, then XB. The engine kept XB first.
 * 9e312dd7 (v5) and 26306e45 (v5) hit it.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_EXITORDER_CANDLES, R4S3_EXITORDER_TV } from "./fixtures/btcusdt_1h_r4s3_exitorder";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_EXITORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

// Each case's calls as [condition, call], written with `when` up to v3 and with `if` from v4.
const BASE: [string, string][] = [
  ["on and hour == 1 and strategy.position_size == 0", 'strategy.entry("A", strategy.long, qty=1)'],
  ["on and hour == 2 and strategy.position_size > 0", 'strategy.entry("B", strategy.long, qty=0.5)'],
  ["on and hour == 2", 'strategy.exit("XB", "B", limit=lvl)'],
  ["on and hour == 3", 'strategy.exit("XA", "A", limit=lvl)'],
];
const CASES: Record<string, { pyramiding: number; calls: [string, string][] }> = {
  O1: { pyramiding: 2, calls: [...BASE, ["on and hour == 12", "strategy.close_all()"]] },
  O3: {
    pyramiding: 2, calls: [...BASE,
      ["on and hour == 4", 'strategy.exit("XA", "A", limit=lvl2)'],
      ["on and hour == 4", 'strategy.exit("XB", "B", limit=lvl2)'],
      ["on and hour == 12", "strategy.close_all()"]],
  },
};

function source(name: string, v: number): string {
  const c = CASES[name];
  let s = `${v === 1 ? "" : `//@version=${v}\n`}strategy("${name} v${v}", overlay=true, pyramiding=${c.pyramiding}, initial_capital=1000000${v === 6 ? ", margin_long=0, margin_short=0" : ""})\non = time >= 1796083200000\n`;
  const vw = v >= 5 ? "ta.valuewhen" : "valuewhen";
  s += `lvl = ${vw}(on and hour == 2, close, 0) + 400\nlvl2 = ${vw}(on and hour == 4, close, 0) + 300\n`;
  for (const [cond, call] of c.calls) {
    s += v <= 3 ? `${call.slice(0, -1)}${call.endsWith("()") ? "" : ", "}when=${cond})\n` : `if ${cond}\n    ${call}\n`;
  }
  return s;
}

describe("exits reached at one point fill in the order they were last placed (TradingView)", () => {
  for (const name of Object.keys(CASES)) {
    it.each([1, 2, 3, 4, 5, 6])(`${name} v%i`, (v) => {
      const r: any = runScript(source(name, v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_EXITORDER_TV[`${name}_v${v}`]);
    });
  }
});
