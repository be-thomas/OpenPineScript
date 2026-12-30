/**
 * time("D" | "240", session, zone) on a 1h chart around the US clock change of 2026-11-01.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch3 p12-p12b, v4, v5, v6;
 * the zone argument exists from v4):
 * - "D": a session whose close falls in the hour the clocks repeat keeps the old offset for that close, and its
 *   open stays as written. "1700-0200" New York is 21:00Z to 06:00Z (the engine had 22:00Z to 07:00Z, the chart
 *   timeframe's rule), "0000-0200" 04:00Z to 06:00Z, Chicago's "1700-0200" 22:00Z to 07:00Z.
 * - "240": the buckets run in elapsed time from the session's open instant, the morning part of an overnight
 *   session included. "1700-0200" gives 21:00Z on the 21:00Z bar, 01:00Z on the 04:00Z bar (the engine had the
 *   clock grid's 20:00Z and 04:00Z); over 2026-11-01 its open is 22:00Z; "2000-0400" is 04:00Z on the 06:00Z
 *   and 07:00Z bars (the engine had 05:00Z) and 08:00Z on 08:00Z.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const start = Date.UTC(2026, 9, 29, 0);
const bars = Array.from({ length: 24 * 5 }, (_, i) => ({
  time: start + i * 3600e3, open: 100, high: 102, low: 99, close: 100, volume: 1,
}));

const TV: Record<string, Array<[string, number]>> = {
  d1: [["2026-10-31T20:00", NaN], ["2026-10-31T21:00", 1793480400000], ["2026-11-01T05:00", 1793480400000], ["2026-11-01T06:00", NaN]],
  d8: [["2026-11-01T03:00", NaN], ["2026-11-01T04:00", 1793505600000], ["2026-11-01T05:00", 1793505600000], ["2026-11-01T06:00", NaN]],
  c1: [["2026-10-31T21:00", NaN], ["2026-10-31T22:00", 1793484000000], ["2026-11-01T06:00", 1793484000000], ["2026-11-01T07:00", NaN]],
  h1: [["2026-10-30T21:00", 1793394000000], ["2026-10-31T04:00", 1793408400000], ["2026-10-31T05:00", 1793422800000],
    ["2026-10-31T22:00", 1793484000000], ["2026-11-01T02:00", 1793498400000], ["2026-11-01T06:00", 1793512800000]],
  h2: [["2026-11-01T04:00", 1793505600000], ["2026-11-01T06:00", 1793505600000], ["2026-11-01T07:00", 1793505600000],
    ["2026-11-01T08:00", 1793520000000]],
};

describe("time() with a session around a daylight-saving change, daily and 4h timeframes", () => {
  it.each([4, 5, 6])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}
${v === 4 ? "study" : "indicator"}("r3a p12b v${v}")
ny = "America/New_York"
plot(time("D", "1700-0200:1234567", ny), title="d1")
plot(time("D", "0000-0200:1234567", ny), title="d8")
plot(time("D", "1700-0200:1234567", "America/Chicago"), title="c1")
plot(time("240", "1700-0200:1234567", ny), title="h1")
plot(time("240", "2000-0400:1234567", ny), title="h2")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    for (const [title, rows] of Object.entries(TV)) {
      const data = r.series.find((p: any) => p.title === title).data;
      for (const [at, want] of rows) {
        const i = bars.findIndex(b => b.time === Date.parse(at + ":00Z"));
        const got = data[i]?.value ?? NaN;
        expect([title, at, Number.isNaN(got) ? "na" : got]).toEqual([title, at, Number.isNaN(want) ? "na" : want]);
      }
    }
  });
});
