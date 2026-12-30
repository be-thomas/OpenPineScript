/**
 * v2: `name = …` in an `if` block over a script-level `name` declares a new local; the outer one keeps its value.
 *
 * TradingView probes _probes/r4s2-2026-12/shadow b (v2, BINANCE:BTCUSDT 1h, every bar of the capture) and
 * _probes/r4e2-2026-12/v2shadow a: `z = 1` / `if close > 0` / `z = 5` plots 1; `x = x + 1000000` in an `if` leaves the
 * outer `x` (x - close plots 0); `up = true` in an `if` leaves `up = false`; an `if` expression whose block declares
 * `z = 3` and returns `z * 10` gives 30, its `else` reading the outer z gives 100. The engine assigned the outer
 * variables (z 5, up 1, v 500). v1 has no `if` statement.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../../runtime/v1/session";
import { R4S2_SHADOW_CANDLES, R4S2_SHADOW_TV } from "../../common/fixtures/btcusdt_1h_r4s2_shadow";

const candles: Candle[] = R4S2_SHADOW_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));
const CHART = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, type: "crypto", currency: "USDT" };

const SOURCE = `//@version=2
study("shadow b v2")
z = 1
if close > 0
    z = 5
x = close
if close > open
    x = x + 1000000
up = false
if close > open
    up = true
v = if close > open
    z = 3
    z * 10
else
    z * 100
plot(z, "z")
plot(x - close, "xd")
plot(up ? 1 : 0, "up")
plot(v, "v")
`;

describe("v2: a declaration in an if block shadows the outer variable (TradingView)", () => {
  it("plots the outer variables unchanged and the block's own value", () => {
    const r: any = runScript(SOURCE, { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const series: any[] = Array.isArray(r.series) ? r.series : Object.values(r.series);
    const col = (t: string) => series.find((s) => (s.title ?? s.name) === t).data.map((d: any) => d?.value ?? d);
    const got = candles.map((_, i) => ["z", "xd", "up", "v"].map((t) => col(t)[i]));
    expect(got).toEqual(R4S2_SHADOW_TV);
  });
});
