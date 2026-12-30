/**
 * The `qty_percent` exits of one trade share what it opened, in the order the exits were placed: each sells its share,
 * or what the trade's earlier such exits leave of it if less, though every fill takes the position's oldest trades.
 *
 * TradingView probe _probes/r4s3-2026-12/b2 T, v1 to v6 (the same trades in each), BINANCE:BTCUSDT 1h, pyramiding 2:
 * "B" of 1 at 02:00 and another of 1 at 03:00, and four exits without from_entry, T1 to T4, of 20, 40, 60 and 80%
 * (profit 100 to 400 USDT, loss 5000 USDT), called every bar. On 12-03 the first trade's T1 fills (0.2), then the
 * second trade's T1 (0.2, taken from the first trade), and at the stop the first trade's T2 sells 0.4 and its T3 the
 * 0.4 its T1 and T2 left (0.2 of the first trade, 0.2 of the second), not 60% of 1; its T4 sells nothing. The engine
 * sold 0.6 at T3 and 0.2 at T4 (7069020c, v5: the same with five exits of 20 to 100%).
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4S3_TPSHARE_CANDLES, R4S3_TPSHARE_TV } from "./fixtures/btcusdt_1h_r4s3_tpshare";

const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" };
const candles: Candle[] = R4S3_TPSHARE_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

function source(v: number): string {
  const head = `${v === 1 ? "" : `//@version=${v}\n`}strategy("T v${v}", overlay=true, pyramiding=2, initial_capital=1000000${v === 6 ? ", margin_long=0, margin_short=0" : ""})
on = time >= 1796083200000
`;
  const exits = `strategy.exit("T1", qty_percent=20, profit=10000, loss=500000)
strategy.exit("T2", qty_percent=40, profit=20000, loss=500000)
strategy.exit("T3", qty_percent=60, profit=30000, loss=500000)
strategy.exit("T4", qty_percent=80, profit=40000, loss=500000)
`;
  if (v <= 3) {
    return head + `strategy.entry("B", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
strategy.entry("B", strategy.long, qty=1, when=on and hour == 2 and strategy.position_size > 0)
` + exits + `strategy.close_all(when=on and hour == 20)
`;
  }
  return head + `if on and hour == 1 and strategy.position_size == 0
    strategy.entry("B", strategy.long, qty=1)
if on and hour == 2 and strategy.position_size > 0
    strategy.entry("B", strategy.long, qty=1)
` + exits + `if on and hour == 20
    strategy.close_all()
`;
}

describe("qty_percent exits share each trade's size in the order they were placed (TradingView)", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
    const r: any = runScript(source(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.entryPrice.toFixed(2), +t.exitPrice.toFixed(2), +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4S3_TPSHARE_TV[`T_v${v}`]);
  });
});
