/**
 * Margin with a USD account on a USDT symbol (TradingView, v5 with margin_long = margin_short = 100, and v6 default margin;
 * probe dev-docs/tv-parity/_probes/vprobe-trades-2026-12/margin2, captures b3-out/{19_v5,20_v6}_marginusd2): the margin check
 * converts at the CURRENT day's USDT->USD rate, so a 100%-of-equity long sized at one day's rate is margin-called AT THE OPEN of
 * the first bar of a day with a higher rate, even in profit: 4 * trunc(deficit / (open * rate)) to the qty step.
 * The probe: long 2.09339 at 12-08 09:00; rates 12-08 0.99929, 12-09 0.99917, 12-10 0.9998; at 12-10 00:00 (open 50431.94)
 * 0.004 is called, pnl 10.512577.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const H = 3600000;
const T0 = Date.UTC(2026, 0, 1, 22);
const bar = (i: number, p: number): Candle => ({ time: T0 + i * H, open: p, high: p, low: p, close: p, volume: 1 });

describe("margin check in the account currency", () => {
  for (const v of [5, 6]) {
    it(`v${v}: a 100% long sized at the day's rate 0.998 is admitted, and called 0.00996 at the open of the day the rate is 1.0005`, () => {
      const margin = v === 5 ? ", margin_long = 100, margin_short = 100" : "";
      const src = `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 100000, currency = currency.USD, default_qty_type = strategy.percent_of_equity, default_qty_value = 100${margin})\n` +
        'if bar_index == 0\n    strategy.entry("L", strategy.long)\n';
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, type: "crypto", currency: "USDT", basecurrency: "BTC" } as any);
      expect(s.compile(src).errors).toEqual([]);
      s.provideCurrencyRate("USDT", "USD", [{ time: Date.UTC(2026, 0, 1), value: 0.998 }, { time: Date.UTC(2026, 0, 2), value: 1.0005 }]);
      const r = s.runHistory([0, 1, 2, 3].map(i => bar(i, 100000)));
      expect(r.errors).toEqual([]);
      const t = (s as any).ctx.trades.map((x: any) => [x.qty, x.exitPrice, x.exitBarIndex, x.exitComment]);
      // bars: 22:00 (places the entry), 23:00 (fills at its open), then 00:00 of the next day
      // qty 100000 / (100000 * 0.998) = 1.002004, to the 0.00001 step 1.002; at the rate 1.0005 its margin is 100250.1 against
      // 100000 of equity: deficit 250.1, 250.1 / (100000 * 1.0005) = 0.00249975, to the step 0.00249, times 4
      expect(t).toEqual([[0.00996, 100000, 2, "Margin call"]]);
    });
  }
});

describe("margin with a USD account, TradingView's probe captures (vprobe-trades-2026-12)", () => {
  for (const cap of ["b3-out/19_v5_marginusd2", "b3-out/20_v6_marginusd2"]) {
    const dir = probeDir(cap);
    if (!dir) { it.skip(`${cap} needs the local dev-docs probe (PINE_PROBES)`, () => {}); continue; }
    it(`${cap}: the 0.004 margin call at 12-10 00:00 and the rest at 12-20 19:00`, () => {
      // the daily rates the probe itself logged (request.currency_rate, 10 decimals)
      const samples = new Map<number, number>();
      for (const l of readFileSync(`${dir}/pine_logs.txt`, "utf8").split("\n")) {
        const m = /^(\d{4}-\d\d-\d\d)T\d\d.* r=([\d.]+)/.exec(l);
        if (m) samples.set(Date.parse(`${m[1]}T00:00:00Z`), Number(m[2]));
      }
      const rates = [...samples].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time, value }));
      const tv = tvTrades(dir);
      const mine = runProbe(dir, { rates }).trades;
      expect(tv.map(t => [t.exitTime, t.exitPrice, t.qty])).toEqual([[Date.UTC(2026, 11, 10), 50431.94, 0.004], [Date.UTC(2026, 11, 20, 19), 46871.27, 2.08939]]);
      expect(mine.map(t => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.qty])).toEqual(tv.map(t => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.qty]));
      expect(mine[0].pnl).toBeCloseTo(10.512577, 5);
      expect(mine[1].pnl).toBeCloseTo(-1945.8705, 3);
    });
  }
});
