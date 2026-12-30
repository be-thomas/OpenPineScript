/**
 * A reversing `strategy.entry` whose new position the margin cannot fund (TradingView, fx2 revmargin probes, v4 to v6,
 * margin_long = margin_short = 100, 100,000 of capital).
 *
 * Unfundable already at the price it was placed at, it still closes the position it reverses and opens nothing: long 1,
 * then entry short 3 (or a 300%-of-equity short) closes the long, with the entry's id as the exit signal, and the account
 * is flat; short 1 then long 3 likewise. A `strategy.order` that cannot be funded does nothing (long 1, order short 4:
 * the long stays). An entry fundable when placed that fails only at its fill price is dropped whole (see
 * tests/v6/runtime/margin_admission_tv.test.ts; probe revmargin3, 1827 of 1827 trades at v4, v5 and v6).
 *
 * BINANCE:BTCUSDT 1h from 2026-12-08: every trade of each capture matches (217 and 163); the fixture keeps those within
 * the first 160 bars. Each day starts flat and the sizes do not depend on equity, so the window stands alone.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_DD_CANDLES } from "./fixtures/btcusdt_1h_fx2_dd_probes";
import { FX2_REVMARGIN_TV } from "./fixtures/btcusdt_1h_fx2_revmargin";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_DD_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const T0 = 1796688000000;
const HEAD = (v: number, extra: string) => `//@version=${v}
strategy("revmargin", overlay=true, initial_capital=100000, margin_long=100, margin_short=100${extra})
k = time >= ${T0} ? hour : -1
`;

const QTY = `if k == 0
    strategy.entry("L", strategy.long, qty=1)
if k == 2
    strategy.entry("S", strategy.short, qty=3)
if k == 4
    strategy.close_all(comment="c1")
if k == 6
    strategy.entry("L", strategy.long, qty=1)
if k == 8
    strategy.entry("S", strategy.short, qty=2.5)
if k == 10
    strategy.close_all(comment="c2")
if k == 12
    strategy.entry("S", strategy.short, qty=1)
if k == 14
    strategy.entry("L", strategy.long, qty=3)
if k == 16
    strategy.close_all(comment="c3")
if k == 18
    strategy.entry("L", strategy.long, qty=1)
if k == 19
    strategy.order("O", strategy.short, qty=4)
if k == 22
    strategy.close_all(comment="c4")
plot(strategy.position_size)
`;

const PCT = `if k == 0
    strategy.entry("L", strategy.long, qty=1)
if k == 2
    strategy.entry("S", strategy.short)
if k == 4
    strategy.close_all(comment="c1")
if k == 6
    strategy.entry("S", strategy.short, qty=1)
if k == 8
    strategy.entry("L", strategy.long)
if k == 10
    strategy.close_all(comment="c2")
if k == 12
    strategy.entry("L", strategy.long, qty=1)
if k == 14
    strategy.entry("S", strategy.short, qty=3)
if k == 16
    strategy.close_all(comment="c3")
plot(strategy.position_size)
`;

const CASES: [string, string, string][] = [
  ["qty", "", QTY],
  ["pct", ", default_qty_type=strategy.percent_of_equity, default_qty_value=300", PCT],
];

describe.each([4, 5, 6])("v%i: a reversal the margin cannot fund", (v) => {
  it.each(CASES)("%s: closes the reversed position and opens nothing", (name, extra, body) => {
    const r: any = runScript(HEAD(v, extra) + body, { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.filter((t: any) => t.exitTime <= candles[candles.length - 1].time)
      .map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(8), t.exitComment ?? t.exitId]);
    expect(got).toEqual(FX2_REVMARGIN_TV[`${name}_v${v}`]);
  });
});
