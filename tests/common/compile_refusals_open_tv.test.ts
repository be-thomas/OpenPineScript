/**
 * Compile errors TradingView raises that the engine let through (vprobe-open-2026-12; captures b4-out, b5-out, b1-out):
 *  - N1, v2-v4: a security() expression that calls a function reading a `:=` global (e5_mutf2_v2/v3, e5_mutf_v4);
 *    v2 also refuses the direct form (e5_mutd2_v2). A function's own mutable local is fine (e5_mutloc_v2..v4).
 *  - N2, v6: `(p.v)[1]` (b9_hfna_v6, "syntax error marker").
 *  - N5, v2: `m = 0.0` then `m := close > open ? 1 : -1` (ra_tern_v2, e5_mutd_v2); an int literal (ra_int_v2) and v3/v4 compile.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const messages = (src: string): string[] => new Session().compile(src).errors.map((e: any) => e.message);
const tid = (v: number) => (v >= 4 ? "syminfo.tickerid" : "tickerid");

describe("N1: a mutable global reached through a function in security()", () => {
  const TV_V23 = "Cannot use mutable variable as an argument for security function!";
  const TV_V4 = "Cannot use a mutable variable as an argument of the security function.";
  const fnForm = (v: number) => `//@version=${v}\nstudy("t")\nm = 0.0\nm := close > open ? 1.0 : -1.0\nfm() => m\nplot(security(${tid(v)}, "D", fm()), "x")\n`;
  it.each([[2, TV_V23], [3, TV_V23], [4, TV_V4]] as const)("v%i refuses the function form with TradingView's text", (v, text) => {
    expect(messages(fnForm(v)).join("\n")).toContain(text);
  });
  it("also through a second function", () => {
    const src = `//@version=3\nstudy("t")\nm = 0.0\nm := close > open ? 1.0 : -1.0\nfm() => m\nfm2() => fm() + 1\nplot(security(tickerid, "D", fm2()), "x")\n`;
    expect(messages(src).join("\n")).toContain(TV_V23);
  });
  it("v2 refuses the direct form too", () => {
    const src = `//@version=2\nstudy("t")\nm = 0.0\nm := close > open ? 1.0 : -1.0\nplot(security(tickerid, "D", m), "x")\n`;
    expect(messages(src).join("\n")).toContain(TV_V23);
  });
  it.each([2, 3, 4])("v%i: a function's own mutable local is allowed (e5_mutloc)", (v) => {
    const src = `//@version=${v}\nstudy("t")\nfm() =>\n    x = 0.0\n    x := close > open ? 1.0 : -1.0\n    x\nplot(security(${tid(v)}, "D", fm()), "x")\n`;
    expect(messages(src)).toEqual([]);
  });
  it("v5 and v6 accept the function form (e5_fn_v5/v6)", () => {
    for (const v of [5, 6]) {
      const src = `//@version=${v}\nindicator("t")\nvar int cnt = 0\ncnt += 1\nfc() => cnt\nplot(request.security(syminfo.tickerid, "D", fc()), "x")\n`;
      expect(messages(src), `v${v}`).toEqual([]);
    }
  });
});

describe("N2: (p.v)[1] is a syntax error at v6", () => {
  const body = (v: number, expr: string) => `//@version=${v}\nindicator("t")\ntype P\n    float v = 1\nP p = P.new(bar_index)\nplot(${expr}, "x")\n`;
  it("v6 refuses it", () => {
    expect(messages(body(6, "(p.v)[1]")).join("\n")).toMatch(/syntax error/);
  });
  it("v6 still accepts (p[1]).v, and v5 accepts (p.v)[1]", () => {
    expect(messages(body(6, "na(p[1]) ? na : (p[1]).v"))).toEqual([]);
    expect(messages(body(5, "(p.v)[1]"))).toEqual([]);
  });
});

describe("N5: v2 refuses an int ternary assigned to a float variable", () => {
  const src = (v: number, rhs: string) => `//@version=${v}\nstudy("t")\nm = 0.0\nm := ${rhs}\nplot(m, "m")\n`;
  it("v2: Variable `m` is already declared with float type.", () => {
    expect(messages(src(2, "close > open ? 1 : -1")).join("\n")).toContain("Variable `m` is already declared with float type.");
  });
  it("v2 accepts an int literal and a float ternary", () => {
    expect(messages(src(2, "1"))).toEqual([]);
    expect(messages(src(2, "close > open ? 1.0 : -1.0"))).toEqual([]);
  });
  it.each([3, 4])("v%i accepts both", (v) => {
    expect(messages(src(v, "close > open ? 1 : -1"))).toEqual([]);
    expect(messages(src(v, "1"))).toEqual([]);
  });
});
