/**
 * A function local computed by a USER function (`c = f_conf(_tf)`) read in a security() expression is evaluated in the
 * requested context, like every other dependency of the expression: `timeframe.period` inside `f_conf` is the requested
 * timeframe, so `c` is false for "120" and the request is `close`, not `close[1]` (TradingView, probes vprobe-secfn-2026-12:
 * viaFn equals close - close[1] of the 120 bars). See security_requested_context_tv.test.ts for the whole rule.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 5);
const bars = Array.from({ length: 24 * 3 }, (_, i) => {
  const c = 100 + ((i * 7) % 23) + Math.floor(i / 24) * 5;
  return { time: T0 + i * H, open: c - 1, high: c + 2 + (i % 5), low: c - 3 - (i % 3), close: c, volume: 1 };
});

const col = (r: any, title: string): number[] =>
  r.series.find((p: any) => p.title === title).data.map((x: any) => x?.value ?? NaN);

function run(v: number, body: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(`//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}

describe.each([2, 3, 4, 5, 6])("v%i a function local computed by a user function", (v) => {
  const sec = v >= 5 ? "request.security" : "security";
  const tid = v >= 4 ? "syminfo.tickerid" : "tickerid";
  const per = v >= 4 ? "timeframe.period" : "period";
  const body = `
f_conf(_tf) => _tf != ${per}
f_mtf(_tf) =>
    c = f_conf(_tf)
    ${sec}(${tid}, _tf, c ? close[1] : close)
plot(f_mtf("120"), "viaFn")
plot(${sec}(${tid}, "120", close[1]), "prev")
plot(${sec}(${tid}, "120", close), "cur")`;
  it("reads the 120 bar's close (the condition is the requested context's, false)", () => {
    const r = run(v, body);
    const a = col(r, "viaFn"), cur = col(r, "cur");
    expect(a.some((x) => Number.isFinite(x))).toBe(true);
    expect(a).toEqual(cur);
    expect(a).not.toEqual(col(r, "prev"));
  });
});

describe("requests", () => {
  it("v6: only the requests the script makes are registered (no derived requests from the requested context)", () => {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    s.compile(`//@version=6
indicator("t")
f_conf(_tf) => _tf != timeframe.period
f_mtf(_tf) =>
    c = f_conf(_tf)
    request.security(syminfo.tickerid, _tf, c ? close[1] : close)
plot(f_mtf("120"), "a")
plot(request.security(syminfo.tickerid, "180", close), "b")`);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const keys = [...s.ctx.derivedSecurities].map((k: string) => k.split("@").pop()).sort();
    expect(keys).toEqual(["120", "180"]);
  });
});
