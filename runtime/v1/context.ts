import { cloneState } from "./stateClone";
import { barPath as pathOf } from "./broker/path";
import { PREFIX, removePrefix, extractFunctionName } from "../../utils/v2/common";
import { Series, SeriesSnapshot } from "./Series";
import { REGISTRY, viewFor } from "./stdlib";
import { MATRIX_TAG } from "./stdlib/matrix";
import { arrayMutations, freshArray } from "./arrayMutations";

import { DerivedSeries, canonicalTimeframe, periodEnd, periodIndex, periodStart, specSeconds } from "./timeframes";
import { processPendingOrders, MarketOrder } from "./stdlib/strategy";
import { brokerFor } from "./broker";
import { V6_ONLY_PARAMS, V6_POSITIONAL } from "./stdlib/renames6";
import { V5_POSITIONAL, V4_POSITIONAL, V4_RENAMED_PARAMS, V5_KEYWORD_PARAMS, POW_KEYWORD_PARAMS } from "./stdlib/renames5";
import type { FootprintLevel } from "./footprint";
import { LanguageProfile, DEFAULT_PROFILE, profileFor } from "../../transpiler/common/profiles";
import { parseTickerId, toInternalTickerId } from "./tickerId";
import { parseChartType, buildChartType, type ChartTypeCandles } from "./chartTypes";
import { tradingWeekStart } from "./tradingDay";

// Define Trade Types
export interface Trade {
    id: string;
    entryTime: number;
    entryPrice: number;
    exitTime: number;
    exitPrice: number;
    qty: number;
    pnl: number;
    direction: "long" | "short";
    /**
     * The bars the trade opened and closed on.
     *
     * A time alone cannot be aligned to a chart without searching the bar
     * list for it, and "Avg # Bars in Trades" — a row of TradingView's
     * performance summary — is `exitBarIndex - entryBarIndex` and nothing
     * else. Both are recorded at the fill, where they are known for free.
     */
    entryBarIndex?: number;
    exitBarIndex?: number;
    /**
     * The order id that OPENED the position, which TradingView's list of
     * trades calls the trade's signal. `id` names the closing order, so
     * without this the entry row of every trade reads "Close".
     */
    entryId?: string;
    /** The comment of the entry order, when it had one. */
    entryComment?: string;
    /**
     * Favourable and adverse excursion, in the strategy's currency, over the life of the
     * trade: how far it ran in the script's favour before it closed, and how far against.
     * Each trade is measured on its own, from its own entry price, along the bar path
     * between its entry fill and its exit fill (see `Context.advanceExcursion`), scaled by
     * its own quantity. The entry commission counts (`run_up = max(0, best - fee)`,
     * `drawdown = worst + fee`), the exit's does not.
     */
    runup?: number;
    drawdown?: number;
    /** The same as a percentage of the entry value plus the entry commission, in the symbol's currency. */
    runupPercent?: number;
    drawdownPercent?: number;
    /** Commission charged on the round turn, already deducted from `pnl`. */
    commission?: number;
    /** The entry commission of the trade's share, in the symbol's currency: `profit_percent` divides by the entry value plus it. */
    entryCommission?: number;
    /**
     * `strategy.closedtrades.exit_id` and `.exit_comment`, as TradingView
     * names them: the exit's own id, "Close entry(s) order <entry>" for
     * `strategy.close`, "Close position order" for `close_all` and a margin
     * call. Absent where no version records them yet, and the accessors fall
     * back to `id`.
     */
    exitId?: string;
    exitComment?: string;
}

/**
 * One row of the equity curve: what the account was worth at a bar's close.
 *
 * Sampled every bar rather than every fill because that is what a chart
 * plots — TradingView's overview draws equity against time, and a curve
 * that only moves when a trade closes is a staircase that hides the open
 * position's swing. `openPL` is the part of `equity` that is not yet
 * realized, which is what makes the difference visible.
 */
export interface EquityPoint {
    time: number;
    /** Realized cash plus the open position's mark-to-market. */
    equity: number;
    /** Unrealized P&L of the position held at this bar's close; 0 while flat. */
    openPL: number;
    /**
     * Unrealized P&L of that position at the bar's adverse extreme (its low
     * when long, its high when short); 0 while flat. The trough TradingView's
     * max drawdown measures. See Context.maxEquityDrawdown.
     */
    worstOpenPL?: number;
    /**
     * When the position changed during the bar: [realized cash, worst equity] for each stretch of the bar's
     * price path between fills, in path order. Visited instead of `worstOpenPL`, so a dip before an
     * intrabar fill is measured with the position held then, and the prices before an entry filled are not.
     */
    phases?: [number, number][];
}

/** One entry still open inside a position. See Position.entries. */
export interface OpenEntry {
    id: string;
    /** The entry order's `comment`; the order id answers when there is none. */
    comment?: string;
    /** Still open, and as filled. `qty_percent` exits are a share of `opened`. */
    qty: number;
    opened: number;
    price: number;
    bar: number;
    time: number;
    /** Entry commission not yet claimed by a closing trade. */
    commission: number;
    /** Identifies the trade for as long as it lives: the bar and the fill's order count. */
    uid?: string;
    /** When it filled, in the broker's order sequence (Broker.nextSeq): its exits' units are created then. */
    seq?: number;
    /** Opened by a frozen exit's fill beyond the position it was to close (see `Broker.fillExitHit`). */
    byExit?: boolean;
    /**
     * The trade's own excursion since its fill, per unit and already in the strategy's currency
     * (`Context.advanceExcursion`): the largest favourable and adverse move from `price`, and the
     * currency rate of the bar each was reached on. `rate` is the rate of the bar it filled on.
     * What a partial exit leaves behind keeps them.
     */
    best?: number;
    bestRate?: number;
    worst?: number;
    worstRate?: number;
    rate?: number;
    /** Where on the bar `exBar` the excursion has been measured to (see `Context.advanceExcursion`). */
    exBar?: number;
    exAt?: number;
    /** Where on the bar `exBar` the entry filled; unlike `exAt` it never moves (see `Context.startExcursion`). */
    fillPoint?: number;
}

export interface Position {
    size: number;      // + for Long, - for Short
    avgPrice: number;
    /**
     * The bar the position was OPENED on, the time of that bar, and the order
     * id that opened it.
     *
     * Recorded so `strategy.opentrades.entry_bar_index` and `.entry_id` have
     * something to answer with. Undefined while flat, which is the same fact as
     * `size === 0` and reads as `na` either way.
     *
     * `entryTime` is here because a host has to PLACE this position on a
     * chart, and a bar index cannot be placed: the chart's bar list grows as
     * older bars page in, so index 40 is a different bar after a scroll.
     * `Trade` carries both for the same reason; leaving it off `Position`
     * meant the still-open position could only be drawn on the last bar.
     */
    entryBarIndex?: number;
    entryTime?: number;
    entryId?: string;
    /**
     * Entry-side commission already paid on the position still open, so an
     * exit can charge its own side and claim a share of this rather than
     * recomputing a whole round turn.
     *
     * `commission.cash_per_order` is a flat fee PER ORDER, and it used to be
     * charged twice per closed-trade record. Two partial exits of one entry
     * are three orders and were billed for four; three pyramided entries
     * closed in one go are four orders and were billed for two. The other two
     * commission types scale with quantity, so they came out right by
     * accident and this changes nothing for them.
     */
    entryCommission?: number;
    /**
     * The largest size this position has held since it opened: what a v6
     * `qty_percent` exit is a percentage OF. Half of a 0.731 entry is 0.3655
     * whether or not another exit has already sold part of it.
     */
    openedQty?: number;
    /**
     * The entries that make up the position, oldest first — what TradingView
     * calls its open trades. Kept by every broker and READ only where the
     * broker tracks trades (V6Broker): `strategy.close(id)` and an exit's
     * `from_entry` act on the entries with that id, and a close records one
     * trade per entry it consumes, at that entry's own price.
     */
    entries?: OpenEntry[];
    /**
     * The id ledger, apart from `entries` (the trades, first in first out):
     * what each entry id still owns, and what it opened with. An exit with
     * `from_entry` and `close(id)` draw on an id's quantity, but what they sell
     * comes off the OLDEST trades whatever their id (TradingView's log,
     * harness_strategy_exit_mix and harness_strategy_pyr3 phase d).
     */
    ledger?: Record<string, { qty: number; opened: number }>;
    /**
     * Each entry fill of the position and what of it no order has sold yet: an exit's unit sells from its own
     * trade's fill whatever trades its fill closed, other orders from the trades they close. `pyramiding` counts
     * the fills with something left (see `Broker.pyramidCount`).
     */
    fills?: Array<{ uid: string; id: string; left: number }>;
}

/**
 * One line emitted by v5's `log.*` functions.
 *
 * Declared here rather than beside the functions in stdlib/logging.ts so the
 * dependency runs one way: every stdlib module already imports the Context, and
 * having the Context import a stdlib module back would close the cycle.
 */
export interface LogEntry {
    readonly level: "info" | "warning" | "error";
    readonly message: string;
    /** The bar the line was emitted on, so a log can be aligned to a series. */
    readonly bar: number;
    /** The bar's timestamp, which is what the generated CSV rows are keyed by. */
    readonly time: number;
}

/**
 * One alert the script fired: an `alert()` call on a realtime bar, or an
 * `alertcondition()` whose condition was true. `bar` is the run's own bar
 * index (a result adds its `calc_bars_count` offset); `freq` is set by
 * `alert()` only.
 */
export interface AlertEntry {
    readonly bar: number;
    readonly time: number;
    readonly title: string;
    readonly message: string;
    readonly freq?: string;
}

/** An `alertcondition()` the script declares, whether or not it ever fired. */
export interface AlertConditionDecl {
    readonly title: string;
    readonly message: string;
}

// --- Plot Data: Discriminated Union ---
// Each plot type stores only the fields it needs.
// Frontend can switch on `type` to map to KlineCharts structures.

interface PlotBase {
    title: string;
    color?: string;
}

export interface LinePlot extends PlotBase {
    type: 'line';
    value: number;
    linewidth?: number;
    style?: number;
}

export interface OHLCPlot extends PlotBase {
    type: 'candle';
    open: number;
    high: number;
    low: number;
    close: number;
}

export interface MarkerPlot extends PlotBase {
    type: 'shape' | 'char' | 'arrow';
    value: number;
    style?: string;
}

export interface ColorDirective extends PlotBase {
    type: 'bgcolor' | 'barcolor';
}

export type PlotData = LinePlot | OHLCPlot | MarkerPlot | ColorDirective;

/** Where in the Pine source a runtime error was raised; see `Context.locateError`. */
export interface PineLocation {
    line: number;
    col: number;
    /** The alias of the imported library the error was raised in, if it was in one. */
    library?: string;
    /** For an error inside a library: the call in the script that led there. */
    caller?: { line: number; col: number };
}

export interface FillData {
    plotId1: string; // The ID of the first line
    plotId2: string; // The ID of the second line
    color: string;
    title: string;
    /** `fill(show_last)`: draw only the last N bars. Absent when the script gave none. */
    showLast?: number;
    /** The gradient overload, `fill(p1, p2, top_value, bottom_value, top_color, bottom_color)`. */
    gradient?: true;
    /** `top_color` is drawn at the price `top_value`, `bottom_color` at `bottom_value`; this bar's. */
    top_value?: number;
    bottom_value?: number;
    top_color?: string;
    bottom_color?: string;
}

export interface InputDef {
    id: string;      // Internal sequential ID
    defval: any;     // Default value
    title: string;   // Display name for UI
    type: string;    // 'integer', 'float', 'bool', 'string', 'source'
}

/**
 * Script-level metadata declared by the `study()` / `strategy()` directive.
 * `kind` drives mode-specific behavior (e.g. study mode disables the broker).
 */
/**
 * The directive kinds a script can declare.
 *
 * `indicator` is v5's rename of `study` and nothing else — same parameters,
 * same meaning. Both spellings are kept rather than normalised so a host
 * reading `scriptMeta.kind` sees the keyword the author actually wrote, which
 * is also what every diagnostic quotes back at them.
 *
 * `library` is v5's third kind. A library declares functions for other scripts
 * to import and plots nothing itself, so a host must be able to tell one from
 * an indicator before it tries to render anything.
 */
export type ScriptKind = 'study' | 'indicator' | 'strategy' | 'library';

/**
 * What a strategy starts with when `strategy()` does not say.
 *
 * TradingView's own figure, read off its own output: the golden strategy
 * export passes no `initial_capital` and its `strategy.equity` reads exactly
 * 1000000 on every bar before the first fill
 * (conformance/v5/parity/harness_strategy.BTCUSDT.1D.log). The engine used to
 * start at 100000, which put every equity-derived figure — `netprofit_percent`,
 * `grossprofit_percent` — out by a factor of ten.
 */
export const DEFAULT_INITIAL_CAPITAL = 1_000_000;

/**
 * ...but only for Pine v5. Read off TradingView with a strategy that passes no
 * `initial_capital`: v2, v3, v4 and v6 start at 100,000, v5 at 1,000,000.
 */
export function defaultInitialCapital(version: number): number {
    return version === 5 ? DEFAULT_INITIAL_CAPITAL : 100_000;
}

export interface ScriptMeta {
    kind: ScriptKind;
    title: string;
    shorttitle: string;
    overlay: boolean;
    precision?: number;          // study only
    /** `indicator(calc_bars_count = N)`: the script runs on the last N bars only. */
    calc_bars_count?: number;
    pyramiding?: number;         // strategy only
    calc_on_every_tick?: boolean; // strategy only
    calc_on_order_fills?: boolean; // strategy only
    currency?: string;           // strategy only
    /**
     * The rest of the `strategy()` declaration — the backtest settings a
     * TradingView user reads off the Properties tab and changes without
     * touching the script.
     *
     * Recorded whether or not the broker acts on each one, because a host
     * cannot show a properties panel for arguments it was never told about,
     * and a panel that invents its own defaults will disagree with the
     * script the moment the script sets one.
     */
    initial_capital?: number;
    default_qty_type?: string;
    /** `strategy(close_entries_rule)`: "FIFO" (the default) or "ANY". */
    close_entries_rule?: string;
    default_qty_value?: number;
    commission_type?: string;
    commission_value?: number;
    slippage?: number;
    margin_long?: number;
    margin_short?: number;
    process_orders_on_close?: boolean;
    risk_free_rate?: number;
    /**
     * v6, July 2026: run once per tick of every HISTORICAL bar. Recorded for a
     * host to display; this engine is given bars, not their ticks, so it has
     * nothing to run per tick and computes exactly as if this were false.
     * Present only when a v6 script declares it.
     */
    calc_on_every_history_tick?: boolean;
}

/**
 * A rollback point for live-tick re-evaluation (P3). Captures every piece of
 * mutable runtime state that re-running the forming bar would otherwise
 * accumulate incorrectly: indicator `states`, broker state, and series/plot
 * lengths. Series buffers self-heal by truncation (head index is overwritten).
 */
interface RuntimeSnapshot {
    states: Map<string, any>;
    varMeta: Map<string, SeriesSnapshot>;
    plotLens: Map<string, number>;
    fillLens: Map<string, number>;
    position: Position;
    cash: number;
    trades: Trade[];
    equityLen: number;
    maxContractsHeld: number;
    maxContractsHeldLong: number;
    maxContractsHeldShort: number;
    commissionPaid: number;
    filledOrderCount: number;
    netProfitSum: number;
    orders: any[];
    marketOrders: MarketOrder[];
    pendingEntries: Map<string, any>;
    pendingExits: Map<string, any>;
    riskState: any;
    /** Live drawings and their eviction queues: a re-run of the bar re-creates its own. */
    drawings: Map<string, Drawing>;
    drawingOrder: Map<Drawing["kind"], string[]>;
    drawingCounter: number;
    /** The `var` sites initialised so far: one first reached during a re-run bar is not, once rolled back. */
    varInitialised: Set<string>;
    /** The contents of every collection and object a `var` holds, to put back into the same objects. */
    held: HeldContents[];
}

/** A collection or object a `var` holds, and a copy of what it held (see `captureHeld`). */
type HeldContents =
    | { obj: any[]; kind: "array"; data: any[] }
    | { obj: Map<any, any>; kind: "map"; data: Array<[any, any]> }
    | { obj: Record<string, any>; kind: "object"; data: Record<string, any> };

/**
 * A v4 drawing object (line, label, box, table).
 *
 * `props` is deliberately untyped: the four kinds share no fields, every one of
 * them has ~10 optional style properties, and nothing in this engine reads them
 * — they exist so a host can render, and so a script that draws does not crash.
 */
/**
 * Reduce a runtime value to something that can leave this process.
 *
 * The render model is a DATA structure: a host reads it across a `postMessage`
 * or a JSON boundary, so anything in it that is not plain data makes the whole
 * result unusable, however correct its numbers are.
 *
 * Two things arrive here that are not:
 *
 *   a `Series`             `f = plot(...)` compiles to `ctx.new_var(...)`, so a
 *                          plot id handed to `fill()` is a Series — and a
 *                          Series holds the Context, which holds the sandbox,
 *                          which holds every stdlib function.
 *   a value-bearing FN     `cross` is the crossover function AND the v1–v3
 *                          plot style; `plot(x, style = cross)` records the
 *                          binding, and the binding is callable.
 *
 * A function that carries no value is dropped rather than stringified: the
 * render model has no reading for one, and a source dump is worse than a gap.
 */
/**
 * The Pine position a call id ends in: `@L<line>:C<col>`, then any number of
 * `~L<line>:C<col>` segments, then optionally `@<library>`. Scanned rather than
 * matched by one regex: `(?:~L\d+:C\d+)*` overflowed the regex engine's stack
 * on the long chain a script importing several libraries produces.
 */
export function parseCallPosition(id: string): RegExpExecArray | null {
    const start = /@L(\d+):C(\d+)/g;
    const segment = /~L\d+:C\d+/y;
    let m: RegExpExecArray | null;
    while ((m = start.exec(id))) {
        let end = m.index + m[0].length;
        for (;;) {
            segment.lastIndex = end;
            const seg = segment.exec(id);
            if (!seg) break;
            end += seg[0].length;
        }
        if (end === id.length) { (m as any)[3] = undefined; return m; }
        if (id[end] === "@" && end + 1 < id.length && !/[\n\r\u2028\u2029]/.test(id.slice(end + 1))) {
            m[3] = id.slice(end + 1);
            return m;
        }
        start.lastIndex = m.index + 1;
    }
    return null;
}

/** TradingView's RE10041; `typeName` is the na object's declared type when the transpiler knows it. */
function naFieldError(name: string, typeName?: string): Error {
    return new Error(`Cannot access the '${typeName ? typeName + "." : ""}${name}' field of an undefined object. The object is 'na'.`);
}

function plainValue(v: any): any {
    if (v instanceof Series) return v.valueOf();
    if (Array.isArray(v)) return v.map(plainValue);
    if (typeof v === "function") {
        const unwrapped = v.valueOf();
        return typeof unwrapped === "function" ? undefined : unwrapped;
    }
    return v;
}

/**
 * A drawing with its own copy of `props`: one level deep, and the cells of a
 * table (a Map of records), which is as deep as any drawing's props go. Cost
 * is one small object per live drawing (at most ~50 of each kind) per snapshot.
 */
function cloneDrawing(d: Drawing): Drawing {
    const props: Record<string, any> = { ...d.props };
    for (const k in props) {
        const v = props[k];
        if (v instanceof Map) props[k] = new Map([...v].map(([ck, cv]) => [ck, cv && typeof cv === "object" ? { ...cv } : cv]));
        else if (Array.isArray(v)) props[k] = v.slice();
    }
    return { ...d, props };
}

export interface Drawing {
    id: string;
    kind: 'line' | 'label' | 'box' | 'table' | 'polyline' | 'linefill';
    /** The bar the drawing was created on. */
    bar: number;
    props: Record<string, any>;
    /**
     * Drawn by an imported library's own top-level code (its demo). It exists for
     * the library's reads and writes, but TradingView never shows it in the
     * importing script and it does not count against max_*_count.
     */
    libraryDemo?: boolean;
}

/**
 * One observation of a non-price series — a dividend, a quarterly figure.
 *
 * These are EVENTS, not bars: a value is published on one date and stands until
 * the next, so a request reads as a step function over its samples rather than
 * as one value per bar.
 */
export interface RequestSample {
    /** UNIX ms. The value applies to this bar and every later one until the next sample. */
    time: number;
    value: number;
}

/** A higher-timeframe candle supplied for `security()` evaluation (P1). */
export interface SecurityCandle {
    time: number; open: number; high: number; low: number; close: number; volume: number;
    /**
     * When the bar closes, if the host knows it. A stock's hourly and daily bars end
     * where the SESSION ends, not on a clock boundary (the last hourly bar of a
     * 09:30-16:00 session is 15:30-16:00); without it the end is the calendar's.
     * `request.security` closes a bar with the chart bar that ends it, so a host
     * with a session calendar should give this (TradingView's `time_close`).
     */
    closeTime?: number;
}


/** The marker `heikinashi()` puts on a symbol; see stdlib/chart.ts. */
const HEIKINASHI = "heikinashi:";

/**
 * Heikin-Ashi transform.
 *
 *   haClose = (O + H + L + C) / 4
 *   haOpen  = (previous haOpen + previous haClose) / 2   — seeded (O + C) / 2
 *   haHigh  = max(H, haOpen, haClose)
 *   haLow   = min(L, haOpen, haClose)
 *
 * haOpen is RECURSIVE, so the series must be built forward from the first
 * candle; taking a window in isolation gives different numbers.
 */
class HeikinAshiSeries {
    readonly out: SecurityCandle[] = [];
    private src: SecurityCandle[] | null = null;

    /**
     * The transform of `candles`, built forward from where it last stopped. The
     * last candle is always done again: it may have been re-ticked, or it is
     * the forming candle of a derived series. A different array, or a shorter
     * one, is another series and starts over.
     */
    of(candles: SecurityCandle[]): SecurityCandle[] {
        const out = this.out;
        if (candles !== this.src || candles.length < out.length) { out.length = 0; this.src = candles; }
        let i = Math.max(0, out.length - 1);
        out.length = i;
        for (; i < candles.length; i++) {
            const c = candles[i];
            const prev = out[i - 1];
            const haClose = (c.open + c.high + c.low + c.close) / 4;
            const haOpen = prev && Number.isFinite(prev.open) && Number.isFinite(prev.close)
                ? (prev.open + prev.close) / 2
                : (c.open + c.close) / 2;
            out.push({
                time: c.time,
                open: haOpen,
                high: Math.max(c.high, haOpen, haClose),
                low: Math.min(c.low, haOpen, haClose),
                close: haClose,
                volume: c.volume,
            });
        }
        return out;
    }
}

/**
 * The stack of call ids being executed, with the joined key of every depth
 * kept as it moves.
 *
 * A call site's key was rebuilt by joining the whole stack on every call,
 * which was a tenth of a run's time. The keys are interned, so each is one
 * string whose hash is computed once. A built-in that names a frame of its own
 * (`ta.ts` pushes "rsi_gain" and the like) pushes through the same methods.
 */
class CallStack {
    private ids: string[] = [];
    /** `keys[i]` is the first `i + 1` ids joined with "/". */
    readonly keys: string[] = [];
    private intern: Map<string, Map<string, string>> = new Map();

    get length(): number { return this.ids.length; }
    /** The innermost id. */
    get top(): string | undefined { return this.ids[this.ids.length - 1]; }
    /** The outermost id. */
    get bottom(): string | undefined { return this.ids[0]; }
    /** The whole stack joined with "/", "" when empty. */
    get path(): string { return this.keys.length > 0 ? this.keys[this.keys.length - 1] : ""; }

    /** Returns the new path. */
    push(id: string): string {
        const parent = this.path;
        let children = this.intern.get(parent);
        if (!children) this.intern.set(parent, children = new Map());
        let key = children.get(id);
        if (key === undefined) children.set(id, key = parent ? `${parent}/${id}` : id);
        this.ids.push(id);
        this.keys.push(key);
        return key;
    }

    pop(): void {
        this.ids.pop();
        this.keys.pop();
    }

    join(sep: string): string { return this.ids.join(sep); }
    [Symbol.iterator](): Iterator<string> { return this.ids[Symbol.iterator](); }
}

const INPUT_IDS: string[] = [];

/** A value that cannot change under the same identity: not an object, not a Series. */
function isPlainInput(v: any): boolean {
    const t = typeof v;
    return t !== "function" && (t !== "object" || v === null);
}

/** The arguments of two `input()` calls are the same plain values. */
function sameInputArgs(a: Record<string, any>, b: Record<string, any>): boolean {
    let count = 0;
    for (const k in b) {
        count++;
        const x = a[k], y = b[k];
        if (x === y) { if (!isPlainInput(x)) return false; continue; }
        if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
        for (let i = 0; i < x.length; i++) if (x[i] !== y[i] || !isPlainInput(x[i])) return false;
    }
    for (const _ in a) count--;
    return count === 0;
}

/** The keyword names of a call that passed none. Never mutated. */
const EMPTY_NAMES: Set<string> = new Set();

/** The built-in series every context registers; their history stays bar-indexed everywhere. */
const BASE_SERIES: Set<string> = new Set(
    ["open", "high", "low", "close", "volume", "time", "bar_index"].map((n) => `opsv2_${n}`),
);
/** Built-ins a v4+ function body reads by bar, not per call site (`Context.isCallSiteBuiltin`). */
const BAR_SERIES: Set<string> = new Set(["open", "high", "low", "close", "volume", "time"]);
/** ...and, from v5, these too. */
const V5_BAR_SERIES: Set<string> = new Set(["hl2", "hlc3", "ohlc4", "hlcc4", "time_close"]);

export class Context {
    // 1. Internal Execution State (Private)
    protected callStack: CallStack = new CallStack();

    /** What a call id says about itself, which never changes: its name and whether it is a user frame. */
    private callIds: Map<string, { fname: string; userFrame: boolean; entry: any; resolved: boolean; plan?: { keys: string[]; indices: number[]; named: Set<string> } }> = new Map();


    /**
     * Keyword arguments passed to a built-in whose signature does not name them.
     *
     * `<function>(<argument>)`, deduplicated. Empty is the only acceptable
     * value: a name Pine accepts and this engine does not model is a gap, and a
     * silently dropped argument is the worst shape one can take — the script
     * runs, and does something other than what it says.
     */
    public droppedArguments: Set<string> = new Set();

    /**
     * The series NAMESPACE of the user-function frame currently executing.
     *
     * Empty at script scope, and `<call id>|` inside a user function — nested
     * one level per frame, so a function called from two places has two
     * namespaces and a function called from inside another has one per outer
     * frame.
     *
     * ── Why this exists ─────────────────────────────────────────────────────
     *
     * "each function call has its own instance of the series variables" is how
     * Pine works, and this engine gave every call site ONE instance:
     *
     *     f() =>
     *         var c = 0
     *         c := c + 1
     *         c
     *     a = f()
     *     b = f()
     *
     * yielded a = 1,3,5 and b = 2,4,6, where TradingView gives 1,2,3 for both.
     * Both calls advanced the same counter. The same held for every function
     * local, not just `var` ones: `t = close * 2` inside a function was one
     * series shared by every caller, so a function's HISTORY (`t[1]`) mixed the
     * call sites together.
     *
     * The emitter already qualifies a local's name by its FUNCTION, which stops
     * two different functions from colliding. This is the other half: two calls
     * of the SAME function are two variables too.
     */
    private seriesScope = "";
    private seriesScopes: string[] = [];
    /** Which user-function CALL is running: a fresh number per call, 0 at script scope. */
    private frameSeq = 0;
    private frameSeqs: number[] = [];
    private frameSeqCounter = 0;
    /** The series the running user call was handed as arguments: a parameter's history stays bar-indexed. */
    private argSeries: any[] = [];
    private frameArgs: any[][] = [];
    /** The running user function's parameter names (its `__params`), to tell `p[n]` on a parameter from `close[n]`. */
    private paramNames: string[] | null = null;
    private frameParamNames: (string[] | null)[] = [];
    /**
     * The running call's per-call-site history records, by series (`callSiteRecord`): null for a series read by bar.
     * Made on the call's first `[]` and dropped when it returns, so the record's key and the rule that picks it are
     * worked out once per call and series, not on every read (PR #46 review: a 21-step loop of `bar_index[i]` in a
     * function ran 1.8x slower).
     */
    private siteRecs: Map<any, any> | null = null;
    private frameSiteRecs: (Map<any, any> | null)[] = [];

    /** Is code at script scope running (no user function's frame around it)? */
    public atScriptScope(): boolean {
        return this.seriesScope === "";
    }

    /** A series key in the frame that is running — the plain name at script scope. */
    private scoped(name: string): string {
        return this.seriesScope + name;
    }
    private states: Map<string, any> = new Map();
    // Committed baseline for the forming live bar (P3). Null outside live ticks.
    private committedSnapshot: RuntimeSnapshot | null = null;
    /** A forming bar is being re-ticked: its series are rolled back to the point `committedSnapshot` took. */
    public get isForming(): boolean { return this.committedSnapshot !== null; }

    // 2. Series Registry
    // Key = Variable Name (e.g. "opsv2_close", "opsv2_myVar")
    public vars: Map<string, Series> = new Map(); // Changed to public so the runner can extract them!

    // 3. Market Data (Public primitives for internal engine use)
    public time: number = 0;
    public open: number = 0;
    public high: number = 0;
    public low: number = 0;
    public close: number = 0;
    public volume: number = 0;

    // 4. Engine State (Public)
    public currentBarIndex: number = 0;

    /**
     * The chart's timeframe, as Pine spells it: "1", "5", "60", "D", "W", "M".
     *
     * Read by `period` / `interval` in stdlib/chart.ts. A script that branches
     * on the chart timeframe (a very common pattern in session and pivot
     * indicators) computes different numbers depending on this, so a host that
     * runs intraday data MUST set it — the default is the daily bars this
     * repo's sample dataset uses, not a claim about the data supplied.
     */
    public resolution: string = "D";

    /** The chart's symbol, as `tickerid` / `ticker` report it. */
    public symbol: string = "SYMBOL";

    /**
     * The instrument's minimum price increment, read by `math.round_to_mintick`.
     *
     * A property of the SYMBOL, so a host that charts anything other than the
     * sample dataset must set it. The default is the two-decimal tick of a
     * typical equity, which is a starting point rather than a claim about the
     * data supplied — the same stance `resolution` takes above.
     */
    public mintick: number = 0.01;

    /**
     * The rest of what a script can ask about its instrument — the `syminfo.*`
     * family added at v4.
     *
     * ── Why these are host-declared, with stated defaults ───────────────────
     *
     * None of it is derivable from OHLCV bars. A CSV of prices does not say
     * which exchange listed them, what currency they are quoted in, or which
     * time zone the session runs in. So each is a field the host sets, and each
     * default below is a CHOICE that a script can act on:
     *
     *   `syminfo.type == "crypto"` selects a different pivot window in a large
     *   share of published indicators, and `syminfo.currency` appears directly
     *   in position-sizing arithmetic.
     *
     * Left unset, a script gets the defaults — a US equity quoted in USD on a
     * one-cent tick — which is exactly what this repo's sample dataset is. That
     * is a starting point, not a claim about whatever data a host supplies.
     *
     * Two are DERIVED rather than stored, because Pine defines them in terms of
     * the ticker id: `syminfo.prefix` and `syminfo.ticker` are the two halves
     * of `EXCHANGE:SYMBOL`. Storing them separately would let them drift out of
     * step with the symbol they describe.
     */
    public currency: string = "USD";
    public basecurrency: string = "";
    public description: string = "";
    public symbolType: string = "stock";
    public symbolRoot: string = "";
    public timezone: string = "UTC";
    public pointvalue: number = 1;
    public sessionSpec: string = "regular";
    /** `syminfo.session` of a requested ticker built with a session (`ticker.new(..., session.extended)`). */
    public sessionType: string | undefined;

    // v6 additions. The defaults are those of the same US equity the rest
    // assume: whole shares, no ISIN on record, not a continuous future.
    public mincontract: number = 1;
    /** True once the host supplied `mincontract`; only then are order quantities floored to it. */
    public mincontractSupplied: boolean = false;
    public isin: string = "";
    public currentContract: string | null = null;
    /** CFTC code of a futures symbol (`syminfo.cftc_code`); na when the host declares none. */
    public cftcCode: string | null = null;

    /** The live quote, for `bid` / `ask` (v6). Not in an OHLCV bar. */
    public bid: number = NaN;
    public ask: number = NaN;

    /**
     * Volume at price, per bar, for `request.footprint()` (v6). Keyed by bar
     * open time. `null` until a host supplies any — see getFootprintLevels.
     */
    private footprints: Map<number, FootprintLevel[]> | null = null;

    /** Supplies footprint data: for each bar, its volume per price level. */
    public provideFootprints(bars: ReadonlyArray<{ time: number; levels: FootprintLevel[] }>): void {
        this.footprints ??= new Map();
        for (const b of bars) this.footprints.set(Number(b.time), b.levels);
    }

    /**
     * This bar's levels, `null` when the host has none for it, and a refusal
     * when the host has supplied no footprints at all — the `request.*` rule:
     * a series this engine cannot fetch is asked for, not silently `na`.
     */
    public getFootprintLevels(): FootprintLevel[] | null {
        if (this.footprints === null) {
            throw new Error(
                "request.footprint: no footprint data was supplied. This engine " +
                "cannot fetch volume at price — provide it with ctx.provideFootprints(bars).",
            );
        }
        return this.footprints.get(this.time) ?? null;
    }

    /** The source location of the one `request.footprint()` call, once seen. */
    private footprintSite: string | null = null;

    /**
     * "Scripts can make only one request.footprint() call. Multiple calls
     * cause a runtime error." A CALL is a place in the source: the innermost
     * call id, which carries its location. Counting executions instead
     * rejected one call inside a `for` loop on the first bar.
     */
    public countFootprintRequest(): void {
        const site = this.callStack.top ?? "";
        if (this.footprintSite === null) this.footprintSite = site;
        else if (this.footprintSite !== site) {
            throw new Error("request.footprint: a script can make only one request.footprint() call.");
        }
    }

    /** Declares the current bid and ask. See `bid` in stdlib/v6_members.ts. */
    public provideQuote(quote: { bid?: number; ask?: number }): void {
        if (quote.bid !== undefined) this.bid = Number(quote.bid);
        if (quote.ask !== undefined) this.ask = Number(quote.ask);
    }

    /** Declares the instrument's metadata. Every field is optional. */
    public provideSymbolInfo(info: {
        symbol?: string; mintick?: number; currency?: string; basecurrency?: string;
        description?: string; type?: string; root?: string; timezone?: string;
        pointvalue?: number; session?: string;
        mincontract?: number; isin?: string; current_contract?: string; cftc_code?: string;
    }): void {
        if (info.cftc_code !== undefined) this.cftcCode = String(info.cftc_code);
        if (info.mincontract !== undefined) { this.mincontract = Number(info.mincontract); this.mincontractSupplied = true; }
        if (info.isin !== undefined) this.isin = String(info.isin);
        if (info.current_contract !== undefined) this.currentContract = String(info.current_contract);
        if (info.symbol !== undefined) this.symbol = String(info.symbol);
        if (info.mintick !== undefined) this.mintick = Number(info.mintick);
        if (info.currency !== undefined) this.currency = String(info.currency);
        if (info.basecurrency !== undefined) this.basecurrency = String(info.basecurrency);
        if (info.description !== undefined) this.description = String(info.description);
        if (info.type !== undefined) this.symbolType = String(info.type);
        if (info.root !== undefined) this.symbolRoot = String(info.root);
        if (info.timezone !== undefined) this.timezone = String(info.timezone);
        if (info.pointvalue !== undefined) this.pointvalue = Number(info.pointvalue);
        if (info.session !== undefined) this.sessionSpec = String(info.session);
    }

    /**
     * How many bars the host is going to feed, and when the last one opens.
     *
     * ── Why the host has to say ─────────────────────────────────────────────
     *
     * `last_bar_index` and `last_bar_time` (v5, December 2021) are documented
     * as "known at the beginning of the script's calculation" — on bar 1 a
     * script can already ask how far the dataset runs, which is how the common
     * `bar_index == last_bar_index - 1` idiom works at all.
     *
     * This engine streams bars: `setBar` is called one at a time and the
     * Context has no way to know how many more are coming. Only the caller
     * knows, so the caller declares it. `mock_run` reads it off the CSV; the
     * session API takes it from the candle array it was handed.
     *
     * ── When it is not declared ─────────────────────────────────────────────
     *
     * The fallback is the highest bar seen SO FAR, which is correct on the last
     * bar and an underestimate before it. That is a real divergence from
     * TradingView rather than a hidden approximation, and it is why
     * `provideDatasetExtent` exists: a host that can be exact should be.
     */
    public datasetSize: number | null = null;
    public datasetLastTime: number | null = null;

    /** Declare the extent of the run before the first bar. */
    public provideDatasetExtent(barCount: number, lastBarTime?: number): void {
        this.datasetSize = Number.isFinite(barCount) && barCount > 0 ? Math.trunc(barCount) : null;
        this.datasetLastTime = lastBarTime != null && Number.isFinite(lastBarTime)
            ? Number(lastBarTime) : null;
    }

    /** Bar index of the last bar in the dataset — `last_bar_index`. */
    public get lastBarIndex(): number {
        return this.datasetSize != null ? this.datasetSize - 1 : this.currentBarIndex;
    }

    /**
     * Is the script executing on the dataset's final bar — `barstate.islast`?
     *
     * Derived, not stored. `is_last` is written only by `applyTick`, which is
     * the LIVE path, so on a purely historical run nothing ever set it and
     * `barstate.islast` was false on every bar including the last one. That
     * silently broke the commonest idiom in Pine — `if barstate.islast` is how
     * every dashboard table, summary label and end-of-chart drawing is guarded,
     * and all of them simply never ran.
     *
     * The extent is known: `runHistory` declares it before the first bar. So
     * the answer is the comparison, with the live flag kept as an override for
     * the realtime bar, which is last by definition however long the dataset is.
     */
    public get onLastBar(): boolean {
        if (this.is_last) return true;
        return this.datasetSize != null && this.currentBarIndex === this.datasetSize - 1;
    }

    /**
     * How many bars at the END of the run the host marks REALTIME.
     *
     * ── Why the host has to say ─────────────────────────────────────────────
     *
     * `barstate.islastconfirmedhistory` is "true if the script is executing on
     * the dataset's last bar when the market is closed, or on the bar
     * immediately preceding the realtime bar if the market is open". The second
     * reading needs to be answered ON that preceding bar — one bar before the
     * realtime flag arrives — so it cannot be inferred from `is_realtime`, which
     * the host sets bar by bar.
     *
     * The same shape as `provideDatasetExtent` above, and for the same reason:
     * only the caller knows how its run ends. Zero — no realtime bar, the whole
     * dataset is settled history — is the default, because a host that says
     * nothing is replaying closed bars. Every harness in this repository that
     * models an open market (`is_realtime = is_last`) sets it to 1.
     *
     * Getting this wrong is silent: with a realtime bar unaccounted for, the
     * guard fires on NO bar at all, and the twenty-nine documentation examples
     * that draw their labels and tables under it drew nothing.
     */
    public realtimeBars: number = 0;

    /**
     * In a requested context: the open times of its bar that holds the chart's last bar, and of the last one that
     * is settled history (the one before, when the chart has a realtime bar). `barstate.islast` and
     * `islastconfirmedhistory` read them there (see mtf.ts).
     */
    public securityTail: { last: number; confirmed: number } | undefined = undefined;

    /** Bar index of the last bar the script may treat as settled history. */
    public get lastConfirmedHistoryIndex(): number {
        return this.lastBarIndex - this.realtimeBars;
    }

    /** Opening time of the last bar in the dataset — `last_bar_time`. */
    public get lastBarTime(): number {
        return this.datasetLastTime != null ? this.datasetLastTime : this.time;
    }

    /**
     * The chart's background colour — what `chart.bg_color` returns.
     *
     * "chart.bg_color returns the color of the chart's background from the
     *  'Chart settings/Appearance/Background' field."
     *
     * There is no chart here, so the host declares it. The default is
     * TradingView's own light-theme background, `#ffffff`, which is a CHOICE
     * and not a fact about the run — a script that draws its own dark
     * dashboard will get black text out of `chart.fg_color` unless the host
     * says otherwise. That is why the setter exists.
     */
    public chartBgColor: string = "#ffffff";

    /** Declares the chart's background colour, for `chart.bg_color`. */
    public provideChartBackground(color: string): void {
        this.chartBgColor = String(color);
    }

    /**
     * The first and last VISIBLE bar times — `chart.left_visible_bar_time` and
     * `chart.right_visible_bar_time`.
     *
     * "chart.left_visible_bar_time returns the time of the leftmost bar
     *  currently visible on the chart."
     *
     * Visibility is a property of a viewport, and this engine has none: it runs
     * every bar it is given. So the visible range defaults to the WHOLE
     * dataset, which is what a script scanning "the bars on screen" would see
     * if the user had zoomed all the way out.
     *
     * Stated rather than hidden, because it changes results: a script that
     * counts bars between the two, or anchors a VWAP to the left edge, gets the
     * full history here and a window on TradingView. A host that knows the
     * viewport should declare it.
     */
    public visibleRange: { left: number; right: number } | null = null;

    /** Declares the visible bar range, in milliseconds. */
    public provideVisibleRange(leftTime: number, rightTime: number): void {
        this.visibleRange = { left: Number(leftTime), right: Number(rightTime) };
    }

    /** Opening time of the leftmost visible bar. */
    public get leftVisibleBarTime(): number {
        return this.visibleRange ? this.visibleRange.left : this.firstBarTime;
    }

    /** Opening time of the rightmost visible bar. */
    public get rightVisibleBarTime(): number {
        return this.visibleRange ? this.visibleRange.right : this.lastBarTime;
    }

    /**
     * Opening time of the FIRST bar seen, or 0 before any bar.
     *
     * Recorded on the first `setBar` rather than derived, because the Context
     * is fed one bar at a time and nothing else remembers where the run began.
     */
    public firstBarTime: number = 0;

    /**
     * Lines emitted by `log.info` / `log.warning` / `log.error` (v5).
     *
     * Kept on the Context rather than written to the console because they are
     * OUTPUT: scripts/common/make-log-harness.ts generates harnesses whose entire
     * result is a log line per bar, and a host has to be able to read them back
     * to reproduce locally what TradingView's Pine Logs pane shows.
     */
    public logs: LogEntry[] = [];

    /**
     * Alerts fired, in order (see `AlertEntry`). A realtime bar re-executes on
     * every tick after rolling back, so `applyTick` drops what the previous
     * execution of the forming bar fired: no bar's alerts are listed twice.
     */
    public alerts: AlertEntry[] = [];

    /**
     * Every `alertcondition()` the script declares, by title, in source order of
     * first call. Recorded on each call whatever the condition's value, so a
     * script whose conditions never fire still declares them.
     */
    public alertConditions: Map<string, AlertConditionDecl> = new Map();

    /**
     * Index into `alerts` where the current execution's alerts begin. Set by
     * `applyTick`; `alerts.slice(alertsExecStart)` is what the latest realtime
     * execution fired (what `Session.tick` / `commit` return).
     */
    public alertsExecStart = 0;

    /**
     * Wall-clock time reported by `timenow`, in ms.
     *
     * Settable so a backtest or replay is reproducible — reading Date.now()
     * inside the script would make two runs of the same data disagree.
     */
    public now: number = Date.now();

    public plots: Map<string, (PlotData | null)[]> = new Map();
    public fills: Map<string, (FillData | null)[]> = new Map();

    /**
     * v4 drawing objects — line, label, box, table — keyed by their generated id.
     *
     * A Map rather than an array so `line.delete(id)` is O(1) and ids stay
     * stable, which is what a host needs to diff one bar's drawings against the
     * next instead of re-rendering everything.
     *
     * These do NOT feed `plots`: a drawing is not a per-bar value, it is an
     * object with a lifetime. Nothing in the golden-parity suite reads them —
     * TradingView's exported chart data does not include drawings either.
     */
    public drawings: Map<string, Drawing> = new Map();
    private drawingCounter: number = 0;
    /** Ids of drawings deleted by the script or evicted by the cap: `na()` is true for them (see isGoneDrawingId). */
    private goneDrawings = new Set<string>();

    /** Live ids per kind, oldest first, so the cap below can evict in O(1). */
    private drawingOrder: Map<Drawing["kind"], string[]> = new Map();

    /**
     * How many drawings of each kind survive, and when the rest are deleted.
     *
     * The limit is the script's own: `max_lines_count`, `max_labels_count`,
     * `max_boxes_count` and `max_polylines_count` on `indicator()` /
     * `study()` / `strategy()`, each defaulting to 50 (`declareScript` applies
     * them). Linefills are fixed at 50. Tables are absent deliberately: Pine
     * limits them by POSITION (one per slot), not by count, so an eviction rule
     * would be the wrong shape.
     *
     * ── The rule, as TradingView applies it ─────────────────────────────────
     *
     * It does NOT hold the count at `limit`. Drawings pile up past the limit
     * and are then cut back in one go: when creating a drawing makes the live
     * count of that kind exceed `limit + 5`, the oldest are deleted until the
     * count equals `limit`. It happens at the creation itself, so it also
     * happens in the middle of one bar's execution.
     *
     * Measured with conformance/v5/parity/probe_drawing_limits.pine:
     *
     *   limit 10, one line per bar   the count after each bar goes
     *                                1, 2, ... 15, then 10, 11 ... 15, 10, ...
     *   limit 10, 30 labels in one   the same sawtooth, per label.new
     *   execution
     *   limit 500, 1003 lines        505 remain, the newest 505
     *     (harness_trader_club)
     *
     * Log: conformance/v5/parity/probe_drawing_limits.BTCUSDT.5.csv. Only
     * limits 10 and 500 were measured; the +5 slack is assumed to be constant
     * in between and at the default of 50.
     *
     * Without any cap, `label.new` on every bar of a 6,000-bar chart retains
     * 6,000 records here while TradingView shows about 50, so a script that
     * reads its own drawings back diverges, and memory grows without bound on
     * exactly the scripts most likely to be long-running.
     */
    private drawingLimits: Partial<Record<Drawing["kind"], number>> = {
        line: 50,
        label: 50,
        box: 50,
        // Pine's default is 50 drawings of each kind, raised by
        // `max_polylines_count` and friends on the declaration statement.
        polyline: 50,
        // Linefills follow `max_lines_count` (declaration, below), default 50: TradingView probes
        // t09 (max_lines_count = 100: 101 linefills kept) and t10 (no argument: 50), and the
        // popular-author batch 2026-11-21 (500 declared, 1225 created, the count saws 500..505).
        linefill: 50,
    };

    /**
     * Is an imported library's own top-level code running (its demo), with no frame
     * of the importing script around it? The outermost call id then carries the
     * import's location tag (`table.new@L310:C4@VC`).
     */
    public inLibraryTopLevel(): boolean {
        return /@L\d+:C\d+@/.test(this.callStack.bottom ?? "");
    }

    /**
     * TradingView's limits on an x placed by bar index, checked when a drawing is created or moved:
     * RE10020 "Objects positioned using xloc.bar_index cannot be drawn further than 500 bars into the
     * future." and RE10026 "Bar index value of the `x1` argument (97) in `line.new()` is too far from
     * the current bar index. Try using `time` instead." (more than 10000 bars back: captures at
     * bar 10098 / x 97, bar 16691 / x 6690 error; none closer).
     */
    public checkDrawingX(kind: string, props: Record<string, any>, method: string, only?: string[]): void {
        // Only on the chart's own bars: a requested context (runInContext) counts its own bars.
        if (props.xloc !== "bar_index" || this.main) return;
        const keys = only ?? (kind === "line" ? ["x1", "x2"] : kind === "label" ? ["x"] : kind === "box" ? ["left", "right"] : []);
        const ARG: Record<string, string> = { x1: "x1", x2: "x2", x: "x", left: "left", right: "right" };
        for (const k of keys) {
            const x = props[k];
            if (typeof x !== "number" || !Number.isFinite(x)) continue;
            // Measured from the chart's LAST bar, not the current one (probes vprobe-errorsE: a line 501
            // bars ahead of bar 100 runs clean; on the last bar it is RE10020).
            if (x - this.lastBarIndex > 500)
                throw new Error("Objects positioned using xloc.bar_index cannot be drawn further than 500 bars into the future.");
            if (this.currentBarIndex - x > 10000)
                throw new Error(`Bar index value of the \`${ARG[k]}\` argument (${x}) in \`${method}()\` is too far from the current bar index. Try using \`time\` instead.`);
        }
    }

    /** Depth of imported-library top-level code being run: its drawings are not kept (see `muteDrawings`). */
    private mutedDrawings = 0;

    /**
     * An imported library's top-level code (not its exported functions) runs between `muteDrawings(1)` and
     * `muteDrawings(-1)`: a drawing it makes gets an id but is never registered, like one the cap has evicted.
     */
    public muteDrawings(delta: number): void {
        this.mutedDrawings = Math.max(0, this.mutedDrawings + delta);
    }

    /** The lines of every linefill the script deleted, by linefill id. */
    public readonly deletedLinefills = new Map<string, { line1: any; line2: any }>();

    /** Registers a drawing and returns its id, evicting the oldest past the cap. */
    public newDrawing(kind: Drawing["kind"], props: Record<string, any>): string {
        this.checkDrawingX(kind, props, `${kind}.new`);
        const id = `${kind}_${this.drawingCounter++}`;
        // An imported library's top-level code (no frame of the importing script
        // around it: the outermost call id carries the import's location tag).
        if (this.inLibraryTopLevel()) {
            this.drawings.set(id, { id, kind, bar: this.currentBarIndex, props, libraryDemo: true });
            return id;
        }
        if (this.mutedDrawings > 0) return id;
        this.drawings.set(id, { id, kind, bar: this.currentBarIndex, props });

        const order = this.drawingOrder.get(kind) ?? [];
        order.push(id);
        this.drawingOrder.set(kind, order);

        const limit = this.drawingLimits[kind];
        if (limit !== undefined && order.length > limit + 5) this.evictDrawings(order, limit);

        return id;
    }

    /**
     * Who goes when a kind passes `limit + 5`.
     *
     * Measured on TradingView (dev-docs/tv-parity/_probes/version-scope/
     * v6-gc-order-1, -2, -3 and v5-gc-order, limit 10; golden test
     * tests/v6/runtime/drawing_eviction_tv.test.ts; _probes/r2d-2026-12 gc2, gc3, gc4):
     *
     *   - A drawing a `var` / `varip` variable holds RIGHT NOW is never
     *     evicted. One held only inside an array is not protected (v4 too:
     *     gc-var-v4). UDT fields, maps and plain variables were not probed
     *     and are treated as not protected.
     *   - On a historical bar the oldest unprotected drawings go, whatever bar
     *     they were drawn on, until the count is `limit`.
     *   - On the live bar, its load pass included, a pass first removes
     *     unprotected drawings from EARLIER bars, oldest first, and stops
     *     there, even with the count still above `limit`. Only a pass that
     *     finds no such drawing removes the current bar's own, oldest first,
     *     down to `limit`. 61 lines a bar at limit 50: after each line.new the
     *     live bar logs ...,54,55,50,51,52,53,54,55,54,55,50,... and ends with
     *     its newest 55, in the load pass (isrealtime false) as on the ticks,
     *     v4, v5 and v6 alike (gc2-n61-v6, gc2-n61-v5, gc2-n61-v4).
     */
    private evictDrawings(order: string[], limit: number): void {
        const protectedIds = this.varHeldDrawings();
        const evict = (candidate: (d: Drawing) => boolean, stopAtLimit: boolean): boolean => {
            let removed = false;
            for (let i = 0; i < order.length && (!stopAtLimit || order.length > limit);) {
                const d = this.drawings.get(order[i]);
                if (d && (protectedIds.has(d.id) || !candidate(d))) { i++; continue; }
                this.drawings.delete(order[i]);
                this.goneDrawings.add(order[i]);
                order.splice(i, 1);
                removed = true;
            }
            return removed;
        };
        if (this.is_realtime || this.load_pass) {
            const now = this.currentBarIndex;
            if (evict(d => d.bar < now, true)) return;
        }
        evict(() => true, true);
    }

    /** Ids of drawings that a `var` / `varip` variable holds at this moment, in any frame. */
    private varHeldDrawings(): Set<string> {
        const held = new Set<string>();
        for (const name of this.varSeries) {
            const v = this.vars.get(name)?.valueOf();
            if (typeof v === "string" && this.drawings.has(v)) held.add(v);
        }
        return held;
    }

    /**
     * Is `v` the id of a drawing this script made that is gone now: deleted by the script (or by the
     * cap)? `na()` is true for such an id on TradingView: `line.delete(l)` then `if na(l)` makes a new
     * line (probe r4e6-2026-12 q3_delna_v4..v6: lines, labels and boxes). Only ids that were really
     * removed count: a plain string that merely looks like one is not na (`na("label_0")` is false,
     * probe r4rev-2026-12 c_str_v5/v6).
     */
    public isGoneDrawingId(v: unknown): boolean {
        return typeof v === "string" && this.goneDrawings.has(v) && !this.drawings.has(v);
    }

    /**
     * Removes a drawing, keeping the eviction queue in step.
     *
     * Deleting straight out of `drawings` would leave the id in `drawingOrder`,
     * so the next eviction would shift off a dead id, delete nothing, and let
     * the live count sit above the cap indefinitely.
     */
    public deleteDrawing(id: any): void {
        const key = String(id instanceof Series ? id.valueOf() : id);
        const drawing = this.drawings.get(key);
        if (!drawing) {
            // A line the garbage collector already removed: its linefills still go (TradingView probe
            // vprobe-drawings2-2026-12 lfz_v5/v6).
            if (/^line_\d+$/.test(key)) {
                for (const [fillId, fill] of [...this.drawings]) {
                    if (fill.kind === "linefill"
                        && (String(fill.props.line1) === key || String(fill.props.line2) === key)) {
                        this.deleteDrawing(fillId);
                    }
                }
            }
            return;
        }

        this.drawings.delete(key);
        this.goneDrawings.add(key);
        // A deleted linefill still answers get_line1/get_line2 (TradingView probe vprobe-drawings-2026-12 lfdel_v5/v6).
        if (drawing.kind === "linefill") this.deletedLinefills.set(key, { line1: drawing.props.line1, line2: drawing.props.line2 });
        const order = this.drawingOrder.get(drawing.kind);
        if (order) {
            const at = order.indexOf(key);
            if (at >= 0) order.splice(at, 1);
        }

        // A linefill is the space between two lines: delete one and every fill
        // attached to it goes too (TradingView capture, popular-author batch
        // 2026-11-21).
        if (drawing.kind === "line") {
            for (const [fillId, fill] of [...this.drawings]) {
                if (fill.kind === "linefill"
                    && (String(fill.props.line1) === key || String(fill.props.line2) === key)) {
                    this.deleteDrawing(fillId);
                }
            }
        }
    }

    // --- v5 user-defined types and method-call syntax ---------------------
    //
    // Lives on the shared base for the same reason `var_def` does: the runtime
    // is one implementation across versions by design
    // (docs/common/ARCHITECTURE.md ("Design rules")), and only V5ToJsVisitor can
    // emit a call to any of it — no earlier version has a `type` keyword or the
    // `receiver.method()` form to reach it with.

    /**
     * Reads a field off a user-defined-type instance.
     *
     * Unwraps a Series first: a UDT instance held in a variable is wrapped by
     * `ctx.new_var` exactly as a number is, so `p.x` reaches this with the
     * wrapper rather than the object.
     *
     * A read through `na` is a runtime error, as on TradingView (RE10041, probes b9_* of
     * vprobe-open-2026-12). A missing field of a real object gives `na`: Pine's type
     * checker catches a misspelt field at COMPILE time and this engine does not model
     * field types.
     */
    public field(target: any, name: string, typeName?: string): any {
        const o = target instanceof Series ? target.valueOf() : target;
        if (o === null || o === undefined || typeof o !== "object") {
            // An imported library's own top-level code (its demo) does not stop the importing script: TradingView
            // ran a script importing RezzoRedPriest/signalLib_yashgode9/1, whose top level reads `zee1.time` of
            // an na point on the first bar (3565050c, d92bb85b; see `runtime.error`, which is muted there too).
            if (this.mutedDrawings > 0) return NaN;
            throw naFieldError(name, typeName);
        }
        const v = (o as any)[name];
        return v === undefined ? NaN : v;
    }

    /**
     * Writes a field on a user-defined-type instance, and returns the value.
     *
     * Writing through `na` is an ERROR, unlike reading. `p.x := 1` when `p` has
     * never been constructed cannot mean anything, and silently discarding the
     * write would leave a script that looks like it is accumulating state and
     * is not — the failure this engine exists to prevent.
     */
    /**
     * The value a UDT field stores: a series argument's value on this bar.
     *
     * `Item.new(bx, bar_index, t)` with `box bx = box.new(…)` and `float t =
     * high` hands the constructor SERIES -- the variables' wrappers -- and an
     * object that kept the wrapper would read whatever the variable holds on
     * the bar it is READ, not the one it was built on. A `var` array of such
     * objects then saw every element change together: all reported the latest
     * bar's values, and `box.delete(oldest.bx)` deleted the NEWEST box.
     * TradingView stores the value (checked with Pine Logs:
     * dev-docs/tv-parity/_probes/na-drawings/parity-udt-fields.pine), as `setField` already did for writes.
     *
     * Arrays, maps, matrices, drawings and nested objects are values that are
     * references, so unwrapping keeps sharing them exactly as Pine does.
     */
    public fieldValue(value: any): any {
        return value instanceof Series ? value.valueOf() : value;
    }

    /** `obj.field[n]`: the field of the object n bars ago, which may be na (TradingView raises no RE10041 there). */
    public fieldHist(target: any, name: string): any {
        const o = target instanceof Series ? target.valueOf() : target;
        if (o === null || o === undefined || typeof o !== "object") return NaN;
        const v = (o as any)[name];
        return v === undefined ? NaN : v;
    }

    public setField(target: any, name: string, value: any, typeName?: string): any {
        const o = target instanceof Series ? target.valueOf() : target;
        if (o === null || o === undefined || typeof o !== "object") throw naFieldError(name, typeName);
        (o as any)[name] = value instanceof Series ? value.valueOf() : value;
        return (o as any)[name];
    }

    /**
     * `obj.copy()` — a SHALLOW copy, which is what Pine specifies.
     *
     * Shallow matters: a UDT holding an array shares that array with its copy,
     * and a script relying on the opposite would diverge from TradingView.
     */
    public copyObject(target: any): any {
        const o = target instanceof Series ? target.valueOf() : target;
        if (o === null || o === undefined || typeof o !== "object") return NaN;
        if (o instanceof Map) return new Map(o);
        if (Array.isArray(o)) return o.slice();
        return { ...(o as object) };
    }

    /**
     * `receiver.name(args)` where `name` is a BUILT-IN method — v5's method-call
     * syntax for the collection and drawing namespaces.
     *
     * `a.push(1)` and `array.push(a, 1)` are the same call in Pine, and the
     * emitter cannot tell them apart statically: it does not track types, so it
     * does not know whether `a` is an array, a matrix or a map. The receiver
     * does know, at run time, so the dispatch happens here.
     *
     * A matrix is the one case a value cannot answer for itself — it is an
     * array of arrays, which is also a valid array — so `matrix.new` marks its
     * result. See `MATRIX_TAG` in runtime/v1/stdlib/matrix.ts.
     */
    /**
     * Which declaration of an overloaded user function or method a call
     * reaches, chosen from the VALUES: the emitted dispatcher's job when the
     * types are not written down where the call is (see
     * V5ToJsVisitor.emitOverloadDispatcher).
     *
     * Candidates are `[fn, min, max, declared parameter types]`. Those whose
     * arity fits are scored by how well each argument's own type matches the
     * declared one — a user-defined object by its `__type`, a drawing by its
     * `__builtin`, an array by its first element, a number as int or float —
     * and the best wins; a tie goes to the first declared.
     */
    /** Set by `unusedRequest` for the security() call it wraps; security() reads and clears it on entry. */
    public unusedRequestCall = false;

    /**
     * A security() call whose result nothing reads: TradingView drops the request, so its timeframe is never
     * checked (probes v2-v6, 2026-12). Kept out of the call's arguments so the built-in's signature stays Pine's.
     */
    public unusedRequest<T>(call: () => T): T {
        this.unusedRequestCall = true;
        try { return call(); } finally { this.unusedRequestCall = false; }
    }

    public pickOverload(name: string, args: any[], candidates: Array<[Function, number, number, Array<string | null>]>): Function | null {
        const last = args[args.length - 1];
        const kwargs = last && typeof last === "object" && !Array.isArray(last) && last.constructor === Object
            && Object.keys(last).length > 0 && Object.keys(last).every(k => k.startsWith("opsv"));
        // Keyword arguments arrive as one trailing bundle; each counts.
        const positional = args.length - (kwargs ? 1 : 0);
        const count = positional + (kwargs ? Object.keys(last).length : 0);
        // A keyword names a parameter: an overload without that name cannot be it.
        const names = kwargs ? Object.keys(last).map(k => k.replace(/^opsv\d*_/, "")) : [];
        const fitting = candidates.filter(c => count >= c[1] && count <= c[2]
            && names.every(n => !Array.isArray((c[0] as any).__params) || (c[0] as any).__params.includes(n)));
        // No declaration takes this many arguments, and the receiver is a built-in array, matrix, map or drawing that
        // no declared receiver takes: the built-in method. Alien_Algorithms/PineCanvas/1 exports
        // `get(ValueField self, int row, int column)`, and its own `lookup.get(key)` on a map<int, int> read the
        // map as a ValueField (ed694af3; probe r4e8-2026-12/b7 ov, v5 and v6).
        if (fitting.length === 0 && positional > 0) {
            const receiver = args[0] instanceof Series ? args[0].valueOf() : args[0];
            if (valueType(receiver) !== null && Context.receiverNamespace(receiver) !== null
                && !candidates.some(c => c[3][0] === null || c[3][0] === undefined || typeFit(c[3][0]!, receiver) >= 0)) return null;
        }
        const pool = fitting.length > 0 ? fitting : candidates;
        let best = pool[0], bestScore = -Infinity;
        for (const c of pool) {
            let score = 0;
            c[3].forEach((declared, i) => {
                if (i >= positional || declared === null) return;
                score += typeFit(declared, args[i]);
            });
            if (score > bestScore) { best = c; bestScore = score; }
        }
        if (!best) throw new Error(`'${name}': no declaration takes ${count} argument(s).`);
        // Every declaration disagrees with the receiver's own type: not one of
        // ours. The dispatcher hands the call to the built-in method.
        if (bestScore < 0 && fitting.length > 0 && valueType(args[0]) !== null) {
            const receiverFits = fitting.some(c => c[3][0] === null || typeFit(c[3][0]!, args[0]) >= 0);
            if (!receiverFits) return null;
        }
        // An na receiver of no known type, with every declaration taking a typed receiver, and a name a drawing
        // also answers (`delete`, `set_*`): an untyped helper's `this.object.delete()` on an na `line` field. It is
        // the built-in's no-op, not the first declaration's field read through na (TradingView, v5/v6).
        if (positional > 0 && valueType(args[0]) === null && Context.isNa(args[0] instanceof Series ? args[0].valueOf() : args[0])
            && pool.every(c => c[3][0] !== null && c[3][0] !== undefined) && Context.drawingOnlyMethods().has(name)) return null;
        return best[0];
    }

    /**
     * `x.size()` whose receiver type the emitter could not read, where an imported library exports a method of the
     * name: the library's, unless the receiver is an array, matrix, map or drawing that no exported receiver takes.
     * NeuraLib_Models' `size(PrioritizedReplayBuffer self)` took `model.blockArray.size()` (the model coming from
     * another library's function), so a size read a field of the array and gave na.
     */
    public libraryOrBuiltin(id: string, at: string, fn: Function, receivers: string[], name: string, receiver: any, ...args: any[]): any {
        const v = receiver instanceof Series ? receiver.valueOf() : receiver;
        if (valueType(v) !== null && Context.receiverNamespace(v) !== null && !receivers.some(r => typeFit(r, v) >= 0)) {
            return this.builtinMethod(at, receiver, name, ...args);
        }
        return this.call(id, fn, receiver, ...args);
    }

    /** Calls the overload a dispatcher picked, binding keyword arguments by its own parameter names. */
    public callPicked(fn: Function, args: any[], name: string): any {
        const params: unknown = (fn as any).__params;
        if (Array.isArray(params) && params.length > 0) {
            return fn(...this.bindKeywordArguments(args, params as string[], name));
        }
        return fn(...args);
    }

    /** Loop signals thrown across a `switch` arm's function boundary. */
    public readonly LOOP_BREAK = Object.freeze({ loopSignal: "break" });
    public readonly LOOP_CONTINUE = Object.freeze({ loopSignal: "continue" });

    public builtinMethod(id: string, receiver: any, name: string, ...args: any[]): any {
        const v = receiver instanceof Series ? receiver.valueOf() : receiver;

        const namespace = Context.receiverNamespace(v);

        // `copy` is the one method every kind answers, and each answers it
        // differently — a matrix copies its rows, an array and a map copy
        // themselves, and a user-defined type copies its fields. Only the value
        // knows which it is, so the split happens here rather than at emit time.
        //
        // A DRAWING is the case this got wrong. Its id is a string, so it is
        // neither an array nor a map and fell through to `copyObject`, which
        // sees a primitive, has no fields to clone and returns na. `label.copy`
        // is a real function that clones the drawing on the chart, so anything
        // with a namespace of its own is left to that namespace. TradingView's
        // `v5-language-matrices-20` deep-copies a matrix of labels through
        // `.copy()` and got a matrix of `na` back.
        if (name === "copy" && args.length === 0 && namespace === null) {
            return this.copyObject(v);
        }

        if (!namespace) {
            // The method spelling of the rule on `getDrawing` above: a drawing
            // accessor called on an absent drawing does nothing and reads `na`.
            // Only names that BELONG to a drawing namespace and to no
            // collection qualify, so `array.push` on an `na` array still fails
            // — which is what TradingView's own "Out of bounds index" demo
            // shows it doing.
            if (Context.isNa(v) && Context.drawingOnlyMethods().has(name)) return NaN;

            throw new Error(
                `'.${name}()' cannot be called on this value: it is ` +
                `${v === undefined || v === null || (typeof v === "number" && isNaN(v)) ? "na" : typeof v} ` +
                `and has no methods.`,
            );
        }

        const key = `${namespace}.${name}`;
        const entry = this.entryFor(key);
        if (!entry || entry.is_value) {
            throw new Error(`'${namespace}' has no method '${name}'.`);
        }

        return this.call(`${key}${id}`, entry.ref, v, ...args);
    }

    /**
     * Method names only the DRAWING namespaces answer.
     *
     * Derived from the registry rather than listed, so a drawing member added
     * later is covered and a name a collection also spells — `copy`, `get`,
     * `set` — is not. Which of `line` and `box` a name belongs to does not
     * matter here: the call is a no-op either way.
     */
    private static drawingOnly: ReadonlySet<string> | null = null;
    private static drawingOnlyMethods(): ReadonlySet<string> {
        if (Context.drawingOnly) return Context.drawingOnly;
        const DRAWING = ["line", "label", "box", "table", "polyline", "linefill"];
        const OTHER = ["array", "map", "matrix", "str"];
        const memberOf = (roots: string[]): Set<string> => {
            const out = new Set<string>();
            for (const key of Object.keys(REGISTRY)) {
                const dot = key.indexOf(".");
                if (dot > 0 && roots.includes(key.slice(0, dot))) out.add(key.slice(dot + 1));
            }
            return out;
        };
        const others = memberOf(OTHER);
        Context.drawingOnly = new Set([...memberOf(DRAWING)].filter(n => !others.has(n)));
        return Context.drawingOnly;
    }

    /** Which built-in namespace owns this value's methods, or null. */
    private static receiverNamespace(v: any): string | null {
        if (v instanceof Map) return "map";
        // v6's built-in object types — `footprint` and `volume_row` — carry
        // their namespace on the object. `__builtin`, not `__type`, so they can
        // never be mistaken for a user-defined type.
        if (v && typeof v === "object" && (v.__builtin === "footprint" || v.__builtin === "volume_row")) {
            return v.__builtin;
        }
        if (Array.isArray(v)) return (v as any)[MATRIX_TAG] ? "matrix" : "array";
        if (typeof v === "string") {
            const kind = /^(line|label|box|table|polyline|linefill)_\d+$/.exec(v);
            if (kind) return kind[1];
            return "str";
        }
        return null;
    }

    /** Looks a drawing up, or throws — a stale id is a bug, not a no-op. */
    /**
     * Titles of every `enum` member this script declares, keyed by the member's
     * own value — `"OscType.rsi"` → `"Relative Strength Index"`.
     *
     * ── Why a member is a STRING and not an object ──────────────────────────
     *
     * Because `==` has to work, and the emitter emits JavaScript `==`. A script
     * variable holds a Series, so `x == OscType.rsi` compares a Series to the
     * member; JavaScript coerces an object against a PRIMITIVE via `valueOf`
     * and compares two OBJECTS by reference, so a member object would have made
     * every such comparison false — silently, on every bar.
     *
     * A string carries the enum name as a prefix, which keeps the rule the
     * manual states: "Scripts cannot compare members of different enums ... even
     * if the fields have identical names and titles." `A.up` and `B.up` are
     * different strings.
     *
     * The TITLE cannot live in the member for the same reason, so it lives here
     * — read back by `str.tostring`, which the manual calls "the only way to
     * retrieve its title".
     */
    public enumTitles: Map<string, string> = new Map();

    /** Members of each enum, in declaration order — what a dropdown lists. */
    public enumMembers: Map<string, string[]> = new Map();

    /**
     * Records an enum declaration and returns its member table.
     *
     * Called once per bar from the emitted script, and idempotent: re-recording
     * the same titles is a no-op, and the table it returns holds the same
     * STRINGS every time, which is what makes `==` work across bars.
     */
    public declareEnum(name: string, titles: Record<string, string>): Record<string, string> {
        const table: Record<string, string> = {};
        const members: string[] = [];
        for (const [field, title] of Object.entries(titles)) {
            const member = `${name}.${field}`;
            table[field] = member;
            members.push(member);
            this.enumTitles.set(member, title);
        }
        this.enumMembers.set(name, members);
        return table;
    }

    /** The title of an enum member, or undefined when the value is not one. */
    public enumTitle(value: any): string | undefined {
        return typeof value === "string" ? this.enumTitles.get(value) : undefined;
    }

    /**
     * Every live drawing of one kind, oldest first — `polyline.all`,
     * `linefill.all`, `label.all`.
     *
     * Reads the EVICTION QUEUE rather than filtering `drawings`, so the order
     * is the one Pine documents (creation order) and deleted ids are already
     * gone from it.
     */
    public drawingIds(kind: Drawing["kind"]): string[] {
        return [...(this.drawingOrder.get(kind) ?? [])];
    }

    /** `na`, in the sense every drawing accessor has to answer to. */
    private static isNa(v: any): boolean {
        return v === null || v === undefined || (typeof v === "number" && Number.isNaN(v));
    }

    /**
     * A stand-in drawing for an `na` id: writes are discarded, reads are `na`.
     *
     * ── Why an na id is not an error ────────────────────────────────────────
     *
     * Because TradingView's own examples depend on it, on three separate pages.
     *
     *   `v5-concepts-lines-and-boxes-02` declares `var line periodLine = na`
     *   and calls `line.set_color(periodLine, finalColor)` on the first period
     *   change — before anything has been assigned to it. Its OTHER branch is
     *   guarded with `else if not na(periodLine)`, so the author knew the value
     *   could be absent and did not guard the branch where it always is.
     *
     *   `v5-language-loops-17` fills an array with `array.new<line>(20)` — 20
     *   `na` lines — and immediately loops `for pivotLine in pivotLines`
     *   reading `pivotLine.get_x2()`.
     *
     *   `v4-essential-drawings-12` and `-14` are the published Pivot Points
     *   indicators: three `var line ... = na` declarations and a block that
     *   moves them before the first assignment.
     *
     * All four ran on TradingView, so a setter on an absent drawing does
     * nothing and a getter on one returns `na`. Modelling that here rather than
     * at each of the forty call sites keeps `getDrawing`'s contract — "hand me
     * the record" — and makes a STALE id still an error, which it is.
     *
     * Fresh each time, so a discarded write can never be read back.
     */
    private static naDrawing(): Drawing {
        const scratch: Record<string, any> = { cells: new Map() };
        return {
            id: "na", kind: "line", bar: -1,
            props: new Proxy(scratch, {
                get: (t, k) => (k in t ? t[k as string] : NaN),
                set: () => true,
            }),
        };
    }

    public getDrawing(id: any, fn: string): Drawing {
        const raw = id instanceof Series ? id.valueOf() : id;
        if (Context.isNa(raw)) return Context.naDrawing();

        const key = String(raw);
        const drawing = this.drawings.get(key);
        // Deleted -- by the script, or evicted past max_*_count -- behaves like
        // `na`: setters do nothing and getters return na. TradingView does not
        // raise an error here (Pine Logs, dev-docs/tv-parity/_probes/na-drawings/parity-udt-fields.pine: a
        // deleted box's set_right is ignored and get_top gives NaN), and a
        // script that keeps ids of drawings the cap has since removed is
        // ordinary Pine, not a mistake to stop the run for.
        if (!drawing) return Context.naDrawing();
        return drawing;
    }

    // NEW: Barstate Flags (Required for barstate.ts getters)
    public is_history: boolean = true;
    public is_realtime: boolean = false;
    public is_new: boolean = true;
    /** True only during a realtime bar's closing execution (`Session.commit`); see `barstate.isconfirmed`. */
    public is_confirmed: boolean = false;
    public is_last: boolean = false;
    /**
     * The live bar's first execution, made with the history when the chart loads (`Session.tick` with
     * `loadPass`). TradingView computes the forming bar there as part of history: `barstate.isrealtime`
     * and `isconfirmed` false, `isnew` true, `request.security` (higher timeframe, lookahead off) sees
     * only the requested bars that have closed, and `barstate.islast` inside that context is false.
     * Every later tick is the usual realtime one (probe triage/r5 p1_load_pass_htf).
     */
    public load_pass: boolean = false;

    // 5. Strategy State (Public)
    public position: Position = { size: 0, avgPrice: 0 };

    /** Bar timestamp by bar index — see the note where it is written. */
    public barTimes: number[] = [];

    /** The bar a timestamp falls on, or NaN when no bar has carried it. */
    public barIndexOfTime(time: number): number {
        const at = this.barTimes.indexOf(time);
        return at < 0 ? NaN : at;
    }
    public cash: number = DEFAULT_INITIAL_CAPITAL;

    /**
     * Host overrides for the `strategy()` / `indicator()` declaration.
     *
     * TradingView's settings dialog lets a user change a strategy's starting
     * capital or pyramiding without editing the script, and a host needs the
     * same. They are consulted by `declareScript`, which is the only moment
     * they can take effect: `cash` moves with the first fill, so seeding it
     * afterwards would backdate money the broker has already spent.
     *
     * A key absent here means "use whatever the script declared".
     */
    public propertyOverrides: Record<string, any> = {};

    /**
     * What the SCRIPT declared, before any host override.
     *
     * Kept apart so a settings panel can offer "reset to the script's value"
     * — reading it back off the Context afterwards returns the override, which
     * would make the reset button restore the thing it was resetting from.
     */
    public declaredProperties: Record<string, any> = {};

    /**
     * The equity the strategy started with, for `strategy.initial_capital`.
     *
     * Held separately from `cash`, which moves with every fill — the two are
     * equal only until the first trade closes, and the difference between them
     * IS the realised profit.
     *
     * Set from `strategy(initial_capital = ...)` by declareScript().
     */
    public initialCapital: number = DEFAULT_INITIAL_CAPITAL;
    public trades: Trade[] = [];
    public orders: any[] = [];

    /**
     * The equity curve, one point per CLOSED bar, for strategies only.
     *
     * A study never opens a position, so sampling one would append a flat
     * line of `initial_capital` to every indicator's render model.
     */
    public equityCurve: EquityPoint[] = [];

    /** The largest absolute position size held at any point in the run. */
    public maxContractsHeld: number = 0;
    /** The same, for long and for short positions alone (`strategy.max_contracts_held_long/short`). */
    public maxContractsHeldLong: number = 0;
    public maxContractsHeldShort: number = 0;

    /** Records a held position size into the three maxima. */
    public noteContractsHeld(size: number): void {
        const held = Math.abs(size);
        if (held > this.maxContractsHeld) this.maxContractsHeld = held;
        if (size > 0 && held > this.maxContractsHeldLong) this.maxContractsHeldLong = held;
        if (size < 0 && held > this.maxContractsHeldShort) this.maxContractsHeldShort = held;
    }

    /** Commission charged across the whole run, for the performance summary. */
    public commissionPaid: number = 0;

    /**
     * The first and last close the strategy saw, for the buy & hold baseline
     * TradingView draws against the equity curve. Recorded here because the
     * render model is built from the Context alone and the candles are the
     * caller's.
     */
    public firstClose: number = NaN;
    public lastClose: number = NaN;

    /**
     * Market orders placed on this bar, waiting for the next bar's open.
     *
     * `setBar` drains it; see MarketOrder in ./stdlib/strategy.ts for why a
     * market order does not fill on the bar that places it.
     */
    public marketOrders: MarketOrder[] = [];
    /** Orders filled this run: entries and exits. See `Broker.countOrder`. */
    public filledOrderCount = 0;
    /** The most orders a pre-v6 strategy may fill (TradingView RE10138); undefined: 9000. Set by `Session.setOrderLimit`. */
    public orderLimit: number | undefined = undefined;
    /** The closed trades' profit, summed as they close, in order: `netProfit()` reads it instead of re-adding every trade. */
    public netProfitSum = 0;

    // --- INPUT SYSTEM ---
    public inputDefs: InputDef[] = []; 
    public userInputs: Record<string, any> = {}; 
    private inputCounter: number = 0; // Tracks input execution order
    
    // 6. Built-in Constants
    public opsv2_na: number = NaN;

    // 7. Script Metadata (set by study()/strategy() directive)
    public scriptMeta: ScriptMeta | null = null;

    // 8. Multi-timeframe / security() (P1)
    // Back-reference to the VM sandbox, so security() can rebind global series to
    // a sub-context while evaluating its HTF expression (set by initializeSandbox).
    public __sandbox: any = null;
    // Provided higher-timeframe candle windows, keyed by `${symbol}@${resolution}`.
    private securityData: Map<string, SecurityCandle[]> = new Map();
    // Per-call-site HTF evaluation state (sub-context + cursor). Deliberately NOT
    // part of `states`: it must survive live-tick rollback unchanged (HTF data
    // doesn't roll back when the LTF forming bar re-ticks).
    private htfStates: Map<string, any> = new Map();
    // On the chart's context: the requested contexts that run the script once for several call sites (`joinRunGroup`).
    private runGroups: Map<string, RunGroup> = new Map();
    // On the chart's context: a request made from inside a requested context, asked the same way from several of them
    // (`mtf.security`), is evaluated once: its requested context and the value it gave at each requested bar.
    public sharedNested: Map<string, SharedNested> = new Map();
    // On the chart's context: the symbol and timeframe each request call site asked for on the chart (`asOnChart`);
    // null where the site asked for more than one.
    private chartRequestArgs: Map<string, string | null> = new Map();
    // On the chart's context: set when a requested-context run did not reach its call and the answer came from the thunk.
    public ranWithoutHit = false;
    // The call sites seen asking for each requested data set (`joinRunGroup`), kept for the script across the
    // restarts of its history (each pass is a new context), so a later pass runs a group over what its sites need,
    // which the first could not know when its first site's run began.
    private learnedSites: Map<string, Set<number>> | null = null;
    // (symbol, resolution) pairs requested but not yet supplied — the session layer
    // fulfils these via the data-request pull protocol.
    public requestedSecurities: Set<string> = new Set();
    /**
     * Requests answered by folding the chart's own bars into a higher timeframe (`symbol@timeframe`, as
     * requestedSecurities): they have no history before the chart's first bar, where TradingView's do.
     */
    public derivedSecurities: Set<string> = new Set();

    /**
     * The language profile this script runs under. Drives version-dependent
     * runtime behaviour: banned identifiers (`bar_index` vs `n`) and the
     * security() lookahead default.
     *
     * profiles/ depends only on version.ts and nothing in runtime/, so this
     * import direction introduces no cycle.
     */
    public profile: LanguageProfile;

    constructor(profile: LanguageProfile = DEFAULT_PROFILE) {
        this.profile = profile;
        this.initBaseSeries();
    }

    private initBaseSeries() {
        this.new_var("opsv2_open", NaN);
        this.new_var("opsv2_high", NaN);
        this.new_var("opsv2_low", NaN);
        this.new_var("opsv2_close", NaN);
        this.new_var("opsv2_volume", NaN);
        this.new_var("opsv2_time", NaN);
        this.new_var("opsv2_bar_index", 0);
    }

    /**
     * Resets the entire execution environment for a new pass.
     * Crucially, preserves `inputDefs` and `userInputs`.
     */
    public reset() {
        // 1. Reset Execution State
        this.callStack = new CallStack();
        this.footprintSite = null;
        this.states.clear();
        this.inputCounter = 0;
        // A `var` initialiser must run again on a fresh pass, or a re-run would
        // carry the previous pass's value in and never re-evaluate it.
        this.varInitialised.clear();
        this.varipKeys.clear();
        this.varipSeries.clear();
        this.varSeries.clear();

        // 2. Reset Registry & Re-initialize built-ins
        this.vars.clear();
        this.initBaseSeries();

        // 3. Reset Market Data
        this.time = 0;
        this.open = 0;
        this.high = 0;
        this.low = 0;
        this.close = 0;
        this.volume = 0;

        // 4. Reset Engine Output State
        this.currentBarIndex = 0;
        this.plots.clear();
        this.fills.clear();
        // Drawings are output too. Leaving them behind made `run()` accumulate
        // every drawing from every pass, with ids climbing across re-runs.
        this.drawings.clear();
        this.mutedDrawings = 0;
        this.drawingOrder.clear();
        this.drawingCounter = 0;
        this.goneDrawings.clear();
        // Ids are reused after a reset: a stale entry would answer for a live linefill of the same id.
        this.deletedLinefills.clear();
        // Logs are output for the same reason drawings are: a second pass that
        // inherited the first's lines would report every bar twice.
        this.logs = [];
        this.alerts = [];
        this.alertConditions.clear();
        this.alertsExecStart = 0;
        // A seeded random stream restarts too, or a re-run of the same script
        // over the same bars would draw different numbers — which is precisely
        // what a seed exists to prevent.
        this.randomStreams.clear();

        // 5. Reset Strategy State
        this.position = { size: 0, avgPrice: 0 };
        this.barTimes = [];
        this.cash = DEFAULT_INITIAL_CAPITAL;
        this.initialCapital = DEFAULT_INITIAL_CAPITAL;
        this.trades = [];
        this.netProfitSum = 0;
        this.orders = [];
        this.marketOrders = [];
        this.filledOrderCount = 0;
        this.equityCurve = [];
        this.resetDrawdownWalk();
        this.maxContractsHeld = 0;
        this.maxContractsHeldLong = 0;
        this.maxContractsHeldShort = 0;
        this.commissionPaid = 0;
        this.firstClose = NaN;
        this.lastClose = NaN;

        // 6. Reset Script Metadata (re-declared on the next pass)
        this.scriptMeta = null;

        // 7. Reset live-tick baseline, and every per-pass tracker with it.
        //    `repeatableCalls` goes too: a second pass is a second script run,
        //    and carrying its snapshots over would restore a site from the
        //    previous run's inputs.
        this.committedSnapshot = null;
        this.forgetBarProgress();
        this.siteReach.clear();
        this.missedRepeat = null;
        this.statefulSites.clear();
        this.stateKeysBySite.clear();
        this.indexedStateKeys.clear();
        this.inputMemo = [];

        // 8. Reset MTF eval state (keep provided securityData — it's supplied input)
        this.htfStates.clear();
        this.runGroups.clear();
        this.sharedNested.clear();
        this.chartRequestArgs.clear();
        this.requestedSecurities.clear();
        this.derivedSecurities.clear();
        this.chartBars = [];
        this.chartAhead = null;
        this.derivedSeries.clear();
        this.heikinAshi.clear();
        this.chartTypes.clear();

        // 9. Forget what was learned about the previous script's call sites. The
        //    ids are positional (`ta.sma#3`), so a second script reuses them
        //    for different calls, and a cached entry or argument plan from the
        //    first ran the wrong function with the wrong arguments.
        this.callIds.clear();
    }

    /**
     * Records the script's `study()` / `strategy()` directive metadata.
     * Called from transpiled code; positional args are mapped to named params
     * in directive-declaration order, with keyword args (prefix-stripped) taking
     * precedence. Idempotent across bars.
     */
    public declareScript(kind: ScriptKind, positional: any[] = [], kwargs: Record<string, any> = {}): void {
        const unwrap = (x: any): any =>
            x !== null && x !== undefined && typeof x.valueOf === 'function' ? x.valueOf() : x;

        // Strip the emitter prefix from keyword keys (e.g. "opsv2_overlay" -> "overlay").
        const named: Record<string, any> = {};
        for (const [k, v] of Object.entries(kwargs)) {
            named[k.startsWith(PREFIX) ? k.slice(PREFIX.length) : k] = v;
        }

        const order = kind === 'strategy'
            ? ['title', 'shorttitle', 'overlay', 'pyramiding', 'calc_on_every_tick', 'calc_on_order_fills', 'currency']
            : ['title', 'shorttitle', 'overlay', 'precision'];

        /** What the script itself passed, ignoring any host override. */
        const declared = (name: string): any => {
            if (named[name] !== undefined) return unwrap(named[name]);
            const idx = order.indexOf(name);
            return idx >= 0 && idx < positional.length ? unwrap(positional[idx]) : undefined;
        };

        // TradingView (v2 captures 79f61ef06f, cc30c90268, 8931a3dfab, 16c61847a2: `scale=true`): a compile error.
        {
            const sc = declared('scale');
            if (sc !== undefined && sc !== null && !["scale.right", "scale.left", "scale.none"].includes(String(sc))) {
                const e: any = new Error(`Invalid argument 'scale' in '${kind}' call. Possible values: [scale.right, scale.left, scale.none]`);
                e.compileTime = true;
                throw e;
            }
        }

        const arg = (name: string): any => {
            // A host override outranks the script, which is what makes the
            // settings dialog able to change a backtest without an edit.
            if (this.propertyOverrides[name] !== undefined) return this.propertyOverrides[name];
            return declared(name);
        };

        // Drawing limits, read the way the other declaration arguments are.
        // Keyword-only in practice, so they are not in `order`.
        for (const [kind, name] of [
            ['line', 'max_lines_count'], ['label', 'max_labels_count'],
            ['box', 'max_boxes_count'], ['polyline', 'max_polylines_count'],
        ] as const) {
            const n = Number(arg(name));
            if (arg(name) !== undefined && Number.isFinite(n) && n > 0) {
                // max_boxes_count above 500 compiles on TradingView and keeps 500 (probe r3h b9: 1000 on v4, v5
                // and v6 left 502 boxes, the 500..505 cycle); labels and lines above 500 are compile errors there.
                this.drawingLimits[kind] = kind === 'box' ? Math.min(500, Math.floor(n)) : Math.floor(n);
                // Linefills follow max_lines_count (TradingView: 500 kept with max_lines_count = 500,
                // probes P1/P1b; 104 kept, saw 100..105, with max_lines_count = 100, Breakout Confluence Score).
                if (kind === 'line') this.drawingLimits.linefill = Math.floor(n);
            }
        }

        const title = arg('title') !== undefined ? String(arg('title')) : '';
        const shorttitle = arg('shorttitle') !== undefined ? String(arg('shorttitle')) : title;
        const overlay = arg('overlay') !== undefined ? Boolean(arg('overlay')) : false;

        // `indicator` is v5's spelling of `study` — one branch serves both, and
        // testing for 'strategy' rather than for 'study' is what keeps the new
        // spelling from silently falling into the strategy branch and being
        // given a pyramiding setting it never declared.
        if (kind !== 'strategy') {
            this.scriptMeta = {
                kind, title, shorttitle, overlay,
                precision: arg('precision') !== undefined ? Number(arg('precision')) : undefined,
                // indicator() here, strategy() below (capture n51); v4's study() too (TradingView probes r4e4-2026-12
                // cbc4/cbc5/cbc6: study(calc_bars_count = 9999) has bar_index 9998 on the live bar, 10000 has 10000).
                ...((kind === 'indicator' || this.profile.version >= 4) && Number.isFinite(Number(arg('calc_bars_count'))) && Number(arg('calc_bars_count')) > 0
                    ? { calc_bars_count: Math.floor(Number(arg('calc_bars_count'))) } : {}),
            };
            // `indicator(timeframe = "")` / v4 `study(resolution = "")` runs the script in a request of the
            // chart's own bars, made before any request in it (probes r2s-2026-12 k9 03, k10 04).
            const res = arg('resolution');
            if (res !== undefined && res !== null) this.noteChartTfRequest(String(this.symbol), String(res) === "" ? String(this.resolution) : String(res), []);
        } else {
            const num = (name: string, fallback?: number): number | undefined => {
                const v = arg(name);
                return v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback;
            };
            const str = (name: string): string | undefined => {
                const v = arg(name);
                return v !== undefined ? String(v) : undefined;
            };
            // The constants' values typed as strings ("percent_of_equity", "cash", "fixed") are the same types: TradingView,
            // v2 to v6 (_probes/r2t-2026-12/qtystr), default_qty_type = "percent_of_equity" with 50 on 100,000 buys 1.06659 at
            // 46831.35, half the equity less the commission room, as strategy.percent_of_equity does; the engine bought 50.
            const qtyType = (t?: string): string => t === undefined ? 'strategy.fixed'
                : /^(fixed|cash|percent_of_equity)$/.test(t) ? `strategy.${t}` : t;

            this.scriptMeta = {
                kind, title, shorttitle, overlay,
                pyramiding: arg('pyramiding') !== undefined ? Number(arg('pyramiding')) : 0,
                ...(Number.isFinite(Number(arg('calc_bars_count'))) && Number(arg('calc_bars_count')) > 0
                    ? { calc_bars_count: Math.floor(Number(arg('calc_bars_count'))) } : {}),
                calc_on_every_tick: Boolean(arg('calc_on_every_tick')),
                calc_on_order_fills: Boolean(arg('calc_on_order_fills')),
                // currency.NONE ("NONE") and the empty string mean the symbol's own currency: kept as no currency.
                currency: arg('currency') !== undefined && !['', 'NONE'].includes(String(arg('currency'))) ? String(arg('currency')) : undefined,
                // Defaults are TradingView's own: one contract per order, no
                // costs, 100% margin, orders filled on the next bar's open.
                // The constants' own values, as `strategy.fixed` and friends
                // evaluate to — so a host comparing against them matches.
                // v6 without default_qty_type: percent_of_equity, 100 unless default_qty_value says
                // otherwise. TradingView's report shows "100 % of equity" for all six v6 strategy captures
                // declaring no size (n13, n76, n127, n128, n138, n139) and every v1-v5 one "1 Quantity";
                // probes r6 p3: no argument trades 100% of equity, default_qty_value = 10 alone 10% of
                // equity. An explicit type without a value keeps 1 (unprobed).
                ...(this.profile.version >= 6 && arg('default_qty_type') === undefined
                    ? { default_qty_type: 'strategy.percent_of_equity', default_qty_value: num('default_qty_value', 100) }
                    : { default_qty_type: qtyType(str('default_qty_type')), default_qty_value: num('default_qty_value', 1) }),
                // the constants' string values typed by hand ("percent", v3 65c5c439) are the same types:
                // sizing left no commission room for "percent" (one contract step over TradingView on 4 of 21 trades).
                // `strategy.cash` ("cash") is taken as cash per order: TradingView v3 to v6 (_probes/r3s-2026-12/commtype,
                // commission_value = 30: 60 on every round trip of 2 contracts); "fixed", "percent_of_equity" and other
                // strings do not compile at v6.
                commission_type: ((t?: string) => t === undefined ? 'commission.percent'
                    : t === 'cash' || t === 'strategy.cash' ? 'commission.cash_per_order'
                    : /^(percent|cash_per_contract|cash_per_order)$/.test(t) ? `commission.${t}` : t)(str('commission_type')),
                commission_value: num('commission_value', 0),
                slippage: num('slippage', 0),
                // v6 defaults both to 100; before v6 the default is 0, no margin at all (the
                // migration guide), so only a script that declares it is margin-called.
                margin_long: num('margin_long', this.profile.version >= 6 ? 100 : 0),
                margin_short: num('margin_short', this.profile.version >= 6 ? 100 : 0),
                process_orders_on_close: Boolean(arg('process_orders_on_close')),
                close_entries_rule: str('close_entries_rule'),
                ...(this.profile.version >= 6 && declared('calc_on_every_history_tick') !== undefined
                    ? { calc_on_every_history_tick: Boolean(declared('calc_on_every_history_tick')) }
                    : {}),
                risk_free_rate: num('risk_free_rate', 2),
            };

            // The broker's starting balance, which until now was read from
            // `strategy()` and thrown away — a script declaring
            // `initial_capital = 1000` was still backtested on 1,000,000, and
            // every percentage it reported was wrong by the ratio.
            //
            // `cash` moves with the first fill, so it can only be seeded here,
            // before the script's first bar.
            const capital = arg('initial_capital') ?? defaultInitialCapital(this.profile.version);
            if (capital !== undefined && Number.isFinite(Number(capital))) {
                this.initialCapital = Number(capital);
                // ONLY on the first bar. `strategy()` is a statement in the
                // script body, so it runs again on every bar — and re-seeding
                // `cash` each time handed the balance back to the broker after
                // every trade, leaving it permanently equal to the starting
                // capital. Nothing read `cash` closely enough to notice until
                // the equity curve plotted it.
                if (this.currentBarIndex === 0) {
                    this.cash = Number(capital);
                    // The broker's order pass ran before the script on this bar and
                    // seeded the `strategy.risk` baselines from the default capital:
                    // a 10,000 account then read as a 90% drawdown from a 100,000 peak.
                    const rs = (this as any)._riskState;
                    if (rs) rs.start_equity = rs.peak_equity = rs.prev_day_equity = this.cash;
                }
            }

            // Recorded before any override so a host can offer the script's
            // own value back.
            const declaredCapital = declared('initial_capital');
            this.declaredProperties.initial_capital =
                declaredCapital !== undefined && Number.isFinite(Number(declaredCapital))
                    ? Number(declaredCapital)
                    : defaultInitialCapital(this.profile.version);
            this.declaredProperties.pyramiding =
                declared('pyramiding') !== undefined ? Number(declared('pyramiding')) : 0;

            this.scriptMeta.initial_capital = this.initialCapital;

            // Every other overridable declaration argument, recorded before
            // the override so the properties panel can offer "reset to the
            // script's value" for each of them too.
            for (const key of ['commission_type', 'commission_value', 'slippage',
                               'default_qty_type', 'default_qty_value',
                               'margin_long', 'margin_short', 'risk_free_rate'] as const) {
                const v = declared(key);
                if (v !== undefined) this.declaredProperties[key] = v;
            }
        }
    }

    // Helper to register an input during dry_run and retrieve value during real run
    /**
     * @param meta the input's CONSTRAINTS and grouping — `minval`, `maxval`,
     *        `step`, `options`, `tooltip`, `inline`, `group`, `confirm`,
     *        `display`. Recorded on the definition so a host can render the
     *        control, and the numeric three are ENFORCED on the value below.
     *
     *        They used to be accepted and thrown away, on the reasoning that a
     *        constraint the engine does not enforce is worse than no constraint.
     *        The reasoning was right and the conclusion was not: the answer is
     *        to enforce it. `minval` appears on seventeen of TradingView's own
     *        examples and `options` restricts an input to a fixed set, and a
     *        user override outside either was being taken at face value.
     */
    public registerInput(
        defval: any, title: string = "", type: string = "float",
        meta: Record<string, any> = {},
    ): any {
        const n = this.inputCounter++;
        const currentId = INPUT_IDS[n] ??= `input_${n}`;

        // Where every bar after the first lands: the same call, handed the same
        // arguments, with the same override, answers the same value. The work
        // below (unwrapping, building the definition, clamping) is for the
        // first time, and for a call whose arguments are not plain values.
        const userSet = currentId in this.userInputs;
        const userVal = userSet ? this.userInputs[currentId] : undefined;
        const memo = this.inputMemo[n];
        if (memo && memo.defval === defval && memo.title === title && memo.type === type
            && memo.userSet === userSet && memo.userVal === userVal
            && isPlainInput(defval) && isPlainInput(userVal) && sameInputArgs(memo.meta, meta)) {
            return memo.result;
        }

        // A symbol default is replaced by the host's resolver (or TradingView's tables, `Session.setTradingViewSymbols`),
        // as TradingView renames it when the script is added: a bare one (`SPY` -> `BATS:SPY`, vprobe-open-2026-12
        // c8_sym_*) and some that have an exchange (`NASDAQ:AAPL` -> `BATS:AAPL`, r4e10-2026-12 h1/j*).
        // Not a default equal to the chart's own symbol: on TradingView it names the chart's own series in every version
        // (probes r4rev-2026-12 aN, aA, v1-v6: on an NSE:NIFTY chart `input.symbol("NSE:NIFTY")` reads NSE_DLY:NIFTY, the
        // chart's own tickerid there, and on NASDAQ:AAPL `"NASDAQ:AAPL"` reads BATS:AAPL, the chart's; requested volume
        // equals the chart's in v1-v4), so here it stays the chart's symbol and is served from the chart's bars.
        const written = defval;
        // A requested context runs the script's inputs again: it answers with the chart context's resolver.
        const root = this.main ?? this;
        const resolver = root.symbolResolver;
        if (type === "symbol" && resolver) {
            const d = plainValue(defval);
            if (typeof d === "string" && d !== "" && d !== String(root.symbol)) {
                defval = resolver(d) ?? defval;
                // Data a host supplied under the name the script wrote is still found (`dataKey`).
                if (typeof defval === "string" && defval !== d) root.symbolAliases.set(defval, d);
            }
        }

        // Everything recorded here leaves the engine — a host reads `inputDefs`
        // to build its settings dialog, across a postMessage. And these values
        // come straight off the script, so
        //
        //     string SIZE_LARGE = "Large"
        //     input.string(SIZE_NORMAL, "Size", options = [SIZE_LARGE, …])
        //
        // hands over an array of `Series`, each holding this Context and through
        // it the whole sandbox. Unwrapping also makes `constrainInput` work:
        // `options.includes(value)` compared a Series against a string and was
        // never true, so every option list silently fell back to its default.
        const plainMeta: Record<string, any> = {};
        for (const [k, v] of Object.entries(meta)) plainMeta[k] = plainValue(v);
        if (written !== defval) plainMeta.defval = plainValue(defval);

        // If it's the dry run (first time seeing this), save the definition
        if (this.inputDefs.length < this.inputCounter) {
            this.inputDefs.push({
                id: currentId,
                defval: plainValue(defval),
                title: title || currentId,
                type,
                ...plainMeta,
            });
        }

        // Return user override if it exists, otherwise return the default
        // The bounds constrain what a USER sets. The script's own default is taken as written even
        // outside them: TradingView ran `input(0, minval = 1)` as 0 (v2 Chaikin Volatility strategy,
        // BINANCE:BTCUSDT 1h: its `x > Trigger` signals flip at 0, not at 1), and `input(20, maxval=0)` as 20
        // (Combo Backtest 123 Reversal & CMOabs, v4: all 240 trades follow LowBand = 20; clamped, 51 trades).
        const raw = currentId in this.userInputs ? this.userInputs[currentId] : plainValue(defval);
        const result = currentId in this.userInputs
            ? Context.constrainInput(raw, { ...plainMeta, defval: plainValue(defval) })
            : Context.constrainInput(raw, { ...plainMeta, minval: undefined, maxval: undefined, defval: plainValue(defval) });
        this.inputMemo[n] = { defval: written, title, type, meta, userSet, userVal, result };
        return result;
    }

    /** Whether the host overrode each input a script marked with `markInput`, by the global's name. */
    private overriddenInputs: Record<string, boolean> = {};

    /**
     * `name = input(...)`, for a global a security() expression may inline:
     * remembers whether the input just registered was set by the host. Returns
     * `value` unchanged.
     */
    public markInput(name: string, value: any): any {
        this.overriddenInputs[name] = INPUT_IDS[this.inputCounter - 1] in this.userInputs;
        return value;
    }

    /** Read from a security() sub-context too: the chart's context is the one that ran the input. */
    public inputOverridden(name: string): boolean {
        return (this.main ?? this).overriddenInputs[name] === true;
    }

    /** Set by `Session.setSymbolResolver` / `setTradingViewSymbols`: replaces an `input.symbol` default (`BTCUSDT` -> `BINANCE:BTCUSDT`). */
    public symbolResolver: ((bare: string) => string | undefined) | undefined = undefined;
    /** Each symbol default the resolver qualified, to the symbol as the script wrote it (`BATS:SPY` -> `SPY`). */
    public symbolAliases = new Map<string, string>();

    /** `registerInput`'s last answer for each input, by its position in the run. */
    private inputMemo: Array<{ defval: any; title: string; type: string; meta: Record<string, any>;
        userSet: boolean; userVal: any; result: any } | undefined> = [];

    /** Clamp to `minval`/`maxval` and fall back to the default outside `options`. */
    private static constrainInput(value: any, meta: Record<string, any>): any {
        const options = meta.options;
        if (Array.isArray(options) && options.length > 0 && !options.includes(value)) {
            return options.includes(meta.defval) ? meta.defval : options[0];
        }
        if (typeof value !== "number" || Number.isNaN(value)) return value;
        let out = value;
        if (typeof meta.minval === "number" && out < meta.minval) out = meta.minval;
        if (typeof meta.maxval === "number" && out > meta.maxval) out = meta.maxval;
        return out;
    }

    /**
     * SMART CALL EXECUTION
     * Handles:
     * 1. Registry Lookup (Values vs Functions)
     * 2. Context Injection
     * 3. Keyword Argument Resolution (kwargs)
     */
    /**
     * How the CURRENT call was written: which parameters the caller named, and
     * how many arguments it passed positionally.
     *
     * `call` flattens keyword arguments into the positional array below, which
     * is what a JavaScript function can receive — and that flattening throws
     * away the one thing an OVERLOADED built-in needs. `line.new` has two
     * published signatures, the registry holds one, and which slot a value
     * belongs to depends on whether the caller wrote it as `width = 3` or as
     * the fifth thing in the list. See `pointTail` in stdlib/drawings.ts.
     *
     * Set for the duration of one call and restored afterwards, so a built-in
     * that calls another does not read its caller's shape.
     */
    public keywordArguments: ReadonlySet<string> = new Set();

    /** How many arguments the caller passed before any keyword. */
    public positionalArguments: number = 0;

    /**
     * Resolve a trailing keyword bundle against a parameter list.
     *
     * The same rule the built-in path applies, over names the emitter supplies
     * rather than names the registry does. A gap is left `undefined` so the
     * emitted function's own JavaScript default takes over, which is how a
     * Pine parameter default is expressed.
     */
    private bindKeywordArguments(args: any[], params: string[], fname: string): any[] {
        const last = args[args.length - 1];
        const isBundle = last && typeof last === 'object' && !Array.isArray(last)
            && !(last instanceof Series) && last.constructor === Object
            && Object.keys(last).length > 0
            && Object.keys(last).every(k => k.startsWith(PREFIX));
        if (!isBundle) return args;

        const out = args.slice(0, -1);
        for (const [key, value] of Object.entries(last)) {
            const name = removePrefix(key);
            const index = params.indexOf(name);
            // Recorded, not guessed at: a keyword the signature does not name
            // is the same class of silence the built-in path tracks.
            if (index === -1) { this.droppedArguments.add(`${fname}(${name})`); continue; }
            while (out.length <= index) out.push(undefined);
            out[index] = value;
        }
        return out;
    }

    /**
     * Does `fname` have a parameter called `name` at THIS version?
     *
     * The stdlib is one implementation across versions, so a parameter added
     * for v6 — `active` on every input, `text_formatting` on labels — is on
     * the shared function. V6_ONLY_PARAMS says which those are, and below v6
     * they are treated as absent.
     */
    private parameterExists(fname: string, name: string): boolean {
        if (this.profile.version >= 6) return true;
        return !V6_ONLY_PARAMS[fname]?.includes(name);
    }

    /**
     * Positional arguments, re-slotted for the signature THIS version has.
     *
     * The stdlib keeps one signature per function, the union of every
     * version's, and two kinds of version difference sit in the middle of one:
     *
     *   below v6   a parameter v6 ADDED (V6_ONLY_PARAMS). Filled by position
     *              it is cleared, so it does what it did before it existed:
     *              nothing. Keyword use is refused separately, in the binding
     *              below.
     *   at v6      a function whose v6 order differs from the shared one —
     *              v6 removed `transp` and `when` from the middle of several.
     *              Positional arguments are placed BY NAME from V6_POSITIONAL:
     *              v6 `plot(close, "p", c, 2, style, false)` means trackprice =
     *              false, not transp. A name the shared signature lacks is
     *              dropped and recorded, like an unknown keyword.
     */
    private positionalForVersion(fname: string, params: readonly string[], positional: any[]): any[] {
        let byName = this.profile.version >= 6 ? V6_POSITIONAL[fname]
            : this.profile.version === 5 ? V5_POSITIONAL[fname] : V4_POSITIONAL[fname];
        // v5 `strategy.close_all("EOD")`: a string first is the comment, as at v6. TradingView v5
        // (_probes/r3rev2-2026-12/closeall ca_v5) closes every position with the exit signal "EOD"; v2-v4 refuse it
        // at compile time (the transpiler), and `strategy.close_all(true, "EXP")` keeps `when` first (r3s-2026-12/cab).
        if (this.profile.version === 5 && fname === "strategy.close_all" && positional.length > 0) {
            const first = positional[0] instanceof Series ? positional[0].valueOf() : positional[0];
            if (typeof first === "string") byName = V6_POSITIONAL[fname];
        }
        if (this.profile.version >= 6 || byName) {
            const order = byName;
            if (!order) return positional;
            const out: any[] = [];
            positional.forEach((value, i) => {
                const name = order[i];
                const at = name === undefined ? -1 : params.indexOf(name);
                if (at < 0) { this.droppedArguments.add(`${fname}(${name ?? `#${i + 1}`})`); return; }
                while (out.length < at) out.push(undefined);
                out[at] = value;
            });
            return out;
        }
        let out = positional;
        for (const name of V6_ONLY_PARAMS[fname] ?? []) {
            const at = params.indexOf(name);
            if (at >= 0 && at < out.length) {
                if (out === positional) out = [...positional];
                out[at] = undefined;
            }
        }
        return out;
    }

    /**
     * An exported function of a library written in another version than the script importing it: its body runs under
     * the library's own version rules (TradingView probes vprobe-plots2-2026-12 libk, tfp: a v6 library under a v5
     * script divides 15 / 16 as v6 and reads `timeframe.period` as "1D" on a daily chart, while the script reads "D").
     * Anything that is not a function (a constant) is returned as is.
     */
    public withLibraryVersion(version: number, member: any): any {
        if (typeof member !== "function") return member;
        const profile = profileFor(version as any);
        const self = this;
        const wrapped = function (this: any, ...args: any[]) {
            const outer = self.profile;
            self.profile = profile;
            try { return member.apply(this, args); } finally { self.profile = outer; }
        };
        Object.assign(wrapped, member);   // `__params`, read by `call` to place keyword arguments
        return wrapped;
    }

    /** v4/v5 user-function call sites whose arguments are all const: call id -> 1, or 2 when only if the caller's call was. */
    private constCallSites = new Map<string, number>();
    /** Per call path: was the user-function frame opened there a const call? */
    private constFrames = new Map<string, boolean>();

    /** v1-v4 `rsi(x, y)` call sites whose y is a float by type: the two-averages overload (see ta.rsi). */
    public floatYRsiSites = new Set<string>();
    public noteFloatYRsi(ids: string[]): void { for (const id of ids) this.floatYRsiSites.add(id); }
    /** Is the call running now one of `floatYRsiSites`? */
    public inFloatYRsi(): boolean {
        return this.floatYRsiSites.size > 0 && this.floatYRsiSites.has(this.callStack.top ?? "");
    }

    public noteConstCalls(rows: Array<[string, number]>): void {
        for (const [id, flag] of rows) this.constCallSites.set(id, flag);
    }

    /**
     * Inside a user function: was the call that opened this frame const (every argument const, one series or input
     * argument spoils it for every parameter)? An untyped v4/v5 parameter divides as an int then (TradingView probes
     * vprobe-plots3-2026-12 intp: `f(a) => a / 2`, `f(89)` is 44, `f3(89, close)` is 44.5).
     */
    public callIsConst(): boolean {
        return this.constFrames.get(this.callStack.path) === true;
    }

    /** v4+ user-function call sites with a read-through parameter: call id -> [const-argument bits, [bit, caller parameters it needs]]. */
    private paramConstSites = new Map<string, [number, Array<[number, number]>]>();
    /** Per call path: the bitmask of the parameters whose argument was const at the call that opened the frame. */
    private paramMasks = new Map<string, number>();

    public noteParamConst(rows: Array<[string, number, Array<[number, number]>]>): void {
        for (const [id, mask, deps] of rows) this.paramConstSites.set(id, [mask, deps]);
    }

    /**
     * Inside a user function: was the argument of parameter `idx` const at the call that opened this frame? A parameter named
     * like a built-in reads the built-in then and the parameter otherwise (v4 to v6, TradingView probes vprobe-final1-2026-12 pr, pk, pt).
     */
    public paramConst(idx: number): boolean {
        return (((this.paramMasks.get(this.callStack.path) ?? 0) >> idx) & 1) === 1;
    }

    /** The built-in series or value `name` as the script's global scope sees it, when a parameter of that name hides it. */
    public globalRead(name: string): any {
        return (this as any).__sandbox?.[`${PREFIX}${name}`];
    }

    public call(id: string, fn: Function, ...args: any[]) {
        // DIAGNOSTIC: If this triggers, the transpiler passed a null function reference
        if (typeof fn !== 'function') {
            throw new TypeError(`[Context.call] Execution error for ID "${id}": The provided reference is not a function. Check if the function exists in the stdlib.`);
        }

        const identity = id; 
        let constFrame = false;
        if (this.constCallSites.size) {
            const flag = this.constCallSites.get(id);
            constFrame = flag === 1 || (flag === 2 && this.constFrames.get(this.callStack.path) === true);
        }
        const site = this.paramConstSites.size ? this.paramConstSites.get(id) : undefined;
        const callerMask = site ? (this.paramMasks.get(this.callStack.path) ?? 0) : 0;
        const path = this.callStack.push(identity);
        if (this.constCallSites.size) this.constFrames.set(path, constFrame);
        if (site) {
            let mask = site[0];
            for (const [bit, need] of site[1]) if ((callerMask & need) === need) mask |= 1 << bit;
            this.paramMasks.set(path, mask);
        }
        let info = this.callIds.get(id);
        if (!info) {
            this.callIds.set(id, info = { fname: removePrefix(extractFunctionName(id)), userFrame: id.includes("$fn_") || id.startsWith("lib:"), entry: undefined, resolved: false });
        }

        // An imported library's function is a user function too (`lib:` ids): its `var` state is per call
        // site, as on TradingView (vprobe-open2 (b)).
        // A USER function's frame opens a series namespace; a built-in's does
        // not, because a built-in holds its state in a closure rather than in
        // `vars`. The emitter names every user function `<prefix>$fn_<name>`
        // and puts that name in the call id, which is what makes the two
        // tellable apart here.
        const userFrame = info.userFrame;
        if (userFrame) {
            this.seriesScopes.push(this.seriesScope);
            this.seriesScope = `${this.seriesScope}${identity}|`;
            this.frameSeqs.push(this.frameSeq);
            this.frameSeq = ++this.frameSeqCounter;
            this.frameArgs.push(this.argSeries);
            this.argSeries = Context.argSeriesOf(args);
            this.frameParamNames.push(this.paramNames);
            this.frameSiteRecs.push(this.siteRecs);
            this.siteRecs = null;
            this.paramNames = Array.isArray((fn as any).__params) ? (fn as any).__params : null;
            if (args.length) this.noteCallBar();
            if (this.paramNames && this.historyDeclared) this.recordParamArgs(this.paramNames, args);
        }

        // A BUILT-IN reached again on one bar overwrites that bar's slot
        // rather than appending a second one — see `barStateSnapshot`. User
        // frames are excluded: that is the rule for a series function's own
        // history, and a user function is an ordinary call that may
        // legitimately return two different things on one bar.
        const siteKey = userFrame ? "" : path;
        if (siteKey) {
            let reach = this.siteReach.get(siteKey);
            if (!reach) this.siteReach.set(siteKey, reach = { bar: -1, pass: -1, ever: false, probed: false, skipped: false });
            if (reach.bar === this.currentBarIndex && reach.pass === this.barPass) {
                if (reach.skipped) {
                    // A history run that takes rollback points only where the
                    // script is known to repeat a call: this is one it did not
                    // know. The run starts over knowing it (`Session.runHistory`).
                    this.missedRepeat = siteKey;
                    throw new Error(`'${removePrefix(extractFunctionName(id))}' was reached twice on bar ${this.currentBarIndex} without a rollback point.`);
                }
                this.restoreCallState(siteKey);
            } else {
                reach.bar = this.currentBarIndex;
                reach.pass = this.barPass;
                // Every site that owns series state gets a rollback point on
                // every bar, whether or not it has ever repeated.
                //
                // An earlier version took one only after a site had been SEEN
                // to repeat, to save the clone. That left a site which runs
                // singly for a while and only later starts repeating — a loop
                // whose bound grows — with no rollback point on the bar it
                // first repeats on. For a recursive state (`ema`, `rma`, `cum`,
                // `sar`) that bar's extra advance never washes out, so the
                // error was permanent rather than one bar wide.
                //
                // A site that has run and never asked for state is skipped,
                // which is what makes this affordable: the stateless builtins
                // are the ones called in bulk.
                //
                // Performance: a history run may be told where the script
                // repeats a call (`repeatingSites`), and then only those sites
                // keep the snapshot on every bar: a site that never repeats
                // never reads it, and cloning a 5,000-value buffer per site per
                // bar was most of a long run (77 s, now 11.8 s). A site is
                // still snapshotted once while stateful, so state that cannot
                // be cloned is refused as ever.
                //
                // Invariant: a site reached twice on a bar without a snapshot
                // throws (above) rather than rolling back to the wrong state,
                // and `Session.runHistory` restarts with it added, so results
                // equal those of a run that snapshots everything. Whatever
                // changes what a snapshot holds or when a site counts as
                // reached twice must keep that throw reachable.
                // Guarded by tests/v1/runtime/lazy_rollback_points.test.ts
                // (results) and rollback_snapshot_work.test.ts (cloning spared).
                reach.skipped = false;
                if (!reach.ever) {
                    reach.ever = true;
                    this.snapshotCallState(siteKey, id);
                } else if (this.statefulSites.has(siteKey)) {
                    if (!this.repeatingSites || !reach.probed || this.repeatingSites.has(siteKey)) {
                        reach.probed = true;
                        this.snapshotCallState(siteKey, id);
                    } else {
                        reach.skipped = true;
                    }
                }
            }
        }

        try {
            const fname = info.fname;
            if (!info.resolved) { info.entry = this.entryFor(fname); info.resolved = true; }
            const entry = info.entry;

            // 1. Check if the entry exists. If not, we default to standard call (fail-safe)
            if (!entry) {
                // A USER-DEFINED function. The built-in registry knows nothing
                // about it, so its parameter names come from the emitter, which
                // records them on the function as `__params`.
                //
                // Without this the keyword bundle was handed to the function as
                // the next POSITIONAL argument, so
                //
                //     averages.toTable(header = headerText, textSize = txtSize)
                //
                // — TradingView's own published maps example — put `{header:…}`
                // into `position` and returned `na`. No error: the script simply
                // drew nothing, and every value that depended on it was `na`.
                const params: unknown = (fn as any).__params;
                if (Array.isArray(params) && params.length > 0) {
                    return fn(...this.bindKeywordArguments(args, params as string[], fname));
                }
                // If we don't have metadata, we assume it's a standard JS function call
                return fn(...args);
            }

            // 2. Protect Static Values
            if (entry.is_value) {
                throw new Error(`TypeError: '${fname}' is a value, not a function. You cannot call it.`);
            }

            // 3. Handle Keyword Arguments
            //
            // A kwargs bundle is a plain object whose keys are ALL emitter-
            // prefixed — `{ opsv2_title: "x" }` — which is what `visitKw_args`
            // produces and what nothing else does.
            //
            // Shape alone is not enough, and the difference is not academic. A
            // `chart.point` is `{index, time, price}` and a user-defined type
            // instance is `{__type, …fields}`; both are plain objects, so
            //
            //     array.from(chart.point.from_index(0, 1), chart.point.from_index(1, 2))
            //
            // treated its SECOND point as keyword arguments and built a
            // one-element array. No error — just a polyline with half its
            // coordinates.
            const lastArg = args[args.length - 1];
            const looksLikeBundle = lastArg && typeof lastArg === 'object' && !Array.isArray(lastArg)
                            && !(lastArg instanceof Series) && lastArg.constructor === Object;
            const bundleKeys = looksLikeBundle ? Object.keys(lastArg) : [];
            const hasKwargs = looksLikeBundle
                            && bundleKeys.length > 0
                            && bundleKeys.every(k => k.startsWith(PREFIX));

            // The positional arguments, mapped onto THIS version's signature
            // before any keyword is placed — see positionalForVersion.
            const positionalArgs = this.positionalForVersion(
                fname, entry.args, hasKwargs ? args.slice(0, -1) : args);
            let finalArgs = positionalArgs;
            // Only a keyword call names anything; the others share one empty set.
            let namedHere: Set<string> = EMPTY_NAMES;
            let positionalHere = positionalArgs.length;

            if (hasKwargs) {
                const kwargs = lastArg;

                if (entry.args.length > 0) {
                    // Which parameter each keyword names depends on the call
                    // SITE alone: the names are written in the source. So the
                    // binding is worked out the first time the site runs, and
                    // the other bars only copy values across.
                    let plan = info.plan;
                    if (!plan) {
                        plan = { keys: [], indices: [], named: new Set<string>() };
                        const params = entry.args;
                        for (const key of Object.keys(kwargs)) {
                            let cleanKey = removePrefix(key);
                            // v1-v4 spelled a few keywords differently; see
                            // V4_RENAMED_PARAMS.
                            if (this.profile.version < 5) cleanKey = V4_RENAMED_PARAMS[fname]?.[cleanKey] ?? cleanKey;
                            // The maths functions' own keyword names (V5_KEYWORD_PARAMS); v4 `pow` already took `base`, `exponent`.
                            else cleanKey = V5_KEYWORD_PARAMS[fname]?.[cleanKey] ?? cleanKey;
                            if (this.profile.version < 5 && fname === "pow") cleanKey = POW_KEYWORD_PARAMS[cleanKey] ?? cleanKey;
                            // A parameter v6 ADDED to a function earlier versions
                            // share is not part of their signature: it is dropped
                            // and recorded below exactly as before it existed, so
                            // a v5 script naming it behaves as it always did.
                            const index = this.parameterExists(fname, cleanKey)
                                ? params.indexOf(cleanKey) : -1;
                            // A keyword the signature does not name is DROPPED, and
                            // silence is how that class of bug stayed hidden:
                            // `strategy.entry(when = …)` fired unconditionally,
                            // `input.int(minval = 1)` clamped nothing, `bgcolor(title
                            // = …)` named nothing, `plot(offset = …)` did not shift.
                            // Recording it makes the class visible — the corpus
                            // execution suite asserts this set is empty across 742
                            // scripts, so a signature that falls behind is caught
                            // rather than quietly ignoring what it is handed.
                            if (index === -1) this.droppedArguments.add(`${fname}(${cleanKey})`);
                            else plan.named.add(cleanKey);
                            plan.keys.push(key);
                            plan.indices.push(index);
                        }
                        info.plan = plan;
                    }
                    finalArgs = [...positionalArgs];
                    // An input's default given both by position and by name takes the positional one:
                    // `input(21, defval = 20)` is 21, `input(true, defval = false)` is true (TradingView v1 to v5,
                    // _probes/r3s-2026-12/dupdef and _probes/r3a-2026-12/batch4 p8-a-indup; v6 refuses to compile it).
                    const positionalWins = (fname === "input" || fname.startsWith("input.")) && this.profile.version < 6;
                    for (let k = 0; k < plan.keys.length; k++) {
                        const index = plan.indices[k];
                        if (index === -1) continue;
                        if (positionalWins && index < positionalArgs.length && positionalArgs[index] !== undefined) continue;
                        while (finalArgs.length <= index) finalArgs.push(undefined);
                        finalArgs[index] = kwargs[plan.keys[k]];
                    }
                    namedHere = plan.named;
                } else {
                    finalArgs = positionalArgs; 
                }
            }

            // 4. Execute with Context Injection
            // We use the entry's 'ref' as a backup if 'fn' passed from the VM is wonky,
            // but primarily we use the 'fn' passed by the transpiled code.
            const outerNamed = this.keywordArguments;
            const outerPositional = this.positionalArguments;
            this.keywordArguments = namedHere;
            this.positionalArguments = positionalHere;
            try {
                if (entry.uses_context) {
                    return fn(this, ...finalArgs);
                } else {
                    return fn(...finalArgs);
                }
            } finally {
                this.keywordArguments = outerNamed;
                this.positionalArguments = outerPositional;
            }

        } catch (e) {
            this.locateError(e, identity);
            throw e;
        } finally {
            if (userFrame) {
                this.seriesScope = this.seriesScopes.pop()!;
                this.frameSeq = this.frameSeqs.pop()!;
                this.argSeries = this.frameArgs.pop()!;
                this.paramNames = this.frameParamNames.pop() ?? null;
                this.siteRecs = this.frameSiteRecs.pop() ?? null;
            }
            this.callStack.pop();
        }
    }

    /**
     * Pins a runtime error to the Pine source position of the call it passed
     * through, so the host can say WHERE the script failed.
     *
     * Every call id carries its position -- `array.get@L45:C12`, and
     * `array.get@L4:C14@L` for a call inside the library imported as `L` -- so
     * the position costs nothing until something throws: this runs only on
     * the way out, once per frame, and the first frame an error passes through
     * is the innermost call, which is the one that raised it. It is a property
     * of the error rather than text in its message, which other code matches.
     *
     * An error inside a library is located at the library's own line, and
     * the first frame outside it -- the call in the user's own script, the
     * line an editor can show -- is kept as `caller`.
     *
     * Not covered: an error raised in script code that is not inside any call
     * (nothing the stdlib throws is), which has no position to report.
     */
    private locateError(e: unknown, id: string): void {
        if (e === null || typeof e !== "object") return;
        const err = e as { pine?: PineLocation };
        const at = parseCallPosition(id);
        if (!at) return;
        if (!err.pine) {
            err.pine = { line: Number(at[1]), col: Number(at[2]), ...(at[3] ? { library: at[3] } : {}) };
        } else if (err.pine.library && !err.pine.caller && !at[3]) {
            err.pine.caller = { line: Number(at[1]), col: Number(at[2]) };
        }
    }

    /**
     * Resolves a built-in by name straight from the registry.
     *
     * Pine keeps functions and variables in separate namespaces, so
     * `sma = sma(close, 10)` is legal and common. The emitted JavaScript has no
     * such separation: `let opsv2_sma = ...` shadows the sandbox binding, and
     * the call inside its own initialiser saw the variable (undefined) instead
     * of the function. The transpiler routes shadowed built-in callees here.
     */
    /**
     * The stdlib entry for `name` AT THIS SCRIPT'S VERSION.
     *
     * `REGISTRY` is deliberately the union of every version's view, so a few
     * names carry two meanings in it and the union's last writer decides which
     * one survives. `float`, `bool` and `string` are the v1–v3 `input()` type
     * CONSTANTS and v4's casting FUNCTIONS; `session` is a v1–v3 constant and a
     * v5 namespace. Reading the union directly handed a v4 script the string
     * "float" where it had called `float(na)` — "[Context.call] ... The
     * provided reference is not a function".
     *
     * This is the preference `createStdlib` already applies to the sandbox,
     * applied to the CALL path as well. Falling back to the union keeps a name
     * the view does not carry resolvable: the transpiler has already decided
     * what a script may spell, and the runtime is not the place to refuse a
     * second time.
     */
    private entryFor(name: string) {
        let entry = this.entries.get(name);
        if (entry === undefined && !this.entries.has(name)) {
            entry = viewFor(this.profile.version)[name] ?? REGISTRY[name];
            this.entries.set(name, entry);
        }
        return entry;
    }

    /** `entryFor`'s answers: the registries are large and the same few names are asked for on every bar. */
    private entries: Map<string, any> = new Map();

    public builtin(name: string): any {
        // A colour constant reads the profile's palette, as the sandbox's own
        // `color.lime` does (createStdlib): this path is taken when the script binds
        // a name `color`, and read core.ts's fallback (#CDDC39) where TradingView
        // draws v6's color.lime as #00E676.
        const palette = this.profile.defaults.palette;
        if (palette && Object.prototype.hasOwnProperty.call(palette, name)) return palette[name];
        return this.entryFor(name)?.ref;
    }

    /**
     * `and` over operands that have ALREADY been evaluated.
     *
     * Pine does not short-circuit, so the emitter passes every operand as an
     * argument and lets JavaScript's own evaluation order do the work. The
     * body is trivial on purpose: all the meaning is in the call having
     * happened at all. See visitAnd_expr in transpiler/v1/ToJsVisitor.ts.
     */
    public allOf(...operands: boolean[]): boolean {
        for (const o of operands) if (!o) return false;
        return true;
    }

    /** `or` over operands that have already been evaluated. See `allOf`. */
    public anyOf(...operands: boolean[]): boolean {
        for (const o of operands) if (o) return true;
        return false;
    }

    /**
     * Per call site: the bar and pass it was last reached on, and whether it
     * has run at all. One lookup per call where there were three.
     */
    private siteReach: Map<string, { bar: number; pass: number; ever: boolean; probed: boolean; skipped: boolean }> = new Map();

    /**
     * The call sites a script is known to reach more than once on a bar. Null
     * (the default, and always for a forming bar) takes a rollback point at
     * every stateful site on every bar; a set takes one only at the sites in it,
     * and `missedRepeat` reports the first site that needed one and had none.
     *
     * Performance: only `Session.runHistory` sets it, for the history bars,
     * which are never re-ticked. A live or forming bar is re-ticked and rolled
     * back at every site, so it must keep this null: `runHistoryOnce` resets it
     * before returning, and anything else that runs bars must not set it.
     * Guarded by tests/v1/runtime/rollback_snapshot_work.test.ts. See
     * docs/common/ARCHITECTURE.md ("Performance invariants").
     */
    public repeatingSites: Set<string> | null = null;

    /** The site that was reached again on a bar with no rollback point; see `repeatingSites`. */
    public missedRepeat: string | null = null;

    /** Counts passes over a bar: `forgetBarProgress` starts a new one. */
    private barPass = 0;

    /**
     * Call sites that own series state, learned the first time one asks for it.
     *
     * A site that has run and never asked — `hl2`, `math.abs`, `array.get` —
     * has nothing to roll back, so it is skipped entirely. Without this every
     * stateless call took the snapshot path on every bar.
     */
    private statefulSites: Set<string> = new Set();

    /**
     * State keys at or beneath each call site, so a rollback does not have to
     * scan every state in the run to find the handful it owns.
     *
     * A built-in may call another through `ctx.call` — `ta.stoch` delegates to
     * `ta.highest` — and the nested state hangs below the outer site's key, so
     * rolling the outer one back has to take the inner ones with it.
     */
    private stateKeysBySite: Map<string, Set<string>> = new Map();

    /** State keys already indexed in `stateKeysBySite`. */
    private indexedStateKeys: Set<string> = new Set();


    /**
     * Rollback points for the sites in `repeatableCalls`, taken at their first
     * reach of the bar, and dropped by `forgetBarProgress` when the bar moves
     * on or is re-run. The per-entry `bar` is still checked, because a host
     * may drive the stdlib directly and never call `setBar` at all.
     *
     * ── One slot per BAR, not one per call ─────────────────────────────────
     *
     * A series function's history has one slot per bar. Reaching its call site
     * again on the same bar OVERWRITES that bar's slot rather than appending a
     * second one, and the value returned is the one including whatever was
     * just written. Earlier bars keep whatever their LAST reach wrote.
     *
     * That one rule accounts for every loop probe TradingView has answered:
     *
     *   - Same arguments every reach (the loops export): each reach writes the
     *     same value into the same slot, so all three reads agree and
     *     `loopEma / 3` equals a plain `ta.ema(close, 10)` on all 2,475 bars.
     *   - Different arguments (the loopargs export): each reach overwrites,
     *     and the three reads differ. Replaying this rule against that export
     *     reproduces TradingView on all 2,464 bars it reports, na-parity
     *     included — where "the first reach wins", "the last reach wins" and
     *     "each reach keeps its own history" each miss every single bar.
     *   - Never reached at all: nothing is written, so the history does not
     *     advance and the site goes STALE. `probe_call_inside_if` and
     *     `probe_ternary_both_arms` both confirm that, and it is why this is
     *     not symmetric with the two cases above.
     *
     * Overwriting is implemented as rollback-and-rerun, which is the same
     * thing from the outside and does not require every stateful built-in to
     * grow a re-entry path of its own.
     *
     * Which sites get one, and why not all of them, is at the call site in
     * `call()`.
     */
    private barStateSnapshot: Map<string, { bar: number; states: Map<string, any> }> = new Map();

    /**
     * Forgets everything scoped to ONE PASS over the current bar.
     *
     * Called at the top of `setBar`, which covers every bar and every re-tick
     * of a forming one, and again from `restoreSnapshot` so that rolling back
     * to a baseline restores this too. "One pass" includes the script's own
     * execution-order counters, not just the broker's bookkeeping.
     *
     * The two order guards are the subtle half. They are NOT part of
     * `captureSnapshot`, so a rollback restored the broker's position and its
     * pending orders while leaving the guards saying "already done for this
     * bar". Tick 2 then skipped both the market fills and the pending-order
     * matching, and the script saw a position that had already been closed.
     *
     * `repeatableCalls` deliberately survives: which sites repeat is learned
     * about the SCRIPT, not about the bar.
     */
    private forgetBarProgress(): void {
        this.barPass++;
        this.barStateSnapshot.clear();
        this._marketOrdersFilledBar = -1;
        (this as any)._ordersProcessedBar = undefined;

        // `input()` numbers its calls in execution order, and the script body
        // runs again on every bar, so the counter has to restart with it.
        //
        // It did not, and both consequences were silent. The ids drifted — the
        // same `input.int` was `input_0` on bar 0, `input_1` on bar 1 — so a
        // host's override, keyed by the id it was given, applied to the FIRST
        // BAR ONLY and every later bar silently used the default. And
        // `inputDefs` gained an entry per bar, so a 2,000-bar run reported
        // 2,000 inputs for a script with one.
        this.inputCounter = 0;
    }

    /** Every state entry belonging to `key` or nested beneath it. */
    private collectCallState(key: string): Map<string, any> {
        const out = new Map<string, any>();
        for (const k of this.stateKeysBySite.get(key) ?? []) {
            if (this.states.has(k)) out.set(k, this.states.get(k));
        }
        return out;
    }

    /** Remembers `key`'s state so a later reach on this bar can undo its own. */
    private snapshotCallState(key: string, id: string): void {
        const live = this.collectCallState(key);
        const copy = new Map<string, any>();
        for (const [k, v] of live) {
            try {
                copy.set(k, cloneState(v));
            } catch {
                // Refusing beats rolling back half a state. A built-in whose
                // state holds something uncloneable cannot take part in this,
                // and silently skipping the rollback would make it wrong only
                // inside loops, which is the hardest place to notice.
                throw new Error(
                    `'${removePrefix(extractFunctionName(id))}' is reached more than ` +
                    `once on one bar, and its internal state cannot be rolled back ` +
                    `to the start of the bar. Hoist the call out of the loop.`,
                );
            }
        }
        this.barStateSnapshot.set(key, { bar: this.currentBarIndex, states: copy });
    }

    /** Puts `key` back as it was at the start of the bar. */
    private restoreCallState(key: string): void {
        const saved = this.barStateSnapshot.get(key);
        // A rollback point from an earlier bar is not a rollback point for
        // this one: the bar it belonged to has been committed.
        if (!saved || saved.bar !== this.currentBarIndex) return;
        for (const k of this.stateKeysBySite.get(key) ?? []) this.states.delete(k);
        for (const [k, v] of saved.states) this.states.set(k, cloneState(v));
    }

    public getPersistentState<T>(initFn: () => T): T {
        const key = this.callStack.length > 0 ? this.callStack.path : "global";

        // Index the key under its own site and every site it nests inside, so
        // `collectCallState` is a lookup rather than a scan. Once per key: the
        // index only ever grows, and is emptied with `reset`.
        if (!this.indexedStateKeys.has(key)) {
            this.indexedStateKeys.add(key);
            for (const prefix of this.callStack.keys) {
                this.statefulSites.add(prefix);
                let owned = this.stateKeysBySite.get(prefix);
                if (!owned) { owned = new Set(); this.stateKeysBySite.set(prefix, owned); }
                owned.add(key);
            }
        }

        if (!this.states.has(key)) {
            this.states.set(key, initFn());
        }
        return this.states.get(key);
    }

    // --- v4 `var` / `varip` declarations ---------------------------------
    //
    // Lives on the shared base rather than in runtime/v4/ because the runtime is
    // one implementation across versions by design
    // (docs/common/ARCHITECTURE.md ("Design rules")). Only V4ToJsVisitor can emit
    // a call to it: v1–v3 have no `var` token, so their scripts cannot reach it.

    /** Declaration sites whose initialiser has already run, keyed by @L:C. */
    private varInitialised: Set<string> = new Set();

    /** `varip` declaration sites (scoped keys): their initialised mark survives a rollback, as their value does. */
    private varipKeys: Set<string> = new Set();

    /** Series declared `varip`, exempt from intra-bar rollback. */
    private varipSeries: Set<string> = new Set();

    /** Every series declared `var` or `varip`, by scoped name: what drawing eviction treats as a holder. */
    private varSeries: Set<string> = new Set();

    /**
     * `var x = expr` — initialise ONCE, then persist across bars.
     *
     * The initialiser is passed as a thunk, not a value: `var x = expr` must not
     * evaluate `expr` after the first bar. Passing the value would evaluate it
     * every bar and throw the result away, which is invisible for `0.0` and
     * quite visible for `var count = count + 1` or anything with a side effect.
     *
     * Persistence re-stamps the LAST value onto the current bar, read from
     * `valueOf()` rather than `get(1)`. The two differ exactly when the variable
     * was last written on an earlier bar than the previous one — a `var` inside
     * a conditional block — where `get(1)` finds a hole and returns NaN while
     * `valueOf()` returns the value that is actually still held. Pine persists
     * the value, so `valueOf()` is the right question.
     *
     * Re-stamping every bar is also what makes `:=` work unchanged: it writes
     * the current bar's slot through `new_var`, and the next bar carries that
     * forward. No write-back path and no coupling to the assignment emitter.
     *
     * @param key  the declaration's @L<line>:C<col> site, so two DIFFERENT
     *             `var` declarations do not share an initialised flag.
     *
     * ── `var` inside a user function ────────────────────────────────────────
     *
     * Every call site gets its OWN `var`, which is what Pine does — "each
     * function call has its own instance of the series variables". Given
     *
     *     f() =>
     *         var c = 0
     *         c := c + 1
     *         c
     *     a = f()
     *     b = f()
     *
     * both `a` and `b` count 1,2,3.
     *
     * This was wrong for a long time, and the note that stood here explained
     * why keying the initialised flag on the call stack was not enough: the
     * SERIES NAME was shared too, so per-site flags only redistributed the
     * error. Both halves are now in place — `seriesScope` gives each frame its
     * own namespace in `vars`, and this method scopes the flag into the same
     * namespace — so `key` alone is the declaration SITE and the frame supplies
     * the instance.
     *
     * `varipSeries` is scoped with them, so a `varip x` in one frame and a
     * `var x` in another are no longer one series and no longer share an
     * exemption from rollback.
     */
    public var_def(name: string, key: string, initFn: () => any, ip: boolean = false): Series {
        // Both the series and the "has this site run yet" flag live in the
        // FRAME. The flag has to: `var c = 0` at one call site must not count
        // as initialised for another, or the second site would read the first
        // one's empty slot and get na forever.
        const scopedName = this.scoped(name);
        const scopedKey = this.scoped(key);
        if (ip) { this.varipSeries.add(scopedName); this.varipKeys.add(scopedKey); }
        this.varSeries.add(scopedName);

        if (this.varInitialised.has(scopedKey)) {
            const held = this.vars.get(scopedName);
            return this.new_var(name, held ? held.valueOf() : NaN);
        }

        this.varInitialised.add(scopedKey);
        return this.new_var(name, initFn());
    }

    // --- Series Management ---

    /**
     * Pine truthiness, for anything used as a CONDITION.
     *
     * ── Why this exists ─────────────────────────────────────────────────────
     *
     * `new_var` returns a Series, and in JavaScript EVERY object is truthy. So
     * a condition stored in a variable was permanently true:
     *
     *     up = close > open        // a Series wrapping true/false
     *     plot(up ? 1 : 0)         // 1 on every bar, forever
     *
     * Relational operators hid it — `close > open` coerces through valueOf() and
     * works — but `?:`, `if`, `and`, `or` and `not` use ToBoolean, which does not
     * consult valueOf(). Naming a condition and reusing it is how nearly every
     * published script is written, so every branch in them was taken.
     *
     * The corpus suite could not see this: a script whose conditions are all
     * true still runs and still plots finite numbers.
     *
     * ── The rule ────────────────────────────────────────────────────────────
     *
     * Unwrap first, then apply Pine's own conversion: `na` is false, 0 is false,
     * any other number is true. v1–v3 coerce numbers to bool freely (`isSunday()
     * and openPrice ? ...` is published v1), so this must accept numbers rather
     * than demand a bool.
     */
    public truthy(v: any): boolean {
        const x = v instanceof Series ? v.valueOf() : v;
        if (x === null || x === undefined) return false;
        if (typeof x === "number") return !Number.isNaN(x) && x !== 0;
        return Boolean(x);
    }

    /**
     * FACTORY: Creates or Updates a Series Object.
     */
    public new_var(name: string, val: any): Series {
        const key = this.scoped(name);
        let series = this.vars.get(key);
        
        if (!series) {
            series = new Series(this, key);
            this.vars.set(key, series);
        }

        let resolvedVal: any;
        
        if (val && typeof val.get === 'function' && typeof val.valueOf === 'function') {
             resolvedVal = val.valueOf();
        } else {
             resolvedVal = val;
        }

        return series.update(resolvedVal);
    }

    /**
     * `new_var` for the series behind a history reference on an expression,
     * `(close + 0)[3]`: bar-indexed, carrying its last value over the bars the
     * expression was not evaluated on. See `Series.updateCarry`.
     */
    /**
     * A lazy security parameter read inside the `security()` expression (transpiler:
     * `collectLazySecurityParams`): `arg` is the caller's argument as a thunk, run here, in the
     * requested context, and kept as a series of that context. A plain value (a v5 default
     * parameter, or a caller the transpiler did not rewrite) is taken as is.
     */
    public lazySeries(name: string, arg: any): Series {
        return this.new_anon(name, typeof arg === "function" ? arg() : arg);
    }

    public new_anon(name: string, val: any): Series {
        const key = this.scoped(name);
        let series = this.vars.get(key);
        if (!series) {
            series = new Series(this, key);
            this.vars.set(key, series);
        }
        const resolvedVal = val && typeof val.get === 'function' && typeof val.valueOf === 'function'
            ? val.valueOf() : val;
        return series.updateCarry(resolvedVal);
    }

    /**
     * FACTORY (Tuple): Handles assignments like [a, b] = func()
     */
    public new_vars(names: string[], values: any): Series[] {
        const vals = Array.isArray(values) ? values : [values];

        return names.map((name, index) => {
            if (index >= vals.length) return this.new_var(name, NaN);

            const raw = vals[index];
            const unwrapped = (raw !== null && raw !== undefined && typeof raw.valueOf === "function")
                ? raw.valueOf() : raw;

            // NON-NUMERIC ELEMENTS SURVIVE. `Number()` was applied to every
            // element, which is right for `[m, s, h] = macd(...)` and wrong for
            // a v4 tuple expression:
            //
            //     [price, currency] = security(sym, "D", [close, syminfo.currency])
            //
            // where the second element is a string and came out `na`.
            // So do references: a user-defined type instance, map or matrix returned in a
            // tuple (`[ok, line] = inspect(...)`) was Number()'d into na.
            if (typeof unwrapped === "string" || typeof unwrapped === "boolean"
                || Array.isArray(unwrapped) || (typeof unwrapped === "object" && unwrapped !== null)) {
                return this.new_var(name, unwrapped);
            }

            // An na object element is null, and Number(null) is 0: it then read as a value, so `na(x)` was
            // false and `x.field` raised RE10041 (probes _probes/r3a-2026-12/e6, v5 and v6).
            if (unwrapped === null || unwrapped === undefined) return this.new_var(name, NaN);
            const numVal = Number(unwrapped);
            return this.new_var(name, isNaN(numVal) ? NaN : numVal);
        });
    }

    /**
     * `for … in` — one iteration handle over an array, matrix or map.
     *
     * Yields `[key, value]` pairs. What those mean is the collection's business,
     * and the manual states each one:
     *
     *   array   "item ... holds sequential values or references from the
     *            specified collection_id" and index is "the index ... of the
     *            retrieved item"
     *   matrix  the item is a ROW array, and the index is "the row's position
     *            within the matrix"
     *   map     "the index contains the key, and item contains the associated
     *            value from each key-value pair"
     *
     * A matrix is represented as an array of row arrays, so it needs no branch
     * of its own here: iterating an array of rows already yields rows.
     *
     * ── The size rule is different for maps, so the code is too ──────────────
     *
     * "Scripts can modify the sizes of arrays and matrices directly within a
     *  for…in loop's local scope. When a for…in loop changes the size of a
     *  collection during an iteration, the loop's header uses the UPDATED size
     *  to control subsequent iterations."
     *
     * That is why the array branch re-reads `.length` every step instead of
     * capturing it once. A snapshot would run past the end of a shrunk array
     * and stop short of a grown one.
     *
     * "Attempting to add or remove a map's key-value pairs while looping
     *  through it with this structure typically causes a runtime error."
     *
     * So the map branch does the opposite: it takes the keys once and then
     * REFUSES a size change, rather than silently iterating a stale key list.
     * `arity` is how many loop variables the script wrote, which is what makes
     * the single-variable form on a map reportable — the manual's second form
     * is the only one maps accept.
     */
    public *forIn(collection: any, arity: number, at: string): Generator<[any, any]> {
        // An array.slice view reads its source first (TradingView, _probes/r3rev2-2026-12/slice5, slice6 readers).
        const c = freshArray(collection && typeof collection.valueOf === "function"
            ? collection.valueOf()
            : collection);

        if (c instanceof Map) {
            if (arity !== 2) {
                throw new Error(
                    `for … in at ${at}: iterating a map needs two loop variables — ` +
                    `write 'for [key, value] in ...'.`,
                );
            }
            const size = c.size;
            for (const key of [...c.keys()]) {
                if (c.size !== size) {
                    throw new Error(
                        `for … in at ${at}: the map changed size during iteration. ` +
                        `Pine does not allow adding or removing key-value pairs inside ` +
                        `a for … in over the same map.`,
                    );
                }
                yield [key, c.get(key)];
            }
            return;
        }

        if (!Array.isArray(c)) {
            throw new Error(
                `for … in at ${at}: expected an array, matrix or map, got ` +
                `${c === undefined || c === null ? "na" : typeof c}.`,
            );
        }

        // `.length` re-read each step, deliberately — see above.
        for (let i = 0; i < c.length; i++) yield [i, c[i]];
    }

    /**
     * The emitted names the script reads the history of (`x[1]`), declared by the program prologue. Until a
     * script declares, every series keeps all its history. See `keepsHistory`.
     */
    private historyReads = new Set<string>();
    private historyDeclared = false;
    public declareHistoryReads(names: string[]): void {
        this.historyDeclared = true;
        for (const n of names) this.historyReads.add(n);
    }

    /**
     * Does the series `id` have to keep the objects (arrays, maps, matrices, UDTs) of past bars? Only a
     * script variable that is subscripted somewhere does; the rest keep their current value only. Anything
     * the emitter reads under a key it does not declare (anonymous, inlined, lazy and built-in series) keeps all.
     */
    public keepsHistory(id: string): boolean {
        if (!this.historyDeclared) return true;
        const tail = id.slice(id.lastIndexOf("$") + 1);
        if (!tail.startsWith("opsv2_") || /^opsv2_(anon|inl|lazy|builtin)/.test(tail)) return true;
        return this.historyReads.has(tail);
    }

    /**
     * v1-v3 history limit (TradingView RE10008, 5000 bars; probes vprobe-errorsE-2026-12). TradingView grows a
     * series' history buffer in steps: an offset that climbs bar by bar passes room for 4347 and the next step
     * is 7032 bars, which is past the limit ("close[n]" errors on bar 4348 with 7032 bars back, while
     * close[min(n, 4347)] is clean); a jump straight to an offset is allowed up to 5000 and errors with the offset
     * itself above it. Only the 4348..7032 step is modelled: growth from a smaller room is not probed.
     */
    private legacyReach = new WeakMap<object, number>();
    private checkLegacyHistory(target: any, id: string, offset: number): void {
        offset = Number(offset);
        if (!(offset > 0)) return;
        const key: object | undefined = target && typeof target === "object" ? target : this.findSeries(id);
        if (!key) return;
        const reached = this.legacyReach.get(key) ?? 0;
        if (offset <= reached) return;
        this.legacyReach.set(key, offset);
        let room = offset;
        if (reached >= 4347 && offset > 4347 && offset <= 7032) room = 7032;
        if (room > 5000)
            throw new Error(`The script attempts to reference historical data that is too far from the current bar (${room} bars back). The history-referencing length for the expression must be a value between 0 and 5000.`);
    }

    /**
     * Universal History Accessor (Called by transpiled code: [])
     */
    public get(target: any, offset: number, id: string, blockLocal: boolean = false): number {
        // `x[na]` reads the current bar (TradingView captures: popular-author batch 2026-11-21 v6;
        // vprobe-plots2-2026-12 fraco2 v1-v6): an na offset is 0 in every version, whether it
        // arrives as a number or a Series. A fractional Series offset is truncated below.
        if (typeof offset !== "number") {
            const o = offset !== null && offset !== undefined && typeof (offset as any).valueOf === "function" ? (offset as any).valueOf() : offset;
            offset = typeof o === "number" && !Number.isNaN(o) ? o : 0;
        } else if (offset !== offset) offset = 0;
        if (this.profile.version < 4 && offset > 0) this.checkLegacyHistory(target, id, offset);
        // TradingView RE10007: "Invalid number of bars back specified in the history-referencing operator.
        // It accepts a value between 0 and 10000." (captures f85d4ad1c7: high[bar_index] at bar 10001;
        // 93bc3e6274: close[bar_index] at bar 17110). Only the script's own `[]` is limited: the engine's
        // reads (ta.obv and the other volume indicators catching up from bar 0, parameter history) call
        // Series.get directly and are not.
        if (offset > 10000) throw new Error("Invalid number of bars back specified in the history-referencing operator. It accepts a value between 0 and 10000.");
        // A fractional offset reads the bar its integer part names: `int sh = len / 2 + 1` with
        // input.int(21) holds 11.5 on TradingView, and `close[sh]` is `close[11]`
        // (probe dev-docs/tv-parity/_probes/plots-2026-12/intdecl, v5).
        if (typeof offset === "number" && offset % 1 !== 0 && Number.isFinite(offset)) offset = Math.trunc(offset);
        // Case A: Series Object (Duck Typing check for speed)
        // Case B: Raw Number (Expression) -> Fallback to Local History Lookup
        //
        // The series is resolved ONCE and kept, because the v6 rule below
        // needs it again: re-resolving it by name repeated the scoped map
        // search on every na history read, float and int series included.
        const series = target && typeof target.get === 'function' ? target : this.findSeries(id);
        // A parameter: the argument was an expression (no series of its own), or a
        // series that is not a built-in's. Its history is the value this call SITE
        // was handed on its previous calls, not the caller variable's bar history.
        //
        // A BUILT-IN series handed as the argument (`f(high)`, then `h[i]`) carries the same way: capture
        // n152 (v6, a 1-D k-means called every 10th bar reading `h[i]`/`l[i]` up to 179 bars back) gives
        // TradingView's zone centres exactly only when high/low carry like the user series argument
        // does; reading them per bar gave other centres. `close[n]` written in the body stays per bar
        // (fn-history probe), so the built-in counts only when `id` names one of the parameters.
        const param = this.seriesScope !== "" && (series
            ? series === target && this.argSeries.includes(series) && (this.isUserArgSeries(series) || this.namesParam(id))
            : target !== undefined && target !== null && typeof target !== 'object');
        // The call-site path returns here too, but through the bool rule below.
        const site = !param && series && series === target && this.seriesScope !== "" ? this.callSiteRecord(series) : null;
        const found = param
            ? this.paramHistory(series ?? target, offset, id, series)
            : site
                ? this.callSiteHistory(series, offset, site)
                // A variable declared in an `if`/`switch` branch: its history moves on only when the branch runs
                // (the emitter's `declaredInLocalBlock`).
                : series ? (blockLocal ? series.getExec(offset) : series.get(offset)) : NaN;

        // v6, MG §"Boolean values cannot be na": "`[]` on a bool variable on
        // the first bar returns false in v6, not na." A bool series is
        // recognised by its CURRENT value, which is the only one guaranteed to
        // exist when history runs out.
        //
        // Decided at run time rather than by the emitter, so a bool that the
        // static pass cannot see — a function local, a UDT field read into a
        // variable — is covered too. Gated on the profile flag, so v1–v5 keep
        // their `na`. History past the start reads back as null from a Series
        // and NaN from the fallback, so both count as "ran out".
        if (this.profile.defaults.boolsCanBeNa === false && (series || param)
            && (found === null || found === undefined || (typeof found === "number" && Number.isNaN(found)))
            && typeof (series ? series.get(0) : target) === "boolean") {
            return false as any;
        }
        return found;
    }

    /**
     * A user variable declared OUTSIDE the running function: not one of its own
     * locals (their ids carry the frame's scope) and not a built-in series.
     */
    private isOuterUserSeries(series: any): boolean {
        const id = series.id;
        return typeof id === "string" && !id.startsWith(this.seriesScope) && !BASE_SERIES.has(id)
            && !id.startsWith("opsv2_builtin_hist_")   // a built-in's history, kept every bar
            && !this.argSeries.includes(series);
    }

    /**
     * A built-in variable read with `[]` in a function body whose history is kept per CALL SITE, as a
     * script variable's is (`callSiteHistory`). TradingView probes r4e6-2026-12 q10_fnhist, q12_fnbuiltin
     * and q15_fnbuiltin2 (a function called on 3 bars of every 7, `x[3]` in its body):
     *   - v2 and v3: every built-in carries this way, `close` and `time` included;
     *   - v4: open, high, low, close, volume and time are read by bar, the rest per call site
     *     (`bar_index`, hl2, hlc3, ohlc4, tr, dayofmonth, hour);
     *   - v5 and v6: hl2, hlc3, ohlc4, hlcc4 and time_close are read by bar too; `bar_index`, ta.tr, ta.obv,
     *     dayofmonth, hour, minute, year, month, dayofweek and weekofyear stay per call site.
     * A hoisted built-in's id carries its name after a `$` (`hoistBuiltinHistory`).
     */
    private isCallSiteBuiltin(series: any): boolean {
        const id = series.id;
        if (typeof id !== "string" || this.argSeries.includes(series)) return false;
        let name: string;
        if (id.startsWith("opsv2_builtin_hist_")) {
            const at = id.indexOf("$");
            if (at < 0) return false;
            name = id.slice(at + 1);
        } else if (BASE_SERIES.has(id)) name = id.slice(6);
        else return false;
        const v = this.profile.version;
        if (v < 4) return true;
        if (BAR_SERIES.has(name)) return false;
        return !(v >= 5 && V5_BAR_SERIES.has(name));
    }

    /** `id` (`<frame>$opsv2_<name>`, as the emitter writes a history read) names a parameter of the running function. */
    private namesParam(id: string): boolean {
        const params = this.paramNames;
        if (!params || typeof id !== "string") return false;
        const name = id.slice(id.lastIndexOf("$") + 1);
        return params.some(p => name === "opsv2_" + p);
    }

    /** An argument series that belongs to the script, not a built-in's bar series. */
    private isUserArgSeries(series: any): boolean {
        const id = series.id;
        return typeof id === "string" && !BASE_SERIES.has(id) && !id.startsWith("opsv2_builtin_hist_");
    }

    /**
     * The bars this call SITE ran on (the frame just opened), as flat [first, last] runs, so a
     * parameter's history can tell a bar the site skipped from one it ran on (`paramHistory`).
     * Only sites handed an argument keep it; runs older than 5,000 bars (the most history
     * Pine can read) are dropped.
     */
    private noteCallBar(): void {
        const key = `${this.seriesScope}|calls`;
        let runs = this.states.get(key) as number[] | undefined;
        if (!runs) this.states.set(key, runs = []);
        const bar = this.currentBarIndex, n = runs.length;
        if (n && runs[n - 1] >= bar) return;
        if (n && runs[n - 1] === bar - 1) runs[n - 1] = bar;
        else runs.push(bar, bar);
        if (runs.length > 64 && runs[1] < bar - 5001) {
            let k = 0;
            while (k < runs.length && runs[k + 1] < bar - 5001) k += 2;
            runs.splice(0, k);
        }
    }

    /** The last bar at or before `want` this site ran on, or -1 (none recorded). */
    private lastCallBar(want: number): number {
        const runs = this.states.get(`${this.seriesScope}|calls`) as number[] | undefined;
        if (!runs) return -1;
        for (let k = runs.length - 2; k >= 0; k -= 2) {
            if (runs[k] <= want) return Math.min(runs[k + 1], want);
        }
        return -1;
    }

    /**
     * `p[n]` on a function PARAMETER: what this call SITE was handed, as it was AT THE CALL, at its
     * last call at or before the bar n bars back (carried over the bars the site did not run; na
     * before its first call). TradingView capture, popular-author batch 2026-11-21: `f(close * 2)`
     * is not na, and `f(v)` with `v` reassigned after the call reads the argument, not `v`'s
     * end-of-bar value. Capture n110 (v6): `atr[5]` and `avgVol[2..8]` on parameters of functions
     * called only on pivot bars read the PREVIOUS call's argument; all 7 levels' prices reproduce to
     * the last digit. TradingView probes triage/r5 q1 (a call every 4th bar: variable AND expression
     * arguments both carry) and triage/r2 u3 (every 3rd bar). Where the site ran on that bar, a series
     * argument is its own bar history (tests/v6/runtime/fn_callsite_history_tv.test.ts).
     */
    private paramHistory(arg: any, offset: number, id: string, fallback: any): any {
        offset = Context.plainOffset(offset);
        const key = `${this.seriesScope}|phist|${typeof id === "string" ? id.slice(id.lastIndexOf("$") + 1) : id}`;
        let rec = this.states.get(key);
        if (!rec) this.states.set(key, rec = { seq: -1, bars: [], vals: [], max: Context.PARAM_KEEP });
        if (offset > rec.max) rec.max = offset;
        if (rec.seq !== this.frameSeq) {
            rec.seq = this.frameSeq;
            const value = arg && typeof arg.get === "function" ? arg.get(0) : arg;
            const last = rec.bars.length - 1;
            if (last >= 0 && rec.bars[last] === this.currentBarIndex) rec.vals[last] = value;
            else { rec.bars.push(this.currentBarIndex); rec.vals.push(value); }
            // Trimmed in batches, as callSiteHistory's record is. One entry more than the deepest
            // offset: the last call at or before bar - max can be that far back.
            if (rec.bars.length > 2 * (rec.max + 2) + 16) {
                const drop = rec.bars.length - (rec.max + 2);
                rec.bars.splice(0, drop);
                rec.vals.splice(0, drop);
            }
        }
        const want = this.currentBarIndex - offset;
        // The record holds only the calls where a `[]` ran (trimmed to the deepest offset read so far).
        const at = (bar: number): number => {
            for (let i = rec.bars.length - 1; i >= 0 && rec.bars[i] >= bar; i--) if (rec.bars[i] === bar) return i;
            return -1;
        };
        const hit = at(want);
        if (hit >= 0) return rec.vals[hit];
        const cb = this.lastCallBar(want);
        if (cb === want) return fallback ? fallback.get(offset) : NaN;
        if (cb < 0) return NaN;
        const prev = at(cb);
        if (prev >= 0) return rec.vals[prev];
        return fallback ? fallback.get(this.currentBarIndex - cb) : NaN;
    }

    /**
     * The series handed to a user function as arguments, keyword arguments included: `f(_source = raw)` makes
     * `_source[1]` the parameter's history (the previous call's value) exactly as `f(raw)` does. Only the
     * positional ones were counted, so a keyword argument read with `[]` in a branch fell to the outer-variable
     * rule and returned the value from the last time the branch ran (TradingView probe _probes/r3h-2026-12/b3,
     * v4-v6: `g(x = s, k = 3)` equals `g(s, 3)`; SimpleCryptoLife/HighTimeframeSampling's f_HTF_Float called with
     * keyword arguments ran one higher-timeframe bar late).
     */
    private static argSeriesOf(args: any[]): any[] {
        const isSeries = (a: any) => a && typeof a.get === "function" && typeof a.id === "string";
        const out = args.filter(isSeries);
        const last = args[args.length - 1];
        if (last && typeof last === "object" && !Array.isArray(last) && last.constructor === Object) {
            const keys = Object.keys(last);
            if (keys.length && keys.every(k => k.startsWith(PREFIX))) for (const k of keys) if (isSeries(last[k])) out.push(last[k]);
        }
        return out;
    }

    /** Calls kept per parameter record before any `[]` has said how deep it reads (see `recordParamArgs`). */
    private static PARAM_KEEP = 500;

    /**
     * On entry to a user function: the value each parameter read with `[]` somewhere was handed, when the
     * argument is a plain value (an expression; a series argument keeps its own bar history), so `p[n]`
     * sees every call of this site, not only the calls where a `[]` on it ran. TradingView probe
     * _probes/r2s-2026-12 k8 (v1-v6): `g(x) => bar_index % 3 == 0 ? x[1] : -1.0` called on every bar with
     * `close - 1` reads the previous bar's argument; the record of reads alone left it na.
     */
    private recordParamArgs(params: readonly string[], args: any[]): void {
        const last = args[args.length - 1];
        const kw = last && typeof last === "object" && !Array.isArray(last) && last.constructor === Object
            && Object.keys(last).length > 0 && Object.keys(last).every(k => k.startsWith(PREFIX)) ? last : null;
        const positional = kw ? args.length - 1 : args.length;
        for (let i = 0; i < params.length; i++) {
            const name = PREFIX + params[i];
            if (!this.historyReads.has(name)) continue;
            const value = i < positional ? args[i] : kw && Object.prototype.hasOwnProperty.call(kw, name) ? kw[name] : undefined;
            if (value === undefined || value === null || typeof value === "object" || typeof value === "function") continue;
            const key = `${this.seriesScope}|phist|${name}`;
            let rec = this.states.get(key);
            if (!rec) this.states.set(key, rec = { seq: -1, bars: [], vals: [], max: Context.PARAM_KEEP });
            rec.seq = this.frameSeq;
            const n = rec.bars.length - 1;
            if (n >= 0 && rec.bars[n] === this.currentBarIndex) rec.vals[n] = value;
            else { rec.bars.push(this.currentBarIndex); rec.vals.push(value); }
            if (rec.bars.length > 2 * (rec.max + 2) + 16) {
                const drop = rec.bars.length - (rec.max + 2);
                rec.bars.splice(0, drop);
                rec.vals.splice(0, drop);
            }
        }
    }

    /**
     * Called on entry to a user function for each outer variable it reads with
     * `[]`: records the variable once per CALL, so `v[n]` in a branch the call
     * does not take still counts that call (TradingView probe, popular-author
     * batch 2026-11-21, v6; v5 shares it). v3 and v4 do too: `f(n, c) => ... if c ... r := x[n]` called on every
     * bar, the `if` taken every 50th bar, reads x n bars back, as v5 (_probes/r3a-2026-12 batch2 d-condhist, v3-v6).
     */
    public outerHistory(series: any, maxOffset: number): void {
        // A per-call-site built-in from v2 (probe r4e6-2026-12 q16_fnbranch_v2); a script variable from v3.
        if (series && typeof series.get === "function" && this.seriesScope !== "") {
            const rec = this.callSiteRecord(series, true);
            if (rec) this.callSiteHistory(series, maxOffset, rec);
        }
    }

    /**
     * The running call's history record for `series` when its `[]` reads per call site, else null: `get` takes an
     * outer script variable (`isOuterUserSeries`) or a per-call-site built-in (`isCallSiteBuiltin`); `outerHistory`
     * (`entry`) takes the outer variable only from v3. Both rules depend only on the series and the running frame,
     * so the answer is kept for the rest of the call (`siteRecs`).
     */
    private callSiteRecord(series: any, entry = false): any {
        let recs = this.siteRecs;
        if (recs === null) recs = this.siteRecs = new Map();
        let site = recs.get(series);
        if (site === undefined) {
            const outer = this.isOuterUserSeries(series), builtin = !outer && this.isCallSiteBuiltin(series);
            let rec: any = null;
            if (outer || builtin) {
                const key = `${this.seriesScope}|hist|${series.id}`;
                rec = this.states.get(key);
                if (!rec) this.states.set(key, rec = { seq: -1, bars: [], vals: [], max: 0 });
            }
            site = { rec, atEntry: builtin || (outer && this.profile.version >= 3) ? rec : null };
            recs.set(series, site);
        }
        return entry ? site.atEntry : site.rec;
    }

    /**
     * `v[n]` on a variable from outside the running function. TradingView keeps
     * a history of it per CALL SITE, recorded only when that call runs, and
     * indexed by BAR with the value CARRIED over the bars the site did not run
     * (the parameter rule, `paramHistory`): `v[n]` is the value `v` had at this
     * site's last call at or before the bar n bars back, na before its first call.
     * Pine Logs: dev-docs/tv-parity/_probes/fn-history (offset 1: the first calls
     * log na, the next ones read the value at those first calls) and
     * triage/r4 p_n33 (offsets 2..5 on sites called every 7th/11th bar: every
     * offset reads the previous call's value, 18 of 18 lines; the n-th-previous-
     * CALL reading gave 15 wrong lines).
     */
    private callSiteHistory(series: any, offset: number, rec: any): any {
        offset = Context.plainOffset(offset);
        // The deepest offset this site has asked for: older entries can never be read.
        if (offset > rec.max) rec.max = offset;
        // Once per call: a second `v[k]` in the same call must not record again.
        if (rec.seq !== this.frameSeq) {
            rec.seq = this.frameSeq;
            const value = series.get(0);
            const last = rec.bars.length - 1;
            if (last >= 0 && rec.bars[last] === this.currentBarIndex) rec.vals[last] = value;
            else { rec.bars.push(this.currentBarIndex); rec.vals.push(value); }
            // Trimmed in batches, not per call. The record is cloned on every realtime tick and
            // every calc_on_order_fills re-run, so it must not grow with the chart. One entry more
            // than the deepest offset: the last call at or before bar - max can be that far back.
            if (rec.bars.length > 2 * (rec.max + 2) + 16) {
                const drop = rec.bars.length - (rec.max + 2);
                rec.bars.splice(0, drop);
                rec.vals.splice(0, drop);
            }
        }
        const want = this.currentBarIndex - offset;
        for (let i = rec.bars.length - 1; i >= 0; i--) if (rec.bars[i] <= want) return rec.vals[i];
        return NaN;
    }

    /**
     * A history offset as a plain number. `v[n]` with `n` a series (a v4 `input()` or a
     * variable) arrives as the Series object; stored as a record's `max` it made the state
     * uncloneable, so every realtime tick threw DataCloneError.
     */
    private static plainOffset(offset: any): number {
        if (typeof offset === "number") return offset;
        const v = offset && typeof offset.get === "function" ? offset.get(0) : Number(offset);
        return typeof v === "number" ? v : Number(v);
    }

    /** The series registered under `name`, this frame's instance first. */
    private findSeries(name: string): any {
        // The frame first — a self-referential local (`s = nz(s[1]) + close`)
        // reaches this while its own `let` is still in the temporal dead zone,
        // and must find ITS instance rather than another call site's.
        return this.vars.get(this.scoped(name)) ?? this.vars.get(name);
    }

    /**
     * Internal helper for fallback lookups
     */
    public getSeries(name: string, offset: number): number {
        const series = this.findSeries(name);
        return series ? series.get(offset) : NaN;
    }

    public setBar(
        time: number, open: number, high: number, low: number, close: number, volume: number,
        // `calc_on_order_fills`: the caller fills this bar's orders itself, in
        // path order, see `runBarWithFills`.
        deferFills: boolean = false,
    ) {
        // A new bar — or a re-tick of this one — starts with nothing reached.
        this.forgetBarProgress();
        this.pathFills = null;

        if (this.currentBarIndex === 0) this.firstBarTime = time;
        // Bar timestamps, indexed by bar. `strategy.closedtrades.*` records a
        // trade's entry and exit as TIMES, and the accessors report them as bar
        // indices, so one side has to be able to translate.
        this.barTimes[this.currentBarIndex] = time;
        // The bar itself, so `request.security()` on THIS symbol can be answered
        // from the chart's own series — see `getSecurityData`. Indexed rather
        // than pushed, so a re-tick of the same bar overwrites it.
        // A requested context reads the chart's data sets, not its own (`getSecurityData`).
        if (this.main === null) this.chartBars[this.currentBarIndex] = { time, open, high, low, close, volume };
        // 1. Update Public Props
        this.time = time;
        this.open = open;
        this.high = high;
        this.low = low;
        this.close = close;
        this.volume = volume;

        // 2. Update Series Objects
        this.new_var("opsv2_time", time);
        this.new_var("opsv2_open", open);
        this.new_var("opsv2_high", high);
        this.new_var("opsv2_low", low);
        this.new_var("opsv2_close", close);
        this.new_var("opsv2_volume", volume);
        this.new_var("opsv2_bar_index", this.currentBarIndex);

        // The position the bar starts with, for the drawdown of a bar whose fills change it (sampleEquity).
        if (this.scriptMeta?.kind === "strategy" && this.barStartState.bar !== this.currentBarIndex)
            this.barStartState = { bar: this.currentBarIndex, size: this.position.size, avg: this.position.avgPrice, cash: this.cash, n: this.trades.length };

        // 4. Fill the market orders the previous bar placed.
        //
        // This is the only moment that is both AFTER this bar's open is known
        // and BEFORE the script reads `strategy.position_size`, which is what
        // makes it the right place — see MarketOrder in ./stdlib/strategy.ts.
        //
        // Guarded per bar because a realtime bar is re-ticked: without it the
        // same order would fill on every tick of the bar it fills on.
        if (!deferFills && this._marketOrdersFilledBar !== this.currentBarIndex) {
            this._marketOrdersFilledBar = this.currentBarIndex;
            brokerFor(this).fillMarketOrders();

            // 5. Then match the standing limit and stop orders against this
            //    bar's range.
            //
            // BEFORE the script runs, not after. A fill is applied by the time
            // the script next executes: TradingView's golden exits export
            // closes a bracket intrabar on bar 402 and the row logged at the
            // close of 402 already reports `position_size` 0 and
            // `closedtrades` incremented. Doing this in `finalizeBar` put
            // every such fill one row late.
            processPendingOrders(this, this.high, this.low);
        }
    }

    /** Whether the script asked to be re-run after each order fill. */
    public get calcOnOrderFills(): boolean {
        // TradingView honours it in every version: probes vprobe-trades-2026-12/cof (v1 to v6 alike).
        return Boolean((this.scriptMeta as any)?.calc_on_order_fills);
    }

    /**
     * Set while a bar is being replayed for `calc_on_order_fills`: how far along
     * the bar's price path (segment index plus the share of it covered) the
     * last fill was, and the price there. Null otherwise.
     */
    public intrabar: { cursor: number; price: number; startSize: number; marginKey?: string } | null = null;

    /**
     * Runs one historical bar of a `calc_on_order_fills` strategy.
     *
     * A historical bar is four ticks in path order: the open, the extreme nearer
     * the open, the other extreme, the close. The script runs at most once per
     * tick; the close tick is the ordinary run, always. A re-run happens at tick
     * k (0, 1 or 2) when an order filled since the previous run, at a path
     * position in (k-1, k]:
     *  - orders carried from the previous bar that fill at the open (market
     *    orders, or a gap through a stop or limit) give a re-run at tick 0;
     *  - a market order a run at tick k places fills at once at that tick's
     *    price, and that fill gives the re-run at tick k+1;
     *  - a stop or limit order is matched along the path from the tick it was
     *    placed at (already through: it fills at that tick's price) and gives a
     *    re-run at the next tick at or after its fill; a fill after the second
     *    extreme gives none, the close run sees it.
     * Every run sees the whole bar (`barstate.isconfirmed`), with `var` and series
     * state put back to the bar's start (as a realtime tick does; `varip` keeps
     * its value) while the broker keeps what filled. The order a run places is
     * sized at its fill price. With `process_orders_on_close` the close run's
     * market orders fill at the close and give no re-run.
     * Verified on TradingView, v1 to v6: probes vprobe-trades-2026-12/cof and
     * calc-on-fills (dev-docs/tv-parity/_probes/).
     */
    public runBarWithFills(
        time: number, open: number, high: number, low: number, close: number, volume: number,
        exec: () => void,
    ): void {
        this.setBar(time, open, high, low, close, volume, true);
        this.startPathFills();
        const broker = brokerFor(this);
        const path = pathOf(open, high, low, close);
        const ib = this.intrabar = { cursor: 0, price: open, startSize: this.position.size };
        let base: RuntimeSnapshot | null = null;
        // One broker step, and the position it leaves where it fills (see pathFills).
        const step = (upTo?: number): number | null => {
            const at = broker.processIntrabarStep(upTo);
            if (at !== null) this.notePathFill();
            return at;
        };
        const fillMarket = (price: number) => { broker.fillMarketOrders(price); this.notePathFill(); };
        // Fills every pending stop and limit order the path reaches no later than `upTo`.
        const walkTo = (upTo: number): boolean => {
            let any = false;
            while (step(upTo) !== null) any = true;
            return any;
        };
        try {
            // The orders the previous bar left fill at the open.
            const before = this.filledOrderCount;
            if (this.marketOrders.length > 0) fillMarket(open);
            walkTo(0);
            let next: number | null = null;
            if (this.filledOrderCount !== before) next = 0;
            else {
                const at = step();
                if (at !== null) { next = Math.max(0, Math.ceil(at - 1e-12)); if (next <= 2) walkTo(next); }
            }
            while (next !== null && next <= 2) {
                const k: number = next;
                if (!base) base = this.captureSnapshot();
                else this.restoreSnapshot(base, true);
                ib.cursor = k; ib.price = path[k];
                exec();
                const filled = this.filledOrderCount;
                if (this.marketOrders.length > 0) fillMarket(path[k]);
                walkTo(k + 1);
                if (this.filledOrderCount !== filled) next = k + 1;
                else {
                    const at = step();
                    next = at === null ? null : Math.max(k + 1, Math.ceil(at - 1e-12));
                    // Every other order the path reaches before that tick fills before its re-run too.
                    if (next !== null && next <= 2) walkTo(next);
                }
            }
            // Fills after the second extreme: no re-run, the close run sees them; the last walk also carries
            // every trail's peak to the end of the bar.
            if (next !== null) while (step() !== null) { /* fill */ }
            if (base) this.restoreSnapshot(base, true);
        } finally {
            this.intrabar = null;
        }
        exec();
        broker.settleRiskCloseAtBarEnd();
    }

    /** The bar `fillMarketOrders` last ran on, so a re-tick does not refill. */
    private _marketOrdersFilledBar: number = -1;

    // --- Plotting ---

    /**
     * Registers a pre-built PlotData object for the current bar.
     * Each ui.ts function constructs the correctly-typed variant.
     */
    /**
     * Strip the runtime wrapper off every field of a plot or fill record.
     *
     * `f = plot(...)` compiles to `ctx.new_var(...)`, so the plot id a script
     * hands to `fill()` arrives as a `Series`, not a string — and a `Series`
     * holds a back-reference to this Context, which holds the sandbox, which
     * holds every stdlib function. Storing one put the entire runtime inside
     * the render model: `structuredClone` threw, so `postMessage` threw, so
     * every script using `fill()` failed in any host that runs the engine in a
     * Worker or a backend — which is the architecture the integration guide
     * documents. The values were all correct; the model just could not leave
     * the process it was built in.
     *
     * The same applies to `plot(close, color = myColorVar)`, where the colour
     * is a declared variable rather than a literal.
     */
    private plainPlotData<T extends Record<string, any>>(data: T): T {
        // Copied only when something actually needs unwrapping. `plainValue`
        // is identity for everything except a Series, an array and a
        // function, and a plot record is overwhelmingly numbers and strings —
        // so rebuilding every record, field by field, on every bar, for every
        // plot, allocated an object per plot per bar to return the same
        // values. The scan below is a few typeof checks and no allocation.
        let needsUnwrapping = false;
        for (const k in data) {
            const v: unknown = data[k];
            if (v instanceof Series || Array.isArray(v) || typeof v === "function") {
                needsUnwrapping = true;
                break;
            }
        }
        if (!needsUnwrapping) return data;

        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(data)) {
            out[k] = plainValue(v);
        }
        return out as T;
    }

    /**
     * Is the output call being made by an imported library's own top-level code?
     * Its call id carries the import's location tag after the position
     * (`plot@L182:C0@ta@TVrv`), and no user frame is open around it. Such plots
     * are the library's demo and not the importing script's outputs: TradingView's
     * capture of a script importing TradingView/ta/7 (which imports
     * TradingView/RelativeValue/2, both with top-level plots) lists only the
     * script's own plots.
     */
    private isLibraryTopLevelOutput(): boolean {
        return this.callStack.length === 1 && /@L\d+:C\d+@/.test(this.callStack.top ?? "");
    }

    public registerPlot(data: PlotData) {
        if (this.isLibraryTopLevelOutput()) return;
        // The script's run in a requested context (`runInContext`) plots nowhere: its plots are never output.
        if (this.contextRun !== null) return;
        data = this.plainPlotData(data);
        // 1. Get the Unique Call ID (Storage Key)
        // This ensures that "plot(close)" and "plot(open)" don't overwrite each other
        // just because they both default to title="Plot".
        const id = this.callStack.length > 0
            ? this.callStack.top
            : data.title;

        // 2. Use ID to retrieve the series
        let series = this.plots.get(id);

        if (!series) {
            series = [];
            this.plots.set(id, series);

            // Backfill history if this plot appears conditionally later in the script
            while (series.length < this.currentBarIndex) {
                series.push(null);
            }
        }

        // `offset` moves the value to a DIFFERENT BAR, which changes the series
        // rather than its appearance — "Shifts the plot to the left or right on
        // the chart. A negative value shifts it left, a positive one right." So
        // it is applied here, unlike the other display parameters, which this
        // engine records and does not render.
        const shift = Number((data as any).offset);
        const at = this.currentBarIndex + (Number.isFinite(shift) ? Math.trunc(shift) : 0);
        if (at < 0) return;                       // shifted off the left of the dataset
        while (series.length < at) series.push(null);
        if (series.length > at) {
            series[at] = data;
        } else {
            series.push(data);
        }
    }

    public registerFill(id1: any, id2: any, options: { color?: string, title?: string, [k: string]: any } = {}) {
        if (this.isLibraryTopLevelOutput()) return;
        // See `plainPlotData`: a plot id reaches here as a Series whenever the
        // script stored it in a variable, which is the documented way to use
        // `fill()` at all.
        id1 = plainValue(id1);
        id2 = plainValue(id2);
        options = this.plainPlotData(options);
        const title = options.title || `Fill_${id1}_${id2}`;
        
        let series = this.fills.get(title);
        if (!series) {
            series = [];
            this.fills.set(title, series);
            while (series.length < this.currentBarIndex) {
                series.push(null);
            }
        }

        const data: FillData = {
            plotId1: id1,
            plotId2: id2,
            color: options.color || "#00000000",
            title: title
        };
        if (options.gradient) {
            data.gradient = true;
            data.top_value = options.top_value;
            data.bottom_value = options.bottom_value;
            data.top_color = options.top_color;
            data.bottom_color = options.bottom_color;
        }
        const showLast = Number((options as any).show_last);
        if (Number.isFinite(showLast) && showLast >= 0) data.showLast = Math.trunc(showLast);

        // `offset` moves the value to a DIFFERENT BAR, which changes the series
        // rather than its appearance — "Shifts the plot to the left or right on
        // the chart. A negative value shifts it left, a positive one right." So
        // it is applied here, unlike the other display parameters, which this
        // engine records and does not render.
        const shift = Number((data as any).offset);
        const at = this.currentBarIndex + (Number.isFinite(shift) ? Math.trunc(shift) : 0);
        if (at < 0) return;                       // shifted off the left of the dataset
        while (series.length < at) series.push(null);
        if (series.length > at) {
            series[at] = data;
        } else {
            series.push(data);
        }
    }

    public finalizeBar() {
        // Pending orders are NOT matched here. They are matched in `setBar`,
        // before the script runs — see the note there. Matching them at the
        // end of the bar reported every fill one row late, and matched an
        // order against the very bar that placed it.
        //
        // `processPendingOrders` is idempotent per bar, so a harness that
        // still calls it explicitly does not fill the same order twice.

        this.plots.forEach((series) => {
            if (series.length <= this.currentBarIndex) {
                series.push(null);
            }
        });
        this.fills.forEach((series) => {
            if (series.length <= this.currentBarIndex) {
                series.push(null);
            }
        });
        // `process_orders_on_close`: market orders fill at the close of the bar
        // that placed them, once the script has run, rather than at the next
        // open. TradingView's log: the first trade of harness_strategy_pooc
        // enters at bar 1's close, 4108.37, where without it bar 2's open
        // fills the same order. `immediately` changes nothing there: every
        // market order already fills on the placing bar. Below v6 a close
        // placed with `immediately` fills here too.
        // The bar's intrabar extreme was reached BEFORE anything fills at its close: only the position held
        // until then can have been under water at it (TradingView's max drawdown, n4: an entry at the close
        // of a bar whose high is 5.43 above it does not draw down by that).
        const before = this.scriptMeta?.kind === "strategy"
            ? { size: this.position.size, avg: this.position.avgPrice, cash: this.cash, n: this.trades.length, newComm: this.newEntryCommission() }
            : null;
        // Every fill of these passes is at the close, where the bar's path ends (see `fillPos`).
        this.fillAt = 3;
        try {
            if (this.marketOrders.length > 0) brokerFor(this).fillAtClose();
            // After them: TradingView filled a scale-out market order at the close first and
            // then the stop that took the rest (see `Broker.fillBreachedExitsAtClose`).
            brokerFor(this).fillBreachedEntriesAtClose();
            brokerFor(this).fillBreachedExitsAtClose();
        } finally { this.fillAt = null; }
        this.notePathFill();
        this.sampleEquity(before ?? undefined);
        // The equity at this bar's close: what a max_cons_loss_days day settles with if the next bar opens a new day.
        // The position is valued at the close on the tick: TradingView v6 (_probes/r2rev-2026-12/c6q b18, AAPL 1h,
        // mintick 0.01): a long of 1000 bought at 337.98 with a 500 fee read strategy.equity 999540 at a 338.015
        // close (999535 at the raw close), and bought at that close (filled at 338.02) it left the day unlost (c6h k10).
        const rs = (this as any)._riskState;
        if (rs) rs.close_equity = this.cash + this.openProfitAt(brokerFor(this).priceOnTick(this.close));
        this.currentBarIndex++;
    }

    /**
     * Mark-to-market on the open position, at a price the caller names.
     *
     * One formula, three callers: the equity curve samples it at each bar's
     * close, `strategy.equity()` answers with it, and the performance report
     * takes it at the last close. All three had their own copy, so a change
     * to any of them — deducting the entry commission, say — would have
     * landed in one place and quietly disagreed with the other two.
     *
     * The price is a parameter rather than read from the Context because the
     * report deliberately uses `lastClose` and the other two use `close`.
     */
    openProfitAt(price: number): number {
        return this.position.size === 0
            ? 0
            : (price - this.position.avgPrice) * this.position.size * this.accountRate();
    }

    /**
     * What one unit of the symbol's currency is worth in the strategy's
     * currency (`strategy(currency = ...)`) on this bar: the latest sample of
     * the host's `currency_rate` series at or before the bar's time. 1 when the
     * script asked for no other currency, or the host supplied no series, so
     * nothing converts and nothing throws.
     *
     * TradingView converts each closed trade at the exit bar's rate, its entry
     * commission at the entry bar's (_probes/currency-usd-1btc, Broker.recordTrade).
     * A cash order size converts at the entry bar's rate (Broker.defaultQty). Open
     * profit converted at the current bar's rate, and percent_of_equity sizing left
     * unconverted, are unverified against TradingView.
     */
    accountRate(): number {
        return this.accountRateAt(this.time);
    }

    /** `accountRate` on the bar at `time` (an entry's, for the commission it paid: Broker.recordTrade). */
    accountRateAt(time: number): number {
        const to = this.scriptMeta?.currency;
        if (!to || to === this.currency) return 1;
        const samples = this.getRequestData("currency_rate", `${this.currency}|${to}`);
        if (!samples) return 1;
        for (let i = samples.length - 1; i >= 0; i--) {
            if (samples[i].time <= time) return Number.isFinite(samples[i].value) ? samples[i].value : 1;
        }
        return 1;
    }

    /**
     * Max drawdown as TradingView's Strategy Tester reports it ("Max drawdown"
     * in the performance summary, `strategy.max_drawdown` and
     * `strategy.max_drawdown_percent` in Pine): on every bar, the fall from
     * the highest REALIZED equity so far (initial capital plus closed-trade
     * P&L) to that bar's realized equity plus the open position's P&L at the
     * bar's adverse extreme (low when long, high when short). The percentage
     * is of that realized peak, maximized on its own.
     *
     * Matched to the cent on TradingView (BINANCE:BTCUSDT 1h: an EMA cross at
     * v5 on default capital and on 10,000 / 100% of equity, and a three-trade
     * script at v4, v5 and v6 where the percent and the amount come from
     * different drawdowns; tests/common/max_drawdown_tv.test.ts). Neither the
     * closed-trade curve nor bar-close equity gives TradingView's figures.
     *
     * `withCurrentBar` adds the bar in progress, which has no equity sample
     * yet, for the Pine getters read while a bar runs. The walk over the
     * sampled curve is cached and extended, so a script reading
     * `strategy.max_drawdown` on every bar stays linear.
     */
    maxEquityDrawdown(withCurrentBar = false): { drawdown: number; percent: number } {
        const curve = this.equityCurve;
        if (this.drawdownWalk.len > curve.length) this.resetDrawdownWalk();
        const c = this.drawdownWalk;
        const visit = (w: { peak: number; drawdown: number; percent: number }, realized: number, worst: number) => {
            // worst = +Infinity: a peak-only point (drawdownPhases: fillCash)
            if (worst === Infinity && Number.isFinite(realized)) { if (realized > w.peak) w.peak = realized; return; }
            if (!Number.isFinite(realized) || !Number.isFinite(worst)) return;
            if (realized > w.peak) w.peak = realized;
            const dd = w.peak - worst;
            if (dd > w.drawdown) w.drawdown = dd;
            if (w.peak > 0 && (dd / w.peak) * 100 > w.percent) w.percent = (dd / w.peak) * 100;
        };
        for (; c.len < curve.length; c.len++) {
            const p = curve[c.len];
            // A bar whose fills changed the position: each stretch of its path with the position held then,
            // the entry commission paid at a fill seen as a flat moment before it (drawdownPhases).
            if (p.phases) { for (const [realized, worst] of p.phases) visit(c, realized, worst); continue; }
            // A bar the position was held through: its cash, the commissions already paid. Adding the open
            // entries' commission back (an earlier reading) raised the peak after a partial take-profit:
            // n3 (v6, pooc, qty_percent closes) 168.34 where TradingView reports 168.05; without it 168.05.
            const realized = p.equity - p.openPL;
            visit(c, realized, realized + (p.worstOpenPL ?? p.openPL));
        }
        if (!withCurrentBar) return { drawdown: c.drawdown, percent: c.percent };
        const w = { peak: c.peak, drawdown: c.drawdown, percent: c.percent };
        // The bar in progress has no phases yet: an entry filled on it is seen flat before its commission
        // (as drawdownPhases does), and its adverse price is the path after the fill. A FORMING bar (live
        // ticks, the load pass) has no emulated path: its real ticks came in an order the candle does not
        // tell, and TradingView's report counts its extreme so far (n157: a stop filled on the live bar at
        // 62529.9, max drawdown 480.38 = that bar's low 62049.52 against it).
        const forming = this.committedSnapshot !== null;
        const size = this.position.size;
        // A closed bar whose fills already changed the position (a reversal at the open, then a take-profit):
        // the stretches of its path as the sampled curve will hold them, so the bar-start position's loss up
        // to the first fill counts while the script reads it (TradingView, fx2 s1rev2 v2/v5: the
        // strategy.max_drawdown plotted on such a bar already includes the old short's loss at the open).
        if (!forming && !this.pathFills && this.barStartState.bar === this.currentBarIndex) {
            const ph = this.drawdownPhases({ size, avg: this.position.avgPrice, cash: this.cash, n: this.trades.length, newComm: this.newEntryCommission() });
            if (ph) { for (const [realized, worst] of ph) visit(w, realized, worst); return { drawdown: w.drawdown, percent: w.percent }; }
        }
        visit(w,this.cash + (forming ? 0 : this.newEntryCommission()),
            this.cash + this.openProfitAt(forming ? (size > 0 ? this.low : this.high) : this.adverseSinceEntry(size)));
        return { drawdown: w.drawdown, percent: w.percent };
    }

    /**
     * maxEquityDrawdown's walk over the first `len` points of equityCurve.
     * Reset wherever the curve is cleared or rolled back.
     */
    private drawdownWalk = { len: 0, peak: -Infinity, drawdown: 0, percent: 0 };
    private resetDrawdownWalk() { this.drawdownWalk = { len: 0, peak: -Infinity, drawdown: 0, percent: 0 }; }

    /**
     * The bar's most adverse price for the open position. A position opened on this bar
     * counts only the part of the bar's path after its fill (open, nearer extreme, other
     * extreme, close, as the broker walks it): the prices before it filled are not its
     * drawdown (TradingView n28, n35: a long stop entry on a bar whose low came first does not draw
     * down to that low). The sampled curve gets the same from drawdownPhases; this serves the bar in
     * progress (`strategy.max_drawdown` read while it runs).
     */
    private adverseSinceEntry(size: number): number {
        const whole = size > 0 ? this.low : this.high;
        if (size === 0 || this.position.entryBarIndex !== this.currentBarIndex) return whole;
        const fill = this.position.entries?.[0]?.price;
        if (fill === undefined || !Number.isFinite(fill)) return whole;
        const path = pathOf(this.open, this.high, this.low, this.close);
        let k = -1;
        if (path[0] === fill) k = 0;
        else for (let i = 1; i < path.length && k < 0; i++) {
            const a = path[i - 1], b = path[i];
            if ((fill - a) * (fill - b) <= 0) k = i;
        }
        if (k < 0) return whole;
        const rest = [fill, ...path.slice(k)];
        return size > 0 ? Math.min(...rest) : Math.max(...rest);
    }

    private barStartState = { bar: -1, size: 0, avg: NaN, cash: 0, n: 0 };

    /**
     * The position changes of a `calc_on_order_fills` bar along its price path, or null on any other bar:
     * the state held from path position `pos` (0 = the open, 3 = the close) until the next entry. The
     * excursion of a trade and the drawdown phases of the equity curve are measured on the stretch of the
     * path between one fill and the next, not on the whole bar: TradingView's run-up and drawdown of a
     * trade, and its max drawdown, count only the path between the trade's entry fill and its exit fill
     * (G_cycle v3 to v6, 354 trades: run_up and drawdown of every one, max_drawdown 5556.86 and 11981.63;
     * P_pyrx v1 to v6: 1562.01 and 3017.54).
     */
    private pathFills: { pos: number; size: number; avg: number; cash: number; n: number; newComm: number }[] | null = null;
    /** Starts the path record of a `calc_on_order_fills` bar (see `runBarWithFills`). */
    private startPathFills(): void {
        if (this.scriptMeta?.kind !== "strategy") { this.pathFills = null; return; }
        const S = this.barStartState.bar === this.currentBarIndex
            ? this.barStartState : { size: this.position.size, avg: this.position.avgPrice, cash: this.cash, n: this.trades.length };
        this.pathFills = [{ pos: 0, size: S.size, avg: S.avg, cash: S.cash, n: S.n, newComm: 0 }];
    }

    /** Where on the bar's path a fill happens now: the re-run's tick position, or the close after the run. */
    private pathPosition(): number { return this.intrabar ? this.intrabar.cursor : 3; }

    /** The bar's prices in the order the broker walks them: open, the extreme nearer the open, the other, close. */
    private barPath(): number[] {
        const { open, high, low, close } = this;
        return pathOf(open, high, low, close);
    }

    /** The prices on the path from position `from` to `to`: both ends, and each vertex between them. */
    private pathPoints(from: number, to: number): number[] {
        const P = this.barPath();
        const at = (x: number) => { const i = Math.min(3, Math.floor(x)); return i >= 3 ? P[3] : P[i] + (P[i + 1] - P[i]) * (x - i); };
        const pts = [at(from)];
        for (let k = 1; k <= 3; k++) if (from < k && k < to) pts.push(P[k]);
        pts.push(at(to));
        return pts;
    }

    /**
     * The path position of the broker's fill happening now, when the broker knows it and no re-run says
     * (see `fillPos`): the bar's close for the close-of-bar passes, the point a stop or limit is crossed.
     */
    public fillAt: number | null = null;

    /**
     * Where on the bar's path a fill happens now (0 = the open, 3 = the close): the point the broker named
     * (`fillAt`), else the re-run's fill on a `calc_on_order_fills` bar, else the open, where the market
     * orders of the bar before fill.
     */
    public fillPos(): number { return this.fillAt ?? (this.intrabar ? this.intrabar.cursor : 0); }

    /**
     * Each trade's own run-up and drawdown. An entry measures the best and the worst move from its own
     * entry price, per unit and in the strategy's currency (each bar's move converted at that bar's rate,
     * the largest kept), along the bar's path from its entry fill to its exit fill. The path is walked in
     * pieces: the broker advances every open entry to a fill before an exit takes a share of it, and to
     * the bar's close at its end. What a partial exit leaves behind keeps the entry's earlier extremes.
     * TradingView, v1 to v6 (probes vprobe-excursion-2026-12: 5955 of 5970 trades of every capture).
     */
    private excursionAfter(e: OpenEntry, to: number): { best: number; bestRate: number; worst: number; worstRate: number; moved: boolean } {
        const rate = e.rate ?? 1;
        const out = { best: e.best ?? 0, bestRate: e.bestRate ?? rate, worst: e.worst ?? -Infinity, worstRate: e.worstRate ?? rate, moved: false };
        // An entry carried into the bar meets its open too: the gap from the last close counts when it exits there.
        const carried = e.exBar !== this.currentBarIndex;
        const from = carried ? 0 : (e.exAt ?? 0);
        // An entry filled at the close (process_orders_on_close, or a fill on the close tick) has the close as its
        // tick: with slippage the fill is a tick or more worse than that close, and that counts (see below).
        const atClose = !carried && from === 3;
        if (to < from || (to === from && !carried && !atClose) || this.position.size === 0) return out;
        // The entry's own fill point is not a sample: the drawdown counts the points after it.
        const pts = this.pathPoints(from, to);
        // An entry filled at the open (a market order of the bar before) has the open as its first tick: a
        // trade that moved only in its favour from there still draws down by its entry commission (TradingView,
        // fx2 s2open probes). A stop or limit filled inside the bar is not on a tick of its own.
        // So does one filled at the close: a short sold at the close less one tick of slippage draws down that tick
        // (TradingView, 3122c7a6: 2 at 76502.45 against a close of 76502.46, drawdown 1.02 = 0.02 + the fee 1).
        if (!carried && from > 0 && !atClose) pts.shift();
        // Fills of the bar that are ticks of this entry too, at their slipped prices:
        // - an earlier partial close of the same entry, both sides: TradingView v6 (0054b47f, 4e6a16fb, a1a35d4e: a short's
        //   margin call at the high + 2 ticks of slippage draws the rest of the short down to that fill, not to the high);
        // - for a long, every other fill on its stretch of the bar: TradingView (_probes/r3s-2026-12/fillx, slippage 500.00):
        //   v3 to v6 (a), close_all, then a long entered at that open, draws down to the close's fill at the open - 500
        //   (e2940b6e, v6, likewise); v2 (c), a long held while a second long fills at the open + 500 runs up to that fill.
        //   Not for a short: v3 to v6 (a), the short entered after a close_all filled at the open + 500 draws down only to
        //   its own path and exit.
        const longNow = this.position.size > 0;
        for (const f of this.fillEvents)
            if (f.bar === this.currentBarIndex && f.pos >= from && f.pos <= to && Number.isFinite(f.price)
                && (f.key.startsWith("x:") ? f.entryUid === e.uid || (longNow && !this.atOwnIntrabarFill(f, from, carried))
                    : longNow && f.key.startsWith("e:") && f.uid !== e.uid && !this.atOwnIntrabarFill(f, from, carried))) pts.push(f.price);
        const hi = Math.max(...pts), lo = Math.min(...pts);
        const long = this.position.size > 0;
        const r = this.accountRate();
        const fav = (long ? hi - e.price : e.price - lo) * r;
        const adv = (long ? e.price - lo : hi - e.price) * r;
        if (fav > out.best) { out.best = fav; out.bestRate = r; }
        if (adv > out.worst) { out.worst = adv; out.worstRate = r; }
        out.moved = true;
        return out;
    }

    /**
     * Whether another fill `f` of the bar happened at the very point inside the bar where the entry filled (`from`):
     * the close of the trade a stop or limit entry reverses, or a second entry filled beside it. Like the entry's own
     * fill, that point is not a tick: a long's run-up and drawdown count only the path after it. TradingView v1 to v6
     * (_probes/r4e2-2026-12/revdd: always-in stop entries at the high + 0.01 and the low - 0.01, 0.1% commission): a
     * long that reversed a short and then only rose draws down less than its entry commission; revdd2: two longs
     * filled by one stop likewise. At the open, where every fill is the open's tick, the other fills still count (see
     * `excursionAfter`).
     */
    private atOwnIntrabarFill(f: { pos: number }, from: number, carried: boolean): boolean {
        return !carried && from > 0 && from < 3 && f.pos === from;
    }

    /** Carries every open entry's excursion along the path to position `to` (default: the fill being made). */
    public advanceExcursion(to: number = this.fillPos()): void {
        if (this.scriptMeta?.kind !== "strategy") return;
        for (const e of this.position.entries ?? []) {
            const x = this.excursionAfter(e, to);
            if (!x.moved) continue;
            e.best = x.best; e.bestRate = x.bestRate; e.worst = x.worst; e.worstRate = x.worstRate;
            e.exBar = this.currentBarIndex; e.exAt = to;
        }
    }

    /** A new entry starts measuring where it fills, with the rate of the bar it fills on. */
    public startExcursion(e: OpenEntry): void {
        const rate = this.accountRate();
        e.best = 0; e.worst = -Infinity; e.rate = rate; e.bestRate = rate; e.worstRate = rate;
        e.exBar = this.currentBarIndex; e.exAt = this.fillPos(); e.fillPoint = e.exAt;

        this.noteFillEvent({ key: `e:${e.uid}`, pos: e.fillPoint, price: e.price, uid: e.uid });
        // A long trade closed on the tick this entry fills at has this fill as a tick too: TradingView v3 to v6
        // (_probes/r3s-2026-12/fillx a, slippage 500.00: a long closed by close_all at the open - 500 runs up to the next
        // long's fill at the open + 500; 1defc07a, v6, one tick). Not a short (same probe: a short closed at the open + 500
        // does not run up to the next short's fill at the open - 500).
        for (const f of this.fillEvents) {
            if (f.bar !== this.currentBarIndex || !f.key.startsWith("x:") || f.pos !== e.fillPoint || f.n === undefined || f.fee === undefined) continue;
            const t: any = this.trades[f.n - 1];
            // A trade entered and closed on that same tick has no excursion at all, whatever fills there: TradingView v3 to v6
            // (_probes/r3s-2026-12/zlen2 b: a long reversed by a short on the tick it fills, 0 / 0; 1c0d53c0, v6, likewise).
            if (!t || t.direction !== "long" || t.exitBarIndex !== this.currentBarIndex || f.zeroLength) continue;
            const r = this.accountRate(), feeAcct = f.fee * (f.feeRate ?? 1), base = t.entryPrice * t.qty + f.fee;
            const up = (e.price - t.entryPrice) * t.qty * r - feeAcct;
            if (up > t.runup) { t.runup = up; t.runupPercent = base > 0 ? up / r / base * 100 : 0; }
            const down = (t.entryPrice - e.price) * t.qty * r + feeAcct;
            if (down > t.drawdown) { t.drawdown = down; t.drawdownPercent = base > 0 ? down / r / base * 100 : 0; }
        }
    }

    /**
     * The run-up and drawdown of the `k` units of entry `e` (carrying `fee` of its entry commission, in the
     * symbol's currency), in the strategy's currency and as a percentage of the entry value plus that fee.
     * `toClose` reads an open trade: the rest of the bar to its close counts, without moving anything.
     * `exit` is a closed trade's exit fill, folded in as the last point of its path.
     */
    public tradeExcursion(e: OpenEntry, k: number, fee: number, toClose = false, exit?: { price: number; long: boolean; sampled?: boolean }): { runup: number; drawdown: number; runupPercent: number; drawdownPercent: number } {
        const x = toClose ? this.excursionAfter(e, 3) : this.excursionAfter(e, 0);
        // A closed trade's own exit fill (slippage included) is a point of its path: an exit at the entry's own
        // path point still shows the slipped loss.
        // A trade closed where it opened, at the same point of the same bar, saw no tick: no run-up, no
        // drawdown, unless slippage made the exit a loss (TradingView, fx2 s2open probes: an exit filled at the
        // open the entry filled at shows 0 and 0). A margin call there did value the trade: its drawdown is the
        // entry's commission (TradingView, d50fd243: 0.00232 called at the fill price, drawdown 0.0464).
        const atOwnFill = e.bar === this.currentBarIndex && e.fillPoint !== undefined && this.fillPos() === e.fillPoint && !exit?.sampled;
        if (!toClose && exit && Number.isFinite(exit.price) && !(atOwnFill && (exit.long ? exit.price - e.price : e.price - exit.price) >= 0)) {
            const r = this.accountRate();
            const fav = (exit.long ? exit.price - e.price : e.price - exit.price) * r;
            const adv = -fav;
            if (fav > x.best) { x.best = fav; x.bestRate = r; }
            if (adv > x.worst) { x.worst = adv; x.worstRate = r; }
        }
        const feeAcct = fee * (e.rate ?? 1);
        const runup = Math.max(0, x.best * k - feeAcct);
        // `worst` stays -Infinity until a point after the fill is seen, and may be negative (price moved in favour).
        const drawdown = x.worst === -Infinity ? 0 : Math.max(0, x.worst * k + feeAcct);
        const base = e.price * k + fee;
        return {
            runup, drawdown,
            runupPercent: base > 0 ? runup / x.bestRate / base * 100 : 0,
            drawdownPercent: base > 0 ? drawdown / x.worstRate / base * 100 : 0,
        };
    }

    /** Records the position after a fill (or fills at one point) on a `calc_on_order_fills` bar. */
    public notePathFill(): void {
        if (!this.pathFills) return;
        this.pathFills.push({ pos: this.pathPosition(), size: this.position.size, avg: this.position.avgPrice, cash: this.cash, n: this.trades.length, newComm: this.newEntryCommission() });
    }

    /**
     * The [realized cash, worst equity] stretches of a `calc_on_order_fills` bar whose fills changed the
     * position: each position held on its own stretch of the path (see EquityPoint.phases), the closing
     * fills' cash and the entry commission paid at a fill seen as a flat moment before it (as drawdownPhases).
     */
    private pathPhases(): [number, number][] | undefined {
        const ev = this.pathFills;
        if (!ev || ev.length < 2) return undefined;
        const rate = this.accountRate();
        const phases: [number, number][] = [];
        for (let i = 0; i < ev.length; i++) {
            const e = ev[i], prev = ev[i - 1];
            if (prev) {
                for (const m of this.fillCash) if (m.bar === this.currentBarIndex && m.n > prev.n && m.n < e.n) phases.push([m.cash, Infinity]);
                const paid = e.newComm - prev.newComm;
                if (e.n > prev.n && paid > 0) phases.push([e.cash + paid, e.cash + paid]);
            }
            const to = ev[i + 1]?.pos ?? 3;
            const worst = e.size === 0 ? e.cash : e.cash + Math.min(...this.pathPoints(e.pos, to).map((p) => (p - e.avg) * e.size * rate));
            phases.push([e.cash, worst]);
        }
        return phases;
    }

    /**
     * The cash right after each closing fill of the bar in progress, by the trade count it left.
     * A bar with several closing fills before its close (a reversal and then a margin call) passes
     * through realized equity the bar-start and after-fills states do not show: TradingView's
     * drawdown peak is the cash right after the reversal (n138: 145651.49, where the margin call
     * that followed on the same bar left 145645.57). drawdownPhases offers each one as a peak.
     */
    /**
     * Every fill of the bar in progress, in the order the broker made them: an entry (by its uid) or a
     * closing trade (by the trade count it left), where on the bar's path it filled, at what price, and the
     * cash right after it. drawdownPhases rebuilds the positions held between them from these.
     */
    private fillEvents: { bar: number; key: string; pos: number; price: number; cash: number; uid?: string; n?: number; fill?: string; entryUid?: string; fee?: number; feeRate?: number; zeroLength?: boolean }[] = [];
    private noteFillEvent(e: { key: string; pos: number; price: number; uid?: string; n?: number; fill?: string; entryUid?: string; fee?: number; feeRate?: number; zeroLength?: boolean }): void {
        if (this.scriptMeta?.kind !== "strategy") return;
        const bar = this.currentBarIndex;
        let ev = this.fillEvents.filter((x) => x.bar === bar);
        // A re-ticked bar fills again: what an earlier tick recorded from this fill on is stale.
        const k = ev.findIndex((x) => x.key === e.key);
        if (k >= 0) ev = ev.slice(0, k);
        ev.push({ bar, ...e, cash: this.cash });
        this.fillEvents = ev;
    }
    private fillCash: { bar: number; n: number; cash: number; fill: string; pos: number }[] = [];
    public markFillCash(fill: string, entry?: { bar: number; uid?: string; fillPoint?: number; commission?: number; time?: number }) {
        const n = this.trades.length, bar = this.currentBarIndex;
        const t = this.trades[n - 1];
        if (t) this.noteFillEvent({ key: `x:${n}`, pos: this.fillPos(), price: t.exitPrice, n, fill, entryUid: entry?.uid,
            fee: entry?.commission, feeRate: entry?.time !== undefined ? this.accountRateAt(entry.time) : undefined,
            zeroLength: entry !== undefined && entry.bar === bar && entry.fillPoint === this.fillPos() });
        // A re-ticked bar records its fills again: drop what an earlier tick (or bar) left.
        this.fillCash = this.fillCash.filter((m) => m.bar === bar && m.n < n);
        // One order closing several entries is one fill: only the cash after all of them counts.
        if (this.fillCash.at(-1)?.fill === fill) this.fillCash.pop();
        this.fillCash.push({ bar, n, cash: this.cash, fill, pos: this.fillPos() });
    }

    /**
     * The bar's [realized cash, worst equity] stretches when fills changed the position during it (see
     * EquityPoint.phases), or undefined when one position was held through the whole bar.
     *
     * The broker emulator's path is open, the nearer extreme, the other, close. A fill splits it at the
     * first point the path reaches the fill price: before it the bar-start position is held, after it
     * the new one. Fills at the close come after the whole path. TradingView: an entry at the close of a
     * bar whose high is 5.43 above it does not draw down by that (n4); a long stop entry on a bar whose
     * low came first does not draw down to that low (n28, n35).
     */
    private drawdownPhases(B: { size: number; avg: number; cash: number; n: number; newComm: number }): [number, number][] | undefined {
        type St = { size: number; avg: number; cash: number; n: number };
        const S: St = this.barStartState.bar === this.currentBarIndex ? this.barStartState : B;
        const E: St = { size: this.position.size, avg: this.position.avgPrice, cash: this.cash, n: this.trades.length };
        const same = (a: St, b: St) => a.size === b.size && (a.size === 0 || a.avg === b.avg) && a.cash === b.cash && a.n === b.n;
        const intrabar = !same(S, B), atClose = !same(B, E);
        if (!intrabar && !atClose) return undefined;
        const rate = this.accountRate();
        const eq = (st: St, p: number) => st.cash + (st.size === 0 ? 0 : (p - st.avg) * st.size * rate);
        const worstOn = (st: St, pts: number[]) => Math.min(...pts.filter((p) => Number.isFinite(p)).map((p) => eq(st, p)));
        const { open, high, low, close } = this;
        const path = pathOf(open, high, low, close);
        const phases: [number, number][] = [];
        const lots = intrabar && !atClose ? this.lotPhases(S, B) : undefined;
        if (lots) phases.push(...lots);
        else if (intrabar) {
            // The price of the fill that changed the position: the newest entry when one opened on this bar,
            // else the newest trade's exit.
            const ent = this.position.entries;
            const newest = ent?.length ? ent[ent.length - 1] : undefined;
            const price = B.size !== 0 && newest && newest.bar === this.currentBarIndex ? newest.price
                : B.n > S.n ? this.trades[B.n - 1]?.exitPrice : NaN;
            const segOf = (p: number) => {
                if (Number.isFinite(p)) for (let i = 1; i < path.length; i++)
                    if (Math.min(path[i - 1], path[i]) <= p && p <= Math.max(path[i - 1], path[i])) return i - 1;
                return -1;
            };
            // Where on the path the fills happened, as the broker filled them (Context.fillPos): a price
            // search misplaces a fill that slippage moved off the bar's path (a short entered at the open
            // with a tick of slippage, 0.01 below it, was placed after the high and never drew down to it).
            const cur = this.currentBarIndex;
            const closes = this.fillCash.filter((m) => m.bar === cur && m.n > S.n && m.n <= B.n && Number.isFinite(m.pos));
            const newOpen = B.size !== 0 && newest && newest.bar === cur && Number.isFinite(newest.fillPoint ?? NaN) ? newest.fillPoint as number : undefined;
            const firstOpen = ent?.find((e) => e.bar === cur && Number.isFinite(e.fillPoint ?? NaN))?.fillPoint;
            const posFirst = S.size === 0 ? 0 : closes.length ? closes[0].pos : firstOpen;
            const posLast = newOpen ?? (closes.length ? closes[closes.length - 1].pos : undefined);
            // The bar-start position is held only until the FIRST fill of the bar: the close of its first
            // trade, when it closed on this bar. A reversal at the open whose new trade then hit its
            // take-profit at the high drew the old short down to the open, not to that high (TradingView,
            // fx2 s1rev2 v1 to v6: strategy.max_drawdown on every bar).
            const first = S.size !== 0 && B.n > S.n ? this.trades[S.n]?.exitPrice : price;
            const k = segOf(price), k0 = segOf(first ?? NaN);
            const known = posFirst !== undefined && posLast !== undefined;
            if (!known && k < 0) phases.push([B.cash, worstOn(B, path)]);
            else {
                phases.push(known ? [S.cash, worstOn(S, [...this.pathPoints(0, posFirst as number), ...(Number.isFinite(first) ? [first as number] : [])])]
                    : k0 < 0 ? [S.cash, worstOn(S, [...path.slice(0, k + 1), price])]
                    : [S.cash, worstOn(S, [...path.slice(0, k0 + 1), first as number])]);
                // Between the first fill and the last: each trade both opened and closed on this bar, held
                // from its realized cash down to its own drawdown (entry commission included, as its
                // record keeps it), and each closing fill before the last one: realized equity the bar
                // passed through (a peak only).
                const cashAt = (n: number) => n === S.n ? S.cash
                    : this.fillCash.find((m) => m.bar === this.currentBarIndex && m.n === n)?.cash;
                for (let j = S.n; j < B.n; j++) {
                    const t = this.trades[j];
                    const c0 = t && t.entryBarIndex === this.currentBarIndex ? cashAt(j) : undefined;
                    if (c0 !== undefined && Number.isFinite(t.drawdown ?? NaN)) phases.push([c0, c0 - (t.drawdown as number)]);
                    const m = this.fillCash.find((f) => f.bar === this.currentBarIndex && f.n === j + 1);
                    if (m && j + 1 < B.n) phases.push([m.cash, Infinity]);
                }
                // Flat for a moment at the fill: what the closed trades realized, before the new entry's
                // commission is paid (TradingView's peak at a reversal, n55).
                if (B.n > S.n && B.newComm > 0) phases.push([B.cash + B.newComm, B.cash + B.newComm]);
                phases.push([B.cash, worstOn(B, known ? [price, ...this.pathPoints(posLast as number, 3)] : [price, ...path.slice(k + 1)])]);
            }
        } else phases.push([B.cash, worstOn(B, path)]);
        if (atClose) {
            const c = this.newEntryCommission() - B.newComm;
            if (E.n > B.n && c > 0) phases.push([E.cash + c, E.cash + c]);
            phases.push([E.cash, eq(E, close)]);
        }
        return phases;
    }

    /**
     * The [realized cash, worst equity] stretches of a bar whose fills changed the position, rebuilt from its
     * fills (fillEvents): between two fills, every lot held then (an entry carried into the bar or opened on
     * it, until the fill that closed it) is marked along that stretch of the path, on top of the cash the
     * last fill left. TradingView: a long that filled on its limit and took half off at the first target on
     * the same bar drew all four contracts down to the low that came between (378.28; the closed half's own
     * drawdown alone gave 189.14). Undefined when a fill is missing from the record (the price-based
     * reading in drawdownPhases takes over).
     */
    private lotPhases(S: { size: number; avg: number; cash: number; n: number }, B: { size: number; cash: number; n: number }): [number, number][] | undefined {
        const cur = this.currentBarIndex;
        const raw = this.fillEvents.filter((e) => e.bar === cur);
        if (!raw.length) return undefined;
        // One order closing several entries is one fill: the cash after all of them, not the cash between
        // them (a profitable entry booked before a losing one is not a peak the account passed through).
        const ev: { key: string[]; pos: number; price: number; cash: number }[] = [];
        let lastFill: string | undefined;
        for (const e of raw) {
            if (e.fill !== undefined && e.fill === lastFill) { const g = ev[ev.length - 1]; g.key.push(e.key); g.cash = e.cash; continue; }
            ev.push({ key: [e.key], pos: e.pos, price: e.price, cash: e.cash });
            lastFill = e.fill;
        }
        type Lot = { from: number; to: number; price: number; qty: number; dir: number };
        const lots: Lot[] = [];
        const idx = (key: string) => ev.findIndex((e) => e.key.includes(key));
        let carried = 0;
        // Lots closed on this bar.
        for (let j = S.n; j < B.n; j++) {
            const t = this.trades[j], to = idx(`x:${j + 1}`);
            if (!t || to < 0) return undefined;
            const x = raw.find((e) => e.key === `x:${j + 1}`);
            const from = t.entryBarIndex === cur ? (x?.entryUid ? idx(`e:${x.entryUid}`) : -2) : -1;
            if (from === -2 || from >= to) return undefined;
            if (from === -1) carried += t.qty * (t.direction === "long" ? 1 : -1);
            lots.push({ from, to, price: t.entryPrice, qty: t.qty, dir: t.direction === "long" ? 1 : -1 });
        }
        // Lots still open.
        const dirB = Math.sign(B.size);
        for (const e of this.position.entries ?? []) {
            if (!(e.qty > 0)) continue;
            const from = e.bar === cur ? idx(`e:${e.uid}`) : -1;
            if (e.bar === cur && from < 0) return undefined;
            if (from === -1) carried += e.qty * dirB;
            lots.push({ from, to: Infinity, price: e.price, qty: e.qty, dir: dirB });
        }
        // The lots carried into the bar must be the position it started with.
        if (Math.abs(carried - S.size) > 1e-9 * Math.max(1, Math.abs(S.size))) return undefined;
        const rate = this.accountRate();
        const out: [number, number][] = [];
        for (let i = -1; i < ev.length; i++) {
            const cash = i < 0 ? S.cash : ev[i].cash;
            const a = i < 0 ? 0 : ev[i].pos, b = i + 1 < ev.length ? ev[i + 1].pos : 3;
            const held = lots.filter((l) => l.from <= i && i < l.to);
            const pts = [...this.pathPoints(a, Math.max(a, b)), ...(i >= 0 ? [ev[i].price] : []), ...(i + 1 < ev.length ? [ev[i + 1].price] : [])]
                .filter((p) => Number.isFinite(p));
            const pl = (p: number) => held.reduce((acc, l) => acc + l.dir * (p - l.price) * l.qty, 0) * rate;
            out.push([cash, held.length ? cash + Math.min(...pts.map(pl)) : cash]);
        }
        return out;
    }

    /** Entry commission paid on this bar by the entries still open that filled on it, in the strategy's currency. */
    private newEntryCommission(): number {
        let c = 0;
        for (const e of this.position.entries ?? []) if (e.bar === this.currentBarIndex) c += e.commission * this.accountRateAt(e.time);
        return c;
    }

    /**
     * The entry commission the open position has paid, in the strategy's currency: the entries keep their fees in the
     * symbol's currency and each converts at its own entry bar's rate (TradingView, a BTC account on BINANCE:BTCUSDT,
     * vprobe-tradesfix-2026-12/b3 btcstats: `strategy.netprofit` is -fee * rate the bar after the entry, not -fee).
     */
    openEntryCommission(): number {
        if (this.position.size === 0) return 0;
        const to = this.scriptMeta?.currency;
        if (!this.position.entries?.length || !to || to === this.currency) return this.position.entryCommission ?? 0;
        let c = 0;
        for (const e of this.position.entries) c += e.commission * this.accountRateAt(e.time);
        return c;
    }

    private sampleEquity(beforeCloseFills?: { size: number; avg: number; cash: number; n: number; newComm: number }) {
        if (this.scriptMeta?.kind !== "strategy") return;

        if (Number.isNaN(this.firstClose)) this.firstClose = this.close;
        this.lastClose = this.close;

        const size = this.position.size;
        const openPL = this.openProfitAt(this.close);
        // The bar's most adverse price since the position's entry (see adverseSinceEntry), and, when fills
        // changed the position during the bar, the stretches of its path (drawdownPhases), which take over.
        const worstOpenPL = this.openProfitAt(this.adverseSinceEntry(size));
        const phases = this.pathFills ? this.pathPhases() : beforeCloseFills ? this.drawdownPhases(beforeCloseFills) : undefined;
        this.equityCurve.push({ time: this.time, equity: this.cash + openPL, openPL, worstOpenPL, ...(phases ? { phases } : {}) });

        if (size === 0) return;

        this.noteContractsHeld(size);

        // Every open trade's excursion over the rest of the bar, to its close.
        this.advanceExcursion(3);
    }

    // --- Live-tick model (P3) ---

    /**
     * Applies a real-time tick to the forming (last) bar, per the control
     * protocol §7. The candle is an ABSOLUTE snapshot of the forming bar, not an
     * increment. On the first tick of a bar we capture the committed baseline; on
     * every later tick we roll back to it first, so re-evaluation never
     * double-counts accumulating state (e.g. `cum`, EMA `prev`, broker orders).
     *
     * The caller runs the compiled script after this, then reads provisional
     * output. Finalize with `commitBar()` when the bar closes.
     */
    /**
     * `barstate.isnew` / `isconfirmed` follow TradingView's realtime bar states, and `Session.commit`
     * runs the closing execution. Probed on v5 (rt-confirmed-v5) and v6 (rt-semantics-v6,
     * rt-confirmed-v6); v1-v4 keep the older reading (isnew always true, isconfirmed = not realtime).
     */
    public get realtimeBarStates(): boolean { return this.profile.version >= 5; }

    public applyTick(time: number, open: number, high: number, low: number, close: number, volume: number) {
        // This execution's alerts start here; a rolled-back execution's are dropped.
        if (this.committedSnapshot !== null) this.alerts.length = this.alertsExecStart;
        this.alertsExecStart = this.alerts.length;
        if (this.committedSnapshot === null) {
            this.committedSnapshot = this.captureSnapshot(); // baseline = state after last commit
            if (this.realtimeBarStates) this.is_new = true;  // first execution of this bar
        } else {
            this.restoreSnapshot(this.committedSnapshot);    // roll back the previous tick
            // Every later tick of the bar, rollback or not. Verified on TradingView:
            // dev-docs/tv-parity/_probes/realtime/rt-semantics-v6/run-20261113-040218.
            if (this.realtimeBarStates) this.is_new = false;
        }
        this.is_confirmed = false;
        this.is_history = false;
        this.is_realtime = true;
        this.is_last = true;
        this.setBar(time, open, high, low, close, volume);
    }

    /**
     * `applyTick` for the live bar's load pass (see `load_pass`): the same rollback baseline, so the
     * next tick is the bar's second execution (`isnew` false), but this one reads as history.
     * `endLoadPass` follows the execution.
     */
    public applyLoadPass(time: number, open: number, high: number, low: number, close: number, volume: number) {
        this.applyTick(time, open, high, low, close, volume);
        this.is_realtime = false;
        this.is_history = true;
        this.load_pass = true;
    }

    public endLoadPass() {
        this.load_pass = false;
        this.is_realtime = true;
        this.is_history = false;
    }

    /**
     * Commits the forming bar permanently and advances. After this the next
     * `applyTick` re-captures a fresh baseline for the new forming bar.
     */
    public commitBar() {
        this.finalizeBar();
        this.committedSnapshot = null;
        if (this.realtimeBarStates) this.is_new = true; // the next bar's first execution
        this.is_confirmed = false;
    }

    /**
     * A rollback point for a sub-context (see `request.security_lower_tf`): opaque to the caller. Unlike a
     * tick's baseline it spans finalized bars, so the bar counter goes with it: left behind, the first bar
     * after a rollback was written one slot per rolled-back bar too far on, and `close[1]` there read na.
     */
    public checkpoint(): unknown { return { snap: this.captureSnapshot(), bar: this.currentBarIndex }; }

    /** Rolls this context back to a `checkpoint()`. */
    public rollbackTo(cp: unknown): void {
        const c = cp as { snap: RuntimeSnapshot; bar: number };
        this.restoreSnapshot(c.snap);
        this.currentBarIndex = c.bar;
    }

    private captureSnapshot(): RuntimeSnapshot {
        const varMeta = new Map<string, SeriesSnapshot>();
        for (const [k, s] of this.vars) varMeta.set(k, s.snapshotMeta());
        const plotLens = new Map<string, number>();
        for (const [k, a] of this.plots) plotLens.set(k, a.length);
        const fillLens = new Map<string, number>();
        for (const [k, a] of this.fills) fillLens.set(k, a.length);

        return {
            states: structuredClone(this.states),
            varMeta,
            plotLens,
            fillLens,
            position: structuredClone(this.position),
            cash: this.cash,
            trades: structuredClone(this.trades),
            // The curve is append-only, so a length is a complete rollback
            // point for it and clones nothing.
            equityLen: this.equityCurve.length,
            maxContractsHeld: this.maxContractsHeld,
            maxContractsHeldLong: this.maxContractsHeldLong,
            maxContractsHeldShort: this.maxContractsHeldShort,
            commissionPaid: this.commissionPaid,
            filledOrderCount: this.filledOrderCount,
            netProfitSum: this.netProfitSum,
            orders: structuredClone(this.orders),
            marketOrders: structuredClone(this.marketOrders),
            pendingEntries: structuredClone((this as any)._pendingEntries ?? new Map()),
            pendingExits: structuredClone((this as any)._pendingExits ?? new Map()),
            riskState: structuredClone((this as any)._riskState ?? null),
            // A tick re-runs the bar: the drawings it made must go, an evicted one comes
            // back, and a setter's change (`set_x2`, `set_text`) is undone, so each
            // drawing's props are copied (see `cloneDrawing`).
            drawings: new Map([...this.drawings].map(([k, d]) => [k, cloneDrawing(d)])),
            drawingOrder: new Map([...this.drawingOrder].map(([k, v]) => [k, [...v]])),
            drawingCounter: this.drawingCounter,
            varInitialised: new Set(this.varInitialised),
            held: this.captureHeld(),
        };
    }

    /**
     * What every array, map, matrix and object reachable from a `var` holds, by identity. A re-run bar rolls a
     * `var`'s VALUE back, and when that value is a collection the collection is the same object the rolled-back
     * execution changed: `var a = array.new<float>()` / `if barstate.islast` / `a.push(close)` grew by one on every
     * live tick. TradingView keeps it at one (probes _probes/r3a-2026-12/batch14 e6-u-livepush, v4-v6). Restoring
     * the contents into the same objects keeps every other reference to them (a field, another array) pointing at
     * the restored state. A `varip` keeps its own.
     */
    private captureHeld(): HeldContents[] {
        const out: HeldContents[] = [];
        const seen = new Set<object>();
        const visit = (v: any): void => {
            if (v === null || typeof v !== "object" || seen.has(v)) return;
            if (v instanceof Series) { visit(v.valueOf()); return; }
            seen.add(v);
            if (Array.isArray(v)) {
                out.push({ obj: v, kind: "array", data: v.slice() });
                for (let i = 0; i < v.length; i++) visit(v[i]);
            } else if (v instanceof Map) {
                out.push({ obj: v, kind: "map", data: [...v] });
                for (const [k, e] of v) { visit(k); visit(e); }
            } else {
                const proto = Object.getPrototypeOf(v);
                if (proto !== Object.prototype && proto !== null) return;
                out.push({ obj: v, kind: "object", data: { ...v } });
                for (const k of Object.keys(v)) visit(v[k]);
            }
        };
        for (const name of this.varSeries) {
            if (this.varipSeries.has(name)) continue;
            visit(this.vars.get(name)?.valueOf());
        }
        return out;
    }

    private restoreHeld(held: HeldContents[]): void {
        if (held.length > 0) arrayMutations.count++;
        for (const h of held) {
            if (h.kind === "array") {
                h.obj.length = h.data.length;
                for (let i = 0; i < h.data.length; i++) h.obj[i] = h.data[i];
            } else if (h.kind === "map") {
                h.obj.clear();
                for (const [k, e] of h.data) h.obj.set(k, e);
            } else {
                for (const k of Object.keys(h.obj)) if (!(k in h.data)) delete h.obj[k];
                Object.assign(h.obj, h.data);
            }
        }
    }

    // `scriptOnly` puts back what the SCRIPT owns (series, `var` state, plots)
    // and keeps the broker as it is: a re-run after a fill must not undo the fill.
    private restoreSnapshot(s: RuntimeSnapshot, scriptOnly: boolean = false) {
        // Part of restoring the baseline: per-bar progress is context state
        // like any other, and leaving it behind would say the bar had already
        // been worked on. `applyTick` calls `setBar` straight after this, which
        // clears it too — this is here so a restore is a complete restore, not
        // because that one is insufficient.
        this.forgetBarProgress();

        // Re-clone so the baseline stays pristine across repeated ticks.
        this.states = structuredClone(s.states);

        // `varip` is the whole point of this exemption: it is defined as "like
        // var, but retains its value between the updates of a real-time bar".
        // Rolling one back would make it identical to `var`, and the difference
        // between them is only ever observable here.
        for (const [k, meta] of s.varMeta) {
            if (this.varipSeries.has(k)) continue;
            this.vars.get(k)?.restoreTo(meta);
        }
        // Series created *after* the baseline are simply truncated to empty; the
        // upcoming re-run recreates and overwrites them.
        for (const [k, s2] of this.vars) {
            if (this.varipSeries.has(k)) continue;
            if (!s.varMeta.has(k)) s2.restoreTo({ len: 0, val: null, start: -1, fallback: null, locked: false });
        }
        for (const [k, len] of s.plotLens) {
            const a = this.plots.get(k); if (a) a.length = len;
        }
        for (const [k, len] of s.fillLens) {
            const a = this.fills.get(k); if (a) a.length = len;
        }
        // Cloned again so the baseline stays pristine across repeated ticks.
        this.drawings = new Map([...s.drawings].map(([k, d]) => [k, cloneDrawing(d)]));
        this.drawingOrder = new Map([...s.drawingOrder].map(([k, v]) => [k, [...v]]));
        this.drawingCounter = s.drawingCounter;
        // A `var` first reached on the rolled-back execution is initialised again by the next one: its value went
        // back to before the bar, so its "already ran" mark must too, or it reads na (a library's `var gradientBoxes =
        // array.new<box>(20)` inside `if barstate.islast` threw "'.first()' cannot be called" on the second live
        // tick; TradingView runs it, probes _probes/r3a-2026-12/batch13 e6-t-livevar). A `varip` keeps its own.
        const kept = [...this.varInitialised].filter(k => this.varipKeys.has(k));
        this.varInitialised = new Set([...s.varInitialised, ...kept]);
        this.restoreHeld(s.held);
        if (scriptOnly) return;
        this.position = structuredClone(s.position);
        this.cash = s.cash;
        this.trades = structuredClone(s.trades);
        this.equityCurve.length = s.equityLen;
        if (this.drawdownWalk.len > s.equityLen) this.resetDrawdownWalk();
        this.maxContractsHeld = s.maxContractsHeld;
        this.maxContractsHeldLong = s.maxContractsHeldLong;
        this.maxContractsHeldShort = s.maxContractsHeldShort;
        this.commissionPaid = s.commissionPaid;
        this.filledOrderCount = s.filledOrderCount;
        this.netProfitSum = s.netProfitSum;
        this.orders = structuredClone(s.orders);
        this.marketOrders = structuredClone(s.marketOrders);
        (this as any)._pendingEntries = structuredClone(s.pendingEntries);
        (this as any)._pendingExits = structuredClone(s.pendingExits);
        (this as any)._riskState = structuredClone(s.riskState);
    }

    // --- Multi-timeframe / security() (P1) ---

    private secKey(symbol: string, resolution: string): string {
        // "D" and "1D" are one timeframe, so data supplied for one answers a
        // request for the other, and a missing one is reported once.
        return `${symbol}@${canonicalTimeframe(resolution)}`;
    }

    /**
     * The key a request's data is stored under. A chart symbol with modifiers on a 24x7
     * chart (`={"session":"extended","symbol":"BINANCE:BTCUSDT"}`) is served from the plain chart key when
     * nothing was supplied for the modified one; the key itself is not rewritten, so each
     * request keeps its own series state.
     */
    private dataKey(symbol: string, resolution: string): string {
        const key = this.secKey(symbol, resolution);
        const root = this.main ?? this;
        if (root.securityData.has(key)) return key;
        const plain = root.plainChartSymbol(symbol);
        if (plain !== undefined) {
            const plainKey = root.secKey(plain, resolution);
            if (root.securityData.has(plainKey)) return plainKey;
        }
        // A qualified symbol default (`input.symbol("SPY")` read as `BATS:SPY`) with the host's data
        // under the name the script wrote.
        const written = root.symbolAliases.get(symbol);
        if (written !== undefined) {
            const writtenKey = root.secKey(written, resolution);
            if (root.securityData.has(writtenKey)) return writtenKey;
        }
        return key;
    }

    /** `symbol` without its modifiers when that is the chart's own symbol on a 24x7 chart; else undefined. */
    private plainChartSymbol(symbol: string): string | undefined {
        const parts = parseTickerId(symbol);
        if (Object.keys(parts.mods).length === 0 || (this.main ?? this).sessionSpec !== "24x7" || !this.isChartSymbol(symbol)) return undefined;
        return parts.prefix + parts.symbol;
    }

    /** Supplies HTF candles for a (symbol, resolution); called by the session layer. */
    public provideSecurityData(symbol: string, resolution: string, candles: SecurityCandle[]): void {
        this.securityData.set(this.secKey(symbol, resolution), candles);
        this.requestedSecurities.delete(this.secKey(symbol, resolution));
    }

    /**
     * Seeded pseudo-random state, one stream per seed.
     *
     * Held on the Context rather than in the stdlib module so that two Contexts
     * — a backtest and a re-run of it — do not share a stream, and so that
     * `reset()` restarts the sequence. A seeded run that changed its numbers
     * because something else had drawn from the generator first would not be
     * reproducible, which is the only thing a seed is for.
     */
    private randomStreams: Map<number, number> = new Map();

    /**
     * The next number in the stream for `seed`, in [0, 1).
     *
     * mulberry32 — small, fast, and with a period far beyond any chart. NOT
     * TradingView's generator, which is unpublished; see `math.random`.
     */
    public seededRandom(seed: number): number {
        let state = this.randomStreams.get(seed);
        if (state === undefined) state = seed >>> 0;

        state = (state + 0x6d2b79f5) | 0;
        this.randomStreams.set(seed, state);

        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    // --- Non-price request data (v5 `request.*`) --------------------------

    /**
     * Timestamped samples for `request.financial` / `.dividends` / `.splits` /
     * `.earnings` / `.quandl`, keyed by kind and by the arguments that select a
     * series.
     *
     * Supplied by the host, like `securityData` above and for the same reason:
     * this engine has no connection to TradingView, and a request it cannot
     * answer must be refused rather than resolved to `na`.
     */
    private requestData: Map<string, RequestSample[]> = new Map();

    /**
     * Supplies one non-price series.
     *
     * `key` is what runtime/v1/stdlib/request.ts builds from the call's
     * arguments — `"NASDAQ:AAPL|TOTAL_REVENUE|FQ"`. Samples are sorted here, so
     * a host may provide them in any order.
     */
    public provideRequestData(kind: string, key: string, samples: RequestSample[]): void {
        this.requestData.set(`${kind}::${key}`, [...samples].sort((a, b) => a.time - b.time));
    }

    public getRequestData(kind: string, key: string): RequestSample[] | undefined {
        // A requested context reads what the host gave the chart's (see `runInContext`).
        if (this.main) return this.main.getRequestData(kind, key);
        return this.requestData.get(`${kind}::${key}`);
    }

    /** The chart's own bars, as they arrive. The basis of a derived request. */
    private chartBars: SecurityCandle[] = [];

    /**
     * The history run's whole dataset, set by `Session.runHistory`: only the TIMES
     * of the bars after the current one are read, to tell where a session or a
     * higher-timeframe bar ends. No price is ever taken from it.
     */
    public chartAhead: readonly { time: number }[] | null = null;

    /** Derived higher-timeframe series, keyed by resolution, extended as bars arrive. */
    private derivedSeries: Map<string, DerivedSeries> = new Map();

    /** Heikin-Ashi transforms of a request's candles, keyed like `securityData`. */
    private heikinAshi: Map<string, HeikinAshiSeries> = new Map();

    /**
     * Does `symbol` name the chart's OWN instrument?
     *
     * `request.security(syminfo.tickerid, …)` is how nearly every published
     * script asks for a higher timeframe of what it is already looking at, and
     * `syminfo.tickerid` is the exchange-qualified spelling of the same thing
     * `syminfo.ticker` gives bare. An empty symbol means the chart's too.
     */
    private isChartSymbol(symbol: string): boolean {
        // `ticker.heikinashi(syminfo.tickerid)` names the chart's instrument
        // too; only its candles differ, and `getSecurityData` transforms them.
        if (symbol.startsWith(HEIKINASHI)) symbol = symbol.slice(HEIKINASHI.length);
        // `ticker.modify(syminfo.tickerid, session.extended)` and the adjustment modifiers
        // change nothing on a 24x7 symbol (no extended hours, no dividends or splits):
        // `={"session":"extended","symbol":"BINANCE:BTCUSDT"}` is still the chart's own bars (TradingView
        // draws normally from them). On any other chart the modifiers are real data.
        if ((this.main ?? this).sessionSpec === "24x7") symbol = parseTickerId(symbol).symbol;
        if (symbol === "") return true;
        // `this.symbol` holds the TICKER ID — "NASDAQ:AAPL" if the host gave a
        // prefix — and `syminfo.ticker` is that with the exchange stripped, so
        // both spellings name the chart.
        if (symbol === this.symbol) return true;
        const colon = this.symbol.indexOf(":");
        return colon > 0 && symbol === this.symbol.slice(colon + 1);
    }

    /**
     * `request.security()` on the chart's own symbol, at the chart's timeframe
     * or a higher one, answered from the chart's own bars.
     *
     * ── Why this is exact and not an approximation ──────────────────────────
     *
     * A higher-timeframe bar IS the aggregate of the chart bars inside it: it
     * opens where the first one opened, closes where the last one closed, spans
     * their extremes and carries their total volume. That is the relationship
     * between the two series, not a model of it. TradingView builds its own
     * weekly candles from the same daily feed.
     *
     * Before this, `request.security(syminfo.tickerid, "D", close)` on a daily
     * chart returned `na` — the most basic call there is, silently empty on
     * every bar, in twenty-five of TradingView's own examples.
     *
     * ── What is still refused ───────────────────────────────────────────────
     *
     * A LOWER timeframe, and any other symbol. The manual is explicit about the
     * first: request.security() on a lower timeframe "will evaluate the
     * expression from the LTF context", and there is no LTF context to evaluate
     * it in — the intrabar prices are not in the data. Both keep returning `na`
     * and recording the request, so a host that HAS the data can supply it.
     *
     * ── Causality ───────────────────────────────────────────────────────────
     *
     * Only bars the script has already seen are folded. Aggregating the whole
     * dataset would hand the script the future: the group containing the
     * current bar would close before its last bar had arrived. `security()`
     * then applies its own closed-bar rule on top of a series that is already
     * causal.
     */
    private deriveSecurityData(symbol: string, resolution: string, lookaheadOn = false): SecurityCandle[] | undefined {
        if (!this.isChartSymbol(symbol)) return undefined;

        const want = specSeconds(resolution);
        const have = specSeconds(String(this.resolution));
        if (!Number.isFinite(want) || !Number.isFinite(have) || want < have) return undefined;
        // An intraday span that is not a whole number of chart bars (90 or 150 minutes on a 1h chart of
        // a 24x7 symbol) opens its buckets inside a chart bar (TradingView: 07:30, 10:00), so no fold of
        // the chart bars can match: leave it to the host, which is asked for the data.
        if (want < 86400 && want % have !== 0 && this.runsAroundTheClock()) return undefined;

        // lookahead_on on a historical bar: TradingView gives the chart bar the
        // WHOLE higher-timeframe bar it belongs to, chart bars still to come
        // included, and a history run has them all. The live bar has no future,
        // so it keeps the causal fold below.
        const ahead = this.chartAhead as readonly SecurityCandle[] | null;
        if (lookaheadOn && !this.is_realtime && ahead && ahead.length > this.currentBarIndex
            && ahead[this.currentBarIndex].time === this.chartBars[this.currentBarIndex]?.time) {
            const key = resolution + "|ahead";
            let full = this.derivedSeries.get(key);
            if (!full || full.upto !== ahead.length) {
                const chartSeconds = specSeconds(String(this.resolution));
                this.derivedSeries.set(key, full = new DerivedSeries(resolution, Number.isFinite(chartSeconds) ? chartSeconds * 1000 : undefined));
                full.extend(ahead as SecurityCandle[], ahead.length);
            }
            return full.candles;
        }

        const seen = this.currentBarIndex + 1;
        let derived = this.derivedSeries.get(resolution);
        // A live bar is re-ticked with the same `seen`, but its candle has moved.
        if (derived && derived.upto === seen && !this.is_realtime) return derived.candles;

        // Extended by the bars that arrived since; started again when the run
        // has gone back to an earlier bar.
        if (!derived || derived.upto > seen) {
            const chartSeconds = specSeconds(String(this.resolution));
            this.derivedSeries.set(resolution, derived = new DerivedSeries(resolution, Number.isFinite(chartSeconds) ? chartSeconds * 1000 : undefined));
        }
        // A history run has the dataset in hand, so the chart bar after this one is
        // known and says whether a derived bar ends here; the live bar has none.
        derived.extend(this.chartBars, seen, this.chartAhead?.[seen]?.time);
        return derived.candles;
    }

    /** A 24x7 symbol (declared so, or a crypto pair): no session gaps, buckets stay on the clock. */
    public runsAroundTheClock(): boolean {
        const root = this.main ?? this;
        return root.sessionSpec === "24x7" || root.symbolType === "crypto";
    }

    /**
     * Is this request just the chart's own series, under another name?
     *
     * True only for a DERIVED series at the chart's own timeframe — the same
     * symbol, no host data, and a resolution that folds one chart bar into one
     * requested bar. Then the requested bar and the chart bar ARE the same bar,
     * and there is no closed-bar rule to apply: `request.security(
     * syminfo.tickerid, timeframe.period, close)` is the current close.
     *
     * Host-supplied data is never this, even at a matching label. A host may
     * hand over any series it likes under the name "D", and the conservative
     * closed-bar rule is the right default for something this engine cannot see
     * inside.
     */
    public isOwnChartSeries(symbol: string, resolution: string): boolean {
        if (parseChartType(symbol)) return false;
        if ((this.main ?? this).securityData.has(this.dataKey(symbol, resolution))) return false;
        if (!this.isChartSymbol(symbol)) return false;
        const want = specSeconds(resolution);
        const have = specSeconds(String(this.resolution));
        return Number.isFinite(want) && Number.isFinite(have) && want === have;
    }

    /**
     * Where a request's history starts: always the first bar. `calc_bars_count`
     * ("the maximum number of recent historical bars the function can request")
     * is accepted and has NO observable effect, which TradingView's own log
     * shows (conformance/v5/parity/harness_security_cbc, BTCUSDT 5m, 5,464 bars):
     * `request.security("60", bar_index, calc_bars_count = 50)` equals the same
     * call without it on every row, and `ta.cum(1)` inside it is 6984 at chart
     * bar 0; `security_lower_tf("1", bar_index, calc_bars_count = 200)` likewise
     * equals the call without it. 50 and 200 limited nothing.
     *
     * (A data-supply fact for hosts, not a broker rule: the hourly context's
     * history starts long before the chart's first bar, with 6,983 hourly bars
     * ahead of it there, while the 1-minute lower-timeframe context starts at the
     * chart's first bar.)
     */
    public securityFirstBar(
        symbol: string, resolution: string, calcBarsCount: any, fname: string,
        data?: readonly { time: number }[], lower = false,
    ): number {
        const root: Context = this.main ?? this;
        let first = 0;
        // `indicator(calc_bars_count = N)` is different: the requested context starts
        // where the chart's run does. TradingView capture (Crypto Market RSI Heatmap,
        // calc_bars_count = 100, BTCUSDT 1h): request.security("BINANCE:ETHUSDT", "",
        // ta.rsi(close, 14)) on the live bar equals an RSI seeded 98 bars before the
        // last closed bar (the chart's bar_index 0), to the last digit; with ETH's full
        // history it is 2.4e-3 off. Same-timeframe evidence only.
        //
        // A request at the chart's own timeframe starts there too, with or without
        // calc_bars_count: TradingView probe p_n53 (dev-docs/tv-parity/_probes/triage/r4,
        // BTCUSDT 1h chart from 2026-01-01): request.security("BINANCE:ETHUSDT",
        // timeframe.period, [firstLow, flips]) with `var firstLow = low` is ETH's low
        // of the chart's first bar, 2971.15, and the flip count equals one started
        // there on all 300 captured bars, although ETH has years of hourly bars before.
        // A higher timeframe does not (see below: 6,983 hourly bars ahead of a 5m chart).
        const own = root.securityData.get(root.dataKey(symbol, resolution));
        const chartFirst = root.chartBars[0]?.time;
        const want = specSeconds(resolution), have = specSeconds(String(root.resolution));
        const sameTf = !lower && Number.isFinite(want) && want === have;
        if ((root.scriptMeta?.calc_bars_count || sameTf) && own && Number.isFinite(chartFirst)) {
            const k = own.findIndex((b) => b.time >= chartFirst);
            if (k > 0) first = k;
        }

        // A request's own `calc_bars_count = N` (TradingView probes t12, r2 u1/u2, r3 v3): the
        // data set keeps only its last N bars, counted back from the newest bar the chart's last
        // bar sees (a lower timeframe: the newest intrabar inside it, live ones included). The
        // depth belongs to the (symbol, timeframe) data set, not to the call: it is the largest of
        // its requests' limits, and no limit at all if any request has none.
        if (data && data.length > 0) {
            const n = Math.floor(Number(calcBarsCount != null && typeof calcBarsCount.valueOf === "function" ? calcBarsCount.valueOf() : calcBarsCount));
            const dataSet = root.secKey(symbol, resolution);
            const sites = root.seriesLimits.get(dataSet) ?? new Map<string, number>();
            root.seriesLimits.set(dataSet, sites);
            // A lower timeframe keeps at most 100,000 intrabars whatever the requests ask
            // (TradingView capture, a logistic-regression SuperTrend, 1-minute intrabars on 1h: its
            // probability labels match with the last 100,000 intrabars and with no other count, 60k..200k).
            const cap = (d: number) => lower ? Math.min(Context.LTF_MAX_INTRABARS, d) : d;
            const before = sites.size > 0 ? cap(Math.max(...sites.values())) : undefined;
            sites.set(`${fname}|${this.currentCallKey()}`, Number.isFinite(n) && n > 0 ? n : Infinity);
            const depth = cap(Math.max(...sites.values()));
            // A request found AFTER another already read the data set with a different depth: the
            // run starts again with every request known (Session.runHistory).
            if (before !== undefined && before !== depth) root.seriesLimitsChanged = true;
            // A request of the chart's own symbol at the chart's timeframe shares the chart's data set: its depth
            // is the chart's too (Session.runHistory runs the script on that many bars).
            if (!lower && Number.isFinite(want) && want === have && root.isChartSymbol(symbol)) root.chartRequestDepth = depth;
            if (Number.isFinite(depth)) {
                const lastTime = root.lastBarTime;
                const bound = lower ? periodEnd(lastTime, String(root.resolution), root.runsAroundTheClock()) : lastTime;
                let last = data.length - 1;
                if (Number.isFinite(bound)) while (last >= 0 && (lower ? data[last].time >= bound : data[last].time > bound)) last--;
                first = Math.max(first, last - depth + 1);
            }
        }
        // A lower timeframe requested AFTER a request of the chart's own bars (the chart's symbol at the
        // chart's timeframe, `indicator(timeframe = "")` included), or by an indicator declaring
        // `calc_bars_count`, keeps far less: its data starts on the Monday (00:00 UTC) of the week holding
        // the moment 10,080 of its bars before the newest one.
        // TradingView probes r2s-2026-12 k9..k19 (BINANCE:BTCUSDT 1h, loaded 2026-12-25 21:20..23:10 UTC):
        // "1" starts 2026-12-14 00:00, "3" 11-30, "5" 11-16, in v1..v6, through request.security and
        // request.security_lower_tf alike, nested in the chart-timeframe request or after it in the
        // source, and with `indicator(calc_bars_count = 5000)` (v5, v6); without these, with the
        // chart-timeframe request after the lower-timeframe one, on another symbol, or a "D" request, the
        // 100,000-intrabar window holds ("1" from 2026-10-17). It belongs to the data set: one request of
        // it after the chart-timeframe request shortens an earlier one too (k19a; k15b: another lower
        // timeframe met before keeps its window).
        if (lower && data && data.length > 0) {
            const dataSet = root.secKey(symbol, resolution);
            let sites = root.ltfSites.get(dataSet);
            if (!sites) root.ltfSites.set(dataSet, sites = new Set<string>());
            const site = `${fname}|${this.currentCallKey()}`;
            if (!sites.has(site)) {
                sites.add(site);
                const cbc = root.scriptMeta?.kind !== "strategy" && !!root.scriptMeta?.calc_bars_count;
                if ((root.chartTfBefore(site) || cbc) && !root.ltfShort.has(dataSet)) {
                    // Another request of the data set already started from the longer window: run again.
                    if (sites.size > 1) root.seriesLimitsChanged = true;
                    root.ltfShort.add(dataSet);
                }
            }
            const ms = specSeconds(resolution) * 1000;
            if (root.ltfShort.has(dataSet) && ms > 0) {
                const bound = periodEnd(root.lastBarTime, String(root.resolution), root.runsAroundTheClock());
                let last = data.length - 1;
                if (Number.isFinite(bound)) while (last >= 0 && data[last].time >= bound) last--;
                // 10,080 BARS back, not 10,080 bars' worth of time: on a session symbol they reach weeks further.
                // TradingView probe r2review-2026-12 f4aapl (NASDAQ:AAPL 1h, newest bar 2026-12-24, v5): "1" starts
                // 2026-11-16 (the week of the 10,080th regular-session minute back), "5" 2026-06-22 (v6 the same;
                // NSE:RELIANCE f4nse, "1" 11-16, "5" 06-08); a week of minutes would have started "1" on 12-14.
                // The week is the TRADING week: TradingView probe r2rev-2026-12/wk (FX:EURUSD 1h, session 1700-1700
                // New York, v5 and v6): "1" starts 2026-12-13 22:07 UTC and "5" 2026-11-08 22:20, the Sunday evening
                // opens of their weeks, not the Mondays at 00:00 UTC.
                if (last >= Context.LTF_WEEKLY_BARS) {
                    const from = tradingWeekStart(data[last - Context.LTF_WEEKLY_BARS].time, root.sessionSpec, root.timezone, root.runsAroundTheClock());
                    let k = first;
                    while (k < data.length && data[k].time < from) k++;
                    first = k;
                }
            }
        }
        return first;
    }

    /** Bars a lower timeframe reaches back after a chart-timeframe request, before the week floor (`securityFirstBar`). */
    public static LTF_WEEKLY_BARS = 10_080;

    /** A request of the chart's own symbol at the chart's timeframe has been made this run (`noteChartTfRequest`). */
    public chartTfRequested = false;
    /** Where in the source the earliest chart-timeframe request met so far is (`sourcePosition`). */
    public chartTfPos: number[] | null = null;
    /** Per lower-timeframe data set, the request sites met so far (`securityFirstBar`). */
    public ltfSites = new Map<string, Set<string>>();
    /** Lower-timeframe data sets that keep about a week (`securityFirstBar`); a pass that found one late is seeded with it. */
    public ltfShort = new Set<string>();

    /**
     * A call path's place in the source: the line and column of each call on it, outermost first. A
     * request nested in another's expression comes after it (the outer path is its prefix).
     */
    public static sourcePosition(path: string): number[] {
        const out: number[] = [];
        for (const m of path.matchAll(/@L(\d+):C(\d+)/g)) out.push(Number(m[1]), Number(m[2]));
        return out;
    }

    private static sourceBefore(a: number[], b: number[]): boolean {
        for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i];
        return a.length < b.length;
    }

    /** A chart-timeframe request is written before this lower-timeframe request site (`securityFirstBar`). */
    public chartTfBefore(site: string): boolean {
        return this.chartTfPos !== null && Context.sourceBefore(this.chartTfPos, Context.sourcePosition(site));
    }

    /**
     * Records a request of the chart's own bars, which shortens lower timeframes requested after it in the
     * source (`securityFirstBar`). The ORDER IN THE SOURCE decides, not the bar a request first runs on:
     * TradingView probes r2review-2026-12 f4c (BINANCE:BTCUSDT 1h, v5 and v6), a chart-timeframe request
     * under `if bar_index > 1500` written before `request.security(syminfo.tickerid, "1", close)` still
     * starts the "1" data on 2026-12-14 (the week rule), and written after it the "1" data keeps the
     * 100,000-intrabar window (2026-10-17). One met late shortens the data sets already read, and the
     * pass runs again. `pos` is the declaration's own (`indicator(timeframe = "")`): before everything.
     */
    /**
     * The script-scope request sites whose symbol and timeframe are known before the first bar, declared by the
     * transpiler as [line, column, symbol, timeframe] (null: the chart's own): each counts as met on the first bar,
     * whether or not it ever runs (see ToJsVisitor.noteStaticRequestSite, `noteChartTfRequest`).
     */
    public declareRequestSites(sites: Array<[number, number, string | null, string | null]>): void {
        if (this.main || this.requestSitesDeclared) return;
        this.requestSitesDeclared = true;
        for (const [line, col, sym, tf] of sites) {
            const symbol = sym === null || sym === "" ? String(this.symbol) : toInternalTickerId(sym);
            const resolution = tf === null || tf === "" ? String(this.resolution) : tf;
            this.noteChartTfRequest(symbol, resolution, [line, col]);
        }
    }
    private requestSitesDeclared = false;

    public noteChartTfRequest(symbol: string, resolution: string, pos?: number[]): void {
        const root: Context = this.main ?? this;
        if (symbol.startsWith(HEIKINASHI) || parseChartType(symbol) || !root.isChartSymbol(symbol)) return;
        const want = specSeconds(resolution), have = specSeconds(String(root.resolution));
        if (!(Number.isFinite(want) && want === have)) return;
        root.chartTfRequested = true;
        const at = pos ?? Context.sourcePosition(this.currentCallKey());
        if (root.chartTfPos !== null && !Context.sourceBefore(at, root.chartTfPos)) return;
        root.chartTfPos = at;
        for (const [dataSet, sites] of root.ltfSites) {
            if (root.ltfShort.has(dataSet)) continue;
            for (const site of sites) {
                if (!Context.sourceBefore(at, Context.sourcePosition(site))) continue;
                root.ltfShort.add(dataSet);
                root.seriesLimitsChanged = true;
                break;
            }
        }
    }

    /** The most intrabars a lower-timeframe data set keeps (`securityFirstBar`). */
    public static LTF_MAX_INTRABARS = 100_000;

    /** Per (symbol, timeframe) data set, per request site: the request's `calc_bars_count` (Infinity: none). */
    public seriesLimits = new Map<string, Map<string, number>>();
    /** A request changed the depth of a data set another had already read; see `securityFirstBar`. */
    public seriesLimitsChanged = false;
    /** The `calc_bars_count` depth of the requests of the chart's own symbol and timeframe (Infinity: one has none). */
    public chartRequestDepth: number | undefined = undefined;

    public getSecurityData(symbol: string, resolution: string, lookaheadOn = false): SecurityCandle[] | undefined {
        // A request made from a requested context (a nested request, or one met while the
        // script runs there) reads the chart's data sets: the sub-context holds none.
        if (this.main) return this.main.getSecurityData(symbol, resolution, lookaheadOn);
        // Renko and Line Break: the base symbol's candles at this timeframe, transformed (chartTypes.ts).
        const chartType = parseChartType(symbol);
        if (chartType) return this.chartTypeData(symbol, chartType, resolution);
        // Heikin-Ashi: the bars a host supplied under the `heikinashi:` ticker itself, else the base symbol's (supplied,
        // the chart's own, or derived), transformed here. The host is asked for the base symbol (`requestSecurity`),
        // as for Renko and Line Break; bars supplied under the marked ticker are plain bars and transformed too, as on
        // main (PR #46 review: a host answering the marked name with plain candles got plain values).
        if (symbol.startsWith(HEIKINASHI)) {
            const base = this.securityData.get(this.dataKey(symbol, resolution))
                ?? this.getSecurityData(symbol.slice(HEIKINASHI.length), resolution, lookaheadOn);
            if (!base) return base;
            // Built forward as bars arrive, not again from the first on every read:
            // a Heikin-Ashi request on the chart's own series is read on every bar.
            const key = this.secKey(symbol, resolution);
            let ha = this.heikinAshi.get(key);
            if (!ha) this.heikinAshi.set(key, ha = new HeikinAshiSeries());
            return ha.of(base);
        }
        // Host-supplied data always wins: it is real data for the context the
        // script asked for, and a derivation is only ever a fallback.
        //
        // The chart's own symbol at the chart's own timeframe is the chart
        // series itself, bar for bar. It is not aggregated: grouping bars into
        // periods of their own length is the identity only while every bar
        // sits on its period's boundary, and a feed with its own session
        // offset does not.
        const key0 = this.dataKey(symbol, resolution), supplied = this.securityData.get(key0);
        let candles = supplied
            ?? (this.isOwnChartSeries(symbol, resolution) ? this.chartBars : undefined);
        if (!candles) {
            candles = this.deriveSecurityData(symbol, resolution, lookaheadOn);
            // Named as a host would supply it: a chart symbol with modifiers on a 24x7 chart is the plain chart key.
            if (candles) this.derivedSecurities.add(this.secKey(this.plainChartSymbol(symbol) ?? symbol, resolution));
        }
        return candles;
    }

    /** Renko bricks and Line Break lines built so far, keyed like `securityData`. */
    private chartTypes: Map<string, { src: readonly SecurityCandle[]; len: number; last: number; out: ChartTypeCandles }> = new Map();

    /**
     * A Renko or Line Break request: the base symbol's candles at `resolution`, transformed.
     *
     * TradingView builds the series once, from the whole history, and keeps only its last bricks
     * (chartTypes.ts), so a history run transforms the run's whole dataset when the base is the chart's
     * own series; `request.security` shows only the bricks and lines a chart bar may see (stdlib/mtf.ts).
     */
    private chartTypeData(symbol: string, ct: NonNullable<ReturnType<typeof parseChartType>>, resolution: string): ChartTypeCandles | undefined {
        // A Traditional box of na or <= 0 stops the script when it is requested, in v1-v6 (TradingView, probes
        // r4rev-2026-12 h_na, h_z: na gives RE10060 "Invalid symbol: <the renko ticker>", 0 gives RE10001
        // "Invalid value of the 'param' argument (0.0) in the 'renko' function. It must be > 0.").
        if (ct.spec.kind === "renko" && ct.spec.style === "Traditional") {
            const box = ct.spec.param;
            if (Number.isNaN(box)) throw new Error(`Invalid symbol: ${symbol}`);
            if (!(box > 0)) {
                const shown = Number.isInteger(box) ? box.toFixed(1) : String(box);
                throw new Error(`Invalid value of the 'param' argument (${shown}) in the 'renko' function. It must be > 0.`);
            }
        }
        if (ct.spec.kind === "renko" && ct.spec.style !== "Traditional") {
            throw new Error(`renko: the "${ct.spec.style}" box size is computed and cached by TradingView's servers and ` +
                `cannot be reproduced from the candles; only "Traditional" Renko is built here. See runtime/v1/stdlib/chart.ts.`);
        }
        let base: readonly SecurityCandle[] | undefined = this.getSecurityData(ct.base, resolution);
        if (!base || base.length === 0) return undefined;
        const ahead = this.chartAhead as readonly SecurityCandle[] | null;
        if (base === this.chartBars && ahead && ahead.length >= base.length
            && ahead[base.length - 1]?.time === base[base.length - 1]?.time) base = ahead;
        const key = this.secKey(symbol, resolution);
        const lastClose = base[base.length - 1].close;
        const have = this.chartTypes.get(key);
        if (have && have.src === base && have.len === base.length && have.last === lastClose) return have.out;
        const out = buildChartType(base, ct.spec);
        this.chartTypes.set(key, { src: base, len: base.length, last: lastClose, out });
        return out;
    }

    /** Records a (symbol, resolution) the script needs but hasn't been given. */
    public requestSecurity(symbol: string, resolution: string): void {
        // Renko, Line Break and Heikin-Ashi are built from the base symbol's candles: those are what a host is asked for.
        symbol = parseChartType(symbol)?.base ?? symbol;
        if (symbol.startsWith(HEIKINASHI)) symbol = symbol.slice(HEIKINASHI.length);
        const root = this.main ?? this;
        // A replaced symbol default (`input.symbol("SPY")` read as `BATS:SPY`) is asked for as the script wrote it, the
        // name a host can serve; `dataKey` finds the data under it (PR #46 review).
        symbol = root.symbolAliases.get(symbol) ?? symbol;
        // A chart symbol with modifiers on a 24x7 chart asks the host for the plain chart key.
        root.requestedSecurities.add(root.secKey(root.plainChartSymbol(symbol) ?? symbol, resolution));
    }

    /**
     * The chart's context, for a sub-context that evaluates a requested
     * expression; null on the chart's own. `syminfo.main_tickerid` and
     * `timeframe.main_period` read it.
     */
    public main: Context | null = null;

    /**
     * A context to evaluate a `request.security` expression in: the requested
     * timeframe and symbol, and the chart's symbol facts when it is the
     * chart's symbol — `timeframe.period` inside the request is "5" for a
     * 5-minute request, as TradingView logs it, where a bare context said "1D".
     */
    public securitySubContext(symbol: string, resolution: string): Context {
        const sub = new (this.constructor as new (p: any) => Context)(this.profile);
        sub.main = this.main ?? this;
        sub.resolution = resolution === "" ? this.resolution : resolution;
        sub.timezone = this.timezone;
        // Every spelling of the chart's own symbol — the ticker id, the bare
        // ticker, "" — gets the chart's facts and reports the chart's ticker id,
        // the rule getSecurityData already uses to serve it the chart's bars.
        // A Renko or Line Break id of the chart's symbol gets the chart's facts too.
        const chart = this.isChartSymbol(parseChartType(symbol)?.base ?? symbol);
        if (chart) {
            sub.mintick = this.mintick; sub.currency = this.currency; sub.basecurrency = this.basecurrency;
            sub.description = this.description; sub.symbolType = this.symbolType; sub.symbolRoot = this.symbolRoot;
            sub.pointvalue = this.pointvalue; sub.sessionSpec = this.sessionSpec; sub.mincontract = this.mincontract;
            sub.isin = this.isin; sub.currentContract = this.currentContract;
        }
        sub.symbol = chart ? this.symbol : symbol;
        // A ticker id carrying a session reports it in `syminfo.session` (probes _probes/r3a-2026-12/x2, v5 and v6:
        // ticker.new(prefix, ticker, session.extended) on BINANCE:BTCUSDT gives "extended" there).
        const sessionMod = parseTickerId(symbol).mods.session;
        sub.sessionType = sessionMod === "extended" || sessionMod === "regular" ? sessionMod : this.sessionType;
        // The script's inputs have the chart's values in every context: a context run
        // (`runInContext`) executes the input calls again there.
        sub.userInputs = (this.main ?? this).userInputs;
        // A request made from this context evaluates its own expression in its own sub-context.
        sub.__sandbox = (this.main ?? this).__sandbox;
        return sub;
    }

    // ── Running the script in a requested context ───────────────────────────
    //
    // A requested expression that reads the script's own state (`var` globals,
    // `:=` updates, a function reading them) is marked by the emitter with
    // `inContext`. TradingView evaluates that state in the REQUESTED context, each
    // (symbol, timeframe, call) with its own copy fed by the requested bars
    // (probe dev-docs/tv-parity/_probes/triage/r4, p_n53: request.security of
    // ETH on a BTC chart returns ETH's own `var firstLow = low`). So for each
    // requested bar the whole script runs in the sub-context, whose `vars` and
    // call-site state are that copy, and the expression is taken where that run
    // reaches the call. Plots, drawings and logs of that run land in the
    // sub-context and are never output.

    /** The compiled script body, set by `compile` (runtime/v1/index.ts) on the chart's context. */
    public __main: (() => any) | null = null;
    /** The body with the guards of a slice's statements decided (see `runInContext`); set with `__main`. */
    public __mainFor: ((mask: Uint8Array) => () => any) | null = null;
    /** A hash of the compiled script's JavaScript, set with `__main`. */
    public __scriptHash = "";
    private maskMains = new WeakMap<Uint8Array, () => any>();

    /**
     * Set on a sub-context while the script runs in it for one requested bar:
     * the call whose expression is wanted (its call-site key with symbol and
     * timeframe, and the bare call path), and what the run found there.
     */
    public contextRun: {
        key: string; path: string;
        hit: boolean; value: any;
        pathHit: boolean; pathValue: any;
        /** A run for a whole group of call sites: what it found at each (see `RunGroup`). */
        group?: RunGroup; rec?: RunRecord;
        /** The statements this run executes, by id; null: all of them (see `inSlice`). */
        slice: Uint8Array | null;
        /** The statements the expressions this run is for can depend on (1), by id; null: unknown (see `extraStatement`). */
        marks: Uint8Array | null;
    } | null = null;

    /**
     * Marks a requested expression to be evaluated by running the script in the requested context.
     * `slice` is the index of the statements that run needs, in the table the script declared (`declareSlices`);
     * without one the run is the whole script.
     */
    public inContext<T extends () => any>(thunk: T, slice?: number, closed?: number, contextKey?: () => any[]): T {
        (thunk as any).__inContext = true;
        if (slice !== undefined) (thunk as any).__slice = slice;
        // 1: closed (reads nothing of the function around it); 2: and reads no script variable that differs by context;
        // 3: and the script variables it reads that differ by context are constant within one, `contextKey` gives their values.
        if (closed) {
            (thunk as any).__closed = true;
            if (closed === 2) (thunk as any).__pure = true;
            if (closed === 3 && contextKey) (thunk as any).__contextKey = contextKey;
        }
        return thunk;
    }

    // ── Dependency slices of the script run in a requested context ──────────
    //
    // The transpiler (transpiler/common/passes/SliceAnalysis.ts) names, for each such expression, the
    // script-level statements it depends on, and emits every statement behind `ctx.inSlice(id)`. A run executes
    // the statements of the slices of the call sites it is for; the chart's own run, and a run whose
    // sites have no slice, execute all of them. The result of a run is the same either way.

    private sliceTable: {
        count: number; lists: number[][]; keys: number[]; cond: SliceCond; byKey: Map<number, Uint8Array>;
        /** Sites whose list only marks (`marksOf`): they have no slice, and run the whole script. */
        markOnly: Set<number>;
        /** Whether a run needs its marks: some request reads `syminfo.*` / `timeframe.*` (`extraStatement`). */
        marking: boolean;
    } | null = null;

    /** Whether the declared slices' runs need their marks (`extraStatement`). */
    public slicesMark(): boolean { return (this.main ?? this).sliceTable?.marking ?? false; }

    /** Forgets the slices of the script this context ran before. */
    public clearSlices(): void { this.sliceTable = null; }

    /**
     * Declared by the script on each bar: `sites[k]` are the statement ids (of `count`) of slice `k`. `sym`, `tf` and
     * `both` are what a run for another symbol, another timeframe, or either adds (null: such a run is the whole script).
     */
    public declareSlices(count: number, table: () => { sites: number[][]; keys: number[]; markOnly?: number[] } & SliceCond): void {
        const root = this.main ?? this;
        if (root.sliceTable !== null) return;
        const { sites, keys, sym, tf, both, markOnly } = table();
        const marking = [sym, tf, both].some((l) => l === null || l.length > 0);
        root.sliceTable = { count, lists: sites, keys, cond: { sym, tf, both }, byKey: new Map(), markOnly: new Set(markOnly ?? []), marking };
        // Learned per script, by its emitted JavaScript (`compile`); a body run without one learns for itself.
        const id = root.__scriptHash;
        let known = id ? learnedByScript.get(id) : undefined;
        if (!known) {
            known = new Map();
            if (id) {
                if (learnedByScript.size >= 32) learnedByScript.delete(learnedByScript.keys().next().value!);
                learnedByScript.set(id, known);
            }
        }
        root.learnedSites = known;
    }

    /** Whether the statement `id` runs: always on the chart, and in a requested-context run when its slice holds it. */
    public inSlice(id: number): boolean {
        const run = this.contextRun!;
        const slice = run.slice, marks = run.marks;
        this.extraStatement = marks !== null && marks[id] !== 1;
        return slice === null || slice[id] !== 0;
    }

    /**
     * Whether the statement a requested-context run is executing is one the expressions the run is for cannot depend
     * on (the run's marks, `marksOf`): a sliced run keeps it only because it makes a request that reads `syminfo.*` /
     * `timeframe.*` (mask value 2, `groupMask`), and a run of the whole script (slicing off, a site with no slice)
     * meets it anyway. TradingView evaluates only what the expression depends on: a request there whose timeframe is
     * invalid in that context raises nothing (probe fx1-2026-12/e5 e5n-v6, e5n-v4; fx12r-2026-12/A t10 v5/v6 and,
     * reading an array, t11 v4/v5/v6), where one the expression reads raises RE10061 (e5nb-v6). Decided from the
     * marks alone, so it is the same whether the run is sliced or not.
     */
    public extraStatement = false;

    /** The guard of statement `id` in a body specialized to a mask (`compile`): it runs, and is marked. */
    public markStatement(id: number): boolean {
        const marks = this.contextRun?.marks ?? null;
        this.extraStatement = marks !== null && marks[id] !== 1;
        return true;
    }

    /** The slice a requested expression was marked with (an index into the declared table), or null for the whole script. */
    public sliceOf(thunk: () => any): number | null {
        const k = (thunk as any).__slice;
        const table = (this.main ?? this).sliceTable;
        return k === undefined || table === null || !securitySlicing || !table.lists[k] || table.markOnly.has(k) ? null : k;
    }

    /**
     * The site whose statement list marks a requested expression's runs (`extraStatement`), with slicing on or off and
     * for a site with no slice; null when the script declared none, or no request needs marks.
     */
    public markOf(thunk: () => any): number | null {
        const k = (thunk as any).__slice;
        const table = (this.main ?? this).sliceTable;
        return k === undefined || table === null || !table.marking || !table.lists[k] ? null : k;
    }

    /** The marks of a run for site `site` (`markOf`): its list, as a mask. */
    private marksOf(site: number): Uint8Array {
        const table = (this.main ?? this).sliceTable!;
        const out = new Uint8Array(table.count);
        for (const id of table.lists[site]) out[id] = 1;
        return out;
    }

    /**
     * The statements a requested context's run executes for site `site` of the sites that ask for `symbol` at
     * `resolution`: the slices of every site written with the same symbol and timeframe arguments (sites that share a
     * requested context share its run, and one that joins after the run has started cannot add statements to it;
     * arguments the transpiler cannot read as constants all count as one), and for a symbol or timeframe other than
     * the chart's the requests that read `syminfo.*` / `timeframe.*` there. A lower timeframe runs ahead of the chart
     * on its first evaluation, so no other site can join it: its run is its own site's slice. With
     * `setRunGroupUnion(false)` every site's mask is its own. A copy: the caller widens it. Null: the whole script.
     */
    private groupMask(site: number, symbol: string, resolution: string): Uint8Array | null {
        const root = this.main ?? this;
        const table = root.sliceTable!;
        const want = specSeconds(resolution), have = specSeconds(String(root.resolution));
        const lower = want < have;
        const key = lower || !runGroupUnion ? -1 - site : table.keys[site];
        let mask = table.byKey.get(key);
        if (!mask) {
            table.byKey.set(key, mask = new Uint8Array(table.count));
            if (lower || !runGroupUnion) for (const id of table.lists[site]) mask[id] = 1;
            else table.keys.forEach((k, i) => { if (k === key && !table.markOnly.has(i)) for (const id of table.lists[i]) mask![id] = 1; });
        }
        // A request met in a run for the chart's own symbol and timeframe asks for what the chart's own run asks, and
        // is skipped; for another symbol or timeframe it reads `syminfo.*` / `timeframe.*` there, and is kept.
        const symDiff = !root.isChartSymbol(symbol);
        const tfDiff = !(Number.isFinite(want) && Number.isFinite(have) && want === have);
        if (!symDiff && !tfDiff) return mask.slice();
        const extra = [symDiff ? table.cond.sym : [], tfDiff ? table.cond.tf : [], table.cond.both];
        if (extra.some((e) => e === null)) return null;
        const out = mask.slice();
        for (const list of extra) for (const id of list!) if (out[id] === 0) out[id] = 2;
        return out;
    }

    /**
     * A request call met while the script runs in a requested context
     * (`contextRun` set). The call the run is for returns its expression's value,
     * in this run's scope, to `runInContext`, and the same value to the script so
     * the run can go on; that answer is returned here as `{ value }`. Any other
     * request returns null: it is requested from this context like any request
     * (TradingView probe pr33-review/04_p3-nested, v5, BTCUSDT 1h: with `w` a weekly
     * request and `cnt := w`, `request.security("240", cnt)` equals `w` on all 300
     * bars, where the weekly call read as `close` in the 240 context gave the 240 close).
     */
    /**
     * The symbol or timeframe (`kind`) a request call site asks for. In v1-v5 a request met while the script runs
     * in another request's context (`contextRun`) asks for what its arguments read ON THE CHART, whatever they read
     * in that context; v6 evaluates them in the context. TradingView probes _probes/r3reg-2026-12 (BINANCE:BTCUSDT
     * 1h): with `x = security(tickerid, <tf>, ema(close, 28))` and `y = security(tickerid, "D", x)`, <tf> being
     * `timeframe.period` / `period`, a global set from it, `tostring(timeframe.multiplier)`, `timeframe.isintraday ?
     * "60" : "240"` or `timeframe.period == "60" ? "60" : "240"`, y equals the literal "60" request's on every bar
     * in v1 to v5 (A, B), and the "D" / "240" / "1" request's in v6 (A, B); `security("BINANCE:ETHUSDT", "D", x)`
     * with `x = security(tickerid, "60", close)` is the BTCUSDT daily close in v3 to v5 (C), not ETHUSDT's, and
     * ETHUSDT's in v6.
     * The chart's run records each site's value; a site met with several on the chart, or not yet, keeps its own.
     */
    /** `timeframe.period` as the chart reads it (the transpiler's chartPeriodIfNested): `own` on the chart itself. */
    public chartPeriod(own: string): string {
        const root = this.main;
        if (!root) return own;
        const r = String(root.resolution);
        return /^1[DWM]$/i.test(r) ? r.slice(1) : r;
    }

    public asOnChart(path: string, kind: "sym" | "tf", value: string): string {
        if ((this.profile?.version ?? 6) >= 6) return value;
        const root = this.main ?? this, k = `${kind}|${path}`;
        if (!this.main && !this.contextRun) {
            const seen = root.chartRequestArgs.get(k);
            if (seen === undefined) root.chartRequestArgs.set(k, value);
            else if (seen !== null && seen !== value) root.chartRequestArgs.set(k, null);
            return value;
        }
        if (!this.contextRun) return value;
        const seen = root.chartRequestArgs.get(k);
        return typeof seen === "string" ? seen : value;
    }

    public contextRunSite(key: string, expression: () => any): { value: any } | null {
        const run = this.contextRun;
        if (!run) return null;
        if (run.rec) {
            // One run serves every call site of its group that reads script state: each is evaluated in place
            // where the run reaches it, as the site the run is for is.
            if ((expression as any).__inContext !== true) return null;
            const g = run.group!, rec = run.rec;
            if (key.endsWith(g.suffix)) {
                const v = Context.securityValue(expression());
                if (!rec.hits.has(key)) rec.hits.set(key, v);
                return { value: v };
            }
            const path = this.currentCallKey();
            if (g.paths.has(path)) {
                const v = Context.securityValue(expression());
                if (!rec.pathHits.has(path)) rec.pathHits.set(path, v);
                return { value: v };
            }
            return null;
        }
        if (key === run.key) {
            const v = Context.securityValue(expression());
            if (!run.hit) { run.hit = true; run.value = v; }
            return { value: v };
        }
        if (!run.pathHit && this.currentCallKey() === run.path) {
            // The same call with a context computed differently in this context
            // (`timeframe.period` reads the requested one here).
            const v = Context.securityValue(expression());
            run.pathHit = true; run.pathValue = v;
            return { value: v };
        }
        return null;
    }

    /**
     * Joins a call site (its `request.security` state `st`) to the group of sites whose requested context
     * runs the script over the same requested bars (same symbol, timeframe and first bar). Those contexts
     * would run the script identically, each keeping its whole history: with N sites N copies, which ran a
     * 17,000-bar script out of memory. A group runs it once per requested bar and records the value at every
     * site the run reaches, for each site's own loop to read.
     */
    public joinRunGroup(st: { sub: Context; group?: RunGroup }, symbol: string, resolution: string, firstBar: number, path: string, site: number | null = null, markSite: number | null = null): void {
        const sig = `${symbol}@${resolution}|${firstBar}`;
        if (site !== null && this.learnedSites) { let known = this.learnedSites.get(sig); if (!known) this.learnedSites.set(sig, known = new Set()); known.add(site); }
        if (st.group?.sig === sig) { st.group.paths.add(path); this.addMarks(st.group, markSite); return; }
        // The first bar of a request is not final until a bar is evaluated (`securityFirstBar`): a site that
        // moves to another group starts a context of its own, not the one it left, which others may be running.
        if (st.group) { st.group.members.delete(st); st.sub = this.securitySubContext(symbol, resolution); }
        let g: RunGroup | undefined;
        for (const other of this.runGroups.values()) {
            // A group that has dropped the records of its early bars cannot serve a site that starts from the first.
            // One that has run without the statements this site needs cannot either: its records lack their values.
            if (other.sig === sig && !other.pruned && (!other.ran || other.mask === null || (site !== null && this.sliceCovered(other.mask, site)))) { g = other; break; }
        }
        const joined = g !== undefined;
        if (!g) {
            g = { sig, suffix: `|${symbol}@${resolution}`, sub: st.sub, records: new Map(), members: new Map(), paths: new Set(), pruned: false, mask: null, ran: false,
                marks: markSite !== null ? this.marksOf(markSite) : null };
            this.runGroups.set(!this.runGroups.has(sig) ? sig : `${sig}#${this.runGroups.size}`, g);
            g.mask = site !== null ? this.groupMask(site, symbol, resolution) : null;
            if (g.mask !== null && runGroupUnion && !(specSeconds(resolution) < specSeconds(String(this.resolution)))) {
                for (const other of this.learnedSites?.get(sig) ?? []) {
                    if (!this.sliceTable?.lists[other]) continue;
                    const own = this.groupMask(other, symbol, resolution);
                    if (own === null) { g.mask = null; break; }
                    for (let i = 0; i < own.length; i++) if (own[i] === 1 || (own[i] === 2 && g.mask[i] === 0)) g.mask[i] = own[i];
                }
            }
        } else if (g.mask !== null) {
            // The group has not run yet, or its run covers the site: it runs what any of its sites needs.
            const own = site !== null ? this.groupMask(site, symbol, resolution) : null;
            if (own === null) g.mask = null;
            else if (!g.ran) { for (let i = 0; i < own.length; i++) if (own[i] === 1 || (own[i] === 2 && g.mask[i] === 0)) g.mask[i] = own[i]; (this.main ?? this).maskMains.delete(g.mask); }
        }
        if (joined) this.addMarks(g, markSite);
        st.sub = g.sub; st.group = g;
        g.members.set(st, -Infinity);
        g.paths.add(path);
    }

    /** A site joins group `g`'s run: what its expression can depend on joins the run's marks (none known: no marks). */
    private addMarks(g: RunGroup, markSite: number | null): void {
        if (g.marks === null) return;
        if (markSite === null) { g.marks = null; return; }
        for (const id of (this.main ?? this).sliceTable!.lists[markSite]) g.marks[id] = 1;
    }

    /**
     * Runs the script on `sub`'s current bar and returns the value of the call
     * `site` asks for. A run that does not reach the call (it sits under a
     * condition false in this context) answers the chart's thunk, read in `sub`. With a `group`, the run is
     * for all its sites: what it finds goes to `rec`.
     */
    private runInContext(sub: Context, site: { key: string; path: string }, thunk: () => any, group?: RunGroup, rec?: RunRecord): any {
        const root = this.main ?? this;
        const outer = sub.contextRun;
        const own = group ? null : this.sliceOf(thunk);
        const slice = group ? group.mask : own !== null ? this.groupMask(own, sub.symbol, String(sub.resolution)) : null;
        // A group's run is repeated for every requested bar over the same statements: it runs the body specialized
        // to them, unless they are most of the script (the guarded body is then as quick, and smaller).
        let main = root.__main!;
        if (group && slice !== null && root.__mainFor) {
            let m = root.maskMains.get(slice);
            if (!m) {
                let ones = 0;
                for (let i = 0; i < slice.length; i++) ones += slice[i] !== 0 ? 1 : 0;
                m = ones > slice.length * 0.6 ? main : root.__mainFor(slice);
                root.maskMains.set(slice, m);
            }
            main = m;
        }
        // Marks are what the run's sites' expressions depend on, whether or not the run is sliced (`extraStatement`).
        const markSite = group ? null : this.markOf(thunk);
        const marks = group ? group.marks : markSite !== null ? this.marksOf(markSite) : null;
        const run = sub.contextRun = { key: site.key, path: site.path, hit: false, value: undefined, pathHit: false, pathValue: undefined, group, rec, slice, marks };
        sub.extraStatement = false;
        // The same body takes the same rollback points: a call the chart's run knows to
        // repeat is the one that repeats here, and one found here starts the run over
        // knowing it, as on the chart (`repeatingSites`, Session.runHistory).
        sub.repeatingSites = root.repeatingSites;
        try {
            main();
        } catch (e) {
            if (sub.missedRepeat !== null && root.missedRepeat === null) root.missedRepeat = sub.missedRepeat;
            throw e;
        } finally {
            sub.contextRun = outer;
        }
        // A group's run is for every site of it: each reads its own record, and the chart's thunk is not evaluated here.
        if (rec) return undefined;
        if (run.hit) return run.value;
        if (run.pathHit) return run.pathValue;
        // The run did not reach the call: the thunk is evaluated here, reading this context's own script variables.
        root.ranWithoutHit = true;
        return thunk();
    }

    /** Whether a run over `mask` executes every statement of site `site`'s slice. */
    private sliceCovered(mask: Uint8Array, site: number): boolean {
        return (this.main ?? this).sliceTable!.lists[site].every((id) => mask[id] === 1);
    }

    /** A requested expression's value as `request.security` returns it; see `evalSecurityBar`. */
    public static securityValue(r: any): any {
        const unwrap = (x: any) =>
            (x !== null && x !== undefined && typeof x.valueOf === "function") ? x.valueOf() : x;
        const num = unwrap(r);
        // A TUPLE expression — `security(sym, "D", [close, open])`, v4,
        // May 2020 — comes back as an array, and a STRING expression
        // (`syminfo.currency`) as a string. `Number()` turned both into
        // NaN, so the tuple form silently produced `na` for every element.
        if (Array.isArray(num)) return num.map(unwrap);
        if (typeof num === "string") return num;
        // A user-defined type (or a collection) comes back as the object itself:
        // Number() made every UDT result na (TradingView capture, Market Matrix:
        // a `HtfSnap` returned from request.security("D", ...) is not na there).
        if (num !== null && typeof num === "object") return num;
        // An na object (a UDT `x[1]` on the first bar, `S s = na`) is null here, and Number(null) is 0:
        // the result read as a real value, so `na(r)` was false and `r.field` raised RE10041
        // (TradingView probes _probes/r3a-2026-12/e6: na there, v5 and v6).
        if (num === null || num === undefined) return NaN;
        return Number(num);
    }

    /** Stable key for the current call site (used for per-`security()` HTF state). */
    /**
     * TradingView's cap on distinct requests (40 here; RE10137 in v6, a compile error "Script requests too
     * many securities" in v1-v5, see the transpiler's enforceRequestLimit) is NOT enforced at run time. v1-v5
     * count at compile time, and only requests whose value is used. v6's message ties the limit to the
     * user's plan ("You can increase the limit by upgrading your plan"), and plan restrictions are not copied.
     * The call is kept as the place the mtf/request code reports each distinct request.
     */
    public countUniqueRequest(_key: string): void {}

    public currentCallKey(): string {
        return this.callStack.length > 0 ? this.callStack.path : "global";
    }

    /** Per-call-site HTF state, exempt from live-tick snapshot/rollback. */
    public getHtfState<T>(key: string, initFn: () => T): T {
        if (!this.htfStates.has(key)) this.htfStates.set(key, initFn());
        return this.htfStates.get(key);
    }

    /**
     * Evaluates a deferred `security()` expression for one HTF bar inside a
     * sub-context, by rebinding the VM's global series (open/high/.../close) and
     * `ctx` to the sub-context for the duration of the thunk. Restores on exit.
     */
    public evalSecurityBar(
        sub: Context, bar: SecurityCandle, thunk: () => any, provisional = false,
        site?: { key: string; path: string },
        group?: RunGroup, member?: object,
    ): any {
        const sb = this.__sandbox;
        if (!sb) return NaN;
        const P = "opsv2_";
        const saved = {
            ctx: sb.ctx,
            open: sb[P + "open"], high: sb[P + "high"], low: sb[P + "low"],
            close: sb[P + "close"], volume: sb[P + "volume"], time: sb[P + "time"],
        };
        // The bar counter is the requested context's own (TradingView probe t12: 0 at its first kept bar), under
        // the name the version spells it with; the other is banned and throws on read.
        const counters = ["bar_index", "n"].filter((n) => !this.profile.banned.has(n)).map((n) => P + n);
        const savedCounters = counters.map((k) => sb[k]);
        sb.ctx = sub;
        for (const k of counters) sb[k] = sub.vars.get(P + "bar_index");
        sb[P + "open"] = sub.vars.get(P + "open");
        sb[P + "high"] = sub.vars.get(P + "high");
        sb[P + "low"] = sub.vars.get(P + "low");
        sb[P + "close"] = sub.vars.get(P + "close");
        sb[P + "volume"] = sub.vars.get(P + "volume");
        sb[P + "time"] = sub.vars.get(P + "time");
        // The chart's series objects themselves follow too, for a reference taken before the swap.
        const redirected: Array<[Series<any>, Series<any> | null]> = [];
        for (const k of ["open", "high", "low", "close", "volume", "time"] as const) {
            const m = (saved as any)[k], t = sb[P + k];
            if (m instanceof Series && t instanceof Series && m !== t) { redirected.push([m, m.redirect]); m.redirect = t; }
        }
        try {
            // A provisional bar is a forming bar of the sub-context: rolled back to
            // the state before it on every evaluation (`applyTick`), and committed
            // (`commitBar`) when it is evaluated for good.
            const forming = provisional || sub.committedSnapshot !== null;
            if (group && member && site && (thunk as any).__inContext === true && (this.main ?? this).__main && !this.contextRun) {
                // A bar another site of the group has run for good is not run again. A forming bar is run on
                // every evaluation, from its rollback point, and read back by the one that is run.
                let rec = provisional ? undefined : group.records.get(bar.time);
                if (!rec) {
                    group.ran = true;
                    rec = { hits: new Map(), pathHits: new Map() };
                    if (forming) sub.applyTick(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume);
                    else sub.setBar(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume);
                    this.runInContext(sub, { key: "", path: "" }, thunk, group, rec);
                    if (provisional) { /* stays forming */ }
                    else {
                        if (forming) sub.commitBar(); else sub.finalizeBar();
                        group.records.set(bar.time, rec);
                    }
                }
                const hit = rec.hits.has(site.key) || rec.pathHits.has(site.path);
                if (!hit) (this.main ?? this).ranWithoutHit = true;
                const v = rec.hits.has(site.key) ? rec.hits.get(site.key)
                    : rec.pathHits.has(site.path) ? rec.pathHits.get(site.path) : thunk();
                if (!provisional) group.members.set(member, bar.time);
                if (group.records.size > 64) {
                    // Records every member has read are dropped; a member yet to read one holds it.
                    let upTo = Infinity;
                    for (const at of group.members.values()) if (at < upTo) upTo = at;
                    for (const at of group.records.keys()) { if (at > upTo) break; group.records.delete(at); group.pruned = true; }
                }
                return Context.securityValue(v);
            }
            if (forming) sub.applyTick(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume);
            else sub.setBar(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume);
            // A request made while the script already runs in a requested context
            // (`this.contextRun` set) evaluates its expression in place in its own
            // sub-context: a run inside a run is not modelled (no TradingView evidence),
            // and two state-reading requests would otherwise start each other's runs without end.
            const r = site && (thunk as any).__inContext === true && (this.main ?? this).__main && !this.contextRun
                ? this.runInContext(sub, site, thunk) : thunk();
            const out = Context.securityValue(r);
            if (provisional) { /* stays forming */ }
            else if (forming) sub.commitBar();
            else sub.finalizeBar();
            return out;
        } finally {
            for (const [m, was] of redirected) m.redirect = was;
            sb.ctx = saved.ctx;
            sb[P + "open"] = saved.open; sb[P + "high"] = saved.high; sb[P + "low"] = saved.low;
            sb[P + "close"] = saved.close; sb[P + "volume"] = saved.volume; sb[P + "time"] = saved.time;
            counters.forEach((k, i) => { sb[k] = savedCounters[i]; });
        }
    }
}


/** What a requested-context run for another symbol (`sym`), timeframe (`tf`) or either (`both`) executes besides the sites' slices. */
interface SliceCond { sym: number[] | null; tf: number[] | null; both: number[] | null }

/**
 * Whether a requested-context run executes only the statements its request depends on (the default).
 * Off, every such run is the whole script: the reference the sliced run must equal.
 */
// Each shortcut has its own switch (an environment variable set to 0, or the setter) so a difference can be bisected.
const learnedByScript = new Map<string, Map<string, Set<number>>>();
// The variables are read once, when the module is imported (the setters below change a switch later). A browser and a
// Web Worker have no `process`: every switch is then on.
const env = typeof process !== "undefined" ? process.env : undefined;
let securitySlicing = env?.PINE_SLICING !== "0";
let nestedSharing = env?.PINE_NESTED_SHARE !== "0";
let runGroupUnion = env?.PINE_RUN_UNION !== "0";
/** Whether the sites of a requested context share one run over the union of their slices (off: per call-site text key). */
export function setRunGroupUnion(enabled: boolean): void { runGroupUnion = enabled; }
/** Whether a request made inside a requested context, asked the same way from several, is evaluated once. */
export function setNestedSharing(enabled: boolean): void { nestedSharing = enabled; }
export function nestedSharingOn(): boolean { return nestedSharing && securitySlicing; }

/** A nested request's requested context and the value it gave at each requested bar (by the bar's time). */
export interface SharedNested { sub: Context; values: Map<number, any>; newest: number; /** A bar was answered by the evaluating context's own thunk, not by the shared run: readers leave. */ poisoned?: boolean; }
// Once a shared record holds more than `cap` bar times, all but the newest `keep` are dropped (as a requested context's series are).
let nestedCapacity = { cap: 20002, keep: 10001 };
export function setNestedCap(cap: number, keep: number = Math.floor(cap / 2)): void { nestedCapacity = { cap, keep }; }
export function nestedCap(): { cap: number; keep: number } { return nestedCapacity; }
export function setSecuritySlicing(enabled: boolean): void { securitySlicing = enabled; }

/** What one run of the script in a requested context found at each call site it reached. */
export interface RunRecord { hits: Map<string, any>; pathHits: Map<string, any> }

/** Call sites whose requested context runs the script once for all of them (`Context.joinRunGroup`). */
export interface RunGroup {
    sig: string;
    /** `|symbol@timeframe`: the end of the key of every call site of the group. */
    suffix: string;
    sub: Context;
    /** By requested bar time; ascending. */
    records: Map<number, RunRecord>;
    /** Each site (its state) and the time of the last bar it read. */
    members: Map<object, number>;
    paths: Set<string>;
    /** Records of early bars have been dropped. */
    pruned: boolean;
    /** The statements its run executes (the union of its members' slices); null: all of them. */
    mask: Uint8Array | null;
    /** The script has run in its context. */
    ran: boolean;
    /** What the expressions of the sites that joined can depend on (`Context.marksOf`); null: unknown. */
    marks: Uint8Array | null;
}


/** The type a runtime value shows: `Point`, `label`, `array<float>`, `int`. */
function valueType(x: any, depth = 0): string | null {
    const v = x instanceof Series ? x.valueOf() : x;
    if (v === null || v === undefined || (typeof v === "number" && Number.isNaN(v))) return null;
    if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
    if (typeof v === "boolean") return "bool";
    if (typeof v === "string") {
        // A drawing is held by its id, `<kind>_<n>` (Context.newDrawing).
        const drawing = /^(line|label|box|table|linefill|polyline)_\d+$/.exec(v);
        if (drawing) return drawing[1];
        return /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v) ? "color" : "string";
    }
    if (typeof v !== "object") return null;
    if (typeof v.__type === "string") return v.__type;
    if (typeof v.__builtin === "string") return v.__builtin;
    if (v instanceof Map) return "map";
    if (Array.isArray(v)) {
        if ((v as any)[MATRIX_TAG]) return "matrix";
        if (depth > 0) return "array";
        const first = v.find(e => valueType(e, 1) !== null);
        return `array<${first === undefined ? "?" : valueType(first, 1)}>`;
    }
    return null;
}

/**
 * How well a value fits a declared parameter type: 3 exact, 1 compatible
 * (int as float, a colour as a string, an empty array as any array), 0 for
 * na, which fits anything, and a large negative for a mismatch.
 *
 * A whole number fits `float` better than `int`: it may be a float that
 * happens to be whole (`close` of 11.0), and the float body accepts an int,
 * as Pine widens every int, while the int body is wrong for a float. The
 * emitter resolves every int/float choice whose type it can see, so this
 * only decides the ones it cannot.
 */
function typeFit(declared: string, value: any): number {
    // The qualifier is a whole word: `seriesData` is a type, not `Data`.
    const want = declared.replace(/^\s*(series|simple|const)\s+/, "").replace(/\s+/g, "").replace(/\b[A-Za-z_]\w*\./g, "");
    const got = valueType(value);
    if (got === null) return 0;
    if (got === "int") return want === "float" ? 2 : want === "int" ? 1 : -100;
    if (want === got) return 3;
    // An enum member is the string "<Enum>.<member>" (Context.declareEnum).
    if (got === "string") {
        const member = /(?:^|\.)([A-Za-z_]\w*)\.[A-Za-z_]\w*$/.exec(String(value instanceof Series ? value.valueOf() : value));
        if (member && member[1] === want) return 3;
    }
    if (want === "string" && got === "color") return 1;
    if (want === "color" && got === "string") return 0;
    const arr = /^array<(.+)>$/.exec(want) ?? (/^(\w+)\[\]$/.exec(want));
    if (arr && got.startsWith("array<")) {
        const inner = got.slice(6, -1);
        if (inner === "?") return 1;
        // Whole-number elements, as for a whole number above.
        if (inner === "int") return arr[1] === "float" ? 2 : arr[1] === "int" ? 1 : -100;
        if (inner === arr[1]) return 3;
        return -100;
    }
    if (/^(map|matrix)</.test(want) && got === want.slice(0, want.indexOf("<"))) return 2;
    return -100;
}
