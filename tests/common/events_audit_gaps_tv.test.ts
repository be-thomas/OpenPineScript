/**
 * Six gaps from an audit of real user failures, each probed on TradingView
 * (BINANCE:BTCUSD 1m chart runs and compile checks, owner's probe scripts,
 * 2026-12-03). Evidence per item names the versions it covers; nothing is
 * extended to an unprobed version.
 *
 *   1 array.percentrank   v5 and v6 (v4 is a TradingView compile error).
 *                         [1,5,3,2,3] at 0,1,2,4 -> 0,100,75,75 (identical on
 *                         both); [1,na,3,2] at 2 -> 66.66666666666667.
 *      2026-12-05 (BINANCE:BTCUSDT 1D): a bad index stops the script on bar 0,
 *                         v5 and v6, function and method form: RE10045 "In
 *                         'array.percentrank()' function. Index 7 is out of
 *                         bounds, array size is 3." (index 7, v6) and "Index -1
 *                         ..." (v5 function form; v6 METHOD form a.percentrank(-1)),
 *                         so v6 negative indexing does not apply. A float literal
 *                         index is a compile error: v5 "Cannot call
 *                         'array.percentrank' with argument 'index'='1.5'. An
 *                         argument of 'literal float' type was used but a 'series
 *                         int' is expected." (v6 the same with double quotes).
 *   2 display.pine_screener  v6 compiles it (outputs carry display 16, and 18
 *                         with data_window); v5: "Undeclared identifier".
 *   3 `f(hz hz) => hz.LN.unshift(close); hz.LN.size()`  v5 and v6 compile and
 *                         run; the plotted size grows by one per bar.
 *   4 `Liq s` / `Setup s` in sibling ifs, then `s.kill()`  v5 and v6 compile
 *                         and run; plot 7501 = liqs.get(0).p after bumping.
 *   5 v6 `bool a` in a block vs another function's `float a` parameter:
 *                         compiles and runs on v5 and v6 (plot 1.0 at the end).
 *      2026-12-05, v6: `f(bool a) => na(a) ? 1 : 0` and the nz(a) form with
 *                         `plot(f(close > open))` are compile errors; the UNTYPED
 *                         `f(a) => na(a) ? 1 : 0` compiles.
 *   7 `float f(...) => ...` (a return type)  refused at v4, v5 and v6 by
 *                         TradingView (v5/v6 "'float' is not a valid method
 *                         keyword", v4 "Missing '=' at '('"), line 3 col 1.
 *   6 str.split in v4     `array.size(str.split("a,b,c", ","))` plots 3.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars = (n: number): Candle[] => Array.from({ length: n }, (_, i) => ({
  time: Date.UTC(2025, 0, 1, i), open: 10, high: 12, low: 9, close: 11 + i, volume: 1,
}));

function run(src: string, n = 3) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
  const c = s.compile(src);
  // A run-time error on the compile dry bar no longer fails compile(): it comes from runHistory.
  const r: any = c.errors.length ? null : s.runHistory(bars(n));
  return { errors: (r ? r.errors : c.errors).map((e: any) => e.message ?? String(e)), series: r ? r.series : [] };
}
const col = (r: ReturnType<typeof run>, t: string) =>
  r.series.find(x => x.title === t)!.data.map((d: any) => d.value);
const head = (v: number) => `//@version=${v}\n${v === 4 ? 'study("t")' : 'indicator("t")'}\n`;

describe.each([5, 6])("array.percentrank at v%i", v => {
  const src = head(v) + `a = array.from(1.0, 5.0, 3.0, 2.0, 3.0)
plot(array.percentrank(a, 0), "p0")
plot(array.percentrank(a, 1), "p1")
plot(array.percentrank(a, 2), "p2")
plot(a.percentrank(4), "p4")
b = array.from(1.0, na, 3.0, 2.0)
plot(array.percentrank(b, 2), "withna")
`;
  it("matches TradingView's values, function and method form", () => {
    const r = run(src, 1);
    expect(r.errors).toEqual([]);
    expect(col(r, "p0")).toEqual([0]);
    expect(col(r, "p1")).toEqual([100]);
    expect(col(r, "p2")).toEqual([75]);
    expect(col(r, "p4")).toEqual([75]);
  });
  it("na elements count in the denominator: [1,na,3,2] at 2 is 66.6667", () => {
    expect(col(run(src, 1), "withna")[0]).toBeCloseTo(66.66666666666667, 12);
  });
});

describe("array.percentrank is not v4", () => {
  it("is refused at v4, as TradingView refuses it", () => {
    const r = run(head(4) + "plot(array.percentrank(array.from(1.0, 2.0), 0))\n");
    expect(r.errors.join("\n")).toMatch(/percentrank.*not available in Pine Script v4/);
  });
});

describe("display.pine_screener", () => {
  const body = `plot(display.pine_screener, "s")
plot(close, "c", display = display.data_window + display.pine_screener)
plot(open, "o", display = display.pine_screener)
`;
  it("v6 compiles it; the plots still carry their values", () => {
    const r = run(head(6) + body, 2);
    expect(r.errors).toEqual([]);
    expect(col(r, "s")).toEqual([16, 16]);
    expect(col(r, "c")).toEqual([11, 12]);
    expect(col(r, "o")).toEqual([10, 10]);
  });
  it("v5 refuses it: TradingView says Undeclared identifier", () => {
    const r = run(head(5) + body, 2);
    expect(r.errors.join("\n")).toMatch(/display\.pine_screener/);
  });
});

describe.each([5, 6])("a parameter named like its type, v%i", v => {
  const src = head(v) + `type hz
    array<float> LN
f(hz hz) =>
    hz.LN.unshift(close)
    hz.LN.size()
var h = hz.new(array.new<float>())
plot(f(h), "n")
plot(hz.new(array.new<float>()).LN.size(), "fresh")
`;
  it("the name is the parameter inside the body: the array grows by one per bar", () => {
    const r = run(src, 4);
    expect(r.errors).toEqual([]);
    expect(col(r, "n")).toEqual([1, 2, 3, 4]);
  });
  it("hz.new still builds the type", () => {
    expect(col(run(src, 2), "fresh")).toEqual([0, 0]);
  });
});

describe.each([5, 6])("sibling blocks declaring one name with different types, v%i", v => {
  const src = head(v) + `type Liq
    float p
type Setup
    float e
method kill(Setup s) =>
    s.e := na
var liqs = array.from(Liq.new(1.0))
var setups = array.from(Setup.new(2.0))
if bar_index % 2 == 0
    Liq s = liqs.get(0)
    s.p += 1
if bar_index % 2 == 1
    Setup s = setups.get(0)
    s.kill()
plot(liqs.get(0).p, "p")
plot(na(setups.get(0).e) ? 1 : 0, "killed")
`;
  it("each block's local keeps its own type: p is bumped on even bars, e is cleared on odd", () => {
    const r = run(src, 5);
    expect(r.errors).toEqual([]);
    // TradingView plotted 7500, 7500, 7501, ... : +1 on every even bar_index.
    expect(col(r, "p")).toEqual([2, 2, 3, 3, 4]);
    expect(col(r, "killed")).toEqual([0, 1, 1, 1, 1]);
  });
});

describe.each([5, 6])("a block's bool does not leak into a function parameter, v%i", v => {
  const src = head(v) + `f_gt(float a, float b) => not na(a) and not na(b) and a > b
x = f_gt(close, open)
if bar_index > 5
    bool a = close > close[1]
    x := x and a
plot(x ? 1 : 0, "x")
`;
  it("compiles and runs (close rises, so x ends at 1)", () => {
    const r = run(src, 8);
    expect(r.errors).toEqual([]);
    expect(col(r, "x").at(-1)).toBe(1);
  });
});

describe("v6 na()/nz() on a function parameter", () => {
  const call = (def: string) => run(head(6) + def + "\nplot(f(close > open))\n");
  it("refuses na() of a typed bool parameter", () => {
    expect(call("f(bool a) => na(a) ? 1 : 0").errors.join("\n")).toMatch(/Cannot call "na" with argument "x"="a"\. .*"simple float"  is expected/);
  });
  it("refuses nz() of a typed bool parameter", () => {
    expect(call("f(bool a) => nz(a) ? 1 : 0").errors.join("\n")).toMatch(/Cannot call "nz" with argument "source"="a"\. .*"simple int"  is expected/);
  });
  it("allows na() of an untyped parameter (TradingView compiles it)", () => {
    expect(call("f(a) => na(a) ? 1 : 0").errors).toEqual([]);
  });
});

describe("v6 still refuses na() on a script-scope bool", () => {
  it("a bool variable", () => {
    const r = run(head(6) + "b = close > open\nplot(na(b) ? 1 : 0)\n");
    expect(r.errors.join("\n")).toMatch(/Cannot call "na" with argument "x"="b"\. .*"simple float"  is expected/);
  });
});

describe("str.split at v4", () => {
  it("returns an array that array.size and array.get read (TradingView: 3)", () => {
    const r = run(head(4) + `a = str.split("a,b,c", ",")
plot(array.size(a), "n")
plot(array.get(a, 1) == "b" ? 1 : 0, "mid")
`, 2);
    expect(r.errors).toEqual([]);
    expect(col(r, "n")).toEqual([3, 3]);
    expect(col(r, "mid")).toEqual([1, 1]);
  });
  it("v3 keeps refusing it", () => {
    const r = run('//@version=3\nstudy("t")\nx = str.split("a", ",")\nplot(close)\n');
    expect(r.errors.join("\n")).toMatch(/not available in Pine Script v3/);
  });
});

describe.each([4, 5, 6])("a function declared with a return type, v%i", v => {
  it("is refused at line 3 with a message naming the type keyword", () => {
    const r = run(head(v) + "float nearEdge(float t, float b, bool s) => s ? b : t\nplot(nearEdge(high, low, close > open))\n");
    expect(r.errors.join("\n")).toMatch(/@L3:C0.*can't declare a return type: remove 'float' before 'nearEdge'/);
  });
  it("typed variables, typed parameters and untyped functions are unaffected", () => {
    const r = run(head(v) + `float px = close
nearEdge(${v === 4 ? "t, b, s" : "float t, float b, bool s"}) => s ? b : t
plot(nearEdge(px, low, true), "n")
`, 1);
    expect(r.errors).toEqual([]);
    expect(col(r, "n")).toEqual([9]);
  });
});

describe.each([5, 6])("a method declaration still works, v%i", v => {
  it("method with typed receiver", () => {
    const r = run(head(v) + `method twice(float x) => x * 2
float v = 11.0
plot(v.twice(), "n")
`, 1);
    expect(r.errors).toEqual([]);
    expect(col(r, "n")).toEqual([22]);
  });
});

describe.each([5, 6])("array.percentrank index checks at v%i", v => {
  const qq = v === 5 ? "'" : '"';
  const floatMsg = `Cannot call ${qq}array.percentrank${qq} with argument ${qq}index${qq}=${qq}1.5${qq}. ` +
    `An argument of ${qq}literal float${qq} type was used but a ${qq}series int${qq}${v === 5 ? " " : "  "}is expected.`;
  const prog = (body: string) => head(v) + `a = array.from(1.0, 5.0, 3.0)\nplot(${body})\n`;
  // A runtime error surfaces in the session's error list (phase "runtime").
  const runErr = (body: string) => run(prog(body), 1).errors;
  it("stops the script on an index past the end", () => {
    expect(runErr("array.percentrank(a, 7)")).toEqual(["In 'array.percentrank()' function. Index 7 is out of bounds, array size is 3."]);
  });
  it("does not apply negative indexing, function form", () => {
    expect(runErr("array.percentrank(a, -1)")).toEqual(["In 'array.percentrank()' function. Index -1 is out of bounds, array size is 3."]);
  });
  it("does not apply negative indexing, method form", () => {
    expect(runErr("a.percentrank(-1)")).toEqual(["In 'array.percentrank()' function. Index -1 is out of bounds, array size is 3."]);
  });
  it("refuses a float literal index, function form", () => {
    expect(run(prog("array.percentrank(a, 1.5)")).errors.join("\n")).toContain(floatMsg);
  });
  it("refuses a float literal index, method form (same text as the function form, TV vprobe-plots3 ce3/pr*_method)", () => {
    expect(run(prog("a.percentrank(1.5)")).errors.join("\n")).toContain(floatMsg);
  });
  // TV columns 1-based: v6 fn L4:C27 and method L4:C20 (at the argument); v5 L4:C5 (at the call).
  it.each([
    ["array.percentrank(a, 1.5)", v === 5 ? 5 : 26],
    ["a.percentrank(1.5)", v === 5 ? 5 : 19],
  ])("reports %s at column %i", (body, col) => {
    expect(run(prog(body)).errors.join("\n")).toContain(`@L4:C${col}:`);
  });
});
