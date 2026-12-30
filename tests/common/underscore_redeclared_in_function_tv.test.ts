/**
 * `_` declared twice in one block inside a function compiles, as TradingView's does.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e1 f-under v1-v6, h2-underfn v4-v6):
 * `int _ = xs.shift()` twice in an `if` body inside a function runs, and the array ends at 2 elements (8 to start,
 * two shifts per bar while more than 3); at script scope and in a script-level `if` the same holds (f-under: v4
 * size 1, v5 and v6 size 2). The engine refused the function case: "Identifier 'opsv2__' has already been declared".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 10 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function last(src: string, title: string): number {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r.series.find((p: any) => p.title === title).data.at(-1).value;
}

describe("'_' declared twice in a function's block", () => {
  it.each([4, 5, 6])("v%i", (v) => {
    const fn = v === 4
      ? `f(xs) =>\n    if array.size(xs) > 3\n        int _ = array.shift(xs)\n        int _ = array.shift(xs)\n    array.size(xs)`
      : `f(array<int> xs) =>\n    if xs.size() > 3\n        int _ = xs.shift()\n        int _ = xs.shift()\n    xs.size()`;
    expect(last(`//@version=${v}
${v === 4 ? "study" : "indicator"}("r3a e1 underfn2 v${v}")
var a = array.from(1, 2, 3, 4, 5, 6, 7, 8)
${fn}
n = f(a)
plot(n, title="n")
`, "n")).toBe(2);
  });
});
