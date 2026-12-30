/**
 * max_intraday_filled_orders(2): an order that takes the position to flat fills the day's second slot and ends the
 * day's entries, whichever call made it (TradingView BINANCE:BTCUSDT 1h, probes r4rev-2026-12 e_cls, e_ord v2-v6 and
 * e_rev v4-v6). Long "L" at 02:00 (fills 03:00), flattened at 05:00 (fills 06:00) by `strategy.close("L")`, by
 * `strategy.order("S", short, 1)`, or by `strategy.entry("S", short, 1000)` that cannot be funded and only closes
 * (exit "S"); the "L2" entry placed at 08:00 never fills on any day, and `close_all` at 12:00 has nothing to close.
 * Every trade on TradingView is L 03:00 -> 06:00, exit "Close entry(s) order L" or "S".
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 24 * 6 }, (_, i) => {
  const c = 95000 + Math.sin(i / 7) * 400;
  return { time: Date.UTC(2026, 10, 3) + i * 3600000, open: c - 20, high: c + 150, low: c - 150, close: c, volume: 10 };
});
const body = (flat: string) => `strategy.risk.max_intraday_filled_orders(2)
if hour == 2
    strategy.entry("L", strategy.long, qty = 1)
if hour == 5 and strategy.position_size > 0
    ${flat}
if hour == 8
    strategy.entry("L2", strategy.long, qty = 1)
if hour == 12 and strategy.position_size != 0
    strategy.close_all()
plot(strategy.position_size, "pos")
`;
const FLAT: Record<string, [number[], string, string, string]> = {
  cls: [[2, 3, 4, 5, 6], `strategy.close("L")`, "", "Close entry(s) order L"],
  ord: [[2, 3, 4, 5, 6], `strategy.order("S", strategy.short, qty = 1)`, "", "S"],
  rev: [[4, 5, 6], `strategy.entry("S", strategy.short, qty = 1000)`, ", margin_long = 100, margin_short = 100", "S"],
};

describe("max_intraday_filled_orders: flattening by close, order or an unfunded reversal ends the day's entries", () => {
  for (const [name, [versions, flat, opts, exit]] of Object.entries(FLAT)) {
    for (const v of versions) {
      it(`${name} v${v}`, () => {
        const head = `//@version=${v}\nstrategy("p", initial_capital = 100000${opts})\n`;
        const s = new Session();
        s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
        expect(s.compile(head + body(flat)).errors ?? []).toEqual([]);
        const r: any = s.runHistory(bars);
        expect(r.errors).toEqual([]);
        const hm = (t: number) => new Date(t).toISOString().slice(11, 16);
        const trades = r.trades.map((t: any) => `${t.entryId} ${hm(t.entryTime)} -> ${hm(t.exitTime)} ${t.exitId}`);
        expect(trades).toEqual(Array(6).fill(`L 03:00 -> 06:00 ${exit}`));
      });
    }
  }
});
