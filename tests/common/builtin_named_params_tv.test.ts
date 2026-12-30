/**
 * A function parameter named like a built-in (v4 to v6; TradingView, BINANCE:BTCUSDT 1h, probes vprobe-final1-2026-12 pr, pk, pt):
 * a bare read of the name inside the body is the BUILT-IN when that call's argument is const (a literal, a const expression, a
 * const global, a `var` never reassigned) and the PARAMETER when it is an input or a series; decided per call. A history read
 * (`close[1]`) always reads the parameter. v5 typed parameters always read the parameter; v6 typed follow the untyped rule.
 * The read-through needs every argument of the call const: clamp(seriesValue, 0.35, 2.75) reads its `low`/`high` parameters
 * (TradingView capture of a v6 script, 2026-12-22; untyped multi-argument calls are inferred from it, not yet probed).
 * v1 to v3: the parameter always wins. Bar 13:00 of the last day: hour 13, close 47083.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = [
  { time: T0, open: 46000, high: 46100, low: 45900, close: 46050, volume: 10 },
  { time: T0 + 3600000, open: 46050, high: 46800, low: 46000, close: 46700, volume: 11 },
  { time: T0 + 2 * 3600000, open: 46700, high: 46900, low: 46400, close: 46511.37, volume: 12 },
  { time: T0 + 3 * 3600000, open: 46511.37, high: 47442.16, low: 46500, close: 47083, volume: 13 },
];

function run(version: number, body: string): Record<string, number> {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${version}\n${version >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  return Object.fromEntries(r.series.map(x => [x.title, (x.data.at(-1) as any).value]));
}

describe.each([4, 5, 6])("v%i parameter named like a built-in", (version) => {
  it("hour: a const argument reads the built-in, an input or series argument the parameter", () => {
    const r = run(version, `
f(hour) => hour
c7 = 7
var vv = 7
plot(f(7), "lit")
plot(f(3 + 4), "expr")
plot(f(c7), "constglobal")
plot(f(vv), "var")
plot(f(input(7)), "input")
plot(f(bar_index * 0 + 7), "series")
plot(f(close), "close")`);
    expect(r).toEqual({ lit: 13, expr: 13, constglobal: 13, var: 13, input: 7, series: 7, close: 47083 });
  });

  it("the decision is per call of the same function", () => {
    const r = run(version, `
f(hour) => hour + 0.5
plot(f(7), "a")
plot(f(bar_index * 0 + 7), "b")`);
    expect(r).toEqual({ a: 13.5, b: 7.5 });
  });

  it("close, bar_index and the other series names read through for a const argument", () => {
    // The bodies differ on purpose: v5 and v6 merge functions with identical bodies (function_merge_tv.test.ts).
    const r = run(version, `
fc(close) => close
fb(bar_index) => bar_index * 1
fh(hl2) => hl2 + 0
fv(volume) => volume - 0
plot(fc(7), "close")
plot(fb(7), "bi")
plot(fh(7), "hl2")
plot(fv(7), "vol")
plot(bar_index, "ref")`);
    expect(r).toEqual({ close: 47083, bi: 3, hl2: (47442.16 + 46500) / 2, vol: 13, ref: 3 });
  });

  it("a history read of the parameter reads the parameter", () => {
    const r = run(version, `
f(close) => close[1]
plot(f(7), "h")`);
    expect(r.h).toBe(7);
  });

  it("a computed use reads the built-in for a const argument", () => {
    const r = run(version, `
f(close) =>
    a = close * 2
    a
plot(f(7), "a")`);
    expect(r.a).toBe(47083 * 2);
  });

  it("a built-in-named parameter passed on to another function keeps the const-ness of its own call", () => {
    const r = run(version, `
inner(hour) => hour
outer(hour) => inner(hour)
plot(outer(7), "c")
plot(outer(input(7)), "s")`);
    expect(r).toEqual({ c: 13, s: 7 });
  });

  it("last_bar_index: the parameter at v4, the built-in from v5", () => {
    const r = run(version, `
f(last_bar_index) => last_bar_index
plot(f(7), "l")`);
    expect(r.l).toBe(version === 4 ? 7 : 3);
  });

  it("a name that does not read through (period, interval) is the parameter", () => {
    const r = run(version, `
g(interval) => interval + 1
plot(g(7), "g")`);
    expect(r.g).toBe(8);
  });

  it("a name that matches no built-in is untouched", () => {
    expect(run(version, `f(x) => x + 1\nplot(f(7), "p")`).p).toBe(8);
  });
});

describe("typed parameters", () => {
  const body = (t: string) => `
f(${t} hour) => hour
plot(f(7), "lit")
plot(f(input(7)), "input")`;
  it("v5: always the parameter", () => {
    for (const t of ["int", "simple int", "series int"]) expect(run(5, body(t))).toEqual({ lit: 7, input: 7 });
    expect(run(5, `f(float close) => close\nplot(f(7), "c")`).c).toBe(7);
  });
  it("v6: as untyped", () => {
    for (const t of ["int", "simple int", "series int"]) expect(run(6, body(t))).toEqual({ lit: 13, input: 7 });
    expect(run(6, `f(float close) => close\nplot(f(7), "c")`).c).toBe(47083);
  });
  it.each([4, 5, 6])("v%i: one series argument makes every parameter the parameter", (version) => {
    const typed = version === 4 ? "" : "float ";
    const mx = version === 4 ? "max(min(value, high), low)" : "math.max(math.min(value, high), low)";
    const r = run(version, `
clampF(${typed}value, ${typed}low, ${typed}high) =>
    ${mx}
plot(clampF(close * 0 + 1.0, 0.35, 2.75), "clamp")
plot(clampF(close * 0 + 9.0, 0.35, 2.75), "hi")
plot(clampF(close * 0 + 0.1, 0.35, 2.75), "lo")`);
    expect(r).toEqual({ clamp: 1, hi: 2.75, lo: 0.35 });
  });
  it("v5: typed parameters are the parameter even with every argument const", () => {
    for (const t of ["float", "simple float", "series float"])
      expect(run(5, `fh(${t} high) => high\nplot(fh(1.5), "h")`).h).toBe(1.5);
    expect(run(5, `clampF(float value, float low, float high) => math.max(math.min(value, high), low)\nplot(clampF(1.0, 0.35, 2.75), "c")`).c).toBe(1);
  });
  it.each([4, 6])("v%i: every argument const reads the built-ins", (version) => {
    const typed = version === 4 ? "" : "float ";
    const mx = version === 4 ? "max(min(value, high), low)" : "math.max(math.min(value, high), low)";
    // low 46500, high 47442.16 on the last bar
    expect(run(version, `clampF(${typed}value, ${typed}low, ${typed}high) => ${mx}\nplot(clampF(1.0, 0.35, 2.75), "c")`).c).toBe(46500);
  });
});

describe("v1 to v3: the parameter always wins", () => {
  it.each([2, 3])("v%i", (version) => {
    const r = run(version, `f(hour) => hour\nplot(f(7), "lit")\nplot(f(close), "series")\ng(close) => close\nplot(g(7), "c")`);
    expect(r).toEqual({ lit: 7, series: 47083, c: 7 });
  });
});

describe("namespaces and plain parameters keep working", () => {
  it.each([4, 5, 6])("v%i: a parameter named like a namespace still reads its members", (version) => {
    const ns = version === 4 ? "syminfo.mintick" : "syminfo.mintick";
    const r = run(version, `g(syminfo) => ${ns}\nplot(g(7), "m")`);
    expect(r.m).toBeGreaterThan(0);
  });
});
