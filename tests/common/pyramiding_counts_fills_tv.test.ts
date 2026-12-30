/**
 * `pyramiding` counts the entry fills that still have something no order sold, not the open trades: an exit's unit
 * sells from its own trade's fill, though the fill takes the position's oldest trades.
 *
 * TradingView probes _probes/r4s3-2026-12/b3, v1 to v6 (the same trades in each), BINANCE:BTCUSDT 1h:
 *  - Y, pyramiding 2: long A 1 at 02:00, B 0.9 at 03:00, then exit("XB", "B", limit = close) sells 0.9 off A's
 *    trade at 04:00. A 0.1 and B 0.9 are still open, yet entry C fills at 06:00: B's fill has nothing left. The
 *    engine counted two trades and refused C;
 *  - Z, pyramiding 3: E 1 at 02:00, 03:00 and 04:00, then exit("X", "E", qty_percent = 50) sells 0.5 per fill at
 *    05:00, closing the first trade and half the second. Two trades are open, yet a fourth E is refused: each fill
 *    still has 0.5. The engine filled it.
 * 0c00f305 (v5) and 9e312dd7 (v5) turn on the same count.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_PYRFILLS_CANDLES, R4S3_PYRFILLS_TV } from "./fixtures/btcusdt_1h_r4s3_pyrfills";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_PYRFILLS_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

// Each case's calls as [condition, call], written with `when` up to v3 and with `if` from v4.
const CASES: Record<string, { pyramiding: number; calls: [string, string][] }> = {
  Y: {
    pyramiding: 2, calls: [
      ["on and hour == 1 and strategy.position_size == 0", 'strategy.entry("A", strategy.long, qty=1)'],
      ["on and hour == 2 and strategy.position_size > 0", 'strategy.entry("B", strategy.long, qty=0.9)'],
      ["on and hour == 3", 'strategy.exit("XB", "B", limit=close)'],
      ["on and hour == 5 and strategy.position_size > 0", 'strategy.entry("C", strategy.long, qty=0.5)'],
      ["on and hour == 9", "strategy.close_all()"],
    ],
  },
  Z: {
    pyramiding: 3, calls: [
      ["on and hour == 1 and strategy.position_size == 0", 'strategy.entry("E", strategy.long, qty=1)'],
      ["on and (hour == 2 or hour == 3) and strategy.position_size > 0", 'strategy.entry("E", strategy.long, qty=1)'],
      ["on and hour == 4", 'strategy.exit("X", "E", qty_percent=50, limit=close)'],
      ["on and hour == 6 and strategy.position_size > 0", 'strategy.entry("E", strategy.long, qty=0.5)'],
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

describe("pyramiding counts entry fills with something left, not open trades (TradingView)", () => {
  for (const name of Object.keys(CASES)) {
    it.each([1, 2, 3, 4, 5, 6])(`${name} v%i`, (v) => {
      const r: any = runScript(source(name, v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_PYRFILLS_TV[`${name}_v${v}`]);
    });
  }
});
