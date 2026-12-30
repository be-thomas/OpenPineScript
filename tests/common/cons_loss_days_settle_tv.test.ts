/**
 * max_cons_loss_days settles a day with the equity at that day's last close, valued on the tick.
 *
 * The settle runs at the next day's first bar, after its prices are known; reading the equity there used that bar's
 * close, a price the day being settled never saw. TradingView probes r2rev-2026-12 (NASDAQ:AAPL 1h, session
 * 0930-1600 America/New_York, mintick 0.01):
 *  - c6h k10 (v6): a long of 1000 bought at 2026-12-18's last close, 338.015, fills at 338.02; valued at the raw
 *    close the day lost 5, but TradingView did not halt at 12-21 (it closed at 12-23's open, after 12-22 lost);
 *  - c6q a17 and b18 (v4 to v6): with a 500 fee per order, the day of the buy is lost and the position is closed at
 *    the next open, whether bought at that day's last close (a17) or earlier in it (b18). b18 also read
 *    strategy.equity 999540 at the 338.015 close: 338.02, not 338.015, values the position.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

// NASDAQ:AAPL 1h from TradingView, 2026-12-14 to 2026-12-23: [time (s), open, high, low, close].
const BARS: number[][] = [
  [1797258600, 339.725, 340.43, 337.52, 338.365],
  [1797262200, 338.35, 338.6, 335.73, 335.73],
  [1797265800, 335.75, 335.85, 332.82, 333.04],
  [1797269400, 333.03, 333.54, 332.44, 333.43],
  [1797273000, 333.45, 334.07, 331.96, 332.24],
  [1797276600, 332.26, 333.04, 331.28, 331.63],
  [1797280200, 331.64, 333.63, 331.31, 332.61],
  [1797345000, 332.35, 333.37, 328.96, 329.12],
  [1797348600, 329.1, 330.95, 328.5, 330.58],
  [1797352200, 330.59, 331.44, 329.01, 329.085],
  [1797355800, 329.09, 330.74, 328.59, 329.04],
  [1797359400, 329.04, 330.79, 328.12, 330.03],
  [1797363000, 330.05, 330.29, 329.56, 329.71],
  [1797366600, 329.69, 330.38, 327.65, 327.67],
  [1797431400, 326.605, 327.31, 323.2, 325.87],
  [1797435000, 325.87, 325.97, 323.29, 324.33],
  [1797438600, 324.3, 325.53, 324.17, 324.62],
  [1797442200, 324.62, 327.55, 324.51, 326.6],
  [1797445800, 326.6, 328.5, 326.5, 326.93],
  [1797449400, 326.94, 327.51, 326.47, 326.59],
  [1797453000, 326.57, 328.01, 325.31, 326.5],
  [1797517800, 326.135, 328.16, 324.99, 327.03],
  [1797521400, 327.03, 328.31, 326.21, 327.83],
  [1797525000, 327.9, 329.37, 327.9, 329.26],
  [1797528600, 329.265, 329.89, 328.88, 329.51],
  [1797532200, 329.52, 329.58, 328.13, 328.73],
  [1797535800, 328.72, 329.4, 327.96, 328.94],
  [1797539400, 328.99, 329.03, 327.45, 328.74],
  [1797604200, 331.93, 335.08, 326.33, 334.45],
  [1797607800, 334.45, 338.06, 334.4, 338.01],
  [1797611400, 338.01, 338.6, 337.23, 338.03],
  [1797615000, 338, 338, 336.65, 337.63],
  [1797618600, 337.62, 338.22, 337.4, 337.98],
  [1797622200, 337.94, 338.27, 337.02, 337.13],
  [1797625800, 337.12, 338.8, 335.11, 338.015],
  [1797863400, 336.195, 341.41, 336.04, 340.78],
  [1797867000, 340.76, 341.92, 340.31, 340.95],
  [1797870600, 340.96, 340.98, 338.84, 339.35],
  [1797874200, 339.37, 341.42, 339.36, 341.01],
  [1797877800, 341.03, 341.73, 340.75, 340.875],
  [1797881400, 340.85, 341.79, 340.75, 341.61],
  [1797885000, 341.6, 342.6, 341.52, 341.91],
  [1797949800, 345.025, 345.62, 342.59, 344.33],
  [1797953400, 344.31, 344.35, 341.03, 341.4],
  [1797957000, 341.37, 342.24, 340.88, 340.89],
  [1797960600, 340.85, 341.87, 340.71, 341.82],
  [1797964200, 341.82, 342.24, 341.33, 341.43],
  [1797967800, 341.43, 341.99, 341.28, 341.72],
  [1797971400, 341.69, 342.33, 341.01, 341.58],
  [1798036200, 342.465, 342.95, 340.41, 341.18],
  [1798039800, 341.2, 341.8, 340.7, 341.29],
  [1798043400, 341.27, 341.9, 341.1, 341.64],
  [1798047000, 341.64, 342.36, 341.53, 342.34],
  [1798050600, 342.34, 343.08, 342.3, 342.93],
  [1798054200, 342.92, 343.105, 342.18, 342.26],
  [1798057800, 342.28, 342.65, 342.05, 342.25]
];

function script(v: number, day: number, hour: number, fee: number): string {
  const cond = `year == 2026 and month == 12 and dayofmonth == ${day} and hour == ${hour} and strategy.position_size == 0`;
  const head = `//@version=${v}\nstrategy("t", overlay = true, initial_capital = 1000000, process_orders_on_close = true` +
    (fee ? `, commission_type = strategy.commission.cash_per_order, commission_value = ${fee}` : "") + `)\n` +
    `strategy.risk.max_cons_loss_days(1)\n`;
  return head + (v >= 4
    ? `if ${cond}\n    strategy.entry("L", strategy.long, qty = 1000)\n`
    : `strategy.entry("L", strategy.long, qty = 1000, when = ${cond})\n`) + `plot(strategy.equity, "eq")\n`;
}

function trades(v: number, day: number, hour: number, fee: number, bars = BARS) {
  const s = new Session();
  s.setChart({ symbol: "NASDAQ:AAPL", timeframe: "60", mintick: 0.01, type: "stock", currency: "USD", timezone: "America/New_York", session: "0930-1600" } as any);
  expect(s.compile(script(v, day, hour, fee)).errors).toEqual([]);
  const r: any = s.runHistory(bars.map(([t, o, h, l, c]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: 1 })));
  expect(r.errors).toEqual([]);
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16);
  return r.trades.map((t: any) => [iso(t.entryTime), t.entryPrice, iso(t.exitTime), t.exitPrice, t.exitComment ?? t.exitId]);
}

const HALT = "Close Position (Max consecutive loss days)";

describe("max_cons_loss_days day settle, v6", () => {
  it("a day bought at a half-tick close and filled on the tick is not lost (c6h k10)", () => {
    expect(trades(6, 18, 15, 0)).toEqual([["2026-12-18T20:30", 338.02, "2026-12-23T14:30", 342.47, HALT]]);
  });
});

describe.each([4, 5, 6])("max_cons_loss_days day settle with a fee, v%i", (v) => {
  it("the fee of a buy at the day's last close loses that day (c6q a17)", () => {
    expect(trades(v, 17, 15, 500)).toEqual([["2026-12-17T20:30", 328.74, "2026-12-18T14:30", 331.93, HALT]]);
  });
  it("a buy earlier in the day: the same (c6q b18)", () => {
    expect(trades(v, 18, 13, 500)).toEqual([["2026-12-18T18:30", 337.98, "2026-12-21T14:30", 336.2, HALT]]);
  });
});

describe("the settle does not read the next day's first close", () => {
  it("only that close differs between two runs: the same trades", () => {
    // 12-18 bought at 13:30 with a fee (a lost day); 12-21's first close moved far up, then far down.
    const at = BARS.findIndex(b => b[0] * 1000 === Date.parse("2026-12-21T14:30:00Z"));
    const moved = (c: number) => BARS.map((b, i) => (i === at ? [b[0], b[1], Math.max(b[2], c), Math.min(b[3], c), c] : b));
    expect(trades(6, 18, 13, 500, moved(400))).toEqual(trades(6, 18, 13, 500, moved(300)));
  });
});
