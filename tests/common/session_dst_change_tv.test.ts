/**
 * `time(tf, session, "America/New_York")` on the days the clocks change.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/p12, v4, v5 and v6 identical;
 * 2025-11-02 the same as 2026-11-01). The bars in session (UTC hours):
 *
 *                       2026-11-01 (clocks back at 06:00Z)   2026-03-08 (clocks forward at 07:00Z)
 *   "1700-0200"         10-31 22:00 .. 11-01 06:00 (9 bars)  03-07 21:00 .. 03-08 05:00 (9 bars)
 *   "1700-0300"         10-31 21:00 .. 11-01 07:00 (11)      03-07 22:00 .. 03-08 06:00 (9)
 *   "0000-0200"         05:00 .. 06:00 (2)                   04:00 .. 05:00 (2)
 *   "0100-0300"         05:00 .. 07:00 (3)                   06:00 (1)
 *   "0200-0500"         07:00 .. 09:00 (3)                   06:00 .. 08:00 (3)
 *   "2000-0200"         01:00 .. 06:00 (6)                   00:00 .. 05:00 (6)
 *   Chicago "0200-0500" 08:00 .. 10:00 (3)                   07:00 .. 09:00 (3)
 *
 * and time("D", "0000-2359", "America/New_York") is 2026-11-01T04:00Z and 2026-03-08T05:00Z all that day.
 * The engine read each bar's wall clock, which put 10-31 21:00Z in "1700-0200" and 04:00Z in "0000-0200".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
function bars(from: number, to: number) {
  const out = [];
  for (let t = from; t <= to; t += H) out.push({ time: t, open: 100, high: 102, low: 99, close: 100, volume: 1 });
  return out;
}

const CASES: Array<[string, string, string]> = [
  ["t1", "1700-0200:1234567", "America/New_York"],
  ["t5", "1700-0300:1234567", "America/New_York"],
  ["t8", "0000-0200:1234567", "America/New_York"],
  ["t6", "0100-0300:1234567", "America/New_York"],
  ["t7", "0200-0500:1234567", "America/New_York"],
  ["t9", "2000-0200:1234567", "America/New_York"],
  ["t11", "0200-0500:1234567", "America/Chicago"],
];

function run(v: number, from: number, to: number) {
  const decl = v === 4 ? "study" : "indicator";
  const src = [`//@version=${v}`, `${decl}("r3a p12 v${v}")`,
    ...CASES.map(([n, sess, tz]) => `plot(time(timeframe.period, "${sess}", "${tz}"), title="${n}")`),
    `plot(time("D", "0000-2359", "America/New_York"), title="t13")`].join("\n") + "\n";
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  const data = bars(from, to);
  const r: any = s.runHistory(data);
  expect(r.errors).toEqual([]);
  const inSession = (title: string) => {
    const d = r.series.find((p: any) => p.title === title).data;
    return data.filter((_, i) => d[i] != null && d[i].value != null && !Number.isNaN(d[i].value))
      .map(b => new Date(b.time).toISOString().slice(5, 13));
  };
  const valueAt = (title: string, t: number) => r.series.find((p: any) => p.title === title).data[data.findIndex(b => b.time === t)].value;
  return { inSession, valueAt };
}

const span = (first: string, last: string, year: number) => {
  const out: string[] = [];
  for (let t = Date.parse(`${year}-${first}:00:00Z`); t <= Date.parse(`${year}-${last}:00:00Z`); t += H) out.push(new Date(t).toISOString().slice(5, 13));
  return out;
};

describe("sessions on the days the clocks change", () => {
  it.each([4, 5, 6])("v%i: 2026-11-01 (clocks back)", (v) => {
    const { inSession, valueAt } = run(v, Date.UTC(2026, 9, 31, 15), Date.UTC(2026, 10, 1, 12));
    expect(inSession("t1")).toEqual(span("10-31T22", "11-01T06", 2026));
    expect(inSession("t5")).toEqual(span("10-31T21", "11-01T07", 2026));
    expect(inSession("t8")).toEqual(span("11-01T05", "11-01T06", 2026));
    expect(inSession("t6")).toEqual(span("11-01T05", "11-01T07", 2026));
    expect(inSession("t7")).toEqual(span("11-01T07", "11-01T09", 2026));
    expect(inSession("t9")).toEqual(span("11-01T01", "11-01T06", 2026));
    expect(inSession("t11")).toEqual(span("11-01T08", "11-01T10", 2026));
    // v4: a range with no days is Monday to Friday, and 11-01 is a Sunday.
    if (v > 4) expect(valueAt("t13", Date.UTC(2026, 10, 1, 10))).toBe(Date.UTC(2026, 10, 1, 4));
  });

  it.each([4, 5, 6])("v%i: 2026-03-08 (clocks forward)", (v) => {
    const { inSession, valueAt } = run(v, Date.UTC(2026, 2, 7, 15), Date.UTC(2026, 2, 8, 12));
    expect(inSession("t1")).toEqual(span("03-07T21", "03-08T05", 2026));
    expect(inSession("t5")).toEqual(span("03-07T22", "03-08T06", 2026));
    expect(inSession("t8")).toEqual(span("03-08T04", "03-08T05", 2026));
    expect(inSession("t6")).toEqual(span("03-08T06", "03-08T06", 2026));
    expect(inSession("t7")).toEqual(span("03-08T06", "03-08T08", 2026));
    expect(inSession("t9")).toEqual(span("03-08T00", "03-08T05", 2026));
    expect(inSession("t11")).toEqual(span("03-08T07", "03-08T09", 2026));
    if (v > 4) expect(valueAt("t13", Date.UTC(2026, 2, 8, 10))).toBe(Date.UTC(2026, 2, 8, 5));
  });
});
