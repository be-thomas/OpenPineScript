/**
 * The trading day and trading week a moment belongs to, on the exchange's clock.
 *
 * Not in stdlib/, where every export becomes a Pine built-in.
 *
 * A symbol with a session counts days in its exchange's timezone, and an overnight session (CME's "1700-1600",
 * forex's "1700-1700", both America/...) opens the NEXT day's session at its evening start. A 24x7 symbol keeps the
 * UTC day and the UTC week (Monday 00:00), as TradingView does for crypto.
 */
import { utcFromZoned, zonedFields } from "./zones";

const DAY = 86_400_000;

/** The start minute of the session's overnight range ("1700-1600", "1700-1700"), or null when it has none. */
function overnightStart(sessionSpec: string): number | null {
    for (const m of String(sessionSpec ?? "").split(":")[0].matchAll(/(\d{2})(\d{2})-(\d{2})(\d{2})/g)) {
        const start = +m[1] * 60 + +m[2], end = +m[3] * 60 + +m[4];
        if (end <= start && !(start === 0 && end === 0)) return start;
    }
    return null;
}

/** The trading day holding `t`, as a day number (days since 1970-01-01 on the exchange's calendar). */
export function tradingDayNumber(t: number, sessionSpec: string, zone: string | undefined, aroundTheClock: boolean): number {
    if (aroundTheClock) return Math.floor(t / DAY);
    const local = zonedFields(t, zone);
    if (!Number.isFinite(local)) return Math.floor(t / DAY);
    const day = Math.floor(local / DAY);
    const start = overnightStart(sessionSpec);
    return start !== null && (local - day * DAY) / 60_000 >= start ? day + 1 : day;
}

/**
 * The moment the trading week holding `t` opens: Monday's trading day, which for an overnight session starts the
 * evening before (Sunday 17:00 New York for forex). 24x7: Monday 00:00 UTC. NaN when the zone cannot be read.
 */
export function tradingWeekStart(t: number, sessionSpec: string, zone: string | undefined, aroundTheClock: boolean): number {
    const day = tradingDayNumber(t, sessionSpec, zone, aroundTheClock);
    const monday = day - ((day + 3) % 7);   // day 0 (1970-01-01) was a Thursday
    if (aroundTheClock) return monday * DAY;
    const start = overnightStart(sessionSpec);
    const d = new Date((start !== null ? monday - 1 : monday) * DAY);
    const min = start ?? 0;
    return utcFromZoned(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(min / 60), min % 60, 0, zone);
}
