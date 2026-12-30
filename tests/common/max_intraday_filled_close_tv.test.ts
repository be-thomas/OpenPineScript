/**
 * `strategy.risk.max_intraday_filled_orders` counts a filled `strategy.close` as one of the day's filled orders.
 *
 * TradingView probes _probes/r4e2-2026-12/mifo, BINANCE:BTCUSDT 1h, December 2026, limit 2: each day a market long
 * of 1 at 01:00 and 05:00, `strategy.close("L")` at 03:00 and 08:00 (M1, v1 to v6). The long filled at 02:00 and
 * its close at 04:00 are the day's two orders, so the 05:00 entry never fills: one trade a day. The engine counted
 * only the entries and traded twice a day. `strategy.close_all()` in its place counts the same (M4, v2, v6).
 * With a limit of 3 (M2, v1 to v6) the 05:00 entry fills at 06:00 as the third order and is closed at once at its
 * own fill price, "Close Position (Max number of filled orders in one day)"; the engine kept it open to 09:00.
 * Once the day's limit is reached, an entry placed later that day is not kept: a long stop below the price placed
 * at 23:00 never fills (M5, v2, v4, v6); the engine filled it at the next day's open.
 * Every closed trade of each capture is compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES } from "./fixtures/btcusdt_1h_r4e2_xorder";
import { R4E2_MIFO_TV } from "./fixtures/btcusdt_1h_r4e2_mifo";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

// M5 and M6 (mifo2): long at 01:00, closed at 03:00, then a long stop below the price placed once at 23:00 (M5) or
// 05:00 (M6), closed at 08:00; M6c is M6 with a limit of 3.
function placedAfter(v: number, variant: string): string {
  const limit = variant === "M6c" ? 3 : 2;
  const bh = variant === "M5" ? 23 : 5;
  const head = `//@version=${v}
strategy("mifo2 ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
strategy.risk.max_intraday_filled_orders(${limit})
`;
  if (v >= 4) return head + `if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=1)
if on and hour == 3
    strategy.close("L")
if on and hour == ${bh}
    strategy.entry("B", strategy.long, qty=1, stop=close - 1000)
if on and hour == 8
    strategy.close("B")
plot(strategy.position_size, "pos")
`;
  return head + `strategy.entry("L", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
strategy.close("L", when=on and hour == 3)
strategy.entry("B", strategy.long, qty=1, stop=close - 1000, when=on and hour == ${bh})
strategy.close("B", when=on and hour == 8)
plot(strategy.position_size, "pos")
`;
}

function source(v: number, variant: string): string {
  if (variant.startsWith("M5") || variant.startsWith("M6")) return placedAfter(v, variant);
  const limit = variant === "M2" ? 3 : 2;
  const close = variant === "M4" ? "strategy.close_all(" : `strategy.close("L"`;
  const head = `//@version=${v}
strategy("mifo ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
strategy.risk.max_intraday_filled_orders(${limit})
`;
  if (v >= 6) return head + `if on and (hour == 1 or hour == 5)
    strategy.entry("L", strategy.long, qty=1)
if on and (hour == 3 or hour == 8)
    ${close})
plot(strategy.position_size, "pos")
`;
  const sep = variant === "M4" ? "" : ", ";
  return head + `strategy.entry("L", strategy.long, qty=1, when=on and (hour == 1 or hour == 5))
${close}${sep}when=on and (hour == 3 or hour == 8))
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_MIFO_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("max_intraday_filled_orders counts a filled strategy.close, closes at the limit and keeps no later entry (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4E2_MIFO_TV[key]);
  });
});
