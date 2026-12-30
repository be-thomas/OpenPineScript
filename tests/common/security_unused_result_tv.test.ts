/**
 * TradingView drops a security() call whose result is never used, so its arguments are not checked: with a timeframe
 * it rejects (RE10061 "Invalid value of the 'timeframe' argument"), `x = security(tickerid, '4h', close)` with `x`
 * never read loads without error (v3 and v5 probes; v2 to v6 here), where the same call plotted raises it.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 6 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));
const TEXT = "Invalid value of the 'timeframe' argument ('4h') in the 'security' function.";

function run(v: number, body: string): any {
  const s = new Session();
  const head = v <= 4 ? `//@version=${v}\nstudy("t")` : `//@version=${v}\nindicator("t")`;
  const c: any = s.compile(`${head}\n${body}\n`);
  if (c.errors.length) return c;
  return s.runHistory(bars);
}
const tid = (v: number) => (v >= 4 ? "syminfo.tickerid" : "tickerid");
const call = (v: number, tf = "'4h'", extra = "") =>
  `${v >= 5 ? "request.security" : "security"}(${tid(v)}, ${tf}, close${extra})`;

describe.each([2, 3, 4, 5, 6])("v%i security with a timeframe TradingView rejects", (v) => {
  it("an unread variable: loads and runs", () => {
    const r = run(v, `x = ${call(v)}\nplot(close)`);
    expect(r.errors).toEqual([]);
  });

  it("a bare statement: loads and runs", () => {
    const r = run(v, `${call(v)}\nplot(close)`);
    expect(r.errors).toEqual([]);
  });

  it("an unread variable with keyword arguments: loads and runs", () => {
    const r = run(v, `x = ${call(v, "'4h'", ", lookahead = barmerge.lookahead_on")}\nplot(close)`);
    expect(r.errors).toEqual([]);
  });

  it("the same call plotted is RE10061", () => {
    const r = run(v, `x = ${call(v)}\nplot(x)`);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0].message).toBe(TEXT);
  });

  it("a call used in an expression is RE10061", () => {
    const r = run(v, `plot(${call(v)})`);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0].message).toBe(TEXT);
  });

  it("a variable read anywhere else is treated as used", () => {
    const r = run(v, `x = ${call(v)}\ny = x + 1\nplot(close)`);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0].message).toBe(TEXT);
  });

  it("a valid timeframe still works when unread", () => {
    const r = run(v, `x = ${call(v, "'D'")}\nplot(close)`);
    expect(r.errors).toEqual([]);
  });
});
