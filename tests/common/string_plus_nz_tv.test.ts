/**
 * `nz` with a string replacement and `+` between a string and a number, refused with TradingView's text per version
 * (vprobe-final2-2026-12 ce/ a3c..a4b, b1..b21; run/ r17_na). `na + "a"` is "a" at v4-v6 (the na side is the empty string).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const chart = { symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" };
const head = (v: number) => `//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n`;
const compile = (src: string): string[] => {
  const s = new Session();
  s.setChart(chart);
  return s.compile(src).errors.map((e: any) => (e.message as string).replace(/^Pine Script v\d Error at @L\d+:C\d+: /, ""));
};
const refusal = (v: number, body: string): string => {
  const e = compile(head(v) + body + "\nplot(close)\n");
  expect(e.length).toBe(1);
  return e[0];
};
const compiles = (v: number, body: string): void => expect(compile(head(v) + body + "\nplot(close)\n")).toEqual([]);

const NZ12 = "nz(integer, integer) => integer; nz(float, float) => float; nz(float, series) => series; nz(series, float) => series; nz(series, series) => series; nz(float) => float; nz(series) => series";
const NZ3 = "nz(integer, integer) => integer; nz(float, float) => float; nz(color, color) => color; nz(bool, bool) => bool; nz(series[integer], series[integer]) => series[integer]; nz(series[bool], series[bool]) => series[bool]; nz(series[color], series[color]) => series[color]; nz(series, series) => series; nz(color) => color; nz(bool) => bool; nz(integer) => integer; nz(float) => float; nz(series[integer]) => series[integer]; nz(series[bool]) => series[bool]; nz(series[color]) => series[color]; nz(series) => series";
const PLUS12 = "+(string, string) => string; +(integer, integer) => integer; +(bool, bool) => integer; +(float, float) => float; +(float, series) => series; +(series, float) => series; +(series__bool, series__bool) => series__integer; +(series__integer, series__integer) => series__integer; +(series, series) => series; +(bool) => integer; +(integer) => integer; +(float) => float; +(series__bool) => series__integer; +(series__integer) => series__integer; +(series) => series";
const PLUS3 = "+(string, string) => string; +(const string, const string) => const string; +(integer, integer) => integer; +(float, float) => float; +(const integer, const integer) => const integer; +(const float, const float) => const float; +(integer, series[integer]) => series[integer]; +(series[integer], integer) => series[integer]; +(series[integer], series[integer]) => series[integer]; +(float, series) => series; +(series, float) => series; +(series, series) => series; +(integer) => integer; +(float) => float; +(const integer) => const integer; +(const float) => const float; +(series[integer]) => series[integer]; +(series) => series";

/** The v1-v3 text; `a` and `b` are the v1/v2 spellings, `c` and `d` the v3 ones. */
const old = (v: number, fn: string, a: string, b: string, c: string, d: string, list12: string, list3: string): string =>
  `${v === 1 ? "Error: " : ""}Cannot call \`${fn}\` with arguments (${v === 3 ? `${c}, ${d}` : `${a}, ${b}`}); available overloads: ${v === 3 ? list3 : list12}`;

describe("nz with a string replacement or a series string source", () => {
  it.each([1, 2, 3])("v%i: nz(close, \"b\") and nz(7, \"b\")", (v) => {
    expect(refusal(v, `s = nz(close, "b")`)).toBe(old(v, "nz", "series", "literal__string", "series", "literal string", NZ12, NZ3));
    expect(refusal(v, `s = nz(7, "b")`)).toBe(old(v, "nz", "literal__integer", "literal__string", "literal integer", "literal string", NZ12, NZ3));
  });
  it("v4", () => {
    expect(refusal(4, `s = nz(close, "b")`)).toBe("Cannot call 'nz' with 'y'=literal string. The argument should be of type: series[float]");
    expect(refusal(4, `s = nz(7, "b")`)).toBe("Cannot call 'nz' with 'y'=literal string. The argument should be of type: integer");
    expect(refusal(4, `t = close > open ? "a" : "b"\ns = nz(t, "b")`)).toBe("Cannot call 'nz' with 'x'=series[string]. The argument should be of type: integer\nCannot call 'nz' with 'y'=literal string. The argument should be of type: integer");
    expect(refusal(4, `t = close > open ? "a" : "b"\ns = nz(t)`)).toBe("Cannot call 'nz' with 'x'=series[string]. The argument should be of type: integer");
  });
  it("v5", () => {
    expect(refusal(5, `s = nz(close, "b")`)).toBe("Cannot call 'nz' with argument 'replacement'='b'. An argument of 'literal string' type was used but a 'series float' is expected.");
    expect(refusal(5, `s = nz(7, "b")`)).toBe("Cannot call 'nz' with argument 'replacement'='b'. An argument of 'literal string' type was used but a 'simple int' is expected.");
    expect(refusal(5, `t = close > open ? "a" : "b"\ns = nz(t, "b")`)).toBe("Cannot call 'nz' with argument 'source'='t'. An argument of 'series string' type was used but a 'simple int' is expected.\nCannot call 'nz' with argument 'replacement'='b'. An argument of 'literal string' type was used but a 'simple int' is expected.");
    expect(refusal(5, `t = close > open ? "a" : "b"\ns = nz(t)`)).toBe("Cannot call 'nz' with argument 'source'='t'. An argument of 'series string' type was used but a 'simple int' is expected.");
  });
  it("v6", () => {
    expect(refusal(6, `s = nz(close, "b")`)).toBe('Cannot call "nz" with argument "replacement"="b". An argument of "literal string" type was used but a "series float"  is expected.(CE10123)');
    expect(refusal(6, `s = nz(7, "b")`)).toBe('Cannot call "nz" with argument "replacement"="b". An argument of "literal string" type was used but a "simple int"  is expected.(CE10123)');
    expect(refusal(6, `t = close > open ? "a" : "b"\ns = nz(t, "b")`)).toBe('Cannot call "nz" with argument "source"="t". An argument of "series string" type was used but a "simple int"  is expected.(CE10123)\nCannot call "nz" with argument "replacement"="b". An argument of "literal string" type was used but a "simple int"  is expected.(CE10123)');
    expect(refusal(6, `t = close > open ? "a" : "b"\ns = nz(t)`)).toBe('Cannot call "nz" with argument "source"="t". An argument of "series string" type was used but a "simple int"  is expected.(CE10123)');
  });
  it("numbers still compile", () => {
    for (const v of [1, 2, 3, 4, 5, 6]) { compiles(v, "s = nz(close, 1)"); compiles(v, "s = nz(close)"); }
  });
});

// v4-v6: [source, v4 text, v5 text, v6 text-with-CE]; v1-v3: operand spellings (v1/v2 a, b; v3 c, d)
type Row = { name: string; pre: string; expr: string; v12: [string, string]; v3: [string, string]; v4: string; v5: string; v6: string };
const B4 = (arg: string, kind: string, exp: string): string => `Cannot call 'operator +' with '${arg}'=${kind}. The argument should be of type: ${exp}`;
const B5 = (arg: string, repr: string, kind: string, exp: string): string => `Cannot call 'operator +' with argument '${arg}'='${repr}'. An argument of '${kind}' type was used but a '${exp}' is expected.`;
const B6 = (arg: string, repr: string, kind: string, exp: string): string => `Cannot call "operator +" with argument "${arg}"="${repr}". An argument of "${kind}" type was used but a "${exp}"  is expected.(CE10123)`;
const row = (name: string, pre: string, expr: string, v12: [string, string], v3: [string, string], a: [string, string, string, string, string, string, string]): Row => {
  const [arg4, arg5, repr, kind4, kind5, exp4, exp5] = a;
  return { name, pre, expr, v12, v3, v4: B4(arg4, kind4, exp4), v5: B5(arg5, repr, kind5, exp5), v6: B6(arg5, repr, kind5, exp5) };
};
const rows: Row[] = [
  row("7 + 'a'", "", `7 + "a"`, ["literal__integer", "literal__string"], ["literal integer", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "const integer", "const int"]),
  row("'a' + 7", "", `"a" + 7`, ["literal__string", "literal__integer"], ["literal string", "literal integer"], ["expr1", "expr0", "a", "literal string", "literal string", "const integer", "const int"]),
  row("close + 'a'", "", `close + "a"`, ["series", "literal__string"], ["series", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "series[float]", "series float"]),
  row("t + 7", `t = "a"`, `t + 7`, ["string", "literal__integer"], ["const string", "literal integer"], ["expr2", "expr1", "7", "literal integer", "literal int", "const string", "const string"]),
  row("'a' + 'b' + 7", "", `"a" + "b" + 7`, ["string", "literal__integer"], ["const string", "literal integer"], ["expr2", "expr1", "7", "literal integer", "literal int", "const string", "const string"]),
  row("7 + ('a' + 'b')", "", `7 + ("a" + "b")`, ["literal__integer", "string"], ["literal integer", "const string"], ["expr1", "expr0", "7", "literal integer", "literal int", "const string", "const string"]),
  row("7.5 + 'a'", "", `7.5 + "a"`, ["literal__float", "literal__string"], ["literal float", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "const float", "const float"]),
  row("close + t", `t = "a"`, `close + t`, ["series", "string"], ["series", "const string"], ["expr2", "expr1", "t", "const string", "const string", "series[float]", "series float"]),
  row("'a' + close", "", `"a" + close`, ["literal__string", "series"], ["literal string", "series"], ["expr1", "expr0", "a", "literal string", "literal string", "series[float]", "series float"]),
  row("f + 'a'", `f = 7.5`, `f + "a"`, ["float", "literal__string"], ["const float", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "const float", "const float"]),
  row("t + i", `t = "a"\ni = 7`, `t + i`, ["string", "integer"], ["const string", "const integer"], ["expr1", "expr0", "t", "const string", "const string", "const integer", "const int"]),
  row("'a' + i", `i = 7`, `"a" + i`, ["literal__string", "integer"], ["literal string", "const integer"], ["expr1", "expr0", "a", "literal string", "literal string", "const integer", "const int"]),
  row("i + 'a'", `i = 7`, `i + "a"`, ["integer", "literal__string"], ["const integer", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "const integer", "const int"]),
  row("t + close", `t = "a"`, `t + close`, ["string", "series"], ["const string", "series"], ["expr1", "expr0", "t", "const string", "const string", "series[float]", "series float"]),
  row("bar_index + 'a'", "", `bar_index + "a"`, ["series", "literal__string"], ["series", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "series[integer]", "series int"]),
  row("input(7) + 'a'", `i = input(7)`, `i + "a"`, ["integer", "literal__string"], ["integer", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "input integer", "input int"]),
  row("g(7) + 'a'", `g(x) => x`, `g(7) + "a"`, ["literal__integer", "literal__string"], ["literal integer", "literal string"], ["expr2", "expr1", "a", "literal string", "literal string", "const integer", "const int"]),
];

describe.each(rows)("number + string: $name", (r) => {
  const body = `${r.pre}\ns = ${r.expr}`;
  it.each([1, 2, 3])("v%i", (v) => {
    const src = body.replace("bar_index", "n");
    const [a, b] = r.v12, [c, d] = r.v3;
    expect(refusal(v, src)).toBe(old(v, "operator +", a, b, c, d, PLUS12, PLUS3));
  });
  it("v4", () => expect(refusal(4, body)).toBe(r.v4));
  it("v5", () => expect(refusal(5, r.name.startsWith("input") ? body.replace("input(7)", "input.int(7)") : body)).toBe(r.v5));
  it("v6", () => expect(refusal(6, r.name.startsWith("input") ? body.replace("input(7)", "input.int(7)") : body)).toBe(r.v6));
});

describe("na + string", () => {
  it.each([1, 2, 3])("v%i refuses", (v) => {
    expect(refusal(v, `s = na + "a"`)).toBe(old(v, "operator +", "na", "literal__string", "na", "literal string", PLUS12, PLUS3));
  });
  it.each([4, 5, 6])("v%i compiles", (v) => compiles(v, `s = na + "a"`));
  it.each([4, 5, 6])("v%i: na + \"a\" is \"a\"", (v) => {
    const s = new Session();
    s.setChart(chart);
    expect(s.compile(`${head(v)}s = na + "a"\nplot(s == "a" ? 1 : 0, title="eq")\n`).errors).toEqual([]);
    const candles = [0, 1, 2].map((i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
    const r: any = s.runHistory(candles);
    const eq = r.series.find((x: any) => x.title === "eq").data.map((d: any) => d.value);
    expect(eq).toEqual([1, 1, 1]);
  });
});

describe("valid string concatenation still compiles", () => {
  it.each([1, 2, 3, 4, 5, 6])("v%i", (v) => {
    const toStr = v >= 5 ? "str.tostring" : "tostring";
    compiles(v, `s = "a" + "b"`);
    compiles(v, `t = "a"\ns = t + "b"`);
    compiles(v, `s = ${toStr}(7) + "a"`);
    compiles(v, `s = ${toStr}(close) + "," + ${toStr}(open)`);
    compiles(v, `s = 7 + 8`);
    compiles(v, `s = close + open + 1`);
    compiles(v, `g(x) => x\ns = g(7) + 1`);
  });
  it.each([1, 2, 3])("v%i: period + 'a'", (v) => compiles(v, `s = period + "a"`));
  it.each([4, 5, 6])("v%i: input string + string, ternary strings + string", (v) => {
    compiles(v, `${v >= 5 ? "i = input.string" : "i = input"}("x", "title")\ns = i + "a"`);
    compiles(v, `t = close > open ? "a" : "b"\ns = t + "c"`);
    compiles(v, `t = close > open ? "a" : "b"\ns = "c" + t`);
  });
});

describe("a name declared as a string in one block and a number in another", () => {
  // The string declaration in one block must not make the number in another block a string (dataset false refusal, 2026-12-21).
  it.each([5, 6])("v%i: bar_index + s with an int s compiles", (v) => {
    compiles(v, `if close > open\n    string s = str.tostring(close)\n    label.new(bar_index, high, s)\nif close < open\n    int s = 2\n    int xCur = bar_index + s\n    label.new(xCur, low, "x")`);
  });
});
