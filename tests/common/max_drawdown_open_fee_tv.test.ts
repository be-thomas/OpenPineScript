/**
 * strategy.risk.max_drawdown measures realized equity, and the open trade's entry fee is not realized yet.
 *
 * TradingView probes r2rev-2026-12/d8 (BINANCE:BTCUSDT 1h, initial capital 10,000, 100 per order, max_drawdown(450,
 * cash); a 0.0001 BTC long entered at 03:00 and closed at 11:00 on 2026-11-10 to 11-14; v2 to v6 alike): the first two
 * trades closed at -200.06 and -199.96 (realized drawdown 400.02). The third entry's fee would have taken it to 500.02,
 * past the limit, but the trade ran to its 11:00 close; that close realized -600 and the strategy placed nothing again
 * (no fourth trade). The engine counted the fee paid at the entry and stopped the third trade at its entry bar.
 * Here the price is flat, so every trade loses its two fees and nothing else.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const bars = Array.from({ length: 24 * 7 }, (_, i) => ({ time: Date.UTC(2026, 10, 9) + i * H, open: 74000, high: 74000, low: 74000, close: 74000, volume: 1 }));

function script(v: number): string {
  const head = (v > 1 ? `//@version=${v}\n` : "")
    + `strategy("t", overlay=true, initial_capital=10000, commission_type=strategy.commission.cash_per_order, commission_value=100)\n`
    + `strategy.risk.max_drawdown(450, strategy.cash)\n`
    + `go = dayofmonth >= 10 and dayofmonth <= 14 and year == 2026 and month == 11\n`;
  const long = v === 2 ? "true" : "strategy.long";
  return head + (v < 6
    ? `strategy.entry("L", ${long}, qty = 0.0001, when = go and hour == 2)\nstrategy.close("L", when = go and hour == 10)\n`
    : `if go and hour == 2\n    strategy.entry("L", strategy.long, qty = 0.0001)\nif go and hour == 10\n    strategy.close("L")\n`);
}

describe.each([2, 3, 4, 5, 6])("max_drawdown and the open trade's entry fee, v%i", (v) => {
  it("the third trade runs to its close; nothing trades after it", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT" } as any);
    expect(s.compile(script(v)).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    const iso = (ms: number) => new Date(ms).toISOString().slice(5, 16);
    expect(r.trades.map((t: any) => [iso(t.entryTime), iso(t.exitTime), t.pnl])).toEqual([
      ["11-10T03:00", "11-10T11:00", -200],
      ["11-11T03:00", "11-11T11:00", -200],
      ["11-12T03:00", "11-12T11:00", -200],
    ]);
  });
});
