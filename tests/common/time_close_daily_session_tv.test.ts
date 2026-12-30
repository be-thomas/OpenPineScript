/**
 * time_close on a daily chart of a symbol with a trading session is the session's close, not the next day's
 * start (TradingView probe r3m-2026-12/G2, NASDAQ:AAPL 1D, 1,372 bars, v4-v6): every bar opening at 09:30 New York
 * closes at 16:00 New York, across the change from summer time, over weekends; time_close("D") the same. The engine
 * answered the end of the calendar period (the next bar's 00:00 local). On the 1h chart (probe G2, NASDAQ:AAPL 1h,
 * v4-v6) the day's last bar, opening at 15:30, closes at 16:00 with the session, and time_close("D") is 16:00 on
 * every bar of the day. Exchange half days (16:00 -> 13:00) are not known from the bars and stay at 16:00.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

// The probe's bar times (UTC seconds) from 2025-10-27, the week before New York leaves summer time, to 2025-11-11.
const T = [1761571800, 1761658200, 1761744600, 1761831000, 1761917400, 1762180200, 1762266600, 1762353000,
  1762439400, 1762525800, 1762785000, 1762871400];
// TradingView's time_close for each: 6.5 hours after the open on every bar.
const TV_TC = T.map((t) => t + 23400);

describe.each([4, 5, 6])("time_close on a daily chart with a session, v%i", (v) => {
  it("is the session's close", () => {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "D", type: "stock", session: "0930-1600", timezone: "America/New_York" } as any);
    const c = s.compile(`//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\nplot(time_close, "tc")\nplot(time_close("D"), "tcd")\n`);
    expect(c.errors).toEqual([]);
    const bars = T.map((t) => ({ time: t * 1000, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const get = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d.value / 1000);
    expect(get("tc")).toEqual(TV_TC);
    expect(get("tcd")).toEqual(TV_TC);
  });
});

// Probe G2 on the 1h chart: the bars of 2026-03-17 (from 14:30 UTC, the capture's first) and 2026-03-18, with
// TradingView's time_close and time_close("D").
const T1 = [1773757800, 1773761400, 1773765000, 1773768600, 1773772200, 1773775800, 1773840600, 1773844200,
  1773847800, 1773851400, 1773855000, 1773858600, 1773862200, 1773927000];
const TV1_TC = [1773761400, 1773765000, 1773768600, 1773772200, 1773775800, 1773777600, 1773844200, 1773847800,
  1773851400, 1773855000, 1773858600, 1773862200, 1773864000, 1773930600];
const TV1_TCD = [...Array(6).fill(1773777600), ...Array(7).fill(1773864000), 1773950400];

describe.each([4, 5, 6])("time_close on a 1h chart with a session, v%i", (v) => {
  it("closes the day's last bar with the session", () => {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "60", type: "stock", session: "0930-1600", timezone: "America/New_York" } as any);
    const c = s.compile(`//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\nplot(time_close, "tc")\nplot(time_close("D"), "tcd")\n`);
    expect(c.errors).toEqual([]);
    const bars = T1.map((t) => ({ time: t * 1000, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const get = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d.value / 1000);
    expect(get("tc")).toEqual(TV1_TC);
    expect(get("tcd")).toEqual(TV1_TCD);
  });
});
