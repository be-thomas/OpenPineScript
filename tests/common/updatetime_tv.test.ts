/**
 * `updatetime`: undocumented, and TradingView compiles it at every version.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e1 a-upd, v1-v6): on every
 * closed bar `updatetime` equals `time` (first bar 2026-10-30T11:00Z: 1793358000000; the bar before the live
 * one: 1798290000000); it is never na, directly or through `security(tickerid, "D", updatetime)`. On the live
 * bar it is the time of its last update (1798295040126.523 for the bar opening at 1798293600000, v1).
 * The engine refused it: "Undeclared identifier 'updatetime'".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const T0 = 1793358000000;
const bars = Array.from({ length: 60 }, (_, i) => ({
  time: T0 + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  return s.runHistory(bars);
}

const data = (r: any, title: string) => r.series.find((p: any) => p.title === title).data;

describe("updatetime on historical bars", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i: equals time, never na, also through security", (v) => {
    const decl = v <= 4 ? "study" : "indicator";
    const sec = v <= 3 ? `security(tickerid, "D", updatetime)` : v === 4 ? `security(syminfo.tickerid, "D", updatetime)` : `request.security(syminfo.tickerid, "D", updatetime)`;
    const r = run(`//@version=${v}
${decl}("r3a e1 updatetime v${v}")
u = ${sec}
plot(na(updatetime) ? 1 : 0, title="direct_na")
plot(updatetime, title="direct")
plot(na(u) ? 1 : 0, title="sec_na")
`);
    expect(r.errors).toEqual([]);
    const direct = data(r, "direct");
    expect(direct[0].value).toBe(T0);
    direct.forEach((p: any, i: number) => expect(p.value).toBe(bars[i].time));
    expect(data(r, "direct_na").every((p: any) => p.value === 0)).toBe(true);
    // v3/v4 request with lookahead off: the first day has no closed daily bar yet (na for any expression here,
    // TradingView has the history before it); from the next day on it is a value.
    expect(data(r, "sec_na").slice(24).every((p: any) => p.value === 0)).toBe(true);
  });
});
