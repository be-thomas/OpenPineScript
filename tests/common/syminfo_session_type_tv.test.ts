/**
 * `syminfo.session` is the session TYPE, "regular" or "extended", never the host's session spec.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/x2, v1-v6): `syminfo.session`
 * is "regular" at every version (the compare harness declares the chart's session as "24x7", which the engine
 * returned as is); inside request.security of `ticker.new(syminfo.prefix, syminfo.ticker, session.extended)`
 * it is "extended" (v5, v6: `s=[regular] ext=[extended]`).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 30 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  return s.runHistory(bars);
}

const last = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.at(-1).value;

describe("syminfo.session on a 24x7 chart", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i: regular", (v) => {
    const decl = v <= 4 ? "study" : "indicator";
    const r = run(`//@version=${v}\n${decl}("x2")\nplot(syminfo.session == "regular" ? 1 : syminfo.session == "extended" ? 2 : 3, title="sess")\n`);
    expect(r.errors).toEqual([]);
    expect(last(r, "sess")).toBe(1);
  });

  it.each([5, 6])("v%i: extended inside a session.extended ticker's request", (v) => {
    const r = run(`//@version=${v}
indicator("x2")
s2 = request.security(ticker.new(syminfo.prefix, syminfo.ticker, session.extended), timeframe.period, syminfo.session)
plot(syminfo.session == session.regular ? 1 : 0, title="isreg")
plot(s2 == "extended" ? 1 : s2 == "regular" ? 2 : 3, title="ext")
`);
    expect(r.errors).toEqual([]);
    expect(last(r, "isreg")).toBe(1);
    expect(last(r, "ext")).toBe(1);
  });
});
