/**
 * `strategy.close` then a market `strategy.entry` the other way on one bar: the entry fills after the close made the
 * account flat only when the margin funds it at the price it was placed at (the placing bar's close). One too big even
 * there opens nothing, and the close leaves the account flat.
 *
 * TradingView probes _probes/r4s2-2026-12/gapc G A and G B, v4, v5 and v6, BINANCE:BTCUSDT 1h, 1,000 of capital, margin
 * 100%: a short of 0.01 at 00:00, then at 04:00 `close("S")` and `entry("L", qty)`, everything closed at 08:00. With qty
 * 0.1 (about 6,000 at the close) no long ever opens; with qty 0.012 (about 700) the long fills at the next open. The
 * engine filled the long of 0.1 too and margin-called it whole on the next bar (2e3957dc, v6, lost by the rule of
 * _probes/r4e2-2026-12/gapmA, whose long was sized at 100% of equity and so was funded at its placing close).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S2_GAPC_CANDLES, R4S2_GAPC_TV } from "./fixtures/btcusdt_1h_r4s2_gapc";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S2_GAPC_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, qty: number): string {
  return `//@version=${v}
strategy("gapc v${v}", overlay=true, pyramiding=1, initial_capital=1000, default_qty_type=strategy.fixed, default_qty_value=1, margin_long=100, margin_short=100)
on = time >= timestamp(2026, 12, 1, 0, 0)
if on and hour == 0 and strategy.position_size == 0
    strategy.entry("S", strategy.short, qty=0.01)
if on and hour == 4 and strategy.position_size < 0
    strategy.close("S")
    strategy.entry("L", strategy.long, qty=${qty})
if on and hour == 8
    strategy.close_all()
`;
}

describe("close then an entry the other way: refused when the margin cannot fund it at its placing close (TradingView)", () => {
  const cases: [string, number, number][] = [];
  for (const v of [4, 5, 6]) cases.push([`A v${v}`, v, 0.1], [`B v${v}`, v, 0.012]);
  it.each(cases)("%s", (name, v, qty) => {
    const r: any = runScript(source(v, qty), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4S2_GAPC_TV[name[0] as "A" | "B"]);
  });
});
