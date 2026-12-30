/**
 * `var p = plot(x)` plots x on every bar: TradingView probes r2s-2026-12 k18 (BINANCE:BTCUSDT 1h, 1,372 bars,
 * v4, v5 and v6) give the var-assigned plot the same value as a plain `plot(x)` on every bar, and
 * `var p2 = plot(50)` 50 on every bar. The engine ran the initialiser on the first bar only. Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3, T0 = Date.UTC(2026, 0, 5);
const bars = Array.from({ length: 30 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + (i % 7), volume: 1 }));

describe("var-assigned plot (TradingView probe r2s k18)", () => {
  for (const v of [4, 5, 6]) {
    it(`v${v}`, () => {
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
      const c: any = s.compile(`//@version=${v}
${v === 4 ? 'study("t")' : 'indicator("t")'}
x = close * 10 + bar_index
var p1 = plot(x, "p1")
var p2 = plot(50, "p2")
fill(p1, p2, color=color.red)
plot(x, "direct")`);
      expect(c.errors).toEqual([]);
      const r: any = s.runHistory(bars);
      const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? NaN);
      expect(col("p1")).toEqual(col("direct"));
      expect(col("p2")).toEqual(bars.map(() => 50));
    });
  }
});
