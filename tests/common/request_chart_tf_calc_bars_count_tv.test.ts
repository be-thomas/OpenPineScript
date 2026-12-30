/**
 * A request of the chart's own symbol at the chart's timeframe with `calc_bars_count = N` shortens the chart to N
 * bars too, the two sharing one data set (TradingView probe r3m-2026-12/I3, BINANCE:BTCUSDT 1h, 2,420 bars, v5 and
 * v6): request.security(syminfo.tickerid, "60", close, calc_bars_count = 800) left 800 bars with values, bar_index 0
 * on the first, and ta.ema(close, 9) na on its first 8; with "" for the timeframe the same (probe I5, NASDAQ:AAPL
 * 1h, calc_bars_count = 200, v5 and v6). The engine ran the chart on every bar. A request of another
 * timeframe with the same argument leaves the chart whole (probe r3m-2026-12/I, "1" and "240").
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 120 }, (_, i) => ({
  time: 1_700_000_000_000 + i * 3600_000, open: 1, high: 2 + i, low: 0, close: 1 + i, volume: 1,
}));

function run(v: number, tf: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${v}
indicator("t", overlay = true)
h1 = request.security(syminfo.tickerid, "${tf}", close, lookahead = barmerge.lookahead_on, calc_bars_count = 50)
plot(h1, "h1")
plot(ta.ema(close, 9), "ema9")
plot(bar_index, "bi")
`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? null);
}

describe.each([5, 6])("calc_bars_count on a request of the chart's timeframe, v%i", (v) => {
  it("runs the chart on the last N bars", () => {
    const get = run(v, "60");
    const bi = get("bi");
    expect(bi.length).toBe(120);
    expect(bi.slice(0, 70).every((x: any) => x === null)).toBe(true);
    expect(bi.slice(70)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    const ema = get("ema9");
    expect(ema.slice(70, 78).every((x: any) => x === null || Number.isNaN(x))).toBe(true);
    expect(Number.isFinite(ema[78])).toBe(true);
    expect(get("h1").slice(70)).toEqual(bars.slice(70).map((b) => b.close));
  });

  it("leaves the chart whole for another timeframe", () => {
    const bi = run(v, "240")("bi");
    expect(bi[0]).toBe(0);
    expect(bi[119]).toBe(119);
  });
});
