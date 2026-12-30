/**
 * runtime/v1/stdlib/mtf.ts
 * Multi-timeframe access — security() (P1).
 *
 * Pine: `security(symbol, resolution, expression)` evaluates `expression` on the
 * (symbol, resolution) series and aligns the result onto the chart's bars.
 *
 * The transpiler passes `expression` as a deferred thunk (see emitSecurity in the
 * visitor). We evaluate it over the supplied HTF candles inside a sub-context
 * (ctx.evalSecurityBar rebinds the global series), advancing only through HTF bars
 * that have already CLOSED at the current chart-bar time — never the forming HTF
 * bar — so there is no lookahead / repaint.
 */
// Type-only import: a value import would create a load cycle
// (context.ts → stdlib → metadata → mtf → context). The sub-context is created
// via `ctx.constructor` instead.
import { nestedSharingOn, nestedCap } from "../context";
import type { Context, RunGroup, SharedNested } from "../context";
import { periodEnd, specSeconds } from "../timeframes";
import { toInternalTickerId } from "../tickerId";
import type { ChartTypeCandles } from "../chartTypes";

interface HtfState {
    sub: Context;   // isolated bar loop for the HTF expression
    done: number;   // index of the last HTF bar already evaluated
    last: number;   // last computed HTF value (aligned to the chart)
    begun?: boolean;   // an HTF bar has been evaluated: the start is final
    start?: number;   // index of the first requested bar evaluated (a reader that leaves the shared context replays from it)
    shared?: SharedNested;   // a nested request asked the same way from other requested contexts: evaluated once
    group?: RunGroup;   // sites that read script state share one run of the script (Context.joinRunGroup)
    newAt?: number;    // chart bar_index on which a requested bar was last evaluated (gaps_on)
}

function unwrap(x: any): any {
    return x !== null && x !== undefined && typeof x.valueOf === "function" ? x.valueOf() : x;
}

/** Explicit `lookahead` argument if given, else the language version's default. */
function resolveLookahead(input: any, ctx: Context): "on" | "off" {
    const raw = unwrap(input);
    if (raw === "barmerge.lookahead_on") return "on";
    if (raw === "barmerge.lookahead_off") return "off";
    // Pine also accepted a bare truthy value historically.
    if (raw === true) return "on";
    if (raw === false) return "off";
    return ctx.profile.defaults.securityLookahead;
}

/** A timeframe string TradingView accepts: a count and S/D/W/M (or T, ticks), or 1..1440 minutes. */
function validTimeframe(tf: string): boolean {
    const m = /^(\d*)([SDWMT]?)$/i.exec(tf.trim());
    if (!m) return false;
    if (m[1] !== "" && Number(m[1]) <= 0) return false;
    if (m[2] === "" && (m[1] === "" || Number(m[1]) > 1440)) return false;
    return true;
}

/** The values of the script variables a nested request reads that are constant within a context, written exactly; null when one is not a primitive. */
function contextValues(read: () => any[]): string | null {
    let vals: any[];
    try { vals = read(); } catch { return null; }
    let out = "";
    for (const raw of vals) {
        // A script variable is a series: its value on the current bar.
        const v = raw !== null && typeof raw === "object" && typeof raw.valueOf === "function" ? raw.valueOf() : raw;
        if (typeof v === "number") out += `n${Object.is(v, -0) ? "-0" : v};`;
        else if (typeof v === "string") out += `s${JSON.stringify(v)};`;
        else if (typeof v === "boolean") out += `b${v};`;
        else return null;
    }
    return out;
}

export function security(
    ctx: Context,
    symbol: any,
    resolution: any,
    expression: () => any,
    gaps?: any,
    lookahead?: any,
    ignore_invalid_symbol?: any,
    currency?: any,
    calc_bars_count?: any,
): any {
    // Named for the published signature, because the registry binds keyword
    // arguments by PARAMETER NAME and `symbolInput` bound nothing. The second
    // parameter keeps its v1–v4 name `resolution`; v5 spells the same thing
    // `timeframe`, and the v5 emitter renames it here rather than the registry
    // carrying two names for one slot. `gaps` and `currency`
    // are recorded by being accepted: this engine returns the aligned value and
    // does not model gap-filling or conversion.
    // Read and cleared first: a request inside the expression is not the unused one (Context.unusedRequest).
    const unusedResult = ctx.unusedRequestCall;
    ctx.unusedRequestCall = false;
    const symbolInput = symbol;
    const resolutionInput = resolution;
    const lookaheadInput = lookahead;
    void ignore_invalid_symbol; void currency;
    const gapsOn = unwrap(gaps) === "barmerge.gaps_on" || unwrap(gaps) === true;
    if (typeof expression !== "function") return NaN; // malformed call

    // Explicit argument wins; otherwise the version's default. v1/v2 default to
    // lookahead_on, v3+ to lookahead_off (docs/common/VERSIONS.md D3.1).
    const mode = resolveLookahead(lookaheadInput, ctx);

    // An empty symbol (an `input.symbol("")` left blank) is the chart's own: TradingView probe triage r6
    // s1ind/01 (BINANCE:BTCUSDT 1h): request.security("", "D", close) equals the chart symbol's request on
    // all 300 bars, where the engine asked a host for a symbol named "" and stayed na.
    const rawSymbol = unwrap(symbolInput);
    // v1-v5: a request met while the script runs in another request's context asks for the symbol and timeframe
    // its arguments read on the chart, not in that context (Context.asOnChart).
    const path = ctx.currentCallKey();
    const symbolName = ctx.asOnChart(path, "sym", rawSymbol === "" || rawSymbol == null || (typeof rawSymbol === "number" && Number.isNaN(rawSymbol))
        ? String(ctx.symbol) : toInternalTickerId(String(rawSymbol)));
    // "timeframe (series string) ... An empty string is interpreted as the
    // current chart's timeframe." It is NOT a request for external data: with
    // the empty string as the key the request waited for a series no host
    // could name, and the script's values stayed `na` on every bar.
    // An na timeframe is the na STRING, which is "" (see safe_eq_na: `na("")` is true on TradingView):
    // the chart's own timeframe. 9ef3206b maps an option to a timeframe with a ternary chain ending
    // in `: na`; it asked for "NaN", got no data, and never traded (TradingView: 662 trades).
    const rawTf = unwrap(resolutionInput);
    let requested = rawTf === null || rawTf === undefined || (typeof rawTf === "number" && rawTf !== rawTf) ? "" : String(rawTf);
    let resolutionName = requested === "" ? String(ctx.resolution) : requested;
    const tfOnChart = ctx.asOnChart(path, "tf", resolutionName);
    if (tfOnChart !== resolutionName) requested = resolutionName = tfOnChart;
    // An unused request is dropped, so it does not shorten a lower timeframe's window either: TradingView probe
    // r2review-2026-12 f4b (BINANCE:BTCUSDT 1h, v3 to v6), `x = security(tickerid, period, close)` never read, then
    // `security(tickerid, "1", close)`: the "1" data starts 2026-10-17 (the 100,000-intrabar window), not 12-14.
    if (!unusedResult) ctx.noteChartTfRequest(symbolName, resolutionName);
    // The script running in a requested context (Context.runInContext) meets this
    // call there: the call that run is for hands its value back; any other is
    // requested from that context below.
    const key = `${path}|${symbolName}@${resolutionName}`;
    // TradingView counts a request once per distinct set of arguments, wherever it is called from
    // (capture 38c4937b32's author: requests of the chart symbol from 11 call sites "add no new unique
    // request"), so the expression's text (call-site ids removed) is the key, not the site.
    ctx.countUniqueRequest(`${symbolName}@${resolutionName}|${mode}|${gapsOn}|${String(expression).replace(/@L\d+:C\d+/g, "")}`);
    const own = ctx.contextRunSite(key, expression);
    if (own) return own.value;
    // Met in a requested context's run only because it reads `syminfo.*` / `timeframe.*` there, not because the
    // requested expression depends on it (Context.extraStatement, decided from the marks, so the same with slicing on
    // or off): TradingView never evaluates it, and nothing the run hands back reads its value. Evaluating it built a
    // requested context per run for nothing: in v1-v5 a `timeframe.period` site there asks for the chart's
    // timeframe (asOnChart), a lower one than the run's (PR #45 review: 3,000 bars 182 ms before that, 322 ms after).
    if (ctx.contextRun !== null && ctx.extraStatement) return NaN;

    // TradingView RE10061: "Invalid value of the 'timeframe' argument ('4H') in the 'security' function."
    // (captures: "4H", "M15", "15min", "1800" -- minutes above 1440 have no spelling).
    // Checked after the requested-context run's own site has answered: the site that run is for was asked
    // with the chart's arguments, whatever its timeframe argument reads in that context.
    // TradingView drops a request whose result is never used (the transpiler wraps it in `ctx.unusedRequest`): no error.
    if (requested !== "" && !unusedResult && !validTimeframe(requested)) {
        throw new Error(`Invalid value of the 'timeframe' argument ('${requested}') in the 'security' function.`);
    }

    const data = ctx.getSecurityData(symbolName, resolutionName, mode === "on");
    if (!data || data.length === 0) {
        ctx.requestSecurity(symbolName, resolutionName); // session layer will supply it, then re-run
        return NaN;
    }

    // One state per call site AND context. A v6 call in a loop, or with a
    // series string timeframe, reaches the same site with different contexts,
    // and each is its own series: TradingView's log has a loop over "5", "15"
    // and "60" return three different closes, where one shared state returned
    // the first context's value for all three.
    const st = ctx.getHtfState<HtfState>(key, () => ({
        // The sub-context inherits the profile — the HTF expression is the
        // same script, under the same language version — and reports the
        // requested timeframe and symbol.
        sub: ctx.securitySubContext(symbolName, resolutionName),
        done: -1,
        last: NaN,
    }));
    // Where the history starts depends on the other requests for this data set, which may not
    // have run yet on the first bar (see securityFirstBar), so it stays open until a bar is evaluated.
    // A timeframe below the chart's is an intrabar data set: TradingView keeps its last 100,000 bars, as for
    // request.security_lower_tf (captures: request.security(syminfo.tickerid, "1", ...) on a 1h chart is na
    // until 100,000 one-minute bars before the end).
    if (!st.begun) {
        const lowerTf = specSeconds(resolutionName) < specSeconds(String((ctx as any).main?.resolution ?? ctx.resolution));
        st.done = ctx.securityFirstBar(symbolName, resolutionName, calc_bars_count, "request.security", data, lowerTf) - 1;
        // In a requested-context run, a request that reads script variables constant within a context shares by their values.
        const keyed = (expression as any).__contextKey as (() => any[]) | undefined;
        const values = ctx.contextRun && (expression as any).__pure !== true && keyed ? contextValues(keyed) : null;
        if (ctx.main && (expression as any).__closed === true && (!ctx.contextRun || (expression as any).__pure === true || values !== null) && !ctx.is_realtime && nestedSharingOn() && ctx.sliceOf(expression) !== null) {
            // Asked the same way (same call path, symbol, timeframe, start, and run or in-place evaluation) from
            // another requested context, it reads nothing that context holds: one requested context serves all.
            // Evaluated in place in a requested-context run ("p"), it reads that run's script variables, so such a
            // request is shared only when it reads none that differ between runs (`__pure`).
            const sk = `${key}|${mode}|${gapsOn}|${st.done}|${ctx.contextRun ? "p" : "r"}${values !== null ? `|${values}` : ""}`;
            const root = ctx.main;
            let sh = root.sharedNested.get(sk);
            if (!sh) root.sharedNested.set(sk, sh = { sub: st.sub, values: new Map(), newest: -Infinity });
            st.shared = sh; st.sub = sh.sub;
        }
        if (!ctx.main && (expression as any).__inContext === true) ctx.joinRunGroup(st, symbolName, resolutionName, st.done, path, ctx.sliceOf(expression), ctx.markOf(expression));
    }

    const t = ctx.time;

    // How far into the HTF series the current chart bar may see.
    //
    //   off — only bars that have CLOSED: once the chart bar that ends
    //         it has (see `ends` below), in every version. The forming HTF bar is never
    //         evaluated, so historical values match what a live run would see.
    //
    //   on  — also the HTF bar the chart bar is INSIDE (data[j].time <= t),
    //         i.e. its close is visible before it happens. This is the
    //         repainting behaviour that was the default before v3.
    // A request for the chart's OWN series is not deferred. There is no higher
    // timeframe bar to wait for: the requested bar and the chart bar are the
    // same bar, and it closes when the chart bar does. Treating it as "still
    // forming" made `request.security(syminfo.tickerid, timeframe.period,
    // close)` return the PREVIOUS bar's close — a one-bar lag in the most basic
    // call there is. Host-supplied data keeps the closed-bar rule; see
    // `Context.isOwnChartSeries`.
    const sameContext = ctx.isOwnChartSeries(symbolName, resolutionName);

    // Every version: a requested bar has CLOSED once the chart bar that ends it
    // has: on a 1-minute chart the 5-minute close appears on the minute that ends
    // at the 5-minute boundary, as TradingView logs it (v6:
    // conformance/v6/golden/harness_v6_language; v5: harness_security_tf and
    // harness_security_cbc, where the hourly value steps on the last 5-minute bar
    // of the hour, bars 4475, 4487, ... and 11, 23, ...), not one bar later on the
    // first minute of the next five. No log shows the later bar, and the migration
    // guides document no difference between versions. The requested bar ends at the next one's
    // open, or at its own period's end when that is sooner or there is none.
    const clock = ctx.runsAroundTheClock();
    const chartClose = periodEnd(t, String(ctx.resolution), clock);
    // Renko and Line Break (chartTypes.ts). TradingView probes _probes/r4e9-2026-12 (BINANCE:BTCUSDT 1h; the
    // bricks a base bar adds carry its time plus 0, 1, 2 ... ms):
    //  - under lookahead_on a Renko brick or Line Break line is seen from the chart bar whose time is at or
    //    after its own: the base bar's chart bar sees its first brick, the next chart bar its last
    //    (b6 r_v1_close, r_v2_close, r_v3_open_la, r_v4_la1, r_v5_la, lb_v1_src);
    //  - under lookahead_off, in every version, once the next one has started by the chart bar's close
    //    (b6 r_v3_close, r_v4, r_v5, r_v6, lb_v3 to lb_v6; b8 v5: eleven expression forms; b9: tuples with
    //    time_close, bar_index, volume and time). One early run (b1 p01, 10:49 UTC+5:30) showed the first rule
    //    under lookahead_off; its exact copy rerun later (b9 s1_p01) showed the second.
    const chartType = (data as ChartTypeCandles).chartType;
    const renkoLe = chartType === "renko" && mode === "on";
    const ends = (j: number): number => {
        if (renkoLe) return data[j].time + 1;
        if (chartType) return j + 1 < data.length ? data[j + 1].time : Infinity;
        // The host's own close time for the bar if it gave one (a session's last bar
        // ends with the session), else the calendar's.
        const own = data[j].closeTime ?? periodEnd(data[j].time, resolutionName, clock);
        const next = j + 1 < data.length ? data[j + 1].time : NaN;
        return Number.isFinite(own) && Number.isFinite(next) ? Math.min(own, next) : (Number.isFinite(next) ? next : own);
    };

    const lowerTf = !sameContext && specSeconds(resolutionName) < specSeconds(String(ctx.resolution));

    // Read only by an expression marked `inContext` (Context.evalSecurityBar).
    const site = { key, path };
    // The requested bars that are last and last settled, for barstate inside the request (Context.securityTail).
    const root = ctx.main ?? ctx;
    let tail: { last: number; confirmed: number } | undefined;
    const lastT = root.datasetLastTime;
    if (sameContext && lastT != null) {
        // The chart's own bars, as far as they have run: the chart's flags on this bar.
        const settled = root.realtimeBars > 0
            ? root.datasetSize != null && root.currentBarIndex === root.lastConfirmedHistoryIndex
            : root.time === lastT;
        tail = { last: lastT, confirmed: settled ? root.time : NaN };
    } else if (!lowerTf && lastT != null && data.length > 0) {
        let k = data.length - 1;
        while (k >= 0 && data[k].time > lastT) k--;
        // Only a requested bar known to hold the chart's last bar.
        if (k >= 0 && ends(k) > lastT) tail = { last: data[k].time, confirmed: root.realtimeBars > 0 ? (k > 0 ? data[k - 1].time : NaN) : data[k].time };
    }
    // A history bar with a live bar to follow (`realtimeFollows`; `lastT` is the live bar's open).
    const liveFollows = !ctx.is_realtime && !ctx.load_pass && root.realtimeBars > 0 && lastT != null;
    while (st.done + 1 < data.length) {
        const j = st.done + 1;
        if (tail) st.sub.securityTail = tail;
        const visible = mode === "on" || sameContext || renkoLe
            ? data[j].time <= t
            : chartType ? ends(j) <= chartClose
            : Number.isFinite(chartClose)
                // v5+: a requested bar must have CLOSED by the chart bar's close, a
                // shorter one too (genuine lookahead_off, probes security-tf: a 15m
                // chart's 16:00 bar sees the 16:12 2m bar). v3/v4 have no evidence
                // and keep the older rule: a shorter bar is visible once it has
                // opened inside the chart bar, with its full values.
                ? (lowerTf && ctx.profile.version < 5 ? data[j].time < chartClose : ends(j) <= chartClose)
                : j + 1 < data.length && data[j + 1].time <= t;
        // On a REALTIME chart bar the forming requested bar is visible too, with the
        // values it has so far (TradingView capture, Market Matrix: on the live bar
        // request.security("D", close) with lookahead_off reads the live tick's close
        // and the daily context's barstate.islast is true). It stays provisional below.
        const formingLive = !visible && ctx.is_realtime && !lowerTf && data[j].time <= t;
        if (!visible && !formingLive) break;
        // On a LIVE chart bar, a requested bar that ends with it (or is still
        // forming under lookahead_on) may still change before the chart bar
        // does: the host keeps updating it. Evaluate it provisionally, rolled back
        // each tick like the main script, and commit it only once the chart bar
        // it ends on is over. Historical bars are never provisional.
        //
        // A LOWER timeframe on a live chart bar, v3 to v6: every intrabar the host has given inside the
        // chart bar is read, and only the newest one (the intrabar still forming at the tick) is provisional.
        // TradingView probes r2l-2026-12 p1/p2/p3 (BTCUSDT 1h, 15m requests): on the live bar
        // `security("15", close)` equals the live close, `volume` is the forming 15m bar's volume, and
        // `cum(1)` counts up to the forming intrabar, in v3, v4, v5 and v6, on the load pass too. v1 and
        // v2 read the chart bar's FIRST intrabar there (the same probes: close, volume and count of the
        // 22:00 15m bar on every tick), which is what stopping at the first intrabar gives.
        // The live bar's load pass reads as history (`is_realtime` false), but its forming intrabar is just as
        // unfinished: committed there, every later tick kept the load pass's close and volume, and the partial
        // bar stayed in the requested context's history (`sma(close, 3)` over it). TradingView probe
        // r2review-2026-12 f1 (v3 to v6): after the load frame, every realtime frame reads the forming 15m bar anew.
        const ltfLive = lowerTf && ctx.profile.version >= 3;
        const provisional = ltfLive
            ? (ctx.is_realtime || ctx.load_pass) && !(j + 1 < data.length && data[j + 1].time < chartClose)
            // The load pass too, for the same reason: committed there, the ticks after it never ran the requested bar
            // again and kept the load pass's close (4185265f: an EMA of the chart's own timeframe through
            // request.security on the live bar, TradingView's drawn on a tick after the load pass).
            : (ctx.is_realtime || ctx.load_pass) && ends(j) > t
                // On history with a live bar to follow, a requested bar seen early (lookahead_on) that holds the live
                // bar is still forming: the live bar is evaluated into it. Committed on history by one site of a run
                // group, the live bar ran it again on top of itself for another site of the group: a `k += 1` counter
                // read by request.security(tf, k) went up twice in that bar. TradingView probe r4e4-2026-12 fbk (v5,
                // v6, BTCUSDT 1h, live bar 02:00): with a lookahead_on request of `k[1]` beside it, the 2h, 3h and 4h
                // `k` on the live bar are each one more than at the previous one's close. A site with a context of
                // its own does not run that bar again, and is left as it was.
                || liveFollows && st.group !== undefined && ends(j) > lastT!;
        if (st.start === undefined) st.start = j;
        st.begun = true;
        if (st.shared && !provisional) {
            const sh = st.shared, at = data[j].time;
            if (sh.values.has(at)) st.last = sh.values.get(at);
            else if (at < sh.newest || sh.poisoned) {
                // Trimmed from the shared record and older than what it has run: it cannot run backwards. This reader
                // leaves it for a context of its own, which replays the bars it has read so far.
                st.shared = undefined;
                st.sub = ctx.securitySubContext(symbolName, resolutionName);
                for (let k = st.start ?? j; k < j; k++) ctx.evalSecurityBar(st.sub, data[k], expression, false, site, undefined, st);
                st.last = ctx.evalSecurityBar(st.sub, data[j], expression, provisional, site, st.group, st);
            } else {
                const root = ctx.main!;
                root.ranWithoutHit = false;
                st.last = ctx.evalSecurityBar(st.sub, data[j], expression, provisional, site, st.group, st);
                // The run did not reach the call and this context's own script variables answered: not for others.
                if (root.ranWithoutHit) { root.ranWithoutHit = false; sh.poisoned = true; }
                else {
                    sh.values.set(at, st.last);
                    sh.newest = at;
                    const { cap, keep } = nestedCap();
                    if (sh.values.size > cap) {
                        let drop = sh.values.size - keep;
                        for (const k of sh.values.keys()) { if (drop-- <= 0) break; sh.values.delete(k); }
                    }
                }
            }
        } else st.last = ctx.evalSecurityBar(st.sub, data[j], expression, provisional, site, st.group, st);
        st.newAt = ctx.currentBarIndex;
        if (provisional) break;
        st.done = j;
    }
    // barmerge.gaps_on: "requested data is merged with possible gaps (na values)" -- the value is
    // returned only on the chart bar where a new requested bar was evaluated, na on the others.
    // Keyed by bar, so a recalculation of the same bar (calc_on_order_fills) returns it again.
    if (gapsOn && st.newAt !== ctx.currentBarIndex) return gapValue(st.last);
    return st.last;
}

/** The na a gaps_on request returns between requested bars, shaped like its value (tuples element-wise). */
function gapValue(v: any): any {
    if (Array.isArray(v)) return v.map(gapValue);
    return typeof v === "number" ? NaN : typeof v === "boolean" ? false : null;
}
