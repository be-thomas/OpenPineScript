/**
 * A chart symbol with ticker.modify() modifiers (`?session=extended`, `?adjustment=...`)
 * on a 24x7 chart is still the chart's own series: a crypto symbol has no extended hours,
 * dividends or splits, and TradingView draws from it as from the plain symbol (list
 * scripts 78215f97, 9f7b427f, f5eda124). On any other chart the modifiers are real data
 * and the request is not the chart's. Synthetic data.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000;
const t0 = 1_700_000_000_000 - (1_700_000_000_000 % (4 * H));
const bars = Array.from({ length: 16 }, (_, i) => {
  const c = 100 + ((i * 7) % 11);
  return { time: t0 + i * H, open: c - 1, high: c + 2, low: c - 3, close: c, volume: 1 + i };
});

const src = (tf: string) => `//@version=6
indicator("t")
x = request.security(ticker.modify(syminfo.tickerid, session.extended), "${tf}", close)
plot(x, "x")
plot(request.security(syminfo.tickerid, "${tf}", close), "plain")
`;

function run(code: string, session: string, supplied?: [string, string, any[]]) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", session } as any);
  if (supplied) s.provideData(...supplied);
  expect(s.compile(code).errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  const col = (t: string) => r.series.find((x: any) => x.title === t).data.map((p: any) => p?.value ?? null);
  return { col, warnings: (r.warnings ?? []) as string[] };
}

describe("chart symbol with modifiers on a 24x7 chart", () => {
  it("request.security(..., \"60\", close) equals close", () => {
    const { col } = run(src("60"), "24x7");
    expect(col("x")).toEqual(bars.map((b) => b.close));
  });

  it("a higher timeframe equals the plain chart symbol's aggregate", () => {
    const { col } = run(src("240"), "24x7");
    expect(col("x")).toEqual(col("plain"));
    expect(col("x").some((v: any) => v !== null)).toBe(true);
  });

  it("data supplied for the plain chart key serves the modified one", () => {
    const four = [0, 1, 2, 3].map((k) => ({ time: t0 + k * 4 * H, open: 1, high: 2, low: 0, close: 50 + k, volume: 1 }));
    const { col, warnings } = run(src("240"), "24x7", ["BINANCE:BTCUSDT", "240", four]);
    expect(col("x")).toEqual(col("plain"));
    expect(col("x").some((v: any) => v !== null)).toBe(true);
    expect(warnings.filter((w) => /no data was supplied/.test(w))).toEqual([]);
  });

  it("does not apply to a chart with a regular session", () => {
    const { warnings } = run(src("240"), "0930-1600");
    expect(warnings.some((w) => /no data was supplied for ={"session":"extended","symbol":"BINANCE:BTCUSDT"}/.test(w))).toBe(true);
  });
});
