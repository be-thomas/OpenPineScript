/**
 * The version, escape, zone, linefill and trade-accessor behaviour that TradingView showed in the
 * version probes of 2026-12-21 (BINANCE:BTCUSDT 1h): dev-docs/tv-parity/_probes/vprobe-drawings-2026-12/
 * (b1-out .. b4-out) and _probes/drawings-2026-12/strformat-date-out2. Each expectation is the captured
 * value; the capture is named at the test. Scripts are synthetic copies of the probes.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";
import { unwrapMultilineString } from "../../transpiler/v6/ToJsVisitor";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function head(version: number): string {
  if (version === 1) return `study("t")\n`;
  if (version <= 4) return `//@version=${version}\nstudy("t")\n`;
  return `//@version=${version}\nindicator("t")\n`;
}

function run(version: number, body: string, candles: Candle[] = bars, timeframe = "60") {
  const s = new Session();
  s.setChart({ timeframe, symbol: "BINANCE:BTCUSDT", timezone: "UTC", session: "24x7" } as any);
  const c = s.compile(head(version) + body);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  const plot = (title: string) => r.series.find((x: any) => x.title === title).data.map((p: any) => p?.value ?? null);
  return { r, plot, logs: (r.logs ?? []).map((l: any) => l.message) as string[] };
}

const NB = "\u202F";

describe("str.format time styles carry U+202F before AM/PM (strformat-date-out2; b1-out/18_strfmt_v5)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { logs } = run(v, `
t1 = timestamp("UTC", 2026, 11, 4, 16, 5, 9)
if barstate.islast
    log.info("B|" + str.format("{0,time}|{0,time,short}|{0,time,long}|{0,time,full}|{0,time,HH:mm:ss.SSS a}", t1))
plot(close)
`);
      expect(logs).toEqual([
        `B|4:05:09${NB}PM|4:05${NB}PM|4:05:09${NB}PM UTC|4:05:09${NB}PM Coordinated Universal Time|16:05:09.000 PM`,
      ]);
    });
  }
});

describe("str.format and str.length exist at v4 (b1-out/17_strfmt_v4, b2-out/07_strfmt_v4_lbl, 08_v4_strlen)", () => {
  it("v4 label text", () => {
    const { r } = run(4, `
t1 = timestamp("UTC", 2026, 11, 4, 16, 5, 9)
label.new(bar_index, high, "A|" + str.format("{0,date,long}|{0,time,short}|{0,date,yyyy-MM-dd HH:mm}", t1))
label.new(bar_index - 1, high, "D|" + str.format("{0,number,percent}|{1,number,integer}|{2,number,currency}|{3}|{4,number,#.##}|{5}", 0.12345, 2.5, 1234.567, 1234.56789, 12.345, "s"))
plot(close)
`);
    const texts = r.drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text);
    expect(texts).toContain(`A|November 4, 2026|4:05${NB}PM|2026-11-04 16:05`);
    expect(texts).toContain("D|12%|2|$1,234.57|1,234.568|12.35|s");
  });

  it("v4 str.length", () => {
    expect(run(4, `plot(str.length("abc"), title="n")\n`).plot("n").every((x: number) => x === 3)).toBe(true);
  });

  it("v1-v3 refuse str.format", () => {
    for (const v of [1, 2, 3]) {
      const s = new Session();
      const errors = s.compile(head(v) + `x = str.format("{0}", 1)\nplot(close)\n`).errors;
      expect(errors.length, `v${v}`).toBeGreaterThan(0);
    }
  });
});

describe("str.format {n,choice,...} (b1-out/13_strfmt_choice_v6, 07_strfmt_v4_lbl G line)", () => {
  for (const v of [5, 6]) {
    it(`v${v}: 1 gives one, 5 gives many`, () => {
      const { logs } = run(v, `
if barstate.islast
    log.info("G|" + str.format("{0,choice,0#none|1#one|1<many}", 1) + "|" + str.format("{0,choice,0#none|1#one|1<many}", 5))
plot(close)
`);
      expect(logs).toEqual(["G|one|many"]);
    });
  }

  it("v4: 5 gives many", () => {
    const { r } = run(4, `label.new(bar_index, high, str.format("{0,choice,0#none|1#one|1<many}", 5))\nplot(close)\n`);
    expect(r.drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text)).toContain("many");
  });
});

describe("pattern letters z / zzzz (b2-out/11_fmtz_v5, 12_fmtz_v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { logs } = run(v, `
t = timestamp("UTC", 2026, 11, 4, 16, 5, 9)
if barstate.islast
    for z in array.from("UTC", "GMT+8", "GMT+0530", "America/New_York", "Asia/Kolkata", "Etc/UTC")
        log.info("Z|" + z + "|" + str.format_time(t, "z|zzzz|Z|HH:mm", z))
    log.info("F|" + str.format("{0,time,HH:mm z}|{0,time,zzzz}|{0,date,Z}", t))
plot(close)
`);
      expect(logs).toEqual([
        "Z|UTC|GMT|Greenwich Mean Time|+0000|16:05",
        "Z|GMT+8|GMT+08:00|GMT+08:00|+0800|00:05",
        "Z|GMT+0530|GMT+05:30|GMT+05:30|+0530|21:35",
        "Z|America/New_York|EST|Eastern Standard Time|-0500|11:05",
        "Z|Asia/Kolkata|IST|India Standard Time|+0530|21:35",
        "Z|Etc/UTC|UTC|Coordinated Universal Time|+0000|16:05",
        "F|16:05 UTC|Coordinated Universal Time|+0000",
      ]);
    });
  }
});

describe("v1-v3 string literals keep every backslash (b1-out/01..03_esc_v*, b3-out/01..03_escctl2_v*)", () => {
  for (const v of [1, 2, 3]) {
    it(`v${v}`, () => {
      const { plot } = run(v, `
plot(iff("\\u2014" == "u2014", 1, 0), title="u")
plot(iff("\\x41" == "x41", 1, 0), title="x")
plot(iff('\\u2014' == 'u2014', 1, 0), title="usq")
plot(iff("\\q" == "q", 1, 0), title="q")
plot(iff("\\u2014" == "\\\\u2014", 1, 0), title="ubs")
plot(iff("\\t" == "\\\\t", 1, 0), title="tbs")
plot(iff("\\n" == "\\\\n", 1, 0), title="nbs")
plot(iff("\\'" == "'", 1, 0), title="sq")
plot(iff("\\q" == "\\q", 1, 0), title="same")
plot(iff("abc" == "abc", 1, 0), title="lit")
`);
      // TradingView: every comparison but `same` and `lit` is 0.
      for (const t of ["u", "x", "usq", "q", "ubs", "tbs", "nbs", "sq"]) expect(plot(t), t).toEqual([0, 0, 0]);
      expect(plot("same")).toEqual([1, 1, 1]);
      expect(plot("lit")).toEqual([1, 1, 1]);
    });
  }
});

describe("v4-v6 escapes: only \\n \\t \\\\ \\\" \\' are escapes (b1-out/05_esc_v5, 06_esc_v6; b2-out/04_escctl_v6; b3-out/06_escoct_v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { logs } = run(v, String.raw`
f(s) => str.tostring(str.length(s)) + ":" + s
if barstate.islast
    log.info("U|" + f("\u2014") + "|" + f("\x41") + "|" + f('\u2014') + "|" + f("\\u0041") + "|" + f("\\\u0041"))
    log.info("E|b" + str.tostring(str.length("\b")) + "|f" + str.tostring(str.length("\f")) + "|v" + str.tostring(str.length("\v")) + "|0" + str.tostring(str.length("\0")) + "|a" + str.tostring(str.length("\a")) + "|q" + str.tostring(str.length("\q")) + "|r" + str.tostring(str.length("\r")) + "|sq" + str.tostring(str.length("\'")) + "|dq" + str.tostring(str.length("\"")))
    log.info("E2|" + "\q" + "|" + "\a" + "|" + "\'" + "|" + 'x\"y' + "|" + str.tostring("\b" == "b") + str.tostring("\v" == "v") + str.tostring("\0" == "0") + str.tostring("\f" == "f"))
    log.info("R|" + str.tostring("\r" == "r") + str.tostring("\n" == "n") + str.tostring("\t" == "t") + str.tostring("\\" == "\\") + "|e=" + str.tostring("\e" == "e") + str.tostring("\N" == "N") + str.tostring("\U0041" == "U0041"))
    log.info("O|" + "\1" + "|" + "\7" + "|" + "\00" + "|" + str.tostring(str.length("\1")) + "|" + str.tostring("\08" == "08"))
plot(close)
`);
      expect(logs).toEqual([
        "U|5:u2014|3:x41|5:u2014|6:\\u0041|6:\\u0041",
        "E|b1|f1|v1|01|a1|q1|r1|sq1|dq1",
        `E2|q|a|'|x"y|truetruetruetrue`,
        "R|truefalsefalsetrue|e=truetruetrue",
        "O|1|7|00|1|true",
      ]);
    });
  }

  it("a v6 multiline string drops the backslash before any other letter (rule of b1-out/06 applied to \"\"\"\u2026\"\"\")", () => {
    expect(unwrapMultilineString('"""a\\bc\\0\\n\\\\"""')).toBe('"abc0\\n\\\\"');
  });
});

describe("zone spellings TradingView rejects raise RE10133 (b2-out/15_tzbadfn_hour .. 31_tzbad_13)", () => {
  const MSG = (fn: string, z: string) =>
    `Incorrect \`timezone\` value for the ${fn}() function: "${z}". The value must be a string in either UTC/GMT notation (e.g. "UTC-5", "GMT+0530") or an IANA time zone database name (e.g. "America/New_York").`;
  const fails = (v: number, body: string) => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC" } as any);
    // A run-time error surfaces from compile() (it executes the first bar) or from runHistory().
    const compiled = s.compile(head(v) + body).errors;
    const r: any = compiled.length ? { errors: [] } : s.runHistory(bars);
    return [...compiled, ...(r.errors ?? [])].map((e: any) => String(e.message ?? e));
  };

  for (const z of ["gmt+8", "utc", "+08:00", "Foo/Bar", "asia/kolkata", "EST", ""]) {
    it(`str.format_time(..., "${z}") raises (v6)`, () => {
      const errs = fails(6, `x = str.format_time(timestamp("UTC", 2026, 11, 4, 16, 5, 9), "yyyy-MM-dd HH:mm", "${z}")\nplot(close)\n`);
      expect(errs.some((e: string) => e.includes(MSG("str.format_time", z)))).toBe(true);
    });
  }

  it("hour(), time() and timestamp() raise (v6) and hour() raises (v4)", () => {
    expect(fails(6, `plot(hour(time, "gmt+8"))\n`).some((e: string) => e.includes(MSG("hour", "gmt+8")))).toBe(true);
    expect(fails(6, `plot(na(time("60", "0800-1000", "gmt+8")) ? 0 : 1)\n`).some((e: string) => e.includes(MSG("time", "gmt+8")))).toBe(true);
    expect(fails(6, `plot(timestamp("gmt+8", 2026, 11, 4, 16, 5, 9) / 1e6)\n`).some((e: string) => e.includes(MSG("timestamp", "gmt+8")))).toBe(true);
    expect(fails(4, `plot(hour(time, "gmt+8"))\n`).some((e: string) => e.includes(MSG("hour", "gmt+8")))).toBe(true);
  });

  it("the accepted spellings still run (b2-out/21..28)", () => {
    for (const z of ["GMT+8:00", "GMT+15", "UTC+5:30", "GMT+08", "UTC+0800", "Etc/GMT-14", "Etc/UTC", "Asia/Kolkata", "UTC", "GMT"]) {
      expect(fails(6, `x = str.format_time(timestamp("UTC", 2026, 11, 4, 16, 5, 9), "HH:mm", "${z}")\nplot(close)\n`), z).toEqual([]);
    }
  });
});

describe("time(\"D\", \"\", zone) anchors the day at the zone's midnight (b2-out/13_tz2_v5, 14_tz2_v6 plot tD)", () => {
  // Hourly bars across 2026-12-19; TV: the 05:00 bar's tD is 1797618600 s = 2026-12-18T18:30Z.
  const hourly: Candle[] = Array.from({ length: 30 }, (_, i) => ({
    time: Date.UTC(2026, 11, 18, 12 + i), open: 10, high: 11, low: 9, close: 10, volume: 1,
  }));
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { plot } = run(v, `plot(time("D", "", "GMT+0530"), "tD")\n`, hourly);
      const at = hourly.findIndex(b => b.time === Date.UTC(2026, 11, 19, 5));
      expect(plot("tD")[at]).toBe(1797618600 * 1000);
    });
  }
});

describe("linefill getters on a deleted linefill (b1-out/05_lfdel_v5, 06_lfdel_v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { logs } = run(v, `
if barstate.islast
    a = line.new(bar_index - 1, high, bar_index, high)
    b = line.new(bar_index - 1, low, bar_index, low)
    f = linefill.new(a, b, color.red)
    linefill.delete(f)
    log.info("D1|lf=" + str.tostring(linefill.all.size()) + "|l1=" + (na(linefill.get_line1(f)) ? "na" : str.tostring(line.get_y1(linefill.get_line1(f)))) + "|l2=" + (na(linefill.get_line2(f)) ? "na" : "ok"))
    d = line.new(bar_index - 1, open, bar_index, open)
    g = linefill.new(a, d, color.blue)
    line.delete(d)
    log.info("D3|lf=" + str.tostring(linefill.all.size()) + "|g1=" + (na(linefill.get_line1(g)) ? "na" : "ok") + "|g2=" + (na(linefill.get_line2(g)) ? "na" : "ok"))
plot(close)
`);
      expect(logs).toEqual(["D1|lf=0|l1=11|l2=ok", "D3|lf=0|g1=ok|g2=na"]);
    });
  }
});

describe("trade accessors (b1-out/29_tr_v5, 30_tr_v6, b4-out/01_tr_v4_open, 02_tr_v4_cep)", () => {
  const strat = (v: number) => `//@version=${v}\nstrategy("t", default_qty_type = strategy.fixed, default_qty_value = 1)\n`;
  const body = `
if bar_index == 0
    strategy.entry("L", strategy.long)
if bar_index == 1
    strategy.close("L")
if bar_index == 2
    strategy.entry("S", strategy.short)
if barstate.islast
    log.info("C|ec=" + str.tostring(strategy.closedtrades.entry_comment(0)) + "|xc=" + str.tostring(strategy.closedtrades.exit_comment(0)))
    log.info("O|ec=" + str.tostring(strategy.opentrades.entry_comment(0)))
    log.info("OP|" + str.tostring(strategy.opentrades.max_drawdown_percent(0) > 0) + "|" + str.tostring(strategy.opentrades.max_runup_percent(0) > 0) + "|" + str.tostring(strategy.opentrades.max_drawdown_percent(5)) + "|" + str.tostring(strategy.opentrades.max_runup_percent(5)))
plot(close)
`;
  const candles: Candle[] = [10, 10, 10, 12, 8, 10].map((c, i) => ({ time: Date.UTC(2026, 0, 1, i), open: c, high: c + 1, low: c - 1, close: c, volume: 1 }));
  for (const v of [5, 6]) {
    it(`v${v}: default comments are the order ids; open max_*_percent exist`, () => {
      const s = new Session();
      s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC" } as any);
      expect(s.compile(strat(v) + body).errors).toEqual([]);
      const r: any = s.runHistory(candles);
      expect(r.errors).toEqual([]);
      expect(r.logs.map((l: any) => l.message)).toEqual([
        "C|ec=L|xc=Close entry(s) order L",
        "O|ec=S",
        "OP|true|true|0|0",
      ]);
    });
  }

  it("v4 refuses the per-trade accessors but keeps the counters", () => {
    for (const call of ["strategy.closedtrades.profit(0)", "strategy.opentrades.size(0)", "strategy.closedtrades.entry_price(0)"]) {
      const s = new Session();
      expect(s.compile(`//@version=4\nstrategy("t")\nplot(${call})\n`).errors.length, call).toBeGreaterThan(0);
    }
    const s = new Session();
    expect(s.compile(`//@version=4\nstrategy("t")\nplot(strategy.closedtrades + strategy.opentrades)\n`).errors).toEqual([]);
  });
});

describe("session.regular / session.extended at v1-v3 (b1-out/20..22_tk_v*, b4-out/03_tk_v3_reg)", () => {
  const hourly: Candle[] = Array.from({ length: 12 }, (_, i) => ({
    time: Date.UTC(2026, 0, 1, i), open: 10 + i, high: 12 + i, low: 9, close: 10 + i, volume: 1,
  }));
  for (const [v, arg] of [[1, "extended"], [2, "extended"], [3, "extended"], [3, "regular"]] as const) {
    it(`v${v} tickerid(..., session.${arg}) equals the plain chart`, () => {
      const { plot } = run(v, `
t = tickerid("BINANCE", "BTCUSDT", session.${arg})
plot(security(t, "60", close), title="m60")
plot(close, title="c")
`, hourly);
      expect(plot("m60")).toEqual(plot("c"));
    });
  }
});

describe("ticker id strings print as TradingView prints them (b2-out/ tk_v4..v6, tkm_v4; FINDINGS 6b)", () => {
  it("ticker.modify / ticker.new / tickerid", () => {
    const { logs } = run(6, `
if barstate.islast
    log.info("M|" + ticker.modify(syminfo.tickerid, session.extended))
    log.info("A|" + ticker.modify(syminfo.tickerid, adjustment = adjustment.dividends))
    log.info("N|" + ticker.new("BINANCE", "BTCUSDT", session.extended))
    log.info("R|" + ticker.new("BINANCE", "BTCUSDT", session.regular))
plot(close)
`);
    expect(logs).toEqual([
      'M|={"session":"extended","symbol":"BINANCE:BTCUSDT"}',
      'A|={"adjustment":"dividends","symbol":"BINANCE:BTCUSDT"}',
      'N|={"session":"extended","symbol":"BINANCE:BTCUSDT"}',
      "R|BINANCE:BTCUSDT",
    ]);
  });

  it("v4 tickerid keeps the session", () => {
    const { r } = run(4, `label.new(bar_index, high, tickerid("BINANCE", "BTCUSDT", session.extended))\nplot(close)\n`);
    expect(r.drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text))
      .toContain('={"session":"extended","symbol":"BINANCE:BTCUSDT"}');
  });
});
