/**
 * An untyped helper's `this.object.delete()` called with a UDT whose `line object` field is na (TradingView, v5, v6):
 * the receiver `this.object` has no known type, so the call reaches the built-in `line.delete(na)`, a no-op, and not the
 * first user overload `method delete(Poly this)` (whose field read through na is RE10041). A receiver TYPED as a UDT
 * that is na still raises RE10041.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 5 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + i, volume: 1,
}));

function run(v: number, body: string): any {
  const s = new Session();
  const c: any = s.compile(`//@version=${v}\nindicator("p2", overlay = true)\n${body}\n`);
  if (c.errors.length) return c;
  return s.runHistory(bars);
}

const TYPES = `type Poly
    polyline object
type Seg
    line object
method delete(Poly this) =>
    this.object.delete()
    this
`;

describe.each([5, 6])("v%i method overloads on an na drawing field", (v) => {
  it("an untyped helper deleting an na line field is a no-op", () => {
    const r = run(v, `${TYPES}delObj(this) =>
    this.object.delete()
    this
method delete(Seg this) =>
    delObj(this)
s = Seg.new()
s.delete()
plot(close, "c")`);
    expect(r.errors).toEqual([]);
    expect(r.series.find((p: any) => p.title === "c").data.length).toBe(bars.length);
  });

  it("a typed na receiver still raises RE10041", () => {
    const r = run(v, `${TYPES}Poly p = na
p.delete()
plot(close, "c")`);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0].message).toBe("Cannot access the 'Poly.object' field of an undefined object. The object is 'na'.");
  });
});
