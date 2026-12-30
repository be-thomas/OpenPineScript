/**
 * A stop or limit level exactly on a tick fills at that tick, also where the float noise of `level / tick` is larger
 * than the decimal-places slack (PR #46 review): with a tick of 1e-8, 1.00000013 / 1e-8 is 100000013.00000001,
 * 1.5e-8 off the tick against a slack of 1e-10, and the stop went a tick further out. About 17% of on-tick
 * 8-decimal levels between 1 and 3 did.
 *
 * The rule is TradingView's (exit_level_tick_slack_tv.test.ts, _xrp_tv.test.ts: a level within the slack of a tick
 * fills at it, probes _probes/r4e1-2026-12/b4, b4x); this pins only that float noise never counts as "off the tick".
 * No TradingView symbol was probed at a 1e-8 tick and a price above 1.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const LEVELS = [1.00000013, 1.00007919, 1.00023757, 1.00039595, 1.00055433, 1.00126704];

describe.each(LEVELS)("tick 1e-8, level %s", (level) => {
  it("an on-tick stop fills at its own price, and an on-tick limit too", () => {
    const t0 = 1_790_000_000_000, H = 3_600_000;
    for (const side of ["stop", "limit"] as const) {
      // Long at bar 1's open; bar 2 crosses the level from the side that makes it fill at the level, not at the open.
      const bars = side === "stop"
        ? [[1.002, 1.003, 1.0019, 1.002], [1.002, 1.003, 1.0019, 1.002], [1.002, 1.002, 0.999, 0.9995]]
        : [[0.999, 0.9991, 0.998, 0.999], [0.999, 0.9991, 0.998, 0.999], [0.999, 1.002, 0.9989, 1.0015]];
      const src = `//@version=6
strategy("t")
if bar_index == 0
    strategy.entry("L", strategy.long, qty = 1)
strategy.exit("x", "L", ${side} = ${level})`;
      const s = new Session();
      s.setChart({ symbol: "BINANCE:TESTUSDT", timeframe: "60", mintick: 1e-8, timezone: "Etc/UTC", session: "24x7" } as any);
      expect(s.compile(src).errors).toEqual([]);
      s.runHistory(bars.map(([open, high, low, close], i) => ({ time: t0 + i * H, open, high, low, close, volume: 1 })));
      const trades: any[] = (s.render() as any).trades;
      expect(trades.map((t) => t.exitPrice)).toEqual([level]);
    }
  });
});
