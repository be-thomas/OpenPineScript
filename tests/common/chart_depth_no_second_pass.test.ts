/**
 * A request of the chart's own symbol and timeframe with `calc_bars_count` limits the chart to that many bars
 * (Session.runHistoryOnce, TradingView probe r3m-2026-12/I3). Learning that depth started the history over even when
 * it shortens nothing (the depth at or above the chart's bar count), so such a script ran its history twice
 * (PR #45 review: about 1.8x). The second pass is now skipped only when it would run the same bars.
 */
import { describe, it, expect, vi } from "vitest";
import { Session } from "../../runtime/v1/session";

const N = 300;
const bars = Array.from({ length: N }, (_, i) => {
  const c = 100 + Math.sin(i * 0.3) * 5 + i * 0.01;
  return { time: Date.UTC(2026, 0, 1) + i * 3600_000, open: c - 0.5, high: c + 1, low: c - 1, close: c, volume: 1 };
});

function run(depth: number) {
  const passes = vi.spyOn(Session.prototype as any, "runHistoryOnce");
  try {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", session: "24x7", timezone: "Etc/UTC" });
    expect(s.compile(`//@version=5
indicator("t")
x = request.security(syminfo.tickerid, "60", close, calc_bars_count = ${depth})
plot(x, "x")
plot(bar_index, "bi")
`).errors).toEqual([]);
    const r = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const at = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? null);
    return { passes: passes.mock.calls.length, x: at("x"), bi: at("bi") };
  } finally { passes.mockRestore(); }
}

describe("a chart-timeframe request's calc_bars_count", () => {
  it("at or above the chart's bar count runs the history once, on every bar", () => {
    for (const depth of [N, N + 1, 5000]) {
      const r = run(depth);
      expect(r.passes).toBe(1);
      expect(r.bi[0]).toBe(0);
      expect(r.bi[N - 1]).toBe(N - 1);
      expect(r.x[N - 1]).toBe(bars[N - 1].close);
    }
  });

  it("below it still shortens the chart (a second pass on the last N bars)", () => {
    const r = run(100);
    expect(r.passes).toBe(2);
    expect(r.bi[N - 100]).toBe(0);
    expect(r.bi[N - 101]).toBeNull();
    expect(r.bi[N - 1]).toBe(99);
  });
});
