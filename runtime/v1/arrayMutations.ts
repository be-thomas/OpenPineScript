/**
 * `array.slice` views (stdlib/arrays.ts) and what tells them their source has changed. Outside stdlib/ so the metadata
 * generator does not take any of it for a Pine function, and so readers outside the array namespace (for-in,
 * str.tostring, matrix, polyline) can bring a view up to date before reading it (`freshArray`).
 *
 * A slice is an ordinary array marked (VIEW) with its source and the span [from, from + len) it shows. It reads the
 * source again only when the source changed since it last did: each array that has been sliced carries a version (VER),
 * bumped by every change made through the array functions, and the view keeps the version it last read. `count` is a
 * global epoch for changes made any other way: a rolled-back bar's restore (Context.restoreHeld).
 */
export const arrayMutations = { count: 0 };

export const VIEW = Symbol("array.slice view");
/** The version of an array that has been sliced (absent on any other: nothing reads it). */
export const VER = Symbol("array.slice source version");

/**
 * `len`: the span's length as the view's own changes left it. TradingView reads the view as the source's elements
 * from..from+len that exist now (_probes/r3rev2-2026-12/slice4..6, v4-v6): after `array.clear(src)` and three pushes a
 * slice(1, 4) shows two elements; after `insert(src, 0, x)` it shows the elements that moved into its span.
 * `seenVer` / `seenEpoch` / `srcLen`: the source's version, the epoch and its length when the view last read it.
 */
export interface SliceView { src: any[]; from: number; len: number; seenVer: number; seenEpoch: number; srcLen: number }

/** The version a lone `array.set` produced on a source, and its index: a view then copies that one element. */
const SET_VER = Symbol("array.slice source: version of the last set");
const SET_AT = Symbol("array.slice source: index of the last set");

/** Marks `a` as a source whose changes its views must see. */
export function trackVersion(a: any[]): void {
    if ((a as any)[VER] !== undefined) return;
    Object.defineProperty(a, VER, { value: 0, writable: true, enumerable: false });
    Object.defineProperty(a, SET_VER, { value: -1, writable: true, enumerable: false });
    Object.defineProperty(a, SET_AT, { value: -1, writable: true, enumerable: false });
}

/** After a change of `a` made in place (`setAt`: one element replaced, the length unchanged): its views read it again. */
export function bumpVersion(a: any[], setAt?: number): void {
    const x = a as any;
    if (x[VER] === undefined) return;
    x[VER]++;
    if (setAt !== undefined) { x[SET_VER] = x[VER]; x[SET_AT] = setAt; }
}

/** Brings a slice view up to date with its source (and that one with its own). Anything else is left alone. */
export function refreshView(a: any[]): void {
    const v: SliceView | undefined = (a as any)[VIEW];
    if (!v) return;
    const src = v.src;
    if ((src as any)[VIEW]) refreshView(src);
    const ver = (src as any)[VER] ?? 0;
    if (v.seenVer === ver && v.seenEpoch === arrayMutations.count && v.srcLen === src.length) return;
    // One `array.set` on the source since the last read: that element alone (a loop setting the source and reading
    // the slice copied the whole span per read).
    if (ver === v.seenVer + 1 && (src as any)[SET_VER] === ver && v.seenEpoch === arrayMutations.count && v.srcLen === src.length) {
        const i = (src as any)[SET_AT] - v.from;
        v.seenVer = ver;
        if (i >= 0 && i < a.length) { a[i] = src[v.from + i]; bumpVersion(a, i); }
        return;
    }
    const n = Math.max(0, Math.min(v.len, src.length - v.from));
    a.length = n;
    for (let i = 0; i < n; i++) a[i] = src[v.from + i];
    v.seenVer = ver;
    v.seenEpoch = arrayMutations.count;
    v.srcLen = src.length;
    // Its own views (a slice of this slice) read it again.
    bumpVersion(a);
}

/** `x` as a reader outside the array functions must see it: a slice view brought up to date first. */
export function freshArray<T>(x: T): T {
    if (Array.isArray(x) && (x as any)[VIEW]) refreshView(x);
    return x;
}
