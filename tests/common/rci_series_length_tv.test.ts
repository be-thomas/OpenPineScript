/**
 * ta.rci takes a "simple int" length: a series one is a compile error.
 *
 * TradingView v6 (compile, _probes/r3rev2-2026-12/rci; ta.rci does not exist at v5): `n = bar_index % 2 == 0 ? 10 : 11`
 * then `ta.rci(close, n)` is refused at the `n` with CE10123 (a series argument where a simple one is expected), and so
 * is the same expression written inline; `input.int` and literal lengths compile. The engine ran such a script and
 * read a ring it had just reset to zeros on every change of length.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const compile = (src: string) => {
  const s: any = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", timezone: "Etc/UTC", session: "24x7" } as any);
  return s.compile(src).errors.map((e: any) => e.message);
};

describe("v6 ta.rci length", () => {
  it("a variable declared from a series value is refused", () => {
    const errs = compile(`//@version=6
indicator("t")
n = bar_index % 2 == 0 ? 10 : 11
plot(ta.rci(close, n))
`);
    expect(errs.join("\n")).toContain(`Cannot call "ta.rci" with argument "length"="n". An argument of "series int" type was used but a "simple int"  is expected.(CE10123)`);
  });
  it("a series expression inline is refused", () => {
    const errs = compile(`//@version=6
indicator("t")
plot(ta.rci(close, bar_index % 2 == 0 ? 10 : 11))
`);
    expect(errs.join("\n")).toContain(`An argument of "series int" type was used but a "simple int"  is expected.(CE10123)`);
  });
  it("input and literal lengths compile", () => {
    expect(compile(`//@version=6
indicator("t")
len = input.int(10)
plot(ta.rci(close, len))
plot(ta.rci(close, 10))
`)).toEqual([]);
  });
});
