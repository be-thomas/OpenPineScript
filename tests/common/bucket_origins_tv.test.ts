/**
 * One bucket rule for `time(tf)`, `time_close(tf)`, `timeframe.change(tf)`, `request.security` and
 * `timeframe_bars_back`. TradingView (probes dev-docs/tv-parity/_probes/vprobe-pr41-buckets, BINANCE:BTCUSDT,
 * v2 to v6): on a 1D chart time("3D"), time_close("3D"), timeframe.change("3D") and
 * request.security(.., "3D", time, lookahead_on) all count 3D from Jan 1 and 2W from the year's first Monday,
 * the year's last bucket short; on a 1h chart "150" restarts at 00:00 UTC. The values below are TradingView's.
 * FX:EURUSD and CME_MINI:ES1! 1h "150" buckets run through 00:00 UTC (they restart at the session open,
 * 21:00 and 22:00 UTC), so the cut at midnight is only for a symbol that runs around the clock.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { periodEnd, periodStart, periodStep } from "../../runtime/v1/timeframes";

const H = 3_600_000, DAY = 86_400_000;
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);
const hour = (s: string) => Date.parse(`2026-${s}:00Z`);

/** [bar, time, time_close, timeframe.change] of the 3D and 2W probes on the 1D chart. */
const D3: [string, string, string, number][] = [
  ["2023-12-28", "2023-12-27", "2023-12-30", 0],
  ["2023-12-29", "2023-12-27", "2023-12-30", 0],
  ["2023-12-30", "2023-12-30", "2024-01-01", 1],
  ["2023-12-31", "2023-12-30", "2024-01-01", 0],
  ["2024-01-01", "2024-01-01", "2024-01-04", 1],
  ["2024-01-02", "2024-01-01", "2024-01-04", 0],
  ["2024-01-03", "2024-01-01", "2024-01-04", 0],
  ["2024-01-04", "2024-01-04", "2024-01-07", 1],
  ["2024-01-05", "2024-01-04", "2024-01-07", 0],
  ["2024-01-07", "2024-01-07", "2024-01-10", 1],
  ["2025-12-29", "2025-12-27", "2025-12-30", 0],
  ["2025-12-30", "2025-12-30", "2026-01-01", 1],
  ["2025-12-31", "2025-12-30", "2026-01-01", 0],
  ["2026-01-01", "2026-01-01", "2026-01-04", 1],
  ["2026-01-03", "2026-01-01", "2026-01-04", 0],
  ["2026-01-04", "2026-01-04", "2026-01-07", 1],
  ["2026-01-06", "2026-01-04", "2026-01-07", 0],
];
const W2: [string, string, string, number][] = [
  ["2023-12-28", "2023-12-18", "2024-01-01", 0],
  ["2023-12-31", "2023-12-18", "2024-01-01", 0],
  ["2024-01-01", "2024-01-01", "2024-01-15", 1],
  ["2024-01-08", "2024-01-01", "2024-01-15", 0],
  ["2025-12-28", "2025-12-22", "2026-01-05", 0],
  ["2026-01-01", "2025-12-22", "2026-01-05", 0],
  ["2026-01-04", "2025-12-22", "2026-01-05", 0],
  ["2026-01-05", "2026-01-05", "2026-01-19", 1],
  ["2026-01-07", "2026-01-05", "2026-01-19", 0],
];

const dailyBars = (from: string, to: string) => {
  const out: any[] = [];
  for (let t = day(from); t <= day(to); t += DAY) out.push({ time: t, open: 1, high: 2, low: 0, close: 1, volume: 1 });
  return out;
};
const BARS_D = [...dailyBars("2023-12-18", "2024-01-12"), ...dailyBars("2025-12-22", "2026-01-10")];

function run(src: string, bars: any[], timeframe: string, type = "crypto"): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe, mintick: 0.01, type, timezone: "Etc/UTC" } as any);
  const c = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const at = (r: any, title: string, bars: any[], time: number): number => {
  const p = r.series.find((x: any) => x.title === title).data[bars.findIndex(b => b.time === time)];
  return p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN);
};

/** The probe script of one version: the same plots TradingView was asked for. */
function probe(v: number, tf: string): string {
  const decl = v >= 5 ? `indicator("p")` : `study("p")`;
  const sec = v >= 5 ? "request.security" : "security";
  const id = v >= 4 ? "syminfo.tickerid" : "tickerid";
  const la = v >= 3 ? ", lookahead = barmerge.lookahead_on" : "";
  const lines = [`plot(time("${tf}"), "time")`];
  if (v >= 5) lines.push(`plot(time_close("${tf}"), "tclose")`, `plot(timeframe.change("${tf}") ? 1 : 0, "chg")`);
  else lines.push(`plot(change(time("${tf}")), "dtime")`);
  lines.push(`plot(${sec}(${id}, "${tf}", time${la}), "sec")`);
  if (v >= 4) lines.push(`plot(${sec}(${id}, "${tf}", time_close${la}), "sectc")`);
  return `//@version=${v}\n${decl}\n${lines.join("\n")}\n`;
}

describe("nD and nW on a 1D chart: time, time_close, timeframe.change and request.security agree (TradingView)", () => {
  for (const [tf, rows] of [["3D", D3], ["2W", W2]] as const) {
    for (const v of [2, 3, 4, 5, 6]) {
      it(`v${v} ${tf}`, () => {
        const r = run(probe(v, tf), BARS_D, "D");
        for (const [bar, open, close, chg] of rows) {
          const t = day(bar);
          expect(at(r, "time", BARS_D, t), `${bar} time`).toBe(day(open));
          expect(at(r, "sec", BARS_D, t), `${bar} security time`).toBe(day(open));
          if (v >= 4) expect(at(r, "sectc", BARS_D, t), `${bar} security time_close`).toBe(day(close));
          if (v >= 5) {
            expect(at(r, "tclose", BARS_D, t), `${bar} time_close`).toBe(day(close));
            expect(at(r, "chg", BARS_D, t), `${bar} timeframe.change`).toBe(chg);
          } else {
            // change(time(tf)) is the idiom for it before timeframe.change
            expect(at(r, "dtime", BARS_D, t) !== 0, `${bar} change(time)`).toBe(chg === 1);
          }
        }
      });
    }
  }
});

describe("timeframe_bars_back (v6, TradingView 1D chart)", () => {
  // [bar, back 1, forward 1, back 2] for time("3D", timeframe_bars_back = n)
  const rows: [string, string, string, string][] = [
    ["2023-12-28", "2023-12-24", "2023-12-30", "2023-12-21"],
    ["2023-12-29", "2023-12-24", "2024-01-01", "2023-12-21"],
    ["2023-12-30", "2023-12-27", "2024-01-01", "2023-12-24"],
    ["2024-01-01", "2023-12-27", "2024-01-04", "2023-12-24"],
    ["2024-01-02", "2023-12-30", "2024-01-04", "2023-12-27"],
    ["2025-12-29", "2025-12-24", "2026-01-01", "2025-12-21"],
    ["2026-01-01", "2025-12-27", "2026-01-04", "2025-12-24"],
    ["2026-01-02", "2025-12-30", "2026-01-04", "2025-12-27"],
    ["2026-01-05", "2026-01-01", "2026-01-07", "2025-12-30"],
  ];
  it("3D steps by the bar's own time across the year's short last bucket", () => {
    const r = run(`//@version=6\nindicator("t")\nplot(time("3D", timeframe_bars_back = 1), "b1")\nplot(time("3D", timeframe_bars_back = -1), "f1")\nplot(time("3D", timeframe_bars_back = 2), "b2")\n`, BARS_D, "D");
    for (const [bar, b1, f1, b2] of rows) {
      expect(at(r, "b1", BARS_D, day(bar)), `${bar} back 1`).toBe(day(b1));
      expect(at(r, "f1", BARS_D, day(bar)), `${bar} forward 1`).toBe(day(f1));
      expect(at(r, "b2", BARS_D, day(bar)), `${bar} back 2`).toBe(day(b2));
    }
  });
  it("2W steps whole fortnights from the year's first Monday", () => {
    const r = run(`//@version=6\nindicator("t")\nplot(time("2W", timeframe_bars_back = 1), "b1")\nplot(time("2W", timeframe_bars_back = -1), "f1")\n`, BARS_D, "D");
    for (const [bar, b1, f1] of [["2023-12-28", "2023-12-04", "2024-01-01"], ["2024-01-01", "2023-12-18", "2024-01-15"],
      ["2026-01-01", "2025-12-08", "2026-01-05"], ["2026-01-05", "2025-12-22", "2026-01-19"], ["2026-01-07", "2025-12-22", "2026-01-19"]]) {
      expect(at(r, "b1", BARS_D, day(bar)), `${bar} back 1`).toBe(day(b1));
      expect(at(r, "f1", BARS_D, day(bar)), `${bar} forward 1`).toBe(day(f1));
    }
  });
});

describe('"150" on a 1h chart of a 24x7 symbol restarts at 00:00 UTC (TradingView, 2026-10-26 17:00 to 10-27 08:00)', () => {
  const bars: any[] = [];
  for (let t = hour("10-26T00:00"); t <= hour("10-28T00:00"); t += H) bars.push({ time: t, open: 1, high: 2, low: 0, close: 1, volume: 1 });
  // [bar, time, time_close, timeframe.change, back 1, forward 1, back 5]
  const rows: [string, string, string, number, string, string, string][] = [
    ["10-26T22:00", "10-26T20:00", "10-26T22:30", 0, "10-26T17:30", "10-26T22:30", "10-26T07:30"],
    ["10-26T23:00", "10-26T22:30", "10-27T00:00", 1, "10-26T20:00", "10-27T00:00", "10-26T10:00"],
    ["10-27T00:00", "10-27T00:00", "10-27T02:30", 1, "10-26T22:30", "10-27T02:30", "10-26T12:30"],
    ["10-27T01:00", "10-27T00:00", "10-27T02:30", 0, "10-26T22:30", "10-27T02:30", "10-26T12:30"],
    ["10-27T02:00", "10-27T00:00", "10-27T02:30", 0, "10-26T22:30", "10-27T02:30", "10-26T12:30"],
    ["10-27T03:00", "10-27T02:30", "10-27T05:00", 1, "10-27T00:00", "10-27T05:00", "10-26T15:00"],
    ["10-27T05:00", "10-27T05:00", "10-27T07:30", 1, "10-27T02:30", "10-27T07:30", "10-26T17:30"],
    ["10-27T07:00", "10-27T05:00", "10-27T07:30", 0, "10-27T02:30", "10-27T07:30", "10-26T17:30"],
    ["10-27T08:00", "10-27T07:30", "10-27T10:00", 1, "10-27T05:00", "10-27T10:00", "10-26T20:00"],
  ];
  for (const v of [5, 6]) {
    it(`v${v} time, time_close, timeframe.change`, () => {
      const r = run(probe(v, "150").replace(/plot\((request\.)?security.*\n/g, ""), bars, "60");
      for (const [bar, open, close, chg] of rows) {
        expect(at(r, "time", bars, hour(bar)), `${bar} time`).toBe(hour(open));
        expect(at(r, "tclose", bars, hour(bar)), `${bar} time_close`).toBe(hour(close));
        expect(at(r, "chg", bars, hour(bar)), `${bar} change`).toBe(chg);
      }
    });
  }
  it("v6 timeframe_bars_back steps through the short 22:30 bucket", () => {
    const r = run(`//@version=6\nindicator("t")\nplot(time("150", timeframe_bars_back = 1), "b1")\nplot(time("150", timeframe_bars_back = -1), "f1")\nplot(time("150", timeframe_bars_back = 5), "b5")\n`, bars, "60");
    for (const [bar, , , , b1, f1, b5] of rows) {
      expect(at(r, "b1", bars, hour(bar)), `${bar} back 1`).toBe(hour(b1));
      expect(at(r, "f1", bars, hour(bar)), `${bar} forward 1`).toBe(hour(f1));
      expect(at(r, "b5", bars, hour(bar)), `${bar} back 5`).toBe(hour(b5));
    }
  });
  it("a symbol with a session (forex) is not cut at 00:00 UTC: time_close is the open plus 150 minutes", () => {
    const r = run(`//@version=6\nindicator("t")\nplot(time_close("150") - time("150"), "len")\n`, bars, "60", "forex");
    for (const b of bars.slice(5)) expect(at(r, "len", bars, b.time), new Date(b.time).toISOString()).toBe(150 * 60_000);
    const c = run(`//@version=6\nindicator("t")\nplot(time_close("150") - time("150"), "len")\n`, bars, "60");
    expect(at(c, "len", bars, hour("10-26T23:00"))).toBe(90 * 60_000);
  });
});

describe("periodStart, periodEnd and periodStep", () => {
  it("periodEnd cuts at 00:00 only with clock; a span that divides 24h never", () => {
    expect(periodEnd(hour("10-26T22:30"), "150")).toBe(hour("10-27T00:00"));
    expect(periodEnd(hour("10-26T22:30"), "150", false)).toBe(hour("10-27T01:00"));
    expect(periodEnd(hour("10-26T22:00"), "120", false)).toBe(hour("10-27T00:00"));
  });
  it("periodStart of the 23:00 bar in 150 is 22:30 with clock, on the epoch grid without", () => {
    expect(periodStart(hour("10-26T23:00"), "150")).toBe(hour("10-26T22:30"));
    expect(periodStart(hour("10-26T23:00"), "150", false) % (150 * 60_000)).toBe(0);
  });
  it("periodStep: nD and nW use the bar's time; a huge intraday step is arithmetic", () => {
    expect(periodStep(day("2023-12-29"), "3D", -1)).toBe(day("2024-01-01"));
    expect(periodStep(day("2023-12-28"), "3D", -1)).toBe(day("2023-12-30"));
    expect(periodStep(hour("10-26T12:00"), "1", 50_000_000)).toBe(hour("10-26T12:00") - 50_000_000 * 60_000);
    expect(periodStep(day("2024-03-15"), "5M", 1)).toBe(day("2023-10-01"));
  });
});
