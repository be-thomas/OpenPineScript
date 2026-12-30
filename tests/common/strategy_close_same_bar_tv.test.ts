/**
 * Two `strategy.close` calls of one entry id on the same bar (TradingView, fx2 dupclose probes, v4 to v6).
 *
 * - `qty_percent` is a share of what the id holds when the close is placed: long 10, then
 *   close(qty_percent = 10) and close(qty_percent = 30) close 1 and 3 at v6, not 1 and 2.7.
 * - Before v6 the second call replaces the first while it waits to fill: one order of 3 with the
 *   second call's comment at v4 and v5. A `close_all` beside a close does not replace it.
 * v1 to v3 have no `qty`, `qty_percent` or `comment` on strategy.close.
 *
 * BINANCE:BTCUSDT 1h from 2026-12-08: every trade of the capture matches (594 at v4 and v5, 758 at v6);
 * the fixture keeps those within the first 160 bars. Each day starts flat, so the window stands alone.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_DD_CANDLES } from "./fixtures/btcusdt_1h_fx2_dd_probes";
import { FX2_DUPCLOSE_TV } from "./fixtures/btcusdt_1h_fx2_dupclose";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_DD_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const T0 = 1796688000000;

const SRC = (v: number) => `//@version=${v}
strategy("dupclose", overlay=true, pyramiding=5, initial_capital=100000000)
k = time >= ${T0} ? hour : -1
if k == 0
    strategy.entry("L", strategy.long, qty=10)
if k == 3
    strategy.close("L", qty_percent=10, comment="a")
    strategy.close("L", qty_percent=30, comment="b")
if k == 6
    strategy.close("L", qty_percent=20)
    strategy.close("L", qty=1)
if k == 9
    strategy.close("L", qty=2, comment="c")
    strategy.close("L", qty_percent=10, comment="c")
if k == 12
    strategy.close("L", qty=1, comment="d")
    strategy.entry("L", strategy.long, qty=1)
    strategy.close("L", qty=2, comment="e")
if k == 15
    strategy.close("L", qty=1, comment="f")
    strategy.close_all(comment="g")
if k == 18
    strategy.entry("L", strategy.long, qty=4)
    strategy.entry("M", strategy.long, qty=4)
if k == 20
    strategy.close("L", qty=1, comment="h")
    strategy.close("M", qty=2, comment="i")
    strategy.close("L", qty=3, comment="j")
if k == 22
    strategy.close_all(comment="k")
plot(strategy.position_size)
`;

describe.each([4, 5, 6])("v%i: two strategy.close calls of one id on a bar", (v) => {
  it("closes what TradingView closes, with its comments", () => {
    const r: any = runScript(SRC(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = FX2_DUPCLOSE_TV[`v${v}`];
    const got = r.trades.filter((t: any) => t.exitTime <= candles[candles.length - 1].time)
      .map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(8), t.exitComment ?? t.exitId]);
    expect(got).toEqual(tv);
  });
});
