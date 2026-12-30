/**
 * session.islastbar / session.islastbar_regular on an intraday chart of a symbol that trades around the clock
 * (TradingView probe r3m-2026-12/G, BINANCE:BTCUSDT, v5 and v6 identical): true on the bar whose close reaches the
 * next 00:00 UTC (23:00 on 1h), on every day of the 1,372 captured bars, the live bar's day included; isfirstbar
 * on the 00:00 bar. The engine answered false on every intraday bar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

// 50 consecutive 1h bars from 2026-12-24T14:00Z, the probe's last 50 rows (the live bar last); the flags read only
// the bar times.
const T0 = 1798120800;
const TV_1H = {
  lb: "00000000010000000000000000000000010000000000000000",
  fb: "00000000001000000000000000000000001000000000000000",
};

function run(v: number, tf: string, stepS: number, n: number, t0: number, lead: number, symbol = "BINANCE:BTCUSDT") {
  const s = new Session();
  s.setChart({ symbol, timeframe: tf, type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${v}\nindicator("t")\nplot(session.islastbar ? 1 : 0, "lb")\n`
    + `plot(session.islastbar_regular ? 1 : 0, "lbr")\nplot(session.isfirstbar ? 1 : 0, "fb")\n`);
  expect(c.errors).toEqual([]);
  const bars = Array.from({ length: n + lead }, (_, i) => ({ time: (t0 + (i - lead) * stepS) * 1000, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  // The last `n - lead` bars: the first ones only lead in (bar 0 opens a session whatever its time).
  const col = (t: string) => r.series.find((p: any) => p.title === t).data.slice(lead).map((d: any) => String(d?.value ?? "x")).join("");
  return { lb: col("lb"), lbr: col("lbr"), fb: col("fb") };
}

describe.each([5, 6])("session.islastbar on a 24x7 symbol, v%i", (v) => {
  it("1h: the 23:00 bar closes the day", () => {
    const got = run(v, "60", 3600, 50, T0, 24);
    expect(got.lb).toBe(TV_1H.lb);
    expect(got.lbr).toBe(TV_1H.lb);
    expect(got.fb).toBe(TV_1H.fb);
  });
});

// Probe r3m-2026-12/G on NASDAQ:AAPL 1h ("0930-1600" America/New_York, v5 and v6): the bar whose close reaches the
// session's end, 15:30 New York, is the last; the bars of 2026-03-17 (from 14:30 UTC) and 2026-03-18, and the next
// day's first.
const AAPL_1H = [1773757800, 1773761400, 1773765000, 1773768600, 1773772200, 1773775800, 1773840600, 1773844200,
  1773847800, 1773851400, 1773855000, 1773858600, 1773862200, 1773927000];
const TV_AAPL_LB = "00000100000010";

describe.each([5, 6])("session.islastbar on a symbol with a session, v%i", (v) => {
  it("1h: the bar closing with the session", () => {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "60", type: "stock", session: "0930-1600", timezone: "America/New_York" } as any);
    const c = s.compile(`//@version=${v}\nindicator("t")\nplot(session.islastbar ? 1 : 0, "lb")\nplot(session.islastbar_regular ? 1 : 0, "lbr")\n`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(AAPL_1H.map((t) => ({ time: t * 1000, open: 1, high: 2, low: 0, close: 1, volume: 1 })));
    expect(r.errors ?? []).toEqual([]);
    const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => String(d.value)).join("");
    expect(col("lb")).toBe(TV_AAPL_LB);
    expect(col("lbr")).toBe(TV_AAPL_LB);
  });
});
