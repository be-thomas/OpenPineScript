/**
 * time(tf) with no session argument on a symbol that has a session: the periods of a trading day start at
 * the session's open, not on the UTC clock grid.
 *
 * TradingView probe r4e8-2026-12/b2 (CME_MINI:ES1! 1h, session "1700-1600" America/Chicago; v1 to v6 give
 * the same values): time("240") is 22:00, 02:00, 06:00 ... UTC under daylight saving and 23:00, 03:00 ... in
 * winter, the last period of the day short (to the 16:00 Chicago close). "120" and "180" step from the open
 * too. time("D") is the trading day's open, 17:00 Chicago the evening before. time_close("240") is the end of
 * that period, cut at the session close. The engine gave the bar's own time for all of them.
 *
 * Not modelled: exchange holidays and early closes (Thanksgiving, December 24), which the bars do not tell.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(5, 16);

// One trading day of 1h bars from the session open: 23 bars (17:00 to 15:00 Chicago), opening at `openZ`.
function day(openZ: string) {
  const t0 = Date.parse(openZ);
  return Array.from({ length: 23 }, (_, i) => ({ time: t0 + i * H, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
}

function run(v: number, bars: Array<{ time: number }>) {
  const s = new Session();
  s.setChart({ symbol: "CME_MINI:ES1!", timeframe: "60", mintick: 0.25, type: "futures", timezone: "America/Chicago", session: "1700-1600" } as any);
  const fn = v >= 4 ? `\nplot(time_close("240"), "tc240")` : "";
  const head = v >= 5 ? `indicator("t")` : `study("t")`;
  const c = s.compile(`//@version=${v}\n${head}\nplot(time("240"), "t240")\nplot(time("120"), "t120")\nplot(time("180"), "t180")\nplot(time("D"), "tD")${fn}\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars as any);
  expect(r.errors ?? []).toEqual([]);
  return (title: string, at: string) => {
    const i = bars.findIndex(b => iso(b.time) === at);
    const p = r.series.find((x: any) => x.title === title);
    return iso(p.data[i].value);
  };
}

// Rows of the probe: bar time (UTC) -> t240, t120, t180, tD, tc240.
const OCT: Array<[string, string, string, string, string, string]> = [
  ["10-04T22:00", "10-04T22:00", "10-04T22:00", "10-04T22:00", "10-04T22:00", "10-05T02:00"],
  ["10-05T00:00", "10-04T22:00", "10-05T00:00", "10-04T22:00", "10-04T22:00", "10-05T02:00"],
  ["10-05T01:00", "10-04T22:00", "10-05T00:00", "10-05T01:00", "10-04T22:00", "10-05T02:00"],
  ["10-05T02:00", "10-05T02:00", "10-05T02:00", "10-05T01:00", "10-04T22:00", "10-05T06:00"],
  ["10-05T13:00", "10-05T10:00", "10-05T12:00", "10-05T13:00", "10-04T22:00", "10-05T14:00"],
  ["10-05T18:00", "10-05T18:00", "10-05T18:00", "10-05T16:00", "10-04T22:00", "10-05T21:00"],
  ["10-05T20:00", "10-05T18:00", "10-05T20:00", "10-05T19:00", "10-04T22:00", "10-05T21:00"],
];
const DEC: Array<[string, string, string, string, string, string]> = [
  ["12-22T15:00", "12-22T15:00", "12-22T15:00", "12-22T14:00", "12-21T23:00", "12-22T19:00"],
  ["12-22T17:00", "12-22T15:00", "12-22T17:00", "12-22T17:00", "12-21T23:00", "12-22T19:00"],
  ["12-22T19:00", "12-22T19:00", "12-22T19:00", "12-22T17:00", "12-21T23:00", "12-22T22:00"],
  ["12-22T21:00", "12-22T19:00", "12-22T21:00", "12-22T20:00", "12-21T23:00", "12-22T22:00"],
  ["12-22T23:00", "12-22T23:00", "12-22T23:00", "12-22T23:00", "12-22T23:00", "12-23T03:00"],
  ["12-23T02:00", "12-22T23:00", "12-23T01:00", "12-23T02:00", "12-22T23:00", "12-23T03:00"],
];

describe.each([1, 2, 3, 4, 5, 6])("time(tf) on CME_MINI:ES1! 1h, v%i", (v) => {
  it("October (CDT): periods from the 22:00Z open", () => {
    const get = run(v, [...day("2026-10-04T22:00:00Z"), ...day("2026-10-05T22:00:00Z")]);
    for (const [at, t240, t120, t180, tD, tc240] of OCT) {
      expect([at, get("t240", at), get("t120", at), get("t180", at), get("tD", at)]).toEqual([at, t240, t120, t180, tD]);
      if (v >= 4) expect([at, get("tc240", at)]).toEqual([at, tc240]);
    }
  });
  it("December (CST): periods from the 23:00Z open", () => {
    const get = run(v, [...day("2026-12-21T23:00:00Z"), ...day("2026-12-22T23:00:00Z")]);
    for (const [at, t240, t120, t180, tD, tc240] of DEC) {
      expect([at, get("t240", at), get("t120", at), get("t180", at), get("tD", at)]).toEqual([at, t240, t120, t180, tD]);
      if (v >= 4) expect([at, get("tc240", at)]).toEqual([at, tc240]);
    }
  });
});

describe("time(tf) on a 24x7 symbol keeps the UTC grid", () => {
  it("BINANCE:BTCUSDT 1h, v6: time(\"240\") at 05:00Z is 04:00Z", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", session: "24x7", timezone: "Etc/UTC" } as any);
    const c = s.compile(`//@version=6\nindicator("t")\nplot(time("240"), "t240")\n`);
    expect(c.errors).toEqual([]);
    const t0 = Date.parse("2026-12-22T00:00:00Z");
    const r: any = s.runHistory(Array.from({ length: 8 }, (_, i) => ({ time: t0 + i * H, open: 1, high: 1, low: 1, close: 1, volume: 1 })));
    expect(iso(r.series[0].data[5].value)).toBe("12-22T04:00");
  });
});
