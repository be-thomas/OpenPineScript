/**
 * The 10,000-bar history limit (RE10007) is the script's own `[]`; the engine's internal reads
 * (ta.obv and the other volume indicators catching up from bar 0) are not limited by it.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({
  time: Date.UTC(2020, 0, 1) + i * 3_600_000, open: 100, high: 101, low: 99, close: 100 + (i % 3), volume: 1 + (i % 7),
}));

function run(src: string, n: number) {
  const s = new Session();
  const c = s.compile(src);
  if (c.errors.length) return { errors: c.errors } as any;
  return s.runHistory(mk(n)) as any;
}

describe("history limit applies to the script's own []", () => {
  for (const fn of ["obv", "accdist", "pvt", "wad", "nvi", "pvi"]) {
    it(`ta.${fn} read after bar 11000 of 12500 runs`, () => {
      const r = run(`//@version=5\nindicator("t")\nfloat x = na\nif bar_index > 11000\n    x := ta.${fn}\nplot(x)\n`, 12500);
      expect(r.errors).toEqual([]);
      expect(r.barsProcessed).toBe(12500);
    });
  }
  it("ta.obv values are the cumulative volume", () => {
    const r = run(`//@version=5\nindicator("t")\nfloat x = na\nif bar_index > 11000\n    x := ta.obv\nplot(x)\n`, 12500);
    expect(r.errors).toEqual([]);
    // volume is 1 + (i % 7); obv adds it on every up-close bar (close cycles 100,101,102) and subtracts on a down one
    let obv = 0;
    const bars = mk(12500);
    for (let i = 1; i < bars.length; i++) obv += Math.sign(bars[i].close - bars[i - 1].close) * bars[i].volume;
    const pts = JSON.stringify(r.plots ?? r);
    expect(pts).toContain(String(obv));
  });
  it("close[10001] still raises RE10007", () => {
    const r = run(`//@version=5\nindicator("t")\nplot(bar_index > 10000 ? close[bar_index] : na)\n`, 10005);
    expect(r.errors[0]?.message).toBe("Invalid number of bars back specified in the history-referencing operator. It accepts a value between 0 and 10000.");
  });
});
