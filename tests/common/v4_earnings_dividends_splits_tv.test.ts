/**
 * v4 spells the non-price requests flat: `earnings()`, `dividends()`, `splits()`.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e1 b-earn-v1..v4):
 * - v4 compiles `earnings(syminfo.tickerid, earnings.actual, barmerge.gaps_on, barmerge.lookahead_on)`,
 *   `earnings(syminfo.tickerid)`, `earnings.estimate`, `dividends(syminfo.tickerid, dividends.gross, barmerge.gaps_on)`,
 *   `dividends(syminfo.tickerid)`, `splits(syminfo.tickerid, splits.denominator)`; its one complaint was
 *   "Undeclared identifier 'earnings.standardized'".
 * - v1, v2, v3: "Could not find function or function reference 'earnings'".
 * The engine refused every v4 call ("Undeclared identifier 'earnings'"); they read the same series as v5's
 * `request.earnings` / `request.dividends` / `request.splits`.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 10 }, (_, i) => ({
  time: T0 + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function session(): Session {
  const s = new Session();
  s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "60", type: "stock", currency: "USD", timezone: "Etc/UTC", session: "24x7" });
  s.provideRequestData("earnings", "NASDAQ:AAPL|earnings_actual", [{ time: T0 + 3 * 3600e3, value: 1.5 }]);
  s.provideRequestData("earnings", "NASDAQ:AAPL|earnings_estimate", [{ time: T0 + 3 * 3600e3, value: 1.4 }]);
  s.provideRequestData("dividends", "NASDAQ:AAPL|dividends_gross", [{ time: T0 + 5 * 3600e3, value: 0.25 }]);
  s.provideRequestData("dividends", "NASDAQ:AAPL|dividends_net", [{ time: T0 + 5 * 3600e3, value: 0.2 }]);
  s.provideRequestData("splits", "NASDAQ:AAPL|splits_denominator", [{ time: T0 + 7 * 3600e3, value: 4 }]);
  s.provideRequestData("splits", "NASDAQ:AAPL|splits_numerator", [{ time: T0 + 7 * 3600e3, value: 1 }]);
  return s;
}

const data = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((p: any) => (p == null || p.value == null ? NaN : p.value));

describe("v4 earnings / dividends / splits", () => {
  it("v4 compiles the flat calls and reads the request series", () => {
    const s = session();
    const c: any = s.compile(`//@version=4
study("r3a e1 earnings v4")
e = earnings(syminfo.tickerid, earnings.actual, barmerge.gaps_off, barmerge.lookahead_on)
e2 = earnings(syminfo.tickerid)
e3 = earnings(syminfo.tickerid, earnings.estimate)
d = dividends(syminfo.tickerid, dividends.gross, barmerge.gaps_off)
d2 = dividends(syminfo.tickerid, dividends.net)
sp = splits(syminfo.tickerid, splits.denominator)
sp2 = splits(syminfo.tickerid, splits.numerator)
plot(e, title="e")
plot(e2, title="e2")
plot(e3, title="e3")
plot(d, title="d")
plot(d2, title="d2")
plot(sp, title="s")
plot(sp2, title="s2")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(data(r, "e")[2]).toBeNaN();
    expect(data(r, "e")[3]).toBe(1.5);
    expect(data(r, "e2")[9]).toBe(1.5);
    expect(data(r, "e3")[9]).toBe(1.4);
    expect(data(r, "d")[4]).toBeNaN();
    expect(data(r, "d")[5]).toBe(0.25);
    expect(data(r, "d2")[9]).toBe(0.2);
    expect(data(r, "s")[7]).toBe(4);
    expect(data(r, "s2")[7]).toBe(1);
  });

  it("v4 has no earnings.standardized", () => {
    const c: any = session().compile(`//@version=4\nstudy("x")\nplot(earnings(syminfo.tickerid, earnings.standardized))\n`);
    expect(c.errors.length).toBeGreaterThan(0);
  });

  it.each([1, 2, 3])("v%i has no earnings()", (v) => {
    const c: any = session().compile(`//@version=${v}\nstudy("x")\nplot(earnings(tickerid))\n`);
    expect(c.errors.length).toBeGreaterThan(0);
  });

  it("v5 spells it request.earnings only", () => {
    expect((session().compile(`//@version=5\nindicator("x")\nplot(earnings(syminfo.tickerid))\n`) as any).errors.length).toBeGreaterThan(0);
    expect((session().compile(`//@version=5\nindicator("x")\nplot(request.earnings(syminfo.tickerid, earnings.actual))\n`) as any).errors).toEqual([]);
  });
});
