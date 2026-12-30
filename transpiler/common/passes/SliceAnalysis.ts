/**
 * Dependency slicing for requested-context runs.
 *
 * A `request.security` expression that reads the script's own state is evaluated by running the whole
 * script in the requested context, once per requested bar (Context.runInContext). Most of that work is
 * not needed: the expression depends on some variables, those on others, and the rest of the script (plots,
 * drawings, tables, alerts, strategy calls, unrelated variables) never reaches the value.
 *
 * This pass splits the script-level code into statements and, for each such expression, finds the
 * statements it transitively depends on:
 *
 *  - a statement that declares or assigns a variable the slice reads (`x = ...`, `x := ...`, `x += ...`,
 *    `[a, b] = ...`), and with it the `var` declaration;
 *  - the control flow around such a statement (its `if`, `for`, `while`, `switch`, `once` and their
 *    conditions), and the `break` / `continue` of an included loop;
 *  - the statement holding the call the run is for, and the statements that call a function holding it;
 *  - the user functions those statements call, which run whole.
 *
 * Everything else is skipped in a requested-context run: the emitter wraps each statement in a guard that
 * passes on the chart and in a run whose slice holds it (Context.inSlice).
 *
 * The slice is only exact for names that nothing but an assignment can change. A script variable holding an
 * array, a map, a matrix, a drawing or an object is changed by calls (`array.push(a, x)`, `obj.f := y`,
 * `label.set_x(l, x)`), which this pass does not follow, so a slice that reads one is not made: the site
 * falls back to the whole script. So does a slice that reads `strategy.*` state.
 *
 * Some statements are kept in every slice, because they are observable outside the values the slice reads:
 *  - `input` calls (inputs are matched to the host's overrides by the order they run in);
 *  - the script declaration (`indicator`, `strategy`, ...), `max_bars_back`, `runtime.error`;
 *  - a request whose symbol or timeframe differs by context, and calls into libraries and into functions that
 *    make requests: a request nested in a requested context is requested from there and may ask for data
 *    the chart's own run does not.
 */

import type { ParseTree } from "antlr4ng";

/** What the pass needs from the emitter. */
export interface SliceHost {
  userFunctions: ReadonlySet<string>;
  /** The user function a call names, if any (`f(...)`, or a method `x.f(...)`). */
  userCallee(call: any): string | null;
  /** Script-scope names the emitter inlines into a security() expression, with their definitions. */
  inlinableGlobals: ReadonlyMap<string, any>;
  /** The positional arguments of a call, as the emitter reads them (a version's grammar names them differently). */
  positionalArgs(pos: any): any[];
  /** Whether a request argument can mean something else in a requested context than on the chart. */
  differsByContext(node: any): boolean;
}

const rule = (n: any): string => n?.constructor?.name ?? "";
const kids = (n: any): any[] => {
  const out: any[] = [];
  const count = n?.getChildCount?.() ?? 0;
  for (let i = 0; i < count; i++) out.push(n.getChild(i));
  return out;
};
const rootOf = (text: string): string => { const dot = text.indexOf("."); return dot < 0 ? text : text.slice(0, dot); };

const COMPOUNDS = new Set(["If_exprContext", "For_exprContext", "For_in_exprContext", "While_exprContext", "Switch_exprContext", "Once_exprContext"]);
const LOOPS = new Set(["For_exprContext", "For_in_exprContext", "While_exprContext"]);
/** Nodes between a compound statement and the statements it owns. */
const STRUCTURE = new Set([
  "Stmts_blockContext", "Fun_body_multilineContext", "Local_stmts_multilineContext", "Local_stmts_listContext",
  "Local_stmt_multilineContext", "Local_stmt_singlelineContext", "Switch_bodyContext", "Switch_caseContext", "If_exprContext",
]);
/** Namespaces whose functions return plain values (never a reference a later call could change). */
const VALUE_NAMESPACES = new Set(["ta", "math", "str", "color", "input", "timeframe", "syminfo", "session", "ticker"]);
/** Functions (by the last part of their name) that only read the collection or object they are given. */
const READ_ONLY_CALLS = new Set([
  "get", "size", "first", "last", "includes", "indexof", "lastindexof", "min", "max", "avg", "sum", "median", "mode", "stdev",
  "variance", "range", "abs", "contains", "keys", "values", "join", "rows", "columns", "elements_count", "copy",
]);
/** Built-ins callable by a bare name that return a handle rather than a value. */
const HANDLE_FUNCTIONS = new Set(["plot", "plotshape", "plotchar", "plotcandle", "plotbar", "plotarrow", "hline", "fill", "bgcolor", "barcolor", "alert", "alertcondition"]);
const KEPT_CALLS = new Set(["indicator", "study", "strategy", "library", "max_bars_back"]);

export interface Facts {
  reads: Set<string>;
  defs: Set<string>;
  /** User functions called. */
  calls: Set<string>;
  /** Request calls (`security`, `request.*`) met directly. */
  requests: any[];
  /** A call that must run in every slice (input, runtime.error, a library call). */
  kept: boolean;
  /** Names bound to something a call can change: iterators over a collection, objects written through a field. */
  unsafe: Set<string>;
  /** Names given one value by `x = e` or `x := e` (not by a tuple): where `e` is a reference, `x` is another name for it. */
  binds: Set<string>;
}

const newFacts = (): Facts => ({ reads: new Set(), defs: new Set(), calls: new Set(), requests: [], kept: false, unsafe: new Set(), binds: new Set() });

export interface Stmt {
  id: number;
  node: any;
  parent: Stmt | null;
  children: Stmt[];
  /** `break` / `continue`: never guarded; included with their loop. */
  flow: boolean;
  loop: boolean;
  /** The `break` / `continue` statements that end this loop's iterations. */
  flows: Stmt[];
  /** A leaf's whole subtree; for a compound statement, its header only. */
  facts: Facts;
  /** The subtrees `facts` was read from: the statement itself, or for a compound statement its header expressions. */
  parts: any[];
  /** In every slice. */
  keeper: boolean;
  /** In the slice of a run for another symbol (1), another timeframe (2), or either (3); 0: neither. */
  cond: number;
}

interface FnInfo {
  name: string;
  nodes: any[];
  params: Set<string>;
  facts: Facts;
}

/** What a value can differ by between the chart's run and a requested context's. */
interface Deps { sym: boolean; tf: boolean; other: boolean }

export interface SiteSlice {
  /** The statement ids to run; null when the site must run the whole script. */
  ids: number[] | null;
  /** When `ids` is null: the names the slice reads that a call could change. */
  blocked?: string[];
}

export class SlicePlan {
  readonly stmts: Stmt[] = [];
  private byNode = new Map<any, Stmt>();
  private fns = new Map<string, FnInfo>();
  private defsIndex = new Map<string, Stmt[]>();
  private unsafe = new Set<string>(["strategy"]);
  private importAliases = new Set<string>();
  /** The default expressions of each user type's fields, read where an object is constructed. */
  private typeDefaults = new Map<string, any[]>();
  private callers = new Map<string, Stmt[]>();
  private closureMemo = new Map<string, { reads: Set<string>; requests: boolean; kept: boolean }>();
  private memo = new Map<any, SiteSlice>();

  constructor(root: ParseTree, private host: SliceHost) {
    this.collectTopLevel(root);
    this.classify();
    this.markKeepers();
  }

  get count(): number { return this.stmts.length; }
  stmtOf(node: any): Stmt | undefined { return this.byNode.get(node); }

  // ── Building the statement tree ──────────────────────────────────────────

  private collectTopLevel(root: any): void {
    // The names an import binds are known before any statement is read: an import may follow its first use.
    const imports = (n: any): void => {
      if (rule(n) === "Import_stmtContext") {
        const names = (m: any): void => { if (rule(m) === "IdContext") this.importAliases.add(rootOf(m.getText())); kids(m).forEach(names); };
        names(n);
        return;
      }
      if (rule(n) === "StmtContext" || rule(n) === "Pine_scriptContext") kids(n).forEach(imports);
    };
    imports(root);
    // A type may be used above the line that declares it, so the defaults are gathered first too.
    const types = (n: any): void => {
      if (rule(n) === "Type_def_stmtContext") {
        this.typeDefaults.set(n.id().getText(), n.type_body().type_field().map((f: any) => f.arith_expr()).filter(Boolean));
      } else if (rule(n) === "StmtContext" || rule(n) === "Export_stmtContext" || rule(n) === "Pine_scriptContext") kids(n).forEach(types);
    };
    types(root);
    for (const st of kids(root)) {
      if (rule(st) !== "StmtContext") continue;
      for (const c of kids(st)) this.collectStmtChild(c);
    }
  }

  private collectStmtChild(c: any): void {
    const r = rule(c);
    if (r === "Fun_def_stmtContext") { for (const d of kids(c)) this.addFunction(d); return; }
    if (r === "Method_def_stmtContext") { for (const d of kids(c)) if (rule(d) === "Fun_def_stmtContext") this.collectStmtChild(d); return; }
    if (r === "Export_stmtContext") { for (const d of kids(c)) if (rule(d) === "Fun_def_stmtContext" || rule(d) === "Method_def_stmtContext") this.collectStmtChild(d); return; }
    if (r === "Global_stmtContext") {
      for (const content of kids(c)) if (rule(content) === "Global_stmt_contentContext") this.buildContent(content, null);
    }
  }

  private addFunction(d: any): void {
    const r = rule(d);
    if (r !== "Fun_def_singlelineContext" && r !== "Fun_def_multilineContext") return;
    const name = d.id().getText();
    const params = new Set<string>();
    const head = d.fun_head?.();
    for (const id of head?.id?.() ?? []) params.add(id.getText());
    for (const p of head?.fun_param?.() ?? []) { const id = p.id?.(); if (id) params.add(id.getText()); }
    let info = this.fns.get(name);
    if (!info) this.fns.set(name, info = { name, nodes: [], params: new Set(), facts: newFacts() });
    info.nodes.push(d);
    params.forEach((p) => info!.params.add(p));
    // A name the function binds is its own from there on (`x = x + 1` reads the outer x, then binds a local one).
    try {
      // A parameter's default is read by a call that leaves it out; it sees the parameters before it.
      const before = new Set<string>();
      for (const p of head?.fun_param?.() ?? []) {
        const value = p.arith_expr?.();
        if (value) { this.scopeStack = [new Set(before)]; this.collect(value, info.facts); }
        const id = p.id?.();
        if (id) before.add(id.getText());
      }
      this.scopeStack = [new Set(params)];
      this.collect(d.getChild(d.getChildCount() - 1), info.facts);
    } finally { this.scopeStack = null; }
  }

  /** Inside a function body: the names bound by the enclosing blocks, innermost last. Null at script level. */
  private scopeStack: Set<string>[] | null = null;
  private isLocal(name: string): boolean { return this.scopeStack !== null && this.scopeStack.some((s) => s.has(name)); }
  private bind(name: string): void { if (this.scopeStack) this.scopeStack[this.scopeStack.length - 1].add(name); }

  private newStmt(node: any, parent: Stmt | null): Stmt {
    const st: Stmt = { id: this.stmts.length, node, parent, children: [], flow: false, loop: false, flows: [], facts: newFacts(), parts: [], keeper: false, cond: 0 };
    this.stmts.push(st);
    this.byNode.set(node, st);
    parent?.children.push(st);
    return st;
  }

  /** The compound statement (`if`, `for`, ...) a statement is, or null for a simple one. */
  private compoundOf(content: any): any | null {
    const first = content.getChild(0);
    if (!first) return null;
    if (COMPOUNDS.has(rule(first))) return first;
    if (rule(first) === "Arith_exprContext") {
      const inner = first.getChild(0);
      if (COMPOUNDS.has(rule(inner))) return inner;
    }
    return null;
  }

  private buildContent(content: any, parent: Stmt | null): void {
    const first = content.getChild(0);
    const st = this.newStmt(content, parent);
    if (rule(first) === "Loop_breakContext" || rule(first) === "Loop_continueContext") {
      st.flow = true;
      for (let p: Stmt | null = parent; p; p = p.parent) if (p.loop) { p.flows.push(st); break; }
      return;
    }
    const compound = this.compoundOf(content);
    if (!compound) { st.parts.push(content); this.collect(content, st.facts); return; }
    st.loop = LOOPS.has(rule(compound));
    this.buildCompound(compound, st);
  }

  private buildCompound(k: any, st: Stmt): void {
    const isFor = rule(k) === "For_exprContext", isForIn = rule(k) === "For_in_exprContext";
    for (const ch of kids(k)) {
      const r = rule(ch);
      if (r === "Local_stmt_contentContext") { this.buildContent(ch, st); continue; }
      if (STRUCTURE.has(r)) { this.buildCompound(ch, st); continue; }
      if (isFor && r === "Var_defContext") { st.parts.push(ch.arith_expr()); this.collect(ch.arith_expr(), st.facts); continue; }
      if (isForIn && (r === "IdContext" || r === "Ids_arrayContext")) {
        const names = r === "IdContext" ? [ch] : ch.id();
        for (const id of names) st.facts.unsafe.add(rootOf(id.getText()));
        continue;
      }
      st.parts.push(ch);
      this.collect(ch, st.facts);
    }
  }

  // ── Facts ────────────────────────────────────────────────────────────────

  private isRequestName(name: string): boolean {
    if (this.host.userFunctions.has(name)) return false;
    return name === "security" || name === "security_lower_tf" || name.startsWith("request.");
  }

  /** The field defaults of `type`, evaluated at script scope by a constructor (`T.new`, `T.copy`). */
  private collectDefaults(type: string, f: Facts): void {
    const defaults = this.typeDefaults.get(type);
    if (!defaults || this.defaultsInProgress.has(type)) return;
    this.defaultsInProgress.add(type);
    const scope = this.scopeStack;
    this.scopeStack = null;
    try { for (const e of defaults) this.collect(e, f); }
    finally { this.scopeStack = scope; this.defaultsInProgress.delete(type); }
  }
  private defaultsInProgress = new Set<string>();

  /** The names, calls and requests in a subtree (statements of nested expression blocks included). */
  private collect(node: any, f: Facts): void {
    if (!node) return;
    const r = rule(node);
    switch (r) {
      case "IdContext": {
        const parent = node.parent;
        if (rule(parent) === "Kw_argContext" && parent.id() === node) return;
        if (!this.isLocal(rootOf(node.getText()))) f.reads.add(rootOf(node.getText()));
        return;
      }
      case "Var_defContext": {
        f.defs.add(rootOf(node.id().getText()));
        f.binds.add(rootOf(node.id().getText()));
        this.collect(node.arith_expr(), f);
        this.bind(rootOf(node.id().getText()));
        return;
      }
      case "Var_defsContext": {
        for (const id of node.ids_array().id()) f.defs.add(rootOf(id.getText()));
        this.collect(node.arith_expr(), f);
        for (const id of node.ids_array().id()) this.bind(rootOf(id.getText()));
        return;
      }
      case "Stmts_blockContext": case "Switch_caseContext": {
        this.scopeStack?.push(new Set());
        try { for (const ch of kids(node)) this.collect(ch, f); }
        finally { this.scopeStack?.pop(); }
        return;
      }
      case "Var_assignContext": {
        const text: string = node.id().getText();
        const name = rootOf(text);
        f.defs.add(name);
        if (!text.includes(".")) f.binds.add(name);
        if (!this.isLocal(name)) f.reads.add(name);
        if (text.includes(".")) f.unsafe.add(name);
        this.collect(node.arith_expr(), f);
        return;
      }
      case "For_exprContext": {
        // The iterator belongs to the loop; only its start value is read.
        this.scopeStack?.push(new Set());
        try {
          for (const ch of kids(node)) {
            if (rule(ch) === "Var_defContext") { this.collect(ch.arith_expr(), f); this.bind(rootOf(ch.id().getText())); }
            else this.collect(ch, f);
          }
        } finally { this.scopeStack?.pop(); }
        return;
      }
      case "For_in_exprContext": {
        this.scopeStack?.push(new Set());
        try {
          for (const ch of kids(node)) {
            if (rule(ch) === "IdContext") { f.unsafe.add(rootOf(ch.getText())); this.bind(rootOf(ch.getText())); }
            else if (rule(ch) === "Ids_arrayContext") ch.id().forEach((id: any) => { f.unsafe.add(rootOf(id.getText())); this.bind(rootOf(id.getText())); });
            else this.collect(ch, f);
          }
        } finally { this.scopeStack?.pop(); }
        return;
      }
      case "Field_typeContext": case "Type_argsContext": case "Type_nameContext": case "Type_qualContext": return;
      case "Kw_argContext": {
        this.collect(node.arith_expr?.() ?? null, f);
        this.collect(node.arith_exprs?.() ?? null, f);
        return;
      }
      case "Call_suffixContext": {
        const name = node.id?.()?.getText?.();
        if (name && this.host.userFunctions.has(name)) f.calls.add(name);
        for (const ch of kids(node)) if (rule(ch) !== "IdContext") this.collect(ch, f);
        return;
      }
      case "Fun_callContext": {
        const callee = node.id();
        const text: string = callee.getText();
        const user = this.host.userCallee(node);
        if (user) f.calls.add(user);
        else if (this.isRequestName(text)) f.requests.push(node);
        else if (text === "input" || text.startsWith("input.") || text === "runtime.error" || KEPT_CALLS.has(text)) f.kept = true;
        else if (this.importAliases.has(rootOf(text))) f.kept = true;
        if (/\.(new|copy)$/.test(text)) this.collectDefaults(text.slice(0, text.lastIndexOf(".")), f);
        if (text.includes(".") && !this.isLocal(rootOf(text))) f.reads.add(rootOf(text));
        for (const ch of kids(node)) if (ch !== callee) this.collect(ch, f);
        return;
      }
      default:
        for (const ch of kids(node)) this.collect(ch, f);
    }
  }

  // ── Keepers ──────────────────────────────────────────────────────────────

  /** A function's facts with every function it calls, transitively. */
  private closure(name: string): { reads: Set<string>; requests: boolean; kept: boolean } {
    const hit = this.closureMemo.get(name);
    if (hit) return hit;
    const out = { reads: new Set<string>(), requests: false, kept: false };
    this.closureMemo.set(name, out);
    const seen = new Set<string>();
    const visit = (n: string): void => {
      if (seen.has(n)) return;
      seen.add(n);
      const info = this.fns.get(n);
      if (!info) return;
      info.facts.reads.forEach((r) => out.reads.add(r));
      if (info.facts.requests.length) out.requests = true;
      if (info.facts.kept) out.kept = true;
      info.facts.calls.forEach(visit);
    };
    visit(name);
    return out;
  }

  // ── What a request's arguments depend on ─────────────────────────────────
  //
  // A request met in a requested-context run is requested from that context, with its `syminfo.*` and `timeframe.*`
  // read there. When the run is for the chart's own symbol and timeframe, such a request asks for exactly what the
  // chart's own run asks for, and skipping it changes nothing. The argument is classified by what it can differ by:
  // the symbol, the timeframe, or anything else (a series, state: then the request is always kept).

  private depsMemo = new Map<string, Deps>();
  private fnDepsMemo = new Map<string, Deps>();

  private fnLocalNames(info: FnInfo): Set<string> {
    const out = new Set<string>(info.params);
    const walk = (n: any): void => {
      const r = rule(n);
      if (r === "Var_defContext") out.add(rootOf(n.id().getText()));
      else if (r === "Var_defsContext") n.ids_array().id().forEach((id: any) => out.add(rootOf(id.getText())));
      else if (r === "For_in_exprContext") for (const ch of kids(n)) { if (rule(ch) === "IdContext") out.add(rootOf(ch.getText())); else if (rule(ch) === "Ids_arrayContext") ch.id().forEach((id: any) => out.add(rootOf(id.getText()))); }
      kids(n).forEach(walk);
    };
    info.nodes.forEach(walk);
    return out;
  }

  /** The dependencies of a script-scope name defined once at the top of the script from such values; null otherwise. */
  private constantGlobal(name: string): Deps | null {
    const hit = this.depsMemo.get(name);
    if (hit) return hit;
    const defs = this.defsIndex.get(name) ?? [];
    const rhs = this.defRhs.get(name) ?? [];
    if (defs.length !== 1 || rhs.length !== 1 || defs[0].parent || rule(defs[0].node.getChild(0)) !== "Var_defContext" || this.unsafe.has(name)) return null;
    this.depsMemo.set(name, { sym: false, tf: false, other: true });   // a cycle is not constant
    const d = this.depsOf(rhs[0], null);
    this.depsMemo.set(name, d);
    return d;
  }

  private depsOf(node: any, scope: Set<string> | null): Deps {
    const acc: Deps = { sym: false, tf: false, other: false };
    const walk = (n: any): void => {
      if (!n || acc.other) return;
      const r = rule(n);
      if (r === "IdContext") {
        const parent = n.parent;
        if (rule(parent) === "Kw_argContext" && parent.id() === n) return;
        if (rule(parent) === "Fun_callContext" && parent.id() === n) return;   // the callee: see below
        const text: string = n.getText();
        const root = rootOf(text);
        if (scope?.has(root) || text === "na" || text === "true" || text === "false") return;
        if (root === "syminfo") { if (text !== "syminfo.main_tickerid") acc.sym = true; return; }
        if (root === "timeframe") { if (text !== "timeframe.main_period") acc.tf = true; return; }
        if (this.defRhs.has(root)) {
          const d = this.constantGlobal(root);
          if (!d) acc.other = true; else { acc.sym ||= d.sym; acc.tf ||= d.tf; acc.other ||= d.other; }
          return;
        }
        if (this.host.differsByContext(n)) acc.other = true;
        return;
      }
      if (r === "Fun_callContext") {
        const callee = n.id();
        const text: string = callee.getText();
        const user = this.host.userCallee(n);
        if (user) {
          const d = this.fnDeps(user);
          acc.sym ||= d.sym; acc.tf ||= d.tf; acc.other ||= d.other;
        } else if (text.startsWith("syminfo.")) acc.sym = true;
        else if (text.startsWith("timeframe.")) acc.tf = true;
        else if (this.host.differsByContext(callee)) acc.other = true;
        for (const ch of kids(n)) if (ch !== callee) walk(ch);
        return;
      }
      kids(n).forEach(walk);
    };
    walk(node);
    return acc;
  }

  /** What a user function's value depends on beyond its parameters. */
  private fnDeps(name: string): Deps {
    const hit = this.fnDepsMemo.get(name);
    if (hit) return hit;
    const info = this.fns.get(name);
    if (!info) return { sym: false, tf: false, other: true };
    this.fnDepsMemo.set(name, { sym: false, tf: false, other: true });   // recursion is not constant
    const scope = this.fnLocalNames(info);
    const acc: Deps = { sym: false, tf: false, other: false };
    for (const d of info.nodes) {
      const x = this.depsOf(d.getChild(d.getChildCount() - 1), scope);
      acc.sym ||= x.sym; acc.tf ||= x.tf; acc.other ||= x.other;
    }
    this.fnDepsMemo.set(name, acc);
    return acc;
  }

  /** What the requests a subtree makes (directly or through functions) ask for beyond what the chart's run asks. */
  private requestDeps(node: any, scope: Set<string> | null, acc: Deps, seen: Set<string>): void {
    if (!node) return;
    const merge = (d: Deps): void => { acc.sym ||= d.sym; acc.tf ||= d.tf; acc.other ||= d.other; };
    if (rule(node) === "Fun_callContext") {
      const text: string = node.id().getText();
      const user = this.host.userCallee(node);
      if (user && this.closure(user).requests) {
        // What the call hands the function may reach its requests.
        merge(this.depsOf(node.fun_actual_args?.() ?? null, scope));
        if (!seen.has(user)) {
          seen.add(user);
          const info = this.fns.get(user)!;
          const local = this.fnLocalNames(info);
          for (const d of info.nodes) this.requestDeps(d.getChild(d.getChildCount() - 1), local, acc, seen);
        }
      } else if (this.isRequestName(text)) {
        const aa = node.fun_actual_args?.();
        const expressionAt = text === "security" || text === "request.security" || text === "security_lower_tf" || text === "request.security_lower_tf" ? 2 : -1;
        const positional = aa?.pos_args?.();
        (positional ? this.host.positionalArgs(positional) : []).forEach((e: any, i: number) => { if (i !== expressionAt) merge(this.depsOf(e, scope)); });
        for (const k of aa?.kw_args?.()?.kw_arg?.() ?? []) {
          if (k.id().getText() !== "expression") merge(this.depsOf(k.arith_expr?.() ?? k.arith_exprs?.(), scope));
        }
      }
    }
    for (const ch of kids(node)) this.requestDeps(ch, scope, acc, seen);
  }

  private markKeepers(): void {
    for (const st of this.stmts) {
      if (st.flow) continue;
      const f = st.facts;
      let keep = f.kept;
      for (const fn of f.calls) {
        if (this.closure(fn).kept) keep = true;
        this.noteCaller(fn, st);
      }
      const acc: Deps = { sym: false, tf: false, other: false };
      for (const part of st.parts) this.requestDeps(part, null, acc, new Set());
      if (acc.other) keep = true;
      else st.cond = (acc.sym ? 1 : 0) | (acc.tf ? 2 : 0);
      st.keeper = keep;
    }
  }

  private noteCaller(fn: string, st: Stmt): void {
    const list = this.callers.get(fn) ?? [];
    list.push(st);
    this.callers.set(fn, list);
  }

  // ── Which names can only change by assignment ────────────────────────────

  private defRhs = new Map<string, any[]>();

  private classify(): void {
    for (const st of this.stmts) st.facts.unsafe.forEach((n) => this.unsafe.add(n));
    this.markMutatedArguments();
    for (const st of this.stmts) {
      for (const name of st.facts.defs) {
        let list = this.defsIndex.get(name);
        if (!list) this.defsIndex.set(name, list = []);
        list.push(st);
      }
    }
    // Every definition of every script-scope name, with its value.
    const walk = (n: any): void => {
      if (!n) return;
      const r = rule(n);
      if (r === "Var_defContext" || r === "Var_assignContext") {
        const name = rootOf(n.id().getText());
        (this.defRhs.get(name) ?? this.defRhs.set(name, []).get(name)!).push(n.arith_expr());
      } else if (r === "Var_defsContext") {
        for (const id of n.ids_array().id()) {
          const name = rootOf(id.getText());
          (this.defRhs.get(name) ?? this.defRhs.set(name, []).get(name)!).push(n.arith_expr());
        }
      }
      for (const ch of kids(n)) walk(ch);
    };
    // For_expr iterators are defined by a var_def inside the loop header: a number, never a reference.
    for (const st of this.stmts) if (!st.parent) walk(st.node);
    for (let changed = true; changed;) {
      changed = false;
      this.fnSafeMemo.clear();
      for (const [name, rhs] of this.defRhs) {
        if (this.unsafe.has(name)) continue;
        if (rhs.some((e) => !this.safeNode(e, null))) { this.unsafe.add(name); changed = true; }
      }
    }
  }

  private fnSafeMemo = new Map<string, boolean>();

  /**
   * A function that writes a field of a parameter, or hands it to a call that can change it (a collection or drawing
   * function, a method, another function that does), changes the argument at every call site. Those arguments are unsafe
   * names, as an object written through a field is: a slice that reads one runs the whole script.
   */
  private markMutatedArguments(): void {
    const mutated = new Map<string, Set<string>>();
    const order = new Map<string, string[]>();
    for (const info of this.fns.values()) {
      const head = info.nodes[0].fun_head?.();
      const names: string[] = [];
      for (const ch of kids(head)) {
        if (rule(ch) === "IdContext") names.push(ch.getText());
        else if (rule(ch) === "Fun_paramContext") { const id = ch.id?.(); if (id) names.push(id.getText()); }
      }
      order.set(info.name, names);
      mutated.set(info.name, new Set());
    }
    const rootsIn = (n: any, out: Set<string>): void => {
      if (!n) return;
      if (rule(n) === "IdContext") {
        const parent = n.parent;
        if (rule(parent) === "Kw_argContext" && parent.id() === n) return;
        out.add(rootOf(n.getText()));
        return;
      }
      for (const ch of kids(n)) rootsIn(ch, out);
    };
    /** The names in the arguments a call can change: the receiver, and the arguments at a mutated parameter, or the first. */
    const changedBy = (call: any): Set<string> => {
      const out = new Set<string>();
      const text: string = call.id().getText();
      const aa = call.fun_actual_args?.();
      const positional: any[] = aa?.pos_args?.() ? this.host.positionalArgs(aa.pos_args()) : [];
      const kw: any[] = aa?.kw_args?.()?.kw_arg?.() ?? [];
      const user = this.host.userCallee(call);
      if (user) {
        const names = order.get(user) ?? [];
        const bad = mutated.get(user)!;
        if (!bad.size) return out;
        const shift = text.includes(".") ? 1 : 0;   // `x.f(a)`: x is the first parameter
        if (shift && bad.has(names[0])) out.add(rootOf(text));
        positional.forEach((e, i) => { if (bad.has(names[i + shift])) rootsIn(e, out); });
        for (const k of kw) if (bad.has(k.id().getText())) rootsIn(k.arith_expr?.() ?? k.arith_exprs?.(), out);
        return out;
      }
      const dot = text.indexOf(".");
      if (dot < 0) return out;
      const last = text.slice(text.lastIndexOf(".") + 1);
      if (VALUE_NAMESPACES.has(text.slice(0, dot)) || READ_ONLY_CALLS.has(last) || last.startsWith("new")) return out;
      out.add(rootOf(text));
      rootsIn(positional[0], out);
      return out;
    };
    const eachCall = (n: any, at: (call: any) => void): void => {
      if (!n) return;
      if (rule(n) === "Fun_callContext") at(n);
      for (const ch of kids(n)) eachCall(ch, at);
    };
    const assigned = (n: any, out: Set<string>): void => {
      if (!n) return;
      if (rule(n) === "Var_assignContext" && n.id().getText().includes(".")) out.add(rootOf(n.id().getText()));
      for (const ch of kids(n)) assigned(ch, out);
    };
    for (let again = true; again;) {
      again = false;
      for (const info of this.fns.values()) {
        const set = mutated.get(info.name)!;
        const before = set.size;
        for (const d of info.nodes) {
          const body = d.getChild(d.getChildCount() - 1);
          const written = new Set<string>();
          assigned(body, written);
          eachCall(body, (call) => changedBy(call).forEach((r) => written.add(r)));
          for (const w of written) if (info.params.has(w)) set.add(w);
        }
        if (set.size !== before) again = true;
      }
    }
    const mark = (n: any): void => eachCall(n, (call) => {
      if (this.host.userCallee(call)) changedBy(call).forEach((r) => this.unsafe.add(r));
    });
    for (const st of this.stmts) if (!st.parent) mark(st.node);
    for (const info of this.fns.values()) for (const d of info.nodes) mark(d.getChild(d.getChildCount() - 1));
  }

  private safeId(text: string, scope: FnScope | null): boolean {
    const name = rootOf(text);
    if (scope) {
      if (scope.params.has(name)) return false;
      const local = scope.locals.get(name);
      if (local) {
        if (scope.visiting.has(name)) return true;
        scope.visiting.add(name);
        try { return local.every((e) => this.safeNode(e, scope)); } finally { scope.visiting.delete(name); }
      }
    }
    return !this.unsafe.has(name);
  }

  /** Whether an expression's value is a plain value, not a reference to something a call could change. */
  private safeNode(n: any, scope: FnScope | null): boolean {
    if (!n) return true;
    switch (rule(n)) {
      case "Pos_argContext": return this.safeNode(n.getChild(0), scope);
      case "Arith_exprContext": {
        const c = n.getChild(0);
        return COMPOUNDS.has(rule(c)) ? this.safeCompound(c, scope) : this.safeNode(c, scope);
      }
      case "Arith_exprsContext": return n.arith_expr().every((e: any) => this.safeNode(e, scope));
      case "Ternary_exprContext": {
        const c = kids(n);
        return c.length === 1 ? this.safeNode(c[0], scope) : this.safeNode(c[2], scope) && this.safeNode(c[4], scope);
      }
      case "Or_exprContext": case "And_exprContext": case "Eq_exprContext": case "Cmp_exprContext":
      case "Add_exprContext": case "Mult_exprContext": case "Unary_exprContext": {
        const c = kids(n);
        return c.length === 1 ? this.safeNode(c[0], scope) : true;
      }
      case "Sqbr_exprContext": return this.safeNode(n.atom(), scope);
      case "AtomContext": {
        const c = kids(n);
        if (c.some((x) => rule(x) === "Call_suffixContext")) return false;
        if (c.length === 1) return this.safeNode(c[0], scope);
        return c.some((x) => rule(x) === "Arith_exprContext") ? this.safeNode(n.arith_expr(), scope) : true;
      }
      case "LiteralContext": return true;
      case "IdContext": return this.safeId(n.getText(), scope);
      case "Fun_callContext": return this.safeCall(n, scope);
      default: return false;
    }
  }

  private safeCall(call: any, scope: FnScope | null): boolean {
    const text: string = call.id().getText();
    const user = this.host.userCallee(call);
    if (user) return this.fnReturnsValue(user);
    if (text === "security" || text === "request.security") {
      const aa = call.fun_actual_args?.();
      const positional = aa?.pos_args?.();
      const e = (positional ? this.host.positionalArgs(positional)[2] : undefined)
        ?? aa?.kw_args?.()?.kw_arg?.().find((k: any) => k.id().getText() === "expression")?.arith_expr?.();
      return this.safeNode(e, scope);
    }
    if (this.isRequestName(text)) return false;
    const dot = text.indexOf(".");
    if (dot < 0) return !HANDLE_FUNCTIONS.has(text) && !this.importAliases.has(text);
    if (text === "str.split" || text === "ta.pivot_point_levels") return false;   // both return an array
    return VALUE_NAMESPACES.has(text.slice(0, dot));
  }

  private safeCompound(k: any, scope: FnScope | null): boolean {
    switch (rule(k)) {
      case "Once_exprContext": return true;
      default: {
        for (const ch of kids(k)) {
          const r = rule(ch);
          if (r === "Stmts_blockContext" || r === "Local_stmt_singlelineContext") { if (!this.blockValueSafe(ch, scope)) return false; }
          else if (r === "If_exprContext") { if (!this.safeCompound(ch, scope)) return false; }
          else if (r === "Switch_bodyContext") {
            for (const c of kids(ch)) {
              if (rule(c) !== "Switch_caseContext") continue;
              for (const b of kids(c)) if ((rule(b) === "Stmts_blockContext" || rule(b) === "Local_stmt_singlelineContext") && !this.blockValueSafe(b, scope)) return false;
            }
          }
        }
        return true;
      }
    }
  }

  private lastContent(block: any): any | null {
    let last: any = null;
    const visit = (n: any): void => {
      for (const ch of kids(n)) {
        if (rule(ch) === "Local_stmt_contentContext") last = ch;
        else if (STRUCTURE.has(rule(ch)) && rule(ch) !== "If_exprContext") visit(ch);
      }
    };
    visit(block);
    return last;
  }

  private blockValueSafe(block: any, scope: FnScope | null): boolean {
    return this.contentValueSafe(this.lastContent(block), scope);
  }

  private contentValueSafe(c: any, scope: FnScope | null): boolean {
    if (!c) return true;
    const first = c.getChild(0);
    switch (rule(first)) {
      case "Var_defContext": case "Var_defsContext": case "Var_assignContext":
        return this.safeNode(first.arith_expr(), scope);
      case "Arith_exprContext": case "Arith_exprsContext":
        return this.safeNode(first, scope);
      case "Fun_callContext": return this.safeNode(first, scope);
      default:
        return COMPOUNDS.has(rule(first)) ? this.safeCompound(first, scope) : true;
    }
  }

  private fnScopeOf(info: FnInfo): FnScope {
    const locals = new Map<string, any[]>();
    const walk = (n: any): void => {
      const r = rule(n);
      if (r === "Var_defContext" || r === "Var_assignContext") {
        const name = rootOf(n.id().getText());
        (locals.get(name) ?? locals.set(name, []).get(name)!).push(n.arith_expr());
      } else if (r === "Var_defsContext") {
        for (const id of n.ids_array().id()) {
          const name = rootOf(id.getText());
          (locals.get(name) ?? locals.set(name, []).get(name)!).push(n.arith_expr());
        }
      } else if (r === "For_in_exprContext") {
        for (const ch of kids(n)) {
          if (rule(ch) === "IdContext") locals.set(rootOf(ch.getText()), [{ unsafe: true }]);
        }
      }
      for (const ch of kids(n)) walk(ch);
    };
    info.nodes.forEach(walk);
    for (const n of info.facts.unsafe) locals.set(n, [{ unsafe: true }]);
    return { params: info.params, locals, visiting: new Set() };
  }

  /** Whether every value a function can return is a plain value. */
  private fnReturnsValue(name: string): boolean {
    const hit = this.fnSafeMemo.get(name);
    if (hit !== undefined) return hit;
    this.fnSafeMemo.set(name, true);
    const info = this.fns.get(name);
    let ok = !!info;
    if (info) {
      const scope = this.fnScopeOf(info);
      for (const d of info.nodes) {
        const body = d.getChild(d.getChildCount() - 1);
        const last = rule(body) === "Fun_body_singlelineContext" ? this.lastContent(body.local_stmt_singleline()) : this.lastContent(body);
        if (!this.contentValueSafe(last, scope)) { ok = false; break; }
      }
    }
    this.fnSafeMemo.set(name, ok);
    return ok;
  }

  // ── Slices ───────────────────────────────────────────────────────────────

  /** The statement a node sits in, climbing out of expressions; null inside a function body. */
  private enclosing(node: any): { stmt: Stmt | null; fn: string | null } {
    for (let n = node; n; n = n.parent) {
      const st = this.byNode.get(n);
      if (st) return { stmt: st, fn: null };
      const r = rule(n);
      if (r === "Fun_def_singlelineContext" || r === "Fun_def_multilineContext") return { stmt: null, fn: n.id().getText() };
    }
    return { stmt: null, fn: null };
  }

  /** The statements that run the site's expression's request: its own, or the callers of the function around it. */
  private siteStatements(call: any): Stmt[] {
    const { stmt, fn } = this.enclosing(call);
    if (stmt) return [stmt];
    if (!fn) return [];
    const out: Stmt[] = [];
    const seen = new Set<string>([fn]);
    const queue = [fn];
    while (queue.length) {
      const f = queue.pop()!;
      for (const st of this.callers.get(f) ?? []) out.push(st);
      for (const [other, info] of this.fns) {
        if (!seen.has(other) && info.facts.calls.has(f)) { seen.add(other); queue.push(other); }
      }
    }
    return out;
  }

  /**
   * The statement ids a requested-context run for this request's expression must execute, or null when the
   * whole script must run. `call` is the request call, `expression` its deferred expression argument.
   */
  sliceFor(call: any, expression: any): SiteSlice {
    const hit = this.memo.get(expression);
    if (hit) return hit;
    const result = this.compute(call, expression);
    this.memo.set(expression, result);
    return result;
  }

  private compute(call: any, expression: any): SiteSlice {
    return this.closureOf(this.siteStatements(call), this.factsOf(expression), true);
  }

  /**
   * For a site `sliceFor` gives no slice (it reads an array, a map, a matrix, an object or `strategy.*`): every statement
   * its expression can depend on, counting every statement that names such a value (a call given it may change it, and
   * a function called there that names it too). Not a slice to run (the run is the whole script), but what tells a
   * statement the expression needs from one kept only for its own request (Context.extraStatement).
   */
  marksFor(call: any, expression: any): number[] {
    return this.closureOf(this.siteStatements(call), this.factsOf(expression), true, true).ids!;
  }

  /**
   * Whether a request's expression reads nothing of the function around it: none of that function's parameters or
   * locals (so nothing the callers pass in or the enclosing frame holds), no request of its own, and no kept call. A
   * request like that, asked from several enclosing requested contexts, asks the same thing in each.
   */
  closed(call: any, expression: any): boolean {
    const { stmt, fn } = this.enclosing(call);
    if (stmt || !fn) return false;
    const info = this.fns.get(fn);
    if (!info) return false;
    const f = this.factsOf(expression);
    if (f.requests.length || f.kept) return false;
    const locals = this.fnLocalNames(info);
    for (const r of f.reads) if (locals.has(r)) return false;
    for (const c of f.calls) { const k = this.closure(c); if (k.requests || k.kept) return false; }
    return true;
  }

  /**
   * Whether a closed request's expression reads no script variable whose value differs between enclosing contexts: only
   * names built from inputs and constants (and built-ins). Evaluated in place in an enclosing requested-context run, the
   * expression reads script variables from that run, so only such a request gives the same value in every enclosing run.
   */
  pure(call: any, expression: any): boolean {
    const { fn } = this.enclosing(call);
    if (!fn || !this.fns.has(fn)) return false;
    const f = this.factsOf(expression);
    const same = (name: string): boolean => {
      if (!this.defRhs.has(name)) return true;
      const d = this.constantGlobal(name);
      return !!d && !d.sym && !d.tf && !d.other;
    };
    for (const r of f.reads) if (!same(r)) return false;
    for (const c of f.calls) for (const r of this.closure(c).reads) if (!same(r)) return false;
    return true;
  }

  /**
   * For a closed request that is not pure: the script variables it reads (directly or through the functions it calls)
   * that are constant within one context but may differ between contexts (built from inputs, constants, `timeframe.*` and
   * `syminfo.*`), sorted; null when it reads any other script variable, or one a local of the function around it
   * would hide at the call site. Requests asked from enclosing contexts that hold equal values for these are the same.
   */
  contextConstants(call: any, expression: any): string[] | null {
    const { fn } = this.enclosing(call);
    const info = fn ? this.fns.get(fn) : undefined;
    if (!info) return null;
    const locals = this.fnLocalNames(info);
    const f = this.factsOf(expression);
    const names = new Set<string>(f.reads);
    for (const c of f.calls) this.closure(c).reads.forEach((r) => names.add(r));
    const keys: string[] = [];
    for (const name of names) {
      if (!this.defRhs.has(name)) continue;
      const d = this.constantGlobal(name);
      if (d && !d.sym && !d.tf && !d.other) continue;   // pure
      if (locals.has(name) || !this.contextConstantGlobal(name)) return null;
      keys.push(name);
    }
    return keys.length ? keys.sort() : null;
  }

  /** Timeframe members that are the same on every bar of a context. */
  private static readonly TIMEFRAME_VALUES = new Set([
    "period", "multiplier", "isdaily", "isweekly", "ismonthly", "isintraday", "isminutes", "isseconds", "isticks", "isdwm", "main_period",
  ]);
  private static readonly TIMEFRAME_CALLS = new Set(["in_seconds", "from_seconds"]);
  /** Namespaces whose functions give the same value for the same arguments (`math.random` is the exception). */
  private static readonly DETERMINISTIC_NAMESPACES = new Set(["input", "math", "str", "color"]);
  private ctxConstMemo = new Map<string, boolean>();

  /**
   * Whether a script-scope name is defined once, at the top of the script, without `var`/`varip`, from literals, inputs,
   * `timeframe.*`/`syminfo.*` values and other such names alone: its value is fixed for a context, with no history, series,
   * state, user function or call whose result changes from bar to bar.
   */
  private contextConstantGlobal(name: string): boolean {
    const hit = this.ctxConstMemo.get(name);
    if (hit !== undefined) return hit;
    this.ctxConstMemo.set(name, false);   // a cycle is not constant
    const defs = this.defsIndex.get(name) ?? [];
    const rhs = this.defRhs.get(name) ?? [];
    let ok = defs.length === 1 && rhs.length === 1 && !defs[0].parent && !this.unsafe.has(name);
    if (ok) {
      const d = defs[0].node.getChild(0);
      ok = rule(d) === "Var_defContext" && !d.decl_mod?.();
    }
    if (ok) {
      const walk = (n: any): boolean => {
        if (!n) return true;
        if (kids(n).length === 0 && n.getText() === "[") return false;   // a history reference, a tuple or an array
        if (rule(n) === "IdContext") {
          const parent = n.parent;
          if (rule(parent) === "Kw_argContext" && parent.id() === n) return true;
          const text: string = n.getText();
          if (rule(parent) === "Fun_callContext" && parent.id() === n) {
            const dot = text.indexOf(".");
            const ns = dot < 0 ? text : text.slice(0, dot), last = text.slice(dot + 1);
            if (ns === "timeframe") return SlicePlan.TIMEFRAME_CALLS.has(last);
            if (ns === "syminfo") return true;
            return SlicePlan.DETERMINISTIC_NAMESPACES.has(ns) && text !== "math.random";
          }
          const root = rootOf(text);
          if (text === "na" || text === "true" || text === "false") return true;
          if (root === "timeframe") return SlicePlan.TIMEFRAME_VALUES.has(text.slice(root.length + 1));
          if (root === "syminfo") return true;
          if (this.defRhs.has(root)) {
            const c = this.constantGlobal(root);
            return (!!c && !c.sym && !c.tf && !c.other) || this.contextConstantGlobal(root);
          }
          return !this.host.differsByContext(n);
        }
        if (rule(n) === "Fun_callContext" && this.host.userCallee(n)) return false;
        return kids(n).every(walk);
      };
      ok = walk(rhs[0]);
    }
    this.ctxConstMemo.set(name, ok);
    return ok;
  }

  /**
   * The statements that run on a requested-context run for another symbol, another timeframe, or either: the requests
   * that read `syminfo.*` or `timeframe.*` and what they depend on. Null for one that cannot be sliced.
   */
  conditional(): { sym: number[] | null; tf: number[] | null; both: number[] | null } {
    this.cond ??= {
      sym: this.closureOf(this.stmts.filter((s) => s.cond === 1), null, false).ids,
      tf: this.closureOf(this.stmts.filter((s) => s.cond === 2), null, false).ids,
      both: this.closureOf(this.stmts.filter((s) => s.cond === 3), null, false).ids,
    };
    return this.cond;
  }
  private cond: { sym: number[] | null; tf: number[] | null; both: number[] | null } | null = null;

  private closureOf(seeds: Stmt[], expression: Facts | null, withKeepers: boolean, everyUse = false): SiteSlice {
    const included = new Set<Stmt>();
    const names = new Set<string>();
    const fnDone = new Set<string>();
    const namesIt = (st: Stmt, n: string): boolean =>
      st.facts.reads.has(n) || [...st.facts.calls].some((fn) => this.closure(fn).reads.has(n));
    const needName = (n: string): void => {
      if (names.has(n)) return;
      names.add(n);
      for (const st of this.defsIndex.get(n) ?? []) include(st);
      if (everyUse && this.unsafe.has(n)) for (const st of this.stmts) if (namesIt(st, n)) include(st);
      const def = this.host.inlinableGlobals.get(n);
      if (def) addFacts(this.factsOf(def));
    };
    const addFacts = (f: Facts): void => {
      f.reads.forEach(needName);
      for (const fn of f.calls) {
        if (fnDone.has(fn)) continue;
        fnDone.add(fn);
        this.closure(fn).reads.forEach(needName);
      }
    };
    const include = (st: Stmt): void => {
      if (included.has(st)) return;
      included.add(st);
      addFacts(st.facts);
      // Counting every use: a statement that binds a name to a reference (`b = a`, `b = obj.arr`, `other = obj`) makes
      // it another way to change what it refers to, so the statements that use the alias count too. TradingView, v6
      // (probes r2rev-2026-12/a1): an invalid-timeframe request pushed through `b = a`, through `b = h.arr` or into
      // `other.x` with `other = bx` stops the script with RE10061 when the requested expression reads `a`, `h.arr` or
      // `bx.x`. A tuple is not followed: pushed through `[b, d] = f()` returning `[a, c]`, the script runs on.
      if (everyUse) for (const d of st.facts.binds) if (this.unsafe.has(d)) needName(d);
      if (st.parent) include(st.parent);
      if (st.loop) for (const f of st.flows) include(f);
    };
    for (const st of seeds) include(st);
    if (expression) addFacts(expression);
    if (withKeepers) for (const st of this.stmts) if (st.keeper) include(st);

    const blocked = everyUse ? [] : [...names].filter((n) => this.unsafe.has(n));
    if (blocked.length) return { ids: null, blocked };
    return { ids: [...included].map((s) => s.id).sort((a, b) => a - b) };
  }

  private factsOf(node: any): Facts {
    const f = newFacts();
    this.collect(node, f);
    return f;
  }
}

interface FnScope {
  params: Set<string>;
  locals: Map<string, any[]>;
  visiting: Set<string>;
}
