/**
 * A trade that a frozen exit opened (the exit's fill beyond the position it was to close) has its unit of a later
 * `strategy.exit` with no from_entry ahead of the older trades' units, though the older trades are closed first.
 *
 * TradingView probe _probes/r4s3-2026-12/b16, v1 to v6 (the same trades in each), BINANCE:BTCUSDT 1h:
 * - X6: a short of 2; at 06:00 entry("L", long, qty = 1, stop = close) then exit("SX", stop = close). Both fill at one
 *   price: L reverses to a long of 1, then SX buys the short's 2 and opens a long of 2 named "SX". At 10:00
 *   exit("LXX", stop = close, limit = close) closes L's 1 and 1 of SX's (the first unit sells SX's 2), then the other 1
 *   (the second sells L's 1).
 * - X7: the same with a short of 3 (a reversal of a long of 1 by a short of 2): LXX closes L's 1 and 2 of SX's, then 1.
 * The engine closed L's 1 and SX's 2 or 3 as one trade.
 * And the second unit, whose trade the first one sold, still fills before an entry placed after the exit at the same
 * price: probe b17 X9, v1 to v6 (X5's long of 1 and SX's 2, exit("LXX", stop) at 09:00, then entry("S2", short, qty = 1)
 * at the same stop at 10:00): LXX closes all 3, then S2 opens its 4. 9fa2e671 (v4) hits both.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_EXITOPENED_CANDLES, R4S3_EXITOPENED_TV } from "./fixtures/btcusdt_1h_r4s3_exitopened";
import { R4S3_EXITSIBLING_CANDLES, R4S3_EXITSIBLING_TV } from "./fixtures/btcusdt_1h_r4s3_exitsibling";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_EXITOPENED_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(name: string, v: number): string {
  const head = `${v > 1 ? `//@version=${v}\n` : ""}strategy("${name} v${v}", overlay=true, initial_capital=1000000)\non = time >= 1796083200000\n`;
  if (v <= 3) {
    const open = name === "X7"
      ? `strategy.entry("L0", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
strategy.exit("LX", stop=close, when=on and hour == 3 and strategy.position_size > 0)
strategy.entry("S", strategy.short, qty=2, stop=close, when=on and hour == 3 and strategy.position_size > 0)\n`
      : `strategy.entry("S", strategy.short, qty=2, when=on and hour == 3 and strategy.position_size == 0)\n`;
    return head + open + `strategy.entry("L", strategy.long, qty=1, stop=close, when=on and hour == 6 and strategy.position_size < 0)
strategy.exit("SX", stop=close, when=on and hour == 6 and strategy.position_size < 0)
strategy.exit("LXX", stop=close, limit=close, when=on and hour == 10 and strategy.position_size > 0)\n`;
  }
  const open = name === "X7"
    ? `if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L0", strategy.long, qty=1)
if on and hour == 3 and strategy.position_size > 0
    strategy.exit("LX", stop=close)
    strategy.entry("S", strategy.short, qty=2, stop=close)\n`
    : `if on and hour == 3 and strategy.position_size == 0
    strategy.entry("S", strategy.short, qty=2)\n`;
  return head + open + `if on and hour == 6 and strategy.position_size < 0
    strategy.entry("L", strategy.long, qty=1, stop=close)
    strategy.exit("SX", stop=close)
if on and hour == 10 and strategy.position_size > 0
    strategy.exit("LXX", stop=close, limit=close)\n`;
}

describe("the units of a trade a frozen exit opened come first (TradingView)", () => {
  for (const name of ["X6", "X7"]) {
    it.each([1, 2, 3, 4, 5, 6])(`${name} v%i`, (v) => {
      const r: any = runScript(source(name, v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_EXITOPENED_TV[`${name}_v${v}`]);
    });
  }
});

const candles9: Candle[] = R4S3_EXITSIBLING_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
function source9(v: number): string {
  const vw = v >= 5 ? "ta.valuewhen" : "valuewhen";
  const head = `${v > 1 ? `//@version=${v}\n` : ""}strategy("X9 v${v}", overlay=true, initial_capital=1000000)
on = time >= 1796083200000
lv = ${vw}(hour == 9, close, 0) * 0.997\n`;
  if (v <= 3) return head + `strategy.entry("L0", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
strategy.exit("LX", stop=close, when=on and hour == 3 and strategy.position_size > 0)
strategy.entry("S", strategy.short, qty=1, stop=close, when=on and hour == 3 and strategy.position_size > 0)
strategy.entry("L", strategy.long, qty=1, stop=close, when=on and hour == 6 and strategy.position_size < 0)
strategy.exit("SX", stop=close, when=on and hour == 6 and strategy.position_size < 0)
strategy.exit("LXX", stop=lv, when=on and hour == 9 and strategy.position_size > 0)
strategy.entry("S2", strategy.short, qty=1, stop=lv, when=on and hour == 10 and strategy.position_size > 0)
strategy.close_all(when=on and hour == 22)\n`;
  return head + `if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L0", strategy.long, qty=1)
if on and hour == 3 and strategy.position_size > 0
    strategy.exit("LX", stop=close)
    strategy.entry("S", strategy.short, qty=1, stop=close)
if on and hour == 6 and strategy.position_size < 0
    strategy.entry("L", strategy.long, qty=1, stop=close)
    strategy.exit("SX", stop=close)
if on and hour == 9 and strategy.position_size > 0
    strategy.exit("LXX", stop=lv)
if on and hour == 10 and strategy.position_size > 0
    strategy.entry("S2", strategy.short, qty=1, stop=lv)
if on and hour == 22
    strategy.close_all()\n`;
}

describe("a unit whose trade its exit's first unit sold fills before a later entry at its price (TradingView)", () => {
  it.each([1, 2, 3, 4, 5, 6])("X9 v%i", (v) => {
    const r: any = runScript(source9(v), { candles: candles9, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4S3_EXITSIBLING_TV[`X9_v${v}`]);
  });
});
