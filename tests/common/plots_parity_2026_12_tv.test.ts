/**
 * TradingView parity, plots round (2026-12). Synthetic data; each behaviour was read off a TradingView probe
 * (dev-docs/tv-parity/_probes/plots-2026-12/<name>) or a dataset capture.
 *
 * - Exported library functions keep `var` state per call site, as a local function does (capture f05696a78b).
 * - request.security below the chart timeframe keeps only the last 100,000 intrabars, as security_lower_tf
 *   does (captures e068dca17a, 3bc18d85c4, 6c6e509be0: na until 100,000 one-minute bars before the end).
 * - fixnan() on a colour holds the last colour (captures d466c2156a, 538d3cd863).
 * - v1-v5: a name bound once to an int literal divides as an int (probes intdiv2/4/5: `n = 89; n / 2` is 44,
 *   input.int(89) / 2 and a series 89 / 2 are 44.5; v6 does not truncate).
 * - A fractional history offset reads the bar of its integer part (probe intdecl: `close[11.5]` is close[11]).
 */
import { describe, it, expect, afterEach } from "vitest";
import { Session } from "../../runtime/v1/session";
import { Context } from "../../runtime/v1/context";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const bars = (n: number, step = H, f = (i: number) => 100 + i) =>
  Array.from({ length: n }, (_, i) => ({ time: T0 + i * step, open: f(i), high: f(i) + 1, low: f(i) - 1, close: f(i), volume: 1 }));

function run(src: string, candles = bars(30), setup?: (s: Session) => void, opts?: any) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  setup?.(s);
  const c = s.compile(src, opts);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const series = (r: any, title: string) => r.series.find((x: any) => x.title === title).data
  .map((p: any) => p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN));

describe("exported library functions", () => {
  it("keep var state per call site", () => {
    const lib = `//@version=5\nlibrary("L")\nexport counter() =>\n    var int n = 0\n    n += 1\n    n\n`;
    const r = run(`//@version=5\nindicator("t")\nimport someone/L/1 as vl\nplot(vl.counter(), "c1")\nplot(vl.counter(), "c2")\n`,
      bars(5), undefined, { libraries: { "someone/L/1": lib } });
    expect(series(r, "c1")).toEqual([1, 2, 3, 4, 5]);
    expect(series(r, "c2")).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("request.security below the chart timeframe", () => {
  const prev = Context.LTF_MAX_INTRABARS;
  afterEach(() => { Context.LTF_MAX_INTRABARS = prev; });

  it("keeps the last LTF_MAX_INTRABARS intrabars: na before, the hour's last close after", () => {
    Context.LTF_MAX_INTRABARS = 8;
    // 6 chart hours, 15-minute data of 24 bars closing at m; the last 8 intrabars are 16..23 = hours 4 and 5.
    const m15 = bars(24, 15 * 60_000, m => m);
    const r = run(`//@version=5\nindicator("t")\nplot(request.security(syminfo.tickerid, "15", close), "m")\n`,
      bars(6), s => s.provideData("BINANCE:BTCUSDT", "15", m15));
    expect(series(r, "m")).toEqual([NaN, NaN, NaN, NaN, 19, 23]);
  });
});

describe("fixnan", () => {
  it("holds the last colour", () => {
    const candles = bars(4, H, i => 100).map((b, i) => ({ ...b, open: [99, 100, 101, 100][i] }));   // close 100: open 99 up, 100 doji, 101 down, 100 doji
    const r = run(`//@version=5\nindicator("t")\nc = fixnan(close > open ? color.purple : close < open ? color.aqua : na)\nplot(close, "p", color = c)\n`, candles);
    // The series colour is purple (#9C27B0); a point carries a colour only where it differs.
    const p = r.series.find((x: any) => x.title === "p");
    expect(p.color).toBe("#9C27B0");
    expect(p.data.map((d: any) => d.color)).toEqual([undefined, undefined, "#00BCD4", "#00BCD4"]);
  });
});

describe("integer division of a named const int", () => {
  const src = (v: number) => `//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\nn = 89\nplot(n / 2, "h")\n`;
  it("truncates at v4 and v5", () => {
    expect(series(run(src(4), bars(2)), "h")).toEqual([44, 44]);
    expect(series(run(src(5), bars(2)), "h")).toEqual([44, 44]);
  });
  it("does not truncate at v6", () => {
    expect(series(run(src(6), bars(2)), "h")).toEqual([44.5, 44.5]);
  });
  it("does not truncate an input or a series", () => {
    const r = run(`//@version=5\nindicator("t")\nk = input.int(89)\nplot(k / 2, "i")\nplot(bar_index * 0 + 89, "s")\nplot((bar_index * 0 + 89) / 2, "d")\n`, bars(2));
    expect(series(r, "i")).toEqual([44.5, 44.5]);
    expect(series(r, "d")).toEqual([44.5, 44.5]);
  });
});

describe("a fractional history offset", () => {
  it("reads the bar of its integer part", () => {
    const r = run(`//@version=5\nindicator("t")\nlen = input.int(21)\nint sh = len / 2 + 1\nplot(sh, "sh")\nplot(close[sh] - close[11], "d")\n`, bars(30));
    expect(series(r, "sh")[20]).toBe(11.5);
    const d = series(r, "d");
    expect(d.slice(11).every((v: number) => v === 0)).toBe(true);
    expect(Number.isNaN(d[10])).toBe(true);
  });
});
