/**
 * The `runtime.*` namespace — v5's script-authored failure path.
 *
 * One member: `runtime.error(message)`, which halts the script with the
 * author's own message. It exists so a script can refuse to produce numbers it
 * knows are wrong — the same stance this engine takes everywhere else — rather
 * than plotting `na` and leaving the reader to guess why.
 */

import { Context } from "../context";
import { val } from "../../../utils/v2/common";

/**
 * Thrown by `runtime.error`. A distinct class so a host can tell an intentional
 * script-level halt from an engine defect: the first is the script working as
 * written, the second is a bug here.
 */
export class PineRuntimeError extends Error {
    /**
     * True only for `runtime.error(...)`: the script's own message. The same
     * class also carries limits TradingView enforces at run time ("String is
     * too long ..."), which are failures, not the script speaking.
     */
    public readonly fromScript: boolean;
    constructor(message: string, public readonly bar: number, fromScript = false) {
        super(message);
        this.name = "PineRuntimeError";
        this.fromScript = fromScript;
    }
}

export const runtime = {
    error: (ctx: Context, message: any): never => {
        // An imported library's own top-level code is its demo: TradingView shows
        // none of its plots or drawings in the importing script, and a guard there
        // that fires does not stop it either (jason5480/tts_convention/7's demo
        // handshake check fired in the engine; both TradingView captures that
        // import it ran). Only the library's exported functions run for real.
        if (ctx?.inLibraryTopLevel?.()) return undefined as never;
        // The script's own state evaluated in a requested context (Context.runInContext, `ctx.main` set) does not
        // raise a script-scope runtime.error: `if timeframe.in_seconds() > 86400` / `runtime.error(...)` at the top
        // with request.security(tickerid, "W", f()) and f reading a `var` runs clean on TradingView, while the
        // same guard INSIDE f stops the script (RE10142), v5 and v6 (probes _probes/r3a-2026-12 batch2 i-secerrvar,
        // j-secerrfn).
        if (ctx?.main && ctx.atScriptScope()) return undefined as never;
        const text = val(message);
        throw new PineRuntimeError(
            text === null || text === undefined ? "" : String(text),
            ctx.currentBarIndex,
            true,
        );
    },
};
