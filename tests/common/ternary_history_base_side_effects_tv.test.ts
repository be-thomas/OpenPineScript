/**
 * The base of `(expr)[n]` in a lazy ternary branch runs on every bar whatever the base is, side effects and
 * run-time errors included (TradingView BINANCE:BTCUSDT 1h, 1,372 bars, probes r4rev-2026-12 b_* v4, v5, v6):
 *  - `arr.size() > 0 ? (arr.get(0) * 2)[1] : na` and `... ? arr.get(0)[1] : na` stop on bar 0 with
 *    "In 'array.get()' function. Index 0 is out of bounds, array size is 0.";
 *  - `d ? (label.new(bar_index, high, "x")).get_x()[0] : na` and `...[1]` make a label on every bar
 *    (502 labels kept, not one per `d` bar), and `[1]` reads the label made on the bar before (x = bar_index - 1);
 *  - a user function that draws, `d ? f(close)[1] : na`, also draws on every bar (502 labels);
 *  - `d ? g()[1] : na` with `g() => ta.cum(1)` is bar_index on the `d` bars.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const N = 1372;
const bars: Candle[] = Array.from({ length: N }, (_, i) => {
  const c = 100 + Math.sin(i / 9) * 5;
  return { time: Date.UTC(2026, 0, 1) + i * 3600000, open: c - 0.5, high: c + 1, low: c - 1, close: c, volume: 10 };
});

function run(src: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c = s.compile(src);
  expect(c.errors ?? []).toEqual([]);
  return s.runHistory(bars) as any;
}
const head = (v: number) => (v === 4 ? `//@version=4\nstudy("p", max_labels_count = 500)\n` : `//@version=${v}\nindicator("p", max_labels_count = 500)\n`);
const series = (r: any, t: string) => r.series.find((s: any) => s.title === t).data.map((d: any) => (d == null ? null : typeof d === "number" ? d : d.value));
const labels = (r: any) => (r.drawings as any[]).filter(d => d.kind === "label");

describe("lazy ternary: every (expr)[n] base runs on every bar (TradingView v4-v6)", () => {
  for (const v of [4, 5, 6]) {
    const arr = v === 4 ? "var arr = array.new_float()\nif bar_index == 20\n    array.push(arr, close)\n" : "var arr = array.new_float()\nif bar_index == 20\n    arr.push(close)\n";
    const size = v === 4 ? "array.size(arr)" : "arr.size()";
    const get = v === 4 ? "array.get(arr, 0)" : "arr.get(0)";
    for (const [name, rhs] of [["get", `(${get} * 2)[1]`], ["get2", `${get}[1]`]]) {
      it(`v${v} ${name}: array.get in the branch stops on bar 0`, () => {
        const r = run(`${head(v)}${arr}a = ${size} > 0 ? ${rhs} : na\nplot(a, "a")\n`);
        expect(r.errors.map((e: any) => [e.bar, e.message])).toEqual([[0, "In 'array.get()' function. Index 0 is out of bounds, array size is 0."]]);
      });
    }
    const getx = (n: number) => (v === 4 ? `label.get_x(label.new(bar_index, high, "x"))[${n}]` : `(label.new(bar_index, high, "x")).get_x()[${n}]`);
    for (const n of [0, 1]) {
      it(`v${v} label.new(...).get_x()[${n}] in the branch draws on every bar`, () => {
        const r = run(`${head(v)}d = bar_index % 50 == 0\nx = d ? ${getx(n)} : na\nplot(x, "x")\n`);
        expect(labels(r).length).toBe(502);
        const x = series(r, "x");
        for (let i = 50; i < N; i += 50) expect(x[i]).toBe(i - n);
      });
    }
    it(`v${v} a drawing user function in the branch draws on every bar`, () => {
      const r = run(`${head(v)}f(v) =>\n    label.new(bar_index, v, "f")\n    v\nd = bar_index % 50 == 0\ny = d ? f(close)[1] : na\nplot(y, "y")\n`);
      expect(labels(r).length).toBe(502);
      const y = series(r, "y");
      for (let i = 50; i < N; i += 50) expect(y[i]).toBeCloseTo(bars[i - 1].close, 9);
    });
    it(`v${v} a stateful user function in the branch runs on every bar`, () => {
      const r = run(`${head(v)}g() => ${v === 4 ? "cum(1)" : "ta.cum(1)"}\nd = bar_index % 50 == 0\ny = d ? g()[1] : na\nplot(y, "y")\n`);
      const y = series(r, "y");
      for (let i = 50; i < N; i += 50) expect(y[i]).toBe(i);
    });
  }
});
