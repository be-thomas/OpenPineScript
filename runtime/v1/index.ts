/**
 * runtime/v1/index.ts
 * - Compiles Transpiled JS into a VM Script
 * - Injects Standard Library (UI, TA, Math)
 * - Bridges Context Data to Sandbox
 */
import { createStdlib, viewFor } from "./stdlib";
import { Context } from "./context";
import { PREFIX } from "../../utils/v2/common";
import { UNIMPLEMENTED_BUILTINS } from "./stdlib/renames";
export { Context };

/**
 * Helper: Recursively injects standard library functions with prefixes at EVERY level.
 */
function injectStdlib(target: any, lib: any, prefix: string) {
    for (const [key, val] of Object.entries(lib)) {
        // 1. Identify the new key with the prefix
        const prefixedKey = prefix + key;

        if (isPlainObject(val)) {
            // 2. If it's a namespace/object, create a new target object
            const namespaceObj: any = {};
            // 3. RECURSE: Dig deeper into the object to prefix its children
            injectStdlib(namespaceObj, val, prefix);

            // 3b. A namespace root may ALSO be a value. `session` is v1–v3's
            // input-type constant and v5's `session.*` namespace at the same
            // time, so createStdlib gives it a non-enumerable `valueOf`. The
            // fresh object built at (2) would drop it, and `input(1, type =
            // session)` would then record `[object Object]` as the input type.
            for (const key of ["valueOf", "toString"]) {
                const own = Object.getOwnPropertyDescriptor(val, key);
                if (own) Object.defineProperty(namespaceObj, key, own);
            }

            target[prefixedKey] = namespaceObj;
        } else {
            // 4. It's a function or primitive, just assign it
            target[prefixedKey] = val;

            // 5. A namespace can hang off a CALLABLE.
            //
            // `plot` is a function AND `plot.style_line` is a constant; the same
            // holds for `color`, `input`, `hline` and `dayofweek`. createStdlib
            // attaches those members to the function object, where the recursion
            // in (3) never reaches them — so the sandbox got `opsv2_plot` with a
            // plain `style_line` on it, while the emitter looks for
            // `opsv2_plot.opsv2_style_line`, and every one of those constants
            // read as `undefined`.
            //
            // Calls hid this completely: `color.new(...)` is emitted as
            // `ctx.builtin("color.new")` and never touches the sandbox tree, so
            // only namespaced CONSTANTS were affected.
            if (typeof val === "function") {
                for (const [member, memberVal] of Object.entries(val)) {
                    if (member.startsWith(prefix)) continue;
                    (val as any)[prefix + member] = memberVal;
                }
            }
        }
    }
}

function isPlainObject(val: any) {
    return typeof val === 'object' && val !== null && !Array.isArray(val) && val.constructor === Object;
}

/**
 * Initializes the sandbox environment, injecting the stdlib, 
 * series pointers, and legacy variables exactly once.
 */
function initializeSandbox(sandbox: any, ctx: Context) {
    if (!sandbox.__opsv2_initialized) {
        sandbox.ctx = ctx;
        // Back-reference so security() can rebind global series during HTF eval (P1).
        (ctx as any).__sandbox = sandbox;

        // Create & Inject Library
        const lib = createStdlib(ctx); 
        injectStdlib(sandbox, lib, PREFIX);

        // Inject Core Series Variables (Pointers to the arrays in Context)
        sandbox[`${PREFIX}open`] = ctx.vars.get(`${PREFIX}open`);
        sandbox[`${PREFIX}high`] = ctx.vars.get(`${PREFIX}high`);
        sandbox[`${PREFIX}low`] = ctx.vars.get(`${PREFIX}low`);
        sandbox[`${PREFIX}close`] = ctx.vars.get(`${PREFIX}close`);
        sandbox[`${PREFIX}volume`] = ctx.vars.get(`${PREFIX}volume`);
        sandbox[`${PREFIX}time`] = ctx.vars.get(`${PREFIX}time`);
        
        sandbox[`${PREFIX}na`] = ctx.opsv2_na;

        // The bar counter is one series with two spellings. Bind BOTH names to
        // it, then let the profile's poison pills below remove whichever one is
        // not spellable at this version: v1-v3 mandate 'n', v4+ renamed it to
        // 'bar_index'.
        //
        // Binding only 'n' (as this did) meant inverting profile.banned for v4
        // would poison 'n' correctly but leave 'bar_index' unbound — a
        // ReferenceError through `with(sandbox)` rather than the series.
        const barCounter = ctx.vars.get(`${PREFIX}bar_index`);
        sandbox[`${PREFIX}n`] = barCounter;
        sandbox[`${PREFIX}bar_index`] = barCounter;

        // POISON PILLS, part 1: Pine names this engine knowingly does not
        // implement. The volume family — accdist, obv, pvt and the rest — is
        // implemented at v4–v6, where TradingView was probed; v1–v3 were not,
        // so there the flat names are refused rather than guessed.
        //
        // They are BOUND rather than left absent so that the emitter can tell
        // "real Pine, not implemented here" from "not a Pine name at all" and
        // report each correctly. Throwing on READ rather than at compile time
        // is what keeps a script runnable when it only mentions one in a branch
        // the user's inputs never select — which is exactly what
        // conformance/v3/corpus/cci_commodity_channel_index.pine does.
        //
        // A DOTTED name is poisoned on its namespace OBJECT, not on the sandbox.
        // `ta.accdist` is what v5 writes and the emitter renders it
        // `opsv2_ta.opsv2_accdist`; defining a sandbox property whose NAME
        // contains a dot creates something no identifier can reach, so the v5
        // spelling read `undefined` and every bar of
        //
        //     osc = ta.ema(ta.accdist, fast) - ta.ema(ta.accdist, slow)
        //
        // — TradingView's own Chaikin oscillator example — was NaN, with no
        // diagnostic, while the v4 script one page over correctly refused. The
        // whole point of the register is that the two cases differ.
        const view = viewFor(ctx.profile.version);
        for (const name of UNIMPLEMENTED_BUILTINS) {
            // A version that implements the name keeps its binding.
            if (view[name]) continue;
            const dot = name.indexOf(".");
            const target = dot < 0 ? sandbox : sandbox[`${PREFIX}${name.slice(0, dot)}`];
            const key = `${PREFIX}${dot < 0 ? name : name.slice(dot + 1)}`;
            if (!target || typeof target !== "object") continue;
            Object.defineProperty(target, key, {
                get() {
                    throw compileTimeError(
                        `'${name}' is a Pine built-in that this engine does not ` +
                        `implement at Pine Script v${ctx.profile.version}; it is not ` +
                        `yet verified against TradingView there. See ` +
                        `runtime/v1/stdlib/renames.ts.`,
                    );
                },
                configurable: true, enumerable: false,
            });
        }

        // POISON PILLS, part 2: identifiers that exist in the engine but are not spellable
        // at this language version — v1–v3 mandate 'n' and ban 'bar_index'; v4+
        // invert that. As own getters they resolve through `with(sandbox)` and are
        // hit before the outer scope, so the throw happens on read.
        for (const [name, message] of ctx.profile.banned) {
            Object.defineProperty(sandbox, `${PREFIX}${name}`, {
                get() { throw compileTimeError(message); },
                configurable: true, enumerable: false,
            });
        }

        Object.defineProperty(sandbox, '__opsv2_initialized', {
            value: true, writable: true, enumerable: false
        });
    }
}

/**
 * An error about the SCRIPT rather than about what it did with the data: a
 * built-in this engine lacks, a name the language version bans. Thrown when the
 * name is read, which for a script's first bar is the compile dry run, and the
 * session reports it as a compile error there and not as a run-time one.
 */
function compileTimeError(message: string): Error {
    return Object.assign(new Error(message), { compileTime: true });
}

/**
 * Browser-safe script host (replaces node:vm — enables the Web Worker runtime).
 * Wraps the transpiled body in a function whose free variables (`ctx`,
 * `opsv2_*`, …) resolve against `sandbox` via `with`. Names absent from the
 * sandbox (Math, Number, NaN, …) fall through to the real globals. Closures
 * created inside (e.g. security() thunks) keep dynamic `with`-scope lookup, so
 * rebinding sandbox globals at call time is observed — the basis for HTF eval.
 */
function defineMain(jsCode: string, sandbox: any): () => any {
    let factory: (sb: any) => () => any;
    try {
        // eslint-disable-next-line no-new-func
        factory = new Function("sandbox", `with (sandbox) { return function() { ${jsCode} }; }`) as any;
    } catch (e) {
        throw new Error(`Script Compilation Failed: ${e instanceof Error ? e.message : "Unknown error"}`);
    }
    return factory(sandbox);
}

export function run(jsCode: string, ctx: Context, sandbox: any): any {
    initializeSandbox(sandbox, ctx);
    ctx.reset();
    return defineMain(jsCode, sandbox)();
}

/** FNV-1a of a script's JavaScript, with its length: names the script without keeping its text. */
function hashText(text: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return `${text.length}:${h >>> 0}`;
}

export function compile(jsCode: string, ctx: Context, sandbox: any) {
    // 1. ONE-TIME INITIALIZATION
    initializeSandbox(sandbox, ctx);

    // 2. DEFINE THE EXECUTOR (browser-safe; no node:vm)
    const main = defineMain(jsCode, sandbox);
    // A requested context runs the same body (Context.runInContext).
    ctx.__main = main;
    ctx.__scriptHash = hashText(jsCode);
    // A sliced run executes a copy of the body with each statement's guard decided (`Context.runInContext`): the
    // statements outside the slice stay declared but are neither evaluated nor walked on every bar.
    const GUARD = /\(ctx\.contextRun === null \|\| ctx\.inSlice\((\d+)\)\)/g;
    const byMask = new Map<string, () => any>();
    ctx.__mainFor = (mask: Uint8Array) => {
        const key = mask.join("");
        let m = byMask.get(key);
        // Least recently used first: a hit moves the body to the end.
        if (m) byMask.delete(key);
        else {
            if (byMask.size >= 16) byMask.delete(byMask.keys().next().value!);
            // A script whose requests need marks (Context.extraStatement) marks each statement the body runs.
            const marks = ctx.slicesMark();
            m = defineMain(jsCode.replace(GUARD, (_, id) => mask[+id] === 0 ? "(false)"
                : !marks ? "(true)" : `(ctx.markStatement(${id}))`), sandbox);
        }
        byMask.set(key, m);
        return m;
    };
    ctx.clearSlices();

    // 3. RETURN THE EXECUTOR
    // sandbox.opsv2_close points at the Series object that ctx.setBar() mutates,
    // so each call sees the current bar with no manual primitive syncing.
    return () => main();
}

// Embeddable session/render-model API (see session.ts).
export { Session, runScript, buildRenderModel, PROTOCOL_VERSION, ENGINE_VERSION } from "./session";
export type { Compiled, SimResult, RenderSeries, RenderDelta, EngineError, InputView, Candle, ChartSettings, RunOptions } from "./session";
export type { Drawing, LogEntry, AlertEntry, AlertConditionDecl, PlotData, FillData, ScriptMeta, SecurityCandle, InputDef, Trade, Position } from "./context";
