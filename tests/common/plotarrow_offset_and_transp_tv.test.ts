/**
 * `plotarrow(series, title, colorup, colordown, transp, offset, ...)` at v4; v5 and v6 drop `transp`, so the
 * fifth positional argument is `offset` there.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch8 p8-d-arrow, v4, v5 and v6):
 *   plotarrow(close - open, title = "a", colorup = color.lime, colordown = color.red, transp = 60, offset = 2)  (v4)
 *   plotarrow(close - open, "pa", color.lime, color.red, 3)
 * both compile and run, and the export holds each arrow's value on the bar that computed it (the offset is how
 * it is drawn). The engine's signature stopped at `maxheight` with `minheight` where v4 has `transp`, so
 * `transp =` and `offset =` were dropped and every arrow was drawn on its own bar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 8 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 110, low: 90, close: 100 + i, volume: 1,
}));

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}

describe("plotarrow offset and transp", () => {
  it.each([4, 5, 6])("v%i: offset by name and by position", (v) => {
    const r = run(`//@version=${v}
${v >= 5 ? "indicator" : "study"}("r3a p8 arrow v${v}")
plotarrow(close - open, title = "a", colorup = color.lime, colordown = color.red,${v === 4 ? " transp = 60," : ""} offset = 2)
plotarrow(close - open, "pa", color.lime, color.red, 3)
`);
    const a = r.series.find((s: any) => s.title === "a");
    const pa = r.series.find((s: any) => s.title === "pa");
    expect(a.offset).toBe(2);
    // Undoing the offset gives the computing bar's value, as TradingView exports it.
    const unshifted = (s: any, n: number) => s.data[n + (s.offset ?? 0)]?.value;
    expect(unshifted(a, 4)).toBe(4);
    if (v === 4) {
      // v4: the fifth positional argument is transp.
      expect(pa.offset ?? 0).toBe(0);
      expect(unshifted(pa, 4)).toBe(4);
      expect(String(a.data[6].color ?? a.color).toLowerCase()).toMatch(/66$/);
    } else {
      expect(pa.offset).toBe(3);
      expect(unshifted(pa, 4)).toBe(4);
    }
  });
});
