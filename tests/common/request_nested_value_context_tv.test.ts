/**
 * A request whose expression reads the value of another request is evaluated in the requested context, the inner
 * request included (TradingView probe r3m-2026-12/J, BINANCE:BTCUSDT 1h with "5" requests, 2,420 bars, v1-v6):
 *
 *     x = request.security(tid, "5", ta.rsi(close, 14))
 *     y = request.security(tid, "5", ta.sma(x, 9))                  // == z on every bar
 *     z = request.security(tid, "5", ta.sma(ta.rsi(close, 14), 9))
 *     a = request.security_lower_tf(tid, "5", x)                    // a[0] == b[0], a.last == b.last == x
 *     b = request.security_lower_tf(tid, "5", ta.rsi(close, 14))
 *
 * The engine averaged the chart's x (y == x) and filled every intrabar of `a` with the chart's x.
 *
 * A security_lower_tf expression reading `var` state runs the script in the lower timeframe too (probe
 * r3m-2026-12/O, v5 and v6): with `var acc = 0.0; acc += 1`, getAcc() requested on "5" counts 5-minute bars (the
 * 12 intrabars of an hour are k*12-11 .. k*12, the last equal to request.security's value), and a `var first`
 * set from the first close is the first 5-minute close. The engine gave the chart's acc for every intrabar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const N = 120, M = 12;
const ltf: any[] = [];
let p = 100;
for (let i = 0; i < N * M; i++) {
  const o = p;
  p += Math.sin(i * 0.37) * 0.8 + Math.cos(i * 0.11) * 0.5;
  ltf.push({ time: Date.UTC(2026, 0, 1) + i * 300_000, open: o, high: Math.max(o, p) + 0.2, low: Math.min(o, p) - 0.2, close: p, volume: 1 });
}
const bars = Array.from({ length: N }, (_, k) => {
  const g = ltf.slice(k * M, k * M + M);
  return { time: g[0].time, open: g[0].open, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)), close: g[M - 1].close, volume: M };
});

function run(v: number) {
  const ta = v >= 4 ? (v >= 5 ? "ta." : "") : "";
  const sec = v >= 5 ? "request.security" : "security";
  const tid = v >= 4 ? "syminfo.tickerid" : "tickerid";
  const lines = [v === 1 ? "" : `//@version=${v}`, v >= 5 ? `indicator("t")` : `study("t")`,
    `x = ${sec}(${tid}, "5", ${ta}rsi(close, 14))`,
    `y = ${sec}(${tid}, "5", ${ta}sma(x, 9))`,
    `z = ${sec}(${tid}, "5", ${ta}sma(${ta}rsi(close, 14), 9))`,
    `plot(x, "x")`, `plot(y, "y")`, `plot(z, "z")`];
  if (v >= 5) lines.push(
    `a = request.security_lower_tf(${tid}, "5", x)`,
    `b = request.security_lower_tf(${tid}, "5", ta.rsi(close, 14))`,
    `plot(array.size(a) > 0 ? array.get(a, 0) : na, "a0")`,
    `plot(array.size(a) > 0 ? array.last(a) : na, "alast")`,
    `plot(array.size(b) > 0 ? array.get(b, 0) : na, "b0")`,
    `plot(array.size(b) > 0 ? array.last(b) : na, "blast")`);
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
  s.provideData("BINANCE:BTCUSDT", "5", ltf);
  const c = s.compile(lines.filter(Boolean).join("\n") + "\n");
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return (t: string) => r.series.find((q: any) => q.title === t).data.map((d: any) => d?.value ?? null);
}

const finite = (xs: any[]) => xs.filter((x) => typeof x === "number" && Number.isFinite(x)).length;

describe.each([1, 2, 3, 4, 5, 6])("a request reading another request's value, v%i", (v) => {
  it("security(…, sma(x, 9)) of x = security(…, rsi) is the sma of the requested rsi", () => {
    const get = run(v);
    expect(finite(get("y"))).toBeGreaterThan(100);
    expect(get("y")).toEqual(get("z"));
    expect(get("y")).not.toEqual(get("x"));
  });
  if (v >= 5) it("security_lower_tf of x gives each intrabar's x", () => {
    const get = run(v);
    expect(finite(get("a0"))).toBeGreaterThan(100);
    expect(get("a0")).toEqual(get("b0"));
    expect(get("alast")).toEqual(get("blast"));
    expect(get("alast")).toEqual(get("x"));
  });
});

describe.each([5, 6])("security_lower_tf of a function reading var state, v%i", (v) => {
  it("runs the script on the intrabars", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
    s.provideData("BINANCE:BTCUSDT", "5", ltf);
    const c = s.compile(`//@version=${v}
indicator("t")
var float acc = 0.0
acc += 1
var float first = na
if na(first)
    first := close
getAcc() => acc
getFirst() => first
a = request.security_lower_tf(syminfo.tickerid, "5", getAcc())
b = request.security_lower_tf(syminfo.tickerid, "5", getFirst())
c = request.security(syminfo.tickerid, "5", getAcc())
plot(array.size(a) > 0 ? array.get(a, 0) : na, "a0")
plot(array.size(a) > 0 ? array.last(a) : na, "alast")
plot(array.size(b) > 0 ? array.get(b, 0) : na, "b0")
plot(c, "c")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const get = (t: string) => r.series.find((q: any) => q.title === t).data.map((d: any) => d?.value ?? null);
    expect(get("alast")).toEqual(bars.map((_, k) => (k + 1) * M));
    expect(get("a0")).toEqual(bars.map((_, k) => k * M + 1));
    expect(get("c")).toEqual(get("alast"));
    expect(new Set(get("b0"))).toEqual(new Set([ltf[0].close]));
  });
});
