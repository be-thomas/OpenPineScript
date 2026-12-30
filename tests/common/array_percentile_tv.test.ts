/**
 * array.percentile_linear_interpolation / array.percentile_nearest_rank, against
 * TradingView Pine Logs (probes fx1-2026-12/p1b and p1c, BINANCE:BTCUSDT 1h, v5 and
 * v6 identical; v4 has neither function). Percentages are 0 10 25 33 50 60 75 90 100.
 *
 *   - linear interpolation sits at P/100 * N - 0.5 (0-based, ascending), clamped;
 *   - nearest rank is ceil(P/100 * N), at least 1;
 *   - na elements are kept, sorted last, and count in N; an interpolated position
 *     is na when the array holds an na, an exact position returns its element;
 *   - a percentage outside [0, 100] is a runtime error;
 *   - the float order: fraction (P - 100 * (k + 0.5) / N) * N / 100, value a + (b - a) * f
 *     (probe p1d: exact values below); ta.percentile_linear_interpolation's order is
 *     lo * (1 - f) + hi * f with f = P/100 * N - 0.5 - k (exact on BTCUSDT closes).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const PCTS = [0, 10, 25, 33, 50, 60, 75, 90, 100];

function run(src: string): any {
  const s = new Session();
  expect(s.compile(src).errors).toEqual([]);
  return s.runHistory([{ time: 1_700_000_000, open: 1, high: 2, low: 0, close: 1, volume: 1 }]);
}

function rows(v: string, arrayExpr: string, pcts = PCTS): { li: number[]; nr: number[] } {
  let src = `//@version=${v}\nindicator("t")\na = ${arrayExpr}\n`;
  for (const p of pcts) src += `plot(array.percentile_linear_interpolation(a, ${p}))\n`;
  for (const p of pcts) src += `plot(array.percentile_nearest_rank(a, ${p}))\n`;
  const r = run(src);
  expect(r.errors).toEqual([]);
  const vals = r.series.map((x: any) => x.data[0]?.value ?? NaN);
  return { li: vals.slice(0, pcts.length), nr: vals.slice(pcts.length) };
}

const na = NaN;

describe.each(["5", "6"])("array percentiles, v%s", (v) => {
  it("five unsorted values", () => {
    const { li, nr } = rows(v, "array.from(5.0, 1.0, 4.0, 2.0, 3.0)");
    li.forEach((x, i) => expect(x).toBeCloseTo([1, 1, 1.75, 2.15, 3, 3.5, 4.25, 5, 5][i], 10));
    expect(nr).toEqual([1, 1, 2, 2, 3, 3, 4, 5, 5]);
  });

  it("two values", () => {
    const { li, nr } = rows(v, "array.from(10.0, 20.0)");
    li.forEach((x, i) => expect(x).toBeCloseTo([10, 10, 10, 11.6, 15, 17, 20, 20, 20][i], 10));
    expect(nr).toEqual([10, 10, 10, 10, 10, 20, 20, 20, 20]);
  });

  it("one value, and an outlier", () => {
    expect(rows(v, "array.from(7.0)").li).toEqual(Array(9).fill(7));
    const { li, nr } = rows(v, "array.from(1.0, 2.0, 3.0, 4.0, 5.0, 100.0)");
    li.forEach((x, i) => expect(x).toBeCloseTo([1, 1.1, 2, 2.48, 3.5, 4.1, 5, 90.5, 100][i], 10));
    expect(nr).toEqual([1, 1, 2, 2, 3, 4, 5, 100, 100]);
  });

  it("na elements sort last and count; interpolating next to them is na", () => {
    const d = rows(v, "array.from(1.0, 2.0, na, 4.0)");
    expect(d.li).toEqual([1, 1, na, na, na, na, na, na, na]);
    expect(d.nr).toEqual([1, 1, 1, 2, 2, 4, 4, na, na]);
    const P2 = [0, 5, 10, 25, 45, 50, 55, 90, 100];
    const h = rows(v, "array.from(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, na)", P2);
    expect(h.li).toEqual([1, 1, na, na, na, 5, na, na, na]);
    expect(h.nr).toEqual([1, 1, 1, 3, 5, 5, 5, na, na]);
    const j = rows(v, "array.from(8.0, na, 3.0, na, 1.0, 5.0, 2.0, 7.0, 6.0, 4.0)", P2);
    expect(j.li).toEqual([1, 1, na, 3, 5, na, 6, na, na]);
    expect(j.nr).toEqual([1, 1, 1, 3, 5, 5, 6, na, na]);
  });

  it("empty and all-na arrays are na", () => {
    expect(rows(v, "array.new_float(0)").li).toEqual(Array(9).fill(na));
    expect(rows(v, "array.from(na, na)").nr).toEqual(Array(9).fill(na));
  });

  it("int arrays", () => {
    const r = run(`//@version=${v}\nindicator("t")\na = array.from(5, 1, 4, 2, 3)\nplot(array.percentile_linear_interpolation(a, 25))\nplot(array.percentile_nearest_rank(a, 25))\n`);
    expect(r.series.map((x: any) => x.data[0].value)).toEqual([1.75, 2]);
  });

  it.each([
    ["percentile_linear_interpolation", "-10", "-10.0"],
    ["percentile_nearest_rank", "100.5", "100.5"],
    ["percentile_nearest_rank", "-1", "-1.0"],
  ])("%s refuses percentage %s", (fn, p, shown) => {
    const r = run(`//@version=${v}\nindicator("t")\na = array.from(1.0, 2.0, 3.0)\nplot(array.${fn}(a, ${p}))\n`);
    expect(JSON.stringify(r.errors)).toContain(`Invalid value of the 'percentage' argument (${shown}) in the 'array.${fn}' function. It must be in the range [0..100].`);
  });
});

describe.each(["5", "6"])("array.percentile_linear_interpolation float order, v%s", (v) => {
  // TradingView values, to the last bit, for the array 2, 3, ..., N + 1 (probe fx1-2026-12/p1d).
  it.each([
    [26, 90, 24.900000000000002], [31, 90, 29.400000000000002], [37, 90, 34.8], [38, 90, 35.699999999999996],
    [11, 10, 2.6], [7, 33, 3.81], [29, 33, 11.07], [13, 66.7, 10.171], [47, 66.7, 32.849000000000004],
    [3, 12.5, 2.0], [35, 12.5, 5.875],
  ])("N = %i, %d%%", (n, p, want) => {
    const r = run(`//@version=${v}\nindicator("t")\na = array.new_float(0)\nfor i = 0 to ${n} - 1\n    array.push(a, 2.0 + i)\nplot(array.percentile_linear_interpolation(a, ${p}))\n`);
    expect(r.errors).toEqual([]);
    expect(r.series[0].data[0].value).toBe(want);
  });
});

describe("ta.percentile_linear_interpolation float order", () => {
  // 60 BINANCE:BTCUSDT 1h closes and TradingView's ta.percentile_linear_interpolation(close, 7, 33)
  // on them, from bar 6 on (probe fx1-2026-12/p1d, v4-v6 identical).
  const closes = [75680.0, 76185.01, 76072.0, 76147.73, 76039.72, 75894.0, 75543.49, 75866.01, 76014.0, 75781.6, 75798.0, 75888.01, 75882.0, 75928.0, 75913.96, 75844.0, 75909.95, 76038.1, 76041.8, 75893.66, 75906.67, 76034.01, 76056.11, 76094.95, 76195.0, 76053.5, 75996.0, 75984.5, 75899.67, 75936.02, 75948.54, 75758.01, 75743.42, 75847.4, 75802.58, 75805.19, 75698.28, 75747.98, 75775.91, 75867.59, 75798.85, 75750.0, 75787.0, 75918.01, 75865.54, 75830.44, 75831.12, 75975.64, 75942.24, 75933.46, 75894.45, 75981.09, 75980.01, 75930.02, 76039.81, 76073.74, 75780.22, 75754.01, 75943.12, 75929.03];
  const want = [75853.34, 75888.6819, 75888.6819, 75849.9721, 75794.884, 75794.884, 75794.884, 75853.0881, 75866.04000000001, 75835.26000000001, 75874.78, 75886.86809999999, 75904.6395, 75906.8549, 75904.19810000001, 75904.19810000001, 75909.3268, 76009.81539999999, 76009.81539999999, 76009.81539999999, 76026.78809999999, 76026.78809999999, 75993.815, 75975.28880000001, 75946.1612, 75929.1135, 75872.7546, 75830.41589999999, 75794.11170000001, 75794.11170000001, 75755.2379, 75747.1136, 75747.1136, 75770.6033, 75770.6033, 75749.6162, 75749.6162, 75770.9871, 75784.89289999999, 75796.59850000001, 75796.59850000001, 75822.1864, 75830.9908, 75859.0002, 75859.0002, 75882.4173, 75926.0481, 75932.8064, 75932.8064, 75932.8064, 75923.2617, 75901.558, 75901.558, 75900.7561];
  it.each([["4", "percentile_linear_interpolation"], ["5", "ta.percentile_linear_interpolation"], ["6", "ta.percentile_linear_interpolation"]])("v%s", (v, fn) => {
    const s = new Session();
    expect(s.compile(`//@version=${v}\n${v === "4" ? "study" : "indicator"}("t")\nplot(${fn}(close, 7, 33))\n`).errors).toEqual([]);
    const r: any = s.runHistory(closes.map((c, i) => ({ time: 1_700_000_000_000 + i * 3_600_000, open: c, high: c, low: c, close: c, volume: 1 })));
    expect(r.series[0].data.slice(6).map((x: any) => x.value)).toEqual(want);
  });
});
