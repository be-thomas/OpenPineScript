/**
 * Two `strategy.close` calls of one id on one bar, one closing everything and one a percentage (before v6 the later
 * call replaces the earlier one).
 *
 * TradingView probes _probes/r4e2-2026-12/fullpct, BINANCE:BTCUSDT 1h, December 2026: a long of 10 at 02:00 each
 * day, the two closes at 05:00, `strategy.close_all()` at 12:00.
 *   F1 (v4 to v6): `strategy.close("L")` then `strategy.close("L", qty_percent=30)`: all 10 close at 06:00 (the
 *     engine closed 3 before v6: the partial close replaced the full one).
 *   F2 (v4 to v6): the 30% first, then the full close: 7 close at 06:00 and 3 at 13:00 before v6 (the full close
 *     takes what the queued 30% leaves, then replaces it); all 10 at 06:00 in v6, where both fill.
 * Every closed trade of each capture is compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES } from "./fixtures/btcusdt_1h_r4e2_xorder";
import { R4E2_FULLPCT_TV } from "./fixtures/btcusdt_1h_r4e2_fullpct";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, variant: string): string {
  const full = `if on and hour == 5
    strategy.close("L")
`;
  const pct = `if on and hour == 5
    strategy.close("L", qty_percent=30)
`;
  return `//@version=${v}
strategy("fullpct ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=10)
` + (variant === "F1" ? full + pct : pct + full) + `if on and hour == 12
    strategy.close_all()
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_FULLPCT_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("strategy.close of everything and of a percentage on one bar (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4E2_FULLPCT_TV[key]);
  });
});
