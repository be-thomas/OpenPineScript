/**
 * Smoke test: a v6 script with many small functions and many calls compiles and runs. Merging identical function bodies
 * (`mergedSpecs`) re-keyed every definition for every definition, so compile time grew with the square of the function
 * count (44 s against 10 s on main for a large script). No timing assert: the keys are now computed once per compile.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function manyFunctions(nFuncs: number, nCalls: number): string {
  const lines = ["//@version=6", 'indicator("many")'];
  // every third function repeats the body of the one before it (merged), the rest are distinct
  for (let i = 0; i < nFuncs; i++) {
    const k = i % 3 === 2 ? i - 1 : i;
    lines.push(`f${i}(a${i}, b${i}) => a${i} * ${k} + b${i} - ${k % 7}`);
  }
  lines.push("float s = 0.0");
  for (let j = 0; j < nCalls; j++) lines.push(`s += f${j % nFuncs}(close, ${j % 5})`);
  lines.push("plot(s)");
  return lines.join("\n") + "\n";
}

describe("a script with many functions and calls", () => {
  it("compiles and runs", () => {
    const s = new Session();
    const c = s.compile(manyFunctions(300, 3000));
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(Number.isFinite(r.series[0].data.at(-1).value)).toBe(true);
  });

  it("merges identical bodies as before (the later function reads the first one's parameter names)", () => {
    const s = new Session();
    const c = s.compile('//@version=6\nindicator("m")\nfo(open) => open\nfl(low) => low\nplot(fo(3) + fl(4))\n');
    expect(c.errors).toEqual([]);
    expect((s.runHistory(bars) as any).series[0].data.at(-1).value).toBe(20);   // both read `open` (10) for a const call
  });
});
