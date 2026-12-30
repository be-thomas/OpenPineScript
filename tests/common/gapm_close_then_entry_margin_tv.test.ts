/**
 * 100%-of-equity entries at 100% margin on a stock that opens away from the close they were sized at.
 *
 * TradingView probes _probes/r4e2-2026-12/gapmA, NASDAQ:AAPL 1D from 2024-01-01, v4, v5 and v6 (identical trades):
 *   G1: entry("L") placed flat on even bars, close_all() on odd bars. An open above the sizing close refuses the
 *       entry (no trade that day).
 *   G2: close("S") then entry("L") on even bars, close("L") then entry("S") on odd bars. The entry fills whatever its
 *       margin at the fill price, and the margin call takes the excess there: 2024-01-08, long of 559 at 182.09, 16
 *       called at 182.09. The engine refused it as in G1.
 *   G3: pure reversals (entry("L") / entry("S")).
 * The open and the extremes are valued on the 0.01 tick for the margin call: 2026-04-28 opens at 272.335, where a
 * short of 361 filled at 272.33 is not called (it is at 272.335); 2026-10-01's high 332.4816 calls 16, not 20.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_GAPM_CANDLES, R4E2_GAPM_TV } from "./fixtures/aapl_1d_r4e2_gapm";

const CHART = {
  symbol: "NASDAQ:AAPL", timeframe: "1D", mintick: 0.01, mincontract: 1, type: "stock", currency: "USD",
  timezone: "America/New_York", session: "0930-1600",
};
const candles: Candle[] = R4E2_GAPM_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

const BODY: Record<string, string> = {
  G1: `if on and bar_index % 2 == 0 and strategy.position_size == 0
    strategy.entry("L", strategy.long)
if on and bar_index % 2 == 1 and strategy.position_size > 0
    strategy.close_all()`,
  G2: `if on and bar_index % 2 == 0
    strategy.close("S")
    strategy.entry("L", strategy.long)
if on and bar_index % 2 == 1
    strategy.close("L")
    strategy.entry("S", strategy.short)`,
  G3: `if on and bar_index % 2 == 0
    strategy.entry("L", strategy.long)
if on and bar_index % 2 == 1
    strategy.entry("S", strategy.short)`,
};

function source(v: number, variant: string): string {
  return `//@version=${v}
strategy("gapm ${variant}", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=100, margin_long=100, margin_short=100)
on = time >= timestamp(2024, 1, 1, 0, 0)
${BODY[variant].replaceAll("bar_index", `(bar_index + ${BEFORE})`)}
plot(strategy.position_size, "pos")
`;
}

// The probes' bar_index counts from the first bar of TradingView's history (2021-07-12); these candles start 603 bars
// later, at 2023-12-01.
const BEFORE = 603;

const CASES: [string, string, number][] = [];
for (const variant of ["G1", "G2", "G3"]) for (const v of [4, 5, 6]) CASES.push([`${variant}_v${v}`, variant, v]);

describe("close then entry at 100% margin: the entry fills and the margin call takes the excess (TradingView)", () => {
  it.each(CASES)("%s", (_key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime / 1000, t.exitTime / 1000, t.entryPrice, t.exitPrice, +t.qty.toFixed(8), t.entryId,
      (t.exitComment ?? t.exitId) === "Margin call" ? 1 : 0]);
    expect(got).toEqual(R4E2_GAPM_TV[variant]);
  });
});
