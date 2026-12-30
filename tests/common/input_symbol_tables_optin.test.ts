/**
 * TradingView's symbol tables (runtime/v1/symbolSearch.ts) are opt-in (PR #46 review): with them on by default every
 * embedder's `input.symbol` defaults were renamed to TradingView's feeds (`NSE:NIFTY` -> `NSE_DLY:NIFTY`,
 * `NASDAQ:AAPL` -> `BATS:AAPL`), which a host such as Zeal Terminal cannot fetch.
 *
 *  - Off (the default): every default stays as written, main's behaviour.
 *  - On (`Session.setTradingViewSymbols(true)`, the CLI's `--tradingview-symbols`): renamed, except a default equal to
 *    the chart's own symbol, which names the chart's own series on TradingView in every version: probes
 *    r4rev-2026-12 aN (NSE:NIFTY 1h) and aA (NASDAQ:AAPL 1h), v1-v6: TradingView's chart there is NSE_DLY:NIFTY /
 *    BATS:AAPL, `input.symbol("NSE:NIFTY")` reads NSE_DLY:NIFTY (`input.symbol("NASDAQ:AAPL")` BATS:AAPL) and the daily
 *    request of it has the chart's own daily volume, as `input("NSE:NIFTY", type = symbol)` has in v1-v4.
 *  - A request of a renamed default asks the host for the symbol as the script wrote it.
 * (`input.symbol(syminfo.tickerid)` does not compile on TradingView in any version, probes a_tick_v1..v6.)
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
// Two days of 1h bars: the daily request of the chart's own symbol is derived from them.
const bars = Array.from({ length: 48 }, (_, i) => ({ time: Date.UTC(2026, 11, 1) + i * H, open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i, volume: 10 }));

function run(v: number, chart: string, def: string, tv: boolean) {
  const s = new Session();
  s.setChart({ symbol: chart, timeframe: "60", session: "24x7", timezone: "Etc/UTC" } as any);
  if (tv) s.setTradingViewSymbols(true);
  const src = v >= 5
    ? `//@version=${v}\nindicator("t")\ns = input.symbol("${def}", "s")\nplot(request.security(s, "D", volume), "v")\nif barstate.islast\n    log.info(s)\n`
    : `${v === 1 ? "" : `//@version=${v}\n`}study("t")\ns = input("${def}", "s", type = ${v === 4 ? "input.symbol" : "symbol"})\nplot(${v === 4 ? "security" : "security"}(s, "D", volume), "v")\nplot(s == "${def}" ? 1 : 0, "kept")\n`;
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? null);
  return { r, c, col };
}

describe.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
  it.each([["NSE:NIFTY", "NSE:NIFTY"], ["NASDAQ:AAPL", "NASDAQ:AAPL"]])("on a %s chart, a default equal to the chart stays the chart's symbol, tables on", (chart, def) => {
    const { r, c, col } = run(v, chart, def, true);
    expect(c.inputs[0].default).toBe(def);
    // The chart's own daily volume (24 bars of 10 a day), with nothing supplied and nothing asked for.
    expect(col("v").filter((x: any) => x !== null).every((x: number) => x === 240)).toBe(true);
    expect(r.warnings).toEqual([]);
    if (v >= 5) expect(r.logs[0].message).toBe(def); else expect(col("kept").every((x: number) => x === 1)).toBe(true);
  });

  it("tables off (the default): a default TradingView renames stays as written and is asked for as written", () => {
    const { r, c } = run(v, "BINANCE:BTCUSDT", "NSE:NIFTY", false);
    expect(c.inputs[0].default).toBe("NSE:NIFTY");
    expect(r.warnings.some((w: string) => w.startsWith("no data was supplied for NSE:NIFTY at timeframe D"))).toBe(true);
    const bare = run(v, "BINANCE:BTCUSDT", "SPY", false);
    expect(bare.c.inputs[0].default).toBe("SPY");
  });

  it("tables on: the default reads TradingView's replacement, and the host is asked for the symbol as written", () => {
    const { r, c } = run(v, "BINANCE:BTCUSDT", "NSE:NIFTY", true);
    expect(c.inputs[0].default).toBe("NSE_DLY:NIFTY");
    if (v >= 5) expect(r.logs[0].message).toBe("NSE_DLY:NIFTY");
    expect(r.warnings.filter((w: string) => w.startsWith("no data was supplied"))
      .map((w: string) => /^no data was supplied for (\S+) at timeframe/.exec(w)![1])).toEqual(["NSE:NIFTY"]);
  });
});
