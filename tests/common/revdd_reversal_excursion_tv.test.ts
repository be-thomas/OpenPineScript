/**
 * A stop entry that reverses the position fills inside the bar, where the trade it closes exits at the same price.
 * That point is not a tick: the new long's run-up and drawdown count only the path after it, so a long that only
 * rose from there draws down LESS than its entry commission.
 *
 * TradingView probes _probes/r4e2-2026-12/revdd, BINANCE:BTCUSDT 1h, December 2026, v1 to v6: always in the market
 * with `entry("L", long, qty=1, stop=high + 0.01)` and `entry("S", short, qty=1, stop=low - 0.01)` every bar,
 * 0.1% commission (R). 66 of 266 trades draw down less than their entry commission; the engine held each long's
 * drawdown at that commission at least, counting the reversed short's exit fill as a tick of the long.
 * revdd2 (P): pyramiding 2, longs "A" and "B" filled by one stop at the high + 0.01 while flat, close_all() every
 * fourth hour: the other long's fill at that point is not a tick either.
 * Every closed trade's run-up and drawdown are compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES } from "./fixtures/btcusdt_1h_r4e2_xorder";
import { R4E2_REVDD_TV } from "./fixtures/btcusdt_1h_r4e2_revdd";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, variant: string): string {
  const head = `//@version=${v}
strategy("revdd", overlay=true, ${variant === "P" ? "pyramiding=2, " : ""}initial_capital=1000000, commission_type=strategy.commission.percent, commission_value=0.1)
on = time >= timestamp(2026, 12, 1, 0, 0)
`;
  if (variant === "P") return head + (v >= 6 ? `if on and strategy.position_size == 0
    strategy.entry("A", strategy.long, qty=1, stop=high + 0.01)
    strategy.entry("B", strategy.long, qty=1, stop=high + 0.01)
if strategy.position_size > 0 and hour % 4 == 0
    strategy.close_all()
` : `strategy.entry("A", strategy.long, qty=1, stop=high + 0.01, when=on and strategy.position_size == 0)
strategy.entry("B", strategy.long, qty=1, stop=high + 0.01, when=on and strategy.position_size == 0)
strategy.close_all(when=strategy.position_size > 0 and hour % 4 == 0)
`) + `plot(strategy.position_size, "pos")
`;
  return head + (v >= 6 ? `if on
    strategy.entry("L", strategy.long, qty=1, stop=high + 0.01)
    strategy.entry("S", strategy.short, qty=1, stop=low - 0.01)
` : `strategy.entry("L", strategy.long, qty=1, stop=high + 0.01, when=on)
strategy.entry("S", strategy.short, qty=1, stop=low - 0.01, when=on)
`) + `plot(strategy.position_size, "pos")
`;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, 1e-6 * Math.abs(b));

describe("a reversing stop entry's own fill is not a tick of the trade it opens (TradingView)", () => {
  it.each(Object.keys(R4E2_REVDD_TV).map((k) => [k, k.split("_v")[0], Number(k.split("_v")[1])] as [string, string, number]))("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R4E2_REVDD_TV[key];
    expect(r.trades.length).toBe(tv.length);
    const off = r.trades.map((t: any, i: number) => {
      const [entryTime, exitTime, runup, drawdown] = tv[i];
      return t.entryTime === entryTime && t.exitTime === exitTime && close(t.runup, runup) && close(t.drawdown, drawdown)
        ? null : { i, tv: tv[i], engine: [t.entryTime, t.exitTime, t.runup, t.drawdown] };
    }).filter(Boolean);
    expect(off).toEqual([]);
  });
});
