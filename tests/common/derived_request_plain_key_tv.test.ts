/**
 * A request for the chart's own symbol with modifiers on a 24x7 chart (`ticker.new(prefix, ticker, session =
 * session.extended)`, printed `={"session":"extended","symbol":"BINANCE:BTCUSDT"}`) that the engine answers by
 * folding the chart's bars is reported to the host under the PLAIN chart key, the one a host can supply data for
 * (chart_symbol_modifiers_tv.test.ts: data supplied there serves the modified request). It was reported under the
 * JSON id, which no host has a source for, so the TradingView weekly bars a host held for the symbol were never
 * supplied (TradingView capture of a script reading satyTicker's weekly ATR on BTCUSDT 1h). Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000;
const T0 = Date.UTC(2026, 0, 5);
const bars = Array.from({ length: 400 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1 }));

function derived(session: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session } as any);
  const c: any = s.compile(`//@version=6
indicator("t")
tk = ticker.new(syminfo.prefix, syminfo.ticker, session = session.extended)
plot(request.security(tk, "W", close), "w")
`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r.derivedRequests as string[];
}

describe("derivedRequests for a modified chart symbol", () => {
  it("names the plain chart key on a 24x7 chart", () => {
    expect(derived("24x7")).toEqual(["BINANCE:BTCUSDT@W"]);
  });
});
