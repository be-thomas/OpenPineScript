/**
 * Sizing, commission and currency against TradingView probes and captures (trades stream 2026-12).
 * Synthetic candles and scripts; the expected values are the TradingView rules the probes measured:
 *   _probes/trades-2026-12/b-limit-v5-out      marketable limit sized at the placing close (0.02185 / 0.02128)
 *   _probes/trades-2026-12/b-pct-over100-out   percent above 100 is 100 (0.21861 = 10000 / 45741.63)
 *   _probes/trades-2026-12/b-sizing-v3-out     v3 leaves commission room and floors (0.02182)
 *   _probes/trades-2026-12/cpo-split-out       one exit order closing two trades splits a cash_per_order fee (12.5 / 17.5 / 20 / 20)
 *   captures 50cb0793 (USD 0.12435), 82e2f5c4 (cash commission 9.92), 420cde28 (0.46199), eb1bbf7a (reversal fee 45),
 *   a17310b4 (slippage), 0fc2a6f7 (stop), a5ed5399 (BTC account), 65c5c439 ("percent"), 84465540.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
const HOUR = 3600000;
const flat = (n: number, p: number): Candle[] =>
  Array.from({ length: n }, (_, i) => ({ time: T0 + i * HOUR, open: p, high: p, low: p, close: p, volume: 1 }));

function run(src: string, candles: Candle[], rates?: Array<{ time: number; value: number }>, to = "USD"): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, currency: "USDT" } as any);
  if (rates) s.provideCurrencyRate("USDT", to, rates);
  const c = s.compile(src);
  if (c.errors.length) throw new Error(c.errors[0].message);
  const r = s.runHistory(candles);
  return { r, ctx: (s as any).ctx, trades: (s as any).ctx.trades };
}
const qtys = (x: any) => x.trades.map((t: any) => t.qty);

const P = 45741.63;
const one = (v: number, head: string, order: string) => `//@version=${v}
strategy("t", ${head})
${order}
`;

describe("percent_of_equity sizing", () => {
  it("converts at the strategy currency's rate: 100%, 0.075% (50cb0793: 0.12435)", () => {
    const x = run(one(5, `currency = currency.USD, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 100, commission_value = 0.075, margin_long = 0`,
      `if bar_index == 2\n    strategy.entry("L", strategy.long)\nif bar_index == 5\n    strategy.close("L")`),
      flat(10, 80438.01), [{ time: T0, value: 0.99895 }]);
    expect(qtys(x)).toEqual([0.12435]);
  });

  it("more than 100% is 100% (b-pct-over100: 500% -> 0.21861)", () => {
    const x = run(one(5, `initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 500, margin_long = 0, margin_short = 0`,
      `if bar_index == 2\n    strategy.entry("L", strategy.long)\nif bar_index == 5\n    strategy.close("L")`), flat(10, P));
    expect(qtys(x)).toEqual([0.21861]);
  });

  it("v3 leaves commission room and floors to the contract (b-sizing-v3: 0.02182)", () => {
    const x = run(`//@version=3
strategy("t", initial_capital = 1000, default_qty_type = strategy.percent_of_equity, default_qty_value = 100, commission_type = strategy.commission.percent, commission_value = 0.15)
strategy.entry("L", strategy.long, when = n == 2)
strategy.close("L", when = n == 5)
`, flat(10, P));
    expect(qtys(x)).toEqual([0.02182]);
  });

  it('commission_type = "percent" is the percent type (65c5c439)', () => {
    const head = (t: string) => `initial_capital = 1000, default_qty_type = strategy.percent_of_equity, default_qty_value = 100, commission_type = ${t}, commission_value = 0.15`;
    const body = `strategy.entry("L", strategy.long, when = n == 2)\nstrategy.close("L", when = n == 5)`;
    const a = run(one(3, head('"percent"'), body), flat(10, P));
    const b = run(one(3, head("strategy.commission.percent"), body), flat(10, P));
    expect(qtys(a)).toEqual([0.02182]);
    expect(qtys(a)).toEqual(qtys(b));
  });

  it("a marketable limit is sized at the placing close (b-limit-v5: 0.02185 where the limit gives 0.02163)", () => {
    const head = `initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 10, commission_type = strategy.commission.percent, commission_value = 0.05`;
    const candles = flat(12, P);
    // both limits sit through the market (long above, short below the close) and fill at the next open; the
    // second is smaller only by the equity the first trade's fees took (at the limits: 0.02163 and 0.02162)
    const m = run(one(5, head, `if bar_index == 2\n    strategy.entry("L", strategy.long, limit = close * 1.01)\nif bar_index == 5\n    strategy.close("L")\nif bar_index == 7\n    strategy.entry("S", strategy.short, limit = close * 0.99)\nif bar_index == 9\n    strategy.close("S")`), candles);
    expect(qtys(m)).toEqual([0.02185, 0.02184]);
  });

  it("entry quantities floor the exact decimal (420cde28: 0.154 * 3 trades as 0.46199)", () => {
    const x = run(one(5, `initial_capital = 100000`,
      `if bar_index == 2\n    strategy.entry("L", strategy.long, qty = 0.154 + 0.154 + 0.154)\nif bar_index == 5\n    strategy.close("L")`), flat(10, P));
    expect(qtys(x)).toEqual([0.46199]);
  });

  it("a stop entry is sized at its stop price, not the gap open it fills at (0fc2a6f7)", () => {
    const candles = flat(10, P);
    candles[3] = { ...candles[3], open: P + 20, high: P + 20, low: P + 20, close: P + 20 };
    const x = run(one(5, `initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 100, margin_long = 0`,
      `if bar_index == 2\n    strategy.entry("L", strategy.long, stop = close + 10)\nif bar_index == 6\n    strategy.close("L")`), candles);
    expect(x.trades[0].entryPrice).toBe(P + 20);
    expect(qtys(x)).toEqual([Math.floor(10000 / (P + 10) * 1e5) / 1e5]);
  });
});

describe("cash commission and currency", () => {
  it("a cash commission is in the strategy currency, not converted (82e2f5c4: 9.92 on every trade)", () => {
    const x = run(one(5, `currency = currency.USD, initial_capital = 100000, commission_type = strategy.commission.cash_per_contract, commission_value = 0.62, default_qty_type = strategy.fixed, default_qty_value = 8`,
      `if bar_index == 2\n    strategy.entry("L", strategy.long)\nif bar_index == 5\n    strategy.close("L")`),
      flat(10, P), [{ time: T0, value: 0.99895 }]);
    expect(x.trades.map((t: any) => t.commission)).toEqual([9.92]);
  });

  it("a BTC account: fees leave the cash converted, openprofit and equity are in BTC (a5ed5399)", () => {
    const rate = 1 / 100000; // USDT -> BTC
    const candles = flat(12, 100000);
    candles[6] = { ...candles[6], open: 99000, high: 99000, low: 99000, close: 99000 };
    const x = run(`//@version=4
strategy("t", currency = "BTC", initial_capital = 1, default_qty_type = strategy.percent_of_equity, default_qty_value = 10, commission_type = strategy.commission.percent, commission_value = 0.25, margin_long = 0, margin_short = 0)
if bar_index == 2
    strategy.entry("S", strategy.short)
if bar_index == 8
    strategy.close("S")
if bar_index == 9
    strategy.entry("S", strategy.short)
plot(strategy.openprofit, "op")
plot(strategy.equity, "eq")
`, candles, [{ time: T0, value: rate }], "BTC");
    // 10% of 1 BTC at 100000 USDT with 0.25% room: 1 * 0.1 / (100000 * 1.0025 * 1e-5)
    const q = Math.floor(0.1 / (100000 * 1.0025 * rate) * 1e5) / 1e5;
    expect(x.trades[0].qty).toBe(q);
    expect(x.ctx.position.size).toBeLessThan(0); // the second order still sizes (cash was not taken in USDT)
    const fee = 0.0025 * q * 100000 * rate; // in BTC: the 1.70-USDT-sized fee was taken off 1 BTC of cash
    // the short's round trip at one price loses its two fees
    expect(x.trades[0].pnl).toBeCloseTo(-2 * fee, 9);
    const plot = (t: string) => x.r.series.find((p: any) => p.title === t).data[6].value;
    expect(plot("op")).toBeCloseTo(q * 1000 * rate, 9);
    expect(plot("eq")).toBeCloseTo(1 - fee + q * 1000 * rate, 9);
  });
});

describe("cash_per_order splits", () => {
  const SRC = `//@version=6
strategy("t", pyramiding = 2, commission_type = strategy.commission.cash_per_order, commission_value = 10, initial_capital = 1000000)
n = last_bar_index - bar_index
if n == 40
    strategy.entry("A", strategy.long, qty = 1)
if n == 38
    strategy.entry("B", strategy.long, qty = 3)
if n == 30
    strategy.close_all()
if n == 25
    strategy.entry("C", strategy.long, qty = 1)
if n == 24
    strategy.entry("D", strategy.long, qty = 3)
if n == 20
    strategy.close("C")
    strategy.close("D")
`;
  it("one exit order closing two trades splits its fee by quantity (cpo-split: 12.5, 17.5, 20, 20)", () => {
    const x = run(SRC, flat(60, P));
    expect(x.trades.map((t: any) => t.commission)).toEqual([12.5, 17.5, 20, 20]);
  });

  it("a reversal's one fee is split between the closed trade and the new entry (eb1bbf7a: 45)", () => {
    const x = run(`//@version=5
strategy("t", commission_type = strategy.commission.cash_per_order, commission_value = 30, default_qty_type = strategy.fixed, default_qty_value = 20, initial_capital = 100000)
if bar_index == 1
    strategy.entry("L", strategy.long)
if bar_index == 3
    strategy.entry("S", strategy.short)
if bar_index == 5
    strategy.entry("L", strategy.long)
if bar_index == 7
    strategy.close_all()
`, flat(12, P));
    // 30 + 15 (entry, then half of the reversal), 15 + 15, 15 + 30 (the closing order is a whole fee)
    expect(x.trades.map((t: any) => t.commission)).toEqual([45, 30, 45]);
  });
});

describe("strategy.opentrades.profit", () => {
  it("nets the entry commission and the exit commission at the close (openprofit-comm: -71.884)", () => {
    const candles = flat(10, 45741.63);
    candles[3] = { ...candles[3], open: 45741.63, close: 45761.21, high: 45761.21 };
    const x = run(`//@version=6
strategy("t", commission_type = strategy.commission.percent, commission_value = 0.1, initial_capital = 1000000)
if bar_index == 1
    strategy.entry("L", strategy.long, qty = 1)
plot(strategy.opentrades > 0 ? strategy.opentrades.profit(0) : na, "otp")
plot(strategy.openprofit, "op")
`, candles);
    const at = (t: string, i: number) => x.r.series.find((p: any) => p.title === t).data[i].value;
    // bar 2: close 45741.63, entered at that open: gross 0, entry fee 45.74163, exit fee 45.74163
    expect(at("op", 2)).toBeCloseTo(0, 9);
    expect(at("otp", 2)).toBeCloseTo(-2 * 45.74163, 9);
    // bar 3: close 45761.21: gross 19.58 (TradingView logged otp = 19.58 - 45.722 - 45.742 on its data)
    expect(at("op", 3)).toBeCloseTo(19.58, 6);
    expect(at("otp", 3)).toBeCloseTo(19.58 - 45.74163 - 45.76121, 6);
  });
});
