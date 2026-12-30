/**
 * A script-scope tuple read inside request.security / security is the REQUESTED context's value, as when its
 * expression is written out. `[m, s, h] = ta.macd(close, 12, 26, 9)` then `request.security(t, "D", m)` is the
 * daily MACD on TradingView; the engine read the chart's hourly `m` (a tuple is never inlined, and it was not
 * counted as context state either). TradingView, BINANCE:BTCUSDT 1h, _probes/r4e3-2026-12/p5 (out5; v1 and the v3 `macd` script e3p5m-v3 too):
 * e3p5-v4..v6 built-in tuples (`macd`) and e3p5-v2..v6 a user function's tuple equal the written-out
 * expression on every bar. Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 5);   // a Monday, UTC midnight
const bars = Array.from({ length: 24 * 40 }, (_, i) => ({
  time: T0 + i * H, open: 100, high: 130, low: 80, close: 100 + ((i * i) % 13) + i * 0.05, volume: 1,
}));
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const na = (a: number[]) => a.map((x) => (Number.isNaN(x) ? "na" : x));

const run = (src: string) => {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
};

describe.each([1, 2, 3, 4, 5, 6])("tuple read in security(), v%i", (v) => {
  const p = v >= 5 ? "ta." : "";
  const sec = v >= 5 ? "request.security" : "security";
  const tid = v >= 4 ? "syminfo.tickerid" : "tickerid";
  const decl = v >= 5 ? 'indicator("t")' : 'study("t")';

  it("a user function's tuple is computed on the requested timeframe", () => {
    const r = run(`${v === 1 ? "" : `//@version=${v}`}
${decl}
f() => [${p}ema(close, 3), close]
[e1, e2] = f()
plot(${sec}(${tid}, "D", e1), "tuple")
plot(${sec}(${tid}, "D", ${p}ema(close, 3)), "direct")
plot(${sec}(${tid}, "D", e2 - e1), "tuple_expr")
plot(${sec}(${tid}, "D", close - ${p}ema(close, 3)), "direct_expr")
plot(e1, "chart")
`);
    expect(na(col(r, "tuple"))).toEqual(na(col(r, "direct")));
    expect(na(col(r, "tuple_expr"))).toEqual(na(col(r, "direct_expr")));
    // The daily value is not the chart's hourly one.
    expect(na(col(r, "tuple"))).not.toEqual(na(col(r, "chart")));
  });

  it.skipIf(v < 4)("a built-in's tuple (macd) is computed on the requested timeframe", () => {
    const r = run(`//@version=${v}
${decl}
[m1, s1, h1] = ${p}macd(close, 3, 6, 2)
plot(${sec}(${tid}, "D", m1), "tuple")
plot(${sec}(${tid}, "D", ${p}ema(close, 3) - ${p}ema(close, 6)), "direct")
plot(${sec}(${tid}, "240", h1[1]), "tuple_hist")
plot(${sec}(${tid}, "240", (${p}ema(close, 3) - ${p}ema(close, 6)) - ${p}ema(${p}ema(close, 3) - ${p}ema(close, 6), 2)), "direct_hist_now")
`);
    expect(na(col(r, "tuple"))).toEqual(na(col(r, "direct")));
    // h1[1] on 240 is the previous 4h bar's histogram: the 240 series one 4h bar back, read on the same chart bar.
    const now = na(col(r, "direct_hist_now"));
    const prev = na(col(r, "tuple_hist"));
    const shifted: any[] = [];
    for (let i = 0; i < now.length; i++) shifted.push(i >= 4 ? now[i - 4] : prev[i]);
    expect(prev.slice(48)).toEqual(shifted.slice(48));
  });
});

/**
 * The same for a global built by an array call (`array.from`, `array.min`), which is never inlined: the
 * requested context's array. TradingView, _probes/r4e3-2026-12/p6 (run in out5): e3p6-v5/v6 `array.min(array.from(a1,
 * a2))` read in request.security equals `math.min(...)` written out (after both inputs exist; array.min skips na);
 * e3p6-v4 the same with `array.push` into a script-scope array.
 */
describe.each([4, 5, 6])("array global read in security(), v%i", (v) => {
  it("is computed on the requested timeframe", () => {
    const r = run(v >= 5 ? `//@version=${v}
indicator("t")
a1 = ta.ema(close, 3)
a2 = ta.sma(close, 5)
arr = array.from(a1, a2)
mn = array.min(arr)
plot(request.security(syminfo.tickerid, "D", mn), "arr")
plot(request.security(syminfo.tickerid, "D", math.min(ta.ema(close, 3), ta.sma(close, 5))), "direct")
plot(mn, "chart")
` : `//@version=4
study("t")
a1 = ema(close, 3)
a2 = sma(close, 5)
arr = array.new_float(0)
array.push(arr, a1)
array.push(arr, a2)
mn = array.min(arr)
plot(security(syminfo.tickerid, "D", mn), "arr")
plot(security(syminfo.tickerid, "D", min(ema(close, 3), sma(close, 5))), "direct")
plot(mn, "chart")
`);
    // From day 5 on both averages exist on the daily series.
    expect(na(col(r, "arr")).slice(24 * 6)).toEqual(na(col(r, "direct")).slice(24 * 6));
    expect(na(col(r, "arr")).slice(24 * 6)).not.toEqual(na(col(r, "chart")).slice(24 * 6));
  });
});
