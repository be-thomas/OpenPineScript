/**
 * Differences found by re-probing d44e8d1 on TradingView (captures dev-docs/tv-parity/_probes/vprobe-plots3-2026-12,
 * compile files ce/, ce2/, ce3/ and the b1/b2/b3 captures; synthetic scripts here, the texts and values are TradingView's).
 * Columns here are 0-based, TradingView's are 1-based.
 *
 * - v4 refuses every qualifier in a declaration, `series` too; typed parameters are a syntax error.
 * - v1/v2/v3 refuse `const`/`simple`/`series x = 1` and `int x = 1`, each with its own text.
 * - v6: `fixnan(a[1])`, `na(bool)`, `nz(bool)` are CE10123 at the argument; `b := na` on an inferred bool is CE10173.
 * - v4/v5 integer division on an untyped parameter: the WHOLE call must be const.
 * - v1-v3 refuse a keyword argument to a user function; v2-v6 refuse reassigning a parameter.
 * - v5 `/=` and `%=` keep a const int const.
 * - `timeframe.period` is "D" in v1-v5 code and "1D" in v6 code, however the host names the chart.
 * - N1 an int variable reassigned with a float is refused (v4-v6); N2 `close.m(89)` compiles; N3 a library's top-level
 *   drawings are not drawn.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = (step = H) => Array.from({ length: 5 }, (_, i) => ({ time: T0 + i * step, open: 100 + i, high: 102 + i, low: 99 + i, close: 100 + i, volume: 1 }));

function compile(src: string, opts: { timeframe?: string; libraries?: Record<string, string> } = {}) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: opts.timeframe ?? "60", mintick: 0.01, timezone: "Etc/UTC" });
  const c = s.compile(src, opts.libraries ? { libraries: opts.libraries } as any : undefined);
  return { s, c };
}
function run(src: string, opts: { timeframe?: string; libraries?: Record<string, string> } = {}): any {
  const { s, c } = compile(src, opts);
  expect(c.errors.map((e: any) => e.message)).toEqual([]);
  const r: any = s.runHistory(candles(opts.timeframe === "D" || opts.timeframe === "1D" ? 86_400_000 : H));
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const errors = (src: string): string[] => compile(src).c.errors.map((e: any) => e.message as string);
/** The one compile error with the "Pine Script vN Error at @L:C: " prefix removed, plus its 0-based L:C. */
const one = (src: string): { text: string; at: string } => {
  const e = errors(src);
  expect(e.length).toBeGreaterThan(0);
  const m = /^Pine Script v\d Error at @(L\d+:C\d+): ([\s\S]*)$/.exec(e[0]);
  return m ? { text: m[2].replace(/ This script has no `\/\/@version`[\s\S]*$/, ""), at: m[1] } : { text: e[0], at: "" };
};
const last = (r: any, title: string): number => {
  const d = r.series.find((x: any) => x.title === title).data;
  const p = d[d.length - 1];
  return p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN);
};
// v1 has no version line but still needs a declaration: TradingView refuses a script with none (parity-errors).
const head = (v: number) => v === 1 ? `study("t")\n` : v >= 5 ? `//@version=${v}\nindicator("t")\n` : `//@version=${v}\nstudy("t")\n`;
const pl = (v: number, expr: string, name: string) => v >= 5 ? `plot(${expr}, "${name}")` : `plot(${expr}, title="${name}")`;

describe("v4 refuses every qualifier in a declaration (ce/a4_*)", () => {
  for (const [src, q] of [
    ["series x = 89", "series"], ["series float y = 1.0", "series"], ["var series int y = 1", "series"],
    ["const int x = 1", "const"], ["simple float y = 1.0", "simple"],
  ] as const) {
    it(src, () => {
      expect(one(`${head(4)}${src}\nplot(close)\n`).text).toBe(`'${q}' is not a valid type keyword in variable declaration`);
    });
  }
  it("a typed or qualified parameter is a syntax error at its second word", () => {
    const text = (src: string) => compile(src).c.errors[0].message;
    expect(text(`${head(4)}f(simple a) => a\nplot(f(close))\n`)).toBe("Syntax error at input 'a'.");
    expect(text(`${head(4)}f(float a) => a\nplot(f(close))\n`)).toBe("Syntax error at input 'a'.");
    expect(text(`${head(4)}f(series float a) => a\nplot(f(close))\n`)).toBe("Syntax error at input 'float'.");
  });
});

describe("v1-v3 refuse a type word or qualifier before a name (ce/b1_*, b2_*, b3_*)", () => {
  const cases: Array<[string, string, string, string]> = [
    // source line, v1, v2, v3
    ["const x = 1", "Script could not be translated from: |B|const x = 1|E|", "no viable alternative at input 'x'", "syntax error at input 'x'"],
    ["simple x = 1", "Script could not be translated from: |B|simple x = 1|E|", "no viable alternative at input 'x'", "syntax error at input 'x'"],
    ["series x = 1", "Script could not be translated from: |B|series x = 1|E|", "no viable alternative at input 'x'", "syntax error at input 'x'"],
    ["const int x = 1", "Script could not be translated from: |B|const int x = 1|E|", "no viable alternative at input 'int'", "syntax error at input 'int'"],
    ["series int x = 1", "Script could not be translated from: |B|series int x = 1|E|", "no viable alternative at input 'int'", "syntax error at input 'int'"],
    ["int x = 1", "Script could not be translated from: |B|int x = 1|E|", "no viable alternative at input 'x'", "syntax error at input 'x'"],
  ];
  for (const [line, v1, v2, v3] of cases) {
    it(line, () => {
      expect(one(`${head(1)}${line}\nplot(close)\n`).text).toBe(v1);
      expect(one(`${head(2)}${line}\nplot(close)\n`).text).toBe(v2);
      expect(one(`${head(3)}${line}\nplot(close)\n`).text).toBe(v3);
    });
  }
});

describe("v6 bool arguments to fixnan, na and nz (ce/c6_*)", () => {
  const prog = (call: string) => `${head(6)}a = close > open\nb = close < open\nplot(${call} ? 1 : 0)\n`;
  const CE = (fn: string, arg: string, shown: string, used: string, expected: string) =>
    `Cannot call "${fn}" with argument "${arg}"="${shown}". An argument of "${used}" type was used but a "${expected}"  is expected.`;
  it("fixnan(a[1]) is a history reference of a series bool, at the argument", () => {
    const r = one(`${head(6)}a = close > open\nplot(fixnan(a[1]) ? 1 : 0)\n`);
    expect(r.text).toBe(CE("fixnan", "source", 'call "operator SQBR" (series bool)', "series bool", "series float"));
    expect(r.at).toBe("L4:C12");
  });
  it("na wants a simple float `x`", () => {
    expect(one(prog("na(a)"))).toEqual({ text: CE("na", "x", "a", "series bool", "simple float"), at: "L5:C8" });
    expect(one(prog("na(close > open)")).text).toBe(CE("na", "x", 'call "operator >" (series bool)', "series bool", "simple float"));
    expect(one(prog("na(a and b)")).text).toBe(CE("na", "x", 'call "operator and" (series bool)', "series bool", "simple float"));
    expect(one(prog("na(not a)")).text).toBe(CE("na", "x", 'call "operator not" (series bool)', "series bool", "simple float"));
    expect(one(prog("na(a[1])")).text).toBe(CE("na", "x", 'call "operator SQBR" (series bool)', "series bool", "simple float"));
    expect(one(prog("na(true)")).text).toBe(CE("na", "x", "true", "literal bool", "simple float"));
  });
  it("nz wants a simple int `source`", () => {
    expect(one(prog("nz(a)"))).toEqual({ text: CE("nz", "source", "a", "series bool", "simple int"), at: "L5:C8" });
    expect(one(prog("nz(close > open)")).text).toBe(CE("nz", "source", 'call "operator >" (series bool)', "series bool", "simple int"));
    expect(one(prog("nz(a and b)")).text).toBe(CE("nz", "source", 'call "operator and" (series bool)', "series bool", "simple int"));
    expect(one(prog("nz(not a)")).text).toBe(CE("nz", "source", 'call "operator not" (series bool)', "series bool", "simple int"));
  });
  it("v5 still compiles them", () => {
    expect(errors(`${head(5)}a = close > open\nplot(na(a) ? 1 : 0)\nplot(fixnan(a[1]) ? 1 : 0)\n`)).toEqual([]);
  });
});

describe("v6 `b := na` on a bool inferred from its initialiser (ce/d6_*)", () => {
  const CE = `Cannot assign a value of the "na" type to the "b" variable. The variable is declared with the "bool" type.`;
  it.each([
    ["b = close > open", "b := na", "L4:C0"],
    ["b = true", "b := na", "L4:C0"],
    ["var b = close > open", "b := na", "L4:C0"],
  ])("%s then %s", (decl, assign, at) => {
    expect(one(`${head(6)}${decl}\n${assign}\nplot(b ? 1 : 0)\n`)).toEqual({ text: CE, at });
  });
  it("inside an if block", () => {
    expect(one(`${head(6)}b = close > open\nif close > 0\n    b := na\nplot(b ? 1 : 0)\n`)).toEqual({ text: CE, at: "L5:C4" });
  });
  it("inside a function", () => {
    expect(one(`${head(6)}f() =>\n    b = close > open\n    b := na\n    b\nplot(f() ? 1 : 0)\n`)).toEqual({ text: CE, at: "L5:C4" });
  });
  it("b := bool(na) and v5 `b := na` compile", () => {
    expect(errors(`${head(6)}b = close > open\nb := bool(na)\nplot(b ? 1 : 0)\n`)).toEqual([]);
    expect(errors(`${head(5)}b = close > open\nb := na\nplot(b ? 1 : 0)\n`)).toEqual([]);
  });
});

describe("integer division on an untyped parameter: the whole call must be const (v4, v5)", () => {
  // TradingView values at v4 / v5 (intp, intp2, intk, intm); v1-v3 and v6 never truncate through a parameter.
  type Row = { name: string; body: (v: number) => string; v4: number; v5: number; plain: number; kw?: boolean };
  const rows: Row[] = [
    { name: "direct literal", body: () => `f(a) => a / 2\nPLOT(f(89))`, v4: 44, v5: 44, plain: 44.5 },
    { name: "passed through a nested call", body: () => `f(a) => a / 2\ng(a) => f(a)\nPLOT(g(89))`, v4: 44, v5: 44, plain: 44.5 },
    { name: "a const name through a nested call", body: () => `n = 89\nf(a) => a / 2\ng(a) => f(a)\nPLOT(g(n))`, v4: 44, v5: 44, plain: 44.5 },
    { name: "a const expression through a nested call", body: () => `f(a) => a / 2\ng3(a) => f(a + 2)\nPLOT(g3(89))`, v4: 45, v5: 45, plain: 45.5 },
    { name: "a series argument in a nested call", body: () => `f(a) => a / 2\ng2(a, b) => f(a) + b * 0\nPLOT(g2(89, close))`, v4: 44.5, v5: 44.5, plain: 44.5 },
    { name: "a literal in the function body", body: () => `f(a) => a / 2\nhh() => f(89)\nPLOT(hh())`, v4: 44, v5: 44, plain: 44.5 },
    { name: "a series argument", body: () => `f(a) => a / 2\nPLOT(f(close * 0 + 89))`, v4: 44.5, v5: 44.5, plain: 44.5 },
    { name: "both arguments const", body: () => `f2(x, y) => x / y\nPLOT(f2(89, 2))`, v4: 44, v5: 44, plain: 44.5 },
    { name: "one series argument spoils the other parameter", body: () => `f3(x, y) => x / 2 + y * 0\nPLOT(f3(89, close))`, v4: 44.5, v5: 44.5, plain: 44.5 },
    { name: "one input argument spoils the other parameter", body: (v) => `f3(x, y) => x / 2 + y * 0\nPLOT(f3(89, ${v === 4 ? "input(2)" : "input.int(2)"}))`, v4: 44.5, v5: 44.5, plain: 44.5 },
    { name: "both const, the second parameter used", body: () => `f3(x, y) => x / 2 + y * 0\nPLOT(f3(89, 2))`, v4: 44, v5: 44, plain: 44.5 },
    { name: "a series argument for an unused parameter", body: () => `f4(x, y) => x / 2\nPLOT(f4(89, close))`, v4: 44.5, v5: 44, plain: 44.5 },
    { name: "two call sites", body: () => `f5(a) => a / 2\nPLOT(f5(89) + f5(close) * 0)`, v4: 44, v5: 44, plain: 44.5 },
    { name: "a global of the same name reassigned", body: () => `a = 0\na := 1\nk(a) => a / 2\nPLOT(k(89) + a)`, v4: 45, v5: 45, plain: 45.5 },
    { name: "a keyword argument", body: () => `f(a) => a / 2\nPLOT(f(a = 89))`, v4: 44, v5: 44, plain: 44.5, kw: true },
    { name: "keyword arguments in either order", body: () => `f2(x, y) => x / y\nPLOT(f2(y = 2, x = 89) + f2(89, y = 2))`, v4: 88, v5: 88, plain: 89, kw: true },
  ];
  for (const row of rows) {
    for (const v of [4, 5] as const) {
      it(`v${v}: ${row.name}`, () => {
        const src = head(v) + row.body(v).replace(/PLOT\((.*)\)$/s, (_, e) => pl(v, e, "t")) + "\n";
        expect(last(run(src), "t")).toBe(row[v === 4 ? "v4" : "v5"]);
      });
    }
    it(`v6 and v1-v3: ${row.name} never truncates`, () => {
      // v1 has no `:=`, `input.int` is v5 and keyword arguments to a user function are refused before v4.
      const legacy = !row.kw && !/input|:=/.test(row.body(6));
      for (const v of [6, ...(legacy ? [1, 2, 3] : [])]) {
        const src = head(v) + row.body(v).replace(/PLOT\((.*)\)$/s, (_, e) => pl(v, e, "t")) + "\n";
        expect(last(run(src), "t")).toBe(row.plain);
      }
    });
  }
  it("v5: a default value counts as a const argument", () => {
    const r = run(`${head(5)}fd(a = 89) => a / 2\n${pl(5, "fd()", "d")}\n${pl(5, "fd(91)", "g")}\n${pl(5, "fd(close * 0 + 91)", "s")}\n`);
    expect(last(r, "d")).toBe(44);
    expect(last(r, "g")).toBe(45);
    expect(last(r, "s")).toBe(45.5);
  });
  it("v5: a typed parameter and a method never truncate", () => {
    const r = run(`${head(5)}ft(int a) => a / 2
fs(simple int a) => a / 2
method m(float s, b) => s * 0 + b / 2
method mi(int this) => this / 2
n = 89
${pl(5, "ft(89)", "ft")}
${pl(5, "fs(89)", "fs")}
${pl(5, "m(close, 89)", "asfn")}
${pl(5, "n.mi()", "mi")}
`);
    for (const t of ["ft", "fs", "asfn", "mi"]) expect(last(r, t)).toBe(44.5);
  });
  it("v1-v3 never truncate through a parameter, v6 neither", () => {
    for (const v of [2, 3, 6]) expect(last(run(`${head(v)}f(a) => a / 2\n${pl(v, "f(89)", "t")}\n`), "t")).toBe(44.5);
  });
});

describe("v5 `/=` and `%=` keep a const int const (cmpd, cdiv)", () => {
  const want = (v: number, a: number, b: number) => v === 5 ? a : b;
  for (const v of [4, 5, 6]) {
    it(`v${v}: c %= 50 then c / 2 is ${want(v, 19, 19.5)}`, () => {
      expect(last(run(`${head(v)}c = 89\nc %= 50\n${pl(v, "c / 2", "t")}\n`), "t")).toBe(want(v, 19, 19.5));
    });
    it(`v${v}: c /= 2 gives ${want(v, 44, 44.5)} and c / 2 then gives ${want(v, 22, 22.25)}`, () => {
      const r = run(`${head(v)}c = 89\nc /= 2\n${pl(v, "c", "c")}\n${pl(v, "c / 2", "d")}\n`);
      expect(last(r, "c")).toBe(want(v, 44, 44.5));
      expect(last(r, "d")).toBe(want(v, 22, 22.25));
    });
    it(`v${v}: c = 89.0; c /= 2 keeps the fraction`, () => {
      expect(last(run(`${head(v)}c = 89.0\nc /= 2\n${pl(v, "c", "t")}\n`), "t")).toBe(44.5);
    });
  }
});

describe("keyword arguments to a user function (v1-v3 refuse, intk)", () => {
  const src = (v: number) => `${head(v)}f(a) => a / 2\n${pl(v, "f(a = 89)", "t")}\n`;
  it("v3 names the argument", () => {
    expect(one(src(3)).text).toBe("Cannot call `anonym_function_0` with arguments (a=literal integer);");
  });
  it("v2 and v1 do not", () => {
    expect(one(src(2)).text).toBe("Cannot call `anonym_function_0` with arguments (literal__integer);");
    expect(one(src(1)).text).toBe("Cannot call `anonym_function_0` with arguments (literal__integer);");
  });
  it("the function's number is its definition index, mixed arguments keep their order", () => {
    expect(one(`${head(3)}f(a) => a\nf2(x, y) => x / y\nplot(f2(89, y = 2), title="t")\n`).text)
      .toBe("Cannot call `anonym_function_1` with arguments (literal integer, y=literal integer);");
  });
  it("v4-v6 take them", () => {
    for (const v of [4, 5, 6]) expect(errors(src(v))).toEqual([]);
  });
});

describe("reassigning a parameter (intr)", () => {
  const src = (v: number) => `${head(v)}fr(a) =>\n    a := a + 2\n    a / 2\n${pl(v, "fr(89)", "t")}\n`;
  it.each([
    [2, "Function arguments can't be mutable (`a`)."],
    [3, "Function arguments can't be mutable (`a`)."],
    [4, "Function arguments cannot be mutable ('a')."],
    [5, "Function arguments cannot be mutable ('a')"],
    [6, 'Function arguments cannot be mutable ("a")'],
  ])("v%i", (v, text) => {
    expect(one(src(v))).toEqual({ text, at: v < 4 ? "L4:C4" : "L4:C4" });
  });
  it("a local with the name of a global is not a parameter", () => {
    expect(errors(`${head(5)}a = 0\na := 1\nf(x) =>\n    y = x\n    y := y + 1\n    y\n${pl(5, "f(close)", "t")}\n`)).toEqual([]);
  });
});

describe("timeframe.period is spelled per version, whatever the host calls the chart", () => {
  const body = (v: number) => `${head(v)}${pl(v, 'timeframe.period == "D" ? 1 : timeframe.period == "1D" ? 2 : timeframe.period == "W" ? 3 : timeframe.period == "1W" ? 4 : 0', "t")}\n`;
  for (const tf of ["D", "1D"]) {
    for (const v of [4, 5]) it(`v${v} on a ${tf} chart reads "D"`, () => expect(last(run(body(v), { timeframe: tf }), "t")).toBe(1));
    it(`v6 on a ${tf} chart reads "1D"`, () => expect(last(run(body(6), { timeframe: tf }), "t")).toBe(2));
  }
  for (const tf of ["W", "1W"]) {
    it(`v5 on a ${tf} chart reads "W", v6 "1W"`, () => {
      expect(last(run(body(5), { timeframe: tf }), "t")).toBe(3);
      expect(last(run(body(6), { timeframe: tf }), "t")).toBe(4);
    });
  }
  it("a 60 minute chart is 60 everywhere", () => {
    for (const v of [4, 5, 6]) {
      expect(last(run(`${head(v)}${pl(v, 'timeframe.period == "60" ? 1 : 0', "t")}\n`), "t")).toBe(1);
    }
  });
  const lib = (v: number) => `//@version=${v}\nlibrary("L")\nexport tf() => timeframe.period == "D" ? 1 : timeframe.period == "1D" ? 2 : 0\n`;
  const script = (v: number) => `${head(v)}import me/L/1 as l\n${pl(v, "l.tf()", "lib")}\n${pl(v, 'timeframe.period == "D" ? 1 : timeframe.period == "1D" ? 2 : 0', "own")}\n`;
  it("a v5 library under a v6 script reads D while the script reads 1D (chart given as 1D)", () => {
    const r = run(script(6), { timeframe: "1D", libraries: { "me/L/1": lib(5) } });
    expect(last(r, "lib")).toBe(1);
    expect(last(r, "own")).toBe(2);
  });
  it("a v6 library under a v5 script reads 1D while the script reads D (chart given as 1D)", () => {
    const r = run(script(5), { timeframe: "1D", libraries: { "me/L/1": lib(6) } });
    expect(last(r, "lib")).toBe(2);
    expect(last(r, "own")).toBe(1);
  });
});

describe("N1: an int variable reassigned with a float is refused (ce2/e4..e6)", () => {
  const texts: Record<number, string> = {
    4: "Variable 'c6' was declared with 'integer' type. Cannot assign it expression of type 'series[float]'.",
    5: "Cannot assign a value of the `float` type to the 'c6' variable. The variable is declared with the `int` type.",
    6: 'Cannot assign a value of the "float" type to the "c6" variable. The variable is declared with the "int" type.',
  };
  for (const v of [4, 5, 6]) {
    for (const op of [":=", "+="]) {
      it(`v${v}: c6 = 89 then c6 ${op} close * 0 + 2`, () => {
        expect(one(`${head(v)}c6 = 89\nc6 ${op} close * 0 + 2\n${pl(v, "c6", "t")}\n`)).toEqual({ text: texts[v], at: "L4:C0" });
      });
    }
    it(`v${v}: an int reassigned with an int, and a float variable, still compile`, () => {
      expect(errors(`${head(v)}c6 = 89\nc6 := c6 + 2\nd = 1.5\nd := close\n${pl(v, "c6 + d", "t")}\n`)).toEqual([]);
    });
  }
});

describe("N2: a user method on a built-in series (intm)", () => {
  for (const v of [5, 6]) {
    it(`v${v}: close.m(89) compiles and the typed-receiver method does not truncate`, () => {
      const r = run(`${head(v)}n = 89\nmethod m(float s, b) => s * 0 + b / 2\n${pl(v, "close.m(89)", "a")}\n${pl(v, "close.m(n)", "b")}\n`);
      expect(last(r, "a")).toBe(44.5);
      expect(last(r, "b")).toBe(44.5);
    });
  }
  it("v5: volume.twice() compiles", () => {
    expect(errors(`${head(5)}method twice(float x) => x * 2\n${pl(5, "volume.twice()", "t")}\n`)).toEqual([]);
  });
});

describe("N3: a library's top-level drawings are not drawn (libv5)", () => {
  const lib = `//@version=5
library("L")
var t = table.new(position.top_right, 1, 1)
var lb = label.new(bar_index, close, "x")
table.cell(t, 0, 0, "a")
label.set_text(lb, "z")
ln = line.new(0, 1, 2, 3)
line.set_x2(ln, 9)
export f(float a) => a * 2
export g() => label.new(bar_index, close, "inner")
`;
  it("draws nothing at the top level, still draws inside an exported function", () => {
    for (const v of [5, 6]) {
      const r = run(`${head(v)}import me/L/1 as l\n${pl(v, "l.f(close)", "t")}\nif barstate.islast\n    l.g()\n`, { libraries: { "me/L/1": lib } });
      expect(last(r, "t")).toBe(208);
      expect(r.drawings.map((d: any) => `${d.kind}:${d.props.text}`)).toEqual(["label:inner"]);
    }
  });
});
