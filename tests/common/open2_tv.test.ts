/**
 * Follow-ups from vprobe-open2-2026-12 (TradingView captures in
 * dev-docs/tv-parity/_probes/vprobe-open2-2026-12/a1-out). Synthetic scripts.
 *  (a) mutable variable in a security() expression, v2-v4 (ma_*, ma_fnarg_*, ma_nz_*)
 *  (b) `var` in an imported library function is per call site (d8_lib2_v6)
 *  (c) N3: a dead read of a field of an na object runs (n3_deadread, n3_deadchain, n3_deadif; v5, v6)
 *  (d) N5, v2: int ternary into a float variable (n5_ternv_v2, n5_initf_v2, n5_initser_v2)
 *  (e) time("W" | "M" | "D", session) (tw_v1..v6)
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const errors = (src: string, libraries?: Record<string, string>): any[] => new Session().compile(src, { libraries } as any).errors;
const tid = (v: number) => (v >= 4 ? "syminfo.tickerid" : "tickerid");

describe("(a) a mutable variable inside a security() expression, v2-v4", () => {
  const TV_V23 = "Cannot use mutable variable as an argument for security function!";
  const TV_V4 = "Cannot use a mutable variable as an argument of the security function.";
  const text = (v: number) => (v === 4 ? TV_V4 : TV_V23);
  const head = (v: number) => `//@version=${v}\nstudy("t")\nm = 0.0\nm := close > open ? 1.0 : -1.0\nf(x) => x * 2\n`;
  const forms: Array<[string, (v: number) => string]> = [
    ["the variable itself", v => `plot(security(${tid(v)}, "D", m))`],
    ["inside an expression", v => `x = 1 + security(${tid(v)}, "D", m + 1)\nplot(x)`],
    ["a builtin call argument", v => `x = security(${tid(v)}, "D", sma(m, 2))\nplot(x)`],
    ["a user function argument", v => `plot(security(${tid(v)}, "D", f(m)))`],
    ["nz(m[1])", v => `plot(security(${tid(v)}, "D", nz(m[1])))`],
  ];
  describe.each([2, 3, 4])("v%i", (v) => {
    it.each(forms)("refuses %s with TradingView's text, at the statement start", (_n, body) => {
      const e = errors(head(v) + body(v) + "\n");
      expect(e.length).toBe(1);
      expect(e[0].message).toContain(text(v));
      expect(e[0].message).not.toContain("'m'");
      expect(e[0].col).toBe(0);
    });
    it("reports the statement's line (line 6 here), not the security token's column", () => {
      const e = errors(head(v) + `s = 1 + security(${tid(v)}, "D", m + 1)\nplot(s)\n`);
      expect([e[0].line, e[0].col]).toEqual([6, 0]);
    });
    it("a function's own mutable local still compiles", () => {
      const src = `//@version=${v}\nstudy("t")\nfm() =>\n    x = 0.0\n    x := close > open ? 1.0 : -1.0\n    x\nplot(security(${tid(v)}, "D", fm()))\n`;
      expect(errors(src)).toEqual([]);
    });
  });
  it("v4: a var never reassigned compiles", () => {
    expect(errors(`//@version=4\nstudy("t")\nvar float c = 0.0\nplot(security(syminfo.tickerid, "D", c))\n`)).toEqual([]);
  });
  it("v4: the tuple form and a reassigned var are refused with the v4 text", () => {
    const tuple = errors(`//@version=4\nstudy("t")\nm = 0.0\nm := close\n[a, b] = security(syminfo.tickerid, "D", [close, m])\nplot(a)\n`);
    expect(tuple[0].message).toContain(TV_V4);
    const v = errors(`//@version=4\nstudy("t")\nvar float c = 0.0\nc := c + 1\nplot(security(syminfo.tickerid, "D", c))\n`);
    expect(v[0].message).toContain(TV_V4);
  });
});

describe("(b) `var` in an imported library function is per call site (d8_lib2_v6)", () => {
  const lib = `//@version=6\nlibrary("L")\nexport cnt(int step) =>\n    var int c = 0\n    c += step\n    c\n`;
  it.each([5, 6])("v%i: two call sites each count bar_index + 1", (v) => {
    const src = `//@version=${v}\nindicator("t")\nimport me/L/1 as L\na = L.cnt(1)\nb = L.cnt(1)\nplot(a, "a")\nplot(b, "b")\n`;
    const s = new Session();
    expect(s.compile(src, { libraries: { "me/L/1": lib } } as any).errors).toEqual([]);
    const bars = Array.from({ length: 8 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
    const r: any = s.runHistory(bars);
    const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value);
    expect(col("a")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(col("b")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("(c) N3: dead reads of a field of an na object run, v5 and v6", () => {
  const TEXT = "Cannot access the 'P.v' field of an undefined object. The object is 'na'.";
  const bars = Array.from({ length: 20 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1 }));
  const run = (v: number, body: string): any => {
    const s = new Session();
    const c: any = s.compile(`//@version=${v}\nindicator("t")\ntype P\n    float v = 1\nvar P p = na\n${body}\n`);
    if (c.errors.length) return c;
    return s.runHistory(bars);
  };
  const close = (r: any) => r.series.find((p: any) => p.title === "c").data.map((d: any) => d?.value);
  describe.each([5, 6])("v%i", (v) => {
    it.each([
      ["a dead read (n3_deadread)", "x = p.v"],
      ["a dead chain (n3_deadchain)", "x = p.v\ny = x + 1"],
      ["a field write inside an if (n3_deadif)", "if bar_index > 10\n    p.v := 5"],
    ])("%s runs", (_n, stmt) => {
      const r = run(v, `${stmt}\nplot(close, "c")`);
      expect(r.errors).toEqual([]);
      expect(close(r)[3]).toBe(103);
    });
    it("a read that is used still raises on bar 0", () => {
      const r = run(v, `x = p.v\nplot(x, "c")`);
      expect(r.errors[0].message).toBe(TEXT);
      expect(r.errors[0].bar).toBe(0);
    });
    it("a chain whose end is used still raises", () => {
      const r = run(v, `x = p.v\ny = x + 1\nplot(y, "c")`);
      expect(r.errors[0].message).toBe(TEXT);
    });
    it("a write is a use once the object is read (n3_napuse)", () => {
      const r = run(v, `if bar_index > 10\n    p.v := 5\nplot(na(p) ? 1 : 0, "c")`);
      expect(r.errors[0].message).toBe(TEXT);
    });
  });
});

describe("(d) N5, v2: an int ternary into a non-series float variable", () => {
  const TEXT = "Variable `m` is already declared with float type.";
  const src = (pre: string, init: string, rhs: string) => `//@version=2\nstudy("t")\n${pre}m = ${init}\nm := ${rhs}\nplot(m)\n`;
  it("refuses int-variable branches (n5_ternv)", () => {
    const e = errors(src("i = 1\n", "0.0", "close > open ? i : -1"));
    expect(e[0].message).toContain(TEXT);
  });
  it("refuses a float initialiser that is a function returning a float literal (n5_initf)", () => {
    const e = errors(src("f() => 0.0\n", "f()", "close > open ? 1 : -1"));
    expect(e[0].message).toContain(TEXT);
  });
  it("still refuses a literal float initialiser with literal branches", () => {
    expect(errors(src("", "0.0", "close > open ? 1 : -1"))[0].message).toContain(TEXT);
    expect(errors(src("", "0.5", "close > open ? 1 : -1"))[0].message).toContain(TEXT);
  });
  it("accepts a series initialiser (n5_initser)", () => {
    expect(errors(src("", "close", "close > open ? 1 : -1"))).toEqual([]);
  });
  it.each(["i", "n", "1 + 2", "i + 1", "round(close)", "-1", "close > open ? 1.0 : -1", "f()"])("accepts the non-ternary or mixed `%s`", (rhs) => {
    expect(errors(src("i = 1\nf() => 1\n", "0.0", rhs))).toEqual([]);
  });
  it.each([3, 4])("v%i accepts all of them", (v) => {
    const s = `//@version=${v}\nstudy("t")\ni = 1\nm = 0.0\nm := close > open ? i : -1\nplot(m)\n`;
    expect(errors(s)).toEqual([]);
  });
});

describe("(e) time() with W / M timeframes and overnight sessions", () => {
  // 24x7 1h UTC data from Monday 2026-09-14 (the golden values of tw_v1..v6); v1-v4 mask weekdays.
  const t0 = Date.UTC(2026, 8, 14);
  const N = 24 * 60;
  const bars = Array.from({ length: N }, (_, i) => ({ time: t0 + i * 3600e3, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  const calls = {
    tW: 'time("W", "0930-1100")', tM: 'time("M", "0930-1100")', tDo: 'time("D", "1700-0900")',
    tWo: 'time("W", "1700-0900")', tDo2: 'time("D", "2200-0200")', t60o: 'time("60", "1700-0900")', tD24: 'time("D", "0000-0000")',
  } as const;
  const runAll = (v: number): Record<string, Array<number | null>> => {
    const body = Object.entries(calls).map(([k, e]) => `plot(${e}, "${k}")`).join("\n");
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", timezone: "Etc/UTC" } as any);
    const c: any = s.compile(`//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    const out: Record<string, Array<number | null>> = {};
    for (const k of Object.keys(calls)) out[k] = r.series.find((p: any) => p.title === k).data.map((d: any) => (d?.value == null || Number.isNaN(d.value) ? null : d.value));
    return out;
  };
  const at = (day: number, h: number, m = 0) => Date.UTC(2026, 8, day, h, m);
  const idx = (day: number, h: number) => (at(day, h) - t0) / 3600e3;

  describe.each([5, 6])("v%i", (v) => {
    const o = runAll(v);
    it('time("W", "0930-1100") is Mon 09-14 09:30 until Mon 09-21 10:00 (never na)', () => {
      expect(o.tW[idx(14, 10)]).toBe(at(14, 9, 30));
      expect(o.tW[idx(21, 9)]).toBe(at(14, 9, 30));
      expect(o.tW[idx(21, 10)]).toBe(at(21, 9, 30));
      expect(o.tW.every(x => x !== null)).toBe(true);
      expect(o.tW[idx(14, 9)]).toBe(at(7, 9, 30));
    });
    it('time("M", "0930-1100") is 09-01 09:30 across September, the month does not roll before the 10-01 10:00 bar', () => {
      expect(o.tM[0]).toBe(at(1, 9, 30));
      expect(o.tM[idx(30, 23)]).toBe(at(1, 9, 30));
      expect(o.tM[(Date.UTC(2026, 9, 1, 9) - t0) / 3600e3]).toBe(at(1, 9, 30));
      expect(o.tM[(Date.UTC(2026, 9, 1, 10) - t0) / 3600e3]).toBe(Date.UTC(2026, 9, 1, 9, 30));
    });
    it('time("D", "1700-0900") returns the session open, na from 09:00 to 16:00', () => {
      expect(o.tDo[idx(15, 7)]).toBe(at(14, 17));
      expect(o.tDo[idx(15, 9)]).toBeNull();
      expect(o.tDo[idx(15, 16)]).toBeNull();
      expect(o.tDo[idx(15, 17)]).toBe(at(15, 17));
      expect(o.tDo[idx(16, 0)]).toBe(at(15, 17));
    });
    it('time("W", "1700-0900") is Sun 09-13 17:00 until the Sun 09-20 17:00 bar', () => {
      expect(o.tWo[0]).toBe(at(13, 17));
      expect(o.tWo[idx(20, 16)]).toBe(at(13, 17));
      expect(o.tWo[idx(20, 17)]).toBe(at(20, 17));
    });
    it('time("D", "2200-0200") on 09-18 01:00 is 09-17 22:00', () => {
      expect(o.tDo2[idx(18, 1)]).toBe(at(17, 22));
    });
    it("the plain, 60-minute and all-day forms are unchanged", () => {
      expect(o.t60o[idx(15, 7)]).toBe(at(15, 7));
      expect(o.t60o[idx(15, 12)]).toBeNull();
      expect(o.tD24[idx(19, 5)]).toBe(at(19, 0));
    });
  });
  describe.each([1, 2, 3, 4])("v%i (weekdays only)", (v) => {
    const o = runAll(v);
    it("Monday's overnight session opens Sunday 17:00, and Friday's evening belongs to Saturday (na)", () => {
      expect(o.tDo[idx(20, 17)]).toBe(at(20, 17));
      expect(o.tDo[idx(18, 17)]).toBeNull();
      expect(o.tDo[idx(19, 3)]).toBeNull();
    });
    it("the week rolls at Sunday 17:00 and 0930-1100 holds Monday's open", () => {
      expect(o.tWo[idx(20, 16)]).toBe(at(13, 17));
      expect(o.tWo[idx(20, 17)]).toBe(at(20, 17));
      expect(o.tW[idx(21, 10)]).toBe(at(21, 9, 30));
      expect(o.tW[idx(21, 9)]).toBe(at(14, 9, 30));
    });
    it("0000-0000 is the whole day, Friday included", () => {
      expect(o.tD24[idx(18, 3)]).toBe(at(18, 0));
    });
  });
});
