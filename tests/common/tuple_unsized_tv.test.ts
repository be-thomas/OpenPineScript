/**
 * When TradingView v1-v4 checks `[a, b, ...] = f(args)` against f's tuple width (vprobe-tuple3-2026-12,
 * BINANCE:BTCUSDT 1h). The check is skipped when an argument depends on a user function's result or f ends in an
 * `if`. The Pine here is synthetic; the texts, positions and values are TradingView's.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1, i), open: 10, high: 12, low: 9, close: 11 + i, volume: 1,
}));
function run(src: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", session: "24x7" } as any);
  const c = s.compile(src);
  const errors = c.errors.map((e: any) => e.message ?? String(e)).join("\n");
  return { errors, series: errors ? [] : s.runHistory(bars).series };
}
const col = (r: ReturnType<typeof run>, title: string) => r.series.find(s => s.title === title)!.data.map((d: any) => d.value);
const head = (v: number) => v === 1 ? "study(\"t\")\n" : `//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n`;

const g3 = "g(p) =>\n    a = close + p\n    [a, open, high]\n";
const g2 = "g(p) =>\n    a = close + p\n    [a, open]\n";
const g4 = "g(p) =>\n    a = close + p\n    [a, open, high, low]\n";
const H = "h(x) => x * 2\n";
const sizeText = (v: number, l: number, r: number) =>
  v <= 2 ? `Assertion failed: Array lengths are different! lvalue length is ${l} rvalue lenght is ${r}`
  : v === 3 ? `Assertion failed: Tuple lengths are different! lvalue length is ${l} rvalue lenght is ${r}`
  : `Syntax error: Tuple lengths are different! lvalue length is ${l} rvalue length is ${r}.`;
// v4 refuses more names than values (no trigger) with the engine's own text; TradingView's is not captured.
const moreText = (v: number) => v === 4 ? "'g' returns 2 values, but you provided 3 variables." : sizeText(v, 3, 2);
const idx = (n: number, i: number) => `Array index out of bounds! Array size is ${n} index is ${i}`;

for (const v of [1, 2, 3, 4]) {
  describe(`v${v}`, () => {
    const plots = (names: string[]) => names.map(n => `plot(${n}, "${n}")\n`).join("");

    // The argument shapes that hide the width. `:=` needs v2+.
    const triggers: Record<string, string> = {
      "k = h(3)": H + "k = h(3)\n",
      "nested call": H,
      "arithmetic": H + "k0 = h(3)\nk = k0 + 1\n",
      "ternary": H + "k = close > 0 ? h(3) : 1\n",
      "tuple element": "t(x) => [x, x + 1]\n[m1, m2] = t(3)\n",
    };
    const argOf = (name: string) => name === "nested call" ? "h(3)" : name === "tuple element" ? "m1" : "k";
    if (v >= 2) triggers["reassigned"] = H + "k = 1.0\nk := h(3)\n";

    for (const [name, pre] of Object.entries(triggers)) {
      it(`${name}: fewer names take the leading values`, () => {
        const r = run(head(v) + pre + g3 + `[e1, e2] = g(${argOf(name)})\n` + plots(["e1", "e2"]));
        expect(r.errors).toBe("");
        const add = name === "k = h(3)" || name === "nested call" || name === "reassigned" ? 6
          : name === "arithmetic" ? 7 : name === "ternary" ? 6 : 3;
        expect(col(r, "e1")).toEqual([11 + add, 12 + add, 13 + add]);
        expect(col(r, "e2")).toEqual([10, 10, 10]);
      });
      if (v <= 3) {
        it(`${name}: extra names unread are accepted`, () => {
          const r = run(head(v) + pre + g2 + `[e1, e2, e3] = g(${argOf(name)})\n` + plots(["e1", "e2"]));
          expect(r.errors).toBe("");
          expect(col(r, "e2")).toEqual([10, 10, 10]);
        });
        it(`${name}: a read extra is refused at the declaration`, () => {
          const r = run(head(v) + pre + g2 + `[e1, e2, e3] = g(${argOf(name)})\n` + plots(["e1", "e3"]));
          expect(r.errors).toContain(idx(2, 2));
          expect(r.errors).toContain(v === 1 ? "@L1:C0" : /@L\d+:C0/.exec(r.errors)![0]);
          if (v > 1) {
            const line = (head(v) + pre + g2).split("\n").length;
            expect(r.errors).toContain(`@L${line}:C0`);
          }
        });
      } else {
        it(`${name}: more names are refused with the v4 index error`, () => {
          const r = run(head(v) + pre + g2 + `[e1, e2, e3] = g(${argOf(name)})\n` + plots(["e1"]));
          expect(r.errors).toContain(`Syntax error: ${idx(2, 2)}`);
        });
      }
    }

    if (v <= 3) {
      it("4 values into 6 names: unread extras accepted, e3 and e4 hold the values", () => {
        const r = run(head(v) + H + "k = h(3)\n" + g4 + "[e1, e2, e3, e4, e5, e6] = g(k)\n" + plots(["e1", "e2", "e3", "e4"]));
        expect(r.errors).toBe("");
        expect(col(r, "e3")).toEqual([12, 12, 12]);
        expect(col(r, "e4")).toEqual([9, 9, 9]);
      });
      it("4 values into 6 names: the smallest read extra gives the index", () => {
        const base = head(v) + H + "k = h(3)\n" + g4 + "[e1, e2, e3, e4, e5, e6] = g(k)\n";
        expect(run(base + plots(["e6"])).errors).toContain(idx(4, 5));
        expect(run(base + plots(["e5"])).errors).toContain(idx(4, 4));
        expect(run(base + plots(["e5", "e6"])).errors).toContain(idx(4, 4));
      });
    }

    it("a user function result that is not passed does not hide the width", () => {
      expect(run(head(v) + H + "k = h(3)\n" + g2 + "[e1, e2, e3] = g(1)\nplot(e1)\n").errors).toContain(moreText(v));
    });
    it("a builtin result or plain variable as the argument does not hide the width", () => {
      expect(run(head(v) + "k = 1\n" + g2 + "[e1, e2, e3] = g(k)\nplot(e1)\n").errors).toContain(moreText(v));
      expect(run(head(v) + g3 + "[e1, e2] = g(close)\nplot(e1)\n").errors).toContain(sizeText(v, 2, 3));
    });
    it("literal argument, fewer names", () => {
      expect(run(head(v) + g3 + "[e1, e2] = g(1)\nplot(e1)\n").errors).toContain(sizeText(v, 2, 3));
    });

    // v1 has no `if` expression.
    if (v >= 2) describe("a function ending in an if", () => {
      const gi = "g(p) =>\n    if close > open\n        [close[p], open[p]]\n    else\n        [open[p], close[p]]\n";
      if (v <= 3) {
        it("extras unread are accepted", () => {
          const r = run(head(v) + gi + "[e1, e2, e3] = g(1)\nplot(e1)\n");
          expect(r.errors).toBe("");
        });
        it("an extra read gives the index error", () => {
          expect(run(head(v) + gi + "[e1, e2, e3] = g(1)\nplot(e3)\n").errors).toContain(idx(2, 2));
        });
        it("fewer names are accepted with the leading value", () => {
          const r = run(head(v) + gi + "[e1] = g(1)\nplot(e1, \"e1\")\n");
          expect(r.errors).toBe("");
        });
      } else {
        it("more names are refused with the v4 index error", () => {
          expect(run(head(v) + gi + "[e1, e2, e3] = g(1)\nplot(e1)\n").errors).toContain(`Syntax error: ${idx(2, 2)}`);
        });
      }
    });
  });
}

describe("v5 and v6 are unchanged", () => {
  for (const v of [5, 6]) {
    it(`v${v}: a user function argument still refused both ways`, () => {
      const pre = head(v) + H + "k = h(3)\n";
      expect(run(pre + g2 + "[e1, e2, e3] = g(k)\nplot(e1)\n").errors).not.toBe("");
      expect(run(pre + g3 + "[e1, e2] = g(k)\nplot(e1)\n").errors).not.toBe("");
    });
  }
});
