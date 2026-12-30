/**
 * strategy.closedtrades.* / strategy.opentrades.* with an index that names no trade:
 * size, profit, commission, max_drawdown, max_runup and profit_percent are 0 (not na);
 * prices, times and the bar index stay na, and nothing is raised. TradingView probe
 * dev-docs/tv-parity/_probes/drawings-2026-12/closedtrades-oob (closedtrades-oob-out2),
 * bar 0 with no trades, index -1 and 5.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

const probe = (v: string) => `//@version=${v}
strategy("t", overlay = true)
f(x) => na(x) ? "na" : str.tostring(x)
if barstate.isfirst
    i = strategy.closedtrades - 1
    log.info("C|size=" + f(strategy.closedtrades.size(i)) + "|profit=" + f(strategy.closedtrades.profit(i)) + "|ep=" + f(strategy.closedtrades.entry_price(i)) + "|xp=" + f(strategy.closedtrades.exit_price(i)) + "|et=" + f(strategy.closedtrades.entry_time(i)) + "|xt=" + f(strategy.closedtrades.exit_time(i)) + "|eb=" + f(strategy.closedtrades.entry_bar_index(i)) + "|comm=" + f(strategy.closedtrades.commission(i)) + "|mdd=" + f(strategy.closedtrades.max_drawdown(i)) + "|mru=" + f(strategy.closedtrades.max_runup(i)) + "|pp=" + f(strategy.closedtrades.profit_percent(i)))
    j = strategy.opentrades - 1
    log.info("O|size=" + f(strategy.opentrades.size(j)) + "|profit=" + f(strategy.opentrades.profit(j)) + "|ep=" + f(strategy.opentrades.entry_price(j)) + "|et=" + f(strategy.opentrades.entry_time(j)) + "|eb=" + f(strategy.opentrades.entry_bar_index(j)))
    log.info("C5|size=" + f(strategy.closedtrades.size(5)) + "|profit=" + f(strategy.closedtrades.profit(5)) + "|ep=" + f(strategy.closedtrades.entry_price(5)))
plot(close)
`;

describe.each(["5", "6"])("trade accessors out of range, v%s", (v) => {
  it("matches the TradingView probe", () => {
    const s = new Session();
    expect(s.compile(probe(v)).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.logs.map((l: any) => l.message)).toEqual([
      "C|size=0|profit=0|ep=na|xp=na|et=na|xt=na|eb=na|comm=0|mdd=0|mru=0|pp=0",
      "O|size=0|profit=0|ep=na|et=na|eb=na",
      "C5|size=0|profit=0|ep=na",
    ]);
  });
});
