/**
 * The `?:` operator's compile rules TradingView showed v1 to v6 (probes dev-docs/tv-parity/_probes/vprobe-final3-2026-12 ce/ ce2/,
 * BINANCE:BTCUSDT 1h). Synthetic scripts; the expected texts are TradingView's.
 *   v1-v3  the string overloads are only (bool, string, string): refused are a string beside `na`, a string beside a number,
 *          and two strings under a SERIES condition; the text names each argument by kind and does not end with `;`
 *   v4-v6  a string beside a number is refused (one line, blamed argument per the probes)
 *   v6     `na` or a number as the condition is refused with TradingView's CE10123 text
 * And nothing valid is refused: a name's kind is used only when it holds for the whole script.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const OVL1 = "?:(bool, integer, integer) => integer; ?:(bool, float, float) => float; ?:(bool, series, series) => series; ?:(bool, series__color, series__color) => series__color; ?:(bool, bool, bool) => bool; ?:(bool, string, string) => string; ?:(series__bool, integer, integer) => series__integer; ?:(series__bool, float, float) => series; ?:(series__bool, series, series) => series; ?:(series__bool, series__color, series__color) => series__color; ?:(series__bool, bool, bool) => series__bool; ?:(float, integer, integer) => integer; ?:(float, float, float) => float; ?:(float, series, series) => series; ?:(float, series__color, series__color) => series__color; ?:(float, bool, bool) => bool; ?:(float, string, string) => string; ?:(series, integer, integer) => series__integer; ?:(series, float, float) => series; ?:(series, series, series) => series; ?:(series, series__color, series__color) => series__color; ?:(series, bool, bool) => series__bool";
const OVL2 = "?:(bool, bool, bool) => bool; ?:(bool, integer, integer) => integer; ?:(bool, float, float) => float; ?:(bool, color, color) => color; ?:(bool, series, series) => series; ?:(bool, series[integer], series[integer]) => series[integer]; ?:(bool, series[color], series[color]) => series[color]; ?:(bool, string, string) => string; ?:(const bool, const bool, const bool) => const bool; ?:(const bool, const integer, const integer) => const integer; ?:(const bool, const float, const float) => const float; ?:(const bool, const string, const string) => const string; ?:(const bool, const color, const color) => const color; ?:(series[bool], bool, bool) => series[bool]; ?:(series[bool], integer, integer) => series[integer]; ?:(series[bool], float, float) => series; ?:(series[bool], color, color) => series[color]; ?:(series[bool], series[integer], series[integer]) => series[integer]; ?:(series[bool], series[color], series[color]) => series[color]; ?:(series[bool], series[bool], series[bool]) => series[bool]; ?:(series[bool], series, series) => series";

const compile = (v: number, body: string): string[] => {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  const head = `//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n`;
  return s.compile(`${head}${body}\nplot(close)\n`).errors.map((e: any) => (e.message as string).replace(/^Pine Script v\d Error at @L\d+:C\d+: /, ""));
};
const input = (v: number, d: string) => v >= 5 ? `input.${d === "true" ? "bool" : "string"}(${d})` : `input(${d})`;
const overload = (v: number, args: string) => `${v === 1 ? "Error: " : ""}Cannot call \`operator ?:\` with arguments (${args}); available overloads: ${v === 3 ? OVL2 : OVL1}`;
const tos = (v: number) => (v >= 5 ? "str.tostring" : "tostring");
const nVar = (v: number) => (v < 4 ? "n" : "bar_index");

describe("v1-v3: string branches under a series condition are refused", () => {
  for (const v of [1, 2, 3]) {
    const ser = v === 3 ? "series[bool]" : "series__bool";
    const lit = v === 3 ? "literal string" : "literal__string";
    const str = "string";
    const cstr = v === 3 ? "const string" : "string";
    it(`v${v}`, () => {
      expect(compile(v, `s = close > open ? "a" : "b"`)).toEqual([overload(v, `${ser}, ${lit}, ${lit}`)]);
      expect(compile(v, `t = "b"\ns = close > open ? "a" : t`)).toEqual([overload(v, `${ser}, ${lit}, ${cstr}`)]);
      expect(compile(v, `s = close > open ? "a" : tostring(close)`)).toEqual([overload(v, `${ser}, ${lit}, ${str}`)]);
      expect(compile(v, `s = ${nVar(v) === "n" ? "n" : "bar_index"} ? "a" : "b"`)).toEqual(v === 3 ? [overload(v, `series, ${lit}, ${lit}`)] : [overload(v, `series, ${lit}, ${lit}`)]);
      expect(compile(v, `b = ${input(v, "true")}\ns = b ? (close > open ? "a" : "b") : "c"`)).toEqual([overload(v, `${ser}, ${lit}, ${lit}`)]);
      expect(compile(v, `s = "x" + (close > open ? "a" : "b")`)).toEqual([overload(v, `${ser}, ${lit}, ${lit}`)]);
    });
    it(`v${v}: a condition held in a name bound to a series bool`, () => {
      expect(compile(v, `up = close > open\ns = up ? "a" : "b"`)).toEqual([overload(v, `${ser}, ${lit}, ${lit}`)]);
    });
  }
});

describe("v1-v3: a string beside na or a number is refused, the condition spelled by its kind", () => {
  const kinds = (v: number): Array<[string, string, string]> => v === 3
    ? [["true", "", "literal bool"], ["b", "b = true", "const bool"], ["b", `b = ${input(v, "true")}`, "bool"], ["close > open", "", "series[bool]"], ["n", "", "series"], ["1", "", "literal integer"], ["na", "", "na"]]
    : [["true", "", "literal__bool"], ["b", "b = true", "bool"], ["b", `b = ${input(v, "true")}`, "bool"], ["close > open", "", "series__bool"], ["n", "", "series"], ["1", "", "literal__integer"], ["na", "", "na"]];
  for (const v of [1, 2, 3]) {
    const lit = v === 3 ? "literal string" : "literal__string";
    it(`v${v}: string beside na`, () => {
      for (const [cond, pre, spelled] of kinds(v)) {
        expect(compile(v, `${pre}\ns = ${cond} ? "a" : na`)).toEqual([overload(v, `${spelled}, ${lit}, na`)]);
      }
      expect(compile(v, `s = true ? na : "b"`)).toEqual([overload(v, `${v === 3 ? "literal bool" : "literal__bool"}, na, ${lit}`)]);
      expect(compile(v, `s = close > open ? na : "b"`)).toEqual([overload(v, `${v === 3 ? "series[bool]" : "series__bool"}, na, ${lit}`)]);
    });
    it(`v${v}: string beside a number`, () => {
      const int = v === 3 ? "literal integer" : "literal__integer";
      expect(compile(v, `s = true ? "a" : 1`)).toEqual([overload(v, `${v === 3 ? "literal bool" : "literal__bool"}, ${lit}, ${int}`)]);
      expect(compile(v, `s = true ? 1 : "a"`)).toEqual([overload(v, `${v === 3 ? "literal bool" : "literal__bool"}, ${int}, ${lit}`)]);
      expect(compile(v, `s = close > open ? "a" : close`)).toEqual([overload(v, `${v === 3 ? "series[bool]" : "series__bool"}, ${lit}, series`)]);
      expect(compile(v, `t = "b"\ns = true ? t : 1`)).toEqual([overload(v, `${v === 3 ? "literal bool" : "literal__bool"}, ${v === 3 ? "const string" : "string"}, ${int}`)]);
      expect(compile(v, `s = 1 ? "a" : 1`)).toEqual([overload(v, `${int}, ${lit}, ${int}`)]);
    });
    it(`v${v}: the refusal text does not end with ';'`, () => {
      expect(compile(v, `e = ""\nplot(e == na ? 1 : 0)`)[0]).not.toMatch(/;$/);
      expect(compile(v, `s = true ? "a" : na`)[0]).not.toMatch(/;$/);
    });
  }
});

describe("v1-v3: valid string ternaries still compile", () => {
  for (const v of [1, 2, 3]) {
    it(`v${v}: literal, const and input conditions, numbers under a series condition`, () => {
      expect(compile(v, `s = true ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `b = true\ns = b ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `b = ${input(v, "true")}\ns = b ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `b = ${input(v, "true")}\nt = "b"\ns = b ? "a" : t`)).toEqual([]);
      expect(compile(v, `b = ${input(v, "true")}\ns = b ? "a" : tostring(close)`)).toEqual([]);
      expect(compile(v, `s = 1 ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `s = 0 ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `s = na ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `s = "x" + (true ? "a" : "b")`)).toEqual([]);
      expect(compile(v, `s = close > open ? 1 : 2`)).toEqual([]);
      expect(compile(v, `s = ${nVar(v)} ? 1 : 2`)).toEqual([]);
      expect(compile(v, `x = close > open ? na : 1\nplot(na(x) ? 1 : 0)`)).toEqual([]);
    });
    it(`v${v}: a name's kind is used only when it holds for the whole script`, () => {
      // `t` is a string in one block and a number in the other: nothing is known about it at the ternary.
      if (v >= 2) expect(compile(v, `if close > open\n    t = "a"\n    z = close > open ? t : "b"\nelse\n    t = 1\n    z = close > open ? t : 2`)).toEqual([]);
      // `c` is a series bool at the top and a string in a function: the function's own `c` says nothing about the script's.
      expect(compile(v, `f(c) => close > open ? c : c\nplot(f(close))\ns = true ? "a" : "b"`)).toEqual([]);
      // parameters are unknown
      expect(compile(v, `f(p) => close > open ? p : "b"\nplot(close)`)).toEqual([]);
      expect(compile(v, `f(c) => c ? "a" : "b"\nplot(close)`)).toEqual([]);
      // a reassigned number is not provable
      if (v >= 2) expect(compile(v, `k = 1\nk := 2\ns = true ? "a" : k`)).toEqual([]);
    });
  }
});

describe("v4-v6: a string beside a number is refused", () => {
  const line = (v: number, arg: string, kind: string, repr: string, expected: string): string => {
    const a = v === 4 ? arg.replace(/\d/, d => String(+d + 1)) : arg;
    if (v === 4) return `Cannot call 'operator ?:' with '${a}'=${kind}. The argument should be of type: ${expected}`;
    const k = kind.replace("integer", "int");
    if (v === 5) return `Cannot call 'operator ?:' with argument '${a}'='${repr}'. An argument of '${k}' type was used but a '${expected}' is expected.`;
    return `Cannot call "operator ?:" with argument "${a}"="${repr}". An argument of "${k}" type was used but a "${expected}"  is expected.(CE10123)`;
  };
  const E = (v: number, v4: string, v5: string) => (v === 4 ? v4 : v5);
  for (const v of [4, 5, 6]) {
    it(`v${v}`, () => {
      const inp = v >= 5 ? "input.bool(true)" : "input(true)";
      expect(compile(v, `s = true ? "a" : 1`)).toEqual([line(v, "expr1", "literal string", "a", E(v, "const integer", "const int"))]);
      expect(compile(v, `b = true\ns = b ? "a" : 1`)).toEqual([line(v, "expr1", "literal string", "a", E(v, "const integer", "const int"))]);
      expect(compile(v, `b = ${inp}\ns = b ? "a" : 1`)).toEqual([line(v, "expr1", "literal string", "a", E(v, "input integer", "input int"))]);
      expect(compile(v, `s = close > open ? "a" : 1`)).toEqual([line(v, "expr1", "literal string", "a", E(v, "integer", "simple int"))]);
      expect(compile(v, `s = true ? 1 : "a"`)).toEqual([line(v, "expr2", "literal string", "a", E(v, "const integer", "const int"))]);
      expect(compile(v, `s = close > open ? 1 : "a"`)).toEqual([line(v, "expr2", "literal string", "a", E(v, "integer", "simple int"))]);
      expect(compile(v, `t = "b"\ns = true ? t : 1`)).toEqual([line(v, "expr2", "literal integer", "1", "const string")]);
      expect(compile(v, `t = "b"\ns = close > open ? t : 1`)).toEqual([line(v, "expr1", "const string", "t", E(v, "integer", "simple int"))]);
      expect(compile(v, `s = close > open ? "a" : close`)).toEqual([line(v, "expr1", "literal string", "a", E(v, "series[float]", "series float"))]);
    });
    it(`v${v}: valid ternaries compile`, () => {
      const inp = v >= 5 ? "input.bool(true)" : "input(true)";
      expect(compile(v, `s = true ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `b = true\ns = b ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `b = ${inp}\ns = b ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `s = close > open ? "a" : "b"`)).toEqual([]);
      expect(compile(v, `s = close > open ? "a" : na`)).toEqual([]);
      expect(compile(v, `s = close > open ? "a" : ${tos(v)}(close)`)).toEqual([]);
      expect(compile(v, `s = close > open ? 1 : 2`)).toEqual([]);
      expect(compile(v, `s = close > open ? close : na`)).toEqual([]);
      expect(compile(v, `if close > open\n    t = "a"\n    z = close > open ? t : "b"\nelse\n    t = 1\n    z = close > open ? t : 2`)).toEqual([]);
      expect(compile(v, `f(p) => close > open ? p : 1\nplot(close)`)).toEqual([]);
      if (v < 6) {
        expect(compile(v, `s = 1 ? "a" : "b"`)).toEqual([]);
        expect(compile(v, `s = na ? "a" : "b"`)).toEqual([]);
        expect(compile(v, `s = bar_index ? "a" : "b"`)).toEqual([]);
      }
    });
  }
  it("v4, v5: a refused condition leaves the same line (`1 ? \"a\" : 1` const, `bar_index ? \"a\" : 1` simple)", () => {
    expect(compile(4, `s = 1 ? "a" : 1`)).toEqual(["Cannot call 'operator ?:' with 'expr2'=literal string. The argument should be of type: const integer"]);
    expect(compile(4, `s = bar_index ? "a" : 1`)).toEqual(["Cannot call 'operator ?:' with 'expr2'=literal string. The argument should be of type: integer"]);
    expect(compile(5, `s = na ? "a" : 1`)).toEqual(["Cannot call 'operator ?:' with argument 'expr1'='a'. An argument of 'literal string' type was used but a 'const int' is expected."]);
  });
});

describe("v6: na or a number as the condition", () => {
  const cond = (arg: string, kind: string, q: string) => `Cannot call "operator ?:" with argument "expr0"="${arg}". An argument of "${kind}" type was used but a "${q} bool"  is expected.(CE10123)`;
  const mix = `Cannot call "operator ?:" with argument "expr1"="a". An argument of "literal string" type was used but a "const int"  is expected.(CE10123)`;
  it("na is refused, the qualifier the strongest of the branches", () => {
    expect(compile(6, `s = na ? "a" : "b"`)).toEqual([cond("na", "simple na", "const")]);
    expect(compile(6, `s = na ? "a" : str.tostring(close)`)).toEqual([cond("na", "simple na", "series")]);
    expect(compile(6, `t = input.string("b")\ns = na ? "a" : t`)).toEqual([cond("na", "simple na", "input")]);
    expect(compile(6, `s = na ? "a" : na`)).toEqual([cond("na", "simple na", "const")]);
    expect(compile(6, `s = na ? 1 : 2`)).toEqual([cond("na", "simple na", "const")]);
    expect(compile(6, `s = na ? "a" : 1`)).toEqual([`${cond("na", "simple na", "const")}\n${mix}`]);
  });
  it("an int literal or bar_index is refused with TradingView's text", () => {
    expect(compile(6, `s = 1 ? "a" : "b"`)).toEqual([cond("1", "literal int", "const")]);
    expect(compile(6, `s = 1 ? 1 : 2`)).toEqual([cond("1", "literal int", "const")]);
    expect(compile(6, `s = bar_index ? "a" : "b"`)).toEqual([cond("bar_index", "series int", "const")]);
    expect(compile(6, `s = bar_index ? "a" : str.tostring(close)`)).toEqual([cond("bar_index", "series int", "series")]);
    expect(compile(6, `s = 1 ? "a" : 1`)).toEqual([`${cond("1", "literal int", "const")}\n${mix}`]);
    expect(compile(6, `s = bar_index ? "a" : 1`)).toEqual([`${cond("bar_index", "series int", "const")}\n${mix}`]);
  });
  it("other numeric conditions keep the migration text, and bool ones compile", () => {
    expect(compile(6, `x = 3\ns = x ? 1 : 2`)[0]).toContain("does not cast 'int' or 'float' to 'bool' implicitly");
    expect(compile(6, `s = bool(bar_index) ? "a" : "b"`)).toEqual([]);
    expect(compile(6, `s = close > open ? "a" : "b"`)).toEqual([]);
    expect(compile(6, `s = na(close) ? "a" : "b"`)).toEqual([]);
  });
});
