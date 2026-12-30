/**
 * `p[n]` on a function parameter whose argument is an expression, read only on some calls, against
 * TradingView (probe _probes/r2s-2026-12 k8, BINANCE:BTCUSDT 1h, v1-v6, 2026-12-26):
 * `g(x) => bar_index % 3 == 0 ? x[1] : -1.0`, called on EVERY bar with `close - 1` or `close * 2 + open`,
 * reads the argument of the previous bar's call on all 457 reading bars in every version. The engine
 * recorded the argument only on calls where the `[]` ran, so it was na there (v4-v6), and an Ehlers
 * SuperSmoother written as `c1 * (x + x[1]) / 2 + ...` in a ternary branch went na every third bar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const CLOSES = [10, 13, 12, 15, 14, 17, 16, 19, 18, 21, 20, 23];
const OPENS = CLOSES.map((c) => c - 0.5);

function run(src: string): Record<string, number[]> {
  const bars = CLOSES.map((c, i) => ({ time: 1_700_000_000_000 + i * 3_600_000, open: OPENS[i], high: c + 1, low: c - 1, close: c, volume: 1 }));
  const s = new Session();
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return Object.fromEntries(r.series.map((x: any) => [x.title, x.data.map((p: any) => (p == null ? NaN : p.value ?? p))]));
}

function probe(v: number): string {
  const hdr = v === 1 ? "" : `//@version=${v}\n`;
  const decl = v >= 5 ? 'indicator("t")' : 'study("t")';
  const bi = v <= 3 ? "n" : "bar_index";
  const ty = v >= 5 ? "float " : "";
  return `${hdr}${decl}
g(${ty}x) => ${bi} % 3 == 0 ? x[1] : -1.0
plot(g(close), title="param")
plot(g(close - 1), title="expr")
plot(g(close * 2 + open), title="expr2")
`;
}

describe.each([1, 2, 3, 4, 5, 6])("v%i: a parameter's history holds every call's argument", (v) => {
  const out = run(probe(v));
  it("reads the previous bar's argument where only some calls read it", () => {
    for (let i = 3; i < CLOSES.length; i += 3) {
      expect(out.param[i]).toBe(CLOSES[i - 1]);
      expect(out.expr[i]).toBe(CLOSES[i - 1] - 1);
      expect(out.expr2[i]).toBe(CLOSES[i - 1] * 2 + OPENS[i - 1]);
    }
    expect(out.expr[1]).toBe(-1);
  });
});

describe("a recursive filter reading x[1] in a branch (v6)", () => {
  it("is never na once seeded", () => {
    const out = run(`//@version=6
indicator("t")
ss(float x) =>
    float y = na
    y := na(x) ? na : na(y[1]) or na(y[2]) ? x : 0.5 * (x + x[1]) / 2.0 + 0.3 * y[1] + 0.2 * y[2]
    y
plot(ss(close - ta.lowest(low, 3)), "f")
`);
    expect(out.f.slice(2).every((x) => !Number.isNaN(x))).toBe(true);
  });
});
