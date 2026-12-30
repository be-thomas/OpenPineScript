/**
 * matrix.reshape changes the matrix it is given (TradingView, _probes/r4e8-2026-12 b3 rs_v5 / rs_v6, BINANCE:BTCUSDT 1h):
 * a 1x6 matrix built with add_row and reshaped to 2x3 reads rows 2, columns 3, get(1, 0) = 4; a 2x3 matrix reshaped
 * to 3x2 reads rows 3 and get(2, 1) = its last element. The engine returned a reshaped copy and left the script's
 * matrix as it was (ed694af3: a library's flat 1x216 buffer stayed 1x216 and its own shape check stopped the script).
 * An area that differs stops the script with RE10054 (rsbad_v5, rsbad_v6, bar 3).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 10 }, (_, i) => ({ time: 1_700_000_000_000 + i * 3600_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 }));

function run(v: number, body: string) {
  const s = new Session();
  const c = s.compile(`//@version=${v}\nindicator("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  return s.runHistory(bars) as any;
}

describe.each([5, 6])("matrix.reshape, v%i", (v) => {
  it("reshapes the matrix in place", () => {
    const r = run(v, [
      "m = matrix.new<float>()",
      "matrix.add_row(m, 0, array.from(1.0, 2.0, 3.0, 4.0, 5.0, 6.0))",
      "matrix.reshape(m, 2, 3)",
      `plot(matrix.rows(m), "r")`, `plot(matrix.columns(m), "c")`, `plot(matrix.get(m, 1, 0), "g10")`,
      "m2 = matrix.new<float>(2, 3, 0.0)", "matrix.set(m2, 1, 2, 7.0)", "matrix.reshape(m2, 3, 2)",
      `plot(matrix.rows(m2), "r2")`, `plot(matrix.get(m2, 2, 1), "g21")`,
    ].join("\n"));
    expect(r.errors ?? []).toEqual([]);
    const last = (t: string) => r.series.find((p: any) => p.title === t).data.at(-1).value;
    expect([last("r"), last("c"), last("g10"), last("r2"), last("g21")]).toEqual([2, 3, 4, 3, 7]);
  });
  it("refuses another area with TradingView's message, on the bar", () => {
    const r = run(v, `m = matrix.new<float>(2, 3, 0.0)\nif bar_index == 3\n    matrix.reshape(m, 4, 2)\nplot(matrix.rows(m), "r")`);
    expect(r.errors?.[0]?.message).toContain("New matrix must be of same area as original matrix");
    expect(r.errors?.[0]?.bar).toBe(3);
  });
});
