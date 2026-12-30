/**
 * Session.provideRequestData: a host supplies request.financial / .earnings / .economic / ... series to the
 * session, as provideCurrencyRate does for request.currency_rate. Stored on the session and replayed into
 * every context it creates (the compile dry bar, each runHistory).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const DAY = 86400000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 6 }, (_, i) => ({ time: T0 + i * DAY, open: 1, high: 1, low: 1, close: 1, volume: 1 }));

const SRC = `//@version=6
indicator("t")
plot(request.financial("NASDAQ:AAPL", "TOTAL_REVENUE", "FQ"), "rev")
plot(request.earnings("NASDAQ:AAPL", earnings.actual), "eps")
plot(request.economic("US", "GDP"), "gdp")
`;

const vals = (r: any, title: string) => r.series.find((x: any) => x.title === title).data.map((p: any) => p == null ? NaN : (typeof p === "number" ? p : p.value));

describe("Session.provideRequestData", () => {
  function session() {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "D", mintick: 0.01, currency: "USD" } as any);
    s.provideRequestData("financial", "NASDAQ:AAPL|TOTAL_REVENUE|FQ", [{ time: T0 + 4 * DAY, value: 20 }, { time: T0 + 1 * DAY, value: 10 }]);
    s.provideRequestData("earnings", "NASDAQ:AAPL|earnings_actual", [{ time: T0 + 2 * DAY, value: 1.5 }, { time: T0 + 3 * DAY, value: NaN }]);
    s.provideRequestData("economic", "US|GDP", [{ time: T0, value: 5 }]);
    return s;
  }

  it("answers each request as a step function over its samples (supplied before compile)", () => {
    const s = session();
    expect(s.compile(SRC).errors).toEqual([]);
    const r = s.runHistory(candles);
    expect(r.errors ?? []).toEqual([]);
    expect(vals(r, "rev")).toEqual([NaN, 10, 10, 10, 20, 20]);
    expect(vals(r, "eps")).toEqual([NaN, NaN, 1.5, NaN, NaN, NaN]);
    expect(vals(r, "gdp")).toEqual([5, 5, 5, 5, 5, 5]);
  });

  it("is kept across runs and can be supplied after compile; a second call replaces the first", () => {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "D", mintick: 0.01, currency: "USD" } as any);
    const src = `//@version=6\nindicator("t")\nplot(request.economic("US", "GDP"), "gdp")\n`;
    s.provideRequestData("economic", "US|GDP", [{ time: T0, value: 1 }]);
    expect(s.compile(src).errors).toEqual([]);
    s.provideRequestData("economic", "US|GDP", [{ time: T0, value: 7 }]);
    expect(vals(s.runHistory(candles), "gdp")).toEqual([7, 7, 7, 7, 7, 7]);
    expect(vals(s.runHistory(candles), "gdp")).toEqual([7, 7, 7, 7, 7, 7]);
  });

  it("still refuses a request nothing was supplied for", () => {
    const s = new Session();
    s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "D", mintick: 0.01, currency: "USD" } as any);
    s.provideRequestData("economic", "US|GDP", [{ time: T0, value: 1 }]);
    const c = s.compile(`//@version=6\nindicator("t")\nplot(request.economic("US", "CPI"), "cpi")\n`);
    // A run-time error on the dry bar is no longer a compile error (it is the dry bar's own); the run reports it.
    expect(c.errors).toEqual([]);
    expect(JSON.stringify(s.runHistory(candles).errors)).toMatch(/no data was supplied for 'US\|CPI'/);
  });
});
