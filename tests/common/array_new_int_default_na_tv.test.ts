/**
 * `array.new_int(n)` and `array.new<int>(n)` without an initial value hold na, as `array.new_float(n)` does.
 *
 * TradingView probe r4e4-2026-12 arr (BINANCE:BTCUSDT 1h, v4, v5 and v6; v4 in varctx2), `a = array.new_int(3)`:
 * `na(array.get(a, 0))` 1, `nz(array.get(a, 0), -7)` -7, `array.get(a, 0)` na, `array.sum(a)` na,
 * `array.size(a)` 3; the same for `array.new<int>(3)` (v5+); `array.new_bool(3)` reads false.
 * The engine filled 0.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) + i * 3600_000, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

function last(src: string): Record<string, number | null> {
  const s = new Session();
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return Object.fromEntries(r.series.map((x: any) => [x.title, x.data.at(-1)?.value ?? null]));
}

describe("array.new_int(n) holds na (probe arr)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const o = last(`//@version=${v}
indicator("arr")
a = array.new_int(3)
plot(na(array.get(a, 0)) ? 1 : 0, "int_isna")
plot(nz(array.get(a, 0), -7), "int_nz")
plot(array.get(a, 0), "int_raw")
f = array.new_float(3)
plot(na(array.get(f, 0)) ? 1 : 0, "float_isna")
a5 = array.new<int>(3)
plot(na(array.get(a5, 0)) ? 1 : 0, "gen_isna")
plot(nz(array.get(a5, 0), -7), "gen_nz")
b = array.new_bool(3)
plot(array.get(b, 0) ? 1 : 0, "bool_true")
plot(array.sum(a), "int_sum")
plot(array.size(a), "size")
plot(array.get(array.new_int(2, 4), 1), "with_initial")
`);
      expect(o).toEqual({ int_isna: 1, int_nz: -7, int_raw: null, float_isna: 1, gen_isna: 1, gen_nz: -7, bool_true: 0, int_sum: null, size: 3, with_initial: 4 });
    });
  }
  it("v4", () => {
    const o = last(`//@version=4
study("arr")
a = array.new_int(3)
plot(na(array.get(a, 0)) ? 1 : 0, "int_isna")
plot(nz(array.get(a, 0), -7), "int_nz")
plot(array.get(a, 0), "int_raw")
f = array.new_float(3)
plot(na(array.get(f, 0)) ? 1 : 0, "float_isna")
b = array.new_bool(3)
plot(array.get(b, 0) ? 1 : 0, "bool_true")
plot(array.sum(a), "int_sum")
plot(array.size(a), "size")
`);
    expect(o).toEqual({ int_isna: 1, int_nz: -7, int_raw: null, float_isna: 1, bool_true: 0, int_sum: null, size: 3 });
  });
});
