/**
 * str.format MessageFormat types, str.format_time offset zones, and Pine's lack
 * of `\u` / `\x` string escapes. Expected values are TradingView's, from the
 * probes in dev-docs/tv-parity/_probes/drawings-2026-12/ (BINANCE:BTCUSDT 1h,
 * 2026-12-20): strformat-date-out2, tz-offsets-out2, unicode-escape-out. The `time` styles put U+202F
 * (narrow no-break space) before AM/PM; an explicit pattern (B4) keeps the ASCII space.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function logs(body: string): string[] {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC" });
  const c = s.compile(`//@version=6
indicator("probe")
${body}
plot(close)
`);
  expect(c.errors).toEqual([]);
  return s.runHistory(bars).logs.map((l: any) => l.message);
}

describe("str.format date/time/number types (probe strformat-date)", () => {
  it("matches TradingView", () => {
    const out = logs(`
t1 = timestamp("UTC", 2026, 11, 4, 16, 5, 9)
t2 = timestamp("UTC", 2025, 1, 24, 0, 0, 0)
if barstate.islast
    log.info("A1|" + str.format("{0,date,long}", t1))
    log.info("A2|" + str.format("{0,date,short}", t1))
    log.info("A3|" + str.format("{0,date,medium}", t1))
    log.info("A4|" + str.format("{0,date,full}", t1))
    log.info("A5|" + str.format("{0,date}", t1))
    log.info("A6|" + str.format("{0,time}", t1))
    log.info("A7|" + str.format("{0,time,short}", t1))
    log.info("A8|" + str.format("{0,time,long}", t1))
    log.info("A9|" + str.format("{0,date,yyyy-MM-dd} {0,time,HH:mm}", t1))
    log.info("B1|" + str.format("{0,date,dd MMM yyyy (EEEE)}", t2))
    log.info("B2|" + str.format("{0,date,MMMM yyyy}", t2))
    log.info("B3|" + str.format("{0,date,dd.MM.yyyy HH:mm:ss}", t1))
    log.info("B4|" + str.format("{0,time,HH:mm:ss.SSS a}", t1))
    log.info("B5|" + str.format("{0,date,d MMM yy}", t2))
    log.info("C1|" + str.format("{0,number,percent}", 0.12345))
    log.info("C2|" + str.format("{0,number,integer}", 1234.5))
    log.info("C3|" + str.format("{0,number,currency}", 1234.567))
    log.info("C4|" + str.format("{0,number}", 1234.56789))
    log.info("C5|" + str.format("{0,number,integer}", 2.5))
    log.info("C6|" + str.format("{0,number,percent}", -0.005))
    log.info("E1|" + str.format("{0,date,yyyy-MM-dd}", 1.5e12))
    log.info("E2|" + str.format("{0,date,yyyy-MM-dd}", float(na)))
`);
    expect(out).toEqual([
      "A1|November 4, 2026", "A2|11/4/26", "A3|Nov 4, 2026", "A4|Wednesday, November 4, 2026",
      "A5|Nov 4, 2026", "A6|4:05:09\u202FPM", "A7|4:05\u202FPM", "A8|4:05:09\u202FPM UTC",
      "A9|2026-11-04 16:05", "B1|24 Jan 2025 (Friday)", "B2|January 2025",
      "B3|04.11.2026 16:05:09", "B4|16:05:09.000 PM", "B5|24 Jan 25",
      "C1|12%", "C2|1,234", "C3|$1,234.57", "C4|1,234.568", "C5|2", "C6|-0%",
      "E1|2017-07-14", "E2|1970-01-01",
    ]);
  });
});

describe("str.format_time offset zones (probe tz-offsets)", () => {
  it("honours GMT+8 / UTC-5 / GMT+0530 style zones", () => {
    const zones = ["GMT+8", "UTC+8", "GMT-5", "UTC-3", "GMT+5:30", "GMT+0530", "UTC+05:30",
                   "GMT+0", "Etc/GMT+8", "Asia/Kolkata", "America/New_York", "UTC", "GMT"];
    const out = logs(`
t = timestamp("UTC", 2026, 11, 4, 16, 5, 9)
if barstate.islast
    for z in array.from(${zones.map(z => JSON.stringify(z)).join(", ")})
        log.info(z + "|" + str.format_time(t, "yyyy-MM-dd HH:mm", z))
`);
    expect(out).toEqual([
      "GMT+8|2026-11-05 00:05", "UTC+8|2026-11-05 00:05", "GMT-5|2026-11-04 11:05",
      "UTC-3|2026-11-04 13:05", "GMT+5:30|2026-11-04 21:35", "GMT+0530|2026-11-04 21:35",
      "UTC+05:30|2026-11-04 21:35", "GMT+0|2026-11-04 16:05", "Etc/GMT+8|2026-11-04 08:05",
      "Asia/Kolkata|2026-11-04 21:35", "America/New_York|2026-11-04 11:05",
      "UTC|2026-11-04 16:05", "GMT|2026-11-04 16:05",
    ]);
  });
});

describe("no \\u / \\x escapes in Pine strings (probe unicode-escape)", () => {
  it("prints the bare letter", () => {
    const out = logs(String.raw`
s = "\u2014"
if barstate.islast
    log.info("U|" + s + "|len=" + str.tostring(str.length(s)) + "|" + "\x41" + "|" + "a\tb" + "|" + "\\" + "|")
    m = """\u2014\x41\\u"""
    log.info("M|" + m)
`);
    expect(out).toEqual(["U|u2014|len=5|x41|a\tb|\\|", "M|u2014x41\\u"]);
  });
});
