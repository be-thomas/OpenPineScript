/**
 * What TradingView showed in the second version probes of 2026-12-21 (BINANCE:BTCUSDT 1h):
 * dev-docs/tv-parity/_probes/vprobe-drawings2-2026-12/ (c1-out, c2-out, c3-out) and the TAB and
 * margin-call captures of vprobe-drawings-2026-12 (b1-out/04_esc_v4, 30_tr_v6, b2-out/04_escctl_v6).
 * Each expectation is the captured value; the capture is named at the test. Scripts are synthetic.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

function head(version: number): string {
  if (version === 1) return `study("t")\n`;
  if (version <= 4) return `//@version=${version}\nstudy("t")\n`;
  return `//@version=${version}\nindicator("t")\n`;
}

function run(version: number, body: string, candles: Candle[], opts: { strategy?: string } = {}) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC", session: "24x7" } as any);
  const prelude = opts.strategy ? `//@version=${version}\n${opts.strategy}\n` : head(version);
  const c = s.compile(prelude + body);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  const plot = (title: string) => r.series.find((x: any) => x.title === title).data.map((p: any) => p?.value ?? null);
  return { r, plot, logs: (r.logs ?? []).map((l: any) => l.message) as string[] };
}

function compileErrors(version: number, body: string): string[] {
  const s = new Session();
  return s.compile(head(version) + body).errors.map((e: any) => e.message);
}

const flat = (n: number, price = 10, start = Date.UTC(2026, 0, 1)): Candle[] =>
  Array.from({ length: n }, (_, i) => ({ time: start + i * 3600_000, open: price, high: price + 1, low: price - 1, close: price, volume: 1 }));

describe("line.delete on a line the garbage collector already removed still deletes its linefills (c3-out/01_lfz_v5, 02_lfz_v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { logs } = run(v, `
N = 30
var ru = array.new_line(N)
var rl = array.new_line(N)
var su = array.new_line(N)
var sl = array.new_line(N)
if bar_index % 7 == 3
    array.push(ru, line.new(bar_index - 2, high, bar_index, high, extend = extend.right))
    line.delete(array.shift(ru))
    array.push(rl, line.new(bar_index - 2, high - 10, bar_index, high - 10, extend = extend.right))
    line.delete(array.shift(rl))
if bar_index % 11 == 5
    array.push(su, line.new(bar_index - 2, low, bar_index, low, extend = extend.right))
    line.delete(array.shift(su))
    array.push(sl, line.new(bar_index - 2, low - 10, bar_index, low - 10, extend = extend.right))
    line.delete(array.shift(sl))
linefill.new(array.get(ru, N - 1), array.get(rl, N - 1), color.new(color.red, 90))
linefill.new(array.get(su, N - 1), array.get(sl, N - 1), color.new(color.green, 90))
if bar_index >= 212 and bar_index <= 236
    log.info("Z|b=" + str.tostring(bar_index) + "|lf=" + str.tostring(array.size(linefill.all)) + "|ln=" + str.tostring(array.size(line.all)))
plot(close)
`, flat(240));
      const at = (b: number) => logs.find(l => l.startsWith(`Z|b=${b}|`));
      expect(at(212)).toBe("Z|b=212|lf=49|ln=50");
      expect(at(213)).toBe("Z|b=213|lf=49|ln=52");
      expect(at(214)).toBe("Z|b=214|lf=50|ln=54");
      expect(at(220)).toBe("Z|b=220|lf=50|ln=50");
      expect(at(236)).toBe("Z|b=236|lf=52|ln=52");
    });
  }
});

describe("linefill getters on a LIVE linefill whose line is deleted (c2-out lfdl_v5/v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}: linefill.new on a deleted line gives na getters`, () => {
      const { logs } = run(v, `
if barstate.islast
    a = line.new(bar_index - 1, high, bar_index, high)
    b = line.new(bar_index - 1, low, bar_index, low)
    line.delete(a)
    f = linefill.new(a, b, color.red)
    log.info("L|lf=" + str.tostring(linefill.all.size()) + "|g1=" + str.tostring(na(linefill.get_line1(f))) + "|g2=" + str.tostring(na(linefill.get_line2(f))))
plot(close)
`, flat(4));
      expect(logs).toEqual(["L|lf=1|g1=true|g2=false"]);
    });
  }
});

describe("a literal TAB inside a string is four spaces (b1-out/04_esc_v4 `tab`, b2-out/04_escctl_v6: str.length 6, the escape \\t is 1)", () => {
  for (const v of [4, 5, 6]) {
    it(`v${v}`, () => {
      const { plot } = run(v, `plot(str.length("a\tb"), title="lit")\nplot(str.length("a\\tb"), title="esc")\nplot("a\\tb" == "a\tb" ? 1 : 0, title="eq")\n`, flat(2));
      expect(plot("lit")).toEqual([6, 6]);
      expect(plot("esc")).toEqual([3, 3]);
      expect(plot("eq")).toEqual([0, 0]);
    });
  }
});

describe("v6 margin-call split trades carry their own excursion (b1-out/30_tr_v6 trades 2..13)", () => {
  // A short of 100 at 100 on 100% margin, called as the price rises: each partial close is its own trade.
  const candles: Candle[] = [
    [100, 101, 99], [100, 100.5, 98], [100, 103, 99.5], [103, 106, 102], [106, 109, 105], [109, 112, 108], [112, 120, 111],
  ].map(([o, h, l], i) => ({ time: Date.UTC(2026, 0, 1, i), open: o, high: h, low: l, close: o, volume: 1 }));
  it("max_runup = per-unit run-up x the closed quantity, max_drawdown = per-unit drawdown x quantity, 10 significant digits", () => {
    const { logs } = run(6, `
if bar_index == 0
    strategy.entry("S", strategy.short)
if barstate.islast
    for i = 0 to strategy.closedtrades - 1
        log.info("T" + str.tostring(i) + "|q=" + str.tostring(strategy.closedtrades.size(i)) + "|ru=" + str.tostring(strategy.closedtrades.max_runup(i)) + "|dd=" + str.tostring(strategy.closedtrades.max_drawdown(i)) + "|xp=" + str.tostring(strategy.closedtrades.exit_price(i)) + "|xc=" + strategy.closedtrades.exit_comment(i))
plot(close)
`, candles, { strategy: `strategy("t", default_qty_type = strategy.percent_of_equity, default_qty_value = 100)` });
    const trades = logs.map(l => {
      const f = Object.fromEntries(l.split("|").slice(1).map(p => p.split("=")));
      return { q: -Number(f.q), ru: Number(f.ru), dd: Number(f.dd), xp: Number(f.xp), xc: f.xc };
    });
    const called = trades.filter(t => t.xc === "Margin call");
    expect(called.length).toBeGreaterThan(1);
    // Bar 1 runs open, high, low: the first call is at its high (100.5), before the low (98) that is the best price
    // of the trade, so that piece has no run-up. Every later piece carries the 2 per unit the entry reached since
    // its own entry, like the remainder it was split from (vprobe-excursion-2026-12 p1-out/30_v6_X7mc: the pieces of
    // one entry share the entry's excursion; the first call of 30_tr_v6 follows a low, which is why it has run-up).
    expect(called[0].ru).toBe(0);
    for (const t of called) {
      if (t !== called[0]) expect(t.ru).toBe(Number((2 * t.q).toPrecision(10)));
      expect(t.dd).toBe(Number(((t.xp - 100) * t.q).toPrecision(10)));
    }
  });
});

describe("str.format with a bare na is a compile error (c2-out/19..21 fna_v5, fna_v6, fna2_v6)", () => {
  const cases: Array<[number, string]> = [
    [5, `log.info(str.format("{0,date,yyyy-MM-dd}", na))`],
    [6, `log.info(str.format("{0,date,yyyy-MM-dd}", na))`],
    [6, `log.info(str.format("{0}|{1}", na, 1))`],
  ];
  for (const [v, call] of cases) {
    it(`v${v}: ${call}`, () => {
      const errors = compileErrors(v, `if barstate.islast\n    ${call}\nplot(close)\n`);
      expect(errors.length).toBe(1);
      expect(errors[0]).toContain(v === 5 ? "Wrong type name: 'na'" : 'Wrong type name: "na"(CE10204)');
    });
  }
  it("a typed na and a value still format", () => {
    const { logs } = run(6, `if barstate.islast\n    log.info(str.format("{0}|{1}", float(na), 1))\nplot(close)\n`, flat(2));
    expect(logs.length).toBe(1);
  });
});

describe('"""..""" strings exist only in v6 (c1-out/04_ml_v4, 05_ml_v5; c2-out/16_ml_v1..18_ml_v3, 03_ml_v6)', () => {
  const src = `m = """abc"""\nplot(close)\n`;
  it("v1-v5 refuse them with TradingView's words", () => {
    expect(compileErrors(1, src)[0]).toContain('Script could not be translated from: "abc"""');
    expect(compileErrors(2, src)[0]).toContain(`no viable alternative at input '"abc"'`);
    expect(compileErrors(3, src)[0]).toContain(`syntax error at input '"abc"'`);
    expect(compileErrors(4, src)[0]).toContain("Syntax error at input 'abc'");
    expect(compileErrors(5, src)[0]).toContain("Syntax error at input 'abc'");
  });
  it("v6 reads them", () => {
    expect(compileErrors(6, src)).toEqual([]);
  });
  it("an apostrophe string holding quotes, and quotes in a comment, are not adjacent strings", () => {
    expect(compileErrors(5, `x = '"""'\n// """ and ''' here\nplot(close)\n`)).toEqual([]);
  });
});

describe("time() with a zone: intraday and weekly periods follow the zone's wall clock (c1-out 29_tm_v4..31_tm_v6; tz2)", () => {
  // The bar of 2026-12-20T22:00Z, an hour chart.
  const at = Date.UTC(2026, 11, 20, 22);
  const candles = flat(1, 10, at);
  const body = `
plot(time("60", "", "GMT+0530"), title="h")
plot(time("240", "", "GMT+0530"), title="h4")
plot(time("W", "", "GMT+8"), title="w")
plot(time("D", "", "GMT+8"), title="d")
`;
  for (const v of [4, 5, 6]) {
    it(`v${v}`, () => {
      const { plot } = run(v, body, candles);
      expect(plot("h")).toEqual([1797802200000]);   // 21:30Z
      expect(plot("h4")).toEqual([1797791400000]);  // 18:30Z
      expect(plot("w")).toEqual([1797782400000]);   // Monday 00:00 in GMT+8, 12-20T16:00Z
      expect(plot("d")).toEqual([Date.UTC(2026, 11, 20, 16)]);
    });
  }

  const MSG = (z: string) =>
    `Incorrect \`timezone\` value for the time() function: "${z}". The value must be a string in either UTC/GMT notation (e.g. "UTC-5", "GMT+0530") or an IANA time zone database name (e.g. "America/New_York").`;
  const messages = (v: number, body: string): string[] => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC", session: "24x7" } as any);
    // A run-time error surfaces from compile() (it executes the first bar) or from runHistory().
    const compiled = s.compile(head(v) + body).errors;
    const r: any = compiled.length ? { errors: [] } : s.runHistory(candles);
    return [...compiled, ...(r.errors ?? [])].map((e: any) => String(e.message ?? e));
  };
  for (const v of [4, 5, 6]) {
    it(`v${v}: an invalid zone with an empty session raises RE10133, a valid or empty one runs`, () => {
      for (const z of ["gmt+8", "Foo/Bar", "EST", "+08:00", "utc"]) {
        expect(messages(v, `plot(time("60", "", "${z}"))\n`).some(m => m.includes(MSG(z))), z).toBe(true);
      }
      expect(messages(v, `plot(time("60", "", ""))\nplot(time("60", "", "Asia/Kolkata"))\n`)).toEqual([]);
    });
  }
});

describe("script-supplied comments (c1-out/01_cm_v5, 02_cm_v6; c2-out/14_cm2_v5, 15_cm2_v6)", () => {
  const body = `
s(x) => na(x) ? "na" : x
if bar_index == 1
    strategy.entry("L", strategy.long, comment = "EC1")
if bar_index == 3
    strategy.close("L", comment = "XC1")
if bar_index == 5
    strategy.entry("L2", strategy.long, comment = "EC3")
if bar_index == 7
    strategy.entry("S2", strategy.short, comment = "EC4")
if bar_index == 9
    strategy.entry("L3", strategy.long)
if bar_index == 10
    strategy.close_all(comment = "CA")
if bar_index == 11
    strategy.order("O1", strategy.long, comment = "OC1")
if bar_index == 13
    strategy.order("O2", strategy.short, comment = "OC2")
if bar_index == 15
    strategy.entry("L4", strategy.long, comment = "EC5")
if barstate.islast
    for i = 0 to strategy.closedtrades - 1
        log.info("C" + str.tostring(i) + "|eid=" + s(strategy.closedtrades.entry_id(i)) + "|xid=" + s(strategy.closedtrades.exit_id(i)) + "|ec=" + s(strategy.closedtrades.entry_comment(i)) + "|xc=" + s(strategy.closedtrades.exit_comment(i)))
    for j = 0 to strategy.opentrades - 1
        log.info("O" + str.tostring(j) + "|eid=" + s(strategy.opentrades.entry_id(j)) + "|ec=" + s(strategy.opentrades.entry_comment(j)))
plot(close)
`;
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const { logs } = run(v, body, flat(18), {
        strategy: `strategy("t", default_qty_type = strategy.fixed, default_qty_value = 1, pyramiding = 3, margin_long = 0, margin_short = 0)`,
      });
      expect(logs).toEqual([
        "C0|eid=L|xid=Close entry(s) order L|ec=EC1|xc=XC1",
        "C1|eid=L2|xid=S2|ec=EC3|xc=EC4",
        "C2|eid=S2|xid=L3|ec=EC4|xc=L3",
        "C3|eid=L3|xid=Close position order|ec=L3|xc=CA",
        "C4|eid=O1|xid=O2|ec=OC1|xc=OC2",
        "O0|eid=L4|ec=EC5",
      ]);
    });
  }
});

describe("ticker.heikinashi prints TradingView's JSON form and still feeds security() (c1-out/25_tkh_v5, 26_tkh_v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}`, () => {
      const candles: Candle[] = Array.from({ length: 6 }, (_, i) => ({ time: Date.UTC(2026, 0, 1, i), open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 1 }));
      const { logs, plot } = run(v, `
x = ticker.heikinashi(syminfo.tickerid)
y = ticker.modify(x, session.extended)
if barstate.islast
    log.info("X|" + str.tostring(x))
    log.info("Y|" + str.tostring(y))
    log.info("S|" + ticker.standard(y))
plot(request.security(x, timeframe.period, close), title="hc")
plot(request.security(y, timeframe.period, close), title="hm")
plot((open + high + low + close) / 4, title="ohlc4")
`, candles);
      expect(logs).toEqual([
        'X|={"inputs":{},"symbol":"BINANCE:BTCUSDT","type":"BarSetHeikenAshi@tv-basicstudies-60!"}',
        'Y|={"inputs":{},"symbol":{"session":"extended","symbol":"BINANCE:BTCUSDT"},"type":"BarSetHeikenAshi@tv-basicstudies-60!"}',
        'S|={"session":"extended","symbol":"BINANCE:BTCUSDT"}',
      ]);
      // The first Heikin-Ashi close is (O + H + L + C) / 4 of the first bar.
      expect(plot("hc")[0]).toBe(plot("ohlc4")[0]);
      expect(plot("hm")[0]).toBe(plot("ohlc4")[0]);
    });
  }
});
