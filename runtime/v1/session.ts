/**
 * runtime/v1/session.ts
 *
 * Embeddable engine API (B1 + B3 + B4 + B5) — the host-agnostic core a Web Worker
 * or backend wraps to drive the engine per ui-engine-control-protocol.md.
 *
 *   compile(source)                      → Compiled  { meta, inputs, errors }
 *   setInputs(values)
 *   provideData(symbol, resolution, …)   ← fulfils a security() data-request
 *   runHistory(candles)                  → SimResult { series, fills, trades, … }
 *   tick(candle) / commit()              → RenderDelta (live edge, P3)
 *
 * The render model is derived from `ctx` (plots/fills/scriptMeta/trades), so the
 * typed PlotData union maps straight onto chart structures.
 */
import { compileScript, noVersionHint } from "../../transpiler/common";
import type { PineVersion } from "../../transpiler/common/version";
import { LanguageProfile, DEFAULT_PROFILE } from "../../transpiler/common/profiles";
import { compile, Context } from "./index";
import { paletteColor } from "./palette";
import { specSeconds } from "./timeframes";
import { requestKey } from "./stdlib/request";
import { tvSymbolSearch } from "./symbolSearch";
import type { Context as Ctx, PineLocation, PlotData, ScriptMeta, SecurityCandle, Drawing, LogEntry, AlertEntry, AlertConditionDecl, Position, InputDef, Trade, EquityPoint } from "./context";

// ─── Wire contract (mirrors ui-engine-control-protocol §5) ─────────────────────

export const PROTOCOL_VERSION = 1;
export const ENGINE_VERSION = "v2" as const;

export interface EngineError {
    phase: "parse" | "transpile" | "runtime";
    /**
     * The Pine source line and column, 1-based line and 0-based column as the
     * compile errors report them. For a runtime error, where the call that
     * raised it is; absent when the error was raised outside any call.
     */
    line?: number;
    col?: number;
    /**
     * Set when a runtime error was raised inside an imported library: its
     * alias, and the library's own line and column. `line` and `col` then
     * name the call in the user's script that led there.
     */
    library?: { alias: string; line: number; col: number };
    message: string;
    /** For a runtime error from `runHistory`: the bar (0-based index) it was raised on. */
    bar?: number;
    /** The parser's own text, when `message` was rewritten to say what is wrong. */
    detail?: string;
    /**
     * `script` when the error is the script's own `runtime.error(...)`: the
     * script working as written and refusing to go on, not a fault in it or
     * in the engine. A host can show it as the script's message.
     */
    kind?: "script";
    severity: "error" | "warning";
}

export interface InputView {
    id: string; title: string; type: string;
    default: any; current: any; overridden: boolean;
    /**
     * The rest of what `input()` was told, so a host can build the control the
     * script asked for rather than guessing one from the type.
     *
     * `input.int(14, "Length", minval = 2, maxval = 50)` is a bounded spinner;
     * `input.string(s, options = [...])` is a dropdown and nothing else will
     * do. The engine has always recorded these — it clamps `minval` and falls
     * back outside `options` — and simply did not pass them on, so every host
     * rendered a bare text box and learnt the bounds by having its value
     * silently changed underneath it.
     */
    minval?: number; maxval?: number; step?: number;
    options?: any[];
    tooltip?: string;
    /** `group` and `inline` lay the dialog out; they carry no value. */
    group?: string; inline?: string;
    confirm?: boolean;
}

/** A `strategy()` / `indicator()` argument a host may override. */
export interface PropertyView {
    key: string;
    title: string;
    type: "float" | "integer" | "string";
    current: number | string;
    declared: number | string;
    /** The only values a string property accepts, for a dropdown. */
    options?: string[];
    /** A unit to show beside the control — "%", "ticks", "contracts". */
    unit?: string;
    minval?: number;
    /** Which block of TradingView's properties tab the row belongs to. */
    group?: string;
}

export interface Compiled {
    protocolVersion: number;
    engineVersion: typeof ENGINE_VERSION;
    meta: ScriptMeta | null;
    inputs: InputView[];
    /** Declaration arguments a host may override; empty for a study. */
    properties: PropertyView[];
    errors: EngineError[];
}

type SeriesType = "line" | "candle" | "marker" | "arrow" | "bgcolor" | "barcolor";

/**
 * One drawable point. `color` is present only where the script set a DIFFERENT
 * colour on that bar than the series default — `plot(close, color = close >
 * open ? green : red)` is ordinary Pine, and a per-series colour cannot express
 * it. A host that ignores the field still draws the right shape in the series
 * colour; one that reads it draws what TradingView draws.
 */
export type RenderPoint =
    | { value: number; color?: string }
    | { open: number; high: number; low: number; close: number; color?: string }
    | { color: string }
    | null;

export interface RenderSeries {
    id: string; title: string;
    type: SeriesType;
    pane: "main" | "sub";
    timeframe?: string;
    color?: string; style?: string | number; linewidth?: number;
    /**
     * Where a marker sits: `abovebar`, `belowbar`, `top`, `bottom` or
     * `absolute` — `plotshape`'s own `location` argument. Absent for every
     * other series type. Without it a host cannot place a shape, because the
     * `value` of `plotshape(close > open)` is 1, not a price.
     */
    location?: string;
    /** `plotshape`/`plotchar` text, and its size, when the script set them. */
    text?: string; size?: string;
    /**
     * Colour of a marker's text. `plotshape`/`plotchar` `textcolor`, or
     * TradingView's default `color.blue` in the script's own palette when the
     * script gave none (TradingView drew plotshape text with no textcolor in
     * #2962FF on v5; OpenChartingView e2e/tradingview-drawings/page3.png).
     * Present on marker series only.
     */
    textcolor?: string;
    /**
     * The `offset` the script gave `plot`/`plotshape`/`plotchar`, in bars
     * (negative = left). Present only when it is non-zero.
     *
     * INFORMATIONAL: `data` is already shifted. The value computed on bar `n`
     * sits at index `n + offset`, so a negative offset leaves the last
     * |offset| entries null and a positive one extends `data` past the last
     * bar. A host draws `data[i]` at bar `i` and must not shift it again.
     */
    offset?: number;
    data: RenderPoint[];
}

export interface SimResult {
    protocolVersion: number;
    engineVersion: typeof ENGINE_VERSION;
    meta: ScriptMeta | null;
    barsProcessed: number;
    series: RenderSeries[];
    fills: Array<{
        plotId1: string; plotId2: string; color: string; title: string;
        /**
         * The fill's colour BAR BY BAR, present only when the script gave it
         * more than one.
         *
         * `fill(a, b, color = spanA > spanB ? green : red)` is how every
         * Ichimoku cloud is written, and a fill carrying one colour cannot
         * express it — the model reported whichever colour happened to come
         * first and the cloud drew in that one colour for the whole chart.
         * `null` at a bar means the fill is not drawn there.
         */
        colors?: Array<string | null>;
        /**
         * `fill(show_last = N)`: the fill covers only the last N bars. Already
         * applied to `colors`, where every earlier bar is `null`; present for
         * a host that wants the number.
         */
        showLast?: number;
        /**
         * The gradient overload, `fill(a, b, top_value, bottom_value, top_color,
         * bottom_color)`: a vertical gradient between the two plots, `top_color`
         * at the price `top_value` and `bottom_color` at `bottom_value`, each
         * bar's own. The arrays are per bar, `null` where the fill is not
         * drawn. `color` means nothing on a gradient fill.
         */
        gradient?: true;
        topValues?: Array<number | null>;
        bottomValues?: Array<number | null>;
        topColors?: Array<string | null>;
        bottomColors?: Array<string | null>;
    }>;
    trades: any[];
    /**
     * The position still OPEN at the last bar, which `trades` by definition
     * does not contain — it holds closed trades only. A strategy that is in
     * the market when the data ends has an entry a host should still draw.
     * `size` is 0 while flat.
     */
    position: Position;
    summary: { netProfit: number; closedTrades: number; winRate: number } | null;
    /**
     * The full performance report, split all / long / short — the rows of
     * TradingView's performance summary tab. Null for a study.
     */
    performance: Performance | null;
    /**
     * Account value at every bar's close, which is what the overview tab
     * plots. Empty for a study.
     */
    equity: EquityPoint[];
    /**
     * Every `line`, `box`, `label`, `table`, `polyline` and `linefill` the
     * script created, in creation order, with the bar each was created on.
     *
     * A host draws these itself — they are objects with coordinates, not a
     * series with one value per bar, so they cannot be expressed as a
     * `RenderSeries`. `props` carries the drawing's own fields verbatim
     * (`x1`/`y1`/`x2`/`y2` for a line, `text`/`style`/`color` for a label).
     */
    drawings: Drawing[];
    /**
     * Everything the script wrote with `log.info` / `log.warning` /
     * `log.error`, each tagged with the bar and timestamp it was emitted on so
     * a host can align it to the chart.
     */
    logs: LogEntry[];
    /**
     * The `alert()` calls fired on realtime bars and the `alertcondition()`
     * calls whose condition was true (any bar; a host filters to the realtime
     * bar), in chart bar indices like `logs`. See `Session.currentAlerts` for the live read.
     */
    alerts: AlertEntry[];
    /** Every `alertcondition()` the script declares, fired or not, in source order, one per title. */
    alertConditions: AlertConditionDecl[];
    errors: EngineError[];
    /**
     * Arguments the script passed that this engine does not implement, and so
     * ignored, as `"function(parameter)"` -- `"fill(display)"`. Empty when the
     * run honoured everything it was given. A host can say so beside a result
     * that differs from TradingView's.
     */
    droppedArguments: string[];
    /**
     * `request.security` contexts this run built from the chart's own bars (`symbol@timeframe`), for want of
     * supplied candles. They start at the chart's first bar, so a script reading their history near it sees
     * `na` where supplied data would have values. Empty when every request had its data.
     */
    derivedRequests?: string[];
    /**
     * Things the host got wrong or left unsaid that change what the script
     * computed, in words a person can act on. Empty when there are none.
     * Today: the chart's timeframe and symbol were never set (`Session.setChart`),
     * and a `request.security` / `security_lower_tf` for data the host never
     * supplied (`Session.provideData`), one note per symbol and timeframe.
     */
    warnings: string[];
}

export interface RenderDelta {
    barIndex: number;
    time: number;
    provisional: true;
    series: Array<{ id: string; value?: number; ohlc?: [number, number, number, number]; color?: string }>;
    /**
     * Alerts the latest execution of the forming bar fired (this tick only; a
     * tick re-runs the bar, so earlier ticks' alerts are not repeated), in chart
     * bar indices. `alert()` fires here only on a realtime tick.
     */
    alerts: AlertEntry[];
}

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }

/** Options for `Session.runHistory`. */
export interface RunOptions {
    /**
     * Called as the run advances: `done` bars of `total` have been processed.
     * Roughly every 1% of the bars, and once more at the end. A callback that
     * throws is ignored: a host's progress display cannot fail the run. With
     * no callback the run does nothing extra.
     */
    onProgress?: (done: number, total: number) => void;
    /**
     * A realtime bar follows the candles given, as on a chart that has just loaded:
     * they all run as confirmed history and the last one is NOT `barstate.islast`.
     * The live bar is then run with `Session.tick(candle)`, where it is `islast`,
     * `isrealtime` and `isnew` on its first tick, and closed with `commit()`.
     *
     * `last_bar_index` is the live bar's index (the history length) from the first
     * bar on, and `last_bar_time` its open time. Pass that time as `{ time }` when
     * the live candle is known; otherwise it is the last candle's time plus the
     * spacing of the last two. Without this option the last candle is the last bar.
     */
    realtimeFollows?: boolean | { time?: number };
}

// ─── Error normalization (B4) ──────────────────────────────────────────────────

function toEngineErrors(e: any): EngineError[] {
    if (e && Array.isArray(e.errors)) {
        return e.errors.map((x: any) => ({
            phase: "parse" as const, line: x.line, col: x.column, message: x.message,
            ...(x.original !== undefined ? { detail: x.original } : {}), severity: "error" as const,
        }));
    }
    const msg = String(e?.message ?? e);
    const pine = e?.pine as PineLocation | undefined;
    // A runtime error knows the call it came from (Context.locateError); a
    // message may also carry one, as the transpiler's do.
    const at = pine?.library ? pine.caller : pine;
    const loc = at ? null : msg.match(/@L(\d+):C(\d+)/);
    return [{
        phase: "transpile",
        line: at ? at.line : loc ? Number(loc[1]) : undefined,
        col: at ? at.col : loc ? Number(loc[2]) : undefined,
        ...(pine?.library ? { library: { alias: pine.library, line: pine.line, col: pine.col } } : {}),
        message: msg,
        ...(typeof e?.detail === "string" ? { detail: e.detail } : {}),
        ...(e?.fromScript === true ? { kind: "script" as const } : {}),
        severity: "error",
    }];
}

// ─── Render-model serializer (B1 + B5) ──────────────────────────────────────────

const MARKER_TYPES = new Set(["shape", "char"]);

const shiftOf = (d: PlotData | undefined): number => {
    const n = Math.trunc(Number((d as any)?.offset));
    return Number.isFinite(n) ? n : 0;
};

function plotToSeries(id: string, entries: (PlotData | null)[], meta: ScriptMeta | null, defaultTextColor: string): RenderSeries {
    const sample = entries.find((d): d is PlotData => d !== null);
    const rawType = sample?.type ?? "line";
    const type: SeriesType =
        rawType === "shape" || rawType === "char" ? "marker" : (rawType as SeriesType);

    // Pane: bgcolor/barcolor/candle render on the price (main) pane; line/marker
    // follow the script's overlay flag (default sub-pane for non-overlay studies).
    const onMain = type === "candle" || type === "bgcolor" || type === "barcolor" || meta?.overlay === true;

    // `na` is `null` here, uniformly — including a value that arrives as NaN,
    // which is what an indicator returns while it is still warming up.
    //
    // NaN used to come through as `{ value: NaN }`, so a host checking
    // `point === null` to find the gaps saw none and drew the warm-up of every
    // `ta.sma(close, 20)` as a run of zeros climbing off the axis. One
    // representation for "nothing to draw" is the whole point of the model.
    const finite = (x: any): x is number => typeof x === "number" && !Number.isNaN(x);

    const seriesColor = (sample as any)?.color;
    // Carry a point's colour only where it DIFFERS from the series default, so
    // the common case stays one string on the series and the override is the
    // exception, exactly as the script wrote it.
    const pointColor = (d: PlotData): string | undefined => {
        const c = (d as any).color;
        return typeof c === "string" && c !== "" && c !== seriesColor ? c : undefined;
    };

    /**
     * Did the script ask for NO colour on this bar?
     *
     * `plot(x, color = cond ? color.red : na)` is the ordinary Pine way to
     * hide a plot on some bars, and TradingView draws nothing there. The
     * colour was read as "no override given", which means "use the series
     * default" — so exactly the bars the script wanted hidden came out in the
     * series colour, which on that example is red: the opposite of the ask.
     *
     * Only when the SERIES carries a colour. A series with no colour of its
     * own leaves every point's colour absent, and that is a plot drawn in the
     * host's default, not nine hundred hidden bars.
     */
    const hiddenPoint = (d: PlotData): boolean => {
        if (typeof seriesColor !== "string" || seriesColor === "") return false;
        const c = (d as any).color;
        if (c === null) return true;
        return typeof c === "number" && Number.isNaN(c);
    };

    const data = entries.map((d): RenderPoint => {
        if (d === null) return null;
        if (d.type === "candle") {
            if (!(finite(d.open) && finite(d.high) && finite(d.low) && finite(d.close))) return null;
            if (hiddenPoint(d)) {
                // An na body keeps its OHLC: TradingView exports the values with an na colour, whether a wick or
                // border colour still draws the outline (n128: plotcandle(..., maincol = na, wickcolor = bordercolor
                // = secondcol)) or nothing is drawn at all: plotcandle with color, wickcolor and bordercolor all na,
                // plotcandle with only color na, and plotbar with color na, in v4, v5 and v6 (probe
                // _probes/r4e7-2026-12/pc1, 246 of 246 such bars). The body is transparent.
                return { open: d.open, high: d.high, low: d.low, close: d.close, color: "#00000000" };
            }
            const c = pointColor(d);
            return c === undefined
                ? { open: d.open, high: d.high, low: d.low, close: d.close }
                : { open: d.open, high: d.high, low: d.low, close: d.close, color: c };
        }
        if (d.type === "bgcolor" || d.type === "barcolor") {
            const c = (d as any).color;
            // `bgcolor(na)` means "leave this bar alone", not "paint it blank".
            return typeof c === "string" && c !== "" ? { color: c } : null;
        }
        const v = (d as any).value;
        if (!finite(v)) return null;
        // An explicit `na` colour hides the bar. A gap is how the model says
        // "nothing here", and it is what TradingView draws.
        if (hiddenPoint(d)) return null;
        const c = pointColor(d);
        return c === undefined ? { value: v } : { value: v, color: c };
    });

    return {
        id, title: sample?.title ?? id, type,
        pane: onMain ? "main" : "sub",
        color: seriesColor,
        style: (sample as any)?.style,
        linewidth: (sample as any)?.linewidth,
        ...(sample && (sample as any).location !== undefined ? { location: (sample as any).location } : {}),
        ...(sample && (sample as any).text !== undefined ? { text: String((sample as any).text) } : {}),
        ...(sample && (sample as any).size !== undefined ? { size: String((sample as any).size) } : {}),
        ...(type === "marker"
            ? { textcolor: typeof (sample as any)?.textcolor === "string" && (sample as any).textcolor !== ""
                  ? (sample as any).textcolor : defaultTextColor }
            : {}),
        ...(shiftOf(sample) !== 0 ? { offset: shiftOf(sample) } : {}),
        data,
    };
}

function buildSummary(ctx: Ctx): SimResult["summary"] {
    const trades = ctx.trades;
    if (trades.length === 0) return null;
    const net = trades.reduce((a, t) => a + t.pnl, 0);
    const wins = trades.filter((t) => t.pnl > 0).length;
    return { netProfit: net, closedTrades: trades.length, winRate: (wins / trades.length) * 100 };
}

// ─── Strategy performance report ───────────────────────────────────────────────

/**
 * One column of TradingView's performance summary, which reports every figure
 * three times: over all trades, over the long ones and over the short ones.
 *
 * Where TradingView publishes a definition this follows it:
 *
 *   Profit factor   gross profit / gross loss
 *   Max drawdown    the largest peak-to-trough decline
 *   % profitable    winning trades / total closed trades
 *   Sharpe          (MR - RFR) / SD, MR the mean return over a monthly
 *                   trading period and RFR the `risk_free_rate` argument,
 *                   2% a year by default
 *
 * Sortino is the same ratio against downside deviation alone, which is the
 * only part of it TradingView states. A column's run-up and drawdown are
 * measured on the cumulative P&L of that column's trades, so the long column
 * answers "how deep did the long side go" rather than restating the whole
 * account's worst moment three times.
 */
export interface PerformanceStats {
    netProfit: number; netProfitPercent: number;
    grossProfit: number; grossLoss: number;
    maxRunup: number; maxDrawdown: number;
    maxRunupPercent: number; maxDrawdownPercent: number;
    profitFactor: number;
    commissionPaid: number;
    closedTrades: number;
    winningTrades: number; losingTrades: number; evenTrades: number;
    percentProfitable: number;
    avgTrade: number; avgWinningTrade: number; avgLosingTrade: number;
    ratioAvgWinAvgLoss: number;
    largestWinningTrade: number; largestLosingTrade: number;
    avgBarsInTrades: number; avgBarsInWinningTrades: number; avgBarsInLosingTrades: number;
}

export interface Performance {
    all: PerformanceStats;
    long: PerformanceStats;
    short: PerformanceStats;
    /** Figures that belong to the account rather than to a side of it. */
    initialCapital: number;
    openPL: number;
    openTrades: number;
    maxContractsHeld: number;
    buyHoldReturn: number;
    buyHoldReturnPercent: number;
    sharpeRatio: number;
    sortinoRatio: number;
}

/** A ratio whose denominator can legitimately be zero reads as NaN, not Infinity. */
function ratio(num: number, den: number): number {
    return den === 0 ? NaN : num / den;
}

function statsFor(trades: Trade[], capital: number): PerformanceStats {
    const wins = trades.filter((t) => t.pnl > 0);
    const losses = trades.filter((t) => t.pnl < 0);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const mean = (xs: number[]) => (xs.length === 0 ? NaN : sum(xs) / xs.length);

    const grossProfit = sum(wins.map((t) => t.pnl));
    // Negated per element, not as a whole: `-sum([])` is -0, and -0 reads as
    // zero everywhere except in a division, where it flips the sign of the
    // profit factor.
    const grossLoss = sum(losses.map((t) => -t.pnl));
    const netProfit = grossProfit - grossLoss;

    // Run-up and drawdown of this column, walked over its own cumulative P&L.
    let cum = 0, peak = 0, trough = 0, maxRunup = 0, maxDrawdown = 0;
    for (const t of trades) {
        cum += t.pnl;
        if (cum > peak) { peak = cum; trough = cum; }
        if (cum < trough) trough = cum;
        maxRunup = Math.max(maxRunup, peak);
        maxDrawdown = Math.max(maxDrawdown, peak - trough);
    }

    const bars = (xs: Trade[]) => xs
        .filter((t) => typeof t.entryBarIndex === "number" && typeof t.exitBarIndex === "number")
        .map((t) => (t.exitBarIndex as number) - (t.entryBarIndex as number));

    const avgWin = mean(wins.map((t) => t.pnl));
    const avgLoss = mean(losses.map((t) => -t.pnl));

    return {
        netProfit,
        netProfitPercent: capital === 0 ? NaN : (netProfit / capital) * 100,
        grossProfit, grossLoss,
        maxRunup, maxDrawdown,
        maxRunupPercent: capital === 0 ? NaN : (maxRunup / capital) * 100,
        maxDrawdownPercent: capital === 0 ? NaN : (maxDrawdown / capital) * 100,
        profitFactor: ratio(grossProfit, grossLoss),
        commissionPaid: sum(trades.map((t) => t.commission ?? 0)),
        closedTrades: trades.length,
        winningTrades: wins.length,
        losingTrades: losses.length,
        evenTrades: trades.length - wins.length - losses.length,
        percentProfitable: trades.length === 0 ? NaN : (wins.length / trades.length) * 100,
        avgTrade: mean(trades.map((t) => t.pnl)),
        avgWinningTrade: avgWin,
        avgLosingTrade: avgLoss,
        ratioAvgWinAvgLoss: ratio(avgWin, avgLoss),
        largestWinningTrade: wins.length === 0 ? NaN : Math.max(...wins.map((t) => t.pnl)),
        largestLosingTrade: losses.length === 0 ? NaN : Math.min(...losses.map((t) => t.pnl)),
        avgBarsInTrades: mean(bars(trades)),
        avgBarsInWinningTrades: mean(bars(wins)),
        avgBarsInLosingTrades: mean(bars(losses)),
    };
}

/**
 * Sharpe and Sortino over the equity curve.
 *
 * TradingView states the ratio as `(MR - RFR) / SD` with MR "the average
 * return for a monthly trading period", so the curve is reduced to one
 * return per calendar month before anything is averaged. `risk_free_rate` is
 * an ANNUAL percentage — 2 by default — so a month's share of it is
 * `rate / 100 / 12`.
 *
 * Sortino replaces SD with the DOWNSIDE deviation — the same sum of squares,
 * but counting only the shortfall below zero, and still divided by every
 * month rather than by the losing ones. Fewer than two months of data leaves
 * both undefined rather than zero: a single return has no deviation to
 * divide by, and reporting 0 there would read as "no risk".
 *
 * Exported for its own tests. Reaching it through a strategy means finding a
 * fixture whose months are a mix of winners and losers, and the two divisors
 * agree exactly when they are not — so a test driven that way can pass with
 * either formula in place.
 */
export function riskRatios(curve: EquityPoint[], annualRatePercent: number): { sharpeRatio: number; sortinoRatio: number } {
    const monthly: number[] = [];
    let monthKey = "";
    let monthStart = NaN;

    for (const p of curve) {
        const d = new Date(p.time);
        const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
        if (key !== monthKey) {
            if (monthKey !== "" && monthStart > 0) monthly.push(p.equity / monthStart - 1);
            monthKey = key;
            monthStart = p.equity;
        }
    }
    const last = curve[curve.length - 1];
    if (monthKey !== "" && monthStart > 0 && last) monthly.push(last.equity / monthStart - 1);

    if (monthly.length < 2) return { sharpeRatio: NaN, sortinoRatio: NaN };

    const rf = (Number.isFinite(annualRatePercent) ? annualRatePercent : 2) / 100 / 12;
    const excess = monthly.map((r) => r - rf);
    const mean = excess.reduce((a, b) => a + b, 0) / excess.length;

    const deviation = (xs: number[]) =>
        Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / xs.length);

    const sd = deviation(excess.map((x) => x - mean));

    // Downside deviation is sqrt(sum(min(0, r)^2) / N) with N = EVERY period,
    // not just the losing ones. Filtering first and dividing by the number of
    // negative months answers "how bad were the bad months" rather than "how
    // much downside is there across the record", and the more consistently
    // profitable a strategy is the more it inflates the divisor's shortfall:
    // twelve months with one at -2% gave 2.0% where the figure is 0.58%, so
    // Sortino read about 3.5x too low. The months that did not lose belong in
    // the average, contributing zero.
    const downside = Math.sqrt(
        excess.reduce((a, x) => a + Math.min(0, x) ** 2, 0) / excess.length,
    );

    return {
        sharpeRatio: sd === 0 ? NaN : mean / sd,
        sortinoRatio: downside === 0 ? NaN : mean / downside,
    };
}

export function buildPerformance(ctx: Ctx): Performance | null {
    if (ctx.scriptMeta?.kind !== "strategy") return null;
    const trades = ctx.trades;
    const capital = ctx.initialCapital;

    const buyHold = Number.isFinite(ctx.firstClose) && ctx.firstClose !== 0
        ? (ctx.lastClose / ctx.firstClose - 1) * capital
        : NaN;

    const openPL = ctx.openProfitAt(ctx.lastClose);

    // The account's max drawdown is TradingView's (realized peak to intrabar
    // trough, percent of that peak), not the closed-trade walk statsFor does
    // for the long and short columns. See Context.maxEquityDrawdown.
    const all = statsFor(trades, capital);
    const dd = ctx.maxEquityDrawdown();
    all.maxDrawdown = dd.drawdown;
    all.maxDrawdownPercent = dd.percent;
    const long = statsFor(trades.filter((t) => t.direction === "long"), capital);
    const short = statsFor(trades.filter((t) => t.direction === "short"), capital);

    // The commission already paid to open the position still held is in TradingView's gross
    // loss (and so its net profit and profit factor): with an open trade the report's gross
    // loss exceeds the closed trades' losses by exactly that entry commission (captures n5,
    // n12, n15, n23, n55, n67, n95).
    const openFee = ctx.openEntryCommission();
    if (openFee > 0) {
        for (const col of [all, ctx.position.size > 0 ? long : short]) {
            col.grossLoss += openFee;
            col.netProfit = col.grossProfit - col.grossLoss;
            col.netProfitPercent = capital === 0 ? NaN : (col.netProfit / capital) * 100;
            col.profitFactor = ratio(col.grossProfit, col.grossLoss);
        }
    }

    return {
        all,
        long,
        short,
        initialCapital: capital,
        openPL,
        openTrades: ctx.position.size === 0 ? 0 : 1,
        maxContractsHeld: ctx.maxContractsHeld,
        buyHoldReturn: buyHold,
        buyHoldReturnPercent: capital === 0 ? NaN : (buyHold / capital) * 100,
        ...riskRatios(ctx.equityCurve, Number(ctx.scriptMeta.risk_free_rate ?? 2)),
    };
}

/**
 * A drawing with its bar-index coordinates moved by `skipped` bars, for a run
 * that started `skipped` bars into the chart (`calc_bars_count`). A copy: the
 * Context's own record stays in the script's numbering.
 */
function withChartIndices(d: Drawing, skipped: number): Drawing {
    const props: Record<string, any> = { ...d.props };
    const shift = (...keys: string[]) => {
        for (const k of keys) if (typeof props[k] === "number" && Number.isFinite(props[k])) props[k] += skipped;
    };
    if (d.kind === "polyline") {
        // A chart.point carries both fields; the polyline picks one by its xloc.
        props.points = (props.points as any[]).map((p) =>
            typeof p?.index === "number" && Number.isFinite(p.index) ? { ...p, index: p.index + skipped } : p);
    } else if (d.kind !== "table" && d.kind !== "linefill" && props.xloc !== "bar_time") {
        if (d.kind === "line") shift("x1", "x2");
        else if (d.kind === "label") shift("x");
        else if (d.kind === "box") shift("left", "right");
    }
    return { ...d, bar: d.bar + skipped, props };
}

export function buildRenderModel(ctx: Ctx, pad = 0): Omit<SimResult, "protocolVersion" | "engineVersion" | "errors" | "warnings"> {
    const meta = ctx.scriptMeta;
    // `pad`: the run started this many bars into the chart (`calc_bars_count`). The
    // Context keeps the script's own numbering; the model is in CHART indices: plots
    // and fills padded with na over the bars before, bar-index coordinates shifted.
    // Times (xloc.bar_time, chart.point time) are untouched.
    const padded = <T,>(entries: (T | null)[]): (T | null)[] => (pad > 0 ? [...new Array(pad).fill(null), ...entries] : entries);
    const series: RenderSeries[] = [];
    for (const [id, entries] of ctx.plots) series.push(plotToSeries(id, padded(entries), meta, paletteColor(ctx, "blue")));

    const fills: SimResult["fills"] = [];
    for (const [, fillEntries] of ctx.fills) {
        const entries = padded(fillEntries);
        const f = entries.find((d) => d !== null);
        if (!f) continue;
        // fill(show_last): "the number of bars, from the last bar back to the
        // past, to fill on the chart". `currentBarIndex` is the count of bars the
        // run completed, so the last N start N before it.
        const showLast = [...entries].reverse().find((d) => d?.showLast !== undefined)?.showLast;
        const firstShown = showLast === undefined ? 0 : ctx.currentBarIndex + pad - showLast;
        const colors = entries.map((d, i) => (d && i >= firstShown ? d.color : null));
        const distinct = new Set(colors.filter((c): c is string => c !== null));
        fills.push({
            plotId1: f.plotId1, plotId2: f.plotId2, color: (entries.find((d, i) => d && i >= firstShown) ?? f).color, title: f.title,
            // Carried only when it varies, exactly as a plot's per-point
            // colour is: one colour on the fill is the common case and the
            // array is 5,000 strings a host would have no use for.
            ...(distinct.size > 1 || showLast !== undefined ? { colors } : {}),
            ...(showLast !== undefined ? { showLast } : {}),
            ...(f.gradient ? {
                gradient: true as const,
                topValues: entries.map((d, i) => (d && i >= firstShown ? d.top_value ?? null : null)),
                bottomValues: entries.map((d, i) => (d && i >= firstShown ? d.bottom_value ?? null : null)),
                topColors: entries.map((d, i) => (d && i >= firstShown ? d.top_color ?? null : null)),
                bottomColors: entries.map((d, i) => (d && i >= firstShown ? d.bottom_color ?? null : null)),
            } : {}),
        });
    }

    return {
        meta,
        barsProcessed: ctx.currentBarIndex + pad,
        series,
        fills,
        trades: ctx.trades.slice(),
        position: { ...ctx.position },
        summary: buildSummary(ctx),
        performance: buildPerformance(ctx),
        equity: ctx.equityCurve.slice(),
        // Creation order, which is the order a host should draw them in: a
        // later drawing overlaps an earlier one on TradingView too.
        drawings: [...ctx.drawings.values()].filter((d) => !d.libraryDemo).map((d) => (pad > 0 ? withChartIndices(d, pad) : d)),
        logs: pad > 0 ? ctx.logs.map((l) => ({ ...l, bar: l.bar + pad })) : ctx.logs.slice(),
        alerts: pad > 0 ? ctx.alerts.map((a) => ({ ...a, bar: a.bar + pad })) : ctx.alerts.slice(),
        alertConditions: [...ctx.alertConditions.values()],
        droppedArguments: [...ctx.droppedArguments],
        derivedRequests: [...ctx.derivedSecurities].sort(),
    };
}

/**
 * An `InputDef` as a host sees it.
 *
 * `registerInput` spreads every declared argument onto the definition, so the
 * bounds, the option list and the layout hints are already there. Only the
 * ones a host can act on are forwarded, and only when the script set them —
 * an absent key means "no constraint", which is different from `undefined`
 * meaning "unset".
 */
function toInputView(d: InputDef, userInputs: Record<string, any>): InputView {
    const def = d as InputDef & Record<string, any>;
    const view: InputView = {
        id: d.id, title: d.title, type: d.type,
        default: d.defval,
        current: userInputs[d.id] ?? d.defval,
        overridden: d.id in userInputs,
    };
    const num = (k: string) => (typeof def[k] === "number" && Number.isFinite(def[k]) ? def[k] : undefined);
    if (num("minval") !== undefined) view.minval = num("minval");
    if (num("maxval") !== undefined) view.maxval = num("maxval");
    if (num("step") !== undefined) view.step = num("step");
    if (Array.isArray(def.options) && def.options.length > 0) view.options = def.options.slice();
    if (typeof def.tooltip === "string" && def.tooltip !== "") view.tooltip = def.tooltip;
    if (typeof def.group === "string" && def.group !== "") view.group = def.group;
    if (typeof def.inline === "string" && def.inline !== "") view.inline = def.inline;
    if (def.confirm !== undefined) view.confirm = Boolean(def.confirm);
    return view;
}

/**
 * The declaration arguments a host may override, for a strategy's properties
 * panel. A study declares nothing a user can usefully change, so it gets none.
 */
function propertyViews(ctx: Ctx): PropertyView[] {
    if (ctx.scriptMeta?.kind !== "strategy") return [];
    const meta = ctx.scriptMeta;
    const declared = ctx.declaredProperties;

    /** What the script declared, falling back to the value in force. */
    const was = (key: string, current: number | string) =>
        declared[key] !== undefined ? declared[key] : current;

    const rows: PropertyView[] = [
        {
            key: "initial_capital", title: "Initial capital", type: "float",
            group: "Trading", unit: meta.currency ?? "", minval: 0,
            current: ctx.initialCapital,
            declared: Number(declared.initial_capital ?? ctx.initialCapital),
        },
        {
            key: "default_qty_type", title: "Order size", type: "string",
            group: "Trading",
            options: ["strategy.fixed", "strategy.cash", "strategy.percent_of_equity"],
            current: String(meta.default_qty_type ?? "strategy.fixed"),
            declared: String(was("default_qty_type", meta.default_qty_type ?? "strategy.fixed")),
        },
        {
            key: "default_qty_value", title: "Order size value", type: "float",
            group: "Trading", minval: 0,
            current: Number(meta.default_qty_value ?? 1),
            declared: Number(was("default_qty_value", meta.default_qty_value ?? 1)),
        },
        {
            key: "pyramiding", title: "Pyramiding (max entries)", type: "integer",
            group: "Trading", minval: 0, unit: "orders",
            current: meta.pyramiding ?? 0,
            declared: Number(declared.pyramiding ?? 0),
        },
        {
            key: "commission_type", title: "Commission type", type: "string",
            group: "Costs",
            options: ["commission.percent", "commission.cash_per_contract", "commission.cash_per_order"],
            current: String(meta.commission_type ?? "commission.percent"),
            declared: String(was("commission_type", meta.commission_type ?? "commission.percent")),
        },
        {
            key: "commission_value", title: "Commission", type: "float",
            group: "Costs", minval: 0,
            current: Number(meta.commission_value ?? 0),
            declared: Number(was("commission_value", meta.commission_value ?? 0)),
        },
        {
            key: "slippage", title: "Slippage", type: "integer",
            group: "Costs", minval: 0, unit: "ticks",
            current: Number(meta.slippage ?? 0),
            declared: Number(was("slippage", meta.slippage ?? 0)),
        },
        // `margin_long` / `margin_short` are deliberately absent. The engine
        // records them but the broker does not enforce them — there are no
        // margin calls and nothing is ever liquidated for insufficient margin
        // — and a control that changes nothing is worse than no control. They
        // are still on `ScriptMeta` for a host that wants to display them.
        {
            key: "risk_free_rate", title: "Risk-free rate", type: "float",
            group: "Costs", minval: 0, unit: "% a year",
            current: Number(meta.risk_free_rate ?? 2),
            declared: Number(was("risk_free_rate", meta.risk_free_rate ?? 2)),
        },
    ];
    return rows;
}

// ─── Session (B3) ───────────────────────────────────────────────────────────────

/**
 * What the host knows about the chart the script is running on, and the engine
 * cannot learn from OHLCV bars: its timeframe and the symbol's facts.
 *
 * `timeframe` is Pine's own spelling — "1", "5", "60", "240", "D", "W", "M",
 * "12M", "1S" — NOT a charting library's ("5m", "1H"). Everything else is
 * optional and falls back to the engine's defaults (see Context.provideSymbolInfo).
 */
export interface ChartSettings {
    symbol: string;
    timeframe: string;
    mintick?: number;
    type?: string;
    currency?: string;
    basecurrency?: string;
    description?: string;
    /** The exchange's IANA zone; `time(tf, session)` evaluates sessions in it. */
    timezone?: string;
    pointvalue?: number;
    session?: string;
    mincontract?: number;
    root?: string;
}

/** Message carried by `SimResult.warnings` when the host never called `setChart`. */
export const CHART_NOT_SET_WARNING =
    "chart not set: timeframe defaults to D and symbol to SYMBOL — call Session.setChart";

/**
 * Pine's timeframe format, case-sensitively: a count (optional) and a unit
 * ("S" seconds, none = minutes, "D", "W", "M"). `specSeconds` upper-cases its
 * input, which would read "5m" as five MONTHS — so the shape is checked here.
 */
function validateChart(chart: ChartSettings): void {
    if (!chart || typeof chart !== "object") throw new Error("setChart: a chart object is required");
    if (typeof chart.symbol !== "string" || chart.symbol === "") {
        throw new Error("setChart: symbol must be a non-empty string");
    }
    const tf = chart.timeframe;
    if (typeof tf !== "string" || !/^\d*[SDWM]?$/.test(tf) || !Number.isFinite(specSeconds(tf))) {
        throw new Error(
            `setChart: timeframe ${JSON.stringify(tf)} is not a Pine timeframe — ` +
            `use "1", "5", "60", "240", "D", "W", "M", "12M" or "1S" (not "5m" or "1H")`,
        );
    }
}

function applyChart(ctx: Ctx, chart: ChartSettings | null): void {
    if (!chart) return;
    // "1D"/"1W"/"1M" is the same chart as "D"/"W"/"M": keep the canonical spelling
    // (v5 timeframe.period is "D" on a daily chart; v6 adds the 1 back).
    ctx.resolution = chart.timeframe.replace(/^1([DWM])$/, "$1");
    const { timeframe: _tf, ...info } = chart;
    ctx.provideSymbolInfo(info);
}

export class Session {
    private js: string | null = null;
    private meta: ScriptMeta | null = null;
    private inputValues: Record<string, any> = {};
    private propertyValues: Record<string, any> = {};
    private securities: Array<{ symbol: string; resolution: string; candles: SecurityCandle[] }> = [];
    // Runtime context for the current run (created by runHistory, continued by tick/commit).
    private ctx: Ctx | null = null;
    private exec: (() => any) | null = null;
    // Language profile of the compiled script; every Context created for this
    // session must run under it. Reset on each compile().
    private profile: LanguageProfile = DEFAULT_PROFILE;
    /** Pine Script version detected in the last compile(). */
    public pineVersion: PineVersion = 1;
    // The chart the host declared; applied to every Context this session creates.
    private chart: ChartSettings | null = null;

    /**
     * Tell the engine which chart it is running on: the timeframe and the
     * symbol's facts. A host MUST call this — none of it can be derived from
     * bars, and scripts branch on it (`timeframe.period`, `syminfo.type`,
     * session windows in the exchange's `timezone`). It applies to the compile
     * dry run and every `runHistory`; call it again to change the chart.
     * Throws on a timeframe that is not in Pine's format.
     */
    setChart(chart: ChartSettings): void {
        validateChart(chart);
        this.chart = { ...chart };
    }

    /**
     * Transpile + validate; a 1-bar dry run on a throwaway context discovers inputs + metadata.
     *
     * `opts.libraries`: sources for the libraries the script imports, keyed by
     * `user/name/version` (see `requiredLibraries` for finding which). An
     * import with no source is a compile error naming the library.
     */
    compile(source: string, opts: { libraries?: Readonly<Record<string, string>> } = {}): Compiled {
        // Reset ALL per-script state up front, version included. Writing
        // profile/pineVersion only inside the try left a failed compile
        // reporting the PREVIOUS script's version through the public field.
        this.js = null; this.ctx = null; this.exec = null;
        this.profile = DEFAULT_PROFILE;
        this.pineVersion = DEFAULT_PROFILE.version;

        let js: string;
        try {
            const compiled = compileScript(source, { libraries: opts.libraries, editorRules: true });
            js = letToVar(compiled.js);
            this.profile = compiled.profile;
            this.pineVersion = compiled.version;
        } catch (e) {
            return { protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, meta: null, inputs: [], properties: [], errors: toEngineErrors(e) };
        }
        // Nothing but comments and a version line. TradingView: "Script doesn't
        // contain any statements" (compile checks, v5 and v6). Compiling it
        // without an error left runHistory to throw "compile() first".
        if (!js.trim()) {
            this.js = null;
            return { protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, meta: null, inputs: [], properties: [], errors: [{ phase: "transpile", message: "Script doesn't contain any statements" + noVersionHint(source), severity: "error" }] };
        }

        const ctx = new Context(this.profile);
        ctx.symbolResolver = this.runResolver();
        applyChart(ctx, this.chart);
        Object.assign(ctx.propertyOverrides, this.propertyValues);
        // The dry bar runs the script, so `request.currency_rate` must find its series.
        for (const r of this.currencyRates) ctx.provideRequestData("currency_rate", requestKey([r.from, r.to]), r.samples);
        for (const r of this.requestData.values()) ctx.provideRequestData(r.kind, r.key, r.samples);
        let exec: () => void;
        try {
            exec = compile(js, ctx, Object.create(null));
        } catch (e) {
            // The emitted JavaScript did not even load: still the transpiler's.
            return { protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, meta: null, inputs: [], properties: [], errors: toEngineErrors(e) };
        }
        try {
            ctx.setBar(0, 1, 1, 1, 1, 1); // dry bar: input()/study()/strategy() run here
            exec();
        } catch (e) {
            // The script transpiled; this is what it did on the dry bar. A host
            // that shows `phase` shows it as the run-time error it is, with the
            // line `Context.locateError` pinned to it -- unless the error is
            // about the script itself (a built-in this engine lacks, a name this
            // version bans), which is the transpiler's kind and stays one.
            const phase = (e as any)?.compileTime === true ? "transpile" as const : "runtime" as const;
            // A run-time error on the dry bar is the dry bar's own: its made-up
            // candle (every price 1, so high - low = 0) divides by zero where no
            // real bar does, and an index computed from it is NaN. TradingView
            // has no such bar; whatever the script does on a real bar, runHistory
            // reports there, at that bar. Only a script that never declared
            // itself stops here.
            if (phase === "runtime" && ctx.scriptMeta) {
                this.js = js; this.meta = ctx.scriptMeta;
                return {
                    protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, meta: ctx.scriptMeta,
                    inputs: ctx.inputDefs.map((d) => toInputView(d, ctx.userInputs)),
                    properties: propertyViews(ctx), errors: [],
                };
            }
            // A script with no version line was read as v1, and what the dry bar
            // found missing is very likely only that.
            const hint = phase === "transpile" ? noVersionHint(source) : "";
            const errors = toEngineErrors(e).map((x) => ({ ...x, phase, message: x.message + hint }));
            return { protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, meta: null, inputs: [], properties: [], errors };
        }

        this.js = js; this.meta = ctx.scriptMeta;
        return {
            protocolVersion: PROTOCOL_VERSION,
            engineVersion: ENGINE_VERSION,
            meta: ctx.scriptMeta,
            inputs: ctx.inputDefs.map((d) => toInputView(d, ctx.userInputs)),
            properties: propertyViews(ctx),
            errors: [],
        };
    }

    setInputs(values: Record<string, any>): void {
        Object.assign(this.inputValues, values);
        if (this.ctx) Object.assign(this.ctx.userInputs, values);
    }

    /**
     * Override `strategy()` declaration arguments — starting capital,
     * pyramiding — the way TradingView's properties panel does.
     *
     * Unlike `setInputs`, this cannot be applied to a run already in progress:
     * `cash` moves with the first fill, so it is seeded when the script
     * declares itself and never afterwards. The next `runHistory` picks it up.
     */
    /**
     * The chart's visible range, in bar open times (ms): what
     * `chart.left_visible_bar_time` and `chart.right_visible_bar_time` return.
     * Kept for every later `runHistory` and `tick`; `clearVisibleRange()` removes it.
     * Without one the first and last bar times answer, as before.
     */
    setVisibleRange(leftTimeMs: number, rightTimeMs: number): void {
        this.visibleRange = { left: leftTimeMs, right: rightTimeMs };
    }

    clearVisibleRange(): void { this.visibleRange = null; }

    private visibleRange: { left: number; right: number } | null = null;

    /**
     * TradingView's cap on the orders a strategy before v6 may fill (RE10138 "Maximum number of
     * orders (N) was reached."). It depends on the TradingView plan: 9000 by default.
     */
    setOrderLimit(n: number | undefined): void { this.orderLimit = n; }
    private orderLimit: number | undefined = undefined;

    /**
     * Qualifies a bare symbol default: `input.symbol("BTCUSDT")` and v1-v4 `input(type = symbol)`.
     * TradingView replaces such a default, when the script is added, with the full ticker of its own
     * symbol search's top hit (`BTCUSDT` -> `BINANCE:BTCUSDT`) whatever the chart's exchange, so only the
     * host can answer. Return undefined to keep the default as written. A default that already has an
     * exchange, or is empty, is never passed to it. Without a resolver (and without
     * `setTradingViewSymbols(true)`) every default stays as written. `undefined` removes it.
     */
    setSymbolResolver(fn: ((bare: string) => string | undefined) | undefined): void { this.symbolResolver = fn; }
    private symbolResolver: ((bare: string) => string | undefined) | undefined = undefined;

    /**
     * Opt in to the symbol tables measured on TradingView (`./symbolSearch`) for a host whose data comes from
     * TradingView and is named as TradingView names it: a bare default becomes the search's top hit (`SPY` ->
     * `BATS:SPY`), and some defaults that have an exchange become the feed the measuring account read
     * (`NASDAQ:AAPL` -> `BATS:AAPL`, `NSE:NIFTY` -> `NSE_DLY:NIFTY`). Off by default: other hosts serve the names as
     * written (PR #46 review: Zeal Terminal cannot fetch `NSE_DLY:` or `BATS:` symbols). A host resolver
     * (`setSymbolResolver`) takes precedence for bare defaults. Either way a default equal to the chart's own symbol
     * stays as written, and a request of a replaced default asks the host for the symbol as the script wrote it.
     * The CLI's `--tradingview-symbols` flag turns it on.
     */
    setTradingViewSymbols(on: boolean): void { this.tvSymbols = on; }
    private tvSymbols = false;

    /** The resolver a run's Context gets: the host's for bare defaults, else the TradingView tables when opted in. */
    private runResolver(): ((symbol: string) => string | undefined) | undefined {
        const host = this.symbolResolver;
        if (host) return this.tvSymbols ? (d) => (d.includes(":") ? tvSymbolSearch(d) : host(d) ?? undefined) : (d) => (d.includes(":") ? undefined : host(d));
        return this.tvSymbols ? tvSymbolSearch : undefined;
    }

    setProperties(values: Record<string, any>): void {
        Object.assign(this.propertyValues, values);
    }

    private currencyRates: Array<{ from: string; to: string; samples: Array<{ time: number; value: number }> }> = [];

    /**
     * Supplies the daily conversion rate from one currency to another (what
     * `request.currency_rate(from, to)` answers), as `{ time, value }` samples
     * where `time` is the start of the day in ms. A strategy whose
     * `strategy(currency = to)` differs from `syminfo.currency` (= `from`)
     * books its closed trades at the rate in effect at the exit bar.
     */
    provideCurrencyRate(from: string, to: string, samples: Array<{ time: number; value: number }>): void {
        const i = this.currencyRates.findIndex(r => r.from === from && r.to === to);
        if (i >= 0) this.currencyRates[i] = { from, to, samples };
        else this.currencyRates.push({ from, to, samples });
        if (this.ctx) this.ctx.provideRequestData("currency_rate", requestKey([from, to]), samples);
    }

    private requestData: Map<string, { kind: string; key: string; samples: Array<{ time: number; value: number }> }> = new Map();

    /**
     * Supplies one non-price request series: what `request.financial`,
     * `.dividends`, `.splits`, `.earnings`, `.economic`, `.quandl`, `.seed` (or
     * `.currency_rate`) answer. `kind` is the function's name ("financial"),
     * `key` the call's series-selecting arguments joined by `|`, as the engine's
     * refusal message names it ("NASDAQ:AAPL|TOTAL_REVENUE|FQ"). `samples` are
     * `{ time, value }` with `time` in UNIX ms: each value holds from that bar
     * until the next sample, `na` before the first. A second call with the same
     * kind and key replaces the first. Kept across `compile()` / `runHistory()`
     * like `provideCurrencyRate`.
     */
    provideRequestData(kind: string, key: string, samples: Array<{ time: number; value: number }>): void {
        this.requestData.set(`${kind}::${key}`, { kind, key, samples });
        if (this.ctx) this.ctx.provideRequestData(kind, key, samples);
    }

    provideData(symbol: string, resolution: string, candles: SecurityCandle[]): void {
        this.securities.push({ symbol, resolution, candles });
        if (this.ctx) this.ctx.provideSecurityData(symbol, resolution, candles);
    }

    /**
     * Full historical pass; returns the render model. Builds a FRESH context so
     * the sandbox's series references always match (ctx.reset() would re-create
     * the base series and orphan the sandbox bindings).
     */
    runHistory(candles: Candle[], opts: RunOptions = {}): SimResult {
        // Performance: the history keeps a rollback point per call site per bar
        // only where the script repeats the call (see `Context.repeatingSites`),
        // which it learns by being told: the first run does not know, and a
        // call it finds repeated without one starts the run again with that
        // site added. The results are those of a run that kept every point; only
        // the cloning is spared (about 70% of a long run: 77 s, now 11.8 s).
        // After four restarts it keeps them all.
        //
        // Invariants: a restart runs the whole history again on a fresh
        // `Context`, so anything a run reports to the host before it returns
        // would be reported twice. Today that is only `onProgress`; a callback
        // added to `RunOptions` that reports during the run (alerts, logs,
        // drawings) must be held back until `runHistoryOnce` returns a result,
        // or this restart has to go. The forming bar that follows the history
        // keeps a point at every site (`repeatingSites` is reset to null).
        // Guarded by tests/v1/runtime/lazy_rollback_points.test.ts and
        // rollback_snapshot_work.test.ts.
        const repeating = new Set<string>();
        this.seriesLimitSeed = new Map();
        this.ltfShortSeed = new Set();
        this.chartDepthSeed = undefined;
        for (let attempt = 0; ; attempt++) {
            const result = this.runHistoryOnce(candles, opts, attempt < 4 ? repeating : null);
            if (result) return result;
        }
    }

    /**
     * The requests' `calc_bars_count` limits per data set, learned by a pass that found a request
     * changing the depth another had read; the next pass starts with them (see `Context.securityFirstBar`).
     */
    private seriesLimitSeed = new Map<string, Map<string, number>>();
    /** `indicator(calc_bars_count = N)` from this N on runs N closed bars before a live bar (see `runHistoryOnce`). */
    public static CBC_LIVE_EXCLUDED = 10_000;
    /** Lower-timeframe data sets a pass found shortened after another request had read them (`Context.ltfShort`). */
    private ltfShortSeed = new Set<string>();
    /** The chart's depth set by its own symbol and timeframe's requests (`Context.chartRequestDepth`), learned by a pass. */
    private chartDepthSeed: number | undefined = undefined;

    /** One pass of `runHistory`; null when it must start over (see there). */
    private runHistoryOnce(allCandles: Candle[], opts: RunOptions, repeating: Set<string> | null): SimResult | null {
        if (!this.js) throw new Error("compile() first");
        // `indicator(calc_bars_count = N)`: the script executes on the last N bars
        // only. The first of them is bar_index 0, where `var` initialises
        // (TradingView capture, popular-author batch 2026-11-21, v6). Its plots are
        // padded with na over the bars before, so they stay aligned to the chart.
        // A request of the chart's own symbol and timeframe with `calc_bars_count = N` limits the chart the same
        // way: the two share one data set. TradingView probe r3m-2026-12/I3 (BINANCE:BTCUSDT 1h, v5 and v6):
        // request.security(syminfo.tickerid, "60", close, calc_bars_count = 800) leaves the chart 800 bars, the live
        // one included, bar_index 0 on the first.
        const own = this.meta?.calc_bars_count;
        const cbc = this.chartDepthSeed !== undefined ? Math.min(own ?? Infinity, this.chartDepthSeed) : own;
        // The live bar that follows the history (`realtimeFollows`) is one of the N:
        // TradingView probe P3 (calc_bars_count = 50, realtime chart) has bar_index 0
        // on the 49th closed bar from the end and 49 on the live bar.
        // A strategy's N are all closed bars: TradingView capture n51 (strategy,
        // calc_bars_count = 5000, realtime chart) has bar_index 0 on the 5000th
        // closed bar from the end (its logged pivot indices name those bars).
        // From N = 10,000 on, the live bar is not one of them: TradingView probes r4e4-2026-12 cbc/cbc2/cbc3
        // (BINANCE:BTCUSDT 1h, live chart, v5 and v6): N = 50, 5000, 5500, 7500, 9000, 9999 have bar_index N - 1
        // on the live bar; N = 10000, 10001, 12000, 15000 have N (N closed bars, then the live one).
        const liveInN = cbc !== undefined && !(cbc === own && cbc >= Session.CBC_LIVE_EXCLUDED);
        const cbcHist = cbc !== undefined && opts.realtimeFollows && this.meta?.kind !== "strategy" && liveInN ? Math.max(1, cbc - 1) : cbc;
        const skipped = cbcHist !== undefined && cbcHist < allCandles.length ? allCandles.length - cbcHist : 0;
        const candles = skipped > 0 ? allCandles.slice(skipped) : allCandles;
        const ctx = new Context(this.profile);
        ctx.repeatingSites = repeating;
        ctx.orderLimit = this.orderLimit;
        ctx.symbolResolver = this.runResolver();
        for (const [k, v] of this.seriesLimitSeed) ctx.seriesLimits.set(k, new Map(v));
        for (const k of this.ltfShortSeed) ctx.ltfShort.add(k);
        applyChart(ctx, this.chart);
        const exec = compile(this.js, ctx, Object.create(null));
        Object.assign(ctx.userInputs, this.inputValues);
        // Before the first bar: `declareScript` reads these, and it runs on it.
        Object.assign(ctx.propertyOverrides, this.propertyValues);
        if (this.visibleRange) ctx.provideVisibleRange(this.visibleRange.left, this.visibleRange.right);
        for (const s of this.securities) ctx.provideSecurityData(s.symbol, s.resolution, s.candles);
        for (const r of this.currencyRates) ctx.provideRequestData("currency_rate", requestKey([r.from, r.to]), r.samples);
        for (const r of this.requestData.values()) ctx.provideRequestData(r.kind, r.key, r.samples);
        // `last_bar_index` / `last_bar_time` are documented as known from the
        // first bar, and only the caller knows how long the run is.
        if (candles.length > 0) {
            const follows = opts.realtimeFollows;
            if (follows) {
                // The live bar is part of the dataset's extent from the first bar on.
                const n = candles.length;
                const given = typeof follows === "object" ? follows.time : undefined;
                const step = n >= 2 ? candles[n - 1].time - candles[n - 2].time : 0;
                ctx.provideDatasetExtent(n + 1, given ?? candles[n - 1].time + step);
                ctx.realtimeBars = 1;
            } else {
                ctx.provideDatasetExtent(candles.length, candles[candles.length - 1].time);
            }
        }
        ctx.chartAhead = candles;
        this.ctx = ctx; this.exec = exec;

        const errors: EngineError[] = [];
        const onProgress = opts.onProgress;
        const total = candles.length;
        // 0 disables the check below, so a run without a callback pays one
        // comparison of a constant per bar.
        const every = onProgress ? Math.max(1, Math.ceil(total / 100)) : 0;
        const report = (done: number) => { try { onProgress!(done, total); } catch { /* a progress display cannot fail the run */ } };
        try {
            for (let i = 0; i < total; i++) {
                const b = candles[i];
                if (ctx.calcOnOrderFills) {
                    ctx.runBarWithFills(b.time, b.open, b.high, b.low, b.close, b.volume, exec);
                } else {
                    ctx.setBar(b.time, b.open, b.high, b.low, b.close, b.volume);
                    exec();
                }
                ctx.finalizeBar();
                if (every !== 0 && (i + 1) % every === 0 && i + 1 < total) report(i + 1);
            }
            if (every !== 0) report(total);
        } catch (e) {
            // TradingView words it "Error on bar 10: In 'array.get()' function. Index 5
            // is out of bounds, array size is 3." (parse_errors/pe6b_array_get_out_of_bounds_used.png):
            // the bar it was raised on goes in `bar`, the sentence in `message`.
            const bar = ctx.currentBarIndex;
            errors.push(...toEngineErrors({ ...(e as any), message: (e as any)?.message }).map((x) => ({
                ...x, phase: "runtime" as const, bar })));
        }
        const chartDepth = ctx.chartRequestDepth !== undefined && Number.isFinite(ctx.chartRequestDepth) ? ctx.chartRequestDepth : undefined;
        // Learned once: a pass on the shortened chart that no longer meets the request keeps it.
        let depthNews = chartDepth !== undefined && this.chartDepthSeed === undefined;
        if (depthNews) {
            // A depth that does not shorten what this pass ran (the chart has no more bars than it) leaves the next
            // pass the same as this one: kept, without running the history again (PR #45 review: about 1.8x).
            const next = Math.min(own ?? Infinity, chartDepth!);
            const nextHist = opts.realtimeFollows && this.meta?.kind !== "strategy" ? Math.max(1, next - 1) : next;
            if (nextHist >= candles.length) { this.chartDepthSeed = chartDepth; depthNews = false; }
        }
        if (ctx.seriesLimitsChanged || depthNews) {
            this.seriesLimitSeed = new Map([...ctx.seriesLimits].map(([k, v]) => [k, new Map(v)]));
            this.ltfShortSeed = new Set(ctx.ltfShort);
            if (depthNews) this.chartDepthSeed = chartDepth;
            return null;
        }
        if (repeating && ctx.missedRepeat !== null) {
            repeating.add(ctx.missedRepeat);
            return null;
        }
        // The forming bar that may follow takes a rollback point at every site.
        ctx.repeatingSites = null;
        const warnings = this.chart ? [] : [CHART_NOT_SET_WARNING];
        // A request the host never supplied is not an error -- the script runs
        // on, with `na` where the data would be -- so without a note the
        // result looks like a script that plots nothing.
        // Sorted: the order requests are first met depends on how the run reached them (a sliced requested
        // context meets some later than a whole-script run), and the list should not.
        for (const key of [...ctx.requestedSecurities].sort()) {
            const at = key.lastIndexOf("@");
            const symbol = key.slice(0, at), timeframe = key.slice(at + 1);
            warnings.push(
                `no data was supplied for ${symbol} at timeframe ${timeframe}: what the script requested ` +
                `from it is na (empty for request.security_lower_tf) — call Session.provideData(${JSON.stringify(symbol)}, ` +
                `${JSON.stringify(timeframe)}, candles)`);
        }
        const account = ctx.scriptMeta?.currency;
        if (account && account !== ctx.currency && !ctx.getRequestData("currency_rate", requestKey([ctx.currency, account]))) {
            warnings.push(
                `the strategy's currency is ${account} but the symbol's is ${ctx.currency}, and no rate was supplied: ` +
                `results stay in ${ctx.currency} — call Session.provideCurrencyRate(${JSON.stringify(ctx.currency)}, ` +
                `${JSON.stringify(account)}, samples)`);
        }
        this.barOffset = skipped;
        const model = buildRenderModel(ctx, skipped);
        for (const e of errors) if (skipped > 0 && typeof e.bar === "number") e.bar += skipped;
        return { protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, ...model, errors,
            warnings,
        };
    }

    /** Bars the last history run skipped (`calc_bars_count`): live output is offset by them. */
    private barOffset = 0;

    /**
     * The result as it stands now, live bars included, in chart bar indices like
     * `runHistory`'s. Run errors are not carried: they were reported by the run.
     */
    render(): SimResult {
        const ctx = this.ctx;
        if (!ctx) throw new Error("runHistory() first");
        return { protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION,
            ...buildRenderModel(ctx, this.barOffset), errors: [], warnings: [] };
    }

    /** The forming bar's latest tick, replayed by `commit()` when no final candle is given. */
    private lastTick: Candle | null = null;

    /**
     * Live tick on the forming bar (P3). Honors calc_on_every_tick.
     *
     * `loadPass: true` makes this the LOAD PASS, which TradingView runs when a chart loads with an
     * unconfirmed last bar: the forming bar is computed once as part of the history, with
     * `barstate.isrealtime` false, `isconfirmed` false, `isnew` true, `request.security` seeing only
     * the requested bars that have closed (not the forming one) and `barstate.islast` false inside
     * it. Ticks after it are the usual realtime executions (`isnew` false, forming bar, islast true).
     * Use it for the FIRST tick after `runHistory(bars, { realtimeFollows })`, to reproduce a frame
     * TradingView captured at load; it throws on any later tick. Default behaviour is unchanged.
     */
    tick(candle: Candle, opts: { loadPass?: boolean } = {}): RenderDelta {
        const ctx = this.ctx, exec = this.exec;
        if (!ctx || !exec) throw new Error("runHistory() first");
        const everyTick = this.meta?.kind !== "strategy" || this.meta?.calc_on_every_tick !== false;
        if (opts.loadPass) {
            if (this.lastTick) throw new Error("tick(): the load pass is the live bar's first execution");
            ctx.applyLoadPass(candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume);
        } else {
            ctx.applyTick(candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume);
        }
        this.lastTick = candle;
        try {
            if (everyTick) exec();
        } finally {
            if (opts.loadPass) ctx.endLoadPass();
        }
        return this.deltaForFormingBar();
    }

    /**
     * Close the forming bar. TradingView runs the script one more time as the bar
     * closes: a rollback re-execution on the bar's FINAL candle with
     * `barstate.isconfirmed` true and `isnew` false (rt-confirmed-v6/v5 probes).
     * `finalCandle` is that final OHLCV; without it the last tick's values are used
     * (a bar that never ticked gets no closing execution). A strategy with
     * calc_on_every_tick off executes only here, so this is its first execution
     * (`isnew` true) as well as its confirmed one.
     */
    commit(finalCandle?: Candle): { barIndex: number; alerts: AlertEntry[] } {
        const ctx = this.ctx, exec = this.exec;
        if (!ctx || !exec) throw new Error("compile() first");
        const everyTick = this.meta?.kind !== "strategy" || this.meta?.calc_on_every_tick !== false;
        // The closing execution is probed on v5 and v6 only; v1-v4 compute a calc_on_every_tick=false bar once.
        const c = ctx.realtimeBarStates ? (finalCandle ?? this.lastTick) : null;
        if (!ctx.realtimeBarStates && !everyTick) exec();
        if (c) ctx.applyTick(c.time, c.open, c.high, c.low, c.close, c.volume); // rolls back like a tick
        if (c || (ctx.realtimeBarStates && !everyTick)) {
            if (!everyTick) ctx.is_new = true;
            ctx.is_confirmed = true;
            exec();
        }
        this.lastTick = null;
        const barIndex = ctx.currentBarIndex + this.barOffset;
        const alerts = this.currentAlerts();
        ctx.commitBar();
        return { barIndex, alerts };
    }

    /**
     * How a host reads the alerts of the CURRENT realtime execution: the value
     * `tick()` returns as `delta.alerts` and `commit()` as `alerts` (the bar's
     * closing execution), or this call right after either. Chart bar indices,
     * `{bar, time, title, message, freq?}`. Only the latest execution of the
     * forming bar is listed; `render().alerts` holds every alert of the run.
     */
    currentAlerts(): AlertEntry[] {
        const ctx = this.ctx;
        if (!ctx) throw new Error("runHistory() first");
        return ctx.alerts.slice(ctx.alertsExecStart).map((a) => ({ ...a, bar: a.bar + this.barOffset }));
    }

    private deltaForFormingBar(): RenderDelta {
        const ctx = this.ctx!;
        const i = ctx.currentBarIndex;
        const series: RenderDelta["series"] = [];
        for (const [id, entries] of ctx.plots) {
            const d = entries[i];
            if (!d) continue;
            if (d.type === "candle") series.push({ id, ohlc: [d.open, d.high, d.low, d.close] });
            else if (d.type === "bgcolor" || d.type === "barcolor") series.push({ id, color: (d as any).color });
            else series.push({ id, value: (d as any).value });
        }
        return { barIndex: i + this.barOffset, time: ctx.time, provisional: true, series, alerts: this.currentAlerts() };
    }
}

/**
 * `let` declarations in the emitted JS as `var`, and nothing else.
 *
 * A scanner, not a regex: string literals, comments and template literals
 * (including code inside `${…}`) are tracked, and only a whole identifier
 * `let` in code is rewritten -- not `$let`, not `x.let`, not the "let it be"
 * in a script's or an inlined library's string.
 */
export function letToVar(js: string): string {
    let out = "";
    let prev = "";                 // last non-space code character
    let depth = 0;                 // open `{` in code
    const templates: number[] = []; // depth at which each open `${` began
    let i = 0;
    const n = js.length;
    const template = () => {       // from just inside a backtick (or after `}` closing a `${`)
        while (i < n) {
            const c = js[i];
            if (c === "\\") { out += js.slice(i, i + 2); i += 2; continue; }
            if (c === "`") { out += c; i++; prev = c; return; }
            if (c === "$" && js[i + 1] === "{") { out += "${"; i += 2; templates.push(depth); depth++; prev = "{"; return; }
            out += c; i++;
        }
    };
    while (i < n) {
        const c = js[i];
        if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < n && js[j] !== c && js[j] !== "\n") j += js[j] === "\\" ? 2 : 1;
            out += js.slice(i, j + 1); i = j + 1; prev = c; continue;
        }
        if (c === "`") { out += c; i++; template(); continue; }
        if (c === "/" && js[i + 1] === "/") { const j = js.indexOf("\n", i); const e = j < 0 ? n : j; out += js.slice(i, e); i = e; continue; }
        if (c === "/" && js[i + 1] === "*") { const j = js.indexOf("*/", i + 2); const e = j < 0 ? n : j + 2; out += js.slice(i, e); i = e; continue; }
        if (c === "{") { depth++; out += c; i++; prev = c; continue; }
        if (c === "}") {
            depth--; out += c; i++; prev = c;
            if (templates.length && depth === templates[templates.length - 1]) { templates.pop(); template(); }
            continue;
        }
        if (/[A-Za-z_$]/.test(c)) {
            let j = i + 1;
            while (j < n && /[\w$]/.test(js[j])) j++;
            const word = js.slice(i, j);
            // Only at the top level, where the bindings must land on the sandbox. A `let` inside a block
            // stays block-scoped: as a `var` it was hoisted to the top of the enclosing arrow function and
            // shadowed the OUTER variable in the `if` condition evaluated there (f3038aa0, v4:
            // `if (... and position_count == 0)` / `position_count = 1` read the hoisted undefined, never
            // entered; TradingView 4 trades).
            out += word === "let" && prev !== "." && depth === 0 ? "var" : word;
            i = j; prev = word[word.length - 1]; continue;
        }
        out += c; i++;
        if (!/\s/.test(c)) prev = c;
    }
    return out;
}

/** One-shot convenience: compile + runHistory. */
export function runScript(
    source: string,
    opts: {
        candles: Candle[]; inputs?: Record<string, any>; properties?: Record<string, any>;
        securities?: Array<{ symbol: string; resolution: string; candles: SecurityCandle[] }>;
        /** Library sources by import path, as for `Session.compile`. */
        libraries?: Readonly<Record<string, string>>;
        /** The chart, as for `Session.setChart`. Without it the result carries a warning. */
        chart?: ChartSettings;
    } = { candles: [] }
): SimResult {
    const s = new Session();
    if (opts.chart) s.setChart(opts.chart);
    if (opts.properties) s.setProperties(opts.properties);
    const compiled = s.compile(source, { libraries: opts.libraries });
    if (compiled.errors.length) {
        return {
            protocolVersion: PROTOCOL_VERSION, engineVersion: ENGINE_VERSION, meta: compiled.meta,
            barsProcessed: 0, series: [], fills: [], trades: [],
            position: { size: 0, avgPrice: 0 }, summary: null,
            performance: null, equity: [],
            drawings: [], logs: [], alerts: [], alertConditions: [], errors: compiled.errors, droppedArguments: [],
            warnings: opts.chart ? [] : [CHART_NOT_SET_WARNING],
        };
    }
    if (opts.inputs) s.setInputs(opts.inputs);
    for (const sec of opts.securities ?? []) s.provideData(sec.symbol, sec.resolution, sec.candles);
    return s.runHistory(opts.candles);
}
