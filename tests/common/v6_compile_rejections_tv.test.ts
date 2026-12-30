/**
 * Scripts TradingView refuses at compile time that the engine compiled (probes vprobe-plots-2026-12, the editor
 * marks the line; the captures hold the marker, not the message text, which is from the probe notes):
 * - v6 `close < open ? false : na`: a bool cannot be na (b1-out/09_fixnanb-v6; the same script compiles and runs at
 *   v4 and v5, b1-out/07_fixnanb-v4, 08_fixnanb-v5).
 * - `const cu = 89`, a qualifier without a type, v5 and v6 (b2-out/09_intconst-b-v5, 10_intconst-b-v6).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

function compile(src: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  return s.compile(src).errors.map((e: any) => e.message as string);
}

const head = (v: number) => (v >= 5 ? `//@version=${v}\nindicator("t")\n` : `//@version=${v}\nstudy("t")\n`);
const only = (src: string): string => {
  const e = compile(src);
  expect(e.length).toBe(1);
  return e[0].replace(/^Pine Script v\d Error at @L\d+:C\d+: /, "");
};
const ternary = (expr: string) => only(`${head(6)}b = ${expr}\nplot(b ? 1 : 0)\n`);
const at = (src: string): string => {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  return s.compile(src).errors.map((e: any) => `L${e.line}:C${e.col}`)[0];
};
const NA = (n: 1 | 2, type: string) => `Cannot call "operator ?:" with argument "expr${n}"="na". An argument of "simple na" type was used but a "${type}"  is expected.`;

// The texts are TradingView's (vprobe-plots2-2026-12 ce/tv.txt b01..b16); columns are 0-based here, 1-based there.
describe("a bool ternary with an na branch (v6)", () => {
  it("numbers the arguments expr1 (true branch) and expr2 (false branch), and types na as simple na", () => {
    expect(ternary("close < open ? false : na")).toBe(NA(2, "simple bool"));
    expect(ternary("close < open ? na : true")).toBe(NA(1, "simple bool"));
    expect(ternary("close > open ? true : close < open ? false : na")).toBe(NA(2, "simple bool"));
    expect(ternary("na(close) ? na : close > open")).toBe(NA(1, "series bool"));
  });
  it("the expected qualifier follows the other branch and the condition", () => {
    expect(ternary("close > open ? close > 0 : na")).toBe(NA(2, "series bool"));
    expect(ternary("input.bool(true) ? true : na")).toBe(NA(2, "input bool"));
    expect(ternary("true ? false : na")).toBe(NA(2, "const bool"));
  });
  it("in a function body and as an argument", () => {
    expect(only(`${head(6)}f() => close > open ? true : na\nplot(f() ? 1 : 0)\n`)).toBe(NA(2, "simple bool"));
    expect(only(`${head(6)}plotshape(close > open ? true : na)\n`)).toBe(NA(2, "simple bool"));
  });
  it("is reported at the na", () => {
    expect(at(`${head(6)}b = close < open ? false : na\nplot(b ? 1 : 0)\n`)).toBe("L3:C27");
  });
  it("compiles at v4 and v5, with bool(na), and for a numeric ternary at v6", () => {
    for (const v of [4, 5]) expect(compile(`${head(v)}b = close < open ? false : na\nplot(b ? 1 : 0)\n`)).toEqual([]);
    expect(compile(`${head(6)}b = close > open ? true : bool(na)\nplot(b ? 1 : 0)\n`)).toEqual([]);
    expect(compile(`${head(6)}x = close > open ? 1 : na\nplot(x, "x")\n`)).toEqual([]);
  });
});

describe("a bool cannot be na (v6)", () => {
  it("`bool b = na` and `var bool b = na`", () => {
    const want = `Cannot assign a value of the "simple na" type to the "b" variable. The variable is declared with the "const bool" type.`;
    expect(only(`${head(6)}bool b = na\nplot(b ? 1 : 0)\n`)).toBe(want);
    expect(only(`${head(6)}var bool b = na\nplot(b ? 1 : 0)\n`)).toBe(want);
  });
  it("`b := na` on a bool", () => {
    expect(only(`${head(6)}bool b = close > open\nb := na\nplot(b ? 1 : 0)\n`)).toBe(
      `Cannot assign a value of the "na" type to the "b" variable. The variable is declared with the "bool" type.`);
    expect(compile(`${head(6)}bool b = close > open\nb := close < open\nplot(b ? 1 : 0)\n`)).toEqual([]);
  });
  it("an if or switch expression returning true and na", () => {
    const want = `Return type of one of the "if" or "switch" blocks is not compatible with return type of other block(s) (literal bool; simple na)`;
    expect(only(`${head(6)}b = switch\n    close > open => true\n    => na\nplot(b ? 1 : 0)\n`)).toBe(want);
    expect(only(`${head(6)}b = if close > open\n    true\nelse\n    na\nplot(b ? 1 : 0)\n`)).toBe(want);
    expect(at(`${head(6)}b = if close > open\n    true\nelse\n    na\nplot(b ? 1 : 0)\n`)).toBe("L3:C4");
  });
  it("an if or switch returning a number and na compiles", () => {
    expect(compile(`${head(6)}x = if close > open\n    1\nelse\n    na\nplot(x)\n`)).toEqual([]);
  });
  it("fixnan(bool)", () => {
    expect(only(`${head(6)}b = fixnan(close > open)\nplot(b ? 1 : 0)\n`)).toBe(
      `Cannot call "fixnan" with argument "source"="call "operator >" (series bool)". An argument of "series bool" type was used but a "series float"  is expected.`);
    expect(at(`${head(6)}b = fixnan(close > open)\nplot(b ? 1 : 0)\n`)).toBe("L3:C11");
  });
});

describe("a type qualifier without a type", () => {
  const q = (v: number) => (v === 5 ? "'" : '"');
  for (const v of [5, 6]) {
    for (const kw of ["const", "simple", "series"]) {
      it(`v${v}: \`${kw} x = 89\``, () => {
        expect(only(`${head(v)}${kw} cu = 89\nplot(cu / 2, "c")\n`)).toBe(
          `Cannot specify a type form ${q(v)}${kw}${q(v)} without also specifying the type.`);
      });
      it(`v${v}: a parameter \`f(${kw} a)\``, () => {
        expect(only(`${head(v)}f(${kw} a) => a / 2\nplot(f(89))\n`)).toBe(
          `Cannot specify a type form ${q(v)}${kw}${q(v)} without also specifying the type.`);
      });
    }
    it(`v${v}: \`var const x = 89\` is refused at the qualifier`, () => {
      expect(only(`${head(v)}var const vc = 89\nplot(vc / 2)\n`)).toContain("without also specifying the type.");
      expect(at(`${head(v)}var const vc = 89\nplot(vc / 2)\n`)).toBe("L3:C4");
    });
    it(`v${v}: typed qualifiers compile`, () => {
      expect(compile(`${head(v)}const int cu = 89\nsimple int su = 89\nseries int se = 89\nf(simple int a) => a * 2\nplot(f(cu) + su + se)\n`)).toEqual([]);
    });
  }
  it("v4: `const` and `simple` are not a type keyword in a declaration", () => {
    expect(only(`${head(4)}const cu = 89\nplot(cu / 2)\n`)).toBe("'const' is not a valid type keyword in variable declaration");
    expect(only(`${head(4)}simple su = 89\nplot(su / 2)\n`)).toBe("'simple' is not a valid type keyword in variable declaration");
  });
  it("v3: `const cu = 89` is a syntax error at the name", () => {
    expect(only(`${head(3)}const cu = 89\nplot(cu / 2)\n`)).toBe("syntax error at input 'cu'");
  });
});
