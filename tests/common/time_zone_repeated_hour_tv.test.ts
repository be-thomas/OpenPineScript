/**
 * time(timeframe.period, session, zone) on a chart whose bars are the period itself returns the bar's own time,
 * also for the two bars of the hour the zone's clocks go back (America/New_York, 2026-11-01: 05:00Z and 06:00Z
 * are both 01:00 on the wall). The period start read off the wall clock named the FIRST of them for both, so the
 * second bar answered the previous bar's time (TradingView capture, a 1h chart: every bar answers its own time,
 * 1793512800000 at 06:00Z). Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 9, 31, 20);   // 2026-10-31T20:00Z, 12 bars across the change
const bars = Array.from({ length: 12 }, (_, i) => ({ time: T0 + i * H, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);

describe.each([4, 5, 6])("time() with a zone across the clocks going back, v%i", (v) => {
  it("answers each bar's own time", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}
${v === 4 ? 'study("t")' : 'indicator("t")'}
t = time(timeframe.period, "0000-2359:1234567", "America/New_York")
plot(t, "t")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(col(r, "t")).toEqual(bars.map((b) => b.time));
  });
});
