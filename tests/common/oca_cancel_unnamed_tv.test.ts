/**
 * Entries with `oca_type = strategy.oca.cancel` and no `oca_name` form one group: the first to fill cancels the rest.
 *
 * TradingView probes _probes/r4e2-2026-12/oca, BINANCE:BTCUSDT 1h, December 2026, pyramiding 4: each day at 03:00
 * two long stops of 1, "A" and "B", at the 03:00 close; everything is closed at 10:00.
 *   P1 (v2, v6): no OCA arguments: both fill, two trades a day.
 *   P2 (v1 to v6): both `oca_type=strategy.oca.cancel`, no name: one trade a day (the engine filled both).
 *   P3 (v6): both in the named group "g": one trade a day.
 *   P5 (v2, v4, v6): as P2, placed every hour from 03:00 to 06:00.
 * Every closed trade of each capture is compared.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES } from "./fixtures/btcusdt_1h_r4e2_xorder";
import { R4E2_OCA_TV } from "./fixtures/btcusdt_1h_r4e2_oca";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number, variant: string): string {
  const oca = variant === "P1" ? "" : variant === "P3" ? `, oca_name="g", oca_type=strategy.oca.cancel` : ", oca_type=strategy.oca.cancel";
  const when = variant === "P5" ? "on and hour >= 3 and hour <= 6" : "on and hour == 3";
  const head = `//@version=${v}
strategy("oca ${variant}", overlay=true, pyramiding=4, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
lvl = close
`;
  if (v >= 6) return head + `if ${when}
    strategy.entry("A", strategy.long, qty=1, stop=lvl${oca})
    strategy.entry("B", strategy.long, qty=1, stop=lvl${oca})
if on and hour == 10
    strategy.close_all()
plot(strategy.position_size, "pos")
`;
  return head + `strategy.entry("A", strategy.long, qty=1, stop=lvl${oca}, when=${when})
strategy.entry("B", strategy.long, qty=1, stop=lvl${oca}, when=${when})
strategy.close_all(when=on and hour == 10)
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_OCA_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("entries with oca_type cancel and no oca_name are one OCA group (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8)]);
    expect(got).toEqual(R4E2_OCA_TV[key]);
  });
});
