/**
 * The broker emulator's path through a historical bar: open, the extreme nearer the open, the other extreme, close.
 *
 * Whether the high comes first. The distances are compared as TradingView compares them, in float64, so a bar whose
 * decimal distances are equal but whose float differences are not follows the smaller float; and an EXACT tie goes
 * to the low first. TradingView, v2 to v6 (_probes/r3s-2026-12/tie, BINANCE:USDCUSDT 1m, a long with a 1-tick profit
 * target and a 1-tick stop every bar): on the 114 bars whose high and low were exactly as far from the open, the stop
 * (the low) filled every time; on the bars equal only in decimals, the nearer float extreme filled (63 high, 84 low).
 * BINANCE:BTCUSDT 1h 2026-08-28 08:00 (O 79660 H 79840 L 79480) is such a tie in user strategies.
 */
export function highFirst(open: number, high: number, low: number): boolean {
    return Math.abs(high - open) < Math.abs(open - low);
}

/** The bar's four prices in path order (see highFirst). */
export function barPath(open: number, high: number, low: number, close: number): number[] {
    return highFirst(open, high, low) ? [open, high, low, close] : [open, low, high, close];
}
