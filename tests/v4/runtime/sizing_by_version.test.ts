/**
 * Order sizing differs by version only where TradingView was probed (CLAUDE.md, version scope):
 *   percent_of_equity leaves room for commission:
 *     v4 (dev-docs/tv-parity/_probes/version-scope/v4-sizing, ENGINE-BUGS bug 8), v5 (_probes/v5-sizing),
 *     v6 (_probes/sizing)
 *   quantities floor to mincontract: the same, and v2/v3 (_probes/reversal-sizing runs v2, v3)
 *     and v1-v3 too: v3 (_probes/trades-2026-12/b-sizing-v3-out: 1000 / (45741.63 * 1.0015) = 0.02182, a reversal
 *     0.02179, 0.02145, all three to the contract) and v1 (af7de0bd: 18 of 18 trades)
 *   commission rounded to 10 significant digits: every version (_probes/r4e7-2026-12 c2; 8 decimals at v6 before)
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../../runtime/v1/session";

const bars = (close: number): Candle[] =>
  Array.from({ length: 5 }, (_, i) => ({ time: Date.UTC(2025, 0, 1, i), open: close, high: close, low: close, close, volume: 1 }));

function run(version: number, strategyArgs: string, entryArgs: string, chart: { symbol: string; mincontract?: number }) {
  const s = new Session();
  s.setChart({ timeframe: "60", ...chart });
  const counter = version >= 4 ? "bar_index" : "n";
  // strategy(margin_long/margin_short) arrived with v4: TradingView's v1-v3 compiler refuses them ("Unknown argument").
  const args = version >= 4 ? strategyArgs : strategyArgs.replace(/,\s*margin_(long|short)\s*=\s*0/g, "");
  const c = s.compile(`//@version=${version}\nstrategy("t", ${args})\n` +
    `if ${counter} == 0\n    strategy.entry("L", strategy.long${entryArgs})\n` +
    `if ${counter} == 2\n    strategy.close("L")\nplot(strategy.position_size, "ps")\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(bars(100));
  const ps = r.series.find(x => x.title === "ps")!;
  return { qty: (ps.data[1] as { value: number }).value, ctx: (s as any).ctx };
}

const PCT = 'initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 100, ' +
  'commission_type = strategy.commission.percent, commission_value = 1, margin_long = 0, margin_short = 0';
const CHART = { symbol: "BINANCE:BTCUSDT", mincontract: 0.01 };

describe.each([[2, true], [3, true], [4, true], [5, true], [6, true]])("v%i sizing (probed: %s)", (version, probed) => {
  it("percent_of_equity: room for the 1% commission", () => {
    const { qty } = run(version, PCT, "", { symbol: "BINANCE:BTCUSDT" });
    expect(qty).toBeCloseTo(probed ? 10000 / (100 * 1.01) : 100, 9);
  });

  it("mincontract floor (every version from v2)", () => {
    const { qty } = run(version, "initial_capital = 10000, margin_long = 0", ", qty = 1.2345", CHART);
    expect(qty).toBe(1.23);
  });
});

describe.each([2, 3, 4, 5, 6])("v%i commission rounding", (version) => {
  // Each fill's fee is rounded to 10 significant digits in every version (_probes/r4e7-2026-12 c2: netprofit and equity
  // bit for bit the same in v1 to v6; tests/common/commission_ten_digits_tv.test.ts).
  it("10 significant digits", () => {
    const { ctx } = run(version,
      "initial_capital = 10000, commission_type = strategy.commission.cash_per_contract, commission_value = 0.1234567891234, margin_long = 0",
      ", qty = 3", { symbol: "BINANCE:BTCUSDT" });
    // two fills of 3 contracts: 0.3703703673702 each, 0.3703703674 rounded
    expect(ctx.commissionPaid).toBe(2 * 0.3703703674);
  });
});
