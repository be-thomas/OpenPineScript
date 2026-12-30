/**
 * array.min / array.max with `nth` (TradingView, BINANCE:BTCUSDT 1h, probe _probes/r3h-2026-12/b10, plots.csv).
 * nth picks the nth smallest (largest) member that is not na, duplicates counted. An nth at or past the array's
 * size stops the script with RE10045 when the value is used; an unused one (probe b13) does not, as TradingView drops
 * unused code, and the engine, which does not, gives na there instead. v4 has no nth ("Too much arguments"), so v4 is not tested.
 * The bars are synthetic: b's values are divided by close, so the plotted ratios do not depend on them.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 0);
const candles: Candle[] = Array.from({ length: 5 }, (_, i) => ({
  time: T0 + i * 3600000, open: 46000 + i, high: 46100 + i, low: 45900 + i, close: 46050 + i, volume: 10,
}));

const src = (v: number) => `//@version=${v}
indicator("an_v${v}")
a = array.from(4.0, 1.0, 3.0, 2.0, 1.0)
plot(array.min(a), "m0")
plot(array.min(a, 0), "mn0")
plot(array.min(a, 1), "mn1")
plot(array.min(a, 2), "mn2")
plot(array.min(a, 3), "mn3")
plot(array.min(a, 4), "mn4")
plot(array.max(a, 0), "x0")
plot(array.max(a, 1), "x1")
plot(array.max(a, 2), "x2")
plot(array.max(a, 4), "x4")
b = array.from(close, na, close * 2, close * 3)
plot(array.min(b, 1) / close, "nb1")
plot(array.max(b, 1) / close, "nbx1")
plot(array.min(b, 2) / close, "nb2")
`;

// TradingView's values, the same on v5 and v6 and on every bar.
const TV: Record<string, number> = {
  m0: 1, mn0: 1, mn1: 1, mn2: 2, mn3: 3, mn4: 4, x0: 4, x1: 3, x2: 2, x4: 1, nb1: 2, nbx1: 2, nb2: 3,
};

// probe b13: t2 with the unused out-of-range t4 and m4 beside it.
const TV_UNUSED_T2 = 3;

const run = (v: number, code: string) => {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  expect(s.compile(code).errors).toEqual([]);
  return s.runHistory(candles) as any;
};

describe.each([5, 6])("v%i array.min/max nth", (v) => {
  it("matches TradingView", () => {
    const r = run(v, src(v));
    const got: Record<string, number> = {};
    for (const p of r.series.filter((x: any) => x.data)) got[p.title] = p.data.at(-1).value;
    expect(got).toEqual(TV);
  });
  it("an unused nth past the end does not stop the script", () => {
    const r = run(v, `//@version=${v}\nindicator("au_v${v}")\na = array.from(4.0, 1.0, 3.0, 2.0)\nt2 = array.min(a, 2)\nt4 = array.min(a, 4)\nm4 = array.max(a, 5)\nplot(t2, "t2")\n`);
    expect(r.errors ?? []).toEqual([]);
    expect(r.series.find((x: any) => x.title === "t2").data.at(-1).value).toBe(TV_UNUSED_T2);
  });
});
