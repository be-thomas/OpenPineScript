/**
 * v1-v4 `rsi(x, y)` with a y that is a float by its type is the overload of the two averages,
 * 100 - 100 / (1 + x / y), from the first bar on.
 *
 * TradingView, BINANCE:BTCUSDT 1h (_probes/r3rev-2026-12/ind2 r0_v1..r0_v4, ind r_v4; every version the same), on its
 * bar 0 (2025-01-01 00:00: open 93576, close 94401.14, volume 755.9901):
 *   rsi(close, open) 50.21947881534957, rsi(close, volume) 99.20553499332574, rsi(close, close * 0.5) 66.666...,
 *   rsi(close, 14.5) 99.98464237492855 (and the same formula on every later bar);
 *   rsi(close, len / 2) with len = input(25) is na there and the length 12 later (an int by type, see ta.rsi).
 * The engine told the overloads apart by value only: a fractional y there from bar 0 was a length, so rsi(close, 14.5)
 * was rsi(close, 14) on every bar and the others na on bar 0. At v4 rsi(close, open) was refused at compile time.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 40 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1) + i * 3600e3,
  open: i === 0 ? 93576 : 94000 + 50 * Math.sin(i), high: 95000, low: 93000,
  close: i === 0 ? 94401.14 : 94000 + 60 * Math.cos(i * 0.7), volume: i === 0 ? 755.9901 : 500 + i,
}));

function run(v: number) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(`${v > 1 ? `//@version=${v}\n` : ""}study("t")
len = input(25)
h = len / 2
plot(rsi(close, open), title="o")
plot(rsi(close, volume), title="v")
plot(rsi(close, close * 0.5), title="c")
plot(rsi(close, 14.5), title="lit")
plot(rsi(close, h), title="h")
plot(rsi(close, 12), title="r12")
`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return (t: string) => r.series.find((x: any) => x.title === t).data.map((d: any) => d?.value);
}

describe.each([1, 2, 3, 4])("v%i: rsi(x, y) with a float y", (v) => {
  it("is the two averages' rsi from bar 0", () => {
    const get = run(v);
    expect(get("o")[0]).toBeCloseTo(50.21947881534957, 10);
    expect(get("v")[0]).toBeCloseTo(99.20553499332574, 10);
    expect(get("c")[0]).toBeCloseTo(66.66666666666666, 10);
    expect(get("lit")[0]).toBeCloseTo(99.98464237492855, 10);
    for (let i = 0; i < bars.length; i++) {
      expect(get("lit")[i]).toBeCloseTo(100 - 100 / (1 + bars[i].close / 14.5), 9);
      expect(get("o")[i]).toBeCloseTo(100 - 100 / (1 + bars[i].close / bars[i].open), 9);
    }
  });
  it("an input divided by an int stays a length", () => {
    const get = run(v);
    expect(get("h")[0] == null || Number.isNaN(get("h")[0])).toBe(true);
    expect(get("h")).toEqual(get("r12"));
  });
});
