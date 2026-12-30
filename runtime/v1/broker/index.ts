/**
 * runtime/v1/broker/index.ts
 *
 * One broker class per Pine version, each extending the one below it — the
 * same chain the transpilers use (`V2ToJsVisitor extends V1ToJsVisitor`, and
 * so on) and the same chain the version runtimes express as re-exports.
 *
 * ── Why four of these are empty ───────────────────────────────────────────
 *
 * Because TradingView changed nothing. The v2→v3, v3→v4 and v4→v5 migration
 * guides document no change to order fills, trade calculation or the broker
 * emulator; every strategy delta in them is compile-time API shape or a
 * general language rule, and all of those are already implemented in the
 * transpiler and the registry.
 *
 * An empty subclass is the same kind of statement `runtime/v3/index.ts` makes
 * by being one re-export line: it records that the question was asked and the
 * answer was "nothing", and it gives the next version-specific behaviour an
 * obvious place to land. Deleting them would save five lines and lose that.
 */
import { barPath, highFirst as isHighFirst } from "./path";
import type { Context } from "../context";
import { Broker } from "./Broker";
import { equity } from "../stdlib/strategy";

/**
 * The documented margin-call size, in contracts, or 0 when no call is due.
 * Pure, so the Strategies page's worked example can be checked against it
 * digit for digit. `cash` is Initial Capital + Net Profit; `size` is signed.
 */
export function marginCallSize(
    cash: number, size: number, avgPrice: number, price: number, ratio: number,
    minContract: number = 1,
): number {
    if (size === 0 || ratio <= 0 || !(price > 0)) return 0;
    const qty = Math.abs(size);
    const mvs = qty * price;
    const moneySpent = qty * avgPrice;
    const openProfit = (mvs - moneySpent) * (size < 0 ? -1 : 1);
    const equity = cash + openProfit;
    const available = equity - mvs * ratio;
    // Float dust is not a shortfall: the admission check (V5Broker.admitsEntry) funds 100% of equity at
    // 100% margin within 1e-9 of the equity, and TradingView did not call such a position (n139, v6:
    // a long 0.00002 short of its margin at 100% of equity held to its exit; a long's shortfall at 100%
    // margin is cash - qty * avg, the same at every price).
    if (available >= -1e-9 * Math.max(1, Math.abs(equity))) return 0;
    const loss = available / ratio;
    // "TRUNCATE ... to the same decimal precision as the instrument's
    // minimum position size" — whole shares for a stock, four decimals for a
    // 0.0001 BTC minimum. Truncating crypto to whole contracts made every
    // fractional call 0, so nothing was ever liquidated.
    const scale = 10 ** decimalsOf(minContract);
    const cover = Math.trunc((loss / price) * scale) / scale;
    // A shortfall too small to survive the truncation still calls ONE
    // contract. TradingView's log: a short of 1.203 whose funds fell 0.24
    // short (0.000003 BTC, 0 at five decimals) lost exactly 1, where every
    // larger shortfall in the same log is cover * 4 to the digit
    // (conformance/v6/golden/harness_v6_strategy, bar 3429).
    if (cover === 0) return 1;
    return Math.abs(cover * 4);
}

/** How many decimal places `x` carries: 1 → 0, 0.5 → 1, 0.25 → 2, 0.0001 → 4. */
function decimalsOf(x: number): number {
    if (!(x > 0)) return 0;
    let d = 0;
    while (d < 12 && Math.abs(Math.round(x * 10 ** d) - x * 10 ** d) > 1e-9) d++;
    return d;
}

/**
 * v1 to v5 share ONE broker, `Broker`. TradingView's own migration guides list
 * no fill, trade or emulator change between them:
 *   - https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-3/
 *     no strategy or broker changes (the `security` lookahead default flips,
 *     which is profile data);
 *   - https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-4/
 *     renamed built-ins and `na` typing only;
 *   - https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-5/
 *     compile-time checks only: a `strategy.exit()` must use profit, limit,
 *     loss, stop or a trail pair; `strategy.long` cannot be passed to `when`;
 *     `long` became `direction`.
 * So these classes are empty on purpose: they record that the question was
 * asked and the answer was "nothing", and give a version-specific difference an
 * obvious place to land.
 */
export class V2Broker extends Broker {
    // Quantities floor to syminfo.mincontract at v2 and v3 too: a 100%-of-equity entry on
    // BINANCE:BTCUSDT is 0.06482, not 0.0648234 (dev-docs/tv-parity/_probes/reversal-sizing,
    // runs v2 and v3, the same sizes as v4-v6).
    protected override floorsToMinContract(): boolean { return true; }
    /** Sizing from the equity when the order was placed: Broker.sizesFromPlacedEquity. */
    protected override sizesFromPlacedEquity(): boolean { return true; }
    // Sized at the ORDER price at v2-v5 as at v6 (Broker.sizesAtOrderPrice): a v3 100%-of-equity
    // market reversal is placed equity / the placing bar's close, not / the next open -- all 223
    // trades of a v3 RSI strategy on BINANCE:BTCUSDT 1h to the cent, 218 when sized at the open.
    protected override sizesAtOrderPrice(): boolean { return true; }
    /** `pyramiding` is judged when a pending entry is placed (Broker.judgesPyramidingAtPlacement). */
    protected override judgesPyramidingAtPlacement(): boolean { return true; }
    // A pending strategy.entry is judged when placed at v1 and v2 too (Broker.entryFixedAtPlacement): TradingView,
    // _probes/r3rev-2026-12/strat2 f_twoent2_v1, f_twoent2_v2 (BINANCE:BTCUSDT 1h): a long stop and a short stop placed
    // while flat that both fill on the 04:00 bar, each with a profit exit, trade as at v3 (1,433 trades, the same).
    // At v3, TradingView's v3 Pivot Reversal on BINANCE:BTCUSDT 1h, 2026-11-16 14:00 (open, low, high, close): short 1
    // with a short stop below and a long stop above, both inside the bar -- the long stop reverses and the short stop
    // does not fill afterwards.
    protected override entryFixedAtPlacement(): boolean { return true; }
}
export class V3Broker extends V2Broker {
}
export class V4Broker extends V3Broker {
    // Commission room in a percent_of_equity size: TradingView evidence on v4
    // (dev-docs/tv-parity/_probes/version-scope/v4-sizing and the Adaptive Momentum Test run in
    // ENGINE-BUGS.md bug 8), v5 (_probes/v5-sizing) and v6; v2/v3 have none and keep the old sizing.
    protected override sizesWithCommissionRoom(): boolean { return true; }
    /**
     * A stop or limit already passed by the close fills at that close under `process_orders_on_close` (v4 to v6:
     * _probes/pooc-stop-breach for v5 and v6, vprobe-trades-2026-12/scale2 for v4; v3 has no process_orders_on_close).
     */
    protected override fillsBreachedExitAtClose(): boolean { return true; }

    // ── Margin ────────────────────────────────────────────────────────────
    //
    // MG §"Default margin percentage": "v5: margin_long and margin_short
    // default to 0, so there are no margin checks and no margin calls. v6:
    // Both default to 100. Entries exceeding available funds are blocked, and
    // shorts can be margin-called."
    //
    // `strategy()` records those defaults (0 before v6, 100 at v6: runtime/v1/context.ts),
    // so this class only has to ENFORCE what is declared. It is enforced from v4, where
    // a script has to declare it: TradingView, a v5 strategy with margin_long =
    // margin_short = 100 at 100% of equity (Inside Candle Strategy, BINANCE:BTCUSDT 1h):
    // every short is margin-called on its entry bar, e.g. 0.00964 of 0.1216 at the bar's
    // high 81743.61 on 2026-10-15 04:00. A v4 strategy with margin_long = margin_short = 50
    // is called exactly like v5 and v6 (vprobe-tradesfix-2026-12/b1 mgn: the same 1209 trades and
    // 638 calls). v1-v3 brokers enforce none (v4's default margin is 0, so no declaration, no check).

    /**
     * "Entries exceeding available funds are blocked." An entry needs
     * `qty * price * marginRatio` of available funds: equity, less the margin
     * a same-direction position already ties up. An opposite position is about
     * to be closed by this entry, so it ties up nothing.
     *
     * The equity is the one the order was PLACED with (`strategy.equity` at the
     * placing bar's close), the price the one it fills at: TradingView probe triage
     * r6 s1strat/01 (v6 defaults, a 100%-of-equity reversal every 7 bars on
     * BINANCE:BTCUSDT 1h): on 2026-01-28 18:00 the short of 1.01649 at 90169.89
     * needed 91656.7915 against 91656.785 at 17:00's close and was refused, although
     * the equity at the fill (91656.7948) would have funded it. With this rule and the
     * fill-price margin call (checkMarginCall) all 1852 trades match.
     */
    protected override admitsEntry(isLong: boolean, qty: number, price: number, placedEquity?: number): boolean {
        const ratio = this.marginRatio(isLong);
        if (ratio === 0) return true;
        // Entries filled earlier in the same pass do not tie margin up for the ones after them: TradingView, v6 defaults
        // (vprobe-tradesfix-2026-12/b1 ord5, ord0): `entry A`, `entry B` of 1 BTC each on 100,000 both fill at the open and are
        // both margin-called whole (the call, not the admission, liquidates them); two stops reached on one bar likewise.
        // A flat reversal's own size (Broker.admitQty) meets the account as it is now, the exit that flattened it included.
        const pos = (this.admitQty === undefined ? this.admitPlaced ?? this.admitPassStart : undefined)
            ?? { size: this.ctx.position.size, avgPrice: this.ctx.position.avgPrice };
        const posAvg = (pos as any).avgPrice ?? (pos as any).avg;
        // strategy.order nets an opposite position: only what it opens beyond it needs margin
        // (TradingView v5/v6: probes vprobe-trades2-2026-12/ordm and vprobe-trades-2026-12 scale v6).
        if (this.admitPlaced && pos.size !== 0 && (pos.size > 0) !== isLong) qty = Math.max(0, qty - Math.abs(pos.size));
        // The margin is in the strategy's currency, at the current bar's rate (TradingView, v5 and v6, a USD account on
        // BINANCE:BTCUSDT: probes vprobe-trades-2026-12/margin, a 100%-of-equity long sized at the day's USDT->USD rate fills).
        // The order's value converts at the rate its size was computed with (the placing bar's), not the fill
        // bar's: TradingView, v5 and v6, a BTC account (vprobe-tradesfix-2026-12/b3 admbtc): a 95%-of-equity long sized
        // at the day's rate fills although the next day's rate makes it dearer, and is margin-called at the fill.
        const r = this.ctx.accountRate();
        const sr = this.sizingRate();
        const equity = placedEquity !== undefined && Number.isFinite(placedEquity) ? placedEquity
            : this.ctx.cash + (pos.size !== 0 ? (price - posAvg) * pos.size * r : 0);
        const sameDirection = pos.size !== 0 && (pos.size > 0) === isLong;
        // A market entry placed flat that meets a position the other way opened since (an entry placed before it on the
        // same bar) is not a reversal the script asked for: that position keeps its margin. TradingView v6 defaults
        // (_probes/r3s-2026-12/btc2 rev2a): entry L then entry S, 100% of equity each, from flat: L fills and S is refused,
        // the long stays (S then L: the short stays); at qty 1 on 10,000,000 (rev2b) the second reverses the first. Between
        // them, v4, v5 and v6 (_probes/r3rev2-2026-12/margin50): S reverses L while the two sizes together stay within 100% of
        // equity (30+30, 45+45, 49+49, 30+60, 60+30) and is refused past it (55+55, 70+70, 40+80).
        const held = sameDirection ? Math.abs(pos.size) * price * sr * ratio
            : this.admitOpposedSince !== undefined ? this.admitOpposedSince * price * sr * ratio : 0;
        // A hair of tolerance, so 100% of equity at 100% margin is fundable
        // despite floating-point dust in the qty that was computed from it.
        return qty * price * sr * ratio <= equity - held + 1e-9 * Math.max(1, equity);
    }

    /**
     * A stop or limit order is admitted when a call CREATES it: its size (the call's, or the default at the order's own
     * level and the equity now) valued at the placing bar's close must fit the margin there, as admitsEntry has it. A call
     * the margin refuses places nothing, and an order the id already has keeps working as it was; a re-call that leaves
     * the order as it was (Broker.sameEntryOrder) is not checked again. TradingView, v4 to v6 (v4 and v5 with margin 100
     * declared; BINANCE:BTCUSDT 1h): at 100% of equity a short stop below the market and a long limit below it never
     * fill, a long stop does (_probes/r4e2-2026-12/ordss O_pct_v6, Q3; _probes/r4s2-2026-12/mgnplace M2a); at 99% a
     * short stop is placed only on a close within 1/0.99 of its level (r4e2 ordss3 Q7, Q9 at 99.9%; r4s2 mgnplace M1
     * v4, v5, v6, and M2 for a long limit), and once placed it fills although later closes are further away (Q7,
     * 2026-12-18 02:00: placed at 23:00's close 1.0071 above its level, filled through closes 1.016 above); M3 (v5, v6):
     * an order placed passing, then re-called each bar at a level the margin refuses, still fills at its first level.
     * M5 (v6, margin_short 50, 199% of equity): the ratio is qty * close * margin. 2a4b60e1. (Every probe places it flat.)
     */
    protected override admitsAtPlacement(buying: boolean, qty: number | undefined, limit: number, stop: number, nets: boolean, placedSize: number): boolean {
        if (this.marginRatio(buying) === 0) return true;
        const ctx = this.ctx;
        const at = Number.isFinite(stop) ? stop : limit;
        if (!Number.isFinite(at) || !(at > 0)) return true;
        const eq = equity(ctx);
        // Placed against a position the other way, it is not checked here: a reversal stop placed against a long fills
        // when an exit has flattened that long first, the reversing part alone if the margin cannot carry it all
        // (_probes/r3s-2026-12/revqty d, e; tests/common/flat_reversal_margin_tv.test.ts).
        if (placedSize !== 0 && (placedSize > 0) !== buying) return true;
        void nets;
        const q = qty !== undefined ? qty : this.floorToMinContract(this.defaultQty(at, eq, false, buying), true);
        if (!(q > 0)) return true;
        return this.admitsEntry(buying, q, ctx.close, eq);
    }

    override processPendingOrders(high: number, low: number): void {
        // The base runs once per bar, guarded by `_ordersProcessedBar`, which
        // Context.forgetBarProgress clears on every new bar AND every re-tick.
        // The margin check rides on that same guard rather than keeping its
        // own: a separate one would not be cleared on a re-tick, so after a
        // rollback undid a margin call the next tick would skip the check.
        const state = this.ctx as any;
        const alreadyRan = state._ordersProcessedBar === this.ctx.currentBarIndex;
        // The margin is checked along the bar's path, as TradingView does: at the OPEN for a position carried
        // into the bar (60018997, 2026-12-08 15:00: a short filled at 14:00's close 46694.41 is called 0.00008 at
        // the open 46698.19, then 0.0084 at the high 46978.89), and at the adverse extreme BEFORE the exits that
        // come later on the path (637c71f5, 2026-10-07 02:00: O 84391.49 H 84533.27 L 83577, the short of 1.19 is
        // called 0.02 at the high, the remaining 1.17 closes at the take-profit 83619.36 on the way down).
        // `marginFirst` is a heuristic for the second: the adverse extreme comes first and no exit stop or entry lies on the way.
        if (!alreadyRan) this.atPos(0, () => this.checkMarginAt(this.ctx.open));
        if (!alreadyRan && this.marginFirst(high, low)) this.checkMarginCall(high, low);
        super.processPendingOrders(high, low);
        if (!alreadyRan) this.checkMarginCall(high, low);
    }

    /**
     * The margin call of a `calc_on_order_fills` bar, whose fills are walked along the path instead of matched at the
     * bar's start (Context.runBarWithFills): TradingView, v4, v5 and v6 (vprobe-pr41-margin/a, m3_carL and m3_carS, with
     * the setting on and off): the same margin calls at the same prices. The position is valued at each vertex of the path
     * from the cursor on (the open, the first extreme, the second), as a fresh entry is in `checkMarginCall`, and the call
     * competes with the entries and exits for the earlier position on the path. One call per vertex until a fill changes
     * the position there.
     */
    protected override intrabarMarginCall(whole: number[], cursor: number): { at: number; run: () => void } | null {
        const ctx = this.ctx;
        const pos = ctx.position;
        const ib = ctx.intrabar;
        if (!ib || pos.size === 0) return null;
        const ratio = this.marginRatio(pos.size > 0);
        if (ratio === 0) return null;
        const r = ctx.accountRate();
        for (let v = Math.max(0, Math.ceil(cursor - 1e-9)); v <= 2; v++) {
            if (ib.marginKey === `${v}:${ctx.filledOrderCount}`) continue;
            const price = this.toTick(whole[v]);
            const size = marginCallSize(ctx.cash, pos.size, pos.avgPrice * r, price * r, ratio, ctx.mincontract);
            if (size <= 0) continue;
            return { at: v, run: () => {
                this.liquidate(Math.min(size, Math.abs(ctx.position.size)), price);
                ib.marginKey = `${v}:${ctx.filledOrderCount}`;
            } };
        }
        return null;
    }

    /** The margin call at one price of the bar's path (the open, for a carried position). */
    protected checkMarginAt(price: number): void {
        // Valued at the price a fill there would get, on the tick: NASDAQ:AAPL opens off the 0.01 tick (272.335), where
        // TradingView fills at 272.33 and does not call a short of 361 that 98,312.50 carries at 272.33 but not at
        // 272.335 (_probes/r4e2-2026-12/gapmA G2, v4 to v6: called 8 at the high instead).
        price = this.toTick(price);
        const ctx = this.ctx;
        const pos = ctx.position;
        if (pos.size === 0) return;
        const ratio = this.marginRatio(pos.size > 0);
        if (ratio === 0) return;
        const r = ctx.accountRate();
        const size = marginCallSize(ctx.cash, pos.size, pos.avgPrice * r, price * r, ratio, ctx.mincontract);
        if (size > 0) this.liquidate(Math.min(size, Math.abs(pos.size)), price);
    }

    /**
     * Whether the bar's path meets the adverse extreme before any exit can fill: the high first for a short, the
     * low first for a long, and no pending stop or loss between the open and it. A trail (or a limit) does not
     * count: it only activates on a favourable move, so it cannot fill before an adverse extreme the path reaches
     * first (TradingView, v6, vprobe-tradesfix-2026-12/b1 trail0: a short of 1 with a trailing exit is called 0.01304
     * at the high 102233.26, then the trail closes the rest).
     */
    protected marginFirst(high: number, low: number): boolean {
        const ctx = this.ctx;
        const pos = ctx.position;
        if (pos.size === 0) return false;
        const isLong = pos.size > 0;
        if (this.marginRatio(isLong) === 0) return false;
        const open = ctx.open;
        const highFirst = isHighFirst(open, high, low);
        if (highFirst === isLong) return false; // the favourable extreme comes first
        // A pending entry the path reaches before the extreme fills first, and what it leaves is checked after it:
        // TradingView, v4, v5 and v6 (vprobe-pr41-margin/a, m1_S1 and m1_L1): a short of 2.0921 whose margin call
        // level lies below the high, with a long stop entry at 47314.94 on the way up to the high 47478, is
        // reversed at the stop (the short closes whole at 47314.94, no margin call); a long of 4.62722 with a
        // short stop entry on the way down likewise.
        if (this.entryReachedBefore(1, highFirst ? [open, high, low, ctx.close] : [open, low, high, ctx.close])) return false;
        const tick = ctx.mintick > 0 ? ctx.mintick : 0.01;
        for (const ex of this.getPendingExits().values()) {
            const stop = Number(ex.stop);
            if (Number.isFinite(stop) && (isLong ? stop >= low : stop <= high)) return false;
            if (Number.isFinite(Number(ex.loss))) return false;
            // A take-profit the open has already passed fills there, at the open, before the adverse extreme:
            // TradingView, v5 and v6 (_probes/r4e1-2026-12 b2 mgnlim, 100% of equity, margin 100): a short entered at
            // the open with its limit above that open closes whole at the open, with no margin call at the high; the
            // engine called 0.14356 of 1.6488 at the high first (2026-12-01 14:00). 7c0eac26, 2025-01-05 14:00.
            const limit = this.levelToTick(this.pairLevel(Number(ex.limit), pos.avgPrice + (isLong ? 1 : -1) * Number(ex.profit) * tick, isLong, true), isLong);
            if (Number.isFinite(limit) && (isLong ? limit <= open : limit >= open)) return false;
        }
        return true;
    }

    /**
     * A position opened on this bar before its adverse extreme is called there before the exits the path reaches
     * after it (marginFirst does the same for a position carried into the bar). TradingView, v4 to v6
     * (_probes/r4e1-2026-12/b3 mgnstp, 100% of equity, margin 100): a short opened at the open, fresh or reversing a
     * long, on a bar that goes open, high, low is called at the high (0.00092 at 61215.09) and its take-profit on the
     * way down closes what is left (1.63278 at 61180.64); the engine filled the take-profit whole. 73e08cd5,
     * 2025-01-03 07:00. Not with a trailing exit (it moves as it walks).
     */
    protected override beforeBarExits(high: number, low: number, whole: number[], openedAt: Map<string, number>): void {
        const ctx = this.ctx;
        const pos = ctx.position;
        if (pos.size === 0) return;
        const isLong = pos.size > 0;
        if (this.marginRatio(isLong) === 0) return;
        const entries = pos.entries ?? [];
        if (!entries.some((e: any) => e.bar === ctx.currentBarIndex)) return;
        const vertex = isHighFirst(ctx.open, high, low) === isLong ? 2 : 1;
        if (!entries.every((e: any) => e.bar !== ctx.currentBarIndex || (e.fillPoint ?? 0) < vertex)) return;
        const exits = this.getPendingExits();
        if (exits.size === 0) return;
        for (const ex of exits.values()) if (!(Number.isNaN(ex.trail_price) && Number.isNaN(ex.trail_points))) return;
        const hits = this.collectExitHits(high, low, whole, openedAt, true);
        if (!hits.length || !(hits[0].at > vertex)) return;
        this.checkMarginCall(high, low);
    }

    /**
     * The margin call, transcribed from the Strategies page ("Margin"):
     *
     *     Money Spent      = Quantity * Entry Price
     *     MVS              = Position Size * Current Price
     *     Open Profit      = MVS - Money Spent            (× -1 if short)
     *     Equity           = Initial Capital + Net Profit + Open Profit
     *     Margin           = MVS * Margin Ratio
     *     Available Funds  = Equity - Margin
     *     Loss             = Available Funds / Margin Ratio
     *     Cover Amount     = TRUNCATE(Loss / Current Price)
     *     Margin Call Size = Cover Amount * 4
     *
     * "if a strategy's available funds fall below the required margin" — that
     * is, Available Funds < 0 — the emulator "immediately liquidates" that size.
     *
     * ── Not documented, so chosen and stated ─────────────────────────────
     *
     *   Current Price   the bar's ADVERSE extreme — low for a long, high for a
     *                   short. The page never says which price; this is the
     *                   rule this engine's own `max_intraday_loss` check uses,
     *                   and the one that catches a call TradingView's intrabar
     *                   emulator would also see.
     *   Fill            at that price, as a market order (so slippage applies),
     *                   recorded under the id "Margin call".

     * These three want a TradingView-captured fixture before they are trusted
     * for numbers; the formula itself is the documented one and reproduces the
     * page's worked example exactly (see tests/v6/runtime/margin.test.ts).
     */
    protected checkMarginCall(high: number, low: number): void {
        const ctx = this.ctx;
        const pos = ctx.position;
        if (pos.size === 0) return;
        const isLong = pos.size > 0;
        const ratio = this.marginRatio(isLong);
        if (ratio === 0) return;

        // An entry filled on this bar is checked first at its fill price, the first price the position
        // meets: TradingView, a v6 100%-of-equity reversal admitted on the placing bar's equity whose fill
        // left the funds 0.003 short liquidated one contract at the fill price itself (78424.3, the bar's
        // open), not at the bar's low (probe triage r6 s1strat/01, 2026-04-23 01:00).
        // Shortfalls of 0.0019, 0.0026 and 0.0063 (the probe; n139, v6, on 2026-05-03 19:00) were called there.
        // In the strategy's currency (TradingView, 646ca158: v6 currency = USD on BTCUSDT, short 0.19816
        // called 0.00468 = 4 * trunc((cash - fee*r + openProfit*r - MVS*r) / (price*r)) at the 11-29 rate 0.99914).
        const r = ctx.accountRate();
        const fresh = (pos.entries ?? []).filter((e: any) => e.bar === ctx.currentBarIndex);
        if (fresh.length) {
            const last = fresh[fresh.length - 1];
            // A fill in the middle of the path (a stop or limit crossed there) is called at the path's NEXT point, where the
            // position is first valued: TradingView, v6 defaults, two long stops of 1 reached on one bar (O 95575 H 95880
            // L 95505.35; vprobe-tradesfix-2026-12/b1 ord0): both called at the high 95880, E2 having filled at 95670.57 on
            // the way up; a market fill at the open is called at the open.
            const exAt = last.fillPoint ?? 0;
            const whole = barPath(ctx.open, high, low, ctx.close);
            let next = exAt > 0 && exAt < 3 ? Math.ceil(exAt - 1e-9) : undefined;
            // One call per point of the path, in path order: a position already called at or past where it filled (at the
            // open by checkMarginAt, at the adverse extreme by marginFirst's check) is valued next at the vertex after that
            // call. TradingView, v4, v5 and v6 (_probes/r2t-2026-12/mcfee, a 100%-of-equity reversal every bar with a
            // cash_per_order fee of 40): a long entered at the open 60440.9 (O 60440.9 H 60534.01 L 59609.55) is called
            // 0.00004 at the open, and the 40 that call costs is called 0.00252 at the high, not 0.00256 at the open again;
            // a short entered at the open 59832 and called 0.0004 at the high 59835.38 is not called again at the open.
            const m = this.lastMarginCall;
            const past = m && m.bar === ctx.currentBarIndex && m.n === ctx.filledOrderCount && m.at >= (next ?? exAt) ? m.at + 1 : -1;
            if (past >= 0) next = past;
            const at = this.toTick(next !== undefined ? whole[next] : last.price);
            const first = next !== undefined && next > 2 ? 0 : marginCallSize(ctx.cash, pos.size, pos.avgPrice * r, at * r, ratio, ctx.mincontract);
            if (first > 0) this.atPos(next ?? exAt, () => this.liquidate(Math.min(first, Math.abs(pos.size)), at));
            if (pos.size === 0) return;
        }
        // On the tick, as checkMarginAt values the open: NASDAQ:AAPL's high 332.4816 called 4 * 4 = 16 of a short of 377
        // at 332.48 on TradingView (_probes/r4e2-2026-12/gapmA G2, v4 to v6); valued at 332.4816 it is 5 * 4.
        const price = this.toTick(isLong ? low : high);
        // The adverse extreme is a vertex of the bar's path: the second when the high is nearer the open.
        const highFirst = isHighFirst(ctx.open, high, low);
        const vertex = highFirst === isLong ? 2 : 1;
        // Called there already (marginFirst's check before the exits), with nothing filled since: the commission of that
        // call does not bring a second one at the same price. TradingView, v4, v5 and v6 (_probes/r2t-2026-12/mcfee): a
        // short entered at the open 65742 is called 0.00072 at the high 65747.57 once, not again for 0.00028.
        if (this.calledAt(vertex)) return;
        // A position opened on this bar after that vertex (a stop crossed on the way to the other extreme) did not meet it:
        // it is valued at the bar's close instead. TradingView v6 defaults (_probes/r3s-2026-12/revqty d, e): a short stop
        // filled on the way down from the high is not called at its own bar's high; one filled at 48841.78 on a bar that
        // closed at 48848.98 is called 0.00228 at that close (and at a later bar's high otherwise).
        const opened = pos.entries ?? [];
        if (opened.length && opened.every((e: any) => e.bar === ctx.currentBarIndex && (e.fillPoint ?? 0) > vertex)) {
            if (this.calledAt(3)) return;
            const close = this.toTick(ctx.close);
            const atClose = marginCallSize(ctx.cash, pos.size, pos.avgPrice * r, close * r, ratio, ctx.mincontract);
            if (atClose > 0) this.atPos(3, () => this.liquidate(Math.min(atClose, Math.abs(pos.size)), close));
            return;
        }
        const size = marginCallSize(ctx.cash, pos.size, pos.avgPrice * r, price * r, ratio, ctx.mincontract);
        if (size === 0) return;
        this.atPos(vertex, () => this.liquidate(Math.min(size, Math.abs(pos.size)), price));
    }

    /** Where on this bar's path the last margin call happened, and the order count it left. */
    protected lastMarginCall: { bar: number; at: number; n: number; qty?: number } | undefined = undefined;
    /** What the margin call that triggered this calc_on_order_fills re-run took, with nothing filled since; 0 otherwise. */
    protected override marginCallHere(): number {
        const m = this.lastMarginCall, ctx = this.ctx;
        return ctx.intrabar && m && m.bar === ctx.currentBarIndex && m.n === ctx.filledOrderCount ? m.qty ?? 0 : 0;
    }
    /** Whether the position was margin-called at path vertex `v` of this bar with no order filled since. */
    protected calledAt(v: number): boolean {
        const m = this.lastMarginCall, ctx = this.ctx;
        return !!m && m.bar === ctx.currentBarIndex && m.at === v && m.n === ctx.filledOrderCount;
    }

    /** Closes `qty` of the position at `price`, under the id "Margin call". */
    protected liquidate(qty: number, price: number): void {
        const ctx = this.ctx;
        const isLong = this.ctx.position.size > 0;
        try { this.liquidateNow(qty, price, isLong); }
        finally { this.lastMarginCall = { bar: ctx.currentBarIndex, at: ctx.fillPos(), n: ctx.filledOrderCount, qty }; }
        // A margin call is a filled order of the day for `max_intraday_filled_orders`: TradingView v4 to v6
        // (_probes/r4s3-2026-12/b7 M2, limit 4: short, margin call, close_all, then the long is the 4th fill and is
        // closed at once as "Close Position (Max number of filled orders in one day)"); 0c5dff02 (v6).
        // Counted on the day of the bar it happens on: a call at a new day's open is that day's first fill, not one more of
        // the day before (TradingView v4, v5 and v6, _probes/r4rev-2026-12/d, NASDAQ:AAPL 1h, limit 2: a short filled at a
        // day's last close is called at the next open, called again later on that bar, and only then closed under the
        // limit's name, 101 times; never closed right after the open's call).
        const rs = this.syncRiskState();
        rs.daily_filled_orders++;
        // One that takes the day's last slot closes what is left at the next point of the bar's path, under the limit's
        // name, and cancels the pending orders: TradingView v4 to v6 (_probes/r4s3-2026-12/b14 M3, limit 2: a short
        // called 0.08736 at the high 60628.04, the rest closed at the low 60567.19); 0c5dff02 (v6, limit 4: at the close
        // on 2025-01-04 10:00, low first, and at the low on 2025-02-06 19:00, high first).
        if (rs.daily_filled_orders >= rs.max_intraday_filled_orders && ctx.position.size !== 0) {
            const next = Math.min(3, Math.floor(ctx.fillPos()) + 1);
            const at = barPath(ctx.open, ctx.high, ctx.low, ctx.close)[next];
            this.atPos(next, () => this.closeAtFilledOrderLimit(this.toTick(at)));
        }
    }

    private liquidateNow(qty: number, price: number, isLong: boolean): void {
        const ctx = this.ctx;
        const pos = ctx.position;
        if (qty >= Math.abs(pos.size)) { this.closeAt("Margin call", price, "Close position order", "Margin call"); return; }

        // Each partial close is its own trade: the entries it takes from give up their share, and keep
        // the excursion they have had for what stays open.
        const fill = this.toTick(this.slip(price, !isLong));
        this.closeEntries(qty, fill, undefined, {
            id: "Margin call", exitId: "Close position order", exitComment: "Margin call",
        });
    }
}
export class V5Broker extends V4Broker {
    // v5 inherits v4's sizing rules (_probes/v5-sizing).
    /**
     * `strategy.risk.max_drawdown` on TradingView (v5, BINANCE:BTCUSDT 1h; dev-docs/tv-parity/
     * _probes/risk-drawdown/run-20261113-044227): the drawdown is measured on REALIZED equity
     * (cash: initial capital plus closed trades), not open equity.
     * A long held through a 3.1% open-equity drawdown (bar close 2026-01-18 23:00) was not closed
     * until its scheduled exit, and after the closed-trade drawdown passed 3% (trade 44) the
     * strategy never traded again. v6 inherits it (its broker takes v5's rules); no v1-v4 evidence.
     */
    // (The rule is the base broker's now: v2 to v6 measure realized equity, _probes/r2review-2026-12 f3dd.)
}

/**
 * v6 — the first version whose broker differs.
 *
 * MG §"strategy.exit() evaluates parameter pairs": "When both absolute (limit,
 * stop) and relative (profit, loss) parameters are given, the absolute ones
 * always win" in v5; in v6 "both levels are evaluated, and the one the price
 * hits first is used". Price reaches whichever level is NEARER the entry first,
 * so that is the one kept:
 *
 *                     long          short
 *     take-profit     lower         higher       (favourable side)
 *     stop-loss       higher        lower        (adverse side)
 *     trail start     lower         higher       (favourable side)
 *
 * The guide's own example is the sharpest check: `profit = 0, loss = 0`
 * beside 2×ATR `limit`/`stop` exits immediately at the entry price in v6,
 * because a zero distance is nearer than any ATR.
 *
 * It also enforces MARGIN, which no earlier broker does — see the section
 * below.
 *
 * The guide's remaining strategy change, trimming beyond 9000 trades, is NOT
 * here: it changes what the per-trade accessors report, not what the broker
 * does, so it is profile data read by runtime/v1/stdlib/trades.ts.
 */
export class V6Broker extends V5Broker {
    /**
     * v6's pyr0, pyr3 and pooc logs are row for row those of v5, so it takes
     * the same rules. Only the trailing stop differs: v6's own golden
     * (harness_v6_strategy) has it follow the bar's highs intrabar.
     */
    /**
     * MG §"Excess orders are trimmed": past 9000 orders "v5 raises a runtime
     * error and halts" and v6 trims the oldest and continues
     * (https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-6/).
     */
    protected override haltsAtOrderLimit(): boolean {
        return false;
    }

    /** Two `strategy.close` calls of one id on a bar both fill at v6 (Broker.closeReplacesPendingClose). */
    protected override closeReplacesPendingClose(): boolean { return false; }

    protected override floorsToMinContract(): boolean { return true; }
    protected override sizesWithCommissionRoom(): boolean { return true; }

    /** Market and limit entries are sized at their order price (see `Broker.sizesAtOrderPrice`). */
    protected override sizesAtOrderPrice(): boolean {
        return true;
    }

    protected override pairLevel(absolute: number, relative: number, isLong: boolean, favourable: boolean): number {
        if (Number.isNaN(absolute)) return relative;
        if (Number.isNaN(relative)) return absolute;
        // Favourable levels sit above the entry for a long, adverse ones below,
        // and the reverse for a short. The nearer is the min above, the max below.
        const above = isLong === favourable;
        return above ? Math.min(absolute, relative) : Math.max(absolute, relative);
    }
}

export { Broker } from "./Broker";

/**
 * The broker class for a version.
 *
 * Mirrors `viewFor(version)` in the stdlib registry: one table, consulted by
 * version, with the newest entry winning for anything above it.
 */
const BROKERS: Record<number, new (ctx: Context) => Broker> = {
    // v1 sizes as v2 does (TradingView, vprobe-tradesfix-2026-12/b1 83_v1_cur, a 50%-of-equity EUR account: qty 0.11771 is
    // the equity / the placing bar's close, not / the next open; the same capture at v2 matched, and 358 of 359 at v1).
    1: V2Broker,
    2: V2Broker,
    3: V3Broker,
    4: V4Broker,
    5: V5Broker,
    6: V6Broker,
};

/**
 * This context's broker, built once and kept on the context.
 *
 * Memoised per context rather than per version, because the instance holds a
 * reference to its own context. It holds no trading state — that stays on the
 * context so the live-tick snapshot can keep cloning it (see Broker.ts) — so
 * rebuilding one would be harmless, just wasteful.
 */
export function brokerFor(ctx: Context): Broker {
    const held = (ctx as any)._broker as Broker | undefined;
    if (held) return held;

    const version = ctx.profile?.version ?? 1;
    const Cls = BROKERS[version] ?? BROKERS[Math.max(...Object.keys(BROKERS).map(Number))];
    const made = new Cls(ctx);
    (ctx as any)._broker = made;
    return made;
}
