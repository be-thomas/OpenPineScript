/**
 * A strategy.entry stop placed as a reversal keeps the size it was placed with (its own plus the opposite
 * position then) when another entry placed with it reverses the position first on the same bar (TradingView,
 * _probes/r2t-2026-12/revflip, v3 to v6, all trades matched): long stops A (close + 10) and B (close + 30) of 1,
 * placed against a short of 1; A reverses at its level and B fills higher on the same bar with 2, on top of A's
 * long of 1. The engine opened 1.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_REVFLIP_CANDLES, R2T_REVFLIP_TV } from "./fixtures/btcusdt_1h_r2t_revflip";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_REVFLIP_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("revflip", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 10, 25, 0, 0)
h = hour
if on and h == 0
    strategy.entry("S", strategy.short, qty=1)
if on and h == 9
    strategy.entry("A", strategy.long, qty=1, stop=close + 10)
    strategy.entry("B", strategy.long, qty=1, stop=close + 30)
if on and h == 10
    strategy.cancel("A")
    strategy.cancel("B")
if on and h == 20
    strategy.close_all()
`;

describe.each([3, 4, 5, 6])("v%i: a reversal stop filled after another entry reversed first", (v) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = R2T_REVFLIP_TV["v3+v4+v5+v6"];
    expect(tv.some((t) => t[4] === 2)).toBe(true);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId ?? t.id]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
  });
});
