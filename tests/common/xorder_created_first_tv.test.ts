/**
 * A stop entry and an exit stop of the held trade reached at one price on one bar fill in the order the two
 * orders were CREATED (their first call), not the order the script re-calls them in on each bar.
 *
 * TradingView probes _probes/r4e2-2026-12/xorder, xorderD and rerun (v3, D at v1), v1 to v6, BINANCE:BTCUSDT 1h, December 2026: every day a long
 * of 1 at 02:00; `lvl` = the 02:00 close - 250; `strategy.entry("S", short, qty=1, stop=lvl)` and
 * `strategy.exit("X", "L", stop=lvl)` both re-called every bar until 20:00, the entry's call first in the script.
 *   A: X created at 02:00, S at 04:00: X closes the long, then S opens 2 (its size placed against the long).
 *   B: S created at 02:00, X at 04:00: S reverses the long (exit signal "S"), then X opens another short of 1.
 *   C: both created at 02:00: as B (call order decides).
 *   D: S created at 00:00 while flat (a far level until 02:00), X at 02:00: as B.
 * The engine ordered by the latest call, so A filled S first. Every closed trade of each capture is compared.
 *
 * A call that MOVES an order's price replaces it with a new order created at that call (_probes/r4e2-2026-12/xorderE
 * and xorderG; a call that only repeats the price keeps the order's creation):
 *   E (v1 to v6): S created at 00:00 at a far level, re-called every bar and moved to `lvl` at 06:00; X created at
 *     02:00: X closes the long first, as A.
 *   F (v2, v6): as E, but S is not called from 01:00 to 05:00: as E.
 *   G (v1 to v6): X called from 01:00, before the long fills at 02:00, and moved to `lvl` at 02:00 after S is
 *     created there: S reverses first, as B.
 */
import { describe, it, expect } from "vitest";
import { runScript, type Candle } from "../../runtime/v1/session";
import { R4E2_XORDER_CANDLES, R4E2_XORDER_TV } from "./fixtures/btcusdt_1h_r4e2_xorder";

const CHART = {
  symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001,
  type: "crypto", currency: "USDT", basecurrency: "BTC",
};
const candles: Candle[] = R4E2_XORDER_CANDLES.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 1 }));

// E, F and G as the probes ran them.
function moved(v: number, variant: string): string {
  const decl = (n: string, e: string) => (v >= 3 ? `${n} = 0.0\n${n} := ${e}\n` : `${n} = ${e}\n`);
  const g = variant === "G";
  let src = `//@version=${v}
strategy("xorder ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
` + decl("lvl", g ? "hour == 2 ? close - 250 : nz(lvl[1])" : "hour == 0 ? close - 20000 : hour == 2 ? close - 250 : nz(lvl[1])")
    + (g ? "" : decl("lvl0", "hour == 0 ? close - 20000 : nz(lvl0[1])"));
  const sStop = g ? "lvl" : "(hour < 6 ? lvl0 : lvl)";
  const sCond = g ? "on and hour >= 2 and hour < 20 and strategy.position_size > 0" : variant === "F" ? "on and (hour == 0 or (hour >= 6 and hour < 20))" : "on and hour < 20";
  const xCond = g ? "on and hour >= 1 and hour < 20" : "on and hour >= 2 and hour < 20 and strategy.position_size > 0";
  if (v >= 4) src += `if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=1)
if ${sCond}
    strategy.entry("S", strategy.short, qty=1, stop=${sStop})
if ${xCond}
    strategy.exit("X", "L", stop=lvl)
if on and hour == 20
    strategy.cancel("S")
    strategy.close_all()
`;
  else src += `strategy.entry("L", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
strategy.entry("S", strategy.short, qty=1, stop=${sStop}, when=${sCond})
strategy.exit("X", "L", stop=lvl, when=${xCond})
strategy.cancel("S", when=on and hour == 20)
strategy.close_all(when=on and hour == 20)
`;
  return src + `plot(strategy.position_size, "pos")\n`;
}

function source(v: number, variant: string): string {
  if ("EFG".includes(variant)) return moved(v, variant);
  const [es, xs] = variant === "A" ? [4, 2] : variant === "B" ? [2, 4] : [variant === "D" ? 0 : 2, 2];
  const lv = variant === "D" ? "hour == 0 ? close - 20000 : hour == 2 ? close - 250 : nz(lvl[1])" : "hour == 2 ? close - 250 : nz(lvl[1])";
  const sCond = variant === "D" ? "on and hour < 20" : `on and hour >= ${es} and hour < 20 and strategy.position_size > 0`;
  const head = `//@version=${v}
strategy("xorder ${variant}", overlay=true, initial_capital=10000000)
on = time >= timestamp(2026, 12, 1, 0, 0)
`;
  if (v >= 4) return head + `lvl = 0.0
lvl := ${lv}
if on and hour == 1 and strategy.position_size == 0
    strategy.entry("L", strategy.long, qty=1)
if ${sCond}
    strategy.entry("S", strategy.short, qty=1, stop=lvl)
if on and hour >= ${xs} and hour < 20 and strategy.position_size > 0
    strategy.exit("X", "L", stop=lvl)
if on and hour == 20
    strategy.cancel("S")
    strategy.close_all()
plot(strategy.position_size, "pos")
`;
  return head + (v === 3 ? `lvl = 0.0\nlvl := ${lv}\n` : `lvl = ${lv}\n`) + `strategy.entry("L", strategy.long, qty=1, when=on and hour == 1 and strategy.position_size == 0)
strategy.entry("S", strategy.short, qty=1, stop=lvl, when=${sCond})
strategy.exit("X", "L", stop=lvl, when=on and hour >= ${xs} and hour < 20 and strategy.position_size > 0)
strategy.cancel("S", when=on and hour == 20)
strategy.close_all(when=on and hour == 20)
plot(strategy.position_size, "pos")
`;
}

const CASES = Object.keys(R4E2_XORDER_TV).map((k) => { const [variant, v] = k.split("_v"); return [k, variant, Number(v)] as [string, string, number]; });

describe("a stop entry and an exit stop at one price fill in the order they were created (TradingView)", () => {
  it.each(CASES)("%s", (key, variant, v) => {
    const r: any = runScript(source(v, variant), { candles, chart: CHART });
    expect(r.errors ?? []).toEqual([]);
    const got = r.trades.map((t: any) => [t.entryTime, t.exitTime, +t.qty.toFixed(8), t.entryId, t.exitComment ?? t.exitId]);
    expect(got).toEqual(R4E2_XORDER_TV[key]);
  });
});
