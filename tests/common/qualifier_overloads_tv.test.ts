/**
 * Overloads that differ only in a parameter's qualifier (v5, v6). TradingView compiles both in either
 * order and a call picks by its argument's qualifier: a literal (const) or `input.*` (simple) argument takes
 * the `simple` overload, a series argument the unqualified one (vprobe-open-2026-12 d8_fn, d8_meth,
 * d8_rev, d8_strrecv2: functions 3 / 3 / 102, methods 2 / 2 / 101, string receiver 4 / 3 / 101).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 12 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

function run(v: number, body: string): any {
  const s = new Session();
  const c: any = s.compile(`//@version=${v}\nindicator("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value);

describe.each([5, 6])("qualifier-only overloads, v%i", (v) => {
  const FN = [
    "g(simple float x) => x + 1\ng(float x) => x + 100",
    "g(float x) => x + 100\ng(simple float x) => x + 1",
  ];
  it.each(FN)("functions, either order (d8_fn): %s", (decl) => {
    const r = run(v, `${decl}
plot(g(2.0), "const")
plot(g(input.float(2.0, "si")), "simple")
plot(g(close * 0 + 2), "series")`);
    expect([col(r, "const")[3], col(r, "simple")[3], col(r, "series")[3]]).toEqual([3, 3, 102]);
  });

  const METH = [
    "method m(Foo this, simple string s) => this.v + 1\nmethod m(Foo this, string s) => this.v + 100",
    "method m(Foo this, string s) => this.v + 100\nmethod m(Foo this, simple string s) => this.v + 1",
  ];
  it.each(METH)("methods, either order (d8_meth, d8_rev): %s", (decl) => {
    const r = run(v, `type Foo
    float v = 1
${decl}
o = Foo.new()
si = input.string("x", "si")
plot(o.m("abc"), "const")
plot(o.m(si), "simple")
plot(o.m(str.tostring(bar_index)), "series")`);
    expect([col(r, "const")[3], col(r, "simple")[3], col(r, "series")[3]]).toEqual([2, 2, 101]);
  });

  it("a string receiver (d8_strrecv2)", () => {
    const r = run(v, `method ann(simple string this) => str.length(this) + 1
method ann(string this) => str.length(this) + 100
si = input.string("xy", "si")
ser = str.tostring(bar_index % 10)
plot("abc".ann(), "const")
plot(si.ann(), "simple")
plot(ser.ann(), "series")
plot(str.tostring(bar_index % 10).ann(), "chained")`);
    expect([col(r, "const")[3], col(r, "simple")[3], col(r, "series")[3], col(r, "chained")[3]]).toEqual([4, 3, 101, 101]);
  });
});
