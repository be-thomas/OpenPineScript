/**
 * A lower timeframe requested after a request of the chart's own bars (the chart's symbol at the chart's
 * timeframe) starts on the Monday of the week holding the moment 10,080 of its bars before the newest one,
 * instead of keeping 100,000 intrabars. TradingView probes r2s-2026-12 k9..k15 (BINANCE:BTCUSDT 1h, loaded
 * 2026-12-25 ~21:30 UTC): "1" from 2026-12-14 00:00, "3" from 11-30, "5" from 11-16, in v1..v6, through
 * request.security and request.security_lower_tf; `indicator(timeframe = "")` and v4 `study(resolution = "")`
 * count as such a request. Unaffected (the "1" data starts at 2026-10-17, the 100,000-bar window): no
 * chart-timeframe request, one placed after the lower timeframe, one on another symbol, a "D" request.
 * The same holds for an indicator declaring calc_bars_count (k19b/c, v5 and v6), and for the whole data set
 * once any request of it comes after the chart-timeframe request (k19a). Synthetic bars shaped like the
 * probe's chart.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3, MIN = 60e3;
const T0 = Date.UTC(2026, 10, 23); // Monday 2026-11-23
const END = Date.UTC(2026, 11, 25, 22); // the last chart bar opens 21:00
const bars = (step: number) => {
  const out = [];
  for (let t = T0, i = 0; t < END; t += step, i++) out.push({ time: t, open: 100 + i * 1e-3, high: 101 + i * 1e-3, low: 99 + i * 1e-3, close: 100.5 + i * 1e-3, volume: 1 });
  return out;
};
const hourly = bars(H), m1 = bars(MIN), m3 = bars(3 * MIN);
const eth = hourly.map((b) => ({ ...b, close: b.close * 2 }));

function firstTime(src: string, title: string): string {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  s.provideData("BINANCE:BTCUSDT", "1", m1);
  s.provideData("BINANCE:BTCUSDT", "3", m3);
  s.provideData("BINANCE:ETHUSDT", "60", eth);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(hourly);
  const data = r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
  const i = data.findIndex((v: number) => Number.isFinite(v) && v !== 0);
  return i < 0 ? "none" : new Date(hourly[i].time).toISOString().slice(0, 16);
}

const START = "2026-11-23T00:00", WEEK = "2026-12-14T00:00";

describe("lower timeframe after a chart-timeframe request (TradingView probes r2s k9..k15)", () => {
  it("v6: a chart-timeframe request first shortens request.security(\"1\")", () => {
    expect(firstTime(`//@version=6
indicator("t")
x = request.security(syminfo.tickerid, "", close)
c1 = request.security(syminfo.tickerid, "1", close)
plot(c1, "c1")
plot(x, "x")`, "c1")).toBe(WEEK);
  });
  it("v6: \"60\" spelled out, and request.security_lower_tf", () => {
    expect(firstTime(`//@version=6
indicator("t")
x = request.security(syminfo.tickerid, "60", close)
a = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a), "n1")
plot(x, "x")`, "n1")).toBe(WEEK);
  });
  it("v6: nested inside the chart-timeframe request", () => {
    expect(firstTime(`//@version=6
indicator("t")
plot(request.security(syminfo.tickerid, "60", array.size(request.security_lower_tf(syminfo.tickerid, "1", close))), "n1")`, "n1")).toBe(WEEK);
  });
  it("v6: indicator(timeframe = \"\")", () => {
    expect(firstTime(`//@version=6
indicator("t", timeframe = "", timeframe_gaps = true)
a = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a), "n1")`, "n1")).toBe(WEEK);
  });
  it("v6: a 3-minute request counts 10,080 of its own bars back (2026-11-30)", () => {
    expect(firstTime(`//@version=6
indicator("t")
x = request.security(syminfo.tickerid, "", close)
a = request.security_lower_tf(syminfo.tickerid, "3", close)
plot(array.size(a), "n3")
plot(x, "x")`, "n3")).toBe("2026-11-30T00:00");
  });
  it("v5, v4, v3, v2, v1: the same", () => {
    expect(firstTime(`//@version=5
indicator("t")
x = request.security(syminfo.tickerid, timeframe.period, close)
a = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a), "n1")
plot(x, "x")`, "n1")).toBe(WEEK);
    expect(firstTime(`//@version=4
study("t", resolution = "")
plot(security(syminfo.tickerid, "1", close), "c1")`, "c1")).toBe(WEEK);
    expect(firstTime(`//@version=4
study("t")
x = security(syminfo.tickerid, "", close)
c1 = security(syminfo.tickerid, "1", close)
plot(c1, title = "c1")
plot(x, title = "x")`, "c1")).toBe(WEEK);
    for (const v of [1, 2, 3]) {
      expect(firstTime(`//@version=${v}
study("t")
x = security(tickerid, "", close)
c1 = security(tickerid, "1", close)
plot(c1, title="c1")
plot(x, title="x")`, "c1")).toBe(WEEK);
    }
  });
  it("a 'D' request first does not count; the chart-timeframe one after it does", () => {
    expect(firstTime(`//@version=6
indicator("t")
d = request.security(syminfo.tickerid, "D", close)
x = request.security(syminfo.tickerid, "", close)
c1 = request.security(syminfo.tickerid, "1", close)
plot(c1, "c1")
plot(x + d, "x")`, "c1")).toBe(WEEK);
  });
  it("unaffected: lower timeframe first, other symbol, no chart-timeframe request", () => {
    expect(firstTime(`//@version=6
indicator("t")
a = request.security_lower_tf(syminfo.tickerid, "1", close)
x = request.security(syminfo.tickerid, "", close)
plot(array.size(a), "n1")
plot(x, "x")`, "n1")).toBe(START);
    expect(firstTime(`//@version=6
indicator("t")
x = request.security("BINANCE:ETHUSDT", "", close)
a = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a), "n1")
plot(x, "x")`, "n1")).toBe(START);
    expect(firstTime(`//@version=4
study("t")
c1 = security(syminfo.tickerid, "1", close)
x = security(syminfo.tickerid, timeframe.period, close)
plot(c1, "c1")
plot(x, "x")`, "c1")).toBe(START);
  });
  it("one request of the data set after the chart-timeframe request shortens the earlier one too (k19a)", () => {
    const src = (t: string) => `//@version=6
indicator("t")
a1 = request.security(syminfo.tickerid, "1", close)
x = request.security(syminfo.tickerid, "", close)
a2 = request.security(syminfo.tickerid, "1", open)
plot(a1, "a1")
plot(a2, "a2")
plot(x, "x")`;
    expect(firstTime(src(""), "a1")).toBe(WEEK);
    expect(firstTime(src(""), "a2")).toBe(WEEK);
  });
  it("indicator(calc_bars_count = 5000), v5 and v6 (k19b/c)", () => {
    // calc_bars_count also starts the script 5000 bars back: the probe's chart and these bars are shorter
    expect(firstTime(`//@version=6
indicator("t", calc_bars_count = 5000)
plot(request.security(syminfo.tickerid, "1", close), "a1")`, "a1")).toBe(WEEK);
    expect(firstTime(`//@version=5
indicator("t", calc_bars_count = 5000)
a = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a), "n1")`, "n1")).toBe(WEEK);
  });
  it("a lower timeframe met before, and another after, the chart-timeframe request", () => {
    // k15b: "5" first keeps its window, "1" after the chart-timeframe request starts on 12-14
    const src = `//@version=6
indicator("t")
a3 = request.security_lower_tf(syminfo.tickerid, "3", close)
x = request.security(syminfo.tickerid, "", close)
a1 = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a3), "n3")
plot(array.size(a1), "n1")
plot(x, "x")`;
    expect(firstTime(src, "n3")).toBe(START);
    expect(firstTime(`//@version=6
indicator("t")
a3 = request.security_lower_tf(syminfo.tickerid, "3", close)
x = request.security(syminfo.tickerid, "", close)
a1 = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a3), "n3")
plot(array.size(a1), "n1")
plot(x, "x")`, "n1")).toBe(WEEK);
  });
});

/**
 * TradingView probes r2review-2026-12 f4 (BINANCE:BTCUSDT 1h, 2,420 bars from 2026-09-16, loaded 2026-12-26 ~03:00 UTC;
 * "1" data from 2026-12-14 00:00 under the week rule, 2026-10-17 16:00 without it):
 * - f4a, a STRATEGY with the chart-timeframe request first, v3 to v6: 12-14 (the rule holds for strategies);
 * - f4b, the chart-timeframe request's result never read, v3 to v6: 10-17 (an unused request is dropped);
 * - f4c, the chart-timeframe request under `if bar_index > 1500` (false on TradingView's first 1,501 bars): written
 *   after the "1" request, 10-17 (v5 with dynamic_requests, v6); written before it, 12-14 (v6). The source order
 *   decides, not the bar the request first runs on.
 */
describe("lower timeframe after a chart-timeframe request: strategies, unused and conditional requests (r2review f4)", () => {
  const sec = (v: number) => (v >= 5 ? "request.security" : "security");
  const tk = (v: number) => (v >= 4 ? "syminfo.tickerid" : "tickerid");
  const per = (v: number) => (v >= 5 ? '""' : v >= 4 ? "timeframe.period" : "period");
  it.each([3, 4, 5, 6])("v%i strategy: a chart-timeframe request first shortens \"1\" (f4a)", (v) => {
    expect(firstTime(`//@version=${v}
strategy("t")
x = ${sec(v)}(${tk(v)}, ${per(v)}, close)
c1 = ${sec(v)}(${tk(v)}, "1", close)
plot(c1, "c1")
plot(x, "x")`, "c1")).toBe(WEEK);
  });
  it.each([3, 4, 5, 6])("v%i: a chart-timeframe request nothing reads does not count (f4b)", (v) => {
    expect(firstTime(`//@version=${v}
${v >= 5 ? "indicator" : "study"}("t")
x = ${sec(v)}(${tk(v)}, ${per(v)}, close)
c1 = ${sec(v)}(${tk(v)}, "1", close)
plot(c1, "c1")`, "c1")).toBe(START);
  });
  it.each([5, 6])("v%i: a conditional chart-timeframe request written after the lower timeframe does not count (f4c)", (v) => {
    expect(firstTime(`//@version=${v}
indicator("t"${v === 5 ? ", dynamic_requests = true" : ""})
c1 = request.security(syminfo.tickerid, "1", close)
float x = na
if bar_index > 100
    x := request.security(syminfo.tickerid, "", close)
plot(c1, "c1")
plot(x, "x")`, "c1")).toBe(START);
  });
  it("v6: a conditional chart-timeframe request written before the lower timeframe counts from the first bar (f4c)", () => {
    expect(firstTime(`//@version=6
indicator("t")
float x = na
if bar_index > 100
    x := request.security(syminfo.tickerid, "", close)
c1 = request.security(syminfo.tickerid, "1", close)
plot(c1, "c1")
plot(x, "x")`, "c1")).toBe(WEEK);
  });
  // TradingView probes r2rev-2026-12/m5 (BINANCE:BTCUSDT 1h, 2,420 bars, loaded 2026-12-29 ~03:00 UTC): a chart-timeframe
  // request that NEVER runs, written before the lower timeframe, still shortens it: "1" from 2026-12-21 00:00 (that
  // week's Monday) under `if close < 0` (v6, request.security_lower_tf) and `n > 100000 ? security(...) : na` (v3).
  it("v6: a chart-timeframe request under a condition that is never true counts (m5 series)", () => {
    expect(firstTime(`//@version=6
indicator("t")
float c = na
if close < 0
    c := request.security(syminfo.tickerid, timeframe.period, close)
a = request.security_lower_tf(syminfo.tickerid, "1", close)
plot(array.size(a), "n")
plot(c, "c")`, "n")).toBe(WEEK);
  });
  it("v3: in the branch of a ternary that is never taken (m5 never)", () => {
    expect(firstTime(`//@version=3
study("t")
c = close < 0 ? security(tickerid, period, close) : na
x = security(tickerid, "1", close)
plot(x, title="x")
plot(c, title="c")`, "x")).toBe(WEEK);
  });
  it("v6: written after the lower timeframe, a never-run request does not count", () => {
    expect(firstTime(`//@version=6
indicator("t")
a = request.security_lower_tf(syminfo.tickerid, "1", close)
float c = na
if close < 0
    c := request.security(syminfo.tickerid, timeframe.period, close)
plot(array.size(a), "n")
plot(c, "c")`, "n")).toBe(START);
  });
});

/**
 * On a session symbol the window is 10,080 BARS of the lower timeframe, floored to their week's Monday, not a week of
 * minutes. TradingView probe r2review-2026-12 f4aapl (NASDAQ:AAPL 1h, regular session, newest bar 2026-12-24 17:30 UTC;
 * v5): after `request.security(syminfo.tickerid, "", close)`, "1" starts 2026-11-16 14:30 and "5" 2026-06-22 13:30,
 * the Mondays of the weeks holding the 10,080th 1-minute and 5-minute bars back (11-17 and 06-22 on the 2026 NYSE
 * calendar); without the chart-timeframe request "1" starts 2025-12-16. v6 the same; f4nse (NSE:RELIANCE 1h, v5 and
 * v6, 375-minute sessions): "1" from 2026-11-16, "5" from 2026-06-08. A week of minutes would start "1" on 12-14 and
 * "5" on 11-16. Synthetic weekday sessions (14:30-21:00 UTC, no holidays) put the 10,080th bars back on 11-19 and 06-26.
 */
describe("lower timeframe after a chart-timeframe request on a session symbol (r2review f4aapl)", () => {
  const DAY = 24 * H;
  const sess = (step: number) => {
    const out = [];
    for (let d = Date.UTC(2026, 5, 1); d <= Date.UTC(2026, 11, 24); d += DAY) {
      const wd = new Date(d).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      for (let t = d + 14.5 * H, i = 0; t < d + 21 * H; t += step, i++) out.push({ time: t, open: 100, high: 101, low: 99, close: 100.5 + i * 1e-3, volume: 1 });
    }
    return out;
  };
  const chart = sess(H), s1 = sess(MIN), s5 = sess(5 * MIN);
  function first(src: string, title: string): string {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "1430-2100" } as any);
    s.provideData("NASDAQ:AAPL", "1", s1);
    s.provideData("NASDAQ:AAPL", "5", s5);
    const c: any = s.compile(src);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(chart);
    const data = r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
    const i = data.findIndex((v: number) => Number.isFinite(v) && v !== 0);
    return i < 0 ? "none" : new Date(chart[i].time).toISOString().slice(0, 16);
  }
  it.each([5, 6])("v%i: \"1\" and \"5\" count 10,080 of their own bars back", (v) => {
    const src = `//@version=${v}
indicator("t")
x = request.security(syminfo.tickerid, "", close)
c1 = request.security(syminfo.tickerid, "1", close)
c5 = request.security(syminfo.tickerid, "5", close)
plot(c1, "c1")
plot(c5, "c5")
plot(x, "x")`;
    expect(first(src, "c1")).toBe("2026-11-16T14:30");
    expect(first(src, "c5")).toBe("2026-06-22T14:30");
  });
  it("v6: without the chart-timeframe request both keep the 100,000-intrabar window", () => {
    const src = `//@version=6
indicator("t")
c1 = request.security(syminfo.tickerid, "1", close)
c5 = request.security(syminfo.tickerid, "5", close)
plot(c1, "c1")
plot(c5, "c5")`;
    expect(first(src, "c1")).toBe("2026-06-01T14:30");
    expect(first(src, "c5")).toBe("2026-06-01T14:30");
  });
});

/**
 * The week the window is floored to is the TRADING week. TradingView probe r2rev-2026-12/wk (FX:EURUSD 1h, session
 * 1700-1700 America/New_York, loaded 2026-12-29 ~03:00 UTC; v5 and v6 alike): after `request.security(syminfo.tickerid,
 * "", close)`, request.security_lower_tf "1" starts 2026-12-13 22:07 UTC and "5" 2026-11-08 22:20, the Sunday-evening
 * opens (17:00 New York) of their weeks; on the UTC week they would start on Monday 00:00 and drop Sunday's two hours.
 * Synthetic forex weeks (Sunday 22:00 to Friday 22:00 UTC) ending 2026-12-25 22:00: the 10,080th minute back is
 * Wednesday 12-16 22:00, in the trading week that opens Sunday 12-13 22:00.
 */
describe("lower timeframe week floor on a forex symbol (r2rev wk)", () => {
  const fx = (step: number) => {
    const out = [];
    for (let t = Date.UTC(2026, 10, 1, 22); t < Date.UTC(2026, 11, 25, 22); t += step) {
      const d = new Date(t), wd = d.getUTCDay(), h = d.getUTCHours();
      if (wd === 6 || (wd === 0 && h < 22) || (wd === 5 && h >= 22)) continue;
      out.push({ time: t, open: 1.1, high: 1.2, low: 1.0, close: 1.1 + (t % 7) * 1e-5, volume: 1 });
    }
    return out;
  };
  const chart = fx(H), f1 = fx(MIN);
  it.each([5, 6])("v%i: \"1\" starts at the Sunday 17:00 New York open of its week", (v) => {
    const s = new Session();
    s.setChart({ symbol: "FX:EURUSD", timeframe: "60", mintick: 0.00001, timezone: "America/New_York", session: "1700-1700", type: "forex" } as any);
    s.provideData("FX:EURUSD", "1", f1);
    const c: any = s.compile(`//@version=${v}
indicator("t")
x = request.security(syminfo.tickerid, "", close)
a = request.security_lower_tf(syminfo.tickerid, "1", time)
plot(array.size(a) > 0 ? array.get(a, 0) : na, "t0")
plot(x, "x")`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(chart);
    const t0 = r.series.find((p: any) => p.title === "t0").data.map((d: any) => d?.value ?? NaN).find((x: number) => Number.isFinite(x));
    expect(new Date(t0).toISOString().slice(0, 16)).toBe("2026-12-13T22:00");
  });
});
