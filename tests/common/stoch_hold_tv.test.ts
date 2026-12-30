/**
 * stoch: an na source holds the previous value; a flat window (highest == lowest) holds it when the source is on
 * it (0/0), and is na when it is not (x/0). TradingView gives the same values in v1 to v6. Rule read off the
 * captures dev-docs/tv-parity/_probes/vprobe-plots-2026-12/b2-out/{13_stflat-v1..18_stflat-v6, 19_nalead-v1..24_nalead-v6}
 * and b1-out/47_nawin-v1 / 50_nawin-v4 (stoch3, xstochhl5); the data here is synthetic and the expected values
 * follow the rule (FINDINGS section 2).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);
const candles = Array.from({ length: 30 }, (_, i) => {
  const c = 100 + (i % 7);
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

// [header, bar index name, stoch name, plot form]
const forms = (version: number) => {
  const bi = version < 4 ? "n" : "bar_index";
  const fn = version < 5 ? "stoch" : "ta.stoch";
  const head = version >= 5 ? `//@version=${version}\nindicator("stoch")` : `//@version=${version}\nstudy("stoch")`;
  return { bi, fn, head };
};

describe("ta.stoch holds on an na source and on a flat window", () => {
  for (const version of [1, 2, 3, 4, 5, 6]) {
    const { bi, fn, head } = forms(version);
    const prog = (body: string) => `${head}\n${body}\n`;

    it(`v${version}: 0/0 holds the previous value, na if none`, () => {
      // x = 5 5 5 7 7 7: the first window is flat on its source (na, nothing before), the last one holds the 100.
      const r = run(prog(`x = ${bi} < 3 ? 5 : ${bi} < 6 ? 7 : 4
plot(${fn}(x, x, x, 3), title="s")`));
      const s = series(r, "s");
      expect(s.slice(0, 6)).toEqual([NaN, NaN, NaN, 100, 100, 100]);
      expect(s[6]).toBe(0);           // window 7,7,4
    });

    it(`v${version}: x/0 (flat window, source off it) is na`, () => {
      const r = run(prog(`d = 1000000
plot(${fn}(close, d, d, 3), title="s")`));
      expect(series(r, "s").every(Number.isNaN)).toBe(true);
    });

    it(`v${version}: an na source holds the previous value`, () => {
      const r = run(prog(`src = ${bi} >= 10 and ${bi} < 13 ? na : close
plot(${fn}(src, high, low, 3), title="s")
plot(${fn}(close, high, low, 3), title="c")`));
      const s = series(r, "s");
      expect(Number.isNaN(s[9])).toBe(false);
      expect(s.slice(10, 13)).toEqual([s[9], s[9], s[9]]);
      expect(s[13]).toBe(series(r, "c")[13]);
    });
  }
});
