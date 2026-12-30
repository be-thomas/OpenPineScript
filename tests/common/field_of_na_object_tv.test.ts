/**
 * Reading or writing a field of an na object is RE10041 on TradingView (v5, v6):
 * "Error on bar N: Cannot access the 'P.v' field of an undefined object. The object is 'na'."
 * Synthetic scripts; the expectations come from the TradingView captures b1-out/*b9_* (probes
 * b9_*.pine) in dev-docs/tv-parity/_probes/vprobe-open-2026-12/.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 40 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));
const TEXT = "Cannot access the 'P.v' field of an undefined object. The object is 'na'.";

function run(v: number, body: string): any {
  const s = new Session();
  const c: any = s.compile(`//@version=${v}\nindicator("t")\ntype P\n    float v = 1\n${body}\n`);
  if (c.errors.length) return c;
  return s.runHistory(bars);
}
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const fails = (r: any, bar: number, text = TEXT) => {
  expect(r.errors.length).toBeGreaterThan(0);
  expect(r.errors[0].message).toBe(text);
  expect(r.errors[0].bar).toBe(bar);
};

describe.each([5, 6])("RE10041, v%i", (v) => {
  it("a global na object: plot(p.v) stops on bar 0 (b9_glob)", () => {
    fails(run(v, "var P p = na\nif bar_index > 3\n    p := P.new(close)\nplot(p.v, \"pv\")"), 0);
  });
  it("na only on bar 30: the error is on bar 30 (b9_late)", () => {
    fails(run(v, "P p = bar_index == 30 ? na : P.new(close)\nplot(p.v, \"pv\")"), 30);
  });
  it("an object read from history on bar 0 is na (b9_histobj)", () => {
    fails(run(v, "P p = P.new(bar_index)\nP q = p[3]\nplot(q.v, \"qv\")"), 0);
  });
  it("a nested na object, a method, a function, an array element, a log (b9_nested/method/fn/array/log)", () => {
    fails(run(v, "type Q\n    P p\nq = Q.new()\nplot(q.p.v, \"x\")"), 0);
    fails(run(v, "method get(P this) => this.v\nvar P p = na\nplot(p.get(), \"x\")"), 0);
    fails(run(v, "f(P x) => x.v * 2\nvar P p = na\nplot(f(p), \"x\")"), 0);
    fails(run(v, "a = array.new<P>(1)\nplot(a.get(0).v, \"x\")"), 0);
    fails(run(v, "var P p = na\nlog.info(\"x={0}\", p.v)\nplot(close, \"x\")"), 0);
  });
  it("a write or compound write through na is the same error (b9_assign2)", () => {
    fails(run(v, "var P p = na\np.v := 5\nplot(na(p) ? 1 : 0, \"x\")"), 0);
    fails(run(v, "P q = na\nq.v += 1\nplot(na(q) ? 1 : 0, \"x\")"), 0);
  });
  it("a write nothing else names is dropped, so it runs (b9_assign, N3)", () => {
    const r = run(v, "var P p = na\np.v := 5\nplot(close, \"c\")");
    expect(r.errors).toEqual([]);
    expect(col(r, "c")[3]).toBe(103);
  });
  it("a ternary guard is lazy (b9_tern)", () => {
    const r = run(v, "P p = bar_index % 3 == 0 ? na : P.new(close)\nplot(na(p) ? -1 : p.v, \"g\")");
    expect(r.errors).toEqual([]);
    expect(col(r, "g").slice(0, 4)).toEqual([-1, 101, 102, -1]);
  });
  it("a read inside an if that never runs is fine (b9_cond)", () => {
    const r = run(v, "var P p = na\nfloat x = 0\nif bar_index > 1000000\n    x := p.v\nplot(x, \"x\")");
    expect(r.errors).toEqual([]);
  });
  it("p.v[3] reads the field n bars back, na before bar 3 (b9_histfield, v5 only: v6 refuses)", () => {
    const body = "P p = P.new(bar_index)\nplot(p.v[3], \"pv3\")";
    if (v === 6) { expect(run(v, body).errors.length).toBeGreaterThan(0); return; }
    const r = run(v, body);
    expect(r.errors).toEqual([]);
    expect(col(r, "pv3").slice(0, 6)).toEqual([NaN, NaN, NaN, 0, 1, 2]);
  });
});

describe("RE10041, v5 and v6 differ on `and`", () => {
  const body = "P p = bar_index % 3 == 0 ? na : P.new(close)\nplot(not na(p) and p.v > 0 ? 1 : 0, \"a\")";
  it("v5 evaluates both sides: error on bar 0 (b9_and_v5)", () => { fails(run(5, body), 0); });
  it("v6 short-circuits: no error (b9_and_v6)", () => {
    const r = run(6, body);
    expect(r.errors).toEqual([]);
    expect(col(r, "a").slice(0, 4)).toEqual([0, 1, 1, 0]);
  });
});

describe("v5: p.v[n] checks the current object only (b9_hfna_v5)", () => {
  it("the current object na is an error on bar 0", () => {
    fails(run(5, "P p = bar_index % 2 == 0 ? na : P.new(bar_index)\nplot(p.v[1], \"pv1\")"), 0);
  });
  it("a past object that is na is na, not an error", () => {
    const r = run(5, "P p = bar_index == 5 ? na : P.new(bar_index)\nplot(bar_index == 5 ? 0.0 : p.v[1], \"pv1\")");
    expect(r.errors).toEqual([]);
    expect(col(r, "pv1").slice(3, 8)).toEqual([2, 3, 0, NaN, 6]);
  });
});
