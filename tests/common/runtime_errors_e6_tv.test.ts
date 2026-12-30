/**
 * The maths functions' keyword names. TradingView probes _probes/fx1-2026-12/e6: v6 compiles every call below
 * (e6-mkw-v6), v5 refuses `math.abs(x = ...)` ("does not have an argument with the name 'x'"), and v4 runs
 * `abs(x =)`, `pow(base =, exponent =)`, `round(x =)`, `sqrt(x =)` to 3, 8, 3, 4 (e6 mkw4) and refuses `pow(y =)`.
 * Before, each of these keywords was dropped and the call returned na. Synthetic scripts only.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 10 }, (_, i) => ({ time: T0 + i * H, open: 100, high: 110, low: 90, close: 100 + i, volume: 1000 }));

function last(src: string): Record<string, number> {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return Object.fromEntries(r.series.map((p: any) => [p.title, p.data[p.data.length - 1]?.value ?? NaN]));
}

const CALLS: [string, number][] = [
  ["math.abs(number = -3)", 3], ["math.acos(angle = 1)", 0], ["math.asin(angle = 0)", 0], ["math.atan(angle = 0)", 0],
  ["math.ceil(number = 2.1)", 3], ["math.cos(angle = 0)", 1], ["math.exp(number = 0)", 1], ["math.floor(number = 2.9)", 2],
  ["math.log(number = 1)", 0], ["math.log10(number = 100)", 2], ["math.pow(base = 2, exponent = 3)", 8],
  ["math.round(number = 2.6)", 3], ["math.round(number = 2.567, precision = 2)", 2.57], ["math.sign(number = -5)", -1],
  ["math.sin(angle = 0)", 0], ["math.sqrt(number = 16)", 4], ["math.tan(angle = 0)", 0],
];

describe("maths keyword names", () => {
  it.each([5, 6])("v%i: number, angle, base and exponent", (v) => {
    const out = last(`//@version=${v}\nindicator("t")\n${CALLS.map(([c], i) => `plot(${c}, "p${i}")`).join("\n")}\n`
      + `plot(math.sum(source = close, length = math.max(math.round(number = -400.4), 1)), "len1")\n`);
    CALLS.forEach(([c, want], i) => expect(out[`p${i}`], c).toBe(want));
    expect(out.len1).toBe(109);
  });
  it("v4: x and pow's base and exponent", () => {
    const out = last(`//@version=4\nstudy("t")\nplot(abs(x = -3), "abs")\nplot(pow(base = 2, exponent = 3), "pow")\nplot(round(x = 2.6), "round")\nplot(sqrt(x = 16), "sqrt")\n`);
    expect(out).toEqual({ abs: 3, pow: 8, round: 3, sqrt: 4 });
  });
});

describe("matrix.add_row / add_col with an na array", () => {
  // TradingView probe fx1-2026-12/e6 e6-addrow-v5/v6: from matrix.new<float>(0, 3, na), add_row(m, rows, na) and
  // add_col(m, cols, na) on two bars leave a 2 x 5 matrix of na (the engine threw "val(...).slice is not a function").
  it.each([5, 6])("v%i: a row or column of na", (v) => {
    const out = last(`//@version=${v}\nindicator("t")\nvar m = matrix.new<float>(0, 3, na)\nif bar_index < 2\n`
      + `    matrix.add_row(m, matrix.rows(m), na)\n    matrix.add_col(m, matrix.columns(m), na)\n`
      + `plot(matrix.rows(m), "rows")\nplot(matrix.columns(m), "cols")\nplot(na(matrix.get(m, 0, 0)) ? 1 : 0, "isna")\n`);
    expect(out).toEqual({ rows: 2, cols: 5, isna: 1 });
  });
});
