/**
 * Fewer names than a security call's tuple has values.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch5 e1-l/m/n/o, v3-v6):
 * - v5, v6: an expression that is a function call WITH arguments keeps the first values:
 *   `[c, d] = request.security(sym, "240", g(close))` with `g(x) => [x * 2, open * 2, high * 2]` plots x * 2 and
 *   open * 2, with or without gaps and lookahead after it. A call without arguments, `f()`, is CE10239.
 * - v4 refuses both ("Tuple lengths are different!"); v3 has no tuple form of security.
 * The engine refused the call with arguments too, so three published v5/v6 scripts did not compile.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 30 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function compile(v: number, body: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
  const sec = v === 4 ? "security" : "request.security";
  const c: any = s.compile(`//@version=${v}
${v === 4 ? "study" : "indicator"}("r3a e1 tuple v${v}")
f() => [close * 2, open * 2, high * 2]
g(x) => [x * 2, open * 2, high * 2]
${body.replace(/SEC/g, sec)}
plot(c, title="c")
plot(d, title="d")
`);
  return { s, c };
}

describe("security tuple with fewer names than values", () => {
  it.each([5, 6])("v%i: a call with arguments keeps the first values", (v) => {
    for (const body of [
      `[c, d] = SEC(syminfo.tickerid, "240", g(close))`,
      `[c, d] = SEC(syminfo.tickerid, "240", g(close), barmerge.gaps_off, barmerge.lookahead_off)`,
    ]) {
      const { s, c } = compile(v, body);
      expect(c.errors).toEqual([]);
      const r: any = s.runHistory(bars);
      expect(r.errors).toEqual([]);
      const d = r.series.find((p: any) => p.title === "d").data.at(-1).value;
      expect(d).toBe(200);
    }
  });

  it.each([5, 6])("v%i: a call without arguments is refused", (v) => {
    for (const body of [
      `[c, d] = SEC(syminfo.tickerid, "240", f())`,
      `[c, d] = SEC(syminfo.tickerid, "240", f(), lookahead = barmerge.lookahead_on)`,
    ]) {
      const { c } = compile(v, body);
      expect(c.errors[0]?.message).toContain("The right side has 3 but the left side has 2.");
    }
  });

  it("v4 refuses both", () => {
    for (const body of [`[c, d] = SEC(syminfo.tickerid, "240", g(close))`, `[c, d] = SEC(syminfo.tickerid, "240", f())`]) {
      const { c } = compile(4, body);
      expect(c.errors[0]?.message).toContain("Tuple lengths are different! lvalue length is 2 rvalue length is 3.");
    }
  });
});
