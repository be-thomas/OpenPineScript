/**
 * runtime/v1/stdlib/core.ts
 * Core functions for Pine Script v2 (Strict Compliance)
 */
import { jcos, jexp, jlog, jlog10, jpow, jsin, jtan } from "./jmath";

// Helper: Auto-unwrap Series objects if they are passed directly to global functions
function val(x: any): any {
    if (x !== null && x !== undefined && typeof x.valueOf === 'function') {
        return x.valueOf();
    }
    return x;
}




// --- Polymorphic Null Checks ---


// na(x): Returns true if x is NaN or infinite (number) or null/undefined (string/bool).
// Division by zero keeps its IEEE result (close / 0.0 is Infinity, 0.0 / 0.0 is NaN) and na()
// is true for both (TradingView probe v2: na(close / 0.0), na(0.0 / 0.0), na(1 / 0) all true).
function isNaValue(x: any): boolean {
    const v = val(x);
    // The empty string IS the na string: `na("")` is true at v4, v5 and v6 (TradingView probes
    // _probes/trades-2026-12/numna-v4-out, numna-v5-out, strna-v6b-out).
    return v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) || v === '';
}

// na(x) as the script calls it: also true for the id of a drawing that is gone, deleted by the
// script or by the cap (see Context.isGoneDrawingId). `ctx` is the running script's context.
export function na(ctx: { isGoneDrawingId?(v: unknown): boolean } | undefined, x: any): boolean {
    if (isNaValue(x)) return true;
    return ctx?.isGoneDrawingId?.(val(x)) === true;
}

// nz(x, y): Returns x if valid, otherwise y (default 0). Whatever na() calls na is replaced,
// ±Infinity included (TradingView probe pr33-review/na-inf, v5 and v6: for x = close / 0,
// na(x) is true and nz(x, -1) is -1).
export function nz(x: any, y?: any): any {
    if (isNaValue(x)) return y !== undefined ? val(y) : 0;
    return val(x);
}


/**
 * $pick: the v1-v3 ternary. The transpiler emits `opsv2_$pick(ctx.truthy(c), T, F)`, so JS
 * evaluates the condition and then BOTH branches, in order (see `ternaryRunsBothBranches`),
 * and this keeps the one the condition picks. Internal: no allocation per evaluation.
 */
export function $pick(cond: boolean, t: any, f: any): any {
    return cond ? t : f;
}

// iff(cond, trueVal, falseVal): Functional ternary operator
export function iff(cond: any, t: any, f: any): any {
    return val(cond) ? val(t) : val(f);
}

// --- Arithmetic wrappers ---
//
// These exist for the BOOL coercion that v1-v3 perform (true -> 1, false -> 0),
// which plain JS `+` does not do for a Series-wrapped boolean.
//
// They used to ALSO coerce `na` to 0, described as a "Pine v2 arithmetic
// anomaly". It is not one. TradingView propagates `na` through arithmetic, and a
// 5,998-bar export settles it directly: `sma(close, 20) + 2 * stdev(close, 20)`
// is reported as `na` for the first 19 bars, where this engine reported a
// number. `na + na` came out as 0 and `na + 5` as 5.
//
// The consequence was worse than a wrong value. Every indicator's warm-up
// silently became a real number the moment it was combined with anything, so a
// whole class of disagreement could never surface.

const asNumber = (x: any): number => Number(val(x));

/**
 * `+` — numeric addition, or STRING CONCATENATION when either side is a string.
 *
 * Pine overloads `+` exactly as JavaScript does, and this used to coerce
 * unconditionally: `"a" + "b"` came out as `NaN`, because `Number("a")` is NaN.
 * Nothing caught it, because v1–v4 have almost no reason to build a string —
 * `tostring` exists and is rarely used, and a plot cannot show one.
 *
 * v5 makes it central. Pine Logs are how this project collects golden data
 * without a paid TradingView plan (see runtime/v1/stdlib/logging.ts), every
 * generated harness builds its CSV row with `str.tostring(x) + "," + …`, and
 * all seven of them logged the single string "NaN".
 */
export function safe_add(a: any, b: any): number | string {
    const x = val(a);
    const y = val(b);
    if (typeof x === "string" || typeof y === "string") {
        // `na` beside a string is the empty string (TradingView v4-v6: `na + "a"` is "a").
        const na = (z: any): boolean => typeof z !== "string" && (z === undefined || z === null || (typeof z === "number" && Number.isNaN(z)));
        return (na(x) ? "" : String(x)) + (na(y) ? "" : String(y));
    }
    return Number(x) + Number(y);
}

export function safe_sub(a: any, b: any): number {
    return asNumber(a) - asNumber(b);
}

/**
 * `a == b` and `a != b`, with both sides UNWRAPPED first.
 *
 * ── The bug this fixes ──────────────────────────────────────────────────────
 *
 * Every script variable is a Series OBJECT, and JavaScript compares two objects
 * with `==` by REFERENCE. So
 *
 *     x = 1.0
 *     y = 1.0
 *     equal = x == y      // false
 *
 * Two variables holding the same number were never equal, at any version. It
 * survived because the common shapes hide it: `x == 0` compares an object to a
 * primitive, which coerces through `valueOf`, and `<`, `>`, `<=`, `>=` coerce
 * unconditionally. Only `==` and `!=` between two variables reach the reference
 * comparison, and then they are silently, permanently false.
 *
 * ── Why `==` and not `===` after unwrapping ─────────────────────────────────
 *
 * Because objects must still compare by reference once unwrapped. An ENUM
 * member is a plain object with no `valueOf` of its own — deliberately, so that
 * two enums with identically named and titled fields are not equal, which is
 * the rule the manual states: "Scripts cannot compare members of different
 * enums ... even if the fields have identical names and titles." Unwrapping
 * leaves those objects alone, and `==` then does exactly the right thing for
 * both cases.
 *
 * `na` needs no special handling: it is NaN, and NaN equals nothing including
 * itself, which is what Pine reports for a comparison involving `na`.
 */
/**
 * TradingView treats two floats as equal when they differ by at most 1e-10
 * (absolute, at any magnitude). Measured with Pine Logs; see
 * dev-docs/tv-parity/ENGINE-BUGS.md section 5.
 */
export const FLOAT_TOLERANCE = 1e-10;

export function safe_eq(a: any, b: any): boolean {
    if (typeof a === "number" && typeof b === "number") {
        const d = a - b;
        return d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE;
    }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") {
        const d = x - y;
        return d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE;
    }
    if (typeof x === "string" && y !== y) return x === "";
    if (typeof y === "string" && x !== x) return y === "";
    return x == y;
}

/**
 * `a != b` is false when either side is `na`, at every version v1-v6. TradingView,
 * `x = bar_index % 2 == 0 ? na : close` (`n` at v1-v3): on all 150 na bars of each
 * of v1-v6, `x != 0`, `x == 0`, `x > 0`, `x < 0`, `x != x` and `x != 1` gave 0
 * (dev-docs/tv-parity/_probes/run-20261113-na-hma, run-20261113-na-v1v3). Where a
 * bool can be na (v1-v5) a ternary reads na as false, so those runs cannot tell
 * "false" from "na bool"; either way `true` was wrong. In a script, a guard like
 * `x != 0 ? a / x : 0.0` with `x` na therefore takes the `0.0` branch.
 */
export function safe_ne(a: any, b: any): boolean {
    if (typeof a === "number" && typeof b === "number") {
        const d = a - b;
        if (d !== d) return false;
        return !(d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE);
    }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") {
        const d = x - y;
        if (d !== d) return false;
        return !(d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE);
    }
    if (typeof x === "string" && y !== y) return x !== "";
    if (typeof y === "string" && x !== x) return y !== "";
    return x != y;
}

/**
 * Ordering comparisons share the equality tolerance: `a < b` is "less AND not
 * equal", `a <= b` is "less OR equal". A NaN difference fails every test, so
 * `na` stays false throughout, as before.
 */
export function safe_lt(a: any, b: any): boolean {
    if (typeof a === "number" && typeof b === "number") return a - b < -FLOAT_TOLERANCE;
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") return x - y < -FLOAT_TOLERANCE;
    return x < y;
}

export function safe_gt(a: any, b: any): boolean {
    if (typeof a === "number" && typeof b === "number") return a - b > FLOAT_TOLERANCE;
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") return x - y > FLOAT_TOLERANCE;
    return x > y;
}

export function safe_le(a: any, b: any): boolean {
    if (typeof a === "number" && typeof b === "number") return a - b <= FLOAT_TOLERANCE;
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") return x - y <= FLOAT_TOLERANCE;
    return x <= y;
}

export function safe_ge(a: any, b: any): boolean {
    if (typeof a === "number" && typeof b === "number") return a - b >= -FLOAT_TOLERANCE;
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") return x - y >= -FLOAT_TOLERANCE;
    return x >= y;
}

/**
 * v1-v5 comparisons: an `na` operand gives an na BOOL (NaN), not false. v6 bools are never
 * na, so V6ToJsVisitor keeps the plain helpers above.
 *
 * TradingView: v4, bar 0, `c = close > close[1]` -> `na(c)` is true while `c ? 1 : 0` is 0
 * (probe p2c_na_bool_plots). v2, `sum(close > close[1], 20)` is na through bar 19
 * (n427 Psychological line: all 386 trades match only so). v1-v5, probes p_na_cmp_v1..v5
 * (dev-docs/tv-parity/_probes/triage/r6/runs/nacmp, nacmp3): na(close > close[1]) and
 * na(close == close[1]) are true on bar 0 at every version, a ternary on it gives the false arm,
 * and `not c`, `c and true`, `c or false` are plain bools (never na). A condition reads NaN as false
 * (Context.truthy, and/or/not, `if`), `na()` sees it, and arithmetic carries it.
 *
 * Same tolerance as the plain helpers; only a NaN difference (an na operand, or inf - inf)
 * changes the result, from false to NaN.
 */
export function safe_eq_na(a: any, b: any): boolean | number {
    if (typeof a === "number" && typeof b === "number") {
        const d = a - b;
        return d !== d ? NaN : d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE;
    }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") {
        const d = x - y;
        return d !== d ? NaN : d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE;
    }
    // A STRING na is the empty string, v4 and v5: `s == na`, `array.get(strs, i) == na`, `"" == na`
    // and `na("")` are all true, `"x" == na` false (TradingView probes
    // _probes/trades-2026-12/strna-v4-out, numna-v4-out, numna-v5-out). 50e65b1b finds a free slot
    // with `array.get(ids, i) == na` and never traded while it read false.
    if (typeof x === "string" && y !== y) return x === "";
    if (typeof y === "string" && x !== x) return y === "";
    if (x !== x || y !== y) return NaN;   // an na bool against a bool
    return x == y;
}

export function safe_ne_na(a: any, b: any): boolean | number {
    if (typeof a === "number" && typeof b === "number") {
        const d = a - b;
        return d !== d ? NaN : !(d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE);
    }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") {
        const d = x - y;
        return d !== d ? NaN : !(d <= FLOAT_TOLERANCE && d >= -FLOAT_TOLERANCE);
    }
    if (typeof x === "string" && y !== y) return x !== "";
    if (typeof y === "string" && x !== x) return y !== "";
    if (x !== x || y !== y) return NaN;
    return x != y;
}

export function safe_lt_na(a: any, b: any): boolean | number {
    if (typeof a === "number" && typeof b === "number") { const d = a - b; return d !== d ? NaN : d < -FLOAT_TOLERANCE; }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") { const d = x - y; return d !== d ? NaN : d < -FLOAT_TOLERANCE; }
    if (x !== x || y !== y) return NaN;
    return x < y;
}

export function safe_gt_na(a: any, b: any): boolean | number {
    if (typeof a === "number" && typeof b === "number") { const d = a - b; return d !== d ? NaN : d > FLOAT_TOLERANCE; }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") { const d = x - y; return d !== d ? NaN : d > FLOAT_TOLERANCE; }
    if (x !== x || y !== y) return NaN;
    return x > y;
}

export function safe_le_na(a: any, b: any): boolean | number {
    if (typeof a === "number" && typeof b === "number") { const d = a - b; return d !== d ? NaN : d <= FLOAT_TOLERANCE; }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") { const d = x - y; return d !== d ? NaN : d <= FLOAT_TOLERANCE; }
    if (x !== x || y !== y) return NaN;
    return x <= y;
}

export function safe_ge_na(a: any, b: any): boolean | number {
    if (typeof a === "number" && typeof b === "number") { const d = a - b; return d !== d ? NaN : d >= -FLOAT_TOLERANCE; }
    const x = val(a), y = val(b);
    if (typeof x === "number" && typeof y === "number") { const d = x - y; return d !== d ? NaN : d >= -FLOAT_TOLERANCE; }
    if (x !== x || y !== y) return NaN;
    return x >= y;
}

// --- Type Conversion (v2 Only) ---

// tostring(x): The ONLY casting function in v2
export function tostring(x: any): string {
    const v = val(x);
    if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) {
        return "NaN";
    }
    return String(v);
}

// --- Core Math ---

export function abs(x: any): number {
    return Math.abs(val(x));
}

export function acos(x: any): number {
    return Math.acos(val(x));
}

export function asin(x: any): number {
    return Math.asin(val(x));
}

export function atan(x: any): number {
    return Math.atan(val(x));
}

export function ceil(x: any): number {
    return Math.ceil(val(x));
}

export function cos(x: any): number {
    return jcos(val(x));
}

export function exp(x: any): number {
    return jexp(val(x));
}

export function floor(x: any): number {
    return Math.floor(val(x));
}

export function log(x: any): number {
    return jlog(val(x));
}

export function log10(x: any): number {
    return jlog10(val(x));
}

export function max(...args: any[]): number {
    return Math.max(...args.map(val));
}

export function min(...args: any[]): number {
    return Math.min(...args.map(val));
}

export function pow(x: any, y: any): number {
    return jpow(val(x), val(y));
}

/**
 * `round(x)`, and from v5 `math.round(number, precision)`.
 *
 * Half rounds AWAY from zero: TradingView's log gives math.round(-2.5) = -3 and
 * math.round(1.005, 2) = 1.01 (conformance/v6/golden/harness_v6_language).
 * JavaScript's Math.round gives -2, and 1.005 * 100 is 100.49999999999999 in
 * binary, so both need doing here (see the digits rule below).
 */
export function round(x: any, precision?: any): number {
    const n = Number(val(x));
    if (!Number.isFinite(n)) return n;
    const p = precision === undefined || precision === null ? 0 : Math.trunc(Number(val(precision)));
    if (!(p > 0)) return Math.sign(n) * Math.round(Math.abs(n));
    // With digits, TradingView shifts only the FRACTION of |x| (|x| - floor(|x|), exact in binary) by 10^p and
    // rounds it up when it is within 1e-10 below a half. Shifting the whole value lost the binary deficit
    // of a large x: 43661.8975 is 43661.89749999999912... and 43661.8975 * 1000 is exactly 43661897.5 in binary,
    // yet TradingView gives math.round(43661.8975, 3) = 43661.897; likewise 76521.025 -> 76521.02, while
    // 45317.835 (8.7e-11 below in x*100) -> 45317.84 and 1.005 -> 1.01 (r7_round_cutoff/2 and
    // _probes/r2d-2026-12 round-v5/v6). Without digits there is no such snap: math.round(0.49999999999999989) = 0.
    const a = Math.abs(n), whole = Math.floor(a);
    const scale = Math.pow(10, p), fracShifted = (a - whole) * scale, fracInt = Math.floor(fracShifted);
    const up = fracShifted - fracInt >= 0.5 - 1e-10 ? 1 : 0;
    // Past 2^52 the shifted value has no fraction left to round: the number is already that precise.
    if (whole * scale >= 4503599627370496) return n;
    // The rounded integer is divided by 1 / 10^-p, as TradingView does (probes v4-v6, 2026-12). That divisor is
    // 99999.99999999999 at p = 5 (and off at 9 and 15), so math.round(0.0001406, 5) is 0.00014000000000000001,
    // one ulp above 0.00014, while math.round(0.31, 1) is exactly 0.3 and math.round(0.1536, 3) exactly 0.154.
    return Math.sign(n) * (whole * scale + fracInt + up) / (1 / Math.pow(10, -p));
}

export function sign(x: any): number {
    // Exact: TradingView gives sign(+-5.55e-17) = +-1 on v5 and v6 (_probes/sign-tiny); the
    // comparison tolerance does not apply to it.
    return Math.sign(val(x));
}

export function sin(x: any): number {
    return jsin(val(x));
}

export function sqrt(x: any): number {
    return Math.sqrt(val(x));
}

export function tan(x: any): number {
    return jtan(val(x));
}

/**
 * `math.avg` / `avg`: TradingView sums the arguments in order with classic Kahan compensation,
 * then divides by their count, in every version v1-v6 (probes _probes/alpha-2026-12 p3, p4:
 * avg(1, 1e100, 1, -1e100) = 0 where Neumaier gives 0.5; avg(1e16, 1, 1, 1, -1e16) = 0.8 where
 * a plain sum gives 0 and Neumaier 0.6; 1372 bars of 11-term sums bit-identical). A plain sum
 * left the mean 1 ulp off on some bars, enough to flip a color.from_gradient alpha 255 -> 254.
 */
export function avg(...args: any[]): number {
    let s = 0, c = 0, plain = 0;
    for (const a of args) {
        const v = val(a);
        plain += v;
        const y = v - c;
        const t = s + y;
        c = (t - s) - y;
        s = t;
    }
    // An infinite argument, or a sum past the largest double, makes the correction inf - inf = NaN: the plain
    // sum's infinity is the result then (as Java's compensated sums do). TradingView v1 to v6
    // (_probes/r2rev-2026-12/i5b): avg(inf, 1), avg(1, inf, 2) and avg(inf, inf) are +inf, avg(-inf, 1) is -inf,
    // avg(close * 1e307, close * 1e307) is +inf; avg(inf, -inf) is na.
    if (Number.isNaN(s) && !Number.isFinite(plain) && !Number.isNaN(plain)) s = plain;
    return s / args.length;
}

// --- Standard Pine Palette (Material Design-ish) ---
export const red = "#FF5252";
export const green = "#4CAF50";
export const blue = "#2196F3";
export const orange = "#FF9800";
export const teal = "#009688";
export const navy = "#3F51B5";
export const white = "#FFFFFF";
export const black = "#000000";
export const gray = "#9E9E9E";
export const purple = "#9C27B0";
export const yellow = "#FFEB3B";
export const lime = "#CDDC39";
export const aqua = "#00BCD4";
export const fuchsia = "#E040FB";
export const olive = "#808000";
export const maroon = "#800000";
export const silver = "#C0C0C0";

/**
 * `int(x)` — explicit cast from float to int.
 *
 * Pine v4 added "functions for explicit type casting" (June 2019) because it
 * has no implicit float → integer conversion. The v4 manual's own example is
 * the reason this matters:
 *
 *     len = 10.0
 *     s = sma(close, int(len))
 *
 * without which `sma` rejects `const float` where it wants `integer`.
 *
 * Truncates toward zero rather than rounding — `int(-1.7)` is `-1`, not `-2` —
 * and propagates `na`, since a cast cannot invent a value.
 *
 * Source: https://www.tradingview.com/pine-script-docs/v4/language/type-system/
 *
 * @returns {series int} `x` truncated toward zero, or na.
 */
export function int(x: any): number {
    const n = Number(x != null && typeof x.valueOf === "function" ? x.valueOf() : x);
    return Number.isFinite(n) ? Math.trunc(n) : NaN;
}

/**
 * `max_bars_back(var, num)` — request a deeper history buffer for one series.
 *
 * ── Deliberately a no-op ────────────────────────────────────────────────────
 *
 * On TradingView this raises the internal lookback buffer for `var`, and exists
 * because that buffer is capped: a script that indexes further back than the
 * engine guessed fails with "Pine cannot determine the referencing length of
 * series".
 *
 * This engine has no such cap. Lookback depth is bounded by available memory,
 * which is one of the limits skipped on purpose — see the "Deliberate
 * deviations" section of docs/common/CONFORMANCE.md and the table that follows it.
 * Every buffer is therefore already at least as large as any `max_bars_back`
 * call could ask for, and honouring the request would mean SHRINKING history
 * to match a restriction that is not being modelled.
 *
 * Accepting and ignoring it is what keeps scripts that call it runnable. The
 * alternative — leaving the name unbound — is what made four of TradingView's
 * own documentation examples die with a ReferenceError.
 *
 * @returns {void}
 */
export function max_bars_back(_series: any, _num: any): void {
    /* no cap to raise — see above */
}
