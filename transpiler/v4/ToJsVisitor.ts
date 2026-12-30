/**
 * Pine Script v4 → JavaScript emitter.
 *
 * v4 inherits every guard v3 added — self-reference, forward reference, bool
 * arithmetic, mutable `security()` argument — and every line of emit logic from
 * v1. The migration guide relaxes none of them.
 *
 * What v4 adds is in two halves:
 *
 *   SYNTAX (this file)
 *     `var` / `varip` declaration modifiers, and an optional type prefix.
 *     `var` is the only one with emit consequences; the type prefix is checked
 *     and discarded, and the qualifiers are discarded outright.
 *
 *     The five compound assignment operators, `+= -= *= /= %=` (March 2021).
 *     Sourced from the v4 release notes; see PineV4Lexer.g4 for the quote.
 *
 *     `else if` (May 2020). Grammar in PineV4Parser.g4, emit below.
 *
 *   NAMES (transpiler/common/profiles/index.ts + runtime)
 *     The 3a rename table — `n` → `bar_index`, `red` → `color.red`,
 *     `period` → `timeframe.period`, and the rest. Those are lookups, not emit
 *     rules, so they do not belong here.
 *
 * NOT in v4, despite an earlier draft of the delta spec saying so: `while` and
 * `switch`. Both are v5. v4 adds no statement keyword at all, which is why this
 * file overrides declarations and nothing else.
 */
import type { ParserRuleContext } from "antlr4ng";
import type { PineVersion } from "../common/version";
import { isColorExpression, unwrap, ruleName } from "../v6/rules";
import { V3ToJsVisitor } from "../v3/ToJsVisitor";
import { isConstIntLiteral } from "../v1/ToJsVisitor";
import type { StdlibEntry } from "../../runtime/v1/stdlib/metadata";
import { isProvablyFloat, isPlainNa, isConstNumber, isIntLiteral } from "../common/passes/TypeRules";
import { CONST_DEFAULT } from "../../runtime/v1/constDefault";
import { V4_VIEW } from "../../runtime/v1/stdlib";
import { V4_RENAMES } from "../../runtime/v1/stdlib/renames";
import {
  Var_defContext,
  Var_defsContext,
  Var_assignContext,
  If_exprContext,
  IdContext,
  Pos_argsContext,
  Pos_argContext,
  Fun_callContext,
} from "../../parser/v4/generated/PineV4Parser";

/** Anything carrying a source position (see the v1 base for why it is structural). */
interface SourceLocated {
  start?: { line: number; column: number } | null;
}

/** A declaration's `var` / `varip` modifier, or null when it has neither. */
type Persistence = "var" | "varip" | null;

// v4's stdlib view — base − removed + namespaced + aliases — is built once in
// runtime/v1/stdlib/index.ts and imported here. It lives there rather than in
// this file because v5 is derived FROM it: a registry view is data about the
// language, and an emitter is one of its consumers rather than its owner.

/** v3 spelling → the v4 spelling that replaced it, for the diagnostic. */
const REPLACEMENT = new Map<string, string>(
  V4_RENAMES.filter(r => r.from !== undefined).map(r => [r.from!, r.to]),
);

/** Functions whose second positional argument (or `length=`) is a `series int`. */
/** The x coordinates of each drawing constructor, with their positional slot. */
const DRAWING_X_PARAMS: Record<string, { name: string; index: number }[]> = {
  "label.new": [{ name: "x", index: 0 }],
  "line.new": [{ name: "x1", index: 0 }, { name: "x2", index: 2 }],
  "box.new": [{ name: "left", index: 0 }, { name: "right", index: 2 }],
};

const INT_LENGTH_CALLS = new Set([
  "sma", "ema", "rma", "wma", "vwma", "hma", "highest", "lowest", "stdev", "rsi",
]);

/** The "simple int" length slots of macd, dmi and tsi, by their v4 name: positional slot and keyword. */
const SIMPLE_INT_LENGTH_SLOTS: Record<string, [number, string][]> = {
  macd: [[1, "fastlen"], [2, "slowlen"], [3, "siglen"]],
  dmi: [[0, "diLength"], [1, "adxSmoothing"]],
  tsi: [[1, "short_length"], [2, "long_length"]],
};

/** The types v4's `na()` refuses (b1 t1_v4). */
const NA_REFUSED_V4 = new Set(["table"]);

export class V4ToJsVisitor extends V3ToJsVisitor {
  protected override readonly version: PineVersion = 4;

  /** TradingView's v4 wording, the same for the direct and the function form (vprobe-open2 ma_*_v4). */
  protected override mutableSecurityMessage(_name: string, _viaFunction: boolean): string {
    return "Cannot use a mutable variable as an argument of the security function.";
  }

  /** v4 onward: the ternary is lazy, except history bases in its branches (probes r4e6-2026-12 b2combo_v4..v6); see the v1 hook. */
  protected override ternaryRunsBothBranches(): boolean { return false; }

  // ── The §3a rename table ──────────────────────────────────────────────────

  /**
   * v4's view of the stdlib: the base, minus the spellings v4 removed, plus the
   * namespaced ones it introduced.
   *
   * Subtracting matters as much as adding. Leaving `red` in alongside
   * `color.red` would accept both dialects, and a script written half in each
   * would compile here and fail on TradingView — the exact class of divergence
   * this engine exists to avoid.
   */
  protected override get registry(): Record<string, StdlibEntry> {
    return V4_VIEW;
  }

  /**
   * Rejects a v1–v3 spelling with the name that replaced it.
   *
   * Hooked on `visitId` rather than driven off the registry, because a missing
   * registry entry is not by itself an error — `visitId` emits any identifier
   * it does not recognise, since most identifiers are the script's own
   * variables. So `red` at v4 would just emit `opsv2_red` and read as
   * `undefined`: a colour that is silently `na`, on a chart that still draws.
   */
  protected enforceRenamedInV4(name: string, ctx: SourceLocated): void {
    const replacement = REPLACEMENT.get(name);
    if (!replacement) return;

    // A script may still BIND the old word as its own variable — `red = close`
    // is legal v4, the built-in is simply gone. Only an unbound reference is
    // the migration error.
    if (this.scopes.declared.has(name) || this.scopes.bound.has(name)) return;

    // The word may also survive as a FUNCTION while only the VARIABLE moved.
    // `tickerid` is that case, and the migration guide is explicit: "The
    // `ticker` and `tickerid` VARIABLES are renamed to `syminfo.ticker` and
    // `syminfo.tickerid` respectively." `tickerid(prefix, ticker, session)` is
    // still v4 — it appears in three of TradingView's own v4 examples — and
    // rejecting the call would refuse valid code in the name of a rename that
    // did not touch it.
    //
    // Gated on being a CALLEE, not on the entry existing: `x = tickerid` is a
    // read of the moved variable and must still be refused.
    if (this.isCalleeOf(ctx) && this.registry[name]) return;

    throw this.err(
      ctx,
      `'${name}' was renamed to '${replacement}' in Pine Script v4.`,
    );
  }

  /**
   * Is this identifier the CALLEE of a function call, rather than a read?
   *
   * Structural rather than `instanceof` — every version generates its own
   * context classes, so `instanceof` is false across the hierarchy (see the
   * note on `isRule` in the v1 base).
   */
  protected isCalleeOf(ctx: SourceLocated): boolean {
    const parent = (ctx as any).parent;
    return parent?.constructor?.name === "Fun_callContext" && parent.id?.() === ctx;
  }

  override visitId(node: ParserRuleContext): string {
    const ctx = node as IdContext;
    const text = ctx.getText();
    // A keyword argument's key is the CALLEE's parameter name, not a name this
    // script is reading, so the rename table does not apply to it. Two of
    // v4's renamed words are also parameter names of v4 built-ins —
    //
    //     table.new(position.top_right, columns = 5, rows = 4, ...)
    //     request.security(symbol = syminfo.tickerid, timeframe = "1D", ...)
    //
    // — and both were rejected as reads of the v3 plot-style `columns` and the
    // v3 input-type `symbol`. Four of TradingView's own v5 scripts hit it. v5's
    // own guard already skips these; v4's did not.
    if (!text.includes(".") && !this.isKeywordArgumentName(ctx as any)) {
      this.enforceRenamedInV4(text, ctx);
    }
    return super.visitId(ctx as any);
  }

  // ── `var` / `varip` ───────────────────────────────────────────────────────

  /** Reads the modifier off a declaration. Absent on every v1–v3 declaration. */
  protected persistenceOf(ctx: Var_defContext | Var_defsContext): Persistence {
    const mod = (ctx as any).decl_mod?.();
    if (!mod) return null;
    return mod.VARIP?.() ? "varip" : "var";
  }

  /**
   * `var x = expr` initialises once and then holds its value across bars.
   *
   * The initialiser is emitted as a THUNK. `ctx.var_def` runs it on the first
   * bar only, so `expr` is not re-evaluated afterwards — which matters both for
   * cost and for correctness: `var t = timenow` must keep the first bar's
   * timestamp, and passing an already-evaluated value would silently make it
   * the current one every bar while still looking like it worked.
   *
   * The @L:C key is the DECLARATION SITE, not the name. Two `var`s of the same
   * name in different scopes are different variables and must not share an
   * initialised flag.
   */
  override visitVar_def(node: ParserRuleContext): string {
    const ctx = node as Var_defContext;
    // v4 has no `const`/`simple`/`series` keyword in a declaration (TradingView, vprobe-plots2-2026-12 ce/q4a, q4b and
    // vprobe-plots3-2026-12 ce/a4_series_*).
    const qualifier = this.version === 4 ? ctx.type_qual?.() : null;
    if (qualifier) {
      throw this.err(qualifier, `'${qualifier.getText()}' is not a valid type keyword in variable declaration`);
    }
    this.enforceDeclarationTypes(ctx);
    const persistence = this.persistenceOf(ctx);
    if (!persistence) return super.visitVar_def(ctx as any);
    // `var p = plot(x)` plots x on every bar, as `p = plot(x)` does: only the plot id (the same on every bar)
    // is what `var` keeps (TradingView probes r2s-2026-12 k18, v4-v6: the plot equals a plain plot(x) on all
    // 1,372 bars, where running the initialiser on the first bar only left it na after bar 0).
    if (/^plot\(/.test(ctx.arith_expr()?.getText?.() ?? "")) return super.visitVar_def(ctx as any);

    // The v3 guards still apply to the initialiser — `var s = nz(s[1])` is a
    // self-reference in v4 exactly as it is in v3.
    this.enforceNoSelfReference(ctx.id().getText(), ctx.arith_expr(), ctx);

    // A `var`/`varip` local of a name another block also declares is its own variable too, as a plain local is (v3).
    const shadowed = this.shadowPending || this.clashesWithOtherBlock(ctx as any) || this.readsOuterBeforeDeclaration(ctx.id().getText(), ctx);
    this.shadowPending = false;
    let name = this.visit(ctx.id());
    const value = this.declaredStringNa(ctx as any) ?? this.visit(ctx.arith_expr());
    if (shadowed) name = this.shadowedName(ctx.id().getText(), name);
    const key = this.getLocId(ctx as SourceLocated);
    const ip = persistence === "varip" ? ", true" : "";

    return `let ${name} = ctx.var_def("${this.seriesKey(name)}", "${key}", () => (${value})${ip})`;
  }

  /**
   * `var [a, b] = f()` — the tuple form.
   *
   * Rejected rather than emitted wrongly. `ctx.new_vars` destructures a fresh
   * call result into several series, and there is no once-only form of it: the
   * honest options are to build one, or to say so. A wrong `var` here would
   * re-run `f()` every bar while the script says it must not, and nothing
   * downstream could detect that.
   */
  override visitVar_defs(node: ParserRuleContext): string {
    const ctx = node as Var_defsContext;
    const persistence = this.persistenceOf(ctx);
    if (!persistence) return super.visitVar_defs(ctx as any);

    throw this.err(
      ctx,
      `'${persistence}' on a tuple declaration is not implemented yet. ` +
      `Declare the elements separately, or drop '${persistence}'.`
    );
  }

  // ── Type errors TradingView raises at compile time ─────────────────────────

  /** Script-scope names declared with an explicit `int`, bound once. */
  private readonly declaredInts = new Set<string>();

  /**
   * "Value with NA type cannot be assigned to a variable that was defined
   * without type keyword" — `x = na`, and the `b = na` of `var float a = na, b = na`,
   * where the keyword covers `a` only. v1–v3 accept it, so this lives in v4.
   *
   * `int q = close` — a float stored in a declared int. Only when the
   * initialiser is PROVABLY a float (see TypeRules.ts).
   */
  protected enforceDeclarationTypes(ctx: Var_defContext): void {
    const c = ctx as any;
    const name = ctx.id().getText();
    const declared: string | null = (c.field_type?.() ?? c.type_name?.())?.getText() ?? null;
    const value = ctx.arith_expr();
    if (declared === "string" && this.scopes.functionScoped.has(name)) this.localStrings.add(name);

    if (!declared && !c.decl_mod?.() && !c.type_qual?.() && isPlainNa(value)) {
      throw this.err(
        ctx as SourceLocated,
        `Value with NA type cannot be assigned to a variable that was defined without type keyword.`,
      );
    }

    // An int literal with no type infers `int` (TradingView refuses `c = 89` then `c := close * 0 + 2` and `c += …`;
    // vprobe-plots3-2026-12 ce2/e4..e6).
    const inferredInt = !declared && !c.type_qual?.() && isIntLiteral(value);
    if (declared !== "int" && !inferredInt) return;
    if (declared === "int" && isProvablyFloat(value, this.scopes)) throw this.err(ctx as SourceLocated, this.declaredIntMessage(name));
    // Recorded for the `:=` check; a shadowed or function-local name is not.
    if (!this.scopes.functionScoped.has(name) && this.scopes.scopesOf.get(name)?.length === 1) {
      this.declaredInts.add(name);
    }
  }

  /** TradingView's wording, which differs by version. */
  protected declaredIntMessage(name: string): string {
    if (this.version === 4) {
      return `Variable '${name}' was declared with 'integer' type. Cannot assign it expression of type 'series[float]'.`;
    }
    // v5 quotes types with backticks and the name with '; v6 uses " for both.
    const [type, who] = this.version === 5 ? ["`", "'"] : ['"', '"'];
    return `Cannot assign a value of the ${type}float${type} type to the ${who}${name}${who} variable. ` +
           `The variable is declared with the ${type}int${type} type.`;
  }

  /**
   * A float argument where a `series int` length is required. The first
   * positional slot of these functions is the source, so only the second is
   * read — `ta.highest(10)` has its length first and is left alone.
   */
  protected enforceIntLengthArgument(ctx: Fun_callContext): void {
    const callee = ctx.id().getText();
    const bare = this.version === 4 ? callee : callee.startsWith("ta.") ? callee.slice(3) : null;
    if (!bare || !INT_LENGTH_CALLS.has(bare)) return;
    if (this.scopes.functions.has(callee)) return;
    // v4's rsi(x, y) with a float y is its other overload, the two averages (TradingView compiles rsi(close, open),
    // rsi(close, volume) and rsi(close, close * 0.5) at v4: _probes/r3rev-2026-12/ind r_v4).
    if (bare === "rsi" && this.version === 4) return;

    const args = (ctx as any).fun_actual_args?.();
    const positional: any[] = args?.pos_args?.()?.children?.filter((x: any) => typeof x?.getChildCount === "function" && !x.symbol) ?? [];
    const keyword = (args?.kw_args?.()?.kw_arg?.() ?? []).find((k: any) => k.id().getText() === "length");
    const arg = keyword ? keyword.arith_expr?.() : positional.length >= 2 ? positional[1] : null;
    if (!arg || !isProvablyFloat(arg, this.scopes)) return;

    throw this.err(
      ctx as SourceLocated,
      this.version === 4
        ? `Cannot call '${callee}' with 'length'=float. The argument should be of type: series[integer]`
        : `Cannot call '${callee}' with argument 'length'='${arg.getText()}'. ` +
          `An argument of 'float' type was used but a 'series int' is expected.`,
    );
  }

  /**
   * A float where a drawing constructor's x coordinate (a `series int`) is
   * required: `label.new(bar_index - 10.7, ...)` is a compile error on v4, v5
   * and v6. `w / 2` between ints is no proof (see isProvablyFloat), so it still
   * compiles. The `chart.point` overloads (v5/v6) take points, not coordinates,
   * so only the 4-coordinate form (4+ positional args, or the x1/x2 keywords)
   * is read.
   */
  protected enforceIntCoordinateArguments(ctx: Fun_callContext): void {
    const callee = ctx.id().getText();
    const params = DRAWING_X_PARAMS[callee];
    if (!params || this.scopes.functions.has(callee)) return;

    const args = (ctx as any).fun_actual_args?.();
    const positional: any[] = args?.pos_args?.()?.children?.filter((x: any) => typeof x?.getChildCount === "function" && !x.symbol) ?? [];
    const keywords: any[] = args?.kw_args?.()?.kw_arg?.() ?? [];
    const kwNamed = (name: string) => keywords.find((k: any) => k.id().getText() === name)?.arith_expr?.() ?? null;

    // label.new is always treated as a coordinate call. On v4 it has only the (x, y, ...) form; v5/v6
    // also have label.new(chart.point, ...), but there the first argument is a point, which is never
    // provably a float, so nothing is flagged. The other drawings need 4 coordinates (or the first
    // coordinate by keyword) to be sure.
    const coordinateForm = callee === "label.new" || positional.length >= 4 || keywords.some((k: any) => k.id().getText() === params[0].name);
    if (!coordinateForm) return;

    for (const { name, index } of params) {
      const arg = kwNamed(name) ?? (positional.length > index ? positional[index] : null);
      if (!arg || !isProvablyFloat(arg, this.scopes)) continue;

      throw this.err(
        ctx as SourceLocated,
        this.version === 4
          ? `Cannot call '${callee}' with '${name}'=series[float]. The argument should be of type: series[integer]`
          : `Cannot call '${callee}' with argument '${name}'='${this.describeFloatOperand(arg)}'. ` +
            `An argument of 'series float' type was used but a 'series int' is expected.`,
      );
    }
  }

  /** TradingView names a binary expression `call 'operator -' (series float)`; anything else is shown as written. */
  private describeFloatOperand(node: any): string {
    let n = node;
    while (n.getChildCount?.() === 1) n = n.getChild(0);
    if (n.getChildCount?.() === 3 && n.getChild(1).symbol) {
      return `call 'operator ${n.getChild(1).getText()}' (series float)`;
    }
    return node.getText();
  }

  /**
   * A float length to macd, dmi or tsi. TradingView (_probes/r4e8-2026-12/check, the compile endpoint, and b1, the chart):
   * v5 and v6 refuse a literal float and an `input.float` value in any length slot ("'literal float' / 'input float'
   * type was used but a 'simple int' is expected"); v4 refuses a literal float (b1 f_dmi1_v4, f_macd1_v4) and accepts
   * a computed one (`len / 2` from input(25): r3rev-2026-12/ind m_v4, which then cuts it to its integer part).
   */
  protected enforceSimpleIntLengths(ctx: Fun_callContext): void {
    const callee = ctx.id().getText();
    const bare = this.version === 4 ? callee : callee.startsWith("ta.") ? callee.slice(3) : null;
    const slots = bare ? SIMPLE_INT_LENGTH_SLOTS[bare] : undefined;
    if (!slots || this.scopes.functions.has(callee)) return;
    const args = (ctx as any).fun_actual_args?.();
    const positional: any[] = args?.pos_args?.()?.children?.filter((x: any) => typeof x?.getChildCount === "function" && !x.symbol) ?? [];
    const keywords: any[] = args?.kw_args?.()?.kw_arg?.() ?? [];
    for (const [index, name] of slots) {
      const arg = keywords.find((k: any) => k.id().getText() === name)?.arith_expr?.() ?? positional[index];
      if (!arg) continue;
      const text = String(arg.getText());
      let kind: string | null = null;
      if (/^\(*-?(?:\d+\.\d*|\.\d+|\d+[eE][+-]?\d+|\d+\.\d*[eE][+-]?\d+)\)*$/.test(text)) kind = "literal float";
      else if (this.version >= 5 && /^[A-Za-z_]\w*$/.test(text) && this.isInputFloatName(text, ctx)) kind = "input float";
      if (!kind) continue;
      const shown = text.replace(/^\(+|\)+$/g, "");
      if (this.version === 4) {
        throw this.err(ctx as SourceLocated, `Cannot call '${callee}' with '${name}'=${kind}. The argument should be of type: integer`);
      }
      throw this.err(
        arg,
        this.version === 5
          ? `Cannot call '${callee}' with argument '${name}'='${shown}'. An argument of '${kind}' type was used but a 'simple int' is expected.`
          : `Cannot call "${callee}" with argument "${name}"="${shown}". An argument of "${kind}" type was used but a "simple int"  is expected.(CE10123)`,
      );
    }
  }

  /**
   * A script-scope name declared once, never reassigned, whose whole initialiser is an `input.float(...)` call:
   * `fast = input.float(1, "mode") > 0 ? 12 : 8` is an int, not an input float (PR #46 review).
   */
  private isInputFloatName(name: string, ctx: any): boolean {
    if (this.scopes.functionScoped.has(name) || this.scopes.mutated.has(name)) return false;
    if ((this.scopes.scopesOf.get(name)?.length ?? 1) > 1) return false;
    let root = ctx; while (root.parent) root = root.parent;
    const rule = (n: any, r: string): boolean => n?.constructor?.name === r;
    let found = false;
    const walk = (n: any): void => {
      if (!n || found) return;
      if (rule(n, "Fun_def_singlelineContext") || rule(n, "Fun_def_multilineContext")) return;
      if (rule(n, "Var_defContext") && n.id?.()?.getText() === name) {
        let e: any = n.arith_expr?.();
        while (e && !rule(e, "Fun_callContext") && e.getChildCount?.() === 1) e = e.getChild(0);
        found = rule(e, "Fun_callContext") && !e.call_suffix?.()?.length && e.id?.()?.getText() === "input.float";
        return;
      }
      const count = n.getChildCount?.() ?? 0;
      for (let i = 0; i < count && !found; i++) walk(n.getChild(i));
    };
    walk(root);
    return found;
  }

  /**
   * v4's `na(x)` takes a number: a table is refused (TradingView, _probes/r4e8-2026-12 b1 t1_v4: `var table t = na`
   * then `na(t)`: "Cannot call 'na' with 'x'=series[table]. The argument should be of type: float"). v5 and v6
   * compile it (t1_v5, t1_v6).
   */
  protected enforceNaArgumentType(ctx: Fun_callContext): void {
    if (this.version !== 4 || ctx.id().getText() !== "na" || this.scopes.functions.has("na")) return;
    const args = (ctx as any).fun_actual_args?.();
    const positional: any[] = args?.pos_args?.()?.children?.filter((x: any) => typeof x?.getChildCount === "function" && !x.symbol) ?? [];
    const keyword = (args?.kw_args?.()?.kw_arg?.() ?? []).find((k: any) => k.id().getText() === "x")?.arith_expr?.();
    const arg = keyword ?? positional[0];
    const name = arg ? String(arg.getText()) : "";
    if (!/^[A-Za-z_]\w*$/.test(name) || this.scopes.functionScoped.has(name)) return;
    if ((this.scopes.scopesOf.get(name)?.length ?? 1) > 1) return;
    const type = this.scopes.staticTypes.get(name);
    if (type && NA_REFUSED_V4.has(type)) {
      throw this.err(ctx as SourceLocated, `Cannot call 'na' with 'x'=series[${type}]. The argument should be of type: float`);
    }
  }

  // `any`: the v1 base types its parameter with the v1 parser's context.
  override visitFun_call(ctx: any): string {
    this.enforceNaArgumentType(ctx);
    this.enforceSimpleIntLengths(ctx);
    this.enforceIntLengthArgument(ctx);
    this.enforceIntCoordinateArguments(ctx);
    this.enforceInputStringDefault(ctx);
    return this.markConstTostring(ctx, super.visitFun_call(ctx as any));
  }

  /**
   * `input(<colour>, "t", input.string)`: TradingView's v4 compiler refuses a colour default for a string input
   * (probe c11_v4_colorvar; `input(GREEN, "c")` with no type is fine).
   */
  protected enforceInputStringDefault(ctx: any): void {
    if (ctx.id().getText() !== "input" || this.userFunctions.has("input")) return;
    const args = ctx.fun_actual_args?.();
    const pos: any[] = args?.pos_args?.() ? this.positionalArgs(args.pos_args()) : [];
    const kw: any[] = args?.kw_args?.()?.kw_arg?.() ?? [];
    const kwValue = (n: string) => kw.find((k: any) => k.id().getText() === n)?.arith_expr?.();
    const type = pos[2] ?? kwValue("type");
    if (!type || type.getText() !== "input.string") return;
    const defval = pos[0] ?? kwValue("defval");
    if (!defval) return;
    const n = unwrap(defval);
    const init = ruleName(n) === "IdContext" ? this.scopes.inits.get(n.getText()) : null;
    if (isColorExpression(defval) || (init && isColorExpression(init))) {
      throw this.err(ctx,
        `Type of 'defval' (literal color) is not compatible with the type of input being used (INPUT_STRING).`);
    }
  }

  /**
   * `tostring(x)` / `str.tostring(x)` of a constant number prints differently
   * from the same call on a series (runtime/v1/stdlib/str.ts `numberToString`),
   * and only the source can tell them apart. A call with no format whose
   * argument is provably constant gets the runtime's CONST_DEFAULT marker in
   * the format position.
   */
  private markConstTostring(ctx: any, emitted: string): string {
    const name = ctx.id().getText();
    if ((name !== "tostring" && name !== "str.tostring") || this.userFunctions.has(name)) return emitted;
    if (ctx.call_suffix?.()?.length || !emitted.endsWith(")")) return emitted;
    const args = ctx.fun_actual_args?.();
    if (!args || args.kw_args?.()?.kw_arg?.().length) return emitted;
    const positional = args.pos_args?.()?.pos_arg?.() ?? [];
    if (positional.length !== 1 || !isConstNumber(positional[0], this.scopes)) return emitted;
    return `${emitted.slice(0, -1)}, ${JSON.stringify(CONST_DEFAULT)})`;
  }

  // ── Compound assignment ───────────────────────────────────────────────────

  /**
   * The arithmetic half of a compound assignment — `"+"` for `+=` — or null
   * when the statement is a plain `:=`.
   */
  protected compoundOperatorOf(ctx: Var_assignContext): string | null {
    const op = (ctx as any).compound_assign_op?.();
    return op ? op.getText().slice(0, -1) : null;
  }

  /**
   * `current <op> value`, emitted EXACTLY as the binary operator would be.
   *
   * TradingView defines `x += y` as "an arithmetic operator combined with the
   * reassignment operator", so it has to mean precisely `x := x + y` — which
   * for `+` and `-` is not the JavaScript operator. `opsv2_safe_add` is what
   * `visitAdd_expr` emits, and it is what makes `na + 1` come out `na` and
   * `"a" + "b"` concatenate. Emitting a raw `+` here would have made compound
   * assignment the one place in the language where `na` behaved differently.
   *
   * `value` is parenthesised because not every emitted expression is
   * self-contained: a comparison comes out as bare `a > b`, so `x *= a > b`
   * would otherwise bind as `(x * a) > b`. (`and` and `or` used to be the
   * example here, back when they emitted `a && b`; they are now a call to
   * `ctx.allOf`, which brackets itself — see visitAnd_expr.)
   */
  protected compoundValue(op: string, current: string, value: string): string {
    if (op === "+") return `opsv2_safe_add(${current}, (${value}))`;
    if (op === "-") return `opsv2_safe_sub(${current}, (${value}))`;
    return `(${current} ${op} (${value}))`;
  }

  /**
   * `x += expr`.
   *
   * Routed through the same guard as `:=` — the target must already be
   * declared, which for a compound assignment is not a formality: there is no
   * previous value to add to otherwise.
   */
  override visitVar_assign(node: ParserRuleContext): string {
    const ctx = node as Var_assignContext;
    const op = this.compoundOperatorOf(ctx);
    const target = ctx.id().getText();
    if (this.declaredInts.has(target) && !this.scopes.functionScoped.has(target)
        && isProvablyFloat(ctx.arith_expr(), this.scopes)) {
      throw this.err(ctx as SourceLocated, this.declaredIntMessage(target));
    }
    if (!op) return super.visitVar_assign(ctx as any);

    this.enforceDeclaredBeforeReassignment(ctx as any);
    const name = this.visit(ctx.id());
    const value = this.visit(ctx.arith_expr());
    // A const int divided by a const int truncates, `/=` included (v5 `c = 89; c /= 2` is 44).
    if (op === "/" && this.truncatesConstIntDivision()) {
      const constName = (id: any): boolean => this.isConstIntName(id, new Set());
      if (isConstIntLiteral(ctx.id(), constName) && isConstIntLiteral(ctx.arith_expr(), constName)) {
        return `${name} = ctx.new_var("${this.seriesKey(name)}", Math.trunc(${name} / (${value})))`;
      }
    }
    return `${name} = ctx.new_var("${this.seriesKey(name)}", ${this.compoundValue(op, name, value)})`;
  }

  // ── `else if` ─────────────────────────────────────────────────────────────

  /**
   * `else if cond` — the else branch is another `if` rather than a block.
   *
   * Emitted INLINE, as one more `else if` on the JavaScript side, instead of
   * by visiting the nested `if` normally. That distinction is the whole of the
   * work here, and it is not a matter of taste:
   *
   *     x = if a
   *             1
   *         else if b
   *             2
   *         else
   *             3
   *
   * A normal visit would give the nested `if` its own IIFE, producing
   * `(() => { if (a) { return 1; } else (() => { … })(); })()` — the inner
   * function computes 2 or 3 and the outer one throws the result away, so `x`
   * is `undefined` on every bar that takes the `else`. No error; just an `na`
   * where a number belongs.
   *
   * Recursing HERE keeps the whole chain inside the single wrapper
   * `visitIf_expr` already opened, and inside the one `suppressBlockReturn`
   * level it already set — so every arm of the chain returns, or does not,
   * together.
   */
  protected override emitElseBranch(node: ParserRuleContext): string | null {
    const ctx = node as If_exprContext;
    if (!ctx.IF_COND_ELSE()) return null;

    // `( if_expr | stmts_block )`: when the else is a plain block, v1's
    // implementation is still exactly right.
    const nested = ctx.if_expr();
    if (!nested) return super.emitElseBranch(ctx as any);

    const cond = this.visit(nested.ternary_expr());
    let out = `if (ctx.truthy(${cond})) ${this.visitChainBlock(nested.stmts_block(0))}`;
    const alternative = this.emitElseBranch(nested);
    if (alternative !== null) out += ` else ${alternative}`;
    return out;
  }

  // ── Bracketed lists as positional arguments ───────────────────────────────

  /**
   * v4's `pos_args` is a list of `pos_arg`, not of `arith_expr`. Overriding the
   * SEAM rather than `visitPos_args` means `emitSecurity` — which walks the
   * same list to defer its third argument into a thunk — picks the change up
   * without knowing about it.
   */
  protected override positionalArgs(node: ParserRuleContext): any[] {
    const ctx = node as Pos_argsContext;
    return (ctx as any).pos_arg?.() ?? super.positionalArgs(ctx as any);
  }

  /** `arith_expr | arith_exprs` — a transparent wrapper either way. */
  visitPos_arg(ctx: Pos_argContext): string {
    const list = ctx.arith_exprs();
    return list ? this.visit(list) : this.visit(ctx.arith_expr()!);
  }

  /**
   * `[o, h, l, c] = security(sym, "D", [open, high, low, close])`.
   *
   * The tuple is the ARGUMENT's, so its width is read off the bracketed list
   * rather than out of the registry — `security` returns one value or four
   * depending on what it was handed, and no single registry entry can say that.
   *
   * Both spellings are read, positional and keyword, because both appear in
   * TradingView's own examples.
   */
  protected override tupleArityFromArgument(node: ParserRuleContext): number | null {
    const call = node as Fun_callContext;
    const args = call.fun_actual_args();
    if (!args) return null;

    // `expression` is the third positional parameter of every function in the
    // security family, which is the only place a tuple argument is documented.
    const positional = args.pos_args()?.pos_arg() ?? [];
    const third = this.expressionArity(positional[2]);
    if (third !== null) return third;

    for (const kw of args.kw_args()?.kw_arg() ?? []) {
      if (kw.id().getText() !== "expression") continue;
      const arity = this.expressionArity(kw);
      if (arity !== null) return arity;
    }
    return null;
  }

  protected override tupleArgumentCallHasArguments(node: ParserRuleContext): boolean {
    if (this.version < 5) return false;
    const args = (node as Fun_callContext).fun_actual_args();
    const third = args?.pos_args()?.pos_arg()?.[2] ?? (args?.kw_args()?.kw_arg() ?? []).find(k => k.id().getText() === "expression");
    const call = this.soleCall((third as any)?.arith_expr?.());
    const given = call?.fun_actual_args?.();
    return !!given && ((given.pos_args()?.pos_arg()?.length ?? 0) + (given.kw_args()?.kw_arg()?.length ?? 0)) > 0;
  }

  protected override tupleArgumentFunction(node: ParserRuleContext): string | null {
    const args = (node as Fun_callContext).fun_actual_args();
    const third = args?.pos_args()?.pos_arg()?.[2] ?? (args?.kw_args()?.kw_arg() ?? []).find(k => k.id().getText() === "expression");
    const call = this.soleCall((third as any)?.arith_expr?.());
    return call ? call.id().getText() : null;
  }

  /**
   * How many values this `expression` argument yields, when that is knowable.
   *
   * Two shapes, and the second is why this is not just `.arith_exprs()`:
   *
   *     [o, h, l, c] = request.security(sym, "D", [open, high, low, close])
   *     [bop, avg]   = request.security(sym, "1D", dataFunction())
   *
   * The manual's own error-messages page uses the second — a call to a
   * user-defined function whose body ends in a tuple. Its width is a fact about
   * that DEFINITION, which `ScopeInfo.tupleArity` collected for exactly this.
   */
  protected expressionArity(node: any): number | null {
    if (!node) return null;
    const list = node.arith_exprs?.();
    if (list) return list.arith_expr().length;

    const call = this.soleCall(node.arith_expr?.());
    if (!call) return null;
    const name = call.id().getText();
    const own = this.scopes.tupleArity?.get(name);
    if (own !== undefined) return own;
    // A built-in that returns a tuple: `[st, dir] = security(sym, "W", supertrend(3, 10))`.
    const entry = this.userFunctions.has(name) ? undefined : this.registry[name];
    if (entry?.returns.kind === "tuple" && entry.returns.itemTypes) return entry.returns.itemTypes.length;
    return null;
  }

  /**
   * The call this expression consists of ENTIRELY, or null.
   *
   * Only a single-child spine is followed, so `f() + 1` is not `f()`: the
   * arithmetic makes it one value however many `f` returns.
   */
  protected soleCall(node: any): any | null {
    if (!node) return null;
    if (node.constructor?.name === "Fun_callContext") return node;
    const kids = (node.children ?? []).filter((c: any) => typeof c?.getChildCount === "function");
    return kids.length === 1 ? this.soleCall(kids[0]) : null;
  }
}
