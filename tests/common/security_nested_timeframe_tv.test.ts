/**
 * A request whose timeframe is built from `timeframe.*` ("3 x the chart") is met again when the script runs in
 * another request's context, where that timeframe reads differently. TradingView evaluates only what the
 * requested expression depends on (probe _probes/fx1-2026-12/e5, BINANCE:BTCUSDT 1h):
 *  - e5n-v6 / e5n-v4: requests for 3x and 15x the chart; in the 180 context 15x is "2700", which TradingView
 *    refuses when asked directly (e5 v1-v6 probes: "1800", "2700", "2880", "3840", "1441" all raise RE10061).
 *    No error: the second request is no dependency of the first's expression. v4's values equal TradingView's
 *    on all 1321 compared bars.
 *  - e5nb-v6: the 15x request IS read by the 3x request's expression: RE10061 for '2700'.
 * Synthetic scripts only.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { setSecuritySlicing } from "../../runtime/v1/context";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 400 }, (_, i) => {
  const c = 100 + 10 * Math.sin(i / 7) + (i % 5);
  return { time: T0 + i * H, open: c - 1, high: c + 2, low: c - 2, close: c, volume: 1000 + i };
});

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  return s.runHistory(bars);
}
const col = (r: any, title: string): number[] => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);

const V6 = (tf1: string, tf3: string) => `//@version=6
indicator("t")
src = input.source(close, "src")
f_tf(int m) =>
    int secs = timeframe.in_seconds() * m
    secs % 86400 == 0 ? str.tostring(secs / 86400) + "D" : str.tostring(secs / 60)
f_state() =>
    float r = src - nz(src[1], src)
    ta.sma(r, 5) > 0 ? 1 : 0
string tf1 = ${tf1}
string tf3 = ${tf3}
int a = request.security(syminfo.tickerid, tf1, f_state())
int b = request.security(syminfo.tickerid, tf3, f_state())
plot(a, "a")
plot(b, "b")
`;
const V4 = (tf1: string, tf3: string) => `//@version=4
study("t")
src = input(close, "src", type=input.source)
f_tf(m) => tostring(timeframe.multiplier * m)
f_state() =>
    r = src - nz(src[1], src)
    sma(r, 5) > 0 ? 1 : 0
tf1 = ${tf1}
tf3 = ${tf3}
a = security(syminfo.tickerid, tf1, f_state())
b = security(syminfo.tickerid, tf3, f_state())
plot(a, "a")
plot(b, "b")
`;

describe("a request that is no dependency of another's expression is not evaluated in its context", () => {
  it.each([["v6", V6], ["v4", V4]] as const)("%s: 3x and 15x the chart, no error, the same values as literal timeframes", (_v, make) => {
    const r: any = run(make("f_tf(3)", "f_tf(15)"));
    expect(r.errors).toEqual([]);
    const lit: any = run(make('"180"', '"900"'));
    expect(lit.errors).toEqual([]);
    expect(col(r, "a")).toEqual(col(lit, "a"));
    expect(col(r, "b")).toEqual(col(lit, "b"));
    expect(col(r, "a").filter((x) => !Number.isNaN(x)).length).toBeGreaterThan(300);
  });

  it("v6: a request the expression reads raises RE10061 for the timeframe it reads there", () => {
    const r: any = run(`//@version=6
indicator("t")
src = input.source(close, "src")
f_tf(int m) =>
    int secs = timeframe.in_seconds() * m
    str.tostring(secs / 60)
string tf3 = f_tf(15)
float hc = request.security(syminfo.tickerid, tf3, src)
f_state() =>
    hc > src ? 1 : 0
int a = request.security(syminfo.tickerid, f_tf(3), f_state())
plot(a, "a")
plot(hc, "hc")
`);
    expect(JSON.stringify(r.errors)).toContain("Invalid value of the 'timeframe' argument ('2700') in the 'security' function.");
  });
});

// Probe _probes/fx12r-2026-12/A (BINANCE:BTCUSDT 1h): the same holds when the run is the whole script. t10 (a counter;
// v5, v6) and t11 (the expression reads an array, which has no slice; v4, v5, v6) load with no error on TradingView,
// where the unrelated request's timeframe reads "4H" in the 240 context. v4 refuses t10 at compile time (a mutable
// variable as a security argument). The decision may not depend on slicing: on and off give the same run.
const T10 = (v: number, tf3: string) => `//@version=${v}
indicator("t10")
var int cnt = 0
cnt += 1
string tf3 = ${tf3}
float b = request.security(syminfo.tickerid, tf3, close)
int a = request.security(syminfo.tickerid, "240", cnt)
plot(a, "a")
plot(b, "b")
`;
const T11 = (v: number, tf3: string) => v === 4 ? `//@version=4
study("t11")
var arr = array.new_float()
array.push(arr, close)
string tf3 = ${tf3}
float b = security(syminfo.tickerid, tf3, close)
float a = security(syminfo.tickerid, "240", array.size(arr))
plot(a, "a")
plot(b, "b")
` : `//@version=${v}
indicator("t11")
var arr = array.new_float()
array.push(arr, close)
string tf3 = ${tf3}
float b = request.security(syminfo.tickerid, tf3, close)
float a = request.security(syminfo.tickerid, "240", array.size(arr))
plot(a, "a")
plot(b, "b")
`;
const CTX_TF = 'timeframe.period == "60" ? "120" : "4H"';

describe.each([true, false])("whole-script runs mark statements too (slicing %s)", (slicing) => {
  const cases: [string, string, string][] = [
    ["t10 v5", T10(5, CTX_TF), T10(5, '"120"')], ["t10 v6", T10(6, CTX_TF), T10(6, '"120"')],
    ["t11 v4", T11(4, CTX_TF), T11(4, '"120"')], ["t11 v5", T11(5, CTX_TF), T11(5, '"120"')], ["t11 v6", T11(6, CTX_TF), T11(6, '"120"')],
  ];
  it.each(cases)("%s: no RE10061, the values of a literal timeframe", (_name, src, literal) => {
    setSecuritySlicing(slicing);
    try {
      const r: any = run(src);
      expect(r.errors).toEqual([]);
      const lit: any = run(literal);
      expect(lit.errors).toEqual([]);
      expect(col(r, "a")).toEqual(col(lit, "a"));
      expect(col(r, "b")).toEqual(col(lit, "b"));
      // 400 1h bars: the 240 request counts its own bars (100 of them), as TradingView's does.
      expect(col(r, "a").at(-1)).toBe(100);
    } finally { setSecuritySlicing(true); }
  });

  it("a request the expression reads still raises RE10061", () => {
    setSecuritySlicing(slicing);
    try {
      const r: any = run(`//@version=6
indicator("t")
var arr = array.new_float()
array.push(arr, close)
string tf3 = ${CTX_TF}
float b = request.security(syminfo.tickerid, tf3, close)
float a = request.security(syminfo.tickerid, "240", array.size(arr) + b)
plot(a, "a")
`);
      expect(JSON.stringify(r.errors)).toContain("Invalid value of the 'timeframe' argument ('4H') in the 'security' function.");
    } finally { setSecuritySlicing(true); }
  });
});
