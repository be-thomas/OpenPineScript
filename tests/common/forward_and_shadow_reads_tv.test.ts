/**
 * Reads of a name above the line that declares it in the same scope. TradingView probes _probes/fx1-2026-12/e4
 * (BINANCE:BTCUSDT 1h). Synthetic scripts only. Each of these threw "Cannot access 'opsv2_x' before
 * initialization" on the first bar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 60 }, (_, i) => ({
  time: T0 + i * H, open: 100 + i, high: 110 + i, low: 90 + i, close: 100 + (i % 7), volume: 1000,
}));

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}
const col = (r: any, title: string): number[] => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const head = (v: number, t: string) => (v >= 5 ? `//@version=${v}\nindicator("${t}")` : `//@version=${v}\nstudy("${t}")`);

describe("a function's local read above its declaration (v1, v2)", () => {
  // e4-fwd-v1/v2: `a = nz(b[1]) + 1` above `b = a > 5 ? 0 : a` cycles 1, 2, 3, 4, 5, 0 (b[1] is the previous bar's b).
  it.each([1, 2])("v%i: b[1] is the previous bar's b", (v) => {
    const r = run(`${head(v, "t")}\nf(src) =>\n    a = nz(b[1]) + 1\n    b = a > 5 ? 0 : a + src * 0\n    b\nplot(f(close), "fb")\n`);
    col(r, "fb").forEach((x, i) => expect(x, `bar ${i}`).toBe([1, 2, 3, 4, 5, 0][i % 6]));
  });
});

describe("a local declared below a read of the outer variable of its name (v4-v6)", () => {
  // e4-late-v4/v5/v6: the reads above the local declaration are the script-level g's.
  it.each([4, 5, 6])("v%i: in a function and in an if block", (v) => {
    const r = run(`${head(v, "t")}\ng = close * 0 + bar_index\nout = 0.0\nf() =>\n    a = g * 2\n    g = 5\n    a + g\n`
      + `if bar_index > 0\n    b = g * 3\n    g = 7\n    out := b + g\nplot(f(), "f")\nplot(out, "out")\n`);
    col(r, "f").forEach((x, i) => expect(x, `bar ${i}`).toBe(2 * i + 5));
    col(r, "out").forEach((x, i) => expect(x, `bar ${i}`).toBe(i > 0 ? 3 * i + 7 : 0));
  });

  // e4-tup-v4/v5/v6: `[g, h] = f(g)` in a block declares new locals; f reads the outer g, which keeps counting.
  it.each([4, 5, 6])("v%i: a tuple declaration that reads the outer name", (v) => {
    const r = run(`${head(v, "t")}\nvar float g = 1.0\nfloat out = na\nf(x) => [x + 1, x * 2]\nif bar_index % 2 == 0\n    [g, h] = f(g)\n`
      + `    out := g * 10 + h\ng := g + 1\nplot(out, "out")\nplot(g, "g")\n`);
    col(r, "g").forEach((x, i) => expect(x, `bar ${i}`).toBe(i + 2));
    col(r, "out").forEach((x, i) => {
      const G = i + 1;
      if (i % 2 === 0) expect(x, `bar ${i}`).toBe((G + 1) * 10 + 2 * G);
      else expect(x, `bar ${i}`).toBeNaN();
    });
  });
});
