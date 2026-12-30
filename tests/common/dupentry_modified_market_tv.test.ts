/**
 * A market `strategy.entry` called a second time with its id on the bar that queued it is MODIFIED: the order is the
 * size the later call names, and it nets against a position the other way (as `strategy.order` does) instead of
 * reversing it.
 *
 * TradingView probes _probes/r4e2-2026-12/dupentry, BINANCE:BTCUSDT 1h, December 2026: every day a long of 1 at 02:00
 * (`entry("L")` at 01:00), `entry("S", short)` at 05:00, `close_all()` at 12:00.
 *   D1: `entry("S", short, qty=1)` twice at 05:00: the long closes at 06:00 and nothing opens.
 *   D2: once (control): the long reverses into a short of 1.
 *   D3: qty=2 then qty=3: the order is 3, so the long closes and a short of 2 opens.
 * The engine replaced the queued order but kept it a reversal: D1 opened a short of 1, D3 a short of 3.
 * Every closed trade of each capture is compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES } from "./fixtures/btcusdt_1h_r4e2_xorder";
import { R4E2_DUPENTRY_TV } from "./fixtures/btcusdt_1h_r4e2_dupentry";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, variant: string): string {
  const calls = variant === "D1" ? [1, 1] : variant === "D2" ? [1] : [2, 3];
  const head = `//@version=${v}
strategy("dupentry ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
`;
  if (v >= 6) return head + `if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=1)
` + calls.map((q) => `if on and hour == 5
    strategy.entry("S", strategy.short, qty=${q})
`).join("") + `if on and hour == 12
    strategy.close_all()
plot(strategy.position_size, "pos")
`;
  return head + `strategy.entry("L", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
` + calls.map((q) => `strategy.entry("S", strategy.short, qty=${q}, when=on and hour == 5)
`).join("") + `strategy.close_all(when=on and hour == 12)
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_DUPENTRY_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("a market entry called again on its bar is modified and nets the opposite position (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4E2_DUPENTRY_TV[key]);
  });
});
