/**
 * test/naive_ta.ts
 * A "Gold Standard" Naive implementation of Pine Script TA.
 */

export class NaiveTA {
    private history: number[] = [];
    private volume: number[] = [];
    private highs: number[] = [];
    private lows: number[] = [];
    /** Bar timestamps, for the one indicator that needs session boundaries. */
    private times: number[] = [];

    // State Map for recursive functions (EMA, RMA)
    private state: Map<string, number> = new Map();

    /**
     * Samples collected while a recursive smoother is still warming up.
     *
     * Kept apart from `state` because "no value yet" and "the value is a
     * number" are different states, and a single map cannot hold both without
     * the caller guessing which it got.
     */
    private seeds: Map<string, number[]> = new Map();

    add(price: number, vol: number, high: number = price, low: number = price,
        time: number = NaN) {
        this.history.push(price);
        this.volume.push(vol);
        this.highs.push(high);
        this.lows.push(low);
        this.times.push(time);
    }

    private getSlice(length: number, offset: number = 0): number[] {
        if (this.history.length < length + offset) return [];
        const end = this.history.length - offset;
        return this.history.slice(end - length, end);
    }

    // --- RECURSIVE FIXES ---

    /**
     * ── The warm-up rule, and why this file gets it wrong so easily ─────────
     *
     * A Pine recursive smoother does NOT start from its first sample. It
     * returns `na` until `length` samples have arrived, and its first value is
     * their arithmetic mean; only from there does the recurrence run.
     *
     * The previous version of this oracle seeded from the first sample and
     * returned it immediately — its own comment said "No SMA warmup. Matches
     * Production Engine's greedy initialization." The engine was later
     * corrected to TradingView's rule and this file was not, so every
     * differential built on `rma` (atr, rsi, macd, trix, tsi) failed from that
     * point on, and the failures looked like engine bugs.
     *
     * The difference is a pure SEED difference: it decays by (1 - alpha) every
     * bar and never quite reaches zero. At length 14 it is still ~1e-4 at bar
     * 100 — a hundred times the 1e-6 tolerance — which is why the tests'
     * WARMUP window did not hide it.
     *
     * Derived from TradingView's documented behaviour rather than from the
     * engine's source: an oracle that copies the implementation it checks
     * cannot catch it being wrong. The same trap has sprung once already,
     * on `NaiveTA.wma()`.
     */
    private smooth(key: string, source: number, length: number, alpha: number): number {
        // A leading `na` DELAYS the average rather than killing it: it is not a
        // sample, so it is not counted, and the smoother simply starts later.
        if (Number.isNaN(source)) return NaN;

        const prev = this.state.get(key);
        if (prev === undefined) {
            const collected = this.seeds.get(key) ?? [];
            collected.push(source);
            this.seeds.set(key, collected);
            if (collected.length < length) return NaN;

            const mean = collected.reduce((a, b) => a + b, 0) / length;
            this.state.set(key, mean);
            this.seeds.delete(key);
            return mean;
        }

        const next = source * alpha + prev * (1 - alpha);
        this.state.set(key, next);
        return next;
    }

    /** Wilder's smoothing — alpha = 1 / length. Feeds atr, rsi and adx. */
    rma(id: string, source: number, length: number): number {
        return this.smooth(`rma_${id}`, source, length, 1 / length);
    }

    /**
     * ATR must use the recursive RMA above with a UNIQUE ID
     */
    atr(length: number): number {
        const idx = this.history.length - 1;
        if (idx < 0) return NaN;
    
        const h = this.highs[idx];
        const l = this.lows[idx];
        const prevC = idx > 0 ? this.history[idx - 1] : NaN;
        
        const tr = (idx === 0 || isNaN(prevC)) 
            ? h - l 
            : Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
        
        // Call rma exactly once per bar to update the state map
        return this.rma('atr_exclusive_key', tr, length);
    }

    /**
     * Weighted moving average over `this.history`, matching the signature
     * convention of every other method on this class.
     *
     * Pine weights the MOST RECENT bar highest: weights run 1..length from
     * oldest to newest, normalised by their sum (length*(length+1)/2).
     * getSlice() returns oldest-first, so slice[i] takes weight i+1.
     */
    wma(length: number): number {
        const slice = this.getSlice(length);
        if (slice.length < length) return NaN;
        let sum = 0, weightSum = 0;
        for (let i = 0; i < length; i++) {
            const weight = i + 1;
            sum += slice[i] * weight;
            weightSum += weight;
        }
        return sum / weightSum;
    }

    // --- STANDARD METHODS (Untouched) ---

    sma(length: number): number {
        const slice = this.getSlice(length);
        return slice.length < length ? NaN : slice.reduce((a, b) => a + b, 0) / length;
    }

    /** Exponential smoothing — alpha = 2 / (length + 1). Same warm-up as rma. */
    ema(id: string, source: number, length: number): number {
        return this.smooth(`ema_${id}`, source, length, 2 / (length + 1));
    }

    bb(length: number, mult: number): [number, number, number] {
        const slice = this.getSlice(length);
        if (slice.length < length) return [NaN, NaN, NaN];
        const mean = slice.reduce((a, b) => a + b, 0) / length;
        const dev = Math.sqrt(slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / length);
        return [mean, mean + dev * mult, mean - dev * mult];
    }

    highest(length: number): number {
        const slice = this.getSlice(length);
        return slice.length < length ? NaN : Math.max(...slice);
    }

    lowest(length: number): number {
        const slice = this.getSlice(length);
        return slice.length < length ? NaN : Math.min(...slice);
    }

    highestbars(length: number): number {
        if (this.history.length < length) return NaN;
        const start = this.history.length - length;
        let max = -Infinity; let pos = -1;
        for (let i = this.history.length - 1; i >= start; i--) {
            if (this.history[i] > max) { max = this.history[i]; pos = i; }
        }
        return pos - (this.history.length - 1);
    }

    lowestbars(length: number): number {
        if (this.history.length < length) return NaN;
        const start = this.history.length - length;
        let min = Infinity; let pos = -1;
        for (let i = this.history.length - 1; i >= start; i--) {
            if (this.history[i] < min) { min = this.history[i]; pos = i; }
        }
        return min === Infinity ? NaN : pos - (this.history.length - 1);
    }

    valuewhen(conds: boolean[], srcs: number[], occ: number): number {
        let count = 0;
        for (let i = conds.length - 1; i >= 0; i--) {
            if (conds[i]) { if (count === occ) return srcs[i]; count++; }
        }
        return NaN;
    }

    barssince(conds: boolean[]): number {
        for (let i = conds.length - 1; i >= 0; i--) {
            if (conds[i]) return (conds.length - 1) - i;
        }
        return NaN;
    }

    /**
     * VWAP, accumulated from the start of the current SESSION — not from the
     * start of the chart. A caller that supplies no timestamps gets one
     * session covering everything, which is how this oracle used to behave
     * unconditionally and why it agreed with an engine that was also wrong.
     */
    vwap(): number {
        const day = (t: number): number | null =>
            !Number.isFinite(t) || t === 0 ? null
                : Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth(),
                           new Date(t).getUTCDate());

        let from = 0;
        for (let i = 1; i < this.times.length; i++) {
            const today = day(this.times[i]);
            if (today === null) continue;
            const previous = day(this.times[i - 1]);
            if (previous === null || previous !== today) from = i;
        }

        let sVol = 0; let sSrcVol = 0;
        for (let i = from; i < this.history.length; i++) {
            sVol += this.volume[i];
            sSrcVol += this.history[i] * this.volume[i];
        }
        return sVol === 0 ? NaN : sSrcVol / sVol;
    }

    linreg(length: number, offset: number = 0): number {
        const slice = this.getSlice(length);
        if (slice.length < length) return NaN;
        let sX = 0, sY = 0, sXY = 0, sX2 = 0;
        for (let i = 0; i < length; i++) {
            const y = slice[i]; const x = i;
            sX += x; sY += y; sXY += x * y; sX2 += x * x;
        }
        const slope = (length * sXY - sX * sY) / (length * sX2 - sX * sX);
        const intercept = (sY - slope * sX) / length;
        return intercept + slope * (length - 1 - offset);
    }

    /**
     * Parabolic SAR, re-derived from the `pine_sar` reference implementation
     * TradingView publishes beside `ta.sar` in the Pine reference manual.
     *
     * The earlier version of this oracle was the textbook Wilder algorithm,
     * seeded on bar 0, with no out-of-range clamp. It agreed with the engine
     * because the engine had the same three mistakes. TradingView's own output
     * over 2,475 BTCUSDT daily bars disagrees with both, and settles it.
     *
     * `history` stands in for `close`, which is what the differential feeds it.
     */
    sar(start: number, inc: number, max: number): number {
        const n = this.history.length;
        if (n < 2) return NaN;

        let result = NaN, maxMin = NaN, acceleration = NaN, isBelow = false;

        for (let i = 1; i < n; i++) {
            const h = this.highs[i], l = this.lows[i];
            let isFirstTrendBar = false;

            if (i === 1) {
                if (this.history[i] > this.history[i - 1]) {
                    isBelow = true; maxMin = h; result = this.lows[i - 1];
                } else {
                    isBelow = false; maxMin = l; result = this.highs[i - 1];
                }
                isFirstTrendBar = true;
                acceleration = start;
            }

            result += acceleration * (maxMin - result);

            if (isBelow) {
                if (result > l) {
                    isFirstTrendBar = true; isBelow = false;
                    result = Math.max(h, maxMin); maxMin = l; acceleration = start;
                }
            } else {
                if (result < h) {
                    isFirstTrendBar = true; isBelow = true;
                    result = Math.min(l, maxMin); maxMin = h; acceleration = start;
                }
            }

            if (!isFirstTrendBar) {
                if (isBelow) {
                    if (h > maxMin) { maxMin = h; acceleration = Math.min(acceleration + inc, max); }
                } else {
                    if (l < maxMin) { maxMin = l; acceleration = Math.min(acceleration + inc, max); }
                }
            }

            if (isBelow) {
                result = Math.min(result, this.lows[i - 1]);
                if (i > 1) result = Math.min(result, this.lows[i - 2]);
            } else {
                result = Math.max(result, this.highs[i - 1]);
                if (i > 1) result = Math.max(result, this.highs[i - 2]);
            }
        }
        return result;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Extended indicators — unoptimized, mathematically exact references.
    // Each recomputes from scratch over the accumulated history every bar.
    // ─────────────────────────────────────────────────────────────────────────

    private sliceOf(arr: number[], length: number, offset: number = 0): number[] {
        if (arr.length < length + offset) return [];
        const end = arr.length - offset;
        return arr.slice(end - length, end);
    }

    /** Cumulative sum of all close values (NaN treated as 0). */
    cum(): number {
        return this.history.reduce((a, b) => a + (Number.isNaN(b) ? 0 : b), 0);
    }

    /** Rate of change: 100 * (src - src[length]) / src[length]. */
    roc(length: number): number {
        if (this.history.length <= length) return NaN;
        const cur = this.history[this.history.length - 1];
        const prev = this.history[this.history.length - 1 - length];
        if (prev === 0) return NaN;
        return (100 * (cur - prev)) / prev;
    }

    /** Difference between current value and value `length` bars ago. */
    change(length: number = 1): number {
        if (this.history.length <= length) return NaN;
        const cur = this.history[this.history.length - 1];
        return cur - this.history[this.history.length - 1 - length];
    }

    /** Mean absolute deviation over `length` bars. */
    dev(length: number): number {
        const s = this.sliceOf(this.history, length);
        if (s.length < length) return NaN;
        const mean = s.reduce((a, b) => a + b, 0) / length;
        return s.reduce((a, b) => a + Math.abs(b - mean), 0) / length;
    }

    /** Population variance over `length` bars (divides by N). */
    variance(length: number): number {
        const s = this.sliceOf(this.history, length);
        if (s.length < length) return NaN;
        const mean = s.reduce((a, b) => a + b, 0) / length;
        return s.reduce((a, b) => a + (b - mean) * (b - mean), 0) / length;
    }

    /** Population standard deviation over `length` bars. */
    stdev(length: number): number {
        const v = this.variance(length);
        return Number.isNaN(v) ? NaN : Math.sqrt(Math.max(0, v));
    }

    /** Pearson correlation of close vs volume over `length` bars. */
    correlation(length: number): number {
        if (this.history.length < length || this.volume.length < length) return NaN;
        const x = this.sliceOf(this.history, length);
        const y = this.sliceOf(this.volume, length);
        let sx = 0, sy = 0, sxy = 0, sx2 = 0, sy2 = 0;
        for (let i = 0; i < length; i++) {
            sx += x[i]; sy += y[i]; sxy += x[i] * y[i];
            sx2 += x[i] * x[i]; sy2 += y[i] * y[i];
        }
        const num = length * sxy - sx * sy;
        const den = Math.sqrt((length * sx2 - sx * sx) * (length * sy2 - sy * sy));
        return den === 0 ? 0 : num / den;
    }

    /** Percent of the previous `length` values that are <= the current value. */
    percentrank(length: number): number {
        if (this.history.length <= length) return NaN;
        const cur = this.history[this.history.length - 1];
        const start = this.history.length - 1 - length;
        let count = 0;
        for (let i = start; i < this.history.length - 1; i++) {
            if (this.history[i] <= cur) count++;
        }
        return (count / length) * 100;
    }

    /** Arnaud Legoux Moving Average. */
    alma(length: number, offset: number, sigma: number): number {
        const s = this.sliceOf(this.history, length);
        if (s.length < length) return NaN;
        const m = offset * (length - 1);
        const sd = length / sigma;
        let wsum = 0, vsum = 0;
        for (let i = 0; i < length; i++) {
            const w = Math.exp(-((i - m) * (i - m)) / (2 * sd * sd));
            wsum += w;
            vsum += s[i] * w; // s[0] is the oldest bar in the window
        }
        return vsum / wsum;
    }

    /** Center of Gravity oscillator (Ehlers): newest bar gets weight 1. */
    cog(length: number): number {
        const s = this.sliceOf(this.history, length); // s[length-1] is newest
        if (s.length < length) return NaN;
        let num = 0, den = 0;
        for (let i = 0; i < length; i++) {
            const price = s[length - 1 - i]; // i bars back
            num += price * (i + 1);
            den += price;
        }
        return den === 0 ? 0 : -num / den;
    }

    /** Williams %R over `length` bars. */
    wpr(length: number): number {
        const hs = this.sliceOf(this.highs, length);
        const ls = this.sliceOf(this.lows, length);
        if (hs.length < length || ls.length < length) return NaN;
        const hh = Math.max(...hs);
        const ll = Math.min(...ls);
        const close = this.history[this.history.length - 1];
        if (hh === ll) return 0;
        return (-100 * (hh - close)) / (hh - ll);
    }

    /** Money Flow Index over `length` bars (source = close). */
    mfi(length: number): number {
        if (this.history.length < length) return NaN;
        const start = this.history.length - length;
        let pos = 0, neg = 0;
        for (let j = start; j < this.history.length; j++) {
            if (j === 0) continue; // first overall bar is neutral (no prior close)
            const mf = this.history[j] * this.volume[j];
            if (this.history[j] > this.history[j - 1]) pos += mf;
            else if (this.history[j] < this.history[j - 1]) neg += mf;
        }
        if (neg === 0) return 100;
        return 100 - 100 / (1 + pos / neg);
    }

    /** True if close strictly decreased for `length` consecutive bars. */
    falling(length: number): boolean {
        if (this.history.length <= length) return false;
        const start = this.history.length - 1 - length;
        for (let i = start + 1; i < this.history.length; i++) {
            if (this.history[i] >= this.history[i - 1]) return false;
        }
        return true;
    }

    /** True if close strictly increased for `length` consecutive bars. */
    rising(length: number): boolean {
        if (this.history.length <= length) return false;
        const start = this.history.length - 1 - length;
        for (let i = start + 1; i < this.history.length; i++) {
            if (this.history[i] <= this.history[i - 1]) return false;
        }
        return true;
    }

    /** Pivot high over the highs series; value at the pivot or NaN. */
    pivothigh(left: number, right: number): number {
        const total = left + right + 1;
        if (this.highs.length < total) return NaN;
        const pivotIdx = this.highs.length - 1 - right;
        const pv = this.highs[pivotIdx];
        for (let i = pivotIdx - left; i < pivotIdx; i++) if (this.highs[i] >= pv) return NaN;
        for (let i = pivotIdx + 1; i <= pivotIdx + right; i++) if (this.highs[i] >= pv) return NaN;
        return pv;
    }

    /** Pivot low over the lows series; value at the pivot or NaN. */
    pivotlow(left: number, right: number): number {
        const total = left + right + 1;
        if (this.lows.length < total) return NaN;
        const pivotIdx = this.lows.length - 1 - right;
        const pv = this.lows[pivotIdx];
        for (let i = pivotIdx - left; i < pivotIdx; i++) if (this.lows[i] <= pv) return NaN;
        for (let i = pivotIdx + 1; i <= pivotIdx + right; i++) if (this.lows[i] <= pv) return NaN;
        return pv;
    }

    /** Stochastic %K over `length` bars: 100 * (close - LL) / (HH - LL). */
    stoch(length: number): number {
        const hs = this.sliceOf(this.highs, length);
        const ls = this.sliceOf(this.lows, length);
        if (hs.length < length || ls.length < length) return NaN;
        const hh = Math.max(...hs);
        const ll = Math.min(...ls);
        const close = this.history[this.history.length - 1];
        if (hh === ll) return 0;
        return (100 * (close - ll)) / (hh - ll);
    }

    /** MACD over close: [macdLine, signalLine, histogram]. Uses distinct EMA states. */
    macd(fast: number, slow: number, sig: number): [number, number, number] {
        const close = this.history[this.history.length - 1];
        const f = this.ema("macd_fast", close, fast);
        const s = this.ema("macd_slow", close, slow);
        const macdLine = f - s;
        const signalLine = this.ema("macd_sig", macdLine, sig);
        return [macdLine, signalLine, macdLine - signalLine];
    }

    /** Commodity Channel Index over `length` bars (source = close). */
    cci(length: number): number {
        const s = this.sliceOf(this.history, length);
        if (s.length < length) return NaN;
        const ma = s.reduce((a, b) => a + b, 0) / length;
        const cur = this.history[this.history.length - 1];
        let meanDev = 0;
        for (const v of s) meanDev += Math.abs(v - ma);
        meanDev /= length;
        return (cur - ma) / (0.015 * meanDev);
    }

    /** Volume-weighted MA: sma(close*vol)/sma(vol) over `length` bars. */
    vwma(length: number): number {
        if (this.history.length < length) return NaN;
        const hs = this.sliceOf(this.history, length);
        const vs = this.sliceOf(this.volume, length);
        let numSum = 0, volSum = 0;
        for (let i = 0; i < length; i++) { numSum += hs[i] * vs[i]; volSum += vs[i]; }
        return (numSum / length) / (volSum / length);
    }

    /** TRIX: 100 * roc of a triple-EMA of close. Uses three distinct EMA states. */
    trix(length: number): number {
        const close = this.history[this.history.length - 1];
        const e1 = this.ema("trix_e1", close, length);
        const e2 = this.ema("trix_e2", e1, length);
        const e3 = this.ema("trix_e3", e2, length);
        // The triple ema is na for the whole warm-up, and storing that na as
        // the comparison point latched it forever: every later bar computed
        // `e3 - NaN` and trix was na for the rest of the run. Treat a na
        // comparison point as "not set yet", exactly as a na source is treated.
        if (Number.isNaN(e3)) return NaN;

        const prev = this.state.get("trix_prevE3");
        if (prev === undefined || Number.isNaN(prev)) {
            this.state.set("trix_prevE3", e3);
            return NaN;   // ta.change with no predecessor is na, not zero
        }
        const result = (100 * (e3 - prev)) / prev;
        this.state.set("trix_prevE3", e3);
        return result;
    }

    /** RSI over `length` bars using two independent RMA states (gain/loss). */
    rsi(length: number): number {
        const close = this.history[this.history.length - 1];
        const prev = this.state.get("rsi_prevSrc");
        if (prev === undefined) {
            // The first sample establishes the comparison point and NOTHING
            // else. Feeding a synthetic 0 into the two internal rmas "to keep
            // them aligned" was harmless while they seeded from their first
            // sample and overwrote it immediately; with a real warm-up that 0
            // counts as one of the `length` seed samples, so the mean is wrong
            // and rsi starts a bar early. Pine's `ta.change` is na here, and
            // an rma of na consumes nothing.
            this.state.set("rsi_prevSrc", close);
            return NaN;
        }
        const change = close - prev;
        this.state.set("rsi_prevSrc", close);
        const avgGain = this.rma("rsi_gain", Math.max(change, 0), length);
        const avgLoss = this.rma("rsi_loss", Math.max(-change, 0), length);
        if (avgLoss === 0) return 100;
        return 100 - 100 / (1 + avgGain / avgLoss);
    }

    /** True Strength Index: double-smoothed EMA ratio, four independent EMAs. */
    tsi(longLen: number, shortLen: number): number {
        const close = this.history[this.history.length - 1];
        // The engine's parameter names are the other way round from TradingView's tsi(source, short_length,
        // long_length), whose reference smooths with long_length (the third argument) first. Probed on
        // TradingView (xB_v6, _probes/r3h2-2026-12): the third argument is the inner length.
        const dbl = (innerId: string, outerId: string, x: number): number =>
            this.ema(outerId, this.ema(innerId, x, shortLen), longLen);

        const prev = this.state.get("tsi_prevSrc");
        if (prev === undefined) {
            // na, and primes nothing — see the note in rsi() above. Returning a
            // literal 0 also made tsi finite from the very first bar, where
            // TradingView reports na until both smoothers have warmed up.
            this.state.set("tsi_prevSrc", close);
            return NaN;
        }
        const pc = close - prev;
        this.state.set("tsi_prevSrc", close);
        const pcSmooth = dbl("tsi_pc_inner", "tsi_pc_outer", pc);
        const apcSmooth = dbl("tsi_apc_inner", "tsi_apc_outer", Math.abs(pc));

        // NO ×100. Pine's `ta.tsi` returns the ratio itself, in [-1, 1]; the
        // familiar [-100, 100] scale is something the CALLER applies, which is
        // why TradingView's own examples read `100 * ta.tsi(close, 25, 13)`.
        // This oracle scaled by 100 internally and was out by exactly that
        // factor — 0.3476 against 34.76.
        return apcSmooth === 0 ? 0 : pcSmooth / apcSmooth;
    }
}