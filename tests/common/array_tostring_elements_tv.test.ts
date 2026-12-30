/**
 * `str.tostring(array)` prints each element as `str.tostring` prints that number alone.
 *
 * TradingView, BINANCE:BTCUSDT 1h, v5 and v6 identical (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch2 k-arrstr):
 *   array.from(1.0/3, 2.0/3*100000, 0.000000000012345, 123456789.123456789, -0.9486832980505138, 1e15/7, 5.0, na)
 *     -> "[0.3333333333, 66666.6666666667, 0, 123456789.12345679, -0.9486832981, 142857142857142.84, 5, NaN]"
 *   array.from(1, 22, 333) -> "[1, 22, 333]"
 * The engine printed every element at full precision ("[0.3333333333333333, 66666.66666666666, 1.2345e-11, ...").
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

describe("str.tostring of an array", () => {
  it.each([5, 6])("v%i: elements rendered like scalars", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=${v}
indicator("r3a arrstr v${v}", overlay=true)
if barstate.islast
    a = array.from(1.0 / 3, 2.0 / 3 * 100000, 0.000000000012345, 123456789.123456789, -0.9486832980505138, 1e15 / 7, 5.0, na)
    b = array.from(1, 22, 333)
    log.info(str.tostring(a))
    log.info(str.tostring(b))
plot(close)
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.logs.map((l: any) => l.message)).toEqual([
      "[0.3333333333, 66666.6666666667, 0, 123456789.12345679, -0.9486832981, 142857142857142.84, 5, NaN]",
      "[1, 22, 333]",
    ]);
  });
});
