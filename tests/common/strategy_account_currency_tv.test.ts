/**
 * strategy.account_currency and currency.NONE (TradingView, BINANCE:BTCUSDT 1h, quote USDT, probes
 * _probes/r2d-2026-12 strat-cur2, strat-cur3, strat-cur4 on v5 and v6, 2026-12-25; labels drawn on
 * barstate.islastconfirmedhistory, since a calc_on_every_tick=false strategy never runs its islast branch at load):
 *  - no currency = : "USDT", the symbol's currency (the engine said "");
 *  - currency = currency.NONE : "USDT" too;
 *  - currency = currency.EUR : "EUR";
 *  - currency.NONE itself is the string "NONE" (v4 too: cur-v4).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const candles: Candle[] = Array.from({ length: 20 }, (_, i) => ({
  time: Date.UTC(2026, 11, 20) + i * 3600000, open: 46000, high: 46100, low: 45900, close: 46050, volume: 10,
}));

function label(version: number, decl: string, text: string): string {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", currency: "USDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${version}\n${decl}\nif barstate.islastconfirmedhistory\n    label.new(bar_index, high, ${text})\nplot(close)\n`);
  expect(c.errors).toEqual([]);
  const ls = s.runHistory(candles).drawings.filter((d: any) => d.kind === "label");
  expect(ls).toHaveLength(1);
  return ls[0].props.text;
}

describe.each([5, 6])("v%i strategy.account_currency", (version) => {
  it("without currency = is the symbol's currency; currency.NONE is \"NONE\"", () => {
    expect(label(version, 'strategy("c", overlay = true)',
      '"cur=[" + strategy.account_currency + "] sym=[" + syminfo.currency + "] none=[" + currency.NONE + "]"'))
      .toBe("cur=[USDT] sym=[USDT] none=[NONE]");
  });
  it("with currency = currency.NONE is the symbol's currency", () => {
    expect(label(version, 'strategy("c", overlay = true, currency = currency.NONE)', '"cur=[" + strategy.account_currency + "]"')).toBe("cur=[USDT]");
  });
  it("with currency = currency.EUR is EUR", () => {
    expect(label(version, 'strategy("c", overlay = true, currency = currency.EUR)', '"cur=[" + strategy.account_currency + "]"')).toBe("cur=[EUR]");
  });
});

describe("v4 currency.NONE", () => {
  it('is "NONE" (probe _probes/r2d-2026-12 cur-v4)', () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", currency: "USDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(`//@version=4\nstudy("c", overlay = true)\nif barstate.islast\n    label.new(bar_index, high, "none=[" + currency.NONE + "] usd=[" + currency.USD + "]")\nplot(close)\n`).errors).toEqual([]);
    expect(s.runHistory(candles).drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text)).toEqual(["none=[NONE] usd=[USD]"]);
  });
});
