import { specSeconds, periodEnd as resolutionEnd, periodStart, periodStep } from "../timeframes";
import { Context } from "../context";
import { utcFromZoned, zonedFields, isValidZone, zoneErrorMessage } from "../zones";
import { PineRuntimeError } from "./errors";

/**
 * time.ts - Pine Script v2 Time Functions and Variables
 *
 * ── Every accessor below reads UTC, deliberately ────────────────────────────
 *
 * These previously used the LOCAL-timezone getters (`getFullYear`, `getDay`,
 * `getHours`, …), which made the engine's answers depend on the machine it ran
 * on AND contradicted the rest of the engine:
 *
 *   - `timestamp(y, m, d, …)` builds a UTC instant via Date.UTC
 *   - `time(resolution, session)` compares in UTC
 *   - the multi-timeframe resampler buckets by UTC day/week/month
 *
 * so `year(timestamp(2020, 1, 1))` returned 2019 anywhere west of Greenwich,
 * and `dayofweek()` was off by a day for half the world. Reading UTC throughout
 * makes the engine self-consistent and its output reproducible.
 *
 * This is NOT the same thing as matching TradingView exactly. TradingView
 * evaluates calendar values in the EXCHANGE's timezone, and this engine has no
 * exchange calendar. The supported way to model that is to feed bar timestamps
 * already shifted to the exchange timezone — which only works because these
 * accessors read UTC rather than the host's zone.
 */
const parts = {
    /**
     * Returns the year for the given timestamp.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The full year (e.g., 2026).
     */
    "year": (t: number): number => new Date(t).getUTCFullYear(),

    /**
     * Returns the month for the given timestamp.
     * In Pine Script, months are 1-indexed (January = 1, December = 12).
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The month of the year (1-12).
     */
    "month": (t: number): number => new Date(t).getUTCMonth() + 1,

    /**
     * Returns the ISO week of the year for the given timestamp.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The week number (1-53).
     */
    "weekofyear": (t: number): number => {
        const date = new Date(t);
        date.setUTCHours(0, 0, 0, 0);
        // Thursday in the current week decides the year.
        date.setUTCDate(date.getUTCDate() + 3 - (date.getUTCDay() + 6) % 7);
        // January 4 is always in week 1.
        const week1 = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
        // Adjust to Thursday in week 1 and count the weeks between.
        return 1 + Math.round(
            ((date.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getUTCDay() + 6) % 7) / 7,
        );
    },

    /**
     * Returns the day of the month for the given timestamp.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The day of the month (1-31).
     */
    "dayofmonth": (t: number): number => new Date(t).getUTCDate(),
    
    /**
     * Returns the day of the week for the given timestamp.
     * In Pine Script, Sunday is 1, Monday is 2, ..., Saturday is 7.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The day of the week (1-7).
     */
    "dayofweek": (t: number): number => new Date(t).getUTCDay() + 1,
    
    /**
     * Returns the hour for the given timestamp in 24-hour format.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The hour of the day (0-23).
     */
    "hour": (t: number): number => new Date(t).getUTCHours(),
    
    /**
     * Returns the minute for the given timestamp.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The minute of the hour (0-59).
     */
    "minute": (t: number): number => new Date(t).getUTCMinutes(),
    
    /**
     * Returns the second for the given timestamp.
     * @param {number} t - UNIX timestamp in milliseconds.
     * @returns {number} The second of the minute (0-59).
     */
    "second": (t: number): number => new Date(t).getUTCSeconds(),

};

// No `export default`. This file used to end `export default time;` back when
// `time` named the accessor map above. Renaming that map to `parts` — needed to
// free the bare "time" registry key for the `time(resolution, session)` function
// declared below — silently repointed the default export at that function
// instead. Nothing imported it (the generator reads NAMED exports), so it was
// dead rather than broken, but it read as if it exported the accessors.
//
// The map's own "time" entry went with it. Pine's bare `time` variable never
// reached it either: initializeSandbox binds `opsv2_time` straight to the
// Context series, so a bare `time` resolves there and only `time(...)` calls go
// through the registry.

/**
 * `timestamp(...)` — a UNIX timestamp in milliseconds, in all three spellings.
 *
 * SOURCING. TradingView's `v5-concepts-time-20` demonstrates every one, and
 * annotates each with the zone it is read in:
 *
 *     timestamp("2021-01-01")                          // "in the UTC+0 time zone"
 *     timestamp(2021, 1, 1, 0, 0)                      // "in the exchange time zone"
 *     timestamp("America/New_York", 2021, 1, 1, 0, 0)  // in the named zone
 *     timestamp("UTC0", 2021, 1, 1, 0, 0)              // in "UTC0" (UTC+0)
 *
 * ── What this used to be ────────────────────────────────────────────────────
 *
 * Only the middle one, and always in UTC. The date-STRING form returned
 * `Date.UTC(Number("2021-01-01"), …)` — NaN — so `input.time(timestamp(
 * "2021-01-01"))` was `na` and every plot gated on it drew nothing. The
 * timezone form had no parameter to bind to, so the zone was dropped and the
 * answer came back in UTC, silently off by up to half a day.
 *
 * Declared at top level, not as a member of the `time` object: Pine spells this
 * as a global `timestamp(...)`, and the registry generator only hoists top-level
 * exports to unprefixed keys. As an object member it generated
 * "time.timestamp", which no Pine source can reach.
 *
 * The parameters are named for BOTH shapes, because the keyword form has to
 * bind: `timestamp(timezone = "UTC+4", year = 2021, …)` and
 * `timestamp(year = 2021, …)` are the same function. Which shape a positional
 * call is in is decided by whether the first argument is a string.
 *
 * @returns {number} UNIX timestamp in milliseconds, or na.
 */
export function timestamp(
    ctx: Context,
    timezone?: any,
    year?: any,
    month?: any,
    day?: any,
    hour?: any,
    minute?: any,
    second?: any,
    dateString?: any,
): number {
    const u = (x: any) => (x !== null && x !== undefined && typeof x.valueOf === "function"
        ? x.valueOf() : x);
    const num = (x: any, fallback = 0) => {
        const v = Number(u(x));
        return Number.isFinite(v) ? v : fallback;
    };

    const first = u(timezone);
    const explicitString = u(dateString);

    // `timestamp("2021-01-01")` — a date string and nothing else. Parsed by the
    // platform, which handles the ISO and RFC forms the manual's examples use
    // ("2021-01-01", "3 Apr 2022 20:00 -0400"). A date-only ISO string is UTC
    // midnight, which is what the page's own comment says it should be.
    const asString = explicitString !== undefined ? explicitString
        : (typeof first === "string" && u(year) === undefined ? first : undefined);
    if (asString !== undefined) {
        const str = String(asString).trim();
        const d = new Date(str);
        const parsed = d.getTime();
        if (!Number.isFinite(parsed)) return NaN;
        // "If no time zone is provided, GMT+0 will be used" (the manual). The platform reads a date
        // WITH a time but no zone in the host's local zone (and a bare ISO date in UTC): re-read
        // those fields as UTC. TradingView, timestamp("2021-01-13:05:00") is 05:00 UTC (n1, a moon
        // cycle anchored on it marks its new moon at 08:42 UTC; the host's +05:30 put it at 14:12).
        const zoned = /(?:Z|GMT|UTC|[+-]\d{2}:?\d{2})\s*$/i.test(str) || /(?:GMT|UTC)\s*[+-]\d/i.test(str);
        if (zoned || /^\d{4}-\d{2}-\d{2}$/.test(str)) return parsed;
        return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
    }

    // A leading STRING is a time zone; otherwise the calendar fields start at
    // the first argument and the zone is the exchange's.
    const zoned = typeof first === "string";
    const zone = zoned ? String(first) : ctx.timezone;
    if (zoned && !isValidZone(zone)) throw new PineRuntimeError(zoneErrorMessage(zone, "timestamp"), ctx?.currentBarIndex ?? 0);
    const f = zoned
        ? [year, month, day, hour, minute, second]
        : [timezone, year, month, day, hour, minute];

    return utcFromZoned(
        num(f[0]), num(f[1], 1), num(f[2], 1), num(f[3]), num(f[4]), num(f[5]), zone,
    );
}

// --- The calendar accessors, in both of their spellings ---
//
// SOURCING. The manual's Time page, on the variables:
//
//   "The `year`, `month`, `weekofyear`, `dayofmonth`, `dayofweek`, `hour`,
//    `minute`, and `second` variables hold *calendar-based* 'int' values
//    calculated from the current bar's *opening time*, expressed in the
//    exchange time zone. These variables reference the same values that
//    calendar-based functions return when they use the default `timezone`
//    argument and `time` as the `time` argument."
//
// and on the functions: "functionName(time, timezone) -> series int", where
// `timezone` "determines the time zone of the returned value".
//
// One implementation serves both spellings, which is what that last sentence
// says: the VARIABLE is the FUNCTION called with the bar's own time.
//
// ── The failure this closes ─────────────────────────────────────────────────
//
// These were declared `year(t: number)` and carried no `@getter`, so a BARE
// read of one emitted the FUNCTION OBJECT rather than a number. `year > 2014`
// compared a function to an integer — false on every bar — and
//
//     if year > 2014
//         strategy.entry("LE", strategy.long)
//
// which is TradingView's own `v3-essential-strategies-13` on a dataset that
// spans 2015 to 2017, never entered. Fourteen of the manual's strategy
// examples were silent for exactly this reason, and 53 corpus scripts read one
// of these names bare. Nothing reported it: a built-in that exists is not an
// undeclared read, and comparing a function to a number is legal JavaScript.
//
// The zero-argument form `dayofmonth()` appears twice in the corpus and falls
// out of the same signature.
//
// Declared as functions rather than `const` aliases: the generator classifies
// an exported const as a VALUE, and the call path then refuses to invoke it
// ("'month' is a value, not a function"). Declared at top level rather than as
// members of `parts`: only top-level exports are hoisted to the unprefixed
// registry keys that Pine sources actually write.

/**
 * One accessor, for the bar's own opening time or an explicit one, in `zone`.
 *
 * `ctx.timezone` is the exchange's and defaults to "UTC" — see this file's
 * header on why every accessor reads UTC rather than the host's zone.
 */
function calendar(ctx: Context, field: keyof typeof parts, time: any, timezone: any): number {
    const u = (x: any) => (x !== null && x !== undefined && typeof x.valueOf === "function"
        ? x.valueOf() : x);
    const raw = u(time);
    const omitted = raw === undefined || raw === null;
    let at = omitted ? Number(ctx?.time) : Number(raw);
    if (!Number.isFinite(at)) {
        if (omitted) return NaN;
        // An explicit `na` time is Unix time 0 on TradingView, not na: on bar 0
        // `year(time[1])` is 1970, `month(time[1])` 1, `dayofweek(time[1])` 5
        // (Thursday), and `na(year(time[1]))` is false, at v1 to v6
        // (dev-docs/tv-parity/_probes/eqpnl/p_tna_v*.pine). So the common
        // `new_year = year(time) != year(time[1])` is TRUE on the first bar and
        // `new_month` (January vs epoch January) is false. A monthly-returns
        // table relies on it: its year accumulator resets on bar 0 and the year
        // row is pushed on the last bar; with na it stayed na and no row appeared.
        at = 0;
    }

    const zone = u(timezone);
    const named = zone === undefined || zone === null ? ctx?.timezone : String(zone);
    if (named !== ctx?.timezone && !isValidZone(named)) {
        throw new PineRuntimeError(zoneErrorMessage(named, field), ctx?.currentBarIndex ?? 0);
    }
    return parts[field](zonedFields(at, named));
}

/**
 * `year` / `year(time, timezone)` — the four-digit year.
 * @getter
 * @returns {series int} The year of `time` in `timezone`.
 */
export function year(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "year", time, timezone);
}

/**
 * `month` / `month(time, timezone)` — 1 for January, 12 for December.
 * @getter
 * @returns {series int} The month of `time` in `timezone`.
 */
export function month(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "month", time, timezone);
}

/**
 * `dayofmonth` / `dayofmonth(time, timezone)` — 1 to 31.
 * @getter
 * @returns {series int} The day of the month of `time` in `timezone`.
 */
export function dayofmonth(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "dayofmonth", time, timezone);
}

/**
 * `dayofweek` / `dayofweek(time, timezone)` — Sunday is 1, Saturday is 7.
 * @getter
 * @returns {series int} The day of the week of `time` in `timezone`.
 */
export function dayofweek(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "dayofweek", time, timezone);
}

/**
 * `hour` / `hour(time, timezone)` — 0 to 23.
 * @getter
 * @returns {series int} The hour of `time` in `timezone`.
 */
export function hour(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "hour", time, timezone);
}

/**
 * `minute` / `minute(time, timezone)` — 0 to 59.
 * @getter
 * @returns {series int} The minute of `time` in `timezone`.
 */
export function minute(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "minute", time, timezone);
}

/**
 * `second` / `second(time, timezone)` — 0 to 59.
 * @getter
 * @returns {series int} The second of `time` in `timezone`.
 */
export function second(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "second", time, timezone);
}

/**
 * `weekofyear` / `weekofyear(time, timezone)` — the ISO week, 1 to 53.
 * @getter
 * @returns {series int} The week of the year of `time` in `timezone`.
 */
export function weekofyear(ctx: Context, time?: any, timezone?: any): number {
    return calendar(ctx, "weekofyear", time, timezone);
}

// ─── time(resolution, session) ──────────────────────────────────────────────

/**
 * Parses a Pine session specification into minute-of-day ranges and a day mask.
 *
 * Format: `"HHMM-HHMM"`, optionally several ranges separated by commas, and
 * optionally a day mask after a colon where 1 = Sunday … 7 = Saturday:
 *
 *     "0930-1600"            regular US cash session
 *     "0930-1600:23456"      the same, weekdays only
 *     "1700-2400,0000-1600"  a session that spans midnight, written as two
 *
 * A range whose end is not after its start (e.g. "2100-0400") wraps midnight
 * and is treated as two ranges.
 */
function parseSession(spec: string): {
    ranges: Array<[number, number]>; days: Set<number> | null; wrapStarts: Set<number>;
    /** Per range: the session's open minute, and whether it is the evening or the post-midnight part of an overnight one. */
    kinds: Array<{ open: number; wrap: "evening" | "morning" | null }>;
} {
    const [rangePart, dayPart] = String(spec).split(":");
    const ranges: Array<[number, number]> = [];
    const kinds: Array<{ open: number; wrap: "evening" | "morning" | null }> = [];
    // Starts of ranges that wrap midnight: the evening part belongs to the NEXT day's session.
    const wrapStarts = new Set<number>();

    for (const chunk of rangePart.split(",")) {
        const m = /^\s*(\d{3,4})\s*-\s*(\d{3,4})\s*$/.exec(chunk);
        if (!m) continue;
        const toMin = (v: string) => {
            const n = v.padStart(4, "0");
            return parseInt(n.slice(0, 2), 10) * 60 + parseInt(n.slice(2), 10);
        };
        const start = toMin(m[1]);
        const end = toMin(m[2]);
        if (end > start) { ranges.push([start, end]); kinds.push({ open: start, wrap: null }); }
        else if (start === 0 && end === 0) { ranges.push([0, 1440]); kinds.push({ open: 0, wrap: null }); } // "0000-0000": all day
        else {
            ranges.push([start, 1440], [0, end]); wrapStarts.add(start); // wraps midnight
            kinds.push({ open: start, wrap: "evening" }, { open: start, wrap: "morning" });
        }
    }

    // No day list: every day for ONE range, Monday to Friday for a comma list. TradingView (probe r6 p3, v6,
    // BINANCE:BTCUSDT 1h): time("1", "0400-0700") and time(timeframe.period, "0400-0700") are in session on
    // Saturday and Sunday too, "0400-0700,0900-1300" with either timeframe on weekdays only, and
    // "0400-0700:1234567" every day (n75's session lines are na at weekends; n76's single range trades then).
    const chunks = rangePart.split(",").filter(c => /\d/.test(c)).length;
    const days = dayPart
        ? new Set(dayPart.trim().split("").map(Number).filter(n => n >= 1 && n <= 7))
        : chunks > 1 ? new Set([2, 3, 4, 5, 6]) : null;
    return { ranges, days, wrapStarts, kinds };
}

/**
 * `time(resolution)` / `time(resolution, session)`.
 *
 * With one argument, the current bar's UNIX time. With a session, the bar's
 * time when it falls INSIDE that session and `na` otherwise — which is how
 * pre-v4 scripts express "only trade the cash session".
 *
 * TIMEZONE. The session window, and its day mask, are evaluated in the
 * `timezone` argument when one is given, otherwise in the symbol's exchange
 * timezone (`ctx.timezone`, which a host sets with `Session.setChart`; "UTC"
 * until it does). Evidence: TradingView's Pine Logs for the ICT Silver Bullet
 * script (conformance/v5/parity/harness_ict_silver_bullet.BTCUSDT.5.csv) show
 * "0300-0400" in "America/New_York" opening at 07:00 UTC on 2026-10-05 (EDT,
 * UTC-4); evaluated in UTC it opened at 03:00. Daylight saving follows the
 * zone, so the same window opens at 08:00 UTC in winter. An unknown zone name
 * reads as UTC, as for `hour()` and the other calendar accessors.
 *
 * The `resolution` argument is accepted and ignored: honouring it means
 * re-aggregating the chart into that timeframe, which is the same missing
 * engine that blocks `heikinashi()`.
 *
 * ⚠ THE DEFAULT SESSION IS NOT APPLIED. Omitting `session` returns the bar
 * time unfiltered. TradingView instead applies the SYMBOL's session, and the
 * v4 → v5 guide records its literal fallback widening from `"23456"` (Mon-Fri)
 * to `"1234567"` (Sun-Sat) — a difference this engine therefore does not model.
 *
 * Applying either literal was tried and reverted. It needs the same exchange
 * calendar the timezone note above is missing, and Mon-Fri broke a published
 * script in the corpus outright: sunday.pine marks Sunday opens by testing
 * `dayofweek(time('D'))`, and a weekday mask makes that `na` on every bar it
 * exists to find. See the note in transpiler/common/profiles/index.ts.
 *
 * @returns {series float} The bar's UNIX time in ms, or na.
 */
export function time(
    ctx: any, _resolution?: any, session?: any,
    timezone?: any, bars_back?: any, timeframe_bars_back?: any,
): number {
    return timeOf(ctx, "time", _resolution, session, timezone, bars_back, timeframe_bars_back);
}

/** `time()`, for the function `fn` that was called (`time_close` reads its open here, and names itself in errors). */
function timeOf(
    ctx: any, fn: string, _resolution?: any, session?: any,
    timezone?: any, bars_back?: any, timeframe_bars_back?: any,
): number {
    const unwrap = (x: any) => (x != null && typeof x.valueOf === "function" ? x.valueOf() : x);
    // TradingView's order is (timeframe, session, timezone, bars_back,
    // timeframe_bars_back), and the last must stay last: put third, a v5
    // script's positional `timezone` was read as a bar offset and the result
    // was na on every bar. `timezone` places the SESSION window (below).
    // `bars_back` arrived in v5; earlier versions record it the same way.
    if ((ctx?.profile?.version ?? 1) < 5 && ctx?.keywordArguments?.has?.("bars_back")) {
        ctx.droppedArguments?.add?.("time(bars_back)");
    }
    // The overload `time(timeframe, bars_back, timeframe_bars_back)`: a NUMBER in `session`'s slot is
    // `bars_back` (a session is a string). jason5480/chrono_utils predicts the next bar with
    // `time(timeframe.period, -1 * offset_forward)`; read as a session it returned the current bar,
    // every date-window check failed and its three users never traded.
    if ((ctx?.profile?.version ?? 1) >= 5 && bars_back == null) {
        const s0 = unwrap(session);
        if (typeof s0 === "number" && Number.isFinite(s0)) {
            bars_back = s0; session = undefined;
            const z0 = unwrap(timezone);
            if (typeof z0 === "number" && timeframe_bars_back == null) { timeframe_bars_back = z0; timezone = undefined; }
        }
    }
    // The overload `time(timeframe, session, bars_back, timeframe_bars_back)`: a NUMBER in `timezone`'s slot
    // is `bars_back` (a zone is a string). TradingView probe fx1-2026-12/e3-tbb (v5, v6; BINANCE:BTCUSDT 1h):
    // time("", "", -1) - time is 60 minutes on every bar, time("", "", 1) - time is -60, and
    // time("240", "", -1) is the 4h period holding the NEXT bar. v4 rejects a number there at compile time.
    // `na` in the `timezone` slot is no bar offset. TradingView probe fx12r-2026-12 (BINANCE:BTCUSDT 1h, D and E):
    // time(timeframe.period, "", na) and time("240", "0930-1600", na) raise RE10134 on bar 0 in v5 and v6, and so
    // does time("240", "", na, 1) in v6; in v5 that one is time("240", "", 1) on every bar (the na zone is the default).
    // time_close the same (probe F), naming itself.
    if ((ctx?.profile?.version ?? 1) >= 5) {
        const z0 = unwrap(timezone);
        if (typeof z0 === "number" && Number.isNaN(z0)) {
            const b0 = unwrap(bars_back);
            if ((ctx?.profile?.version ?? 1) === 5 && typeof b0 === "number" && Number.isFinite(b0)) timezone = undefined;
            else {
                const s = unwrap(session);
                throw new PineRuntimeError(
                    `Incorrect value of the \`session\` parameter in the \`${fn}()\` function: "${s == null || (typeof s === "number" && Number.isNaN(s)) ? "" : String(s)}".`,
                    ctx?.currentBarIndex ?? 0);
            }
        }
    }
    if ((ctx?.profile?.version ?? 1) >= 5) {
        const z1 = unwrap(timezone);
        if (typeof z1 === "number" && Number.isFinite(z1)) {
            const b1 = unwrap(bars_back);
            if (typeof b1 === "number" && timeframe_bars_back == null) timeframe_bars_back = b1;
            if (bars_back == null || typeof b1 === "number") { bars_back = z1; timezone = undefined; }
        }
    }

    // `bars_back` (v5): "the timestamp from the bar N bars back", or for a
    // negative N the expected time of a future bar. Applied first; the
    // release notes say `timeframe_bars_back` then steps from its result.
    const barTime = barsBack(ctx, bars_back);
    if (!Number.isFinite(barTime)) return NaN;
    let t = barTime;

    // An empty timeframe is Pine's spelling of "the chart's".
    const chart = String(ctx?.resolution ?? "");
    const written = _resolution == null ? "" : String(unwrap(_resolution) ?? "");
    const spec = written.trim() === "" ? chart : written;

    // An explicit `timezone` makes the periods those of that zone's wall clock, for every unit
    // (TradingView probes vprobe-drawings-2026-12 tz2_v5/v6 and vprobe-drawings2-2026-12 tmz: at a
    // 22:00Z bar, time("60", "", "GMT+0530") is 21:30Z, "240" 18:30Z, and "W" in GMT+8 Monday 00:00
    // there, 12-20T16:00Z). From v4 on a zone that does not exist raises RE10133 even with no session.
    const zoneGiven = unwrap(timezone);
    const periodZone = zoneGiven != null && zoneGiven !== "" ? String(zoneGiven) : undefined;
    if (periodZone !== undefined && (ctx?.profile?.version ?? 1) >= 4
        && periodZone !== ctx?.timezone && !isValidZone(periodZone)) {
        throw new PineRuntimeError(zoneErrorMessage(periodZone, "time"), ctx?.currentBarIndex ?? 0);
    }
    // Whether a span under a day restarts at 00:00 (of the zone, when one is given): only on a symbol that runs around the clock.
    const clock = ctx?.runsAroundTheClock?.() ?? true;
    const zonedPeriods = periodZone !== undefined && (ctx?.profile?.version ?? 1) >= 4;

    const anchored = _resolution != null && !zonedPeriods && !clock && !sessionGiven(session)
        ? sessionBucketStart(ctx, barTime, spec, chart) : NaN;
    if (Number.isFinite(anchored)) {
        t = anchored;
    } else if (_resolution != null && alignsHere(ctx, barTime, spec, chart, zonedPeriods)) {
        // An unparseable timeframe — "1T", a range chart — leaves the bar's
        // time as it is. It never turns a valid time into na.
        if (zonedPeriods) {
            const wall = resolutionStart(zonedFields(barTime, periodZone), spec, clock);
            if (Number.isFinite(wall)) {
                const f = new Date(wall);
                t = utcFromZoned(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate(),
                    f.getUTCHours(), f.getUTCMinutes(), f.getUTCSeconds(), periodZone);
                // A wall-clock time that occurs twice (the hour the clocks go back) is read as its first
                // occurrence: for a span under a day the period holding the bar is the one that starts at
                // or after that, so the bar of the second occurrence opens its own period (TradingView
                // capture, a 1h chart: time("60", session, "America/New_York") at 2026-11-01T06:00Z is that bar).
                const span = specSeconds(spec) * 1000;
                if (span > 0 && span < 86400000 && t + span <= barTime) t += Math.floor((barTime - t) / span) * span;
            }
        } else {
            const aligned = resolutionStart(t, spec, clock);
            if (Number.isFinite(aligned)) t = aligned;
        }
    }

    // v6, October 2025: `timeframe_bars_back` — "the bar offset on the
    // `timeframe` argument's timeframe". It steps from the aligned start.
    if (timeframe_bars_back != null) {
        const steps = Number(unwrap(timeframe_bars_back));
        if (zonedPeriods && _resolution != null) {
            // The periods of the zone's wall clock, as above.
            const wall = stepTimeframeBars(zonedFields(barTime, periodZone), spec, steps, clock);
            if (!Number.isFinite(wall)) return NaN;
            const f = new Date(wall);
            t = utcFromZoned(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate(),
                f.getUTCHours(), f.getUTCMinutes(), f.getUTCSeconds(), periodZone);
        } else {
            t = stepTimeframeBars(barTime, spec, steps, clock);
        }
        if (!Number.isFinite(t)) return NaN;
    }

    if (session == null) return t;

    const parsed = parseSession(String(unwrap(session)));
    const { ranges } = parsed;
    if (ranges.length === 0) return t; // unparseable spec: do not silently filter
    // A session STRING written as one range without days ("0400-1500") is Monday to Friday before v5
    // (the v4 -> v5 guide's "23456" fallback; v5 widened it to every day). TradingView, [RS]Spot/Binary
    // Scalper (v2, BINANCE:BTCUSDT 1h, `time('1', '0400-1500')`): 425 trades, none on a Saturday or
    // Sunday; the engine had 180 more there. A comma list without days is Monday-Friday at every
    // version (parseSession). Only an explicit session argument: an omitted one is the symbol's session.
    const days = parsed.days ?? ((ctx?.profile?.version ?? 1) < 5 ? new Set([2, 3, 4, 5, 6]) : null);

    // The session is a filter on the BAR, whatever time is returned for it,
    // read on the wall clock of `timezone` (else the exchange's).
    const zoneArg = unwrap(timezone);
    const zone = zoneArg == null || zoneArg === "" ? ctx?.timezone : String(zoneArg);
    if (zone !== ctx?.timezone && !isValidZone(zone)) {
        throw new PineRuntimeError(zoneErrorMessage(zone, "time"), ctx?.currentBarIndex ?? 0);
    }
    const d = new Date(zonedFields(barTime, zone));
    const minuteOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();

    let rangeAt = ranges.findIndex(([a, b]) => minuteOfDay >= a && minuteOfDay < b);
    // Pine: 1 = Sunday. The evening part of an overnight session ("2300-0800") opens the NEXT day's session:
    // Sunday 23:00 trades in Monday's, Friday 23:00 in Saturday's. TradingView, Simple SMA Strategy Backtest
    // Part 5 (v4, "2300-0800", Monday-Friday by default): it enters at Monday 00:00 from a Sunday 23:00 session.
    const wallDay = rangeAt >= 0 && parsed.kinds[rangeAt].wrap === "evening" ? (d.getUTCDay() + 1) % 7 : d.getUTCDay();
    let inSession = rangeAt >= 0 && !(days && !days.has(wallDay + 1));
    // Within two days of a daylight-saving change the wall clock is not enough: the session is a span of instants.
    // A daily timeframe reads a close in the changing hour with the old offset (see dstSessionMembership).
    const specSec = _resolution != null && timeframe_bars_back == null ? specSeconds(spec) : NaN;
    const dailySpec = specSec >= 86400 && specSec < 7 * 86400;
    const nearChange = dstSessionMembership(parsed, days, zone, barTime, d, dailySpec);
    if (nearChange) { rangeAt = nearChange.rangeAt; inSession = nearChange.inSession; }
    const openNearChange = nearChange?.start;
    const range = rangeAt < 0 ? undefined : ranges[rangeAt];
    const kind = rangeAt < 0 ? undefined : parsed.kinds[rangeAt];

    // W / M with a session on an intraday chart: the open of the first session of the current week or month,
    // on EVERY bar (vprobe-open2 tw_v1..v6).
    const periodUnit = _resolution == null || timeframe_bars_back != null || specSeconds(chart) >= 86400
        ? null : /^\d*([WM])$/i.exec(spec.trim().replace(/\s+/g, ""));
    if (periodUnit) {
        const dayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        // An in-session bar counts toward its session's trading day, which for an overnight session is the day it ends.
        const effective = inSession && kind?.wrap === "evening" ? dayMs + 86_400_000 : dayMs;
        return periodSessionOpen(parsed, days, zone, barTime, effective, spec.trim());
    }

    if (!inSession) return NaN;
    // An intraday timeframe's buckets are anchored at the session's start, not on the clock grid
    // (TradingView probe t04, BINANCE:BTCUSDT 1h, 0930-1600 New York: the 10:00 bar is 09:30,
    // the 15:00 bar 14:30; with "30" the 10:00 bar is 10:00).
    const spanMin = specSec / 60;
    // The buckets run in elapsed time from the session's open instant: the morning part of an overnight session
    // counts from the previous evening's open, and a daylight-saving night is not a wall-clock hour longer or
    // shorter (probes _probes/r3a-2026-12/p12b, v4-v6: time("240", "1700-0200", "America/New_York") is 21:00Z on
    // the 21:00Z bar, 01:00Z on 01:00Z to 04:00Z and 05:00Z on 05:00Z; "2000-0400" over 2026-11-01 is 04:00Z on the
    // 06:00Z and 07:00Z bars, 08:00Z on 08:00Z).
    if (spanMin > 0 && spanMin < 1440) {
        const openDay = kind?.wrap === "morning" ? -1 : 0;
        const openMin = kind?.wrap === "morning" ? kind.open : range[0];
        // Away from a daylight-saving change (no `nearChange`) the offset is one from the open to the bar, so the
        // elapsed minutes are the wall clock's (the fallback below), without reading the open in the zone.
        const openAt = !nearChange ? NaN
            : openNearChange ?? utcFromZoned(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate() + openDay, Math.floor(openMin / 60), openMin % 60, 0, zone);
        const since = Number.isFinite(openAt) && openAt <= barTime ? Math.floor((barTime - openAt) / 60_000)
            : (kind?.wrap === "morning" ? minuteOfDay + 1440 - openMin : minuteOfDay - range[0]);
        const offset = since % spanMin;
        return barTime - offset * 60_000 - (barTime % 60_000);
    }
    // A daily timeframe with a session on an intraday chart is that day's session open (TradingView,
    // vprobe-open-2026-12 or_v1..v6: time('D', '0930-1100') on the 10:00 1h bar is 09:30).
    if (spanMin === 1440 && specSeconds(chart) < 86400) {
        // An overnight session counts toward the day it ends and returns its OPEN: Tue 07:00 is Mon 17:00's
        // session (vprobe-open2 tw_v1..v6).
        if (kind?.wrap === "morning") {
            return utcFromZoned(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate() - 1, Math.floor(kind.open / 60), kind.open % 60, 0, zone);
        }
        // The open on the wall clock, read in the zone: on a daylight-saving day the bar's own offset is not the
        // open's (probes _probes/r3a-2026-12/p12, v5 and v6: time("D", "0000-2359", "America/New_York") is
        // 2026-11-01T04:00Z all that day, 2026-03-08T05:00Z).
        return utcFromZoned(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(range![0] / 60), range![0] % 60, 0, zone);
    }
    return t;
}

/**
 * Session membership on the days around a daylight-saving change, as TradingView decides it; null elsewhere.
 *
 * Each trading day's session is the span of instants [S, E): its open on the wall clock of `zone` (the day before,
 * for an overnight session) and its close on the trading day. A wall time the clocks repeat (01:30 in November)
 * is its first occurrence, one they skip (02:30 in March) is read with the new offset. A close inside the hour
 * the old offset never reaches (02:00 to 02:59 local, in either direction) is read with the new offset, and the
 * open is then that close minus the wall-clock length. TradingView, BINANCE:BTCUSDT 1h, America/New_York and
 * America/Chicago (probes dev-docs/tv-parity/_probes/r3a-2026-12/p12, v3-v6, 2025-11-02, 2026-03-08, 2026-11-01):
 * "1700-0200" on 2026-11-01 is 22:00Z to 07:00Z (not 21:00Z), "0000-0200" 05:00Z to 07:00Z, "2000-0200" 01:00Z to
 * 07:00Z, while "1700-0300" is 21:00Z to 08:00Z and "0100-0300" 05:00Z to 08:00Z; on 2026-03-08 "1700-0200" is
 * 21:00Z to 06:00Z and "0200-0500" 06:00Z to 09:00Z.
 */
function dstSessionMembership(
    parsed: ReturnType<typeof parseSession>, days: Set<number> | null, zone: string | undefined,
    barTime: number, wall: Date, daily = false,
): { rangeAt: number; inSession: boolean; start?: number } | null {
    const DAY = 86_400_000;
    // Checked before any closure below is made: this runs per bar and per call, and is null on nearly every bar.
    if (!Number.isFinite(zonedFields(barTime, zone))
        || zonedFields(barTime - 2 * DAY, zone) - (barTime - 2 * DAY) === zonedFields(barTime + 2 * DAY, zone) - (barTime + 2 * DAY)) return null;
    const offsetAt = (t: number): number => zonedFields(t, zone) - t;
    const before = (naive: number) => offsetAt(naive - 1.5 * DAY), after = (naive: number) => offsetAt(naive + 1.5 * DAY);
    const toUtc = (naive: number): number => {
        const oB = before(naive), oA = after(naive);
        if (oB === oA) return naive - oB;
        const tA = naive - oB, tB = naive - oA;
        if (offsetAt(tA) === oB) return tA; // the first occurrence of a repeated time
        return tB; // a time after the change, or a skipped one: the new offset
    };
    // A close the clocks repeat is its second occurrence, unless it is the first minute repeated: "1700-0100" over
    // 2026-11-01 ends at 05:00Z (probes p12, v3-v6).
    const repeated = (naive: number): boolean => {
        const oB = before(naive), oA = after(naive);
        return oB !== oA && offsetAt(naive - oA) === oA && offsetAt(naive - oB) === oB;
    };
    const toUtcLate = (naive: number): number =>
        repeated(naive) && repeated(naive - 60_000) ? naive - after(naive) : toUtc(naive);
    // The close is in the hour the old offset never reaches.
    const closeAtChange = (naive: number): boolean => {
        const oB = before(naive), oA = after(naive);
        if (oB === oA) return false;
        const tA = naive - oB;
        return offsetAt(tA) !== oB && offsetAt(tA - Math.abs(oA - oB)) === oB;
    };
    const { ranges, kinds } = parsed;
    const wallMidnight = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
    const minuteOfDay = wall.getUTCHours() * 60 + wall.getUTCMinutes();
    for (let i = 0; i < kinds.length; i++) {
        const k = kinds[i];
        if (k.wrap === "morning") continue;
        const overnight = k.wrap === "evening";
        const open = ranges[i][0], close = overnight ? ranges[i + 1][1] : ranges[i][1];
        for (const shift of [-1, 0, 1]) {
            const day = wallMidnight + shift * DAY; // the trading day: the session's close is on it
            const naiveOpen = day + open * 60_000 - (overnight ? DAY : 0), naiveClose = day + close * 60_000;
            // time("D", session) keeps the old offset for such a close and its open as written (probes p12b, v4-v6:
            // "1700-0200" over 2026-11-01 is 21:00Z to 06:00Z, "0000-0200" 04:00Z to 06:00Z, Chicago's 22:00Z to 07:00Z).
            const changing = closeAtChange(naiveClose);
            // Intraday, only a close AT the change (02:00, the minute before it is not in that hour) moves the open
            // to close minus length; a later one (02:12, 02:30) keeps the open as written, and a close the clocks
            // repeat (01:30, 01:45; not 01:00) is its second occurrence (probes p12c, v4-v6, 2026-11-01: "0112-0212" is 05:12Z
            // to 07:12Z, "0030-0230" 04:30Z to 07:30Z, "0045-0145" 04:45Z to 06:45Z, "2330-0130" 03:30Z to 06:30Z,
            // while "0000-0200" stays 05:00Z to 07:00Z and "0100-0200" 06:00Z to 07:00Z).
            const atChange = changing && !closeAtChange(naiveClose - 60_000);
            const end = changing && daily ? naiveClose - before(naiveClose) : daily ? toUtc(naiveClose) : toUtcLate(naiveClose);
            const start = atChange && !daily ? end - (naiveClose - naiveOpen) : toUtc(naiveOpen);
            if (barTime < start || barTime >= end) continue;
            const weekday = new Date(day).getUTCDay();
            const at = overnight ? (minuteOfDay >= open ? i : i + 1) : i;
            return { rangeAt: at, inSession: !(days && !days.has(weekday + 1)), start };
        }
    }
    return { rangeAt: -1, inSession: false };
}

/**
 * `time("W" | "M", session)` on an intraday chart: the open of the first session of the current week or month,
 * held across the bars before the next period's first session has started, never na (TradingView,
 * vprobe-open2-2026-12 tw_v1..v6). `effective` is the wall-clock midnight of the bar's trading day. A session
 * belongs to the day it ends; `days` is the trading-day mask (1 = Sunday).
 */
function periodSessionOpen(
    parsed: ReturnType<typeof parseSession>, days: Set<number> | null, zone: string | undefined,
    barTime: number, effective: number, spec: string,
): number {
    const DAY = 86_400_000;
    const monthly = /M$/i.test(spec);
    const count = parseInt(/^\d*/.exec(spec)![0] || "1", 10) || 1;
    const shift = (start: number, n: number): number => {
        if (!monthly) return start + n * count * 7 * DAY;
        const m = new Date(start);
        return Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + n * count, 1);
    };
    // The first session whose trading day lies in the period starting at `start`, as an instant; NaN if none.
    const firstOpen = (start: number): number => {
        const end = shift(start, 1);
        for (let day = start; day < end; day += DAY) {
            if (days && !days.has(new Date(day).getUTCDay() + 1)) continue;
            let open = Infinity;
            for (const kind of parsed.kinds) {
                const date = new Date(day + (kind.wrap ? -DAY : 0));
                open = Math.min(open, utcFromZoned(
                    date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), Math.floor(kind.open / 60), kind.open % 60, 0, zone));
            }
            if (Number.isFinite(open)) return open;
        }
        return NaN;
    };
    const start = resolutionStart(effective, spec);
    if (!Number.isFinite(start)) return NaN;
    const open = firstOpen(start);
    // The new period's first session has not started yet: the previous period's value is still the answer.
    if (open <= barTime) return open;
    return firstOpen(shift(start, -1));
}

/**
 * The time of the bar `bars_back` bars from this one, on the chart's own
 * timeframe — this bar's when it is not given.
 *
 * A v5 parameter (honoured from v5; v1–v4 have no such argument). Past bars
 * are read from the bars actually seen, so a gap in the data is respected; a
 * future bar is the expected time, stepped forward one chart period at a time.
 */
function barsBack(ctx: any, bars_back: any): number {
    const unwrap = (x: any) => (x != null && typeof x.valueOf === "function" ? x.valueOf() : x);
    const now = Number(unwrap(ctx?.vars?.get?.("opsv2_time")) ?? NaN);
    const n = bars_back == null ? 0 : Math.trunc(Number(unwrap(bars_back)));
    if (n === 0 || !Number.isFinite(n) || (ctx?.profile?.version ?? 1) < 5) return now;
    if (n > 0) {
        const at = ctx?.barTimes?.[ctx.currentBarIndex - n];
        return typeof at === "number" ? at : NaN;
    }
    let t = now;
    for (let i = 0; i < -n && Number.isFinite(t); i++) t = resolutionEnd(t, String(ctx?.resolution ?? ""), ctx?.runsAroundTheClock?.() ?? true);
    return t;
}

/**
 * Does `time(spec)` align to the start of `spec`'s bar here?
 *
 * Only where TradingView's log shows it does. That log
 * (conformance/common/v5_gaps_golden.test.ts) is a 24/7 market on the UTC
 * calendar, the one case where a timeframe's bars and the UTC grid coincide.
 * So alignment needs all three:
 *
 *   - a timeframe HIGHER than the chart's: `time(timeframe.period)` is the
 *     bar's own open on every market, and rounding it moved a 09:15 IST
 *     hourly bar to 09:00;
 *   - an exchange timezone the host declares as UTC;
 *   - chart bars that sit on the UTC grid of their own timeframe — a US daily
 *     bar stamped 14:30Z does not, and is left alone.
 *
 * Anywhere else this engine keeps its earlier answer, the bar's own time,
 * rather than guess at an exchange's session anchor it is not told.
 */
function alignsHere(ctx: any, barTime: number, spec: string, chart: string, zoned = false): boolean {
    // An explicit zone shifts the periods of the chart's own timeframe too, in every version that has the argument.
    if (!zoned && !ctx?.profile?.defaults?.alignsTimeframe) return false;
    const want = specSeconds(spec), have = specSeconds(chart);
    if (zoned ? !(want >= have) : !(want > have)) return false;
    const tz = String(ctx?.timezone ?? "UTC").toUpperCase();
    if (tz !== "UTC" && tz !== "ETC/UTC" && tz !== "GMT" && tz !== "ETC/GMT") return false;
    return resolutionStart(barTime, chart) === barTime;
}


/** Was a session argument written (a non-empty string)? */
function sessionGiven(session: any): boolean {
    const s = session != null && typeof session.valueOf === "function" ? session.valueOf() : session;
    return typeof s === "string" && s.trim() !== "";
}

/**
 * `time(spec)` on a symbol with a session (one that does not run around the clock): the start of the
 * `spec` period holding `barTime`, where the periods of a trading day start at its session's open.
 * TradingView probe r4e8-2026-12/b2 (CME_MINI:ES1! 1h, session "1700-1600" America/Chicago, v1-v6 alike):
 * time("240") is 23:00, 03:00, 07:00, 11:00, 15:00, 19:00 UTC in winter (22:00, 02:00 ... in summer), the
 * last one short (19:00 to the 22:00 close); "120" and "180" step from the open the same way; time("D") is
 * the open of the trading day, 17:00 Chicago the evening before. A timeframe that is not above the chart's,
 * one over a day, a session with no hours, or a bar outside the session: NaN, and the caller keeps its rule.
 */
function sessionBucketStart(ctx: any, barTime: number, spec: string, chart: string): number {
    if (!ctx?.profile?.defaults?.alignsTimeframe) return NaN;
    if (!/^\d+$/.test(chart.trim())) return NaN;
    const daily = /^1?D$/i.test(spec.trim());
    if (!daily && !/^\d+$/.test(spec.trim())) return NaN;
    const want = specSeconds(spec), have = specSeconds(chart);
    if (!(want > have)) return NaN;
    const root = ctx?.main ?? ctx;
    const open = sessionOpenAtOrBefore(String(root?.sessionSpec ?? ""), root?.timezone, barTime);
    if (!Number.isFinite(open)) return NaN;
    const close = sessionCloseAfter(String(root?.sessionSpec ?? ""), root?.timezone, open);
    if (!(barTime < close)) return NaN;
    if (daily) return open;
    // The periods count the day's trading time, not the clock: with a lunch break they run on across it. TradingView
    // SSE:600519 30m and 1h, session "0930-1130,1300-1500" Asia/Shanghai, v1-v6 alike (probes r4rev-2026-12 g30, g60):
    // time("60") is 09:30, 10:30, 13:00, 14:00; "120" is 09:30, 13:00; "180" is 09:30 (to 14:00 with the lunch
    // break skipped), then 14:00; "240" is 09:30 for the whole day.
    const span = want * 1000;
    const parts = sessionIntervals(String(root?.sessionSpec ?? ""), root?.timezone, open, close);
    let done = 0;
    let offset = NaN;
    for (const [a, b] of parts) {
        if (barTime >= a && barTime < b) { offset = done + (barTime - a); break; }
        done += b - a;
    }
    if (!Number.isFinite(offset)) return open + Math.floor((barTime - open) / span) * span;
    const bucket = Math.floor(offset / span) * span;
    done = 0;
    for (const [a, b] of parts) {
        if (bucket < done + (b - a)) return a + (bucket - done);
        done += b - a;
    }
    return NaN;
}

/** The trading day's in-session stretches from `open` to `close`, in UTC, in order, touching ones merged. */
function sessionIntervals(spec: string, zone: string | undefined, open: number, close: number): Array<[number, number]> {
    const parsed = parseSession(spec);
    const DAY = 86_400_000;
    const local = new Date(zonedFields(open, zone));
    const day0 = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    const at = (day: number, min: number): number => {
        const d = new Date(day + Math.floor(min / 1440) * DAY);
        const m = min % 1440;
        return utcFromZoned(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(m / 60), m % 60, 0, zone);
    };
    const raw: Array<[number, number]> = [];
    for (let k = 0; k < 2; k++) {
        for (const [startMin, endMin] of parsed.ranges) {
            const a = Math.max(open, at(day0 + k * DAY, startMin)), b = Math.min(close, at(day0 + k * DAY, endMin));
            if (a < b) raw.push([a, b]);
        }
    }
    raw.sort((x, y) => x[0] - y[0]);
    const out: Array<[number, number]> = [];
    for (const r of raw) {
        const last = out[out.length - 1];
        if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
        else out.push([r[0], r[1]]);
    }
    return out;
}

/**
 * The open of the trading day holding `t`: the latest session open at or before it. A day opens with its
 * overnight range's evening part when the session has one, else with its first range. NaN for a spec with no
 * time ranges ("24x7", "regular").
 */
const sessionOpenAtOrBefore = (spec: string, zone: string | undefined, t: number): number => {
    const parsed = parseSession(spec);
    if (parsed.ranges.length === 0) return NaN;
    const DAY = 86_400_000;
    const evening = parsed.kinds.findIndex(k => k.wrap === "evening");
    const first = evening >= 0 ? evening : 0;
    const startMin = parsed.ranges[first][0];
    const local = new Date(zonedFields(t, zone));
    const day0 = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    for (let k = 0; k >= -4; k--) {
        const day = new Date(day0 + k * DAY);
        // The evening part opens the NEXT day's session: the day mask is that day's.
        const tradingDay = new Date(day.getTime() + (evening >= 0 ? DAY : 0));
        if (parsed.days && !parsed.days.has(tradingDay.getUTCDay() + 1)) continue;
        const at = utcFromZoned(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(startMin / 60), startMin % 60, 0, zone);
        if (at <= t) return at;
    }
    return NaN;
};

/**
 * The opening time of the `spec`-timeframe period containing `t`: the engine's one bucket rule
 * (`periodStart` in timeframes.ts, the one `timeframe.change` and `request.security` use).
 *
 * UTC-anchored, as everything in this file is. TradingView anchors intraday periods to the SESSION
 * start instead, which agrees with this for any period that divides an hour and for a session
 * opening on the hour (and, for a symbol that runs around the clock, whose session opens at 00:00 UTC,
 * for any span) — and differs, for example, for "240" on a 09:30 open.
 */
function resolutionStart(t: number, resolution: string, clock = true): number {
    return periodStart(t, String(resolution ?? ""), clock);
}

/**
 * `timeframe_bars_back` (v6, October 2025): the opening time of the period
 * `n` bars of the `resolution` timeframe away from the one containing `t`.
 * "Positive values go back in time; negative values give the expected time of
 * a future bar." The rule is `periodStep`'s, with TradingView's probes.
 */
function stepTimeframeBars(t: number, resolution: string, n: number, clock = true): number {
    if (!Number.isFinite(n)) return NaN;
    return periodStep(t, String(resolution ?? ""), Math.trunc(n), clock);
}

/**
 * `time_close(resolution, session, timezone)` — the bar's CLOSING time.
 *
 * Added in Pine v4. Where `time` is the instant a bar opened, this is the
 * instant it closes, which is what a script needs to place a drawing at the
 * right-hand edge of the current bar rather than its left.
 *
 * It is derived from the chart's resolution rather than read from the data,
 * because the closing time of the bar being evaluated is the OPENING time of a
 * bar that has not arrived yet — on the last bar there is no next bar to read.
 *
 * `session` filters exactly as it does for `time()`, in the same timezone
 * (the `timezone` argument, else the exchange's).
 *
 * Marked `@getter` because Pine documents it as "both a variable and a
 * function": bare `time_close` must read as the current bar's closing time,
 * while `time_close("D")` still resolves through the ordinary call path. `time`
 * itself does not need the tag only because the runtime binds an `opsv2_time`
 * SERIES into the sandbox for the bare form to find; there is no such series
 * here, and without the tag `plot(time_close)` plotted the function object,
 * which reads as `na`.
 *
 * @getter
 * @returns {series float} The bar's closing UNIX time in ms, or na.
 */
export function time_close(
    ctx: any, resolution?: any, session?: any,
    timezone?: any, bars_back?: any, timeframe_bars_back?: any,
): number {
    const open = timeOf(ctx, "time_close", resolution, session, timezone, bars_back, timeframe_bars_back);
    if (!Number.isFinite(open)) return NaN;

    const unwrap = (x: any) => (x != null && typeof x.valueOf === "function" ? x.valueOf() : x);
    // "" is the chart's timeframe, as in `time()`; read as a spec it was one
    // minute, and `time_close("")` on a daily chart was the open plus 60 s.
    const written = resolution == null ? "" : String(unwrap(resolution) ?? "");
    const spec = written.trim() === "" ? ctx?.resolution : written;
    const clock = ctx?.runsAroundTheClock?.() ?? true;
    const end = resolutionEnd(open, String(spec), clock);
    if (clock || !Number.isFinite(end)) return end;
    // A symbol with a session closes its daily bar where the session ends, not at the next day's open:
    // TradingView probes r3m-2026-12/G and G2 (NASDAQ:AAPL 1D, "0930-1600" America/New_York, v4-v6): time_close
    // and time_close("D") are 16:00 New York on every bar but the exchange's half days (13:00, not known from
    // the bars), where the engine gave the next day's 00:00.
    // The same on an intraday chart: the day's last bar closes with the session (probe G2 on NASDAQ:AAPL 1h,
    // v4-v6: the 15:30 New York bar closes at 16:00, not 16:30).
    if (!/^(1?D|\d+)$/i.test(String(spec).trim())) return end;
    const root = ctx?.main ?? ctx;
    const close = sessionCloseAfter(String(root?.sessionSpec ?? ""), root?.timezone, open);
    return Number.isFinite(close) && close < end ? close : end;
}

/**
 * The end of the trading day whose session runs at or after `t`: the last range end of the first local day,
 * from `t`'s own, holding a range that ends after `t`. A range that wraps midnight ends on the next day.
 * NaN for a spec with no time ranges ("24x7", "regular").
 */
// A const, not a function declaration: exported for session.ts, kept out of the Pine built-ins (metadata.ts).
export const sessionCloseAfter = (spec: string, zone: string | undefined, t: number): number => {
    const parsed = parseSession(spec);
    if (parsed.ranges.length === 0) return NaN;
    const DAY = 86_400_000;
    const local = new Date(zonedFields(t, zone));
    const day0 = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    for (let k = 0; k < 4; k++) {
        const day = new Date(day0 + k * DAY);
        if (parsed.days && !parsed.days.has(day.getUTCDay() + 1)) continue;
        let last = NaN;
        parsed.ranges.forEach(([, endMin], i) => {
            // The evening part of an overnight session goes on past midnight: its day ends with the morning part.
            if (parsed.kinds[i]?.wrap === "evening") return;
            const at = utcFromZoned(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(endMin / 60), endMin % 60, 0, zone);
            if (at > t && !(at <= last)) last = at;
        });
        if (Number.isFinite(last)) return last;
    }
    return NaN;
};

/**
 * `time_tradingday` — the start of the trading day the bar belongs to.
 *
 * Added in Pine v4 (February 2021): "the beginning time of the trading day the
 * current bar belongs to". The v5 manual states it as the 00:00 UTC start of
 * the last trading day in the bar's final session.
 *
 * With no exchange calendar this is UTC midnight of the bar's own day — exact
 * for a symbol whose session does not straddle midnight, and shifted for one
 * that does. Same limitation, and same remedy, as the rest of this file:
 * supply bar timestamps already shifted to the exchange timezone.
 *
 * @getter
 * @returns {series float} UNIX time of the trading day's start, in ms.
 */
export function time_tradingday(ctx: any): number {
    const t = Number(ctx?.time ?? NaN);
    if (!Number.isFinite(t)) return NaN;
    const d = new Date(t);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
