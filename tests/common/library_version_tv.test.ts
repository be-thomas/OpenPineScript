/**
 * A library is compiled as the version it declares, whatever version imports it. TradingView compiles and runs a v5
 * indicator importing a v6 library (LyroRS/LMAs/1 with the v6 `timeframe.main_period`); the engine refused it with
 * "'timeframe.main_period' is not available in Pine Script v5". Capture:
 * dev-docs/tv-parity/_probes/vprobe-plots-2026-12/b1-out/33_lib-v5b (lib-v5b.pine: status success, plots e1, e2).
 * The library here is synthetic.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 6 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 100 + i, volume: 1 }));
const LIB = '//@version=6\nlibrary("L")\nexport f(float x) =>\n    x * (timeframe.main_period == "60" ? 2 : 3)\n';

function plot(version: 5 | 6): number[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  const c = s.compile(`//@version=${version}\nindicator("t")\nimport me/L/1 as l\nplot(l.f(close), "p")\n`, { libraries: { "me/L/1": LIB } });
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  return r.series.find((x: any) => x.title === "p").data.map((p: any) => typeof p === "number" ? p : p.value);
}

describe("a v6 library imported by a v5 script", () => {
  it("compiles, and plots what the v6 import plots", () => {
    expect(plot(6)).toEqual([200, 202, 204, 206, 208, 210]);
    expect(plot(5)).toEqual(plot(6));
  });
});
