import { Context } from "./context";

/** Captured head state of a Series for live-tick rollback (P3). */
export interface SeriesSnapshot<T = any> {
    len: number;
    val: T | null;
    start: number;
    fallback: any;
    locked: boolean;
}

/**
 * Series<T> - Sparse Time-Series Storage
 * * STRATEGY: SPRASE ARRAY (Memory Optimization)
 * Unlike standard arrays that push value-by-value, this class creates "holes" 
 * for missing bars. We do NOT loop to fill gaps with NaNs.
 * * - If update() is skipped for 1000 bars (e.g. inside a conditional),
 * we simply write to index+1000.
 * - The JavaScript engine optimizes these holes (V8 uses a dictionary 
 * backing store for very sparse arrays).
 * - get() checks for 'undefined' (a hole) and returns the fallback (NaN/null).
 */
/**
 * A requested context (`request.security`) keeps this many bars of a series, the 10,000 back `[]` reaches (RE10007) and
 * the bar itself, once it has twice that; the script runs there on every
 * requested bar, over a history far longer than the chart's for a lower timeframe.
 */
const REQUESTED_KEEP = 10001;

/** An empty array V8 knows holds doubles; `slice` copies its elements kind. */
const DOUBLES: number[] = [0.5];

export class Series<T = any> {
    // Native sparse array. 
    // V8 will optimize this if it has many holes.
    private buffer: (T | null)[] = [];
    
    // The Bar Index where this series was FIRST created.
    // Internal Index 0 corresponds to this Context Bar Index.
    private startBarIndex: number = -1;

    // The current head value (cached for speed)
    private _val: T | null = null;

    // FALLBACK VALUE:
    // If we hit a hole, what do we return?
    // - Numbers -> NaN (Critical for math safety)
    // - Strings/Bools -> null (Logical safety)
    private _fallback: any = null; 
    private _typeLocked: boolean = false;

    /** Object values: does a `[]` read old bars of this series (see Context.keepsHistory). */
    private _keepObjects: boolean | undefined;
    private _lastObjIndex = -1;

    constructor(private ctx: Context, public id: string) {}

    public update(val: T | null): Series<T> {
        this._val = val;

        // 1. Initialize Start Time (Once)
        if (this.startBarIndex === -1) {
            this.startBarIndex = this.ctx.currentBarIndex;
        }

        // 2. Type Safety Lock (Once)
        // Detects if this is a "Number Series" or "Object Series"
        if (!this._typeLocked && val !== null && val !== undefined) {
            if (typeof val === 'number') {
                this._fallback = NaN;
            } else {
                this._fallback = null;
            }
            this._typeLocked = true;
        }

        // 3. Sparse Assignment
        // Calculate the internal index relative to start.
        const internalIndex = this.ctx.currentBarIndex - this.startBarIndex;
        if (internalIndex > this.buffer.length && this.execSlots === null) {
            // The first skipped bar: from here on the written slots are listed (see getExec).
            const slots: number[] = [];
            for (let i = 0; i < this.buffer.length; i++) if (this.buffer[i] !== undefined) slots.push(i);
            this.execSlots = slots;
        }
        
        // We do NOT pad. We just write.
        // If internalIndex jumps from 5 to 500, indices 6-499 become holes.
        // This is O(1).
        if (typeof val === "number") {
            // A numeric series stays an array of doubles (8 bytes a bar, not a boxed number's 24) only if the store
            // that writes numbers never also writes a string or a bool: V8 turns every array that site stores into
            // the most general kind the site has seen, and an array literal's site likewise.
            if (this.buffer.length === 0) this.buffer = DOUBLES.slice(0, 0) as any[];
            (this.buffer as number[])[internalIndex] = val;
        } else {
            this.buffer[internalIndex] = val;
        }

        // An object (array, map, matrix, UDT) no `[]` ever reads back is not kept for old bars.
        if (typeof val === "object" && val !== null) {
            if (this._keepObjects === undefined) this._keepObjects = this.ctx.keepsHistory(this.id);
            if (!this._keepObjects) {
                if (this._lastObjIndex >= 0 && this._lastObjIndex !== internalIndex) {
                    this.buffer[this._lastObjIndex] = undefined as any;
                    const slots = this.execSlots;
                    if (slots !== null && slots.length > 0 && slots[slots.length - 1] === this._lastObjIndex) slots.pop();
                }
                this._lastObjIndex = internalIndex;
            }
        }

        const slots = this.execSlots;
        if (slots !== null && val !== undefined && (slots.length === 0 || internalIndex > slots[slots.length - 1])) slots.push(internalIndex);

        if (this.buffer.length > 2 * REQUESTED_KEEP && this.ctx.main !== null && !this.ctx.isForming) this.dropOldest();
        return this;
    }

    /** Forgets all but the newest bars: older ones read as before the series began. */
    private dropOldest(): void {
        const drop = this.buffer.length - REQUESTED_KEEP;
        this.buffer.splice(0, drop);
        this.startBarIndex += drop;
        if (this.execSlots !== null) {
            let k = 0;
            while (k < this.execSlots.length && this.execSlots[k] < drop) k++;
            this.execSlots = this.execSlots.slice(k).map(i => i - drop);
        }
        if (this._lastObjIndex >= 0) this._lastObjIndex = Math.max(-1, this._lastObjIndex - drop);
    }

    /**
     * update() for the series behind a history reference on an expression
     * (`(close + 0)[3]`), which TradingView indexes by BAR: on a bar where the
     * expression is not evaluated -- inside an `if` or `for` body -- it keeps
     * its last value, and `[n]` reads n bars back in that carried series.
     *
     * The bars skipped since the last write are filled with that last value
     * here, so `get` stays a plain lookup and no other series changes meaning.
     * Before the first evaluation they stay holes, which read as na.
     */
    public updateCarry(val: T | null): Series<T> {
        if (this.startBarIndex !== -1) {
            const last = this.buffer.length - 1;
            const now = this.ctx.currentBarIndex - this.startBarIndex;
            if (last >= 0 && last < now - 1) {
                const held = this.buffer[last];
                for (let i = last + 1; i < now; i++) this.buffer[i] = held;
            }
        }
        return this.update(val);
    }

    /**
     * Set while a `request.security` expression runs (Context.evalSecurityBar) on the chart's own
     * built-in series (open ... time): reads go to the requested context's series instead. A function
     * parameter bound to the chart's `high` before the call (`f(_s) => request.security(tf, _s[1])`,
     * `f(high)`) is then the requested timeframe's, as TradingView evaluates it (probe r6 p1).
     */
    public redirect: Series<T> | null = null;

    /**
     * `x[n]` on a variable declared in an `if`/`switch` branch: the value n EXECUTIONS of the branch back,
     * not n bars back (TradingView probe _probes/r3h-2026-12/b2, v2 to v6). The buffer is bar-indexed with
     * holes where the branch did not run, so the n-th written slot back is the answer; when the branch has
     * not written on this bar yet (a self-reference, `x = nz(x[1]) + 1`), the last written slot is `x[1]`.
     */
    public getExec(offset: number): T | null {
        if (this.redirect !== null) return this.redirect.getExec(offset);
        if (!Number.isInteger(offset) && Number.isFinite(offset)) offset = Math.floor(offset);
        if (offset <= 0) return this.get(offset);
        const cur = this.ctx.currentBarIndex - this.startBarIndex;
        const slots = this.execSlots;
        if (slots === null) {
            // No bar skipped before this one: slot i is the i-th execution. Unless this bar skipped ahead
            // (cur beyond the buffer, the branch not yet written here), that is the bar-indexed read.
            const len = this.buffer.length;
            if (this.startBarIndex === -1 || cur <= len) return this.get(offset);
            return this.slotValue(len - offset);
        }
        // The last listed slot at or before this bar; it is nearly always the last one.
        let pos = slots.length - 1;
        if (pos >= 0 && slots[pos] > cur) {
            let lo = 0, hi = pos;
            pos = -1;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (slots[mid] <= cur) { pos = mid; lo = mid + 1; } else hi = mid - 1;
            }
        }
        if (pos < 0) return this._fallback;
        const at = slots[pos] === cur ? pos - offset : pos - offset + 1;
        return at < 0 ? this._fallback : this.slotValue(slots[at]);
    }

    /** The value written at buffer slot i, the fallback for none. */
    private slotValue(i: number): T | null {
        if (i < 0) return this._fallback;
        const val = this.buffer[i];
        return val === undefined || val === null ? this._fallback : val;
    }

    /**
     * Once a bar has been skipped between two writes (bar index and write count differ), the buffer slots
     * written, in order, so getExec finds the n-th execution back without walking the holes; null before.
     */
    private execSlots: number[] | null = null;

    public get(offset: number): T | null {
        if (this.redirect !== null) return this.redirect.get(offset);
        // A fractional offset is floored: `close[math.sqrt(8)]` reads `close[2]` (v3 037689f2, to 2.9e-11).
        if (!Number.isInteger(offset) && Number.isFinite(offset)) offset = Math.floor(offset);
        // Target Bar = Current - Offset
        const targetBarIndex = this.ctx.currentBarIndex - offset;
        const internalIndex = targetBarIndex - this.startBarIndex;

        // Boundary Checks
        if (internalIndex < 0) return this._fallback; // Before existence
        
        // Sparse Access
        // Accessing a hole in JS returns 'undefined'.
        const val = this.buffer[internalIndex];

        // If 'undefined' (Hole) or 'null' (Explicit Null), return Fallback.
        if (val === undefined || val === null) {
            return this._fallback;
        }

        return val;
    }

    /**
     * Captures the mutable head state for live-tick rollback (P3).
     * The buffer is referenced by length only — re-running the forming bar
     * overwrites its single head index, so truncation restores prior content.
     */
    public snapshotMeta(): SeriesSnapshot<T> {
        return {
            len: this.buffer.length,
            val: this._val,
            start: this.startBarIndex,
            fallback: this._fallback,
            locked: this._typeLocked,
        };
    }

    /** Restores head state captured by snapshotMeta() (live-tick rollback). */
    public restoreTo(m: SeriesSnapshot<T>): void {
        this.buffer.length = m.len;
        const slots = this.execSlots;
        if (slots !== null) while (slots.length > 0 && slots[slots.length - 1] >= m.len) slots.pop();
        this._val = m.val;
        this.startBarIndex = m.start;
        this._fallback = m.fallback;
        this._typeLocked = m.locked;
    }

    /**
     * Primitive conversion.
     * Allows "series + 1" to work if T is number.
     */
    public valueOf(): T | null {
        if (this.redirect !== null) return this.redirect.valueOf();
        return this._val;
    }

    /**
     * String representation.
     * Allows template literals `${series}` to work.
     */
    public toString(): string {
        return String(this._val);
    }
}
