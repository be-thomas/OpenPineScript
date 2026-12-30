/**
 * A fractional length is cut to its integer part by ema, rma, rsi and atr (TradingView probe r3m-2026-12/E,
 * BINANCE:BTCUSDT 1h, 2,420 bars, v1-v6): with len = input(55) and h = len / 2, ema(close, h) equals
 * ema(close, 27) on every bar and never ema(close, 28); the same for rma, rsi and atr. The engine used 27.5 as is
 * (alpha 2 / 28.5, rma weight 1 / 27.5), and in v1-v4 took the fractional rsi length for the two-series overload.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 200 }, (_, i) => {
  const c = 100 + 10 * Math.sin(i / 7) + (i % 5) - 2;
  return { time: 1_700_000_000_000 + i * 3600_000, open: c - 1, high: c + 2 + (i % 3), low: c - 2 - (i % 4), close: c, volume: 1 };
});

function cols(v: number) {
  const head = v >= 5 ? `indicator("t")` : `study("t")`;
  const ta = v >= 5 ? "ta." : "";
  const lines = [v === 1 ? "" : `//@version=${v}`, head, "len = input(55)", "h = len / 2"];
  for (const f of ["ema", "rma", "rsi"]) for (const [n, l] of [["h", "h"], ["27", "27"]]) lines.push(`plot(${ta}${f}(close, ${l}), "${f}_${n}")`);
  for (const [n, l] of [["h", "h"], ["27", "27"]]) lines.push(`plot(${ta}atr(${l}), "atr_${n}")`);
  const s = new Session();
  const c = s.compile(lines.filter(Boolean).join("\n") + "\n");
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  const get = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? null);
  return get;
}

describe.each([1, 2, 3, 4, 5, 6])("fractional ma lengths, v%i", (v) => {
  it.each(["ema", "rma", "rsi", "atr"])("%s: a length of 27.5 is 27", (f) => {
    const get = cols(v);
    const half = get(`${f}_h`), whole = get(`${f}_27`);
    expect(whole.filter((x: any) => x !== null && !Number.isNaN(x)).length).toBeGreaterThan(150);
    expect(half).toEqual(whole);
  });
});

/**
 * Built on them, macd, dmi, tsi and kc take the cut length too (_probes/r3rev-2026-12/ind m_v1..m_v4, BINANCE:BTCUSDT
 * 1h, len = input(25), h = len / 2 = 12.5): macd(close, h, 26, 9) equals macd(close, 12, 26, 9) on every bar at v1 to
 * v4, and at v4 dmi(h, h), tsi(close, h, h) and kc(close, h, 1.5) equal their length-12 forms. At v5 and v6 a
 * fractional length is a compile error on TradingView for ta.macd, ta.dmi and ta.tsi (ind2 t_macd, t_dmi, t_tsi).
 */
describe.each([1, 2, 3, 4])("fractional lengths through macd, dmi, tsi, kc, v%i", (v) => {
  it("are their integer lengths", () => {
    const lines = [v === 1 ? "" : `//@version=${v}`, `study("t")`, "len = input(25)", "h = len / 2",
      "[m1, s1, x1] = macd(close, h, 26, 9)", "[m2, s2, x2] = macd(close, 12, 26, 9)",
      `plot(m1, "m_h")`, `plot(m2, "m_12")`, `plot(s1, "s_h")`, `plot(s2, "s_12")`];
    if (v === 4) lines.push(
      "[dp1, dm1, adx1] = dmi(h, h)", "[dp2, dm2, adx2] = dmi(12, 12)",
      `plot(dp1, "dp_h")`, `plot(dp2, "dp_12")`, `plot(adx1, "adx_h")`, `plot(adx2, "adx_12")`,
      `plot(tsi(close, h, h), "tsi_h")`, `plot(tsi(close, 12, 12), "tsi_12")`,
      "[k1, k2, k3] = kc(close, h, 1.5)", "[k4, k5, k6] = kc(close, 12, 1.5)", `plot(k1, "kc_h")`, `plot(k4, "kc_12")`);
    const s = new Session();
    const c = s.compile(lines.filter(Boolean).join("\n") + "\n");
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const get = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value ?? null);
    const names = v === 4 ? ["m", "s", "dp", "adx", "tsi", "kc"] : ["m", "s"];
    for (const n of names) {
      expect(get(`${n}_12`).filter((x: any) => x !== null && !Number.isNaN(x)).length).toBeGreaterThan(100);
      expect(get(`${n}_h`)).toEqual(get(`${n}_12`));
    }
  });
});
