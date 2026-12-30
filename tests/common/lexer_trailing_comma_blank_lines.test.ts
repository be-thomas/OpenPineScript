/**
 * A trailing comma looks ahead past blank and comment-only lines to the next line with code. The LBEG tokens of those
 * lines used to be queued and measured later against the stream's CURRENT position (already on the next code line), so a
 * comment line or a whitespace-only line after `a = 1,` was read as a real indented line: a false BEGIN/END, and a valid
 * script was refused. Expected values are what main (bf8e529) gives for the same scripts.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function last(version: number, body: string): number {
  const head = version >= 5 ? `//@version=${version}\nindicator("t")` : `//@version=${version}\nstudy("t")`;
  const s = new Session();
  const c = s.compile(`${head}\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r.series[0].data.at(-1).value;
}

const cases: Record<string, string> = {
  "a comment line": "a = 1,\n    // note\nb = 2\nplot(a + b)",
  "a column-0 comment line": "a = 1,\n// note\nb = 2\nplot(a + b)",
  "a block comment line": "a = 1,\n    /* note */\nb = 2\nplot(a + b)",
  "a whitespace-only line": "a = 1,\n    \nb = 2\nplot(a + b)",
  "an empty line": "a = 1,\n\nb = 2\nplot(a + b)",
  "several blank and comment lines": "a = 1,\n\n    // one\n  \n// two\nb = 2\nplot(a + b)",
  "a more-indented comment in a function body": "f(x) =>\n    a = x,\n            // note\n    b = a + 1\n    b\nplot(f(1) + 1)",
  "a column-0 comment after a comma line in an if": "r = 0.0\nif close > 0\n    a = 1,\n// note\n    r := a + 2\nplot(r)",
};

describe("trailing comma followed by blank and comment lines", () => {
  for (const version of [1, 2, 3, 4, 5, 6]) {
    for (const [name, body] of Object.entries(cases)) {
      // v1 has no `if` block (main refuses that script too)
      const run = version === 1 && name.includes(" if") ? it.skip : it;
      run(`v${version}: ${name}`, () => {
        expect(last(version, body)).toBe(3);
      });
    }
  }
});
