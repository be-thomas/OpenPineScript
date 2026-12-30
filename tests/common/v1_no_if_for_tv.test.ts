/**
 * Pine v1 has no `if` and no `for` (TradingView, probes dev-docs/tv-parity/_probes/vprobe-trades2-2026-12/loops/{v1_for,v1_if},
 * captures b3-out/{24_v1_for,25_v1_if}): the v1 compiler answers
 *   "Script could not be translated from: for i = 0 to 2"
 *   "no viable alternative at input 'if'. Try to add line '//@version=2' to the top of your script".
 * Both are accepted from v2.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const errors = (v: number, body: string) => new Session().compile(`//@version=${v}\nstudy("t")\nf(x) =>\n${body}\nplot(f(close))\n`).errors;
const FOR = "    for i = 0 to 2\n        x[i]";
const IF = "    if x > 1\n        1";

describe("v1 refuses `for` and `if`", () => {
  it("for: Script could not be translated from the loop header", () => {
    const e = errors(1, FOR);
    expect(e).toHaveLength(1);
    expect(e[0].message).toContain("Script could not be translated from: for i = 0 to 2");
  });

  it("for with a step names the whole header", () => {
    expect(errors(1, "    for i = 0 to 4 by 2\n        x[i]")[0].message).toContain("Script could not be translated from: for i = 0 to 4 by 2");
  });

  it("if: no viable alternative, with the hint to add //@version=2", () => {
    const e = errors(1, IF);
    expect(e).toHaveLength(1);
    expect(e[0].message).toContain("no viable alternative at input 'if'. Try to add line '//@version=2' to the top of your script");
  });

  it("a script with no //@version line is v1 and is refused too", () => {
    expect(new Session().compile(`study("t")\nf(x) =>\n${IF}\nplot(f(close))\n`).errors[0].message).toContain("no viable alternative at input 'if'");
  });

  for (const v of [2, 3, 4, 5, 6]) {
    it(`v${v} accepts both`, () => {
      const head = v >= 5 ? `//@version=${v}\nindicator("t")` : `//@version=${v}\nstudy("t")`;
      for (const body of [FOR, IF]) expect(new Session().compile(`${head}\nf(x) =>\n${body}\nplot(f(close))\n`).errors).toEqual([]);
    });
  }
});
