/**
 * `calc_on_order_fills` on historical bars: one script execution per price tick, in every version.
 *
 * TradingView, probes dev-docs/tv-parity/_probes/vprobe-trades-2026-12 (BINANCE:BTCUSDT 1h; v1 to v6 identical).
 * A bar is four ticks in path order: open, the extreme nearer the open, the other extreme, close. The script
 * runs at most once per tick: the close run always, a re-run at tick k (0, 1, 2) when an order filled since the
 * previous run. A market order a re-run places fills at that tick's price and its fill gives the next re-run
 * one tick later; a stop or limit fill gives a re-run at the next tick; a fill after the second extreme gives
 * none; the orders of the close run wait for the next open (with process_orders_on_close they fill at the
 * close and give no re-run). Before: v1-v3 ignored the flag and v4-v6 re-ran up to 100 times at one price.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { probeDir, runProbe, tvTrades } from "./vprobe";

const T0 = Date.UTC(2026, 0, 1);
const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 3600000, open: o, high: h, low: l, close: c, volume: 1 });
const VERSIONS = [1, 2, 3, 4, 5, 6] as const;

/** `entry`/`close`/`exit` lines gated on `cond`: `when =` before v6, an `if` block in v6 (`when` is removed there). */
function gated(v: number, cond: string, call: (when: string) => string): string {
  return v >= 6 ? `if ${cond}\n    ${call("")}\n` : `${call(`, when = ${cond}`)}\n`;
}
function script(v: number, args: string, body: string): string {
  return `//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true${args})\n${body}`;
}
function run(src: string, candles: Candle[]) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  expect(r.errors).toEqual([]);
  const ctx = (s as any).ctx;
  return { trades: ctx.trades.map((t: any) => [t.entryPrice, t.exitPrice]), open: ctx.position.entries.map((e: any) => e.price) };
}

describe("calc_on_order_fills runs once per tick, v1 to v6", () => {
  // bar 1 is O 100 H 101 L 90 C 95: path O, H, L, C; bar 2 is O 95 H 99 L 94 C 98: path O, L, H, C
  const candles = [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 90, 95), bar(2, 95, 99, 94, 98)];

  for (const v of VERSIONS) {
    it(`v${v}: entry when flat and close when long makes two trades on a bar, not fifty`, () => {
      const src = script(v, "", gated(v, "strategy.position_size == 0", w => `strategy.entry("L", strategy.long${w})`)
        + gated(v, "strategy.position_size > 0", w => `strategy.close("L"${w})`));
      const r = run(src, candles);
      // bar 1: the entry of the bar before fills at the open (t0) and the re-run closes it there; the re-run at t1 enters at
      // 101, the one at t2 closes at 90; the close run enters for bar 2's open (95).
      expect(r.trades.slice(0, 3)).toEqual([[100, 100], [101, 90], [95, 95]]);
    });

    it(`v${v}: pyramiding 10, an entry on every run: entries at the open, the open, tick 1 and tick 2`, () => {
      const src = script(v, ", pyramiding = 10", `strategy.entry("L", strategy.long, qty = 1)\n`);
      const r = run(src, candles.slice(0, 2));
      expect(r.open).toEqual([100, 100, 101, 90]);
    });

    it(`v${v}: a limit exit fills between ticks and the re-entry fills at the next tick's price, not the limit`, () => {
      const src = script(v, "", gated(v, "strategy.position_size == 0", w => `strategy.entry("L", strategy.long${w})`)
        + gated(v, "strategy.position_size > 0", w => `strategy.exit("X", "L", limit = 100.5${w})`));
      const r = run(src, [bar(0, 100, 101, 99, 100), bar(1, 100, 101, 99, 100.2)]);
      expect(r.trades).toEqual([[100, 100.5]]);
      expect(r.open).toEqual([101]);
    });
  }

  for (const v of [4, 5, 6]) {
    it(`v${v}: with process_orders_on_close one fill per bar, at the close, with no re-run`, () => {
      const src = script(v, ", process_orders_on_close = true", gated(v, "strategy.position_size == 0", w => `strategy.entry("L", strategy.long${w})`)
        + gated(v, "strategy.position_size > 0", w => `strategy.close("L"${w})`));
      const r = run(src, candles);
      expect(r.trades).toEqual([[100, 95]]);
      expect(r.open).toEqual([98]);
    });
  }
});

describe("calc_on_order_fills, TradingView's probe captures (vprobe-trades-2026-12)", () => {
  // cycle G: flat -> market entry; long -> exit limit avg*1.0015 / stop avg*0.9985 (354 trades; GP with process_orders_on_close: 118).
  const captures: Array<[string, number]> = [
    ["b3-out/01_v3_G_cycle", 354], ["b3-out/03_v4_G_cycle", 354], ["b3-out/06_v5_G_cycle", 354], ["b3-out/09_v6_G_cycle", 354],
    ["b3-out/05_v5_GP_cycle", 118], ["b3-out/08_v6_GP_cycle", 118],
    // A: alternates entry and close on every execution (v1..v6: the same 10 closed trades; the 11th is open on the live bar)
    ["cof/b1-out/02_v2_A_alt", 10], ["cof/b1-out/04_v3_A_alt", 10], ["b2-out/03_v4_A_alt", 10], ["cof/b1-out/12_v5_A_alt", 10],
    ["cof/b1-out/16_v6_A_alt", 10], ["b2-out/40_v1_cof", 10],
    // B: pyramiding 10, an entry on every run
    ["cof/b1-out/03_v2_B_pyr", 10], ["cof/b1-out/05_v3_B_pyr", 10], ["b2-out/04_v4_B_pyr", 10], ["cof/b1-out/13_v5_B_pyr", 10],
    // D2 / E: the re-run entry after a limit exit fills at the tick price; a stop entry placed there is already through
    ["b2-out/01_v3_D2_tightlim", 2], ["b2-out/06_v4_D2_tightlim", 2], ["b2-out/07_v5_D2_tightlim", 2], ["b2-out/09_v6_D2_tightlim", 2],
    ["b2-out/08_v5_E_stopentry", 2], ["b2-out/10_v6_E_stopentry", 2],
    // C: process_orders_on_close, one fill per bar
    ["b2-out/05_v4_C_pooc", 3], ["cof/b1-out/14_v5_C_pooc", 3], ["cof/b1-out/18_v6_C_pooc", 3],
  ];
  const any = captures.some(([c]) => probeDir(c));
  if (!any) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const [cap, count] of captures) {
    const dir = probeDir(cap);
    if (!dir) continue;
    it(`${cap}: TradingView's ${count} closed trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      expect(tv).toHaveLength(count);
      const mine = runProbe(dir).trades;
      expect(mine).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect([mine[i].entryTime, mine[i].entryPrice, mine[i].exitTime, mine[i].exitPrice]).toEqual(
          [tv[i].entryTime, tv[i].entryPrice, tv[i].exitTime, tv[i].exitPrice]);
      }
    });
  }
});
