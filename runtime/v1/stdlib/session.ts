/**
 * `session.*` — which trading session a bar belongs to, and where in it.
 *
 * Two constants and six per-bar booleans, quoted from the manual's Sessions
 * page:
 *
 *   session.regular   "Represents the regular trading session."
 *   session.extended  "Represents the extended trading session."
 *
 *   session.ismarket        "Is true when the bar belongs to regular trading
 *                            hours. On '1D' and above timeframes, this variable
 *                            is always true."
 *   session.ispremarket     "Is true when the bar belongs to the extended
 *                            session preceding regular trading hours."
 *   session.ispostmarket    "Is true when the bar belongs to the extended
 *                            session following regular trading hours."
 *   session.isfirstbar      "Is true if the current bar is the first bar of the
 *                            day's session, and false otherwise."
 *   session.islastbar       "Is true if the current bar is the last bar of the
 *                            day's session, and false otherwise."
 *   session.isfirstbar_regular  "Is true on the first regular session bar of
 *                            the day, false otherwise."
 *   session.islastbar_regular   "Is true on the last regular session bar of the
 *                            day, false otherwise."
 *
 * ── What this engine can and cannot know ────────────────────────────────────
 *
 * A session is a property of the EXCHANGE, and this engine is handed bars and
 * nothing else — no symbol metadata, no session hours, no holiday calendar. So
 * the extended-hours questions cannot be answered from the data, and the answer
 * given is the one that matches the data actually supplied:
 *
 *   ismarket      always true
 *   ispremarket   always false
 *   ispostmarket  always false
 *
 * which is EXACTLY right for a regular-hours dataset — the ordinary OHLCV feed
 * — and wrong for one that includes extended bars. It is stated here rather
 * than hidden because a script gating entries on `not session.ispremarket`
 * would take every bar under this engine and skip some on TradingView.
 *
 * Because of that, `isfirstbar_regular` and `islastbar_regular` are the same
 * facts as `isfirstbar` and `islastbar`: with no extended bars in the dataset,
 * the first bar of the day IS the first regular bar. They are separate entries
 * anyway, so the day a host supplies extended bars there is one place to fix.
 *
 * ── Day boundaries ──────────────────────────────────────────────────────────
 *
 * `opensDay` in ../sessions.ts owns where a day starts, and its header states
 * the convention. It is shared with `ta.vwap`, which restarts its accumulation
 * on the same boundary — the two must not drift apart.
 *
 * v5-only: the registry split in ./index.ts keeps the namespace out of the
 * v1–v4 views.
 */
import { Context } from "../context";
import { opensDay } from "../sessions";
import { periodEnd } from "../timeframes";
import { sessionCloseAfter } from "./time";

const DAY_MS = 86_400_000;

/**
 * Does the bar close the session day, on a symbol that trades around the clock? Its day is the
 * UTC calendar day (the one `opensDay` reads), so the last bar is the one whose close reaches the
 * next 00:00 UTC: 23:00 on 1h, 20:00 on 4h, 23:55 on 5m. TradingView knows the session's end in
 * advance, so this is true on the history bar and on the live one alike (probe r3m-2026-12/G:
 * BINANCE:BTCUSDT 1h and 4h, v5 and v6).
 */
function closesClockDay(ctx: Context): boolean {
    const t = Number(ctx.time);
    if (!Number.isFinite(t)) return false;
    const end = periodEnd(t, String(ctx.resolution), true);
    return Number.isFinite(end) && end >= (Math.floor(t / DAY_MS) + 1) * DAY_MS;
}

/**
 * Does the bar close the trading day, on a symbol with a session? Its close (the bar's end) reaches the end of
 * the session the bar trades in: the 15:30 New York bar on a NASDAQ:AAPL 1h chart (TradingView probe
 * r3m-2026-12/G on NASDAQ:AAPL 1h, v5 and v6, every day of 1,372 bars but the exchange's half days, which the
 * bars do not tell). False when the session has no hours to read ("regular", none given).
 */
function closesSession(ctx: Context): boolean {
    const t = Number(ctx.time);
    if (!Number.isFinite(t)) return false;
    const root: any = (ctx as any).main ?? ctx;
    const close = sessionCloseAfter(String(root.sessionSpec ?? ""), root.timezone, t);
    if (!Number.isFinite(close)) return false;
    const end = periodEnd(t, String(ctx.resolution), false);
    return Number.isFinite(end) && end >= close;
}

/**
 * Is the chart's timeframe intraday?
 *
 * Duplicated from ./chart.ts rather than imported: that module's `interval` is
 * a v1–v3 flat built-in, and importing a built-in from another built-in to ask
 * a question about the RUN would make the two files' registry entries look
 * related when they are not.
 */
function isIntraday(ctx: Context): boolean {
    const r = String(ctx.resolution).trim();
    const n = parseInt(r, 10);
    return Number.isFinite(n) && String(n) === r;
}

export const session = {
    // --- Constants ---------------------------------------------------------

    /** The regular trading session. */
    regular: "regular",

    /** The extended trading session. */
    extended: "extended",

    // --- Per-bar state -----------------------------------------------------

    /**
     * True when the bar belongs to regular trading hours.
     * @getter
     */
    ismarket: (_ctx: Context): boolean => true,

    /**
     * True when the bar belongs to the extended session BEFORE regular hours.
     * @getter
     */
    ispremarket: (_ctx: Context): boolean => false,

    /**
     * True when the bar belongs to the extended session AFTER regular hours.
     * @getter
     */
    ispostmarket: (_ctx: Context): boolean => false,

    /**
     * True on the first bar of the day's session.
     * @getter
     */
    isfirstbar: (ctx: Context): boolean => opensDay(ctx),

    /**
     * True on the first REGULAR-session bar of the day.
     * @getter
     */
    isfirstbar_regular: (ctx: Context): boolean => opensDay(ctx),

    /**
     * True on the last bar of the day's session.
     *
     * On "1D" and higher, one bar IS one session, so every bar is its session's last.
     *
     * Intraday, on a symbol that trades around the clock, the session day is the UTC calendar day and its
     * end is known in advance: the last bar is the one whose close reaches the next 00:00 UTC
     * (`closesClockDay`; TradingView probe r3m-2026-12/G). Other symbols' last bar is the one whose close
     * reaches the session's end (`closesSession`); with no session hours known it is `false`.
     * @getter
     */
    islastbar: (ctx: Context): boolean => !isIntraday(ctx) || (ctx.runsAroundTheClock() ? closesClockDay(ctx) : closesSession(ctx)),

    /**
     * True on the last REGULAR-session bar of the day. See `islastbar`.
     * @getter
     */
    islastbar_regular: (ctx: Context): boolean => !isIntraday(ctx) || (ctx.runsAroundTheClock() ? closesClockDay(ctx) : closesSession(ctx)),
};
