/**
 * math.round(x, digits) as TradingView computes it, from TradingView Pine Logs (BINANCE:BTCUSDT, probes
 * r7_round_cutoff and r7_round_cutoff2, 2026-11-23). With digits, x*10^digits is taken to 10 decimals
 * before rounding half away from zero, so a value 1e-11 below a half rounds up and 1e-10 below rounds down.
 * Without digits there is no snap.
 */
import { describe, it, expect } from "vitest";
import { round } from "../../runtime/v1/stdlib/core";

describe("math.round(x, digits): values just below a half (TradingView logs)", () => {
  const cases: [number, number, number][] = [
    [272.3649999999999, 2, 272.37], [272.365, 2, 272.37], [0.28499999999999998, 2, 0.29],
    [1.2344999999999999, 3, 1.235], [2.67499999999999, 2, 2.68], [2.674999999999999, 2, 2.68],
    [0.1 + 0.2 + 0.0049999999999999, 2, 0.31], [1.005, 2, 1.01],
  ];
  for (const [x, p, want] of cases) it(`round(${x}, ${p}) = ${want}`, () => expect(round(x, p)).toBe(want));

  // halfway minus 10^-k: [halfway, digits, first k that TradingView rounded up]
  const sweeps: [number, number, number][] = [[2.65, 1, 12], [2.675, 2, 13], [272.365, 2, 13], [-2.675, 2, 13], [2.67445, 4, 15]];
  for (const [h, p, firstUp] of sweeps) {
    it(`${h} - 10^-k with ${p} digits rounds up from k = ${firstUp}`, () => {
      const step = 10 ** -p, up = Math.sign(h) * (Math.abs(h) + step / 2), down = Math.sign(h) * (Math.abs(h) - step / 2);
      for (let k = 9; k <= 15; k++) {
        const x = h > 0 ? 0 + h - 10 ** -k : 0 + h + 10 ** -k;
        expect(round(x, p)).toBeCloseTo(k >= firstUp ? up : down, p + 2);
      }
    });
  }

  it("no snap without digits", () => {
    expect(round(0.5 - 1e-16)).toBe(0);
    expect(round(2.5 - 1e-15)).toBe(2);
    expect(round(-2.5)).toBe(-3);
    expect(round(1234567.125 - 1e-9, 2)).toBe(1234567.12);
  });
});

/**
 * Values whose double lies a hair below a half that the shortest decimal form hides (76521.025 is
 * 76521.02499999999418...): TradingView Pine Logs on v5 and v6 (_probes/r2d-2026-12 round-v5, round2-v6,
 * BINANCE:BTCUSDT 1D/1h, 2026-12-25). Only the fraction of |x| is shifted, so the deficit survives: up when
 * it is within 1e-10 below a half (45317.835, 8.7e-11 below in x*100), down from about 1e-10 (43661.8975,
 * 8.7e-10 below in x*1000, although 43661.8975 * 1000 is exactly 43661897.5 in binary).
 */
describe("math.round(x, digits): binary deficits the decimal form hides (r2d probes, v5 and v6)", () => {
  const vals = [76521.025, 43661.8975, 80091.775, 46797.605, 1.005, 272.3649999999999, 2.675, 0.285, 1234.5675, 8.345, 100.125, 45317.835, 0.145, 1.0049999999999];
  const ps = [2, 3, 2, 2, 2, 2, 2, 2, 3, 2, 2, 2, 2, 2];
  const tv = "76521.02 43661.897 80091.77 46797.61 1.01 272.37 2.68 0.29 1234.568 8.35 100.13 45317.84 0.15 1.01";
  it("core round", () => {
    expect(vals.map((x, i) => String(round(x, ps[i]))).join(" ")).toBe(tv);
  });
  for (const version of [5, 6]) {
    it(`v${version} script, as logged`, async () => {
      const { Session } = await import("../../runtime/v1/session");
      const s = new Session();
      s.setChart({ timeframe: "D", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
      const c = s.compile(`//@version=${version}
indicator("r", overlay = true)
one = close / close
vals = array.from(${vals.join(", ")})
ps = array.from(${ps.join(", ")})
if barstate.islast
    s = ""
    for i = 0 to array.size(vals) - 1
        s += str.tostring(math.round(array.get(vals, i) * one, array.get(ps, i)), "#.##########") + " "
    log.info(s)
plot(close)
`);
      expect(c.errors).toEqual([]);
      const r = s.runHistory([0, 1, 2].map(i => ({ time: Date.UTC(2026, 0, 1 + i), open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 })));
      expect(r.logs.map((l: any) => l.message.trim())).toEqual([tv]);
    });
  }
});
