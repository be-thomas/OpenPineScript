/**
 * Pine Script v2 → JavaScript emitter.
 *
 * v2 inherits every line of emit logic from v1 and adds exactly one thing:
 * reassignment with ':='.
 *
 * The operator is a v2 GRAMMAR addition (PineV2Lexer.g4 declares the token,
 * PineV2Parser.g4 the rule), so v1 rejects `x := 1` as a syntax error — its
 * grammar has never heard of the token. There is no "reassignment is not
 * allowed in v1" guard anywhere, because v1 cannot reach one.
 *
 * SCOPE is the part a grammar cannot express, and the documented rule is a
 * DECLARATION rule, not a scope one:
 *
 *   "Pine now supports mutable variables! Use the ':=' operator to assign a new
 *    value to a variable that has already been defined."
 *      — TradingView release notes, Pine v2
 *   "A variable must be declared before you can set a value for it."
 *      — Expressions, declarations and statements (v3 manual, which documents
 *        ':=' as requiring only //@version=2)
 *
 * Neither source restricts ':=' by scope, and the corpus agrees: two published
 * //@version=2 scripts reassign at script scope —
 *
 *     longStopPrice = 0.0                          gap_down_reversal_strategy
 *     longStopPrice := if (strategy.position_size > 0)
 *
 *     if crossunder(corVix, -.1) or ...            VIX_bonds_strategy
 *         signal1 := -100
 *
 * An earlier version of this file restricted ':=' to for-loop accumulators and
 * rejected both. That restriction was inferred, not sourced, and it was wrong:
 * TradingView compiled and published these scripts. What is enforced now is the
 * rule the documentation actually states — assign only to a name that was
 * declared.
 *
 * v3 inherits this guard unchanged. ':=' scope was never a v1→v2→v3 delta.
 *
 * ⚠ See the sourcing note in grammar/v2/PineV2Lexer.g4 on why ':=' is placed at v2
 * rather than v1. If that turns out to be wrong, this class moves to v1 wholesale.
 */
import type { ParseTree, ParserRuleContext } from "antlr4ng";
import type { PineVersion } from "../common/version";
import { V1ToJsVisitor, isRule } from "../v1/ToJsVisitor";
import {
  Var_assignContext,
  Global_stmt_contentContext,
  Local_stmt_contentContext,
} from "../../parser/v2/generated/PineV2Parser";
export type { Local_stmt_contentContext };

/** Anything carrying a source position (see the v1 base for why it is structural). */
interface SourceLocated {
  start?: { line: number; column: number } | null;
}

export const SHADOW_BLOCKS = ["Local_stmts_multilineContext", "Fun_body_singlelineContext"];

/** `findOuterDeclaration`'s lookup: declarations and `:=` targets by name, with their enclosing blocks (outermost first). */
export interface ShadowIndex {
  root: any;
  decls: Map<string, Array<{ node: any; blocks: any[] }>>;
  assigns: Map<string, Array<{ node: any; blocks: any[] }>>;
}

export class V2ToJsVisitor extends V1ToJsVisitor {
  protected override readonly version: PineVersion = 2;

  // `scopes` and the pass that fills it moved to v1 when `Undeclared
  // identifier` did: the check has to behave identically at both versions. v2's
  // own use of it is ':=', which needs to know whether a name is bound ANYWHERE
  // — forward references are still legal here, so a "seen so far" set would
  // reject valid code.


  /**
   * ':=' assigns to a variable "that has already been defined". Assigning to a
   * name that is never declared is the `Undeclared identifier` error, which is
   * how `if x==1 / y := 2` fails on TradingView.
   *
   * Scope is deliberately NOT checked — see the sourcing note at the top of this
   * file. POSITION is not checked here either: forward references are legal in
   * v2, and v3 rejects them through `enforceNoForwardReference`, which already
   * sees this id because `visitVar_assign` visits it.
   */
  protected enforceDeclaredBeforeReassignment(ctx: Var_assignContext): void {
    const name = ctx.id().getText();

    // A parameter cannot be reassigned (TradingView, vprobe-plots3-2026-12 intr-v2..v6; the wording differs per version).
    // ...unless a block inside the function declared its own `name`, which the assignment then targets
    // (TradingView compiles `profitTargets = ""` then `profitTargets += t` in a loop body of a function whose
    // parameter is `float[] profitTargets`; probes _probes/r3a-2026-12/e1 l-shadowparam).
    if (this.fnParams[this.fnParams.length - 1]?.has(name) && !this.localShadowsParameter(name, ctx.id())) {
      const text = this.version <= 3 ? `Function arguments can't be mutable (\`${name}\`).`
        : this.version === 4 ? `Function arguments cannot be mutable ('${name}').`
        : this.version === 5 ? `Function arguments cannot be mutable ('${name}')`
        : `Function arguments cannot be mutable ("${name}")`;
      throw this.err(ctx, text);
    }

    // Inside a function body, the target may be a parameter or a local, neither
    // of which is a script-scope declaration. `bound` is the right question there.
    //
    // At script scope it is the WRONG question: `bound` also contains every
    // function parameter and local in the file, so
    //
    //     f(x) => x + 1
    //     x := 2            // no script-scope 'x' exists
    //
    // passed because some function happened to bind `x`. TradingView reports
    // `Undeclared identifier`. Script scope asks `declared`, which the analysis
    // pass already restricts to fnDepth 0.
    const known = this.fnDepth > 0
      ? this.scopes.bound.has(name)
      : this.scopes.declared.has(name);
    if (known) return;

    // Name the operator the script actually used. v4 admits `+=` and its four
    // siblings through this same rule, and reporting ':=' for a `+=` sends the
    // reader looking for a line that is not there.
    const operator = (ctx as any).getChild(1)?.getText() ?? ":=";

    throw this.err(
      ctx,
      `'${name}' is not declared, so it cannot be assigned with '${operator}'. ` +
      `Declare it first (e.g. '${name} = 0.0').`
    );
  }

  /** Whether a block declaration of `name` inside the function encloses `idNode` (two scopes of `name` hold it). */
  private localShadowsParameter(name: string, idNode: any): boolean {
    const at = idNode?.start?.tokenIndex ?? -1;
    const holding = this.scopes.scopesOf.get(name)?.filter(sp => sp !== null && at >= sp.start && at <= sp.stop) ?? [];
    return holding.length >= 2;
  }

  /**
   * v2: `m = 0.0` then `m := close > open ? 1 : -1` is "Variable `m` is already declared with float type."
   * (TradingView, vprobe-open-2026-12 ra_tern_v2, e5_mutd_v2); `m := 1` compiles (ra_int_v2) and v3/v4
   * accept both. vprobe-open2 (d) widened it: the branches may be int-typed names (`close > open ? i : -1`, i = 1),
   * and the variable may be declared from a call to a function returning a float literal (`f() => 0.0`).
   * A series initialiser (`m = close`) and any non-ternary int expression compile; series-int branches and
   * nested ternaries were not probed and stay accepted.
   */
  protected enforceNoIntTernaryIntoFloat(ctx: Var_assignContext): void {
    if (this.version !== 2 || this.fnDepth > 0 || (ctx as any).getChild(1)?.getText() !== ":=") return;
    const name = ctx.id().getText();
    const init = this.scopes.inits.get(name);
    if (!init || !this.isNonSeriesFloatInit(init, ctx)) return;
    const branches = (ctx.arith_expr() as any)?.ternary_expr?.()?.ternary_expr?.() ?? [];
    if (Array.isArray(branches) && branches.length === 2 && branches.every((b: any) => this.isIntTypedBranch(b.getText()))) {
      throw this.err(ctx, `Variable \`${name}\` is already declared with float type.`);
    }
  }

  private static readonly FLOAT_LITERAL = /^[-+]?(\d+\.\d*|\.\d+)$/;

  /** A float literal, or a call to a user function whose single-line body is one. */
  private isNonSeriesFloatInit(init: ParseTree, ctx: ParseTree): boolean {
    const text = init.getText();
    if (V2ToJsVisitor.FLOAT_LITERAL.test(text)) return true;
    const call = /^([A-Za-z_]\w*)\(.*\)$/.exec(text);
    if (!call || !this.userFunctions.has(call[1])) return false;
    let root: any = ctx;
    while (root.parent) root = root.parent;
    let body: string | null = null;
    const walk = (n: any): void => {
      if (!n || body !== null) return;
      if (isRule(n, "Fun_def_singlelineContext") && n.id?.()?.getText?.() === call[1]) {
        body = n.fun_body_singleline?.()?.getText?.() ?? null;
        return;
      }
      const count = n.getChildCount?.() ?? 0;
      for (let k = 0; k < count; k++) walk(n.getChild(k));
    };
    walk(root);
    return body !== null && V2ToJsVisitor.FLOAT_LITERAL.test(body);
  }

  /** An int literal, or a name whose script-scope initialiser is one. */
  private isIntTypedBranch(text: string): boolean {
    if (/^[-+]?\d+$/.test(text)) return true;
    const init = /^[A-Za-z_]\w*$/.test(text) ? this.scopes.inits.get(text) : null;
    return !!init && /^[-+]?\d+$/.test(init.getText());
  }

  /** Handle: x := 1 */
  visitVar_assign(ctx: Var_assignContext): string {
    this.enforceDeclaredBeforeReassignment(ctx);
    this.enforceNoIntTernaryIntoFloat(ctx);
    const name = this.visit(ctx.id());
    const value = this.stringNaValue(ctx) ?? this.visit(ctx.arith_expr());
    // No 'let' — this updates the existing binding in the enclosing scope.
    // ctx.new_var() overwrites the current bar's slot and returns the Series, so
    // repeated assignment within one bar still yields exactly one history entry.
    return `${name} = ctx.new_var("${this.seriesKey(name)}", ${value})`;
  }

  /**
   * `s := na` on a string variable holds the empty string, v4 to v6, like `string s = na` (TradingView, vprobe-final1-2026-12 sn/:
   * `s + "x"` is `x`, `str.length(s)` 0, `str.tostring(s)` empty). An `na` in a branch of the assigned expression
   * counts too. Null when this is not such an assignment.
   */
  protected stringNaValue(ctx: Var_assignContext): string | null {
    if (this.version < 4 || (ctx as any).compound_assign_op?.()) return null;
    const name = ctx.id().getText();
    if (!this.isStringTarget(name)) return null;
    const rhs = ctx.arith_expr();
    if (rhs.getText() === "na") return '""';
    if (!/\bna\b/.test(rhs.getText())) return null;
    return `((v) => (typeof v === "number" && Number.isNaN(v) ? "" : v))(${this.visit(rhs)})`;
  }

  /** A script-scope name declared or inferred `string`, or a function local declared so (and only once). */
  protected isStringTarget(name: string): boolean {
    if (this.scopes.staticTypes.get(name) === "string" && !this.scopes.functionScoped.has(name)) return true;
    return this.localStrings.has(name) && this.scopes.scopesOf.get(name)?.length === 1;
  }

  /** Function-local names declared with the `string` type. */
  protected readonly localStrings = new Set<string>();

  /**
   * v2's global_stmt_content / local_stmt_content gained a `var_assign`
   * alternative, so the statement dispatcher has to route it. Everything else
   * falls through to the inherited implementation.
   */
  protected override visitContent(
    ctx: Global_stmt_contentContext | Local_stmt_contentContext,
  ): string {
    if (ctx.var_assign()) return this.visit(ctx.var_assign()!);
    return super.visitContent(ctx as any);
  }

  /**
   * ':=' is a binding form too, so a function body ending in one returns the
   * reassigned variable. v1 only knows about '='.
   */
  protected override trailingValueName(content: Local_stmt_contentContext): string | null {
    const assign = content.var_assign();
    if (assign) return this.visit(assign.id());
    return super.trailingValueName(content as any);
  }

  // ── No ':='-mutated variable as a security() argument ────────────────────

  /**
   * Its value at HTF evaluation time is not the value the chart context holds. TradingView refuses it at
   * v2 to v4 (vprobe-open-2026-12 e5_mutd2_v2/v3, e5_mutf2_v2/v3, e5_mutd_v4, e5_mutf_v4), and also a call
   * to a function whose body reads one. A function's OWN mutable local is the documented workaround and
   * stays allowed (e5_mutloc_v2..v4).
   */
  protected enforceNoMutableSecurityArg(args: ParseTree | null, ctx: SourceLocated): void {
    if (!args) return;
    for (const name of this.scopes.mutated) {
      // v2 to v4 refuse the name anywhere in the argument tree, call arguments and `[]` history included
      // (vprobe-open2 ma_sma, ma_fnarg, ma_nz). v5's security_lower_tf only restricts DIRECT references.
      const hit = this.version < 5
        ? this.referencesIdentifier(args, name, { skipCallees: true })
        : this.referencesIdentifier(args, name, { skipCalls: true });
      if (hit) throw this.err(this.statementOf(ctx), this.mutableSecurityMessage(name, false));
    }
    if (this.version < 5 && this.readsMutableGlobalViaGlobals(args)) {
      throw this.err(this.statementOf(ctx), this.mutableSecurityMessage("", false));
    }
    if (this.version < 5 && this.callsMutableReadingFunction(args)) {
      throw this.err(this.statementOf(ctx), this.mutableSecurityMessage("", true));
    }
    // A call inside a user function reading the function's own `:=` local, or a local computed from one: v4 refuses
    // it (TradingView vprobe-secfn-2026-12 b1-out sf_A_v4, sf_B_v4: `g = e - close` with `e :=`, then
    // `security(syminfo.tickerid, rz, g)`, refused at the security statement). v2 and v3 accept it and read the
    // local's declaration (see `collectInlinableLocals`).
    if (this.version === 4 && this.readsMutatedLocal(args, true)) {
      throw this.err(this.statementOf(ctx), this.mutableSecurityMessage("", false));
    }
  }

  /** TradingView reports the mutable-argument refusal at the start of the enclosing statement (vprobe-open2 (a)). */
  protected statementOf(ctx: SourceLocated): SourceLocated {
    let node: any = ctx;
    while (node) {
      if (isRule(node, "Global_stmt_contentContext") || isRule(node, "Local_stmt_contentContext")) return node;
      node = node.parent;
    }
    return ctx;
  }

  /** TradingView's text at v2 and v3 for both forms (v4 words it by its own override). */
  protected mutableSecurityMessage(_name: string, _viaFunction: boolean): string {
    return "Cannot use mutable variable as an argument for security function!";
  }

  /** Does `node` call a user function whose body (transitively) reads a script-scope mutable variable? */
  protected callsMutableReadingFunction(node: ParseTree): boolean {
    if (isRule(node, "Fun_callContext")) {
      const callee = this.userCallee(node);
      if (callee && this.mutableReadingFunctions.has(callee)) return true;
    }
    const count = node.getChildCount();
    for (let i = 0; i < count; i++) {
      const child = node.getChild(i);
      if (child && this.callsMutableReadingFunction(child)) return true;
    }
    return false;
  }

  /**
   * Does this security-family call carry the mutable-argument restriction?
   *
   * A seam, because v5 splits the family: `request.security_lower_tf` keeps the
   * rule and `request.security` loses it. Answering here rather than in
   * `emitSecurity` keeps the walk in one place.
   */
  protected securityRestrictsMutableArgs(_ctx: ParserRuleContext): boolean {
    return true;
  }

  /** The part of a security-family call the mutable-argument rule reads: every argument here. */
  protected securityMutableArgScope(ctx: ParserRuleContext): ParseTree | null {
    return (ctx as any).fun_actual_args();
  }

  protected override emitSecurity(ctx: any): string {
    if (this.securityRestrictsMutableArgs(ctx))
      this.enforceNoMutableSecurityArg(this.securityMutableArgScope(ctx), ctx);
    return super.emitSecurity(ctx);
  }

  // ── Block-local declarations ─────────────────────────────────────────────

  /**
   * `z = 5` in an `if` block over a script-level `z` declares a new local there: the outer `z` keeps its value.
   * TradingView v2 (_probes/r4e2-2026-12/v2shadow a, _probes/r4s2-2026-12/shadow b): `z = 1` / `if close > 0` /
   * `z = 5` plots 1; `up = false` / `if close > open` / `up = true` plots 0; `cz = close` in an `if` leaves the outer
   * `cz` as it was; a block's value reads its own `z`. The engine assigned the outer one (one series per name).
   * v3 to v6 inherit this; v1 has no `if`.
   */
  override visitVar_def(ctx: any): string {
    if (!this.shadowPending && (this.clashesWithOtherBlock(ctx) || this.readsOuterBeforeDeclaration(ctx.id().getText(), ctx))) this.shadowPending = true;
    return super.visitVar_def(ctx);
  }

  /**
   * Every `name = …` declaration and `name := …` assignment of the script, with
   * the blocks around each, built once on first use: `findOuterDeclaration` and
   * `isReassigned` run for every self-referencing declaration, and walking the
   * whole tree for each was quadratic on a large script.
   */
  protected shadowIndex: ShadowIndex | null = null;

  protected shadowIndexOf(ctx: any): ShadowIndex {
    let root = ctx;
    while (root.parent) root = root.parent;
    if (this.shadowIndex?.root === root) return this.shadowIndex;
    const index: ShadowIndex = { root, decls: new Map(), assigns: new Map() };
    const blocks: any[] = [];
    const walk = (node: any): void => {
      const block = SHADOW_BLOCKS.some(b => isRule(node, b));
      if (block) blocks.push(node);
      const isDef = isRule(node, "Var_defContext");
      if (isDef || isRule(node, "Var_assignContext")) {
        const name = node.id?.()?.getText?.();
        if (name !== undefined) {
          const into = isDef ? index.decls : index.assigns;
          const entry = { node, blocks: blocks.slice() };
          const list = into.get(name);
          if (list) list.push(entry); else into.set(name, [entry]);
        }
      }
      for (let i = 0; i < (node.getChildCount?.() ?? 0); i++) walk(node.getChild(i));
      if (block) blocks.pop();
    };
    walk(root);
    this.shadowIndex = index;
    return index;
  }

  /**
   * The nearest earlier declaration of `name` in a scope that strictly
   * encloses `ctx`'s: every block around it also surrounds `ctx`, and `ctx`
   * sits in at least one more. The same block is a redeclaration, not a shadow.
   */
  protected findOuterDeclaration(name: string, ctx: any): any | null {
    const mine = new Set<any>();
    for (let p = ctx.parent; p; p = p.parent) if (SHADOW_BLOCKS.some(b => isRule(p, b))) mine.add(p);
    const at = ctx.start?.tokenIndex ?? 0;
    let found: any = null;
    for (const { node, blocks } of this.shadowIndexOf(ctx).decls.get(name) ?? []) {
      // `blocks` is outermost first; the block set is the same one the tree gives.
      if (node !== ctx && (node.start?.tokenIndex ?? 0) < at
          && blocks.length < mine.size && blocks.every(b => mine.has(b))) found = node;
    }
    return found;
  }

  /**
   * Is `ctx` a block-local declaration of a name that another block, or the code around the blocks, of the same
   * function (or of the script) also declares? Each such declaration is its own variable with its own history
   * (`if a` / `lbl = label.new(..)` / `label.delete(lbl[1])` over a sibling `if b` with its own `lbl`; TradingView
   * drawings-triage r7), so it is emitted under a fresh name, like a shadow: series are keyed by name alone and
   * would otherwise be one series shared between the blocks.
   */
  protected clashesWithOtherBlock(ctx: any): boolean {
    const home = (node: any): [any, any] => {
      let block: any = null;
      for (let p = node.parent; p; p = p.parent) {
        if (isRule(p, "Fun_def_singlelineContext") || isRule(p, "Fun_def_multilineContext")) return [block, p];
        if (!block && SHADOW_BLOCKS.some(b => isRule(p, b))) block = p;
      }
      return [block, null];
    };
    const [block, fn] = home(ctx);
    if (!block) return false;
    return (this.shadowIndexOf(ctx).decls.get(ctx.id().getText()) ?? []).some(({ node }) => {
      if (node === ctx) return false;
      const [otherBlock, otherFn] = home(node);
      return otherFn === fn && otherBlock !== block;
    });
  }

  /**
   * Is `name` read in `ctx`'s own block above `ctx`, which declares it there, while an outer scope declares it too?
   * Those reads are the outer variable's: TradingView probe fx1-2026-12/e4 e4-late-v4/v5/v6, `a = g * 2` above a
   * local `g = 5` in a function over a script-level `g = bar_index` gives 2 * bar_index + 5, and the same in an `if`
   * block. The declaration is a shadow, under a fresh name: one `let` of the same name put the earlier reads in the
   * temporal dead zone ("Cannot access 'opsv2_g' before initialization").
   */
  protected readsOuterBeforeDeclaration(name: string, ctx: any): boolean {
    let block: any = null;
    for (let p = ctx.parent; p && !block; p = p.parent) if (SHADOW_BLOCKS.some(b => isRule(p, b))) block = p;
    if (!block) return false;
    const at = ctx.start?.tokenIndex ?? 0;
    let found = false;
    const walk = (n: any): void => {
      if (!n || found || (n.start?.tokenIndex ?? 0) >= at) return;
      if (isRule(n, "IdContext")) {
        const parent = n.parent;
        if (n.getText() === name && !(isRule(parent, "Var_defContext") && parent.id?.() === n)
            && !(isRule(parent, "Fun_callContext") && parent.id?.() === n) && !this.isKeywordArgumentName(n)) found = true;
        return;
      }
      for (let i = 0; i < (n.getChildCount?.() ?? 0); i++) walk(n.getChild(i));
    };
    walk(block);
    return found && !!this.findOuterDeclaration(name, ctx);
  }

}
