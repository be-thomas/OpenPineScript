/**
 * str.format with an na argument: TradingView prints "NaN" for na (Java DecimalFormat), and the percent and currency
 * styles add no "%" or "$" to it, the same as plain `{0}`, `{0,number}`, `integer` and a mask.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function logs(version: number, body: string): string[] {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC" });
  const c = s.compile(`//@version=${version}\nindicator("t")\nfloat x = na\nif barstate.islast\n${body}\nplot(close)\n`);
  expect(c.errors).toEqual([]);
  return s.runHistory(bars).logs.map((l: any) => l.message);
}

describe("str.format of na", () => {
  for (const version of [5, 6]) {
    it(`v${version}: every number style prints NaN`, () => {
      const styles = ["{0}", "{0,number}", "{0,number,integer}", "{0,number,#.##}", "{0,number,percent}", "{0,number,currency}"];
      const out = logs(version, styles.map(f => `    log.info(str.format("${f}", x))`).join("\n"));
      expect(out).toEqual(styles.map(() => "NaN"));
    });
    it(`v${version}: percent and currency of a number are unchanged`, () => {
      const out = logs(version, '    log.info(str.format("{0,number,percent}|{0,number,currency}", 0.256))');
      expect(out).toEqual(["26%|$0.26"]);
    });
  }
});
