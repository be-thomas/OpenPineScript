/**
 * Differences found by re-probing d85ee4d on TradingView (captures dev-docs/tv-parity/_probes/vprobe-plots2-2026-12/
 * b1-out, b2-out; synthetic data here, the expected values are TradingView's):
 * - ta.stoch: the 0/0 hold repeats the previous OUTPUT, and an x/0 bar sets it to na (stochh x0hold, v1-v6).
 * - `close[na]` reads the current bar in every version (fraco2, v1-v4 were na).
 * - v5: `c = 89; c += 2; c / 2` is 45, a compound assignment of a const int keeps the name const (intdiv3).
 * - v4/v5: an untyped parameter divides as an int at each call whose argument is a const int (intrule fparam_lit,
 *   fparam_n, intrule2 fparam2_lit); a series or input argument does not, and a typed parameter never does.
 * - a v6 library under a v5 script runs under v6 rules (tfp: `timeframe.period` is "1D" in the library, "D" in the script).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 13 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 100 + i, volume: 1 }));

function run(src: string, opts: { timeframe?: string; libraries?: Record<string, string> } = {}): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: opts.timeframe ?? "60", mintick: 0.01, timezone: "Etc/UTC" });
  const c = s.compile(src, opts.libraries ? { libraries: opts.libraries } as any : undefined);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const series = (r: any, title: string): number[] => r.series.find((x: any) => x.title === title).data
  .map((p: any) => p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN));
const head = (v: number) => v >= 5 ? `//@version=${v}\nindicator("t")\n` : `//@version=${v}\nstudy("t")\n`;
const title = (v: number, expr: string, name: string) => v >= 5 ? `plot(${expr}, "${name}")` : `plot(${expr}, title="${name}")`;
const NaN_ = NaN;

describe("ta.stoch: 0/0 repeats the previous output, x/0 sets it to na", () => {
  for (const v of [1, 2, 3, 4, 5, 6]) {
    it(`v${v}`, () => {
      const k = v < 4 ? "n" : "bar_index";
      const fn = v < 5 ? "stoch" : "ta.stoch";
      const r = run(`${head(v)}hh = ${k} >= 3 and ${k} < 6 ? 20 : 10
ll = 10
s = ${k} < 6 ? 15 : ${k} < 9 ? 12 : ${k} < 12 ? 10 : 12
${title(v, `${fn}(s, hh, ll, 3)`, "s")}
`);
      expect(series(r, "s")).toEqual([NaN_, NaN_, NaN_, 50, 50, 50, 20, 20, NaN_, NaN_, NaN_, NaN_, NaN_]);
    });
  }
});

describe("an na offset reads the current bar in every version", () => {
  for (const v of [1, 2, 3, 4, 5, 6]) {
    it(`v${v}: close[na] - close is 0`, () => {
      const r = run(`${head(v)}o = close > 0 ? na : 1
${title(v, "close[o] - close", "d")}
`);
      expect(series(r, "d")).toEqual(Array(13).fill(0));
    });
  }
});

describe("v5 compound assignment of a const int keeps the name const", () => {
  const want = { 4: 45.5, 5: 45, 6: 45.5 } as Record<number, number>;
  for (const v of [4, 5, 6]) {
    it(`v${v}: c = 89; c += 2; c / 2 is ${want[v]}`, () => {
      const r = run(`${head(v)}c = 89
c += 2
${title(v, "c / 2", "t")}
`);
      expect(series(r, "t").pop()).toBe(want[v]);
    });
  }
  it("v5: -= and *= too", () => {
    const r = run(`${head(5)}a = 89
a -= 1
b = 45
b *= 2
${title(5, "a / 3 + b / 4", "t")}
`);
    // a = 88 and b = 90 are const ints: 88 / 3 = 29, 90 / 4 = 22
    expect(series(r, "t").pop()).toBe(51);
  });
  it("v5: a series right side makes it non-const", () => {
    const r = run(`${head(5)}c = 89
c += bar_index * 0
${title(5, "c / 2", "t")}
`);
    expect(series(r, "t").pop()).toBe(44.5);
  });
});

describe("an untyped parameter follows the call site (v4, v5)", () => {
  for (const v of [4, 5]) {
    const f = "f(a) => a / 2";
    it(`v${v}: a literal argument truncates, a series or input one does not`, () => {
      const r = run(`${head(v)}n = 89
${f}
s = bar_index * 0 + 89
inp = ${v === 4 ? "input(89)" : "input.int(89)"}
${title(v, "f(89)", "lit")}
${title(v, "f(n)", "constname")}
${title(v, "f(s)", "series")}
${title(v, "f(inp)", "input")}
`);
      expect(series(r, "lit").pop()).toBe(44);
      expect(series(r, "constname").pop()).toBe(44);
      expect(series(r, "series").pop()).toBe(44.5);
      expect(series(r, "input").pop()).toBe(44.5);
    });
    it(`v${v}: two parameters, both const`, () => {
      const r = run(`${head(v)}f2(a, b) => a / b
${title(v, "f2(89, 2)", "both")}
${title(v, "f2(89, close * 0 + 2)", "second_series")}
${title(v, "f2(close * 0 + 89, 2)", "first_series")}
`);
      expect(series(r, "both").pop()).toBe(44);
      expect(series(r, "second_series").pop()).toBe(44.5);
      expect(series(r, "first_series").pop()).toBe(44.5);
    });
  }
  for (const v of [1, 2, 3]) {
    it(`v${v}: a parameter is never const`, () => {
      const r = run(`${head(v)}f(a) => a / 2
${title(v, "f(89)", "t")}
`);
      expect(series(r, "t").pop()).toBe(44.5);
    });
  }
  it("v5: a typed parameter never truncates", () => {
    const r = run(`${head(5)}g(int a) => a / 2
gs(simple int a) => a / 2
${title(5, "g(89)", "t")}
${title(5, "gs(89)", "u")}
`);
    expect(series(r, "t").pop()).toBe(44.5);
    expect(series(r, "u").pop()).toBe(44.5);
  });
  it("v6: never truncates", () => {
    const r = run(`${head(6)}f(a) => a / 2
${title(6, "f(89)", "t")}
`);
    expect(series(r, "t").pop()).toBe(44.5);
  });
  it("v5: the same function called with a const then a series argument", () => {
    const r = run(`${head(5)}f(a) => a / 2
${title(5, "f(89) + f(close * 0 + 89)", "t")}
`);
    expect(series(r, "t").pop()).toBe(44 + 44.5);
  });
});

describe("a library runs under its own version's rules", () => {
  const lib = (v: number) => `//@version=${v}\nlibrary("L")\nexport q() => 15 / 16\nexport tf() => timeframe.period\n`;
  const script = (v: number) => `${head(v)}import me/L/1 as l
plot(l.q(), "q")
plot(l.tf() == "D" ? 1 : l.tf() == "1D" ? 2 : 0, "libtf")
plot(timeframe.period == "D" ? 1 : timeframe.period == "1D" ? 2 : 0, "owntf")
`;
  it("a v6 library under a v5 script: v6 division and `1D`, the script keeps `D`", () => {
    const r = run(script(5), { timeframe: "D", libraries: { "me/L/1": lib(6) } });
    expect(series(r, "q").pop()).toBe(0.9375);
    expect(series(r, "libtf").pop()).toBe(2);
    expect(series(r, "owntf").pop()).toBe(1);
  });
  it("a v6 library under a v6 script", () => {
    const r = run(script(6), { timeframe: "D", libraries: { "me/L/1": lib(6) } });
    expect(series(r, "q").pop()).toBe(0.9375);
    expect(series(r, "libtf").pop()).toBe(2);
    expect(series(r, "owntf").pop()).toBe(2);
  });
  it("a v5 library under a v5 script is unchanged", () => {
    const r = run(script(5), { timeframe: "D", libraries: { "me/L/1": lib(5) } });
    expect(series(r, "q").pop()).toBe(0);
    expect(series(r, "libtf").pop()).toBe(1);
  });
});
