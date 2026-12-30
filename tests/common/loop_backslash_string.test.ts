/**
 * A string ending in an escaped backslash inside a loop body. `captureLoopResult` scans the emitted JavaScript to find the
 * loop's value and ended a string at a quote only when the character before it was not a backslash, so `"\\\\"` (an escaped
 * backslash, then the real closing quote) kept the scanner "inside a string" for the rest of the body. A `while` then
 * stopped after one pass; a `for` took the wrong return. Both loops run twice here, appending 2 characters to "ab": 4.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function length(version: number, loop: string): number {
  const s = new Session();
  const c = s.compile(`//@version=${version}\nindicator("t")\nstring r = "ab"\n${loop}\nplot(str.length(r))\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r.series[0].data.at(-1).value;
}

describe("a loop body with a string ending in a backslash", () => {
  for (const version of [5, 6]) {
    it(`v${version}: while`, () => {
      expect(length(version, 'int i = 0\nwhile i < 2\n    r := r + "\\\\"\n    i += 1')).toBe(4);
    });
    it(`v${version}: for`, () => {
      expect(length(version, 'for i = 1 to 2\n    r := r + "\\\\"')).toBe(4);
    });
    it(`v${version}: while, an escaped quote and a backslash-quote together`, () => {
      expect(length(version, 'int i = 0\nwhile i < 2\n    r := r + "\\"\\\\"\n    i += 1')).toBe(6);
    });
  }
});
