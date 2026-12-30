/**
 * `input(21, defval = 20)`: a call that gives `defval` both by position and by name takes the positional value.
 *
 * TradingView, v1 to v5 (_probes/r3s-2026-12/dupdef, BINANCE:BTCUSDT 1h): `x = input(21, defval = 20)` plots 21 and
 * `y = input(5, title = "y", defval = 7)` plots 5; v6 refuses to compile the call. The engine let the keyword
 * overwrite the position (20 and 7), and strategies written that way (Noro's, e.g. 26c70ded, 6c1934fb) ran with other
 * lengths than TradingView's.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

describe.each([1, 2, 3, 4, 5])("v%i: input() given defval twice", (v) => {
  it("takes the positional value", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    const decl = v <= 4 ? "study" : "indicator";
    const c: any = s.compile(`//@version=${v}\n${decl}("t")\nx = input(21, defval = 20)\ny = input(5, title = "y", defval = 7)\nplot(x, title = "x")\nplot(y, title = "y")\n`);
    expect(c.errors ?? []).toEqual([]);
    s.runHistory([{ time: 1798070400000, open: 1, high: 1, low: 1, close: 1, volume: 1 }]);
    const out: any = s.render();
    expect(out.series.map((p: any) => [p.title, p.data[0].value])).toEqual([["x", 21], ["y", 5]]);
  });
});
