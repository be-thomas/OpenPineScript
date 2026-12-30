/**
 * Named time zones, without a time-zone database.
 *
 * `Intl.DateTimeFormat` already carries one, so the offset of a zone at a given
 * instant can be recovered by formatting that instant IN the zone and reading
 * the result back as if it were UTC: the difference is the offset. That handles
 * daylight saving without a table, because ICU already knows.
 *
 * Not in runtime/v1/stdlib/, where every exported name would become a Pine
 * built-in — see the header of ./timeframes.ts for the same reason.
 */

/**
 * One formatter per zone. Building an `Intl.DateTimeFormat` costs far more
 * than using one, and a script that reads `hour` or `time("..", tz)` does it
 * on every bar: on 110,000 bars it was 40% of the run.
 */
const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(zone: string): Intl.DateTimeFormat | null {
    let f = formatters.get(zone);
    if (f === undefined) {
        try {
            f = new Intl.DateTimeFormat("en-US", {
                timeZone: zone, hour12: false,
                year: "numeric", month: "2-digit", day: "2-digit",
                hour: "2-digit", minute: "2-digit", second: "2-digit",
            });
        } catch {
            f = null;   // an unknown zone
        }
        formatters.set(zone, f);
    }
    return f;
}

/** The fields an instant shows in `zone`, read back as if they were UTC. */
function formatAsIfUtc(ms: number, zone: string): number {
    try {
        const f = formatterFor(zone);
        if (!f) return ms;   // an unknown zone reads as UTC rather than as an error
        const parts = f.formatToParts(new Date(ms));
        const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
        // `hour12: false` renders midnight as 24 in some ICU versions.
        return Date.UTC(get("year"), get("month") - 1, get("day"),
                        get("hour") % 24, get("minute"), get("second"));
    } catch {
        return ms;
    }
}

/**
 * A zone's offset is constant between transitions, and every transition since
 * 1970 falls on a quarter-hour boundary of UTC. So the offset is read once per
 * quarter hour (at both ends, and cached only if they agree) and the rest of
 * that block is arithmetic. Anything else takes the formatter, as before.
 */
const BLOCK_MS = 15 * 60 * 1000;
const offsets = new Map<string, Map<number, number>>();

function asIfUtc(ms: number, zone: string): number {
    if (!(ms >= 0 && ms < 8.64e15 - BLOCK_MS) || !formatterFor(zone)) return formatAsIfUtc(ms, zone);

    let zoneOffsets = offsets.get(zone);
    if (!zoneOffsets) offsets.set(zone, zoneOffsets = new Map());
    const block = Math.floor(ms / BLOCK_MS);
    let offset = zoneOffsets.get(block);
    if (offset === undefined) {
        const start = block * BLOCK_MS, last = start + BLOCK_MS - 1000;
        const a = formatAsIfUtc(start, zone) - start;
        if (a !== formatAsIfUtc(last, zone) - last) return formatAsIfUtc(ms, zone);
        if (zoneOffsets.size > 200_000) zoneOffsets.clear();
        zoneOffsets.set(block, offset = a);
    }
    // The formatter reads whole seconds, so the fraction is dropped, as it was.
    return Math.floor(ms / 1000) * 1000 + offset;
}

/**
 * Pine's time zone spellings.
 *
 * "UTC" and "GMT" with an optional signed offset — `"UTC+4"`, `"UTC-5"`,
 * `"GMT+0530"` — alongside IANA names like `"America/New_York"`. ICU knows the
 * second kind and not the first, so the offset forms are read here.
 */
function fixedOffsetMinutes(zone: string): number | null {
    const m = /^(?:UTC|GMT)([+-])?(\d{1,2})?:?(\d{2})?$/i.exec(zone.trim());
    if (!m) return null;
    const sign = m[1] === "-" ? -1 : 1;
    const hours = m[2] === undefined ? 0 : Number(m[2]);
    // "UTC+0530" — four digits with no colon are hours and minutes.
    const rawMinutes = m[3] !== undefined ? Number(m[3]) : 0;
    return sign * (hours * 60 + rawMinutes);
}

/**
 * Spellings of UTC itself, which need no conversion at all. "Etc/UTC" is what
 * a host that follows the IANA database names UTC; left out of this fast path
 * it went through `Intl` on every call, and a script that calls `timestamp()`
 * or `time[j]` in a loop (the corpus's "Loop is too long" pages, 40M calls)
 * went from ~90 s to not finishing.
 */
function isUtc(zone: string | undefined): boolean {
    return !zone || /^(?:ETC\/)?(?:UTC|GMT|UCT|ZULU)$|^Z$/i.test(zone.trim());
}

/**
 * The UTC instant of a wall-clock reading in `zone`.
 *
 * The inverse of `asIfUtc`, and iterated once: the offset that applies is the
 * one at the ANSWER, not at the guess, and near a daylight-saving boundary
 * those differ by an hour. One correction is enough for every real zone.
 */
/** Date.UTC's arithmetic without its range limit (days from 1970-01-01 on the proleptic Gregorian calendar). */
function civilUtc(year: number, month: number, day: number, hour: number, minute: number, second: number): number {
    let y = year + Math.floor((month - 1) / 12);
    const m = (((month - 1) % 12) + 12) % 12 + 1;
    y -= m <= 2 ? 1 : 0;
    const era = Math.floor(y / 400);
    const yoe = y - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5);
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    const days = era * 146097 + doe - 719468 + (day - 1);
    return ((days * 24 + hour) * 60 + minute) * 60000 + second * 1000;
}

export function utcFromZoned(
    year: number, month: number, day: number,
    hour: number, minute: number, second: number,
    zone: string | undefined,
): number {
    let naive = Date.UTC(year, month - 1, day, hour, minute, second);
    // Past JavaScript's Date range (|t| > 8.64e15 ms, year 275760) Date.UTC is NaN; TradingView still
    // answers: `timestamp(77777777, 11, 15, 0, 0)` as a backtest stop date leaves every bar inside
    // the window (ed7a41ba / 1fe19645: 1338 and 825 trades). Count the days on the proleptic calendar.
    if (!Number.isFinite(naive) && [year, month, day, hour, minute, second].every(Number.isFinite)) {
        naive = civilUtc(year, month, day, hour, minute, second);
        if (isUtc(zone)) return naive;
        const fixed0 = fixedOffsetMinutes(zone);
        return fixed0 !== null ? naive - fixed0 * 60000 : naive;
    }
    if (isUtc(zone)) return naive;

    const fixed = fixedOffsetMinutes(zone);
    if (fixed !== null) return naive - fixed * 60000;

    let answer = naive - (asIfUtc(naive, zone) - naive);
    answer = naive - (asIfUtc(answer, zone) - answer);
    return answer;
}

/**
 * An instant re-expressed so its UTC fields ARE the wall clock in `zone`.
 *
 * The forward direction of `utcFromZoned`, and the one the calendar accessors
 * need: `hour(t, "America/New_York")` wants the hour a New York clock shows at
 * `t`, which is `new Date(zonedFields(t, "America/New_York")).getUTCHours()`.
 *
 * The result is NOT a real instant and must not be compared with one. It exists
 * to be read field by field.
 */
export function zonedFields(ms: number, zone: string | undefined): number {
    if (!Number.isFinite(ms)) return NaN;
    if (isUtc(zone)) return ms;

    // ICU knows "America/New_York" and not "UTC+4"; the offset forms are read
    // by the same parser `utcFromZoned` uses, so the two stay in step.
    const fixed = fixedOffsetMinutes(zone);
    if (fixed !== null) return ms + fixed * 60000;

    return asIfUtc(ms, zone);
}

/**
 * Is `zone` a spelling TradingView accepts? "UTC" / "GMT" with an optional
 * signed offset (`GMT+8`, `UTC-5`, `GMT+0530`, `UTC+5:30`), or an IANA name in
 * its own case (`America/New_York`). TradingView raises RE10133 for `gmt+8`,
 * `utc`, `+08:00`, `EST`, `asia/kolkata`, `Foo/Bar` and `""` (probe
 * vprobe-drawings-2026-12 tzbad_*, tzbadfn_*), where `Intl` would read most of
 * them or fall back to UTC.
 */
const validZones = new Map<string, boolean>();

const OFFSET_ZONE = /^(?:UTC|GMT)(?:[+-]\d{1,2}(?::?\d{2})?)?$/;

/**
 * The zone IDs without a slash that TradingView also accepts: Java's `ZoneId` names (the
 * tz database's backward-compatible and System V ones), in their own case. TradingView probe
 * fx1-2026-12/e3-tz (v6, and v4/v5 for CET and GB): `time()` and `hour()` take CET, EET,
 * EST5EDT, UCT, Universal, GMT0, Singapore, WET, GB, Japan, ROK, Zulu, Greenwich, MET and
 * NZ-CHAT with their tz database offsets, and raise RE10133 for `cet`, `EST`, `MST` and `HST`
 * (Java lists those three only as short IDs, not as zone IDs).
 */
const JAVA_SHORT_ZONES = new Set([
    "CET", "CST6CDT", "Cuba", "EET", "EST5EDT", "Egypt", "Eire", "GB", "GB-Eire", "GMT0", "Greenwich",
    "Hongkong", "Iceland", "Iran", "Israel", "Jamaica", "Japan", "Kwajalein", "Libya", "MET", "MST7MDT",
    "NZ", "NZ-CHAT", "Navajo", "PRC", "PST8PDT", "Poland", "Portugal", "ROC", "ROK", "Singapore", "Turkey",
    "UCT", "Universal", "W-SU", "WET", "Zulu",
]);

export function isValidZone(zone: string): boolean {
    let ok = validZones.get(zone);
    if (ok === undefined) {
        ok = OFFSET_ZONE.test(zone) || JAVA_SHORT_ZONES.has(zone) || isIanaName(zone);
        validZones.set(zone, ok);
    }
    return ok;
}

/** TradingView's RE10133 text for a zone `isValidZone` refuses, raised by the function that took it. */
export function zoneErrorMessage(zone: string, fn: string): string {
    return `Incorrect \`timezone\` value for the ${fn}() function: "${zone}". The value must be a string in either UTC/GMT notation `
        + `(e.g. "UTC-5", "GMT+0530") or an IANA time zone database name (e.g. "America/New_York").`;
}

function isIanaName(zone: string): boolean {
    if (!zone.includes("/")) return false;
    let resolved: string;
    try {
        resolved = new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone;
    } catch {
        return false;   // unknown zone
    }
    // ICU matches names without regard to case and reports the canonical one: the same
    // name in other letters (`asia/kolkata`, `AMERICA/NEW_YORK`) is not an IANA name.
    if (resolved === zone) return true;
    if (resolved.toLowerCase() === zone.toLowerCase()) return false;
    // An alias (`Etc/UTC` for `UTC`, `Asia/Kolkata` for `Asia/Calcutta`) keeps its own spelling.
    return /^[A-Z][a-z]+\/[A-Z]/.test(zone) || /^Etc\/[A-Z]/.test(zone);
}

/**
 * The name `z` / `zzzz` print for `zone`, as Java's SimpleDateFormat does
 * (probe vprobe-drawings-2026-12 fmtz_v5/v6). Fixed offsets are `GMT±HH:MM` at
 * both widths; "UTC" and "GMT" are Greenwich Mean Time; IANA zones use the
 * platform's long name and a short abbreviation (EST, IST) where there is one.
 */
export function zoneDisplayName(zone: string | undefined, ms: number, long: boolean): string {
    const fixed = zone === undefined ? 0 : OFFSET_ZONE.test(zone) ? fixedOffsetMinutes(zone) : null;
    if (fixed === 0) return long ? "Greenwich Mean Time" : "GMT";
    if (fixed !== null) {
        const a = Math.abs(fixed);
        return `GMT${fixed < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
    }
    try {
        const name = (style: "long" | "short") => new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: style })
            .formatToParts(new Date(ms)).find(p => p.type === "timeZoneName")?.value ?? "";
        if (long) return name("long");
        const short = name("short");
        // Java prints an abbreviation where the zone has one; ICU's English short names are
        // the American ones, and `GMT+5:30` for the rest.
        return /^[A-Z]{2,5}$/.test(short) ? short : (JAVA_ABBREVIATIONS[zone!] ?? short);
    } catch {
        return long ? "Greenwich Mean Time" : "GMT";
    }
}

const JAVA_ABBREVIATIONS: Record<string, string> = {
    "Asia/Kolkata": "IST", "Asia/Calcutta": "IST", "Asia/Tokyo": "JST", "Asia/Shanghai": "CST",
    "Asia/Hong_Kong": "HKT", "Asia/Singapore": "SGT", "Asia/Seoul": "KST", "Australia/Sydney": "AEDT",
    "Europe/London": "GMT", "Europe/Paris": "CET", "Europe/Berlin": "CET", "Europe/Madrid": "CET",
    "Europe/Rome": "CET", "Europe/Zurich": "CET", "Europe/Moscow": "MSK",
};
