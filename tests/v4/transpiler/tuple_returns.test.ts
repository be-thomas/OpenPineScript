/**
 * A user-defined function that returns a tuple.
 *
 * SOURCING. From the manual's user-defined functions page, under "Functions
 * that return multiple results":
 *
 *   "Sometimes, a function must perform multiple calculations and return
 *    separate results for each one. Programmers can write functions that return
 *    MULTIPLE values or references by using a tuple as the FINAL STATEMENT in
 *    the function's body."
 *
 * with the example
 *
 *     sumDiff(float val1, float val2) =>
 *         [val1 + val2, val1 - val2]
 *
 *     [sum, diff] = sumDiff(math.random(), math.random())
 *
 * and the rule for reading one back: "the script must use a tuple declaration
 * containing one NEW variable for each returned item. It is not possible to
 * reassign existing tuples or to use previously declared variables within
 * them."
 *
 * ── Which versions ──────────────────────────────────────────────────────────
 *
 * v4 onward by the manual, and v1–v3 as well by probe: TradingView compiles it
 * at v1, v2 and v3 (dev-docs/tv-parity/_probes/corpus98/p5_v{1,2,3}_tuple,
 * 2026-11-14). The refusal rejected eight of TradingView's own published
 * scripts — among them the example on its error-messages page ABOUT tuples.
 */
import { describe, it, expect } from "vitest";
import { transpile, compileScript } from "../../../transpiler/common";
import { compile, Context } from "../../../runtime/v5";

const HEAD_V5 = '//@version=5\nindicator("t")\n';

const head = (v: number) =>
  v === 1 ? 'study("t")\n'
          : `//@version=${v}\n${v >= 5 ? 'indicator("t")' : 'study("t")'}\n`;

function read(src: string, name: string): any {
  const { js, profile } = compileScript(src);
  const ctx = new Context(profile);
  const exec = compile(js.replace(/\blet\b/g, "var "), ctx, Object.create(null));
  ctx.setBar(0, 10, 12, 9, 11, 100);
  exec();
  return ctx.vars.get("opsv2_" + name)?.valueOf();
}

describe("a tuple body, read back by a tuple declaration", () => {
  for (const v of [1, 2, 3, 4, 5]) {
    const SUMDIFF = "sumDiff(a, b) =>\n    [a + b, a - b]\n[s, d] = sumDiff(7.0, 3.0)\n";

    it(`v${v}: both values arrive`, () => {
      expect(read(head(v) + SUMDIFF, "s")).toBe(10);
      expect(read(head(v) + SUMDIFF, "d")).toBe(4);
    });

    it(`v${v}: a single-line body works too`, () => {
      const src = head(v) + "pair(x) => [x, x + 1]\n[a, b] = pair(5.0)\n";
      expect(read(src, "a")).toBe(5);
      expect(read(src, "b")).toBe(6);
    });

    it(`v${v}: three values`, () => {
      const src = head(v) + "trio(x) =>\n    [x, x * 2, x * 3]\n[a, b, c] = trio(4.0)\n";
      expect(read(src, "c")).toBe(12);
    });

    it(`v${v}: the tuple may follow other statements`, () => {
      // "a tuple as the FINAL statement" — the rest of the body still runs.
      const src = head(v) +
        "f(x) =>\n    y = x * 2\n    z = y + 1\n    [y, z]\n[a, b] = f(3.0)\n";
      expect(read(src, "a")).toBe(6);
      expect(read(src, "b")).toBe(7);
    });

    it(`v${v}: items may have different types`, () => {
      // "The items in a function's returned tuple can have different types."
      const src = head(v) + 'f() =>\n    ["ok", 2.0]\n[t, n] = f()\n';
      expect(read(src, "t")).toBe("ok");
      expect(read(src, "n")).toBe(2);
    });
  }
});

describe("arity is checked against the definition", () => {
  it("too few variables is refused at v4, and says how many there are", () => {
    const src = head(4) + "trio(x) =>\n    [x, x, x]\n[a, b] = trio(1.0)\n";
    expect(() => transpile(src)).toThrow(/Syntax error: Tuple lengths are different! lvalue length is 2 rvalue length is 3\./);
  });

  // TradingView (probes c7_*, w_c7_*, vprobe-errorsCD-2026-12) drops the trailing values only for a function WITH a
  // parameter whose value is an `if` / `switch` block (v4, v5, v6): the shape behind the published scripts that unpack
  // a 3-tuple into two. Every other shape is refused at every version.
  it("too few variables is refused at v5 for a plain tuple, with TradingView's text", () => {
    const src = head(5) + "trio(x) =>\n    [x, x, x]\n[a, b] = trio(1.0)\n";
    expect(() => transpile(src)).toThrow(/The quantities of tuple elements on each side of the assignment operator do not match\. The right side has 3 but the left side has 2\./);
  });

  it("too few variables is accepted for a parameter function returning an if block, the trailing values dropped", () => {
    const body = "trio(x) =>\n    if x > 0\n        [x, x, x]\n    else\n        [x, x, x]\n[a, b] = trio(1.0)\n";
    for (const v of [4, 5]) expect(() => transpile(head(v) + body)).not.toThrow();
  });

  it("too many is refused the same way", () => {
    const src = head(5) + "pair(x) =>\n    [x, x]\n[a, b, c] = pair(1.0)\n";
    expect(() => transpile(src)).toThrow(/'pair' returns 2 values, but you provided 3/);
  });

  it("a function whose body is NOT a tuple is refused", () => {
    const src = head(5) + "single(x) =>\n    x * 2\n[a, b] = single(1.0)\n";
    expect(() => transpile(src)).toThrow(/'single' does not return a tuple/);
  });

  it("the check survives a forward reference", () => {
    // Pine permits calling a function declared further down, so the arity
    // cannot be read off the emitter's own left-to-right walk.
    const src = head(5) + "[a, b] = pair(1.0)\npair(x) =>\n    [x, x + 1]\n";
    expect(read(src, "b")).toBe(2);
  });
});

describe("a body that ends in an `if`", () => {
  /**
   * An `if` in value position evaluates to whichever branch runs, so a function
   * ending in one returns a tuple when its branches do. TradingView's own v4
   * drawings page is built on this:
   *
   *     if isFound and length * 2 <= bar_index
   *         [bar_index[length], p]
   *     else
   *         [int(na), float(na)]
   */
  const PIVOT =
    "f(up) =>\n" +
    "    if up\n" +
    "        [1.0, 2.0]\n" +
    "    else\n" +
    "        [3.0, 4.0]\n";

  it("takes the taken branch's values", () => {
    expect(read(head(5) + PIVOT + "[a, b] = f(true)\n", "a")).toBe(1);
    expect(read(head(5) + PIVOT + "[a, b] = f(false)\n", "a")).toBe(3);
  });

  it("...and its arity is the branches'", () => {
    expect(() => transpile(head(5) + PIVOT + "[a, b, c] = f(true)\n"))
      .toThrow(/Array index out of bounds! Array size is 2 index is 2/);
  });

  it("an `else if` chain is followed too", () => {
    const src = head(5) +
      "f(n) =>\n" +
      "    if n > 2\n" +
      "        [1.0, 2.0]\n" +
      "    else if n > 1\n" +
      "        [3.0, 4.0]\n" +
      "    else\n" +
      "        [5.0, 6.0]\n" +
      "[a, b] = f(2.0)\n";
    expect(read(src, "a")).toBe(3);
  });

  it("an `if` whose branches are NOT tuples is still not a tuple", () => {
    const src = head(5) +
      "f(up) =>\n    if up\n        1.0\n    else\n        2.0\n[a, b] = f(true)\n";
    expect(() => transpile(src)).toThrow(/does not return a tuple/);
  });
});

describe("as request.security's expression", () => {
  it("a user function returning a tuple gives the request a tuple", () => {
    // The shape on TradingView's error-messages page: the width is a fact about
    // the DEFINITION, not about the literal argument.
    const src = head(5) +
      "f() =>\n    [close, close * 2]\n" +
      '[a, b] = request.security(syminfo.tickerid, "1D", f())\n';
    expect(() => transpile(src)).not.toThrow();
  });

  it("a bracketed literal still works", () => {
    const src = head(5) +
      '[o, h] = request.security(syminfo.tickerid, "1D", [open, high])\n';
    expect(() => transpile(src)).not.toThrow();
  });

  it("a scalar-returning function is still not a tuple", () => {
    const src = head(5) +
      "f() =>\n    close\n" +
      '[a, b] = request.security(syminfo.tickerid, "1D", f())\n';
    expect(() => transpile(src)).toThrow(/does not return a tuple/);
  });
});

describe("a METHOD CHAIN destructured", () => {
  /**
   * The value being unpacked is the LAST link's:
   *
   *     [sampleMean, highBand, lowBand] =
   *         sourceArray.maintainQueue(sourceInput, newSample).calcBB(multiplier, newSample)
   *
   * from the manual's Methods page, where `maintainQueue` "returns ...
   * `srcArray` object" and `calcBB` returns "a tuple containing the basis,
   * upper band, and lower band respectively". The arity check read the call's
   * own `id` — the receiver plus the FIRST method — and so asked
   * `maintainQueue` whether it returns a tuple, which it does not.
   */
  const CHAIN = HEAD_V5 +
    "method twice(array<float> self) =>\n    self\n" +
    "method stats(array<float> self) =>\n    [self.get(0), self.get(1)]\n" +
    "xs = array.from(3.0, 4.0)\n";

  it("unpacks the last link's tuple", () => {
    expect(read(CHAIN + "[a, b] = xs.twice().stats()\n", "a")).toBe(3);
    expect(read(CHAIN + "[a, b] = xs.twice().stats()\n", "b")).toBe(4);
  });

  it("its arity is the last link's too", () => {
    expect(() => transpile(CHAIN + "[a, b, c] = xs.twice().stats()\n"))
      .toThrow(/'stats' returns 2 values, but you provided 3/);
  });

  it("a chain whose last link returns no tuple still says so, and names IT", () => {
    expect(() => transpile(CHAIN + "[a, b] = xs.stats().twice()\n"))
      .toThrow(/'twice' does not return a tuple/);
  });
});

describe("v1 to v3 accept it too", () => {
  // TradingView compiles a tuple-returning user function at v1, v2 and v3, and
  // the values are right on every bar
  // (dev-docs/tv-parity/_probes/corpus98/p5_v{1,2,3}_tuple, 2026-11-14).
  for (const v of [1, 2, 3]) {
    it(`v${v}: the definition is accepted and both values arrive`, () => {
      const src = head(v) + "pair(v) => [v, v + 1]\n[a, b] = pair(close)\n";
      expect(() => transpile(src)).not.toThrow();
      expect(read(src, "a")).toBe(11);
      expect(read(src, "b")).toBe(12);
    });

    it(`v${v}: a multi-line body with locals, as in the probe`, () => {
      const src = head(v) + "dirmov(len) =>\n    up = change(high)\n    down = -change(low)\n    [up, down]\n" +
        "[u, d] = dirmov(14)\nf(x) => [x, x * 2]\n[p, q] = f(close)\n";
      expect(read(src, "q")).toBe(22);
    });

    it(`v${v}: the arity is still checked against the definition`, () => {
      const src = head(v) + "trio(x) =>\n    [x, x, x]\n[a, b] = trio(1.0)\n";
      expect(() => transpile(src)).toThrow(v === 3
        ? /Assertion failed: Tuple lengths are different! lvalue length is 2 rvalue lenght is 3/
        : /Assertion failed: Array lengths are different! lvalue length is 2 rvalue lenght is 3/);
    });

    it(`v${v}: a function whose last statement is not a tuple is refused`, () => {
      const src = head(v) + "single(x) =>\n    x * 2\n[a, b] = single(1.0)\n";
      expect(() => transpile(src)).toThrow(/'single' does not return a tuple/);
    });
  }
});
