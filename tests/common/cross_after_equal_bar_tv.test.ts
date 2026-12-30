/**
 * cross(x, y) counts a previous bar where x EQUALLED y, as crossover and crossunder do: it is one or the other.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch13 p8-f-crosseq, v1-v6):
 * with `x = bar_index % 4`, cross(x, 1) is true on the 2 after the 1 and on the 0 after the 3; cross(x, 2) on the
 * 3 and the 0. A published script colours a line on `ta.cross(close, level) or close == level`: TradingView turned it
 * red on the bar after a close equal to the level, the engine did not (61 bars).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 16 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100, volume: 1,
}));

describe("cross() after a bar on the level", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
    const bi = v <= 3 ? "n" : "bar_index", pre = v >= 5 ? "ta." : "";
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`${v === 1 ? "" : `//@version=${v}\n`}${v >= 5 ? "indicator" : "study"}("r3a p8 crosseq v${v}")
x = ${bi} % 4
plot(${pre}cross(x, 1) ? 1 : 0, title="c1")
plot(${pre}cross(x, 2) ? 1 : 0, title="c2")
plot(${pre}crossover(x, 1) ? 1 : 0, title="o1")
plot(${pre}crossunder(x, 2) ? 1 : 0, title="u2")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const col = (t: string) => r.series.find((p: any) => p.title === t).data.slice(4, 12).map((d: any) => d.value).join("");
    // bars 4..11: x = 0 1 2 3 0 1 2 3
    expect(col("c1")).toBe("10101010");
    expect(col("c2")).toBe("10011001");
    expect(col("o1")).toBe("00100010");
    expect(col("u2")).toBe("10001000");
  });
});
