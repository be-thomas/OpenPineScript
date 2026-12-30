/**
 * `/` of two compile-time const ints truncates at v1-v5 (v6 never does). Which NAMES are const ints, per version,
 * read off TradingView plots of `x / 2` with x worth 89 (or 91): captures under
 * dev-docs/tv-parity/_probes/vprobe-plots-2026-12/ b1-out/{26_intrule-v1..31_intrule-v6} and
 * b2-out/{01_intrule2-v1..06_intrule2-v6, 07_intconst-a-v5 .. 12_intconst-c-v6} (FINDINGS section 7).
 * The data here is synthetic; the expected values are TradingView's (44 truncated, 44.5 not).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 6 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 100 + i, volume: 1 }));

function last(src: string): number {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  const d = r.series.find((x: any) => x.title === "t").data;
  const p = d[d.length - 1];
  return typeof p === "number" ? p : p.value;
}

type Case = { name: string; body: (v: number) => string; want: Partial<Record<1 | 2 | 3 | 4 | 5 | 6, number>> };
const all = (a: number, b: number) => ({ 1: a, 2: a, 3: a, 4: a, 5: a, 6: b } as Case["want"]);
const from = (v0: 1 | 2 | 3 | 4 | 5, a: number, b: number) =>
  Object.fromEntries([1, 2, 3, 4, 5, 6].filter((v) => v >= v0).map((v) => [v, v === 6 ? b : a])) as Case["want"];

const cases: Case[] = [
  { name: "an alias of a const name", body: () => "n = 89\nm = n\nx = m / 2", want: all(44, 44.5) },
  { name: "n + 0", body: () => "n = 89\nnn = n + 0\nx = nn / 2", want: all(44, 44.5) },
  { name: "a literal-condition ternary", body: () => "t = true ? 89 : 90\nx = t / 2", want: all(44, 44.5) },
  { name: "a series-condition ternary is not const", body: () => "t = close > 0 ? 89 : 89\nx = t / 2", want: all(44.5, 44.5) },
  { name: "a global const read in a function", body: () => "n = 89\ng() => n / 2\nx = g()", want: from(2, 44, 44.5) },
  { name: "a function-local const", body: () => "loc() =>\n    j = 89\n    j / 2\nx = loc()", want: from(2, 44, 44.5) },
  { name: "an input is not const", body: (v) => `k = ${v >= 5 ? "input.int" : "input"}(89)\nx = k / 2`, want: all(44.5, 44.5) },
  { name: "`var int` never reassigned", body: () => "var int vi = 89\nx = vi / 2", want: from(4, 44, 44.5) },
  { name: "untyped `var`", body: () => "var vv = 89\nx = vv / 2", want: from(4, 44, 44.5) },
  { name: "`varip int`", body: () => "varip int vp = 89\nx = vp / 2", want: from(4, 44, 44.5) },
  { name: "a function-local `var int`", body: () => "fq() =>\n    var int q = 89\n    q / 2\nx = fq()", want: from(4, 44, 44.5) },
  { name: "`var int` reassigned is not const", body: () => "var int vr = 89\nvr := vr\nx = vr / 2", want: from(4, 44.5, 44.5) },
  { name: "a `var` from an input is not const", body: (v) => `var int vinp = ${v >= 5 ? "input.int" : "input"}(89)\nx = vinp / 2`, want: from(4, 44.5, 44.5) },
  { name: "`r := r`", body: () => "r = 89\nr := r\nx = r / 2", want: { 2: 44.5, 3: 44.5, 4: 44.5, 5: 44, 6: 44.5 } },
  { name: "`r5 := 89` (same value)", body: () => "r5 = 89\nr5 := 89\nx = r5 / 2", want: { 2: 44.5, 3: 44.5, 4: 44.5, 5: 44, 6: 44.5 } },
  { name: "`r2 := 91` takes the new value", body: () => "r2 = 89\nr2 := 91\nx = r2 / 2", want: { 2: 45.5, 3: 45.5, 4: 45.5, 5: 45, 6: 45.5 } },
  { name: "`int tr := tr`", body: () => "int tr = 89\ntr := tr\nx = tr / 2", want: { 4: 44.5, 5: 44, 6: 44.5 } },
  { name: "a conditional `:=` makes the name non-const", body: (v) => `r4 = 89\nif ${v < 4 ? "n" : "bar_index"} >= 0\n    r4 := 89\nx = r4 / 2`, want: { 2: 44.5, 3: 44.5, 4: 44.5, 5: 44.5, 6: 44.5 } },
  { name: "a ternary `:=` on a series is not const", body: () => "r3 = 89\nr3 := close > open ? 91 : r3\nx = r3 / 2", want: { 2: 44.5, 3: 44.5, 4: 44.5, 5: 44.5, 6: 44.5 } },
  { name: "`int xi = na; xi := 89`", body: () => "int xi = na\nxi := 89\nx = xi / 2", want: { 4: 44.5, 5: 44.5, 6: 44.5 } },
  { name: "`int ti = 89`", body: () => "int ti = 89\nx = ti / 2", want: from(4, 44, 44.5) },
  { name: "`float fx = 89`", body: () => "float fx = 89\nx = fx / 2", want: { 4: 44, 5: 44.5, 6: 44.5 } },
  { name: "`const float cf = 89`", body: () => "const float cf = 89\nx = cf / 2", want: { 5: 44.5, 6: 44.5 } },
  { name: "`simple int si = 89`", body: () => "simple int si = 89\nx = si / 2", want: { 5: 44, 6: 44.5 } },
  { name: "`series int sei = 89`", body: () => "series int sei = 89\nx = sei / 2", want: { 5: 44, 6: 44.5 } },
  { name: "`const int ci = 89`", body: () => "const int ci = 89\nx = ci / 2", want: { 5: 44, 6: 44.5 } },
  { name: "a typed parameter is never const", body: () => "g(int a) => a / 2\nx = g(89)", want: { 5: 44.5, 6: 44.5 } },
  { name: "a series built from a const is not const", body: () => "x = (close * 0 + 89) / 2", want: all(44.5, 44.5) },
];

describe("integer division of const-int names, per version", () => {
  for (const c of cases) {
    for (const [vs, want] of Object.entries(c.want)) {
      const v = Number(vs);
      it(`v${v}: ${c.name} -> ${want}`, () => {
        const head = `//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n`;
        const tail = v >= 5 ? `\nplot(x, "t")\n` : `\nplot(x, title="t")\n`;
        expect(last(head + c.body(v) + tail)).toBe(want);
      });
    }
  }
});
