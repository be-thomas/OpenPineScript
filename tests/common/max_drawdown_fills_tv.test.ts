/**
 * Max drawdown on a bar whose fills changed the position (TradingView, fx2 probes 2026-12).
 *
 * TradingView holds the bar-start position only until the FIRST fill of the bar, at the point of the
 * bar's path where the broker filled it, and each new position from its own fill on:
 *
 *   - Reversal at the open, then the new trade's take-profit at the high (`rev`): the old short draws
 *     down to the open only, not to that high. The trade that opened and closed on the bar counts with
 *     its own drawdown. `strategy.max_drawdown` read on that bar already includes it.
 *   - Slippage (`slip`): a market entry at the open filled a tick off the open is still at the open of
 *     the path, so the bar's adverse extreme after it counts (TradingView 135.18 on the first trade, a
 *     search by price put the fill after the high and gave 5, the commission alone).
 *   - A partial exit on the entry bar (`part`): a long of 4 that took 2 off at its first target on the
 *     bar it filled drew all 4 down to the low that came before that target, then 2 from it on.
 *
 * Probes on BINANCE:BTCUSDT 1h, v1 to v6, trading from 2026-12-08: strategy.max_drawdown plotted on
 * every bar matches TradingView's on every bar of the capture (1,371 bars) and the report's max
 * drawdown. The fixture keeps the first 160 bars and TradingView's value on each.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { FX2_DD_CANDLES, FX2_DD_TV_MAXDD } from "./fixtures/btcusdt_1h_fx2_dd_probes";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = FX2_DD_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const T0 = 1796688000000;
const floor = (v: number) => (v >= 5 ? "math.floor" : "floor");
const head = (v: number, title: string, args: string) =>
  `//@version=${v}\nstrategy("${title}", overlay=true, ${args})\nk = time >= ${T0} ? ${floor(v)}((time - ${T0}) / 3600000) : -1\n`;
const plots = "plot(strategy.max_drawdown)\n";

const REV = (v: number, margin0 = false) => head(v, "rev", `initial_capital=1000000${margin0 ? ", margin_long=0, margin_short=0" : ""}`) + "c = k % 4\n" + (v <= 2
  ? `strategy.entry("S", strategy.short, qty=20, when = k >= 0 and c == 0)
strategy.entry("L", strategy.long, qty=1, when = k >= 0 and c == 1)
strategy.exit("TP", "L", limit = close * 1.0005, when = k >= 0 and c == 1)
`
  : `if k >= 0 and c == 0
    strategy.entry("S", strategy.short, qty=20)
if k >= 0 and c == 1
    strategy.entry("L", strategy.long, qty=1)
    strategy.exit("TP", "L", limit = close * 1.0005)
`) + plots;

const SLIP = (v: number) => head(v, "slip", "initial_capital=100000, slippage=1, commission_type=strategy.commission.cash_per_contract, commission_value=5") + "c = k % 6\n" + (v <= 2
  ? `strategy.entry("S", strategy.short, qty=1, when = k >= 0 and c == 0)
strategy.close("S", when = k >= 0 and c == 1)
strategy.entry("L", strategy.long, qty=1, when = k >= 0 and c == 3)
strategy.close("L", when = k >= 0 and c == 4)
`
  : `if k >= 0 and c == 0
    strategy.entry("S", strategy.short, qty=1)
if k >= 0 and c == 1
    strategy.close("S")
if k >= 0 and c == 3
    strategy.entry("L", strategy.long, qty=1)
if k >= 0 and c == 4
    strategy.close("L")
`) + plots;

const PART = (v: number) => head(v, "part", `initial_capital=100000${v === 6 ? ", margin_long=0, margin_short=0" : ""}`) + "c = k % 6\n" + (v <= 2
  ? `strategy.entry("L", strategy.long, qty=4, when = k >= 0 and c == 0)
strategy.exit("T1", "L", qty_percent=50, limit = close * 1.0015, when = k >= 0 and c == 0)
strategy.exit("T2", "L", limit = close * 1.01, stop = close * 0.99, when = k >= 0 and c == 0)
strategy.close("L", when = k >= 0 and c == 3)
`
  : `if k >= 0 and c == 0
    strategy.entry("L", strategy.long, qty=4)
    strategy.exit("T1", "L", qty_percent=50, limit = close * 1.0015)
    strategy.exit("T2", "L", limit = close * 1.01, stop = close * 0.99)
if k >= 0 and c == 3
    strategy.close("L")
`) + plots;

const cases: [string, string][] = [
  ...[1, 2, 3, 4, 5].map((v) => [`rev_v${v}`, REV(v)] as [string, string]),
  ["rev_v6m0", REV(6, true)],
  ...[1, 2, 3, 4, 5, 6].map((v) => [`slip_v${v}`, SLIP(v)] as [string, string]),
  ...[1, 2, 3, 4, 5, 6].map((v) => [`part_v${v}`, PART(v)] as [string, string]),
];

describe("max drawdown on bars whose fills changed the position (TradingView fx2 probes)", () => {
  for (const [name, src] of cases) {
    it(`${name}: strategy.max_drawdown on every bar`, () => {
      const r: any = runScript(src, { candles, chart: CHART });
      expect(r.errors ?? []).toEqual([]);
      const got = r.series[0].data.map((p: any) => (p == null ? NaN : typeof p === "number" ? p : p.value));
      const tv = FX2_DD_TV_MAXDD[name];
      const bad = tv.map((x, i) => [i, x, got[i]]).filter(([, x, g]) => !(Math.abs((x as number) - (g as number)) < 0.006));
      expect(bad).toEqual([]);
    });
  }
});
