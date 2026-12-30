/**
 * Pre-emit analysis pass.
 *
 * Collects facts about the whole script that a single-pass emitter cannot see,
 * because they depend on code that appears LATER in the file:
 *
 *  - which identifiers are declared, and where (forward-reference detection)
 *  - which identifiers are ever mutated with ':=' (v3 forbids passing those to
 *    security(), because the HTF sub-evaluation would see the wrong value)
 *  - which identifiers hold a boolean (v3 forbids implicit bool→number
 *    arithmetic, and the operand is usually a variable rather than a literal)
 *
 * Runs before ToJsVisitor and hands it a read-only ScopeInfo.
 */

import type { ParseTree, ParserRuleContext } from "antlr4ng";

export interface Declaration {
  line: number;
  column: number;
}

export interface Assignment {
  name: string;
  value: any;
  conditions: any[];
  inLoop: boolean;
  compound: boolean;
}

export interface ScopeInfo {
  /** name → position of its first '=' binding, script scope only. */
  declared: ReadonlyMap<string, Declaration>;
  /**
   * Names assigned with ':=' AT SCRIPT SCOPE.
   *
   * Scope-aware for the same reason `declared` is. These were collected
   * script-wide, so a function local shadowing a global made the global look
   * mutable, and v3's security() guard rejected valid code:
   *
   *     f(z) =>
   *         src = z
   *         src := src * 2      // function-local
   *         src
   *     src = close             // never mutated
   *     a = security(tickerid, "D", src)   → "cannot use mutable variable 'src'"
   */
  mutated: ReadonlySet<string>;
  /**
   * Names whose declared value is statically a boolean, AT SCRIPT SCOPE.
   *
   * Same fix, same reason — a function-local `up = close > open` made a global
   * numeric `up` look boolean and v3's arithmetic guard rejected `up + 1`.
   *
   * The trade-off is a false NEGATIVE inside function bodies: bool arithmetic on
   * a function-local is no longer caught statically. That is the safe direction —
   * the runtime backstop in the arithmetic helpers still sees it, whereas a false
   * positive rejects a script outright.
   */
  booleans: ReadonlySet<string>;
  /**
   * `booleans` before the `notBool` filter: every script-scope name bound to a
   * bool, even when a function parameter or local elsewhere reuses the name.
   * Only the v6 if/switch fallthrough reads it (a missing branch is `false` for
   * a bool tail, else `na`); the other consumers need the stricter set above.
   */
  fallthroughBooleans: ReadonlySet<string>;
  /**
   * Names declared with different static types in different blocks (`float
   * adjacent` in one, `bool adjacent` in another): TradingView compiles both, so
   * no type can be proved for the name from its declarations alone.
   */
  ambiguousTypes?: ReadonlySet<string>;
  /** user-defined function names. */
  functions: ReadonlySet<string>;
  /** all identifiers bound anywhere, including function parameters and loop vars. */
  bound: ReadonlySet<string>;
  /**
   * `bound` minus names bound ONLY as a user function: every name some variable,
   * parameter or loop counter binds. A library exporting `high()` binds the
   * function, not a value, so a bare `high` in it is still the built-in series.
   */
  values?: ReadonlySet<string>;
  /**
   * Names bound INSIDE a function body — parameters and locals.
   *
   * A function body runs at CALL time, so a name that is local to a function
   * says nothing about the lexical position of a same-named global. Without
   * this, a function whose body declares `src` was reported as forward-
   * referencing a global `src` declared further down the file, which rejected
   * valid published code (v3/cci_commodity_channel_index.pine).
   */
  functionScoped: ReadonlySet<string>;
  /**
   * name → the LOCAL SCOPE of each of its bindings, `null` for a binding at
   * script scope.
   *
   * From the manual's programming FAQ: "The global scope is all of the script
   * that is not inside a function, if statement, or other conditional
   * structure", and "only code that is in the same local scope can access a
   * local variable."
   *
   * `bound` and `declared` are flat sets, so a name bound only inside an `if`
   * block looked declared everywhere. TradingView's own "Scope demo" —
   *
   *     if barstate.isconfirmed
   *         int localValue = close > open ? 1 : -1
   *     plot(localValue, ...)
   *
   * — exists to show that this is an error, and the page names it: "gives an
   * 'Undeclared identifier' error when we try to access a local variable from
   * the global scope". Here it emitted `opsv2_localValue`, which `with(sandbox)`
   * turned into a ReferenceError on the first bar. It was the last such crash
   * in the whole documentation corpus.
   *
   * A SPAN rather than a depth, because visibility is a question about two
   * positions and not about nesting: a name bound in one block is invisible in
   * its SIBLING, which is at the same depth.
   */
  scopesOf: ReadonlyMap<string, ReadonlyArray<Span | null>>;
  /**
   * user function name → how many values its tuple body returns.
   *
   * "Programmers can write functions that return multiple values or references
   *  by using a tuple as the FINAL STATEMENT in the function's body" — so the
   * arity is a property of the definition and nothing else can supply it. The
   * destructuring site needs it to check `[a, b] = f()` against `f`, and Pine
   * permits forward references, so it cannot be read off the emitter's own
   * left-to-right walk.
   *
   * Absent for a function whose last statement is not a `[ ... ]` list, which
   * is how the destructuring site tells "returns a tuple of the wrong size"
   * from "does not return a tuple at all".
   */
  tupleArity: ReadonlyMap<string, number>;
  /**
   * Functions whose body COULD end in a tuple without stating its width —
   * a call, a switch — so a `[a, b] = f()` against them cannot be refused.
   */
  mayReturnTuple: ReadonlySet<string>;
  /**
   * User functions with at least one parameter whose value is an `if` / `switch` block. TradingView
   * skips the tuple-size check for `[a, b] = f(k)` against exactly these (probes w_c7_*, vprobe-errorsCD-2026-12).
   */
  conditionalTupleFunctions?: ReadonlySet<string>;
  /**
   * name → its Pine TYPE, where that is knowable without evaluating anything.
   *
   * v5 dispatches an overloaded method on its receiver: "The underlying type of
   * each variable determines which overload of `getType()` the compiler will
   * use." So the compiler needs a type for a bare name, and this is the least
   * machinery that supplies one.
   *
   * Deliberately conservative — it answers "provably this type", not "probably
   * this type", and is absent for anything it cannot prove. The consumer turns
   * an absence into a diagnostic that names the overloads it could not choose
   * between, so a wrong guess is never silently dispatched on.
   *
   * Script scope only, for the same reason `booleans` is: a function-local
   * shadowing a global would otherwise retype the global.
   */
  staticTypes: ReadonlyMap<string, string>;
  /**
   * name → the initialiser of a bare script-scope `name = expr` binding.
   *
   * Only the plain form — no `var`/`varip`, no qualifier, no type — because
   * that is the one whose constness follows from its initialiser alone.
   * Consulted by `isConstNumber`, which also requires the name to be bound
   * once and never reassigned.
   */
  inits: ReadonlyMap<string, any>;
  /**
   * name -> initialiser of a script-scope binding that may be a compile-time constant: the bare form, or one
   * typed `int`/`float` (optionally `const`), never `var`/`varip`. `float x = 0.9` counts: TradingView folds
   * `1.0 - x` like `1.0 - 0.9` (probe triage/r6 cfold p_const_fold_rules, plot h). Consulted by `constFold`,
   * which also requires the name to be bound once and never reassigned.
   */
  constInits?: ReadonlyMap<string, any>;
  /**
   * Every script-scope `:=` (and compound `+=` …), with what decides the
   * variable's qualifier on TradingView: the value assigned, the conditions
   * of the `if`/`switch` blocks around it, and whether a loop encloses it.
   * v6 reads these to tell a `series` mutable from one that stays `simple`
   * (an input-selected preset that reassigns a length).
   */
  assignments?: ReadonlyArray<Assignment>;
  /**
   * name -> every `name = expr` declaration (script scope and local scopes alike), with what the integer-division
   * rule needs: the scope it sits in, `var`/`varip`, the qualifier and the declared type. Consulted by the emitter's
   * const-int rule (`ToJsVisitor.isConstIntName`), per scope, unlike `constInits`.
   */
  constDecls?: ReadonlyMap<string, ConstIntDecl[]>;
  /** name -> every `name := expr` (and `name += expr`), with the scope it sits in. See `constDecls`. */
  constAssigns?: ReadonlyMap<string, ConstIntAssign[]>;
}

/** A declaration seen by the const-int rule. `scope` is null at script scope. */
export interface ConstIntDecl {
  init: any;
  scope: Span | null;
  mod: string | undefined;
  qual: string | undefined;
  type: string | null;
}

/** A reassignment seen by the const-int rule. `plain` is `:=`, not a compound operator; `op` is the operator text. */
export interface ConstIntAssign {
  op: string;
  init: any;
  scope: Span | null;
  at: number;
  plain: boolean;
}

/** Half-open in neither direction: both token indices are inside the scope. */
export interface Span {
  start: number;
  stop: number;
}

/** Duck-typed node access — the generated contexts do not share a usable base type. */
function children(node: any): any[] {
  const out: any[] = [];
  const n = typeof node?.getChildCount === "function" ? node.getChildCount() : 0;
  for (let i = 0; i < n; i++) out.push(node.getChild(i));
  return out;
}

function ruleName(node: any): string {
  return node?.constructor?.name ?? "";
}

function textOf(node: any): string {
  return typeof node?.getText === "function" ? node.getText() : "";
}

/**
 * The rules that INTRODUCE a local scope.
 *
 * `local_stmts_multiline` is the body of every indented block — v1's grammar
 * routes an `if`, `for` and function body alike through
 * `stmts_block : fun_body_multiline : local_stmts_multiline` — so one entry
 * covers all of them, in every version. `local_stmt_singleline` is the other
 * body form: a single-line function, and a v5 switch arm.
 */
const SCOPE_RULES = new Set([
  "Local_stmts_multilineContext",
  "Local_stmt_singlelineContext",
]);

/** The contents of the LAST statement line of an indented block. */
function lastContents(node: any): any[] | null {
  const multi = node?.local_stmts_multiline?.()
    ?? node?.fun_body_multiline?.()?.local_stmts_multiline?.();
  const lines = multi?.local_stmts_list?.()?.local_stmt_multiline?.();
  return lines?.[lines.length - 1]?.local_stmt_content?.() ?? null;
}

/**
 * The number of elements in the `[ ... ]` list a body ENDS with, or null when
 * it ends with anything else.
 *
 * Duck-typed down every body shape — `f() => [a, b]`, an indented block whose
 * last line is `[a, b]`, and an `if` whose BRANCHES each end in one — because
 * they share no rule. The third is not an exotic case: TradingView's own v4
 * drawings page ends `pivots()` with
 *
 *     if isFound and length * 2 <= bar_index
 *         [bar_index[length], p]
 *     else
 *         [int(na), float(na)]
 *
 * and an `if` in value position evaluates to whichever branch runs, so its
 * arity is the branches'. The first branch that answers decides — Pine requires
 * them to agree, and disagreeing is the callee's error rather than this pass's.
 */
function tupleArityOfContents(contents: any[] | null): number | null {
  const last = contents?.[contents.length - 1];
  if (!last) return null;

  const list = last.arith_exprs?.();
  if (list) return list.arith_expr?.().length ?? null;

  // A body that ENDS with a tuple declaration returns that tuple: TradingView v4 ran
  // `getBB(pos) => [m, u, l] = bb(close[pos], len, mult)` then `[a, b, c] = getBB(0)`
  // (errors stream 6333bc9c0b, f0e42fb444, 7159a65898, 5c7dfc38d4).
  const defs = last.var_defs?.() ?? last.var_def?.()?.var_defs?.();
  const ids = defs?.ids_array?.()?.id?.();
  if (ids?.length) return ids.length;

  // `local_stmt_content` reaches if_expr through the transparent `arith_expr`
  // wrapper; `global_stmt_content` names it directly.
  const conditional = last.if_expr?.() ?? last.arith_expr?.()?.if_expr?.();
  return conditional ? tupleArityOfIf(conditional) : null;
}

function tupleArityOfIf(node: any): number | null {
  for (const block of node.stmts_block?.() ?? []) {
    const arity = tupleArityOfContents(lastContents(block));
    if (arity !== null) return arity;
  }
  // v4's `else if` puts another if_expr where the else block would be.
  const chained = node.if_expr?.();
  return chained ? tupleArityOfIf(chained) : null;
}

/**
 * Could the body end in a tuple? True for a `[ … ]` list, for a call or a
 * method call in last position (whatever it returns is not visible here), and
 * for an `if` or `switch` any of whose branches could. False only when every
 * way out is plainly a single value — the case a `[a, b] = f()` can be refused
 * for with certainty.
 */
function mayReturnTupleContents(contents: any[] | null): boolean {
  const last = contents?.[contents.length - 1];
  if (!last) return false;
  if (last.arith_exprs?.()) return true;
  const conditional = last.if_expr?.() ?? last.arith_expr?.()?.if_expr?.();
  if (conditional) return mayReturnTupleIf(conditional);
  const sw = last.switch_expr?.() ?? last.arith_expr?.()?.switch_expr?.();
  if (sw) {
    return (sw.switch_body?.()?.switch_case?.() ?? []).some((c: any) => {
      const single = c.local_stmt_singleline?.()?.local_stmt_content?.();
      return single ? mayReturnTupleContents(single) : mayReturnTupleContents(lastContents(c.stmts_block?.()));
    });
  }
  const callsSomething = (n: any): boolean => {
    if (!n) return false;
    const kind = n.constructor?.name;
    if (kind === "Fun_callContext") return true;
    if (kind === "Call_suffixContext" && n.LPAR?.()) return true;
    for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) if (callsSomething(n.getChild(i))) return true;
    return false;
  };
  return callsSomething(last);
}

/**
 * The width of each way out of an `if` or `switch` that initialises a tuple:
 * the length of a `[ … ]` it ends in, 1 for a plain expression with no call
 * in it, and null where the width is not visible here (a call, a loop, a
 * statement). Nested conditionals contribute their own branches.
 */
export function branchTupleWidths(node: any): Array<number | null> {
  const widths: Array<number | null> = [];
  const ofContents = (contents: any[] | null) => {
    const last = contents?.[contents.length - 1];
    if (!last) return;
    const list = last.arith_exprs?.();
    if (list) { widths.push(list.arith_expr?.().length ?? null); return; }
    const expr = last.arith_expr?.();
    const inner = expr?.if_expr?.() ?? expr?.switch_expr?.();
    if (inner) { widths.push(...branchTupleWidths(inner)); return; }
    widths.push(expr?.ternary_expr?.() && !mayReturnTupleContents(contents) ? 1 : null);
  };
  if (node.switch_body) {
    for (const c of node.switch_body()?.switch_case?.() ?? []) {
      const single = c.local_stmt_singleline?.()?.local_stmt_content?.();
      ofContents(single ?? lastContents(c.stmts_block?.()));
    }
    return widths;
  }
  for (const block of node.stmts_block?.() ?? []) ofContents(lastContents(block));
  const chained = node.if_expr?.();
  if (chained) widths.push(...branchTupleWidths(chained));
  return widths;
}

function mayReturnTupleIf(node: any): boolean {
  for (const block of node.stmts_block?.() ?? []) {
    if (mayReturnTupleContents(lastContents(block))) return true;
  }
  const chained = node.if_expr?.();
  return chained ? mayReturnTupleIf(chained) : false;
}

function mayReturnTupleBody(node: any): boolean {
  const single =
    node.fun_body_singleline?.()?.local_stmt_singleline?.()?.local_stmt_content?.();
  if (single) return mayReturnTupleContents(single);
  return mayReturnTupleContents(lastContents(node.fun_body_multiline?.()));
}

/** Does the body end in an `if` or `switch` block (whose value is the function's)? */
function bodyEndsInConditional(node: any): boolean {
  const single =
    node.fun_body_singleline?.()?.local_stmt_singleline?.()?.local_stmt_content?.();
  const contents = single ?? lastContents(node.fun_body_multiline?.());
  const last = contents?.[contents.length - 1];
  if (!last) return false;
  return !!(last.if_expr?.() ?? last.arith_expr?.()?.if_expr?.() ?? last.switch_expr?.() ?? last.arith_expr?.()?.switch_expr?.());
}

function tupleArityOfBody(node: any): number | null {
  const single =
    node.fun_body_singleline?.()?.local_stmt_singleline?.()?.local_stmt_content?.();
  if (single) return tupleArityOfContents(single);
  return tupleArityOfContents(lastContents(node.fun_body_multiline?.()));
}

/**
 * The type a declaration STATES — `float x = na`, `array<float> a = …`.
 *
 * v5 spells it `field_type`, which carries the type arguments with it; v4 has
 * only `type_name`. Written out rather than inferred, so it wins over anything
 * the initialiser might suggest.
 */
function declaredTypeOf(node: any): string | null {
  const text = (node.field_type?.() ?? node.type_name?.())?.getText();
  return text || null;
}

/** The type of a `Type.new(…)` / `input.int(…)` style call, or null. */
function typeOfCall(callee: string): string | null {
  // `input.int(20, "Samples")` is an int, and the rest of the family follows
  // its own name. `input.source` is a series float.
  const INPUTS: Record<string, string> = {
    "input.int": "int", "input.float": "float", "input.bool": "bool",
    "input.string": "string", "input.color": "color", "input.source": "float",
    "input.price": "float", "input.time": "int", "input.timeframe": "string",
    "input.symbol": "string", "input.session": "string", "input.text_area": "string",
  };
  if (INPUTS[callee]) return INPUTS[callee];

  // `Point.new(…)` — a user type's constructor. The `.new` suffix is what
  // identifies it; the root is the type. A built-in `label.new` names a
  // built-in type, which is equally the answer.
  const dot = callee.lastIndexOf(".");
  if (dot > 0 && callee.slice(dot + 1) === "new") return callee.slice(0, dot);
  return null;
}

/**
 * The type of an EXPRESSION, where it is provable, or null.
 *
 * Literals and a handful of calls, and nothing else — no arithmetic, no
 * ternaries, no reads of other variables. Each of those would need a promotion
 * rule (`int + float` is a float) that this pass has no business owning, and
 * being absent is a safe answer here where being wrong is not.
 */
function inferredTypeOf(node: any): string | null {
  if (!node) return null;
  const kind = ruleName(node);

  if (kind === "Num_literalContext") {
    return node.INT_LITERAL?.() ? "int" : "float";
  }
  if (kind === "Other_literalContext") {
    if (node.BOOL_LITERAL?.()) return "bool";
    if (node.STR_LITERAL?.()) return "string";
    if (node.COLOR_LITERAL?.()) return "color";
    return null;
  }
  if (kind === "Fun_callContext") {
    // A chained call's type is the last link's, which this pass does not model.
    if (node.call_suffix?.()?.length) return null;
    return typeOfCall(textOf(node.id?.()));
  }
  if (kind === "IdContext") {
    // `color.white` and its sixteen siblings. A namespace read is the only
    // bare identifier whose type is spelled in its own name.
    return textOf(node).startsWith("color.") ? "color" : null;
  }

  // `c ? "a" : "b"`: a string when both branches are provably strings (TradingView: `series string`).
  if (kind === "Ternary_exprContext") {
    const branches = node.ternary_expr?.();
    if (Array.isArray(branches) && branches.length === 2) {
      return inferredTypeOf(branches[0]) === "string" && inferredTypeOf(branches[1]) === "string" ? "string" : null;
    }
  }

  // Single-child wrapper rules (arith_expr → ternary_expr → … → atom): descend
  // so the classification survives the chain, exactly as isStaticallyBool does.
  const kids = children(node).filter(c => typeof c?.getChildCount === "function");
  return kids.length === 1 ? inferredTypeOf(kids[0]) : null;
}

function spanOf(node: any): Span | null {
  const start = node?.start?.tokenIndex;
  const stop = node?.stop?.tokenIndex;
  return typeof start === "number" && typeof stop === "number" ? { start, stop } : null;
}

function positionOf(node: any): Declaration {
  return { line: node?.start?.line ?? 0, column: node?.start?.column ?? 0 };
}

/**
 * Is this expression statically known to be a boolean?
 *
 * Deliberately conservative — it answers "provably bool", not "possibly bool".
 * A false negative is caught by the runtime backstop in the arithmetic
 * helpers; a false positive would reject valid code.
 */
export function isStaticallyBool(node: any, booleans: ReadonlySet<string>): boolean {
  if (!node) return false;
  const kind = ruleName(node);

  // true / false literal
  if (kind === "Other_literalContext" && typeof node.BOOL_LITERAL === "function" && node.BOOL_LITERAL()) {
    return true;
  }

  // Comparison and equality yield bool when an operator is actually present.
  if (kind === "Eq_exprContext" && node.cmp_expr?.().length > 1) return true;
  if (kind === "Cmp_exprContext" && node.add_expr?.().length > 1) return true;

  // and / or / not
  if (kind === "Or_exprContext" && node.and_expr?.().length > 1) return true;
  if (kind === "And_exprContext" && node.eq_expr?.().length > 1) return true;
  if (kind === "Unary_exprContext" && typeof node.NOT === "function" && node.NOT()) return true;

  // A bare identifier previously bound to a boolean.
  if (kind === "IdContext") return booleans.has(textOf(node));

  // Single-child wrapper rules (arith_expr → ternary_expr → or_expr → ...):
  // descend so the classification survives the chain.
  const kids = children(node).filter(c => typeof c?.getChildCount === "function");
  if (kids.length === 1) return isStaticallyBool(kids[0], booleans);

  // atom wrapping a parenthesised expression or an id
  if (kind === "AtomContext") {
    for (const kid of kids) {
      if (isStaticallyBool(kid, booleans)) return true;
    }
  }

  return false;
}

class Collector {
  /** Depth of function bodies currently being walked. */
  private fnDepth = 0;
  readonly declared = new Map<string, Declaration>();
  readonly mutated = new Set<string>();
  readonly booleans = new Set<string>();
  /**
   * Names some binding gives a value that is not provably bool: a typed `float b`,
   * a `for b = 0 to 3` counter, a destructured `[b, c] = f()`, a parameter. Pine
   * lets sibling blocks reuse a name, so one block's `bool b` says nothing about
   * another's `b`, and such a name is left out of `booleans` (TradingView compiles
   * both forms; prod-errors 2026-12).
   */
  readonly notBool = new Set<string>();
  /** Every static type a name's declarations give it, anywhere ("?" when not provable). */
  readonly typesSeen = new Map<string, Set<string>>();
  readonly functions = new Set<string>();
  readonly bound = new Set<string>();
  readonly functionScoped = new Set<string>();
  readonly scopesOf = new Map<string, Array<Span | null>>();
  readonly tupleArity = new Map<string, number>();
  readonly mayReturnTuple = new Set<string>();
  readonly conditionalTupleFunctions = new Set<string>();
  readonly staticTypes = new Map<string, string>();
  readonly inits = new Map<string, any>();
  readonly constInits = new Map<string, any>();
  readonly assignments: Assignment[] = [];
  /** Conditions of the if/switch blocks open here, outermost first. */
  private condStack: any[] = [];
  private loopDepth = 0;
  readonly constDecls = new Map<string, ConstIntDecl[]>();
  readonly constAssigns = new Map<string, ConstIntAssign[]>();

  /** The local scopes currently open, innermost last. */
  private scopeStack: Array<Span | null> = [];

  /** Records that `name` is bound in whatever scope is open here. */
  readonly values = new Set<string>();
  private inFunctionName = false;
  private record(name: string): void {
    if (!this.inFunctionName) this.values.add(name);
    const scope = this.scopeStack.length ? this.scopeStack[this.scopeStack.length - 1] : null;
    const list = this.scopesOf.get(name);
    if (list) list.push(scope);
    else this.scopesOf.set(name, [scope]);
  }

  walk(node: any): void {
    if (!node) return;
    const kind = ruleName(node);

    if (kind === "If_exprContext" || kind === "Switch_exprContext" || kind === "Switch_caseContext") {
      const cond = node.ternary_expr?.();
      if (cond) this.condStack.push(cond);
      for (const child of children(node)) this.walk(child);
      if (cond) this.condStack.pop();
      return;
    }
    if (kind === "For_exprContext" || kind === "While_exprContext" || kind === "For_in_exprContext") {
      this.loopDepth++;
      try { this.walkKind(node, kind); } finally { this.loopDepth--; }
      return;
    }
    this.walkKind(node, kind);
  }

  private walkKind(node: any, kind: string): void {
    if (SCOPE_RULES.has(kind)) {
      this.scopeStack.push(spanOf(node));
      for (const child of children(node)) this.walk(child);
      this.scopeStack.pop();
      return;
    }

    switch (kind) {
      case "Fun_def_singlelineContext":
      case "Fun_def_multilineContext": {
        const name = textOf(node.id?.());
        if (name) {
          this.functions.add(name);
          this.bound.add(name);
          this.inFunctionName = true;
          this.record(name);
          this.inFunctionName = false;
          const arity = tupleArityOfBody(node);
          if (arity !== null) this.tupleArity.set(name, arity);
          if (mayReturnTupleBody(node)) this.mayReturnTuple.add(name);
        }

        // Parameters belong to the FUNCTION, not to the scope its declaration
        // sits in: without a scope of their own they would read as visible
        // script-wide. The span is the whole `fun_def` rather than just the
        // body, because `fun_head` is lexically OUTSIDE the body and the
        // parameter list is itself a read of every parameter — scoping them to
        // the body alone rejected the declaration site of 129 published
        // scripts, the first parameter of the first function in each.
        this.scopeStack.push(spanOf(node));
        // Parameters are bound inside the body; record them so a reference to a
        // parameter is never mistaken for a forward reference to a global.
        //
        // Two shapes, because v5 gave parameters types and defaults:
        //
        //   v1-v4   fun_head : LPAR ( id ( COMMA id )* )? RPAR
        //   v5      fun_head : LPAR ( fun_param ( COMMA fun_param )* )? RPAR
        //
        // Reading only `head.id()` therefore found NOTHING at v5, so every
        // parameter looked unbound — which took `self` in a method body with
        // it, and a method's whole job is to read `self.field`.
        const head = node.fun_head?.();
        const params = head?.fun_param?.()?.map((p: any) => p.id?.()) ?? head?.id?.() ?? [];
        if (name && params.length > 0 && bodyEndsInConditional(node)) this.conditionalTupleFunctions.add(name);
        for (const p of params) {
          const name = textOf(p);
          if (!name) continue;
          this.bound.add(name);
          this.functionScoped.add(name);
          this.record(name);
          this.notBool.add(name);
        }

        // Walk the body with fnDepth raised so its LOCAL declarations are not
        // recorded as script-scope. A function named md() whose body declares a
        // local `md` must not make an earlier md(...) call look like a forward
        // reference to that local.
        this.fnDepth++;
        for (const child of children(node)) this.walk(child);
        this.fnDepth--;
        this.scopeStack.pop();
        return;
      }

      case "Var_defContext": {
        const name = textOf(node.id?.());
        if (name) {
          this.bound.add(name);
          this.record(name);
          // Only script-scope declarations participate in forward-reference
          // checks; a function-local binding is invisible outside its body.
          if (this.fnDepth === 0 && !this.declared.has(name)) {
            this.declared.set(name, positionOf(node));
          }
          if (this.fnDepth > 0) this.functionScoped.add(name);
          // Script scope only — see the note on `booleans` above.
          const declared = declaredTypeOf(node);
          // An untyped `x = na` has no type yet: a later `x := true` still makes it a bool.
          const init = node.arith_expr?.();
          if (declared ? declared !== "bool" : init?.getText?.() !== "na" && !isStaticallyBool(init, this.booleans)) this.notBool.add(name);
          if (declared || init?.getText?.() !== "na") {
            const seen = this.typesSeen.get(name) ?? new Set<string>();
            seen.add(declared ?? inferredTypeOf(init) ?? "?");
            this.typesSeen.set(name, seen);
          }
          if (this.fnDepth === 0 && isStaticallyBool(node.arith_expr?.(), this.booleans)) {
            this.booleans.add(name);
          }
          if (this.fnDepth === 0 && !this.inits.has(name) && node.getChild?.(0) === node.id?.()) {
            this.inits.set(name, node.arith_expr?.());
          }
          // A `for i = 0 to n` counter is a Var_def too, and changes every iteration: never a constant.
          const loopVar = /For/.test(node.parentCtx?.constructor?.name ?? "") || /For/.test(node.parent?.constructor?.name ?? "");
          if (this.fnDepth === 0 && !loopVar && !this.constInits.has(name) && !node.decl_mod?.()) {
            const qual = node.type_qual?.()?.getText?.();
            const type = declaredTypeOf(node);
            if ((!qual || qual === "const") && (!type || type === "int" || type === "float")) this.constInits.set(name, node.arith_expr?.());
          }
          if (!loopVar && init) {
            const list = this.constDecls.get(name) ?? [];
            list.push({
              init,
              scope: this.scopeStack.length ? this.scopeStack[this.scopeStack.length - 1] : null,
              mod: node.decl_mod?.()?.getText?.(),
              qual: node.type_qual?.()?.getText?.(),
              type: declared,
            });
            this.constDecls.set(name, list);
          }
          if (this.fnDepth === 0 && !this.staticTypes.has(name)) {
            // Declared beats inferred: `float x = 1` is a float, whatever the
            // literal says.
            const type = declaredTypeOf(node) ?? inferredTypeOf(node.arith_expr?.());
            if (type) this.staticTypes.set(name, type);
          }
        }
        break;
      }

      case "Var_defsContext": {
        // Destructuring: [a, b] = f()
        for (const id of node.ids_array?.()?.id?.() ?? []) {
          const name = textOf(id);
          if (!name) continue;
          this.bound.add(name);
          this.record(name);
          if (this.fnDepth === 0 && !this.declared.has(name)) {
            this.declared.set(name, positionOf(node));
          }
          // A destructured LOCAL, as a `var_def` local is: its name says nothing
          // about the position of a same-named global declared later.
          if (this.fnDepth > 0) this.functionScoped.add(name);
          this.notBool.add(name);
          // Its type is the tuple element's, not provable here: a block's
          // `int p3 = 40` must not make a global `[.., p3] = request.security(..)`
          // (a bool) read as an int (TradingView compiles `p3 and p4`, 2026-12).
          const seen = this.typesSeen.get(name) ?? new Set<string>();
          seen.add("?");
          this.typesSeen.set(name, seen);
        }
        break;
      }

      case "For_in_exprContext": {
        // `for item in xs` and `for [i, item] in xs` bind their loop variables
        // for the body's lifetime. Without this they look undeclared, and v1's
        // `checkUndeclaredRead` rejects the loop body outright — the variable
        // that the loop exists to produce being the one name it cannot read.
        //
        // v5-only: no earlier grammar has this rule, so the case never fires
        // there. Recorded as function-scoped for the same reason a parameter
        // is — the binding is local to the block, so it must not be mistaken
        // for a script-scope declaration of the same name.
        const ids = node.ids_array?.()?.id?.() ?? [node.id?.()];
        for (const id of ids) {
          const name = textOf(id);
          if (!name) continue;
          this.bound.add(name);
          this.functionScoped.add(name);
          this.record(name);
        }
        break;
      }

      case "Var_assignContext": {
        const name = textOf(node.id?.());
        if (name) {
          const list = this.constAssigns.get(name) ?? [];
          list.push({
            init: node.arith_expr?.(),
            scope: this.scopeStack.length ? this.scopeStack[this.scopeStack.length - 1] : null,
            at: node.start?.tokenIndex ?? -1,
            plain: !node.compound_assign_op?.(),
            op: node.compound_assign_op?.()?.getText?.() ?? ":=",
          });
          this.constAssigns.set(name, list);
          this.bound.add(name);
          if (this.fnDepth > 0) {
            // A function-local ':=' says nothing about a same-named global —
            // see the note on `mutated` above.
            this.functionScoped.add(name);
            break;
          }
          this.mutated.add(name);
          this.assignments.push({
            name, value: node.arith_expr?.(), conditions: [...this.condStack],
            inLoop: this.loopDepth > 0, compound: !!node.compound_assign_op?.(),
          });
          // A variable assigned a boolean is a boolean from then on.
          if (isStaticallyBool(node.arith_expr?.(), this.booleans)) this.booleans.add(name);
        }
        break;
      }
    }

    for (const child of children(node)) this.walk(child);
  }
}

export function analyseScopes(tree: ParseTree | ParserRuleContext): ScopeInfo {
  const c = new Collector();
  c.walk(tree);
  return {
    declared: c.declared,
    mutated: c.mutated,
    booleans: new Set([...c.booleans].filter(n => !c.notBool.has(n))),
    fallthroughBooleans: new Set(c.booleans),
    ambiguousTypes: new Set([...c.typesSeen].filter(([, t]) => t.size > 1).map(([n]) => n)),
    functions: c.functions,
    bound: c.bound,
    values: c.values,
    functionScoped: c.functionScoped,
    scopesOf: c.scopesOf,
    tupleArity: c.tupleArity,
    mayReturnTuple: c.mayReturnTuple,
    conditionalTupleFunctions: c.conditionalTupleFunctions,
    staticTypes: c.staticTypes,
    inits: c.inits,
    constInits: c.constInits,
    assignments: c.assignments,
    constDecls: c.constDecls,
    constAssigns: c.constAssigns,
  };
}
