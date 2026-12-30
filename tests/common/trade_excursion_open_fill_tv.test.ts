/**
 * Per-trade run-up and drawdown of a trade that filled at the bar's open (TradingView, fx2 s2open probes, v1 to v6).
 *
 * A market order of the bar before fills at the open, and the open is the trade's first tick: a long that only rose
 * from there to its take-profit on the same bar still shows its entry commission as drawdown (the engine used to skip
 * the fill point, as it must for a stop or limit filled inside the bar, and gave 0 or less than the fee). A trade that
 * closed at that same open (a stop already through) saw no tick at all: run-up 0, drawdown 0, not the fee.
 *
 * BINANCE:BTCUSDT 1h from 2026-12-08, 0.1% commission: every trade of the capture matches (136 per version); the
 * fixture keeps the 52 closed within the first 160 bars.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_DD_CANDLES } from "./fixtures/btcusdt_1h_fx2_dd_probes";
import { FX2_S2OPEN_TV } from "./fixtures/btcusdt_1h_fx2_s2open";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_DD_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const T0 = 1796688000000;

const SRC = (v: number) => `//@version=${v}
strategy("s2open", overlay=true, initial_capital=100000, commission_type=strategy.commission.percent, commission_value=0.1)
k = time >= ${T0} ? ${v >= 5 ? "math.floor" : "floor"}((time - ${T0}) / 3600000) : -1
c = k % 6
` + (v <= 2
  ? `strategy.entry("L", strategy.long, qty=1, when = k >= 0 and c == 0)
strategy.exit("TP", "L", limit = close * 1.0003, when = k >= 0 and c == 0)
strategy.entry("Z", strategy.long, qty=1, when = k >= 0 and c == 3)
strategy.exit("ZX", "Z", stop = close * 1.01, when = k >= 0 and c == 3)
strategy.close_all(when = k >= 0 and c == 5)
`
  : `if k >= 0 and c == 0
    strategy.entry("L", strategy.long, qty=1)
    strategy.exit("TP", "L", limit = close * 1.0003)
if k >= 0 and c == 3
    strategy.entry("Z", strategy.long, qty=1)
    strategy.exit("ZX", "Z", stop = close * 1.01)
if k >= 0 and c == 5
    strategy.close_all()
`) + "plot(strategy.position_size)\n";

describe.each([1, 2, 3, 4, 5, 6])("v%i: excursion of trades filled at the open", (v) => {
  it("matches TradingView's run-up and drawdown on every trade", () => {
    const r: any = runScript(SRC(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = FX2_S2OPEN_TV[`v${v}`];
    const got = r.trades.filter((t: any) => t.exitTime <= candles[candles.length - 1].time)
      .map((t: any) => [t.entryTime, t.exitTime, +t.runup.toFixed(2), +t.drawdown.toFixed(2)]);
    expect(got.length).toBe(tv.length);
    const bad = tv.map((t, i) => [t, got[i]]).filter(([a, b]: any) => a[0] !== b[0] || a[1] !== b[1] || Math.abs(a[2] - b[2]) > 0.011 || Math.abs(a[3] - b[3]) > 0.011);
    expect(bad).toEqual([]);
  });
});
