/**
 * The fill that takes the day's last `strategy.risk.max_intraday_filled_orders` slot ends the day, whatever kind it is.
 *
 * TradingView probe _probes/r4s3-2026-12/b14, v4 to v6 (the same trades in each), BINANCE:BTCUSDT 1h, a limit of 2:
 * - M3: a 100%-of-equity short at 100% margin is margin-called on its first bar (the day's 2nd fill); the rest is closed
 *   at the next point of the bar's path as "Close Position (Max number of filled orders in one day)". The engine kept it
 *   to close_all at 09:00.
 * - M4: a long and its limit exit fill the day's two slots; an entry placed later that day when flat never fills at the
 *   next day's open. The engine filled it at 00:00.
 * 0c5dff02 (v6) hits both.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_LASTSLOT_CANDLES, R4S3_LASTSLOT_TV } from "./fixtures/btcusdt_1h_r4s3_lastslot";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_LASTSLOT_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const SOURCES: Record<string, (v: number) => string> = {
  M3: (v) => `//@version=${v}
strategy("M3 v${v}", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, margin_long=100, margin_short=100)
strategy.risk.max_intraday_filled_orders(2)
on = time >= 1796083200000
if on and hour == 2 and strategy.position_size == 0
    strategy.entry("S", strategy.short)
if on and hour == 8
    strategy.close_all()
`,
  M4: (v) => `//@version=${v}
strategy("M4 v${v}", overlay=true, initial_capital=1000000)
strategy.risk.max_intraday_filled_orders(2)
on = time >= 1796083200000
if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=1)
if on and hour == 2
    strategy.exit("X", "L", limit=close)
if on and hour == 23 and strategy.position_size == 0
    strategy.entry("N", strategy.long, qty=1)
if on and hour == 3 and strategy.position_size > 0 and dayofmonth % 2 == 0
    strategy.close_all()
`,
};

describe("the fill that takes the day's last filled-order slot ends the day (TradingView)", () => {
  for (const name of Object.keys(SOURCES)) {
    it.each([4, 5, 6])(`${name} v%i`, (v) => {
      const r: any = runScript(SOURCES[name](v), { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
      expect(got).toEqual(R4S3_LASTSLOT_TV[`${name}_v${v}`]);
    });
  }
});
