/**
 * Two declaration rules TradingView's compiler applies at v5 and v6 (compile
 * checks, 2026-12-13, probes for the prod-errors round):
 *
 *   `x = 1` then `x = 2` in the same scope     v5 "'x' is already defined"
 *                                               v6 "\"x\" is already defined"
 *   `g := 1` / `g += 1` inside a function body  v5 "Cannot modify global variable 'g' in function"
 *   on a variable declared outside it           v6 the same with double quotes
 *
 * and what they leave alone (same probes): the same name in sibling blocks or
 * in two `for` loops, a function-local `x = 2.0` shadowing a global and then
 * reassigned, and a global object's field (`p.v := 1`) or array (`a.push`)
 * changed from a function.
 *
 * Scopes are the parse tree's own: every indented block (`local_stmts_multiline`),
 * a single-line body (`local_stmt_singleline`), a `for` / `for … in` loop for
 * its counter, and a function or method for its parameters.
 */

type Scope = { names: Set<string>; fn: boolean };

const BLOCKS = new Set(["Local_stmts_multilineContext", "Local_stmt_singlelineContext"]);

function kids(node: any): any[] {
  const out: any[] = [];
  const n = typeof node?.getChildCount === "function" ? node.getChildCount() : 0;
  for (let i = 0; i < n; i++) out.push(node.getChild(i));
  return out;
}

export function enforceDeclarationRules(
  root: any,
  version: number,
  err: (ctx: any, message: string) => Error,
): void {
  const q = (name: string) => (version === 5 ? `'${name}'` : `"${name}"`);
  const scopes: Scope[] = [{ names: new Set(), fn: false }];

  const declare = (name: string, at: any) => {
    const top = scopes[scopes.length - 1];
    if (top.names.has(name)) throw err(at, `${q(name)} is already defined`);
    top.names.add(name);
  };

  const assign = (name: string, at: any) => {
    let crossedFunction = false;
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i].names.has(name)) {
        if (crossedFunction) throw err(at, `Cannot modify global variable ${q(name)} in function`);
        return;
      }
      if (scopes[i].fn) crossedFunction = true;
    }
  };

  const walk = (node: any): void => {
    if (!node) return;
    const kind: string = node.constructor?.name ?? "";

    if (BLOCKS.has(kind)) {
      scopes.push({ names: new Set(), fn: false });
      for (const c of kids(node)) walk(c);
      scopes.pop();
      return;
    }

    switch (kind) {
      case "Fun_def_singlelineContext":
      case "Fun_def_multilineContext": {
        // A function's name is not a variable: `cr = cr(src, 9)` is fine.
        const params = node.fun_head?.()?.fun_param?.()?.map((p: any) => p.id?.()?.getText?.()) ?? [];
        scopes.push({ names: new Set(params.filter(Boolean)), fn: true });
        for (const c of kids(node)) if (c !== node.id?.()) walk(c);
        scopes.pop();
        return;
      }
      case "For_exprContext":
      case "For_in_exprContext": {
        scopes.push({ names: new Set(), fn: false });
        for (const c of kids(node)) walk(c);
        scopes.pop();
        return;
      }
      case "Var_defContext": {
        // The initialiser is read before the name exists: `x = x + 1` at a
        // function's top reads the outer `x`.
        for (const c of kids(node)) walk(c);
        const name = node.id?.()?.getText?.();
        if (name && name !== "_" && !name.includes(".")) declare(name, node);
        return;
      }
      case "Var_defsContext": {
        for (const c of kids(node)) walk(c);
        for (const id of node.ids_array?.()?.id?.() ?? []) {
          const name = id.getText();
          if (name && name !== "_" && !name.includes(".")) declare(name, node);
        }
        return;
      }
      case "Var_assignContext": {
        const name = node.id?.()?.getText?.();
        if (name && !name.includes(".")) assign(name, node);
        break;
      }
    }
    for (const c of kids(node)) walk(c);
  };

  walk(root);
}
