/**
 * request.security higher-timeframe buckets as TradingView builds them (probes
 * dev-docs/tv-parity/_probes/vprobe-htf-2026-12, FINDINGS.md; BINANCE:BTCUSDT, 24x7, UTC; v2 to v6):
 * - nD (n >= 2) counts from Jan 1 of each year and the year's last bucket is short, ending at the next Jan 1;
 *   nW (n >= 2) counts from the first Monday on or after Jan 1, a week belongs to the year of its Monday,
 *   and the last bucket ends at the next year's first Monday (1D-chart captures d1/d2, 2020-08 to 2026-12).
 * - A minute span that does not divide 24h (150, 300, 540) restarts at 00:00 UTC, so the day's last bucket
 *   is short and its time_close is the next 00:00.
 * - A span that is not a whole number of chart bars (90, 150 on a 1h chart) cannot be folded from the chart:
 *   its buckets open at 07:30, 10:00 and so on, so the host is asked for the data instead.
 * The captures are local only (PINE_PROBES names their folder); those tests skip when they are absent.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Session } from "../../runtime/v1/session";
import { periodEnd, periodIndex } from "../../runtime/v1/timeframes";

const H = 3_600_000, DAY = 86_400_000;
const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);

describe("nD buckets restart every Jan 1", () => {
  it("4D and 7D: 2021-12-31 stands alone, 2022-01-01 starts again", () => {
    for (const spec of ["4D", "7D"]) {
      expect(periodIndex(utc(2021, 12, 30), spec)).not.toBe(periodIndex(utc(2021, 12, 31), spec));
      expect(periodIndex(utc(2021, 12, 31), spec)).not.toBe(periodIndex(utc(2022, 1, 1), spec));
    }
    expect(periodIndex(utc(2022, 1, 1), "4D")).toBe(periodIndex(utc(2022, 1, 4), "4D"));
    expect(periodIndex(utc(2022, 1, 1), "4D")).not.toBe(periodIndex(utc(2022, 1, 5), "4D"));
    expect(periodIndex(utc(2021, 12, 27), "10D")).toBe(periodIndex(utc(2021, 12, 31), "10D"));
  });
  it("10D groups 2024-12-26..12-31 (leap year)", () => {
    expect(periodIndex(utc(2024, 12, 26), "10D")).toBe(periodIndex(utc(2024, 12, 31), "10D"));
    expect(periodIndex(utc(2024, 12, 25), "10D")).not.toBe(periodIndex(utc(2024, 12, 26), "10D"));
  });
  it("periodEnd of the year's last bucket is Jan 1", () => {
    expect(periodEnd(utc(2021, 12, 31), "4D")).toBe(utc(2022, 1, 1));
    expect(periodEnd(utc(2021, 12, 31), "7D")).toBe(utc(2022, 1, 1));
    expect(periodEnd(utc(2021, 12, 27), "10D")).toBe(utc(2022, 1, 1));
    expect(periodEnd(utc(2022, 1, 1), "4D")).toBe(utc(2022, 1, 5));
    expect(periodEnd(utc(2022, 1, 1), "7D")).toBe(utc(2022, 1, 8));
  });
});

describe("nW buckets count from the year's first Monday", () => {
  it("3W: 2020-12-28 is a one-week bucket, 2021-01-04 starts again", () => {
    expect(periodIndex(utc(2020, 12, 28), "3W")).not.toBe(periodIndex(utc(2020, 12, 21), "3W"));
    expect(periodIndex(utc(2020, 12, 28), "3W")).toBe(periodIndex(utc(2021, 1, 3), "3W"));
    expect(periodIndex(utc(2021, 1, 3), "3W")).not.toBe(periodIndex(utc(2021, 1, 4), "3W"));
    expect(periodEnd(utc(2020, 12, 28), "3W")).toBe(utc(2021, 1, 4));
    expect(periodEnd(utc(2021, 12, 27), "3W")).toBe(utc(2022, 1, 3));
    expect(periodEnd(utc(2021, 1, 4), "3W")).toBe(utc(2021, 1, 25));
  });
  it("4W: 2024-01-01 starts after 2023-12-04", () => {
    expect(periodIndex(utc(2023, 12, 4), "4W")).not.toBe(periodIndex(utc(2024, 1, 1), "4W"));
    expect(periodIndex(utc(2023, 12, 4), "4W")).toBe(periodIndex(utc(2023, 12, 31), "4W"));
    expect(periodEnd(utc(2023, 12, 4), "4W")).toBe(utc(2024, 1, 1));
  });
  it("1W, 1D, minutes and months are unchanged", () => {
    expect(periodEnd(utc(2020, 12, 28), "W")).toBe(utc(2021, 1, 4));
    expect(periodEnd(utc(2021, 12, 31), "D")).toBe(utc(2022, 1, 1));
    expect(periodEnd(utc(2021, 12, 31, 23), "60")).toBe(utc(2022, 1, 1));
    expect(periodEnd(utc(2021, 11, 1), "3M")).toBe(utc(2022, 2, 1));
    expect(periodIndex(utc(2021, 12, 31), "5D")).toBe(periodIndex(utc(2021, 12, 27), "5D"));
  });
});

describe("minute spans that do not divide 24h end their last bucket at 00:00 UTC", () => {
  it("periodEnd of the 22:30 bucket of 150, 20:00 of 300 and 18:00 of 540", () => {
    expect(periodEnd(utc(2026, 9, 15, 22, 30), "150")).toBe(1789516800000);
    expect(periodEnd(utc(2026, 9, 15, 20), "300")).toBe(1789516800000);
    expect(periodEnd(utc(2026, 9, 15, 18), "540")).toBe(1789516800000);
    expect(periodEnd(utc(2026, 9, 15, 10), "150")).toBe(utc(2026, 9, 15, 12, 30));
    expect(periodEnd(utc(2026, 9, 15, 18), "720")).toBe(utc(2026, 9, 16, 6));
  });
});

/** 1h bars from 2025-01-01 through 2026-09-16 23:00, close = hours since the start. */
const T0 = utc(2025, 1, 1);
const hourly = (to: number) => Array.from({ length: (to - T0) / H + 1 }, (_, i) => ({ time: T0 + i * H, open: i, high: i + 1, low: i - 1, close: i, volume: 1 }));
const BARS = hourly(utc(2026, 9, 16, 23));

function run(src: string, bars = BARS, setup?: (s: Session) => void): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, type: "crypto", timezone: "Etc/UTC" } as any);
  setup?.(s);
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors ?? []).toEqual([]);
  return r;
}
const at = (r: any, title: string, time: number, bars = BARS): number => {
  const p = r.series.find((x: any) => x.title === title).data[bars.findIndex(b => b.time === time)];
  return p == null ? NaN : typeof p === "number" ? p : (p.value ?? NaN);
};

/** The script of one version: `time` of each timeframe with lookahead off and on (v2: default on, v3+: default off). */
function script(v: number, tfs: string[], what = "time"): string {
  const call = v >= 5 ? "request.security" : "security";
  const id = v >= 4 ? "syminfo.tickerid" : "tickerid";
  const pos = (tf: string, la: string) => v >= 3 ? `${call}(${id}, "${tf}", ${what}, lookahead = ${la})` : `${call}(${id}, "${tf}", ${what})`;
  const la = (on: boolean) => v >= 3 ? (on ? "barmerge.lookahead_on" : "barmerge.lookahead_off") : "";
  const decl = v >= 5 ? `indicator("t")` : `study("t")`;
  const lines = tfs.flatMap(tf => [
    `plot(${pos(tf, la(false))}, "${tf} off")`,
    `plot(${pos(tf, la(true))}, "${tf} on")`,
  ]);
  return `//@version=${v}\n${decl}\n${lines.join("\n")}\n`;
}

describe("nD buckets through request.security (TradingView, 1h chart, bar 2026-09-15 09:00)", () => {
  const bar = utc(2026, 9, 15, 9);
  const GOLD: Record<string, [number, number, number]> = {   // [off, on, time_close on]
    "2D": [1789171200000, 1789344000000, 1789516800000],
    "3D": [1788998400000, 1789257600000, 1789516800000],
    "4D": [1788998400000, 1789344000000, 1789689600000],
    "6D": [1788480000000, 1788998400000, 1789516800000],
  };
  for (const v of [3, 4, 5, 6]) {
    it(`v${v} time of 2D 3D 4D 6D`, () => {
      const r = run(script(v, Object.keys(GOLD)));
      for (const [tf, [off, on]] of Object.entries(GOLD)) {
        expect(at(r, `${tf} off`, bar), `${tf} off`).toBe(off);
        expect(at(r, `${tf} on`, bar), `${tf} on`).toBe(on);
      }
    });
  }
  for (const v of [4, 5, 6]) {
    it(`v${v} time_close of 2D 3D 4D 6D`, () => {
      const r = run(script(v, Object.keys(GOLD), "time_close"));
      for (const [tf, [, , tc]] of Object.entries(GOLD)) expect(at(r, `${tf} on`, bar), `${tf} tc`).toBe(tc);
    });
  }
  it("v2 (default lookahead on) time of 2D and 4D", () => {
    const r = run(script(2, ["2D", "4D"]));
    expect(at(r, "2D off", bar)).toBe(GOLD["2D"][1]);
    expect(at(r, "4D off", bar)).toBe(GOLD["4D"][1]);
  });
});

describe("150, 300 and 540 minutes through request.security (1h chart)", () => {
  const last = utc(2026, 9, 15, 23), TC = 1789516800000;
  for (const v of [4, 5, 6]) {
    it(`v${v} time_close of the day's last 300 and 540 bucket is the next 00:00; 300 at 23:00 is the 20:00 bucket`, () => {
      const r = run(script(v, ["300", "540"], "time_close"));
      expect(at(r, "300 off", last)).toBe(TC);
      expect(at(r, "540 off", last)).toBe(TC);
      expect(at(r, "300 on", last)).toBe(TC);
      const t = run(script(v, ["300"]));
      expect(at(t, "300 off", last)).toBe(utc(2026, 9, 15, 20));
      expect(at(t, "300 on", last)).toBe(utc(2026, 9, 15, 20));
    });
  }
  /** 150-minute candles as TradingView builds them: restarting at 00:00 UTC, the day's last one short. */
  const m150 = (() => {
    const out: any[] = [];
    for (let d = Math.floor(T0 / DAY) * DAY; d <= utc(2026, 9, 16); d += DAY) {
      for (let k = 0; k < 10; k++) {
        const o = d + k * 150 * 60_000;
        out.push({ time: o, open: o / H, high: o / H + 1, low: o / H - 1, close: o / H + 2, volume: 1 });
      }
    }
    return out;
  })();
  for (const v of [4, 5, 6]) {
    it(`v${v} host-supplied 150-minute data: time_close 00:00 for the 22:30 bucket at 23:00`, () => {
      const r = run(script(v, ["150"], "time_close"), BARS, s => s.provideData("BINANCE:BTCUSDT", "150", m150));
      expect(at(r, "150 off", last)).toBe(TC);
    });
  }
  it("without host data 90 and 150 are not derived from 1h bars: na, and the host is asked", () => {
    for (const tf of ["90", "150"]) {
      const r = run(script(6, [tf]));
      expect(at(r, `${tf} off`, utc(2026, 9, 15, 9))).toBeNaN();
      expect(r.warnings.join("\n")).toContain(`at timeframe ${tf}`);
    }
  });
  it("a span of whole chart bars is still derived (120 on 1h)", () => {
    const r = run(script(6, ["120"]));
    expect(at(r, "120 on", utc(2026, 9, 15, 9))).toBe(utc(2026, 9, 15, 8));
  });
});

describe("TradingView captures: nD and nW time and time_close on a 1D chart (d2-out, v4 v5 v6)", () => {
  const root = process.env.PINE_PROBES ?? resolve(__dirname, "../../dev-docs/tv-parity/_probes");
  for (const [dir, version] of [["01_ndyear-tc-v6-1D", 6], ["02_ndyear-tc-v5-1D", 5], ["03_ndyear-tc-v4-1D", 4]] as const) {
    const d = resolve(root, "vprobe-htf-2026-12/d2-out", dir);
    if (!existsSync(`${d}/plots.csv`)) { it.skip(`v${version} capture absent`, () => {}); continue; }
    it(`v${version}: every lookahead_on time and time_close of 3D 4D 7D 10D 2W 3W 4W W equals TradingView's`, () => {
      const candles = readFileSync(`${d}/ohlcv.csv`, "utf8").trim().split(/\r?\n/).slice(1).map(l => l.split(","))
        .map(r => ({ time: Number(r[0]) * 1000, open: +r[2], high: +r[3], low: +r[4], close: +r[5], volume: +r[6] }));
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "D", mintick: 0.01, type: "crypto", timezone: "Etc/UTC" } as any);
      expect(s.compile(readFileSync(`${d}/editor.txt`, "utf8")).errors).toEqual([]);
      const r: any = s.runHistory(candles);
      const tv = new Map<string, Map<number, number>>();
      for (const l of readFileSync(`${d}/plots.csv`, "utf8").trim().split(/\r?\n/).slice(1)) {
        const c = l.split(",");
        if (!tv.has(c[5])) tv.set(c[5], new Map());
        tv.get(c[5])!.set(Number(c[2]) * 1000, Number(c[6]));
      }
      let checked = 0;
      for (const tf of ["3D", "4D", "7D", "10D", "2W", "3W", "4W", "W"]) {
        for (const [title, key] of [[`${tf} t on`, "t"], [`${tf} tc on`, "tc"]]) {
          const series = r.series.find((x: any) => x.title === title).data;
          const bad: string[] = [];
          candles.forEach((b, i) => {
            const want = tv.get(title)!.get(b.time);
            // The chart's first bar can open mid-bucket: the engine's first bucket opens there.
            if (want === undefined || (key === "t" ? want < candles[0].time : tv.get(`${tf} t on`)!.get(b.time)! < candles[0].time)) return;
            const p = series[i], got = p == null ? NaN : typeof p === "number" ? p : p.value;
            checked++;
            if (got !== want) bad.push(`${new Date(b.time).toISOString()}: engine ${got} TV ${want}`);
          });
          expect(bad.slice(0, 3), title).toEqual([]);
        }
      }
      expect(checked).toBeGreaterThan(30000);
    });
  }
});
