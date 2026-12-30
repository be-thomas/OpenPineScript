/**
 * math.round(x, digits) of a constant in v6 rounds the decimal digits; from an input or a series, the binary value.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12 batch13 p8-g-round and batch15
 * p8-h-round2, v5 and v6):
 *   v6  math.round(98975.7615, 3) = 98975.762, math.round(43661.8975, 3) = 43661.898, math.round(76521.025, 2) =
 *       76521.03, and a = 81798.15, math.round(a + (a * 21 / 100), 3) = 98975.762;
 *       the same values from input.float or times close / close: 98975.761, 43661.897, 76521.02.
 *   v5  98975.761, 43661.897, 76521.02 in every form.
 * The engine gave the run-time (binary) answer in v6 for constants too.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 101, volume: 1,
}));

function last(v: number): Record<string, number> {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(`//@version=${v}
indicator("r3a p8 round2 v${v}")
one = close / close
ip = input.float(98975.7615, "v")
a = 81798.15
plot(math.round(98975.7615, 3), title="kc")
plot(math.round(ip, 3), title="ki")
plot(math.round(98975.7615 * one, 3), title="ks")
plot(math.round(43661.8975, 3), title="lc")
plot(math.round(43661.8975 * one, 3), title="ls")
plot(math.round(76521.025, 2), title="mc")
plot(math.round(76521.025 * one, 2), title="ms")
plot(math.round(a + (a * 21 / 100), 3), title="r1")
plot(math.round(1.005, 2), title="r6")
plot(math.round(-2.5), title="neg")
`);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return Object.fromEntries(r.series.map((x: any) => [x.title, x.data[2].value]));
}

describe("math.round of a constant", () => {
  it("v6: a constant rounds its decimal digits, an input or a series its binary value", () => {
    expect(last(6)).toEqual({ kc: 98975.762, ki: 98975.761, ks: 98975.761, lc: 43661.898, ls: 43661.897,
      mc: 76521.03, ms: 76521.02, r1: 98975.762, r6: 1.01, neg: -3 });
  });
  it("v5: the binary value in every form", () => {
    expect(last(5)).toEqual({ kc: 98975.761, ki: 98975.761, ks: 98975.761, lc: 43661.897, ls: 43661.897,
      mc: 76521.02, ms: 76521.02, r1: 98975.761, r6: 1.01, neg: -3 });
  });

  it("v6: a name folds only when its one binding is the script-scope constant", () => {
    const run = (src: string): Record<string, number> => {
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
      const c: any = s.compile(src);
      if (c.errors.length) throw new Error(JSON.stringify(c.errors));
      const r: any = s.runHistory(bars);
      expect(r.errors).toEqual([]);
      return Object.fromEntries(r.series.map((x: any) => [x.title, x.data[2].value]));
    };
    // A parameter named like a script-scope constant reads its argument.
    expect(run(`//@version=6
indicator("t")
f(a) => math.round(a, 2)
a = 1.005
x = close / close * 3.14159
plot(f(x), title="fx")
`)).toEqual({ fx: 3.14 });
    // A tuple variable named like a constant declared in another function reads the tuple.
    expect(run(`//@version=6
indicator("t")
f() => [close * 1.00005, open]
g() =>
    b = 2.345
    b
[b, c] = f()
plot(math.round(b, 2), title="r")
plot(g(), title="g")
`)).toEqual({ r: 101.01, g: 2.345 });
    // A reassigned name and a loop variable are not constants.
    expect(run(`//@version=6
indicator("t")
a = 1.005
a += 1
float z = 1.005
for z2 = 0 to 3
    z := z2
plot(math.round(a, 2), title="a")
plot(math.round(z, 2), title="z")
`)).toEqual({ a: 2.01, z: 3 });
  });
});
