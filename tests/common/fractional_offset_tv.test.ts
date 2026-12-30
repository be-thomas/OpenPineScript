/**
 * A fractional history offset reads the bar its integer part names, in every version: `sh = input(21) / 2 + 1`
 * is 11.5 and `close[sh]` is `close[11]`; `k = input(2.7)` and `close[k]` is `close[2]`. Read off the captures
 * dev-docs/tv-parity/_probes/vprobe-plots-2026-12/b1-out/{10_fraco-a-v1..15_fraco-a-v6, 16_fraco-b-v1..21_fraco-b-v6}
 * (d11 = 0 and d2 = 0 on every bar); the data here is synthetic.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 40 }, (_, i) => {
  const c = 100 + i * i % 13 + i;
  return { time: T0 + i * H, open: c, high: c + 1, low: c - 1, close: c, volume: 1 };
});

function run(src: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC" });
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const series = (r: any, title: string): number[] => r.series.find((x: any) => x.title === title).data
  .map((p: any) => p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN));

describe("a fractional history offset is truncated", () => {
  for (const version of [1, 2, 3, 4, 5, 6]) {
    const head = version >= 5 ? `//@version=${version}\nindicator("fraco")` : `//@version=${version}\nstudy("fraco")`;
    const inp = version >= 5 ? "input.int(21)" : "input(21)";
    const inpF = version >= 5 ? "input.float(2.7)" : "input(2.7)";
    const sma = version >= 5 ? "ta.sma" : "sma";

    it(`v${version}: close[sh] with sh = 11.5 is close[11]; k = 2.7 is close[2]`, () => {
      const r = run(`${head}
len = ${inp}
sh = len / 2 + 1
plot(close[sh] - close[11], title="d11")
plot(close[sh] - close[12], title="d12")
s = ${sma}(close, 5)
plot(s[sh] - s[11], title="sma_d11")
plot(${sma}(close, 5)[sh] - s[11], title="inline_d11")
k = ${inpF}
plot(close[k] - close[2], title="d2")
plot(close[k] - close[3], title="d3")
`);
      const zeros = (t: string, from: number) => series(r, t).slice(from).every((v) => v === 0);
      expect(zeros("d11", 11)).toBe(true);
      expect(zeros("sma_d11", 15)).toBe(true);
      expect(zeros("inline_d11", 15)).toBe(true);
      expect(zeros("d2", 2)).toBe(true);
      // The next bar back is a different bar (and the data differ there), so the test cannot pass on na or 0 alone.
      expect(series(r, "d12").slice(12).some((v) => v !== 0 && !Number.isNaN(v))).toBe(true);
      expect(series(r, "d3").slice(3).some((v) => v !== 0 && !Number.isNaN(v))).toBe(true);
    });
  }
});
