/**
 * A strategy.exit(from_entry=id) that has not filled for any trade yet also takes the trades of that id opened after
 * the call (TradingView, _probes/r2t-2026-12/lateunit, v3 to v6, every trade matched; pyramiding 10, shorts "S" filled
 * at 02:00, 06:00 and 10:00, one exit called at 02:00, a stop/limit "XL" on odd days, a trail "XT" on even days):
 * - XL filling at 09:00 closes the 02:00 and the 06:00 shorts there; the 10:00 short, opened after, is not taken;
 * - an XT that filled for the 02:00 short at 03:00 takes no later short;
 * - v6, where XT fills for the 02:00 short inside the 06:00 bar: the 06:00 short (opened at that open) is taken, the
 *   10:00 one is not.
 * The engine gave the exit only the trades open (or pending) when it was called.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R2T_LATEUNIT_CANDLES, R2T_LATEUNIT_TV } from "./fixtures/btcusdt_1h_r2t_lateunit";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R2T_LATEUNIT_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const src = (v: number) => `//@version=${v}
strategy("lateunit", overlay=true, initial_capital=10000000, pyramiding=10)
on = time >= timestamp(2026, 10, 25, 0, 0)
h = hour
d = dayofmonth % 2 == 0
if on and (h == 1 or h == 5 or h == 9)
    strategy.entry("S", strategy.short, qty=1)
if on and h == 2 and d
    strategy.exit("XT", from_entry="S", trail_offset = 30000, trail_price = open, trail_points = 30)
if on and h == 2 and not d
    strategy.exit("XL", from_entry="S", limit = close * 0.99, stop = close * 1.01)
if on and h == 22
    strategy.close_all()
`;
const TV = R2T_LATEUNIT_TV as Record<string, any[]>;
const key = (v: number) => Object.keys(TV).find((k) => k.split("+").includes(`v${v}`))!;

describe.each([3, 4, 5, 6])("v%i: an exit not yet filled takes the later trades of its entry id", (v) => {
  it("matches TradingView's trades", () => {
    const r: any = runScript(src(v), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const tv = TV[key(v)];
    expect(tv.length).toBeGreaterThan(20);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, t.entryPrice, t.exitPrice, t.qty, t.exitId ?? t.id]);
    expect(got).toEqual(tv.map(([e, x, ep, xp, q, , sig]) => [e, x, ep, xp, q, sig]));
  });
});
