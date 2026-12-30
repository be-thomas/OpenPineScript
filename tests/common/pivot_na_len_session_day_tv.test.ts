/**
 * vprobe-open-2026-12: C5 (an na pivot length counts as 0) and 471db15790 (`time("D", session)` on an
 * intraday chart). Synthetic scripts and bars; the expected values come from the TradingView captures in
 * dev-docs/tv-parity/_probes/vprobe-open-2026-12/ (b1-out/26_c5_piv_v6/pine_logs.txt for C5,
 * the or_v1..v6 probes for time()).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const col = (r: any, title: string): number[] => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const na = (a: number[]) => a.map((x) => (Number.isNaN(x) ? "na" : x));

describe("C5: pivothigh/pivotlow with an na length (b1-out/26_c5_piv_*)", () => {
  // The first 12 bars of the v6 capture (BINANCE:BTCUSDT 1h, 2025-01-01); the length is na on bars 0-4.
  const high = [94509.42, 94408.72, 94105.12, 94098.91, 93838.04, 93937.19, 93792.02, 93800, 93756.02, 93486.29, 93536.75, 93705.08];
  const low = [93489.03, 93578.77, 93594.56, 93728.22, 93500, 93547.4, 93568.38, 93664.08, 93304, 92888, 93284, 93200];
  const bars = high.map((h, i) => ({ time: 1_735_689_600_000 + i * 3600e3, open: low[i], high: h, low: low[i], close: low[i], volume: 1 }));

  it.each([1, 2, 3, 4, 5, 6])("v%i: na counts as 0, on one side or both", (v) => {
    const head = v >= 5 ? 'indicator("t")' : 'study("t")';
    const fn = v >= 5 ? "ta." : "";
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    expect(s.compile(`//@version=${v}
${head}
len = ${v < 4 ? "n" : "bar_index"} < 5 ? na : 2
plot(${fn}pivothigh(len, len), "ph")
plot(${fn}pivotlow(len, len), "pl")
plot(${fn}pivothigh(len, 2), "ph_n2")
plot(${fn}pivotlow(2, len), "pl_2n")
plot(${fn}pivothigh(close, len, len), "phc")
`).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    // Both na: the bar's own high / low / close (capture bars 0-4).
    expect(col(r, "ph").slice(0, 5)).toEqual(high.slice(0, 5));
    expect(col(r, "pl").slice(0, 5)).toEqual(low.slice(0, 5));
    expect(col(r, "phc").slice(0, 5)).toEqual(low.slice(0, 5));
    // The buffer keeps filling: capture bar 6 pl = 93,500 (bar 4's low) and bar 11 pl = 92,888 (bar 9's low).
    expect(na(col(r, "pl").slice(5))).toEqual(["na", 93500, "na", "na", "na", "na", 92888]);
    expect(na(col(r, "ph").slice(5))).toEqual(Array(7).fill("na"));
    // One na: pivothigh(na, 2) has 0 bars on the left and 2 on the right.
    const phn2 = col(r, "ph_n2");
    for (let i = 2; i < 5; i++) expect(phn2[i]).toBe(high[i - 2] > high[i - 1] && high[i - 2] > high[i] ? high[i - 2] : NaN);
    // pivotlow(2, na): 2 on the left, 0 on the right; the left tie is allowed.
    const pl2n = col(r, "pl_2n");
    for (let i = 2; i < 5; i++) expect(pl2n[i]).toBe(low[i] <= low[i - 1] && low[i] <= low[i - 2] ? low[i] : NaN);
  });
});

describe("471db15790: time(\"D\", session) on an intraday chart is that day's session open", () => {
  // or_v1..v6 on BINANCE:BTCUSDT 1h: the 10:00 bar is the only one in 0930-1100 and `time('D', sess)` is 09:30.
  const T0 = Date.UTC(2026, 0, 1);   // a Thursday, UTC midnight
  const bars = Array.from({ length: 120 }, (_, i) => ({ time: T0 + i * 3600e3, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  it.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    expect(s.compile(`//@version=${v}
${v >= 5 ? 'indicator("t")' : 'study("t")'}
plot(time("D", "0930-1100"), "bt")
plot(time("D"), "d")
plot(time("60", "0930-1100"), "fr")
plot(${v >= 5 ? "request.security(syminfo.tickerid" : v === 4 ? "security(syminfo.tickerid" : "security(tickerid"}, "30", ${v >= 5 ? "ta." : ""}valuewhen(time("D", "0930-1100") != time("D", "0930-1100")[1], high, 0)), "or")
`).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const bt = col(r, "bt");
    bars.forEach((b, i) => {
      const day = T0 + Math.floor(i / 24) * 86400e3;
      const dow = new Date(day).getUTCDay();
      const inSession = i % 24 === 10 && (v >= 5 || (dow >= 1 && dow <= 5));
      expect(bt[i], `bar ${i}`).toBe(inSession ? day + 9.5 * 3600e3 : NaN);
      expect(col(r, "d")[i], `d ${i}`).toBe(day);
      // The `or` series stays na: `time('D', sess)` is 09:30 on the 09:30, 10:00 and 10:30 bars of the 30m context.
      expect(col(r, "or")[i], `or ${i}`).toBeNaN();
    });
    // time("60", sess) is also the session-anchored 09:30 on the 10:00 bar.
    expect(col(r, "fr")[10]).toBe(T0 + 9.5 * 3600e3);
  });
});
