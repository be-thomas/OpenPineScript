/**
 * A `strategy.exit` called again for an entry id the ledger still holds keeps moving its levels, though other exits'
 * fills took that id's trade (they sell the oldest trades whatever their id).
 *
 * TradingView probe _probes/r4s3-2026-12/b6 G, v1 to v6 (the same trades in each), BINANCE:BTCUSDT 1h, pyramiding 2:
 * long A 1 at 02:00 and B 1 at 03:00; exit("XB", "B", limit = close) at 03:00 sells 1 off A's trade at 04:00, and
 * exit("XA", "A", profit = 1% of the close) is called every bar to 19:00. XA fills at A's price plus 1% of the last
 * close before it fills; the engine stopped moving it once A's trade was gone and filled at 1% of an older close.
 * 0c00f305 (v4, pyramiding 5) hits it.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_HELDON_CANDLES, R4S3_HELDON_TV } from "./fixtures/btcusdt_1h_r4s3_heldon";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_HELDON_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

// Each case's calls as [condition, call], written with `when` up to v3 and with `if` from v4.
const CASES: Record<string, { pyramiding: number; calls: [string, string][] }> = {
  G: {
    pyramiding: 2, calls: [
      ["on and hour == 1 and strategy.position_size == 0", 'strategy.entry("A", strategy.long, qty=1)'],
      ["on and hour == 2 and strategy.position_size > 0", 'strategy.entry("B", strategy.long, qty=1)'],
      ["on and hour == 3", 'strategy.exit("XB", "B", limit=close)'],
      ["on and hour >= 2 and hour < 20", 'strategy.exit("XA", "A", profit=close * 0.01 / syminfo.mintick)'],
      ["on and hour == 20", "strategy.close_all()"],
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

describe("an exit keeps moving its levels while its entry id holds something (TradingView)", () => {
  for (const name of Object.keys(CASES)) {
    it.each([1, 2, 3, 4, 5, 6])(`${name} v%i`, (v) => {
      const r: any = runScript(source(name, v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_HELDON_TV[`${name}_v${v}`]);
    });
  }
});
