/**
 * Two `strategy.close` calls of one entry id on a bar, by how many trades the id holds (see also
 * strategy_close_same_bar_tv.test.ts):
 *  - two trades or more: the later call is ignored, v4 to v6;
 *  - one trade: before v6 the later call replaces the first, closing no more than the first left (and with its
 *    comment); v6 fills both.
 *
 * TradingView probes _probes/r4s3-2026-12, v4 to v6, BINANCE:BTCUSDT 1h, pyramiding 3:
 *  - b1 Cf, Cr (two longs of 0.01; Cf1 and Cr1 with process_orders_on_close): close(qty = size / 2) then
 *    close(qty = size * 3 / 4) closes 0.01; the other way round 0.015. b5 C2c: qty_percent 50 then 75 closes 0.01;
 *  - b5 C2a (one long of 0.02): size / 2 then size * 3 / 4 closes 0.01 at v5, both (0.02) at v6;
 *  - b9 D1 to D4 (one long of 0.02): close(qty = 0.015, "x") then close(qty = 0.01, "y") closes 0.005 as "y" at v4
 *    and v5, 0.015 and 0.005 at v6; the same with one comment ("x" twice), with qty_percent 75 then 50, and with
 *    qty_percent 75 then qty 0.01 and no comment.
 * The engine let the later call replace the first at v4 and v5 whatever the trades, and filled both at v6
 * (17bc0d70 and 2f43c2b2, v4).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_DUPCLOSE_CANDLES, R4S3_DUPCLOSE_TV } from "./fixtures/btcusdt_1h_r4s3_dupclose";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_DUPCLOSE_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const TWO = 'if on and hour == 1 and strategy.position_size == 0\n    strategy.entry("L", strategy.long, qty=0.01)\n' +
  'if on and hour == 2 and strategy.position_size > 0 and strategy.position_size < 0.015\n    strategy.entry("L", strategy.long, qty=0.01)\n';
const ONE = 'if on and hour == 1 and strategy.position_size == 0\n    strategy.entry("L", strategy.long, qty=0.02)\n';
const HALF = 'strategy.close("L", qty=strategy.position_size*1/2)';
const THREE_Q = 'strategy.close("L", qty=strategy.position_size*3/4)';

const CASES: Record<string, { entries: string; calls: [string, string]; pooc?: boolean; versions: number[] }> = {
  Cf0: { entries: TWO, calls: [HALF, THREE_Q], versions: [4, 5, 6] },
  Cf1: { entries: TWO, calls: [HALF, THREE_Q], pooc: true, versions: [4, 5, 6] },
  Cr0: { entries: TWO, calls: [THREE_Q, HALF], versions: [4, 5, 6] },
  Cr1: { entries: TWO, calls: [THREE_Q, HALF], pooc: true, versions: [4, 5, 6] },
  C2c: { entries: TWO, calls: ['strategy.close("L", qty_percent=50)', 'strategy.close("L", qty_percent=75)'], versions: [4, 5, 6] },
  C2a: { entries: ONE, calls: [HALF, THREE_Q], versions: [5, 6] },
  D1: { entries: ONE, calls: ['strategy.close("L", qty=0.015, comment="x")', 'strategy.close("L", qty=0.01, comment="y")'], versions: [4, 5, 6] },
  D2: { entries: ONE, calls: ['strategy.close("L", qty_percent=75, comment="x")', 'strategy.close("L", qty_percent=50, comment="x")'], versions: [4, 5, 6] },
  D3: { entries: ONE, calls: ['strategy.close("L", qty_percent=75)', 'strategy.close("L", qty=0.01)'], versions: [4, 5, 6] },
  D4: { entries: ONE, calls: ['strategy.close("L", qty=0.015, comment="x")', 'strategy.close("L", qty=0.01, comment="x")'], versions: [4, 5, 6] },
};

function source(name: string, v: number): string {
  const c = CASES[name];
  return `//@version=${v}\nstrategy("${name} v${v}", overlay=true, pyramiding=3${c.pooc ? ", process_orders_on_close=true" : ""})\n` +
    "on = time >= 1796083200000\n" + c.entries +
    `if on and hour == 4 and strategy.position_size > 0\n    ${c.calls[0]}\n    ${c.calls[1]}\n` +
    "if on and hour == 8\n    strategy.close_all()\n";
}

describe("two strategy.close calls of one id on a bar: ignored with two trades, replaced with one (TradingView)", () => {
  for (const name of Object.keys(CASES)) {
    it.each(CASES[name].versions)(`${name} v%i`, (v) => {
      const r: any = runScript(source(name, v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_DUPCLOSE_TV[`${name}_v${v}`]);
    });
  }
});
