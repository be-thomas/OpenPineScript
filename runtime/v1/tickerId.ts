/**
 * Ticker ids with modifiers, written as TradingView writes them.
 *
 * `ticker.modify(syminfo.tickerid, session.extended)` and `ticker.new("BINANCE", "BTCUSDT",
 * session.extended)` print as `={"session":"extended","symbol":"BINANCE:BTCUSDT"}`: `=`, then a JSON
 * object with sorted keys; with an adjustment, `={"adjustment":"dividends","symbol":"BINANCE:BTCUSDT"}`.
 * The regular session is the default and leaves the plain symbol (TradingView probe
 * vprobe-drawings-2026-12 tk_v1..v6, tkm_v4). A plain id has no modifiers.
 *
 * `ticker.heikinashi(id)` prints `={"inputs":{},"symbol":"BINANCE:BTCUSDT","type":"BarSetHeikenAshi@tv-basicstudies-60!"}`,
 * the modifiers nested in `symbol` (vprobe-drawings2-2026-12 tkh_v5/tkh_v6). Inside the engine the same id
 * is the marked form `heikinashi:<symbol>` that data lookups read (`toInternalTickerId`).
 *
 * Lives outside ./stdlib/ because every export there becomes a Pine built-in.
 */

export interface TickerParts {
    /** A leading chart-type marker such as "heikinashi:", kept so it survives a modification. */
    prefix: string;
    symbol: string;
    mods: Record<string, string>;
}

// `renko{...}:` and `linebreak{...}:` carry their parameters (chartTypes.ts).
const MARKER = /^(?:heikinashi|(?:renko|linebreak)\{[^}]*\}|renko|linebreak|kagi|pointfigure|range):/i;

const HEIKINASHI_TYPE = "BarSetHeikenAshi@tv-basicstudies-60!";

/** Splits an id into its symbol and modifiers. */
export function parseTickerId(id: string): TickerParts {
    const prefix = MARKER.exec(id)?.[0] ?? "";
    const rest = id.slice(prefix.length);
    if (rest.startsWith("={")) {
        try {
            const o = JSON.parse(rest.slice(1));
            if (o && o.type === HEIKINASHI_TYPE && o.symbol !== undefined) {
                const inner = typeof o.symbol === "string" ? { symbol: o.symbol } : o.symbol;
                const { symbol, ...mods } = inner;
                return { prefix: "heikinashi:", symbol, mods: mods as Record<string, string> };
            }
            if (o && typeof o.symbol === "string") {
                const { symbol, ...mods } = o;
                return { prefix, symbol, mods: mods as Record<string, string> };
            }
        } catch { /* not ours: a plain id */ }
    }
    return { prefix, symbol: rest, mods: {} };
}

/** The id for `symbol` with `mods` (empty values are dropped). */
export function buildTickerId(symbol: string, mods: Record<string, string>, prefix = ""): string {
    if (prefix.toLowerCase() === "heikinashi:") {
        const inner = buildTickerId(symbol, mods);
        return `={"inputs":{},"symbol":${inner.startsWith("=") ? inner.slice(1) : JSON.stringify(inner)},"type":"${HEIKINASHI_TYPE}"}`;
    }
    const keys = Object.keys(mods).filter(k => mods[k] !== "").sort();
    if (keys.length === 0) return prefix + symbol;
    const o: Record<string, string> = {};
    for (const k of keys) o[k] = mods[k];
    o.symbol = symbol;
    const sorted: Record<string, string> = {};
    for (const k of Object.keys(o).sort()) sorted[k] = o[k];
    return prefix + "=" + JSON.stringify(sorted);
}

/**
 * `adjustment_dividends` is printed `dividends`, and the v1-v3 session values `regular_session` and
 * `extended_session` (the flat `session.regular` of those versions) print as `regular` and `extended`; the defaults ("regular", "…_inherit") are not written. */
export function modifierValue(value: any): string {
    if (value === undefined || value === null) return "";
    const v = String(value).replace(/^(?:adjustment|backadjustment|settlement_as_close)_/, "").replace(/^(regular|extended)_session$/, "$1");
    return v === "regular" || v === "inherit" ? "" : v;
}

/** `symbol` modified: each given argument replaces that modifier, an unset one is kept. */
export function modifyTickerId(
    id: string, args: { session?: any; adjustment?: any; backadjustment?: any; settlement_as_close?: any },
): string {
    const p = parseTickerId(id);
    const mods = { ...p.mods };
    for (const k of ["session", "adjustment", "backadjustment", "settlement_as_close"] as const) {
        if (args[k] === undefined || args[k] === null) continue;
        const v = modifierValue(args[k]);
        if (v === "") delete mods[k]; else mods[k] = v;
    }
    return buildTickerId(p.symbol, mods, p.prefix);
}

/**
 * The id as data lookups know it: a Heikin-Ashi id in TradingView's JSON form becomes the marked
 * `heikinashi:<symbol>` (the symbol carrying its own modifiers), anything else is unchanged.
 */
export function toInternalTickerId(id: string): string {
    if (!id.startsWith("={")) return id;
    const p = parseTickerId(id);
    if (p.prefix === "") return id;
    const plain = buildTickerId(p.symbol, p.mods);
    return p.prefix + plain;
}
