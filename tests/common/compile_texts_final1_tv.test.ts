/**
 * Compile-error texts of TradingView (BINANCE:BTCUSDT 1h, probes vprobe-final1-2026-12 ce/), one per row of the report,
 * and the valid neighbours that must keep compiling in every version.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

function errors(src: string): string[] {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
  // the engine's convention: `Pine Script vN Error at @L..:C..: <text>`; only <text> is TradingView's
  return s.compile(src).errors.map((e: any) => String(e.message).replace(/^Pine Script v\d Error at @L\d+:C\d+: /, "").replace(/ This script has no `\/\/@version` line.*$/, ""));
}
const head = (v: number, strat = false) => `${v === 1 ? "" : `//@version=${v}\n`}${strat ? "strategy" : v >= 5 ? "indicator" : "study"}("t")\n`;
const plotOf = (v: number, e: string) => `${head(v)}plot(${e})\n`;
const versions = [1, 2, 3, 4, 5, 6];

describe("strategy.close with a direction", () => {
  it("v6: refused as the comment", () => {
    expect(errors(head(6, true) + `strategy.close("L", strategy.long)\n`)).toEqual([
      `Cannot call "strategy.close" with argument "comment"="strategy.long". An argument of "const strategy_direction" type was used but a "series string"  is expected.(CE10123)`,
    ]);
  });
  it("v1 to v4 compile it, and a comment string compiles at v5 and v6", () => {
    for (const v of [1, 2, 3, 4]) expect(errors(head(v, true) + `strategy.close("L", strategy.long)\n`)).toEqual([]);
    for (const v of [5, 6]) expect(errors(head(v, true) + `strategy.close("L", comment = "x")\n`)).toEqual([]);
  });
});

describe("time with extra arguments", () => {
  const T = (m: string) => [m];
  it("time(tf, 0, 1)", () => {
    expect(errors(plotOf(1, `time("D", 0, 1)`))).toEqual(T("Error: Cannot call `time` with arguments (literal__string, literal__integer, literal__integer); available overloads: time(string, string) => series; time(string) => series"));
    expect(errors(plotOf(2, `time("D", 0, 1)`))).toEqual(T("Cannot call `time` with arguments (literal__string, literal__integer, literal__integer); available overloads: time(string, string) => series; time(string) => series"));
    expect(errors(plotOf(3, `time("D", 0, 1)`))).toEqual(T("Cannot call `time` with arguments (literal string, literal integer, literal integer); available overloads: time(string, string) => series; time(string) => series"));
    expect(errors(plotOf(4, `time("D", 0, 1)`))).toEqual(T("Cannot call 'time' with 'session'=literal integer. The argument should be of type: string\nCannot call 'time' with 'timezone'=literal integer. The argument should be of type: string"));
    expect(errors(plotOf(5, `time("D", 0, 1)`))).toEqual(T("Cannot call 'time' with argument 'session'='0'. An argument of 'literal int' type was used but a 'simple string' is expected."));
    expect(errors(plotOf(6, `time("D", 0, 1)`))).toEqual([]);
  });
  it("time(tf, timeframe_bars_back = 1)", () => {
    expect(errors(plotOf(1, `time("D", timeframe_bars_back = 1)`))).toEqual(T("Error: Cannot call `time` with arguments (literal__string, literal__integer); available overloads: time(string, string) => series; time(string) => series"));
    expect(errors(plotOf(2, `time("D", timeframe_bars_back = 1)`))).toEqual(T("Cannot call `time` with arguments (literal__string, literal__integer); available overloads: time(string, string) => series; time(string) => series"));
    expect(errors(plotOf(3, `time("D", timeframe_bars_back = 1)`))).toEqual(T("Cannot call `time` with arguments (literal string, timeframe_bars_back=literal integer); available overloads: time(string, string) => series; time(string) => series"));
    expect(errors(plotOf(4, `time("D", timeframe_bars_back = 1)`))).toEqual(T("Too much arguments"));
    expect(errors(plotOf(5, `time("D", timeframe_bars_back = 1)`))).toEqual(T("The 'time' function does not have an argument with the name 'timeframe_bars_back'"));
    expect(errors(plotOf(6, `time("D", timeframe_bars_back = 1)`))).toEqual([]);
  });
  it("valid uses compile in every version", () => {
    for (const v of versions) {
      expect(errors(plotOf(v, `time("D")`))).toEqual([]);
      expect(errors(plotOf(v, `time("60", "0930-1600")`))).toEqual([]);
      expect(errors(plotOf(v, `time`))).toEqual([]);
    }
    expect(errors(plotOf(6, `time("D", 0, "", 1)`))).toEqual([]);
  });
});

describe("nz of a string", () => {
  const ov12 = "nz(integer, integer) => integer; nz(float, float) => float; nz(float, series) => series; nz(series, float) => series; nz(series, series) => series; nz(float) => float; nz(series) => series";
  const ov3 = "nz(integer, integer) => integer; nz(float, float) => float; nz(color, color) => color; nz(bool, bool) => bool; nz(series[integer], series[integer]) => series[integer]; nz(series[bool], series[bool]) => series[bool]; nz(series[color], series[color]) => series[color]; nz(series, series) => series; nz(color) => color; nz(bool) => bool; nz(integer) => integer; nz(float) => float; nz(series[integer]) => series[integer]; nz(series[bool]) => series[bool]; nz(series[color]) => series[color]; nz(series) => series";
  const a = (v: number) => `${head(v)}s = nz("a")\nplot(1)\n`;
  it("literal, v1 to v6", () => {
    expect(errors(a(1))).toEqual([`Error: Cannot call \`nz\` with arguments (literal__string); available overloads: ${ov12}`]);
    expect(errors(a(2))).toEqual([`Cannot call \`nz\` with arguments (literal__string); available overloads: ${ov12}`]);
    expect(errors(a(3))).toEqual([`Cannot call \`nz\` with arguments (literal string); available overloads: ${ov3}`]);
    expect(errors(a(4))).toEqual(["Cannot call 'nz' with 'x'=literal string. The argument should be of type: integer"]);
    expect(errors(a(5))).toEqual(["Cannot call 'nz' with argument 'source'='a'. An argument of 'literal string' type was used but a 'simple int' is expected."]);
    expect(errors(a(6))).toEqual([`Cannot call "nz" with argument "source"="a". An argument of "literal string" type was used but a "simple int"  is expected.(CE10123)`]);
  });
  it("const string variable with a string replacement, v4 to v6", () => {
    const b = (v: number) => `${head(v)}${v >= 4 ? "string " : ""}t = "a"\nx = nz(t, "b")\nplot(1)\n`;
    expect(errors(b(4))).toEqual([
      "Cannot call 'nz' with 'x'=const string. The argument should be of type: integer\n" +
      "Cannot call 'nz' with 'y'=literal string. The argument should be of type: integer",
    ]);
    expect(errors(b(5))).toEqual([
      "Cannot call 'nz' with argument 'source'='t'. An argument of 'const string' type was used but a 'simple int' is expected.\n" +
      "Cannot call 'nz' with argument 'replacement'='b'. An argument of 'literal string' type was used but a 'simple int' is expected.",
    ]);
    expect(errors(b(6))).toEqual([
      `Cannot call "nz" with argument "source"="t". An argument of "const string" type was used but a "simple int"  is expected.(CE10123)\n` +
      `Cannot call "nz" with argument "replacement"="b". An argument of "literal string" type was used but a "simple int"  is expected.(CE10123)`,
    ]);
  });
  it("numbers, bools and colours compile in every version", () => {
    for (const v of versions) {
      expect(errors(plotOf(v, `nz(close)`))).toEqual([]);
      expect(errors(plotOf(v, `nz(close, 0)`))).toEqual([]);
      expect(errors(plotOf(v, `nz(close[1], 1.5)`))).toEqual([]);
    }
    for (const v of [4, 5, 6]) expect(errors(`${head(v)}plot(nz(close > open ? 1 : na) + nz(color.red == color.red ? 1 : 0))\n`)).toEqual([]);
  });
});

describe("x == na at v6", () => {
  it("refuses both comparisons with CE10187", () => {
    for (const op of ["==", "!="]) {
      expect(errors(`//@version=6\nindicator("t")\nfloat x = close\nb = x ${op} na\nplot(b ? 1 : 0)\n`)).toEqual([`Cannot compare a value to "na" directly. Use the "na()" function instead.(CE10187)`]);
    }
  });
  it("v1 to v5 compile them", () => {
    for (const v of [4, 5]) expect(errors(`//@version=${v}\n${v === 5 ? "indicator" : "study"}("t")\nfloat x = close\nb = x == na\nplot(b ? 1 : 0)\n`)).toEqual([]);
  });
});
