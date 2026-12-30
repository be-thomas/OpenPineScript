/**
 * default_qty_type = percent_of_equity above 100 with a margin (TradingView, v4 strategy, default_qty_value = 150,
 * margin_long = 50: sized at 150% of equity, 2.01361 at 74492.84 with ~100000 equity). Without a margin the percent
 * is capped at 100 (v5, 500% with margin 0: 0.21861 = 10000 / 45741.63, _probes/trades-2026-12/b-pct-over100-out).
 * The leverage a margin allows is bounded by the admission check, not by the cap.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const HOUR = 3600000;
const P = 45741.63;
const flat = (n: number): Candle[] =>
  Array.from({ length: n }, (_, i) => ({ time: T0 + i * HOUR, open: P, high: P, low: P, close: P, volume: 1 }));

function qtys(v: number, head: string, side: "long" | "short"): number[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, currency: "USDT" } as any);
  const c = s.compile(`//@version=${v}
strategy("t", initial_capital = 10000, default_qty_type = strategy.percent_of_equity, ${head})
if bar_index == 2
    strategy.entry("E", strategy.${side})
if bar_index == 5
    strategy.close("E")
`);
  if (c.errors.length) throw new Error(c.errors[0].message);
  s.runHistory(flat(10));
  return (s as any).ctx.trades.map((t: any) => t.qty);
}

describe.each([4, 5, 6])("v%i percent_of_equity above 100", (v) => {
  it("150% with margin_long = 50 is 150% of equity", () => {
    expect(qtys(v, "default_qty_value = 150, margin_long = 50, margin_short = 50", "long")).toEqual([0.32792]);
  });
  it("150% with margin_short = 50 on a short is 150% of equity", () => {
    expect(qtys(v, "default_qty_value = 150, margin_long = 50, margin_short = 50", "short")).toEqual([0.32792]);
  });
  it("a margin on the other side leaves this side capped", () => {
    expect(qtys(v, "default_qty_value = 150, margin_long = 0, margin_short = 50", "long")).toEqual([0.21861]);
  });
  it("150% with margin 0 stays capped at 100%", () => {
    expect(qtys(v, "default_qty_value = 150, margin_long = 0, margin_short = 0", "long")).toEqual([0.21861]);
  });
  it("100% and below are unchanged by a margin", () => {
    expect(qtys(v, "default_qty_value = 50, margin_long = 50", "long")).toEqual([0.10930]);
  });
});
