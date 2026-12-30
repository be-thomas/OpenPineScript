/**
 * Pine Script v1 → JavaScript emitter. THE BASE OF THE VISITOR HIERARCHY.
 *
 * Target: OpenPineScript Runtime (Series Object Architecture).
 *
 * ── RULES FOR EDITING THIS FILE ─────────────────────────────────────────────
 *
 * This class implements Pine Script v1 and nothing else. It must not contain a
 * rule, a flag, or an empty hook that exists only to serve a later version.
 *
 * A later version changes behaviour by SUBCLASSING and overriding the relevant
 * visit* method, usually delegating to `super`:
 *
 *     override visitVar_def(ctx: Var_defContext): string {
 *       this.enforceNoSelfReference(...);      // the v3 rule
 *       return super.visitVar_def(ctx);        // the inherited emit logic
 *     }
 *
 * That is why the helpers here are `protected` rather than `private`: they are
 * the documented extension surface. It is also why there is no `restricts(id)`
 * lookup any more — a rule that applies to v1 fires unconditionally here, and a
 * rule that does not apply to v1 simply is not written here.
 *
 * See transpiler/v3/ToJsVisitor.ts for a worked example, and
 * docs/common/ARCHITECTURE.md ("Design rules") for the rationale.
 */

import { seriesMutated, isSeriesByDeclaration, simpleLengthParams, unwrap, ruleName } from "../v6/rules";
import { AbstractParseTreeVisitor } from "antlr4ng";
import type { TerminalNode, ParserRuleContext, ParseTree } from "antlr4ng";
import * as common from "../../utils/v2/common";
import type { PineVersion } from "../common/version";
import { SlicePlan } from "../common/passes/SliceAnalysis";
import {
  Pine_scriptContext,
  StmtContext,
  Global_stmtContext,
  Global_stmt_contentContext,
  Fun_def_stmtContext,
  Fun_def_singlelineContext,
  Fun_def_multilineContext,
  Fun_headContext,
  Fun_body_singlelineContext,
  Local_stmt_singlelineContext,
  Local_stmt_contentContext,
  Loop_breakContext,
  Loop_continueContext,
  Fun_body_multilineContext,
  Local_stmts_multilineContext,
  Local_stmts_listContext,
  Local_stmt_multilineContext,
  Var_defContext,
  Var_defsContext,
  Ids_arrayContext,
  Arith_exprsContext,
  Arith_exprContext,
  If_exprContext,
  For_exprContext,
  Stmts_blockContext,
  Ternary_exprContext,
  Or_exprContext,
  And_exprContext,
  Eq_exprContext,
  Cmp_exprContext,
  Add_exprContext,
  Mult_exprContext,
  Unary_exprContext,
  Sqbr_exprContext,
  AtomContext,
  Fun_callContext,
  Fun_actual_argsContext,
  Pos_argsContext,
  Kw_argsContext,
  Kw_argContext,
  LiteralContext,
  Num_literalContext,
  Other_literalContext,
  IdContext,
} from "../../parser/v1/generated/PineV1Parser";
import type { StdlibEntry } from "../../runtime/v1/stdlib/metadata";
import { BASE_REGISTRY, REGISTRY, UNIMPLEMENTED_BUILTINS } from "../../runtime/v1/stdlib";
import { ScopeInfo, analyseScopes } from "../common/passes/ScopeAnalysis";
import { constFold, isProvablyFloat } from "../common/passes/TypeRules";

/**
 * Anything carrying a source position. Structural rather than
 * `ParserRuleContext`, because the generated context classes are generic in
 * their visit result and do not assign to the base type.
 */
interface SourceLocated {
  start?: { line: number; column: number } | null;
}

/**
 * Is `node` a parse-tree node for the named grammar rule?
 *
 * MUST be used instead of `instanceof`. TypeScript is structural, so a v3
 * `IdContext` satisfies the v1 `IdContext` TYPE and every override in the
 * hierarchy type-checks — but `instanceof` is nominal at RUNTIME, and each
 * version generates its own distinct context classes. `node instanceof
 * IdContext` in this file is therefore FALSE for every v2 or v3 tree, which
 * silently disables any guard built on it rather than failing loudly.
 *
 * Rule indices are no good either: an importing grammar lists its new and
 * overridden rules first, so the same rule has a different index per version.
 * The class NAME is the one identifier ANTLR keeps stable across the hierarchy.
 */
/**
 * Names the RUNTIME binds into the sandbox directly, outside the registry.
 *
 * initializeSandbox() installs the OHLCV series and both spellings of the bar
 * counter as Series objects. They have no registry entry because they are DATA
 * rather than functions, so any check asking "does this name exist?" has to
 * know about them separately or it rejects `close`.
 *
 * `n` and `bar_index` are both here on purpose. Exactly one of them is
 * spellable at any version, and the one that is not is a poison pill installed
 * by the profile — which throws its own, better message on read. Rejecting it
 * here instead would replace "renamed in v4" with "undeclared identifier".
 */
export const RUNTIME_GLOBALS: ReadonlySet<string> = new Set([
  "open", "high", "low", "close", "volume", "n", "bar_index",
]);

/**
 * The built-ins a v4+ function parameter of the same name does not hide when the call's argument for it is const: a bare
 * read inside the body is the built-in (TradingView, vprobe-final1-2026-12 pr, pk, pt: `f(hour) => hour` gives the bar's
 * hour for `f(7)` and 7 for `f(input(7))`). `last_bar_index` and `na` read through from v5.
 */
const READ_THROUGH_V4: ReadonlySet<string> = new Set([
  "hour", "minute", "second", "dayofweek", "dayofmonth", "weekofyear", "year", "month",
  "close", "open", "high", "low", "volume", "time", "time_close", "bar_index", "hl2", "hlc3", "ohlc4", "timenow",
]);
const READ_THROUGH_V5: ReadonlySet<string> = new Set([...READ_THROUGH_V4, "last_bar_index", "na"]);
function readThroughNames(version: number): ReadonlySet<string> | null {
  return version < 4 ? null : version === 4 ? READ_THROUGH_V4 : READ_THROUGH_V5;
}

/**
 * Is `node` a parse-tree node of the named rule?
 *
 * ⚠ This dispatches on the CLASS NAME, which makes those names part of the
 * build contract. Each version's generated parser declares its own
 * `Kw_argContext`, `Fun_callContext` and so on, so any bundler that merges the
 * five of them has to rename four — and every check here then silently returns
 * false for v2-v5. scripts/common/build-dist.mjs passes `keepNames` for
 * exactly this reason, and conformance/common/bundle.test.ts fails if the
 * published bundle ever loses it again.
 */
export function isRule(node: unknown, ruleContextName: string): boolean {
  return (node as any)?.constructor?.name === ruleContextName;
}

/**
 * Fold a WRAPPED string literal back onto one line.
 *
 * The lexer admits a newline inside a string when the next line is indented,
 * because TradingView's line-continuation pass runs before its lexer does and
 * the wrap never reaches the token. This is the other half of that rule: the
 * manual states the resulting sequence "adds only one space to the start of the
 * wrapped lines, and it does not automatically add line terminators", so the
 * newline and the indentation together become exactly one space.
 *
 * Without this the literal would reach the emitter with a real newline in it and
 * produce JavaScript that does not parse.
 */
export function unwrapString(text: string, version: PineVersion = 5): string {
  // The whole run of line breaks and indentation is ONE space (v2: nothing), however many blank lines it holds
  // (TradingView titles "A\n\n - B" -> "A - B", v2 "A- B"; vprobe-errorsAB-2026-12).
  // A literal TAB typed inside a string is four spaces: `str.length("a<TAB>b")` is 6 on TradingView
  // (vprobe-drawings-2026-12 esc_v4 plot `tab`, escctl_v6). The escape `\t` is untouched.
  const folded = text.replace(/(?:(?:\r\n|\r|\n)[ \t]*)+/g, version === 2 ? "" : " ").replace(/\t/g, "    ");
  return version < 4 ? rawString(folded) : keepPineEscapes(folded);
}

/**
 * v1-v3 strings have no escape processing at all: the backslash stays, so
 * `"\u2014"` is the six characters `\u2014` and `"\q"` is `\q`
 * (TradingView probe vprobe-drawings-2026-12 esc_v1..v3, escctl2_v1..v3).
 * Re-emitted as a JSON string so JavaScript reads every character literally.
 */
function rawString(text: string): string {
  return JSON.stringify(text.slice(1, -1));
}

/**
 * From v4 the only escapes are `\n \t \\ \" \'`; every other `\c` is the bare
 * letter `c`: `"\u2014"` is `u2014`, `"\b"` is `b`, `"\0"` is `0`
 * (TradingView probes drawings-2026-12/unicode-escape and
 * vprobe-drawings-2026-12 esc_v5/v6, escctl_v6, escoct_v6). JavaScript would
 * read `\u`, `\x`, `\b`, `\0` and the rest as escapes, so the backslash is
 * dropped. A backslash is consumed together with the character after it, so
 * `\\u` stays a backslash followed by `u`.
 */
export function keepPineEscapes(text: string): string {
  return text.replace(/\\([\s\S])/g, (pair, next: string) => ("nt\\\"'".includes(next) ? pair : next));
}

/**
 * Is `node` provably a constant INT — an integer literal, or `+ - * / %` of
 * integer literals, possibly signed and parenthesised?
 *
 * Names count when `constName` says so (`isConstIntName`: aliases, local names,
 * `var` and reassigned names follow TradingView's per-version rules).
 */
export function isConstIntLiteral(node: any, constName?: (id: any) => boolean): boolean {
  const kids = (n: any): any[] =>
    Array.from({ length: n?.getChildCount?.() ?? 0 }, (_, i) => n.getChild(i));
  const rules = (n: any): any[] => kids(n).filter(c => !c.symbol && typeof c.getChildCount === "function");
  const kind = (n: any): string => n?.constructor?.name ?? "";

  let n = node;
  for (;;) {
    const k = kind(n);
    if (k === "Num_literalContext") return !!n.INT_LITERAL?.();
    // A script-scope name bound once to a const int and never reassigned is a const int too: TradingView probes
    // dev-docs/tv-parity/_probes/plots-2026-12/intdiv{2,4,5}: `n = 89`, `n / 2` plots 44 at v2, v4 and v5
    // (input.int(89) / 2 and a series 89 / 2 plot 44.5).
    if (k === "IdContext") return !!constName?.(n);
    if (k === "AtomContext" && n.arith_expr?.()) { n = n.arith_expr(); continue; }
    if (k === "Unary_exprContext" && !n.NOT?.()) { n = n.sqbr_expr(); continue; }
    // A literal condition picks its branch at compile time: `true ? 89 : 90` is a const int when both branches are
    // (probes vprobe-plots-2026-12 intrule-v1..v5, `t = true ? 89 : 90` divides as an int; `close > 0 ? 89 : 89` does not).
    if (k === "Ternary_exprContext" && n.COND?.()) {
      const cond = n.or_expr().getText();
      if (cond !== "true" && cond !== "false") return false;
      return isConstIntLiteral(n.ternary_expr(0), constName) && isConstIntLiteral(n.ternary_expr(1), constName);
    }
    if (k === "Add_exprContext" && n.mult_expr().length > 1) return n.mult_expr().every((m: any) => isConstIntLiteral(m, constName));
    if (k === "Mult_exprContext" && n.unary_expr().length > 1) return n.unary_expr().every((m: any) => isConstIntLiteral(m, constName));
    if (k === "Sqbr_exprContext" && n.arith_expr?.(0)) return false;
    const r = rules(n);
    if (r.length === 1 && kids(n).length === 1) { n = r[0]; continue; }
    return false;
  }
}

/** `strategy()` arguments TradingView's compiler refuses before v4 (captures vprobe-errorsCD-2026-12/b4-out). */
const V1_V3_NO_STRATEGY_ARGS: ReadonlySet<string> = new Set([
  "process_orders_on_close", "margin_long", "margin_short", "close_entries_rule", "risk_free_rate",
  "use_bar_magnifier", "fill_orders_on_standard_ohlc", "max_lines_count", "max_labels_count", "format",
]);
/** ...and at v4: only what came with v5. */
const V4_NO_STRATEGY_ARGS: ReadonlySet<string> = new Set(["risk_free_rate", "use_bar_magnifier", "fill_orders_on_standard_ohlc"]);
/** A signed number, bool, string or colour literal that `isConstIntLiteral` does not take (`89.0`, `true`, `"a"`). */
function isPlainLiteral(node: any): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$|^(?:true|false)$|^"[^"]*"$|^'[^']*'$|^#[0-9A-Fa-f]{6,8}$/.test(String(node?.getText?.() ?? ""));
}

/** An expression node reduced through its single-child wrappers to the atom's id, else the node itself. */
function unwrapAtom(node: any): any {
  let n = node;
  for (;;) {
    if (isRule(n, "AtomContext") && n.id?.()) return n.id();
    if (isRule(n, "AtomContext") && n.arith_expr?.()) { n = n.arith_expr(); continue; }
    const count = n?.getChildCount?.() ?? 0;
    if (count !== 1 || n.getChild(0)?.symbol) return n;
    n = n.getChild(0);
  }
}

/** What a ternary operand is, where provable (see `ternaryArg`). */
type TernaryArg = { t: "string" | "number" | "na" | "bool"; q: "literal" | "const" | "input" | "series"; n?: "int" | "float" };

/** What `+` can tell about an operand (see `classifyOperand`). */
type PlusOperand = { t: "string" | "number" | "na"; q: string; n?: "int" | "float"; fn?: boolean };

export class V1ToJsVisitor extends AbstractParseTreeVisitor<string> {
  /**
   * Depth of user-function bodies currently being emitted.
   *
   * Pine scopes a function body separately from script scope, and several
   * guards need to know which they are in — a name bound only inside some
   * function says nothing about script scope. Tracked here rather than in a
   * subclass so every version shares one counter.
   */
  protected fnDepth = 0;
  /**
   * Script-scope variables the function being emitted reads with `[]`, and the
   * deepest offset each is read at. Each call of the function records them on
   * entry (`Context.outerHistory`), so the history counts CALLS of the function
   * and not just the calls on which the `[]` happens to run.
   */
  protected outerReads: Map<string, number> | null = null;

  /**
   * The user function whose body is being emitted, if any.
   *
   * ── The bug this exists for ─────────────────────────────────────────────────
   *
   * A local's SERIES is registered on the Context under its emitted JavaScript
   * name, and that name is `opsv2_<pine name>` wherever the local is written.
   * The JavaScript `let` is per-call and correctly scoped; the SERIES KEY was
   * global. So two functions that both use the name `result`
   *
   *     hex(int value) =>
   *         string result = ""
   *         …
   *     hexMap(array<int> numbers) =>
   *         result = map.new<int, string>()
   *         result.put(number, hex(number))
   *
   * shared ONE series. `hex()` set it to a string, `hexMap()` read a map back
   * out of it, and the script died with "'str' has no method 'put'" — a
   * diagnostic about a name the script never wrote. TradingView's own
   * `v5-language-maps-09` and `v5-language-maps-18` are both this.
   *
   * The same collision applies between a function local and a script-scope
   * variable of the same name, which is ordinary shadowing and must not alias.
   *
   * ── The other half ──────────────────────────────────────────────────────────
   *
   * Pine also gives every CALL SITE its own instance of a function's locals.
   * That is a run-time question — the same declaration is one variable per
   * frame — so it is answered by `Context.call`, which opens a series namespace
   * per user-function frame. This half is the compile-time one: two DIFFERENT
   * functions that happen to use the same word are two variables, whether or
   * not either is ever called twice.
   */
  protected fnScope: string[] = [];

  /**
   * The key a variable's Series is registered under.
   *
   * The emitted JavaScript identifier at script scope, and that identifier
   * qualified by the enclosing function's emitted name inside a function body.
   * Every site that writes a series key goes through here so that a declaration,
   * a `:=`, and a history read can never disagree about which series they mean.
   */
  protected seriesKey(jsName: string): string {
    const fn = this.fnScope[this.fnScope.length - 1];
    return fn ? `${fn}$${jsName}` : jsName;
  }

  /**
   * Inner declarations that shadow an OUTER variable of the same name, and read
   * it in their own initialiser (`s = s + 1` in an `if` body over a script-level
   * `s`). Emitted under a fresh JavaScript name — a `let` of the same name would
   * make the initialiser's read of the outer a temporal-dead-zone error, and
   * would share the outer's series — from the declaration to the end of its
   * block. pine name → emitted name.
   */
  protected shadowNames: Map<string, string> = new Map();
  /** Set by the v3+ declaration check; consumed by the very next declaration emitted. */
  protected shadowPending = false;
  private shadowCounter = 0;

  /** The emitted name of a declaration that is a shadow, registered for the rest of its block. */
  protected shadowedName(pineName: string, emitted: string): string {
    this.shadowPending = false;
    const renamed = `${emitted}$sh${this.shadowCounter++}`;
    this.shadowNames.set(pineName, renamed);
    return renamed;
  }

  /** Depth of for-loop bodies currently being emitted. */
  protected loopDepth = 0;

  /**
   * While positive, a block does NOT turn its last statement into a `return`.
   * Set only for a statement-position `if` inside a loop — see visitIf_expr.
   */
  protected suppressBlockReturn = 0;

  /**
   * The statement-`if`s that are the value of a loop: the last statement of a loop body, and the last
   * statement of each of their blocks. A loop's value is its last iteration's last statement, and an `if`
   * with no branch taken is `na` (`false` for a bool), not the value of an earlier iteration
   * (TradingView, v2 to v6: probes vprobe-trades-2026-12/loopif, 2316/2316 bars each).
   */
  protected valuedIfs = new Set<any>();
  /** The `if` chain being emitted is in `valuedIfs`: its blocks hand their value to the loop. */
  protected valuedChain = false;
  /** The next statement list is a block of a valued chain (consumed by `emitLocalStmtsList`). */
  protected valuedBlockNext = false;
  /** Marks a `return` that is a loop's value; `captureLoopResult` turns it into the loop's `_res` assignment. */
  protected static readonly LOOP_VALUE = "/*@loopvalue*/";

  /**
   * The version this emitter implements. Subclasses override it, and every
   * diagnostic is stamped with it, so an inherited guard reports the version
   * that actually rejected the code rather than the one that wrote the check.
   */
  protected readonly version: PineVersion = 1;

  /**
   * The names this VERSION may spell, and what each one means.
   *
   * An extension point, not a constant, because the stdlib is not the same set
   * at every version: v4 renamed a pile of globals into namespaces, so `red`
   * and `color.red` are each valid at exactly one version and invalid at the
   * other. A single shared table cannot say that — it would accept both
   * dialects everywhere and quietly compile scripts TradingView rejects.
   *
   * v1–v3 get the generated registry unchanged. v4 overrides this with its own
   * view. Nothing about v4 appears in this file, which is the point: adding a
   * version must never mean editing an earlier one
   * (docs/common/ARCHITECTURE.md ("Design rules")).
   */
  protected get registry(): Record<string, StdlibEntry> {
    return BASE_REGISTRY;
  }

  // Prefix for all emitted identifiers to avoid sandbox name clashes
  protected readonly PREFIX = common.PREFIX;
  protected anonCounter = 0;
  // Script kind from the study()/strategy() directive; drives strategy.*
  // enforcement. 'indicator' and 'library' are v5 directives, admitted here
  // only so the TYPE is total — v1 has neither, and detectDirective below never
  // returns either. See transpiler/v5/ToJsVisitor.ts.
  protected scriptKind: 'study' | 'indicator' | 'strategy' | 'library' | undefined = undefined;
  /** Names of user-defined functions; populated at the entry point. */
  protected userFunctions: ReadonlySet<string> = new Set();
  /**
   * Script-scope variables READ above the line that declares them.
   *
   * v1 and v2 permit forward references, and published code relies on it to
   * seed a counter from its own previous bar:
   *
   *     Seq_Gn_t = seq_diff > 0 ? nz(Seq_Gn[1]) + 1 : 0     // line 705
   *     Seq_Gn   = Seq_Gn_t > 9 ? 1 : Seq_Gn_t              // line 707
   *
   * Emitting `let opsv2_Seq_Gn` at its declaration puts line 705 in the
   * temporal dead zone. These names get a hoisted `let` prologue instead, so
   * the binding exists (as undefined) before any read — at which point
   * ctx.get() falls through to the by-name series lookup, which is the previous
   * bar's value. That is exactly Pine's semantics.
   *
   * v3 rejects forward references outright, so this set is empty there.
   */
  protected hoisted: ReadonlySet<string> = new Set();

  /**
   * Whole-script scope facts, filled by visitPine_script.
   *
   * Lives at v1 rather than v2 because `Undeclared identifier` must behave the
   * same at both — see conformance/v1_equals_v2.test.ts. v2 additionally uses
   * it for ':=' , which is why the analysis pass was originally introduced
   * there.
   */
  protected scopes: ScopeInfo = {
    declared: new Map(), mutated: new Set(), booleans: new Set(), fallthroughBooleans: new Set(),
    functions: new Set(), bound: new Set(), functionScoped: new Set(),
    scopesOf: new Map(), tupleArity: new Map(), mayReturnTuple: new Set(),
    staticTypes: new Map(), inits: new Map(),
  };

  /** Prefix every diagnostic with the version that rejected the code. */
  protected err(ctx: SourceLocated, message: string): Error {
    return new Error(
      `Pine Script v${this.version} Error at ${this.getLocId(ctx)}: ${message}`
    );
  }

  protected override defaultResult(): string {
    return "";
  }
  protected override aggregateResult(aggregate: string, nextResult: string): string {
    return aggregate + nextResult;
  }
  public override visitTerminal(node: TerminalNode): string {
    return node.getText();
  }

  /** * Helper: Generates a Deterministic ID based on Source Location.
   * Example: "@L10:C5" (Line 10, Column 5)
   */
  protected getLocId(ctx: SourceLocated): string {
    const line = ctx.start?.line || 0;
    const col = ctx.start?.column || 0;
    return `@L${line}:C${col}${this.expansionSuffix}`;
  }

  // ───────────────────────────────────────────────────────────────────────
  // Language restrictions — v1's own
  //
  // Each lives in its own `protected enforce*` method and is called from the
  // relevant visit* method. They fire UNCONDITIONALLY: this class is v1, so a
  // rule written here is by definition a v1 rule.
  //
  // A later version that LIFTS one of these overrides the enforce* method to a
  // no-op. A later version that ADDS a rule declares it in its own subclass —
  // never here. See docs/common/ARCHITECTURE.md ("Design rules").
  //
  // NOTE: v1's two other restrictions are enforced by the GRAMMAR, not here.
  // `x := expr` and `else if` have no rule in PineV1Parser.g4, so they are
  // syntax errors — which is what TradingView reports.
  //
  // See docs/common/VERSIONS.md for the source of each rule.
  // ───────────────────────────────────────────────────────────────────────

  /**
   * `x == na` and `x != na` compile at v1–v5 and are false on EVERY bar, na
   * bars and value bars alike — `na(x)` is what toggles. `safe_eq` / `safe_ne`
   * already return false when either side is na
   * (dev-docs/tv-parity/_probes/corpus98/p8_v{1..5}_eq_na, BINANCE:BTCUSDT 1h,
   * 2026-11-14). v6 refuses the comparison at compile time; see V6ToJsVisitor.
   */
  protected enforceNaComparison(ctx: Eq_exprContext): void {
    if (this.version > 3) return;
    // v1 to v3 refuse a string against `na` (TradingView, vprobe-tradesfix-2026-12/b2r strna_b, v1 to v3).
    const parts = ctx.cmp_expr();
    for (let i = 1; i < parts.length; i++) {
      const left = parts[i - 1], right = parts[i];
      const op = this.operatorBefore(ctx as any, i);
      const [other, naFirst] = right.getText() === "na" ? [left, false] : left.getText() === "na" ? [right, true] : [null, false];
      if (!other || !this.isStringTyped(other)) continue;
      const v = this.version;
      const kind = this.isStringLiteral(other) ? (v === 3 ? "literal string" : "literal__string") : (v === 3 ? "const string" : "string");
      const given = naFirst ? `na, ${kind}` : `${kind}, na`;
      const overloads = v === 3
        ? `==(string, string) => bool; ==(float, float) => bool; ==(bool, bool) => bool; ==(const string, const string) => const bool; ==(const float, const float) => const bool; ==(const bool, const bool) => const bool; ==(series[color], series[color]) => series[bool]; ==(series[bool], series[bool]) => series[bool]; ==(series[integer], series[integer]) => series[bool]; ==(series, series) => series[bool]`
        : `==(string, string) => bool; ==(float, float) => bool; ==(bool, bool) => bool; ==(series__color, series__color) => series__bool; ==(series__bool, series__bool) => series__bool; ==(series__integer, series__integer) => series__bool; ==(series, series) => series__bool`;
      throw this.err(ctx, `${v === 1 ? "Error: " : ""}Cannot call \`operator ${op}\` with arguments (${given}); available overloads: ${op === "==" ? overloads : overloads.replaceAll("==(", "!=(")}`);
    }
  }

  /** A string literal, or a script variable that only ever holds one (v1 to v3 have no type keywords). */
  protected isStringTyped(node: any): boolean {
    if (this.isStringLiteral(node)) return true;
    const text = node?.getText?.() ?? "";
    // One declaring scope only: the same name declared in two blocks may be a string in one and a number in the other.
    return /^[A-Za-z_]\w*$/.test(text) && this.scopes.staticTypes.get(text) === "string" && !this.scopes.functionScoped.has(text)
      && (this.scopes.scopesOf.get(text)?.length ?? 1) <= 1;
  }

  /**
   * v1-v3 only: a compile-time-constant string is either "cat" (built with `+` from constant strings) or "plain" (a
   * literal), else null. TradingView refuses `==` between a cat and a plain constant whatever the values (`"x" + "a" == "xa"`
   * is false, `!=` true); two of one kind, or anything not constant, compare by value (vprobe-final4-2026-12 r1, r1fix, r2).
   * A name counts only when it is declared once at script scope, never reassigned, not a parameter, and its initialiser is
   * constant (aliases chain); a ternary / `iff` with a literal bool condition takes the chosen branch's kind. Unprobed
   * shapes (numeric or `na` conditions, function-local declarations) return null, i.e. today's value comparison.
   */
  protected constStrKind(node: any, depth = 0): "cat" | "plain" | null {
    if (!node || depth > 12) return null;
    const n = unwrap(node);
    const kind = ruleName(n);
    if (this.isStringLiteral(n)) return "plain";
    if (kind === "Add_exprContext") {
      if (n.mult_expr().length < 2 || this.hasOperatorOtherThan(n, "+")) return null;
      return n.mult_expr().every((m: any) => this.constStrKind(m, depth + 1) !== null) ? "cat" : null;
    }
    if (kind === "IdContext") {
      const init = this.onceBoundInit(n.getText());
      return init ? this.constStrKind(init, depth + 1) : null;
    }
    if (kind === "Ternary_exprContext" && n.COND?.()) {
      const c = this.constBoolValue(n.or_expr(), depth + 1);
      return c === null ? null : this.constStrKind(n.ternary_expr(c ? 0 : 1), depth + 1);
    }
    if (kind === "Fun_callContext" && n.id?.()?.getText?.() === "iff" && !n.call_suffix?.()?.length) {
      if (this.userFunctions.has("iff") || this.scopes.functions.has("iff") || this.methodNames.has("iff")) return null;
      const aa = n.fun_actual_args?.();
      if (aa?.kw_args()?.kw_arg()?.length || !aa?.pos_args()) return null;
      const pos: any[] = this.positionalArgs(aa.pos_args()!);
      if (pos.length !== 3) return null;
      const c = this.constBoolValue(pos[0], depth + 1);
      return c === null ? null : this.constStrKind(pos[c ? 1 : 2], depth + 1);
    }
    return null;
  }

  /** `true` / `false`, or a name bound once (see `onceBoundInit`) to one; else null. */
  private constBoolValue(node: any, depth: number): boolean | null {
    if (!node || depth > 12) return null;
    const n = unwrap(node);
    const text: string = n.getText?.() ?? "";
    if (text === "true") return true;
    if (text === "false") return false;
    if (ruleName(n) !== "IdContext") return null;
    const init = this.onceBoundInit(text);
    return init ? this.constBoolValue(init, depth + 1) : null;
  }

  /** The initialiser of a script-scope name declared once (no `var`, type or qualifier), never reassigned, not a parameter. */
  private onceBoundInit(name: string): any | null {
    if (!/^[A-Za-z_]\w*$/.test(name) || this.scopes.mutated.has(name) || this.scopes.functionScoped.has(name)) return null;
    if (this.fnParams.length && this.fnParams[this.fnParams.length - 1].has(name)) return null;
    if (this.scopes.constAssigns?.get(name)?.length) return null;
    const decls = this.scopes.constDecls?.get(name) ?? [];
    if (decls.length !== 1 || decls[0].scope !== null || decls[0].mod || decls[0].qual || decls[0].type) return null;
    if ((this.scopes.scopesOf.get(name)?.length ?? 1) > 1) return null;
    return decls[0].init;
  }

  /** User-defined functions cannot recurse — reject direct self-reference. */
  protected enforceNoRecursion(name: string, body: ParseTree, ctx: SourceLocated): void {
    if (this.callsFunction(body, name)) {
      throw this.err(ctx, `recursion is not allowed; function '${name}' refers to itself.`);
    }
  }

  /**
   * `strategy.direction.all` is only for `strategy.risk.allow_entry_in`: TradingView refuses
   * it as the direction of `strategy.entry` / `strategy.order` at v2 to v6
   * (dev-docs/tv-parity/_probes/dirall, runs v2-v4; compile check at v5 and v6). The
   * runtime refuses the same value when it arrives through a variable.
   */
  protected enforceOrderDirection(name: string, ctx: Fun_callContext): void {
    const aa = ctx.fun_actual_args?.();
    const pos = aa?.pos_args();
    let arg: any = pos ? this.positionalArgs(pos)[1] : undefined;
    if (!arg) {
      const kw = aa?.kw_args()?.kw_arg().find((a: any) => ["direction", "long"].includes(a.id().getText()));
      arg = kw ? (kw.arith_expr() ?? kw.arith_exprs()) : undefined;
    }
    if (arg?.getText?.().replace(/[()]/g, "") === "strategy.direction.all") {
      throw this.err(ctx, `Invalid argument 'direction' in '${name}' call. Possible values: [strategy.long, strategy.short]`);
    }
  }

  /**
   * v5/v6: a literal negative `qty` in `strategy.entry` / `strategy.order` is a COMPILE error at the literal
   * (v1-v4 and any computed negative are the runtime RE10024; probes vprobe-errorsE-2026-12).
   */
  protected enforceNegativeQty(name: string, ctx: Fun_callContext): void {
    const aa = ctx.fun_actual_args?.();
    const pos = aa?.pos_args();
    const kw = aa?.kw_args()?.kw_arg().find((a: any) => a.id().getText() === "qty");
    const arg: any = kw ? kw.arith_expr() : pos ? this.positionalArgs(pos)[2] : undefined;
    const n = arg && unwrap(arg);
    if (!n || ruleName(n) !== "Unary_exprContext" || !n.MINUS?.()) return;
    if (ruleName(unwrap(n.sqbr_expr())) !== "Num_literalContext") return;
    throw this.err(n, this.version === 6
      ? `The "${name}()" function cannot have a negative "qty" value. Use a positive value in the function call.(CE10039)`
      : `The \`${name}()\` function cannot have a negative \`qty\` value. Use a positive value in the function call.`);
  }

  /**
   * A study() script is in indicator mode — the broker emulator is disabled, so
   * any strategy.* order/state call is a fatal error. Allowed under strategy()
   * or when no directive is declared (permissive default).
   */
  protected enforceStrategyContext(name: string, ctx: SourceLocated): void {
    if (this.scriptKind === 'study') {
      // Name the directive the user actually wrote, not the profile default —
      // otherwise the message points at the wrong keyword the moment the two
      // differ (v5 renames study() to indicator()).
      throw this.err(
        ctx,
        `'${name}' is unavailable in a ${this.scriptKind}() script (indicator mode). ` +
        `Declare strategy(...) to use the broker emulator.`
      );
    }
  }

  /**
   * The arity of the tuple this call returns BECAUSE ITS ARGUMENT IS ONE, or
   * null when nothing about the call says it returns a tuple.
   *
   * Always null here: tuple expressions are a v4 addition ("the `expression`
   * parameter can be series or tuple", v4 release notes, May 2020), and before
   * that a bracketed list is not admitted as an argument at all.
   */
  /**
   * Names the IMPORTING script (and the libraries between it and this one)
   * binds. A library is emitted inside the importer's scope, so a script-level
   * `color = …` stands in front of the `color` namespace there too: a library's
   * `color.new(color.teal, 50)` read the script's variable ("Cannot read
   * properties of undefined (reading 'opsv2_teal')", TradingView/RelativeValue
   * under a script declaring `color`). Set by `compileLibrary`.
   */
  outerNames: Set<string> = new Set();

  protected tupleArityFromArgument(_call: Fun_callContext): number | null {
    return null;
  }

  /**
   * Whose return type a `[a, b] = <call>` is asking about.
   *
   * The call itself here, because before v5 a call is the whole expression.
   * v5 overrides it: in `arr.maintainQueue(x).calcBB(y)` the value being
   * unpacked is `calcBB`'s, not `maintainQueue`'s, and reading the base call
   * asked the wrong function whether it returns a tuple.
   */
  protected destructuringCallee(call: Fun_callContext): string {
    return call.id().getText();
  }

  /**
   * User-defined functions MAY return tuples, at every version.
   *
   * TradingView compiles `f(x) => [x, x * 2]` and `[a, b] = f(close)` at v1,
   * v2 and v3 and the values are right on every bar
   * (dev-docs/tv-parity/_probes/corpus98/p5_v{1,2,3}_tuple, BINANCE:BTCUSDT 1h,
   * 2026-11-14). This used to refuse at v1–v3 on the assumption that v4 added
   * them. The call sites still go through here, so the seam stays.
   *
   * The manual's rule for reading one back: "the script must use a tuple
   * declaration containing one NEW variable for each returned item." Lifting
   * the guard is the whole change: `[a, b]` already emits a JavaScript array
   * through `visitArith_exprs`, a body's last statement is already what a
   * function returns, and `ctx.new_vars` already unpacks a tuple.
   */
  protected enforceNoTupleReturn(_ctx: SourceLocated, _detail = ""): void {}

  /**
   * Does this subtree reference `name` as a bare identifier?
   *
   * `skipCallees` ignores the NAME position of a call while still scanning its
   * arguments — `sma(x)` is not a reference to the variable `sma`, but
   * `nz(s[1])` is a reference to `s`.
   *
   * `skipCalls` ignores whole call subtrees, arguments included.
   */
  protected referencesIdentifier(
    node: ParseTree | null,
    name: string,
    opts: { skipCalls?: boolean; skipCallees?: boolean } = {},
  ): boolean {
    if (!node) return false;
    const anyNode = node as any;

    if (isRule(anyNode, "IdContext") && anyNode.getText() === name) return true;

    const isCall = isRule(anyNode, "Fun_callContext");
    const calleeId = isCall ? anyNode.id?.() : null;

    const count = anyNode.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) {
      const child = anyNode.getChild(i);
      if (!child) continue;
      if (opts.skipCalls && isRule(child, "Fun_callContext")) continue;
      // Skip only the callee's own name node, not the argument list.
      if (opts.skipCallees && calleeId && child === calleeId) continue;
      if (this.referencesIdentifier(child, name, opts)) return true;
    }
    return false;
  }

  /** Recursively scan a subtree for a call to the named function. */
  protected callsFunction(node: ParseTree, name: string): boolean {
    if (isRule(node, "Fun_callContext") && (node as any).id().getText() === name) return true;
    const count = node.getChildCount();
    for (let i = 0; i < count; i++) {
      const child = node.getChild(i);
      if (child && this.callsFunction(child, name)) return true;
    }
    return false;
  }

  // --- Entry Point ---
  /**
   * Emitted names of the variables the script subscripts with `[]`. Declared to the runtime
   * (`ctx.declareHistoryReads`) so a series of arrays, maps or matrices nothing reads the history of does not
   * keep every bar's object alive (`a = array.new_float(100000, 0)` on every bar ran the heap out).
   */
  protected historyReads = new Set<string>();

  visitPine_script(ctx: Pine_scriptContext): string {
    // Determine the script kind from its study()/strategy() directive up front,
    // so strategy.* enforcement is independent of statement visit order.
    this.scriptKind = this.detectDirective(ctx);
    // Names of user-defined functions, needed before emission so a call can be
    // emitted in the function namespace even when it appears above the
    // definition. See funcName().
    this.userFunctions = this.collectFunctionNames(ctx);
    this.scriptTree = ctx;
    this.collectUserCallDerived(ctx);
    this.collectFunctionDefs(ctx);
    this.hoisted = this.collectForwardReferenced(ctx);
    // Whole-script scope facts. v1 has no ':=' to check, but it does need to
    // know what the script binds before rejecting a read of something it does
    // not — and `Undeclared identifier` has to fire identically at v1 and v2,
    // which TradingView states are the same language.
    this.scopes = analyseScopes(ctx as any);
    if (this.version <= 5) this.enforceRequestLimit(ctx);
    this.securityFunctions = this.collectSecurityFunctions(ctx);
    this.unusedSecurityCalls = this.collectUnusedSecurityCalls(ctx);
    this.inputGlobals = new Map();
    this.inlinableGlobals = this.collectInlinableGlobals(ctx);
    this.inlinableLocals = this.collectInlinableLocals(ctx);
    this.lazySecurityParams = this.collectLazySecurityParams(ctx);
    this.collectContextState(ctx);
    this.slicePlan = this.planSlices(ctx);
    this.siteSlices = [];
    this.siteSliceKeys = [];
    this.siteMarkOnly = [];
    this.siteKeyTexts = [];
    this.siteClosed = new Map();
    this.siteSliceIndex = new Map();
    this.sliceBroken = false;

    // `import` statements first, wherever they are written: a function above the
    // import may call into the library (TradingView compiles and runs a v5 script
    // whose `import … as ROI` follows the functions calling `ROI.f()`). Imports
    // exist from v5; earlier grammars have no `import_stmt`, so nothing moves.
    const all = ctx.stmt();
    // v1-v3 have no type qualifiers or type keywords: `const cu = 89` reads as the name `const` and then `cu = 89`,
    // and TradingView refuses it with a text per version (vprobe-plots3-2026-12 ce/b1_*, b2_*, b3_*): v3 "syntax error
    // at input '<tok>'", v2 "no viable alternative at input '<tok>'", v1 "Script could not be translated from: |B|<line>|E|".
    const leading = new Set(["const", "simple", "series", "int", "float", "bool", "string", "color"]);
    all.forEach((st: any, i: number) => {
      const next = all[i + 1] as any;
      if (!next || !leading.has(st.getText())) return;
      if (next.start?.line !== st.start?.line) return;
      const tok = next.start.text;
      if (this.version === 1) {
        const stream = st.start.tokenSource?.inputStream ?? st.start.inputStream;
        let last = next;
        for (let j = i + 2; j < all.length && (all[j] as any).start?.line === st.start.line; j++) last = all[j];
        const line = stream.getTextFromRange(st.start.start, last.stop.stop);
        throw this.err(next, `Script could not be translated from: |B|${line}|E|`);
      }
      const phrase = this.version === 2 ? "no viable alternative" : "syntax error";
      throw this.err(next, `${phrase} at input '${tok}'`);
    });
    const isImport = (s: any): boolean => Boolean(s.import_stmt?.());
    const ordered = [...all.filter(isImport), ...all.filter((s) => !isImport(s))];
    const stmts = ordered.map((s) => {
      this.globalPrelude = [];
      try {
        const js = this.visit(s);
        // Hoisted history series (see visitSqbr_expr) run before the statement
        // that owns them, so they are written on every bar.
        return this.globalPrelude.length ? [...this.globalPrelude, js].join("\n") : js;
      } finally { this.globalPrelude = null; }
    }).filter(Boolean);
    const declare = stmts.length === 0 ? "" : `ctx.declareHistoryReads(${JSON.stringify([...this.historyReads].sort())});\n`;
    let body = declare + stmts.join("\n");
    // Which statements each requested-context run executes (see `planSlices`). A script whose statements could not
    // all be guarded declares none, and every run is the whole script.
    if (this.siteSlices.length && this.slicePlan && !this.sliceBroken) {
      const { sym, tf, both } = this.slicePlan.conditional();
      body = `ctx.declareSlices(${this.slicePlan.count}, () => (${JSON.stringify({ sites: this.siteSlices, keys: this.siteSliceKeys, sym, tf, both, ...(this.siteMarkOnly.length ? { markOnly: this.siteMarkOnly } : {}) })}));\n${body}`;
    }
    if (this.staticRequestSites.length) body = `ctx.declareRequestSites([${this.staticRequestSites.join(", ")}]);\n${body}`;
    if (this.constArgSites.size) {
      const rows = [...this.constArgSites].map(([id, flag]) => `[${id}, ${flag}]`).join(", ");
      body = `ctx.noteConstCalls([${rows}]);\n${body}`;
    }
    if (this.floatYRsiSites.length) body = `ctx.noteFloatYRsi([${this.floatYRsiSites.join(", ")}]);\n${body}`;

    if (this.paramConstSites.size) {
      const rows = [...this.paramConstSites].map(([id, r]) => `[${id}, ${r.mask}, ${JSON.stringify(r.deps)}]`).join(", ");
      body = `ctx.noteParamConst([${rows}]);\n${body}`;
    }

    if (this.hoisted.size === 0) return body;
    const names = [...this.hoisted].map(n => `${this.PREFIX}${n}`).sort().join(", ");
    return `let ${names};\n${body}`;
  }

  /**
   * v1-v5 refuse a script with more than 40 distinct `security()` / `request.*()` requests at COMPILE time
   * (TradingView: "Script requests too many securities: 41. The limit is 40", v4 with a final period, at line 1
   * col 1; probes vprobe-errorsE-2026-12). TradingView drops a request whose value is never used, so a call
   * that is the whole initialiser of a variable nothing reads does not count. (v6's runtime RE10137 cap is
   * deliberately not enforced: its message ties the limit to the user's plan, and plan restrictions are not copied.)
   */
  protected enforceRequestLimit(root: any): void {
    const MAX = 40;
    const reads = new Map<string, number>();
    const calls: { key: string; boundTo?: string }[] = [];
    const walk = (n: any): void => {
      if (!n) return;
      if (isRule(n, "IdContext")) {
        const t = n.getText();
        reads.set(t, (reads.get(t) ?? 0) + 1);
      }
      if (isRule(n, "Fun_callContext")) {
        const name = n.id().getText();
        if ((name === "security" || name.startsWith("request.")) && !this.userFunctions.has(name)) {
          const args = n.fun_actual_args?.()?.getText?.() ?? "";
          const parent = n.parent;
          let boundTo: string | undefined;
          let up: any = parent;
          while (up && up.getChildCount?.() === 1) up = up.parent;
          if (isRule(up, "Var_defContext") && up.arith_expr?.()?.getText?.() === n.getText()) boundTo = up.id().getText();
          calls.push({ key: `${name}|${args}`, boundTo });
        }
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(root);
    const distinct = new Set<string>();
    for (const c of calls) {
      // The declaration's own id is one read of the name.
      if (c.boundTo !== undefined && (reads.get(c.boundTo) ?? 0) <= 1) continue;
      distinct.add(c.key);
    }
    if (distinct.size > MAX)
      throw this.err(root, `Script requests too many securities: ${distinct.size}. The limit is ${MAX}${this.version === 4 ? "." : ""}`);
  }

  /**
   * Script-scope names whose first READ is above their declaration.
   *
   * Only script scope: a function body runs at call time, so a name declared
   * inside one is not lexically ordered against the script around it.
   */
  protected collectForwardReferenced(root: ParseTree): Set<string> {
    const declaredAt = new Map<string, number>();
    const firstReadAt = new Map<string, number>();

    const pos = (n: any): number => (n?.start?.line ?? 0) * 10000 + (n?.start?.column ?? 0);

    const walk = (n: any, inFunction: boolean): void => {
      if (!n) return;
      const nowInFunction = inFunction
        || isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext");

      if (!nowInFunction && isRule(n, "Var_defContext")) {
        const name = n.id?.()?.getText?.();
        if (name && !declaredAt.has(name)) declaredAt.set(name, pos(n));
      }
      if (isRule(n, "IdContext")) {
        const name = n.getText();
        if (!firstReadAt.has(name)) firstReadAt.set(name, pos(n));
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i), nowInFunction);
    };
    walk(root, false);

    const out = new Set<string>();
    for (const [name, declPos] of declaredAt) {
      const readPos = firstReadAt.get(name);
      if (readPos !== undefined && readPos < declPos) out.add(name);
    }
    return out;
  }

  /** Every user-defined function name in the script. */
  protected collectFunctionNames(node: ParseTree): Set<string> {
    const found = new Set<string>();
    const walk = (n: any): void => {
      if (!n) return;
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) {
        const name = n.id?.()?.getText?.();
        if (name) found.add(name);
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(node);
    return found;
  }

  /**
   * The emitted name of a user-defined function.
   *
   * Pine keeps FUNCTIONS and VARIABLES in separate namespaces; JavaScript does
   * not. So this is legal Pine:
   *
   *     mama(src, fast, slow) => ...
   *     mama = mama(src, fast, slow)          // variable named after the function
   *
   * Emitted with one namespace, the `let opsv2_mama` shadows the function it is
   * initialised from, and the call hits the temporal dead zone. Built-in callees
   * were already routed around this through ctx.builtin(); user-defined ones
   * need their own namespace, which is what the '$' does — it is legal in a
   * JavaScript identifier and cannot occur in a Pine one, so a collision with a
   * script variable is impossible rather than merely unlikely.
   */
  protected funcName(pineName: string): string {
    return `${this.PREFIX}$fn_${pineName}`;
  }

  /**
   * Find the first study()/strategy() directive call in the script, if any.
   *
   * The return type admits 'indicator' so a later version can override this
   * without widening it; v1 knows only the two spellings it tests for.
   */
  protected detectDirective(
    node: ParseTree,
  ): 'study' | 'indicator' | 'strategy' | 'library' | undefined {
    if (isRule(node, "Fun_callContext")) {
      const name = (node as Fun_callContext).id().getText();
      if (name === "study" || name === "strategy") return name;
    }
    const count = node.getChildCount();
    for (let i = 0; i < count; i++) {
      const child = node.getChild(i);
      if (child) {
        const found = this.detectDirective(child);
        if (found) return found;
      }
    }
    return undefined;
  }

  visitStmt(ctx: StmtContext): string {
    if (ctx.fun_def_stmt()) return this.visit(ctx.fun_def_stmt()!);
    if (ctx.global_stmt()) return this.visit(ctx.global_stmt()!);
    return "";
  }

  // --- Global Statements ---
  visitGlobal_stmt(ctx: Global_stmtContext): string {
    const parts = ctx.global_stmt_content().map((c) => this.visit(c));
    return parts.filter(Boolean).join("\n");
  }

  visitGlobal_stmt_content(ctx: Global_stmt_contentContext): string {
    const result = this.guardSlice(ctx, this.visitContent(ctx));
    return result + ";"; 
  }

  protected visitContent(ctx: Global_stmt_contentContext | Local_stmt_contentContext): string {
    if (ctx.var_def()) return this.visit(ctx.var_def()!);
    if (ctx.var_defs()) return this.visit(ctx.var_defs()!);
    if (ctx.loop_break()) return this.visit(ctx.loop_break()!);
    if (ctx.loop_continue()) return this.visit(ctx.loop_continue()!);
    
    // Check for expressions acting as statements
    if ((ctx as any).fun_call && (ctx as any).fun_call()) return this.visit((ctx as any).fun_call()!);
    if ((ctx as any).if_expr && (ctx as any).if_expr()) return this.visit((ctx as any).if_expr()!);
    if ((ctx as any).for_expr && (ctx as any).for_expr()) return this.visit((ctx as any).for_expr()!);
    if ((ctx as any).arith_expr && (ctx as any).arith_expr()) return this.visit((ctx as any).arith_expr()!);
    // Added back as requested
    if ((ctx as any).arith_exprs && (ctx as any).arith_exprs()) return this.visit((ctx as any).arith_exprs()!);
    
    return "";
  }

  // --- Functions ---
  visitFun_def_stmt(ctx: Fun_def_stmtContext): string {
    if (ctx.fun_def_singleline()) return this.visit(ctx.fun_def_singleline()!) + "\n";
    if (ctx.fun_def_multiline()) return this.visit(ctx.fun_def_multiline()!) + "\n";
    return "";
  }

  /**
   * The JavaScript name a function DEFINITION is emitted under.
   *
   * The same as `funcName` here, and a seam because v5's method overloads are
   * not: a name declared for several receiver types needs one JavaScript
   * function per type, and definition and call site must agree on how that name
   * is spelled.
   */
  protected definitionFunctionName(pineName: string): string {
    return this.funcName(pineName);
  }

  /**
   * The emitted name a CALL to a user function targets.
   *
   * The mirror of `definitionFunctionName`, and a seam for the same reason: v5
   * lets one name carry several definitions, so the call site has to be able to
   * choose between them. Identical here, where a name has exactly one body.
   */
  protected callFunctionName(pineName: string, _ctx: ParserRuleContext): string {
    return this.funcName(pineName);
  }

  visitFun_def_singleline(ctx: Fun_def_singlelineContext): string {
    const outerLazy = this.currentLazyParams;
    this.currentLazyParams = this.lazySecurityParams.get(ctx.id().getText()) ?? null;
    const outerLocals = this.currentInlinableLocals, outerState = this.currentStateLocals, outerMut = this.currentMutatedLocals;
    this.currentInlinableLocals = this.inlinableLocals.get(ctx.id().getText()) ?? null;
    this.currentStateLocals = this.stateLocals.get(ctx.id().getText()) ?? null;
    this.currentMutatedLocals = this.mutatedLocals.get(ctx.id().getText()) ?? null;
    try { return this.emitFun_def_singleline(ctx); }
    finally {
      this.currentLazyParams = outerLazy; this.currentInlinableLocals = outerLocals;
      this.currentStateLocals = outerState; this.currentMutatedLocals = outerMut;
    }
  }

  protected emitFun_def_singleline(ctx: Fun_def_singlelineContext): string {
    const outerShadows = this.shadowNames;
    this.shadowNames = new Map(outerShadows);
    try { return this.emitFunDefSingleline(ctx); }
    finally { this.shadowNames = outerShadows; }
  }

  private emitFunDefSingleline(ctx: Fun_def_singlelineContext): string {
    const name = this.definitionFunctionName(ctx.id().getText());
    const params = this.visit(ctx.fun_head());
    this.enforceNoRecursion(ctx.id().getText(), ctx.fun_body_singleline(), ctx);

    // V2 Constraint: Check if returning a tuple [x, y]
    const content = ctx.fun_body_singleline().local_stmt_singleline().local_stmt_content(0);
    if (content?.arith_exprs()) {
        this.enforceNoTupleReturn(ctx);
    }

    this.fnDepth++;
    this.fnScope.push(name);
    this.outerReads = new Map();
    let body: string;
    let prologue: string;
    try {
      body = this.withUntypedParams(ctx.fun_head(), () => this.singleLineBody(ctx.fun_body_singleline().local_stmt_singleline()));
      prologue = this.outerReadsPrologue();
    }
    finally { this.fnDepth--; this.fnScope.pop(); this.outerReads = null; }   // a guard deeper in the body throws
    return `function ${name}${params} {\n  ${prologue}${body};\n}${this.paramNamesAssignment(name, ctx.fun_head())}`;
  }

  visitFun_def_multiline(ctx: Fun_def_multilineContext): string {
    const outerLazy = this.currentLazyParams;
    this.currentLazyParams = this.lazySecurityParams.get(ctx.id().getText()) ?? null;
    const outerLocals = this.currentInlinableLocals, outerState = this.currentStateLocals, outerMut = this.currentMutatedLocals;
    this.currentInlinableLocals = this.inlinableLocals.get(ctx.id().getText()) ?? null;
    this.currentStateLocals = this.stateLocals.get(ctx.id().getText()) ?? null;
    this.currentMutatedLocals = this.mutatedLocals.get(ctx.id().getText()) ?? null;
    try { return this.emitFun_def_multiline(ctx); }
    finally {
      this.currentLazyParams = outerLazy; this.currentInlinableLocals = outerLocals;
      this.currentStateLocals = outerState; this.currentMutatedLocals = outerMut;
    }
  }

  protected emitFun_def_multiline(ctx: Fun_def_multilineContext): string {
    const name = this.definitionFunctionName(ctx.id().getText());
    const params = this.visit(ctx.fun_head());
    this.enforceNoRecursion(ctx.id().getText(), ctx.fun_body_multiline(), ctx);

    // V2 Constraint: Check last statement of multiline block for tuple return
    const stmts = ctx.fun_body_multiline().local_stmts_multiline().local_stmts_list().local_stmt_multiline();
    const lastContent = stmts[stmts.length - 1]?.local_stmt_content(0);
    if (lastContent?.arith_exprs()) {
        this.enforceNoTupleReturn(ctx);
    }

    this.fnDepth++;
    this.fnScope.push(name);
    this.outerReads = new Map();
    const outerHoisted = this.fnHoisted;
    this.fnHoisted = this.forwardReferencedLocals(ctx, stmts);
    let body: string;
    try {
      body = this.withUntypedParams(ctx.fun_head(), () => this.visit(ctx.fun_body_multiline()));
      let prologue = this.outerReadsPrologue();
      if (this.fnHoisted.size) prologue = `let ${[...this.fnHoisted].map((n) => `${this.PREFIX}${n}`).sort().join(", ")};\n${prologue}`;
      if (prologue) body = body.replace(/^\{\n/, `{\n${prologue}`);
    }
    finally { this.fnDepth--; this.fnScope.pop(); this.outerReads = null; this.fnHoisted = outerHoisted; }   // a guard deeper in the body throws
    return `function ${name}${params} ${body}${this.paramNamesAssignment(name, ctx.fun_head())}`;
  }

  /**
   * The function body's own top-level variables READ above the line that declares them (v1 and v2; v3 refuses the
   * read as an undeclared identifier). The read is that variable's previous bar in the call, as at script scope
   * (`hoisted`): TradingView probe fx1-2026-12/e4 e4-fwd-v1/v2, `a = nz(b[1]) + 1` above `b = a > 5 ? 0 : a`
   * in a function cycles 1..5, 0 with period 6, where the body's `let` put the read in the temporal dead zone
   * ("Cannot access 'opsv2_b' before initialization"). Not a name the script scope also declares: there the read
   * above the local declaration is the global's.
   */
  protected fnHoisted: ReadonlySet<string> = new Set();

  protected forwardReferencedLocals(fn: any, stmts: any[]): Set<string> {
    const out = new Set<string>();
    if (this.version > 2) return out;
    const pos = (n: any): number => (n?.start?.tokenIndex ?? 0);
    const declaredAt = new Map<string, number>();
    for (const st of stmts) {
      for (const c of st.local_stmt_content?.() ?? []) {
        const d = c.var_def?.();
        const name = d?.id?.()?.getText?.();
        if (name && !declaredAt.has(name)) declaredAt.set(name, pos(d));
      }
    }
    if (declaredAt.size === 0) return out;
    const params = new Set<string>((fn.fun_head?.()?.id?.() ?? []).map((i: any) => i.getText()));
    const walk = (n: any): void => {
      if (!n) return;
      if (isRule(n, "IdContext")) {
        const name = n.getText();
        const at = declaredAt.get(name);
        const parent = n.parent;
        if (at !== undefined && pos(n) < at && !(isRule(parent, "Var_defContext") && parent.id?.() === n)
            && !this.isKeywordArgumentName(n) && !(isRule(parent, "Fun_callContext") && parent.id?.() === n)) out.add(name);
        return;
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(fn.fun_body_multiline());
    for (const name of [...out]) if (params.has(name) || this.scopes.declared.has(name) && this.isScriptScopeName(name)) out.delete(name);
    return out;
  }

  /** Whether a declaration is a statement of a function body itself, not of a block inside it. */
  private isFunctionTopLevel(def: any): boolean {
    let n = def.parent;
    while (n && !isRule(n, "Fun_def_multilineContext")) {
      if (isRule(n, "Local_stmts_multilineContext") && !isRule(n.parent, "Fun_body_multilineContext")) return false;
      n = n.parent;
    }
    return !!n;
  }

  /** Whether the script scope (outside every function) declares `name`. */
  private isScriptScopeName(name: string): boolean {
    const scopes = this.scopes.scopesOf?.get(name);
    return !!scopes?.some((sc: any) => sc === null);
  }

  /** The entry code that records each outer variable the function reads with `[]`; empty if none. */
  private outerReadsPrologue(): string {
    if (!this.outerReads || this.outerReads.size === 0) return "";
    return [...this.outerReads].map(([js, max]) =>
      `try { ctx.outerHistory(${js}, ${max}); } catch (e) { if (!(e instanceof ReferenceError)) throw e; }\n`).join("");
  }

  /**
   * The PINE names of a function's parameters, in order.
   *
   * Emitted onto the function object so `Context.call` can resolve a keyword
   * argument against it. The built-in registry carries this for every built-in;
   * a user-defined function has nowhere else to put it, and without it
   * `f(b = 5)` reaches the function as a positional bundle rather than as `b`.
   *
   * A seam because v5's parameters can carry defaults and are a rule of their
   * own; here a parameter is just an id.
   */
  protected paramNames(ctx: Fun_headContext): string[] {
    const ids = ctx.id();
    if (!ids) return [];
    return ids.map((id) => id.getText());
  }

  /**
   * `fn.__params = [...]`, appended to a function definition.
   *
   * A property rather than a lookup table because the two have to survive
   * bundling together: the emitter's names are preserved by `keepNames`, and a
   * property name is not mangled at all.
   */
  protected paramNamesAssignment(jsName: string, head: Fun_headContext): string {
    const names = this.paramNames(head);
    return names.length > 0 ? `\n${jsName}.__params = ${JSON.stringify(names)};` : "";
  }

  visitFun_head(ctx: Fun_headContext): string {
    if (!ctx.id()) return "()";
    const ids = ctx.id();
    const params = ids.map((id) => this.visit(id)).join(", ");
    return `(${params})`;
  }

  visitFun_body_singleline(ctx: Fun_body_singlelineContext): string {
    return this.visit(ctx.local_stmt_singleline());
  }

  /**
   * A single-line body — `f(x) => a = 1, b = 2, a + b` — as the INSIDE of a
   * JavaScript block that hands back the body's value.
   *
   * SOURCING. From the manual's user-defined functions page: "The body of the
   * function must separate all individual statements in its body with commas",
   * and what a call returns is "the final expression, variable, or tuple in the
   * function's body".
   *
   * So a comma list is a list of STATEMENTS. Joining it with `,` into a
   * JavaScript comma expression works only while every one of them happens to
   * BE an expression, and Pine's do not have to be. TradingView's own
   *
   *     printTable(txt) => var table t = table.new(...), table.cell(t, 0, 0, txt)
   *
   * emitted `return let opsv2_t = ...`, which is not JavaScript — so the script
   * passed compilation and then threw a SyntaxError the moment it was run.
   */
  protected singleLineBody(ctx: Local_stmt_singlelineContext): string {
    const contents = ctx.local_stmt_content();
    return contents
      .map((content, i) => {
        const js = this.visit(content);
        return i === contents.length - 1 ? this.returnLastStatement(content, js) : js;
      })
      .join(";\n");
  }

  /**
   * Retained for generic visits only — `singleLineBody` is what the two call
   * sites for this rule (a single-line function body, and a v5 switch arm) use,
   * because they need the trailing statement's VALUE and this does not produce
   * it.
   */
  visitLocal_stmt_singleline(ctx: Local_stmt_singlelineContext): string {
    return ctx.local_stmt_content().map((c) => this.visit(c)).join(";\n");
  }

  visitLocal_stmt_content(ctx: Local_stmt_contentContext): string {
    return this.guardSlice(ctx, this.visitContent(ctx));
  }

  visitLoop_break(_ctx: Loop_breakContext): string {
    return "break";
  }

  visitLoop_continue(_ctx: Loop_continueContext): string {
    return "continue";
  }

  // --- Multiline Bodies ---
  visitFun_body_multiline(ctx: Fun_body_multilineContext): string {
    return this.visit(ctx.local_stmts_multiline());
  }

  visitLocal_stmts_multiline(ctx: Local_stmts_multilineContext): string {
    return "{\n" + this.visit(ctx.local_stmts_list()) + "\n}";
  }

  /**
   * The variable a trailing BINDING statement evaluates to, or null if the
   * statement is not a binding.
   *
   * A Pine function returns the value of its last statement, whatever form that
   * statement takes. For an expression the emitted JS already IS the value; for
   * a binding (`b = x * 2`) the value is the bound variable, and the emitter has
   * to name it explicitly.
   *
   * Subclasses extend this when they add a binding form — v2 adds ':='.
   */
  /** The JavaScript names of the last `[a, b] = …` emitted; see trailingValueName. */
  protected lastTupleIds: string[] | null = null;

  protected trailingValueName(content: Local_stmt_contentContext): string | null {
    const def = content.var_def();
    if (def) return this.visit(def.id());
    // A trailing tuple declaration returns the tuple it declared (TradingView v4:
    // `f(p) => [m, u, l] = bb(close[p], len, mult)` then `[a, b, c] = f(0)`).
    // The names visitVar_defs just emitted (a `_` throwaway gets a unique one there).
    if ((content as any).var_defs?.() && this.lastTupleIds) return `[${this.lastTupleIds.join(", ")}]`;
    return null;
  }

  /**
   * `js`, the emitted form of a block's LAST statement, turned into whatever
   * hands that statement's value back to the caller.
   *
   * Shared with `singleLineBody`, because the rule is the same one either way:
   * a body evaluates to its final statement.
   */
  protected returnLastStatement(content: Local_stmt_contentContext, js: string): string {
    // A statement-position `if` inside a loop is emitted as a plain `if` block,
    // not an IIFE, so that break/continue are legal. It is a STATEMENT —
    // `return <that>` (or the `_res = <that>` that visitFor_expr rewrites it
    // into) is a syntax error.
    if (this.loopDepth > 0 && this.statementIf(content)) return js;

    const isExpression =
      content.arith_expr() ||
      content.arith_exprs() ||
      (content as any).fun_call?.() ||
      (content as any).if_expr?.() ||
      (content as any).for_expr?.() ||
      (content as any).while_expr?.();

    if (isExpression) return "return " + js;

    // A trailing BINDING is still the function's return value.
    //
    // Without this the function fell off the end and returned undefined, so
    // every caller plotted NaN. It is the reason the published v3 indicator
    // mcginley_dynamic.pine — whose body is `md = 0.0` then `md := ...` —
    // produced an all-NaN series.
    const bound = this.trailingValueName(content);
    if (bound) return `${js};\nreturn ${bound}`;

    // `break` / `continue`, which have no value and must not be returned.
    return js;
  }

  /** `last`, the emitted last statement of a valued block, with its `return` marked as the loop's value. */
  protected markLoopValue(last: string): string {
    const mark = V1ToJsVisitor.LOOP_VALUE;
    if (last.startsWith("return ")) return `return ${mark} ${last.slice(7)}`;
    const at = last.lastIndexOf(";\nreturn ");
    return at >= 0 ? `${last.slice(0, at + 2)}return ${mark} ${last.slice(at + 9)}` : last;
  }

  /**
   * Before a loop's body is visited: its last statement, when a statement-`if`, is the loop's value
   * (see `valuedIfs`).
   */
  protected markLoopValueIf(body: any): void {
    const lists = (body as any).fun_body_multiline?.()?.local_stmts_multiline?.()?.local_stmts_list?.();
    if (!lists) return;
    const contents = lists.local_stmt_multiline().flatMap((stmt: any) => stmt.local_stmt_content());
    const last = contents[contents.length - 1];
    const nested = last ? this.statementIf(last) : null;
    if (nested) this.valuedIfs.add(nested);
  }

  /** A block of an `if` chain, flagged as the loop's value when the chain is. */
  protected visitChainBlock(block: any): string {
    this.valuedBlockNext = this.valuedChain;
    try { return this.visit(block); }
    finally { this.valuedBlockNext = false; }
  }

  visitLocal_stmts_list(ctx: Local_stmts_listContext): string {
    const outerShadows = this.shadowNames;
    const outerUnderscores = this.blockUnderscores;
    this.shadowNames = new Map(outerShadows);
    this.blockUnderscores = new Set();
    try { return this.emitLocalStmtsList(ctx); }
    finally { this.shadowNames = outerShadows; this.blockUnderscores = outerUnderscores; }
  }

  private emitLocalStmtsList(ctx: Local_stmts_listContext): string {
    // FLATTENED, because a comma-separated line is several statements and not
    // one — the same rule `singleLineBody` quotes. The block's value is its
    // last CONTENT, which is not the same node as its last LINE:
    //
    //     float q1 = ta.percentile(...), map.put(debugData, "q1", q1)
    //
    // is two statements, and reading only the first of them emitted
    // `let opsv2_q1 = ..., ctx.call(...)` — a `let` list whose second binding
    // is a call, so the SyntaxError landed on the `.` of `ctx.call`.
    const contents = ctx.local_stmt_multiline().flatMap(stmt => stmt.local_stmt_content());
    const valued = this.valuedBlockNext;
    this.valuedBlockNext = false;
    if (valued && this.loopDepth > 0) {
      const nested = this.statementIf(contents[contents.length - 1]);
      if (nested) this.valuedIfs.add(nested);
    }

    const lines = contents.map((content, index) => {
      const js = this.visit(content);
      if (index === contents.length - 1 && this.suppressBlockReturn === 0) {
        const last = this.returnLastStatement(content, js);
        return valued ? this.markLoopValue(last) : last;
      }
      return js;
    });
    return lines.join(";\n") + ";";
  }

  /** @see visitLocal_stmts_list — the flattening there is what this rule needs. */
  visitLocal_stmt_multiline(ctx: Local_stmt_multilineContext): string {
    return ctx.local_stmt_content().map((c) => this.visit(c)).join(";\n");
  }

  // --- Variables (Series Architecture) ---

  // Handle: x = 1
  visitVar_def(ctx: Var_defContext): string {
    const pineName = ctx.id().getText();
    const shadowed = this.shadowPending;
    this.shadowPending = false;
    let name = this.visit(ctx.id());
    // Read before the shadow is registered: the initialiser sees the OUTER one.
    let value = this.declaredStringNa(ctx) ?? this.visit(ctx.arith_expr());
    // Records whether the host overrode this input, for a use inside security().
    if (!shadowed && this.inputGlobals.get(pineName) === ctx) {
      value = `ctx.markInput("${pineName}", ${value})`;
    }
    if (shadowed) name = this.shadowedName(pineName, name);

    // Self-referencing declaration — `s = nz(s[1]) + close`, the canonical v1/v2
    // way to carry state across bars (spec/v2.md §4.1).
    //
    // `let s = f(s)` is a temporal-dead-zone error in JavaScript, so this must
    // be split into a declaration and an assignment. Once `s` is declared but
    // undefined, the inner `ctx.get(s, 1, "s")` falls through to the series
    // lookup by name, which is exactly the previous bar's value.
    //
    // Without the split this threw "Cannot access 's' before initialization"
    // for every caller that did not happen to rewrite `let` to `var` first.
    // Already declared by the hoisted prologue — a second `let` would be a
    // redeclaration error.
    const key = this.seriesKey(name);

    // The prologue declares SCRIPT-scope names only: a declaration inside a
    // function body is local to the call, whatever the script around it holds.
    if (!shadowed && this.fnDepth === 0 && this.hoisted.has(pineName)) {
      return `${name} = ctx.new_var("${key}", ${value})`;
    }
    // Declared by the function's prologue (`forwardReferencedLocals`), for a declaration at the body's top level.
    if (!shadowed && this.fnDepth === 1 && this.fnHoisted.has(pineName) && this.isFunctionTopLevel(ctx)) {
      return `${name} = ctx.new_var("${key}", ${value})`;
    }

    if (!shadowed && this.referencesIdentifier(ctx.arith_expr(), pineName)) {
      return `let ${name};\n${name} = ctx.new_var("${key}", ${value})`;
    }

    // `_` declared again in the same block (`int _ = xs.shift()` once per array, v6: TradingView compiles it) is
    // the same JavaScript binding: a second `let` was "Identifier 'opsv2__' has already been declared" inside a
    // function (probes _probes/r3a-2026-12/e1 f-under; script scope already went through `letToVar`).
    if (!shadowed && /^_+$/.test(pineName) && this.blockUnderscores) {
      if (this.blockUnderscores.has(name)) return `${name} = ctx.new_var("${key}", ${value})`;
      this.blockUnderscores.add(name);
    }

    // Use 'let' to create a new variable in the current scope (Shadowing allowed)
    return `let ${name} = ctx.new_var("${key}", ${value})`;
  }

  /** The underscore-only names (`_`) a local block has declared so far; null outside one. */
  protected blockUnderscores: Set<string> | null = null;

  /**
   * `string s = na` holds the empty string, not NaN, v4 to v6 (TradingView, vprobe-tradesfix-2026-12/b2r strna_cmp, strna_len:
   * `s == na` is true, `str.length(s)` 0, `s + "ab"` 2 long, `str.tostring(s)` and `str.format("{0}", s)` empty,
   * `str.contains("abc", s)` true). `"\"\""` when the declaration names the string type and starts from `na`, else null.
   */
  protected declaredStringNa(ctx: Var_defContext): string | null {
    if (this.version < 4) return null;
    const c = ctx as any;
    const declared = (c.field_type?.() ?? c.type_name?.())?.getText();
    return declared === "string" && ctx.arith_expr().getText() === "na" ? '""' : null;
  }

  /** Whether an expression is a string literal. */
  protected isStringLiteral(node: any): boolean {
    return /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/.test(node?.getText?.() ?? "");
  }

  /** The value of a block's last statement, or null. */
  protected blockTail(block: any): any | null {
    const lines = block?.fun_body_multiline?.()?.local_stmts_multiline?.()
      ?.local_stmts_list?.()?.local_stmt_multiline?.();
    const contents = lines?.[lines.length - 1]?.local_stmt_content?.();
    return contents?.[contents.length - 1] ?? null;
  }

  /** The value an arm of a switch ends with, or null. */
  protected caseTail(arm: any): any | null {
    const block = arm.stmts_block?.();
    if (block) return this.blockTail(block);
    const contents = arm.local_stmt_singleline?.()?.local_stmt_content?.();
    return contents?.[contents.length - 1] ?? null;
  }

  /** The script's parse tree, for whole-script reads (`isReadOutside`). */
  protected scriptTree: ParseTree | null = null;

  /**
   * Names whose value derives from a user function's result: a declaration, `:=` or tuple declaration whose value
   * calls a user function or reads a name already in the set (built in source order).
   */
  protected userCallDerived = new Set<string>();

  protected collectUserCallDerived(root: ParseTree): void {
    const walk = (n: any): void => {
      if (!n) return;
      const rule = isRule(n, "Var_defContext") || isRule(n, "Var_assignContext");
      const tuple = isRule(n, "Var_defsContext");
      if (rule || tuple) {
        // Children first: the value's own nested declarations (an `if` body) come earlier in source order.
        const value = n.arith_expr?.();
        if (value && this.dependsOnUserCall(value)) {
          if (tuple) for (const id of n.ids_array().id()) this.userCallDerived.add(id.getText());
          else this.userCallDerived.add(n.id().getText());
        }
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(root);
  }

  /** Whether a call's arguments depend on a user function's result (TradingView then cannot size its tuple). */
  protected argsDependOnUserCall(call: Fun_callContext): boolean {
    return this.dependsOnUserCall((call as any).fun_actual_args?.());
  }

  /** A user function call, or a name in `userCallDerived`, appears in this subtree. */
  protected dependsOnUserCall(n: any): boolean {
    if (!n) return false;
    if (isRule(n, "Fun_callContext") && this.userCallee(n)) return true;
    if (isRule(n, "IdContext") && this.userCallDerived.has(n.getText())) return true;
    const count = n.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.dependsOnUserCall(n.getChild(i))) return true;
    return false;
  }

  /** Whether `name` is referenced anywhere in the script outside this tuple declaration's own name list. */
  protected isReadOutside(decl: Var_defsContext, name: string): boolean {
    const own = new Set<any>(decl.ids_array().id());
    const scan = (n: any): boolean => {
      if (!n || own.has(n)) return false;
      if (isRule(n, "IdContext") && n.getText() === name) return true;
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) if (scan(n.getChild(i))) return true;
      return false;
    };
    return scan(this.scriptTree);
  }

  // Handle: [a, b] = myFunc()
  visitVar_defs(ctx: Var_defsContext): string {
    // Pine allows '_' as a repeated throwaway: `[macdLine, _, _] = macd(...)`.
    // JavaScript does not — `let [a, _, _] = ...` is
    // "SyntaxError: Identifier '_' has already been declared", which took out
    // the published strategy validation/v2/breakout_crossover_4H_1D.pine.
    //
    // Every throwaway gets a script-unique name. The counter is per-visitor
    // rather than per-statement because that file collides ACROSS statements:
    //
    //     [currMacd, _, _] = macd(close, ...)
    //     [prevMacd, _, _] = macd(close[1], ...)
    //
    // both of which emit into the same JavaScript scope.
    //
    // The registry NAMES are disambiguated too, not just the bindings, so two
    // throwaways never share one Series slot.
    const ids = ctx.ids_array().id().map(i => {
        const name = this.visit(i);
        // Pine's throwaway convention is an identifier of underscores only.
        return /^_+$/.test(i.getText()) ? `${name}$${this.anonCounter++}` : name;
    });


    this.checkTupleSource(ctx, ids);

    const value = this.visit(ctx.arith_expr());
    // A name the initialiser reads that an outer scope declares: the tuple declares a shadow, under a fresh name,
    // after the initialiser has read the outer one (as `visitVar_def` does for one name).
    const shadows = this.tupleShadowNames(ctx);
    if (shadows.size) ctx.ids_array().id().forEach((i, k) => { if (shadows.has(i.getText())) ids[k] = this.shadowedName(i.getText(), ids[k]); });
    this.lastTupleIds = ids;

    const idsArrayJs = `[${ids.join(", ")}]`;
    const idsStringsJs = `[${ids.map(id => `"${this.seriesKey(id)}"`).join(", ")}]`;

    return `let ${idsArrayJs} = ctx.new_vars(${idsStringsJs}, ${value})`;
  }

  /** The names of a `[a, b] = …` that shadow an outer variable its initialiser reads; none before v3 (see v3). */
  protected tupleShadowNames(_ctx: Var_defsContext): Set<string> {
    return new Set();
  }

  /**
   * Where a `[a, b] = …` may take its values from, and how many there are.
   * Throws on a source this version does not admit. A seam: v5 widens it.
   */
  protected checkTupleSource(ctx: Var_defsContext, ids: string[]): void {
    // V2 Constraint: Multi-variable assignment MUST originate from an authorized built-in tuple return
    const arith = ctx.arith_expr();

    // ...or from an `if` whose branches end in tuples: TradingView v3 ran
    // `[rsi, hi, lo] = if a < b` / `    [x, y, z]` / `else` / `    [p, q, r]` (1e838ed757).
    if ((arith as any)?.if_expr?.()) return;
    
    // Recursive helper to find the first fun_call in an expression tree
    const findFunCall = (node: any): Fun_callContext | null => {
        if (!node) return null;
        if (isRule(node, "Fun_callContext")) return node;
        if (node.children) {
            for (const child of node.children) {
                const found = findFunCall(child);
                if (found) return found;
            }
        }
        return null;
    };

    const funCall = findFunCall(arith);
    
    if (funCall) {
        const funcName = this.destructuringCallee(funCall);
        const entry = this.registry[funcName];

        // A call can return a tuple because its ARGUMENT is one:
        //
        //     [o, h, l, c] = security(sym, "D", [open, high, low, close])
        //
        // The arity is the literal's, not the function's, so no registry entry
        // could state it — `security` returns one value or four depending on
        // what it was handed. Null before v4, which has no tuple expressions.
        const argumentArity = this.tupleArityFromArgument(funCall);
        if (argumentArity !== null) {
            if (argumentArity !== ids.length && !this.dropsTrailingTupleValues(argumentArity, ids.length, this.tupleArgumentFunction(funCall))
                && !(ids.length < argumentArity && this.tupleArgumentCallHasArguments(funCall))) {
                if (ids.length < argumentArity) throw this.tupleCountMismatch(ctx, argumentArity, ids.length);
                throw this.err(
                    ctx,
                    `'${funcName}' was given a ${argumentArity}-element tuple, but you ` +
                    `provided ${ids.length} variables.`,
                );
            }
        }
        // If it's a built-in, check the registry for tuple return
        else if (entry) {
            if (entry.returns.kind !== "tuple") {
                throw this.err(ctx, `'${funcName}' does not return a tuple. Multi-variable assignment is only allowed for specific built-in functions.`);
            }
            if (entry.returns.itemTypes && entry.returns.itemTypes.length !== ids.length) {
                throw this.err(ctx, `'${funcName}' returns ${entry.returns.itemTypes.length} values, but you provided ${ids.length} variables.`);
            }
        } 
        // Absent from THIS version's registry but present in a later one —
        // report the version, not a generic tuple complaint.
        //
        // `[a, b, c] = bb(close, 5, 2)` at v3 said "User-defined functions
        // cannot return tuples", which sends the reader looking for a function
        // they never wrote. TradingView says "Could not find function or
        // function reference 'bb'", and the real answer is that `bb` arrived in
        // v4.
        else if (!this.userFunctions.has(funcName) && funcName in REGISTRY) {
            throw this.err(
                ctx,
                `'${funcName}' is not available in Pine Script v${this.version}. ` +
                `It was added in a later version.`,
            );
        }
        // Not in any registry, so it is user-defined. Route through the same
        // gated guard the function-definition path uses — enforcing the rule
        // unconditionally here would let a version that lifts it accept the
        // definition and then reject the call site.
        else {
            this.enforceNoTupleReturn(
                ctx,
                ` Multi-variable assignment is only allowed for specific built-in functions.`,
            );

            // Past the guard, so this version DOES admit a tuple-returning
            // user function. The arity is the definition's; see `tupleArity`.
            const arity = this.scopes.tupleArity?.get(funcName);
            if (arity === undefined) {
                throw this.err(
                    ctx,
                    `'${funcName}' does not return a tuple — its last statement is not a ` +
                    `'[ ... ]' list, so there is nothing to unpack into ${ids.length} variables.`,
                );
            }
            // v5+ drops trailing values instead (see dropsTrailingTupleValues).
            if (arity !== ids.length && !this.dropsTrailingTupleValues(arity, ids.length, funcName)) {
                // TradingView cannot size the tuple at the call (and skips the check) when the function ends in an
                // `if` or an argument depends on a user function's result (probes vprobe-tuple3-2026-12).
                const unsized = !!this.scopes.conditionalTupleFunctions?.has(funcName) || this.argsDependOnUserCall(funCall);
                if (this.version <= 3 && unsized) {
                    // Fewer names take the leading values; extra names are na but may not be read anywhere else.
                    const rawIds = ctx.ids_array().id();
                    const read = rawIds.map((id, i) => [id.getText(), i] as const)
                        .slice(arity).filter(([name]) => this.isReadOutside(ctx, name));
                    if (read.length) {
                        // TradingView reports a v1 script's index error at line 1.
                        const at: SourceLocated = this.version === 1 ? { start: { line: 1, column: 0 } } as any : ctx;
                        throw this.err(at, `Assertion failed: Array index out of bounds! Array size is ${arity} index is ${read[0][1]}`);
                    }
                    return;
                }
                if (this.version === 4 && unsized) {
                    if (ids.length < arity) return;
                    throw this.err(ctx, `Syntax error: Array index out of bounds! Array size is ${arity} index is ${arity}`);
                }
                // v1-v3 refuse MORE variables than values in every shape, even when the extras are never used
                // (probes x3ml_v3 ... x3study_v3, vprobe-errorsAB-2026-12).
                if (this.version <= 3 && ids.length > arity) throw this.tupleCountMismatch(ctx, arity, ids.length);
                if (ids.length < arity) throw this.tupleCountMismatch(ctx, arity, ids.length);
                throw this.err(
                    ctx,
                    `'${funcName}' returns ${arity} values, but you provided ${ids.length} variables.`,
                );
            }
        }
    } else {
        throw this.err(ctx, `Multi-variable assignment must originate directly from a supported built-in function call.`);
    }

  }

  /**
   * Fewer variables than the tuple has values. TradingView refuses it at every version, with one exception
   * (probes c7_*, w_c7_*, z_c7_*, vprobe-errorsCD-2026-12): a user function WITH a parameter whose value is an
   * `if` / `switch` block (v4, v5 and v6; the shape of `retestEvent(c1, …)` in a published v5 script) drops
   * the trailing values.
   */
  protected dropsTrailingTupleValues(width: number, vars: number, fn?: string | null): boolean {
    return this.version >= 4 && vars < width && !!fn && !!this.scopes.conditionalTupleFunctions?.has(fn);
  }

  /**
   * v5+: a security call whose expression is a function call WITH arguments keeps the first values when fewer names
   * are given (TradingView, probes _probes/r3a-2026-12/batch5 e1: `[c, d] = request.security(sym, "240", g(close))`
   * with a three-value `g` plots g's first two on v5 and v6; `f()` without arguments is CE10239 there, and v4
   * refuses both).
   */
  protected tupleArgumentCallHasArguments(_call: Fun_callContext): boolean {
    return false;
  }

  /** The user function whose tuple a call hands over as an argument (`request.security(sym, tf, f())`), or null. */
  protected tupleArgumentFunction(_call: Fun_callContext): string | null {
    return null;
  }

  /** TradingView's error for fewer variables than values, in the version's own words. */
  protected tupleCountMismatch(ctx: SourceLocated, right: number, left: number): Error {
    const v = this.version;
    return this.err(ctx, v <= 2 ? `Assertion failed: Array lengths are different! lvalue length is ${left} rvalue lenght is ${right}`
      : v === 3 ? `Assertion failed: Tuple lengths are different! lvalue length is ${left} rvalue lenght is ${right}`
      : v === 4 ? `Syntax error: Tuple lengths are different! lvalue length is ${left} rvalue length is ${right}.`
      : `Syntax error: The quantities of tuple elements on each side of the assignment operator do not match. ` +
        `The right side has ${right} but the left side has ${left}.` + (v === 6 ? "(CE10239)" : ""));
  }

  visitIds_array(ctx: Ids_arrayContext): string {
    const ids = ctx.id().map((i) => this.visit(i)).join(", ");
    return `[${ids}]`;
  }

  visitArith_exprs(ctx: Arith_exprsContext): string {
    const exprs = ctx.arith_expr().map((e) => this.visit(e)).join(", ");
    return `[${exprs}]`;
  }

  // --- Expressions ---
  visitArith_expr(ctx: Arith_exprContext): string {
    if (ctx.ternary_expr()) return this.visit(ctx.ternary_expr()!);
    if (ctx.if_expr()) return this.visit(ctx.if_expr()!);
    if (ctx.for_expr()) return this.visit(ctx.for_expr()!);
    return "";
  }

  /**
   * Is this `if` a STATEMENT, whose value is discarded, rather than an
   * expression being bound to something?
   *
   * The grammar admits `if_expr` in exactly two places — `*_stmt_content` and
   * `arith_expr` — so the parent rule answers it.
   */
  /**
   * The `if` this statement IS, or null if the statement is something else.
   *
   * `global_stmt_content` names if_expr directly; `local_stmt_content` reaches
   * it through the transparent `arith_expr` wrapper.
   */
  protected statementIf(content: any): any | null {
    return content?.if_expr?.() ?? content?.arith_expr?.()?.if_expr?.() ?? null;
  }

  protected isStatementPosition(ctx: If_exprContext): boolean {
    // `arith_expr : ternary_expr | if_expr | for_expr` is a transparent wrapper,
    // and `local_stmt_content` reaches if_expr THROUGH it, so the immediate
    // parent is Arith_exprContext in both statement and expression position.
    // Walk past those wrappers; what is underneath tells the two apart —
    // Local_stmt_contentContext is a statement, Var_defContext is a binding.
    let node = (ctx as any).parent;
    while (isRule(node, "Arith_exprContext")) node = node.parent;
    return isRule(node, "Global_stmt_contentContext")
        || isRule(node, "Local_stmt_contentContext");
  }

  visitIf_expr(ctx: If_exprContext): string {
    // v1 has no `if` (TradingView: probe vprobe-trades2-2026-12/loops/v1_if, capture b3-out/25_v1_if).
    if (this.version === 1) throw this.err(ctx, "no viable alternative at input 'if'. Try to add line '//@version=2' to the top of your script");
    const cond = this.visit(ctx.ternary_expr());

    // An `if` normally becomes an IIFE, because a block's last statement is
    // emitted as `return <value>` — Pine blocks evaluate to something, and the
    // function boundary is what contains that return.
    //
    // Inside a LOOP that boundary is fatal: `break` and `continue` cannot cross
    // a function, so
    //
    //     for i = 0 to 49
    //         if close[i] < open[i]
    //             firstDown := i
    //             break
    //
    // failed to compile with "Illegal break statement". In statement position
    // the block's value is discarded anyway, so the IIFE buys nothing there —
    // emit a plain `if` and suppress the trailing return that made it necessary.
    const valued = this.valuedIfs.has(ctx);
    const plain = valued || (this.loopDepth > 0 && this.isStatementPosition(ctx));

    // Suppression stops at the IIFE boundary — it is SET, not incremented.
    //
    // A plain `if` suppresses the trailing return in its own blocks. An IIFE
    // `if` is an EXPRESSION whose blocks must return, so any suppression from
    // an enclosing plain `if` must not reach inside it.
    //
    // Incrementing unconditionally leaked it down the whole subtree, and an
    // if-EXPRESSION nested in a statement-`if` inside a loop lost its value:
    //
    //     for i = 0 to 2
    //         if close > open
    //             v = if high > low
    //                 1
    //             else
    //                 2
    //
    // emitted `(() => { if (...) { 1; } else { 2; } })()`, so `v` was
    // `undefined` on every bar — no error, just a silently empty variable.
    const saved = this.suppressBlockReturn;
    const savedChain = this.valuedChain;
    // A valued `if` keeps its blocks' returns (marked, they become the loop's value).
    this.suppressBlockReturn = plain && !valued ? saved + 1 : 0;
    this.valuedChain = valued;
    try {
      const thenBlock = this.visitChainBlock(ctx.stmts_block(0));
      let result = `if (ctx.truthy(${cond})) ${thenBlock}`;
      const alternative = this.emitElseBranch(ctx);
      if (alternative !== null) result += ` else ${alternative}`;

      // "The value assigned to the variable is the return value of the
      // <local_block>, or `na` if no local block is executed."
      //   — Conditional structures, the Pine Script manual
      //
      // Without the trailing return, an `if` whose condition is false and which
      // has no `else` evaluated to JavaScript `undefined`. That reads as NaN in
      // arithmetic, so it looked right on a chart — but `na(x)` was false for
      // it, and it is not what the language says the value is.
      //
      // Unreachable whenever the chain ends in an `else`, which is most of them.
      //
      // KNOWN GAP: the manual carves out one exception — "if the structure
      // returns 'bool' values ... `false` is returned instead". Honouring it
      // needs the branch TYPE, which this emitter does not infer, so a
      // bool-valued `if` with no `else` yields `na` here and `false` on
      // TradingView.
      return plain ? result : `(() => { ${result} return ${this.ifFallthrough(ctx)}; })()`;
    } finally {
      this.suppressBlockReturn = saved;
      this.valuedChain = savedChain;
    }
  }

  /**
   * What an if-EXPRESSION evaluates to when no branch runs.
   *
   * `na` here, per the manual sentence quoted in `visitIf_expr`. A seam because
   * v6 changes the answer for a bool-valued `if`: bools may no longer be `na`,
   * so the unspecified branch yields `false` — which is the "KNOWN GAP" noted
   * above, closed for the version where TradingView made it the rule.
   */
  protected ifFallthrough(ctx: If_exprContext): string {
    // A string-valued `if` that runs no branch is the empty string (v4 to v6: `str.length` of it is 0).
    return this.version >= 4 && this.isStringLiteral(this.blockTail(ctx.stmts_block(0))) ? '""' : "NaN";
  }

  /**
   * The `else` branch, already emitted, or null when the `if` has none.
   *
   * A seam, not a behaviour: v1 has exactly one shape of else — a block — and
   * this returns it. v4 adds `else if`, and overrides here rather than
   * re-implementing `visitIf_expr`, because everything the chain needs is
   * decided by the code ABOVE this call:
   *
   *   - the IIFE wrapper. One `if/else if/else` is ONE expression, so it gets
   *     one wrapper. A nested `if` visited normally would build its own, and in
   *     expression position its value would be computed and then dropped.
   *   - `suppressBlockReturn`. Every block in the chain is at the same depth
   *     and must make the same return-or-not decision.
   *
   * Both are already set when this runs, so an override inherits them for free.
   */
  protected emitElseBranch(ctx: If_exprContext): string | null {
    return ctx.IF_COND_ELSE() ? this.visitChainBlock(ctx.stmts_block(1)) : null;
  }

  visitFor_expr(ctx: For_exprContext): string {
    // v1 has no `for` (TradingView: probe vprobe-trades2-2026-12/loops/v1_for, capture b3-out/24_v1_for).
    if (this.version === 1) {
      const last = ctx.getChild(ctx.getChildCount() - 2) as any;
      const header = ctx.start!.tokenSource!.inputStream!.getTextFromRange(ctx.start!.start, last.stop?.stop ?? ctx.start!.stop);
      throw this.err(ctx, `Script could not be translated from: ${header}`);
    }
    const varName = this.visit(ctx.var_def().id());
    const startVal = this.visit(ctx.var_def().arith_expr());
    const endVal = this.visit(ctx.ternary_expr(0));
    this.loopDepth++;
    let rawBody: string;
    try { this.markLoopValueIf(ctx.stmts_block()); rawBody = this.visit(ctx.stmts_block()); }
    finally { this.loopDepth--; }

    let stepVal = "1";
    if (ctx.FOR_STMT_BY()) {
      stepVal = this.visit(ctx.ternary_expr(1));
    }

    this.anonCounter = this.anonCounter || 0;
    const id = this.anonCounter++;
    const res = `_res${id}`;

    const safeBody = this.captureLoopResult(rawBody, res);

    const s = `_s${id}`, e = `_e${id}`, st = `_st${id}`, up = `_up${id}`;
    
    // Pure primitive loop execution
    const loopDef = `for (let ${s} = ${startVal}, ${e} = ${endVal}, ${st} = Math.abs(${stepVal}), ${up} = ${s} <= ${e}, ${varName} = ${s}; ${up} ? ${varName} <= ${e} : ${varName} >= ${e}; ${varName} += (${up} ? ${st} : -${st}))`;

    // Wrap it all together. Explicitly ensures `break` and `continue` work natively.
    //
    // `= NaN`, not bare: a loop that never runs its body has no
    // `return_expression` to evaluate, and Pine's answer for a value that was
    // never produced is `na`. Left uninitialised this returned JavaScript
    // `undefined`, which reads as NaN in arithmetic but is not `na` to `na(x)`.
    // TradingView RE10021 in v2-v6 (probes vprobe-errorsE-2026-12): a step that is not above zero (0, or
    // negative in either direction) stops the script when the loop is reached; step 0 used to never advance.
    const stepCheck = ctx.FOR_STMT_BY()
      ? `if (!((${stepVal}) > 0) && !Number.isNaN(Number(${stepVal}))) throw new Error("'step' in loop must be greater than zero.");\n  `
      : "";
    const loop = `let ${res} = NaN;\n  ${stepCheck}${loopDef} {\n    ${safeBody}\n  }\n  return ${res};`;

    return `(() => {\n  ${loop}\n})()`;
  }

  /**
   * Rewrites a loop body's OWN trailing `return X` into `<res> = X`.
   *
   * Extracted from `visitFor_expr` so `for … in` (v5) can reuse it verbatim.
   * Every loop in the language is an EXPRESSION whose value is the last
   * `return_expression` its body evaluated, and a block emits that value as a
   * `return` — which inside a real JavaScript `for` would leave the enclosing
   * function instead.
   *
   * ── Why nesting alone is not enough ─────────────────────────────────────
   *
   * The body can contain whole FUNCTIONS — an if-expression emits
   * `(() => { … })()`, and its returns belong to that function, not to the
   * loop. Ranking by brace depth and taking the shallowest picked one of them
   * whenever the loop had no trailing return of its own, which is exactly the
   * case for a statement-`if` body:
   *
   *     v = if high > low
   *             1
   *         else
   *             2
   *
   * came out as `if (…) { return 1; } else { _res0 = 2; }`, so the else branch
   * assigned the LOOP's result variable and the expression evaluated to
   * undefined. Silent: no error, just an `na` on every bar that took the else.
   *
   * So function bodies are tracked separately from plain blocks, and only a
   * return at function depth 0 can be the loop's.
   */
  protected captureLoopResult(rawBody: string, res: string): string {
    let inString = false;
    let stringChar = '';
    /** One entry per open '{'; true when it opens a FUNCTION body. */
    const braces: boolean[] = [];
    let funcDepth = 0;
    let depth = 0;
    const returns: { index: number, depth: number }[] = [];
    /** The returns that are the value of a trailing statement-`if` (see `valuedIfs`). */
    const valued: number[] = [];
    const mark = V1ToJsVisitor.LOOP_VALUE;

    for (let i = 0; i < rawBody.length; i++) {
        const char = rawBody[i];

        // Skip through strings safely
        if (inString) {
            // A quote ends the string unless an ODD run of backslashes escapes it ("\\" ends it).
            if (char === stringChar) {
                let slashes = 0;
                while (rawBody[i - 1 - slashes] === '\\') slashes++;
                if (slashes % 2 === 0) inString = false;
            }
            continue;
        }
        if (char === '"' || char === "'" || char === '`') {
            inString = true;
            stringChar = char;
            continue;
        }

        if (char === '{') {
            // A '{' preceded by '=>' opens a function body. The emitter only
            // ever produces arrow functions, so this is the whole rule.
            const isFunctionBody = /=>\s*$/.test(rawBody.substring(0, i));
            braces.push(isFunctionBody);
            if (isFunctionBody) funcDepth++;
            depth++;
            continue;
        }
        if (char === '}') {
            if (braces.pop()) funcDepth--;
            depth--;
            continue;
        }
        if (char === '(' || char === '[') depth++;
        if (char === ')' || char === ']') depth--;

        // Check for 'return ' keyword
        if (rawBody.substring(i, i + 7) === "return ") {
            const prev = i === 0 ? ' ' : rawBody[i - 1];
            // Must be preceded by space, newline, semicolon, or block boundary
            if (/[ \n;{}]/.test(prev) && funcDepth === 0) {
                if (rawBody.startsWith(mark, i + 7)) valued.push(i);
                else returns.push({ index: i, depth });
            }
        }
    }

    let safeBody = rawBody;
    if (valued.length > 0) {
        // The loop's value is its last iteration's last statement: an `if` that takes no branch is `na`.
        // An iteration left by `break` or `continue` does not change it: the value is committed at the body's end.
        const it = `${res}_it`;
        for (let k = valued.length - 1; k >= 0; k--) {
            safeBody = safeBody.substring(0, valued[k]) + `${it} = ` + safeBody.substring(valued[k] + 7 + mark.length + 1);
        }
        safeBody = `let ${it} = NaN;\n    ${safeBody}\n    ${res} = ${it};`;
    } else if (returns.length > 0) {
        // Find the absolute shallowest depth where one of OUR returns exists
        const minDepth = Math.min(...returns.map(r => r.depth));
        const topLevelReturns = returns.filter(r => r.depth === minDepth);

        // The last return at this shallowest level is the one injected by stmts_block
        const target = topLevelReturns[topLevelReturns.length - 1];
        safeBody = rawBody.substring(0, target.index) + `${res} = ` + rawBody.substring(target.index + 7);
    }
    return this.catchLoopSignals(safeBody);
  }

  /**
   * A `break`/`continue` that had to leave a function boundary (a v5 `switch`
   * is emitted as one) arrives as a thrown loop signal; the loop whose body
   * this is is the one it is for when no loop opened in between. Every loop
   * form wraps its body with this, `while` included.
   */
  protected catchLoopSignals(body: string): string {
    if (!body.includes("ctx.LOOP_BREAK") && !body.includes("ctx.LOOP_CONTINUE")) return body;
    return `try {\n    ${body}\n    } catch (__signal) {\n` +
        `      if (__signal === ctx.LOOP_BREAK) break;\n` +
        `      if (__signal === ctx.LOOP_CONTINUE) continue;\n      throw __signal;\n    }`;
  }

  visitStmts_block(ctx: Stmts_blockContext): string {
    return this.visit(ctx.fun_body_multiline());
  }

  // --- Math ---
// --- Math ---
  /**
   * v1-v3: a stateful call in either branch of `c ? a : b` runs on every bar.
   * TradingView, `a = n % 3 == 0 ? atr(3) : na` on v1, v2 and v3: `a` equalled the
   * every-bar `atr(3)` exactly on the called bars (dev-docs/tv-parity/_probes/atr-branch/
   * run-20261113-v1v3). v4 overrides this: v4-v6 run only the branch picked, but a history reference's
   * base in a branch is written every time the ternary runs (probes r4e6-2026-12 b2combo_v4..v6, b4hist_v6).
   */
  protected ternaryRunsBothBranches(): boolean { return true; }

  visitTernary_expr(ctx: Ternary_exprContext): string {
    const cond = this.visit(ctx.or_expr());

    // Check if the COND ('?') token exists
    if (ctx.COND()) {
      // v4-v6 (lazy ternary): the base of a history reference `(expr)[n]` in a branch is still written
      // every time the ternary runs, ahead of it, and read by name in the branch; the rest of the branch
      // stays lazy. TradingView, probes r4e6-2026-12 b2combo_v6 and b4hist_v6: `d ? ta.cum(1)[1] : na`
      // is bar_index on the bars `d` holds (`d ? ta.cum(1) : na` counts only those bars), and
      // `d ? ta.highest(high, 3)[1] : ...` the previous bar's highest. Inside an `if` body nothing moves.
      const lazy = !this.ternaryRunsBothBranches();
      const outerBases = this.lazyHistoryBases;
      const bases: string[] = outerBases ?? [];
      if (lazy) this.lazyHistoryBases = bases;
      let trueBranch: string, falseBranch: string;
      try {
        trueBranch = this.visit(ctx.ternary_expr(0));
        falseBranch = this.visit(ctx.ternary_expr(1));
      } finally {
        if (lazy) this.lazyHistoryBases = outerBases;
      }
      // v1 to v3 refuse a string beside `na` or a number, and two strings under a series condition (vprobe-final3-2026-12 ce/).
      if (this.version <= 3) this.enforceStringTernaryOverload(ctx);
      else this.enforceStringNumberTernary(ctx);
      // An `na` beside a string is the empty string (v4 to v6: `str.length(close > 1e12 ? "q" : na)` is 0).
      if (this.version >= 4) {
        const t = ctx.ternary_expr(0), f = ctx.ternary_expr(1);
        if (f.getText() === "na" && this.isStringLiteral(t)) falseBranch = '""';
        else if (t.getText() === "na" && this.isStringLiteral(f)) trueBranch = '""';
      }
      // ctx.truthy, not the raw value: a condition held in a variable is a
      // Series object, and every object is truthy in JS. See Context.truthy.
      if (this.ternaryRunsBothBranches()) {
        // Both branches are evaluated, the condition first, then the one it picks is kept.
        return `${this.PREFIX}$pick(ctx.truthy(${cond}), ${trueBranch}, ${falseBranch})`;
      }
      const ternary = `(ctx.truthy(${cond}) ? ${trueBranch} : ${falseBranch})`;
      // An enclosing lazy chain or ternary writes them; otherwise write them here, ahead of it.
      if (outerBases || bases.length === 0) return ternary;
      return `(${bases.join(", ")}, ${ternary})`;
    }
    
    return cond;
  }

  /**
   * What a ternary operand is where PROVABLE, else null (then nothing is refused): its type and qualifier, spelled
   * per version by `ternaryKindText`. Names count only through facts that hold for the whole script: bound once, in
   * one scope, never reassigned, not a function parameter or local (`classifyOperand`'s rules). A name declared as a
   * string in one block and a number in another, a parameter, a field, a method result, `array.get`, `request.*`: unknown.
   */
  protected ternaryArg(node: any, depth = 0): TernaryArg | null {
    if (!node || depth > 4) return null;
    const n = unwrap(node);
    const kind = ruleName(n);
    const text: string = n.getText?.() ?? "";
    if (text === "true" || text === "false") return { t: "bool", q: "literal" };
    if (kind === "Fun_callContext") {
      if (n.call_suffix?.()?.length) return null;
      const callee: string = n.id?.()?.getText?.() ?? "";
      if (this.userFunctions.has(callee) || this.scopes.functions.has(callee) || this.methodNames.has(callee)) return null;
      const aa = n.fun_actual_args?.();
      const pos: any[] = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
      const kws: string[] = (aa?.kw_args()?.kw_arg() ?? []).map((a: any) => a.id().getText());
      if (/^(?:str\.)?tostring$/.test(callee)) return { t: "string", q: "series" };
      if (callee === "input.bool") return { t: "bool", q: "input" };
      if (callee === "input.string") return { t: "string", q: "input" };
      if (callee === "input" && pos.length >= 1 && !kws.includes("type")) {
        const first = pos[0].getText();
        if (first === "true" || first === "false") return { t: "bool", q: "input" };
        if (this.isStringLiteral(unwrap(pos[0]))) return { t: "string", q: "input" };
      }
    }
    if (kind === "IdContext" && /^[A-Za-z_]\w*$/.test(text) && this.scopes.bound.has(text)) {
      // A name bound once and never reassigned, outside any function: its initialiser decides (a literal one makes it const).
      if (this.scopes.functionScoped.has(text)) return null;
      const decls = this.scopes.constDecls?.get(text) ?? [];
      if (!this.scopes.mutated.has(text) && decls.length === 1 && !decls[0].mod && !decls[0].qual && !decls[0].type && this.scopes.scopesOf.get(text)?.length === 1) {
        const init = this.ternaryArg(decls[0].init, depth + 1);
        if (init) return { ...init, q: init.q === "literal" ? "const" : init.q };
      }
    }
    if (kind === "Fun_callContext" || kind === "IdContext" || kind === "Num_literalContext" || this.isStringLiteral(n) || kind === "Add_exprContext" && !this.hasOperatorOtherThan(n, "+")) {
      const c = this.classifyOperand(n);
      if (c && !c.fn && c.q !== "?") return { t: c.t, q: c.q as TernaryArg["q"], n: c.n };
    }
    // Comparisons and logic over a series operand are series bools; arithmetic over one is a series number.
    const operands = ((): any[] | null => {
      if (kind === "Or_exprContext") return n.and_expr?.() ?? null;
      if (kind === "And_exprContext") return n.eq_expr?.() ?? null;
      if (kind === "Eq_exprContext") return n.cmp_expr?.() ?? null;
      if (kind === "Cmp_exprContext") return n.add_expr?.() ?? null;
      if (kind === "Unary_exprContext" && n.NOT?.()) return [n.sqbr_expr()];
      return null;
    })();
    if (operands && operands.length >= (kind === "Unary_exprContext" ? 1 : 2)) {
      const parts = operands.map((o: any) => this.ternaryArg(o, depth + 1));
      return parts.some((p: TernaryArg | null) => p && (p.t === "number" || p.t === "bool") && p.q === "series") ? { t: "bool", q: "series" } : null;
    }
    if ((kind === "Add_exprContext" || kind === "Mult_exprContext") && (n.mult_expr?.() ?? n.unary_expr?.()).length > 1) {
      const parts = (n.mult_expr?.() ?? n.unary_expr?.()).map((o: any) => this.ternaryArg(o, depth + 1));
      if (parts.every((p: TernaryArg | null) => p?.t === "number") && parts.some((p: TernaryArg | null) => p?.q === "series")) return { t: "number", q: "series", n: "float" };
      return null;
    }
    if (kind === "Sqbr_exprContext" && n.arith_expr?.()) {
      const base = this.ternaryArg(n.atom?.(), depth + 1);
      return base && (base.t === "number" || base.t === "bool") ? { ...base, q: "series" } : null;
    }
    return null;
  }

  /** `a + b - c` is not a concatenation: true when the expression uses an operator other than `op`. */
  private hasOperatorOtherThan(n: any, op: string): boolean {
    const count = n.mult_expr?.().length ?? 0;
    for (let i = 1; i < count; i++) if (this.operatorBefore(n, i) !== op) return true;
    return false;
  }

  /** The type name v1-v3's overload errors give an operand (`literal__bool`, v3 `literal bool`, ...). */
  private ternaryKindText(o: TernaryArg): string | null {
    const v3 = this.version === 3;
    const lit = (base: string): string => v3 ? `literal ${base}` : `literal__${base}`;
    if (o.t === "na") return "na";
    if (o.t === "bool") return o.q === "literal" ? lit("bool") : o.q === "const" ? (v3 ? "const bool" : "bool") : o.q === "input" ? "bool" : v3 ? "series[bool]" : "series__bool";
    if (o.t === "string") return o.q === "literal" ? lit("string") : o.q === "const" && v3 ? "const string" : "string";
    const base = o.n === "int" ? "integer" : "float";
    if (o.q === "literal") return lit(base);
    if (o.q === "const") return v3 ? `const ${base}` : base;
    return o.q === "input" ? base : "series";
  }

  /**
   * v1-v3: `c ? a : b` is the overload call `?:(c, a, b)`, and the string overloads are only (bool, string, string) and
   * (float, string, string) (v3: (const bool, const string, const string)). TradingView refuses (a) a string beside
   * `na`, (b) a string beside a number, (c) two strings under a SERIES condition; any other condition compiles
   * (vprobe-final3-2026-12 ce/ ce2/, v1-v3, 7 condition kinds x 7 branch kinds). The text names each argument by its kind;
   * it never ends with `;`. Nothing is refused unless both branches (and for (c) the condition) are provable. For (a)
   * and (b) the refusal does not depend on the condition, so one that is not provable is spelled `series__bool`.
   */
  protected enforceStringTernaryOverload(ctx: Ternary_exprContext): void {
    const a = this.ternaryArg(ctx.ternary_expr(0)), b = this.ternaryArg(ctx.ternary_expr(1));
    if (!a || !b || (a.t !== "string" && b.t !== "string")) return;
    const cond = this.ternaryArg(ctx.or_expr());
    const other = a.t === "string" ? b : a;
    const bothStrings = other.t === "string";
    if (bothStrings ? !(cond && (cond.t === "bool" || cond.t === "number") && cond.q === "series") : other.t !== "na" && other.t !== "number") return;
    const v = this.version;
    const given = [cond ? this.ternaryKindText(cond) : v === 3 ? "series[bool]" : "series__bool", this.ternaryKindText(a), this.ternaryKindText(b)];
    if (given.some(g => !g)) return;
    const overloads = v === 3
      ? `?:(bool, bool, bool) => bool; ?:(bool, integer, integer) => integer; ?:(bool, float, float) => float; ?:(bool, color, color) => color; ?:(bool, series, series) => series; ?:(bool, series[integer], series[integer]) => series[integer]; ?:(bool, series[color], series[color]) => series[color]; ?:(bool, string, string) => string; ?:(const bool, const bool, const bool) => const bool; ?:(const bool, const integer, const integer) => const integer; ?:(const bool, const float, const float) => const float; ?:(const bool, const string, const string) => const string; ?:(const bool, const color, const color) => const color; ?:(series[bool], bool, bool) => series[bool]; ?:(series[bool], integer, integer) => series[integer]; ?:(series[bool], float, float) => series; ?:(series[bool], color, color) => series[color]; ?:(series[bool], series[integer], series[integer]) => series[integer]; ?:(series[bool], series[color], series[color]) => series[color]; ?:(series[bool], series[bool], series[bool]) => series[bool]; ?:(series[bool], series, series) => series`
      : `?:(bool, integer, integer) => integer; ?:(bool, float, float) => float; ?:(bool, series, series) => series; ?:(bool, series__color, series__color) => series__color; ?:(bool, bool, bool) => bool; ?:(bool, string, string) => string; ?:(series__bool, integer, integer) => series__integer; ?:(series__bool, float, float) => series; ?:(series__bool, series, series) => series; ?:(series__bool, series__color, series__color) => series__color; ?:(series__bool, bool, bool) => series__bool; ?:(float, integer, integer) => integer; ?:(float, float, float) => float; ?:(float, series, series) => series; ?:(float, series__color, series__color) => series__color; ?:(float, bool, bool) => bool; ?:(float, string, string) => string; ?:(series, integer, integer) => series__integer; ?:(series, float, float) => series; ?:(series, series, series) => series; ?:(series, series__color, series__color) => series__color; ?:(series, bool, bool) => series__bool`;
    throw this.err(ctx, `${v === 1 ? "Error: " : ""}Cannot call \`operator ?:\` with arguments (${given.join(", ")}); available overloads: ${overloads}`);
  }

  /** The qualifier TradingView gives the call: the strongest of its operands'; null when one is not provable. */
  protected ternaryQualifier(parts: Array<TernaryArg | null>): "const" | "input" | "series" | null {
    let rank = 0;
    for (const p of parts) {
      if (!p) return null;
      rank = Math.max(rank, p.t === "na" || p.q === "literal" || p.q === "const" ? 0 : p.q === "input" ? 1 : 2);
    }
    return (["const", "input", "series"] as const)[rank];
  }

  /**
   * v4-v6: a string beside a number is refused (vprobe-final3-2026-12 ce/, section B); one line, v4 `expr1..3`, v5-v6 `expr0..2`.
   * A string LITERAL is blamed, its expected type the number's at the call's qualifier (const / input / series; a
   * series condition with a literal number: v4 bare `integer`, v5+ `simple int`). A const string NAME beside a literal
   * number: the number is blamed under a const condition (expected `const string`), the name under a series one.
   * `before` are lines already owed (v6 prints a refused condition first, and then reads the condition as const).
   * Anything else is not probed and not refused.
   */
  protected enforceStringNumberTernary(ctx: Ternary_exprContext, before: string[] = []): void {
    const line = this.stringNumberLine(ctx, before.length > 0);
    const all = line ? [...before, line] : before;
    if (all.length) throw this.err(ctx, all.join("\n"));
  }

  private stringNumberLine(ctx: Ternary_exprContext, condRefused: boolean): string | null {
    const v = this.version;
    const nodes = [ctx.ternary_expr(0), ctx.ternary_expr(1)];
    const a = this.ternaryArg(nodes[0]), b = this.ternaryArg(nodes[1]);
    if (!a || !b) return null;
    const si = a.t === "string" && b.t === "number" ? 0 : b.t === "string" && a.t === "number" ? 1 : -1;
    if (si < 0) return null;
    const str = si === 0 ? a : b, num = si === 0 ? b : a;
    const strNode = unwrap(nodes[si]), numNode = unwrap(nodes[1 - si]);
    const c = this.ternaryArg(ctx.or_expr());
    // A refused v6 condition prints first and reads const; otherwise the condition's own qualifier.
    const cq = condRefused ? "const" : c && (c.t === "na" || c.t === "bool" || c.t === "number") ? (c.t === "na" || c.q === "literal" || c.q === "const" ? "const" : c.q) : null;
    if (!cq) return null;
    const intName = v === 4 ? "integer" : "int";
    const numName = num.n === "int" ? intName : "float";
    let blamedIdx: number, kind: string, repr: string, expected: string;
    if (str.q === "literal") {
      const literalNumber = num.q === "literal" && /^(?:\d+|\d*\.\d+)$/.test(numNode.getText());
      if (!literalNumber && !(num.q === "series" && /^[A-Za-z_]\w*$/.test(numNode.getText()))) return null;
      blamedIdx = si;
      kind = "literal string";
      repr = strNode.getText().slice(1, -1);
      if (num.q === "series") expected = v === 4 ? `series[${numName}]` : `series ${numName}`;
      else if (cq === "const" || cq === "input") expected = `${cq} ${numName}`;
      else expected = v === 4 ? numName : `simple ${numName}`;
    } else if (str.q === "const" && si === 0 && num.q === "literal" && num.n === "int" && /^\d+$/.test(numNode.getText())) {
      if (cq === "const") {
        blamedIdx = 1;
        kind = v === 4 ? "literal integer" : "literal int";
        repr = numNode.getText();
        expected = "const string";
      } else if (cq === "series") {
        blamedIdx = 0;
        kind = "const string";
        repr = strNode.getText();
        expected = v === 4 ? "integer" : "simple int";
      } else return null;
    } else return null;
    const arg = `expr${blamedIdx + 1 + (v === 4 ? 1 : 0)}`;
    if (v === 4) return `Cannot call 'operator ?:' with '${arg}'=${kind}. The argument should be of type: ${expected}`;
    if (v === 5) return `Cannot call 'operator ?:' with argument '${arg}'='${repr}'. An argument of '${kind}' type was used but a '${expected}' is expected.`;
    return `Cannot call "operator ?:" with argument "${arg}"="${repr}". An argument of "${kind}" type was used but a "${expected}"  is expected.(CE10123)`;
  }

  /**
   * v6: a condition that is `na` or an int / float is refused with TradingView's text (vprobe-final3-2026-12 ce/ c_na_*, c_int_*,
   * c_iser_*): `"expr0"="<text>"`, its kind (`simple na`, `literal int`, `series int`) and `"<q> bool"` expected, where q is the
   * strongest qualifier among the branches. Only an `na`, a number literal or a built-in series is spelled; a branch that is
   * not provable counts as series for `na` and leaves a number to the migration text (returns []).
   */
  protected ternaryConditionLines(ctx: Ternary_exprContext): string[] {
    const condNode = unwrap(ctx.or_expr());
    const text: string = condNode.getText();
    const c = this.ternaryArg(condNode);
    if (!c || (c.t !== "na" && c.t !== "number")) return [];
    let kind: string;
    if (c.t === "na") kind = "simple na";
    else if (c.q === "literal" && /^(?:\d+|\d*\.\d+)$/.test(text)) kind = `literal ${c.n === "int" || /^\d+$/.test(text) ? "int" : "float"}`;
    else if (c.q === "series" && /^[A-Za-z_]\w*$/.test(text) && !this.scopes.bound.has(text)) kind = `series ${c.n}`;
    else return [];
    const q = this.ternaryQualifier([this.ternaryArg(ctx.ternary_expr(0)), this.ternaryArg(ctx.ternary_expr(1))]) ?? (c.t === "na" ? "series" : null);
    if (!q) return [];
    return [`Cannot call "operator ?:" with argument "expr0"="${text}". An argument of "${kind}" type was used but a "${q} bool"  is expected.(CE10123)`];
  }

  // `and` / `or` take BOOLEANS, so each operand goes through ctx.truthy for the
  // same reason the ternary condition does. A single operand is passed straight
  // through: it may be a number being used as a value, not a condition.
  //
  // ── Why these are function calls and not `&&` / `||` ───────────────────────
  //
  // Pine's `and` and `or` do NOT short-circuit: every operand is evaluated,
  // whatever the ones before it decided. That matters because an operand can
  // hold a call to a series function, and a series function that is skipped on
  // some bars develops a hole in its history that never heals.
  //
  // TradingView's own output says so. In the golden control export,
  // `probe_and_shortcircuit` is
  //
  //     (close > open and ta.sma(close, 7) > ta.sma(close, 21)) ? 1 : 0
  //
  // and it disagreed with us on bars where `close > open` held — which can only
  // happen if the two averages differ, i.e. if ours had been fed a subset of
  // the bars. `and_gate` next to it, whose right-hand side is a plain variable,
  // agreed throughout, which is what isolates the cause to the skipped call.
  //
  // Passing the operands as ARGUMENTS is the whole mechanism: JavaScript
  // evaluates every argument before entering the callee, so there is nothing
  // left to short-circuit. Note this is NOT the same question as `if` or `?:`,
  // which really do branch — `probe_call_inside_if` and
  // `probe_ternary_both_arms` both agree with TradingView while leaving the
  // untaken call stale, so the engine must keep doing exactly that.
  visitOr_expr(ctx: Or_exprContext): string {
    const parts = ctx.and_expr().map((e) => this.visit(e));
    if (parts.length === 1) return parts[0];
    return `ctx.anyOf(${parts.map(p => `ctx.truthy(${p})`).join(", ")})`;
  }

  visitAnd_expr(ctx: And_exprContext): string {
    const parts = ctx.eq_expr().map((e) => this.visit(e));
    if (parts.length === 1) return parts[0];
    return `ctx.allOf(${parts.map(p => `ctx.truthy(${p})`).join(", ")})`;
  }

  /**
   * The operator BETWEEN operand `i - 1` and operand `i`, in a flat chain.
   *
   * ── Why not ctx.MUL(i - 1) ────────────────────────────────────────────────
   *
   * Because that indexes the list of MUL tokens, not the position in the
   * expression. In `a * b / c` there is one DIV and it is `DIV(0)`, so asking
   * `MUL(1) ? "*" : DIV(1) ? "/" : "%"` for the second operator finds neither
   * and falls through to MODULO:
   *
   *     a * b / c    →    (a * b) % c
   *
   * Silent, and wrong for every mixed `*`/`/` chain — which is most of them.
   * `a > b < c` and `a != b == c` had the same defect for the same reason.
   *
   * ANTLR alternates children operand, operator, operand, so operand `i` is
   * preceded by the operator at `i * 2 - 1`. `visitAdd_expr` below already read
   * it that way; these did not.
   */
  protected operatorBefore(ctx: ParserRuleContext, index: number): string {
    return (ctx.getChild(index * 2 - 1) as any)?.getText() ?? "";
  }

  /**
   * `a == b` / `a != b`.
   *
   * Routed through a helper rather than emitted as a bare operator, because
   * every variable is a Series OBJECT and JavaScript compares two objects by
   * REFERENCE:
   *
   *     x = 1.0
   *     y = 1.0
   *     equal = x == y      // false, at every version
   *
   * `<`, `>`, `<=` and `>=` coerce through `valueOf` unconditionally, and a
   * comparison against a literal has only one object in it, so this was the one
   * shape that reached the reference test — and it was silently, permanently
   * false. See `safe_eq` for why the helper compares loosely after unwrapping
   * rather than strictly.
   */
  visitEq_expr(ctx: Eq_exprContext): string {
    this.enforceNaComparison(ctx);
    const parts = ctx.cmp_expr().map((e) => this.visit(e));
    if (parts.length === 1) return parts[0];
    // The flat `session` constant is the input type at v1-v3, but `session == "session"` is false on TradingView
    // (probes sessval_v1..v3): compared, it reads as an unnamed string.
    if (this.version <= 3) {
      ctx.cmp_expr().forEach((e, i) => { if (e.getText() === "session") parts[i] = JSON.stringify("session_constant"); });
    }
    // v1-v3: a constant built with `+` never equals a plain constant string (see `constStrKind`).
    if (this.version <= 3 && parts.length === 2) {
      const [ka, kb] = ctx.cmp_expr().map((e) => this.constStrKind(e));
      if (ka && kb && ka !== kb) return this.operatorBefore(ctx as any, 1) === "==" ? "false" : "true";
    }
    let out = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const helper = this.operatorBefore(ctx as any, i) === "==" ? "safe_eq" : "safe_ne";
      out = `opsv2_${helper}${this.comparisonSuffix()}(${out}, ${parts[i]})`;
    }
    return out;
  }

  /**
   * v1-v5: a comparison with an `na` operand is an na bool, not false (`safe_gt_na` and
   * friends in core.ts carry the TradingView evidence). V6ToJsVisitor overrides this: v6
   * bools are never na.
   */
  protected comparisonSuffix(): string {
    return "_na";
  }

  visitCmp_expr(ctx: Cmp_exprContext): string {
    const parts = ctx.add_expr().map((e) => this.visit(e));
    if (parts.length === 1) return parts[0];
    let out = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const helper = { "<": "safe_lt", ">": "safe_gt", "<=": "safe_le", ">=": "safe_ge" }[this.operatorBefore(ctx as any, i)];
      out = `opsv2_${helper}${this.comparisonSuffix()}(${out}, ${parts[i]})`;
    }
    return out;
  }

  visitAdd_expr(ctx: Add_exprContext): string {
    if (ctx.mult_expr().length > 1) this.enforceStringPlus(ctx);
    if (ctx.mult_expr().length > 1) { const folded = this.foldExactConst(ctx); if (folded !== null) return folded; }
    const parts = ctx.mult_expr().map((e) => this.visit(e));
    if (parts.length === 1) return parts[0];
    
    let out = parts[0];

    // In ANTLR, children alternate: Expr(0), Op(1), Expr(2), Op(3), Expr(4)...
    // This guarantees we process operators in exact visual left-to-right order.
    for (let i = 1; i < parts.length; i++) {
      const op = ctx.getChild(i * 2 - 1).getText();
      
      if (op === "+") {
        out = `opsv2_safe_add(${out}, ${parts[i]})`;
      } else {
        out = `opsv2_safe_sub(${out}, ${parts[i]})`;
      }
    }
    
    return out;
  }

  visitMult_expr(ctx: Mult_exprContext): string {
    if (ctx.unary_expr().length > 1) { const folded = this.foldExactConst(ctx); if (folded !== null) return folded; }
    const parts = ctx.unary_expr().map((e) => this.visit(e));
    if (parts.length === 1) return parts[0];
    let out = parts[0];
    for (let i = 1; i < parts.length; i++) {
      out = this.emitMultOp(out, this.operatorBefore(ctx as any, i), parts[i], ctx, i);
    }
    return out;
  }

  /**
   * v4/v5 call sites of a user function whose arguments are all const, by call id: 1 when they are, 2 when they are
   * only if the CALLER's own call was (an argument is one of its untyped parameters). Emitted as `ctx.noteConstCalls`
   * so a division on an untyped parameter can ask `ctx.callIsConst()`.
   *
   * TradingView (vprobe-plots3-2026-12 intp, intp2, intk, intm): an untyped parameter divides as an int only when the
   * WHOLE call is const. One series or input argument makes every parameter non-const; v5 leaves out an argument whose
   * parameter the body never reads, v4 does not; const-ness passes through nested calls, keyword arguments and (v5)
   * defaults; a typed parameter and a method are never const.
   */
  protected constArgSites: Map<string, number> = new Map();

  /**
   * v1-v4 `rsi(x, y)` calls whose y is a float by its type (a float literal, `open`, `volume`, `close * 0.5`): the
   * overload of the two averages from the first bar on. TradingView, _probes/r3rev-2026-12/ind2 r0_v1..v4: on its bar
   * 0, rsi(close, open), rsi(close, volume), rsi(close, close * 0.5) and rsi(close, 14.5) are 100 - 100 / (1 + x / y);
   * rsi(close, len / 2) with len = input(25) stays the length 12 (an int by type, see ta.rsi). The others are told
   * apart at run time by their values.
   */
  protected floatYRsiSites: string[] = [];

  /** The untyped parameters of the function being emitted, by name to position; null outside one. */
  protected untypedParams: Map<string, number> | null = null;

  /** Per user function whose body is being emitted, innermost last: its parameters by name to position and whether typed. */
  protected paramFrames: Array<{ params: Map<string, { idx: number; typed: boolean; as: string }>; isMethod: boolean }> = [];

  /** v4+ call sites of user functions with a read-through parameter: call id -> [const-argument bits, [bit, caller parameters needed]]. */
  protected paramConstSites: Map<string, { mask: number; deps: Array<[number, number]> }> = new Map();

  /** The parameter names of each user function whose body is being emitted, innermost last. */
  protected fnParams: Set<string>[] = [];

  /** Every user function definition, in script order, and the names declared as methods. */
  protected functionDefs: any[] = [];
  protected methodNames: Set<string> = new Set();
  /** Merge key of each definition (see `mergedSpecs`), and the first definition with each key; built once per compile. */
  protected mergeKeys: Map<any, string | null> | null = null;
  protected firstWithKey: Map<string, any> | null = null;

  /** The definitions of one name, in script order; indexed on first use (per compile). */
  protected defsByName: Map<string, any[]> | null = null;
  protected defsNamed(name: string): any[] {
    if (!this.defsByName) {
      this.defsByName = new Map();
      for (const d of this.functionDefs) {
        const n = d.id().getText();
        const l = this.defsByName.get(n);
        if (l) l.push(d); else this.defsByName.set(n, [d]);
      }
    }
    return this.defsByName.get(name) ?? [];
  }

  protected collectFunctionDefs(root: ParseTree): void {
    this.functionDefs = [];
    this.defsByName = null;
    this.mergeKeys = null;
    this.firstWithKey = null;
    this.methodNames = new Set();
    const walk = (n: any): void => {
      if (!n) return;
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) {
        this.functionDefs.push(n);
        if (n.parent?.parent && isRule(n.parent.parent, "Method_def_stmtContext")) this.methodNames.add(n.id().getText());
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(root);
  }

  /** Per position, the parameter's name, whether it is typed (v4 parameters never are) and its default. A seam for v5's types. */
  protected paramSpecs(head: Fun_headContext): Array<{ name: string; typed: boolean; init: any | null }> {
    return this.paramNames(head).map((name) => ({ name, typed: false, init: null }));
  }

  /**
   * v5, v6: TradingView merges user functions whose bodies are identical apart from parameter names (same parameter
   * types and defaults too): every later one behaves as the FIRST, with the first one's parameter names (vprobe-bnp-2026-12:
   * `fo(open) => open`, then `fl(low) => low` and `fn(n) => n`, all read `open` for a const argument). v4 and earlier do
   * not merge. Methods and exported functions are left alone. Returns the parameter specs of the first definition, or null
   * when this definition is not merged into an earlier one.
   */
  protected mergedSpecs(def: any): Array<{ name: string; typed: boolean; init: any | null }> | null {
    if (this.version < 5 || !def || !def.fun_head) return null;
    const keyOf = (d: any): string | null => {
      if (this.methodNames.has(d.id().getText())) return null;
      for (let a = d.parent; a; a = a.parent) if (isRule(a, "Export_stmtContext")) return null;
      const names: string[] = this.paramNames(d.fun_head());
      const out: string[] = [];
      const walk = (n: any): void => {
        const count = n.getChildCount?.() ?? 0;
        if (count === 0) {
          const t = String(n.getText());
          const at = names.indexOf(t);
          out.push(at >= 0 ? `$${at}` : t);
          return;
        }
        for (let i = 0; i < count; i++) walk(n.getChild(i));
      };
      walk(d.fun_head());
      out.push("=>");
      for (let i = 0; i < d.getChildCount(); i++) {
        const c = d.getChild(i);
        if (c !== d.id() && c !== d.fun_head()) walk(c);
      }
      return out.join("\u0001");
    };
    if (!this.mergeKeys || !this.firstWithKey) {
      const keys = new Map<any, string | null>();
      const first = new Map<string, any>();
      for (const d of this.functionDefs) {
        const k = keyOf(d);
        keys.set(d, k);
        if (k !== null && !first.has(k)) first.set(k, d);
      }
      this.mergeKeys = keys;
      this.firstWithKey = first;
    }
    const mine = this.mergeKeys.has(def) ? this.mergeKeys.get(def)! : keyOf(def);
    if (mine === null) return null;
    const first = this.firstWithKey.get(mine);
    return first && first !== def ? this.paramSpecs(first.fun_head()) : null;
  }

  protected withUntypedParams<T>(head: Fun_headContext, body: () => T): T {
    const outer = this.untypedParams;
    this.untypedParams = null;
    if (this.version >= 4 && this.truncatesConstIntDivision()) {
      const m = new Map<string, number>();
      this.paramSpecs(head).forEach((p, i) => { if (!p.typed && !m.has(p.name)) m.set(p.name, i); });
      this.untypedParams = m.size ? m : null;
    }
    this.fnParams.push(new Set(this.paramNames(head)));
    const params = new Map<string, { idx: number; typed: boolean; as: string }>();
    const named = this.mergedSpecs((head as any).parent) ?? this.paramSpecs(head);
    this.paramSpecs(head).forEach((p, i) => { if (!params.has(p.name)) params.set(p.name, { idx: i, typed: p.typed, as: named[i]?.name ?? p.name }); });
    const fname: string | undefined = (head as any).parent?.id?.()?.getText();
    this.paramFrames.push({ params, isMethod: !fname || this.methodNames.has(fname) });
    try { return body(); } finally { this.untypedParams = outer; this.fnParams.pop(); this.paramFrames.pop(); }
  }

  /**
   * 1 or 2 (see `constArgSites`) when every argument of this call to a user function is const, else 0.
   * An argument is const when it is a const int expression, another literal, a const name, or an untyped parameter of
   * the function this call sits in (which makes the answer depend on that function's own call).
   */
  protected constCallFlag(name: string, ctx: Fun_callContext): number {
    const defs = this.defsNamed(name);
    if (defs.length !== 1 || this.methodNames.has(name)) return 0;
    const specs = this.paramSpecs(defs[0].fun_head());
    const body = defs[0].fun_body_singleline?.() ?? defs[0].fun_body_multiline?.();
    const used = new Set<string>();
    const scan = (n: any): void => {
      if (!n) return;
      if (isRule(n, "IdContext")) used.add(n.getText().split(".")[0]);
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) scan(n.getChild(i));
    };
    if (this.version >= 5) scan(body);

    const aa = ctx.fun_actual_args();
    const supplied = new Map<number, any>();
    (aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : []).forEach((e: any, i: number) => supplied.set(i, e));
    for (const k of aa?.kw_args()?.kw_arg() ?? []) {
      const at = specs.findIndex((p) => p.name === k.id().getText());
      if (at >= 0) supplied.set(at, k.arith_expr() ?? null);
    }

    let dependent = false;
    const nameFn = (id: any): boolean => {
      const n = id.getText();
      if (this.untypedParams?.has(n)) { dependent = true; return true; }
      return this.isConstIntName(id, new Set());
    };
    for (let i = 0; i < specs.length; i++) {
      if (this.version >= 5 && !used.has(specs[i].name)) continue;
      const e = supplied.get(i) ?? specs[i].init;
      if (!e || !(isConstIntLiteral(e, nameFn) || isPlainLiteral(e))) return 0;
    }
    return dependent ? 2 : 1;
  }

  /** Does a parameter of this name read through to the built-in when its argument is const (see READ_THROUGH_V4)? */
  protected readsThrough(name: string, typed: boolean): boolean {
    return !!readThroughNames(this.version)?.has(name) && !(this.version === 5 && typed);
  }

  /**
   * The const-argument record of one call to a user function with read-through parameters (see `paramConstSites`), or null.
   * An argument is const when it is a literal, a const int expression, a const name (also a `var` never reassigned) or a
   * parameter of the calling function that was itself given a const argument (decided at run time, `deps`).
   */
  protected paramConstRow(name: string, ctx: Fun_callContext): { mask: number; deps: Array<[number, number]> } | null {
    const defs = this.defsNamed(name);
    if (defs.length !== 1 || this.methodNames.has(name)) return null;
    const specs = this.paramSpecs(defs[0].fun_head());
    const named = this.mergedSpecs(defs[0]) ?? specs;
    if (!specs.some((p, i) => this.readsThrough(named[i].name, p.typed))) return null;
    const aa = ctx.fun_actual_args();
    const supplied = new Map<number, any>();
    (aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : []).forEach((e: any, i: number) => supplied.set(i, e));
    for (const k of aa?.kw_args()?.kw_arg() ?? []) {
      const at = specs.findIndex((p) => p.name === k.id().getText());
      if (at >= 0) supplied.set(at, k.arith_expr() ?? null);
    }
    const caller = this.paramFrames[this.paramFrames.length - 1];
    let need = 0;
    const nameFn = (id: any): boolean => {
      const n = id.getText();
      const own = caller?.params.get(n);
      if (own) {
        if (caller.isMethod || (this.version === 5 && own.typed)) return false;
        need |= 1 << own.idx;
        return true;
      }
      return this.isConstIntName(id, new Set()) || this.isConstScalarName(id);
    };
    // The read-through needs EVERY argument of the call const, not just that parameter's: TradingView v6 reads the
    // built-in for `f(int hour) => hour` called as f(7) (vprobe-final1 pt), but `clamp(float value, float low, float high)`
    // called as clamp(seriesValue, 0.35, 2.75) uses its parameters (dataset capture, 2026-12-22).
    let allNeed = 0;
    for (let i = 0; i < specs.length; i++) {
      const e = supplied.get(i) ?? specs[i].init;
      if (!e) continue;
      need = 0;
      if (!(isConstIntLiteral(e, nameFn) || isPlainLiteral(e) || (isRule(unwrapAtom(e), "IdContext") && nameFn(unwrapAtom(e))))) return null;
      allNeed |= need;
    }
    const row = { mask: 0, deps: [] as Array<[number, number]> };
    specs.forEach((p, i) => {
      if (!this.readsThrough(named[i].name, p.typed)) return;
      if (!(supplied.get(i) ?? p.init)) return;
      if (allNeed) row.deps.push([i, allNeed]); else row.mask |= 1 << i;
    });
    return row.mask || row.deps.length ? row : null;
  }

  /** A script-scope name bound once to a number, bool, string or colour literal and never reassigned (the non-int const names). */
  protected isConstScalarName(id: any): boolean {
    const name = id.getText();
    if (this.fnParams.length && this.fnParams[this.fnParams.length - 1].has(name)) return false;
    const decls = this.scopes.constDecls?.get(name) ?? [];
    if (decls.length !== 1 || decls[0].scope !== null || !isPlainLiteral(decls[0].init)) return false;
    return !this.scopes.mutated.has(name) && !(this.scopes.constAssigns?.get(name)?.length);
  }

  /**
   * "v5: Division of two const int values truncates (5/2 = 2). Any input,
   * simple, or series int keeps the remainder (2.5)." — the v6 migration
   * guide, describing v5, and TradingView's own log agrees: `5 / 2` logs 2,
   * while `input.int(5) / 2` and a series 5 / 2 log 2.5
   * (conformance/common/v5_gaps_golden.test.ts).
   *
   * v1-v4 do the same (probes v1..v4-int-div: `1 / 3` is 0, `-7 / 2` is -3,
   * `7 / 2.0` is 3.5, `bar_index / 7` keeps its fraction).
   *
   * Decided per operator, left to right: the chain so far must be a constant
   * int, and so must the divisor. A seam rather than a flag, because v6
   * reverses the rule and V6ToJsVisitor overrides `truncatesConstIntDivision`.
   */
  protected emitMultOp(left: string, op: string, right: string, ctx: Mult_exprContext, index: number): string {
    if (op === "/" && this.truncatesConstIntDivision()) {
      const operands = ctx.unary_expr();
      const constName = (id: any): boolean => this.isConstIntName(id, new Set());
      const chain = operands.slice(0, index + 1);
      if (chain.every((o: any) => isConstIntLiteral(o, constName))) {
        return `Math.trunc(${left} / ${right})`;
      }
      // An untyped parameter (v4/v5) is const when the whole call is: decided at run time from the call site
      // (probes vprobe-plots3-2026-12 intp, intp2).
      if (this.untypedParams) {
        let uses = false;
        const paramName = (id: any): boolean => {
          if (this.untypedParams!.has(id.getText())) { uses = true; return true; }
          return this.isConstIntName(id, new Set());
        };
        if (chain.every((o: any) => isConstIntLiteral(o, paramName)) && uses) {
          return `(ctx.callIsConst() ? Math.trunc(${left} / ${right}) : (${left} / ${right}))`;
        }
      }
    }
    return `(${left} ${op} ${right})`;
  }

  /**
   * Is the name `id` (a read at that position) a const int, for the integer-division rule? TradingView probes
   * vprobe-plots-2026-12 intrule-v1..v6, intrule2-v1..v6 and intconst-{a,b,c}-v5/6 (FINDINGS section 7):
   *
   * - The name's declaration (script scope or local, the innermost visible one) must be a const-int expression,
   *   through aliases and other const names.
   * - v1-v4 ignore the declared type (`float x = 89` still divides as an int); v5 treats a declared `float` as a float.
   * - `var`/`varip` count at v4 and v5, never reassigned.
   * - v1-v4: any `:=` makes the name non-const. v5: a non-`var` name stays const through `:=` (or `+=`, `-=`, `*=`) of a const int
   *   made directly in its own scope; a conditional one (inside an `if`/`for` block) makes it non-const.
   * - A parameter is never const here (the call-site rule for untyped v4/v5 parameters is not implemented).
   */
  protected isConstIntName(id: any, seen: Set<any>): boolean {
    const name = id.getText();
    // A parameter of the function being emitted shadows any script-scope name (its const-ness is the call's).
    if (this.fnParams.length && this.fnParams[this.fnParams.length - 1].has(name)) return false;
    const at = id.start?.tokenIndex ?? -1;
    const contains = (sp: any): boolean => sp !== null && sp !== undefined && at >= sp.start && at <= sp.stop;
    const same = (a: any, b: any): boolean => a === b || (!!a && !!b && a.start === b.start && a.stop === b.stop);
    let inner: any = null;
    for (const sp of this.scopes.scopesOf.get(name) ?? []) {
      if (contains(sp) && (!inner || (sp!.start >= inner.start && sp!.stop <= inner.stop))) inner = sp;
    }
    const decls = this.scopes.constDecls?.get(name) ?? [];
    const decl = decls.find((d) => (inner ? same(d.scope, inner) : d.scope === null));
    if (!decl) return false;
    if (seen.has(decl)) return true;      // `r := r` refers to itself: it is const iff everything else assigned is
    if (decl.mod && this.version < 4) return false;
    if (this.version === 5 && decl.type === "float") return false;
    seen.add(decl);
    try {
      const nameFn = (n: any): boolean => this.isConstIntName(n, seen);
      if (!isConstIntLiteral(decl.init, nameFn)) return false;
      for (const a of this.scopes.constAssigns?.get(name) ?? []) {
        // Which declaration does this assignment write to: the innermost one visible at it.
        let owner: any = null;
        for (const d of decls) {
          if (d.scope !== null && !(a.at >= d.scope.start && a.at <= d.scope.stop)) continue;
          if (!owner || (d.scope !== null && (owner.scope === null || d.scope.start >= owner.scope.start))) owner = d;
        }
        if (owner !== decl) continue;
        // Every compound operator keeps the name const like `:=` (v5, `c = 89; c += 2; c / 2` is 45, `c %= 50; c / 2` is 19,
        // `c /= 2` is 44; vprobe-plots3-2026-12 cmpd, cdiv).
        const keeps = a.plain || ["+=", "-=", "*=", "/=", "%="].includes(a.op);
        if (this.version < 5 || decl.mod || !keeps || !same(a.scope, decl.scope)) return false;
        if (!isConstIntLiteral(a.init, nameFn)) return false;
      }
      return true;
    } finally {
      seen.delete(decl);
    }
  }

  /**
   * A constant `+ - *` expression folded as TradingView's compiler does (see `constFold`): `1.0 - 0.9` emits 0.1.
   * v6 only, the version the TradingView evidence covers; null leaves the expression to the normal path.
   */
  protected foldExactConst(ctx: ParserRuleContext): string | null {
    if (this.version < 6) return null;
    const v = constFold(ctx, this.scopes);
    if (v === null || !Number.isFinite(v)) return null;
    const lit = Object.is(v, -0) ? "-0" : String(v);
    return v < 0 ? `(${lit})` : lit;
  }

  /** v1 through v5 truncate; see emitMultOp. */
  protected truncatesConstIntDivision(): boolean {
    return true;
  }

  visitUnary_expr(ctx: Unary_exprContext): string {
    const inner = this.visit(ctx.sqbr_expr());
    if (ctx.NOT()) return `!ctx.truthy(${inner})`;   // see Context.truthy
    if (ctx.PLUS()) return `+${inner}`;
    if (ctx.MINUS()) return `-${inner}`;
    return inner;
  }

  /**
   * Statements to emit immediately before the script-level statement being
   * visited, or null outside one. Filled by `hoistHistoryBase`.
   */
  protected globalPrelude: string[] | null = null;

  /**
   * v2/v3 (any base) and v4 (call-free base) compute the base of `(expr)[n]`
   * on EVERY bar when it sits in an `if`/`for` body, so TradingView reads true
   * per-bar history there (v5/v6 carry the last value instead). Checked with
   * Pine Logs: dev-docs/tv-parity/_probes/version-scope/ (v2-runtime,
   * v3-runtime, v4-runtime, v6-expr-hist, v3-call-in-if).
   *
   * Returns the name of a series written every bar, emitted before the
   * outermost script-level statement, or null when the hoist is not legal:
   * not in a body, inside a function body, or a base that reads anything
   * declared in a block, a loop counter, or a global not yet declared. Those
   * cases are UNVERIFIED on TradingView and keep the carried series.
   */
  protected hoistHistoryBase(ctx: Sqbr_exprContext, base: string, id: string): string | null {
    if (this.version < 2 || this.version > 4 || !this.globalPrelude) return null;

    let inBody = false;
    let stmt: any = null;
    const loopVars = new Set<string>();
    for (let n: any = (ctx as any).parent; n; n = n.parent) {
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) return null;
      if (isRule(n, "Local_stmts_multilineContext") || isRule(n, "Local_stmt_singlelineContext")) inBody = true;
      if (isRule(n, "For_exprContext")) {
        const v = n.var_def?.()?.id?.()?.getText?.();
        if (v) loopVars.add(v);
      }
      if (isRule(n, "StmtContext")) stmt = n;
    }
    if (!inBody || !stmt) return null;

    const atom: any = ctx.atom();
    let legal = true;
    const walk = (n: any): void => {
      if (!legal || !n) return;
      if (this.version === 4 && (isRule(n, "Fun_callContext") || isRule(n, "Call_suffixContext"))) {
        legal = false; return;
      }
      if (isRule(n, "IdContext") && !(isRule(n.parent, "Kw_argContext") && n.parent.id?.() === n)) {
        const isCallee = isRule(n.parent, "Fun_callContext") && n.parent.id?.() === n;
        const text: string = n.getText();
        const root = text.split(".")[0];
        if (!isCallee) {
          if (loopVars.has(root)) { legal = false; return; }
          const scopes = this.scopes.scopesOf?.get(root);
          if (scopes?.some(sc => sc !== null)) { legal = false; return; }
          const decl = this.scopes.declared.get(root);
          if (decl && decl.line >= stmt.start.line) { legal = false; return; }
        }
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(atom);
    if (!legal) return null;

    const tmp = `${this.PREFIX}hist_${this.anonCounter++}`;
    this.globalPrelude.push(`const ${tmp} = ctx.new_var(${id}, ${base});`);
    return tmp;
  }

  /**
   * `hlc3[1]`, `strategy.equity[1]`: a built-in series keeps its history on
   * every bar, wherever the `[n]` sits. Emitted in place, the read is a getter
   * call that only runs when its `if`/`for`/function body does, so the series
   * had holes (`na`) on the bars the body skipped. Writing it before the
   * script-level statement records it on every bar (probes:
   * dev-docs/tv-parity/_probes/hlc3, sizing).
   *
   * Returns null when the base is not a bare built-in getter, there is no
   * statement to hoist to, or it sits in a `security` argument (evaluated in
   * the other context).
   */
  // ───────────────────────────────────────────────────────────────────────
  // Globals read inside a security() expression
  //
  // `src = input(close)`, `m = close * 2`, `e = ema(close, 3)` are top-level
  // `let`s computed once per CHART bar. A security() expression is a thunk the
  // runtime runs in the REQUESTED timeframe's sub-context, where only the
  // built-ins follow the swap: a global read there was the chart's value, and
  // `src[1]` was the chart's previous bar. TradingView computes the whole
  // expression on the requested timeframe (probes:
  // dev-docs/tv-parity/_probes/security-globals).
  //
  // So a single-assignment global read lexically inside the expression is
  // replaced by its defining expression, which then runs in the sub-context.
  //
  // Not covered: a user function BODY called from the expression that reads a
  // global directly keeps the chart value (the body is emitted once, not per
  // call site). Pass the global as an argument: `f(src)` is inlined.
  // ───────────────────────────────────────────────────────────────────────

  /** name → the expression an identifier of that name is replaced by. */
  protected inlinableGlobals: ReadonlyMap<string, any> = new Map();
  /** per user function (Pine name), its single-assignment locals a security() expression may inline. */
  protected inlinableLocals: ReadonlyMap<string, ReadonlyMap<string, any>> = new Map();
  protected currentInlinableLocals: ReadonlyMap<string, any> | null = null;

  /**
   * a function's locals read inside its security() expression run in the requested
   * context, as globals do. TradingView, v5 capture 5503e543: `getOHLCValues(length) => _o = open[length-1],
   * _h = ta.highest(length) ... request.security(tickerid, 'D', OHLC.new(_o, _h, _l, _c))` plotted the daily
   * open[4]/highest(5)/lowest(5); the engine read the chart's 15m values. Only locals bound once at the
   * function body's top level, never `:=`, not var/varip, with an inlinable expression, and not a parameter.
   */
  protected collectInlinableLocals(root: ParseTree): Map<string, Map<string, any>> {
    const out = new Map<string, Map<string, any>>();
    const stateLocals = new Map<string, Set<string>>();
    const mutatedLocals = new Map<string, Set<string>>();
    const defs: any[] = [];
    const findDefs = (n: any): void => {
      if (!n) return;
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) { defs.push(n); return; }
      for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) findDefs(n.getChild(i));
    };
    findDefs(root);
    const seen = new Set<string>();
    for (const def of defs) {
      const fname = def.id().getText();
      if (seen.has(fname)) { out.delete(fname); stateLocals.delete(fname); mutatedLocals.delete(fname); continue; }
      seen.add(fname);
      let params: string[] = [];
      try { params = this.paramNames(def.fun_head()); } catch { continue; }
      const cands = new Map<string, any>(); const bad = new Set<string>(); const loopVars = new Set<string>();
      const assigned = new Set<string>(); // targets of `:=`
      const walk = (n: any, nested: boolean): void => {
        if (!n) return;
        const kind = n.constructor?.name;   // read once: this walk runs over every function body
        if (kind === "For_exprContext" || kind === "For_in_exprContext") {
          // the counter / element names: `for i = 0 to 3`, `for [i, x] in a` (first identifiers before `=`/`in`)
          for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) {
            const c: any = n.getChild(i);
            if (isRule(c, "IdContext")) loopVars.add(c.getText());
            else if (isRule(c, "Var_defContext") && isRule(c.parent, "For_exprContext")) loopVars.add(c.id().getText());
            else if (isRule(c, "Ids_arrayContext")) for (const id of c.id?.() ?? []) loopVars.add(id.getText());
          }
        }
        if (kind === "Var_defContext") {
          const name = n.id?.()?.getText?.();
          if (name) { if (cands.has(name) || nested || n.decl_mod?.() || isRule(n.parent, "For_exprContext")) bad.add(name); else cands.set(name, n); }
        }
        if (kind === "Var_defsContext") for (const id of n.id?.() ?? []) bad.add(id.getText());
        if (kind === "Var_assignContext") { const name = n.id?.()?.getText?.(); if (name) assigned.add(name); }
        const inner = nested || kind === "If_exprContext" || kind === "For_exprContext" || kind === "For_in_exprContext"
          || kind === "While_exprContext" || kind === "Switch_exprContext";
        for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) walk(n.getChild(i), inner);
      };
      for (let i = 0; i < def.getChildCount(); i++) if (def.getChild(i) !== def.fun_head()) walk(def.getChild(i), false);
      // v2 and v3 read a `:=`-reassigned local in the expression as its DECLARATION: the reassignments are not
      // part of what is requested (TradingView vprobe-secfn-2026-12 b1-out sf_B_v2/v3: `e = close`,
      // `e := nz(e[1]) * k + close * (1 - k)`, `g = e - close`, `security(tickerid, rz, g)` is 0 on every bar).
      // v4 refuses such a read (`mutatedLocals`); v5 and v6 compute the whole body in the requested context.
      const declOnly = this.version === 2 || this.version === 3;
      const m = new Map<string, any>();
      for (const [name, vd] of cands) {
        if (bad.has(name) || params.includes(name) || (assigned.has(name) && !declOnly)) continue;
        const expr = vd.arith_expr?.();
        if (!expr || this.referencesIdentifier(expr, name) || !this.isInlinableExpression(expr)) continue;
        m.set(name, expr);
      }
      if (m.size) out.set(fname, m);
      // Every other local (not a parameter, not a loop counter) is state of the function's own run: see `stateLocals`.
      const state = new Set<string>();
      for (const name of [...cands.keys(), ...bad, ...assigned]) if (!m.has(name) && !params.includes(name) && !loopVars.has(name)) state.add(name);
      if (state.size) stateLocals.set(fname, state);
      const mut = new Set([...assigned].filter(n => !params.includes(n)));
      if (mut.size) mutatedLocals.set(fname, mut);
    }
    this.stateLocals = stateLocals;
    this.mutatedLocals = mutatedLocals;
    return out;
  }

  /**
   * Whether `node` reads a script-scope `:=` variable THROUGH the inlinable globals it is computed from
   * (`g = e - close` with `e :=`). v2 to v4 refuse that in a security argument as they refuse `e` itself
   * (TradingView vprobe-secfn-2026-12 b2-out sf_F_glob_v2/v3/v4).
   */
  protected readsMutableGlobalViaGlobals(node: any, seen = new Set<string>(), via = false): boolean {
    if (!node) return false;
    if (isRule(node, "IdContext")) {
      const parent: any = node.parent;
      if (isRule(parent, "Fun_callContext") && parent.id?.() === node) return false;
      if (this.isKeywordArgumentName(node)) return false;
      const name = this.rootName(node.getText());
      if (this.shadowedAt(name, node)) return false;
      if (via && this.scopes.mutated.has(name)) return true;
      const def = this.inlinableGlobals.get(name);
      if (def && !seen.has(name)) { seen.add(name); return this.readsMutableGlobalViaGlobals(def, seen, true); }
      return false;
    }
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.readsMutableGlobalViaGlobals(node.getChild(i), seen, via)) return true;
    return false;
  }

  /** Per user function (Pine name), its locals reassigned with `:=`. */
  protected mutatedLocals: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  protected currentMutatedLocals: ReadonlySet<string> | null = null;

  /**
   * Whether `node` reads one of the current function's `:=`-reassigned locals, directly or (`viaLocals`) through
   * the single-assignment locals it is computed from.
   */
  protected readsMutatedLocal(node: any, viaLocals: boolean, seen = new Set<string>()): boolean {
    const mut = this.currentMutatedLocals;
    if (!node || !mut) return false;
    if (isRule(node, "IdContext")) {
      const parent: any = node.parent;
      if (isRule(parent, "Fun_callContext") && parent.id?.() === node) return false;
      if (this.isKeywordArgumentName(node)) return false;
      const name = this.rootName(node.getText());
      if (mut.has(name)) return true;
      const def = viaLocals ? this.currentInlinableLocals?.get(name) : undefined;
      if (def && !seen.has(name)) { seen.add(name); return this.readsMutatedLocal(def, viaLocals, seen); }
      return false;
    }
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.readsMutatedLocal(node.getChild(i), viaLocals, seen)) return true;
    return false;
  }

  /**
   * Per user function (Pine name), its locals that a security() expression cannot inline: bound with `:=`
   * (v5/v6; v2/v3 inline the declaration, v4 refuses), `var`, a tuple, inside a block, self-referencing, or by a
   * call that cannot be re-run in place (another request). TradingView computes the function body in the
   * requested context, so such a local read in the expression is the REQUESTED context's value, one copy per
   * call site (vprobe-secfn-2026-12 sf_A/sf_B/sf_D_direct v5/v6: `e := nz(e[1]) * k + close * (1 - k)` read in
   * `request.security(syminfo.tickerid, "D", e - close)` is the daily state; the engine read the chart's hourly
   * `e` inside the daily thunk). Such an expression runs the script in the requested context (`needsContextRun`),
   * like one reading a global's state.
   */
  protected stateLocals: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  protected currentStateLocals: ReadonlySet<string> | null = null;

  /** Whether `node` reads one of the current function's `stateLocals`, directly or through an inlinable local. */
  protected readsStateLocal(node: any, seen = new Set<string>()): boolean {
    const state = this.currentStateLocals;
    if (!node || !state) return false;
    if (isRule(node, "IdContext")) {
      const parent: any = node.parent;
      if (isRule(parent, "Fun_callContext") && parent.id?.() === node) return false;
      if (this.isKeywordArgumentName(node)) return false;
      const name = this.rootName(node.getText());
      if (state.has(name)) return true;
      const def = this.currentInlinableLocals?.get(name);
      if (def && !seen.has(name)) { seen.add(name); return this.readsStateLocal(def, seen); }
      return false;
    }
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.readsStateLocal(node.getChild(i), seen)) return true;
    return false;
  }
  /** >0 while the expression argument of a security() call is being emitted. */
  protected securityExprDepth = 0;
  /** >0 while the expression of a security() call that runs the script in the requested context is emitted. */
  protected contextThunkDepth = 0;
  /** >0 while an inlined global's expression is being emitted. */
  protected inlineDepth = 0;
  /** Inlinable globals declared by an input call that reads a series (`input(close)`), by declaration. */
  protected inputGlobals: ReadonlyMap<string, any> = new Map();
  /** Globals being expanded right now (cycle guard). */
  private expandingGlobals = new Set<string>();
  /**
   * `~L<line>:C<col>` of every identifier being expanded, outermost first.
   * Appended to every call id and history key emitted for the expansion
   * (getLocId), so two reads of one global in a thunk are two sites with their
   * own state rather than one site advanced twice per bar. Sits after the
   * `@L:C` that `Context.call` and `locateError` read, before a library tag.
   */
  protected expansionSuffix = "";

  protected visitSecurityExpression(e: ParseTree): string {
    this.securityExprDepth++;
    // A history base inside the requested expression runs in the requested context, inside the thunk: it must
    // not be collected by an enclosing lazy ternary or v6 and/or and written ahead of it on the chart's bars.
    const outerBases = this.lazyHistoryBases;
    this.lazyHistoryBases = null;
    try { return this.visit(e); } finally { this.securityExprDepth--; this.lazyHistoryBases = outerBases; }
  }

  /** The replacement for a read of an inlinable global, or null to emit it as is. */
  protected inlineGlobal(ctx: IdContext): string | null {
    if (this.securityExprDepth === 0) return null;
    const name = ctx.getText();
    const localDef = this.currentInlinableLocals?.get(name);
    const def = localDef ?? this.inlinableGlobals.get(name);
    if (!def || this.expandingGlobals.has(name)) return null;
    // `src(...)` calls a function; a keyword argument's name is not a read.
    const parent: any = (ctx as any).parent;
    if (isRule(parent, "Fun_callContext") && parent.id?.() === ctx) return null;
    if (this.isKeywordArgumentName(ctx)) return null;
    // A parameter or local of an enclosing scope with this name wins.
    const at = ctx.start?.tokenIndex ?? -1;
    if (!localDef && this.scopes.scopesOf.get(name)?.some(sp => sp !== null && at >= sp.start && at <= sp.stop)) return null;
    if (localDef && !(at > (localDef.stop?.tokenIndex ?? Infinity))) return null;
    // In a thunk the script runs for in the requested context (`ctx.inContext`), a global built from that
    // context's state is read as the run left it at its own statement, not recomputed at the call: the state
    // may have changed in between (`det = ... and bar_index - last >= 3` then `if det` / `last := bar_index`
    // before `request.security(..., det ? 1 : 0)`: recomputing read the updated `last`, always false).
    // TradingView probe r4e4-2026-12 varctx: the requested `det` equals the chart's own `det` on the chart's TF.
    if (!localDef && this.contextThunkDepth > 0 && this.readsContextState(def, this.contextStateGlobals, this.contextStateFunctions)) return null;

    const outerSuffix = this.expansionSuffix;
    this.expansionSuffix += `~L${ctx.start?.line || 0}:C${ctx.start?.column || 0}`;
    this.expandingGlobals.add(name);
    this.inlineDepth++;
    try {
      const js = this.visit(def);
      // A bare identifier stays one: `src[1]` then reads `close`'s own history.
      // Anything else becomes a series of its own, as the global was, so that
      // `m[1]` and `f(m)` (whose `x[1]` needs a series argument) have history.
      const inlined = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(js)
        ? js : `ctx.new_var("opsv2_inl_${this.anonCounter++}", ${js})`;
      if (localDef || !this.inputGlobals.has(name)) return inlined;
      // An input the host overrode keeps its value: read the global itself
      // (`name` is in `expandingGlobals` here, so this visit does not inline).
      return `(ctx.inputOverridden("${name}") ? ${this.visit(ctx)} : ${inlined})`;
    } finally {
      this.inlineDepth--;
      this.expandingGlobals.delete(name);
      this.expansionSuffix = outerSuffix;
    }
  }

  /**
   * Top-level `name = expr` bindings a security() expression may replace by
   * `expr`: not var/varip, not a tuple, bound once at script scope, never `:=`, not reading itself, and `expr`
   * free of if/for/while/switch and of calls that register something or have
   * effects (inputs, requests, plots, drawings, strategy orders).
   *
   * An input whose default reads a series (`input(close)`,
   * `input.source(hl2, "s")`) is replaced by that default while the host has
   * not overridden it: re-running the call in the sub-context would register a
   * second, phantom input. An overridden one is read as the global (see
   * `inlineGlobal`, `Context.markInput`). An input with a constant default
   * (`input(-2.0)`, `input(2 * 3)`) holds the same value on every timeframe,
   * override included, and is left alone.
   *
   * Every version (dev-docs/tv-parity/_probes/security-globals, runs v1-v6: at v1,
   * `m[1]` with `m = close * 2` is 2 * the 240 bar's close[1], as at v2).
   *
   * Nothing that creates or returns a reference (`array.*`, `map.*`, `matrix.*`,
   * `.new`, `.copy`, generic calls) is inlined: the sub-context would build its
   * own copy each bar and miss what the script does to the global.
   */
  protected collectInlinableGlobals(root: ParseTree): Map<string, any> {
    const candidates = new Map<string, any>();
    const repeated = new Set<string>();
    const walk = (n: any, nested: boolean): void => {
      if (!n) return;
      if (isRule(n, "Var_defContext") && !nested && !n.decl_mod?.()
          && !isRule(n.parent, "For_exprContext") && !isRule(n.parent, "Export_stmtContext")) {
        const name = n.id().getText();
        if (candidates.has(name)) repeated.add(name);
        else candidates.set(name, n);
      }
      const inner = nested
        || isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")
        || isRule(n, "Local_stmts_multilineContext") || isRule(n, "Local_stmt_singlelineContext");
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i), inner);
    };
    walk(root, false);

    const out = new Map<string, any>();
    const inputs = new Map<string, any>();
    for (const [name, def] of candidates) {
      // `mutated` is script scope only: a `:=` on a same-named local or
      // parameter in a function does not count.
      if (repeated.has(name) || this.scopes.mutated.has(name)) continue;
      // Exactly one script-scope binding. Same-named parameters and locals are
      // fine here; `inlineGlobal` checks whether one is in scope at the use.
      const bindings = this.scopes.scopesOf.get(name);
      if (!bindings || bindings.filter(b => b === null).length !== 1) continue;
      let expr: any = def.arith_expr();
      const input = this.inputDefault(expr);
      if (input === "constant") continue;
      if (input) expr = input;
      if (this.referencesIdentifier(expr, name) || !this.isInlinableExpression(expr)) continue;
      out.set(name, expr);
      if (input) inputs.set(name, def);
    }
    this.inputGlobals = inputs;
    return out;
  }

  /**
   * For `input(X, ...)` / `input.source(X, ...)`: the node of X, or "constant"
   * when X reads no series (no identifier or call). Null when `expr` is not
   * such a call.
   */
  private inputDefault(expr: any): any {
    let n = expr;
    while (n && !isRule(n, "Fun_callContext") && n.getChildCount?.() === 1) n = n.getChild(0);
    if (!isRule(n, "Fun_callContext") || n.call_suffix?.()?.length) return null;
    const callee = n.id().getText();
    if (callee !== "input" && callee !== "input.source") return null;
    const aa = n.fun_actual_args?.();
    const pos = aa?.pos_args();
    let arg: any = pos ? this.positionalArgs(pos)[0] : undefined;
    if (!arg) {
      const kw = aa?.kw_args()?.kw_arg().find((a: any) => a.id().getText() === "defval");
      arg = kw ? (kw.arith_expr() ?? kw.arith_exprs()) : undefined;
    }
    if (!arg) return "constant"; // nothing to inline: leave the input alone
    return this.readsSeries(arg) ? arg : "constant";
  }

  /** Whether `node` contains an identifier or a call, i.e. is not a compile-time constant. */
  private readsSeries(node: any): boolean {
    if (!node) return false;
    if (isRule(node, "IdContext") || isRule(node, "Fun_callContext")) return true;
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.readsSeries(node.getChild(i))) return true;
    return false;
  }


  private isInlinableExpression(node: any): boolean {
    if (!node) return true;
    const kind = node.constructor?.name;
    // An `if` / `switch` EXPRESSION is a value like any other (emitted as an IIFE); its arms are checked below
    // like the rest. Loops, and `var`/`varip` declarations inside an arm (state of their own), are not inlined.
    if (kind === "For_exprContext" || kind === "For_in_exprContext" || kind === "While_exprContext") return false;
    if ((kind === "Var_defContext" || kind === "Var_defsContext") && node.decl_mod?.()) return false;
    if (kind === "Var_assignContext") return false;
    if (kind === "Fun_callContext") {
      const callee: string = node.id().getText();
      if (/^(input|security|request\.|strategy\.|plot|alert|bgcolor|barcolor|fill$|hline$|label\.|line\.|box\.|table\.|linefill\.|polyline\.|log\.|runtime\.)/.test(callee)
          || /^(array|map|matrix)\.|\.(new|copy)\b/.test(callee)) return false;
      if (node.type_args?.()) return false;
    }
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (!this.isInlinableExpression(node.getChild(i))) return false;
    return true;
  }

  /**
   * User functions called (directly or through another user function) from
   * inside a `security` call's arguments. Filled by visitPine_script.
   */
  protected securityFunctions: ReadonlySet<string> = new Set();

  /**
   * Parameters a user function reads ONLY inside a `security()` expression, by function name.
   *
   *     f(_sym, _res, _src, _off) => security(_sym, _res, _src[_off], lookahead = barmerge.lookahead_on)
   *     maHTF = f(syminfo.tickerid, "W", hma(close, 20), 1)
   *
   * TradingView computes the ARGUMENT `hma(close, 20)` on the requested timeframe (capture
   * "Strategy Template", BINANCE:BTCUSDT 1h: the plotted value is the weekly hma(high, 20)[1] to
   * the last digit). Passed as a value it was the chart's hma, read inside the sub-context. Such a
   * parameter is handed over as a thunk (`emitLazyArgs`) and evaluated where the expression runs
   * (`Context.lazySeries`). A parameter also read outside the expression keeps the plain value:
   * evaluating the argument in both places would run its calls twice per bar.
   */
  protected lazySecurityParams: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  protected lazyParamOrder = new Map<string, string[]>();
  /** The lazy parameters of the function definition being emitted (null outside one). */
  protected currentLazyParams: ReadonlySet<string> | null = null;

  protected collectLazySecurityParams(root: ParseTree): Map<string, Set<string>> {
    const isSecurity = (n: any) =>
      isRule(n, "Fun_callContext") && /(^|\.)security$|^request\.security/.test(n.id?.()?.getText?.() ?? "");
    const defs = new Map<string, any[]>();
    const findDefs = (n: any): void => {
      if (!n) return;
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) {
        const k = n.id().getText(); defs.set(k, [...(defs.get(k) ?? []), n]); return;
      }
      for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) findDefs(n.getChild(i));
    };
    findDefs(root);
    const out = new Map<string, Set<string>>();
    for (const [name, list] of defs) {
      if (list.length !== 1) continue; // overloads: not worth the ambiguity
      const def = list[0];
      let params: string[];
      try { params = this.paramNames(def.fun_head()); } catch { continue; }
      if (!params.length) continue;
      const inside = new Map<string, number>(), outside = new Map<string, number>();
      const exprNodes = new Set<any>(); // the expression arguments of the security calls in the body
      const locals = this.inlinableLocals.get(name);
      const walkedLocals = new Set<string>();
      const walk = (n: any, inExpr: boolean): void => {
        if (!n || n === def.fun_head()) return;
        if (exprNodes.has(n)) inExpr = true;
        if (isRule(n, "IdContext")) {
          const t = n.getText(), parent: any = n.parent;
          const callee = isRule(parent, "Fun_callContext") && parent.id?.() === n;
          const kwName = isRule(parent, "Kw_argContext") && parent.id?.() === n;
          // A local the expression inlines is computed in the requested context, so the parameters it reads are too
          // (TradingView, vprobe-secfn-2026-12 in2: `c = f_conf(_tf)` read in the expression re-derives `_tf`).
          const local = inExpr && !callee && !kwName && !params.includes(t) ? locals?.get(t) : undefined;
          if (local && !walkedLocals.has(t) && (n.start?.tokenIndex ?? -1) > (local.stop?.tokenIndex ?? Infinity)) { walkedLocals.add(t); walk(local, true); }
          if (!callee && !kwName && params.includes(t)) { const m = inExpr ? inside : outside; m.set(t, (m.get(t) ?? 0) + 1); }
        }
        if (isSecurity(n) && !inExpr) {
          const aa = n.fun_actual_args?.();
          const pos = aa?.pos_args?.();
          if (pos) { const e = this.positionalArgs(pos)[2]; if (e) exprNodes.add(e); }
          for (const a of aa?.kw_args?.()?.kw_arg?.() ?? []) if (a.id().getText() === "expression") exprNodes.add(a.arith_expr?.() ?? a.arith_exprs?.());
        }
        for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) walk(n.getChild(i), inExpr);
      };
      for (let i = 0; i < def.getChildCount(); i++) walk(def.getChild(i), false);
      // also a parameter read outside the expression. TradingView evaluates the
      // argument in the requested context even then (v3 capture 09c5e88f: `reso(exp, use, res) => use ?
      // security(tickerid, res, exp) : exp` plotted the 5h DEMA, the engine the chart's). Outside reads
      // run the caller's thunk in the chart context (visitAtom).
      const lazy = new Set(params.filter(p => (inside.get(p) ?? 0) > 0));
      if (lazy.size) { out.set(name, lazy); this.lazyParamOrder.set(name, params); }
    }
    return out;
  }

  /**
   * The arguments of a call to a function with lazy security parameters (see
   * `collectLazySecurityParams`): those positions are emitted as thunks, compiled as a security
   * expression (they run in the requested context); the rest exactly as `visitFun_actual_args`.
   */
  protected emitLazyArgs(ctx: Fun_callContext, lazy: ReadonlySet<string>, params: string[]): string {
    const aa = ctx.fun_actual_args();
    if (!aa) return "";
    const parts: string[] = [];
    const pos = aa.pos_args();
    if (pos) this.positionalArgs(pos).forEach((e: any, i: number) => {
      parts.push(lazy.has(params[i]) ? `() => (${this.visitSecurityExpression(e)})` : this.visit(e));
    });
    const kw = aa.kw_args();
    if (kw) {
      const entries = this.firstKwArgs(kw.kw_arg()).map((a: any) => {
        if (!lazy.has(a.id().getText()) || !a.arith_expr()) return this.visit(a);
        return `${this.visit(a.id())}: () => (${this.visitSecurityExpression(a.arith_expr())})`;
      });
      parts.push(`{ ${entries.join(", ")} }`);
    }
    return parts.join(", ");
  }

  protected collectSecurityFunctions(root: ParseTree): Set<string> {
    const isSecurity = (n: any) =>
      isRule(n, "Fun_callContext") && /(^|\.)security$|^request\.security/.test(n.id?.()?.getText?.() ?? "");
    const defs = new Map<string, any>();
    const found = new Set<string>();
    const walk = (n: any, inSecurity: boolean): void => {
      if (!n) return;
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) {
        defs.set(n.id().getText(), n);
      }
      const here = inSecurity || isSecurity(n);
      if (here && isRule(n, "Fun_callContext") && this.userFunctions.has(n.id().getText())) found.add(n.id().getText());
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i), here);
    };
    walk(root, false);
    // a function the security expression reaches only through another function
    for (let grew = true; grew;) {
      grew = false;
      for (const name of [...found]) {
        for (const other of defs.keys()) {
          if (!found.has(other) && this.callsFunction(defs.get(name), other)) { found.add(other); grew = true; }
        }
      }
    }
    return found;
  }

  // ───────────────────────────────────────────────────────────────────────
  // Requested expressions that read the script's own STATE
  //
  // `var firstLow = low`, `trend := 1` under an `if`: a global whose value is
  // the result of the script's history, not of one expression. TradingView runs
  // that history in the REQUESTED context: `request.security("ETH", "", firstLow)`
  // on a BTC chart is ETH's first low, with ETH's own `var` state and `:=` updates
  // (probe dev-docs/tv-parity/_probes/triage/r4, p_n53). Inlining (above) cannot
  // express it: the state is built by statements all over the script.
  //
  // So such a call's thunk is marked `ctx.inContext(...)`, and the runtime runs
  // the whole script in the requested context for each requested bar, taking the
  // expression's value where that run reaches the call (Context.evalSecurityBar).
  // A call that reads no such state keeps the plain thunk: nothing changes, and
  // nothing costs more, for it.
  // ───────────────────────────────────────────────────────────────────────

  /** Script-scope variables whose value is built from the script's own history in a context. */
  protected contextStateGlobals: ReadonlySet<string> = new Set();
  /** User functions whose body reads one of `contextStateGlobals` (directly or through another). */
  protected contextStateFunctions: ReadonlySet<string> = new Set();

  /** The script-scope name an identifier reads: `s` for `s.c`. */
  protected rootName(text: string): string {
    const dot = text.indexOf(".");
    return dot < 0 ? text : text.slice(0, dot);
  }

  /** Whether an identifier is a parameter or local of an enclosing function/block rather than the global. */
  protected shadowedAt(name: string, idNode: any): boolean {
    const at = idNode.start?.tokenIndex ?? -1;
    return this.scopes.scopesOf.get(name)?.some(sp => sp !== null && at >= sp.start && at <= sp.stop) === true;
  }

  /** The user function a call names, if any (`f(...)`, or a method `x.f(...)`). */
  protected userCallee(call: any): string | null {
    const text: string = call.id?.()?.getText?.() ?? "";
    if (this.userFunctions.has(text)) return text;
    const last = text.slice(text.lastIndexOf(".") + 1);
    return last !== text && this.userFunctions.has(last) ? last : null;
  }

  /**
   * Whether `node` reads context state: a global in `state` (not shadowed), a
   * call to a function in `fns`, or an inlinable global whose definition does.
   */
  private readsContextState(node: any, state: ReadonlySet<string>, fns: ReadonlySet<string>, seen = new Set<string>()): boolean {
    if (!node) return false;
    if (isRule(node, "Fun_callContext")) {
      const callee = this.userCallee(node);
      if (callee && fns.has(callee)) return true;
    }
    if (isRule(node, "IdContext")) {
      const parent: any = node.parent;
      const isCallee = isRule(parent, "Fun_callContext") && parent.id?.() === node;
      if (!isCallee && !this.isKeywordArgumentName(node)) {
        const name = this.rootName(node.getText());
        if (!this.shadowedAt(name, node)) {
          if (state.has(name)) return true;
          const def = this.inlinableGlobals.get(name);
          if (def && !seen.has(name)) {
            seen.add(name);
            if (this.readsContextState(def, state, fns, seen)) return true;
          }
        }
      }
      return false;
    }
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.readsContextState(node.getChild(i), state, fns, seen)) return true;
    return false;
  }

  /** Script-scope names built from inputs and literals alone: the same in every context. */
  private contextConstants: Set<string> = new Set();

  /** Namespaces whose members are constants: the same in every context. */
  private static readonly CONSTANT_NAMESPACES = new Set([
    "color", "math", "format", "size", "location", "shape", "plot", "display", "extend", "position", "text",
    "barmerge", "xloc", "yloc", "line", "label", "scale", "order", "currency", "dayofweek", "alert", "font",
  ]);

  /**
   * Whether an inlinable global's definition can give a different value in a requested context than on the chart:
   * it reads a series, a script variable's state, or anything but literals, inputs and constants.
   */
  /** v1-v4 built-ins whose value is a function of their arguments alone: v5's `str.*` / `math.*` without the namespace. */
  private static readonly PURE_V4_CALLS = new Set([
    "tostring", "tonumber", "abs", "avg", "ceil", "floor", "round", "max", "min", "pow", "sqrt", "log", "log10", "exp",
    "sign", "sin", "cos", "tan", "asin", "acos", "atan", "todegrees", "toradians", "iff", "nz", "na",
  ]);

  protected differsByContext(node: any, seen: Set<string>): boolean {
    if (!node) return false;
    if (isRule(node, "IdContext")) {
      const parent: any = node.parent;
      const isCallee = isRule(parent, "Fun_callContext") && parent.id?.() === node;
      const text: string = node.getText();
      if (isCallee) {
        const ns = text.slice(0, Math.max(text.indexOf("."), 0));
        if (text === "input" || ns === "input" || ns === "str" || ns === "math" || ns === "color" || ns === "array" || ns === "map" || ns === "matrix") return false;
        // Before v5 the same functions had no namespace (`tostring`, `abs`, ...), and no user function can take a built-in's name there.
        if (this.version < 5 && !this.userFunctions.has(text) && V1ToJsVisitor.PURE_V4_CALLS.has(text)) return false;
        return true;
      }
      if (this.isKeywordArgumentName(node)) return false;
      if (text === "na" || text === "true" || text === "false") return false;
      const name = this.rootName(text);
      if (!this.shadowedAt(name, node)) {
        if (this.contextConstants.has(name)) return false;
        const def = this.inlinableGlobals.get(name);
        if (def) return seen.has(name) ? false : this.differsByContext(def, new Set([...seen, name]));
      }
      const dot = text.indexOf(".");
      return !(dot > 0 && V1ToJsVisitor.CONSTANT_NAMESPACES.has(text.slice(0, dot)));
    }
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.differsByContext(node.getChild(i), seen)) return true;
    return false;
  }

  protected collectContextState(root: ParseTree): void {
    const defs = new Map<string, any[]>();
    const fnDefs = new Map<string, any>();
    const walk = (n: any, nested: boolean): void => {
      if (!n) return;
      if ((isRule(n, "Var_defContext") || isRule(n, "Var_defsContext")) && !nested
          && !isRule(n.parent, "For_exprContext") && !isRule(n.parent, "Export_stmtContext")) {
        const ids: any[] = isRule(n, "Var_defContext") ? [n.id()] : (n.ids_array?.()?.id?.() ?? []);
        for (const id of ids) {
          const name = id?.getText?.();
          if (!name) continue;
          if (!defs.has(name)) defs.set(name, []);
          defs.get(name)!.push(n);
        }
      }
      if (isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")) {
        const name = n.id?.()?.getText?.();
        if (name) fnDefs.set(name, n);
      }
      const inner = nested
        || isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext")
        || isRule(n, "Local_stmts_multilineContext") || isRule(n, "Local_stmt_singlelineContext");
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i), inner);
    };
    walk(root, false);

    const state = new Set<string>();
    const fns = new Set<string>();
    for (const [name, list] of defs) {
      // Reassigned with `:=` (or `+=`): its value depends on which branches ran, in that context.
      if (this.scopes.mutated.has(name)) { state.add(name); continue; }
      // `var x = low`: the first bar's value, held. `var x = 0` never reassigned is a constant.
      if (list.some(d => d.decl_mod?.() && this.readsSeries(d.arith_expr?.()))) state.add(name);
      // `x = request.security(...)`: read inside another request, x is that request made FROM the requested
      // context (a nested request), not the chart's value.
      else if (list.some(d => this.containsRequestCall(d.arith_expr?.()))) state.add(name);
      // `[m, s, h] = ta.macd(close, 12, 26, 9)`: a tuple is never inlined, so a request reading `m` must run the
      // script in the requested context to get that context's `m` (TradingView: `request.security(t, "D", m)` is
      // the daily MACD; the engine read the chart's hourly `m`. Probes _probes/r4e3-2026-12/p5, v3-v6 built-in
      // tuples, v1-v6 a user function's tuple).
      else if (list.some(d => isRule(d, "Var_defsContext") && this.differsByContext(d.arith_expr?.(), new Set([name])))) state.add(name);
      // `a = array.from(x, y)`, `m = array.min(a)`: a reference-making call is never inlined either, so the same
      // holds (TradingView: `request.security(t, "180", m)` is the minimum of the 3-hour values; probes
      // _probes/r4e3-2026-12/p6, v4-v6).
      else if (!this.inlinableGlobals.has(name) && list.length === 1 && isRule(list[0], "Var_defContext")
          && !list[0].decl_mod?.() && /\b(array|matrix|map)\.[a-z_]+\s*\(/.test(list[0].arith_expr?.()?.getText?.() ?? "")
          && this.differsByContext(list[0].arith_expr?.(), new Set([name]))) state.add(name);
    }
    // Everything computed from that state: a function reading it, a global defined from it
    // that is not inlined (a tuple, a call that cannot be re-run in place).
    // A user function whose body reads a script-level global that a security() expression inlines runs in the
    // requested context too (TradingView, vprobe-open-2026-12 e5_fn_v1..v6: `f() => g > 0 ? 1 : -1` inside
    // security() equals the inlined `g > 0 ? 1 : -1`).
    // Only a global whose value differs between contexts counts: one computed from inputs and literals alone
    // reads the same in the requested context, and running the whole script there would also re-run its own
    // security() calls with the requested context's `timeframe.in_seconds()` and the like.
    const fnState = new Set<string>(state);
    // Globals built from inputs and literals alone (`len = input.int(9)`, `n = mode == "a" ? 1 : 2`) are the same everywhere.
    this.contextConstants = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const [name, list] of defs) {
        if (this.contextConstants.has(name) || state.has(name) || this.scopes.mutated.has(name) || list.length !== 1) continue;
        const d = list[0];
        if (d.decl_mod?.() || !isRule(d, "Var_defContext") || this.differsByContext(d.arith_expr?.(), new Set([name]))) continue;
        this.contextConstants.add(name); grew = true;
      }
    }
    for (const [name, def] of this.inlinableGlobals) if (this.differsByContext(def, new Set([name]))) fnState.add(name);
    for (let grew = true; grew;) {
      grew = false;
      for (const [name, def] of fnDefs) {
        if (!fns.has(name) && this.readsContextState(def, fnState, fns)) { fns.add(name); grew = true; }
      }
      for (const [name, list] of defs) {
        if (state.has(name) || this.inlinableGlobals.has(name)) continue;
        if (list.some(d => this.readsContextState(d.arith_expr?.(), state, fns))) { state.add(name); grew = true; }
      }
    }
    this.contextStateGlobals = state;
    this.contextStateFunctions = fns;

    // Functions that read a script-scope `:=` variable (through other functions too), for the v2-v4
    // refusal of such a call inside security().
    const mutable = new Set<string>(this.scopes.mutated);
    const readers = new Set<string>();
    for (let grew = true; grew;) {
      grew = false;
      for (const [name, def] of fnDefs) {
        if (!readers.has(name) && this.readsContextState(def, mutable, readers)) { readers.add(name); grew = true; }
      }
    }
    this.mutableReadingFunctions = readers;
  }

  /** Whether `node` contains a `request.security` / `security` / `request.security_lower_tf` call. */
  private containsRequestCall(node: any): boolean {
    if (!node) return false;
    if (isRule(node, "Fun_callContext") && /(^|\.)security$|^request\.security(_lower_tf)?$/.test(node.id?.()?.getText?.() ?? "")) return true;
    const count = node.getChildCount?.() ?? 0;
    for (let i = 0; i < count; i++) if (this.containsRequestCall(node.getChild(i))) return true;
    return false;
  }

  /** User functions whose body reads a script-scope variable reassigned with `:=`. */
  protected mutableReadingFunctions: ReadonlySet<string> = new Set();

  /** Whether a requested expression must be evaluated by running the script in the requested context. */
  protected needsContextRun(expr: ParseTree): boolean {
    if (this.readsStateLocal(expr)) return true;
    if (this.contextStateGlobals.size === 0 && this.contextStateFunctions.size === 0) return false;
    return this.readsContextState(expr, this.contextStateGlobals, this.contextStateFunctions);
  }

  protected hoistBuiltinHistory(ctx: Sqbr_exprContext, base: string): { tmp: string; key: string } | null {
    if (!this.globalPrelude) return null;
    if (!/^ctx\.call\("[A-Za-z_][A-Za-z0-9_.]*@L\d+:C\d+", (?:ctx\.builtin\("[A-Za-z0-9_.]+"\)|[A-Za-z0-9_$.]+)\)$/.test(base)) return null;
    for (let n: any = (ctx as any).parent; n; n = n.parent) {
      if (isRule(n, "Fun_callContext") && /(^|\.)security$|^request\.security/.test(n.id?.()?.getText?.() ?? "")) return null;
      // A function the script calls from a `security` expression runs in that
      // context: a chart-context series written before the statement would be
      // the chart's history, not the other timeframe's.
      if ((isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext"))
          && this.securityFunctions.has(n.id().getText())) return null;
    }
    // Its own id prefix: `Context.isOuterUserSeries` must not treat this as a
    // user variable read from inside a function. The built-in's name follows a `$`:
    // inside a function some built-ins keep per-call-site history and some do not
    // (`Context.isCallSiteBuiltin`).
    const name = /^ctx\.call\("([A-Za-z_][A-Za-z0-9_.]*)@/.exec(base)![1];
    const key = `"opsv2_builtin_hist_${this.anonCounter++}$${name}"`;
    const tmp = `${this.PREFIX}hist_${this.anonCounter++}`;
    this.globalPrelude.push(`const ${tmp} = ctx.new_var(${key}, ${base});`);
    return { tmp, key };
  }

  /**
   * Collects the `(expr)[n]` bases met inside a v6 `and`/`or` operand that may be skipped, so the
   * chain writes them before it short-circuits (null outside such an operand). See the v6 visitor.
   */
  protected lazyHistoryBases: string[] | null = null;

  // --- Series Access with ID Tagging ---
  /** Records `base[n]` in a function body when `base` is a script-scope variable, see `outerReads`. */
  private noteOuterRead(ctx: Sqbr_exprContext, base: string): void {
    if (!this.outerReads || this.fnDepth === 0) return;
    const idNode = ctx.atom().id?.();
    const name = idNode?.getText();
    // A built-in bar series read in a function body keeps per-call-site history where `Context.isCallSiteBuiltin`
    // says so, recorded on every call like a script variable's, even when the read sits in a branch the call skips.
    if (name && !this.scopes.declared.has(name) && /^(?:bar_index|n|open|high|low|close|volume|time)$/.test(name)) {
      this.noteOuterOffset(base, ctx);
      return;
    }
    if (!name || !this.scopes.declared.has(name)) return;
    // A local or parameter of an enclosing function shadows it HERE; the same name declared inside some OTHER
    // function does not (`method eB(box[] b)` elsewhere left `b[i]` in drawVOB unrecorded, so a read that first
    // ran on bar 626 found no history: RE10041 on TradingView-accepted code, probes _probes/r3a-2026-12/e6).
    if (this.scopes.functionScoped.has(name) && (!this.isScriptScopeName(name) || this.shadowedAt(name, idNode))) return;
    this.noteOuterOffset(base, ctx);
  }

  /** Adds `js` to the function's entry records with the deepest literal offset read (1000 when computed). */
  private noteOuterOffset(js: string, ctx: Sqbr_exprContext): void {
    if (!this.outerReads || this.fnDepth === 0) return;
    const text = ctx.arith_expr()?.getText() ?? "";
    const offset = /^\d+$/.test(text) ? Number(text) : 1000;
    this.outerReads.set(js, Math.max(this.outerReads.get(js) ?? 0, offset));
  }

  /**
   * Is the variable `name`, read with `[]` at `at`, declared in an enclosing local block (an `if`/`else`
   * or `switch` branch) rather than at script scope? Such a variable's history belongs to its block: it
   * moves on only when the block runs, so `x[1]` is its value the previous time the block ran, not on the
   * previous bar (TradingView probe _probes/r3h-2026-12/b2, v2 to v6: `if bar_index % 7 == 0` / `x =
   * bar_index` / `nz(x[1])` gives the bar index 7 bars back, and `label.delete(lbl[1])` in a block deletes
   * the block's previous label). A function body's own locals are the same, per call: in a function called
   * only now and then, `x[1]` is the previous call's value (b4, v3 to v6, the call in an `if`; v1/v2 evaluate
   * a call in `?:` on every bar, so there it is the previous bar's either way). Loop bodies are not counted:
   * `z = bar_index * 10 + i` / `z[1]` in a `for` body is the previous bar's last iteration (b4, v3 to v6), which
   * is what the bar-indexed series gives.
   */
  protected declaredInLocalBlock(at: any, name: string): boolean {
    const pos: number = at.start?.tokenIndex ?? 0;
    for (let up = at.parent; up; up = up.parent) {
      if (!isRule(up, "Local_stmts_listContext")) continue;
      if (!this.blockDeclares(up, name, pos)) continue;
      // local_stmts_list < local_stmts_multiline < fun_body_multiline < stmts_block < the construct.
      let owner = up.parent?.parent?.parent;
      if (isRule(owner, "Stmts_blockContext")) owner = owner.parent;
      return isRule(owner, "If_exprContext") || isRule(owner, "Switch_caseContext") || isRule(owner, "Fun_def_multilineContext");
    }
    return false;
  }

  /** Does the block `list` declare `name` (a plain, typed, `var` or tuple declaration) before token `pos`? */
  private blockDeclares(list: any, name: string, pos: number): boolean {
    const n = list.getChildCount?.() ?? 0;
    for (let i = 0; i < n; i++) {
      const stmt = list.getChild(i);
      const contents = stmt?.local_stmt_content?.() ?? [];
      for (const c of contents) {
        if ((c.start?.tokenIndex ?? 0) > pos) return false;
        const def = c.var_def?.();
        if (def && def.id?.()?.getText?.() === name) return true;
        const defs = c.var_defs?.();
        if (defs && (defs.ids_array?.()?.id?.() ?? []).some((x: any) => x.getText() === name)) return true;
      }
    }
    return false;
  }

  visitSqbr_expr(ctx: Sqbr_exprContext): string {
    const base = this.visit(ctx.atom());
    const idxExpr = ctx.arith_expr();

    if (idxExpr) {
      // TradingView RE10008, raised before bar 0 for a LITERAL offset past the history limit (5000 in v1-v3,
      // 10000 from v4; probes vprobe-errorsE-2026-12). A computed offset is checked at run time.
      const literalBack = /^\d+$/.test(idxExpr.getText()) ? Number(idxExpr.getText()) : 0;
      const historyLimit = this.version <= 3 ? 5000 : 10000;
      if (literalBack > historyLimit)
        throw new Error(`The script attempts to reference historical data that is too far from the current bar (${literalBack} bars back). The history-referencing length for the expression must be a value between 0 and ${historyLimit}.`);
      const index = this.visit(idxExpr);
      
      // 1. Is the EMITTED base a bare JavaScript identifier?
      //
      // The parse tree is not enough to answer this. `hl2` is an `id` atom, but
      // it is a registry getter, so it emits `ctx.call("hl2@L5:C3", opsv2_hl2)`
      // — a call, not a name. Deciding on `ctx.atom().id() != null` sent those
      // down the by-name branch, which interpolated the call into a string
      // literal WITHOUT escaping it:
      //
      //   ctx.get(ctx.call("hl2@L5:C3", opsv2_hl2), 1, "ctx.call("hl2@L5:C3", …)")
      //                                                             ^ closes early
      //
      // — syntactically invalid JavaScript, and the wrong key even if escaped,
      // since no series is registered under that name. `hl2[1]`, `hlc3[1]` and
      // `barstate.islast[1]` are ordinary Pine, so this reached real scripts.
      const isSimpleId = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(base);

      // An inlined global (see `inlineGlobal`) is already a named series.
      const inlined = /^ctx\.new_var\("(opsv2_inl_\d+)", /.exec(base);
      if (inlined) return `ctx.get(${base}, ${index}, "${inlined[1]}")`;
      const lazyRead = /^ctx\.lazySeries\("(opsv2_lazy_[^"]+)", [A-Za-z_$][A-Za-z0-9_$]*\)$/.exec(base);
      if (lazyRead) return `ctx.get(${base}, ${index}, "${lazyRead[1]}")`;

      if (isSimpleId) {
        this.historyReads.add(base);
        this.noteOuterRead(ctx, base);
        // Standard variable history lookup: close[1]
        // We pass the base string as the exact key (e.g., "opsv2_close") 
        // because Context.vars registers them under this exact name.
        const pineName = ctx.atom().id?.()?.getText?.();
        if (pineName && this.declaredInLocalBlock(ctx, pineName)) return `ctx.get(${base}, ${index}, "${this.seriesKey(base)}", true)`;
        return `ctx.get(${base}, ${index}, "${this.seriesKey(base)}")`;
      } else {
        // Complex expression history lookup: (close > open)[1] or sma(close, 14)[1]
        // We use the Inline Hook strategy to evaluate, store, and fetch in one line!
        //
        // `obj.field[n]` is the exception: TradingView reads the field of the
        // object as it was n bars ago, `(obj[n]).field`, from the object
        // variable's own history (checked with Pine Logs:
        // dev-docs/tv-parity/_probes/udt-cond-formats/tv-run).
        const fieldRead = /^((?:ctx\.field\()+)([A-Za-z_$][A-Za-z0-9_$]*)((?:, "[A-Za-z0-9_$]+"(?:, "[A-Za-z0-9_$]+")?\))+)$/.exec(base);
        if (fieldRead) {
          const root = fieldRead[2];
          this.historyReads.add(root);
          // The CURRENT object must not be na (RE10041, probe b9_hfna_v5): `base` is evaluated for that check
          // alone. The object n bars back may be (b9_histfield_v5: na, no error), so that read is lenient.
          return `(${base}, ${fieldRead[1].replace(/ctx\.field\(/g, "ctx.fieldHist(")}ctx.get(${root}, ${index}, "${this.seriesKey(root)}")${fieldRead[3]})`;
        }
        const anonId = `"opsv2_anon_expr_${this.anonCounter++}"`;
        // v1 predates `if` blocks, so its series is written wherever it runs.
        if (this.version === 1) return `ctx.get(ctx.new_var(${anonId}, ${base}), ${index}, ${anonId})`;
        const builtin = this.hoistBuiltinHistory(ctx, base);
        if (builtin) {
          this.noteOuterOffset(builtin.tmp, ctx);
          return `ctx.get(${builtin.tmp}, ${index}, ${builtin.key})`;
        }
        const hoisted =this.hoistHistoryBase(ctx, base, anonId);
        if (hoisted) {
          // The hoisted write covers the bars the body does not run. Where the body DOES run, the
          // base is evaluated again in place (same series, overwriting the bar's slot), so it sees
          // the `:=` above it in the block. Not with a call in the base: a second call would add a
          // second entry to the call's per-call history.
          const hasCall = (n: any): boolean => isRule(n, "Fun_callContext") || isRule(n, "Call_suffixContext")
            || Array.from({ length: n.getChildCount?.() ?? 0 }, (_, i) => n.getChild(i)).some(hasCall);
          if (!hasCall(ctx.atom())) return `ctx.get(ctx.new_var(${anonId}, ${base}), ${index}, ${anonId})`;
          return `ctx.get(${hoisted}, ${index}, ${anonId})`;
        }
        // v6 lazy `and`/`or`: a base inside an operand that may be skipped is written ahead of the
        // chain (see `lazyHistoryBases`) and read here by name.
        if (this.lazyHistoryBases) {
          this.lazyHistoryBases.push(`ctx.new_anon(${anonId}, ${base})`);
          return `ctx.get(null, ${index}, ${anonId})`;
        }
        // v5/v6 — and v2-v4 where the hoist is not legal (UNVERIFIED on
        // TradingView there): the series is bar-indexed and carries its last
        // value over bars the expression did not run on (an `if`/`for` body).
        return `ctx.get(ctx.new_anon(${anonId}, ${base}), ${index}, ${anonId})`;
      }
    }
    return base;
  }

  // --- Atoms ---
  visitAtom(ctx: AtomContext): string {
    if (ctx.fun_call()) return this.visit(ctx.fun_call()!);
    if (ctx.id()) {
      const js = this.visit(ctx.id()!);
      const t = ctx.id()!.getText();
      // A lazy security parameter read in the expression: evaluate the caller's thunk here, in the
      // requested context, as a series of its own so `p[n]` has that context's history.
      if (this.securityExprDepth > 0 && this.currentLazyParams?.has(t) && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(js))
        return `ctx.lazySeries("opsv2_lazy_${this.fnScope[this.fnScope.length - 1] ?? ""}_${t}", ${js})`;
      if (this.securityExprDepth === 0 && this.currentLazyParams?.has(t) && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(js))
        return `ctx.lazySeries("opsv2_lazy_out_${this.fnScope[this.fnScope.length - 1] ?? ""}_${t}", ${js})`;
      return js;
    }
    if (ctx.literal()) return this.visit(ctx.literal()!);
    if (ctx.LPAR()) return "(" + this.visit(ctx.arith_expr()!) + ")";
    return "";
  }


  /**
   * A `:=`-reassigned variable that something series decides is "series" (MG §"Mutable variables are always series"
   * at v6; TradingView applies the same qualifier from v2), so it is refused where a "simple int" length is
   * required. Texts per version from probes c1_v2..v6_series.
   */
  protected enforceSimpleLength(callee: string, ctx: Fun_callContext): void {
    const params = simpleLengthParams(this.version, callee);
    if (!params || this.userFunctions.has(callee)) return;
    const aa = ctx.fun_actual_args();
    const pos = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
    const kw = aa?.kw_args()?.kw_arg() ?? [];
    for (const [index, name] of params) {
      const arg: any = pos[index] ?? kw.find(a => a.id().getText() === name)?.arith_expr();
      const n = arg && unwrap(arg);
      // v6 ta.rci: any series length is refused, a variable declared from a series value or the expression itself
      // (TradingView compile, _probes/r3rev2-2026-12/rci: `n = bar_index % 2 == 0 ? 10 : 11` then ta.rci(close, n),
      // and the same written inline; input.int compiles). Its window cannot follow a length that changes by bar.
      if (n && callee === "ta.rci" && this.version >= 6 && isSeriesByDeclaration(n, this.scopes))
        throw this.err(ctx, `Cannot call "${callee}" with argument "${name}"="${n.getText()}". An argument of "series int" type was used but a "simple int"  is expected.(CE10123)`);
      if (!n || ruleName(n) !== "IdContext") continue;
      const id = n.getText();
      // `mutated` is script scope: a parameter or local of the same name is a different variable.
      if (!seriesMutated(this.scopes).has(id) || this.scopes.functionScoped.has(id)) continue;
      const v = this.version;
      throw this.err(ctx,
        v === 2 ? `Cannot call \`${callee}\` with arguments (series, series__integer); available overloads: ${callee}(series, integer) => series`
        : v === 3 ? `Cannot call \`${callee}\` with arguments (series, series[integer]); available overloads: ${callee}(series, integer) => series`
        : v === 4 ? `Cannot call '${callee}' with '${name}'=series[integer]. The argument should be of type: integer`
        : v === 5 ? `Cannot call '${callee}' with argument '${name}'='${id}'. An argument of 'series int' type was used but a 'simple int' is expected.`
        : `Cannot call "${callee}" with argument "${name}"="${id}". An argument of "series int" type was used but a "simple int"  is expected.(CE10123)`);
    }
  }

  /**
   * v1-v3 `sma(src, length)` takes an `integer` length: a series length is a compile error, and so is a
   * literal `na` in v1/v2 (v3 accepts `na` and fails at run time, RE10003). Texts from probes
   * vprobe-errorsE-2026-12 (v1-sma-lendyn, v2/v3-sma-lenna, v3-sma-lendyn).
   */
  protected enforceSmaLength(callee: string, ctx: Fun_callContext): void {
    if (callee !== "sma" || this.userFunctions.has(callee)) return;
    const aa = ctx.fun_actual_args();
    const pos = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
    const kw = aa?.kw_args()?.kw_arg() ?? [];
    const arg: any = pos[1] ?? kw.find(a => a.id().getText() === "length")?.arith_expr();
    const n = arg && unwrap(arg);
    if (!n) return;
    const v = this.version;
    const isNa = n.getText() === "na" && !this.scopes.bound.has("na");
    let given: string | undefined;
    if (isNa) given = v <= 2 ? "na" : undefined;
    else if (isSeriesByDeclaration(n, this.scopes)) given = v === 3 ? "series[integer]" : "series__integer";
    if (given) throw this.err(ctx, `Cannot call \`${callee}\` with arguments (series, ${given}); available overloads: ${callee}(series, integer) => series`);
  }

  /**
   * Arguments TradingView refuses that the engine used to take (vprobe-tradesfix-2026-12, b1 cpo, closecmt, whenlong and
   * b2r strna_a, timebb2, with the texts the captures hold; the ones marked in the report are completed from the pattern):
   *   v2, v3  `strategy.close(id, qty = 1)`: close takes (id, when) only;
   *   v4      `strategy.close("S", "S TP")`: the second argument is `when`, a bool, not the comment;
   *   v5      `strategy.close("Buy", strategy.long)`: a direction is no `when`;
   *   v5      `time("D", 0, 1)` and `timeframe_bars_back =`: `time` has no such arguments before v6;
   *   v5, v6  `nz("zz", ...)`: nz takes numbers, bools and colours;
   *   v1-v3   `na(<string>)`.
   */
  protected enforceCallArguments(callee: string, ctx: Fun_callContext): void {
    if (this.userFunctions.has(callee)) return;
    const v = this.version;
    const aa = ctx.fun_actual_args?.();
    const pos: any[] = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
    const kw: any[] = aa?.kw_args()?.kw_arg() ?? [];
    const named = (name: string): any => kw.find(a => a.id().getText() === name)?.arith_expr();
    if (callee === "strategy.close") {
      const qty = named("qty");
      if (v <= 3 && qty) {
        const kind = /^\d+$/.test(qty.getText()) ? "literal integer" : /^\d*\.\d+$/.test(qty.getText()) ? "literal float" : "series[float]";
        throw this.err(ctx, v === 2 ? "Unknown argument `qty`;" : `Unknown argument \`qty\` of type ${kind};`);
      }
      const when = named("when") ?? pos[1];
      if (v === 4 && when && this.isStringLiteral(when)) {
        throw this.err(ctx, "Cannot call 'strategy.close' with 'when'=literal string. The argument should be of type: series[bool]");
      }
      if (v === 5 && when && /^strategy\.(long|short)$/.test(when.getText())) {
        throw this.err(ctx, "Invalid argument 'when' in 'strategy.close' call");
      }
      const comment = named("comment") ?? pos[1];
      if (v === 6 && comment && /^strategy\.(long|short)$/.test(comment.getText())) {
        throw this.err(ctx, `Cannot call "strategy.close" with argument "comment"="${comment.getText()}". An argument of "const strategy_direction" type was used but a "series string"  is expected.(CE10123)`);
      }
    } else if (callee === "strategy.close_all" && v >= 2 && v <= 4 && pos[0] && this.isStringLiteral(pos[0])) {
      // `strategy.close_all("EOD")`: `when` comes first and takes a bool up to v4 (v5 has a comment-first overload).
      // TradingView texts, _probes/r3rev2-2026-12/closeall ca_v2, ca_v3, ca_v4.
      throw this.err(ctx, v === 2 ? "Cannot call `strategy.close_all` with arguments (literal__string); available overloads: strategy.close_all(series__bool) => void"
        : v === 3 ? "Cannot call `strategy.close_all` with arguments (literal string); available overloads: strategy.close_all(series[bool]) => void"
        : "Cannot call 'strategy.close_all' with 'when'=literal string. The argument should be of type: series[bool]");
    } else if (callee === "time") {
      this.enforceTimeArguments(ctx, pos, named("timeframe_bars_back") !== undefined);
    } else if (callee === "nz") {
      this.enforceNzArguments(ctx, pos, kw);
    } else if (callee === "na" && v <= 3) {
      const src = pos[0];
      if (pos.length === 1 && src && this.isStringTyped(src)) {
        throw this.err(ctx, v === 3
          ? "Cannot call `na` with arguments (const string); available overloads: na(float) => bool; na(series) => series[bool]; na(series[bool]) => series[bool]; na(series[color]) => series[bool];"
          : `${v === 1 ? "Error: " : ""}Cannot call \`na\` with arguments (string); available overloads: na(float) => bool; na(series) => series__bool;`);
      }
    }
  }

  /** `time(tf, 0, 1)` and `timeframe_bars_back =` are v6 only (TradingView's text per version: vprobe-final1-2026-12 ce/). */
  private enforceTimeArguments(ctx: Fun_callContext, pos: any[], hasBarsBack: boolean): void {
    const v = this.version;
    if (v >= 6) return;
    const isInt = (a: any): boolean => /^\d+$/.test(a?.getText?.() ?? "");
    const refused = pos.length >= 3 && isInt(pos[1]);
    if (!refused && !hasBarsBack) return;
    if (v === 5) {
      if (hasBarsBack) throw this.err(ctx, "The 'time' function does not have an argument with the name 'timeframe_bars_back'");
      throw this.err(ctx, `Cannot call 'time' with argument 'session'='${pos[1].getText()}'. An argument of 'literal int' type was used but a 'simple string' is expected.`);
    }
    if (v === 4) {
      if (hasBarsBack) throw this.err(ctx, "Too much arguments");
      const lines = [["session", pos[1]], ["timezone", pos[2]]].filter(([, a]) => isInt(a)).map(([n]) => `Cannot call 'time' with '${n}'=literal integer. The argument should be of type: string`);
      throw this.err(ctx, lines.join("\n"));
    }
    const lit = (a: any): string => this.isStringLiteral(a) ? (v === 3 ? "literal string" : "literal__string") : isInt(a) ? (v === 3 ? "literal integer" : "literal__integer") : "series";
    const given = hasBarsBack
      ? [lit(pos[0]), v === 3 ? "timeframe_bars_back=literal integer" : "literal__integer"]
      : pos.map(lit);
    throw this.err(ctx, `${v === 1 ? "Error: " : ""}Cannot call \`time\` with arguments (${given.join(", ")}); available overloads: time(string, string) => series; time(string) => series`);
  }

  /**
   * `nz` takes numbers, bools and colours: a string is refused with TradingView's text per version (vprobe-final1-2026-12
   * ce/). A number source with a string replacement names only the replacement, its expected type the source's
   * (vprobe-final2-2026-12 ce/ a4_nzcb, a4b_nzib).
   */
  private enforceNzArguments(ctx: Fun_callContext, pos: any[], kw: any[]): void {
    const v = this.version;
    const arg = (n: string, i: number): any => kw.find(a => a.id().getText() === n)?.arith_expr() ?? pos[i];
    const src = arg(v >= 5 ? "source" : "x", 0);
    if (!src) return;
    const rep = arg(v >= 5 ? "replacement" : "y", 1);
    const repString = !!rep && (this.isStringLiteral(rep) || this.isStringTyped(rep));
    const srcString = this.isStringTyped(src);
    if (!srcString && !repString) return;
    // The type `nz` expected where the source is not a string: only the two probed spellings are refused.
    let want4 = "integer", want5 = "simple int";
    let srcKind: string | null = null;
    if (!srcString) {
      const o = this.classifyOperand(src);
      if (!o || o.t !== "number") return;
      if (o.q === "literal" && o.n === "int" && !o.fn) { srcKind = v === 3 ? "literal integer" : "literal__integer"; }
      else if (o.q === "series" && o.n === "float") { want4 = "series[float]"; want5 = "series float"; srcKind = "series"; }
      else return;
    }
    const qual = (a: any): string => this.isStringLiteral(a) ? "literal" : this.isConstStringName(a) ? "const" : "series";
    const bare = (a: any): string => this.isStringLiteral(a) ? a.getText().slice(1, -1) : a.getText();
    if (v >= 5) {
      const line = (n: string, a: any): string => v === 6
        ? `Cannot call "nz" with argument "${n}"="${bare(a)}". An argument of "${qual(a)} string" type was used but a "${want5}"  is expected.(CE10123)`
        : `Cannot call 'nz' with argument '${n}'='${bare(a)}'. An argument of '${qual(a)} string' type was used but a '${want5}' is expected.`;
      throw this.err(ctx, [...(srcString ? [line("source", src)] : []), ...(repString ? [line("replacement", rep)] : [])].join("\n"));
    }
    if (v === 4) {
      const line = (n: string, a: any): string => `Cannot call 'nz' with '${n}'=${qual(a) === "series" ? "series[string]" : `${qual(a)} string`}. The argument should be of type: ${want4}`;
      throw this.err(ctx, [...(srcString ? [line("x", src)] : []), ...(repString ? [line("y", rep)] : [])].join("\n"));
    }
    const kindOf = (a: any): string => {
      if (this.isStringLiteral(a)) return v === 3 ? "literal string" : "literal__string";
      return v === 3 ? "const string" : "string";
    };
    const given = [src, ...(rep ? [rep] : [])].map(a => this.isStringTyped(a) ? kindOf(a) : a === src && srcKind ? srcKind : /^\d+$/.test(a.getText()) ? (v === 3 ? "literal integer" : "literal__integer") : "series");
    const overloads = v === 3
      ? "nz(integer, integer) => integer; nz(float, float) => float; nz(color, color) => color; nz(bool, bool) => bool; nz(series[integer], series[integer]) => series[integer]; nz(series[bool], series[bool]) => series[bool]; nz(series[color], series[color]) => series[color]; nz(series, series) => series; nz(color) => color; nz(bool) => bool; nz(integer) => integer; nz(float) => float; nz(series[integer]) => series[integer]; nz(series[bool]) => series[bool]; nz(series[color]) => series[color]; nz(series) => series"
      : "nz(integer, integer) => integer; nz(float, float) => float; nz(float, series) => series; nz(series, float) => series; nz(series, series) => series; nz(float) => float; nz(series) => series";
    throw this.err(ctx, `${v === 1 ? "Error: " : ""}Cannot call \`nz\` with arguments (${given.join(", ")}); available overloads: ${overloads}`);
  }

  /**
   * What `+` can tell about an operand: a string, a number or `na`, with the qualifier TradingView spells (`literal`,
   * `const`, `input`, `series`; `?` for a string whose qualifier is unknown). Null when it is not provable, so nothing
   * valid is refused. `fn` marks the result of a user function called with a literal: a literal at v1-v3, const at v4+.
   */
  protected classifyOperand(node: any, depth = 0): PlusOperand | null {
    if (!node || depth > 4) return null;
    const n = unwrap(node);
    const kind = ruleName(n);
    if (kind === "Add_exprContext" && n.mult_expr?.().length > 1) {
      const ops = n.mult_expr();
      let acc = this.classifyOperand(ops[0], depth + 1);
      for (let i = 1; i < ops.length; i++) {
        if (this.operatorBefore(n, i) !== "+") return null;
        acc = this.combinePlus(acc, this.classifyOperand(ops[i], depth + 1));
      }
      return acc;
    }
    const text: string = n.getText?.() ?? "";
    if (this.isStringLiteral(n)) return { t: "string", q: "literal" };
    if (/^\d+$/.test(text)) return { t: "number", q: "literal", n: "int" };
    if (/^(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$|^\d+[eE][+-]?\d+$/.test(text)) return { t: "number", q: "literal", n: "float" };
    if (kind === "Fun_callContext") {
      if (n.call_suffix?.()?.length) return null;
      const callee = n.id?.()?.getText?.() ?? "";
      const aa = n.fun_actual_args?.();
      const pos: any[] = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
      if (this.userFunctions.has(callee)) {
        // `g(x) => x` called with an int literal: only that shape is provable.
        const defs = this.defsNamed(callee);
        if (defs.length !== 1 || this.methodNames.has(callee) || pos.length !== 1 || (aa?.kw_args()?.kw_arg() ?? []).length) return null;
        const params = this.paramNames(defs[0].fun_head());
        const body = defs[0].fun_body_singleline?.();
        if (params.length !== 1 || !body || body.getText().trim() !== params[0]) return null;
        return /^\d+$/.test(pos[0].getText()) ? { t: "number", q: "literal", n: "int", fn: true } : null;
      }
      if (/^input(?:\.(?:int|float))?$/.test(callee) && pos.length >= 1) {
        const first = pos[0].getText();
        const num = callee === "input.int" ? "int" : callee === "input.float" ? "float" : /^\d+$/.test(first) ? "int" : /^\d*\.\d+$/.test(first) ? "float" : null;
        return num && !(callee === "input.int" && !/^\d+$/.test(first)) ? { t: "number", q: "input", n: num } : null;
      }
      return null;
    }
    if (!/^[A-Za-z_]\w*$/.test(text)) return null;
    if (text === "na") return this.scopes.bound.has("na") ? null : { t: "na", q: "literal" };
    if (this.scopes.functionScoped.has(text)) return null;
    if (!this.scopes.bound.has(text)) {
      if (/^(?:open|high|low|close|volume|hl2|hlc3|ohlc4|hlcc4)$/.test(text)) return { t: "number", q: "series", n: "float" };
      if (text === (this.version >= 4 ? "bar_index" : "n")) return { t: "number", q: "series", n: "int" };
      return null;
    }
    if (this.isStringTyped(n)) return { t: "string", q: this.isConstStringName(n) ? "const" : "series" };
    if (this.scopes.mutated.has(text)) return null;
    const decls = this.scopes.constDecls?.get(text) ?? [];
    if (decls.length !== 1 || decls[0].mod || decls[0].qual || decls[0].type || this.scopes.scopesOf.get(text)?.length !== 1) return null;
    const init = this.classifyOperand(decls[0].init, depth + 1);
    if (!init || init.t !== "number") return null;
    return { t: "number", q: init.q === "literal" ? "const" : init.q, n: init.n };
  }

  /** The operand `a + b` has, where provable: a string when either side is one, its qualifier the weaker of the two. */
  private combinePlus(a: PlusOperand | null, b: PlusOperand | null): PlusOperand | null {
    if (a?.t !== "string" && b?.t !== "string") return null;
    if (a?.t === "number" || b?.t === "number") return null;
    const strong = (o: typeof a): boolean => o?.t === "string" ? o.q === "literal" || o.q === "const" : o?.t === "na";
    const series = a?.q === "series" || b?.q === "series";
    return { t: "string", q: series ? "series" : strong(a) && strong(b) ? "const" : "?" };
  }

  /**
   * `+` between a string and a number is refused by every version, with `na` also at v1-v3 (TradingView,
   * vprobe-final2-2026-12 ce/ b1..b21): v1-v3 name both operands and the overloads, v4-v6 name ONE argument: the
   * number when it is a literal and the string is not, otherwise the string. Anything not provable is let through.
   */
  protected enforceStringPlus(ctx: Add_exprContext): void {
    const ops = ctx.mult_expr();
    let left = this.classifyOperand(ops[0]);
    for (let i = 1; i < ops.length; i++) {
      const right = this.classifyOperand(ops[i]);
      if (this.operatorBefore(ctx as any, i) !== "+") { left = null; continue; }
      if (left && right) this.refuseStringPlus(ctx, left, right, i === 1 ? ops[0] : null, ops[i]);
      left = this.combinePlus(left, right);
    }
  }

  private refuseStringPlus(ctx: Add_exprContext, l: PlusOperand, r: PlusOperand, lNode: any, rNode: any): void {
    const v = this.version;
    const str = l.t === "string" ? l : r.t === "string" ? r : null;
    if (!str) return;
    const other = str === l ? r : l;
    if (other.t === "string") return;
    if (other.t === "na" && v >= 4) return;
    const mine = (o: typeof l): string | null => {
      if (o.t === "na") return "na";
      if (o.t === "string") {
        if (o.q === "literal") return v === 3 ? "literal string" : "literal__string";
        return o.q === "const" ? (v === 3 ? "const string" : "string") : null;
      }
      const base = o.n === "int" ? "integer" : "float";
      if (o.q === "literal" || o.fn) return v === 3 ? `literal ${base}` : `literal__${base}`;
      if (o.q === "const") return v === 3 ? `const ${base}` : base;
      return o.q === "input" ? base : "series";
    };
    if (v <= 3) {
      const a = mine(l), b = mine(r);
      if (!a || !b) return;
      const overloads = v === 3
        ? "+(string, string) => string; +(const string, const string) => const string; +(integer, integer) => integer; +(float, float) => float; +(const integer, const integer) => const integer; +(const float, const float) => const float; +(integer, series[integer]) => series[integer]; +(series[integer], integer) => series[integer]; +(series[integer], series[integer]) => series[integer]; +(float, series) => series; +(series, float) => series; +(series, series) => series; +(integer) => integer; +(float) => float; +(const integer) => const integer; +(const float) => const float; +(series[integer]) => series[integer]; +(series) => series"
        : "+(string, string) => string; +(integer, integer) => integer; +(bool, bool) => integer; +(float, float) => float; +(float, series) => series; +(series, float) => series; +(series__bool, series__bool) => series__integer; +(series__integer, series__integer) => series__integer; +(series, series) => series; +(bool) => integer; +(integer) => integer; +(float) => float; +(series__bool) => series__integer; +(series__integer) => series__integer; +(series) => series";
      throw this.err(ctx, `${v === 1 ? "Error: " : ""}Cannot call \`operator +\` with arguments (${a}, ${b}); available overloads: ${overloads}`);
    }
    const numberBlamed = other.q === "literal" && !other.fn && str.q !== "literal";
    const blamedOp = numberBlamed ? other : str;
    const expectedOp = numberBlamed ? str : other;
    const blamedIsRight = (blamedOp === r);
    const node = blamedIsRight ? rNode : lNode;
    if (!node) return;
    const blamedKind = ((): string | null => {
      if (blamedOp.t === "string") return blamedOp.q === "literal" ? "literal string" : blamedOp.q === "const" ? "const string" : blamedOp.q === "series" ? (v === 4 ? "series[string]" : "series string") : null;
      return blamedOp.n === "int" ? (v === 4 ? "literal integer" : "literal int") : "literal float";
    })();
    const expectedKind = ((): string | null => {
      if (expectedOp.t === "string") return expectedOp.q === "literal" || expectedOp.q === "const" ? "const string" : null;
      const num = expectedOp.n === "int" ? (v === 4 ? "integer" : "int") : "float";
      if (expectedOp.q === "series") return expectedOp.n === "int" ? (v === 4 ? "series[integer]" : "series int") : (v === 4 ? "series[float]" : "series float");
      return `${expectedOp.q === "input" ? "input" : "const"} ${num}`;
    })();
    if (!blamedKind || !expectedKind) return;
    const un = unwrap(node);
    const text: string = un.getText();
    const repr = this.isStringLiteral(un) ? text.slice(1, -1) : /^(?:\d+|[A-Za-z_]\w*)$/.test(text) ? text : null;
    if (repr === null) return;
    const argName = `expr${(blamedIsRight ? 1 : 0) + (v === 4 ? 1 : 0)}`;
    if (v === 4) throw this.err(ctx, `Cannot call 'operator +' with '${argName}'=${blamedKind}. The argument should be of type: ${expectedKind}`);
    if (v === 5) throw this.err(ctx, `Cannot call 'operator +' with argument '${argName}'='${repr}'. An argument of '${blamedKind}' type was used but a '${expectedKind}' is expected.`);
    throw this.err(ctx, `Cannot call "operator +" with argument "${argName}"="${repr}". An argument of "${blamedKind}" type was used but a "${expectedKind}"  is expected.(CE10123)`);
  }

  /** A script string variable bound once to a string literal and never reassigned: TradingView calls it `const string`. */
  private isConstStringName(node: any): boolean {
    const text = node?.getText?.() ?? "";
    if (!/^[A-Za-z_]\w*$/.test(text) || this.scopes.mutated.has(text)) return false;
    const decls = this.scopes.constDecls?.get(text) ?? [];
    return decls.length === 1 && !decls[0].mod && this.isStringLiteral(decls[0].init) && this.scopes.scopesOf.get(text)?.length === 1;
  }

  // --- Function Calls with ID Tagging ---
  visitFun_call(ctx: Fun_callContext): string {
    const originalName = ctx.id().getText();
    if (this.version < 5) this.enforceSimpleLength(originalName, ctx);
    if (this.version < 4) this.enforceSmaLength(originalName, ctx);
    this.enforceCallArguments(originalName, ctx);

    // study()/strategy() directives: record metadata instead of a normal call.
    if (originalName === "study" || originalName === "strategy") {
      return this.emitDirective(originalName, ctx);
    }

    // v2: strategy.* requires strategy() context (rejected under study()).
    if (originalName.startsWith("strategy.")) {
      this.enforceStrategyContext(originalName, ctx);
    }
    if (originalName === "strategy.entry" || originalName === "strategy.order") {
      this.enforceOrderDirection(originalName, ctx);
      if (this.version >= 5) this.enforceNegativeQty(originalName, ctx);
    }

    // security(): its 3rd arg is an expression evaluated in the HTF context, so it
    // must be deferred as a thunk rather than evaluated eagerly in the chart context.
    if (originalName === "security") {
      return this.emitSecurity(ctx);
    }

    // Built-in callees resolve through the registry rather than the sandbox
    // binding. Two distinct things shadow that binding, and both are real:
    //
    //   - the script itself: `sma = sma(close, 10)` is legal Pine (functions
    //     and variables are separate namespaces there, but not in JavaScript,
    //     where the emitted `let` shadows the function it is calling);
    //   - the runtime: `na` is bound to the NaN VALUE so that `x = na` works,
    //     which left `na(x)` — the most-used function in Pine — calling a
    //     number.
    //
    // A user-defined function is emitted into its own namespace (see
    // funcName()), because Pine allows a variable to share a function's name and
    // JavaScript does not. A name that is neither a built-in nor a declared
    // function keeps the plain identifier — that is a call through a parameter
    // or an outright typo, and either way the runtime should say so.
    // A built-in this version does not have, but a later one does, is reported
    // as a VERSION problem. Otherwise it falls through to the plain-identifier
    // branch and fails at run time as "opsv2_bb is not a function", which reads
    // like an engine bug rather than the migration error it is. TradingView
    // says "Could not find function or function reference 'bb'".
    if (!this.registry[originalName]
        && !this.userFunctions.has(originalName)
        && originalName in REGISTRY) {
      // A v1-v3 name that this version removed is not "added later": TradingView's v4
      // says "Could not find function or function reference 'heikenashi'" (probe r6 p2).
      if (this.version >= 4 && originalName in BASE_REGISTRY) {
        throw this.err(ctx, `Could not find function or function reference '${originalName}'.`);
      }
      // `ta.rci` is v6-only: v5 says "Could not find function or function reference 'ta.rci'" (probe c5_v5_rci).
      if (this.version === 5 && originalName === "ta.rci") {
        throw this.err(ctx, `Could not find function or function reference '${originalName}'`);
      }
      throw this.err(
        ctx,
        `'${originalName}' is not available in Pine Script v${this.version}. ` +
        `It was added in a later version.`,
      );
    }

    // A SCRIPT-DEFINED function wins over a registry entry of the same name.
    //
    // Pine keeps functions and variables in separate namespaces, so a script
    // may define `area(x) =>` even though `area` is a built-in plot-style
    // CONSTANT. Checking the registry first resolved that call to
    // `ctx.builtin("area")` — the string "area" — and the runtime reported
    // "The provided reference is not a function", which reads as an engine bug
    // rather than as the name collision it is.
    //
    // Where the registry entry is a FUNCTION rather than a value, TradingView
    // rejects the definition outright ("cannot use a built-in name"), so no
    // valid script can reach this ordering and disagree with it.
    const isUserDefined = this.userFunctions.has(originalName);

    const transpiledName = isUserDefined
      ? this.callFunctionName(originalName, ctx)
      : this.registry[originalName]
        ? `ctx.builtin(${JSON.stringify(originalName)})`
        : this.visit(ctx.id());

    // 1. Just parse the arguments normally. NO manual 'ctx' injection!
    //    Except a parameter only a security() expression reads: a thunk (collectLazySecurityParams).
    const lazy = isUserDefined ? this.lazySecurityParams.get(originalName) : undefined;
    const args = lazy ? this.emitLazyArgs(ctx, lazy, this.lazyParamOrder.get(originalName) ?? [])
      : ctx.fun_actual_args() ? this.visit(ctx.fun_actual_args()!) : "";

    // 2. Generate Deterministic ID (e.g., "sma@L4:C8").
    //
    // A user function's id carries the `$fn_` marker, because `Context.call`
    // reads the leading name out of this id to find the call's registry
    // metadata — and a user function called `area` would otherwise be handed
    // the built-in constant's entry and rejected as "a value, not a function".
    // `$` cannot occur in a Pine name, so the marked form matches nothing.
    const idName = isUserDefined ? this.callFunctionName(originalName, ctx) : originalName;
    const callId = `"${idName}${this.getLocId(ctx)}"`;

    // 3. Construct the ctx.call wrapper
    // We only add the comma after transpiledName if there are actually arguments to pass.
    const finalArgsPart = args ? `, ${args}` : "";

    if (isUserDefined && this.version <= 3) this.enforceNoKeywordArguments(originalName, ctx);

    if (isUserDefined && this.version >= 4 && this.truncatesConstIntDivision()) {
      const flag = this.constCallFlag(originalName, ctx);
      if (flag) this.constArgSites.set(callId, flag);
    }
    if (isUserDefined && this.version >= 4) {
      const row = this.paramConstRow(originalName, ctx);
      if (row) this.paramConstSites.set(callId, row);
    }
    if (!isUserDefined && originalName === "rsi" && this.version <= 4) {
      const aa = ctx.fun_actual_args();
      const pos = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
      const y = pos[1] ?? aa?.kw_args()?.kw_arg().find((k: any) => k.id().getText() === "length")?.arith_expr();
      if (y && isProvablyFloat(y, this.scopes)) this.floatYRsiSites.push(callId);
    }

    return `ctx.call(${callId}, ${transpiledName}${finalArgsPart})`;
  }

  /**
   * v1-v3 refuse a keyword argument to a user function: `f(a = 89)` is "Cannot call `anonym_function_0` with arguments
   * (a=literal integer)" at v3, without the names and with `__` for spaces at v2 and v1 (TradingView, vprobe-plots3-2026-12
   * intk-v1..v3; the first line only). The function's number is its definition index.
   */
  protected enforceNoKeywordArguments(name: string, ctx: Fun_callContext): void {
    const aa = ctx.fun_actual_args();
    if (!aa?.kw_args()) return;
    const at = this.functionDefs.findIndex((d) => d.id().getText() === name);
    const typeOf = (e: any): string => {
      const t = String(e.getText());
      return /^\d+$/.test(t) ? "literal integer" : /^\d*\.\d*$/.test(t) ? "literal float"
        : /^(true|false)$/.test(t) ? "literal bool" : /^["']/.test(t) ? "literal string" : "series float";
    };
    const shape = (t: string): string => this.version === 3 ? t : t.replace(" ", "__");
    // Positional arguments come first in the grammar, then the keyword ones.
    const parts = [
      ...(aa.pos_args() ? this.positionalArgs(aa.pos_args()!) : []).map((e: any) => shape(typeOf(e))),
      ...aa.kw_args()!.kw_arg().map((k: any) => `${this.version === 3 ? `${k.id().getText()}=` : ""}${shape(typeOf(k.arith_expr()))}`),
    ];
    throw this.err(ctx, `Cannot call \`anonym_function_${Math.max(at, 0)}\` with arguments (${parts.join(", ")});`);
  }

  /**
   * Emit a security() call with the `expression` argument deferred as a thunk
   * `() => (expr)`, so the runtime can evaluate it in the HTF sub-context.
   * Every other argument (symbol, resolution, gaps, lookahead) is eager.
   *
   * KEYWORD ARGUMENTS ARE INCLUDED. This method used to read `pos_args()` only,
   * which silently discarded them:
   *
   *     security(tickerid, "D", close, lookahead=barmerge.lookahead_off)
   *
   * emitted no `lookahead` at all, so `resolveLookahead` in
   * runtime/v1/stdlib/mtf.ts never saw an explicit value and always applied the
   * version default. That made the documented per-call escape hatch unreachable,
   * and a v2 script asking for `lookahead_off` silently got `on` — the exact
   * behaviour the v2→v3 default flip exists to distinguish.
   *
   * `ctx.call` maps the keyword object onto positional slots by name, so the
   * object is appended unchanged and `expression=` is deferred wherever it lands.
   */
  protected emitSecurity(ctx: Fun_callContext): string {
    // The callee's OWN name, so a diagnostic points at the function the script
    // wrote. v5 routes `request.security_lower_tf` through here as well, and
    // labelling both "security" made a runtime error name the wrong one.
    const callId = `"${ctx.id().getText()}${this.getLocId(ctx)}"`;
    // Through the registry, like every other built-in callee: v1-v4 keep functions and
    // variables apart, so `security = input("NYA")` then `security(security, "", close)` is
    // legal (TradingView ran it), and the sandbox binding is the script's string.
    const calleeName = ctx.id().getText();
    const transpiledName = this.registry[calleeName] && !this.userFunctions.has(calleeName)
      ? `ctx.builtin(${JSON.stringify(calleeName)})` : this.visit(ctx.id());
    const aa = ctx.fun_actual_args();

    const pos = aa?.pos_args();
    const exprs = pos ? this.positionalArgs(pos) : [];
    const parts = exprs.map((e, i) => {
      if (i === 1) return this.chartPeriodIfNested(ctx, e, this.visit(e));
      if (i !== 2) return this.visit(e);
      return this.securityThunk(e); // positional `expression`
    });

    const kwArgs = aa?.kw_args();
    if (kwArgs) {
      const entries = this.firstKwArgs(kwArgs.kw_arg()).map(a => {
        const key = this.visit(a.id());
        const valueCtx = a.arith_expr() ?? a.arith_exprs()!;
        // The same deferral rule, applied to the keyword spelling.
        const deferred = a.id().getText() === "expression"
          ? this.securityThunk(valueCtx)
          : ["timeframe", "resolution"].includes(a.id().getText()) ? this.chartPeriodIfNested(ctx, valueCtx, this.visit(valueCtx))
          : this.visit(valueCtx);
        return `${key}: ${deferred}`;
      });
      parts.push(`{ ${entries.join(", ")} }`);
    }

    const argsPart = parts.length ? `, ${parts.join(", ")}` : "";
    const call = `ctx.call(${callId}, ${transpiledName}${argsPart})`;
    if (!this.unusedSecurityCalls.has(ctx)) this.noteStaticRequestSite(ctx, exprs, kwArgs?.kw_arg() ?? []);
    // An unused request skips the runtime's timeframe check (see `collectUnusedSecurityCalls`).
    return this.unusedSecurityCalls.has(ctx) ? `ctx.unusedRequest(() => ${call})` : call;
  }

  /**
   * v1-v5: the timeframe `timeframe.period` (`period`) of a request written inline in another request's expression is
   * the CHART's, as for a request reached through a global (Context.asOnChart, which records what a site asked for on
   * the chart; an inline nested site never runs there). TradingView, _probes/r3rev2-2026-12/nested (BINANCE:BTCUSDT 1h):
   * `security(tickerid, "D", security(tickerid, period, time))` equals the same through a global on every bar in v1 to
   * v6 (v3-v5: the last 1h bar's time of the day before; v6 reads the "D" context's own period there).
   */
  protected chartPeriodIfNested(call: Fun_callContext, arg: any, js: string): string {
    if (this.version >= 6 || !["timeframe.period", "period"].includes(arg.getText())) return js;
    for (let up: any = call.parent; up; up = up.parent) {
      if (isRule(up, "Fun_def_singlelineContext") || isRule(up, "Fun_def_multilineContext")) return js;
      if (isRule(up, "Fun_callContext")) {
        const outer = up.id?.()?.getText?.();
        if (outer === "security" || outer === "request.security") return `ctx.chartPeriod(${js})`;
      }
    }
    return js;
  }

  /** The `security()` / `request.security()` calls whose value nothing reads; see `collectUnusedSecurityCalls`. */
  protected unusedSecurityCalls: ReadonlySet<unknown> = new Set();

  /** Script-scope request sites with a symbol and timeframe known before the first bar; see `noteStaticRequestSite`. */
  protected staticRequestSites: string[] = [];

  /**
   * A request of the chart's own bars shortens the lower timeframes requested after it in the SOURCE, whether or not it
   * ever runs: TradingView probes r2rev-2026-12/m5 (BINANCE:BTCUSDT 1h, v3 and v6), a chart-timeframe request under
   * `if close < 0` (v6) or `n > 100000 ? ... : na` (v3) written before `security(tickerid, "1", close)` starts the "1"
   * data on the week's Monday, as one that runs does. So the sites whose symbol and timeframe are fixed before the first
   * bar (a string literal, `syminfo.tickerid` / `tickerid`, `timeframe.period` / `period`) are declared to the runtime up
   * front (Context.declareRequestSites), as [line, column, symbol, timeframe], null for the chart's own. Not declared:
   * a call nested in another request or in a function (its place is its call path), and an unused one (dropped).
   */
  protected noteStaticRequestSite(ctx: Fun_callContext, exprs: ParseTree[], kw: any[]): void {
    const name = ctx.id().getText();
    if ((name !== "security" && name !== "request.security") || this.userFunctions.has(name) || this.expansionSuffix) return;
    for (let up: any = ctx.parent; up; up = up.parent) {
      if (isRule(up, "Fun_def_singlelineContext") || isRule(up, "Fun_def_multilineContext")) return;
      if (isRule(up, "Fun_callContext")) {
        const outer = up.id?.()?.getText?.();
        if (outer === "security" || (typeof outer === "string" && outer.startsWith("request."))) return;
      }
    }
    const byName = (...names: string[]) => kw.find((k) => names.includes(k.id().getText()))?.arith_expr?.() ?? null;
    const symArg = exprs[0] ?? byName("symbol");
    const tfArg = exprs[1] ?? byName("timeframe", "resolution");
    const stat = (e: any, chart: string[]): string | undefined => {
      if (!e) return undefined;
      const t: string = e.getText();
      if (chart.includes(t)) return "null";
      if (/^"[^"\\]*"$|^'[^'\\]*'$/.test(t)) return JSON.stringify(t.slice(1, -1));
      return undefined;
    };
    const sym = stat(symArg, ["syminfo.tickerid", "tickerid"]);
    const tf = stat(tfArg, ["timeframe.period", "period"]);
    if (sym === undefined || tf === undefined) return;
    this.staticRequestSites.push(`[${ctx.start?.line ?? 0}, ${ctx.start?.column ?? 0}, ${sym}, ${tf}]`);
  }

  /**
   * TradingView drops a security request whose result is never used, so the call is not checked (its timeframe is
   * not validated: `x = security(tickerid, '4h', close)` with `x` unread loads, where the same call plotted is RE10061;
   * v3 and v5 probes). Unused here is only what is certain: a bare statement at the top level, or the whole
   * initialiser of a variable whose name appears nowhere else in the script (any other mention, in any scope, counts as a read).
   */
  protected collectUnusedSecurityCalls(root: any): Set<unknown> {
    const reads = new Map<string, number>();
    const calls: { call: unknown; boundTo?: string; bare: boolean }[] = [];
    const walk = (n: any): void => {
      if (!n) return;
      if (isRule(n, "IdContext")) {
        const t = n.getText();
        reads.set(t, (reads.get(t) ?? 0) + 1);
      }
      if (isRule(n, "Fun_callContext")) {
        const name = n.id().getText();
        if ((name === "security" || name === "request.security") && !this.userFunctions.has(name)) {
          let up: any = n.parent;
          while (up && up.getChildCount?.() === 1 && !isRule(up, "Global_stmt_contentContext")) up = up.parent;
          const bare = isRule(up, "Global_stmt_contentContext") && up.getChildCount() === 1;
          let boundTo: string | undefined;
          if (isRule(up, "Var_defContext") && up.arith_expr?.()?.getText?.() === n.getText()) boundTo = up.id().getText();
          calls.push({ call: n, boundTo, bare });
        }
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count; i++) walk(n.getChild(i));
    };
    walk(root);
    const unused = new Set<unknown>();
    for (const c of calls) {
      if (c.bare || (c.boundTo !== undefined && (reads.get(c.boundTo) ?? 0) <= 1)) unused.add(c.call);
    }
    return unused;
  }

  /** The deferred `expression` of a security call; see `needsContextRun`. */
  protected securityThunk(e: ParseTree): string {
    if (!this.needsContextRun(e)) return `() => (${this.visitSecurityExpression(e)})`;
    this.contextThunkDepth++;
    let thunk: string;
    try { thunk = `() => (${this.visitSecurityExpression(e)})`; } finally { this.contextThunkDepth--; }
    const slice = this.siteSliceOf(e);
    if (slice < 0) return `ctx.inContext(${thunk})`;
    const closed = this.siteClosed.get(e);
    const keys = this.siteContextKeys.get(e);
    if (closed === 3 && keys) return `ctx.inContext(${thunk}, ${slice}, 3, () => [${keys.map((k) => `opsv2_${k}`).join(", ")}])`;
    return closed ? `ctx.inContext(${thunk}, ${slice}, ${closed})` : `ctx.inContext(${thunk}, ${slice})`;
  }

  // ───────────────────────────────────────────────────────────────────────
  // Dependency slicing of the script run in a requested context
  //
  // The run (see above) executes the whole script. Only what the requested expression depends on
  // can change its value, so each script-level statement is emitted behind a guard that a requested-context
  // run passes only for the statements of its slice (transpiler/common/passes/SliceAnalysis.ts says what
  // a slice holds and when a site has none). The chart's own run passes every guard.
  // ───────────────────────────────────────────────────────────────────────

  protected slicePlan: SlicePlan | null = null;
  /** Per site with a slice, its statement ids (the table `ctx.declareSlices` receives). */
  protected siteSlices: number[][] = [];
  /** The sites of `siteSlices` whose list only marks statements (`SlicePlan.marksFor`): their runs are the whole script. */
  protected siteMarkOnly: number[] = [];
  /** Per site with a slice, which sites it can share a requested context with: those that ask for the same symbol and timeframe. */
  protected siteSliceKeys: number[] = [];
  protected siteSliceIndex = new Map<unknown, number>();
  private siteKeyTexts: string[] = [];
  /** 1: the site's expression is closed (`SlicePlan.closed`); 2: and pure (`SlicePlan.pure`); 3: and reads only pure or context-constant script variables (`siteContextKeys`). */
  private siteClosed = new Map<ParseTree, number>();
  /** The context-constant script variables a level-3 site reads: their values are part of the sharing key. */
  private siteContextKeys = new Map<ParseTree, string[]>();
  /** A statement could not be guarded: no slice is declared and every run is the whole script. */
  protected sliceBroken = false;

  /** The plan for a script with a request that runs the script in the requested context; null otherwise. */
  protected planSlices(root: ParseTree): SlicePlan | null {
    let any = false;
    const walk = (n: any): void => {
      if (!n || any) return;
      const fnName = isRule(n, "Fun_def_singlelineContext") || isRule(n, "Fun_def_multilineContext") ? n.id().getText() : null;
      const outer = this.currentStateLocals;
      if (fnName !== null) this.currentStateLocals = this.stateLocals.get(fnName) ?? null;
      try {
        if (isRule(n, "Fun_callContext")) {
          const e = this.requestExpression(n);
          if (e && this.needsContextRun(e)) { any = true; return; }
        }
        const count = n.getChildCount?.() ?? 0;
        for (let i = 0; i < count; i++) walk(n.getChild(i));
      } finally { this.currentStateLocals = outer; }
    };
    walk(root);
    if (!any) return null;
    return new SlicePlan(root, {
      userFunctions: this.userFunctions,
      userCallee: (call) => this.userCallee(call),
      inlinableGlobals: this.inlinableGlobals,
      positionalArgs: (pos) => this.positionalArgs(pos),
      differsByContext: (node) => this.differsByContext(node, new Set()),
    });
  }

  /**
   * The `expression` argument of a `security` / `request.security` / `request.security_lower_tf` call (not a user
   * function of that name), or null. A lower-timeframe request's expression runs once per intrabar: without a slice
   * every intrabar ran the whole script (PR #45 review: 2,000 1h bars of 5m intrabars took 4.1 s against 0.4 s).
   */
  protected requestExpression(call: any): any | null {
    const name: string = call.id().getText();
    if (!["security", "request.security", "security_lower_tf", "request.security_lower_tf"].includes(name) || this.userFunctions.has(name)) return null;
    const aa = call.fun_actual_args?.();
    const positional = aa?.pos_args?.();
    const e = positional ? this.positionalArgs(positional)[2] : undefined;
    if (e) return e;
    for (const k of aa?.kw_args?.()?.kw_arg?.() ?? []) if (k.id().getText() === "expression") return k.arith_expr?.() ?? k.arith_exprs?.();
    return null;
  }

  /** The index of the slice a site's thunk is marked with, or -1 when it runs the whole script. */
  protected siteSliceOf(e: any): number {
    const plan = this.slicePlan;
    if (!plan) return -1;
    let call: any = e.parent;
    while (call && !isRule(call, "Fun_callContext")) call = call.parent;
    if (!call || this.requestExpression(call) !== e) return -1;
    const known = this.siteSliceIndex.get(e);
    if (known !== undefined) return known;
    const sliced = plan.sliceFor(call, e).ids;
    // A site with no slice runs the whole script, and still names the statements its expression can depend on.
    const markOnly = sliced === null;
    const ids = sliced ?? plan.marksFor(call, e);
    if (!markOnly && plan.closed(call, e)) {
      if (plan.pure(call, e)) this.siteClosed.set(e, 2);
      else {
        const keys = plan.contextConstants(call, e);
        if (keys) { this.siteClosed.set(e, 3); this.siteContextKeys.set(e, keys); } else this.siteClosed.set(e, 1);
      }
    }
    let index = -1;
    if (ids) {
      index = this.siteSlices.length;
      this.siteSlices.push(ids);
      if (markOnly) this.siteMarkOnly.push(index);
      // Requests written with the same symbol and timeframe arguments are asked for the same data on the same bars.
      const aa = call.fun_actual_args?.();
      const positional = aa?.pos_args?.() ? this.positionalArgs(aa.pos_args()) : [];
      const kw = (name: string, at: number): string => {
        const k = (aa?.kw_args?.()?.kw_arg?.() ?? []).find((a: any) => a.id().getText() === name);
        return (k?.arith_expr?.() ?? positional[at])?.getText?.() ?? "";
      };
      // Constant arguments name the data set. Any other (a variable, a parameter) may name any, so the site is its own
      // key; the runtime learns which such sites ask for the same data (`Context.joinRunGroup`).
      const constant = (t: string): boolean => /^("[^"]*"|'[^']*'|syminfo\.tickerid|syminfo\.ticker|timeframe\.period|)$/.test(t);
      const sym = kw("symbol", 0), tfa = kw("timeframe", 1);
      const text = constant(sym) && constant(tfa) ? `${sym}|${tfa}` : `*${index}`;
      let key = this.siteKeyTexts.indexOf(text);
      if (key < 0) key = this.siteKeyTexts.push(text) - 1;
      this.siteSliceKeys.push(key);
    }
    this.siteSliceIndex.set(e, index);
    return index;
  }

  private static readonly SLICE_DECL = /^(let|var|const)\s+(\[[^\]]*\]|[A-Za-z_$][\w$]*)\s*=\s*([\s\S]+)$/;
  private static readonly SLICE_SPLIT_DECL = /^let\s+([A-Za-z_$][\w$]*);\n([\s\S]+)$/;

  private static isJsExpression(js: string): boolean {
    try { new Function(`return (${js}\n);`); return true; } catch { return false; }
  }

  /** Whether `js` is JavaScript statements (inside a loop, where `break` and `continue` are legal). */
  private static isJsStatements(js: string): boolean {
    try { new Function(`for (;;) {\n${js}\n}`); return true; } catch { return false; }
  }

  /**
   * `js`, the emitted statement `content`, behind the guard of its slice. What the statement declares stays
   * declared whether or not it runs, and a statement whose value is the block's (`return <expression>`) stays an
   * expression. A form this cannot guard disables slicing for the script.
   */
  protected guardSlice(content: any, js: string): string {
    const plan = this.slicePlan;
    if (!plan || this.sliceBroken || !js.trim()) return js;
    const st = plan.stmtOf(content);
    if (!st || st.flow) return js;
    const on = `(ctx.contextRun === null || ctx.inSlice(${st.id}))`;
    const wrap = (expr: string): string => `(${on} ? (\n${expr}\n) : NaN)`;
    let guarded: string | null = null;
    const decl = V1ToJsVisitor.SLICE_DECL.exec(js);
    const split = V1ToJsVisitor.SLICE_SPLIT_DECL.exec(js);
    if ((this.loopDepth > 0 && this.statementIf(content)) || isRule(content.getChild(0), "Once_exprContext")) {
      // A statement-position `if` in a loop is a plain JavaScript statement, not an expression (visitIf_expr), and
      // `once` declares its flag next to its `if`; neither declares anything the code after it reads.
      guarded = `if ${on} {\n${js}\n}`;
    } else if (decl) {
      const [, kw, lhs, rhs] = decl;
      guarded = `${kw} ${lhs} = ${on} ? (\n${rhs}\n) : ${lhs.startsWith("[") ? "[]" : "undefined"}`;
    } else if (split && V1ToJsVisitor.isJsExpression(split[2])) {
      guarded = `let ${split[1]};\n${wrap(split[2])}`;
    } else if (V1ToJsVisitor.isJsExpression(js)) {
      guarded = wrap(js);
    }
    if (guarded !== null && V1ToJsVisitor.isJsStatements(guarded)) return guarded;
    this.sliceBroken = true;
    return js;
  }

  /** Emit a study()/strategy() directive as a metadata declaration. */
  protected emitDirective(kind: string, ctx: Fun_callContext): string {
    const aa = ctx.fun_actual_args();
    this.enforceDeclarationArguments(kind, ctx);
    let posList = "";
    let kwObj = "{}";
    if (aa) {
      if (aa.pos_args()) posList = this.visit(aa.pos_args()!);
      if (aa.kw_args()) kwObj = this.visit(aa.kw_args()!); // "{ opsv2_key: value, ... }"
    }
    return `ctx.declareScript("${kind}", [${posList}], ${kwObj})`;
  }

  /**
   * `strategy()` arguments TradingView's compiler does not know at this version (probes vprobe-errorsCD-2026-12,
   * captures b4-out 01-08, 16-19): v1-v3 lack the arguments added with v4, and v4 still lacks the three that came with v5.
   * Every unknown argument is an error on TradingView; this reports the first, in the version's own words.
   * Also `scale=` must be a `scale.*` constant (captures 79f61ef06f, c9_* probes).
   */
  protected enforceDeclarationArguments(kind: string, ctx: Fun_callContext): void {
    const aa = ctx.fun_actual_args();
    const kws = aa?.kw_args()?.kw_arg() ?? [];
    const v = this.version;
    const valueOf = (a: Kw_argContext) => (a.arith_expr() ?? a.arith_exprs())?.getText() ?? "";
    const typeOf = (text: string, kw: boolean): string => {
      if (/^(true|false)$/.test(text)) return "literal bool";
      if (/^[+-]?\d+$/.test(text)) return "literal integer";
      if (/^[+-]?(\d+\.\d*|\.\d+)$/.test(text)) return "literal float";
      if (/^["']/.test(text)) return "literal string";
      return kw ? "const string" : "const string";
    };
    if (v <= 4 && kind === "strategy") {
      const gone = v <= 3 ? V1_V3_NO_STRATEGY_ARGS : V4_NO_STRATEGY_ARGS;
      for (const a of kws) {
        const name = a.id().getText();
        const text = valueOf(a);
        if (v <= 3 && name === "format" && /^format\./.test(text)) {
          throw this.err(ctx, `${v === 1 ? "Error: " : ""}Undeclared identifier \`${text}\`;`);
        }
        if (!gone.has(name)) continue;
        const type = typeOf(text, true);
        throw this.err(ctx, v === 1 ? `Error: Unknown argument \`${name}\`;`
          : v === 2 ? `Unknown argument \`${name}\`;`
          : v === 3 ? `Unknown argument \`${name}\` of type ${type};`
          : `Unknown argument '${name}' of type '${type}'`);
      }
    }
    const scale = kws.find(a => a.id().getText() === "scale");
    if (scale && !/^scale\.(right|left|none)$/.test(valueOf(scale))) {
      const text = valueOf(scale);
      const pos = aa?.pos_args() ? this.positionalArgs(aa.pos_args()!) : [];
      let msg: string;
      if (v === 3) {
        const given = [...pos.map((p: any) => typeOf(p.getText(), false)), ...kws.map(a => `${a.id().getText()}=${typeOf(valueOf(a), true)}`)];
        msg = `Cannot call \`${kind}\` with arguments (${given.join(", ")}); available overloads: ${kind}(const string, const string, const bool, const integer, ` +
          `const integer, const integer, const bool, const bool, const integer, const integer, const string, const float, const float, const string, ` +
          `const bool, const bool, const string, const integer, const string, const float, const string, const string, const string) => void`;
      } else if (v === 4) msg = `Cannot call '${kind}' with 'scale'=${typeOf(text, true)}. The argument should be of type: const integer`;
      else if (v === 6) msg = `Invalid argument "scale" in "${kind}" call. Possible values: [scale.right, scale.left, scale.none](CE10068)`;
      else msg = `Invalid argument 'scale' in '${kind}' call. Possible values: [scale.right, scale.left, scale.none]`;
      throw this.err(ctx, msg);
    }
  }

  visitFun_actual_args(ctx: Fun_actual_argsContext): string {
    const hasPos = ctx.pos_args() != null;
    const hasKw = ctx.kw_args() != null;
    if (hasPos && hasKw) {
      return this.visit(ctx.pos_args()!) + ", " + this.visit(ctx.kw_args()!);
    }
    if (hasKw) return this.visit(ctx.kw_args()!);
    if (hasPos) return this.visit(ctx.pos_args()!);
    return "";
  }

  /**
   * The positional arguments of a call, in order.
   *
   * A seam, not a behaviour. v1's `pos_args` is a list of `arith_expr`, and v4
   * widens it so a BRACKETED LIST can be one — `security(sym, tf,
   * [close, open])` and `input.string("FQ", "Period", ["FQ", "FH"])`. The
   * generated context therefore exposes `pos_arg()` at v4 and `arith_expr()`
   * before it, and every place that walks the argument list has to ask the
   * same question.
   */
  protected positionalArgs(ctx: Pos_argsContext): any[] {
    return ctx.arith_expr();
  }

  visitPos_args(ctx: Pos_argsContext): string {
    return this.positionalArgs(ctx).map((e) => this.visit(e)).join(", ");
  }

  visitKw_args(ctx: Kw_argsContext): string {
    const args = this.firstKwArgs(ctx.kw_arg()).map((a) => this.visit(a)).join(", ");
    return `{ ${args} }`;
  }

  /**
   * The keyword arguments with a repeated name left out after its first: TradingView v1 to v5 use the first,
   * `plot(close, title = "A1", color = color.red, title = "B1", color = color.blue)` is titled A1 and red
   * (probe _probes/r4e7-2026-12/dk, v1-v5; v5 warns "More than one 'title' arguments are supplied. Only the
   * first one will be used."). As an object literal the last one won. v6 rejects the call (see the v6 rules).
   */
  protected firstKwArgs<T extends { id(): { getText(): string } }>(args: T[]): T[] {
    const seen = new Set<string>();
    return args.filter((a) => { const k = a.id().getText(); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  visitKw_arg(ctx: Kw_argContext): string {
    const key = this.visit(ctx.id());
    // The value is either an expression or an array literal — `input(...,
    // options=["close", "high"])`. arith_expr() is null in the array case, and
    // visiting null crashes the emitter rather than producing a diagnostic.
    const value = ctx.arith_expr()
      ? this.visit(ctx.arith_expr()!)
      : this.visit(ctx.arith_exprs()!);
    return `${key}: ${value}`;
  }

  visitLiteral(ctx: LiteralContext): string {
    if (ctx.num_literal()) return this.visit(ctx.num_literal()!);
    return this.visit(ctx.other_literal()!);
  }

  visitNum_literal(ctx: Num_literalContext): string {
    const t = ctx.INT_LITERAL() ?? ctx.FLOAT_LITERAL();
    // Leading zeros are a number to Pine and a syntax error to JavaScript:
    // `00.00` and `007` are written in published scripts.
    return t ? t.getText().replace(/^0+(?=\d)/, "") : "";
  }

  visitOther_literal(ctx: Other_literalContext): string {
    const t = ctx.STR_LITERAL() ?? ctx.BOOL_LITERAL() ?? ctx.COLOR_LITERAL();
    if (!t) return "";
    const text = t.getText();
    if (ctx.COLOR_LITERAL()) return JSON.stringify(text);
    if (ctx.STR_LITERAL()) {
      if (/[\r\n]/.test(text)) this.checkWrappedString(ctx, text);
      return unwrapString(text, this.version);
    }
    return text;
  }

  /**
   * TradingView refuses a wrapped string at v1 ("Script could not be translated from: null"), and at v2-v4
   * one whose continuation line is indented by a multiple of four spaces (v6 accepts it; v5 was not probed,
   * so it stays accepted). Probes v1_wrap, wrapplain2_v2/v3, wrap4_v4 (vprobe-errorsAB-2026-12).
   */
  protected checkWrappedString(ctx: Other_literalContext, text: string): void {
    if (this.version === 1) throw this.err(ctx, "Script could not be translated from: null");
    if (this.version >= 2 && this.version <= 4) {
      const indent = /(?:\r\n|\r|\n)([ \t]*)[^\r\n]*$/.exec(text)?.[1] ?? "";
      const width = indent.replace(/\t/g, "    ").length;
      if (width > 0 && width % 4 === 0) throw this.err(ctx, "mismatched character '\\n' expecting '\"'");
    }
  }

  // A real method, NOT an arrow-function property: a property is installed on
  // the instance and cannot be reached by `super.visitId(...)`, which would make
  // it the one visit* method a subclass could not extend.
  /**
   * The namespace roots this version knows — `strategy`, `barstate`, `color`, …
   * Derived from the version's own registry, so v4's extra roots appear only
   * there. Cached: it is a scan of ~250 keys and `visitId` runs constantly.
   */
  private namespaceRootCache: ReadonlySet<string> | null = null;
  protected get namespaceRoots(): ReadonlySet<string> {
    if (!this.namespaceRootCache) {
      this.namespaceRootCache = new Set(
        Object.keys(this.registry).filter(k => k.includes(".")).map(k => k.split(".")[0]),
      );
    }
    return this.namespaceRootCache;
  }

  /**
   * Is this identifier the NAME of a keyword argument rather than a read?
   *
   * `plot(close, title = "x")` reaches visitId twice: once for `close`, which
   * is a variable read, and once for `title`, which is the callee's parameter
   * name. Any check hooked on visitId sees both and must not treat the second
   * as a variable — no script declares `title`.
   */
  protected isKeywordArgumentName(ctx: IdContext): boolean {
    const parent = (ctx as any).parent;
    return isRule(parent, "Kw_argContext") && parent.id?.() === ctx;
  }

  /**
   * Reject a read of a name that nothing declares — the extension point.
   *
   * Lives at v1 so that v1 and v2 — which TradingView states are the same
   * language, and which conformance/v1_equals_v2.test.ts asserts over the whole
   * corpus — reject the same scripts. `bound` rather than `declared` is the
   * right question: v1 and v2 both permit forward references.
   *
   * ── Why this exists ─────────────────────────────────────────────────────
   *
   * visitId's fallback emits `opsv2_<name>` for anything it does not
   * recognise. Through `with(sandbox)` an unrecognised name is not a Pine
   * diagnostic but a JavaScript ReferenceError on the first bar:
   *
   *     opsv2_last_bar_index is not defined
   *
   * which reads as an engine crash. TradingView answers `Undeclared identifier`
   * at compile time. Dotted names already had a guard here ("'chart' is not a
   * namespace"); bare ones had none, so every unimplemented built-in surfaced
   * as a crash. Running TradingView's own documentation corpus turned up 45
   * scripts failing that way.
   */
  /**
   * Is a binding of `name` in scope at the point it is READ?
   *
   * "The global scope is all of the script that is not inside a function, if
   *  statement, or other conditional structure ... Only code that is in the
   *  same local scope can access a local variable."
   *
   * Answered by token span rather than by nesting depth, because the question
   * is about two POSITIONS: a name bound inside one `if` is invisible inside
   * the `if` beside it, and those are at the same depth. See `scopesOf`.
   *
   * A name the analysis pass records no scope for is treated as visible. That
   * is the safe direction — a binding form the pass does not model yet makes
   * this check silent rather than making it reject working code.
   */
  protected visibleAt(name: string, ctx: IdContext): boolean {
    const scopes = this.scopes.scopesOf?.get(name);
    if (!scopes?.length) return true;
    const at = (ctx as any).start?.tokenIndex;
    if (typeof at !== "number") return true;
    return scopes.some(s => s === null || (at >= s.start && at <= s.stop));
  }

  protected checkUndeclaredRead(name: string, ctx: IdContext): void {
    if (this.registry[name]) return;
    if (RUNTIME_GLOBALS.has(name)) return;
    if (UNIMPLEMENTED_BUILTINS.has(name)) return;   // bound as a poison pill
    if (this.scopes.bound.has(name) || this.scopes.declared.has(name)) {
      if (this.visibleAt(name, ctx)) return;
      // Bound, but not HERE — a local read from outside its block. The name is
      // known, so none of the branches below apply; TradingView reports the
      // same error it reports for a name that was never written at all.
      throw this.err(ctx, `Undeclared identifier '${name}'.`);
    }
    if (this.namespaceRoots.has(name)) return;

    // In the union registry but not this version's view: a MIGRATION error, not
    // a typo. Reporting it as undeclared would bury the actual problem.
    if (name in REGISTRY) {
      throw this.err(
        ctx,
        `'${name}' is not available in Pine Script v${this.version}. ` +
        `It was added in a later version.`,
      );
    }

    throw this.err(ctx, `Undeclared identifier '${name}'.`);
  }

  /**
   * A member of a KNOWN namespace that this version does not have.
   *
   * The mirror of `checkUndeclaredRead`, and it existed for neither reason nor
   * design: an unknown BARE name was rejected, while an unknown MEMBER of a
   * real namespace fell through to `opsv2_syminfo.opsv2_nonesuch` and read as
   * `undefined` on every bar. Nothing said so. `color.from_gradient` at v2 — a
   * v4 addition — compiled, and every colour computed from it was `na` forever.
   *
   * Split by whether the name exists at ALL, because the two are different
   * problems: `syminfo.tickerid` at v2 is a MIGRATION question with a version
   * for an answer, and `syminfo.nonesuch` is a typo.
   *
   * Overridable because v5 has dotted names that are not namespace members —
   * fields, enum members, library calls — and resolves those first.
   */
  protected checkNamespaceMember(root: string, text: string, ctx: IdContext): void {
    if (this.registry[text]) return;

    // A name this engine knows and deliberately does not implement is bound as
    // a poison pill, which reports its own reason when READ. Saying it does not
    // exist would be a lie, and would fire on a script that never reaches it.
    if (UNIMPLEMENTED_BUILTINS.has(text)) return;

    // The namespace itself may be a value as well as a namespace (`line` is a
    // v1–v3 plot style and a v4 drawing type), and a bare root is not a member.
    if (text === root) return;

    // ...and neither is an INNER namespace. `strategy.risk` holds
    // `strategy.risk.max_drawdown` and is not a key of its own, so it is a name
    // this version knows even though nothing answers to it directly.
    const prefix = text + ".";
    if (Object.keys(this.registry).some(key => key.startsWith(prefix))) return;

    if (text in REGISTRY) {
      // Probe c10_v4: v4 has no `strategy.account_currency` ("Undeclared identifier 'strategy.account_currency';").
      if (text === "strategy.account_currency") throw this.err(ctx, `Undeclared identifier '${text}';`);
      throw this.err(
        ctx,
        `'${text}' is not available in Pine Script v${this.version}. ` +
        `It was added in a later version.`,
      );
    }

    throw this.err(ctx, `'${root}' has no member '${text.slice(root.length + 1)}'.`);
  }

  /**
   * The registry key of the VARIABLE, for a name this version also gives to a
   * function. `undefined` when the name means only one thing.
   *
   * A read resolves to the variable and a call to the function, which is what
   * Pine's separate namespaces do. Only `tickerid` needs it, and only at v1-v3
   * — see the comment at the use site.
   */
  protected variableSpelling(name: string): string | undefined {
    return name === "tickerid" ? "syminfo.tickerid" : undefined;
  }

  /**
   * A bare read of a parameter named like a built-in (v4 to v6): the built-in when that call's argument for the parameter was
   * const, else the parameter (TradingView, vprobe-final1-2026-12 pr, pk, pt). Not under `[]`, which always reads the
   * parameter; not a typed parameter (v5, v6); not in a method. v1 to v3: the parameter always wins. Null when this is not such a read.
   */
  protected readThroughParam(text: string, ctx: IdContext, transpiledName: string): string | null {
    if (this.isKeywordArgumentName(ctx) || this.shadowNames.has(text)) return null;
    const frame = this.paramFrames[this.paramFrames.length - 1];
    const param = frame?.params.get(text);
    if (!param || frame.isMethod || !this.readsThrough(param.as, param.typed)) return null;
    const atom: any = (ctx as any).parent;
    if (!isRule(atom, "AtomContext")) return null;
    const outer: any = atom.parent;
    if (isRule(outer, "Sqbr_exprContext") && outer.arith_expr?.()) return null;
    const entry = this.registry[param.as];
    const builtin = entry && entry.is_getter
      ? `ctx.call("${param.as}${this.getLocId(ctx)}", ctx.builtin(${JSON.stringify(param.as)}))`
      : `ctx.globalRead(${JSON.stringify(param.as)})`;
    return `(ctx.paramConst(${param.idx}) ? ${builtin} : ${transpiledName})`;
  }

  visitId(ctx: IdContext): string {
    const text = ctx.getText();

    const inlined = this.inlineGlobal(ctx);
    if (inlined !== null) return inlined;

    // An UNKNOWN NAMESPACE is an error, not an undefined read.
    //
    // Pine has no user-defined dotted names before v5, so every dotted
    // identifier names a built-in namespace. If the root is not one this
    // version has, the script is written against a different version.
    //
    // Only the ROOT is checked, not the full key. A missing member of a real
    // namespace (`strategy.wintrades`, `barstate.isconfirmed`) is this engine's
    // gap rather than the script's mistake, and failing those here would report
    // an incomplete stdlib as a user error.
    //
    // This exists because the failure was previously an ACCIDENT: `syminfo` had
    // no entry at all, so `opsv2_syminfo.opsv2_timezone` threw a TypeError on a
    // missing object. The moment v4 added `syminfo.ticker` — which builds an
    // `opsv2_syminfo` object for every version, the runtime registry being
    // deliberately a union — the same v2 script started reading `undefined` and
    // running to completion with a silently wrong timezone.
    const dot = text.indexOf(".");
    // `session.regular` / `session.extended` before the v4 `session` namespace, where flat
    // `session` is still the input-type constant: TradingView ran //@version=3
    // `tickerid(syminfo.prefix, ticker, session.regular)` (592eb50e3b, 34d4e53e34).
    //
    // The value is an unnamed string on TradingView: at v1-v3 `session.regular == "regular"`, `== "session.regular"`,
    // `== "session"` and `== session.extended` are all false (probes sessvalb_v1..v3, Apos_v3b), so it is not
    // spelled like any of those.
    if (this.version <= 3 && (text === "session.regular" || text === "session.extended")) {
      return JSON.stringify(`${text.slice(dot + 1)}_session`);
    }
    // `adjustment.*` compiles at v3 (v1 and v2 refuse it): tickerid(..., adjustment.splits) is the ETH close
    // (probes adjust_v3, adjv_v3). Its value is not "splits" either, as at v4; the runtime's constants are used.
    if (this.version === 3 && (text === "adjustment.none" || text === "adjustment.splits" || text === "adjustment.dividends")) {
      return JSON.stringify(`adjustment_${text.slice(dot + 1)}`);
    }
    if (dot > 0) {
      const root = text.slice(0, dot);
      if (!this.namespaceRoots.has(root)) {
        throw this.err(
          ctx,
          `'${root}' is not a namespace in Pine Script v${this.version}, so ` +
          `'${text}' cannot be resolved.`,
        );
      }
      this.checkNamespaceMember(root, text, ctx);
    }

    // strategy.* namespace (getters/constants too) requires strategy() context.
    if (text.startsWith("strategy.")) {
      this.enforceStrategyContext(text, ctx);
    }

    if (!text.includes(".") && !this.isKeywordArgumentName(ctx)) {
      this.checkUndeclaredRead(text, ctx);
    }

    // 1. Handle Transpilation (Prefixing)
    let transpiledName = text;
    if (text.includes('.')) {
        // A namespace whose ROOT the script also binds cannot be read through
        // the sandbox object, because the script's own binding shadows it.
        //
        //     extend = extendLines ? extend.right : extend.none
        //
        // is ordinary Pine — TradingView resolves the dotted form against the
        // namespace and the bare form against the variable — and it emitted
        //
        //     let opsv2_extend = ctx.new_var("opsv2_extend",
        //       … ? opsv2_extend.opsv2_right : opsv2_extend.opsv2_none)
        //
        // where `opsv2_extend` on the right is the `let` being declared, not the
        // namespace: "Cannot access 'opsv2_extend' before initialization" on the
        // first bar. A parameter default has the same shape —
        // `string position = position.middle_center` — and neither is exotic:
        // `extend`, `position`, `order` and `earnings` all read naturally as
        // variable names.
        //
        // `ctx.builtin` reaches the registry directly, so nothing in the
        // script's scope can stand in front of it.
        // A getter-backed member (`timeframe.period`) is READ through the same
        // `ctx.call` the unshadowed form gets; the bare `ctx.builtin` would hand
        // back the getter function itself, which then reached request.security
        // as its own source text.
        const root = text.slice(0, text.indexOf("."));
        if (this.scopes.bound.has(root) || this.scopes.declared.has(root) || this.outerNames.has(root)) {
            const read = `ctx.builtin(${JSON.stringify(text)})`;
            const member = this.registry[text];
            if (member && member.is_getter && !this.isKeywordArgumentName(ctx)) {
                return `ctx.call("${text}${this.getLocId(ctx)}", ${read})`;
            }
            return read;
        }
        transpiledName = text.split('.').map(p => `${this.PREFIX}${p}`).join('.');
    } else {
        // Never a keyword argument's NAME: it spells the callee's parameter, not this block-local.
        transpiledName = (this.isKeywordArgumentName(ctx) ? undefined : this.shadowNames.get(text)) ?? `${this.PREFIX}${text}`;
    }

    // 2. THE GETTER CHECK
    // If the standard library registry marks this identifier as a getter,
    // we must transpile it into an execution call instead of a static reference!
    // A name Pine spells as BOTH a variable and a function.
    //
    // "Pine keeps functions and variables in separate namespaces", which is why
    // `sma = sma(close, 10)` is legal, and v1-v3 spell two different things
    // `tickerid`: the chart's own ticker id (a VARIABLE) and
    // `tickerid(prefix, ticker, session)`, which builds one (a FUNCTION). v4
    // renames only the variable — "The `ticker` and `tickerid` variables are
    // renamed to `syminfo.ticker` and `syminfo.tickerid` respectively" — so
    // this collision exists at v1-v3 and nowhere else; v4 and v5 report the
    // rename before reaching here.
    //
    // The registry has one key per name, and the function held it. A bare read
    // therefore emitted the FUNCTION OBJECT, so TradingView's own
    //
    //     l = security(tickerid, r, low)
    //
    // requested a symbol named "function tickerid() { … }", got `na` for every
    // bar, and the strategy gated on `low == l` never entered. `ticker` has the
    // same shape and is not affected: nothing else claims that key.
    // `vwap` (v1-v4) and `ta.vwap` (v5, v6) are also VARIABLES: "Volume Weighted Average Price. It uses
    // hlc3 as its source series." The registry key is the function, so a bare read emitted the function
    // object, which every arithmetic and `ema(vwap, 1)` turned into na (EVWMA VWAP Cross [QuantNomad], v4:
    // TradingView plots ema(vwap, 1), the engine plotted nothing and never traded). Read it as vwap(hlc3).
    if ((text === "vwap" || text === "ta.vwap") && this.registry[text] && !this.isKeywordArgumentName(ctx)
        && !this.scopes.declared.has(text) && !this.scopes.bound.has(text)) {
      const parent: any = (ctx as any).parent;
      if (!(isRule(parent, "Fun_callContext") && parent.id?.() === ctx)) {
        const at = this.getLocId(ctx);
        return `ctx.call("${text}${at}", ctx.builtin(${JSON.stringify(text)}), ctx.call("hlc3${at}", ctx.builtin("hlc3")))`;
      }
    }
    const asVariable = this.variableSpelling(text);
    if (asVariable && !this.isKeywordArgumentName(ctx)
        && !this.scopes.declared.has(text) && !this.scopes.bound.has(text)) {
        return `ctx.call("${asVariable}${this.getLocId(ctx)}", ` +
               `ctx.builtin(${JSON.stringify(asVariable)}))`;
    }

    //
    // ...unless the SCRIPT binds that name. A getter reads through
    // `ctx.call(id, opsv2_hour)`, and if `opsv2_hour` is the script's own
    // `let` the call reaches a number rather than the accessor. Pine keeps the
    // two apart by resolving a declared name to the declaration; so does this.
    //
    // Nor when the id is a keyword argument's NAME. `timestamp(year = 2021)`
    // spells a PARAMETER that happens to share a built-in's name, and it is
    // emitted as an object key — `{ ctx.call("year@L3:C10", opsv2_year): 2021 }`
    // is not JavaScript. The same exemption `checkUndeclaredRead` takes.
    //
    // "Binds" means binds HERE: a function parameter named `hour` (`nyHour(hour) => (hour - 5) % 24`)
    // is the parameter inside that function and the built-in everywhere else. Treating it as bound
    // script-wide emitted the never-assigned `opsv2_hour` at `nyHour(hour)` in another function, so
    // the hour was na and fab3d16a never traded (TradingView: 717 trades).
    const entry = this.registry[text];
    // From v4, a parameter named like a built-in does not hide it when the call's argument is const (see `readThroughParam`).
    const through = this.readThroughParam(text, ctx, transpiledName);
    if (through) return through;
    if (entry && entry.is_getter && !this.isKeywordArgumentName(ctx)
        && !((this.scopes.declared.has(text) || this.scopes.bound.has(text)) && this.visibleAt(text, ctx as any))) {
        const callId = `"${text}${this.getLocId(ctx)}"`;
        return `ctx.call(${callId}, ${transpiledName})`;
    }

    return transpiledName;
  }
}
