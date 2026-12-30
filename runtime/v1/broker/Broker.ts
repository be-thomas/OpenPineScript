/**
 * The broker for Pine v1 to v5. TradingView's migration guides list no strategy
 * or broker change between those versions: to-pine-version-3 and -4 have none,
 * and to-pine-version-5 lists compile-time checks only (https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-3/,
 * .../to-pine-version-4/, .../to-pine-version-5/). It holds every rule
 * TradingView's own logs have shown, and V6Broker extends it, overriding only
 * what the v6 guide documents (https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-6/).
 *
 *   rule                                                    v1–v5            v6               status
 *   per-entry closed trades, first in first out             yes              yes (same)       log-verified (pyr0, pyr3: v5 and v6 identical)
 *   strategy.close(id) takes its qty off the position FIFO  yes              yes (same)       log-verified (pyr3 phase d)
 *   an opposite strategy.order closes the oldest entry      yes              yes (same)       log-verified (pyr0 phase c)
 *   process_orders_on_close fills at the placing bar close  yes              yes (same)       log-verified (pooc)
 *   close(immediately) fills at the bar close, after script yes              yes (same)       log-verified (pyr0 g2, g4)
 *   strategy.exit once per entry, qty_percent of opened     yes              yes (same)       log-verified (v5 release_notes_04, v6 golden)
 *   two ledgers: an id's quantity apart from the trades    yes              yes (same)       log-verified (exit_mix a; pyr3 d). from_entry / close(id) draw on the id, the fill takes the OLDEST trades
 *   relative exit levels from each trade's own fill price   yes              yes (same)       log-verified (exit_mix a, e; reentry b: two L fills, each its own target)
 *   an exit with no from_entry is one order per entry id    yes              yes (same)       log-verified (exit_mix c, d). Each id has its own qty and its own trail
 *   one exit unit per trade, re-armed when the id re-enters yes              yes (same)       log-verified (reentry a, 5m and 1D: xa fills again for the second A)
 *   a bar's exits fill in price-path order, oldest trade    yes              yes (same)       log-verified (reentry c1-c4: limit first when the open is nearer the high, stop first when nearer the low)
 *   exit() before its entry exists has no effect that call  yes              yes (same)       log-verified (exit_order d1/d2 on AAPL 5m; reentry a; release_notes_04)
 *   trailing stop with offset 0 holds at its activation    yes              yes (same)       log-verified (v5 and v6 release_notes_04: fills at 4285.58, 4286.08); a nonzero offset follows intrabar (v6 harness_v6_strategy), the same rule for all
 *   margin_long / margin_short                              0, no checks     100, entries blocked, shorts called   log-verified for the block (v6 release_notes_04 at 100K capital); margin calls doc-only (MG "Default margin percentage")
 *   strategy.exit absolute vs relative pairs                absolute wins    nearer level wins     doc-only (MG "strategy.exit() evaluates parameter pairs")
 *   9000 orders                                             runtime error    oldest trimmed   doc-only (MG "Excess orders are trimmed")
 *   `when` argument                                         accepted         compile error    doc-only (MG "Removal of when parameter")
 *   calc_bars_count (security, security_lower_tf)           no effect        no effect        log-verified (harness_security_cbc, v5): accepted, never limits history
 *   entry commission charged at the fill                    yes              yes (same)       log-verified on v6 (harness_v6_strategy), applied to all: the guides document no difference
 */
/**
 * runtime/v1/broker/Broker.ts
 *
 * The broker emulator, as a class so a Pine version can extend it.
 *
 * ── Why a class, when four versions needed no such thing ──────────────────
 *
 * TradingView did not change the broker across v1-v5. The v2->v3, v3->v4 and
 * v4->v5 migration guides document no change to order fills, trade
 * calculation or the emulator: every strategy delta in them is compile-time
 * API shape (`strategy.exit()` must have an effect, named constants
 * mandatory, `long` renamed to `direction`) or a general language rule, and
 * each is already handled in the transpiler or the registry.
 *
 * v6 is the first version where the EMULATOR itself differs. `strategy.exit()`
 * now evaluates its relative and absolute parameters as a pair and takes
 * whichever level is expected to trigger first, where v5 always took the
 * absolute one; and the 9000-order cap trims the oldest orders instead of
 * halting the script. The same orders produce different fills depending on the
 * `//@version` line, which is what a subclass is for.
 *
 * ── State stays on the Context, and that is deliberate ────────────────────
 *
 * `Context` snapshots broker state for live-tick re-evaluation and restores it
 * with `structuredClone` (`RuntimeSnapshot`, ../context.ts). `structuredClone`
 * does not preserve prototypes: cloning an instance would return a plain
 * object with no methods, and the next call on the restored broker would throw
 * — on the live path, which the ordinary suite does not exercise on every run.
 *
 * So this class is BEHAVIOUR and the context keeps the DATA. The accessors
 * below still read `(ctx as any)._pendingExits` and friends, which is exactly
 * what the snapshot already clones by name.
 */
import { barPath } from "./path";
import type { Context, OpenEntry } from "../context";
/**
 * ── The alias is an IMPORT, not a `const` ─────────────────────────────────
 *
 * `strategy.ts` imports `brokerFor` from this directory and this file imports
 * its constants back, so the two modules form a cycle. That is fine for
 * anything read inside a method — by then both modules are initialised — but
 * it is fatal for anything read while the module is still evaluating.
 *
 * `const DIR = direction;` was exactly that: when `strategy.ts` loads first it
 * pulls in this file before its own `export const direction` has run, so the
 * alias captured `undefined`, every direction comparison failed, and no order
 * ever filled. 95 tests caught it.
 *
 * `import { direction as DIR }` is a live binding instead of a snapshot: it
 * resolves when it is used, which is always inside a method.
 */
import { val } from "./val";
import { tradingDayNumber } from "../tradingDay";
import {
    commission, direction, direction as DIR, oca, equity, cash, percent_of_equity,
    type PendingExit, type ExitUnit, type PendingEntry, type RiskState, type MarketOrder,
} from "../stdlib/strategy";

/**
 * The key of a pending exit: an exit is a separate order for each (id, from_entry) pair, so
 * `strategy.exit("X", "A")` and `strategy.exit("X", "B")` keep their own levels
 * (TradingView, v3 to v6: probes vprobe-trades-2026-12/xreuse). "" as `from_entry` (every entry) is its own key.
 */
function exitKey(id: string, fromEntry: string): string {
    return `${id}\u0000${fromEntry}`;
}

/** An entry holding less than this is closed: below it a size is float noise. */
const ENTRY_EPS = 1e-10;

/** The most orders a strategy before v6 may fill, unless the host sets `Context.orderLimit` (TradingView's limit is per plan: 9000, or 3000 on the account the November 2026 captures ran on). */
const ORDER_LIMIT = 9000;

/**
 * Whether a `strategy.risk.*` type argument means a percentage. The script passes the constant
 * `strategy.percent_of_equity` ("strategy.percent_of_equity"); "percent" is the engine's own
 * default spelling. Anything else is cash.
 */
function isPercentType(type: unknown): boolean {
    return type === "percent" || type === percent_of_equity;
}

/**
 * How far along `points` (segment index plus the share of that segment) the price
 * first reaches `level`, rising to it when `up`, falling to it otherwise. 0 when
 * the first point is already there; Infinity when it is never reached.
 */
function pathReach(points: number[], level: number, up: boolean): number {
    if (Number.isNaN(level)) return Infinity;
    if (up ? points[0] >= level : points[0] <= level) return 0;
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (up ? (b > a && b >= level) : (b < a && b <= level)) return i - 1 + (level - a) / (b - a);
    }
    return Infinity;
}

/** What is left of the path `points` from position `at` on. */
function restOfPath(points: number[], at: number): number[] {
    const k = Math.min(Math.floor(at), points.length - 1);
    const f = at - k;
    const from = points[k] + (points[Math.min(k + 1, points.length - 1)] - points[k]) * f;
    return [from, ...points.slice(k + 1)];
}

/** A position on `restOfPath(points, from)`, as a position on `points`. */
function onWholePath(from: number, at: number): number {
    if (!Number.isFinite(at)) return at;
    const k = Math.floor(from), f0 = from - k;
    const j = Math.floor(at), f = at - j;
    return j === 0 ? k + f0 + f * (1 - f0) : k + j + f;
}

export class Broker {
    constructor(protected readonly ctx: Context) {}

    /**
     * The broker's order sequence: every placement or modification of a pending entry, every
     * `strategy.exit` call and every fill takes the next number. Orders that fill at the same price
     * on the same tick fill in this order (see processBarOrders). Kept on the context; only the order
     * of the numbers matters, so a rolled-back tick leaving gaps is harmless.
     */
    protected nextSeq(): number {
        const c = this.ctx as any;
        return (c._orderSeq = (c._orderSeq ?? 0) + 1);
    }

    protected getPendingExits(): Map<string, PendingExit> {
        const ctx = this.ctx;
        if (!(ctx as any)._pendingExits) {
            (ctx as any)._pendingExits = new Map<string, PendingExit>();
        }
        return (ctx as any)._pendingExits;
    }

    protected getPendingEntries(): Map<string, PendingEntry> {
        const ctx = this.ctx;
        if (!(ctx as any)._pendingEntries) {
            (ctx as any)._pendingEntries = new Map<string, PendingEntry>();
        }
        return (ctx as any)._pendingEntries;
    }

    getRiskState(): RiskState {
        const ctx = this.ctx;
        if (!(ctx as any)._riskState) {
            (ctx as any)._riskState = {
                max_intraday_loss: Number.NaN,
                max_intraday_loss_type: "cash",
                max_intraday_filled_orders: Infinity,
                max_drawdown: Number.NaN,
                max_drawdown_type: "percent",
                max_cons_loss_days: Infinity,
                max_position_size: Infinity,
                allow_entry_in: "all",

                start_equity: ctx.cash,
                peak_equity: ctx.cash,
                last_day: -1,
                daily_filled_orders: 0,
                cons_loss_days: 0,
                prev_day_equity: ctx.cash,
                last_settled_day: -1,
                is_halted: false
            } as RiskState;
        }
        return (ctx as any)._riskState;
    }

    protected syncRiskState(): RiskState {
        const ctx = this.ctx;
        const rs = this.getRiskState();
        const day = this.riskDay(ctx.time);

        if (day !== rs.last_day) {
            // Settle the previous day: check if it was a losing day
            if (rs.last_day !== -1) {
                // At the day's last close (Context.finalizeBar), not at this bar's, which has not happened yet when
                // the day is settled at its open. TradingView v6 (_probes/r2rev-2026-12): c6h (AAPL 1h, a long bought
                // at the close k days back, k = 1..14) and c6b (the same on 1D, 1W and 1M, k = 1..8) all match; with
                // this bar's close a D or M chart halted one bar early (5 of 8 on 1D). c6q: a long bought at a day's
                // last close with a 500 fee halted at the next open, so that close's fills and fees count.
                const eod_equity = rs.close_equity ?? equity(ctx);
                if (eod_equity < rs.prev_day_equity) {
                    rs.cons_loss_days++;
                } else {
                    rs.cons_loss_days = 0;
                }
                rs.prev_day_equity = eod_equity;
            }

            rs.last_day = day;
            // The day starts at its first bar's open, not at that bar's close (TradingView v3 to v6,
            // _probes/r2t-2026-12/mil2: a 1% loss reached on the day's first bar halted there).
            rs.start_equity = ctx.cash + ctx.openProfitAt(ctx.open);
            rs.daily_filled_orders = 0;
            if (!rs.halted_for_good) rs.is_halted = false;
        }

        // Track peak equity for max_drawdown
        const cur = this.drawdownEquity();
        if (cur > rs.peak_equity) rs.peak_equity = cur;

        return rs;
    }

    /**
     * The equity `strategy.risk.max_drawdown` measures: REALIZED equity (initial capital plus closed trades), in every
     * version. TradingView probes r2review-2026-12 f3dd (v2 to v6, BINANCE:BTCUSDT 1h, 2% of equity): a long held through
     * a 2.55% open-equity drawdown (2026-10-08 17:00) ran to its scheduled close, and the strategy stopped for good only
     * once a closed trade took the realized drawdown past 2% (10-09 21:00); the same 13 trades in every version. See
     * also V5Broker (_probes/risk-drawdown).
     * The open trade's entry fee is not a realized loss yet: `cash` paid it at the fill, so it is added back. TradingView
     * probes r2rev-2026-12/d8 (BINANCE:BTCUSDT 1h, max_drawdown(450, cash), 100 per order, three 0.0001 BTC longs held
     * 03:00 to 11:00): two closed trades left the realized drawdown at 400.02; the third entry's fee would have taken it
     * to 500.02, and the trade still ran to its 11:00 close (the strategy stopped once that close realized 600).
     */
    protected drawdownEquity(): number { return this.ctx.cash + this.ctx.openEntryCommission(); }

    /**
     * A risk rule's day (max_intraday_loss, max_intraday_filled_orders, the max_cons_loss_days settle and the
     * placement block): the symbol's TRADING day, counted as a day number. A 24x7 symbol's is the UTC calendar day.
     * One with a session takes the calendar day of its exchange's clock, and an overnight session (CME's
     * "1700-1600") counts its evening part as the next day. TradingView probes r2rev-2026-12/r7 (v2 to v6):
     * ASX:BHP 1h in daylight saving, where the session's first bar is 22:00 UTC the evening before, a
     * max_intraday_loss halt was lifted and a max_intraday_filled_orders count restarted at that 22:00 bar
     * (entries placed there filled at 23:00 every day); on the UTC day they would have waited for 00:00.
     */
    protected riskDay(time: number): number {
        const root: any = (this.ctx as any).main ?? this.ctx;
        return tradingDayNumber(time, root.sessionSpec, root.timezone, root.runsAroundTheClock());
    }

    /** Set while `fillMarketOrders` fills the queue at a bar's open (see `consLossHaltAtOpen`). */
    protected fillingOpenQueue = false;

    /**
     * `strategy.risk.max_cons_loss_days` reached at a new day's first bar: the position held is closed at its open
     * ("Close Position (Max consecutive loss days)"), pending orders are cancelled, and the strategy places no order
     * again; the market orders already queued for that open still fill, and what they open is never closed.
     * TradingView, v2 to v6 (_probes/r2review-2026-12): f3cl2, a long held across midnight after two losing days closed
     * at 2026-10-03 00:00's open under that name; f3cl, flat after two losing days, an entry placed at 10-02 23:00
     * opened at 10-03 00:00 and stayed open to the end (its strategy.close_all at 20:00 every day never filled).
     */
    protected consLossHaltAtOpen(rs: RiskState): void {
        if (rs.is_halted || !(rs.cons_loss_days >= rs.max_cons_loss_days)) return;
        rs.is_halted = true;
        rs.halted_for_good = true;
        rs.halt_keeps_position = true;
        rs.halt_open_bar = this.ctx.currentBarIndex;
        const name = "Close Position (Max consecutive loss days)";
        this.closeAt(name, this.ctx.open, name);
        this.getPendingEntries().clear();
        this.getPendingExits().clear();
    }

    protected checkRiskHalt(rs: RiskState): boolean {
        const ctx = this.ctx;
        if (rs.is_halted) return true;

        // 1. Max consecutive loss days (see consLossHaltAtOpen)
        if (rs.cons_loss_days >= rs.max_cons_loss_days) {
            rs.is_halted = true;
            rs.halted_for_good = true;
            rs.halt_keeps_position = true;
            return true;
        }

        // 2. Max drawdown (from peak equity)
        if (!Number.isNaN(rs.max_drawdown)) {
            const cur = this.drawdownEquity();
            if (isPercentType(rs.max_drawdown_type)) {
                const ddPct = rs.peak_equity > 0 ? ((rs.peak_equity - cur) / rs.peak_equity) * 100 : 0;
                if (ddPct >= rs.max_drawdown) {
                    rs.is_halted = true;
                    rs.halted_for_good = true;
                    return true;
                }
            } else {
                const ddCash = rs.peak_equity - cur;
                if (ddCash >= rs.max_drawdown) {
                    rs.is_halted = true;
                    rs.halted_for_good = true;
                    return true;
                }
            }
        }

        return false;
    }

    protected gated(when: any): boolean {
        if (when === undefined || when === null) return true;
        // `strategy.long` / `strategy.short` are the bools true / false before v4 (`strategy.entry`'s
        // second parameter was `long`). As a `when` they arrive as the engine's direction strings, which
        // `val` turned into NaN: `strategy.close("Buy", strategy.long)` never closed (7cd9d9f4, v3:
        // TradingView closes on every signal, 12 trades; the engine held the first long to the end).
        const raw = typeof when === "object" && typeof when.valueOf === "function" ? when.valueOf() : when;
        if (raw === "long") return true;
        if (raw === "short") return false;
        const v = val(when);
        if (v === null || v === undefined) return false;
        if (typeof v === "number") return !Number.isNaN(v) && v !== 0;
        return Boolean(v);
    }

    /**
     * The checks TradingView makes when the script PLACES an entry or order (runtime errors that stop
     * the script on that bar): RE10129 an empty strategy.order id (RE10131 "Entry id ..." for strategy.entry), RE10024 an explicit `qty` below 0 or above 1e12
     * (0 and na are not errors: 0 places nothing, na takes the default size; probe
     * dev-docs/tv-parity/_probes/errors-2026-12/qty-zero-na), RE10141 a percent-of-equity default
     * size while the equity is negative.
     */
    validatePlacement(fn: string, id: string, qty: any, when: any): void {
        if (!this.gated(when)) return;
        if (id === "") throw new Error(fn === "strategy.order" ? "Order id cannot be an empty string." : "Entry id cannot be an empty string.");
        const q = qty === undefined ? Number.NaN : val(qty);
        if (Number.isFinite(q) && (q < 0 || q > 1e12)) {
            throw new Error(`Invalid \`qty\` value (${q}) in the \`${fn}()\` call. Use a positive number less or equal to 1000000000000.`);
        }
        if (!Number.isFinite(q) && this.ctx.scriptMeta?.default_qty_type === percent_of_equity && equity(this.ctx) < 0) {
            throw new Error("Cannot create an order with negative quantity. Current qty_type is percent_of_equity and equity is less than 0.");
        }
    }

    order(
        id: string,
        dir: string,
        qty: any = undefined,
        limit: any = Number.NaN,
        stop: any = Number.NaN,
        oca_name: string = "",
        oca_type: string = oca.none,
        comment: string = "",
        when: any = undefined,
        alert_message: string = "",
        // Not a Pine parameter: true when `strategy.entry` hands a limit or stop
        // order here, which obeys `pyramiding`. `strategy.order` itself does not.
        obeysPyramiding: boolean = false,
    ): void {
        const ctx = this.ctx;
        if (!this.gated(when)) return;
        void alert_message;

        const lim = val(limit);
        const stp = val(stop);

        // If no limit/stop, it's a market order — execute immediately.
        if (Number.isNaN(lim) && Number.isNaN(stp)) {
            this.entry(id, dir, qty, Number.NaN, Number.NaN, oca_name, oca_type,
                       comment, undefined, "", undefined, false, !obeysPyramiding);
            return;
        }

        const entries = this.getPendingEntries();
        if (this.pastFilledOrderLimit()) { entries.delete(id); return; }
        const existing = entries.get(id);
        const buying = dir === direction.long;
        // `pyramiding` is judged when the script places a `strategy.entry` (see judgesPyramidingAtPlacement):
        // one placed while it is already full on its side is not a live order, and one it admitted fills later
        // whatever the position is by then.
        const judged = obeysPyramiding && this.judgesPyramidingAtPlacement();
        if (judged && this.pyramidingBlocksAtPlacement(buying)) {
            entries.delete(id);
            return;
        }
        const placedSize = this.entryFixedAtPlacement() ? this.positionAfterQueuedCloses() : ctx.position.size;
        const side = Math.sign(placedSize);
        const callQty = qty === undefined || Number.isNaN(val(qty)) ? undefined : val(qty);
        const sameOrder = !!existing && this.sameEntryOrder(existing, lim, stp, callQty, placedSize, equity(ctx), buying);
        // A call that creates (or re-creates) the order must be fundable at the placing bar's close; one that is not
        // places nothing and leaves an order already working as it was (see admitsAtPlacement).
        if (!sameOrder && !this.admitsAtPlacement(buying, callQty, lim, stp, !obeysPyramiding, placedSize)) return;
        entries.set(id, {
            id,
            dir,
            // `undefined` means "the strategy did not say", which `entry` reads as
            // "use the declared default size". `val(undefined)` is NaN, and NaN is
            // not `undefined`, so the default was skipped and the finite-quantity
            // guard then threw the order away: a limit or stop entry written
            // without an explicit size silently never filled. The market-order
            // path above passes `qty` through untouched, which is why only the
            // pending orders were affected.
            // na takes the default size, as an omitted qty does (probe _probes/errors-2026-12/qty-zero-na: qty=na filled 1).
            qty: qty === undefined || Number.isNaN(val(qty)) ? undefined : val(qty),
            limit: lim,
            stop: stp,
            placedBar: existing ? existing.placedBar : ctx.currentBarIndex,
            oca_name: oca_name || "",
            oca_type: oca_type || oca.none,
            ...(comment ? { comment } : {}),
            exempt: !obeysPyramiding,
            ...(judged ? { pyrOk: true } : {}),
            nets: obeysPyramiding && this.entryFixedAtPlacement() && side !== (buying ? -1 : 1),
            placedEquity: equity(ctx),
            placedClose: ctx.close,
            placedSize,
            placedAvg: ctx.position.avgPrice,
            ...this.withCreatedSeq(sameOrder ? existing : undefined),
            ...(existing?.triggered && Broker.sameLevels([existing.limit, existing.stop], [lim, stp]) ? { triggered: true } : {}),
        });
    }

    /**
     * A market `strategy.entry` called again with its id on the bar that queued it: the modified order is the size the
     * later call names, no longer the reversal the first call placed, and it nets against a position the other way as
     * `strategy.order` does. TradingView (_probes/r4e2-2026-12/dupentry): long 1, then `entry("S", short, qty=1)` twice
     * on one bar closes the long and opens nothing (D1, v1 to v6), where one call reverses to a short of 1 (D2); with
     * qty 2 then 3 (D3) the order is 3, so the long closes and 2 open short.
     */
    private modifiedMarketEntry(mo: MarketOrder): MarketOrder {
        return { ...mo, nets: true };
    }

    /**
     * The order sequence of a re-placed pending entry: its new `seq`, and the `createdSeq` of the order it modifies.
     */
    private withCreatedSeq(existing: PendingEntry | undefined): { seq: number; createdSeq: number } {
        const seq = this.nextSeq();
        return { seq, createdSeq: existing ? Broker.createdSeq(existing) : seq };
    }

    /**
     * When a pending order was created, in the broker's order sequence: its first call, not its latest. A stop entry
     * and an exit stop of the held trade reached at one price fill in the order the orders were CREATED, whatever the
     * order the script re-calls them in each bar. TradingView v1 to v6 (_probes/r4e2-2026-12/xorder, xorderD, rerun; both
     * called every bar, the entry first): an exit created two bars before the entry closes the long, then the entry
     * opens 2 (A); an entry created first reverses the long and the exit then opens another short of 1 (B), as when
     * both are created on one bar (C, call order decides).
     */
    static createdSeq(o: { seq?: number; createdSeq?: number }): number {
        return o.createdSeq ?? o.seq ?? 0;
    }

    /**
     * Whether a re-call leaves an order's price levels as they were. A call that moves them replaces the order with a
     * new one, created at that call: TradingView v5 (r6 exitov/01, tests/v5/runtime/exit_same_tick_tv.test.ts): an
     * exit created before the opposite stop entry but moved after it fills second; an entry placed flat and moved
     * after the exit fills second. v1 to v6 (_probes/r4e2-2026-12/xorderD): an entry placed flat at a far level and
     * moved before the exit is created fills first; xorderE: moved after it, second, whether or not it was re-called
     * in between; xorderG: an exit called before its trade fills, moved after the entry is created, fills second.
     */
    static sameLevels(was: number[], now: number[]): boolean {
        return was.every((x, i) => x === now[i] || (Number.isNaN(x) && Number.isNaN(now[i])));
    }

    /**
     * Whether a re-call of a pending entry leaves it the same order: its levels, and its quantity. The quantity counts
     * the position it reverses, and a default size is the one the call's equity gives at the order's level. A call
     * that changes either re-creates it (`withCreatedSeq`). TradingView v2 to v6 (_probes/r4e2-2026-12/xorderJ, stop entries
     * "up" and "dn" and exits re-called every bar at levels that do not change): J1, qty 1, a short stop placed while
     * flat and re-called after a long opened fills after that long's exit at one price (the reversal the call adds is
     * a new order); J2, 100% of equity, a long stop re-called while a short is open (its size following the equity)
     * fills after the short's exit, which was moved bars before.
     */
    private sameEntryOrder(existing: PendingEntry, lim: number, stp: number, qty: number | undefined, placedSize: number, placedEquity: number, buying: boolean): boolean {
        if (!Broker.sameLevels([existing.limit, existing.stop], [lim, stp])) return false;
        const reversed = (size: number | undefined) => size !== undefined && size !== 0 && (size > 0) !== buying ? Math.abs(size) : 0;
        if (reversed(existing.placedSize) !== reversed(placedSize)) return false;
        if (existing.qty !== qty && !(existing.qty === undefined && qty === undefined)) return false;
        if (qty !== undefined) return true;
        const at = Number.isFinite(stp) ? stp : lim;
        if (!Number.isFinite(at)) return true;
        const size = (eq: number | undefined) => this.floorToMinContract(this.defaultQty(at, eq, false, buying), true);
        return size(existing.placedEquity) === size(placedEquity);
    }

    /** An exit's price arguments as `sameLevels` compares them. */
    static exitLevels(e: PendingExit): number[] {
        return [e.limit, e.stop, e.profit, e.loss, e.trail_price, e.trail_points, e.trail_offset];
    }

    /**
     * A market `strategy.entry` placed against a position the other way, filling after a `strategy.close` queued before
     * it closed that position, fills whatever its margin at the fill price, and the margin call then takes what the
     * account cannot carry at that price. TradingView v4, v5 and v6, margin 100% (_probes/r4e2-2026-12/gapmA G2,
     * NASDAQ:AAPL 1D, 100% of equity): `close("S")` then `entry("L")` on one bar, the next open above the close the
     * long was sized at: the long of 559 fills at 182.09 and 16 are margin-called there. Placed flat (G1), the same
     * entry is refused. Only an entry the margin funds at the price it was placed at (the placing bar's close): one
     * that is too big even there is refused, and the close leaves the account flat (_probes/r4s2-2026-12/gapc,
     * BINANCE:BTCUSDT 1h, 1,000 of capital, v4 to v6: short 0.01, then `close("S")` and `entry("L", qty=0.1)` opens
     * nothing; with qty 0.012 the long fills).
     */
    protected fillsAfterClose(isLong: boolean, qty: number, sizingPrice: number | undefined, placedEquity: number | undefined): boolean {
        return this.admitClosedSince && sizingPrice !== undefined && this.admitsEntry(isLong, qty, sizingPrice, placedEquity);
    }

    /**
     * The position a pending `strategy.entry` placed now is sized against: the position with the closes this run
     * queued before it filled. TradingView, v3 to v6 (probe _probes/fx2-2026-12/revstop): long 2, then on one bar
     * `strategy.close("L")` (or `close_all()`, or `close("L", qty_percent = 100)`) and a short stop of 1: the short
     * opens 1, not 3, whether the stop fills at the open beside the close or later on the bar; with
     * `close("L", qty = 1)` the stop closes the other long and opens 1. A stop placed on an earlier bar keeps the
     * size it was placed with (84465540, see `processPendingOrders`). A queued market entry leaves it as it is.
     */
    protected positionAfterQueuedCloses(): number {
        const ctx = this.ctx;
        let size = ctx.position.size;
        for (const o of ctx.marketOrders as any[]) {
            if (o.kind !== "close") return ctx.position.size;
            if (size === 0) continue;
            if (o.entry === undefined) { size = 0; continue; }
            const held = Math.min(this.openQty(o.entry), Math.abs(size));
            const take = Number.isNaN(o.qty ?? Number.NaN) ? held : Math.min(held, o.qty);
            size -= Math.sign(size) * take;
        }
        return size;
    }

    /**
     * Whether `pyramiding` is judged when the script places a pending `strategy.entry`, counting the market entries
     * queued in the same run as filled, rather than when it fills. TradingView, v2 to v6, BINANCE:BTCUSDT 1h
     * (vprobe-tradesfix-2026-12/b1 ord0, pyramiding = 0, 173 cycles):
     *  - two long stops placed while flat: the sibling that the bar did not reach still fills on a LATER bar,
     *    after the first has filled and the position is full (E2: 8, 4, 2, 3 fills on the next four bars);
     *  - a long stop placed beside a market long that fills is never a live order: it does not fill later,
     *    not even when the position is flat again (F2: 0 fills of 173).
     */
    protected judgesPyramidingAtPlacement(): boolean { return false; }

    /**
     * Whether `pyramiding` refuses a pending entry placed now: the position the script sees, with the market
     * orders it queued earlier in this run filled (a `close_all` empties it, an entry adds its side, an entry the
     * other way reverses it; `strategy.order` is not bound by pyramiding and is left out).
     */
    protected pyramidingBlocksAtPlacement(isLong: boolean): boolean {
        const ctx = this.ctx;
        let side = Math.sign(ctx.position.size);
        let n = side === 0 ? 0 : this.pyramidCount();
        // The open trades' sizes, oldest first, for a queued `strategy.close(id)`: it sells the oldest trades, and the
        // ones it empties no longer count. TradingView v1 to v6 (_probes/r4s3-2026-12/b5 P1, pyramiding 2: long A and B,
        // then close("A") and a stop entry C on one bar; C fills beside B. P2, C placed before the close: refused);
        // 1ef11a6b, v3, pyramiding 4: close("OC1") of two trades, then a stop entry fills beside the two trades left.
        const sizes = side === 0 ? [] : (ctx.position.entries ?? []).map((t: any) => Math.abs(t.qty ?? t.size ?? 0));
        for (const o of ctx.marketOrders as any[]) {
            if (o.kind === "close") {
                if (o.entry === undefined && !o.atClose) { side = 0; n = 0; sizes.length = 0; }
                else if (o.entry !== undefined && !o.atClose && sizes.length === n && n > 0) {
                    let q = Number.isFinite(o.qty) ? o.qty : (o.placedHeld ?? 0);
                    while (q > ENTRY_EPS && sizes.length) {
                        if (sizes[0] <= q + ENTRY_EPS) { q -= sizes.shift()!; n--; }
                        else { sizes[0] -= q; q = 0; }
                    }
                    if (n === 0) side = 0;
                }
            } else if (!o.exempt) {
                const s = o.direction === direction.long ? 1 : -1;
                if (side === s) n++;
                else { side = s; n = 1; }
            }
        }
        const limit = Math.max(1, Number(ctx.scriptMeta?.pyramiding ?? 0) || 0);
        return side !== 0 && (side > 0) === isLong && n >= limit;
    }

    /** Set while an order `pyramiding` admitted at its placement fills (see `pyramidingBlocks`). */
    protected pyrFree = false;

    /**
     * Whether a pending `strategy.entry` (limit or stop) is judged when the script places it,
     * as TradingView does, rather than when it fills. TradingView, v4, BINANCE:BTCUSDT 1h
     * (dev-docs/tv-parity/_probes/two-entries):
     *  - placed while flat, a long stop and a short stop that both fill on one bar: the second
     *    only closes the first trade (an order of 1 against a position of 1), it does not reverse;
     *  - placed while short 1 (pyramiding 1), the short stop never fills, before or after the long
     *    stop reverses the position on the same bar; the long stop is a reversal of 2.
     * The engine sized and admitted each at its fill, so both turned into full reversals
     * (Monthly Returns in PineScript Strategies: an extra reversal on 2026-01-12, and every
     * trade after it drifted).
     */
    protected entryFixedAtPlacement(): boolean { return false; }

    /**
     * Whether a percent_of_equity entry is sized from `strategy.equity` when the script placed
     * it (divided by its fill price), rather than from the equity at the fill. TradingView: a
     * short stop placed on a bar closing at 78288.27 with equity 986637.30 fills at 77500 as
     * 6.3654 at v2, v3, v4, v5 and v6 alike (dev-docs/tv-parity/_probes/reversal-sizing, runs
     * p_stopsize_v2, p_stopsize_v3, ss4-ss6). Overridden in V2Broker; later versions inherit.
     */
    protected sizesFromPlacedEquity(): boolean { return false; }

    /**
     * Fills the queued market orders at `price`: the open of the bar after the
     * one that placed them, or with `process_orders_on_close` the close of the
     * bar that did (see `Context.finalizeBar`).
     */
    protected sizingRateTime: number | undefined = undefined;
    /** The position the current fill pass started with: same-pass fills do not count as held margin (see V4Broker.admitsEntry). */
    protected admitPassStart: { size: number; avgPrice: number } | undefined = undefined;
    /** The position a market `strategy.order` was placed on, while it fills (see V4Broker.admitsEntry). */
    protected admitPlaced: { size: number; avg: number } | undefined = undefined;
    /**
     * While a market `strategy.entry` placed flat (or on its own side) fills against a position the other way that
     * opened after it was placed: that position's size. Its margin is not freed for the entry (see V4Broker.admitsEntry),
     * and an entry refused for it does nothing.
     */
    protected admitOpposedSince: number | undefined = undefined;
    /**
     * While a market `strategy.entry` placed against a position the other way fills after a close queued before it made
     * the account flat: the margin cannot refuse it (see `fillsAfterClose`).
     */
    protected admitClosedSince = false;
    /** While a pending stop or limit entry placed flat or on its own side fills (see the size-0 rule in `entry`). */
    protected zeroPlacedFlat = false;
    /**
     * Set while a flat reversal fills (Broker's stop/limit entries): the quantity the margin is judged on instead of
     * the order's whole size (its own size; 0 for the reversing part alone), against the equity at the fill.
     */
    protected admitQty: number | undefined = undefined;
    /** Set when `entry` refuses an order because the margin cannot fund it (see the flat-reversal rule in processBarOrders). */
    protected refusedForMargin = false;
    /** the shares of one reversal order's cash_per_order fee (closing part, opening part). */
    protected cpoOrderShare: number | undefined = undefined;
    protected cpoOpenShare: number | undefined = undefined;

    /** Runs `fill` with the bar's path position named (`Context.fillPos`): where on the path its fills happen. */
    protected atPos<T>(pos: number, fill: () => T): T {
        const ctx = this.ctx;
        const held = ctx.fillAt;
        ctx.fillAt = Number.isFinite(pos) ? pos : 0;
        try { return fill(); } finally { ctx.fillAt = held; }
    }

    /** The cash before the open's market fills, for `max_intraday_loss` on that bar (see `riskGate`). */
    private cashBeforeOpenFills: { bar: number; cash: number } | undefined;

    fillMarketOrders(price: number = this.ctx.open): void {
        const ctx = this.ctx;
        const queue = ctx.marketOrders;
        if (queue.length === 0) return;
        ctx.marketOrders = [];
        if (price === ctx.open && Number.isFinite(this.getRiskState().max_cons_loss_days)) {
            const rs = this.syncRiskState();
            this.consLossHaltAtOpen(rs);
            // Halted for good at an earlier open: nothing fills again, closes included (f3cl: the open long stays).
            if (rs.halted_for_good && rs.halt_keeps_position && rs.halt_open_bar !== ctx.currentBarIndex) return;
        }
        if (price === ctx.open) this.cashBeforeOpenFills = { bar: ctx.currentBarIndex, cash: ctx.cash };
        this.fillingOpenQueue = price === ctx.open;

        this.admitPassStart = { size: ctx.position.size, avgPrice: ctx.position.avgPrice };
        try {
        for (const o of queue) {
            if (o.kind === "entry") {
                // a cash / percent-of-equity size converts at the rate of the bar that PLACED it
                this.sizingRateTime = o.placedTime;
                const held = o.exempt ? this.heldByTrade() : undefined;
                const sizeBefore = ctx.position.size;
                // strategy.order is admitted against the position it was placed on (same-bar orders do not see each other)
                this.admitPlaced = o.exempt === true && o.placedSize !== undefined ? { size: o.placedSize, avg: (o as any).placedAvg } : undefined;
                const buys = o.direction === direction.long;
                this.admitOpposedSince = o.exempt !== true && o.placedSize !== undefined && (o.placedSize === 0 || (o.placedSize > 0) === buys)
                    && ctx.position.size !== 0 && (ctx.position.size > 0) !== buys ? Math.abs(ctx.position.size) : undefined;
                this.admitClosedSince = o.exempt !== true && !!o.placedSize && (o.placedSize > 0) !== buys && ctx.position.size === 0;
                try {
                this.entry(o.id, o.direction!, o.qty, Number.NaN, Number.NaN,
                      "", oca.none, o.comment ?? "", undefined, "", price, false, o.exempt,
                      this.sizingPriceFor(o.placedClose), o.nets === true, o.placedEquity);
                } finally { this.sizingRateTime = undefined; this.admitPlaced = undefined; this.admitOpposedSince = undefined; this.admitClosedSince = false; }
                if (held && sizeBefore !== 0 && ctx.position.size !== sizeBefore) this.reshapeExitsAfterOrder(o.seq ?? 0, price, sizeBefore, held);
            } else {
                const held = this.getPendingExits().size > 0 ? this.heldByTrade() : undefined;
                const sizeBefore = ctx.position.size;
                this.fillClose(o, price);
                if (ctx.position.size !== sizeBefore) this.countFilledClose();
                if (held && sizeBefore !== 0 && ctx.position.size !== sizeBefore) this.reshapeExitsAfterOrder(o.seq ?? 0, price, sizeBefore, held);
            }
        }
        } finally { this.admitPassStart = undefined; this.fillingOpenQueue = false; }
    }

    /**
     * A filled `strategy.close` / `close_all` is one of the day's filled orders for `strategy.risk.max_intraday_filled_orders`.
     * TradingView v1 to v6 (_probes/r4e2-2026-12/mifo M1): with a limit of 2, a long filled at 02:00 and closed by
     * `strategy.close` at 04:00 leaves no room for the day's second entry; the engine counted only the entry.
     */
    private countFilledClose(): void {
        const rs = this.syncRiskState();
        if (++rs.daily_filled_orders >= rs.max_intraday_filled_orders) this.filledOrderLimitReached();
    }

    /** What each open trade holds now, by trade uid. */
    protected heldByTrade(): Map<string, number> {
        return new Map((this.ctx.position.entries ?? []).map(t => [t.uid!, t.qty] as [string, number]));
    }

    /**
     * A `strategy.order` (or a `strategy.close` of one entry id) against the position and a `strategy.exit` on one bar
     * (TradingView, v1 to v6, with and without process_orders_on_close: probes vprobe-trades-2026-12/scale3 and scale4,
     * 24 cycles of long 1, 2 and 4, and vprobe-open2-2026-12/B sc5 and sc6): the order fills first, oldest trade first,
     * then the exit's units, one per trade, each selling oldest trades first whatever their own id.
     *  - exit called BEFORE the order: each unit is re-sized to what its own trade holds after the fill and a unit left at
     *    nothing is dropped. The trade the order cut partly moves to the END of the queue, its unit too, even if the
     *    unit's own size did not change. The units add up to the position: no reversal. A unit still sells after its own
     *    trade is gone.
     *  - exit called AFTER the order: each unit keeps what its trade held when it was called, capped once by the position the
     *    order left. Units fire although their trades are closed, and what is sold beyond the position opens a trade
     *    the other way, one per unit, named by the exit id. An order that flattened the position leaves the exit nothing.
     *  - a `qty` / `qty_percent` exit: the same, with each unit's size the call's (`exitCallQty`: min(qty, what its trade
     *    held), or that share of it) in place of what its trade held.
     *  - an exit that is NOT breached when the order fills: the call order does not matter, it is the "before" rule
     *    (units re-sized to their trades' remaining size, the cut ones last, no reversal), and the sizes stay on the
     *    units (`resizedQty`) for the bar the exit is hit on, until the script calls the exit again.
     * Not probed, so left as they were: a `strategy.close_all` / `strategy.entry` as the market order; a trail.
     */
    protected reshapeExitsAfterOrder(orderSeq: number, price: number, sizeBefore: number, held: Map<string, number>): void {
        const ctx = this.ctx;
        const exits = this.getPendingExits();
        if (ctx.position.size === 0 || exits.size === 0) return;
        const wasLong = sizeBefore > 0;
        if ((ctx.position.size > 0) !== wasLong) return;
        const cap = Math.abs(ctx.position.size);
        const now = this.heldByTrade();
        const tick = ctx.mintick > 0 ? ctx.mintick : 0.01;
        const s = wasLong ? 1 : -1;
        for (const [key, exit] of [...exits]) {
            if (!Number.isNaN(exit.trail_price) || !Number.isNaN(exit.trail_points)) continue;
            const after = (exit.seq ?? 0) > orderSeq;
            const cut: ExitUnit[] = [];
            const rest: ExitUnit[] = [];
            for (const unit of exit.units ?? []) {
                const was = held.get(unit.uid);
                if (unit.filled || was === undefined) { rest.push(unit); continue; }
                const stop = this.levelToTick(this.pairLevel(exit.stop, unit.basis - s * exit.loss * tick, wasLong, false), !wasLong);
                const limit = this.levelToTick(this.pairLevel(exit.limit, unit.basis + s * exit.profit * tick, wasLong, true), wasLong);
                const breached = (!Number.isNaN(stop) && s * price <= s * stop) || (!Number.isNaN(limit) && s * price >= s * limit);
                const left = now.get(unit.uid) ?? 0;
                const callQty = this.exitCallQty(exit, was);
                if (!breached) {
                    const qty = Math.min(callQty, left);
                    if (!(qty > ENTRY_EPS)) { unit.filled = true; rest.push(unit); continue; }
                    unit.resizedQty = qty;
                    (left !== was ? cut : rest).push(unit);
                    continue;
                }
                const qty = after ? Math.min(callQty, cap) : Math.min(callQty, left);
                if (!(qty > ENTRY_EPS)) { unit.filled = true; rest.push(unit); continue; }
                unit.frozenQty = qty; unit.frozenLong = wasLong; unit.frozenBar = ctx.currentBarIndex;
                (!after && left !== was ? cut : rest).push(unit);
            }
            if (cut.length === 0) continue;
            exit.units = [...rest, ...cut];
            // An exit all of whose units were cut goes behind the others too.
            if (!rest.some(u => !u.filled && (this.frozenQtyOf(u) !== undefined || u.resizedQty !== undefined))) { exits.delete(key); exits.set(key, exit); }
        }
    }

    /** What an exit's call asks one unit to sell: `qty`, or `qty_percent` of it, of what its trade holds; else all of it. */
    protected exitCallQty(exit: PendingExit, held: number): number {
        // An explicit qty is floored to the quantity step like any order size: TradingView v3 to v6
        // (_probes/r3s-2026-12/cqfloor x: exit(qty = position_size / 3) of 1 BTC sells 0.33333, then 0.22222 of 0.66667).
        if (!Number.isNaN(exit.qty)) return Math.min(this.explicitQty(exit.qty, held), held);
        if (!Number.isNaN(exit.qty_percent)) return this.floorToMinContract(held * Math.min(100, Math.max(0, exit.qty_percent)) / 100);
        return held;
    }

    /** What a unit frozen by `reshapeExitsAfterOrder` sells on this bar, else undefined. */
    protected frozenQtyOf(unit: ExitUnit): number | undefined {
        return unit.frozenQty !== undefined && unit.frozenBar === this.ctx.currentBarIndex && !unit.filled ? unit.frozenQty : undefined;
    }

    /** Whether the unit can still sell: its trade is open, or it is frozen (and sells whatever its trade is). */
    protected unitLive(unit: ExitUnit): boolean {
        return !unit.filled && (this.frozenQtyOf(unit) !== undefined || this.openQty(unit.id) > 0);
    }

    /** Whether a frozen unit is waiting to sell (it does, though the position is flat or reversed). */
    protected hasFrozenUnits(exits: Map<string, PendingExit>): boolean {
        for (const e of exits.values()) for (const u of e.units ?? []) if (this.frozenQtyOf(u) !== undefined) return true;
        return false;
    }

    /** Fills a queued `strategy.close` / `close_all` at `price`. */
    protected fillClose(o: MarketOrder, price: number): void {
        const ctx = this.ctx;
        if (o.entry === undefined) {
            // `close_all` acts on the position it saw when it was placed: an entry queued on the same
            // bar (before or after it) fills next to it and stays open. TradingView, v2/v3 Noro
            // strategies (24cf6dc6 and 11 more): `if up: entry("Long")` then `if exit: close_all()`
            // on one bar closes the old long at the next open and keeps the new one; probe
            // _probes/trades-2026-12/dup-close (v5): long 1, then entry("S2", short, qty = 1) and
            // close_all() on one bar leaves the short open. Placed while flat it closes nothing.
            // An entry that reversed the position in between already closed it: nothing is left.
            const placed = o.placedSize;
            const pos = ctx.position.size;
            if (placed !== undefined && (placed === 0 || pos === 0 || (pos > 0) !== (placed > 0))) return;
            // Placed after a `strategy.order` of the same bar, it fills only if that order left the position as it was
            // (TradingView, v4 to v6: probes vprobe-trades-2026-12/scale, `order(so, short, 1.5)` then `close_all()` on
            // long 7 closes 1.5 and the close_all does nothing; the rest closes later). Placed first, it fills first.
            if (o.afterOrder && pos !== placed) return;
            const cap = placed !== undefined ? Math.min(Math.abs(placed), Math.abs(pos)) : undefined;
            this.closeAt(o.comment ?? "", price, "Close position order", o.comment || undefined, cap);
        } else {
            // What the id held when the close was PLACED bounds it: an entry of the same id queued before the close
            // fills beside it at the same open and stays open. TradingView, v2 to v6 (_probes/r3s-2026-12/closeqty,
            // pyramiding 2): long A 1, then `strategy.entry("A")` and `strategy.close("A")` on one bar close the old A at
            // the next open and keep the new one; the engine closed both.
            const held = Math.min(this.openQty(o.entry), o.placedHeld ?? Infinity);
            if (held <= 0) return;
            // `qty` wins over `qty_percent`, as for `strategy.exit`; neither
            // closes every entry with this id.
            const want = !Number.isNaN(o.qty ?? Number.NaN) ? o.qty!
                // A percentage of the position is floored to the quantity step like any
                // order size: 30% of 0.01179 BTC closes 0.00353, not 0.003537 (TradingView,
                // v6 strategy.close(qty_percent = 30) on BINANCE:BTCUSDT, mincontract 0.00001).
                : !Number.isNaN(o.qty_percent ?? Number.NaN) ? this.floorToMinContract(held * Math.min(100, Math.max(0, o.qty_percent!)) / 100)
                : held;
            // A margin call between the close's placement and its fill does not shrink it: it sells what it was placed
            // for, and what the position no longer holds opens a trade the other way named after the close.
            // TradingView v4 to v6 (_probes/r4s3-2026-12/b12 R2, calc_on_order_fills: a short re-entered within the bar,
            // `strategy.close("S")` placed on its fill, a margin call of 0.09204 at the next point, then the close sells
            // 1.56887 and buys 0.09204 as "Close entry(s) order S"); 793da8b2 (v6).
            if (o.afterMarginCall && o.placedHeld !== undefined) {
                const placedWant = !Number.isNaN(o.qty ?? Number.NaN) ? o.qty! : o.placedHeld;
                const isLong = ctx.position.size > 0;
                const sells = o.placedLong !== undefined ? o.placedLong : isLong;
                const closes = ctx.position.size !== 0 && isLong === sells ? Math.min(placedWant, Math.abs(ctx.position.size)) : 0;
                const fill = this.toTick(this.slip(price, !sells));
                if (closes > 0) this.closeEntries(closes, fill, this.closesNamedEntry() ? o.entry : undefined, {
                    id: o.id, exitId: `Close entry(s) order ${o.entry}`, exitComment: o.comment || undefined, ledger: o.entry,
                });
                const rest = this.floorToMinContract(placedWant - closes);
                if (rest > ENTRY_EPS) this.entry(`Close entry(s) order ${o.entry}`, sells ? direction.short : direction.long, rest,
                    Number.NaN, Number.NaN, "", oca.none, "", undefined, "", price, false, true);
                return;
            }
            const take = Math.min(held, want, Math.abs(ctx.position.size));
            if (!(take > 0)) return;
            const isLong = ctx.position.size > 0;
            // `take` is how much the entries named `id` hold, but it comes off
            // the position first in, first out, whichever entries are oldest: with
            // A (1), B (2), A (3) open, close("A") sells 1 + 2 + 1, not A's four
            // (TradingView's log, harness_strategy_pyr3 phase d).
            this.closeEntries(take, this.toTick(this.slip(price, !isLong)), this.closesNamedEntry() ? o.entry : undefined, {
                id: o.id, exitId: `Close entry(s) order ${o.entry}`, exitComment: o.comment || undefined,
                ledger: o.entry,
            });
        }
    }

    entry(
        id: string,
        direction: string,
        // Absent, not 1: an omitted `qty` is what hands the size over to
        // `default_qty_type`, and a literal 1 cannot be told from no answer.
        qty: any = undefined,
        limit: any = Number.NaN,
        stop: any = Number.NaN,
        oca_name: string = "",
        oca_type: string = oca.none,
        comment: string = "",
        when: any = undefined,
        alert_message: string = "",
        // Not a Pine parameter. `strategy.order` calls back in here once a pending
        // limit or stop has been triggered, and passes the price it filled at.
        overridePrice?: number,
        // Nor this. True when the fill came from the LIMIT leg, which fills at
        // its price or better and so takes no slippage.
        viaLimit: boolean = false,
        // Nor this: `strategy.order` is not bound by `pyramiding`.
        exempt: boolean = false,
        // Nor this: the price a cash / percent-of-equity size is computed at, when
        // that is not the fill price (see `sizingPriceFor`).
        sizingPrice?: number,
        // Nor this: a pending `strategy.entry` that was not a reversal when placed
        // (`PendingEntry.nets`) only nets an opposite position, as `strategy.order` does.
        nets: boolean = false,
        // Nor this: `strategy.equity` when the script placed the order (see `defaultQty`).
        placedEquity?: number,
    ): boolean {
        const ctx = this.ctx;
        if (!this.gated(when)) return false;

        // A limit or stop price makes this a PENDING order rather than a market
        // one — "limit (float) Limit price of the order" — and `strategy.order`
        // already owns that queue.
        const lim = val(limit);
        const stp = val(stop);
        if (overridePrice === undefined && (!Number.isNaN(lim) || !Number.isNaN(stp))) {
            this.order(id, direction, qty, limit, stop, oca_name, oca_type, comment, undefined, "", true);
            return false;
        }

        const dir = direction;
        void alert_message; void oca_name; void oca_type;

        // No fill price means this came from the SCRIPT, and a market order waits
        // for the next bar's open. A price means the broker is filling it now —
        // `fillMarketOrders` draining this queue, `processPendingOrders` matching a
        // limit or stop, or a risk rule liquidating — and those execute in place.
        if (overridePrice === undefined) {
            // Placed while a risk rule has halted the day, it is not queued: TradingView v3 to v6
            // (_probes/r2t-2026-12/mil3), an entry placed at 23:00 of a day max_intraday_loss halted never filled at
            // the next day's open, while the same entry after a day not halted did.
            // Halted for good (max_drawdown, max_cons_loss_days), nothing placed later fills either (r2review-2026-12
            // f3dd, f3cl: an entry placed at 23:00 of the halt day, and every one after it, never filled).
            const halt = this.getRiskState();
            if (halt.is_halted && (halt.halted_for_good || halt.last_day === this.riskDay(ctx.time))) return false;
            if (this.pastFilledOrderLimit()) return false;
            // `undefined` travels with the order: a cash or percent-of-equity
            // size is resolved at the price it fills at, which is not known yet.
            const mo = {
                kind: "entry" as const, id, direction: dir,
                // na takes the default size, as an omitted qty does (probe _probes/errors-2026-12/qty-zero-na: qty=na filled 1).
                qty: qty === undefined || Number.isNaN(val(qty)) ? undefined : val(qty),
                // Placed by a calc_on_order_fills re-run, it fills at once at the price of the fill that
                // triggered the re-run, and is sized there: the equity marked at that price over that price, not the
                // bar's close the re-run sees (146de0d1, v4: 0.36638 = 0.36638 of the reversal it undoes; 0.36584 at the close).
                comment, exempt, placedClose: ctx.intrabar ? ctx.intrabar.price : ctx.close, placedTime: ctx.time,
                seq: this.nextSeq(),
                placedSize: ctx.position.size, placedAvg: ctx.position.avgPrice,
                placedEquity: ctx.intrabar ? ctx.cash + ctx.openProfitAt(ctx.intrabar.price) : equity(ctx),
            };
            // A second market entry with the same id before the first has filled MODIFIES it ("an order with
            // the same ID ... is modified"), it is not a second order. TradingView, v6 capture c7259ec6
            // (pooc, pyramiding 5): two strategy.entry('Buy') on one bar filled once there.
            const same = ctx.marketOrders.findIndex((o: any) => o.kind === "entry" && o.id === id && !o.atClose);
            if (same >= 0) ctx.marketOrders[same] = this.modifiedMarketEntry(mo as MarketOrder); else ctx.marketOrders.push(mo as any);
            // A whole-position exit called earlier on this bar takes the trade this entry opens too (TradingView, v1 to v6:
            // probes vprobe-open2-2026-12/B sc5, `exit("xs")` then `entry("D")`: D closes with the others).
            if (!exempt) for (const e of this.getPendingExits().values()) if (!e.from_entry && e.calledBar === ctx.currentBarIndex) (e.arms ??= {})[id] ??= ctx.currentBarIndex;
            return false;
        }

        const rs = this.syncRiskState();
        // The market orders queued for the open max_cons_loss_days halted at still fill (consLossHaltAtOpen).
        const queuedAtHalt = this.fillingOpenQueue && rs.halt_open_bar === ctx.currentBarIndex;
        if (rs.is_halted && !queuedAtHalt) return false;
        if (!queuedAtHalt && this.checkRiskHalt(rs)) return false;

        // max_intraday_filled_orders check
        if (rs.daily_filled_orders >= rs.max_intraday_filled_orders) return false;

        const isLong = dir === DIR.long;

        // allow_entry_in: an entry in the forbidden direction opens nothing, but it closes a
        // position open the other way ("Instead of opening a short position with 10 contracts,
        // this command will close long entries", strategy.risk.allow_entry_in; TradingView n65 and
        // the trade lists of other long-only strategies: the short signal closes the long at the next
        // open and opens nothing). With no such position it does nothing.
        // `strategy.order` (exempt) is not bound by it: the rule names `strategy.entry`, and a
        // v3 MACD strategy with allow_entry_in(short) still opens its `strategy.order` longs on
        // TradingView (dfb3d915: 407 long trades).
        if (!exempt && rs.allow_entry_in !== "all" && rs.allow_entry_in !== (isLong ? DIR.long : DIR.short)) {
            if (ctx.position.size !== 0 && (ctx.position.size > 0) !== isLong) {
                this.closeAt(id, overridePrice !== undefined ? overridePrice : ctx.close, id, comment || undefined);
            }
            return false;
        }

        // `pyramiding`: "the maximum number of entries allowed in the same
        // direction"; 0, the default, and 1 both allow one. Counted when the
        // order fills, over the entries still open, so orders queued on one bar
        // count one another. An entry the other way reverses the position and is
        // not held back. `strategy.order` is not bound by it.
        if (this.pyramidingBlocks(isLong, exempt)) return false;

        const modelPrice = overridePrice !== undefined ? overridePrice : ctx.close;
        // A triggered LIMIT order fills at its price or better, so slippage does
        // not apply to it. Market and stop orders are the ones that slip.
        const currentPrice = viaLimit
            ? this.toTick(modelPrice)
            : this.toTick(this.slip(modelPrice, isLong));
        // a market order's order price slips like its fill (a17310b4, v5 POOC, slippage 2: TradingView's
        // 0.17708 = equity * 10% / (56740.41 * 1.001), the slipped fill; the close 56740.43 gives 0.17707).
        const sizeAt = sizingPrice !== undefined && !viaLimit && this.slip(sizingPrice, isLong) !== sizingPrice
            ? this.toTick(this.slip(sizingPrice, isLong)) : sizingPrice;
        let numQty = this.floorToMinContract(qty === undefined ? this.defaultQty(sizeAt ?? currentPrice, placedEquity, false, isLong) : val(qty), true);
        // A size of 0 against a position held the other way still reverses it: TradingView sends
        // the position's size plus 0, which closes it and opens nothing (bd10b4f3, v4:
        // `strategy.entry("Short", false, 0, when=...)` closes every long, never opens a short).
        // A stop or limit of size 0 placed flat (or on its own side) is an order of nothing, even when a position the
        // other way has opened since: TradingView v2 to v6 (_probes/r3s-2026-12/zq, and 19c6e16f at v3: a long stop and
        // a short stop of 0 placed flat on one bar; the long fills and the short of 0 leaves it open on that bar, closing
        // it only once placed against the long).
        if (numQty === 0 && !exempt && !this.zeroPlacedFlat && ctx.position.size !== 0 && (ctx.position.size > 0) !== isLong) {
            if (!this.admitsEntry(isLong, 0, currentPrice, placedEquity)) return false;
            this.closeAt(`Reverse for ${id}`, modelPrice, id);
            rs.daily_filled_orders++;
            return true;
        }
        if (!Number.isFinite(numQty) || numQty <= 0) return false;

        // max_position_size clamp
        if (rs.max_position_size !== Infinity) {
            const currentAbs = Math.abs(ctx.position.size);
            const sameDir = (isLong && ctx.position.size >= 0) || (!isLong && ctx.position.size <= 0);
            if (sameDir) {
                const remaining = rs.max_position_size - currentAbs;
                if (remaining <= 0) return false;
                if (numQty > remaining) numQty = remaining;
            }
        }

        // Whether the account can carry this order at all: V4Broker blocks what the
        // declared margin cannot fund (v6 declares 100% by default); always yes before v4.
        // (a flat reversal's own size is judged on the equity it meets, not the equity it was placed with: see admitQty)
        if (!this.admitsEntry(isLong, this.admitQty ?? numQty, currentPrice, this.admitQty !== undefined ? undefined : placedEquity) && !this.fillsAfterClose(isLong, numQty, sizingPrice, placedEquity)) {
            // A `strategy.entry` the other way whose new position the margin could not fund even at the price it
            // was placed at (the placing bar's close for a market order) still closes the position it reverses, and
            // opens nothing: TradingView v4, v5 and v6, margin 100%, 100,000 of capital (probes
            // _probes/fx2-2026-12/revmargin and revmargin2): long 1, then entry short 3 (or 300% of equity) closes the
            // long with the entry's id as the exit and leaves the account flat; short 1, then long 3 likewise.
            // One that was fundable when placed and fails only at its fill price is dropped whole and the position
            // stays (revmargin3: 100%-of-equity reversals every hour, all 1827 trades; r6 s1strat, 1852 trades).
            // A `strategy.order` that cannot be funded does nothing (revmargin: long 1, order short 4, the long stays).
            // An entry placed flat that meets a position opened after it does nothing (see admitOpposedSince).
            if (!exempt && !nets && this.admitOpposedSince === undefined && ctx.position.size !== 0 && (ctx.position.size > 0) !== isLong
                && sizingPrice !== undefined && !this.admitsEntry(isLong, numQty, sizingPrice, placedEquity)) {
                this.closeAt(`Reverse for ${id}`, modelPrice, id, comment || undefined);
                rs.daily_filled_orders++;
                return true;
            }
            this.refusedForMargin = true;
            return false;
        }

        // 1. Reverse opposite position
        if (ctx.position.size !== 0) {
            const isCurrentLong = ctx.position.size > 0;
            if (isLong !== isCurrentLong && (exempt || nets)) {
                // `strategy.order` against an open position is not a reversal:
                // it takes its size off the position, oldest entry first, and
                // only what is more than the position opens the other way. A
                // short order of 1 against three longs closes the oldest one and
                // leaves two (TradingView's log, harness_strategy_pyr0 phase c).
                const take = Math.min(numQty, Math.abs(ctx.position.size));
                // Only what is more than the position opens the other way, as the same order:
                // the close counts once, and only when nothing is left to open.
                this.inReversal = numQty - take > ENTRY_EPS;
                try {
                    this.closeEntries(take, this.toTick(this.slip(modelPrice, !isCurrentLong)), undefined, {
                        id: `Reverse for ${id}`, exitId: id, exitComment: comment || undefined,
                    });
                } finally { this.inReversal = false; }
                numQty -= take;
                if (numQty <= ENTRY_EPS) { rs.daily_filled_orders++; return true; }
            } else if (isLong !== isCurrentLong) {
                // The MODEL price, not the slipped one. `closeAt` slips what it
                // is given, in the direction of the trade that closes the
                // position — which for a reversal is the same direction as this
                // entry — so handing it `currentPrice` applied slippage twice.
                // Reversing a short with `slippage = 2` closed it four ticks
                // above the open instead of two, and every reversal's P&L was
                // short by `slippage * mintick * qty`.
                // TradingView names the reversing entry as the exit.
                // A reversal is ONE order: a cash_per_order fee is split between the part that closes
                // and the part that opens, by quantity (TradingView v1 eb1bbf7a, 30 per order, 20 reversed to 20:
                // the first trade pays 30 + 15 = 45, every later one 15 + 15).
                const held = Math.abs(ctx.position.size);
                if (ctx.scriptMeta?.commission_type === commission.cash_per_order && held + numQty > 0) {
                    this.cpoOrderShare = held / (held + numQty);
                    this.cpoOpenShare = numQty / (held + numQty);
                }
                this.inReversal = true;
                try { this.closeAt(`Reverse for ${id}`, modelPrice, id, comment || undefined); } finally { this.inReversal = false; this.cpoOrderShare = undefined; }
            }
        }

        // 2. Execute Entry
        const newQty = isLong ? numQty : -numQty;
        const currentVal = Math.abs(ctx.position.size) * ctx.position.avgPrice;
        // The fill price as TradingView carries it into `strategy.position_avg_price`: round(p / mintick) * mintick with
        // its float noise (85865.43 is 85865.43000000001), not the clean price `exactTick` reports for the trade.
        // TradingView v6 (_probes/r4e7-2026-12 a2: 673 of 673 reversals plot round(p / tick) * tick * q / q; a3, pyramiding:
        // (A * S0 + p * q) / S) and v1 to v5 (_probes/r4s2-2026-12/snap a2). e5216575: a math.round of the average at a half.
        const snapped = this.rawTick(currentPrice);
        const newVal = Math.abs(newQty) * snapped;
        const totalQty = Math.abs(ctx.position.size + newQty);

        if (totalQty !== 0) {
            ctx.position.avgPrice = (currentVal + newVal) / totalQty;
        } else {
            ctx.position.avgPrice = currentPrice;
        }

        const wasFlat = ctx.position.size === 0;
        ctx.position.size += newQty;
        ctx.position.openedQty = wasFlat
            ? Math.abs(ctx.position.size)
            : Math.max(ctx.position.openedQty ?? 0, Math.abs(ctx.position.size));

        // Stamp the OPENING fill only. A pyramided add does not restart the trade,
        // so `strategy.opentrades.entry_bar_index` must keep naming the bar the
        // position began on.
        if (wasFlat) {
            ctx.position.entryBarIndex = ctx.currentBarIndex;
            ctx.position.entryTime = ctx.time;
            ctx.position.entryId = id;
            ctx.position.entryCommission = 0;
        }

        // Counted at the FILL, not only at the end of the bar. `sampleEquity`
        // takes its reading after the script and the broker have both had the
        // bar, so a position opened at the open and stopped out on the same bar
        // was flat again by the time it looked and never counted at all.
        ctx.noteContractsHeld(ctx.position.size);

        // Commission on the ENTRY side is charged here, at the fill, because it is
        // a fee on an ORDER. `recordTrade` used to compute a whole round turn per
        // closed-trade record, which is only the same thing when one entry is
        // closed by one exit. Two partial exits of one entry are three orders and
        // were billed for four; three pyramided entries closed in one go are four
        // orders and were billed for two. An exit now charges its own side and
        // claims its share of what the entries already paid.
        const entryFee = this.commissionFor(currentPrice, numQty) * (this.cpoOpenShare ?? 1);
        this.cpoOpenShare = undefined;
        if (entryFee !== 0) {
            // Cash is in the strategy's currency: a5ed5399 (currency = "BTC", 0.25% on BINANCE:BTCUSDT) paid
            // 1.70 USDT on its first short, and taking 1.70 off 1 BTC of cash sized every later order at 0
            // (TradingView: 11 trades). `entryCommission` and the entries' fees stay in the symbol's currency.
            const entryRate = ctx.accountRate();
            ctx.cash -= entryFee * entryRate;
            ctx.commissionPaid += entryFee * entryRate;
            ctx.position.entryCommission = (ctx.position.entryCommission ?? 0) + entryFee;
        }
        if (wasFlat) { ctx.position.entries = []; ctx.position.ledger = {}; ctx.position.fills = []; }
        const owned = (ctx.position.ledger ??= {});
        owned[id] = { qty: (owned[id]?.qty ?? 0) + numQty, opened: (owned[id]?.opened ?? 0) + numQty };
        const opened: OpenEntry = {
            id, ...(comment ? { comment } : {}), qty: numQty, opened: numQty, price: this.exactTick(currentPrice),
            bar: ctx.currentBarIndex, time: ctx.time, commission: entryFee,
            uid: `${ctx.currentBarIndex}:${ctx.filledOrderCount}`,
            seq: this.nextSeq(),
        };
        // Each entry measures its own run-up and drawdown from where it filled.
        ctx.startExcursion(opened);
        (ctx.position.entries ??= []).push(opened);
        (ctx.position.fills ??= []).push({ uid: opened.uid!, id, left: numQty });

        // Track filled orders for intraday limit
        rs.daily_filled_orders++;
        this.countOrder();
        if (rs.daily_filled_orders >= rs.max_intraday_filled_orders) this.closeAtFilledOrderLimit(currentPrice);
        return true;
    }

    /**
     * An entry that fills the day's last `max_intraday_filled_orders` slot is closed at once, at its own fill price,
     * and the pending orders are cancelled. TradingView v2, v4, v6 (_probes/r4e2-2026-12/mifo M2, limit 3): long at
     * 02:00, closed at 04:00, long again at 06:00, closed there at 60451.34 as "Close Position (Max number of filled
     * orders in one day)", a zero-length trade.
     */
    protected closeAtFilledOrderLimit(price: number): void {
        this.filledOrderLimitReached();
        if (this.ctx.position.size === 0) return;
        const name = "Close Position (Max number of filled orders in one day)";
        this.closeAt(name, price, name);
        this.cancel_all();
    }

    /**
     * The day's `max_intraday_filled_orders` is reached: an entry the script places for the rest of the day is not kept,
     * not even to fill the next day. TradingView v2, v4, v6 (_probes/r4e2-2026-12/mifo2 M5, limit 2): long at 02:00,
     * closed at 04:00, then a long stop placed at 23:00 below the price never fills; the engine filled it at the next
     * day's open.
     */
    private filledOrderLimitReached(): void {
        const rs = this.getRiskState();
        rs.filled_limit_day = rs.last_day;
    }

    /** Whether the day's `max_intraday_filled_orders` was reached on this bar's day (see `filledOrderLimitReached`). */
    private pastFilledOrderLimit(): boolean {
        const rs = this.getRiskState();
        return rs.filled_limit_day !== undefined && rs.filled_limit_day === this.riskDay(this.ctx.time);
    }

    /**
     * The entries `pyramiding` counts: the position's entry fills that still have something no order sold, not its
     * open trades. TradingView v1 to v6 (_probes/r4s3-2026-12/b3, pyramiding 2 and 3, BINANCE:BTCUSDT 1h):
     *  - Y: long A 1, B 0.9, then exit("XB", "B") sells 0.9 off A's trade; with A 0.1 and B 0.9 still open, entry C
     *    fills (B's fill has nothing left);
     *  - Z: E 1 three times, then exit("X", "E", qty_percent = 50) sells 0.5 per fill, closing the first trade and half
     *    the second; with two trades open, a fourth E is refused (each fill still has 0.5).
     * 0c00f305 (v4) and 9e312dd7 (v5) depend on it.
     */
    protected pyramidCount(): number {
        const pos = this.ctx.position;
        if (!pos.fills) return pos.entries?.length ?? 1;
        let n = 0;
        for (const f of pos.fills) if (f.left > ENTRY_EPS) n++;
        return n;
    }

    /**
     * Whether `pyramiding` holds back an entry in this direction: the position
     * is already open the same way with as many entries as it allows.
     */
    protected pyramidingBlocks(isLong: boolean, exempt: boolean): boolean {
        const ctx = this.ctx;
        if (this.pyrFree) return false;
        // While the bar's pending stop/limit entries are matched, the position the bar's order pass STARTED
        // with decides (see processBarOrders).
        const base = (ctx as any)._pyrBase as { size: number; n: number } | undefined;
        const size = base ? base.size : ctx.position.size;
        if (exempt || size === 0 || (size > 0) !== isLong) return false;
        const limit = Math.max(1, Number(ctx.scriptMeta?.pyramiding ?? 0) || 0);
        return (base ? base.n : this.pyramidCount()) >= limit;
    }

    /**
     * Whether a cash / percent-of-equity size is computed at the price the ORDER names rather
     * than the price it fills at: a market entry at the close of the bar that placed it, a
     * limit entry at its limit price even when it fills at a better open. TradingView v6,
     * AAPL 1D: dev-docs/tv-parity/_probes/sizing-price/run-20261113-043958 (market ps = qc,
     * floor(eq/close[1]); limit ps = ql, floor(eq/limit)). Only v6 has the evidence; V6Broker
     * turns it on, and moving the override to V5Broker (or here) widens it.
     */
    protected sizesAtOrderPrice(): boolean { return false; }

    /**
     * the price a filled limit entry is sized at. A limit placed through the market (a long limit at or
     * above the placing close, a short one at or below it) fills at once like a market order and is sized like one,
     * at the placing close: TradingView v6 4c5ea01f (long limit 76115 over a close of 75975.64, filled at the open
     * 75975.64: 0.13162 = 10000 / 75975.64; at the limit 0.13138), v5 ad1599f0 (short limit close - 5: 0.01275, at
     * the limit 0.01276), v5 probe _probes/trades-2026-12/b-limit-v5-out (0.02185 and 0.02128; at the limit 0.02163
     * and 0.02149). A resting limit is sized at its limit even when a gap fills it better (v6 AAPL 1D, _probes/sizing-price).
     */
    // a stop entry is sized at its stop price, not the open a gap filled it at (TradingView v2 0fc2a6f7:
    // long stop = close 60424.37 filled at the open 60424.38, 1.89212 = placed equity / (60424.37 * 1.001); 1.89211
    // at the fill). A stop already through the market when placed is sized like a market order, at the placing close.
    protected limitSizingPrice(ord: { dir?: any; placedClose?: number }, filledOnLimit: boolean, entryLimit: number, entryStop: number = Number.NaN): number | undefined {
        const c = ord.placedClose;
        const buying = ord.dir === direction.long;
        const known = c !== undefined && Number.isFinite(c);
        if (!filledOnLimit) {
            if (!Number.isFinite(entryStop) || !Number.isNaN(entryLimit)) return undefined;
            return known && (buying ? entryStop <= c! : entryStop >= c!) ? c : entryStop;
        }
        if (known && (buying ? entryLimit >= c! : entryLimit <= c!)) return c;
        return entryLimit;
    }

    /** `orderPrice` when sizing follows the order's price, else undefined (size at the fill price). */
    protected sizingPriceFor(orderPrice: number | undefined): number | undefined {
        return this.sizesAtOrderPrice() && orderPrice !== undefined && Number.isFinite(orderPrice)
            ? orderPrice : undefined;
    }

    /** The quantity an entry with no `qty` takes at `price`: `strategy.default_entry_qty`. */
    entryQtyAt(price: number): number {
        // The equity an entry placed on this bar gets (v4+), and what this answered at every version.
        return this.defaultQty(price, equity(this.ctx), true);
    }

    /**
     * TradingView floors an order's quantity to `syminfo.mincontract`, the
     * script's own variable staying as written. Only when the host supplied
     * the minimum: the context default (1) would floor fractional sizes to 0.
     */
    /**
     * Whether quantities are floored to `syminfo.mincontract`. TradingView evidence: v4
     * (Adaptive Momentum Test, floor to 0.00001), v5 (_probes/v5-sizing) and v6 (_probes/sizing). Overridden in
     * V2Broker (every later version inherits; v2 and v3: _probes/reversal-sizing).
     */
    // v1 floors too (af7de0bd: 0.0117 / 0.01176 / 0.01205, five decimals at most)
    protected floorsToMinContract(): boolean { return true; }

    /**
     * Whether a percent_of_equity size leaves room for the entry commission:
     * `equity * pct / (price * (1 + commission%))`. Evidence: v4 (_probes/version-scope/v4-sizing,
     * 30/30 trades), v5 (_probes/v5-sizing) and v6 (_probes/sizing). Overridden in V4Broker (v5, v6 inherit).
     */
    // v1-v3 too (af7de0bd, v1, 0.15%: 1000 / (85269.79 * 1.0015) floored = 0.0117, TradingView's size)
    protected sizesWithCommissionRoom(): boolean { return true; }

    /**
     * An exit's or close's explicit `qty`, floored to the quantity step; one that floors to nothing (above 0, below
     * the step) is all of `held`: TradingView v2 to v6 (_probes/r3rev-2026-12/strat d_tinyx, e_tinyc: on 1 BTC,
     * mincontract 0.00001, exit(qty = 0.000004) and close(qty = 0.000004) sell the whole 1).
     */
    protected explicitQty(qty: number, held: number): number {
        const q = this.floorToMinContract(qty);
        return q === 0 && qty > 0 ? held : q;
    }

    protected floorToMinContract(qty: number, strict = false): number {
        const ctx = this.ctx;
        const m = ctx.mincontract;
        if (!this.floorsToMinContract() || !ctx.mincontractSupplied || !Number.isFinite(qty) || !(m > 0)) return qty;
        // The quotient carries float noise RELATIVE to its size: 10000 / 0.00001 is 999999999.9999999, which an
        // absolute 1e-9 slack floored to 9999.99999 ([RS]Spot/Binary Scalper: qty = 10000 traded as 10000).
        // TradingView floors the quantity's exact decimal value to the step: 0.154 * 3 =
        // 0.46199999999999997 trades as 0.46199 (420cde28, v5, every trade of its history), 10000 as 10000.
        // With a power-of-ten step, the grid point k / scale is the double nearest k * step: keep the largest
        // one not above the quantity.
        const scale = Math.round(1 / m);
        // Entries only: a qty_percent exit of 100% (held * 100 / 100 = 0.9189799999999999) still takes the
        // whole 0.91898 (2f47f71d, v5), so exits keep the float-noise slack below.
        if (strict && scale > 0 && Math.abs(1 / scale - m) <= 1e-15 * m && Number.isSafeInteger(Math.floor(qty * scale) + 1)) {
            let k = Math.floor(qty * scale);
            if ((k + 1) / scale <= qty) k++;
            else if (k / scale > qty) k--;
            return k / scale;
        }
        const q = qty / m;
        const near = Math.round(q);
        // Float noise only: 1e-12 of the quotient. 1e-9 of it rounded n139's 90454.8556798 / 63260.01 /
        // 0.00001 = 142988.99997 up to 142989 where TradingView traded 1.42988 (v6, 100% of equity).
        const steps = Math.abs(q - near) <= Math.max(1e-9, 1e-12 * Math.abs(q)) ? near : Math.floor(q);
        // Multiply back, then trim the float noise (0.001 * 22 = 0.022000000000000002).
        return Number((steps * m).toPrecision(12));
    }

    protected sizingRate(): number {
        return this.sizingRateTime !== undefined ? this.ctx.accountRateAt(this.sizingRateTime) : this.ctx.accountRate();
    }

    protected defaultQty(price: number, placedEquity?: number, alwaysPlaced = false, isLong?: boolean): number {
        const ctx = this.ctx;
        const meta = ctx.scriptMeta;
        const value = Number(meta?.default_qty_value ?? 1);
        if (!Number.isFinite(value) || value <= 0) return 0;

        switch (meta?.default_qty_type) {
            case cash:
                // The cash amount is in the strategy's currency: converted into the symbol's at the
                // entry bar's rate (TradingView, strategy(currency = USD) on BTCUSDT with 10,000 USD
                // per order: qty = floor(10000 / (price * USDT→USD rate)), 12 of 12 trades to the cent).
                return price > 0 ? value / (price * this.sizingRate()) : 0;
            case percent_of_equity:
            {
                // TradingView sizes the order so the entry commission fits in the equity.
                const fee = this.sizesWithCommissionRoom() && meta?.commission_type === commission.percent
                    ? 1 + Number(meta?.commission_value ?? 0) / 100 : 1;
                // Which equity sizes the order: `strategy.equity` when the script PLACED it (its
                // bar's close, open position marked there), divided by the price it fills at
                // (sizesFromPlacedEquity, v2-v6). TradingView, 50% of 1,000,000 long 6.21596, a
                // short stop placed on a bar closing at 78288.27 (equity 986637.30) that fills at
                // 77500 on the next: the short is 6.3654 = 986637.30 * 0.5 / 77500; equity at the
                // fill would give 6.3338 (dev-docs/tv-parity/_probes/reversal-sizing). Without a
                // placement equity: the equity at the fill price, never the fill bar's close,
                // which is not known yet when an order fills at its open.
                const atFill = price > 0 ? ctx.cash + ctx.openProfitAt(price) : equity(ctx);
                const eq = (alwaysPlaced || this.sizesFromPlacedEquity()) && placedEquity !== undefined && Number.isFinite(placedEquity)
                    ? placedEquity : atFill;
                // The equity is in the strategy's currency, the price in the symbol's: converted at the
                // entry bar's rate like a cash size (strategy(currency = USD) on BTCUSDT).
                // more than 100% is 100% (TradingView v5, default_qty_value = 500, margin 0:
                // 0.21861 = 10000 / 45741.63, _probes/trades-2026-12/b-pct-over100-out; v4 016050f9 at 100000%).
                // a cash_per_order fee is taken off the amount first (TradingView v5 982add54, EUR,
                // 20% of 100000 with 50 per order: 0.29876 = (20000 - 50) / (74468 * rate); 0.29951 without).
                const flat = this.sizesWithCommissionRoom() && meta?.commission_type === commission.cash_per_order
                    ? Number(meta?.commission_value ?? 0) || 0 : 0;
                // With a margin the cap is lifted (TradingView v4, default_qty_value = 150, margin_long = 50:
                // 2.01361 at 74492.84 with ~100000 equity, 150% of it); the admission check bounds the leverage.
                const margined = isLong === undefined ? this.marginRatio(true) > 0 || this.marginRatio(false) > 0 : this.marginRatio(isLong) > 0;
                const pct = margined ? value : Math.min(value, 100);
                return price > 0 ? Math.max(0, eq * pct / 100 - flat) / (price * fee * this.sizingRate()) : 0;
            }
            default:
                return value;
        }
    }

    /** A frozen exit's fill beyond the position it was to close opens a trade the other way, named by the exit id. */
    private openByExit(exitId: string, long: boolean, qty: number, price: number, viaLimit: boolean): void {
        const before = this.ctx.position.entries?.length ?? 0;
        this.entry(exitId, long ? direction.long : direction.short, qty, Number.NaN, Number.NaN,
            "", oca.none, "", undefined, "", price, viaLimit, true);
        const opened = this.ctx.position.entries ?? [];
        if (opened.length > before) opened[opened.length - 1].byExit = true;
    }

    /** V4Broker: what the margin call that triggered this calc_on_order_fills re-run took. */
    protected marginCallHere(): number { return 0; }

    close(
        id: string, when: any = undefined, comment: string = "",
        qty: any = Number.NaN, qty_percent: any = Number.NaN, alert_message: string = "",
        immediately: any = false,
    ) {
        const ctx = this.ctx;
        if (!this.gated(when)) return;
        void alert_message;
        // `strategy.close(id)` exits the entries opened with this id and
        // nothing else; with none open it does nothing.
        const held = this.openQty(id);
        if (held === 0) return;
        // `qty_percent` is a share of what the id holds when the close is PLACED, not when it fills:
        // TradingView v6, long 10, then close(qty_percent = 10) and close(qty_percent = 30) on one bar
        // close 1 and 3 (2.7 if the second took 30% of what the first left); v4 and v5 agree
        // (probe _probes/fx2-2026-12/dupclose).
        // An explicit qty is floored to the quantity step too: TradingView v4 to v6 (_probes/r3s-2026-12/cqfloor c:
        // close(qty = position_size / 3) of 1 BTC closes 0.33333, then 0.22222 of 0.66667, leaving 0.44445).
        // A negative qty closes its size (a short's `qty = strategy.position_size` closes it), and a zero one
        // closes all the id holds: TradingView, v4 to v6 (_probes/r4e1-2026-12/b9 negq: qty -0.4 of 1 closes 0.4,
        // -1 and -3 close 1, 0 closes 1; 1541308e, 168d0e8b).
        let q = val(qty);
        if (!Number.isNaN(q)) q = q === 0 ? held : this.explicitQty(Math.abs(q), held);
        const pct = val(qty_percent);
        if (Number.isNaN(q) && !Number.isNaN(pct)) q = this.floorToMinContract(held * Math.min(100, Math.max(0, pct)) / 100);
        // A second `strategy.close` of the same id before the first one fills, while the id holds two trades or more, is
        // ignored: TradingView v4 to v6 (_probes/r4s3-2026-12/b1 Cf, Cr and b5 C2c, two trades of 0.01:
        // close(qty = size / 2) then close(qty = size * 3 / 4) closes 0.01, the other way round 0.015;
        // close(qty_percent = 50) then close(qty_percent = 75) closes 0.01; 17bc0d70).
        const queuedForId = (ctx.marketOrders as any[]).some((o: any) => o.kind === "close" && o.entry === id);
        if (queuedForId && (ctx.position.entries ?? []).filter((t: any) => t.id === id).length >= 2) return;
        // With one trade, before v6 the later call REPLACES the first (one order, "Close entry(s) order <id>", with
        // the later call's comment), closing no more than the queued one leaves; v6 fills both. TradingView, fx2
        // dupclose (long 10: close(qty_percent = 10, "a") then close(qty_percent = 30, "b") close 3 with "b" at v4 and
        // v5, 1 ("a") and 3 ("b") at v6; close(qty = 1, "d"), entry, close(qty = 2, "e") close 2) and r4s3-2026-12/b9
        // (long 0.02: close(qty = 0.015, "x") then close(qty = 0.01, "y") close 0.005 as "y" at v4 and v5, 0.015 and
        // 0.005 at v6; the same with qty_percent 75 then 50, one comment or none); 2f43c2b2 (v4: "TP2" of 3/4, then
        // "TP3" of 1/2, of 1.10836 close 0.27709 as "TP3").
        if (this.closeReplacesPendingClose()) {
            const queued = ctx.marketOrders as any[];
            // What the closes already queued for the id take (TradingView v4, _probes/r4e2-2026-12/fullpct): a close of
            // everything queued first is not replaced by a later partial one (F1: close() then close(qty_percent=30)
            // close all 10), and a later close of everything takes what the queued ones leave (F2: 30% then close()
            // closes 7, the other 3 stay open).
            let taken = 0;
            for (const o of queued) if (o.kind === "close" && o.entry === id) taken += Number.isNaN(o.qty ?? Number.NaN) ? held : o.qty;
            if (taken >= held - ENTRY_EPS) return;
            if (taken > 0) q = Number.isNaN(q) ? this.floorToMinContract(held - taken) : Math.min(q, this.floorToMinContract(held - taken));
            for (let i = queued.length - 1; i >= 0; i--) if (queued[i].kind === "close" && queued[i].entry === id) queued.splice(i, 1);
        }
        // Placed by the calc_on_order_fills re-run a margin call triggered, it is sized as if placed before that call
        // (TradingView places it on the fill before; see fillClose's afterMarginCall).
        const mc = this.marginCallHere();
        const order: MarketOrder = {
            kind: "close", id: comment || `Close ${id}`, comment, entry: id,
            qty: q, qty_percent: Number.NaN, seq: this.nextSeq(), placedHeld: held + mc, placedLong: ctx.position.size > 0,
            ...(mc > 0 ? { afterMarginCall: true } : {}),
        };
        this.placeClose(order, immediately);
    }

    close_all(
        comment: string = "", when: any = undefined, alert_message: string = "",
        immediately: any = false,
    ) {
        if (!this.gated(when)) return;
        void alert_message;
        const afterOrder = this.ctx.marketOrders.some((o: any) => o.kind === "entry" && o.exempt === true);
        this.placeClose({ kind: "close", id: comment, comment, placedSize: this.ctx.position.size, seq: this.nextSeq(), ...(afterOrder ? { afterOrder } : {}) }, immediately);
    }

    /**
     * Queues a close for the next bar's open -- see MarketOrder -- or, with
     * `immediately`, fills it now. strategy.close_all: "immediately (series
     * bool) If true, the closing order will be executed on the tick where it
     * has been placed, ignoring the strategy parameters that restrict the
     * order execution to the open of the next bar." On a historical bar the
     * tick that places it is the bar's close.
     */
    protected placeClose(order: MarketOrder, immediately: any): void {
        if (val(immediately) === 1 && this.ctx.is_realtime) {
            // A live tick: "executed on the tick where it has been placed", at that
            // tick's price. The next tick rolls it back with the rest of the bar.
            this.atPos(3, () => this.fillClose(order, this.ctx.close));
        } else if (val(immediately) === 1) {
            // On the tick that places it is the bar's close, but AFTER the script
            // has run: the row harness_strategy_pyr0 logs on that bar still shows
            // the position open, and the trade closes at the close.
            this.ctx.marketOrders.push({ ...order, atClose: true });
        } else this.ctx.marketOrders.push(order);
    }

    closeAt(comment: string, price: number, exitId?: string, exitComment?: string, cap?: number): void {
        const ctx = this.ctx;
        if (ctx.position.size === 0) return;

        const isLong = ctx.position.size > 0;
        const currentPrice = this.toTick(this.slip(price, !isLong));
        const qty = cap !== undefined ? Math.min(cap, Math.abs(ctx.position.size)) : Math.abs(ctx.position.size);

        this.closeEntries(qty, currentPrice, undefined, { id: comment || "Close", exitId, exitComment });
    }

    cancel(id: string, when: any = undefined): void {
        const ctx = this.ctx;
        if (!this.gated(when)) return;
        this.getPendingEntries().delete(id);
        // A market entry of that id queued this bar too, but not a close of it: TradingView, v3 to v6
        // (_probes/r2t-2026-12/cancelmkt): strategy.entry("B") then strategy.cancel("B") opens nothing, while
        // strategy.close("C") then strategy.cancel("C") still closes C.
        ctx.marketOrders = ctx.marketOrders.filter((o: any) => !(o.kind === "entry" && o.id === id && !o.atClose));
        // Every `from_entry` variant of the id (see `exitKey`).
        const exits = this.getPendingExits();
        for (const [key, e] of [...exits]) if (e.id === id) exits.delete(key);
    }

    cancel_all(when: any = undefined): void {
        const ctx = this.ctx;
        if (!this.gated(when)) return;
        this.getPendingEntries().clear();
        this.getPendingExits().clear();
        // The market orders this bar queued go too, closes included: TradingView, v3 to v6 (_probes/r2t-2026-12/cancelmkt):
        // strategy.close("L") then strategy.cancel_all() leaves the long open, and strategy.entry("A") then cancel_all()
        // opens nothing. (strategy.cancel("C") after strategy.close("C") does not cancel the close.) A close placed with
        // `immediately` is not queued for the next bar and stays.
        ctx.marketOrders = ctx.marketOrders.filter((o: any) => o.atClose);
    }

    exit(
        id: string,
        from_entry: string = "",
        qty: any = Number.NaN,
        // "The percentage of the position to close … Ignored if `qty` is not na."
        qty_percent: any = Number.NaN,
        profit: any = Number.NaN,
        limit: any = Number.NaN,
        loss: any = Number.NaN,
        stop: any = Number.NaN,
        trail_price: any = Number.NaN,
        trail_points: any = Number.NaN,
        trail_offset: any = Number.NaN,
        oca_name: string = "",
        comment: string = "",
        when: any = undefined,
        alert_message: string = "",
        comment_profit: string = "",
        comment_loss: string = "",
        comment_trailing: string = "",
    ): void {
        const ctx = this.ctx;
        if (!this.gated(when)) return;
        void alert_message;
        const exits = this.getPendingExits();
        const key = exitKey(id, from_entry);
        const existing = exits.get(key);
        // An exit whose `from_entry` has neither an open trade nor an order pending
        // at the moment of the call has no effect FOR THAT CALL: the next call, once
        // the trade exists, arms it, so it is live from the bar after that. Log-
        // verified: harness_strategy_exit_order phase d (d1, exit() once before
        // entry(): never exits though its target trades on four bars; d2, entry()
        // then exit(): exits on the fill bar), after harness_strategy_reentry phase a
        // and release_notes_04 first showed it.
        const pos = ctx.position;
        const named = (e: { id: string }) => !from_entry || e.id === from_entry;
        const trades = (pos.size !== 0 ? pos.entries ?? [] : []).filter(named);
        const pendingIds = [
            ...[...this.getPendingEntries().values()].map(p => p.id),
            ...ctx.marketOrders.filter(o => o.kind === "entry").map(o => o.id),
        ].filter(i => named({ id: i }));
        // A call for an id the ledger still holds, though other exits' fills took its trades (oldest first), still
        // moves its levels: TradingView v4 (0c00f305, pyramiding 5, `exit("Exit 2", "Entry 2", profit = close * 3% /
        // mintick)` every bar): after Exit 5 and Exit 4 sold Entry 2's trade, Exit 2 fills at Entry 2's price plus 3%
        // of the last close, not of the close of the bar before its trade went. Probe _probes/r4s3-2026-12/b6 G, v1 to v6.
        const heldOn = !!existing && !!from_entry && this.openQty(from_entry) > 0;
        if (trades.length === 0 && pendingIds.length === 0 && !heldOn) return;
        const seq = this.nextSeq();
        const units = existing?.units ?? [];
        // Called again: the sizes a same-bar order left on the units (reshapeExitsAfterOrder) are void, and so is the
        // queue position it gave them: the call takes its own place, its units in trade order.
        if (existing && units.some(u => u.resizedQty !== undefined)) {
            for (const u of units) u.resizedQty = undefined;
            const at = new Map((pos.entries ?? []).map((t, i) => [t.uid, i] as [string | undefined, number]));
            units.sort((a, b) => (at.get(a.uid) ?? -1) - (at.get(b.uid) ?? -1));
            exits.delete(key);
        }
        // The units of trades a frozen exit opened come first, though those trades are closed after the older ones
        // (oldest first): TradingView v1 to v6 (_probes/r4s3-2026-12/b15 X5, b16 X6, X7): a long "L" of 1 and a long of
        // 2 that the short's exit "SX" opened on the same fill, then exit("LXX") with no from_entry: the first unit sells
        // SX's 2, closing L's 1 and 1 of SX's, and the second sells L's 1, closing the other (SX of 3: 2 then 1);
        // 9fa2e671 (v4).
        for (const t of [...trades.filter(e => e.byExit), ...trades.filter(e => !e.byExit)]) {
            if (this.hasUnit(units, t.uid)) continue;
            units.push({ uid: t.uid!, id: t.id, basis: t.price, opened: t.opened, placedBar: ctx.currentBarIndex, trail_peak: Number.NaN, filled: false, seq });
        }
        const arms = { ...(existing?.arms ?? {}) };
        for (const i of pendingIds) arms[i] ??= ctx.currentBarIndex;
        exits.set(key, {
            id,
            from_entry,
            qty: val(qty),
            qty_percent: val(qty_percent),
            limit: val(limit),
            stop: val(stop),
            profit: val(profit),
            loss: val(loss),
            trail_price: val(trail_price),
            trail_points: val(trail_points),
            trail_offset: val(trail_offset),
            // A script re-issues the same `strategy.exit` call on every bar, so the
            // trail's high-water mark and which units have filled (`units`) have to
            // survive the re-registration, or the stop would never move and a spent
            // exit would sell again.
            trail_peak: Number.NaN,
            units, arms, seq, calledBar: ctx.currentBarIndex,
            createdSeq: existing && Broker.sameLevels(Broker.exitLevels(existing), [val(limit), val(stop), val(profit), val(loss), val(trail_price), val(trail_points), val(trail_offset)])
                ? Broker.createdSeq(existing) : seq,
            // Set when the order is CREATED and carried across re-registration. A
            // script re-issues `strategy.exit` every bar, and restamping it here
            // would hold it one bar behind the market forever — it would never
            // become live at all.
            placedBar: existing ? existing.placedBar : ctx.currentBarIndex,
            oca_name: oca_name || "",
            comment, comment_profit, comment_loss, comment_trailing,
        });
        this.restartTrails(exits.get(key)!, existing);
    }

    /**
     * A trailing stop re-issued every bar (TradingView, v3 to v6, with and without process_orders_on_close:
     * probes vprobe-trades-2026-12/trail, 43/43 trades):
     *  - a call with a DIFFERENT activation level (`trail_price`, or `trail_points`) restarts the trail: activation and
     *    the peak begin again from the new level; with the same level the peak carries on;
     *  - when the activation level is already reached at the close of the bar the call is made on (a long at or above
     *    it, a short at or below), the trail is active at once with the peak at that close, so its stop is
     *    `peak - trail_offset` from the next bar on.
     * A zero offset trail is activated the same way, and then fills at the next open whatever it is (TradingView,
     * v2 to v6, _probes/r4e1-2026-12/b5 trl0: trail_price = close, or close - 20, with trail_offset = 0, once or
     * re-issued every bar, fills at the next open, a tick below the close or a tick above it; c948a2cf).
     */
    private restartTrails(ex: PendingExit, previous: PendingExit | undefined): void {
        if (Number.isNaN(ex.trail_price) && Number.isNaN(ex.trail_points)) return;
        const ctx = this.ctx;
        const same = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));
        const moved = previous !== undefined && !(same(previous.trail_price, ex.trail_price) && same(previous.trail_points, ex.trail_points));
        const live = !Number.isNaN(ex.trail_offset) && Math.trunc(ex.trail_offset) > 0;
        const isLong = ctx.position.size >= 0;
        const tick = ctx.mintick > 0 ? ctx.mintick : 0.01;
        for (const u of ex.units ?? []) {
            if (u.filled) continue;
            if (moved) u.trail_peak = Number.NaN;
            if (!Number.isNaN(u.trail_peak)) continue;
            const away = u.basis + (isLong ? 1 : -1) * ex.trail_points * tick;
            const level = this.levelToTick(this.pairLevel(ex.trail_price, away, isLong, true), isLong);
            // A calc_on_order_fills re-run is at its tick's price, not the bar's close.
            const px = ctx.intrabar ? ctx.intrabar.price : ctx.close;
            if (!Number.isNaN(level) && (isLong ? px >= level : px <= level)) u.trail_peak = px;
        }
    }


    /**
     * May an entry of `qty` at `price` be placed? A seam for V4Broker's margin
     * rule (`placedEquity`: strategy.equity when the order was placed); v1-v3
     * admit every entry, as they always have.
     */
    protected admitsEntry(_isLong: boolean, _qty: number, _price: number, _placedEquity?: number): boolean {
        return true;
    }

    /**
     * Whether the margin admits a stop or limit order when a call creates it: always before v4 (V4Broker checks).
     * `qty` is the call's explicit size (undefined: the default size), `nets` true for `strategy.order`.
     */
    protected admitsAtPlacement(_buying: boolean, _qty: number | undefined, _limit: number, _stop: number, _nets: boolean, _placedSize: number): boolean {
        return true;
    }

    /**
     * `strategy.netprofit`: the closed trades' profit, which already carries
     * each trade's commission. Summed as the trades close (`recordTrade`), in
     * the order a re-sum would add them, and rolled back with the snapshot.
     */
    netProfit(): number {
        return this.ctx.netProfitSum;
    }

    /**
     * What `strategy.netprofit` reports: the closed trades' profit less the
     * open position's entry commission, charged when the entry FILLS, not when
     * the trade closes. TradingView's v6 log reads -12.0041896 the bar a 0.731
     * entry at 82108 fills, at 0.02% (conformance/v6/golden/harness_v6_strategy).
     * The migration guides document no difference between versions, so every
     * version has it. Only the accessor: `avg_trade` and `netprofit_percent`
     * are defined over closed trades, and stay on `netProfit`.
     */
    reportedNetProfit(): number {
        return this.netProfit() - this.ctx.openEntryCommission();
    }

    /**
     * The margin requirement for a side, as a ratio: 25% margin is 0.25, and
     * 0 when the script sets none. Enforced by V4Broker (v4 to v6); read by
     * `strategy.margin_liquidation_price` too, so the two cannot disagree.
     */
    marginRatio(isLong: boolean): number {
        const meta: any = this.ctx.scriptMeta ?? {};
        const pct = Number(isLong ? meta.margin_long : meta.margin_short);
        return Number.isFinite(pct) && pct > 0 ? pct / 100 : 0;
    }

    /**
     * Fills at the bar's close what is due there once the script has run: every
     * queued market order under `process_orders_on_close`, otherwise the
     * closes placed with `immediately`.
     */
    fillAtClose(): void {
        const ctx = this.ctx;
        if (ctx.marketOrders.length === 0) return;
        if (this.fillsOnClose()) { this.fillMarketOrders(ctx.close); return; }
        const now = ctx.marketOrders.filter(o => o.atClose);
        if (now.length === 0) return;
        const rest = ctx.marketOrders.filter(o => !o.atClose);
        ctx.marketOrders = now;
        this.fillMarketOrders(ctx.close);
        ctx.marketOrders = rest;
    }

    /**
     * Whether the strategy halts at its 9000th order (v4, v5) instead of
     * trimming the oldest (v6, which overrides this). Doc-only; see the table at the top of this file.
     */
    protected haltsAtOrderLimit(): boolean {
        return true;
    }

    /** One more order filled: past 9000 a pre-v6 strategy stops with a runtime error. */
    protected countOrder(): void {
        const ctx = this.ctx;
        // A reversal is ONE order (the close and the new entry fill together): TradingView ran a
        // reversal strategy to 8872 closed trades under its 9000-order limit, and 2774 under 3000.
        if (this.inReversal) return;
        ctx.filledOrderCount++;
        const limit = ctx.orderLimit ?? ORDER_LIMIT;
        if (ctx.filledOrderCount > limit && this.haltsAtOrderLimit()) {
            // TradingView RE10138: "Maximum number of orders ({limitOrdersCount}) was reached."
            throw new Error(`Maximum number of orders (${limit}) was reached.`);
        }
    }

    /** Set while a reversing entry closes the opposite position: that close is part of the entry's order. */
    protected inReversal = false;

    /** Whether market orders fill at the close of the bar that placed them. */
    fillsOnClose(): boolean {
        return Boolean(this.ctx.scriptMeta?.process_orders_on_close);
    }

    /**
     * One exit level, given as an absolute PRICE and/or a RELATIVE distance
     * (already converted to a price). Either may be NaN.
     *
     * v1–v5: "When both absolute (limit, stop) and relative (profit, loss)
     * parameters are given, the absolute ones always win" — the v6 migration
     * guide, describing v5. `favourable` and `isLong` are unused here; they are
     * what V6Broker needs to choose between the two instead.
     */
    protected pairLevel(absolute: number, relative: number, _isLong: boolean, _favourable: boolean): number {
        return !Number.isNaN(absolute) ? absolute : relative;
    }

    protected applyEntryOCA(entries: Map<string, PendingEntry>, filledOrder: PendingEntry, price: number): void {
        const unnamed = Broker.unnamedOcaCancel(filledOrder);
        if (!filledOrder.oca_name && !unnamed) return;

        const toDelete: string[] = [];
        for (const [id, ord] of entries.entries()) {
            if (id === filledOrder.id) continue;
            if (ord.oca_name !== filledOrder.oca_name) continue;
            if (unnamed && !Broker.unnamedOcaCancel(ord)) continue;

            if (filledOrder.oca_type === oca.cancel) {
                toDelete.push(id);
            } else if (filledOrder.oca_type === oca.reduce) {
                // An order with no `qty` takes the default size, at the price it fills at.
                const size = (o: PendingEntry) => o.qty === undefined ? this.defaultQty(price, o.placedEquity, false, o.dir === direction.long) : o.qty;
                ord.qty = Math.max(0, size(ord) - size(filledOrder));
                if (ord.qty <= 0) toDelete.push(id);
            }
            // oca.none — do nothing
        }
        for (const id of toDelete) entries.delete(id);
    }

    /**
     * An entry with `oca_type = strategy.oca.cancel` and no `oca_name` is in one group with the other such entries.
     * TradingView v1 to v6 (_probes/r4e2-2026-12/oca P2): two long stops at one level, both `oca_type=cancel` without
     * a name, fill one trade a day; without the type (P1) both fill.
     */
    static unnamedOcaCancel(o: PendingEntry): boolean {
        return !o.oca_name && o.oca_type === oca.cancel;
    }

    protected applyExitOCA(exits: Map<string, PendingExit>, filledExit: PendingExit): void {
        if (!filledExit.oca_name) return;

        const toDelete: string[] = [];
        for (const [key, ex] of exits.entries()) {
            if (ex === filledExit) continue;
            if (ex.oca_name !== filledExit.oca_name) continue;
            toDelete.push(key);
        }
        for (const key of toDelete) exits.delete(key);
    }

    /** The commission an exit at `price` for `qty` would pay now (strategy.opentrades.profit). */
    exitCommissionAt(price: number, qty: number): number { return this.commissionFor(price, qty); }

    protected commissionFor(price: number, qty: number): number {
        const ctx = this.ctx;
        const meta = ctx.scriptMeta;
        const value = Number(meta?.commission_value ?? 0);
        if (!Number.isFinite(value) || value === 0) return 0;
        // Each fill's commission is rounded to 10 significant digits: TradingView's netprofit and equity carry the
        // rounded fees, and the difference compounds over hundreds of trades. TradingView, v1 to v6 alike
        // (_probes/r4e7-2026-12 c1, c2: commission 0.055% on fills of 0.00087 to 123 BTC; netprofit and equity are
        // bit for bit the same in all six versions, and within 1e-9 of these fees everywhere, where 8 decimals --
        // the same thing for fees from 10 to 100, _probes/sizing-precision -- was 1e-7 off on the small ones).
        // 7b0e3f6b, 82f28fd2, 88372751. (The rounding at an exact half and the order the fees add up in are open.)
        const round10 = (x: number): number => (x === 0 || !Number.isFinite(x) ? x : Number(x.toPrecision(10)));
        switch (meta?.commission_type) {
            // a cash commission is in the STRATEGY's currency (TradingView, strategy(currency = USD) on
            // BTCUSDT, 0.62 per contract x 8 x 2 = 9.92 USD on every trade): kept in the symbol's currency here
            // like the percent fee, so divided by the rate recordTrade multiplies it back by.
            case commission.cash_per_contract: return round10(value * Math.abs(qty)) / ctx.accountRate();
            case commission.cash_per_order: return value / ctx.accountRate();
            default: return round10(Math.abs(price * qty) * value / 100);
        }
    }

    protected slip(price: number, buying: boolean): number {
        const ctx = this.ctx;
        const ticks = Number(ctx.scriptMeta?.slippage ?? 0);
        const tick = Number(ctx.mintick);
        if (!Number.isFinite(ticks) || ticks === 0) return price;
        if (!Number.isFinite(tick) || tick <= 0 || !Number.isFinite(price)) return price;
        return price + (buying ? 1 : -1) * ticks * tick;
    }

    protected recordTrade(t: {
        id: string; entryPrice: number; exitPrice: number;
        qty: number; pnl: number; direction: "long" | "short";
        exitId?: string; exitComment?: string;
        /** The entry this trade closes, where the broker tracks entries. */
        entry?: { id: string; bar: number; time: number; commission: number; comment?: string; uid?: string; fillPoint?: number };
        /** A further entry closed by the same order: a flat per-order fee was paid by the first. */
        sameOrder?: boolean;
        orderShare?: number;
        /** The trade's own run-up and drawdown (`Context.tradeExcursion`), taken from the entry it closes. */
        excursion: { runup: number; drawdown: number; runupPercent: number; drawdownPercent: number };
    }): void {
        const ctx = this.ctx;
        // The exit's own order fee, plus this trade's share of what the position's
        // entries already paid — pro rata by quantity, which is exact for the two
        // per-contract and percentage types and the only sensible split of a flat
        // per-order fee across a partial exit. The position has not been reduced
        // yet at this point, so `size` is what was held going in.
        const exitFee = this.ctx.scriptMeta?.commission_type === commission.cash_per_order
            ? (t.orderShare !== undefined ? this.commissionFor(t.exitPrice, t.qty) * t.orderShare : t.sameOrder ? 0 : this.commissionFor(t.exitPrice, t.qty))
            : this.commissionFor(t.exitPrice, t.qty);
        const held = Math.abs(ctx.position.size) || t.qty;
        const paidOnEntry = ctx.position.entryCommission ?? 0;
        const entryShare = t.entry ? t.entry.commission
            : held > 0 ? paidOnEntry * Math.min(1, t.qty / held) : paidOnEntry;
        ctx.position.entryCommission = paidOnEntry - entryShare;

        // A strategy in another currency books each closed trade and its exit commission at the exit
        // bar's rate, and the entry commission at the ENTRY bar's rate (1 when nothing converts).
        // TradingView n105 (v4, currency = USD on BINANCE:BTCUSDT, 0.2%): short 100 at 74780.01 on
        // 2026-11-09 (USDT->USD 0.9988) closed at 74396.01 on 11-10 (0.99873) books 8552.87 =
        // 38400 * 0.99873 - 14956.00 * 0.9988 - 14879.20 * 0.99873; the whole net at the exit's rate
        // gave 8553.92.
        const rate = ctx.accountRate();
        const entryRate = rate === 1 ? 1 : ctx.accountRateAt(t.entry ? t.entry.time : this.entryTimeOf());
        const fee = exitFee * rate + entryShare * entryRate;
        const net = rate === 1 && entryRate === 1 ? t.pnl - fee : (t.pnl - exitFee) * rate - entryShare * entryRate;

        ctx.netProfitSum += net;
        ctx.trades.push({
            id: t.id,
            entryTime: t.entry ? t.entry.time : this.entryTimeOf(),
            entryPrice: t.entryPrice,
            exitTime: ctx.time,
            exitPrice: t.exitPrice,
            qty: t.qty,
            pnl: net,
            direction: t.direction,
            entryBarIndex: t.entry ? t.entry.bar : ctx.position.entryBarIndex,
            exitBarIndex: ctx.currentBarIndex,
            entryId: t.entry ? t.entry.id : ctx.position.entryId,
            ...(t.entry?.comment ? { entryComment: t.entry.comment } : {}),
            runup: t.excursion.runup,
            drawdown: t.excursion.drawdown,
            runupPercent: t.excursion.runupPercent,
            drawdownPercent: t.excursion.drawdownPercent,
            commission: fee,
            entryCommission: entryShare,
            ...(t.exitId !== undefined ? { exitId: t.exitId } : {}),
            ...(t.exitComment !== undefined ? { exitComment: t.exitComment } : {}),
        });

        // Only the exit side moves cash and the running total here; the entry
        // side left both at its own fill.
        // The entry fee left cash at the entry fill, converted at the entry bar's rate: that is given
        // back before the converted trade is booked.
        ctx.cash += rate === 1 && entryRate === 1 ? t.pnl - exitFee : net + entryShare * entryRate;
        ctx.commissionPaid += exitFee * rate;
        ctx.markFillCash(`${t.exitId ?? ""}|${t.exitPrice}`, t.entry);
    }

    protected entryTimeOf(): number {
        const ctx = this.ctx;
        const stamped = ctx.position.entryTime;
        if (typeof stamped === "number") return stamped;
        const bar = ctx.position.entryBarIndex;
        if (bar === undefined) return 0;
        const at = ctx.barTimes[bar];
        return typeof at === "number" ? at : 0;
    }

    /** `price` on the symbol's tick (see `toTick`): what an open position is valued at on TradingView. */
    priceOnTick(price: number): number { return this.toTick(price); }

    protected toTick(price: number): number {
        const ctx = this.ctx;
        const tick = Number(ctx.mintick);
        if (!Number.isFinite(tick) || tick <= 0 || !Number.isFinite(price)) return price;
        return this.exactTick(Math.round(price / tick) * tick);
    }

    /** `round(price / mintick) * mintick`, float noise kept (see the average price in `entry`). */
    protected rawTick(price: number): number {
        const tick = Number(this.ctx.mintick);
        if (!Number.isFinite(tick) || tick <= 0 || !Number.isFinite(price)) return price;
        return Math.round(price / tick) * tick;
    }

    /**
     * A price already on the tick, with the float noise `round(p / tick) * tick`
     * leaves (92.85 comes out 92.85000000000001) written off. The entry's own
     * fill price is what a closed trade reports, so it has to read as the price.
     */
    protected exactTick(price: number): number {
        const tick = Number(this.ctx.mintick);
        if (!Number.isFinite(tick) || tick <= 0 || !Number.isFinite(price)) return price;
        const places = Math.min(12, Math.max(0, Math.ceil(-Math.log10(tick) - 1e-9)));
        const clean = Number(price.toFixed(places));
        return Math.abs(clean - price) < tick * 1e-6 ? clean : price;
    }

    protected levelToTick(level: number, above: boolean): number {
        const ctx = this.ctx;
        const tick = Number(ctx.mintick);
        if (!Number.isFinite(tick) || tick <= 0 || !Number.isFinite(level)) return level;
        const n = level / tick;
        // A level within 10^-(d + 2) of a tick of a tick, d the tick's decimal places, is that tick; only one
        // further away goes to the tick away from the market. TradingView, v1 to v6 (_probes/r4e1-2026-12/b4 eps,
        // BINANCE:BTCUSDT 1h, tick 0.01): stops and limits 300 +/- d from the close, d = 1e-8 to 1e-5: those
        // 0.99999e-4 tick off a tick fill at that tick, those 1.00001e-4 and more at the next one out, on all four
        // sides; v2 and v6 (b4x epsx, BINANCE:XRPUSDT, tick 0.0001): 2e-7 tick off fills at the tick, 1.0000003e-6
        // tick off at the next one out (so the slack is not 1e-4 tick everywhere, nor a fraction of the price).
        // 74ca45ea: a short's limit of 83993.86999970741 fills at 83993.87. (7334.5125/0.01 is 733451.2499999999
        // and 80148.10000000002/0.01 is 8014810.000000002: float noise, far inside it.)
        // The slack never goes below the float noise of `level / tick` itself (a few ulps of n): with a tick of 1e-8 a
        // level of 1.00000013 gives n = 100000013.00000001, 1.5e-8 off the tick, past 10^-10 (PR #46 review). At the
        // probed sizes (n up to ~1e7) the noise term is below 1e-8 and the probed slack decides.
        const places = Math.min(12, Math.max(0, Math.ceil(-Math.log10(tick) - 1e-9)));
        const near = Math.round(n);
        if (Math.abs(n - near) < Math.max(Math.pow(10, -(places + 2)), Math.abs(n) * 4e-16)) return this.exactTick(near * tick);
        return this.exactTick((above ? Math.ceil(n) : Math.floor(n)) * tick);
    }

    protected fillPrice(level: number, open: number, worseIsHigher: boolean): number {
        if (!Number.isFinite(open)) return level;
        return worseIsHigher ? Math.max(level, open) : Math.min(level, open);
    }

    protected livesYet(placedBar: number): boolean {
        const ctx = this.ctx;
        // Re-running a bar after a fill (`calc_on_order_fills`): what the re-run
        // placed is matched against the rest of the same bar.
        if (ctx.intrabar) return placedBar <= ctx.currentBarIndex;
        return placedBar < ctx.currentBarIndex;
    }

    /**
     * One step of `calc_on_order_fills`: fills the FIRST pending entry or exit
     * the rest of the bar's path reaches, no later than position `upTo`, and
     * moves the cursor there. Returns the path position it filled at, or null
     * when nothing more is reached. Market orders are not handled here (they
     * fill at a tick's price, see `Context.runBarWithFills`).
     */
    processIntrabarStep(upTo: number = Infinity): number | null {
        const before = this.ctx.filledOrderCount;
        // A candidate that does not fill is spent (dropped or marked), so this
        // ends: every pass either fills, or removes the order it picked.
        for (;;) {
            const picked = this.pickIntrabar(upTo);
            if (picked === "none") return null;
            if (this.ctx.filledOrderCount !== before) return this.ctx.intrabar!.cursor;
        }
    }

    private pickIntrabar(upTo: number): "none" | "picked" {
        const ctx = this.ctx;
        const ib = ctx.intrabar!;
        const rs = this.syncRiskState();

        const whole = barPath(ctx.open, ctx.high, ctx.low, ctx.close);
        const k = Math.min(Math.floor(ib.cursor), whole.length - 1);
        const f0 = ib.cursor - k;
        const from = whole[k] + ((whole[Math.min(k + 1, whole.length - 1)] - whole[k]) * f0);
        const rest = [from, ...whole.slice(k + 1)];
        // The risk checks see only the path still ahead: a stop entry filled on the way up is not judged at the open
        // it was not yet in (see `riskGate`).
        if (this.riskGate(rs, ctx.high, ctx.low, rest)) return "none";
        // A position on the remaining path, as a position on the whole one.
        const global = (at: number): number => {
            if (!Number.isFinite(at)) return at;
            const j = Math.floor(at), f = at - j;
            return j === 0 ? k + f0 + f * (1 - f0) : k + j + f;
        };
        // The first position on `rest` at which the price is at or beyond `level`.
        const reach = (level: number, up: boolean): { price: number; at: number } | null => {
            if (Number.isNaN(level)) return null;
            if (up ? rest[0] >= level : rest[0] <= level) return { price: rest[0], at: 0 };
            for (let i = 1; i < rest.length; i++) {
                const a = rest[i - 1], b = rest[i];
                if (up ? (b > a && b >= level) : (b < a && b <= level)) {
                    const px = up ? Math.max(level, a) : Math.min(level, a);
                    return { price: px, at: i - 1 + (px - a) / (b - a) };
                }
            }
            return null;
        };

        // The earliest candidate wins; an entry before an exit at the same point.
        type Pick = { at: number; local: number; rank: number; run: () => void };
        let best: Pick | null = null;
        const consider = (c: Pick) => {
            if (!best || c.at < best.at || (c.at === best.at && c.rank < best.rank)) best = c;
        };

        const entries = this.getPendingEntries();
        for (const [id, ord] of entries.entries()) {
            if (rs.daily_filled_orders >= rs.max_intraday_filled_orders) break;
            if (!this.livesYet(ord.placedBar)) continue;
            const buying = ord.dir === direction.long;
            // Held back by `pyramiding`: still working, but not fillable now.
            if (ord.pyrOk !== true && this.pyramidingBlocks(buying, ord.exempt === true)) continue;
            const limitLevel = this.levelToTick(ord.limit, !buying);
            const lim = reach(limitLevel, !buying);
            const stp = reach(this.levelToTick(ord.stop, buying), buying);
            const hit = lim && (!stp || lim.at <= stp.at) ? lim : stp;
            if (!hit) continue;
            const onLimit = hit === lim;
            consider({ at: global(hit.at), local: hit.at, rank: 0, run: () => {
                this.pyrFree = ord.pyrOk === true;
                this.admitPassStart = ord.pyrOk === true && ord.placedSize !== undefined
                    ? { size: ord.placedSize, avgPrice: ord.placedAvg ?? ctx.position.avgPrice } : undefined;
                try {
                const filled = this.entry(id, ord.dir, ord.qty, Number.NaN, Number.NaN,
                    ord.oca_name, ord.oca_type, "", undefined, "", hit.price, onLimit, ord.exempt,
                    this.sizingPriceFor(onLimit ? limitLevel : undefined),
                    ord.nets === true && ord.placedSize === (ctx.intrabar?.startSize ?? ctx.position.size), ord.placedEquity);
                if (filled) {
                    entries.delete(id);
                    this.applyEntryOCA(entries, ord, this.sizingPriceFor(onLimit ? limitLevel : undefined) ?? hit.price);
                } else if (!this.pyramidingBlocks(buying, ord.exempt === true)) {
                    entries.delete(id);
                }
                } finally { this.pyrFree = false; this.admitPassStart = undefined; }
            } });
        }

        const exits = this.getPendingExits();
        const trailWalks: { exit: PendingExit; unit: ExitUnit; st: { trail_peak: number } }[] = [];
        if (ctx.position.size !== 0 && exits.size > 0) {
            const isLong = ctx.position.size > 0;
            this.armExitUnits(exits);
            for (const exit of exits.values()) {
                const exitId = exit.id;
                for (const unit of exit.units ?? []) {
                    if (unit.filled || !this.livesYet(unit.placedBar) || this.openQty(unit.id) <= 0) continue;
                    // Walk a copy of the trail state: a walk that is not taken must not move the peak.
                    const st = { trail_peak: unit.trail_peak };
                    const path = this.walkExit(exit, st, unit.basis, isLong, rest[0], 0, 0, 0, rest);
                    trailWalks.push({ exit, unit, st });
                    if (!path.hit) continue;
                    const hit = path.hit;
                    // Exits come after entries at the same point.
                    consider({ at: global(path.at), local: path.at, rank: 1, run: () => {
                        unit.trail_peak = st.trail_peak;
                        const n = ctx.filledOrderCount;
                        this.fillExitHit(rs, exits, exitId, exit, unit, hit, isLong);
                        if (ctx.filledOrderCount === n) unit.filled = true;
                    } });
                }
            }
        }

        const margin = this.intrabarMarginCall(whole, ib.cursor);
        if (margin) consider({ at: margin.at, local: margin.at - k, rank: margin.at === 0 ? -1 : 2, run: margin.run });

        const pick = best as Pick | null;
        const isTrail = (e: PendingExit) => !(Number.isNaN(e.trail_price) && Number.isNaN(e.trail_points));
        // Nothing more on the bar: every trail has walked the rest of it.
        if (!pick) { if (upTo === Infinity) for (const w of trailWalks) if (isTrail(w.exit)) w.unit.trail_peak = w.st.trail_peak; return "none"; }
        if (pick.at > upTo + 1e-12) return "none";
        // The other trails move their peaks up to the fill.
        {
            const j = Math.floor(pick.local), f = pick.local - j;
            const sub = rest.slice(0, j + 1);
            if (f > 0 && j + 1 < rest.length) sub.push(rest[j] + (rest[j + 1] - rest[j]) * f);
            const isLong = ctx.position.size > 0;
            for (const w of trailWalks) if (isTrail(w.exit)) {
                const st2 = { trail_peak: w.unit.trail_peak };
                this.walkExit(w.exit, st2, w.unit.basis, isLong, sub[0], 0, 0, 0, sub);
                w.unit.trail_peak = st2.trail_peak;
            }
        }
        // Where the fill happened is where the next step starts from.
        ib.cursor = Math.max(ib.cursor, pick.at);
        const i = Math.min(Math.floor(ib.cursor), whole.length - 1);
        ib.price = whole[i] + (whole[Math.min(i + 1, whole.length - 1)] - whole[i]) * (ib.cursor - i);
        pick.run();
        return "picked";
    }

    /**
     * The margin call a `calc_on_order_fills` bar meets next on its path `whole`, from path position `cursor` on: the
     * position it is made at (a vertex of the path) and what it does. None before v4 (see V4Broker).
     */
    protected intrabarMarginCall(_whole: number[], _cursor: number): { at: number; run: () => void } | null {
        return null;
    }

    processPendingOrders(high: number, low: number): void {
        const ctx = this.ctx;
        // Once per bar. `Context.setBar` calls this for every run, and the strategy
        // test harness calls it directly as well; without a guard the second call
        // would fill a pending entry that the first one just placed.
        const state = ctx as any;
        if (state._ordersProcessedBar === ctx.currentBarIndex) return;
        state._ordersProcessedBar = ctx.currentBarIndex;

        const rs = this.syncRiskState();
        if (this.riskGate(rs, high, low)) return;
        this.processBarOrders(rs, high, low);
    }

    /**
     * The risk checks that run before any order is matched: true when one of
     * them halted the strategy (and so ends the bar's order processing).
     */
    /** The bar whose `max_intraday_loss` close waits for its close run (see `riskGate`). */
    private riskCloseAtBarEnd: number | undefined;

    /** Makes the `max_intraday_loss` close `riskGate` held back to the end of a `calc_on_order_fills` bar. */
    settleRiskCloseAtBarEnd(): void {
        const ctx = this.ctx;
        if (this.riskCloseAtBarEnd !== ctx.currentBarIndex) return;
        this.riskCloseAtBarEnd = undefined;
        this.getRiskState().is_halted = true;
        if (ctx.position.size !== 0) this.closeAt("Close Position (Max intraday Loss)", ctx.close, "Close Position (Max intraday Loss)");
        this.cancel_all();
    }

    protected riskGate(rs: any, high: number, low: number, rest?: number[]): boolean {
        const ctx = this.ctx;
        // On a `calc_on_order_fills` step, the path still ahead: its first price stands for the open, its extremes
        // for the bar's. TradingView v3 to v6 (_probes/r2rev-2026-12/k9, BTCUSDT 1h, max_intraday_loss(100) and a
        // stop entry): a long stopped in at 84618.9 on the way from the low to the high was closed at that bar's close
        // (84478.06, a loss of 140.84), not at the open or the low it never held; one stopped in at 84394.62 with
        // nothing worse ahead was not closed.
        const startPrice = rest ? rest[0] : ctx.open;
        if (rest) {
            if (this.riskCloseAtBarEnd === ctx.currentBarIndex) return true;
            high = Math.max(...rest); low = Math.min(...rest);
        }

        // --- Max Intraday Loss check ---
        if (!rs.is_halted && !Number.isNaN(rs.max_intraday_loss) && ctx.position.size !== 0) {
            // A profit a trade closed at this bar's open realized is not counted yet, a loss is: TradingView v3 to v6
            // (_probes/r2t-2026-12/mil2, mil3): a long reversed at an open with 194 of profit, the day's loss 283
            // counting that profit and 477 without it against a 460 limit, halted there; a long reversed at an open
            // with 775 of loss halted at that bar's high only with the loss counted (1083 against 975; 308 without).
            const kept = this.cashBeforeOpenFills;
            const cash = kept && kept.bar === ctx.currentBarIndex ? Math.min(kept.cash, ctx.cash) : ctx.cash;
            const breachedAt = (price: number): boolean => {
                const currentEquity = cash + (price - ctx.position.avgPrice) * ctx.position.size;
                return isPercentType(rs.max_intraday_loss_type)
                    ? (rs.start_equity > 0 ? ((rs.start_equity - currentEquity) / rs.start_equity) * 100 : 0) >= rs.max_intraday_loss
                    : (rs.start_equity - currentEquity) >= rs.max_intraday_loss;
            };
            // Checked at the open first (after the open's market fills), then at the bar's worst price. A position
            // the open already breaches is closed there: TradingView v3 to v6 (_probes/r2t-2026-12/mil2), a long
            // reversed at an open that breached became a short closed at that same open, a zero-length trade.
            const worstPrice = breachedAt(startPrice) ? startPrice : ctx.position.size > 0 ? low : high;
            const breached = breachedAt(worstPrice);

            if (breached) {
                // Reached only at the close: closed after the bar's close run, which still sees the position.
                // TradingView v3 to v6 (k9): on each of the 13 bars where a stop entry was closed at the close, the
                // plotted strategy.position_size was 1.
                if (rest && worstPrice !== startPrice) {
                    const i = rest.indexOf(worstPrice);
                    if (i > 0 && i === rest.length - 1) { this.riskCloseAtBarEnd = ctx.currentBarIndex; return true; }
                }
                rs.is_halted = true;

                // Closed at the bar's worst price (the low for a long, the high for a short), not at the level that
                // breached: TradingView v2 to v6 (_probes/r2t-2026-12/mil), 33 of 33 liquidations at that extreme,
                // named "Close Position (Max intraday Loss)".
                this.closeAt("Close Position (Max intraday Loss)", worstPrice, "Close Position (Max intraday Loss)");

                this.cancel_all();
                return true;
            }
        }

        // Global risk checks
        this.consLossHaltAtOpen(rs);
        if (this.checkRiskHalt(rs)) {
            this.cancel_all();
            if (ctx.position.size !== 0 && !rs.halt_keeps_position) this.closeAt("Risk Halt", ctx.open);
            return true;
        }

        // If halted from previous bar, block everything
        if (rs.is_halted) {
            this.cancel_all();
            if (ctx.position.size !== 0 && !rs.halt_keeps_position) this.closeAt("Risk Halt", ctx.open);
            return true;
        }
        return false;
    }

    /**
     * A stop-limit entry on the bar's path `points`: the stop triggers where the path reaches it, and only from there
     * does the limit wait for its price; it fills at the price the path is at when the limit is met (the trigger
     * itself when the limit allows it). Null when it does not fill on this path. TradingView v1 to v6
     * (_probes/r4e2-2026-12/stoplim): a long with stop = limit = the high + 0.01 fills at that level when a later bar
     * rises to it, not at a lower open; with the stop above the limit it fills only when the price comes back down
     * to the limit after the trigger, on that bar or a later one (where it is a plain limit: `PendingEntry.triggered`).
     * The engine filled the limit at the open, the stop never reached.
     */
    protected stopLimitFill(points: number[], stop: number, limit: number, buying: boolean): { price: number; at: number } | null {
        const stopAt = pathReach(points, stop, buying);
        if (!Number.isFinite(stopAt)) return null;
        const rest = restOfPath(points, stopAt);
        const limAt = pathReach(rest, limit, !buying);
        if (!Number.isFinite(limAt)) return null;
        return { price: limAt === 0 ? this.toTick(rest[0]) : limit, at: onWholePath(stopAt, limAt) };
    }

    /** Where the bar's path `whole` reaches a pending entry's level (Infinity: not on this bar). */
    protected entryReach(o: PendingEntry, whole: number[]): number {
        const b = o.dir === direction.long;
        const limit = this.levelToTick(o.limit, !b);
        const stop = this.levelToTick(o.stop, b);
        // A stop-limit order is a limit only once its stop has triggered: the limit
        // is looked for on the path from there, not on the whole bar.
        if (o.triggered) return pathReach(whole, limit, !b);
        if (!Number.isNaN(limit) && !Number.isNaN(stop)) {
            const stopAt = pathReach(whole, stop, b);
            if (!Number.isFinite(stopAt)) return Infinity;
            return onWholePath(stopAt, pathReach(restOfPath(whole, stopAt), limit, !b));
        }
        return Math.min(pathReach(whole, limit, !b), pathReach(whole, stop, b));
    }

    /** Whether a pending entry that is alive on this bar is reached on its path before position `at`. */
    protected entryReachedBefore(at: number, whole: number[]): boolean {
        for (const o of this.getPendingEntries().values()) {
            if (this.livesYet(o.placedBar) && this.entryReach(o, whole) < at) return true;
        }
        return false;
    }

    /** Matches the pending entries and exits against the whole bar. */
    protected processBarOrders(rs: any, high: number, low: number): void {
        const ctx = this.ctx;
        // `nets` was probed for a fill on a bar that starts with the position the order
        // was placed against (see `PendingEntry.nets`).
        const startSize = ctx.position.size;

        // 1. Process Pending Entries (strategy.order)
        const entries = this.getPendingEntries();
        const filledEntryIds: string[] = [];
        // The broker emulator's path through the bar, and where along it each trade
        // opened on this bar was filled (by trade uid). An exit of such a trade walks
        // only the rest of the path: the prices before the entry filled cannot close
        // a position that did not exist yet. TradingView, a long stop entry on a bar
        // whose low is nearer the open (open, low, high, close): the low came first,
        // so a stop-loss below the fill but above the low does not fill on that bar;
        // on a bar whose high is nearer the open, the low comes after the entry and
        // the same stop-loss fills there (dev-docs/tv-parity/_probes/samebar-exit).
        const whole = barPath(ctx.open, high, low, ctx.close);
        const openedAt = new Map<string, number>();

        // In the order the bar's path reaches them, not the order they were placed: a
        // short stop below the open fills before a long stop above it when the low comes
        // first (_probes/two-entries, case B). Judged-at-placement versions only, as probed.
        let pending: Array<[string, PendingEntry]> = [...entries.entries()];
        if (this.entryFixedAtPlacement() && pending.length > 1) {
            const reachAt = (o: PendingEntry): number => this.entryReach(o, whole);
            pending = pending.map(e => [e, reachAt(e[1])] as const)
                .sort((x, y) => x[1] - y[1]).map(x => x[0]);
        }

        // How far along the bar's path the latest entry fill of this pass was (0: none, or at the open).
        let fillCursor = 0;
        // The exits of the position the bar starts with that the path reaches before any entry fill first.
        // TradingView, n19 (v4, EVWBB): short 1 with its stop-loss at 91072.74 and a long stop entry at 91981.73
        // on a bar that goes open, low, high: the short is stopped out at 91072.74, then the long fills.
        if (this.entryFixedAtPlacement() && ctx.position.size !== 0 && pending.length) {
            let firstEntryAt = Infinity;
            for (const [, o] of pending) {
                if (!this.livesYet(o.placedBar)) continue;
                const b = o.dir === direction.long;
                const lim = this.levelToTick(o.limit, !b), stp = this.levelToTick(o.stop, b);
                firstEntryAt = Math.min(firstEntryAt, pathReach(whole, lim, !b), pathReach(whole, stp, b));
            }
            if (firstEntryAt > 0 && Number.isFinite(firstEntryAt)) this.fillExitsOnPath(rs, high, low, whole, openedAt, firstEntryAt);
        }

        // The exits of the position held now, for a `strategy.entry` stop or limit that fills at the same price
        // on the same tick. TradingView fills the two in the order the script last placed them (an exit's unit
        // for a trade filled after the call dates from that fill), and an exit that comes second still fills
        // although the entry has closed its trade: it opens a trade the other way under the exit's id.
        // Probe r6 exitov/01 (v5, BINANCE:BTCUSDT 1h): long 1, then Short 3 stop and exit XL stop through
        // the market on one bar: Short called first -> Short 3 + XL 1 (pos -4); XL called first -> XL closes
        // the long, Short opens 3 + 1 (pos -4); two shorts 1 + 2 then Long 5 before exit XS -> Long 5, XS 1,
        // XS 2 (pos 8). n56 (v5, pyramiding): the trades its "By signals" table credits to ExitLong/ExitShort.
        // `long`: the side of the trade the exit's unit holds.
        type SameTick = { exitId: string; exit: PendingExit; unit: ExitUnit; hit: { price: number; kind: string }; qty: number; seq: number; at: number; long: boolean; done?: boolean };
        let sameTick: SameTick[] = [];
        const sameTickOf = (opened: boolean): SameTick[] => {
            const exits = this.getPendingExits();
            const long = ctx.position.size > 0;
            return this.collectExitHits(high, low, whole, openedAt, true)
                .filter(h => openedAt.has(h.unit.uid) === opened)
                .map(h => ({ exitId: h.exitId, exit: h.exit, unit: h.unit, hit: h.hit, at: h.at,
                    qty: Math.min(this.reservedQty(exits, h.unit), Math.abs(ctx.position.size)),
                    seq: Math.max(h.unit.seq ?? 0, Broker.createdSeq(h.exit)), long }));
        };
        if (this.entryFixedAtPlacement() && ctx.position.size !== 0 && pending.some(([, o]) => !o.exempt) && this.getPendingExits().size) {
            sameTick = sameTickOf(false);
        }
        const tick = Number(ctx.mintick) > 0 ? Number(ctx.mintick) : 0;

        // `pyramiding` judges every stop/limit entry of this pass against the position the pass starts with.
        // TradingView probe _probes/trades-2026-12/pyr-stops (v5, 1h, pyramiding = 0): two long stops placed
        // while flat and both reached on one bar both fill, 19 of 19 pairs; a stop placed with a market entry
        // is refused once the market order has filled at the open (_probes/trades-2026-12/pyr-placed, 10 of 10).
        // Capture da7f5b16: two short stops on one bar.
        (ctx as any)._pyrBase = { size: ctx.position.size, n: ctx.position.size === 0 ? 0 : this.pyramidCount() };
        const passStart = { size: ctx.position.size, avgPrice: ctx.position.avgPrice };
        try {
        for (const [id, ord] of pending) {
            // An OCA fill earlier in this pass may have cancelled it.
            if (entries.get(id) !== ord) continue;
            this.pyrFree = ord.pyrOk === true;
            // An order `pyramiding` admitted at its placement is admitted against the margin then too: a long stop placed
            // beside another while flat fills (and is margin-called) after the first filled on an earlier bar
            // (TradingView, v6 defaults: vprobe-tradesfix-2026-12/b1 ord0, E2 filled at 05:00 beside E1 held from 03:00).
            this.admitPassStart = ord.pyrOk === true && ord.placedSize !== undefined
                ? { size: ord.placedSize, avgPrice: ord.placedAvg ?? passStart.avgPrice } : passStart;
            // Check intraday filled orders limit
            if (rs.daily_filled_orders >= rs.max_intraday_filled_orders) break;
            if (!this.livesYet(ord.placedBar)) continue;

            // Snapped the same way an exit's levels are: a level the caller named
            // has to land on a tradeable increment, and rounding it toward the
            // market would fill at a price the order never agreed to. Buying, a
            // limit sits BELOW the market and a stop above; selling, the reverse.
            const buying = ord.dir === direction.long;
            const entryLimit = this.levelToTick(ord.limit, !buying);
            // A stop-limit triggered on an earlier bar is a plain limit now.
            const entryStop = ord.triggered ? Number.NaN : this.levelToTick(ord.stop, buying);

            let price = Number.NaN;
            let filledOnLimit = false;
            const stopLimit = !Number.isNaN(entryLimit) && !Number.isNaN(entryStop);
            let stopLimitAt = Infinity;
            if (stopLimit) {
                const pts = fillCursor > 0 ? restOfPath(whole, fillCursor) : whole;
                const hit = this.stopLimitFill(pts, entryStop, entryLimit, buying);
                if (hit) { price = hit.price; filledOnLimit = true; stopLimitAt = fillCursor > 0 ? onWholePath(fillCursor, hit.at) : hit.at; }
                // Its stop reached but not its limit: it waits as a limit from the next bar (stoplim SL2, 12-07: triggered
                // at 04:00, filled at the limit at 05:00 although the 05:00 path reaches the limit before the stop).
                else if (Number.isFinite(pathReach(pts, entryStop, buying))) ord.triggered = true;
            } else if (fillCursor > 0) {
                // An entry filled earlier on this bar's path: this one can only fill on the path after it.
                // [v3] QuantNomad Pivot Reversal: a short stop filled on the way down from an open at the long
                // stop's level; the long stop, matched against the whole bar, filled too, at a price the bar
                // had left behind (TradingView keeps the short).
                const rest = restOfPath(whole, fillCursor);
                const lim = Number.isNaN(entryLimit) ? Infinity : pathReach(rest, entryLimit, !buying);
                const stp = Number.isNaN(entryStop) ? Infinity : pathReach(rest, entryStop, buying);
                if (Number.isFinite(lim) && lim <= stp) { price = lim === 0 ? rest[0] : entryLimit; filledOnLimit = true; }
                else if (Number.isFinite(stp)) price = stp === 0 ? rest[0] : entryStop;
            } else if (buying) {
                // A limit waits for the price to FALL to it, a stop for it to
                // rise. Either way the open can have passed it already.
                if (!Number.isNaN(entryLimit) && low <= entryLimit) {
                    price = this.fillPrice(entryLimit, ctx.open, false);
                    filledOnLimit = true;
                } else if (!Number.isNaN(entryStop) && high >= entryStop) {
                    price = this.fillPrice(entryStop, ctx.open, true);
                }
            } else {
                if (!Number.isNaN(entryLimit) && high >= entryLimit) {
                    price = this.fillPrice(entryLimit, ctx.open, true);
                    filledOnLimit = true;
                } else if (!Number.isNaN(entryStop) && low <= entryStop) {
                    price = this.fillPrice(entryStop, ctx.open, false);
                }
            }

            // An entry filled earlier on this bar's path: the exits its trade (or any held trade) reaches between
            // that fill and this one fill first. TradingView, v3 to v6 (_probes/r3s-2026-12/twoent): a short stop
            // and a long stop on one bar going open, low, high; the short fills on the way down, its profit target
            // a few ticks lower fills before the low, then the long stop fills on the way up.
            if (fillCursor > 0 && !Number.isNaN(price) && ctx.position.size !== 0 && (Number.isNaN(entryLimit) || Number.isNaN(entryStop))) {
                const next = onWholePath(fillCursor, pathReach(restOfPath(whole, fillCursor), Number.isNaN(entryStop) ? entryLimit : entryStop, Number.isNaN(entryStop) ? !buying : buying));
                if (Number.isFinite(next) && next > fillCursor) this.fillExitsOnPath(rs, high, low, whole, openedAt, next);
            }

            // So are those of a trade an entry opened earlier on this bar's path, from where it opened: TradingView v4
            // (_probes/r4e2-2026-12/xorderJ J1, 2025-06-10 13:00; _probes/r4s2-2026-12/xnet J1, v1 to v6): flat, "up"
            // fills at its stop, then on the way down "dn" (placed flat, qty 1) nets that long at its stop, and the
            // exit "upx" of "up" at the same price still sells 1, opening a short under its id.
            if (!Number.isNaN(price) && !ord.exempt && this.entryFixedAtPlacement() && ctx.position.size !== 0 && openedAt.size
                && this.getPendingExits().size) {
                for (const h of sameTickOf(true)) if (!sameTick.some(x => x.unit === h.unit)) sameTick.push(h);
            }
            // The exits reached at this fill's price: those placed before the entry fill first.
            const same = Number.isNaN(price) || ord.exempt || !sameTick.length ? []
                : sameTick.filter(h => !h.done && !h.unit.filled && Math.abs(this.toTick(h.hit.price) - this.toTick(price)) <= tick / 2);
            const entrySeq = Broker.createdSeq(ord);
            for (const h of same) {
                if (h.seq >= entrySeq || ctx.position.size === 0 || (ctx.position.size > 0) !== h.long) continue;
                // One whose trade an earlier unit of the same exit sold (see exit(): a frozen exit's trade's unit comes
                // first) still sells its id's share before the entry: 9fa2e671 (v4, 2025-05-29 14:00: "Longs Exit" closes
                // both longs, then "Short" opens its 3).
                const own = (ctx.position.entries ?? []).some(t => t.uid === h.unit.uid);
                if (!own && !same.some(o => o !== h && o.done && o.exit === h.exit)) continue;
                if (this.openQty(h.unit.id) <= 0) continue;
                h.done = true;
                this.atPos(h.at, () => this.fillExitHit(rs, this.getPendingExits(), h.exitId, h.exit, h.unit, h.hit, h.long));
            }

            if (!Number.isNaN(price)) {
                const before = new Set((ctx.position.entries ?? []).map((t: any) => t.uid));
                // Where the bar's path reaches the order's level: the point the fill happens at.
                const at0 = stopLimit ? stopLimitAt : fillCursor > 0
                    ? onWholePath(fillCursor, pathReach(restOfPath(whole, fillCursor), filledOnLimit ? entryLimit : entryStop, filledOnLimit ? !buying : buying))
                    : pathReach(whole, filledOnLimit ? entryLimit : entryStop, filledOnLimit ? !buying : buying);
                const at = Number.isFinite(at0) ? at0 : 0;
                const heldAt = ctx.fillAt;
                ctx.fillAt = at;
                let filled: boolean;
                // The fill price goes in the LAST slot now: the Pine signature owns
                // the five before it (`limit`, `stop`, `oca_name`, `oca_type`,
                // `comment`, `when`, `alert_message`).
                // Placed as a reversal of a position an exit has since closed: still the size it was placed
                // with, the reversal included (n19: the long stop placed against a short of 1 opens 2 after the
                // short's stop-loss closed it earlier on the bar; 16 such trades of 2 in its history).
                let qtyAt: any = ord.qty;
                let flatReversal = 0;
                let flatOwn = 0;
                if (this.entryFixedAtPlacement() && (ctx.position.size === 0 || (ctx.position.size > 0) === buying)
                    && ord.placedSize !== undefined && ord.placedSize !== 0 && (ord.placedSize > 0) !== buying
                    // or a market close (strategy.close_all) flattened it at this bar's open, before the stop
                    // filled: TradingView still opens the size placed (84465540, v4: Long stop qty 1 placed against
                    // short 1 opens 2 after close_all closed the short at the open; 513 trades of 2..15 in its history)
                    // or a close placed after it on the placing bar flattened it bars before the stop filled: TradingView,
                    // v3 to v6 (_probes/r2t-2026-12/revstop2 A, strategy.cash): a short stop placed against two longs, then
                    // strategy.close("L") on the same bar, opens its own size plus the two longs' when it fills three bars
                    // after the close (3.86414 at 77534.38, every such trade of the four captures)
                    // or another entry placed with it reversed the position first, on the same bar: TradingView, v3
                    // to v6 (_probes/r2t-2026-12/revflip), long stops A and B of 1 placed against a short of 1; A
                    // reverses at its level, B fills higher on the bar with 2, on top of A's long of 1.
                    // So whatever flattened it, and whenever: TradingView, v3 to v6 (_probes/r2review-2026-12/f2), a long
                    // stop placed against a short of 1 opens 2 when the short's own exit stop closed it bars before (f2a),
                    // when an unrelated long opened in between under pyramiding 2 (f2b, 2 on top of its 1), and when
                    // strategy.close took the short on a later bar than the stop's placing bar (f2c).
                    ) {
                    const base = ord.qty === undefined ? this.defaultQty(this.sizingPriceFor(this.limitSizingPrice(ord, filledOnLimit, entryLimit, entryStop)) ?? price, ord.placedEquity, false, buying) : val(ord.qty);
                    // Without the floating-point dust of the sum: 0.09516 + 1.90332 is 1.9984799999..., which the size floor
                    // took to 1.99847; TradingView fills 1.99848 (_probes/r3rev2-2026-12/revqty3, 12-04).
                    qtyAt = Number((base + Math.abs(ord.placedSize)).toFixed(10));
                    if (ctx.position.size === 0) { flatReversal = Math.abs(ord.placedSize); flatOwn = base; }
                }
                // Placed as a reversal of a position that has changed since (a pyramided add, or an exit that
                // filled first on this tick): the order is still the size it was placed with, its own size plus
                // the position then, and it nets against the position it meets. n56 (v5): a long placed against a
                // short of 0.12118 (0.12134 + 0.12118) met 0.24201 after an exit took 0.00244 and opened 0.00051;
                // a short placed against a long of 0.24270 met 0.12378 after ExitLong took the rest.
                const placedOpp = this.entryFixedAtPlacement() && !ord.exempt && ord.placedSize !== undefined && ord.placedSize !== 0
                    && (ord.placedSize > 0) !== buying ? Math.abs(ord.placedSize) : 0;
                const held = ctx.position.size !== 0 && (ctx.position.size > 0) !== buying ? Math.abs(ctx.position.size) : 0;
                if (placedOpp > 0 && held > 0 && Math.abs(held - placedOpp) > ENTRY_EPS) {
                    const sizeAt = this.sizingPriceFor(this.limitSizingPrice(ord, filledOnLimit, entryLimit, entryStop));
                    const base = ord.qty === undefined ? this.defaultQty(sizeAt ?? price, ord.placedEquity, false, buying) : val(ord.qty);
                    const total = base + placedOpp;
                    if (!(total > 0)) filled = false;
                    else if (total < held - ENTRY_EPS) {
                        this.closeEntries(total, this.toTick(this.slip(price, !(ctx.position.size > 0))), undefined, { id: `Reverse for ${id}`, exitId: id, exitComment: ord.comment });
                        rs.daily_filled_orders++;
                        filled = true;
                    } else {
                        // What is left to open, without the floating-point dust of the two sizes' difference
                        // (0.01 + 2.0921 - 2.0757 is 0.026399999999999..., which the size floor takes to 0.02639).
                        const opens = Number((total - held).toFixed(10));
                        // One order, as any reversal: a cash_per_order fee is split between the part that closes and the part
                        // that opens, by quantity. TradingView, v4, v5 and v6 (vprobe-pr41-margin/bc m4_A_exit: cash_per_order 10,
                        // a long stop of 1 placed against a short of 2 that an exit has cut to 1 fills 1 + 2 of one order):
                        // the closed 1 pays 10 * 1/3 = 3.333, the opened 2 pays 10 * 2/3 = 6.667; one fee, not two.
                        const splits = opens > ENTRY_EPS && ctx.scriptMeta?.commission_type === commission.cash_per_order;
                        if (splits) {
                            this.cpoOrderShare = held / (held + opens);
                            this.cpoOpenShare = opens / (held + opens);
                        }
                        this.inReversal = opens > ENTRY_EPS;
                        try { this.closeAt(`Reverse for ${id}`, price, id, ord.comment); }
                        finally { this.inReversal = false; this.cpoOrderShare = undefined; }
                        // The closing part has filled: the order is spent even if what is left is refused.
                        if (opens > ENTRY_EPS) {
                            try { this.entry(id, ord.dir, opens, Number.NaN, Number.NaN, ord.oca_name, ord.oca_type,
                                ord.comment ?? "", undefined, "", price, filledOnLimit, ord.exempt, sizeAt, false, ord.placedEquity); }
                            finally { this.cpoOpenShare = undefined; }
                        }
                        filled = true;
                    }
                } else {
                    this.zeroPlacedFlat = ord.placedSize !== undefined && (ord.placedSize === 0 || (ord.placedSize > 0) === buying);
                    this.refusedForMargin = false;
                    // A reversal whose position an exit has closed first is judged on its own size alone: the part that
                    // reverses needs no margin (see the retry below).
                    if (flatReversal > 0 && !ord.exempt) this.admitQty = this.floorToMinContract(flatOwn, true);
                    try {
                        filled = this.entry(id, ord.dir, qtyAt, Number.NaN, Number.NaN,
                            ord.oca_name, ord.oca_type, ord.comment ?? "", undefined, "", price, filledOnLimit, ord.exempt,
                            this.sizingPriceFor(this.limitSizingPrice(ord, filledOnLimit, entryLimit, entryStop)), ord.nets === true, ord.placedEquity);
                        // A reversal whose position an exit has closed fills whole (its own size plus the position it was
                        // placed against) when the margin can fund its own size on the equity left after that exit, even if
                        // not the whole; when it cannot, it fills
                        // the reversing part alone: the size of that position, now opening the other way. TradingView v4, v5 and
                        // v6 at 100% margin (_probes/r3rev2-2026-12/revqty3: a long of 99% of equity, then a short stop of k times
                        // its size; k = 0.05, 0.25 and 0.5 fill (1 + k) times the long and are margin-called, k = 1.5 fills the
                        // long's size), and r3s-2026-12/revqty d, e (a short stop of 100% of the equity it was placed with,
                        // after the long's exit left less: the long's size, 2.14266).
                        if (!filled && this.refusedForMargin && flatReversal > 0 && ctx.position.size === 0 && !ord.exempt) {
                            this.admitQty = 0;
                            filled = this.entry(id, ord.dir, flatReversal, Number.NaN, Number.NaN,
                                ord.oca_name, ord.oca_type, ord.comment ?? "", undefined, "", price, filledOnLimit, ord.exempt,
                                this.sizingPriceFor(this.limitSizingPrice(ord, filledOnLimit, entryLimit, entryStop)), ord.nets === true, ord.placedEquity);
                        }
                    } finally { this.zeroPlacedFlat = false; this.refusedForMargin = false; this.admitQty = undefined; }
                }
                ctx.fillAt = heldAt;
                if (filled) {
                    if (at > fillCursor) fillCursor = at;
                    if (at > 0) for (const t of ctx.position.entries ?? []) if (!before.has(t.uid)) openedAt.set(t.uid!, at);
                }
                // Only a fill spends the order and cancels or reduces its OCA
                // group. One that `pyramiding` held back is still working: it
                // fills if an entry closes and frees the slot while its price
                // holds. (Whether TradingView keeps it or drops it is an open
                // question, see conformance/v5/parity/harness_strategy_exit_mix.)
                // Any other refusal -- margin, a size of nothing -- drops it.
                if (filled) {
                    filledEntryIds.push(id);
                    this.applyEntryOCA(entries, ord, this.sizingPriceFor(this.limitSizingPrice(ord, filledOnLimit, entryLimit, entryStop)) ?? price);
                    // The exits placed after it whose trades it closed: each still sells (buys) its trade's size.
                    for (const h of same) {
                        if (h.done || h.unit.filled || h.seq <= entrySeq || !(h.qty > 0)) continue;
                        if ((ctx.position.entries ?? []).some(t => t.uid === h.unit.uid) && ctx.position.size !== 0 && (ctx.position.size > 0) === h.long) continue;
                        h.done = true;
                        h.unit.filled = true;
                        this.atPos(h.at, () => this.openByExit(h.exitId, !h.long, h.qty, h.hit.price, h.hit.kind === "limit"));
                    }
                } else if (!this.pyramidingBlocks(buying, ord.exempt === true)) {
                    filledEntryIds.push(id);
                }
            }
        }
        } finally { (ctx as any)._pyrBase = undefined; this.pyrFree = false; this.admitPassStart = undefined; }
        for (const id of filledEntryIds) entries.delete(id);

        // 2. Process Pending Exits (strategy.exit)
        this.beforeBarExits(high, low, whole, openedAt);
        this.fillExitsOnPath(rs, high, low, whole, openedAt, Infinity);
    }

    /** Runs after this bar's entries have filled and before its exits do (V4Broker: a margin call on the way). */
    protected beforeBarExits(_high: number, _low: number, _whole: number[], _openedAt: Map<string, number>): void { }

    /**
     * The pending exits' fills on this bar, in path order; only those reached before `before` (a position on
     * the bar's path) when it is finite: the exits of the position the bar started with that come before an
     * entry on the path fill first (see processBarOrders).
     */
    protected fillExitsOnPath(rs: any, high: number, low: number, whole: number[], openedAt: Map<string, number>, before: number): void {
        const ctx = this.ctx;
        if (ctx.position.size === 0) return;

        const exits = this.getPendingExits();
        if (exits.size === 0) return;

        const isLong = ctx.position.size > 0;
        const hits = this.collectExitHits(high, low, whole, openedAt, Number.isFinite(before));
        if (Number.isFinite(before)) { const k = hits.findIndex(h => !(h.at < before)); if (k >= 0) hits.length = k; }

        for (const { exitId, exit: pendingExit, unit, hit, at } of hits) {
            if (ctx.position.size === 0 && this.frozenQtyOf(unit) === undefined) return;
            if (!this.unitLive(unit)) continue;
            this.atPos(at, () => this.fillExitHit(rs, exits, exitId, pendingExit, unit, hit, isLong));
        }
    }

    /**
     * Where along the bar's path each live exit unit of the open position is reached, in path order
     * (fillExitsOnPath). `skipTrails`: leave trailing exits out (they move their peak as they walk, so they
     * walk once, in the main pass).
     */
    protected collectExitHits(high: number, low: number, whole: number[], openedAt: Map<string, number>, skipTrails: boolean):
        Array<{ exitId: string; exit: PendingExit; unit: ExitUnit; hit: { price: number; kind: string }; at: number }> {
        const ctx = this.ctx;
        const exits = this.getPendingExits();
        const isLong = ctx.position.size > 0;

        this.armExitUnits(exits);

        // Every live unit walks the bar and says where along the broker emulator's
        // path (open, the nearer extreme, the other, close) it is reached. The fills
        // then happen in that order, not in the order the exits were placed
        // (TradingView's log, harness_strategy_reentry phase c: the limit first
        // when the open is closer to the high, the stop first when it is closer to
        // the low), and each takes the oldest trade whatever its own.
        const hits: Array<{ exitId: string; exit: PendingExit; unit: ExitUnit; hit: { price: number; kind: string }; at: number }> = [];
        for (const exit of exits.values()) {
            const exitId = exit.id;
            // A trailing exit moves its peak as it walks: it walks once, in the main pass.
            if (skipTrails && !(Number.isNaN(exit.trail_price) && Number.isNaN(exit.trail_points))) continue;
            // Performance: an exit with only absolute levels and no trail reads
            // nothing from its unit (`walkExit` has no side effect then either),
            // so every unit walks the bar to the same answer: once is enough. A
            // unit is kept for every trade the exit ever armed, and a position
            // that is reversed rather than closed leaves its units behind, so a
            // strategy that re-issues one `strategy.exit` per bar while reversing
            // collects thousands of unfilled units, and walking each one made a
            // long run quadratic (108,900 bars: 127 s, now 5.3 s).
            //
            // Invariant: while `levelsFixed`, `walkExit` must read nothing from
            // `unit` or `basis` (`basis`, `trail_peak`, `placedBar`, `opened`,
            // `uid`) and must change nothing. Anything that makes it do so for
            // such an exit has to narrow `levelsFixed` in the same edit, or the
            // shared answer is silently wrong for every unit but the first.
            // Guarded by tests/v1/runtime/broker_exit_sharing.test.ts.
            let shared: { hit: { price: number; kind: "limit" | "stop" | "trail" } | null; at: number } | undefined;
            const levelsFixed = Number.isNaN(exit.profit) && Number.isNaN(exit.loss)
                && Number.isNaN(exit.trail_price) && Number.isNaN(exit.trail_points);
            for (const unit of exit.units ?? []) {
                if (!this.livesYet(unit.placedBar) || !this.unitLive(unit)) continue;
                const from = openedAt.get(unit.uid);
                if (from !== undefined) {
                    // Opened on this bar: only the path after its entry filled.
                    const rest = restOfPath(whole, from);
                    const path = this.walkExit(exit, unit, unit.basis, isLong, rest[0], 0, 0, 0, rest, unit.basis);
                    if (path.hit) hits.push({ exitId, exit, unit, hit: path.hit, at: onWholePath(from, path.at) });
                    continue;
                }
                const path = levelsFixed
                    ? (shared ??= this.walkExit(exit, unit, unit.basis, isLong, ctx.open, high, low, ctx.close))
                    : this.walkExit(exit, unit, unit.basis, isLong, ctx.open, high, low, ctx.close, undefined,
                        // A trade that filled at this bar's open.
                        unit.uid.startsWith(`${ctx.currentBarIndex}:`) ? unit.basis : undefined);
                if (path.hit) hits.push({ exitId, exit, unit, hit: path.hit, at: path.at });
            }
        }
        // Exits the open has already passed all fill at the open: the one whose level is nearest the open first.
        // TradingView, v2 to v5 (_probes/r3s-2026-12/btc2 gapexits): a long with TP1 (50%, limit close - 200) placed
        // before TP2 (limit close - 100), both below the next open, closes 0.00195 at TP2 and then 0.00194 at TP1;
        // placed the other way round (TP1 at close - 100), TP1 first. Each keeps the share it was placed with.
        // Exits reached at one point fill in the order they were last placed (created, or re-created with other levels;
        // a unit for a trade filled after the call dates from that fill): TradingView v1 to v6 (_probes/r4s3-2026-12/b6
        // O3, pyramiding 2: exit("XB", "B") placed before B fills and exit("XA", "A") after, then both called again with
        // a new limit, XA first: XA fills first, selling A's trade; O1, not called again: XB first). Not units a
        // same-bar order re-sized, which keep the order that gave them their sizes (scale_out_exit_qty_tv). 9e312dd7, 26306e45.
        const bySeq = (x: { exit: PendingExit; unit: ExitUnit }, y: { exit: PendingExit; unit: ExitUnit }) =>
            x.unit.resizedQty !== undefined || y.unit.resizedQty !== undefined ? 0
                : Math.max(x.unit.seq ?? 0, Broker.createdSeq(x.exit)) - Math.max(y.unit.seq ?? 0, Broker.createdSeq(y.exit));
        // Only among the exits of ONE trade: those of different trades keep their order (the exits' order, as before), so
        // each still closes its own trade. TradingView, v2 to v6 (_probes/r3rev2-2026-12/pyr: pyramiding 2, B1 1 and B2 2
        // lower, then one exit with loss/profit whose B1 stop and B2 limit are both past the next open, or x1 a stop on B1
        // and x2 a limit on B2): B1 closes 1 and B2 closes 2, whichever level is nearer the open (44 trades, no split).
        hits.sort((x, y) => x.at - y.at || bySeq(x, y));
        const atOpen = (h: { at: number; hit: { kind: string } }) => h.at === 0 && (h.hit.kind === "limit" || h.hit.kind === "stop");
        const byTrade = new Map<unknown, number[]>();
        hits.forEach((h, i) => { if (atOpen(h)) { const k = h.unit.uid ?? h.unit; const l = byTrade.get(k); if (l) l.push(i); else byTrade.set(k, [i]); } });
        for (const idx of byTrade.values()) {
            if (idx.length < 2) continue;
            const tick = ctx.mintick > 0 ? ctx.mintick : 0.01;
            const s = isLong ? 1 : -1;
            const gap = new Map<object, number>();
            for (const i of idx) {
                const h = hits[i], ex = h.exit;
                const level = h.hit.kind === "limit"
                    ? this.levelToTick(this.pairLevel(ex.limit, h.unit.basis + s * ex.profit * tick, isLong, true), isLong)
                    : this.levelToTick(this.pairLevel(ex.stop, h.unit.basis - s * ex.loss * tick, isLong, false), !isLong);
                gap.set(h, Number.isFinite(level) ? Math.abs(level - ctx.open) : 0);
            }
            const group = idx.map((i) => hits[i]).sort((x, y) => gap.get(x)! - gap.get(y)! || bySeq(x, y));
            idx.forEach((i, j) => { hits[i] = group[j]; });
        }
        return hits;
    }

    /**
     * An entry that was pending when the exit was called gets its unit when
     * it fills, live from the bar after that call.
     */
    /** The bar from which a whole-position exit's arms take trade `t` that no arm names: see armExitUnits. */
    private firstArm(exit: PendingExit, t: { bar: number }): number | undefined {
        const bars = Object.values(exit.arms ?? {});
        if (bars.length === 0) return undefined;
        const first = Math.min(...bars);
        return t.bar >= first ? first : undefined;
    }

    protected armExitUnits(exits: Map<string, PendingExit>): void {
        const ctx = this.ctx;
        for (const pendingExit of exits.values()) {
            const units = (pendingExit.units ??= []);
            // A `from_entry` exit none of whose trades has filled yet also takes the trades of its entry id that open
            // after the call, from the bar they open on: TradingView v3 to v6 (_probes/r2t-2026-12/lateunit), shorts
            // "S" filled at 02:00, 06:00 and 10:00 with one exit("XL", from_entry="S") called at 02:00 closed the
            // 06:00 short with the first when XL filled at 09:00; once the exit has filled for one trade, a short that
            // opens later is not taken (v6: XT filled for the 02:00 short inside the 06:00 bar, after the 06:00 short
            // opened at that open; the 06:00 short was taken, the 10:00 one not).
            const takesLater = !!pendingExit.from_entry && units.length > 0 && !units.some(u => u.filled);
            for (const t of ctx.position.entries ?? []) {
                if (takesLater && t.id === pendingExit.from_entry && !this.hasUnit(units, t.uid)) {
                    units.push({ uid: t.uid!, id: t.id, basis: t.price, opened: t.opened, placedBar: ctx.currentBarIndex - 1, trail_peak: Number.NaN, filled: false, seq: t.seq });
                    continue;
                }
                // One with no from_entry, kept because an entry was pending when it was called, takes the trade of any
                // entry that fills while it waits, placed before the call or after it, on that bar or a later one:
                // TradingView, v4 to v6 (_probes/r4e1-2026-12/b12 xarm, with and without process_orders_on_close):
                // entry("L", stop far away), exit("X"), then a short stop entry filled at the next open: X closes the
                // short. 061ae102: "Long Exit", called while a long stop was pending, closes a short two days later at
                // its fill.
                const armed = pendingExit.arms?.[t.id] ?? (pendingExit.from_entry ? undefined : this.firstArm(pendingExit, t));
                if (armed === undefined || (pendingExit.from_entry && pendingExit.from_entry !== t.id)) continue;
                if (this.hasUnit(units, t.uid)) continue;
                units.push({ uid: t.uid!, id: t.id, basis: t.price, opened: t.opened, placedBar: armed, trail_peak: Number.NaN, filled: false, seq: t.seq });
            }
        }
    }

    /**
     * Whether, under `process_orders_on_close`, a `strategy.exit` stop or limit that
     * the bar's close has already passed fills at that close, on the bar that placed it
     * (v4, v5, v6). v3 and earlier have no `process_orders_on_close`.
     */
    protected fillsBreachedExitAtClose(): boolean { return false; }

    /**
     * The entry side of the close-of-bar pass. Under `process_orders_on_close` a `strategy.entry` /
     * `strategy.order` stop or limit placed on this bar whose level the close has already passed fills at that
     * close, like a market order. TradingView probe _probes/trades-2026-12/pooc-entry-breach (v5, 39 of 39:
     * a short stop above the high, a long limit above the close, a long stop below the low, a short limit below
     * the close, each filled at its placing bar's close) and captures with a short entry stop = high + ATR; the
     * engine filled them at the next open. A stop-limit whose stop and limit the close both meets fills at
     * that close too (TradingView v4, v5, v6, _probes/r3s-2026-12/pooc: limit=close, stop=close, entered at the
     * placing bar's close; the engine entered at the next bar). One whose limit the close does not meet is left
     * to the bar walk (not evidenced).
     */
    fillBreachedEntriesAtClose(): void {
        if (!this.fillsBreachedExitAtClose() || !this.fillsOnClose()) return;
        const ctx = this.ctx;
        const entries = this.getPendingEntries();
        if (entries.size === 0) return;
        const rs = this.syncRiskState();
        if (rs.is_halted) return;
        for (const [id, ord] of [...entries.entries()]) {
            if (entries.get(id) !== ord) continue;
            if (ord.placedBar > ctx.currentBarIndex) continue;
            if (rs.daily_filled_orders >= rs.max_intraday_filled_orders) break;
            const buying = ord.dir === direction.long;
            const entryLimit = this.levelToTick(ord.limit, !buying);
            const entryStop = this.levelToTick(ord.stop, buying);
            const c = ctx.close;
            let filledOnLimit = false;
            if (!Number.isNaN(entryLimit) && !Number.isNaN(entryStop)) {
                if (!(buying ? c >= entryStop && c <= entryLimit : c <= entryStop && c >= entryLimit)) continue;
                filledOnLimit = true;
            } else if (!Number.isNaN(entryLimit)) {
                if (buying ? c <= entryLimit : c >= entryLimit) filledOnLimit = true; else continue;
            } else if (!Number.isNaN(entryStop)) {
                if (!(buying ? c >= entryStop : c <= entryStop)) continue;
            } else continue;
            const sizeAt = this.sizingPriceFor(this.limitSizingPrice(ord, filledOnLimit, entryLimit, entryStop));
            const filled = this.entry(id, ord.dir, ord.qty, Number.NaN, Number.NaN,
                ord.oca_name, ord.oca_type, "", undefined, "", c, filledOnLimit, ord.exempt,
                sizeAt, ord.nets === true, ord.placedEquity);
            if (filled) {
                entries.delete(id);
                this.applyEntryOCA(entries, ord, sizeAt ?? c);
            }
        }
    }

    /**
     * The close-of-bar pass of `process_orders_on_close` for exits: a stop or limit whose
     * level the close is already beyond fills at the close, as the close's market fills do.
     * TradingView, a position entered at the close of every 20th bar and given a
     * `strategy.exit` already beyond the close on the next bar, 380 trades per run, every exit
     * on the bar that placed the order at that bar's close:
     *   v6: long stop, long limit, short stop, short limit (dev-docs/tv-parity/_probes/
     *       pooc-stop-breach/run-20261113);
     *   v5: long stop (same run), long limit, short stop, short limit (run-20261113-review).
     * An exit placed on the SAME bar as the entry is live at that close too: with the exit
     * issued right after the entry, already beyond the close, TradingView closes the trade at
     * the entry's own close, a zero-length trade, 380/380 for v5 long stop and long limit and
     * v6 long stop, long limit and short stop (run-20261113-review). That is why this pass has
     * no `livesYet` gate: at the close, an order placed on this bar counts.
     * Also a v6 strategy capture with a `strategy.exit` stop re-issued every bar: a bar whose
     * high lifted the stop well above its close closed every open entry at that close (with
     * the script's 2 ticks of slippage), after the same close had filled a scale-out market
     * order.
     *
     * An exit that also has a trailing stop is no different: its stop or limit beyond the close
     * fills at that close, on the placing bar or the entry's own bar (TradingView v4, v5, v6,
     * _probes/r2t-2026-12/pooctrail: limit + trail_points, stop + trail_points, a short's limit
     * + trail placed with the entry, 220 trades per version). The trailing stop itself is left to
     * the bar walk (a trail_price exit with an offset activated at the close filled on the next bar there), but
     * one with a zero offset fills at the close (below).
     */
    fillBreachedExitsAtClose(): void {
        if (!this.fillsBreachedExitAtClose() || !this.fillsOnClose()) return;
        const ctx = this.ctx;
        const exits = this.getPendingExits();
        if (exits.size === 0) return;
        if (ctx.position.size === 0 && !this.hasFrozenUnits(exits)) return;
        const rs = this.syncRiskState();
        if (rs.is_halted) return;
        this.armExitUnits(exits);
        const isLong = ctx.position.size > 0;
        const tick = ctx.mintick > 0 ? ctx.mintick : 0.01;
        const s = isLong ? 1 : -1;
        for (const exit of exits.values()) {
            const exitId = exit.id;
            for (const unit of exit.units ?? []) {
                if (ctx.position.size === 0 && this.frozenQtyOf(unit) === undefined) return;
                if (!this.unitLive(unit)) continue;
                // The same levels `walkExit` reads, on the favourable (limit) and adverse (stop) side.
                const stop = this.levelToTick(this.pairLevel(exit.stop, unit.basis - s * exit.loss * tick, isLong, false), !isLong);
                const limit = this.levelToTick(this.pairLevel(exit.limit, unit.basis + s * exit.profit * tick, isLong, true), isLong);
                const stopHit = !Number.isNaN(stop) && s * ctx.close <= s * stop;
                const limitHit = !Number.isNaN(limit) && s * ctx.close >= s * limit;
                if (!stopHit && !limitHit) {
                    // A trailing stop with a zero offset whose activation level the close has reached fills at that
                    // close too: TradingView, v4 to v6 (_probes/r4e1-2026-12/b8 pooctrl, slippage 3): a long's
                    // exit(trail_price = close - 10, trail_offset = 0), or trail_points = 0 with the close above the
                    // entry, sells at the placing bar's close less 3 ticks, not at the next open (41c229ad).
                    if (Math.trunc(Number.isNaN(exit.trail_offset) ? 0 : exit.trail_offset) !== 0) continue;
                    const activation = this.levelToTick(this.pairLevel(exit.trail_price, unit.basis + s * exit.trail_points * tick, isLong, true), isLong);
                    if (Number.isNaN(activation) || !(s * ctx.close >= s * activation)) continue;
                    this.fillExitHit(rs, exits, exitId, exit, unit, { price: ctx.close, kind: "trail" }, isLong);
                    continue;
                }
                this.fillExitHit(rs, exits, exitId, exit, unit, { price: ctx.close, kind: stopHit ? "stop" : "limit" }, isLong);
            }
        }
    }

    /** Fills one exit unit at the level `hit` says the bar reached. */
    protected fillExitHit(
        rs: any, exits: Map<string, PendingExit>, exitId: string, pendingExit: PendingExit, unit: ExitUnit,
        hit: { price: number; kind: string }, isLong: boolean,
    ): void {
        const ctx = this.ctx;
        {
            const exitOnLimit = hit.kind === "limit";
            const exitOnTrail = hit.kind === "trail";

            // Closing a long is a sell, closing a short a buy — slippage is
            // adverse either way. But only on the STOP leg: a limit order
            // fills at its price or better, and slipping the take-profit
            // recorded it filling WORSE than the limit, which is something a
            // limit order cannot do. Every take-profit trade's P&L was short
            // by `slippage * mintick * qty`.
            const executedPrice = exitOnLimit
                ? this.toTick(hit.price)
                : this.toTick(this.slip(hit.price, !isLong));
            const frozen = this.frozenQtyOf(unit);
            // Each unit sells its trade's share (`qty`, else `qty_percent` of what
            // the trade opened, else all of it), less what the units before it
            // have reserved on the same entry id, and never more than the id owns.
            // A unit re-sized by a same-bar order (`resizedQty`) sells that, within what its id still owns.
            const owned = this.reservedQty(exits, unit);
            const qty = frozen ?? Math.min(unit.resizedQty !== undefined ? Math.min(unit.resizedQty, owned) : owned, Math.abs(ctx.position.size));
            if (!(qty > 0)) return;
            const exitComment = (exitOnLimit ? pendingExit.comment_profit
                : exitOnTrail ? pendingExit.comment_trailing
                : pendingExit.comment_loss) || pendingExit.comment || undefined;
            if (frozen !== undefined) {
                // Frozen by a same-bar order (reshapeExitsAfterOrder): sells the position's oldest trades, and what is
                // more than the position opens a trade the other way, named by the exit id.
                const sells = unit.frozenLong === true;
                const frozenPrice = exitOnLimit ? this.toTick(hit.price) : this.toTick(this.slip(hit.price, !sells));
                const sameSide = ctx.position.size !== 0 && (ctx.position.size > 0) === sells;
                const take = Math.min(qty, sameSide ? Math.abs(ctx.position.size) : 0);
                unit.filled = true;
                if (take > 0) this.closeEntries(take, frozenPrice, undefined, { id: `Exit ${exitId}`, exitId, exitComment });
                if (qty - take > ENTRY_EPS) this.openByExit(exitId, !sells, qty - take, hit.price, exitOnLimit);
                if (++rs.daily_filled_orders >= rs.max_intraday_filled_orders) this.filledOrderLimitReached();
                if (pendingExit.oca_name) this.applyExitOCA(exits, pendingExit);
                return;
            }
            // What is sold comes off the oldest trades, whatever their id;
            // only the ledger knows which id gave it up.
            this.closeEntries(qty, executedPrice, this.closesNamedEntry() ? unit.id : undefined, {
                id: `Exit ${exitId}`, exitId, exitComment, ledger: unit.id, fill: unit.uid,
            });
            unit.soldQty = qty;
            // An exit that fills the day's last slot ends the day's entries, as a close does (see countFilledClose):
            // TradingView v4 to v6 (_probes/r4s3-2026-12/b14 M4, limit 2: a long and its limit exit, then an entry placed
            // at 23:00 never fills at the next day's open); 0c5dff02 (v6, 2025-03-21).
            if (++rs.daily_filled_orders >= rs.max_intraday_filled_orders) this.filledOrderLimitReached();
            if (pendingExit.oca_name) this.applyExitOCA(exits, pendingExit);
            // Spent, but kept so the next bar's call does not re-place it; the
            // others may still fill on this same bar.
            unit.filled = true;
            // An explicit `qty` is one order per entry id, not one per trade
            // (exit_mix phase d: `qty = 1` against A and B sells 1 of each, and
            // against one id with several trades it is still 1 in all): its
            // other units on that id are spent with it. Unverified for several
            // trades under one id.
            if (!Number.isNaN(pendingExit.qty)) {
                for (const u of pendingExit.units ?? []) if (u.id === unit.id) u.filled = true;
            }
        }
    }

    /**
     * Where the bar first reaches an exit's limit, stop or trailing stop,
     * walking the bar the way TradingView's broker emulator does: "if the
     * high is closer to the open than the low, open → high → low → close,
     * otherwise open → low → high → close". Used where the broker tracks
     * trades (every version).
     *
     * The order matters for a trailing stop more than for anything else. A
     * bar that opens at its high and falls through the activation level arms
     * the trail at the LOW; the high came before, so it cannot stop the
     * position out. Testing the bar's high against a trail armed by its low
     * exited a short TradingView kept (bar 220 of
     * conformance/v6/golden/harness_v6_strategy).
     *
     * Prices are mirrored for a short, so "up" is always the favourable side:
     * the limit above, the stops below. The trail's best price is carried
     * across bars in `trail_peak`, in real prices.
     *
     * Performance: `processPendingOrders` calls this once per exit, not once per
     * unit, for an exit with no relative levels (`profit`, `loss`) and no trail
     * (`trail_price`, `trail_points`), and gives every unit the one answer. That
     * holds only while, for such an exit, this reads nothing from `st` or `basis`
     * and leaves `st.trail_peak` as it found it (it writes back what it read,
     * NaN or the unit's own peak, which is no change). If this ever reads the
     * unit or `basis` there, update `levelsFixed` in `processPendingOrders`
     * together with it. Guarded by tests/v1/runtime/broker_exit_sharing.test.ts.
     */
    protected walkExit(
        ex: PendingExit, st: { trail_peak: number }, basis: number,
        isLong: boolean, open: number, high: number, low: number, close: number,
        // The path to walk instead of open, the nearer extreme, the other, close:
        // what is left of the bar after a fill (`calc_on_order_fills`).
        path?: number[],
        // The fill price of a trade opened on this bar: a trail starts from it, slippage included.
        filledAt?: number,
    ): { hit: { price: number; kind: "limit" | "stop" | "trail" } | null; at: number } {
        const ctx = this.ctx;
        const tick = ctx.mintick > 0 ? ctx.mintick : 0.01;
        const entry = basis;
        const s = isLong ? 1 : -1;
        const away = (ticks: number, favourable: boolean): number =>
            entry + (isLong === favourable ? 1 : -1) * ticks * tick;
        const m = (x: number) => s * x;

        const limit = m(this.levelToTick(this.pairLevel(ex.limit, away(ex.profit, true), isLong, true), isLong));
        const stop = m(this.levelToTick(this.pairLevel(ex.stop, away(ex.loss, false), isLong, false), !isLong));
        // The activation level sits on the tick away from the entry, like a limit (847cd9ca: points
        // 521216.208 from 68581.08 give 68502.43792, which TradingView fills at 68502.43).
        const activation = m(this.levelToTick(this.pairLevel(ex.trail_price, away(ex.trail_points, true), isLong, true), isLong));
        // trail_offset is truncated to whole ticks (2de6ccc7: a short's trail of 469729.62 ticks above the
        // low fills 469729 ticks above it), and an na offset is a zero one when an activation is given
        // (8f9ccaa7: trail_points = 100, trail_offset = na exits at the entry minus 100 ticks).
        // Truncated as it is, float noise included: 0.29 / 0.01 (28.999999999999996) is 28 ticks, TradingView v2 to v6
        // (_probes/r3s-2026-12/troff; 880d868e: close * 1% / mintick = 65215.99999999999 trailed 65215 ticks).
        const offset = (Number.isNaN(ex.trail_offset) ? 0 : Math.trunc(ex.trail_offset)) * tick;
        const trails = !Number.isNaN(activation) && !Number.isNaN(offset);
        let peak = Number.isNaN(st.trail_peak) ? NaN : m(st.trail_peak);

        const trailStop = () => (trails && !Number.isNaN(peak) ? peak - offset : NaN);
        const stopNow = (): { level: number; kind: "stop" | "trail" } | null => {
            const t = trailStop();
            if (Number.isNaN(stop) && Number.isNaN(t)) return null;
            if (Number.isNaN(t) || (!Number.isNaN(stop) && stop >= t)) return { level: stop, kind: "stop" };
            return { level: t, kind: "trail" };
        };
        // With a zero offset the trail is armed AT its activation level and then holds
        // there for the rest of that bar: the bar's higher prices move it only
        // when the bar is over. harness_release_notes_04's v5 log: two exits
        // with `trail_points` 50 and 100 and a zero offset, on a bar that ran
        // far above both, closed 20 contracts each at the activation prices
        // (net profit 30), not at the bar's high.
        const live = offset > 0;
        let barHigh = NaN;
        const arm = (x: number) => {
            if (!trails) return;
            if (!live) {
                if (Number.isNaN(peak) && x >= activation) peak = activation;
                if (!Number.isNaN(peak) && !(x <= peak)) barHigh = Number.isNaN(barHigh) ? x : Math.max(barHigh, x);
                return;
            }
            if (!Number.isNaN(peak)) peak = Math.max(peak, x);
            else if (x >= activation) peak = x;
        };
        // `at` is how far along the bar's path the level is reached: the segment
        // index plus the share of that segment covered. Fills happen in that order.
        const done = (price: number, kind: "limit" | "stop" | "trail", at = 0) => {
            st.trail_peak = Number.isNaN(peak) ? NaN : m(peak);
            return { hit: { price: m(price), kind }, at };
        };

        const points = path ?? barPath(open, high, low, close);
        const p = points.map(m);

        // The open: a gap through a level fills there, at the open. Through both the stop and the limit, the stop fills
        // (slipped, as a stop): TradingView, v1 to v6 (_probes/r4e1-2026-12 b6 bothx, bothxh, slippage = 2): a long whose
        // stop and limit are both passed by the open sells at the open less 2 ticks every time, whichever is nearer
        // (4fe5b66e, 2025-12-21 17:00; d54a0365, 2026-12-07 03:00).
        const atOpen = stopNow();
        if (atOpen && atOpen.kind === "stop" && p[0] <= atOpen.level) return done(p[0], "stop");
        if (!Number.isNaN(limit) && p[0] >= limit) return done(p[0], "limit");
        if (atOpen && p[0] <= atOpen.level) return done(p[0], atOpen.kind);
        // A zero-offset trail fills the moment its activation level is reached, whether or not the bar's
        // path comes back (8f9ccaa7, 6d4ac6bf, 1d0087e7: the short closes at entry - 100 ticks on a bar
        // that never returns up to it).
        // One already active (activated at the close of the bar it was placed on, see restartTrails) trails the very
        // first price it sees: it fills at the open, above its peak or below it (b5 trl0: opens a tick above and a tick
        // below the placing close both fill at the open).
        if (trails && !live && !Number.isNaN(peak)) return done(p[0], "trail");
        const instant = trails && !live && Number.isNaN(peak);
        if (instant && p[0] >= activation) { peak = activation; return done(p[0], "trail"); }
        arm(p[0]);
        // A trail of a trade opened on this bar starts from the trade's fill price, slippage included, not from the
        // price the path is at: TradingView, v2 to v6 (_probes/r4e1-2026-12/b7 trlslip, slippage 5, offset 2000):
        // a long filled at the open + 5 ticks with trail_price passed (or trail_points = 0) sells at that fill
        // - 2000 ticks, less 5 ticks of slippage, on a bar that falls from its open (86fe03f7).
        if (filledAt !== undefined && live && Number.isFinite(filledAt)) arm(m(filledAt));

        for (let i = 1; i < p.length; i++) {
            const a = p[i - 1], b = p[i];
            if (b > a) {
                if (instant && b >= activation && !(!Number.isNaN(limit) && limit <= activation)) {
                    const px = Math.max(activation, a);
                    peak = activation;
                    return done(px, "trail", i - 1 + (px - a) / (b - a));
                }
                if (!Number.isNaN(limit) && b >= limit) {
                    const px = Math.max(limit, a);
                    return done(px, "limit", i - 1 + (px - a) / (b - a));
                }
                arm(b);
            } else if (b < a) {
                const st = stopNow();
                if (st && b <= st.level) {
                    const px = Math.min(st.level, a);
                    return done(px, st.kind, i - 1 + (a - px) / (a - b));
                }
            }
        }
        if (!Number.isNaN(barHigh)) peak = Math.max(peak, barHigh);
        st.trail_peak = Number.isNaN(peak) ? NaN : m(peak);

        return { hit: null, at: Infinity };
    }

    /**
     * Whether the exit already has a unit for trade `uid`. Performance: a scan
     * from the newest, where the live trade's unit is, instead of
     * `units.some` over the thousands a reversing strategy leaves behind.
     */
    protected hasUnit(units: ExitUnit[], uid: string | undefined): boolean {
        for (let i = units.length - 1; i >= 0; i--) if (units[i].uid === uid) return true;
        return false;
    }

    /**
     * How much the exit unit `unit` may sell: its trade's share (`qty`, else
     * `qty_percent` of what the trade opened, else all of it), less what the
     * unfilled units BEFORE it (exits in placement order, units in trade order)
     * have reserved on the same entry id, and never more than the id still owns.
     */
    protected reservedQty(exits: Map<string, PendingExit>, unit: ExitUnit): number {
        const held = this.openQty(unit.id);
        const wants = (e: PendingExit, u: ExitUnit): number =>
            !Number.isNaN(e.qty) ? this.explicitQty(e.qty, u.opened)
            // Floored to the minimum contract like any order quantity: TradingView, 50% of 0.01209 BTC
            // sells 0.00604 and the full exit after it the 0.00605 left (n79, v3, mincontract 0.00001).
            : !Number.isNaN(e.qty_percent) ? this.floorToMinContract(u.opened * Math.min(100, Math.max(0, e.qty_percent)) / 100)
            : u.opened;
        // A full exit's last unit with an open trade sells everything its id still owns on the ledger, more than its
        // trade when a close of another id took one of this id's trades: TradingView, v4 to v6 (_probes/r4e1-2026-12/b11
        // ledx, pyramiding 3): S, F, close("F") (which sells the older S trade), S again, then exit("XS", "S") closes
        // both open trades, the F one and the new S one; exit("XF", "F") closes nothing (1c047e26).
        const open = new Set((this.ctx.position.entries ?? []).map(t => t.uid));
        // The `qty_percent` exits of one trade share what it opened, in the order the exits were placed: each unit is given its
        // share, or what the trade's earlier such units leave of it if less (a filled one counts what it sold),
        // though their fills take the position's oldest trades. TradingView v5 (7069020c, pyramiding 5, five
        // `strategy.exit` of 20/40/60/80/100% without from_entry): after 20% and 40% of a trade filled, its 60% exit
        // sells the 40% left (taken from the oldest trade first), and the 80% and 100% exits sell nothing.
        const given = new Map<string | undefined, number>();
        const share = (e: PendingExit, u: ExitUnit): number => {
            const w = wants(e, u);
            // Only `qty_percent` shares: an explicit `qty` is one order for the entry id (see the opentrades tests).
            if (!Number.isNaN(e.qty) || Number.isNaN(e.qty_percent)) return w;
            const before = given.get(u.uid) ?? 0;
            const s = u.filled && u.soldQty !== undefined ? u.soldQty : Math.min(w, Math.max(0, u.opened - before));
            given.set(u.uid, before + s);
            return s;
        };
        let reserved = 0;
        let own = 0;
        outer: for (const e of exits.values()) {
            const units = e.units ?? [];
            for (let i = 0; i < units.length; i++) {
                const u = units[i];
                if (u.id !== unit.id) continue;
                const s = share(e, u);
                if (u === unit) {
                    own = s;
                    const full = Number.isNaN(e.qty) && Number.isNaN(e.qty_percent);
                    if (full && open.has(u.uid) && !units.slice(i + 1).some(v => v.id === u.id && !v.filled && open.has(v.uid))) own = Infinity;
                    break outer;
                }
                if (!u.filled) reserved += s;
            }
        }
        const scale = 1e10;
        return Math.round(Math.max(0, Math.min(own, held - reserved)) * scale) / scale;
    }

    /** What the entry id still owns on the ledger; see `Position.ledger`. */
    protected openQty(id: string): number {
        const pos = this.ctx.position;
        if (pos.size === 0) return 0;
        return pos.ledger?.[id]?.qty ?? 0;
    }

    /**
     * The price a relative level is measured from for an exit scoped to entry
     * `id`: the fill price of the oldest open trade with that id
     * (harness_strategy_exit_mix: `profit = 1` from_entry "B" exits at B's fill
     * plus one tick, not at the average). Several trades under one id are not
     * covered by the log; the oldest is a choice. With none open, the average.
     */
    protected basisPrice(id: string): number {
        const pos = this.ctx.position;
        return pos.entries?.find(e => e.id === id)?.price ?? pos.avgPrice;
    }

    /**
     * Closes `qty` of the position at `price` (already on the tick and
     * slipped), from the entries named `only` or else oldest first, and books
     * ONE TRADE PER ENTRY it consumes, at that entry's own price and with that
     * entry's own commission — TradingView's list of trades. What is left
     * re-averages: the position's price is the remaining entries'.
     */
    /**
     * `strategy(close_entries_rule = "ANY")`: an exit or close naming an entry closes THAT entry's
     * trades, not the oldest ones first (FIFO, the default). TradingView, a 4-entry pyramiding
     * strategy with "ANY": the exit of the entry opened 2026-11-18 23:00 closed it at 11-19 09:00
     * while the entries of 11-17 stayed open until 14:00 (FIFO closed 11-17 03:00 first).
     */
    /** Whether a `strategy.close(id)` replaces a close of the same id still waiting to fill (see `close`): v1 to v5. */
    protected closeReplacesPendingClose(): boolean { return true; }

    protected closesNamedEntry(): boolean {
        return String(this.ctx.scriptMeta?.close_entries_rule ?? "").toUpperCase() === "ANY";
    }

    protected closeEntries(
        qty: number, price: number, only: string | undefined,
        names: { id: string; exitId?: string; exitComment?: string; ledger?: string; fill?: string },
    ): void {
        const ctx = this.ctx;
        const pos = ctx.position;
        const isLong = pos.size > 0;
        const entries = pos.entries ?? [];
        const EPS = ENTRY_EPS;
        this.countOrder();
        // Every open trade has been through the bar's path up to this fill; this one books its own share.
        ctx.advanceExcursion();
        let left = qty;
        let booked = 0;
        const consumed: Array<[string, number]> = [];
        const consumedUids: Array<[string, number]> = [];
        // what this one order closes in all, for a cash_per_order exit fee split pro rata by quantity
        // (TradingView _probes/trades-2026-12/cpo-split-out: one exit of trades of 1 and 3, fee 10 -> 2.5 + 7.5).
        let orderTotal = 0;
        { let l = qty; for (const e of entries) { if (l <= EPS) break; if (only !== undefined && e.id !== only) continue; const t = Math.min(e.qty, l); orderTotal += t; l -= t; } }
        for (const e of entries) {
            if (left <= EPS) break;
            if (only !== undefined && e.id !== only) continue;
            const take = Math.min(e.qty, left);
            const share = e.qty > 0 ? e.commission * take / e.qty : 0;
            this.recordTrade({
                id: names.id, entryPrice: e.price, exitPrice: price, qty: take,
                pnl: (isLong ? price - e.price : e.price - price) * take,
                direction: isLong ? "long" : "short",
                exitId: names.exitId, exitComment: names.exitComment,
                entry: { id: e.id, bar: e.bar, time: e.time, commission: share, comment: e.comment, uid: e.uid, fillPoint: e.fillPoint },
                sameOrder: booked++ > 0,
                orderShare: (orderTotal > 0 ? take / orderTotal : 1) * (this.cpoOrderShare ?? 1),
                // A margin call values the position at the price it liquidates at: that price is a sample of the trade
                // even when it is the entry's own fill (see Context.tradeExcursion).
                excursion: ctx.tradeExcursion(e, take, share, false, { price, long: isLong, sampled: names.id === "Margin call" }),
            });
            e.commission -= share;
            e.qty = Math.round((e.qty - take) / EPS) * EPS;
            left -= take;
            consumed.push([e.id, take]);
            consumedUids.push([e.uid!, take]);
        }
        // The ledger: the id the order named gives up everything taken; with no
        // id named, each trade's own id gives up what came off it.
        const owned = (pos.ledger ??= {});
        const give = (id: string, q: number) => { if (owned[id]) owned[id].qty = Math.max(0, owned[id].qty - q); };
        if (names.ledger !== undefined) give(names.ledger, qty - left);
        else for (const [id, q] of consumed) give(id, q);
        // The fills (see `pyramidCount`): an exit's unit sells from its own trade's fill, the rest from the id's
        // fills oldest first; another order named after an id from that id's fills; any other from the trades it closed.
        if (pos.fills) {
            const fills = pos.fills;
            const take = (f: { left: number }, q: number) => { const t = Math.min(f.left, q); f.left -= t; return q - t; };
            if (names.ledger !== undefined) {
                let q = qty - left;
                if (names.fill !== undefined) { const own = fills.find(f => f.uid === names.fill); if (own) q = take(own, q); }
                for (const f of fills) { if (q <= EPS) break; if (f.id === names.ledger) q = take(f, q); }
            } else {
                for (const [uid, q] of consumedUids) { const f = fills.find(x => x.uid === uid); if (f) take(f, q); }
            }
        }
        pos.entries = entries.filter(e => e.qty > EPS);
        const held = pos.entries.reduce((s, e) => s + e.qty, 0);
        if (held <= EPS) {
            pos.size = 0;
            pos.avgPrice = 0;
            pos.entryBarIndex = undefined;
            pos.entryTime = undefined;
            pos.entryCommission = 0;
            pos.entryId = undefined;
            pos.entries = [];
            // Flat. The exits of the entries that were just closed go with them; an
            // exit whose `from_entry` has not filled yet (a stop for an entry still
            // pending behind a reversal) is still waiting and stays.
            const closedIds = new Set(Object.keys(pos.ledger ?? {}));
            // Not those with a unit frozen by a same-bar order: it still sells (reshapeExitsAfterOrder).
            const waiting = this.hasFrozenUnits(this.getPendingExits());
            for (const [exitId, e] of this.getPendingExits()) {
                if (waiting && (e.units ?? []).some(u => this.frozenQtyOf(u) !== undefined)) continue;
                if (!e.from_entry || closedIds.has(e.from_entry)) this.getPendingExits().delete(exitId);
            }
            pos.ledger = {};
            pos.fills = [];
            return;
        }
        pos.size = isLong ? held : -held;
        pos.avgPrice = pos.entries.reduce((s, e) => s + e.price * e.qty, 0) / held;
        pos.entryId = pos.entries[0].id;
        pos.entryBarIndex = pos.entries[0].bar;
        pos.entryTime = pos.entries[0].time;
        pos.entryCommission = pos.entries.reduce((s, e) => s + e.commission, 0);
    }
}
