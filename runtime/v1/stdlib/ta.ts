import { jexp } from "./jmath";
import { Context } from "../context";
import { opensDay } from "../sessions";
import { PREFIX } from "../../../utils/v2/common";
import { compensatedSum, windowSum, newWindowAcc, windowAccDrop, type WindowAcc } from "../windowSum";

/**
 * ta.ts - Production Grade (Fully Dynamic & Safe)
 * - Series Aware: Automatically unwraps Series Objects to primitive numbers.
 * - O(1) Speed for stable lengths.
 * - History Buffer + Auto-Rebuild for dynamic length changes.
 */

// --- Constants ---
const MAX_BUFFER_SIZE = 5000; 

// --- Helper: Series Unwrapper ---
function val(v: any): number {
    if (v === null || v === undefined) return NaN;
    return (typeof v.valueOf === 'function') ? Number(v.valueOf()) : Number(v);
}


// --- Helper: TradingView's length checks (RE10001 / RE10003 / RE10004) ---
// RE10001 "Invalid value of the 'length' argument (0) in the ''lowest'' function. It must be > 0.",
// RE10003 "Invalid value of the 'length' argument in the ''sma'' function. It must not be na" (an na
// length; math.sum keeps RE10001 with 0), RE10004 "The 'sma' function references too many historical
// candles (7200), the limit is 5000." TradingView's function name field carries its own quotes for
// sma/ema/rma/sum/highest/lowest/highestbars/lowestbars and none for percentrank and wma, so the
// RE10001/RE10003 templates double them. ema/rma/sum/wma are limited to 5000 (ema and rma report
// through sum: 'ema'->'sum'). Probes vprobe-errorsE-2026-12.
const QUOTED_FN = new Set(["sma", "ema", "rma", "sum", "highest", "lowest", "highestbars", "lowestbars"]);
function checkLength(name: string, lengthInput: any, max?: number, limitName?: string): void {
    const display = QUOTED_FN.has(name) ? `'${name}'` : name;
    const raw = Math.trunc(val(lengthInput));
    if (Number.isNaN(raw)) {
        if (name === "sum") throw new Error(`Invalid value of the 'length' argument (0) in the '${display}' function. It must be > 0.`);
        throw new Error(`Invalid value of the 'length' argument in the '${display}' function. It must not be na`);
    }
    const L = raw;
    if (!Number.isFinite(L)) return;
    if (L <= 0) throw new Error(`Invalid value of the 'length' argument (${L}) in the '${display}' function. It must be > 0.`);
    if (max !== undefined && L > max) throw new Error(`The ${limitName ?? display} function references too many historical candles (${L}), the limit is ${max}.`);
}

// --- Helper Types ---
interface BufferState { buffer: number[]; bars?: number[]; }
interface SumState { buffer: number[]; sum: number; prevLength: number; counter: number; nanCount: number; }
interface WmaState { buffer: number[]; sum: number; numerator: number; counter: number; prevLength: number; }
interface DequeState { buffer: number[]; dequeVals: number[]; dequeIdxs: number[]; globalIdx: number; prevLength: number; }
/** ema/rma warm-up: the samples collected before the SMA seed is available. */
interface EmaSeedState {
    prev: number | undefined;
    seed: number[];
}

interface EmaState { prev: number | undefined; }
interface CrossState { prevX: number; prevY: number; }
interface BarsSinceState { counter: number; }
interface ValueWhenState { history: number[]; }
interface AtrState { prevClose: number; }
interface VwapState { sumVol: number; sumSrcVol: number; sumSrc2Vol: number; started?: boolean; }
interface SarState {
    /** Bars this call site has seen, so the seed lands on `bar_index == 1`. */
    bars: number;
    result: number;
    maxMin: number;
    acceleration: number;
    /** True while the stop sits BELOW price, i.e. the trend is up. */
    isBelow: boolean;
    prevHigh: number; prevHigh2: number;
    prevLow: number; prevLow2: number;
    prevClose: number;
}

// --- Moving Averages ---

/**
 * History read by BARS for a call made on some bars only.
 *
 * TradingView's change, mom, roc, wma, swma, alma, percentrank, dev and cci read their source's history by bar:
 * `src[k]` is the value from k bars ago, and a bar the call did not run on holds the value of the last call
 * before it (na before the first call, na before bar 0). A call made on every bar reads the same values as the
 * last calls (TradingView probes r3h2-2026-12 c1 and c3, BINANCE:BTCUSDT 1h and 1W: every 10th bar, 9 bars of 10,
 * from some bar on, the last bar only, every 3rd bar from bar 0). `bars` runs beside `buffer`, the bar of each call.
 */
/** `run`: how many of the last calls were made on consecutive bars, one call each (the newest included). */
interface BarBufState { buffer: number[]; bars?: number[]; run?: number; }
function pushCall(ctx: Context, state: BarBufState, v: number, keep: number): void {
    const bars = (state.bars ??= []);
    // A buffer filled before `bars` existed (never, but cheap to guard) is aligned to the calls on record.
    while (bars.length < state.buffer.length) bars.unshift(-Infinity);
    const cur = ctx.currentBarIndex;
    state.run = bars.length > 0 && bars[bars.length - 1] === cur - 1 ? (state.run ?? 0) + 1 : 1;
    state.buffer.push(v);
    bars.push(cur);
    if (state.buffer.length > MAX_BUFFER_SIZE && state.buffer.length > keep) {
        state.buffer.splice(0, state.buffer.length - keep);
        bars.splice(0, bars.length - keep);
        if (state.run > state.buffer.length) state.run = state.buffer.length;
    }
}
/**
 * Whether the last `n` calls were made on the last `n` bars, one each (always so for a call made on every bar): the
 * window by bars is then the end of `buffer` itself, read in place rather than copied.
 */
function consecutive(ctx: Context, state: BarBufState, n: number): boolean {
    const bars = state.bars;
    return !!bars && (state.run ?? 0) >= n && bars[bars.length - 1] === ctx.currentBarIndex;
}
/** `src[k]` by bars: the last call on or before bar `current - k`. */
function barsAgo(ctx: Context, state: BarBufState, k: number): number {
    const target = ctx.currentBarIndex - k;
    if (!(k >= 0) || target < 0) return NaN;
    const bars = state.bars!, buf = state.buffer;
    for (let j = buf.length - 1; j >= 0; j--) if (bars[j] <= target) return buf[j];
    return NaN;
}
/**
 * `src[n-1] .. src[0]` by bars, oldest first, as an array and the offset of its first element: `buffer` itself when
 * the calls were made on consecutive bars (no copy: a length-2000 wma on every bar copied 2000 values per bar), else
 * a fresh window from barsWindow.
 */
function barsWindowAt(ctx: Context, state: BarBufState, n: number): [number[], number] {
    if (consecutive(ctx, state, n)) return [state.buffer, state.buffer.length - n];
    return [barsWindow(ctx, state, n), 0];
}
/** `src[n-1] .. src[0]` by bars, oldest first. */
function barsWindow(ctx: Context, state: BarBufState, n: number): number[] {
    const out = new Array<number>(n);
    const bars = state.bars!, buf = state.buffer, cur = ctx.currentBarIndex;
    let j = buf.length - 1;
    for (let k = 0; k < n; k++) {
        const target = cur - k;
        while (j >= 0 && bars[j] > target) j--;
        out[n - 1 - k] = target < 0 || j < 0 ? NaN : buf[j];
    }
    return out;
}

/**
 * The window of linreg and rci: a ring of length+1 slots indexed by bar, zero-filled and written only by a call, so
 * a bar the call did not run on reads the value written length+1 bars before it, or 0 (TradingView probes r3h b18,
 * b20; r3h2-2026-12 c1 pA/pB/pD, c2 xA/xB/xD with lengths 3, 5 and 10, c3 pE/pF). Oldest first.
 */
function ringWindow(ctx: Context, state: BarBufState & { ring?: number[]; ringLen?: number }, source: number, length: number): [number[], number] | undefined {
    const R = length + 1, cur = ctx.currentBarIndex;
    if (state.ringLen !== R) {
        state.ring = new Array<number>(R).fill(0); state.ringLen = R;
        for (let j = 0; j < state.buffer.length; j++) if (state.bars![j] >= 0) state.ring[state.bars![j] % R] = state.buffer[j];
    } else state.ring![cur % R] = source;
    // A window reaching back before bar 0 has no value (linreg is na there): not built (its negative slots were
    // most of the cost of a long linreg's first `length` bars).
    if (cur < length - 1) return undefined;
    // Calls on the last `length` bars, one each: their slots hold exactly those calls' values (the ring has length+1
    // slots), which are the end of `buffer`. Read there in place.
    if (consecutive(ctx, state, length)) return [state.buffer, state.buffer.length - length];
    // Built packed (push), as `buffer` is: a holey array here made the caller's loop slow on both kinds.
    const out: number[] = [];
    for (let i = 0; i < length; i++) out.push(state.ring![(cur - length + 1 + i) % R]);
    return [out, 0];
}

/**
 * Simple Moving Average
 * @returns series float
 */
export function sma(ctx: Context, sourceInput: any, lengthInput: any): number {
    checkLength("sma", lengthInput, 5000);
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));

    const state = ctx.getPersistentState<SumState>(() => ({ 
        buffer: [], sum: 0, prevLength: 0, counter: 0, nanCount: 0
    }));
    // An na source is left out of the window (every version): TradingView averages the last `length` NON-na values and,
    // on an na bar, returns the value of the window as it stands (probes plots-2026-12/nawin-v1..v6).
    if (Number.isNaN(source)) return (state as any).last ?? NaN;

    state.buffer.push(source);

    // NaN is COUNTED, never summed.
    //
    // A running sum is poisoned for good by one `na` in the source (`sma(ema(close, 10), 10)` once
    // returned na for 200 bars instead of 18). Counting instead means the window knows whether it
    // currently holds an `na`, which is also the rule TradingView applies: ta.sma is na if any
    // value in its window is.
    if (length !== state.prevLength) {
        state.nanCount = 0;
        const start = Math.max(0, state.buffer.length - length);
        for (let i = start; i < state.buffer.length; i++) if (Number.isNaN(state.buffer[i])) state.nanCount++;
        state.prevLength = length;
    } else {
        if (Number.isNaN(source)) state.nanCount++;
        // The item leaving the window is at index: (Total - 1) - Length
        if (state.buffer.length > length && Number.isNaN(state.buffer[state.buffer.length - 1 - length])) state.nanCount--;
    }

    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }

    if (state.buffer.length < length) return NaN;
    if (state.nanCount > 0) return NaN;   // any 'na' in the window makes the mean na
    // TradingView sums the window afresh on every bar, oldest first, with compensation: bit-identical
    // to its ta.sma on 299/299 bars (a running sum drifts in the last bits).
    return (state as any).last = compensatedSum(state.buffer, state.buffer.length - length, (x) => x) / length;
}

/**
 * Exponential Moving Average
 * @returns series float
 */
export function ema(ctx: Context, sourceInput: any, lengthInput: any): number {
    checkLength("ema", lengthInput, 5000, "'ema'->'sum'");
    const source = val(sourceInput);
    // A fractional length is cut to its integer part: ema(close, 27.5) is ema(close, 27), and so are rma, rsi
    // and atr built on rma (probe r3m-2026-12/E, every bar equal, v1-v6).
    const length = Math.trunc(val(lengthInput));
    const state = ctx.getPersistentState<EmaSeedState>(() => ({ prev: undefined, seed: [] }));
    const alpha = 2 / (length + 1);

    // A leading 'na' in the source DELAYS the average; it does not kill it.
    //
    // Without these two guards the seed became NaN, and since every later value
    // is `source * alpha + prev * (1 - alpha)`, NaN propagated for the rest of
    // the script. That made `ema(sma(close, 10), 10)` — an ema of anything with
    // a warm-up — na on every bar, while `sma(ema(close, 10), 10)` worked. The
    // idiom is everywhere in published code (trix is three nested emas), so
    // this silently returned nothing for a whole class of real indicators.
    //
    // rma already did exactly this; ema did not. Matching it.
    //
    // ±Infinity (x / 0 keeps its IEEE value, and na() is true for it) is skipped like na: TradingView's
    // ema of a series that starts with x / 0 values is finite (a CCI signal line, capture n201,
    // probe triage/r3 02_v2_divzero), where seeding with Infinity would leave it infinite for good.
    if (!Number.isFinite(source)) return NaN;

    // ── WARM-UP: na until `length` samples, then seeded with their SMA ───────
    //
    // This is TradingView's rule, and it is not a detail. Seeding from the
    // FIRST value and returning it immediately — what this did — was 28% out at
    // the bar where TradingView's ema begins, and started the series `length-1`
    // bars too early. Both were caught by a 5,998-bar export:
    //
    //     seeding          relative error vs TradingView, bars 25-60
    //     first value      2.8e-01
    //     SMA of first N   2.9e-13     <- i.e. double-precision noise
    //
    // The error decays, so far enough along the chart the two agree and no
    // synthetic test would ever have noticed. Everything built on ema inherited
    // it: macd, tsi, trix, and any script smoothing a smoothed series.
    //
    // Samples are counted, not bars: `ema(sma(close, 10), 10)` sees na for its
    // first 9 inputs, and its own warm-up starts only once real values arrive.
    if (state.prev === undefined) {
        state.seed.push(source);
        if (state.seed.length < length) return NaN;
        state.prev = state.seed.reduce((a, b) => a + b, 0) / length;
        state.seed = [];
        return state.prev;
    }

    // TradingView's float order is prev + alpha * (src - prev); alpha * src + (1 - alpha) * prev
    // is the same number in exact arithmetic but differs in the last bit (299/299 bars exact).
    const currentEma = state.prev + alpha * (source - state.prev);
    state.prev = currentEma;
    return currentEma;
}

/**
 * Rolling Moving Average (Used in RSI)
 * @returns series float
 */
export function rma(ctx: Context, sourceInput: any, lengthInput: any): number {
    checkLength("rma", lengthInput, 5000, "'rma'->'sum'");
    const source = val(sourceInput);
    const length = Math.trunc(val(lengthInput));   // fractional lengths cut, as in ema
    
    // Uses whatever is on the stack (e.g., ".../ta.atr/internal_rma")
    const state = ctx.getPersistentState<EmaSeedState>(() => ({ prev: undefined, seed: [] }));

    if (!Number.isFinite(source)) return NaN;   // ±Infinity is na, as in ema

    // Same warm-up rule as ema — see the note there. rma is what rsi and atr are
    // built from, so their start bars were wrong for the same reason.
    if (state.prev === undefined) {
        state.seed.push(source);
        if (state.seed.length < length) return NaN;
        state.prev = state.seed.reduce((a, b) => a + b, 0) / length;
        state.seed = [];
        return state.prev;
    }
    
    // TradingView's float order: (prev * (length - 1) + src) / length (bit-exact on its ta.rsi and ta.atr).
    const currentRma = (state.prev * (length - 1) + source) / length;
    state.prev = currentRma;
    return currentRma;
}

/**
 * Weighted Moving Average
 * @returns series float
 */
export function wma(ctx: Context, sourceInput: any, lengthInput: any): number {
    checkLength("wma", lengthInput, 5000);
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<WmaState>(() => ({ 
        buffer: [], sum: 0, numerator: 0, counter: 0, prevLength: 0
    }));

    // An na source takes the last non-na value's place in the window, and the bar itself is na
    // (probes plots-2026-12/nawin-v4/v5/v6: wma(src, 3) after two na bars weighs the last value 1 + 2).
    const isNa = Number.isNaN(source);
    if (!isNa) (state as any).lastSrc = source;
    pushCall(ctx, state, isNa ? ((state as any).lastSrc ?? NaN) : source, length + 500);

    // It has a value once it has been called `length` times, and weighs the source by BARS: a bar it was not
    // called on holds the last call's value (pushCall; probes r3h2-2026-12 c1 pB/pD, c3 pE).
    if (state.buffer.length < length || isNa) return NaN;
    // TradingView sums the window afresh on every bar, oldest first, weights 1..length, with no
    // compensation: bit-identical to its ta.wma on close and volume (probes fx1-2026-12/p4-algos,
    // mvB and snap, v1-v6). The running numerator this replaced drifted in the last bits, and
    // ta.hma, a wma of wmas, carried that to 1e-13.
    const [w, o] = barsWindowAt(ctx, state, length);
    let numerator = 0;
    for (let i = 0; i < length; i++) numerator += w[o + i] * (i + 1);
    return numerator / (length * (length + 1) / 2);
}

/**
 * Volume Weighted Moving Average
 * @returns series float
 */
export function vwma(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = val(lengthInput);
    // The two sma() accumulators must run under distinct frames; otherwise they
    // share one SumState and corrupt each other's rolling buffer.
    (ctx as any).callStack.push("vwma_num");
    const num = sma(ctx, source * ctx.volume, length);
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("vwma_denom");
    const denom = sma(ctx, ctx.volume, length);
    (ctx as any).callStack.pop();
    return num / denom;
}

/**
 * Symmetrically Weighted Moving Average
 * @returns series float
 */
export function swma(ctx: Context, sourceInput: any): number {
    const source = val(sourceInput);
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, 504);
    // By bars (pushCall): na until bar 3, a bar it was not called on holds the last call's value.
    const b = barsWindow(ctx, state, 4);
    // Newest first, as TradingView adds them (bit-identical, probes fx1-2026-12/p4-algos, mvB, snap; v1-v6).
    return (b[3] + b[2] * 2 + b[1] * 2 + b[0]) / 6;
}

/**
 * TRIX Oscillator
 * @returns series float
 */
export function trix(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = val(lengthInput);
    // Triple-smoothing: each ema() needs its own frame, otherwise all three
    // share one EmaState (and also collide with trix's own state below).
    (ctx as any).callStack.push("trix_e1");
    const e1 = ema(ctx, source, length);
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("trix_e2");
    const e2 = ema(ctx, e1, length);
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("trix_e3");
    const e3 = ema(ctx, e2, length);
    (ctx as any).callStack.pop();
    const state = ctx.getPersistentState<{ prevE3: number | undefined }>(() => ({ prevE3: undefined }));
    // Same rule as ema — do not latch a NaN as the comparison point.
    if (isNaN(e3)) return NaN;
    // na, not 0. trix is a CHANGE, and a change with no predecessor is
    // undefined — `ta.change` reports na there. Returning 0 put a real value on
    // the chart one bar before TradingView has one, and 0 is a meaningful
    // reading for an oscillator that crosses zero. rsi and tsi were corrected
    // for this above; trix was missed.
    if (state.prevE3 === undefined || isNaN(state.prevE3)) { state.prevE3 = e3; return NaN; }
    const result = 100 * (e3 - state.prevE3) / state.prevE3;
    state.prevE3 = e3;
    return result;
}

// --- Oscillators ---

/**
 * Relative Strength Index
 * @returns series float
 */
export function rsi(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = val(lengthInput);
    const state = ctx.getPersistentState<{ prevSrc: number | undefined; firstY?: number; twoSeries?: boolean; yWasNa?: boolean }>(() => ({ prevSrc: undefined }));
    // Up to v4 `rsi(x, y)` with a SERIES y is the other overload: "If x is a series and y is a series,
    // then x and y are considered to be 2 calculated MAs for upward and downward changes" (v4
    // reference), rsi = 100 - 100 / (1 + x / y) -- the money flow index idiom
    // `rsi(sum(volume * up), sum(volume * down))`. Both arrive as numbers, so the overload is told by
    // the value: a length is a positive integer that never changes; anything else is the series y.
    // A fractional length is still a length when it is there from the first call on (a simple value is never
    // na and then not): rsi(close, len / 2) with len = input(55) is rsi(close, 27) in v1-v4 (probe
    // r3m-2026-12/E, every bar equal). A fractional value that first arrives after na is the series y.
    // A y that is a float by its type (the transpiler lists those calls) is the series y from the first bar on:
    // rsi(close, open) and rsi(close, 14.5) are 100 - 100 / (1 + x / y) on bar 0 too (_probes/r3rev-2026-12/ind2 r0).
    if (ctx.profile.version <= 4 && !state.twoSeries && ctx.inFloatYRsi()) state.twoSeries = true;
    if (ctx.profile.version <= 4 && !state.twoSeries) {
        if (Number.isNaN(length)) { if (state.firstY === undefined) { state.yWasNa = true; return NaN; } }
        else if (!(length > 0) || (!Number.isInteger(length) && state.yWasNa) || (state.firstY !== undefined && state.firstY !== length)) state.twoSeries = true;
        else if (state.firstY === undefined) state.firstY = length;
    }
    if (state.twoSeries) return 100 - 100 / (1 + source / length);
    // avgGain and avgLoss are two independent RMAs — they need distinct frames,
    // and both must stay clear of rsi's own state above (which sits on the base
    // frame). Without isolation all three collide on one state object.
    // Same rule as ema: never seed the comparison point from 'na', or `change`
    // is NaN on every later bar. `rsi(sma(close, 10), 14)` hit this.
    if (isNaN(source)) return NaN;

    if (state.prevSrc === undefined || isNaN(state.prevSrc)) {
        // The first sample establishes the comparison point and nothing else.
        //
        // This used to feed a synthetic 0 into both internal rmas "to keep them
        // aligned". Now that rma has a real warm-up, that extra sample makes it
        // reach its seed one bar early, and rsi started at bar 22 where
        // TradingView starts at 23.
        state.prevSrc = source;
        return NaN;
    }
    const change = source - state.prevSrc;
    state.prevSrc = source;
    (ctx as any).callStack.push("rsi_gain");
    const avgGain = rma(ctx, Math.max(change, 0), length);
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("rsi_loss");
    const avgLoss = rma(ctx, Math.max(-change, 0), length);
    (ctx as any).callStack.pop();
    // TradingView counts an average below 1e-10 as none: rsi is exactly 100 once the average loss is under
    // 1e-10 and exactly 0 once the average gain is, where the formula still gives ~1e-9 off. ta.rma itself
    // keeps decaying; only rsi snaps (r7_rsi_eps probe: avgGain 1.19999e-10 kept, 8.9999e-11 -> 0, and
    // the mirrored loss side -> 100 on the same bar; n77 DemaRSI).
    if (avgLoss < 1e-10) return 100;
    if (avgGain < 1e-10) return 0;
    return 100 - (100 / (1 + (avgGain / avgLoss)));
}

/**
 * Calculates MACD
 * @returns [series float, series float, series float]
 */
// Parameter names are Pine's (`fastlen`, `slowlen`, `siglen`): the keyword form binds by them
// (`ta.macd(source = close, fastlen = 12, slowlen = 26, siglen = 9)` dropped all three, every MACD line was na).
export function macd(ctx: Context, sourceInput: any, fastlenInput: any, slowlenInput: any, siglenInput: any): [number, number, number] {
    const source = val(sourceInput);
    // Each ema() keeps its own state keyed by the call stack, so the three
    // smoothers must run under distinct frames — otherwise they share one
    // EmaState and overwrite each other every bar.
    (ctx as any).callStack.push("macd_fast");
    const fast = ema(ctx, source, val(fastlenInput));
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("macd_slow");
    const slow = ema(ctx, source, val(slowlenInput));
    (ctx as any).callStack.pop();
    const macdLine = fast - slow;
    (ctx as any).callStack.push("macd_signal");
    const signalLine = ema(ctx, macdLine, val(siglenInput));
    (ctx as any).callStack.pop();
    return [macdLine, signalLine, macdLine - signalLine];
}

/**
 * Momentum
 * @returns series float
 */
export function mom(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    // source[length] by bars (pushCall).
    return source - barsAgo(ctx, state, length);
}

// --- Bounds / Extremes ---

/**
 * Bollinger Bands
 * @returns [series float, series float, series float]
 */
export function bb(ctx: Context, sourceInput: any, lengthInput: any, multInput: any): [number, number, number] {
    // TradingView: basis = ta.sma(source, length), dev = mult * ta.stdev(source, length), [basis, basis + dev,
    // basis - dev]: bit-identical on every bar for bb(close, 20, 2), bb(close, 50, 2.5) and bb(close * 1000, 9, 1.7)
    // in v4, v5 and v6 (probe _probes/r4e7-2026-12/b1). A running sum and sum of squares was thousands of ulps off.
    const source = val(sourceInput);
    const length = val(lengthInput);
    const basis = sub(ctx, "bb_basis", () => sma(ctx, source, length));
    const dev = val(multInput) * sub(ctx, "bb_dev", () => stdev(ctx, source, length));
    return [basis, basis + dev, basis - dev];
}

/**
 * Commodity Channel Index
 * @returns series float
 */
export function cci(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    // Run sma() under its own frame: otherwise its SumState lands on the same
    // key as cci's BufferState below, and source gets pushed into one shared
    // buffer twice per bar.
    (ctx as any).callStack.push("cci_sma");
    const ma = sma(ctx, source, length);
    (ctx as any).callStack.pop();
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    if (state.buffer.length < length) return NaN;
    // As dev: the sma over the last calls, the deviations over the last bars (pushCall).
    const [w, o] = barsWindowAt(ctx, state, length);
    let meanDev = 0;
    for (let i = 0; i < length; i++) meanDev += Math.abs(w[o + i] - ma);
    return (source - ma) / (0.015 * (meanDev / length));
}

// --- Cross Logic ---
// The previous values compared are those of the last call where NEITHER source was na: a call with an na source
// returns false and leaves them as they were (TradingView probes r4e6-2026-12 q17_crossna v1..v6: y na on two bars,
// then x crosses it on the third; the cross counts against the bar before the na ones, both values from that
// bar; and q14_orb v4..v6: a level reset to na for a few bars, then set again, crosses against yesterday's
// level). ta.change does not skip (q17 chb: na on the bar after).
/**
 * Cross
 * @returns bool
 */
// Parameters `source1`, `source2` (v5/v6 ta.cross); v1-v4 spelled them `x`, `y` (V4_RENAMED_PARAMS).
export function cross(ctx: Context, source1Input: any, source2Input: any): boolean {
    const x = val(source1Input); const y = val(source2Input);
    const state = ctx.getPersistentState<CrossState>(() => ({ prevX: NaN, prevY: NaN }));
    if (isNaN(x) || isNaN(y)) return false;
    if (isNaN(state.prevX) || isNaN(state.prevY)) { state.prevX = x; state.prevY = y; return false; }
    // A crossover or a crossunder: a previous bar EQUAL to y counts, as it does for those two (TradingView,
    // probes _probes/r3a-2026-12/batch6 p8-f-crosseq: `bar_index % 4` against 1 crosses on the 2 after the 1).
    const result = (state.prevX >= state.prevY && x < y) || (state.prevX <= state.prevY && x > y);
    state.prevX = x; state.prevY = y;
    return result;
}
/**
 * Crossover
 * @returns bool
 */
// Parameters `source1`, `source2` (v5/v6 ta.crossover); v1-v4 spelled them `x`, `y` (V4_RENAMED_PARAMS).
export function crossover(ctx: Context, source1Input: any, source2Input: any): boolean {
    const x = val(source1Input); const y = val(source2Input);
    const state = ctx.getPersistentState<CrossState>(() => ({ prevX: NaN, prevY: NaN }));
    if (isNaN(x) || isNaN(y)) return false;
    if (isNaN(state.prevX) || isNaN(state.prevY)) { state.prevX = x; state.prevY = y; return false; }
    const result = state.prevX <= state.prevY && x > y;
    state.prevX = x; state.prevY = y;
    return result;
}
/**
 * Crossunder
 * @returns bool
 */
// Parameters `source1`, `source2` (v5/v6 ta.crossunder); v1-v4 spelled them `x`, `y` (V4_RENAMED_PARAMS).
export function crossunder(ctx: Context, source1Input: any, source2Input: any): boolean {
    const x = val(source1Input); const y = val(source2Input);
    const state = ctx.getPersistentState<CrossState>(() => ({ prevX: NaN, prevY: NaN }));
    if (isNaN(x) || isNaN(y)) return false;
    if (isNaN(state.prevX) || isNaN(state.prevY)) { state.prevX = x; state.prevY = y; return false; }
    const result = state.prevX >= state.prevY && x < y;
    state.prevX = x; state.prevY = y;
    return result;
}

// --- Dynamic Highest/Lowest ---

function updateMonotonicDeque(state: DequeState, sourceInput: any, lengthInput: any, isMin: boolean) {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    state.buffer.push(source);

    if (length !== state.prevLength) {
        state.dequeVals = []; state.dequeIdxs = []; state.prevLength = length;
        const start = Math.max(0, state.buffer.length - length);
        for (let i = start; i < state.buffer.length; i++) {
            const v = state.buffer[i];
            const idx = state.globalIdx - (state.buffer.length - 1 - i);
            if (Number.isNaN(v)) continue;
            if (isMin) {
                while (state.dequeVals.length > 0 && state.dequeVals[state.dequeVals.length - 1] >= v) { state.dequeVals.pop(); state.dequeIdxs.pop(); }
            } else {
                while (state.dequeVals.length > 0 && state.dequeVals[state.dequeVals.length - 1] <= v) { state.dequeVals.pop(); state.dequeIdxs.pop(); }
            }
            state.dequeVals.push(v); state.dequeIdxs.push(idx);
        }
    } else {
        if (!Number.isNaN(source)) {
            if (isMin) {
                while (state.dequeVals.length > 0 && state.dequeVals[state.dequeVals.length - 1] >= source) { state.dequeVals.pop(); state.dequeIdxs.pop(); }
            } else {
                while (state.dequeVals.length > 0 && state.dequeVals[state.dequeVals.length - 1] <= source) {
                    state.dequeVals.pop();
                    state.dequeIdxs.pop();
                }
            }
            state.dequeVals.push(source);
            state.dequeIdxs.push(state.globalIdx);
        }
        while (state.dequeIdxs.length > 0 && state.dequeIdxs[0] <= state.globalIdx - length) {
            state.dequeVals.shift();
            state.dequeIdxs.shift();
        }
    }

   state.globalIdx++;
    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }
}


/**
 * Has the rolling window seen `length` bars yet?
 *
 * SOURCING. TradingView's own output, collected with the golden harness on
 * BINANCE:BTCUSDT 1D over full history: `ta.highest(high, 20)` is `na` for bars
 * 0–18 and first carries a value on bar 19. The same holds for `lowest`,
 * `highestbars`, `lowestbars`, and therefore for `ta.stoch`, which is built on
 * two of them.
 *
 * ── The failure this closes ─────────────────────────────────────────────────
 *
 * The deque returned the running extreme from bar 0, so every one of these
 * produced a number through the whole warm-up where TradingView produces
 * nothing. The VALUES agreed — once both sides were warm, every bar matched —
 * which is exactly why this survived: a comparison that skips the bars
 * TradingView left blank can never see it. It took the golden suite's "agrees
 * on WHERE the values start" assertion, against real TradingView data, to
 * surface it.
 *
 * It is not cosmetic. `na` is false in a condition and poisons the arithmetic
 * it reaches, so a script gated on `close > ta.highest(high, 20)[1]` takes a
 * branch during warm-up here that it would not take on TradingView.
 *
 * `globalIdx` counts bars and is incremented by `updateMonotonicDeque`, so it
 * equals the number seen once that has run. `buffer.length` would not do:
 * it is trimmed once it passes MAX_BUFFER_SIZE.
 */
function windowIsWarm(ctx: Context, lengthInput: any): boolean {
    return ctx.currentBarIndex + 1 >= Math.floor(val(lengthInput));
}

/**
 * The window is the last `length` CALLS, but it is warm once `length` BARS have passed, called or not, and
 * highestbars/lowestbars count the offset in bars. A call made only on every 10th bar with length 5 returns
 * the extreme of its last five calls and an offset of -40 for the oldest; a call made only from some bar on,
 * or only on the last bar, has a value on its first call (TradingView probes r3h b14 and b15, v3 to v6).
 * `bars` runs beside `buffer` (the bar of each call) so that the offset can be read in bars.
 */
function noteCallBar(ctx: Context, state: DequeState): void {
    ((state as any).bars ??= []).push(ctx.currentBarIndex);
}
function barsOffset(ctx: Context, state: DequeState): number {
    const bars: number[] = (state as any).bars;
    if (bars.length > state.buffer.length) bars.splice(0, bars.length - state.buffer.length);
    const pos = state.buffer.length - 1 - (state.globalIdx - 1 - state.dequeIdxs[0]);
    return bars[pos] - ctx.currentBarIndex;
}

/**
 * Highest value in window.
 *
 * Pine has TWO forms: `highest(source, length)` and `highest(length)`, where the
 * one-argument form defaults its source to `high`. The short form is the one
 * published breakout strategies actually use (`highest(enter_fast)`), and
 * without it `length` arrived undefined and every bar was NaN.
 *
 * @returns series float
 */
export function highest(ctx: Context, source: any, length?: any): number {
    if (length === undefined) { length = source; source = ctx.vars.get(PREFIX + "high"); }
    checkLength("highest", length, 15000);
    const state = ctx.getPersistentState<DequeState>(() => ({ buffer: [], dequeVals: [], dequeIdxs: [], globalIdx: 0, prevLength: 0 }));
    // The window is the last `length` NON-na values (an na bar returns it as it stands), and it has a value
    // once `length` bars have passed, na ones included. Every version (probes plots-2026-12/nawin-v1..v6, nalead-v5).
    const warm = windowIsWarm(ctx, length);
    if (Number.isNaN(val(source))) return warm ? ((state as any).last ?? NaN) : NaN;
    updateMonotonicDeque(state, source, length, false);
    return (state as any).last = warm && state.dequeVals.length ? state.dequeVals[0] : NaN;
}

/**
 * Lowest value in window.
 *
 * As with highest(), the one-argument form `lowest(length)` defaults its source
 * to `low`.
 *
 * @returns series float
 */
export function lowest(ctx: Context, source: any, length?: any): number {
    if (length === undefined) { length = source; source = ctx.vars.get(PREFIX + "low"); }
    checkLength("lowest", length, 15000);
    const state = ctx.getPersistentState<DequeState>(() => ({ buffer: [], dequeVals: [], dequeIdxs: [], globalIdx: 0, prevLength: 0 }));
    // The window is the last `length` NON-na values (an na bar returns it as it stands), and it has a value
    // once `length` bars have passed, na ones included. Every version (probes plots-2026-12/nawin-v1..v6, nalead-v5).
    const warm = windowIsWarm(ctx, length);
    if (Number.isNaN(val(source))) return warm ? ((state as any).last ?? NaN) : NaN;
    updateMonotonicDeque(state, source, length, true);
    return (state as any).last = warm && state.dequeVals.length ? state.dequeVals[0] : NaN;
}

/**
 * Offset to highest value
 * @returns series int
 */
export function highestbars(ctx: Context, source: any, length?: any): number {
    // One-argument form defaults the source to `high`, as highest()/lowest() do.
    if (length === undefined) { length = source; source = ctx.vars.get(PREFIX + "high"); }
    checkLength("highestbars", length, 15000);
    const state = ctx.getPersistentState<DequeState>(() => ({ buffer: [], dequeVals: [], dequeIdxs: [], globalIdx: 0, prevLength: 0 }));
    noteCallBar(ctx, state);
    updateMonotonicDeque(state, source, length, false);
    return windowIsWarm(ctx, length) && state.dequeIdxs.length ? barsOffset(ctx, state) : NaN;
}

/**
 * Offset to lowest value
 * @returns series int
 */
export function lowestbars(ctx: Context, source: any, length?: any): number {
    // One-argument form defaults the source to `low`, as highest()/lowest() do.
    if (length === undefined) { length = source; source = ctx.vars.get(PREFIX + "low"); }
    checkLength("lowestbars", length, 15000);
    const state = ctx.getPersistentState<DequeState>(() => ({ buffer: [], dequeVals: [], dequeIdxs: [], globalIdx: 0, prevLength: 0 }));
    noteCallBar(ctx, state);
    updateMonotonicDeque(state, source, length, true);
    return windowIsWarm(ctx, length) && state.dequeIdxs.length ? barsOffset(ctx, state) : NaN;
}

/**
 * Stochastic
 * @returns series float
 */
export function stoch(ctx: Context, sourceInput: any, highInput: any, lowInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    // highest()/lowest() each keep their own rolling deque keyed by the call
    // stack, so they must run under distinct frames to avoid sharing state.
    (ctx as any).callStack.push("stoch_lowest");
    const l = lowest(ctx, lowInput, lengthInput);
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("stoch_highest");
    const h = highest(ctx, highInput, lengthInput);
    (ctx as any).callStack.pop();
    // TradingView, v1 to v6 (probes vprobe-plots-2026-12 nalead, nawin, stflat, stflat2): an na source holds the
    // previous value; a flat window holds it when the source is on it (0/0) and is na when it is not (x/0).
    const st = ctx.getPersistentState<{ last: number }>(() => ({ last: NaN }));
    if (Number.isNaN(source) || Number.isNaN(h) || Number.isNaN(l)) return st.last;
    // TradingView's 0/0 hold repeats the previous OUTPUT, and an x/0 bar sets that output to na
    // (vprobe-plots2-2026-12 stochh x0hold, v1-v6).
    if (h === l) return source === l ? st.last : (st.last = NaN);
    return st.last = 100 * (source - l) / (h - l);
}

// --- Legacy State Lookups & Math ---

/**
 * valuewhen: Returns the value of 'source' when 'condition' was true on the nth occurrence.
 * @returns series float
 */
export function valuewhen(ctx: Context, conditionInput: any, sourceInput: any, occurrenceInput: any): number {
    const condition = val(conditionInput);
    const source = val(sourceInput);
    const occurrence = Math.floor(val(occurrenceInput));
    
    const state = ctx.getPersistentState<ValueWhenState>(() => ({ history: [] }));

    if (condition) {
        state.history.unshift(source); // Prepend so index 0 is the most recent
        if (state.history.length > MAX_BUFFER_SIZE) {
            state.history.pop();
        }
    }

    if (occurrence < 0 || occurrence >= state.history.length) return NaN;
    return state.history[occurrence];
}

/**
 * barssince: Returns the number of bars since the condition last evaluated to true.
 * @returns series int
 */
export function barssince(ctx: Context, conditionInput: any): number {
    const condition = val(conditionInput);
    const state = ctx.getPersistentState<BarsSinceState>(() => ({ counter: NaN }));
    
    if (condition) {
        state.counter = 0;
    } else if (!isNaN(state.counter)) {
        state.counter++;
    }
    
    return state.counter;
}

/**
 * True range from the previous CHART bar's close, whether or not the call ran on that
 * bar. TradingView, `ta.atr(3)` and `ta.tr(true)` called every 3rd bar inside an `if`
 * (dev-docs/tv-parity/_probes/atr-branch/run-20261113, v4, v5 and v6): the range
 * matched exactly (max error 0) and the rma advanced only on the bars the call ran
 * on; measuring from the last bar the call ran on was off by ~1000 on `tr` and ~351
 * on `atr`. The first bar has no previous close, so its range is high - low
 * (`ta.tr(true)`). A strategy that sizes its orders off such an `ta.atr` depends on
 * it. v2 and v3 likewise (their `if`). v1 keeps the last-called-bar close: it has no `if`, and its ternaries
 * run both branches every bar (see `ternaryRunsBothBranches`), so a call there never skips a bar.
 */
function rangeFromPreviousBar(ctx: Context): number {
    if (ctx.currentBarIndex < 1) return ctx.high - ctx.low;
    const prevClose = val(ctx.vars.get(PREFIX + "close").get(1));
    // An na previous close leaves no gap to measure: the range is the bar's own.
    if (isNaN(prevClose)) return ctx.high - ctx.low;
    return Math.max(
        ctx.high - ctx.low,
        Math.abs(ctx.high - prevClose),
        Math.abs(ctx.low - prevClose)
    );
}

/**
 * atr: Average True Range (requires contextual high/low/close data)
 * @returns series float
 */
export function atr(ctx: Context, lengthInput: any): number {
    const length = val(lengthInput);
    const state = ctx.getPersistentState<AtrState>(() => ({ prevClose: NaN }));
    
    const currentHigh = ctx.high;
    const currentLow = ctx.low;
    const currentClose = ctx.close;

    let trueRange: number;
    // v2 and v3 too: their `if` runs a call on some bars only, and TradingView measures from the previous chart bar
    // there as well (probe r3h2-2026-12 c2b pD_v2/pD_v3: atr(5) in an else branch, 0 of 1277 differ that way, all
    // differ from the last call's close). v1 has no `if`, and its ternaries run both branches every bar.
    if (ctx.profile.version >= 2) {
        trueRange = rangeFromPreviousBar(ctx);
    } else {
        const prevC = isNaN(state.prevClose) ? currentClose : state.prevClose;
        trueRange = Math.max(
            currentHigh - currentLow,
            Math.abs(currentHigh - prevC),
            Math.abs(currentLow - prevC)
        );
    }

    state.prevClose = currentClose;
    
    // MANUAL STACK PUSH: Ensures isolation without triggering registry-based injection
    (ctx as any).callStack.push("internal_rma");
    const result = rma(ctx, trueRange, length);
    (ctx as any).callStack.pop();
    
    return result;
}

/**
 * `ta.vwap(source)` — Volume Weighted Average Price.
 *
 * The accumulation restarts at the beginning of every SESSION; it is not
 * cumulative over the chart. That is the whole character of the indicator, and
 * getting it wrong is invisible on a short export and badly wrong on a long
 * one — the old sessionless version drifted further from TradingView the more
 * history it was given.
 *
 * On a daily or higher timeframe every bar is its own session, so this returns
 * `source` unchanged. That is not a degenerate case to work around: TradingView
 * does the same, exactly, on all 2,475 daily bars of
 * conformance/v5/golden/harness_state.BTCUSDT.1D.log. VWAP is an intraday
 * indicator, and on a daily chart there is nothing for it to average.
 *
 * ../sessions.ts owns the boundary, shared with `session.isfirstbar`.
 *
 * Also the bare variable `vwap` / `ta.vwap` (hlc3 as the source): a getter, as `ta.tr` is both.
 *
 * @getter
 * @returns series float
 */
export function vwap(ctx: Context, sourceInput: any, anchor?: any, stdev_mult?: any): number | number[] {
    // The bare variable (`vwap`, v5 `ta.vwap`) arrives with no source: "It uses hlc3 as its source
    // series". Without this it summed `undefined` and was na on every bar.
    const source = sourceInput === undefined ? (val(ctx.high) + val(ctx.low) + val(ctx.close)) / 3 : val(sourceInput);
    const volume = (ctx as any).volume !== undefined ? val((ctx as any).volume) : 0;

    const state = ctx.getPersistentState<VwapState>(() => ({ sumVol: 0, sumSrcVol: 0, sumSrc2Vol: 0 }));

    // "anchor: The condition that triggers the reset of VWAP calculations ...
    // The default is equal to timeframe.change("1D")" — v5, February 2023.
    const resets = anchor === undefined || anchor === null ? opensDay(ctx) : Boolean(val(anchor));
    if (resets) { state.sumVol = 0; state.sumSrcVol = 0; state.sumSrc2Vol = 0; state.started = true; }
    // The sums start at the first bar the anchor is true: an anchor that never fires leaves the VWAP
    // and its bands na on every bar (TradingView probes r2s-2026-12 k17, v5 and v6: ta.vwap(close,
    // false) and ta.vwap(close, false, 1) na on all 1,372 bars; anchored at bar_index == 100, a value).
    // The default anchor opens a day on bar 0 and is left as it was (a bar with no time accumulates).
    if (!state.started && anchor !== undefined && anchor !== null) return stdev_mult === undefined || stdev_mult === null ? NaN : [NaN, NaN, NaN];

    state.sumVol += volume;
    state.sumSrcVol += source * volume;
    state.sumSrc2Vol += source * source * volume;

    const value = state.sumVol === 0 ? NaN : state.sumSrcVol / state.sumVol;
    if (stdev_mult === undefined || stdev_mult === null) return value;

    // "If specified, the function will calculate the standard deviation bands
    // based on the main VWAP series and return a [vwap, upper_band, lower_band]
    // tuple." The deviation is volume-weighted, the way TradingView's own VWAP
    // indicator draws its bands.
    const mult = Number(val(stdev_mult));
    const variance = state.sumVol === 0 ? NaN : state.sumSrc2Vol / state.sumVol - value * value;
    const dev = Math.sqrt(Math.max(variance, 0)) * mult;
    return [value, value + dev, value - dev];
}

/**
 * linreg: Linear Regression Curve
 * @returns series float
 */
export function linreg(ctx: Context, sourceInput: any, lengthInput: any, offsetInput: any = 0): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const offset = Math.floor(val(offsetInput));
    
    const state = ctx.getPersistentState<BufferState & { ring?: number[]; ringLen?: number }>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    // The window is a ring of length+1 slots indexed by bar, zero-filled, written only by a call: a bar it was
    // not called on reads the value written length+1 bars before it (0 if none). It has a value from bar
    // length-1 on. Called first on the last bar it is 0.6 * close (length 5). TradingView probes r3h b18, b20;
    // r3h2-2026-12 c1 pA/pB/pD and c3 pE/pF (every 10th bar, 9 bars of 10, every 3rd bar, from some bar on).
    if (!(length >= 1)) return NaN;
    const win = ringWindow(ctx, state, source, length);
    if (!win) return NaN;
    const [w, o] = win;

    // TradingView's float order (bit-identical to its ta.linreg on close and volume, offsets 0, 2
    // and 3; probes fx1-2026-12/p4-algos, mvB and snap, v1-v6): x runs 1..length oldest first,
    // plain sums, and the intercept is taken at x = 1 (mean - slope * mean(x) + slope).
    let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
    for (let i = 0; i < length; i++) {
        const y = w[o + i];
        const x = i + 1;
        sumX += x;
        sumY += y;
        sumXY += x * y;
        sumX2 += x * x;
    }
    const slope = (length * sumXY - sumX * sumY) / (length * sumX2 - sumX * sumX);
    const intercept = sumY / length - slope * sumX / length + slope;
    return intercept + slope * (length - 1 - offset);
}

/**
 * `ta.sar(start, inc, max)` — Parabolic SAR.
 *
 * This follows the `pine_sar` reference implementation published alongside
 * `ta.sar` in TradingView's Pine Script reference manual, step for step. It is
 * not the textbook Wilder algorithm, and the differences are not cosmetic —
 * each of the four below moved the output on real data, and all four together
 * reproduce TradingView's own values on 2,475 BTCUSDT daily bars to 1e-6 with
 * no exceptions (conformance/v5/golden/harness_state.BTCUSDT.1D.log):
 *
 *   - It returns `na` on bar 0 and SEEDS on bar 1, using `close > close[1]` to
 *     pick the initial direction. A bar-0 seed puts every later value one bar
 *     early for the whole chart.
 *   - The parabola advances BEFORE the stop is tested, so the reversal test
 *     sees this bar's advanced stop rather than the previous bar's.
 *   - On reversal the new stop is `max(high, maxMin)` (or `min(low, maxMin)`),
 *     which can pick the CURRENT bar's extreme rather than the trend's.
 *   - The acceleration factor and extreme point are frozen on the bar a trend
 *     begins — `isFirstTrendBar` — so a reversal bar never also bumps `af`.
 *
 * The closing clamp keeps the stop out of the previous two bars' range. Note
 * it is `low[1]`/`low[2]`, NOT Wilder's `low`/`low[1]`: clamping against the
 * current bar suppresses reversals TradingView takes (it first diverged at bar
 * 263 of that export).
 *
 * @returns series float
 */
export function sar(ctx: Context, startInput: any, incInput: any, maxInput: any): number {
    const start = val(startInput);
    const inc = val(incInput);
    const max = val(maxInput);

    const high = (ctx as any).high !== undefined ? val((ctx as any).high) : NaN;
    const low = (ctx as any).low !== undefined ? val((ctx as any).low) : NaN;
    const close = (ctx as any).close !== undefined ? val((ctx as any).close) : NaN;

    const state = ctx.getPersistentState<SarState>(() => ({
        bars: 0, result: NaN, maxMin: NaN, acceleration: NaN, isBelow: false,
        prevHigh: NaN, prevHigh2: NaN, prevLow: NaN, prevLow2: NaN, prevClose: NaN,
    }));

    // Called on some bars only, as the reference implementation's `if bar_index == 1`: it seeds on the chart's bar 1
    // or never (na throughout when bar 1 is not a call). `high[2]`/`low[2]` are read by BARS: after a bar it was not
    // called on they are the last call's, not the one before (TradingView probes r3h2-2026-12 c2 xA/xB/xD).
    const bar = ctx.currentBarIndex;
    const lastBar: number | undefined = (state as any).lastBar;
    (state as any).lastBar = bar;
    if (lastBar !== undefined && lastBar < bar - 1) { state.prevHigh2 = state.prevHigh; state.prevLow2 = state.prevLow; }
    if (bar > 1 && !(state as any).seeded) { state.bars = bar + 1; state.prevHigh2 = state.prevHigh; state.prevHigh = high; state.prevLow2 = state.prevLow; state.prevLow = low; state.prevClose = close; return NaN; }
    // Shifting the history here rather than at every `return` is what keeps
    // `low[1]` meaning the same thing on the seed bar and on a reversal bar.
    const shift = () => {
        state.prevHigh2 = state.prevHigh; state.prevHigh = high;
        state.prevLow2 = state.prevLow; state.prevLow = low;
        state.prevClose = close;
        state.bars = bar + 1;
    };

    let isFirstTrendBar = false;

    if (bar === 1) {
        if (close > state.prevClose) {
            state.isBelow = true; state.maxMin = high; state.result = state.prevLow;
        } else {
            state.isBelow = false; state.maxMin = low; state.result = state.prevHigh;
        }
        isFirstTrendBar = true;
        state.acceleration = start;
        (state as any).seeded = true;
    }

    if (bar < 1) { shift(); return NaN; }

    state.result += state.acceleration * (state.maxMin - state.result);

    if (state.isBelow) {
        if (state.result > low) {
            isFirstTrendBar = true;
            state.isBelow = false;
            state.result = Math.max(high, state.maxMin);
            state.maxMin = low;
            state.acceleration = start;
        }
    } else {
        if (state.result < high) {
            isFirstTrendBar = true;
            state.isBelow = true;
            state.result = Math.min(low, state.maxMin);
            state.maxMin = high;
            state.acceleration = start;
        }
    }

    if (!isFirstTrendBar) {
        if (state.isBelow) {
            if (high > state.maxMin) {
                state.maxMin = high;
                state.acceleration = Math.min(state.acceleration + inc, max);
            }
        } else {
            if (low < state.maxMin) {
                state.maxMin = low;
                state.acceleration = Math.min(state.acceleration + inc, max);
            }
        }
    }

    if (state.isBelow) {
        state.result = Math.min(state.result, state.prevLow);
        if (bar > 1) state.result = Math.min(state.result, state.prevLow2);
    } else {
        state.result = Math.max(state.result, state.prevHigh);
        if (bar > 1) state.result = Math.max(state.result, state.prevHigh2);
    }

    shift();
    return state.result;
}

// --- Quick-win TA indicators ---

/**
 * cum: Cumulative sum of source over all bars.
 * @returns series float
 */
export function cum(ctx: Context, sourceInput: any): number {
    const source = val(sourceInput);
    const state = ctx.getPersistentState<{ total: number }>(() => ({ total: 0 }));
    state.total += isNaN(source) ? 0 : source;
    return state.total;
}

/**
 * roc: Rate of Change. 100 * (source - source[length]) / source[length]
 * @returns series float
 */
export function roc(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    const prev = barsAgo(ctx, state, length);   // by bars (pushCall)
    if (prev === 0) return NaN;
    return 100 * (source - prev) / prev;
}

/**
 * change: Difference between current value and value N bars ago.
 * @returns series float
 */
export function change(ctx: Context, sourceInput: any, lengthInput: any = 1): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    return source - barsAgo(ctx, state, length);   // by bars (pushCall)
}

/**
 * offset: the value of `source` `length` bars ago -- v1-v4's spelling of `source[length]`
 * (v5 drops it). TradingView ran v2, v3 and v4 scripts calling it (errors stream,
 * 2026-12: ba379e2d7e, d2c7406c06, 9075501409, ...). Like every built-in it keeps its
 * own history per call site.
 * @returns series float
 */
export function offset(ctx: Context, sourceInput: any, lengthInput: any): any {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<{ buffer: any[] }>(() => ({ buffer: [] }));
    state.buffer.push(source);
    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = Math.max(0, length) + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }
    if (!(length >= 0) || state.buffer.length <= length) return NaN;
    return state.buffer[state.buffer.length - 1 - length];
}

/**
 * rising / falling: counts of consecutive rises and falls, each bar against the bar before. A rise adds to the rise count and
 * clears the fall count (a fall the other way round), an unchanged value clears both, and a bar where this value or the
 * previous one is na leaves both as they were. TradingView, v2, v3, v4, v5 and v6 alike (_probes/r2t-2026-12/rising,
 * BINANCE:BTCUSDT 1h, 8052 values each): `rising(x, 3)` stays true across a run of na after three rises, and a fall over
 * an na gap counts only the falls on each side of it. A window of `length` bars compared pairwise passed wherever na sat
 * in it: `rising(cci(close, 200), 12)` was true on bar 199, its first value, where TradingView is false.
 */
interface RunState { prev: number; up: number; down: number; }
function runCounts(ctx: Context, sourceInput: any): RunState {
    const source = val(sourceInput);
    const st = ctx.getPersistentState<RunState & { seen: boolean }>(() => ({ prev: NaN, up: 0, down: 0, seen: false }));
    const prev = st.prev;
    if (st.seen && !Number.isNaN(source) && !Number.isNaN(prev)) {
        if (source > prev) { st.up++; st.down = 0; }
        else if (source < prev) { st.down++; st.up = 0; }
        else { st.up = 0; st.down = 0; }
    }
    st.prev = source; st.seen = true;
    return st;
}

/**
 * falling: True if source has been falling (decreasing) for `length` consecutive bars.
 * @returns series bool
 */
export function falling(ctx: Context, sourceInput: any, lengthInput: any): boolean {
    const length = Math.floor(val(lengthInput));
    return runCounts(ctx, sourceInput).down >= length;
}

/**
 * rising: True if source has been rising (increasing) for `length` consecutive bars.
 * @returns series bool
 */
export function rising(ctx: Context, sourceInput: any, lengthInput: any): boolean {
    const length = Math.floor(val(lengthInput));
    return runCounts(ctx, sourceInput).up >= length;
}

/**
 * dev: Deviation. Mean absolute deviation of source over length bars.
 * @returns series float
 */
export function dev(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    if (state.buffer.length < length) return NaN;
    const start = state.buffer.length - length;
    // The mean is TradingView's ta.sma (a compensated sum); the deviations are summed plainly
    // (bit-identical to its ta.dev, probes fx1-2026-12/p4-algos, mvB and snap, v1-v6).
    // Called on some bars only, the mean is over the last `length` CALLS and the deviations over the last
    // `length` BARS, a bar it was not called on holding the last call's value (probes r3h2-2026-12 c1, c3).
    const mean = compensatedSum(state.buffer, start, (x) => x) / length;
    const [w, o] = barsWindowAt(ctx, state, length);
    let devSum = 0;
    for (let i = 0; i < length; i++) devSum += Math.abs(w[o + i] - mean);
    return devSum / length;
}

/**
 * variance: Variance of source over length bars.
 * @returns series float
 */
export function variance(ctx: Context, sourceInput: any, lengthInput: any, biasedInput: any = true): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    // An na source is left out of the window (every version): TradingView averages the last `length` NON-na values and,
    // on an na bar, returns the value of the window as it stands (probes plots-2026-12/nawin-v1..v6).
    if (Number.isNaN(source)) return (state as any).last ?? NaN;
    state.buffer.push(source);
    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }
    if (state.buffer.length < length) return NaN;
    // As TradingView: the compensated sum of squares over n, minus the square of the compensated mean.
    // Bit-identical to its ta.variance(close, 30), ta.stdev(close, 100) and ta.stdev(close * 1000, 800)
    // on 299/299 bars (probe triage/runs/13_t13_stdev), and it cancels as TradingView does:
    // stdev(1e8 + bar_index % 4, 4) is 1.4142135623730951 there, not the exact sqrt(1.25)
    // (probe triage/r4/runs/06_p_variance_cancellation). A mean-then-deviations form is off in the last digits.
    const start = state.buffer.length - length;
    const sum = compensatedSum(state.buffer, start, (x) => x);
    const mean = sum / length;
    // biased = false (v5+): TradingView divides the sum of squares and the mean times the sum by n - 1,
    // sumsq / (n - 1) - mean * sum / (n - 1): bit-identical to its ta.variance(close, 30, false),
    // ta.stdev(close, 80, false) and ta.stdev(close * 1000, 800, false) on every bar, and
    // stdev(1e8 + bar_index % 4, 4, false) is sqrt(2) there (probes _probes/r2s-2026-12/k3, v5 and v6).
    // Length 1 divides by zero: na, as on TradingView.
    const biased: unknown = val(biasedInput);
    if (biased === false || biased === 0) {
        const n1 = length - 1;
        return (state as any).last = compensatedSum(state.buffer, start, (x) => x * x) / n1 - mean * sum / n1;
    }
    return (state as any).last = compensatedSum(state.buffer, start, (x) => x * x) / length - mean * mean;
}

/**
 * stdev: Standard Deviation of source over length bars.
 * @returns series float
 */
export function stdev(ctx: Context, sourceInput: any, lengthInput: any, biasedInput: any = true): number {
    return Math.sqrt(Math.max(0, variance(ctx, sourceInput, lengthInput, biasedInput)));
}

/**
 * correlation: Pearson correlation coefficient between two series over length bars.
 *
 * TradingView builds it from five window means, each its own `ta.sma` (the last `length` NON-na
 * values, summed with compensation): cov = sma(x*y) - sma(x)*sma(y), and
 * r = cov / sqrt((sma(x*x) - sma(x)^2) * (sma(y*y) - sma(y)^2)). Bit-identical to its
 * ta.correlation on close/volume, close/open and high/low, and on a source with na bars
 * (probes fx1-2026-12/p4-algos, mvB, snapA/B, v1-v6). The one-pass n*Sxy - Sx*Sy form it replaces
 * cancelled at BTC prices (5e-10 relative). A covariance within 1e-10 of zero is zero, so the
 * result is 0 (also for a constant source, where the variance is 0), and a nonzero covariance
 * over a zero variance is na (probe snap: cov 9.9e-11 gives 0, 1.02e-10 gives r).
 *
 * @returns series float
 */
export function correlation(ctx: Context, source1Input: any, source2Input: any, lengthInput: any): number {
    const x = val(source1Input);
    const y = val(source2Input);
    const length = Math.floor(val(lengthInput));
    type Buf = "bx" | "by" | "bxy" | "bxx" | "byy";
    const state = ctx.getPersistentState<Record<Buf, number[]> & { acc: Partial<Record<Buf, WindowAcc>> }>(
        () => ({ bx: [], by: [], bxy: [], bxx: [], byy: [], acc: {} }));
    const push = (k: Buf, v: number) => {
        if (Number.isNaN(v)) return;
        const b = state[k];
        b.push(v);
        if (b.length > MAX_BUFFER_SIZE) {
            const keep = length + 500;
            if (b.length > keep) { windowAccDrop(state.acc[k], b.length - keep); b.splice(0, b.length - keep); }
        }
    };
    push("bx", x); push("by", y); push("bxy", x * y); push("bxx", x * x); push("byy", y * y);
    if (!(length > 0)) return NaN;
    // windowSum: compensatedSum's bits without summing the window afresh.
    const mean = (k: Buf) => state[k].length < length ? NaN : windowSum(state[k], state[k].length - length, state.acc[k] ??= newWindowAcc()) / length;
    const mx = mean("bx"), my = mean("by");
    const cov = mean("bxy") - mx * my;
    const vx = mean("bxx") - mx * mx, vy = mean("byy") - my * my;
    if (Number.isNaN(cov) || Number.isNaN(vx) || Number.isNaN(vy)) return NaN;
    if (Math.abs(cov) <= 1e-10) return 0;
    const r = cov / Math.sqrt(vx * vy);
    return Number.isFinite(r) ? r : NaN;
}

/**
 * percentrank: Percent rank. Percentage of past `length` values that are <= current value.
 * @returns series float
 */
export function percentrank(ctx: Context, sourceInput: any, lengthInput: any): number {
    checkLength("percentrank", lengthInput, 5000);
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    // The previous `length` values by BARS (pushCall): na until bar `length`, then a value on every call, the bars
    // before the first call counting as not <= (an na). Called only on the last bar it is 0 (probes r3h b18,
    // r3h2-2026-12 c1 pB/pC/pD, c3 pE/pF).
    if (!(ctx.currentBarIndex >= length)) return NaN;
    const [w, o] = barsWindowAt(ctx, state, length + 1);
    let count = 0;
    for (let i = 0; i < length; i++) {
        if (w[o + i] <= source) count++;
    }
    return 100 * count / length;   // TradingView's order; (count / length) * 100 differs by an ulp
}

/**
 * wpr: Williams %R
 * @returns series float
 */
export function wpr(ctx: Context, lengthInput: any): number {
    const length = val(lengthInput);
    // highest() and lowest() each keep their own rolling deque keyed by the
    // call stack, so they must run under distinct frames — otherwise they share
    // one state object and corrupt each other's buffers.
    (ctx as any).callStack.push("wpr_highest");
    const h = highest(ctx, ctx.high, length);
    (ctx as any).callStack.pop();
    (ctx as any).callStack.push("wpr_lowest");
    const l = lowest(ctx, ctx.low, length);
    (ctx as any).callStack.pop();
    if (h === l) return 0;
    return -100 * (h - ctx.close) / (h - l);
}

/**
 * mfi: Money Flow Index
 * @returns series float
 */
export function mfi(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<{ prevSrc: number; posBuf: number[]; negBuf: number[]; posSum: number; negSum: number; posAcc?: WindowAcc; negAcc?: WindowAcc }>(() => ({
        prevSrc: NaN, posBuf: [], negBuf: [], posSum: 0, negSum: 0
    }));

    const volume = ctx.volume;
    const mf = source * volume;

    // TradingView's float tolerance (float-eq-versions, v1-v6).
    const tol = 1e-10;
    let pos = 0, neg = 0;
    if (isNaN(state.prevSrc)) {
        // No change to compare with (the first call): TradingView's `change(src) <= 0 ? 0 : src` and
        // `change(src) >= 0 ? 0 : src` are both false on an na change, so the flow counts on BOTH sides
        // (probes r3h2-2026-12 c1 pB, c3 pE/pF: the first value, `length` calls in).
        pos = mf; neg = mf;
    } else if (source - state.prevSrc > tol) {
        pos = mf;
    } else if (source - state.prevSrc < -tol) {
        neg = mf;
    }
    state.prevSrc = source;

    state.posBuf.push(pos);
    state.negBuf.push(neg);

    if (state.posBuf.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.posBuf.length > keep) {
            windowAccDrop(state.posAcc, state.posBuf.length - keep);
            windowAccDrop(state.negAcc, state.negBuf.length - keep);
            state.posBuf.splice(0, state.posBuf.length - keep);
            state.negBuf.splice(0, state.negBuf.length - keep);
        }
    }

    if (state.posBuf.length < length) return NaN;
    // Each window summed afresh with compensation, as TradingView's math.sum: bit-identical to its
    // ta.mfi (probes fx1-2026-12/p4-algos, mvB and snap, v4-v6). Running sums drifted, and on a
    // window whose negative flow ran out they left a residue where TradingView has 0 (mfi 100).
    const start = state.posBuf.length - length;
    // windowSum: compensatedSum's bits without summing the window afresh.
    const posSum = windowSum(state.posBuf, start, state.posAcc ??= newWindowAcc());
    const negSum = windowSum(state.negBuf, start, state.negAcc ??= newWindowAcc());
    if (negSum === 0) return 100;
    const ratio = posSum / negSum;
    return 100 - (100 / (1 + ratio));
}

/**
 * alma: Arnaud Legoux Moving Average
 * @returns series float
 */
export function alma(ctx: Context, sourceInput: any, lengthInput: any, offsetInput: any = 0.85, sigmaInput: any = 6): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const offset = val(offsetInput);
    const sigma = val(sigmaInput);
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    // By bars (pushCall): it has a value from bar length-1 on once called, whatever the number of calls.
    const [b, bo] = barsWindowAt(ctx, state, length);
    const m = offset * (length - 1);
    const s = length / sigma;
    // TradingView normalises the weights first and sums value * (weight / norm): bit-identical on v4-v6
    // (probe r4e7-2026-12/m2, 2,011 of 2,011 bars), where sum(value * weight) / norm was 1-3 ulps off on half.
    const w = new Array<number>(length);
    let norm = 0;
    for (let i = 0; i < length; i++) {
        w[i] = jexp(-((i - m) * (i - m)) / (2 * s * s));
        norm += w[i];
    }
    let sum = 0;
    for (let i = 0; i < length; i++) sum += b[bo + i] * (w[i] / norm);
    return sum;
}

/**
 * cog: Center of Gravity oscillator
 * @returns series float
 */
export function cog(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, length + 500);
    if (state.buffer.length < length) return NaN;
    // Ehlers CoG: the most recent bar gets weight 1. TradingView adds the numerator newest first
    // and takes the denominator as math.sum (compensated): bit-identical to its ta.cog (probes
    // fx1-2026-12/p4-algos, mvB and snap, v1-v6). Called on some bars only, the numerator reads the
    // source by BARS (pushCall) and math.sum the last calls (probes r3h2-2026-12 c2 xA/xB/xD).
    let num = 0;
    const start = state.buffer.length - length;
    const [w, o] = barsWindowAt(ctx, state, length);
    for (let i = 0; i < length; i++) num += w[o + length - 1 - i] * (i + 1);
    const den = compensatedSum(state.buffer, start, (v) => v);
    return den === 0 ? 0 : -num / den;
}

/**
 * tsi: True Strength Index
 * @returns series float
 */
export function tsi(ctx: Context, sourceInput: any, longLenInput: any, shortLenInput: any): number {
    const source = val(sourceInput);
    const longLen = val(longLenInput);
    const shortLen = val(shortLenInput);
    const state = ctx.getPersistentState<{ prevSrc: number | undefined }>(() => ({ prevSrc: undefined }));

    // Each ema() in the double-smoothing keeps its own state keyed by the call
    // stack. The inner and outer EMAs must therefore run under *distinct* frames;
    // nesting them in one frame makes inner/outer share a single EmaState.
    // TradingView's signature is tsi(source, short_length, long_length) and its reference smooths with the LONG
    // length first: ema(ema(pc, long_length), short_length). The parameters here are named the other way round, so
    // the third argument is the inner length. The two orders agree once warmed up (ema is linear) but seed
    // differently: tsi(close, 3, 5) first called on the last bars is 0.29413 on TradingView, 0.366282 the other
    // way (probe r3h2-2026-12 c2 xB).
    const dblSmooth = (frameInner: string, frameOuter: string, x: number): number => {
        (ctx as any).callStack.push(frameInner);
        const inner = ema(ctx, x, shortLen);
        (ctx as any).callStack.pop();
        (ctx as any).callStack.push(frameOuter);
        const outer = ema(ctx, inner, longLen);
        (ctx as any).callStack.pop();
        return outer;
    };

    // Same rule as ema — do not latch a NaN as the comparison point.
    if (isNaN(source)) return NaN;

    if (state.prevSrc === undefined || isNaN(state.prevSrc)) {
        // Returns na, and primes nothing.
        //
        // This returned a literal 0 and fed a synthetic 0 into all four internal
        // emas. The 0 made tsi finite from bar 0 where TradingView reports na
        // until bar 37, and the priming shifted every internal ema one sample
        // early — the same mistake rsi made.
        state.prevSrc = source;
        return NaN;
    }

    const pc = source - state.prevSrc;
    state.prevSrc = source;

    const pcSmooth = dblSmooth("tsi_pc_inner", "tsi_pc_outer", pc);
    const apcSmooth = dblSmooth("tsi_apc_inner", "tsi_apc_outer", Math.abs(pc));

    // NO 100x. TradingView's `ta.tsi` returns a RATIO in [-1, 1], not a
    // percentage — verified against a 5,998-bar export, where our value was
    // out by exactly 100 on every bar (relative error 9.90e-1).
    return apcSmooth === 0 ? 0 : pcSmooth / apcSmooth;
}

/**
 * Pine gives both pivot functions two overloads:
 *
 *   ta.pivothigh(source, leftbars, rightbars)
 *   ta.pivothigh(leftbars, rightbars)            // source defaults to `high`
 *
 * The registry cannot express an overload, so the shorter form arrives here as
 * (5, 5, undefined) and every downstream length is NaN — the function returned
 * `na` on every bar rather than failing, which is the worst way to be wrong.
 * Normalise the arguments first; `defaultSource` is `high` for pivothigh and
 * `low` for pivotlow, per the reference.
 */
// An na length counts as 0 (TradingView, vprobe-open-2026-12 c5_piv_v1..v6: `pivothigh(na, na)` is `high`).
const pivotLen = (x: any): number => { const n = Math.floor(val(x)); return Number.isNaN(n) ? 0 : n; };
// Named arguments land in the 3-argument slots: `pivothigh(leftbars=3, rightbars=3)` arrives as
// (undefined, 3, 3) and `pivothigh(3, rightbars=2)` as (3, undefined, 2). Both are the 2-argument form
// on TradingView (probe r4e6-2026-12 q1_pivnamed_v3..v6: equal to `pivothigh(3, 3)` / left 3, right 2).
const missing = (x: any): boolean => x === undefined || x === null;
const pivotArgs = (
    a: any, b: any, c: any, defaultSource: number,
): [number, number, number] =>
    missing(c)
        ? [defaultSource, pivotLen(a), pivotLen(b)]
        : missing(a)
            ? [defaultSource, pivotLen(b), pivotLen(c)]
            : missing(b)
                ? [defaultSource, pivotLen(a), pivotLen(c)]
                : [val(a), pivotLen(b), pivotLen(c)];

/**
 * The pivot over the last leftbars+rightbars+1 CALLS: their extreme, ties going to the latest, is a pivot when it
 * was made exactly `rightbars` BARS ago (from bar leftbars+rightbars on). Called on every bar this is the usual
 * rule: higher than the bars on its left (equal allowed), than those on its right (equal not), the later of two
 * equal highs being the pivot (conformance/v5/parity/harness_trendlines.BTCUSDT.5.csv, bars 97/98 and 278/279).
 * Called on some bars only, the left side can be short of calls and a bar it was not called on is never a pivot
 * (TradingView probes r3h2-2026-12 c1 pB/pD and c3 pE/pF: 0 of 519 differ).
 */
function pivotOf(ctx: Context, source: number, leftbars: number, rightbars: number, high: boolean): number {
    const totalLen = leftbars + rightbars + 1;
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    pushCall(ctx, state, source, totalLen + 500);
    if (ctx.currentBarIndex < leftbars + rightbars) return NaN;
    const buf = state.buffer, bars = state.bars!;
    // The window is the last leftbars+rightbars+1 values that are not na: an na neither counts nor blocks, so
    // the window reaches further back past it (TradingView probes r4e6-2026-12 q11_pivna and q13_pivna2, v3-v6:
    // with left 2, right 4, a candidate whose two left bars are na is no pivot when the bar before them is
    // higher, and two na bars on the right bring a lower value from further left into a pivotlow's window).
    let best = -1;
    for (let j = buf.length - 1, n = 0; j >= 0 && n < totalLen; j--) {
        const v = buf[j];
        if (Number.isNaN(v)) continue;
        n++;
        if (best < 0 || (high ? v > buf[best] : v < buf[best])) best = j;
    }
    return best >= 0 && bars[best] === ctx.currentBarIndex - rightbars ? buf[best] : NaN;
}

/**
 * pivothigh: Pivot High. Returns the value of the pivot high point, NaN otherwise.
 * Looks for a high that is higher than `leftbars` bars to the left and `rightbars` bars to the right.
 * @returns series float
 */
export function pivothigh(ctx: Context, sourceInput: any, leftbarsInput: any, rightbarsInput: any): number {
    const [source, leftbars, rightbars] =
        pivotArgs(sourceInput, leftbarsInput, rightbarsInput, ctx.high);
    return pivotOf(ctx, source, leftbars, rightbars, true);
}

/**
 * pivotlow: Pivot Low. Returns the value of the pivot low point, NaN otherwise.
 * @returns series float
 */
export function pivotlow(ctx: Context, sourceInput: any, leftbarsInput: any, rightbarsInput: any): number {
    const [source, leftbars, rightbars] =
        pivotArgs(sourceInput, leftbarsInput, rightbarsInput, ctx.low);
    return pivotOf(ctx, source, leftbars, rightbars, false);
}

/**
 * `tr` / `ta.tr` — True Range, as a VARIABLE.
 *
 * A getter, because a script reads it by name:
 *
 *     trBalance := trBalance + sign(tr - tr[_i])
 *
 * is TradingView's own `v4-debugging-11`, and `tr` there is a series, not a
 * function. Registered without `@getter` it emitted the FUNCTION OBJECT, so
 * `tr - tr[5]` was arithmetic on a function and every bar of the plot was na —
 * with no diagnostic, because a built-in that exists is not an undeclared read.
 *
 * The one-argument call form `ta.tr(handle_na)` is a separate question. Nothing
 * in the manual or the release notes states what `handle_na` does, and no
 * script in the corpus passes it, so no parameter is offered rather than one
 * that guesses.
 *
 * @getter
 * @returns {series float} The bar's true range.
 */
export function tr(ctx: Context, handle_na?: any): number {
    // The `tr` variable is `ta.tr(false)`: na on the first bar, which has no previous close; only
    // `ta.tr(true)` falls back to high - low there. TradingView: rma(tr, n)-based ADX strategies at v2
    // (n330), v3 (n311), v4 (n279) and v5 (n144) trade on the bar after ours otherwise, from Jan 1.
    if (ctx.currentBarIndex < 1 && !(handle_na !== undefined && val(handle_na))) return NaN;
    const state = ctx.getPersistentState<{ prevClose: number }>(() => ({ prevClose: NaN }));
    const prevC = isNaN(state.prevClose) ? ctx.close : state.prevClose;
    state.prevClose = ctx.close;
    if (ctx.profile.version >= 2) return rangeFromPreviousBar(ctx);   // as atr
    return Math.max(
        ctx.high - ctx.low,
        Math.abs(ctx.high - prevC),
        Math.abs(ctx.low - prevC)
    );
}

// --- The volume family: accdist, iii, nvi, obv, pvi, pvt, wad, wvad ---
//
// Variables, not functions, and TradingView evaluates them on every bar
// whether or not the script reads them. A getter here runs only when read, so
// the cumulative ones are rebuilt from the chart's own open/high/low/close/
// volume history rather than from a per-call-site state: a read inside an `if`
// still sees every bar. `state` is the value after the LAST COMPLETED bar and
// is caught up lazily, so a re-tick of the forming bar does not double count.
//
// Seeds and na handling are TradingView's, from Pine Logs and plots on
// BINANCE:BTCUSDT 1D (dev-docs/tv-parity/_probes/volume-builtins, v4/v5/v6):
//   - obv and pvt are na on bar 0 (change(close) is na) and start from 0 on
//     bar 1; accdist is defined on bar 0; wad is 0 on bar 0.
//   - nvi and pvi start at 1 and do not move on bar 0.
// A cumulative sum skips an na term and stays na until its first non-na term.

interface VolumeFamily {
    /** Last bar folded into the running totals; -1 before any. */
    upTo: number;
    accdist: number; obv: number; pvt: number; wad: number; nvi: number; pvi: number;
    /** The forming bar's folded result, reused by the other getters on the same tick. */
    forming?: { now: number; bar: FamilyBar; result: { state: VolumeFamily; bar: FamilyBar } };
}

interface FamilyBar {
    open: number; high: number; low: number; close: number; volume: number;
    prevClose: number; prevVolume: number;
}

const VOLUME_FAMILY = new WeakMap<Context, VolumeFamily>();

/** `ta.cum`'s step: na terms are skipped, and the total is na until the first real one. */
function cumStep(total: number, term: number): number {
    if (isNaN(term)) return total;
    return (isNaN(total) ? 0 : total) + term;
}

function familyStep(s: VolumeFamily, b: FamilyBar, first: boolean): void {
    const { high, low, close, volume } = b;
    // A bar that closes on both its high and its low, or has no range, adds 0.
    s.accdist = cumStep(s.accdist,
        (close === high && close === low) || high === low
            ? 0 : ((2 * close - low - high) / (high - low)) * volume);
    const change = close - b.prevClose;
    s.obv = cumStep(s.obv, Math.sign(change) * volume);
    s.pvt = cumStep(s.pvt, change / b.prevClose * volume);
    const trueHigh = Math.max(high, b.prevClose);
    const trueLow = Math.min(low, b.prevClose);
    const gain = change > 0 ? close - trueLow : change < 0 ? close - trueHigh : 0;
    s.wad = (isNaN(s.wad) ? 0 : s.wad) + (isNaN(gain) ? 0 : gain);
    // TradingView: `na(close) or na(close[1]) or close[1] == 0 ? prev : volume < nz(volume[1]) ? ...`.
    // An na volume compares false, so it never moves the index; an unusable close keeps the previous value.
    if (!first && !isNaN(close) && !isNaN(b.prevClose) && b.prevClose !== 0) {
        const pv = isNaN(b.prevVolume) ? 0 : b.prevVolume;
        const r = change / b.prevClose;
        if (volume < pv) s.nvi = s.nvi + r * s.nvi;
        if (volume > pv) s.pvi = s.pvi + r * s.pvi;
    }
}

function volumeFamily(ctx: Context): { state: VolumeFamily; bar: FamilyBar } {
    const now = ctx.currentBarIndex;
    let state = VOLUME_FAMILY.get(ctx);
    if (!state || state.upTo >= now) {
        state = { upTo: -1, accdist: NaN, obv: NaN, pvt: NaN, wad: NaN, nvi: 1, pvi: 1 };
        VOLUME_FAMILY.set(ctx, state);
    }
    const o = ctx.vars.get(PREFIX + "open"), h = ctx.vars.get(PREFIX + "high"), l = ctx.vars.get(PREFIX + "low"),
        c = ctx.vars.get(PREFIX + "close"), v = ctx.vars.get(PREFIX + "volume");
    const barAt = (at: number): FamilyBar => {
        const back = now - at;
        return {
            open: val(o.get(back)), high: val(h.get(back)), low: val(l.get(back)),
            close: val(c.get(back)), volume: val(v.get(back)),
            prevClose: at > 0 ? val(c.get(back + 1)) : NaN,
            prevVolume: at > 0 ? val(v.get(back + 1)) : NaN,
        };
    };
    for (let at = state.upTo + 1; at < now; at++) {
        familyStep(state, barAt(at), at === 0);
        state.upTo = at;
    }
    const bar = barAt(now);
    // The eight getters read the same forming bar, and a re-tick can change its OHLCV, so
    // the folded copy is reused only while the bar index and all five values are unchanged
    // (NaN compares equal to NaN here). It lives on `state`, which is rebuilt on a rerun.
    const hit = state.forming;
    if (hit && hit.now === now && sameBar(hit.bar, bar)) return hit.result;
    // The forming bar is folded into a copy, never into the committed totals.
    const current = { ...state, forming: undefined };
    familyStep(current, bar, now === 0);
    const result = { state: current, bar };
    state.forming = { now, bar, result };
    return result;
}

const sameValue = (a: number, b: number): boolean => a === b || (a !== a && b !== b);
function sameBar(a: FamilyBar, b: FamilyBar): boolean {
    return sameValue(a.open, b.open) && sameValue(a.high, b.high) && sameValue(a.low, b.low)
        && sameValue(a.close, b.close) && sameValue(a.volume, b.volume);
}

/**
 * `accdist` / `ta.accdist` — Accumulation/Distribution.
 * @getter
 * @returns {series float} cum(close == high and close == low or high == low ? 0 : ((2 * close - low - high) / (high - low)) * volume)
 */
export function accdist(ctx: Context): number { return volumeFamily(ctx).state.accdist; }

/**
 * `iii` / `ta.iii` — Intraday Intensity Index. Not cumulative, and na on a bar with no range.
 * @getter
 * @returns {series float} (2 * close - high - low) / (high - low) * volume
 */
export function iii(ctx: Context): number {
    const { bar } = volumeFamily(ctx);
    return (2 * bar.close - bar.high - bar.low) / (bar.high - bar.low) * bar.volume;
}

/**
 * `nvi` / `ta.nvi` — Negative Volume Index. Starts at 1.
 * @getter
 * @returns {series float} The index, moved by the close's percentage change on bars whose volume fell.
 */
export function nvi(ctx: Context): number { return volumeFamily(ctx).state.nvi; }

/**
 * `obv` / `ta.obv` — On Balance Volume.
 * @getter
 * @returns {series float} cum(sign(change(close)) * volume)
 */
export function obv(ctx: Context): number { return volumeFamily(ctx).state.obv; }

/**
 * `pvi` / `ta.pvi` — Positive Volume Index. Starts at 1.
 * @getter
 * @returns {series float} The index, moved by the close's percentage change on bars whose volume rose.
 */
export function pvi(ctx: Context): number { return volumeFamily(ctx).state.pvi; }

/**
 * `pvt` / `ta.pvt` — Price-Volume Trend.
 * @getter
 * @returns {series float} cum(change(close) / close[1] * volume)
 */
export function pvt(ctx: Context): number { return volumeFamily(ctx).state.pvt; }

/**
 * `wad` / `ta.wad` — Williams Accumulation/Distribution.
 * @getter
 * @returns {series float} cum of close - min(low, close[1]) on up bars, close - max(high, close[1]) on down bars
 */
export function wad(ctx: Context): number { return volumeFamily(ctx).state.wad; }

/**
 * `wvad` / `ta.wvad` — Williams Variable Accumulation/Distribution. Not cumulative.
 * @getter
 * @returns {series float} (close - open) / (high - low) * volume
 */
export function wvad(ctx: Context): number {
    const { bar } = volumeFamily(ctx);
    return (bar.close - bar.open) / (bar.high - bar.low) * bar.volume;
}

/**
 * sum: Rolling sum of source over length bars. (Equivalent to sma * length.)
 * @returns series float
 */
export function sum(ctx: Context, sourceInput: any, lengthInput: any): number {
    checkLength("sum", lengthInput, 5000);
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const state = ctx.getPersistentState<SumState>(() => ({
        buffer: [], sum: 0, prevLength: 0, counter: 0, nanCount: 0
    }));
    // An na source is left out of the window (every version): TradingView averages the last `length` NON-na values and,
    // on an na bar, returns the value of the window as it stands (probes plots-2026-12/nawin-v1..v6).
    if (Number.isNaN(source)) return (state as any).last ?? NaN;
    state.buffer.push(source);
    // As in `sma`: an `na` makes the sum na only while it is inside the window. A running sum
    // stayed NaN until the next periodic re-sum, ~200 bars (`math.sum(volume * math.sign(ta.change(close)), 20)`
    // was na until bar ~190 instead of bar 20; TradingView's first trade off it came days earlier).
    if (length !== state.prevLength) {
        state.nanCount = 0;
        const start = Math.max(0, state.buffer.length - length);
        for (let i = start; i < state.buffer.length; i++) if (Number.isNaN(state.buffer[i])) state.nanCount++;
        state.prevLength = length;
    } else {
        if (Number.isNaN(source)) state.nanCount++;
        if (state.buffer.length > length && Number.isNaN(state.buffer[state.buffer.length - 1 - length])) state.nanCount--;
    }
    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }
    if (state.buffer.length < length) return NaN;
    if (state.nanCount > 0) return NaN;
    // Summed afresh, oldest first, with compensation: the way ta.sma's window is summed (bit-exact there).
    return (state as any).last = compensatedSum(state.buffer, state.buffer.length - length, (x) => x);
}

/**
 * fixnan: Replaces NaN with the last non-NaN value (per call site).
 * @returns series float
 */
export function fixnan(ctx: Context, xInput: any): number {
    const x: any = xInput !== null && xInput !== undefined && typeof xInput.valueOf === 'function' ? xInput.valueOf() : xInput;
    const state = ctx.getPersistentState<{ last: any }>(() => ({ last: NaN }));
    // Colour (string) and bool overloads too: only a missing value or a NaN number is na here.
    if (x !== null && x !== undefined && !(typeof x === 'number' && isNaN(x))) {
        state.last = x;
        return x;
    }
    return state.last;
}
/**
 * percentile_nearest_rank: the value at `percentage` percentile of the last
 * `length` values, using the nearest-rank method (no interpolation).
 *
 * Nearest rank is `ceil(P/100 * N)` over the ASCENDING sample, so the result is
 * always one of the observed values — which is what distinguishes it from
 * percentile_linear_interpolation.
 *
 * @returns series float
 */
export function percentile_nearest_rank(
    ctx: Context, sourceInput: any, lengthInput: any, percentageInput: any,
): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const percentage = val(percentageInput);

    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    state.buffer.push(source);
    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }
    if (state.buffer.length < length || length <= 0) return NaN;

    const window = state.buffer.slice(-length).filter(Number.isFinite).sort((a, b) => a - b);
    if (window.length === 0) return NaN;

    const rank = Math.ceil((percentage / 100) * window.length);
    const idx = Math.min(Math.max(rank, 1), window.length) - 1;
    return window[idx];
}

/**
 * percentile_linear_interpolation: the value at `percentage` percentile of the
 * last `length` values, interpolating between the two straddling samples
 * (rank p/100 * n - 0.5, 0-based over the sorted window, clamped to it).
 *
 * @returns series float
 */
export function percentile_linear_interpolation(
    ctx: Context, sourceInput: any, lengthInput: any, percentageInput: any,
): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));
    const percentage = val(percentageInput);

    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    state.buffer.push(source);
    if (state.buffer.length > MAX_BUFFER_SIZE) {
        const keep = length + 500;
        if (state.buffer.length > keep) state.buffer.splice(0, state.buffer.length - keep);
    }
    if (state.buffer.length < length || length <= 0) return NaN;

    const window = state.buffer.slice(-length).filter(Number.isFinite).sort((a, b) => a - b);
    if (window.length === 0) return NaN;

    // TradingView ranks sample k (0-based) at (k + 0.5) / n, so the percentile
    // sits at p/100 * n - 0.5, clamped to the window (popular-author capture
    // batch 2026-11-21). It interpolates as lo * (1 - f) + hi * f: bit-identical on
    // (close, 30, 90), (close, 7, 33) and (close, 50, 12.5), where lo + (hi - lo) * f
    // was an ulp off on a quarter of the bars (probe fx1-2026-12/p1d, v4-v6). Not the
    // array function's float order (stdlib/arrays.ts).
    const pos = Math.min(Math.max((percentage / 100) * window.length - 0.5, 0), window.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return window[lo];
    const f = pos - lo;
    return window[lo] * (1 - f) + window[hi] * f;
}

// ═══════════════════════════════════════════════════════════════════════════
// The March 2020 batch — v4 and later only
// ═══════════════════════════════════════════════════════════════════════════
//
// TradingView added these in March 2020, which makes them v4+ (see
// stdlib/renames.ts, V4_ONLY_NAMES). At v5 they are spelled `ta.*`, aliased in
// stdlib/renames5.ts like the rest of the library.
//
// Every one is COMPOSED from the smoothers above rather than reimplemented, so
// there is one `ema`, one `rma` and one `stdev` in this engine and their
// warm-up behaviour — the part that is hardest to get right and the part the
// golden data actually pins down — cannot drift between them.
//
// ── The callStack frames are load-bearing ─────────────────────────────────
//
// `getPersistentState` keys on the call stack, so two `ema` calls inside one
// function share a state object unless they are pushed under different frames.
// `macd` above does this and says why; everything here follows it.

/** Runs `fn` under its own state frame, so composed smoothers stay separate. */
function sub<T>(ctx: Context, tag: string, fn: () => T): T {
    (ctx as any).callStack.push(tag);
    try { return fn(); }
    finally { (ctx as any).callStack.pop(); }
}

/**
 * bbw: Bollinger Bands Width — the bands' span as a fraction of the basis.
 *
 *   (basis + mult*stdev - (basis - mult*stdev)) / basis  =  2*mult*stdev / sma
 *
 * @returns series float
 */
export function bbw(ctx: Context, sourceInput: any, lengthInput: any, multInput: any): number {
    const source = val(sourceInput);
    const length = val(lengthInput);
    const basis = sub(ctx, "bbw_basis", () => sma(ctx, source, length));
    const dev = sub(ctx, "bbw_dev", () => stdev(ctx, source, length));
    // In percent, as ((basis + d) - (basis - d)) / basis * 100: TradingView's ta.bbw(close, 20, 2)
    // is 2.2495... where the ratio is 0.022495..., bit-identical in this order (probe fx1-2026-12/mvB,
    // v4, v5 and v6 alike).
    const d = val(multInput) * dev;
    return ((basis + d) - (basis - d)) / basis * 100;
}

/**
 * kc: Keltner Channels — [basis, upper, lower].
 *
 * The basis is an EMA of the source; the band width is an EMA of the bar's
 * range. `useTrueRange` chooses which range: the true range (the default, and
 * what makes the channel gap-aware) or the plain high-low span.
 *
 * @returns [float, float, float]
 */
export function kc(
    ctx: Context,
    sourceInput: any,
    lengthInput: any,
    multInput: any,
    useTrueRangeInput: any = true,
): [number, number, number] {
    const source = val(sourceInput);
    const length = val(lengthInput);
    const mult = val(multInput);

    const basis = sub(ctx, "kc_basis", () => ema(ctx, source, length));
    // `tr` keeps its own previous close, so it must run every bar regardless of
    // which branch is taken — reading it conditionally would leave its history
    // with holes on the bars the other branch was chosen.
    const trueRange = sub(ctx, "kc_tr", () => tr(ctx, true));
    const span = useTrueRangeInput === false ? ctx.high - ctx.low : trueRange;
    const width = sub(ctx, "kc_span", () => ema(ctx, span, length));

    return [basis, basis + width * mult, basis - width * mult];
}

/**
 * kcw: Keltner Channels Width — the channel span over its basis.
 * @returns series float
 */
export function kcw(
    ctx: Context,
    sourceInput: any,
    lengthInput: any,
    multInput: any,
    useTrueRangeInput: any = true,
): number {
    const [basis, upper, lower] = kc(ctx, sourceInput, lengthInput, multInput, useTrueRangeInput);
    return (upper - lower) / basis;
}

/**
 * hma: Hull Moving Average.
 *
 *   wma(2 * wma(src, len/2) - wma(src, len), floor(sqrt(len)))
 *
 * The published definition says round(sqrt(len)); TradingView's own hma floors it
 * (v4, v5 and v6, lengths 8 and 21: floor exact, round off by 1e-2).
 *
 * The doubled short WMA minus the long one is what removes the lag; the final
 * smoothing over sqrt(len) is what removes the noise that leaves behind.
 *
 * @returns series float
 */
export function hma(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = Math.floor(val(lengthInput));

    const half = sub(ctx, "hma_half", () => wma(ctx, source, Math.floor(length / 2)));
    const full = sub(ctx, "hma_full", () => wma(ctx, source, length));
    return sub(ctx, "hma_smooth", () =>
        wma(ctx, 2 * half - full, Math.floor(Math.sqrt(length))));
}

/**
 * cmo: Chande Momentum Oscillator.
 *
 *   100 * (sum(gains) - sum(losses)) / (sum(gains) + sum(losses))
 *
 * Unlike RSI, the sums are plain rolling sums rather than Wilder-smoothed, so
 * the result reacts faster and swings the full -100..100.
 *
 * @returns series float
 */
export function cmo(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = val(lengthInput);

    const state = ctx.getPersistentState<{ prev: number }>(() => ({ prev: NaN }));
    const previous = state.prev;
    state.prev = source;

    const delta = isNaN(previous) ? NaN : source - previous;
    // TradingView's `sum(mom >= 0 ? mom : 0)` and `sum(mom >= 0 ? 0 : -mom)`: an na change is 0 on the gain side
    // and na on the loss side, which math.sum leaves out, so the first value comes on call length+1
    // (probes r3h2-2026-12 c1 pB, c3 pE/pF).
    const gain = isNaN(delta) ? 0 : Math.max(delta, 0);
    const loss = isNaN(delta) ? NaN : -Math.min(delta, 0);

    const gains = sub(ctx, "cmo_up", () => sum(ctx, gain, length));
    const losses = sub(ctx, "cmo_down", () => sum(ctx, loss, length));
    const total = gains + losses;
    return total === 0 ? 0 : (100 * (gains - losses)) / total;
}

/**
 * dmi: Directional Movement Index — [+DI, -DI, ADX].
 *
 * Transcribed from the reference implementation in TradingView's v5 manual
 * rather than from a textbook: the +DM/-DM tie-breaks ("strictly greater than
 * the other AND positive") and the zero-sum guard in ADX are exactly where
 * published variants disagree with each other.
 *
 * @returns [float, float, float]
 */
export function dmi(ctx: Context, diLengthInput: any, adxSmoothingInput: any): [number, number, number] {
    const diLength = val(diLengthInput);
    const adxSmoothing = val(adxSmoothingInput);

    const state = ctx.getPersistentState<{ prevHigh: number; prevLow: number }>(
        () => ({ prevHigh: NaN, prevLow: NaN }),
    );
    const up = ctx.high - state.prevHigh;
    const down = state.prevLow - ctx.low;
    state.prevHigh = ctx.high;
    state.prevLow = ctx.low;

    // The reference's `na(up) ? na : ...`: with no previous high (the first call) the directional movement is na,
    // which rma leaves out, so its smoothing starts one call after the true range's (TradingView probe
    // r3h2-2026-12 c2 xB: adx first called on the last bars; 0 there put adx one call early and off by 0.1-1).
    const plusDM = isNaN(up) ? NaN : (up > down && up > 0 ? up : 0);
    const minusDM = isNaN(down) ? NaN : (down > up && down > 0 ? down : 0);

    // The reference's `ta.rma(ta.tr, len)`: `ta.tr` is na on bar 0 (no previous close), and rma leaves it out
    // (TradingView probe r3h2-2026-12 c7 yE: +DI with dmi called from bar 0 on every 3rd bar; `ta.tr(true)`'s
    // high - low there was ~1% off for 30 calls. adx, a ratio of +DI and -DI, hid it).
    const trueRange = sub(ctx, "dmi_tr", () => tr(ctx));
    const trur = sub(ctx, "dmi_trur", () => rma(ctx, trueRange, diLength));

    const rp = sub(ctx, "dmi_plus", () => rma(ctx, plusDM, diLength));
    const rm = sub(ctx, "dmi_minus", () => rma(ctx, minusDM, diLength));
    // fixnan, as the reference: an na smoothing keeps the last +DI/-DI.
    const fx = state as { lastPlus?: number; lastMinus?: number };
    let plus = trur === 0 ? 0 : (100 * rp) / trur;
    let minus = trur === 0 ? 0 : (100 * rm) / trur;
    if (Number.isNaN(plus)) plus = fx.lastPlus ?? NaN; else fx.lastPlus = plus;
    if (Number.isNaN(minus)) minus = fx.lastMinus ?? NaN; else fx.lastMinus = minus;

    const total = plus + minus;
    const dx = Math.abs(plus - minus) / (total === 0 ? 1 : total);
    const adx = 100 * sub(ctx, "dmi_adx", () => rma(ctx, dx, adxSmoothing));

    return [plus, minus, adx];
}

/**
 * supertrend: [supertrend, direction].
 *
 * `direction` is -1 while the trend is up (the line sits below price) and 1
 * while it is down. That sign convention is TradingView's and reads backwards
 * to most people, so it is worth stating: a script testing `direction < 0` is
 * testing for an UPTREND.
 *
 * The bands RATCHET — each one may only tighten toward price until price
 * crosses it — which is the whole behaviour of the indicator and the reason it
 * cannot be composed from the smoothers alone.
 *
 * @returns [float, float]
 */
export function supertrend(ctx: Context, factorInput: any, atrPeriodInput: any): [number, number] {
    const factor = val(factorInput);
    const source = (ctx.high + ctx.low) / 2;
    const atrValue = sub(ctx, "st_atr", () => atr(ctx, val(atrPeriodInput)));

    const state = ctx.getPersistentState<{
        upper: number; lower: number; trend: number; prevClose: number; started: boolean;
    }>(() => ({ upper: NaN, lower: NaN, trend: 1, prevClose: NaN, started: false }));

    let upper = source + factor * atrValue;
    let lower = source - factor * atrValue;

    if (state.started) {
        // The reference implementation reads the previous bands through `nz`,
        // and that is not decoration: on the first comparable bar the previous
        // band is `na`, every comparison against it is false, and the ratchet
        // would latch onto `na` and hold it for the rest of the chart. Zero is
        // what `nz` supplies, and it lets the first real band through.
        const prevUpper = Number.isFinite(state.upper) ? state.upper : 0;
        const prevLower = Number.isFinite(state.lower) ? state.lower : 0;
        // `close[1]` is the chart's previous close, whether or not this ran on that bar (probe r3h2-2026-12 c2 xD).
        const cs = ctx.vars.get(PREFIX + "close");
        const realPrev = cs && typeof cs.get === "function" ? val(cs.get(1)) : state.prevClose;
        const prevClose = Number.isFinite(realPrev) ? realPrev : 0;

        lower = lower > prevLower || prevClose < prevLower ? lower : prevLower;
        upper = upper < prevUpper || prevClose > prevUpper ? upper : prevUpper;

        // The previous bar's line tells us which band was live, and therefore
        // which one a cross has to breach.
        const wasUpper = state.trend === 1;
        state.trend = wasUpper
            ? (ctx.close > upper ? -1 : 1)
            : (ctx.close < lower ? 1 : -1);
    } else {
        // The first bar latches the bands through `nz` too: `nz(upperBand[1])` is 0 and `close[1] > 0` is false,
        // so TradingView returns 0, not na, on bar 0 (probe _probes/trades-2026-12/naqty-v6: s=0 d=1, then NaN).
        lower = lower > 0 ? lower : 0;
        upper = upper < 0 ? upper : 0;
        state.trend = 1;
        state.started = true;
    }

    state.upper = upper;
    state.lower = lower;
    state.prevClose = ctx.close;

    return [state.trend === -1 ? lower : upper, state.trend];
}

/**
 * range: the span of `source` over `length` bars — highest minus lowest.
 * @returns series float
 */
export function range(ctx: Context, sourceInput: any, lengthInput: any): number {
    const source = val(sourceInput);
    const length = val(lengthInput);
    const hi = sub(ctx, "range_hi", () => highest(ctx, source, length));
    const lo = sub(ctx, "range_lo", () => lowest(ctx, source, length));
    // Unlike highest and lowest, it has a value only once it has been CALLED `length` times: called from some bar
    // on, or on the last bar only, the first length-1 calls are na (TradingView probes r3h b18/b20, r3h2-2026-12
    // c1 pB/pC, c3 pE/pF).
    const st = ctx.getPersistentState<{ calls: number }>(() => ({ calls: 0 }));
    if (++st.calls < Math.floor(length)) return NaN;
    return hi - lo;
}

/** The last `length` samples of `source`, oldest first. Shared by median/mode. */
function window(ctx: Context, source: number, length: number): number[] {
    const state = ctx.getPersistentState<BufferState>(() => ({ buffer: [] }));
    state.buffer.push(source);
    if (state.buffer.length > MAX_BUFFER_SIZE) state.buffer.shift();
    return state.buffer.slice(-length);
}

/**
 * median: the middle value of the last `length` samples.
 *
 * `na` until the window is full, matching every other windowed function here —
 * a median over three of the twenty bars requested is not a median over twenty.
 *
 * @returns series float
 */
export function median(ctx: Context, sourceInput: any, lengthInput: any): number {
    const length = Math.floor(val(lengthInput));
    const w = window(ctx, val(sourceInput), length);
    if (w.length < length) return NaN;

    const sorted = [...w].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * mode: the most frequent value of the last `length` samples.
 *
 * Ties go to the SMALLEST value, which is what TradingView documents. Without
 * that rule the answer would depend on iteration order, and two runs of the
 * same script could differ.
 *
 * @returns series float
 */
export function mode(ctx: Context, sourceInput: any, lengthInput: any): number {
    const length = Math.floor(val(lengthInput));
    const w = window(ctx, val(sourceInput), length);
    if (w.length < length) return NaN;

    const counts = new Map<number, number>();
    for (const v of w) counts.set(v, (counts.get(v) ?? 0) + 1);

    let best = NaN;
    let bestCount = -1;
    for (const [value, count] of counts) {
        if (count > bestCount || (count === bestCount && value < best)) {
            best = value;
            bestCount = count;
        }
    }
    return best;
}
