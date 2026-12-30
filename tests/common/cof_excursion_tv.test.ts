/**
 * Run-up, drawdown and max drawdown of trades filled intrabar by `calc_on_order_fills` (TradingView, v1 to v6; probes
 * dev-docs/tv-parity/_probes/vprobe-trades-2026-12/cof3 (G_cycle) and vprobe-trades2-2026-12/coft (P_pyrx)): a trade's
 * excursion is measured along the bar path only between its entry fill and its exit fill, and the equity curve's drawdown
 * takes each position on its own stretch of the path.
 *  - G_cycle (354 trades, flat -> market entry -> limit / stop exit): the `run_up` and `drawdown` columns of the trade list of
 *    every trade, `max_drawdown` 5556.86 (v3, v4, v5) and 11981.63 (v6);
 *  - P_pyrx (pyramiding 3): `max_drawdown` 1562.01 (v1 to v5) and 3017.54 (v6).
 * Before: a trade took the bar's whole high and low (a trade entered at the high drew down to the low that came before it),
 * 112 of 354 trades matched, max drawdown 5826.16 / 12517.43 and 2190.55 / 3819.10.
 * The per-trade columns of a pyramided position (each trade on its own) are in vprobe_excursion_tv.test.ts.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });

describe("excursion of a trade filled intrabar, calc_on_order_fills", () => {
  for (const v of [3, 4, 5, 6]) {
    it(`v${v}: only the path between the entry fill and the exit fill counts`, () => {
      // bar 1: O 100 H 106 L 97 C 104, path O, L, H, C. The entry of bar 0 fills at the open (100); the limit 105 is
      // reached on the leg up from the low. The low (97) came after the entry: drawdown 3; the high is reached after the
      // exit fill (105 at the leg), so run-up is 5, not 6.
      const when = (c: string, call: string) => v >= 6 ? `if ${c}\n    ${call}\n` : `${call.replace(/\)$/, `, when = ${c})`)}\n`;
      const n = v >= 4 ? "bar_index" : "n";
      const src = `//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true)\n`
        + when(`${n} == 0`, 'strategy.entry("L", strategy.long, qty = 1)')
        + when("strategy.position_size > 0", 'strategy.exit("X", "L", limit = 105)');
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
      expect(s.compile(src).errors).toEqual([]);
      expect(s.runHistory([bar(0, 100, 100, 100, 100), bar(1, 100, 106, 97, 104), bar(2, 104, 104, 104, 104)]).errors).toEqual([]);
      const t = (s as any).ctx.trades[0];
      expect([t.entryPrice, t.exitPrice, t.runup, t.drawdown]).toEqual([100, 105, 5, 3]);
    });

    it(`v${v}: an entry at the bar's high does not draw down to the low that came before it`, () => {
      // bar 1: O 100 H 110 L 99 C 109, path O, L, H, C; the stop entry at 110 fills at the high (the second extreme).
      // The close placed on bar 2 fills at bar 3's open (108), after bar 2's low of 108: drawdown 2, not the 11 down to
      // bar 1's low.
      const when = (c: string, call: string) => v >= 6 ? `if ${c}\n    ${call}\n` : `${call.replace(/\)$/, `, when = ${c})`)}\n`;
      const n = v >= 4 ? "bar_index" : "n";
      const src = `//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true)\n`
        + when(`${n} == 0`, 'strategy.entry("L", strategy.long, qty = 1, stop = 110)')
        + when(`${n} == 2`, 'strategy.close("L")');
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
      expect(s.compile(src).errors).toEqual([]);
      expect(s.runHistory([bar(0, 100, 100, 100, 100), bar(1, 100, 110, 99, 109), bar(2, 109, 109, 108, 108), bar(3, 108, 108, 108, 108)]).errors).toEqual([]);
      const t = (s as any).ctx.trades[0];
      expect(t.entryPrice).toBe(110);
      expect(t.drawdown).toBe(2);
    });
  }
});

describe("excursion and max drawdown, TradingView's probe captures", () => {
  const G: Array<[string, number]> = [["b3-out/01_v3_G_cycle", 5556.86], ["b3-out/03_v4_G_cycle", 5556.86], ["b3-out/06_v5_G_cycle", 5556.86], ["b3-out/09_v6_G_cycle", 11981.63]];
  const P: Array<[string, number]> = [["b1-out/08_v1_P_pyrx", 1562.01], ["b1-out/10_v2_P_pyrx", 1562.01], ["b1-out/12_v3_P_pyrx", 1562.01],
    ["b1-out/14_v4_P_pyrx", 1562.01], ["b1-out/16_v5_P_pyrx", 1562.01], ["b1-out/18_v6_P_pyrx", 3017.54]];
  const T2 = "vprobe-trades2-2026-12";
  if (!G.some(([c]) => probeDir(c)) && !P.some(([c]) => probeDir(c, T2))) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const [cap, maxdd] of G) {
    const dir = probeDir(cap);
    if (!dir) continue;
    it(`${cap}: run_up and drawdown of all 354 trades, max_drawdown ${maxdd}`, () => {
      const tv = tvTrades(dir);
      const r = runProbe(dir);
      expect(r.trades).toHaveLength(354);
      for (let i = 0; i < 354; i++) {
        expect(r.trades[i].runup, `trade ${i + 1} run_up`).toBeCloseTo(tv[i].runup, 1);
        expect(r.trades[i].drawdown, `trade ${i + 1} drawdown`).toBeCloseTo(tv[i].drawdown, 1);
      }
      expect((r.session as any).ctx.maxEquityDrawdown().drawdown).toBeCloseTo(maxdd, 2);
    });
  }
  for (const [cap, maxdd] of P) {
    const dir = probeDir(cap, T2);
    if (!dir) continue;
    it(`${cap}: max_drawdown ${maxdd}`, () => {
      expect((runProbe(dir).session as any).ctx.maxEquityDrawdown().drawdown).toBeCloseTo(maxdd, 2);
    });
  }
});
