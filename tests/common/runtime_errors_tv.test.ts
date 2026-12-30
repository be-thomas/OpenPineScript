/**
 * Runtime errors TradingView raises that the engine used to let through. Synthetic scripts; the expected
 * text and bar come from the errors-stream captures and probes (dev-docs/tv-parity/_probes/errors-2026-12:
 * ordlimit-entry-every-bar, qty-zero-na; captures 51434bf3db, 4c8fd04077, fac25f4160, 3ff2506f6d,
 * c33a3908fa, 9fe32e162f, 8018730267, 6dc38e69a9, 5be093c38e, 862bbf5614, f85d4ad1c7, 14ef5055fd).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({
  time: Date.UTC(2020, 0, 1) + i * 86_400_000, open: 100, high: 101, low: 99, close: 100 + (i % 3), volume: 1,
}));

function run(src: string, n = 30, limit?: number) {
  const s = new Session();
  if (limit !== undefined) s.setOrderLimit(limit);
  // A runtime error on the dry bar is reported by compile(); the rest by runHistory().
  const c = s.compile(src);
  if (c.errors.length) return { errors: c.errors, barsProcessed: 0 };
  return s.runHistory(mk(n));
}
const msg = (r: any) => r.errors[0]?.message as string | undefined;

const flip = (v: number) => `//@version=${v}
strategy("S", initial_capital = 1000000)
if bar_index % 2 == 0
    strategy.entry("L", strategy.long, qty = 1)
else
    strategy.entry("S", strategy.short, qty = 1)
`;

describe("RE10138 order limit (set through Session.setOrderLimit)", () => {
  it("a reversal counts as one order: the limit is hit at the 3000th order, not at 1500", () => {
    // bar 0 opens, every later bar reverses: bar k is order k+1 when a reversal is one order.
    expect(msg(run(flip(4), 3100, 3000))).toBe("Maximum number of orders (3000) was reached.");
    expect(run(flip(4), 2990, 3000).errors).toEqual([]);
  });
  it("is not halted by two orders per reversal at the default 9000", () => {
    // 8872 reversal trades ran under 9000 on TradingView (51434bf3db); the old count (2 per reversal) halted at ~4500.
    expect(run(flip(4), 6000).errors).toEqual([]);
  });
});

describe("order placement checks", () => {
  const at5 = (q: string) => `//@version=5
strategy("S", initial_capital = 1000000)
if bar_index == 5
    strategy.entry("L", strategy.long, qty = ${q})
`;
  it("a negative qty errors on the placing bar (RE10024; a literal is a compile error from v5, see the vprobe_e tests)", () => {
    const r = run(at5("close * 0 - 1"));
    expect(msg(r)).toMatch(/^Invalid `qty` value \(-1\) in the `strategy.entry\(\)` call\./);
    expect(r.barsProcessed).toBeLessThanOrEqual(6);
  });
  it("qty = 0 is no error and places nothing", () => {
    expect(run(at5("0")).errors).toEqual([]);
  });
  it("qty = na takes the default size", () => {
    const r: any = run(at5("na"));
    expect(r.errors).toEqual([]);
    // probe qty-zero-na: the default size (1) is filled and the position is open at the end.
    expect(r.position.size).toBe(1);
  });
  it("an empty entry id errors (RE10131)", () => {
    const r = run(`//@version=5
strategy("S")
if bar_index == 0
    strategy.entry("", strategy.long)
`);
    expect(msg(r)).toBe("Entry id cannot be an empty string.");
  });
});

describe("ta length checks (RE10001 / RE10004)", () => {
  it("a length of 0 errors at bar 0", () => {
    const r = run(`//@version=5
indicator("x")
plot(ta.lowest(input.int(0)))
`);
    expect(msg(r)).toMatch(/Invalid value of the 'length' argument \(0\) in the ''lowest'' function\. It must be > 0\./);
  });
  it("an na length is RE10003", () => {
    expect(msg(run(`//@version=5
indicator("x")
plot(ta.sma(close, na))
`))).toBe("Invalid value of the 'length' argument in the ''sma'' function. It must not be na");
  });
  it("sma above 5000 errors", () => {
    expect(msg(run(`//@version=5
indicator("x")
plot(ta.sma(close, 7200))
`))).toBe("The 'sma' function references too many historical candles (7200), the limit is 5000.");
  });
});

describe("collection and loop limits", () => {
  it("v6 for ... by -1 errors (RE10021)", () => {
    expect(msg(run(`//@version=6
indicator("x")
if bar_index == 5
    for i = 3 to 2 by -1
        log.info("x")
plot(1)
`))).toBe("'step' in loop must be greater than zero.");
  });
  it("a map past 50000 pairs errors (RE10070)", () => {
    expect(msg(run(`//@version=6
indicator("x")
var m = map.new<int, int>()
for i = 0 to 9999
    m.put(bar_index * 10000 + i, 1)
plot(m.size())
`, 8))).toBe("A map cannot have more than 50000 key-value pairs. The current size is 50001.");
  });
  it("an array past 100000 elements errors (RE10043)", () => {
    expect(msg(run(`//@version=6
indicator("x")
var a = array.new_int()
for i = 0 to 19999
    a.push(i)
plot(a.size())
`, 8))).toBe("Array is too large. Maximum size is 100000.");
  });
});

describe("request, history and drawing limits", () => {
  it("more than 40 unique request.security calls are not capped at run time (plan limit, not copied)", () => {
    const r = run(`//@version=6
indicator("x")
float s = 0.0
for i = 1 to 41
    s += nz(request.security("BINANCE:BTCUSDT", str.tostring(i), close))
plot(s)
`);
    expect(r.errors).toEqual([]);
  });
  it("security rejects '4H' (RE10061)", () => {
    expect(msg(run(`//@version=5
indicator("x")
plot(request.security(syminfo.tickerid, "4H", close))
`))).toBe("Invalid value of the 'timeframe' argument ('4H') in the 'security' function.");
  });
  it("close[10001] errors (RE10007)", () => {
    expect(msg(run(`//@version=6
indicator("x")
plot(bar_index > 10000 ? close[bar_index] : na)
`, 10005))).toMatch(/It accepts a value between 0 and 10000\./);
  });
  it("a line more than 500 bars past the last bar errors (RE10020)", () => {
    expect(msg(run(`//@version=6
indicator("x", overlay=true)
if barstate.islast
    line.new(bar_index, close, bar_index + 501, close)
plot(close)
`))).toMatch(/cannot be drawn further than 500 bars into the future/);
  });
  it("a table cell outside the table errors (RE10040)", () => {
    expect(msg(run(`//@version=6
indicator("x", overlay=true)
var t = table.new(position.top_right, 2, 6)
if barstate.islast
    table.cell(t, 0, -1, "a")
plot(close)
`))).toBe("Row -1 is out of table bounds, number of rows is 6.");
  });
});
