/**
 * Errors stream 2026-12, fork C (items C1, C3, C6, C7), each reduced to a synthetic script.
 * The TradingView evidence is in the dataset captures named per block (sha prefixes) and the
 * planning probes under dev-docs/tv-parity/_probes/errors-2026-12.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../../runtime/v1/session";

const bars = (n: number) => Array.from({ length: n }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600_000, open: 10, high: 12, low: 9, close: 11 + i, volume: 1,
}));

function run(src: string, n: number, libraries?: Record<string, string>) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" } as any);
  const c = s.compile(src, libraries ? { libraries } : undefined);
  const r: any = c.errors.length ? null : s.runHistory(bars(n));
  return { c, r };
}
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? null);

describe("C1: a run-time error on the compile dry bar does not fail compile()", () => {
  // 1c35fcb469 / 79431544b1 / cb7c4b5157 / 0266315cc9 ran on TradingView: on the engine's made-up
  // dry bar (every price 1, last_bar_index 0) their guards fired.
  it("a guard on last_bar_index and a high - low division are clean on real bars", () => {
    const { c, r } = run(`//@version=6
indicator("dry bar")
if last_bar_index < 3
    runtime.error("Not enough history")
float v = (close - low) / (high - low)
plot(v, "v")
`, 6);
    expect(c.errors).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(col(r, "v")[0]).toBeCloseTo(2 / 3);
  });

  it("a genuine error still surfaces from runHistory, at its bar", () => {
    const { c, r } = run(`//@version=6
indicator("t")
if bar_index == 2
    runtime.error("boom")
plot(close)
`, 5);
    expect(c.errors).toEqual([]);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ phase: "runtime", kind: "script", message: "boom", bar: 2, line: 4 });
  });
});

describe("C2: array.set / array.get with an na index", () => {
  // 517ef94ed2 and ten more (v4-v6): an index from ta.lowest, na on bar 0, ran with no error.
  it("does nothing on the bars where the index is na", () => {
    const { c, r } = run(`//@version=6
indicator("na index")
var a = array.new_float(3, 0.0)
int i = int(math.floor((close - ta.lowest(low, 3)) / 1000.0))
array.set(a, i, 1.0)
float g = array.get(a, i)
plot(array.sum(a), "sum")
plot(na(g) ? 1 : 0, "g_na")
`, 5);
    expect(c.errors).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(col(r, "sum")).toEqual([0, 0, 1, 1, 1]);
    expect(col(r, "g_na")).toEqual([1, 1, 0, 0, 0]);
  });
});

describe("C3: an imported library's top-level (demo) code", () => {
  // PineCoders/VisibleChart and jason5480/tts_convention: TradingView shows none of the library's
  // own drawings, logs or runtime.error in the importing script (8 captures, e.g. ff16ba5f8f, 0d8f5d2436).
  const lib = `//@version=6
library("L", true)
export f() => close * 2
if barstate.islast
    var table t = table.new(position.top_right, 1, 1)
    t.cell(0, 0, "demo")
    label.new(bar_index, high, "demo")
    log.info("demo log")
    runtime.error("demo guard")
`;
  const src = `//@version=6
indicator("t", overlay = true)
import u/L/1 as X
var table mine = table.new(position.top_right, 1, 1)
mine.cell(0, 0, "mine")
plot(X.f(), "f")
`;
  it("draws, logs and raises nothing in the importer, and replaces none of its tables", () => {
    const { c, r } = run(src, 3, { "u/L/1": lib });
    expect(c.errors).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(r.logs).toHaveLength(0);
    expect(r.drawings.map((d: any) => d.kind)).toEqual(["table"]);
    expect(col(r, "f")).toEqual([22, 24, 26]);
  });

  it("the importer's own drawings, logs and runtime.error still work", () => {
    const own = src + `if barstate.islast
    label.new(bar_index, high, "mine")
    log.info("own log")
`;
    const { r } = run(own, 3, { "u/L/1": lib });
    expect(r.errors).toEqual([]);
    expect(r.drawings.map((d: any) => d.kind).sort()).toEqual(["label", "table"]);
    expect(r.logs.map((l: any) => l.message)).toEqual(["own log"]);
  });

  it("3b: a library function named like a built-in does not shadow the built-in series inside the library", () => {
    const hl = `//@version=6
library("L", true)
export high() =>
    var float r = na
    if high >= nz(r, high)
        r := high
    r
export rng() => high() - low
`;
    const { c, r } = run(`//@version=6
indicator("t")
import u/L/1 as X
plot(X.high(), "h")
plot(X.rng(), "rng")
`, 3, { "u/L/1": hl });
    expect(c.errors).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(col(r, "h")).toEqual([12, 12, 12]);
    expect(col(r, "rng")).toEqual([3, 3, 3]);
  });
});

describe("C6: a chained library method that a built-in also names", () => {
  // 2fc6ba4b08: `.input()` bound the built-in input()'s parameters, so the receiver arrived as `defval`.
  it("calls the library's method", () => {
    const lib = `//@version=6
library("L", true)
export type A
    int x = 1
export method input(A self, string name = "x") =>
    self.x + 100
export newA() => A.new()
`;
    const { c, r } = run(`//@version=6
indicator("t")
import u/L/1 as X
a = X.newA()
plot(a.input("s"), "m")
plot(X.newA().input("s"), "chained")
`, 2, { "u/L/1": lib });
    expect(c.errors).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(col(r, "m")).toEqual([101, 101]);
    expect(col(r, "chained")).toEqual([101, 101]);
  });
});

describe("C7: a script's own method on a built-in collection", () => {
  // 698e30bf4d: `line.all.clean()` raised "'array' has no method 'clean'".
  it("line.all.clean() calls the script's method", () => {
    const { c, r } = run(`//@version=6
indicator("all method", overlay = true, max_lines_count = 10)
method clean(array<line> aL) =>
    while aL.size() > 0
        aL.pop().delete()
if barstate.islast
    line.all.clean()
    line.new(bar_index - 1, close, bar_index, close)
plot(line.all.size(), "n")
`, 4);
    expect(c.errors).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(col(r, "n")[3]).toBe(1);
  });
});
