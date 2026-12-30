/**
 * A user function called inside security() / request.security runs in the requested context, so the globals
 * it reads are the requested timeframe's, as when the expression is written out. TradingView, v1-v6,
 * vprobe-open-2026-12 e5_fn_v1..v6 (b1-out): `security(tickerid, "D", f())` equals
 * `security(tickerid, "D", g > 0 ? 1 : -1)` on every bar, likewise `f2() => h`, the nested `f4() => f()` and
 * `f3(x) => x + g`. Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 5);   // a Monday, UTC midnight
const bars = Array.from({ length: 96 }, (_, i) => ({
  time: T0 + i * H, open: 100 + ((i * 7) % 11), high: 130, low: 80, close: 100 + ((i * i) % 13), volume: 1,
}));
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const na = (a: number[]) => a.map((x) => (Number.isNaN(x) ? "na" : x));

describe.each([1, 2, 3, 4, 5, 6])("function in security(), v%i", (v) => {
  it("reads the requested context's globals", () => {
    const sma = v >= 5 ? "ta.sma" : "sma";
    const sec = v >= 5 ? "request.security" : "security";
    const tid = v >= 5 ? "syminfo.tickerid" : v === 4 ? "syminfo.tickerid" : "tickerid";
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}
${v >= 5 ? 'indicator("t")' : 'study("t")'}
g = close - open
h = ${sma}(close, 3)
f() => g > 0 ? 1 : -1
f2() => h
f3(x) => x + g
f4() => f()
plot(${sec}(${tid}, "D", f()), "a_fn")
plot(${sec}(${tid}, "D", g > 0 ? 1 : -1), "b_direct")
plot(${sec}(${tid}, "D", f2()), "c_fn_sma")
plot(${sec}(${tid}, "D", h), "d_direct_sma")
plot(${sec}(${tid}, "D", f3(1)), "e_fn_arg")
plot(${sec}(${tid}, "D", g), "e_direct_g")
plot(${sec}(${tid}, "D", f4()), "k_fn_nested")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(na(col(r, "a_fn"))).toEqual(na(col(r, "b_direct")));
    expect(na(col(r, "k_fn_nested"))).toEqual(na(col(r, "b_direct")));
    expect(na(col(r, "c_fn_sma"))).toEqual(na(col(r, "d_direct_sma")));
    expect(na(col(r, "e_fn_arg"))).toEqual(na(col(r, "e_direct_g")).map((x) => (x === "na" ? x : 1 + (x as number))));
    // The daily series is not the chart's: on bar 30 the direct value is day 2's (index 24..47).
    expect(new Set(col(r, "b_direct").filter((x: number) => !Number.isNaN(x))).size).toBeGreaterThan(0);
  });
});
