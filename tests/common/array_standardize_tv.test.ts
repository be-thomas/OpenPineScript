/**
 * `array.standardize(id)`: z-scores with the population stdev of the non-na elements.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/e1 g-std, v5 and v6, identical):
 *   [1, 2, 3, 4, 10]   -> [-0.9486832981, -0.632455532, -0.316227766, 0, 1.8973665961]
 *                         (a0 = -0.9486832980505138, a4 = 1.8973665961010275 at 16 digits)
 *   [1, 2, 3, 4] (int) -> [-1.3416407865, -0.4472135955, 0.4472135955, 1.3416407865]
 *   [5, 5, 5]          -> [1, 1, 1]
 *   [1, na, 3, 8]      -> [-1.0190493307, NaN, -0.3396831102, 1.358732441]
 *   [7.5]              -> [1]; an empty array gives an empty one.
 * The engine refused it: "'array' has no member 'standardize'".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function logs(src: string): string[] {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r.logs.map((l: any) => l.message);
}

const near = (got: number[], want: number[]) => {
  expect(got.length).toBe(want.length);
  got.forEach((g, i) => (Number.isNaN(want[i]) ? expect(g).toBeNaN() : expect(g).toBeCloseTo(want[i], 9)));
};

describe("array.standardize", () => {
  it.each([5, 6])("v%i: TradingView's values", (v) => {
    const out = logs(`//@version=${v}
indicator("r3a e1 standardize v${v}")
f(array<float> x) =>
    s = ""
    for i = 0 to x.size() - 1
        s += (i > 0 ? ";" : "") + (na(x.get(i)) ? "NaN" : str.tostring(x.get(i), "#.################"))
    s
if barstate.islast
    log.info(f(array.standardize(array.from(1.0, 2.0, 3.0, 4.0, 10.0))))
    b = array.standardize(array.from(1, 2, 3, 4))
    log.info(str.tostring(b.get(0), "#.##########") + ";" + str.tostring(b.get(3), "#.##########"))
    log.info(f(array.standardize(array.from(5.0, 5.0, 5.0))))
    log.info(f(array.standardize(array.from(1.0, na, 3.0, 8.0))))
    log.info(f(array.standardize(array.from(7.5))) + "|" + str.tostring(array.size(array.standardize(array.new_float(0)))))
plot(close)
`);
    const nums = (s: string) => s.split(";").map(Number);
    expect(out[0].split(";")[0]).toBe("-0.9486832980505138");
    expect(out[0].split(";")[4]).toBe("1.8973665961010275");
    near(nums(out[0]), [-0.9486832981, -0.632455532, -0.316227766, 0, 1.8973665961]);
    near(nums(out[1]), [-1.3416407865, 1.3416407865]);
    near(nums(out[2]), [1, 1, 1]);
    near(nums(out[3]), [-1.0190493307, NaN, -0.3396831102, 1.358732441]);
    expect(out[4]).toBe("1|0");
  });

  it("v4: not a member", () => {
    const s = new Session();
    const c: any = s.compile(`//@version=4\nstudy("x")\nplot(array.size(array.standardize(array.from(1.0, 2.0))))\n`);
    expect(c.errors.length).toBeGreaterThan(0);
  });
});
