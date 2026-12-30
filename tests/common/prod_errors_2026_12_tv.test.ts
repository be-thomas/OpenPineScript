/**
 * Compile errors Zeal Terminal users hit in production (2026-11-14 → 12-12)
 * where TradingView's compiler disagreed with the engine. Each case was checked
 * with TradingView's compile endpoint on 2026-12-13 at the versions named in its
 * `describe.each` (the endpoint accepts v5 and v6 only); nothing is extended to
 * an unprobed version.
 *
 *   1 A switch arm `upBar and (a or b) => 1` compiles (v5, v6). The return-type
 *     guard (`float f(…) =>`) read `upBar` as a type and `and` as a name.
 *   2 `bool b` in one block and `for b = 0 to 3 … b * 2` in another compiles
 *     (v5, v6); so does `na(swL)` for a destructured float `swL` while a sibling
 *     block declares `bool swL` (v6). A local bool no longer taints the name.
 *   3 `res := timeframe.period` then `request.security_lower_tf(syminfo.tickerid,
 *     res, close)` compiles (v5, v6): the mutable rule is the expression's only.
 *   4 A script with nothing but its version line: "Script doesn't contain any
 *     statements" (v5, v6). It used to compile, then runHistory threw
 *     "compile() first".
 *   5 Plain input() refuses `type=` and `minval`/`maxval`/`step` (v5, v6), with
 *     TradingView's text (v5 single quotes, v6 double). The `type=input.timeframe`
 *     form compiled and put a function in `inputs`, which the app could not post.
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
  return { errors: c.errors.map((e: any) => e.message ?? String(e)), series: c.errors.length ? [] : s.runHistory(bars(n)).series };
}
const col = (r: ReturnType<typeof run>, t: string) =>
  r.series.find(x => x.title === t)!.data.map((d: any) => d.value);
const head = (v: number) => `//@version=${v}\nindicator("t")\n`;

describe.each([5, 6])("a switch arm that starts `name and (`, v%i", v => {
  it("is an arm, not a function with a return type", () => {
    const r = run(head(v) + `upBar = close > open
downBar = close < open
wide = high - low > 100
result = switch
    upBar and (close > hl2 or wide) => 1
    downBar or (close < hl2 and wide) => 2
    => 3
plot(result, "r")
`);
    expect(r.errors).toEqual([]);
    // close 11+i > open 10 and > hl2 10.5: the first arm on every bar.
    expect(col(r, "r")).toEqual([1, 1, 1]);
  });
  it("a real return type is still refused", () => {
    const r = run(head(v) + "float nearEdge(float t, float b, bool s) => s ? b : t\nplot(nearEdge(high, low, true))\n");
    expect(r.errors.join("\n")).toMatch(/can't declare a return type: remove 'float' before 'nearEdge'/);
  });
});

describe.each([5, 6])("a name that is a bool in one block only, v%i", v => {
  it("is a number in a sibling block's loop", () => {
    const r = run(head(v) + `float acc = 0.0
if close > open
    bool b = high > low
    acc := b ? 1 : 0
if bar_index > 0
    for b = 0 to 3
        acc += b * 2
plot(acc, "acc")
`);
    expect(r.errors).toEqual([]);
    expect(col(r, "acc")).toEqual([1, 13, 13]);
  });
  it("a bool at script scope is still refused in arithmetic", () => {
    const r = run(head(v) + "b = close > open\nplot(b * 2)\n");
    expect(r.errors.join("\n")).toMatch(/cannot use a bool as an operand of '\*'/);
  });
});

describe("na() of a destructured float named like a block's bool, v6", () => {
  it("compiles and reads the float", () => {
    const r = run(head(6) + `f() => [close, bar_index]
[swL, swB] = f()
float out = na
if not na(swL)
    out := swL
if barstate.islast
    for i = 0 to 1
        bool swL = i > 0 and close > open
        label.new(bar_index, high, swL ? "a" : "b")
plot(out, "out")
`);
    expect(r.errors).toEqual([]);
    expect(col(r, "out")).toEqual([11, 12, 13]);
  });
  it("na() of a script-scope bool is still refused", () => {
    const r = run(head(6) + "b = close > open\nplot(na(b) ? 1 : 0)\n");
    expect(r.errors.join("\n")).toMatch(/Cannot call "na" with argument "x"="b". .*"simple float"  is expected/);
  });
});

describe.each([5, 6])("request.security_lower_tf with a reassigned timeframe, v%i", v => {
  it("compiles", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
    const c = s.compile(head(v) + `res = input.timeframe("1")
if timeframe.in_seconds(res) > timeframe.in_seconds()
    res := timeframe.period
arr = request.security_lower_tf(syminfo.tickerid, res, close)
plot(array.size(arr))
`);
    expect(c.errors).toEqual([]);
  });
  it("a reassigned variable as the expression keeps its old rule", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
    const c = s.compile(head(v) + `s = close
s := s * 2
arr = request.security_lower_tf(syminfo.tickerid, "1", s)
plot(array.size(arr))
`);
    expect(c.errors.map(e => e.message).join("\n")).toMatch(/cannot use mutable variable 's'/);
  });
});

describe.each([5, 6])("a script with no statements, v%i", v => {
  it.each([`//@version=${v}\n`, `//@version=${v}\n// only a comment\n`])("is TradingView's error, not a crash later", src => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
    const c = s.compile(src);
    expect(c.errors.map(e => e.message)).toEqual(["Script doesn't contain any statements"]);
  });
});

describe.each([5, 6])("plain input() arguments TradingView refuses, v%i", v => {
  const qq = v === 5 ? "'" : '"';
  it("type=", () => {
    const r = run(head(v) + 'r = input(title="TF", type=input.timeframe, defval="D")\nplot(close)\n');
    expect(r.errors.join("\n")).toContain(`@L3:C4: The ${qq}input${qq} function does not have an argument with the name ${qq}type${qq}`);
  });
  it.each(["minval=1", "maxval=9", "step=.5"])("%s", arg => {
    const r = run(head(v) + `n = input(5, ${arg})\nplot(close + n)\n`);
    expect(r.errors.join("\n")).toContain(
      `@L3:C4: The arguments ${qq}maxval${qq}, ${qq}minval${qq}, and ${qq}step${qq} cannot be used with the input() function.`);
  });
  it("input(5, \"title\") still compiles", () => {
    const r = run(head(v) + 'n = input(5, "Length")\nplot(close + n, "p")\n');
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([16, 17, 18]);
  });
});

// 6 Two methods whose parameters differ only in qualifier (`simple string` /
//   `string`) compile on TradingView (v5, v6; jason5480/signal_datagram/5 does
//   it). Accepted whatever the bodies: a call picks by the argument's qualifier
//   (vprobe-open-2026-12 d8_meth).
describe.each([5, 6])("a method repeated with only a qualifier changed, v%i", v => {
  const src = (second: string) => head(v) + `type Foo
    float v = 1
method m(Foo this, simple string name) =>
    this.v + str.length(name)
method m(Foo this, string name) =>
    ${second}
f = Foo.new(close)
plot(f.m("abc"), "p")
`;
  it("compiles when the bodies are the same", () => {
    const r = run(src("this.v + str.length(name)"));
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([14, 15, 16]);
  });
  it("compiles when they differ too: a call picks by the argument's qualifier", () => {
    // TradingView, vprobe-open-2026-12 d8_meth_v5/v6: both declarations compile and a const argument takes the
    // `simple` overload (it was refused here before, when only the same-body case was known).
    const r = run(src("this.v * 2"));
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([14, 15, 16]);
  });
});

describe.each([5, 6])("a method repeated with a different parameter default, v%i", v => {
  const src = (d1: string, q2: string, d2: string) => head(v) + `type Foo
    float v = 1
method m(Foo this, simple string name = "${d1}") =>
    this.v + str.length(name)
method m(Foo this, ${q2}string name = "${d2}") =>
    this.v + str.length(name)
f = Foo.new(close)
plot(f.m(), "p")
`;
  it("is still refused when the defaults differ", () => {
    expect(run(src("ab", "", "abcd")).errors.join("\n")).toMatch(/method 'm' is already defined/);
  });
  it("is accepted when only the qualifier differs", () => {
    const r = run(src("ab", "", "ab"));
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([13, 14, 15]);
  });
});

// Review of PR #40: a v6 if/switch with no else yields false for a bool tail,
// even when a function parameter or local reuses the script bool's name.
// Checked on TradingView (BINANCE:BTCUSDT 1h): eqfalse = 1 on every bar for both;
// v5/v4 give na there instead. `f(true)`, not `f(1)`: v6 refuses an int argument
// for a parameter used as a bool (CE10123).
describe("if/switch fallthrough with a name shared with a script bool, v6", () => {
  it("if: a function parameter of the same name", () => {
    const src = head(6) + `bool flag = close > open
f(flag) => flag ? 1 : 0
x = if close > 100000
    flag
plot(x == false ? 1 : 2, "eqfalse")
plot(f(true), "f")
`;
    const r = run(src);
    expect(r.errors).toEqual([]);
    expect(col(r, "eqfalse")).toEqual([1, 1, 1]);
    expect(col(r, "f")).toEqual([1, 1, 1]);
  });
  it("switch with no default: a function local of the same name", () => {
    const src = head(6) + `bool flag = close > open
g(float a) =>
    flag = a * 2.0
    flag > 0 ? 1 : 0
x = switch
    close > 100000 => flag
plot(x == false ? 1 : 2, "eqfalse")
plot(g(1), "g")
`;
    const r = run(src);
    expect(r.errors).toEqual([]);
    expect(col(r, "eqfalse")).toEqual([1, 1, 1]);
    expect(col(r, "g")).toEqual([1, 1, 1]);
  });
});

// 7 Declarations (v5, v6 compile checks): a second `x = …` in the same scope is
//   "'x' is already defined" (v6 "\"x\""), and `:=`/`+=` on a variable declared
//   outside a function body is "Cannot modify global variable 'g' in function".
//   Allowed: the same name in sibling blocks or two `for` loops, a local that
//   shadows a global, a function and a variable of the same name, a global
//   object's field or array changed from a function.
describe.each([5, 6])("declaration rules, v%i", v => {
  const qq = v === 5 ? "'" : '"';
  it("a second declaration in the same scope", () => {
    expect(run(head(v) + "x = 1\nx = 2\nplot(x)\n").errors.join("\n")).toContain(`@L4:C0: ${qq}x${qq} is already defined`);
  });
  it.each([["g := 1"], ["g += 1"]])("%s on a global inside a function", stmt => {
    const r = run(head(v) + `var int g = 0\nf() =>\n    ${stmt}\n    g\nplot(f())\n`);
    expect(r.errors.join("\n")).toContain(`@L5:C4: Cannot modify global variable ${qq}g${qq} in function`);
  });
  it("what TradingView allows still runs", () => {
    const r = run(head(v) + `type P
    float v = 0
var p = P.new()
var a = array.new_float()
x = 1.0
f() =>
    x = 2.0
    x := x + 1
    p.v := 1
    a.push(1)
    x
cr(y) => y * 2
cr = cr(close)
float s = 0
for i = 0 to 1
    s += i
for i = 0 to 2
    s += i
if close > open
    y = 1
    s += y
else
    y = 2
    s += y
plot(f() + x + p.v + s + cr, "p")
`);
    expect(r.errors).toEqual([]);
    // f() = 3, x = 1, p.v = 1, s = 1 + 3 + 1, cr = 2 * close
    expect(col(r, "p")).toEqual([10 + 22, 10 + 24, 10 + 26]);
  });
});

// 8 A name declared `float` in one block and `bool` in a sibling one: `not adjacent`
//   in the bool block compiles on TradingView (v6). No type is proved for it.
describe("a name typed differently in sibling blocks, v6", () => {
  it("is not read as a float condition", () => {
    const r = run(head(6) + `float out = 0
if close > 12
    float adjacent = high - low
    out := adjacent
else
    bool adjacent = close > open
    if not adjacent
        out := -1
plot(out, "o")
`);
    expect(r.errors).toEqual([]);
    expect(col(r, "o")).toEqual([0, 0, 3]);
  });
});
