/**
 * A request met while the script runs in another request's context: which symbol and timeframe does it ask for?
 *
 *     x = security(tickerid, <tf>, ema(close, 28))
 *     y = security(tickerid, "D", x)
 *
 * `x` is read inside the daily request, so the script runs in the daily context and meets x's request there
 * (request_nested_value_context_tv.test.ts). TradingView probes _probes/r3reg-2026-12 (BINANCE:BTCUSDT 1h, 1,372 bars):
 *  - A (v1-v6), <tf> = `timeframe.period` / `period`, or a global set from it: in v1 to v5 y equals the literal
 *    "60" request's y on every bar (the chart's ema at the day's last hour); in v6 it equals
 *    security(tickerid, "D", ema(close, 28)), the timeframe read in the daily context.
 *  - B (v2-v6), <tf> = `tostring(timeframe.multiplier)`, `timeframe.isintraday ? "60" : "240"` or
 *    `timeframe.period == "60" ? "60" : "240"`: the same split; in v6 the 240 variants equal
 *    security(tickerid, "D", security(tickerid, "240", ema(close, 28))).
 *  - C (v3-v6): `security("BINANCE:ETHUSDT", "D", x)` with `x = security(tickerid, "60", close)` is BTCUSDT's
 *    daily close on every bar in v3 to v5, not ETHUSDT's: the symbol argument too is read on the chart; in v6 it
 *    is ETHUSDT's daily close (syminfo.tickerid read in the ETHUSDT context).
 * The merged engine read both in the requested context in every version (dataset a09c32eb, v4: its daily request
 * of a `timeframe.period` request became the daily ema).
 * Synthetic scripts and bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);
const mk = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => {
  const c = f(i);
  return { time: T0 + i * H, open: c - 1, high: c + 2, low: c - 2, close: c, volume: 1000 + i };
});
const btc = mk(24 * 40, (i) => 100 + 10 * Math.sin(i / 7) + (i % 5) + i * 0.01);
const eth = mk(24 * 40, (i) => 20 + 3 * Math.cos(i / 5) + (i % 3) * 0.5);
const daily = (bars: any[]) => Array.from({ length: bars.length / 24 }, (_, d) => {
  const g = bars.slice(d * 24, d * 24 + 24);
  return { time: g[0].time, open: g[0].open, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)), close: g[23].close, volume: 1 };
});

function run(v: number, body: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
  s.provideData("BINANCE:ETHUSDT", "60", eth);
  s.provideData("BINANCE:ETHUSDT", "D", daily(eth));
  const head = v === 1 ? "" : `//@version=${v}\n`;
  const c = s.compile(`${head}${v >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(btc);
  expect(r.errors ?? []).toEqual([]);
  return (t: string) => r.series.find((q: any) => q.title === t).data.map((d: any) => d?.value ?? null);
}

const finite = (xs: any[]) => xs.filter((x) => typeof x === "number" && Number.isFinite(x)).length;
const names = (v: number) => ({
  sec: v >= 5 ? "request.security" : "security", ta: v >= 5 ? "ta." : "", tid: v >= 4 ? "syminfo.tickerid" : "tickerid",
  per: v >= 4 ? "timeframe.period" : "period", mul: v >= 4 ? "timeframe.multiplier" : "interval",
  intra: v >= 4 ? "timeframe.isintraday" : "isintraday", str: v >= 5 ? "str.tostring" : "tostring",
});

function probeA(v: number) {
  const { sec, ta, tid, per } = names(v);
  return run(v, [
    `res = ${per}`,
    `x1 = ${sec}(${tid}, ${per}, ${ta}ema(close, 28))`,
    `x2 = ${sec}(${tid}, res, ${ta}ema(close, 28))`,
    `x3 = ${sec}(${tid}, "60", ${ta}ema(close, 28))`,
    `plot(${sec}(${tid}, "D", x1), "y1")`,
    `plot(${sec}(${tid}, "D", x2), "y2")`,
    `plot(${sec}(${tid}, "D", x3), "y3")`,
    `plot(${sec}(${tid}, "D", ${ta}ema(close, 28)), "yde")`,
  ].join("\n"));
}

describe.each([1, 2, 3, 4, 5])("v%i: a nested request's timeframe is read on the chart (probe A)", (v) => {
  it("timeframe.period, and a global set from it, request the chart's timeframe in the daily context", () => {
    const get = probeA(v);
    expect(finite(get("y3"))).toBeGreaterThan(800);
    expect(get("y1")).toEqual(get("y3"));
    expect(get("y2")).toEqual(get("y3"));
    expect(get("y1")).not.toEqual(get("yde"));
  });
});

describe("v6: a nested request's timeframe is read in the requested context (probe A)", () => {
  it("timeframe.period reads \"1D\" in the daily context", () => {
    const get = probeA(6);
    expect(finite(get("yde"))).toBeGreaterThan(10);
    expect(get("y1")).toEqual(get("yde"));
    expect(get("y2")).toEqual(get("yde"));
    expect(get("y3")).not.toEqual(get("yde"));
  });
});

function probeB(v: number) {
  const { sec, ta, tid, per, mul, intra, str } = names(v);
  return run(v, [
    `x5 = ${sec}(${tid}, ${str}(${mul}), ${ta}ema(close, 28))`,
    `x6 = ${sec}(${tid}, ${intra} ? "60" : "240", ${ta}ema(close, 28))`,
    `x7 = ${sec}(${tid}, ${per} == "60" ? "60" : "240", ${ta}ema(close, 28))`,
    `x3 = ${sec}(${tid}, "60", ${ta}ema(close, 28))`,
    `e240 = ${sec}(${tid}, "240", ${ta}ema(close, 28))`,
    `plot(${sec}(${tid}, "D", x5), "y5")`,
    `plot(${sec}(${tid}, "D", x6), "y6")`,
    `plot(${sec}(${tid}, "D", x7), "y7")`,
    `plot(${sec}(${tid}, "D", x3), "y3")`,
    `plot(${sec}(${tid}, "D", e240), "y9")`,
  ].join("\n"));
}

describe.each([2, 3, 4, 5])("v%i: timeframes built from timeframe.* in a nested request are the chart's (probe B)", (v) => {
  it("multiplier, isintraday and a comparison with period all request \"60\"", () => {
    const get = probeB(v);
    expect(finite(get("y3"))).toBeGreaterThan(800);
    expect(get("y5")).toEqual(get("y3"));
    expect(get("y6")).toEqual(get("y3"));
    expect(get("y7")).toEqual(get("y3"));
  });
});

describe("v6: timeframes built from timeframe.* in a nested request are the daily context's (probe B)", () => {
  it("isintraday and a comparison with period request \"240\" there", () => {
    const get = probeB(6);
    expect(finite(get("y9"))).toBeGreaterThan(800);
    expect(get("y6")).toEqual(get("y9"));
    expect(get("y7")).toEqual(get("y9"));
    expect(get("y6")).not.toEqual(get("y3"));
  });
});

describe.each([3, 4, 5, 6])("v%i: a nested request's symbol (probe C)", (v) => {
  it(v < 6 ? "is read on the chart: it stays the chart symbol's" : "is read in the requested context", () => {
    const { sec, tid, per } = names(v);
    const get = run(v, [
      `x = ${sec}(${tid}, "60", close)`,
      `xp = ${sec}(${tid}, ${per}, close)`,
      `plot(${sec}("BINANCE:ETHUSDT", "D", x), "y")`,
      `plot(${sec}("BINANCE:ETHUSDT", "D", xp), "yp")`,
      `plot(${sec}("BINANCE:ETHUSDT", "D", close), "ethD")`,
      `plot(${sec}(${tid}, "D", close), "btcD")`,
    ].join("\n"));
    expect(finite(get("btcD"))).toBeGreaterThan(800);
    const want = v < 6 ? "btcD" : "ethD", other = v < 6 ? "ethD" : "btcD";
    expect(get("y")).toEqual(get(want));
    expect(get("yp")).toEqual(get(want));
    expect(get("y")).not.toEqual(get(other));
  });
});
