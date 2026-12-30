/**
 * A pending reversal placed on the bar a close is queued (TradingView, fx2 revstop probes, v3 to v6).
 *
 * Long 2 (two entries of 1), then on one bar a close and `strategy.entry("S", short, qty = 1, stop = ...)`:
 *  A `strategy.close("L")`, B `strategy.close_all()`, C `strategy.close("L", qty_percent = 100)`: the short opens 1,
 *    not 3 (1 plus the long it was placed against), with the stop through at the open beside the close (A, B, C)
 *    or reached later on the bar (G);
 *  F `strategy.close("L", qty = 1)`: the close takes one long, the stop closes the other and opens 1.
 * The order is sized against the position as the closes queued before it leave it.
 *
 * BINANCE:BTCUSDT 1h: every trade of each capture matches (489, 482 for G); the fixture keeps the first 160 bars
 * from 2026-12-08, each 8-hour cycle starting flat.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_DD_CANDLES } from "./fixtures/btcusdt_1h_fx2_dd_probes";
import { FX2_REVSTOP_TV } from "./fixtures/btcusdt_1h_fx2_revstop";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_DD_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const T0 = 1796688000000;

const CLOSE: Record<string, string> = {
  A: `strategy.close("L")`, B: `strategy.close_all()`, C: `strategy.close("L", qty_percent=100)`,
  F: `strategy.close("L", qty=1)`, G: `strategy.close_all()`,
};
const SRC = (variant: string, v: number) => `//@version=${v}
strategy("revstop", overlay=true, initial_capital=10000000, pyramiding=2)
k = time >= ${T0} ? hour : -1
if k >= 0 and k % 8 == 0
    strategy.entry("L", strategy.long, qty=1)
if k >= 0 and k % 8 == 1
    strategy.entry("L", strategy.long, qty=1)
if k >= 0 and k % 8 == 3
    ${CLOSE[variant]}
    strategy.entry("S", strategy.short, qty=1, stop=close * ${variant === "G" ? "0.999" : "1.05"})
if k >= 0 and k % 8 == 6
    strategy.close_all()
plot(strategy.position_size)
`;

describe.each(Object.keys(FX2_REVSTOP_TV))("revstop %s", (key) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(SRC(key[0], Number(key[1])), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.filter((t: any) => t.exitTime <= candles[candles.length - 1].time)
      .map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(8), t.exitComment ?? t.exitId]);
    expect(got).toEqual(FX2_REVSTOP_TV[key]);
  });
});
