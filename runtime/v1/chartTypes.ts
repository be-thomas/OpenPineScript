/**
 * Non-standard chart types requested through `request.security`: Renko bricks and Line Break lines,
 * built from the candles of the base symbol at the requested timeframe, as TradingView builds them.
 *
 * Lives outside ./stdlib/ because every export there becomes a Pine built-in.
 *
 * ── The ticker id ──────────────────────────────────────────────────────────
 *
 * `renko()` / `ticker.renko()` and `linebreak()` / `ticker.linebreak()` return the base id with a marker:
 * `renko{style=Traditional,param=100,wicks=0,source=close}:BINANCE:BTCUSDT`, `linebreak{lines=3}:BINANCE:BTCUSDT`.
 * The marker survives `ticker.modify` (tickerId.ts keeps any chart-type prefix), and `ticker.standard`
 * removes it. Context.getSecurityData reads it, asks for the base symbol's candles and transforms them.
 *
 * ── What TradingView builds (probes _probes/r4e9-2026-12, BINANCE:BTCUSDT 1h) ─────────────────────────
 *
 * Renko, "Traditional", box b, source close:
 *  - Brick edges are multiples of b (k * b): every brick's open and close is one. A base bar whose close is
 *    at or above the top edge plus b adds up bricks from the top edge; at or below the bottom edge minus b
 *    it adds down bricks from the bottom edge. (Up brick 78100->78200: next up at a close >= 78300, a down
 *    brick 78100->78000 at a close <= 78000.)
 *  - The bricks a base bar adds get its time plus 0, 1, 2 ... ms (b1 p01: 23:00:00.000 .. 23:00:00.003).
 *  - Volume: everything the base bars traded since the last brick, shared equally by the bar's bricks.
 *  - high/low equal open/close; with `request_wicks = true` a bar's first brick reaches the highest close
 *    (down bricks) or lowest close (up bricks) of the bars since the previous brick, when that close went
 *    past the far edge of the brick then current (b6 r_v5_wicks, r_v6_wicks; b10 r_v5_wicks_1).
 *  - Only the last bricks are kept: TradingView's first brick is 10,000 to 15,000 bricks before the end,
 *    sometimes mid-bar. The exact count was not pinned down (see `renkoKeep`).
 *
 * Line Break, n lines, source close: the first base bar's close is the reference; a line is added when a
 * close passes the last line's close in its direction (it opens at that close) or, against it, passes the
 * extreme of the last n lines (it opens at the last line's open). One line per base bar at most; its time
 * is the bar's, its volume everything traded since the previous line. TradingView starts at the chart's
 * first base bar (b1 p03: the first line is the second hourly bar of 2025-01-01, where the chart starts).
 */
import type { SecurityCandle } from "./context";

export interface RenkoSpec { kind: "renko"; style: string; param: number; wicks: boolean; source: string }
export interface LineBreakSpec { kind: "linebreak"; lines: number; source: string }
export type ChartTypeSpec = RenkoSpec | LineBreakSpec;

const RE = /^(renko|linebreak)\{([^}]*)\}:/;

/** The marked id for `spec` on `base` (itself possibly carrying modifiers). */
export function chartTypeId(spec: ChartTypeSpec, base: string): string {
    const fields = spec.kind === "renko"
        ? `style=${spec.style},param=${spec.param},wicks=${spec.wicks ? 1 : 0},source=${spec.source}`
        : `lines=${spec.lines},source=${spec.source}`;
    return `${spec.kind}{${fields}}:${base}`;
}

/** The chart type and base symbol of a marked id; null for any other id. */
export function parseChartType(id: string): { spec: ChartTypeSpec; base: string } | null {
    const m = RE.exec(id);
    if (!m) return null;
    const f: Record<string, string> = {};
    for (const kv of m[2].split(",")) { const i = kv.indexOf("="); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); }
    const base = id.slice(m[0].length);
    if (m[1] === "renko") return { spec: { kind: "renko", style: f.style ?? "Traditional", param: Number(f.param), wicks: f.wicks === "1", source: f.source ?? "close" }, base };
    return { spec: { kind: "linebreak", lines: Number(f.lines), source: f.source ?? "close" }, base };
}

/** A transformed series: the candles plus how `request.security` shows them (see stdlib/mtf.ts). */
export type ChartTypeCandles = SecurityCandle[] & { chartType?: "renko" | "linebreak" };

/**
 * How many of the last bricks TradingView keeps, given each base bar's brick count and the bars' grouping.
 *
 * Measured (b2-b5, BINANCE:BTCUSDT 1h and NASDAQ:AAPL 1h, boxes 0.01 to 150): the first kept brick lies
 * 9,992 to 19,111 bricks before the end, growing with the box. Sometimes it is a calendar year's first bar
 * (BTCUSDT box 100: 2026-01-01 00:00, 12,928 bricks), mostly mid-bar. No rule reproduced every case; the
 * closest found is 10,000 bricks plus one per direction change plus one per base bar that adds bricks,
 * counted inside the kept window (within 0.3% for boxes up to 15 on BTCUSDT 1h, worse above).
 */
export const RENKO_BASE_KEEP = 10_000;

interface BarBricks { n: number; dir: number }

/** Renko bricks of `candles` (see the file comment). */
export function buildRenko(candles: readonly SecurityCandle[], spec: RenkoSpec): ChartTypeCandles {
    const box = spec.param;
    const out: ChartTypeCandles = [];
    out.chartType = "renko";
    if (!(box > 0) || candles.length === 0) return out;
    const src = (c: SecurityCandle) => c.close;

    // Pass 1: brick counts per bar, by integer edges (edge k is k * box).
    const per: BarBricks[] = new Array(candles.length);
    let lo = Math.floor(src(candles[0]) / box), hi = lo + 1;
    per[0] = { n: 0, dir: 0 };
    for (let i = 1; i < candles.length; i++) {
        const c = src(candles[i]);
        let n = 0, dir = 0;
        if (c >= (hi + 1) * box) {
            n = Math.floor(c / box) - hi;
            while (n > 0 && c < (hi + n) * box) n--;
            while (c >= (hi + n + 1) * box) n++;
            dir = 1; hi += n; lo = hi - 1;
        } else if (c <= (lo - 1) * box) {
            n = lo - Math.ceil(c / box);
            while (n > 0 && c > (lo - n) * box) n--;
            while (c <= (lo - n - 1) * box) n++;
            dir = -1; lo -= n; hi = lo + 1;
        }
        per[i] = { n, dir };
    }

    // The kept window, from the end: RENKO_BASE_KEEP plus one per direction change and per brick bar.
    let kept = 0, extra = 0, startBar = candles.length, startK = 0;
    let laterDir = 0;
    for (let i = candles.length - 1; i >= 1; i--) {
        const p = per[i];
        if (p.n === 0) continue;
        extra += 1;
        if (laterDir !== 0 && laterDir !== p.dir) extra += 1;
        laterDir = p.dir;
        const limit = RENKO_BASE_KEEP + extra;
        if (kept + p.n >= limit) { startBar = i; startK = p.n - (limit - kept); kept = limit; break; }
        kept += p.n;
        startBar = i; startK = 0;
    }

    // Pass 2: the bricks themselves, from the window's first bar, with volume since the last brick and wicks.
    // A wick is drawn on the first brick a bar adds only, from the closes of the bars between it and the last
    // brick, and only when one of them went past the far edge of the brick then current: below its bottom for
    // an up brick, above its top for a down brick (b6 r_v5_wicks, r_v6_wicks, b10 r_v5_wicks_1: every brick).
    lo = Math.floor(src(candles[0]) / box); hi = lo + 1;
    let vol = 0, maxC = -Infinity, minC = Infinity;
    for (let i = 1; i < candles.length; i++) {
        const c = candles[i];
        vol += c.volume;
        const p = per[i];
        if (p.n === 0) {
            if (c.close > maxC) maxC = c.close;
            if (c.close < minC) minC = c.close;
            continue;
        }
        if (i >= startBar) {
            const share = vol / p.n;
            for (let k = i === startBar ? startK : 0; k < p.n; k++) {
                const o = p.dir > 0 ? (hi + k) * box : (lo - k) * box;
                const cl = p.dir > 0 ? (hi + k + 1) * box : (lo - k - 1) * box;
                const kk = i === startBar ? k - startK : k;
                out.push({
                    time: c.time + kk,
                    open: o, close: cl,
                    high: spec.wicks && p.dir < 0 && k === 0 && maxC > hi * box ? maxC : Math.max(o, cl),
                    low: spec.wicks && p.dir > 0 && k === 0 && minC < lo * box ? minC : Math.min(o, cl),
                    volume: share,
                });
            }
        }
        if (p.dir > 0) { hi += p.n; lo = hi - 1; } else { lo -= p.n; hi = lo + 1; }
        vol = 0; maxC = -Infinity; minC = Infinity;
    }
    return out;
}

/** Line Break lines of `candles` (see the file comment). */
export function buildLineBreak(candles: readonly SecurityCandle[], spec: LineBreakSpec): ChartTypeCandles {
    const n = Math.max(1, Math.floor(spec.lines) || 3);
    const out: ChartTypeCandles = [];
    out.chartType = "linebreak";
    if (candles.length === 0) return out;
    const dirs: number[] = [];
    let ref = candles[0].close, vol = 0;
    for (let i = 1; i < candles.length; i++) {
        const b = candles[i], c = b.close;
        vol += b.volume;
        let o: number | null = null, d = 0;
        const last = out[out.length - 1];
        if (!last) {
            if (c !== ref) { o = ref; d = c > ref ? 1 : -1; }
        } else {
            const ld = dirs[dirs.length - 1];
            let hiN = -Infinity, loN = Infinity;
            for (let k = Math.max(0, out.length - n); k < out.length; k++) {
                hiN = Math.max(hiN, out[k].high); loN = Math.min(loN, out[k].low);
            }
            if (ld > 0) {
                if (c > last.close) { o = last.close; d = 1; } else if (c < loN) { o = last.open; d = -1; }
            } else {
                if (c < last.close) { o = last.close; d = -1; } else if (c > hiN) { o = last.open; d = 1; }
            }
        }
        if (o === null) continue;
        out.push({ time: b.time, open: o, close: c, high: Math.max(o, c), low: Math.min(o, c), volume: vol });
        dirs.push(d);
        vol = 0;
    }
    return out;
}

/** The transform `spec` names. */
export function buildChartType(candles: readonly SecurityCandle[], spec: ChartTypeSpec): ChartTypeCandles {
    return spec.kind === "renko" ? buildRenko(candles, spec) : buildLineBreak(candles, spec);
}
