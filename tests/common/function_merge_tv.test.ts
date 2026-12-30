/**
 * Merged user functions (v5, v6 only; TradingView, BINANCE:BTCUSDT, probes vprobe-bnp-2026-12 bnp, bnp2, bnp3): functions whose
 * bodies are identical apart from parameter names (same parameter types and defaults) are one function. Every later one behaves
 * as the FIRST, with the first one's parameter names, so `fl(low) => low` declared after `fo(open) => open` reads `open` for a
 * const call, and so does `fn(n) => n`. Different bodies (`low + 0`, `low * 1`) are not merged. v4: no merging.
 * The read-through itself (a parameter named like a built-in reads the built-in when every argument is const) is
 * builtin_named_params_tv.test.ts. Merging shares the parameter names only: `var` state stays per call site.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = [
  { time: T0, open: 44000, high: 45000, low: 43000, close: 44500, volume: 10 },
  { time: T0 + 3600000, open: 45047.52, high: 45166.66, low: 44950, close: 45100, volume: 11 },
];
const [O, H, L] = [45047.52, 45166.66, 44950];

function run(version: number, body: string): Record<string, number> {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${version}\n${version >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  return Object.fromEntries(r.series.map(x => [x.title, (x.data.at(-1) as any).value]));
}

const bnp3 = `
fo(open) => open
fl(low) => low
fl2(low) => low + 0
fn(n) => n
fh(high) => high
flh(low, high) => low * 1000000 + high
fhl(high, low) => high * 1000000 + low
fhl2(high, low) => high * 1000000 + low * 1
plot(fo(3), "fo")
plot(fl(3), "fl")
plot(fl2(3), "fl2")
plot(fn(3), "fn")
plot(fh(3), "fh")
plot(flh(3, 4), "flh")
plot(fhl(3, 4), "fhl")
plot(fhl2(3, 4), "fhl2")`;

const bnp2 = `
fl(low) => low
fo(open) => open
fc(close) => close
fv(volume) => volume
fhl(high, low) => high * 1000000 + low
flh(low, high) => low * 1000000 + high
foc(open, close) => open * 1000000 + close
fxl(x, low) => x * 1000000 + low
plot(fl(3), "fl")
plot(fo(3), "fo")
plot(fc(3), "fc")
plot(fv(3), "fv")
plot(fhl(3, 4), "fhl")
plot(flh(3, 4), "flh")
plot(foc(3, 4), "foc")
plot(fxl(3, 4), "fxl")`;

const bnp = `
g(x, high) => x + high
h(low, high) => low + high
s = close > open ? 1.0 : 2.0
plot(g(1, 2), "allConst")
plot(g(s, 2), "seriesFirst")
plot(h(1, 2), "bothNamesConst")
plot(h(s, 2), "bothNamesSeries")`;

describe.each([5, 6])("v%i merged functions", (version) => {
  it("bnp3: later functions with the same shape read the first one's names", () => {
    expect(run(version, bnp3)).toEqual({
      fo: O, fl: O, fl2: L, fn: O, fh: O,
      flh: L * 1e6 + H, fhl: L * 1e6 + H, fhl2: H * 1e6 + L,
    });
  });

  it("bnp2: the first declaration of each shape wins", () => {
    expect(run(version, bnp2)).toEqual({
      fl: L, fo: L, fc: L, fv: L,
      fhl: H * 1e6 + L, flh: H * 1e6 + L, foc: H * 1e6 + L, fxl: H * 1e6 + L,
    });
  });

  it("bnp: h(low, high) is g(x, high): x is a parameter, high the built-in", () => {
    expect(run(version, bnp)).toEqual({ allConst: 1 + H, seriesFirst: 3, bothNamesConst: 1 + H, bothNamesSeries: 3 });
  });

  it("merging shares names, not state: var counters stay per call site", () => {
    const r = run(version, `
fa(x) =>
    var n = 0
    n += 1
    n + x * 0
fb(y) =>
    var m = 0
    m += 1
    m + y * 0
plot(fa(1), "a")
plot(fa(2), "a2")
plot(fb(1), "b")
plot(fb(2), "b2")`);
    expect(r).toEqual({ a: 2, a2: 2, b: 2, b2: 2 });
  });
});

describe("v4 does not merge", () => {
  it("bnp3: each function reads its own names", () => {
    expect(run(4, bnp3)).toEqual({
      fo: O, fl: L, fl2: L, fn: 3, fh: H,
      flh: L * 1e6 + H, fhl: H * 1e6 + L, fhl2: H * 1e6 + L,
    });
  });

  it("bnp2: each reads its own names; fxl's x is a parameter", () => {
    expect(run(4, bnp2)).toEqual({
      fl: L, fo: O, fc: 45100, fv: 11,
      fhl: H * 1e6 + L, flh: L * 1e6 + H, foc: O * 1e6 + 45100, fxl: 3 * 1e6 + L,
    });
  });

  it("bnp: h(1, 2) reads low + high", () => {
    expect(run(4, bnp)).toMatchObject({ allConst: 1 + H, bothNamesConst: L + H, bothNamesSeries: 3 });
  });
});
