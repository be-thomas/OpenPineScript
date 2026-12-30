/**
 * Trades stream 2026-12, items 7 and 8: version/time semantics and transpiler fixes. Every case is a
 * minimal synthetic script; the expected values come from TradingView captures of the real scripts
 * (named per case) and from the probes in _probes/trades-2026-12/.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);   // a UTC midnight
const bars = Array.from({ length: 72 }, (_, i) => ({
  time: T0 + i * H, open: 100 + i, high: 110 + i + (i % 7), low: 90 + i - (i % 5), close: 100 + ((i * i) % 13) + i, volume: 1000,
}));

function run(src: string, timeframe = "60"): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe, mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}
const col = (r: any, title: string): number[] => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const same = (a: number[], b: number[]) => expect(a.map((x) => (Number.isNaN(x) ? "na" : x))).toEqual(b.map((x) => (Number.isNaN(x) ? "na" : x)));

describe("item 7: time(tf) aligns to the higher-timeframe bar at v1-v4", () => {
  // TradingView captures: v3 443471a0 (`t[1] < t` on time("D") resets once a day, 4 trades) and
  // v4 bb7a0559 (`time("D") != time("D")[1]` fires once a day, 74 trades). NOT yet confirmed by the
  // probe timeD_v4.pine; the expected value is the exchange-session (UTC) midnight of the bar's day.
  it.each([1, 2, 3, 4])("v%i: time(\"D\") is the day's open on an hourly chart", (v) => {
    const r = run(`//@version=${v}\nstudy("t")\nplot(time("D"), "d")\nplot(time, "t")\n`);
    col(r, "d").forEach((d, i) => expect(d, `bar ${i}`).toBe(T0 + Math.floor(i / 24) * 24 * H));
  });
  it("v4: a new-day test fires once a day", () => {
    const r = run(`//@version=4\nstudy("t")\nplot(time("D") != time("D")[1] ? 1 : 0, "n")\n`);
    col(r, "n").forEach((n, i) => { if (i > 0) expect(n, `bar ${i}`).toBe(i % 24 === 0 ? 1 : 0); });
  });
});

describe("item 7: time(timeframe, bars_back) overload (v5)", () => {
  // chrono_utils predicts the next bar with `time(timeframe.period, -1 * n)` (the capture's scripts never
  // traded while the number was read as a session).
  it("a number in the session slot is bars_back", () => {
    const r = run(`//@version=5\nindicator("t")\nplot(time(timeframe.period, -1) - time, "next")\nplot(time(timeframe.period, 1) - time, "prev")\n`);
    expect(col(r, "next")[10]).toBe(H);
    expect(col(r, "prev")[10]).toBe(-H);
  });
});

describe("item 7: timestamp() past the JavaScript Date range", () => {
  // TV: `testStopYear = input(77777777)` as a stop date leaves every bar inside the window (ed7a41ba, v3).
  it("v3: timestamp(77777777, 11, 15, 0, 0) is a far-future instant", () => {
    const r = run(`//@version=3\nstudy("t")\nplot(timestamp(77777777, 11, 15, 0, 0) > time ? 1 : 0, "in")\n`);
    expect(col(r, "in")[5]).toBe(1);
  });
  it("counts the proleptic calendar exactly beyond year 275760", () => {
    const r = run(`//@version=5\nindicator("t")\nplot(timestamp("UTC", 275761, 1, 1, 0, 0), "ts")\nplot(timestamp("UTC", 2026, 1, 1, 0, 0), "now")\n`);
    expect(col(r, "ts")[0]).toBe(8.64e15 + 110 * 86400000);
    expect(col(r, "now")[0]).toBe(T0);
  });
});

describe("item 7: a fractional history offset is floored", () => {
  // v3 037689f2: the ZLWMA plot matches `close[2]` for `close[sqrt(8)]` to 2.9e-11, and offset 3 is 650 off.
  it("v3: close[sqrt(8)] == close[2]", () => {
    const r = run(`//@version=3\nstudy("t")\nplot(close[sqrt(8)], "f")\nplot(close[2], "i")\n`);
    same(col(r, "f"), col(r, "i"));
    expect(col(r, "f")[5]).toBe(bars[3].close);
  });
});

describe("item 8: security() through a user-function parameter and locals", () => {
  // v3 09c5e88f: `reso(exp, use, res) => use ? security(tickerid, res, exp) : exp` plotted the HTF series,
  // the engine the chart's.
  it("v3: a parameter also read outside the security expression is evaluated in the requested context", () => {
    const r = run(`//@version=3
study("t")
s = ema(close[1], 8)
reso(exp, use, res) => use ? security(tickerid, res, exp) : exp
plot(reso(s, true, "240"), "w")
plot(security(tickerid, "240", s), "direct")
plot(reso(s, false, "240"), "off")
plot(s, "chart")
`);
    same(col(r, "w"), col(r, "direct"));
    same(col(r, "off"), col(r, "chart"));
    expect(col(r, "w")).not.toEqual(col(r, "chart"));
  });
  // v5 5503e543: `getOHLCValues(length) => _h = ta.highest(length) ... request.security(tickerid, 'D', ...)`
  // plotted the daily highest(5); the engine read the chart's.
  it("v5: a function local read inside its security expression runs in the requested context", () => {
    const r = run(`//@version=5
indicator("t")
f(int len) =>
    _h = ta.highest(len)
    request.security(syminfo.tickerid, "240", _h)
plot(f(3), "local")
plot(request.security(syminfo.tickerid, "240", ta.highest(3)), "inline")
plot(ta.highest(3), "chart")
`);
    same(col(r, "local"), col(r, "inline"));
    expect(col(r, "local")).not.toEqual(col(r, "chart"));
  });
});

describe("item 8: a builtin getter shadowed by another function's parameter", () => {
  // v4 fab3d16a: `nyHour(hour) => ...` made every `hour` elsewhere read the never-assigned variable (717 trades on TV).
  it("v4: hour outside the function that takes a parameter named hour is the bar's hour", () => {
    const r = run(`//@version=4\nstudy("t")\nnyHour(hour) => (hour - 5) % 24\nplot(nyHour(hour), "ny")\nplot(hour, "h")\n`);
    col(r, "h").forEach((h, i) => expect(h).toBe(i % 24));
    col(r, "ny").forEach((h, i) => expect(h).toBe(((i % 24) - 5) % 24));
  });
});

describe("item 8: ta.crossover / ta.macd keyword names", () => {
  // v5 21eb8d99: `ta.crossover(source1 = a, source2 = b)` dropped both; v5 84464f19: `ta.macd(source =, fastlen =, ...)`.
  it("v5: crossover with source1/source2 keywords equals the positional call", () => {
    const r = run(`//@version=5\nindicator("t")\na = close\nb = ta.sma(close, 5)\nplot(ta.crossover(source1 = a, source2 = b) ? 1 : 0, "k")\nplot(ta.crossover(a, b) ? 1 : 0, "p")\n`);
    same(col(r, "k"), col(r, "p"));
    expect(col(r, "k").some((v) => v === 1)).toBe(true);
  });
  it("v4: crossover(x = a, y = b) still binds", () => {
    const r = run(`//@version=4\nstudy("t")\na = close\nb = sma(close, 5)\nplot(crossover(x = a, y = b) ? 1 : 0, "k")\nplot(crossover(a, b) ? 1 : 0, "p")\n`);
    same(col(r, "k"), col(r, "p"));
    expect(col(r, "k").some((v) => v === 1)).toBe(true);
  });
  it("v5: ta.macd with fastlen/slowlen/siglen keywords equals the positional call", () => {
    const r = run(`//@version=5\nindicator("t")\n[m, s, h] = ta.macd(source = close, fastlen = 3, slowlen = 6, siglen = 2)\n[m2, s2, h2] = ta.macd(close, 3, 6, 2)\nplot(m, "k")\nplot(m2, "p")\n`);
    same(col(r, "k"), col(r, "p"));
    expect(Number.isNaN(col(r, "k")[40])).toBe(false);
  });
});

describe("item 8: matrix.new(0, n) keeps its width", () => {
  // e9dd5fae: a monthly P&L table built with `matrix.new<float>(0, 12)` + add_row then set(r, 0, x).
  it("add_row on a 0x12 matrix adds a row of 12 na", () => {
    const r = run(`//@version=5\nindicator("t")\nvar m = matrix.new<float>(0, 12)\nif bar_index == 0\n    m.add_row()\n    m.set(0, 11, 5.0)\nplot(m.columns(), "c")\nplot(m.get(0, 11), "v")\n`);
    expect(col(r, "c")[3]).toBe(12);
    expect(col(r, "v")[3]).toBe(5);
  });
});

describe("item 8: the na string is the empty string", () => {
  // TV probes strna-v4-out, numna-v4-out, numna-v5-out, strna-v6b-out (v4/v5: `s == na` for an array element, `"" == na`, `na("")` are 1,
  // `"x" == na` is 0; numeric `x == na` stays 0).
  it.each([4, 5])("v%i: string comparisons with na", (v) => {
    const head = v === 4 ? 'study("t")' : 'indicator("t")';
    const r = run(`//@version=${v}\n${head}\na = array.new_string(2, na)\nplot("" == na ? 1 : 0, "e")\nplot("x" == na ? 1 : 0, "x")\nplot(array.get(a, 0) == na ? 1 : 0, "arr")\nplot(na("") ? 1 : 0, "naf")\nfloat f = 1.0\nplot(f == na ? 1 : 0, "num")\n`);
    expect([col(r, "e")[2], col(r, "x")[2], col(r, "arr")[2], col(r, "naf")[2], col(r, "num")[2]]).toEqual([1, 0, 1, 1, 0]);
  });
  // 9ef3206b: `request.security(tickerid, na, ...)` is the chart timeframe (662 trades on TV).
  it("v5: an na timeframe in request.security is the chart's", () => {
    const r = run(`//@version=5\nindicator("t")\nstring tf = na\nplot(request.security(syminfo.tickerid, tf, close), "sec")\nplot(close, "c")\n`);
    same(col(r, "sec"), col(r, "c"));
  });
});

describe("item 8: a let nested in a block stays block-scoped", () => {
  // v4 f3038aa0 (4 trades on TV): `position_count = 1` inside the `if` declared a block local; hoisted as a
  // `var` to the top of the enclosing function it shadowed the outer variable read in the `if` condition.
  it("v4: the if condition reads the outer variable", () => {
    const r = run(`//@version=4\nstudy("t")\nposition_count = 0\nf() =>\n    r = 0\n    if close > 0 and position_count == 0\n        position_count = 1\n        r := 1\n    r\nplot(f(), "r")\n`);
    expect(col(r, "r")[3]).toBe(1);
  });
});
