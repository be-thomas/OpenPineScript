/**
 * Capability matrix.
 *
 * The classic multi-version failure is not "v4 broke" — it is "adding v4
 * silently relaxed v2". A guard tested only on its own version cannot catch
 * that, so each rule is a table over versions.
 *
 * ── Three verdicts, not two ─────────────────────────────────────────────────
 *
 * Since each version has its own grammar, "rejected" is no longer one thing:
 *
 *   accept  transpiles
 *   guard   parses, then a visitor rule rejects it
 *           → "Pine Script vN Error at @L..:C..: ..."
 *   syntax  the version's GRAMMAR has no such construct — it never parses
 *           → "Pine Script vN: parsing failed with n error(s)"
 *
 * The distinction is the point of the hierarchy, so the matrix asserts it. v1
 * rejecting `x := 1` as a *syntax* error rather than a *guard* error is what
 * makes it a faithful v1: the token does not exist there, exactly as on
 * TradingView. A regression that reintroduced ':=' into the v1 grammar and
 * caught it with a guard would still "reject" — and this table would fail.
 *
 * ── What this actually asserts today ────────────────────────────────────────
 *
 * Every version is implemented, so every `expected` cell is exercised. There is
 * no recorded-intent tier left; a rule with no entry for a version simply is
 * not asserted there.
 *
 * ── Rules whose SOURCE differs by version ───────────────────────────────────
 *
 * A row normally runs one source against every version, which is the point —
 * the same code, five verdicts. Two rules cannot: v5 renamed `study()` to
 * `indicator()` and moved the whole TA library under `ta.`, so the v1-v4 source
 * would be rejected at v5 for the RENAME rather than for the rule under test,
 * and the row would pass while asserting nothing. Those rows carry a `sources`
 * override for v5.
 *
 * Source for each rule: docs/common/VERSIONS.md §5.
 */
import { describe, it, expect } from "vitest";
import {
  attempt,
  ALL_VERSIONS,
  IMPLEMENTED_VERSIONS,
  UNIMPLEMENTED_VERSIONS,
  PineVersion,
} from "../../test-utils/common/transpileAs";

type Verdict = "accept" | "guard" | "syntax";

interface Rule {
  name: string;
  source: string;
  /** Per-version source override, for constructs a version spells differently. */
  sources?: Partial<Record<PineVersion, string>>;
  /** Expected verdict per version, for versions that are implemented. */
  expected: Partial<Record<PineVersion, Verdict>>;
  /** Pattern a `guard` rejection message must match. */
  because?: RegExp;
}

const RULES: Rule[] = [
  {
    name: "':=' reassignment at script scope",
    source: "x = 1\nx := 2\n",
    // v1 has no ASSIGN token at all (PineV1Lexer.g4), so this cannot parse.
    // v2 introduced ':=' with no scope restriction, and v3 changed nothing
    // about it. This row previously expected a v2 GUARD; see the sourcing note
    // in transpiler/v2/ToJsVisitor.ts for why that was wrong.
    expected: { 1: "syntax", 2: "accept", 3: "accept", 4: "accept", 5: "accept", 6: "accept" },
  },
  {
    name: "':=' on a name that was never declared",
    source: "x := 2\n",
    // The rule ':=' actually has: assign only to "a variable that has already
    // been defined". Unchanged from v2 to v3.
    expected: { 1: "syntax", 2: "guard", 3: "guard" },
    because: /'x' is not declared/,
  },
  {
    name: "':=' on a for-loop accumulator",
    source: "sum = 0\nfor i = 0 to 5\n    sum := sum + i\n",
    expected: { 1: "syntax", 2: "accept", 3: "accept", 4: "accept", 5: "accept", 6: "accept" },
  },
  {
    name: "'x == na' comparison",
    source: "y = close == na ? 1 : 0\n",
    // TradingView compiles it at v1–v5, and the comparison is false on every
    // bar; v6 refuses it at compile time (dev-docs/tv-parity/_probes/corpus98/
    // p8_v{1..6}_eq_na, 2026-11-14).
    expected: { 1: "accept", 2: "accept", 3: "accept", 4: "accept", 5: "accept", 6: "guard" },
    because: /Cannot compare a value to "na" directly/,
  },
  {
    name: "na(x) function",
    source: "y = na(close) ? 1 : 0\n",
    expected: { 1: "accept", 2: "accept", 3: "accept", 4: "accept", 5: "accept", 6: "accept" },
  },
  {
    name: "direct self-recursion",
    source: "f(x) => f(x)\n",
    // Recursion is banned in every Pine version.
    expected: { 1: "guard", 2: "guard", 3: "guard", 4: "guard", 5: "guard", 6: "guard" },
    because: /recursion is not allowed/,
  },
  {
    name: "strategy.* under study()",
    source: 'study("X")\nstrategy.entry("L", strategy.long)\n',
    // v5 renamed the directive, so the v1-v4 source is rejected there for
    // naming `study` and never reaches the rule. The rule itself is unchanged.
    sources: {
      5: 'indicator("X")\nstrategy.entry("L", strategy.long)\n',
      6: 'indicator("X")\nstrategy.entry("L", strategy.long)\n',
    },
    expected: { 1: "guard", 2: "guard", 3: "guard", 4: "guard", 5: "guard", 6: "guard" },
    because: /unavailable in an? (study|indicator)\(\) script/,
  },
  {
    name: "user function returning a tuple",
    source: "pair(v) => [v, v + 1]\n[a, b] = pair(close)\n",
    // TradingView compiles it at v1–v3 too (dev-docs/tv-parity/_probes/corpus98/
    // p5_v{1,2,3}_tuple, 2026-11-14).
    expected: { 1: "accept", 2: "accept", 3: "accept" },
  },
  {
    name: "self-referencing declaration",
    source: "s = nz(s[1]) + close\nplot(s)\n",
    // v3 removed self-reference: declare first, then assign with ':='.
    expected: { 1: "accept", 2: "accept", 3: "guard", 4: "guard", 5: "guard", 6: "guard" },
    because: /cannot reference itself/,
  },
  {
    name: "'while' loop",
    source: "i = 0\nwhile i < 3\n    i := i + 1\n",
    // Added in v5. Before that the keyword does not exist, so `while i < 3` is
    // read as two statements and fails to parse.
    expected: { 1: "syntax", 2: "syntax", 3: "syntax", 4: "syntax", 5: "accept", 6: "accept" },
  },
  {
    name: "'switch' expression",
    source: "x = 1\nd = switch x\n    1 => 10\n    => 20\n",
    expected: { 1: "syntax", 2: "syntax", 3: "syntax", 4: "syntax", 5: "accept", 6: "accept" },
  },
  {
    name: "flat TA spelling (sma)",
    source: "plot(sma(close, 10))\n",
    // v5 moved the whole library under `ta.`; the flat name is gone.
    expected: { 1: "accept", 2: "accept", 3: "accept", 4: "accept", 5: "guard", 6: "guard" },
    because: /'sma' was renamed to 'ta\.sma' in Pine Script v5/,
  },
  {
    name: "a v5 reserved word as a variable name",
    source: "range = 5\nplot(range)\n",
    expected: { 1: "accept", 2: "accept", 3: "accept", 4: "accept", 5: "guard", 6: "guard" },
    because: /'range' is a reserved word in Pine Script v[56]/,
  },
  {
    name: "implicit bool→number arithmetic",
    source: "c = (close > open) + 1\nplot(c)\n",
    // v3 prohibits the implicit conversion; use `b ? 1 : 0`.
    expected: { 1: "accept", 2: "accept", 3: "guard", 4: "guard", 5: "guard", 6: "guard" },
    because: /cannot use a bool as an operand/,
  },
  {
    name: "'once' block",
    source: "once\n    x = 1\nplot(close)\n",
    // Release notes, August 2026. Before v6 the keyword does not exist, so
    // `once` followed by an indented block is not a statement.
    expected: { 1: "syntax", 2: "syntax", 3: "syntax", 4: "syntax", 5: "syntax", 6: "accept" },
  },
  {
    name: "'once' as a variable name",
    source: "once = 5\nplot(once)\n",
    // An ordinary name through v5. v6 makes it a keyword, so binding it is no
    // longer a declaration the grammar can read.
    expected: { 1: "accept", 2: "accept", 3: "accept", 4: "accept", 5: "accept", 6: "syntax" },
  },
  {
    name: "triple-quoted string",
    source: 's = """a\nb"""\nplot(close)\n',
    // Release notes, April 2026.
    expected: { 1: "syntax", 2: "syntax", 3: "syntax", 4: "syntax", 5: "syntax", 6: "accept" },
  },
];

describe("language rules across versions", () => {
  for (const rule of RULES) {
    describe(rule.name, () => {
      for (const version of ALL_VERSIONS) {
        if (!IMPLEMENTED_VERSIONS.includes(version)) {
          it(`v${version}: refused (version not implemented)`, () => {
            const result = attempt(version, rule.source);
            expect(result.ok).toBe(false);
            if (!result.ok) {
              expect(result.message).toMatch(
                new RegExp(`Pine Script v${version} support is not yet implemented`),
              );
            }
          });
          continue;
        }

        const expected = rule.expected[version];
        if (expected === undefined) continue;

        it(`v${version}: ${expected}`, () => {
          const result = attempt(version, rule.sources?.[version] ?? rule.source);

          if (expected === "accept") {
            expect(result.ok, result.ok ? "" : `rejected: ${result.message}`).toBe(true);
            return;
          }

          expect(result.ok, "expected rejection, got success").toBe(false);
          if (result.ok) return;

          if (expected === "syntax") {
            // The construct does not exist in this version's grammar. Asserted
            // positively AND negatively: a guard-shaped message here would mean
            // the token leaked back into the grammar.
            expect(
              result.message,
              `expected a grammar-level rejection, got: ${result.message}`,
            ).toMatch(new RegExp(`^Pine Script v${version}: parsing failed`));
            expect(result.message).not.toMatch(/Error at @L/);
            return;
          }

          // expected === "guard": the message must name the version that
          // rejected it, so the user knows which rule applies.
          expect(result.message).toMatch(new RegExp(`Pine Script v${version} Error`));
          if (rule.because) expect(result.message).toMatch(rule.because);
        });
      }
    });
  }
});

describe("matrix coverage", () => {
  it("every version this engine implements is exercised here", () => {
    // Fails when a version is implemented without revisiting this file, which
    // is what turned the old v4 and v5 intent cells into real assertions.
    expect(
      IMPLEMENTED_VERSIONS.length,
      "a version became implemented — turn its intent cells into real assertions",
    ).toBe(6);
  });

  it("an unimplemented version, if one ever exists again, refuses every rule", () => {
    // Vacuous today: everything in ALL_VERSIONS is built. Kept because it is
    // the assertion that would catch a version being ADDED to PineVersion
    // without a pipeline, which is the state v4 and v5 were both in.
    for (const version of UNIMPLEMENTED_VERSIONS) {
      for (const rule of RULES) {
        const result = attempt(version, rule.sources?.[version] ?? rule.source);
        expect(result.ok, `v${version} accepted "${rule.name}"`).toBe(false);
      }
    }
  });
});

describe("diagnostics name the version", () => {
  it("v1 rejections say v1, v2 rejections say v2", () => {
    // A rule every implemented version shares, so the only difference in the
    // message is the version it names.
    const src = "f(x) => f(x)\n";

    for (const version of IMPLEMENTED_VERSIONS) {
      const result = attempt(version, src);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toContain(`Pine Script v${version} Error`);
    }
  });

  it("includes a source location", () => {
    const result = attempt(2, "y = 1\nx := 2\n");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/@L2:C0/);
  });
});
