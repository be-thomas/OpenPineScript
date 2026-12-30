import type { Context } from "../context";
import { byField, sortKey, compareKeys, isObject } from "./sort_field";
import { arrayMutations, VIEW, VER, refreshView, bumpVersion, trackVersion, type SliceView } from "../arrayMutations";
/**
 * Pine Script arrays — the `array.*` namespace.
 *
 * Added to Pine in September 2020, under v4 (see the v4 release notes). They
 * are v4+ only, which this file does NOT enforce: the registry split in
 * ./index.ts removes the whole namespace from the v1–v3 view, so a v3 script
 * naming `array.new_float` is refused there rather than by a check here.
 *
 * ── Representation ──────────────────────────────────────────────────────────
 *
 * A Pine array is a plain JavaScript array. Not a wrapper class — the wrapper
 * would buy a type tag and cost interop with every `Math.*`, spread and
 * destructure in the runtime, and the type tag is not worth that: Pine's own
 * type checking happens at compile time, and this engine does not model
 * `array<float>` versus `array<int>` anywhere else either.
 *
 * ── Why identity matters ────────────────────────────────────────────────────
 *
 * Pine arrays are REFERENCE values. `var a = array.new_float(0)` holds one
 * array across every bar, and `array.push(a, x)` mutates that one. The engine
 * gets this for free: `Context.var_def` re-stamps the same reference onto each
 * bar, so every bar sees the same object. Copying on read would silently make
 * every push a no-op from the next bar's point of view.
 */

import { val } from "../../../utils/v2/common";

/** Numbers ascending, then every `na` (TradingView keeps them, last). */
function sortedForPercentile(a: any[]): number[] {
    const xs = a.map(Number);
    const nums = xs.filter((x) => !Number.isNaN(x)).sort((x, y) => x - y);
    for (let i = nums.length; i < xs.length; i++) nums.push(NaN);
    return nums;
}

/** The `percentage` argument of array.percentile_*: TradingView refuses one outside [0, 100] at runtime. */
function percentileArg(percentage: any, fn: string): number {
    const p = Number(val(percentage));
    if (p < 0 || p > 100) {
        const shown = Number.isInteger(p) ? p.toFixed(1) : String(p);
        throw new Error(`Invalid value of the 'percentage' argument (${shown}) in the '${fn}' function. It must be in the range [0..100].`);
    }
    return p;
}

/**
 * TradingView's array.percentile_linear_interpolation.
 *
 * Element k of the N ascending values ranks at (k + 0.5) / N, so the percentile
 * P sits between elements k = floor(P/100 * N - 0.5) and k + 1, and is clamped to
 * the first and last. TradingView takes the fraction as (P - 100 * (k + 0.5) / N)
 * * N / 100 and interpolates as a + (b - a) * fraction: bit-identical on 16,315 of
 * 16,452 array values and every all-integer one (probe fx1-2026-12/p1d; the rest
 * are arrays built with math.pow, whose last bit differs there). P/100 * N - 0.5
 * taken as the fraction directly was a bit off on about one value in five, and
 * ta.percentile_linear_interpolation's float order is different again (stdlib/ta.ts).
 *
 * `sorted` is ascending with any NaN at the end. `naAware` (arrays): when the
 * array holds an na, a value that needs interpolating is na, while a position
 * landing exactly on an element returns it (probe fx1-2026-12/p1c).
 */
function percentileLinear(sorted: number[], percentage: number, naAware = false): number {
    const n = sorted.length;
    if (n === 0) return NaN;
    const x = (percentage / 100) * n - 0.5;
    if (x <= 0) return sorted[0];
    if (x >= n - 1) return sorted[n - 1];
    const k = Math.floor(x);
    const fraction = (percentage - 100 * (k + 0.5) / n) * n / 100;
    if (fraction === 0) return sorted[k];
    if (naAware && Number.isNaN(sorted[n - 1])) return NaN;
    const a = sorted[k];
    return a + (sorted[k + 1] - a) * fraction;
}

/**
 * `array.slice` is a VIEW of its source: "If an object from the slice changes, the changes are applied to both the
 * new and the original arrays" (reference). The slice is an ordinary array marked with the span it shows
 * (../arrayMutations.ts); every array function reads it fresh from the source first (`arr`), and the mutating ones
 * write it back (`syncSource`): `upRejections.slice(0, k).clear()` empties the first k elements of `upRejections`,
 * which a published library relies on (it read index -1 of the array it had cleared only in the copy).
 */

/**
 * After a mutation of `a`: its views read it again, and a slice passes it on to its source (and on up). `setAt`: the
 * mutation replaced that one element and nothing else, which a view passes on as one element.
 */
function syncSource<T>(a: any[], result?: T, setAt?: number): T {
    bumpVersion(a, setAt);
    const v: SliceView | undefined = (a as any)[VIEW];
    if (v && setAt !== undefined && v.from + setAt < v.src.length) {
        v.src[v.from + setAt] = a[setAt];
        syncSource(v.src, undefined, v.from + setAt);
        v.seenVer = (v.src as any)[VER] ?? 0;
        v.seenEpoch = arrayMutations.count;
        v.srcLen = v.src.length;
    } else if (v) {
        v.src.splice(v.from, v.len, ...a);
        v.len = a.length;
        syncSource(v.src);
        // The view holds what it just wrote.
        v.seenVer = (v.src as any)[VER] ?? 0;
        v.seenEpoch = arrayMutations.count;
        v.srcLen = v.src.length;
    }
    return result as T;
}

/** Unwraps a Series and asserts the result really is an array. */
function arr(id: any, fn: string): any[] {
    const a = val(id);
    if (Array.isArray(a) && (a as any)[VIEW]) refreshView(a);
    if (!Array.isArray(a)) {
        // `na` unwraps to NaN, which is a number, and reporting it as one named
        // the wrong thing: `array<int> a = na` then `array.push(a, 111)` — which
        // is TradingView's own "Out of bounds index" demo — read as
        // "expected an array, got number".
        const what = a === undefined || a === null
            || (typeof a === "number" && Number.isNaN(a)) ? "na" : typeof a;
        throw new Error(`array.${fn}: expected an array, got ${what}`);
    }
    return a;
}

/** `arr`, for the bool-only functions: a non-bool element is not valid Pine. */
function boolArr(id: any, fn: string): any[] {
    const a = arr(id, fn);
    for (const x of a) {
        const e = val(x);
        if (typeof e === "boolean" || e === undefined || e === null
            || (typeof e === "number" && Number.isNaN(e))) continue;
        throw new Error(`array.${fn}: expected an array of bool, got an element of type ${typeof e}`);
    }
    return a;
}

/**
 * Pine reports an out-of-range index rather than returning na.
 *
 * A FRACTIONAL index is floored rather than refused. TradingView's own
 * `v5-language-arrays-06` states the rule in a comment on the line that needs
 * it — "The index used by `array.get()` will be the equivalent of
 * `floor(fillNo)`" — and computes that index as
 * `math.min(lastHiBar / (lookbackInput / 5), 4)`, an ordinary float. Requiring
 * an integer rejected the script at its first bar.
 */
function bounds(a: any[], index: any, fn: string, negative = false): number {
    let i = Math.floor(Number(val(index)));
    // v6, MG §"Negative indices in arrays": "-1 addresses the last element",
    // and "indices must stay within the array size" — so -1 … -size map onto
    // size-1 … 0, and anything further is still out of bounds. The error names
    // the index the SCRIPT wrote, which is the one its author can find.
    const written = i;
    if (negative && i < 0) i += a.length;
    if (!Number.isFinite(i) || i < 0 || i >= a.length) {
        i = written;
        throw new Error(`In 'array.${fn}()' function. Index ${i} is out of bounds, array size is ${a.length}.`);
    }
    return i;
}

/** Marks a search over plain values rather than objects' fields. */
const NO_FIELD = Symbol("no sort field");

/**
 * Binary search over an ascending array, by `sort_field` when the elements are
 * objects. `value` may be an object too, in which case its own field is the
 * target — so `arr.binary_search(probe, "timestamp")` works either way.
 */
function searchByField(a: any[], value: any, sortField: any, mode: "exact" | "left" | "right"): number {
    const key = (x: any) => (sortField === NO_FIELD ? val(x) : sortKey(x, sortField));
    const target = isObject(val(value)) && sortField !== NO_FIELD ? key(val(value)) : val(value);
    // First index whose key is >= target, and first whose key is > target.
    const bound = (strict: boolean) => {
        let lo = 0, hi = a.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            const c = compareKeys(key(a[mid]), target);
            if (c < 0 || (strict && c === 0)) lo = mid + 1; else hi = mid;
        }
        return lo;
    };
    if (mode === "exact") {
        // The plain midpoint search, as `binary_search` on plain values does:
        // among duplicates it returns whichever one the probe lands on —
        // TradingView answers 2 for 2 in [1, 2, 2, 2, 3, 5], not 1.
        let lo = 0, hi = a.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const c = compareKeys(key(a[mid]), target);
            if (c === 0) return mid;
            if (c < 0) lo = mid + 1; else hi = mid - 1;
        }
        return -1;
    }
    const lower = bound(false), upper = bound(true);
    const found = lower < upper;
    if (mode === "left") return found ? lower : Math.max(0, lower - 1);
    return found ? upper - 1 : upper;
}

/** v6 reads a negative index from the end. Profile flag; see LanguageProfile. */
const negativeIndices = (ctx: Context): boolean =>
    ctx?.profile?.defaults.negativeArrayIndices === true;

/**
 * `stdev`, `variance` and `covariance` divide by n unless `biased = false`, at every
 * version (TradingView capture, popular-author batch 2026-11-21: v4 and v6).
 */
const dividesByN = (_ctx: Context, biased: any): boolean => val(biased) !== false;

const num = (x: any): number => Number(val(x));

/** Finite numeric members only — `na` is excluded from every aggregate. */
const finite = (a: any[]): number[] =>
    a.map(x => Number(val(x))).filter(x => Number.isFinite(x));

// TradingView RE10043: "Array is too large. Maximum size is 100000." (capture 5be093c38e: 20 pushes per
// bar, stopped by the 100001st at bar 5000).
const ARRAY_MAX = 100_000;
function arrayTooLarge(): never { throw new Error(`Array is too large. Maximum size is ${ARRAY_MAX}.`); }

function sized(size: any, initial: any): any[] {
    const n = Number(val(size)) || 0;
    if (n < 0) throw new Error(`array.new: size cannot be negative (got ${n})`);
    if (n > ARRAY_MAX) arrayTooLarge();
    return new Array(n).fill(val(initial));
}

/**
 * `array.variance` as TradingView computes it: one pass of sums, then
 * `Σx²/d − mean·(Σx/d)` with d = n (biased) or n − 1. Not the two-pass
 * `Σ(x − mean)²/d`, which `array.covariance` does use: so `covariance(a, a)`
 * and `variance(a)` differ in the last bits, and a regression of a series on
 * itself has a slope of 1 ± ulps on TradingView (probes c130 C1, exact on
 * biased, unbiased and stdev; C2, 273/273 bars of cov, var, slope, intercept).
 * `array.stdev` is its square root.
 */
function dispersion(ctx: Context, a: any[], biased: any): number {
    const f = finite(a);
    if (f.length < 2) return NaN;
    let s = 0, q = 0;
    for (const x of f) { s += x; q += x * x; }
    const n = f.length, d = dividesByN(ctx, biased) ? n : n - 1;
    return q / d - (s / n) * (s / d);
}

export const array = {
    // --- Construction ------------------------------------------------------
    // Pine has one constructor per element type. They differ only in the
    // default fill value, since the element type is not tracked at run time.
    new_float: (size: any = 0, initial_value: any = NaN) => sized(size, initial_value ?? NaN),
    // TradingView probe r4e4-2026-12 arr (v5, v6): `array.new_int(3)` and `array.new<int>(3)` hold na, as floats do.
    new_int: (size: any = 0, initial_value: any = NaN) => sized(size, initial_value ?? NaN),
    new_bool: (size: any = 0, initial_value: any = false) => sized(size, initial_value ?? false),
    // An na string is "" (see safe_eq_na): `array.new_string(n, na)` holds empty strings.
    new_string: (size: any = 0, initial_value: any = "") => { const v = val(initial_value); return sized(size, v == null || v !== v ? "" : initial_value); },
    new_color: (size: any = 0, initial_value: any = null) => sized(size, initial_value ?? null),
    new_line: (size: any = 0, initial_value: any = null) => sized(size, initial_value ?? null),
    new_linefill: (size: any = 0, initial_value: any = null) => sized(size, initial_value ?? null),

    /**
     * The value `percentage` percent of the array's values are at or below,
     * by nearest rank: `ceil(P/100 * N)` over the ascending values, so the
     * answer is always one of them. As TradingView (probes fx1-2026-12/p1b,
     * p1c, v5 and v6; the functions are v5+): `na` elements are kept, sorted
     * after every number, and count in N, so a rank that lands on them is na.
     * A percentage outside [0, 100] is a runtime error.
     */
    percentile_nearest_rank: (id: any, percentage: any): number => {
        const p = percentileArg(percentage, "array.percentile_nearest_rank");
        if (Number.isNaN(p)) return NaN;
        const xs = sortedForPercentile(arr(id, "array.percentile"));
        if (xs.length === 0) return NaN;
        const rank = Math.ceil((p / 100) * xs.length);
        return xs[Math.min(Math.max(rank, 1), xs.length) - 1];
    },

    /**
     * The same percentile, interpolating linearly between the two values that
     * straddle it, by TradingView's rule (../percentile.ts; NumPy's
     * P/100 * (N - 1), used before, was off on every non-trivial percentage).
     */
    percentile_linear_interpolation: (id: any, percentage: any): number => {
        const p = percentileArg(percentage, "array.percentile_linear_interpolation");
        if (Number.isNaN(p)) return NaN;
        return percentileLinear(sortedForPercentile(arr(id, "array.percentile")), p, true);
    },
    new_label: (size: any = 0, initial_value: any = null) => sized(size, initial_value ?? null),
    new_box: (size: any = 0, initial_value: any = null) => sized(size, initial_value ?? null),
    new_table: (size: any = 0, initial_value: any = null) => sized(size, initial_value ?? null),

    /** `array.from(v1, v2, …)` — build an array from its arguments. */
    from: (...items: any[]) => items.map(val),

    // --- Access ------------------------------------------------------------
    // `ctx` first on the four accessors v6 lets count from the end, so the
    // version can decide; the parameter NAMES after it are unchanged, which is
    // what keeps every version's named arguments working.
    get: (ctx: Context, id: any, index: any) => {
        const a = arr(id, "get");
        // `array.get(id, na)` is na, not an error (TradingView capture, popular-author
        // batch 2026-11-21, v6); `set` and the rest still reject an na index. v4 was
        // not probed and keeps raising.
        // v4 too: TradingView ran v4 scripts whose `array.get` index is na on the first
        // bars without an error (errors stream 2026-12: 0ec9ce1dcd).
        const at = val(index);
        if (at === null || at === undefined || (typeof at === "number" && Number.isNaN(at))) return NaN;
        return a[bounds(a, index, "get", negativeIndices(ctx))];
    },
    set: (ctx: Context, id: any, index: any, value: any) => {
        const a = arr(id, "set");
        // `array.set(id, na, x)` does nothing: TradingView ran eleven scripts (v4-v6) that
        // set at an index computed from `ta.lowest`/`ta.highest` while those are still na
        // (errors stream 2026-12: 517ef94ed2 `binIdx = math.floor((close - ta.lowest(low,
        // 200)) / binSize)` on bar 0) and raised nothing.
        const at = val(index);
        if (at === null || at === undefined || (typeof at === "number" && Number.isNaN(at))) return;
        const i = bounds(a, index, "set", negativeIndices(ctx));
        a[i] = val(value);
        syncSource(a, undefined, i);
    },
    size: (id: any) => arr(id, "size").length,

    /**
     * `array.first(id)` and `array.last(id)` — January 2023.
     *
     * "Returns the array's first element" / "Returns the array's last element."
     *
     * An EMPTY array is an error rather than `na`, which is the same rule
     * `array.get` follows for an out-of-range index: the two are the same
     * mistake, and answering `na` would let a script average nothing and plot
     * it.
     */
    first: (id: any) => {
        const a = arr(id, "first");
        if (!a.length) throw new Error("array.first: array is empty");
        return a[0];
    },
    last: (id: any) => {
        const a = arr(id, "last");
        if (!a.length) throw new Error("array.last: array is empty");
        return a[a.length - 1];
    },

    /**
     * `array.binary_search(id, val)` — the index of `val`, or -1.
     *
     * Requires the array to be sorted ASCENDING, which is the contract of every
     * binary search and is why the three `binary_search*` functions exist
     * alongside `array.indexof`: on a sorted array they are the fast answer, and
     * on an unsorted one they are a wrong one. This engine does not verify the
     * ordering — checking it would cost the very thing the function is for.
     */
    binary_search: (ctx: Context, id: any, value: any, sort_field?: any) => {
        const a = arr(id, "binary_search");
        // v6, August 2026: an array of objects is searched by `sort_field`.
        if (byField(ctx, a)) return searchByField(a, value, sort_field, "exact");
        const target = val(value);
        let lo = 0;
        let hi = a.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const here = val(a[mid]);
            if (here === target) return mid;
            if (here < target) lo = mid + 1;
            else hi = mid - 1;
        }
        return -1;
    },

    // --- Mutation ----------------------------------------------------------
    push: (id: any, value: any) => { const a = arr(id, "push"); a.push(val(value)); if (a.length > ARRAY_MAX) arrayTooLarge(); syncSource(a); },
    pop: (id: any) => {
        const a = arr(id, "pop");
        if (!a.length) throw new Error("array.pop: array is empty");
        return syncSource(a, a.pop());
    },
    shift: (id: any) => {
        const a = arr(id, "shift");
        if (!a.length) throw new Error("array.shift: array is empty");
        return syncSource(a, a.shift());
    },
    unshift: (id: any, value: any) => { const a = arr(id, "unshift"); a.unshift(val(value)); if (a.length > ARRAY_MAX) arrayTooLarge(); syncSource(a); },
    insert: (ctx: Context, id: any, index: any, value: any) => {
        const a = arr(id, "insert");
        let i = Number(val(index));
        const written = i;
        // v6: "-1 addresses the last element". insert(-1, x) therefore places
        // x BEFORE the current last element, exactly as insert(size - 1, x).
        if (negativeIndices(ctx) && i < 0) i += a.length;
        if (!Number.isInteger(i) || i < 0 || i > a.length) {
            i = written;
            throw new Error(`In 'array.insert()' function. Index ${i} is out of bounds, array size is ${a.length}.`);
        }
        a.splice(i, 0, val(value));
        if (a.length > ARRAY_MAX) arrayTooLarge();
        syncSource(a);
    },
    remove: (ctx: Context, id: any, index: any) => {
        const a = arr(id, "remove");
        return syncSource(a, a.splice(bounds(a, index, "remove", negativeIndices(ctx)), 1)[0]);
    },
    clear: (id: any) => { const a = arr(id, "clear"); a.length = 0; syncSource(a); },
    /**
     * Fills a contiguous range, and RETURNS THE ARRAY.
     *
     * The reference gives `array.fill(id, value, index_from, index_to) → void`,
     * and the manual's Methods page gives this example
     *
     *     srcArray.copy().fill(1.0, 0.0, min, val).avg()
     *
     * with the explanation: "We are able to call `copy()`, `fill()`, and
     * `avg()` successively on the same line of code because the first two
     * methods return an `array<float>` instance."
     *
     * The two statements disagree. The example is the one a script can depend
     * on — it is TradingView's own published code, and returning the receiver
     * is a strict superset of returning nothing: a caller that ignores the
     * result cannot tell the difference. So the receiver is returned, and the
     * conflict is recorded here rather than resolved silently.
     */
    fill: (id: any, value: any, index_from: any = 0, index_to: any = undefined) => {
        const a = arr(id, "fill");
        const from = Number(val(index_from)) || 0;
        const to = index_to === undefined || val(index_to) === undefined
            ? a.length : Number(val(index_to));
        a.fill(val(value), from, to);
        return syncSource(a, a);
    },

    // --- Whole-array operations -------------------------------------------
    // `copy` and `slice` return NEW arrays. `concat` does NOT: it appends id2
    // onto id1 and returns id1, which is what Pine does — so a caller holding
    // id1 sees it grow. The rest mutate in place. Pine draws these lines, not
    // us; the shapes are copied, not chosen.
    copy: (id: any) => arr(id, "copy").slice(),
    slice: (id: any, index_from: any, index_to: any) => {
        const src = arr(id, "slice");
        const from = Number(val(index_from)), to = Number(val(index_to));
        const out = src.slice(from, to);
        // A plain span only: anything slice() itself would reinterpret (negative, fractional) stays a copy.
        if (Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= from && to <= src.length) {
            trackVersion(src);
            Object.defineProperty(out, VIEW, { value: { src, from, len: out.length, seenVer: (src as any)[VER], seenEpoch: arrayMutations.count, srcLen: src.length } as SliceView, enumerable: false });
        }
        return out;
    },
    concat: (id1: any, id2: any) => {
        const a = arr(id1, "concat");
        a.push(...arr(id2, "concat"));
        if (a.length > ARRAY_MAX) arrayTooLarge();
        return syncSource(a, a);
    },
    reverse: (id: any) => { const a = arr(id, "reverse"); a.reverse(); syncSource(a); },
    /**
     * `array.sort_indices(id, order, sort_field)` — the indices that WOULD
     * sort the array, which is left as it is. v6 (April 2026) adds
     * `sort_field` for arrays of objects.
     *
     * TradingView's log (conformance/common/v5_gaps_golden.test.ts) settles the
     * two things the reference leaves open: ascending is a STABLE sort with
     * `na` last, and descending is exactly that order REVERSED — so `na` comes
     * first, and equal values come out in reverse index order.
     */
    sort_indices: (ctx: Context, id: any, order: any = "asc", sort_field?: any) => {
        const a = arr(id, "sort_indices");
        const desc = String(val(order) ?? "asc").includes("desc");
        // Decided ONCE: `byField` scans the array, and inside the key function
        // that scan ran per element — quadratic, on every bar.
        const fieldMode = byField(ctx, a);
        const key = (x: any) => (fieldMode ? sortKey(x, sort_field) : val(x));
        const keys = a.map(key);
        const isNa = (k: any) => k === null || k === undefined || (typeof k === "number" && Number.isNaN(k));
        const asc = keys.map((_, i) => i).sort((i, j) => {
            const ni = isNa(keys[i]), nj = isNa(keys[j]);
            if (ni || nj) return ni === nj ? i - j : ni ? 1 : -1;
            return compareKeys(keys[i], keys[j]) || i - j;
        });
        return desc ? asc.reverse() : asc;
    },

    sort: (ctx: Context, id: any, order: any = "asc", sort_field?: any) => {
        const a = arr(id, "sort");
        const desc = String(val(order) ?? "asc").includes("desc");
        // v6, April 2026: an array of objects sorts by `sort_field`.
        if (byField(ctx, a)) {
            a.sort((x, y) => (desc ? -1 : 1) * compareKeys(sortKey(x, sort_field), sortKey(y, sort_field)));
            syncSource(a);
            return;
        }
        // Numeric compare, NOT JavaScript's default lexicographic sort — which
        // would order [2, 10] as [10, 2].
        a.sort((x, y) => (desc ? num(y) - num(x) : num(x) - num(y)));
        syncSource(a);
    },

    /**
     * `binary_search_leftmost` / `_rightmost`. v6 (August 2026) adds
     * `sort_field` for arrays of objects.
     *
     * From the reference: the index of the value when it is found; otherwise
     * leftmost gives "the index of the next smallest element to the left of
     * where the value would lie", rightmost the element to its right. With
     * duplicates, each returns the occurrence its name says — and below the
     * whole array leftmost answers 0, not -1. Both pinned by TradingView's log.
     */
    binary_search_leftmost: (ctx: Context, id: any, value: any, sort_field?: any) => {
        const a = arr(id, "binary_search_leftmost");
        return searchByField(a, value, byField(ctx, a) ? sort_field : NO_FIELD, "left");
    },
    binary_search_rightmost: (ctx: Context, id: any, value: any, sort_field?: any) => {
        const a = arr(id, "binary_search_rightmost");
        return searchByField(a, value, byField(ctx, a) ? sort_field : NO_FIELD, "right");
    },

    // --- Bool arrays -------------------------------------------------------
    // v5+, bool arrays only (the transpiler refuses other element types).
    // TradingView: an EMPTY array gives false for BOTH — `every` is not
    // vacuously true. `na` elements are not true.
    some: (id: any) => boolArr(id, "some").some(x => val(x) === true),
    every: (id: any) => {
        const a = boolArr(id, "every");
        return a.length > 0 && a.every(x => val(x) === true);
    },

    /** A NEW array of absolute values; `na` stays `na` and the source is untouched. */
    abs: (id: any) => arr(id, "abs").map(x => {
        const n = Number(val(x));
        return Number.isNaN(n) ? NaN : Math.abs(n);
    }),

    /**
     * `array.percentrank(id, index)` (v5+; v4 unprobed, stays refused): the share
     * of the OTHER elements that are <= the one at `index`, as a percentage of
     * (size - 1). `na` elements count in the denominator but never in the
     * numerator. TradingView: [1,5,3,2,3] at 0,1,2,4 -> 0,100,75,75; [1,na,3,2]
     * at 2 -> 66.6667. An na value at `index` has no capture; it gives na.
     */
    percentrank: (id: any, index: any): number => {
        const a = arr(id, "percentrank").map(x => Number(val(x)));
        // TradingView (v5 and v6, function and method form): a bad index stops
        // the script, and v6's negative indexing does not apply here.
        const i = bounds(a, index, "percentrank");
        const v = a[i];
        if (v === undefined || Number.isNaN(v) || a.length < 2) return NaN;
        let n = 0;
        for (let j = 0; j < a.length; j++) if (j !== i && a[j] <= v) n++;
        return (n / (a.length - 1)) * 100;
    },

    // --- Search ------------------------------------------------------------
    includes: (id: any, value: any) => arr(id, "includes").includes(val(value)),
    indexof: (id: any, value: any) => arr(id, "indexof").indexOf(val(value)),
    lastindexof: (id: any, value: any) => arr(id, "lastindexof").lastIndexOf(val(value)),

    // --- Aggregates --------------------------------------------------------
    // All ignore `na`, and all return `na` for an empty (or all-na) array
    // rather than 0 — 0 is a legitimate result and must stay distinguishable.
    sum: (id: any) => {
        const f = finite(arr(id, "sum"));
        return f.length ? f.reduce((s, x) => s + x, 0) : NaN;
    },
    avg: (id: any) => {
        const f = finite(arr(id, "avg"));
        return f.length ? f.reduce((s, x) => s + x, 0) / f.length : NaN;
    },
    // `nth` (v5+) picks the nth smallest (largest) of the members that are not na, duplicates
    // counted: [4, 1, 3, 2, 1] gives 1, 1, 2, 3, 4 for min nth 0..4 and 4, 3, 2, 1 for max nth 0, 1, 2, 4.
    // (TradingView probe r3h b10, v5 and v6; v4 has no nth: "Too much arguments"). An nth at or past the
    // array's size gives na here. TradingView stops with RE10045 ("Index 3 is out of bounds, array size is 3")
    // when the value is used, and runs on when it is not (probe r3h b13: an unused array.min(a, 4) on four
    // members): its compiler drops unused code, which the engine does not, so an error here would stop
    // scripts that TradingView runs.
    min: (id: any, nth?: any) => {
        const a = arr(id, "min"), f = finite(a);
        if (nth === undefined || val(nth) === undefined) return f.length ? Math.min(...f) : NaN;
        const i = Math.floor(num(nth));
        return i >= 0 ? f.sort((x, y) => x - y)[i] ?? NaN : NaN;
    },
    max: (id: any, nth?: any) => {
        const a = arr(id, "max"), f = finite(a);
        if (nth === undefined || val(nth) === undefined) return f.length ? Math.max(...f) : NaN;
        const i = Math.floor(num(nth));
        return i >= 0 ? f.sort((x, y) => y - x)[i] ?? NaN : NaN;
    },
    range: (id: any) => {
        const f = finite(arr(id, "range"));
        return f.length ? Math.max(...f) - Math.min(...f) : NaN;
    },
    median: (id: any) => {
        const f = finite(arr(id, "median")).sort((x, y) => x - y);
        if (!f.length) return NaN;
        const mid = f.length >> 1;
        return f.length % 2 ? f[mid] : (f[mid - 1] + f[mid]) / 2;
    },
    mode: (id: any) => {
        const f = finite(arr(id, "mode"));
        if (!f.length) return NaN;
        const counts = new Map<number, number>();
        for (const x of f) counts.set(x, (counts.get(x) ?? 0) + 1);
        // Pine returns the SMALLEST value among those tied for most frequent.
        let best = NaN, bestCount = -1;
        for (const [value, count] of [...counts].sort((p, q) => p[0] - q[0])) {
            if (count > bestCount) { best = value; bestCount = count; }
        }
        return best;
    },
    /** `biased` (default true) divides by n; false divides by n - 1. */
    variance: (ctx: Context, id: any, biased: any = true) => dispersion(ctx, arr(id, "variance"), biased),
    stdev: (ctx: Context, id: any, biased: any = true) => Math.sqrt(dispersion(ctx, arr(id, "stdev"), biased)),
    /**
     * `array.standardize(id)`: a new array of z-scores, (x - mean) / stdev, with the population stdev
     * (`array.stdev`'s default) of the non-na elements; an na element stays na. TradingView (probes
     * dev-docs/tv-parity/_probes/r3a-2026-12/e1 g-std, v5 and v6): [1, 2, 3, 4, 10] gives
     * [-0.9486832980505138, ..., 1.8973665961010275], [1, na, 3, 8] gives [-1.0190493307, NaN, -0.3396831102,
     * 1.358732441]; with no spread at all ([5, 5, 5], or one element) every element is 1; empty gives empty.
     */
    standardize: (ctx: Context, id: any) => {
        const a = arr(id, "standardize").map(x => Number(val(x)));
        const f = a.filter(x => Number.isFinite(x));
        if (!f.length) return a.map(() => NaN);
        const mean = f.reduce((t, x) => t + x, 0) / f.length;
        const sd = f.length < 2 ? 0 : Math.sqrt(dispersion(ctx, f, true));
        return a.map(x => (!Number.isFinite(x) ? NaN : sd > 0 ? (x - mean) / sd : 1));
    },
    covariance: (ctx: Context, id1: any, id2: any, biased: any = true) => {
        const a = finite(arr(id1, "covariance"));
        const b = finite(arr(id2, "covariance"));
        const n = Math.min(a.length, b.length);
        if (n < 2) return NaN;
        const ma = a.slice(0, n).reduce((s, x) => s + x, 0) / n;
        const mb = b.slice(0, n).reduce((s, x) => s + x, 0) / n;
        let acc = 0;
        for (let i = 0; i < n; i++) acc += (a[i] - ma) * (b[i] - mb);
        return acc / (dividesByN(ctx, biased) ? n : n - 1);
    },

    /** `array.join(id, separator)` — v4 spells the default separator as ",". */
    join: (id: any, separator: any = ",") =>
        arr(id, "join").map(x => String(val(x))).join(String(val(separator) ?? ",")),
};

/**
 * `array.sort`'s direction argument.
 *
 * A namespace of its own in Pine rather than a string, which is why the tests
 * spell `order.descending` and not `"desc"`. `array.sort` accepts either, since
 * it only asks whether the value contains "desc".
 */
export const order = {
    ascending: "ascending",
    descending: "descending",
};
