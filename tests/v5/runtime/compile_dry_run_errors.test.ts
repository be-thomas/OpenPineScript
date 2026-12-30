/**
 * `Session.compile` runs the script for one bar to discover its inputs and
 * declaration. An error THROWN by that bar is the script's, at run time, and
 * was reported with phase "transpile" — so a host showed "compile error" for
 * `array.get(a, 5)` on a two-element array. Same shape, same line and column
 * as a `runHistory` error; only `phase` differs from before.
 *
 * Since errors stream 2026-12 (C1) a run-time error on the dry bar no longer
 * fails compile() at all: the dry bar's made-up candle (every price 1) raises
 * what no real bar does, so compile() succeeds and runHistory reports the
 * error at the real bar. A script that never declared itself still stops here.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../../runtime/v1/session";

describe("an error on the compile dry run", () => {
  it("does not fail compile(); runHistory reports it as phase runtime, with its line, at the bar", () => {
    const s = new Session();
    const c = s.compile([
      '//@version=5',
      'indicator("t")',                      // 2
      'a = array.from(1.0, 2.0)',            // 3
      'y = array.get(a, 5)',                 // 4  <- fails on every bar
      'plot(y)',                             // 5
    ].join("\n"));
    expect(c.errors).toEqual([]);
    expect(c.meta).not.toBeNull();
    const r: any = s.runHistory([0, 1, 2].map((i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 })));
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({
      phase: "runtime", line: 4, col: 4, severity: "error", bar: 0,
      message: "In 'array.get()' function. Index 5 is out of bounds, array size is 2.",
    });
    expect(() => structuredClone(r)).not.toThrow();
  });

  it("a dry-bar-only error (high - low = 0) does not fail compile() and a real run is clean", () => {
    // C1: every price is 1 on the dry bar. Same shape as dev-docs capture 1c35fcb469 (ran on TradingView).
    const s = new Session();
    const c = s.compile('//@version=6\nindicator("t")\nif last_bar_index < 3\n    runtime.error("Not enough history")\nplot((close - low) / (high - low))\n');
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory([0, 1, 2, 3, 4].map((i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 3, low: 0, close: 1, volume: 1 })));
    expect(r.errors).toEqual([]);
  });

  it("stays phase transpile for an error the transpiler raises", () => {
    const c = new Session().compile('//@version=5\nindicator("t")\nplot(nosuchthing)\n');
    expect(c.errors[0].phase).toBe("transpile");
  });

  it("is phase transpile when it is about the script: a built-in the version lacks", () => {
    const c = new Session().compile('//@version=3\nstudy("x")\nplot(obv)\n');
    expect(c.errors).toHaveLength(1);
    expect(c.errors[0]).toMatchObject({ phase: "transpile", severity: "error" });
    expect(c.errors[0].message).toMatch(/'obv' is not available in Pine Script v3/);
  });

  it("is phase transpile for a name the version bans: bar_index in v1", () => {
    const c = new Session().compile('//@version=1\nstudy("x")\nplot(bar_index)\n');
    expect(c.errors).toHaveLength(1);
    expect(c.errors[0]).toMatchObject({ phase: "transpile", severity: "error" });
    expect(c.errors[0].message).toMatch(/'bar_index' is not available in Pine Script v1/);
  });
});
