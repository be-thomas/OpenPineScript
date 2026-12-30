/**
 * A library exporting a type and a function of the same name: `alias.name(...)` calls the function,
 * `alias.name.new(...)` builds the type.
 *
 * Trading-IQ/ICTlibrary/2 exports `type necessaryData` and `necessaryData(float atrTF)`, which returns
 * `[historicalData, logZ]`. TradingView ran four published scripts on it (93b30f95, b169ab39, bbf5fd56,
 * e5f16182); the engine called the type's factory instead, so every field of `historicalData` was na and the
 * library's `for [i, data] in lowArr` stopped the script on bar 20. A library cannot be published for a probe,
 * so this rests on those TradingView runs.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const LIB = `//@version=6
// @description t
library("L")
export type necessaryData
    array<float> highArr
    array<float> lowArr
export necessaryData(float atrTF) =>
    var historicalData = necessaryData.new(array.new<float>(), array.new<float>())
    historicalData.highArr.unshift(high)
    [historicalData, atrTF]
`;

const bars = Array.from({ length: 4 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102 + i, low: 99, close: 100 + i, volume: 1,
}));

describe("library type and function of one name", () => {
  it("alias.name(...) is the function, alias.name.new(...) the type", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=6
indicator("t")
import me/L/1 as IQ
[historicalData, z] = IQ.necessaryData(5.0)
IQ.necessaryData own = IQ.necessaryData.new(array.from(1.0, 2.0), array.new<float>())
log.info("{0} {1} {2} {3}", historicalData.highArr.size(), historicalData.highArr.first(), z, own.highArr.size())
plot(close)
`, { libraries: { "me/L/1": LIB } } as any);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.logs.map((l: any) => l.message)).toEqual(["1 102 5 2", "2 103 5 2", "3 104 5 2", "4 105 5 2"]);
  });
});
