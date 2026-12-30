/**
 * The margin call with calc_on_order_fills on (TradingView, v4, v5 and v6; BINANCE:BTCUSDT 1h, probe
 * dev-docs/tv-parity/_probes/vprobe-pr41-margin/a, m3_carS, m3_carL and m3_freS with the setting off and on): the trades and the
 * margin calls are the same with the setting on as off. The engine's calc_on_order_fills path walks the fills along the bar and
 * never checked the margin (the checks lived in processPendingOrders).
 *  - a short of 2.0921 filled at 47064 (100,000, margin 100%) is called 0.0164 at the next bar's high 47478;
 *  - a long of 4.62722 filled at 42883.94 (margin 50%) is called 0.01668 at the next bar's low 42507;
 *  - a short of 2.11662 filled at the open 47245.06 is called 0.08304 at that bar's high 47478.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bars = (rows: number[][]): Candle[] => rows.map((r, i) => ({ time: T0 + i * 3600000, open: r[0], high: r[1], low: r[2], close: r[3], volume: 1 }));

function run(v: number, cof: boolean, margins: string, body: string, candles: Candle[]) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT" } as any);
  const cur = v === 4 ? "" : ", currency = currency.USDT";
  const c = s.compile(`//@version=${v}\nstrategy("t", overlay = true, initial_capital = 100000, ${margins}, default_qty_type = strategy.fixed, default_qty_value = 1, calc_on_order_fills = ${cof}${cur})\n${body}`);
  expect(c.errors).toEqual([]);
  expect(s.runHistory(candles).errors).toEqual([]);
  const ctx = (s as any).ctx;
  return { trades: ctx.trades.map((t: any) => [t.entryId, t.entryPrice, t.exitPrice, t.qty, t.exitComment ?? ""]), size: ctx.position.size };
}

const SHORT = bars([[47047.99, 47214.27, 46890.22, 47047.99], [47047.99, 47214.27, 46890.22, 47063.99], [47064, 47380, 47020.58, 47245.06], [47245.06, 47478, 46861.99, 47024.46]]);
const LONG = bars([[42846.72, 42970.54, 42547.49, 42883.94], [42883.94, 43147.73, 42675.15, 42699.18], [42699.17, 43592.97, 42507, 43400.82]]);

describe.each([4, 5, 6])("v%i margin call with calc_on_order_fills", (v) => {
  for (const cof of [false, true]) {
    it(`carried short, calc_on_order_fills = ${cof}`, () => {
      const r = run(v, cof, "margin_long = 100, margin_short = 100", `if bar_index == 1\n    strategy.entry("S", strategy.short, qty = 2.0921)\n`, SHORT);
      expect(r.trades).toEqual([["S", 47064, 47478, 0.0164, "Margin call"]]);
      expect(r.size).toBe(-2.0757);
    });
    it(`carried long, calc_on_order_fills = ${cof}`, () => {
      const r = run(v, cof, "margin_long = 50, margin_short = 100", `if bar_index == 0\n    strategy.entry("L", strategy.long, qty = 4.62722)\n`, LONG);
      expect(r.trades).toEqual([["L", 42883.94, 42507, 0.01668, "Margin call"]]);
      expect(r.size).toBe(4.61054);
    });
    it(`short filled at the open of the bar, calc_on_order_fills = ${cof}`, () => {
      const r = run(v, cof, "margin_long = 100, margin_short = 100", `if bar_index == 2\n    strategy.entry("S", strategy.short, qty = 2.11662)\n`, SHORT);
      expect(r.trades).toEqual([["S", 47245.06, 47478, 0.08304, "Margin call"]]);
      expect(r.size).toBe(-2.03358);
    });
  }
});
