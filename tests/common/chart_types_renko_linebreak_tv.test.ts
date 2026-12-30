/**
 * request.security on Renko (Traditional box) and Line Break tickers, against TradingView probes
 * (_probes/r4e9-2026-12/b6, BINANCE:BTCUSDT 1h, box 100, 3 lines). The engine builds the bricks and lines from
 * the chart's own candles (runtime/v1/chartTypes.ts). Only the last 60 rows are asserted (200 for the wick probes,
 * so that some wicks are among them): the window starts 320 bars back, and both chart types need a few reversals
 * before their state no longer depends on where they began.
 *
 * What the probes settle, per version:
 *  - Line Break: v1 `linebreak(tickerid, "close", 3)` (source form; lookahead on) and v3 to v6 `linebreak(id, 3)`
 *    (lookahead off: a line is seen once the next one has started by the chart bar's close).
 *  - Renko: v1 and v2 `renko(tickerid, "close" | "open", "Traditional", 100)`, the source changes nothing; under
 *    lookahead off (v3 to v6) a brick is seen once the next brick has started by the chart bar's close; under
 *    lookahead on (v1, v2 default; v3 lookahead=true; v4, v5 barmerge.lookahead_on) from the chart bar at its time.
 *  - Renko wicks (v5, v6 `request_wicks = true`): only a bar's first brick, from the extreme close since the last
 *    brick when it went past the far edge of the brick then current.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { candles, probes } from "./chart_types_renko_linebreak_tv.data";

const bars = candles.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));

function run(src: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7", type: "crypto" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return r;
}

const cases: [string, string][] = [
  ["v1", "02_lb_v1_src"], ["v3", "04_lb_v3"], ["v4", "05_lb_v4"], ["v5", "07_lb_v5"], ["v6", "08_lb_v6"],
  ["v1", "09_r_v1_close"], ["v1", "10_r_v1_open"], ["v2", "11_r_v2_close"], ["v3", "13_r_v3_close"],
  ["v3", "15_r_v3_open_la"], ["v4", "16_r_v4"], ["v4", "17_r_v4_la1"], ["v5", "18_r_v5"], ["v5", "20_r_v5_la"],
  ["v5", "22_r_v5_wicks"], ["v6", "23_r_v6"], ["v6", "25_r_v6_wicks"],
];

describe.each(cases)("%s %s", (_version, name) => {
  const p = probes[name];
  it("matches TradingView's requested open, high, low, close, time and volume", () => {
    const r = run(p.src);
    for (const [title, want] of Object.entries(p.want)) {
      const s = r.series.find((x: any) => x.title === title);
      const got = s.data.slice(-want.length).map((d: any) => d?.value ?? null);
      got.forEach((g: number | null, i: number) => {
        const w = want[i];
        if (w === null || g === null) expect([title, i, g]).toEqual([title, i, w]);
        else expect(Math.abs(g - w)).toBeLessThanOrEqual(1e-9 * Math.abs(w));
      });
    }
  });
});
