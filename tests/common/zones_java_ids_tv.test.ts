/**
 * Zone IDs without a slash (Java's ZoneId names: CET, GB, Japan, ...) and the
 * `time(timeframe, session, bars_back)` overload. Expected values from TradingView
 * probes _probes/fx1-2026-12/e3-tz-* (v6; v4 and v5 for CET and GB) and e3-tbb (v4-v6),
 * BINANCE:BTCUSDT 1h. Synthetic scripts only.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);   // Thursday, a UTC midnight
const bars = Array.from({ length: 96 }, (_, i) => ({
  time: T0 + i * H, open: 100 + i, high: 110 + i, low: 90 + i, close: 100 + (i % 9), volume: 1000,
}));

function session(): Session {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  return s;
}
function run(src: string): any {
  const s = session();
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}
function runError(src: string): string {
  const s = session();
  const c: any = s.compile(src);
  if (c.errors?.length) return JSON.stringify(c.errors);
  const r: any = s.runHistory(bars);
  return JSON.stringify(r.errors ?? []);
}
const col = (r: any, title: string): number[] => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);

// [zone, hour at 2026-07-01 12:00Z, hour at 2026-01-01 12:00Z, minute at 2026-01-01 12:00Z] (TradingView, e3-tz-*).
const ACCEPTED: [string, number, number, number][] = [
  ["CET", 14, 13, 0], ["EET", 15, 14, 0], ["EST5EDT", 8, 7, 0], ["UCT", 12, 12, 0], ["Universal", 12, 12, 0],
  ["GMT0", 12, 12, 0], ["Singapore", 20, 20, 0], ["WET", 13, 12, 0], ["GB", 13, 12, 0], ["Japan", 21, 21, 0],
  ["ROK", 21, 21, 0], ["Zulu", 12, 12, 0], ["Greenwich", 12, 12, 0], ["MET", 14, 13, 0], ["NZ-CHAT", 0, 1, 45],
  ["Etc/GMT+5", 7, 7, 0],
];

describe("zone IDs without a slash", () => {
  it.each(ACCEPTED)("v6: %s is accepted with its tz database offset", (z, hjul, hjan, mjan) => {
    const r = run(`//@version=6\nindicator("t")\nt1 = time("60", "0800-1000", "${z}")\nplot(na(t1) ? 0 : 1, "insess")\n`
      + `plot(hour(timestamp("UTC", 2026, 7, 1, 12, 0), "${z}"), "hjul")\nplot(hour(timestamp("UTC", 2026, 1, 1, 12, 0), "${z}"), "hjan")\n`
      + `plot(minute(timestamp("UTC", 2026, 1, 1, 12, 0), "${z}"), "mjan")\n`);
    expect(col(r, "hjul")[0]).toBe(hjul);
    expect(col(r, "hjan")[0]).toBe(hjan);
    expect(col(r, "mjan")[0]).toBe(mjan);
    expect(col(r, "insess").some((x) => x === 1)).toBe(true);
  });

  it.each(["cet", "EST", "MST", "HST"])("v6: %s raises RE10133", (z) => {
    expect(runError(`//@version=6\nindicator("t")\nplot(na(time("60", "0800-1000", "${z}")) ? 0 : 1)\n`)).toContain("Incorrect `timezone` value");
  });

  // In January CET is UTC+1, GB is UTC: 08:00-10:00 there is 07:00-09:00Z / 08:00-10:00Z.
  // v4 reads a session without days as Monday-Friday (TradingView: 82 of 114 bars in session); v5 every day.
  it.each([[4, "CET", 7], [4, "GB", 8], [5, "CET", 7], [5, "GB", 8], [6, "CET", 7]] as const)("v%i: time(\"60\", \"0800-1000\", \"%s\")", (v, z, start) => {
    const head = v === 4 ? `//@version=4\nstudy("t")` : `//@version=${v}\nindicator("t")`;
    const r = run(`${head}\nt1 = time("60", "0800-1000", "${z}")\nplot(na(t1) ? 0 : 1, "insess")\n`);
    col(r, "insess").forEach((x, i) => {
      const d = new Date(T0 + i * H);
      const weekday = d.getUTCDay() >= 1 && d.getUTCDay() <= 5;
      const inHours = d.getUTCHours() >= start && d.getUTCHours() < start + 2;
      expect(x, `bar ${i}`).toBe(inHours && (v > 4 || weekday) ? 1 : 0);
    });
  });
});

describe("time(timeframe, session, bars_back)", () => {
  it.each([5, 6])("v%i: a number in the timezone slot is bars_back", (v) => {
    const r = run(`//@version=${v}\nindicator("t")\nplot((time("", "", -1) - time) / 60000, "d1")\n`
      + `plot((time("", "0000-2400", -1) - time) / 60000, "d3")\nplot((time("", "", 1) - time) / 60000, "d4")\n`
      + `plot((time("240", "", -1) - time) / 60000, "d5")\nplot((time("", "", 0) - time) / 60000, "d6")\n`);
    const n = bars.length;
    for (let i = 1; i < n; i++) {
      expect(col(r, "d1")[i], `bar ${i}`).toBe(60);
      expect(col(r, "d3")[i], `bar ${i}`).toBe(60);
      expect(col(r, "d4")[i], `bar ${i}`).toBe(-60);
      expect(col(r, "d6")[i], `bar ${i}`).toBe(0);
      // The 4h period that holds the next bar: 0, -60, -120, +60 minutes from 00:00, 01:00, 02:00, 03:00.
      expect(col(r, "d5")[i], `bar ${i}`).toBe([0, -60, -120, 60][i % 4]);
    }
  });
});
