/**
 * Lexer rules TradingView applies that the engine lacked (errors stream 2026-12;
 * TV compile rows 33cb2afb0e, aba82984dd, 172b270056, 756633d537, 435dedbe55,
 * 66d6a50551, 15606f3cc1). Scripts are minimal synthetic ones.
 *
 *   1 A column-0 `)` closing a call opened inside an indented block, v6.
 *   2 Unicode spaces outside strings and comments are spaces.
 *   3 A trailing comma at statement level ends the statement when the next
 *     code line is at the same or a shallower indent (v3 to v6).
 *   4 A wrapped string may have blank lines before its continuation line.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { unicodeSpacesToSpaces } from "../../parser/v1/index";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1, i), open: 10, high: 12, low: 9, close: 11 + i, volume: 1,
}));
function run(src: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
  const c = s.compile(src);
  const errors = c.errors.map((e: any) => e.message ?? String(e));
  return { errors, series: errors.length ? [] : s.runHistory(bars).series };
}

describe("column-0 `)` closing a call opened in a block", () => {
  const src = (v: number) => `//@version=${v}
indicator("t")
var table t = table.new(position.top_right, 1, 1)
if barstate.islast
    table.cell(
     t, 0, 0,
     "x"
)
plot(close)
`;
  it("v6 compiles", () => expect(run(src(6)).errors).toEqual([]));
  it("v5 still ends the statement at column 0", () => expect(run(src(5)).errors).not.toEqual([]));
});

describe("Unicode spaces", () => {
  it("a no-break space and an ideographic space in a line's leading whitespace are spaces", () => {
    const r = run("//@version=6\nindicator(\"t\")\n\u00A0\n    \u3000// note\nx = 1 + 2\nplot(x, \"x\")\n");
    expect(r.errors).toEqual([]);
    expect(r.series.find(s => s.title === "x")!.data.map((d: any) => d.value)).toEqual([3, 3, 3]);
  });
  it("one between tokens is refused (TradingView: no viable alternative at character; vprobe-errorsAB-2026-12)", () => {
    expect(run("//@version=6\nindicator(\"t\")\nx = 1\u2003+ 2\nplot(x, \"x\")\n").errors).not.toEqual([]);
  });
  it("strings and comments keep their characters, and columns do not move", () => {
    const s = "a\u00A0b \"x\u00A0y\" // c\u00A0d\n";
    expect(unicodeSpacesToSpaces(s)).toBe("a\u00A0b \"x\u00A0y\" // c\u00A0d\n");
    expect(unicodeSpacesToSpaces("\u00A0 \u3000a\u00A0b\n")).toBe("   a\u00A0b\n");
  });
});

describe.each([1, 2, 3, 4, 5, 6])("a trailing comma at statement level, v%i", v => {
  const decl = v >= 5 ? "indicator" : "study";
  it("ends the statement before a dedented line, past comments and blank lines", () => {
    const r = run(`${v === 1 ? "" : `//@version=${v}\n`}${decl}("t")\na = 1, b = 2,\n// a comment line\n\nf(x) =>\n    x + a + b\nplot(f(close), "f")\n`);
    expect(r.errors).toEqual([]);
    expect(r.series.find(s => s.title === "f")!.data.map((d: any) => d.value)).toEqual([14, 15, 16]);
  });
});

describe("a wrapped string with a blank line before the continuation", () => {
  it("v5 compiles", () => {
    const r = run("//@version=5\nindicator(\"t\", shorttitle = \"A\n\n - B\")\nplot(close)\n");
    expect(r.errors).toEqual([]);
  });
});
