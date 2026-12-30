/**
 * Window sums for the ta built-ins (not in stdlib/, where every export becomes a Pine built-in).
 */

/** Neumaier-compensated sum of f(buf[i]) for i >= start, oldest first: how TradingView sums a window. */
export function compensatedSum(buf: number[], start: number, f: (x: number) => number): number {
    let t = 0, c = 0;
    for (let i = start; i < buf.length; i++) {
        const v = f(buf[i]);
        const u = t + v;
        c += Math.abs(t) >= Math.abs(v) ? (t - u) + v : (v - u) + t;
        t = u;
    }
    return t + c;
}

/**
 * `compensatedSum(buf, start, x => x)` with the same bits, in O(1) per bar for a window that slides: a window of
 * 5000 summed afresh on every bar made ta.mfi and ta.correlation 2.5-3x slower than running sums.
 *
 * The window's EXACT sum is kept as non-overlapping partials (Shewchuk's, as Python's math.fsum), updated by adding
 * the values that enter and subtracting the ones that leave, both without error. Neumaier's loop is within
 * n(n+1)/2 * u^2 * sum|x| of that exact sum before its last rounding (u = 2^-53: each step's error term is exact and
 * at most u|t|, and only the n roundings of the correction add error), so where the exact sum is farther than twice
 * that from the edges of its nearest double's rounding interval, Neumaier's result IS that double. Otherwise (about
 * one window in 10^8 at length 5000), and for a window holding na or an infinity, the window is summed afresh.
 */
export interface WindowAcc { s: number; e: number; p: number[]; a: number[]; bad: number }
export const newWindowAcc = (): WindowAcc => ({ s: 0, e: 0, p: [], a: [], bad: 0 });
/** `k` values were dropped from the front of the buffer a WindowAcc follows. */
export function windowAccDrop(acc: WindowAcc | undefined, k: number): void {
    if (!acc) return;
    acc.s -= k; acc.e -= k;
    if (acc.s < 0) acc.s = acc.e = -1;   // rebuilt on the next call
}
function growPartials(p: number[], x: number): void {
    let i = 0;
    for (let j = 0; j < p.length; j++) {
        let y = p[j];
        if (Math.abs(x) < Math.abs(y)) { const t = x; x = y; y = t; }
        const hi = x + y;
        const lo = y - (hi - x);
        if (lo !== 0) p[i++] = lo;
        x = hi;
    }
    p.length = i;
    p.push(x);
}
/** The double nearest the exact sum of the partials (math.fsum's last step: ties to even). */
function roundPartials(p: number[]): number {
    let n = p.length;
    if (n === 0) return 0;
    let hi = p[--n], lo = 0;
    while (n > 0) {
        const x = hi, y = p[--n];
        hi = x + y;
        lo = y - (hi - x);
        if (lo !== 0) break;
    }
    if (n > 0 && ((lo < 0 && p[n - 1] < 0) || (lo > 0 && p[n - 1] > 0))) {
        const y = lo * 2, x = hi + y;
        if (y === x - hi) hi = x;
    }
    return hi;
}
const F64 = new Float64Array(1), I64 = new BigInt64Array(F64.buffer);
/** The distance from a finite double to its neighbour above (up) or below. */
function gapTo(x: number, up: boolean): number {
    if (x === 0) return Number.MIN_VALUE;
    F64[0] = x;
    I64[0] += (x > 0) === up ? 1n : -1n;
    return Math.abs(F64[0] - x);
}
export function windowSum(buf: number[], start: number, acc: WindowAcc): number {
    const end = buf.length, n = end - start;
    const step = (v: number, sign: number) => {
        if (!Number.isFinite(v)) { acc.bad += sign; return; }
        growPartials(acc.p, sign * v);
        growPartials(acc.a, sign * Math.abs(v));
    };
    if (acc.s < 0 || acc.s > start || acc.e > end || (start - acc.s) + (end - acc.e) >= n) {
        acc.s = acc.e = start; acc.p = []; acc.a = []; acc.bad = 0;
    }
    while (acc.e < end) step(buf[acc.e++], 1);
    while (acc.s < start) step(buf[acc.s++], -1);
    const slow = () => compensatedSum(buf, start, (x) => x);
    if (acc.bad !== 0 || n <= 0) return slow();
    if (acc.a.every((x) => x === 0)) return 0;   // every value 0 (either sign): Neumaier's +0
    const A = roundPartials(acc.a) * (1 + 1e-15);
    if (!(A < 1e300)) { acc.s = acc.e = -1; return slow(); }   // partials near overflow: not kept
    const hi = roundPartials(acc.p);
    const u = 1.1102230246251565e-16;   // 2^-53
    const bound = n * (n + 1) * u * u * A;
    const rest = acc.p.slice();
    growPartials(rest, -hi);
    const r = roundPartials(rest);
    const slack = Math.abs(r) * 1e-15;
    if (r + bound + slack < gapTo(hi, true) / 2 && r - bound - slack > -gapTo(hi, false) / 2) return hi + 0;
    return slow();
}
