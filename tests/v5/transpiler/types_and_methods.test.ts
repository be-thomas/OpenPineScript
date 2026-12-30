/**
 * v5 user-defined types and methods.
 *
 * ── What makes this hard, and what these tests pin ──────────────────────────
 *
 * Before v5 a dotted name could only be one thing: a built-in namespace member.
 * UDTs make `p.x` ambiguous with `strategy.long`, and the rule that separates
 * them — a namespace always wins, otherwise the root must be a name the script
 * binds — is the load-bearing decision in the whole feature. Half these cases
 * exist to hold that rule still.
 *
 * The other half are about IDENTITY. A UDT instance is a reference: assigning
 * it does not copy it, `copy()` copies one level, and a field written through
 * one binding is visible through the other. Getting that wrong produces a
 * script that looks like it accumulates state and does not.
 */
import { describe, it, expect } from "vitest";
import { compileScript } from "../../../transpiler/common";
import { HEAD, build, series, value } from "../helpers";

const POINT = [
  "type Point",
  "    float x",
  "    float y = 0.0",
  "    string tag = \"p\"",
  "",
].join("\n");

describe("declaring and constructing a type", () => {
  it("positional construction fills fields in declaration order", () => {
    expect(value(HEAD + POINT + "p = Point.new(3.0, 4.0)\nv = p.x\n", "v")).toBe(3);
    expect(value(HEAD + POINT + "p = Point.new(3.0, 4.0)\nv = p.y\n", "v")).toBe(4);
  });

  it("an omitted field takes its declared default", () => {
    expect(value(HEAD + POINT + "p = Point.new(3.0)\nv = p.y\n", "v")).toBe(0);
    expect(value(HEAD + POINT + "p = Point.new(3.0)\nv = p.tag\n", "v")).toBe("p");
  });

  it("a field with no default is na", () => {
    const src = HEAD + "type Bare\n    float a\n\nb = Bare.new()\nv = b.a\n";
    expect(Number.isNaN(value(src, "v"))).toBe(true);
  });

  it("keyword construction names its fields", () => {
    expect(value(HEAD + POINT + "p = Point.new(y = 9.0)\nv = p.y\n", "v")).toBe(9);
  });

  it("positional and keyword arguments mix", () => {
    const src = HEAD + POINT + "p = Point.new(1.0, tag = \"z\")\nv = p.tag\n";
    expect(value(src, "v")).toBe("z");
  });

  it("too many positional arguments are refused", () => {
    expect(() => compileScript(HEAD + POINT + "p = Point.new(1.0, 2.0, \"a\", 4)\n"))
      .toThrow(/'Point\.new' takes 3 field\(s\), but 4 positional argument\(s\)/);
  });

  it("an unknown field name is refused, and the message lists the real ones", () => {
    expect(() => compileScript(HEAD + POINT + "p = Point.new(z = 1.0)\n"))
      .toThrow(/'Point' has no field 'z'\. Its fields are: x, y, tag/);
  });

  it("one field given twice is refused", () => {
    expect(() => compileScript(HEAD + POINT + "p = Point.new(1.0, x = 2.0)\n"))
      .toThrow(/got two values for field 'x'/);
  });

  it("a duplicated field declaration is refused", () => {
    expect(() => compileScript(HEAD + "type Dup\n    float a\n    int a\n\np = Dup.new()\n"))
      .toThrow(/declares the field 'a' twice/);
  });

  it("a type answers only new and copy", () => {
    expect(() => compileScript(HEAD + POINT + "p = Point.frobnicate(1)\n"))
      .toThrow(/'Point' is a type; it has no 'frobnicate'/);
  });

  it("each instance gets its OWN defaults, not a shared template", () => {
    // The factory re-evaluates every default per call. A shared template would
    // give every instance the same array.
    const src = HEAD + [
      "type Bag",
      "    float total = 0.0",
      "",
      "a = Bag.new()",
      "b = Bag.new()",
      "a.total := 5.0",
      "v = b.total",
    ].join("\n") + "\n";
    expect(value(src, "v")).toBe(0);
  });
});

describe("fields", () => {
  it("are read and written", () => {
    const src = HEAD + POINT + "p = Point.new(1.0)\np.x := 7.0\nv = p.x\n";
    expect(value(src, "v")).toBe(7);
  });

  // The field is `inner`, not `in`: `in` is on v5's reserved-word list, so no
  // real script could name a field that, and it became a keyword outright when
  // `for … in` landed.
  it("nest", () => {
    const src = HEAD + [
      "type Inner",
      "    float v",
      "type Outer",
      "    Inner inner",
      "",
      "o = Outer.new(Inner.new(4.0))",
      "r = o.inner.v",
    ].join("\n") + "\n";
    expect(value(src, "r")).toBe(4);
  });

  it("nest for WRITES too", () => {
    const src = HEAD + [
      "type Inner",
      "    float v",
      "type Outer",
      "    Inner inner",
      "",
      "o = Outer.new(Inner.new(4.0))",
      "o.inner.v := 11.0",
      "r = o.inner.v",
    ].join("\n") + "\n";
    expect(value(src, "r")).toBe(11);
  });

  it("a read through na is a runtime error, as on TradingView (RE10041)", () => {
    // TradingView, vprobe-open-2026-12 b9_glob_v5/v6: `var P p = na` then `plot(p.v)` stops on bar 0 with
    // "Cannot access the 'P.v' field of an undefined object. The object is 'na'." (it used to be na here).
    // The value must be used: an unused `v = p.x` is not evaluated on TradingView (n3_deadread_v5/v6, see
    // tests/common/open2_tv.test.ts).
    const src = HEAD + POINT + "Point p = na\nv = p.x\nplot(v)\n";
    expect(() => value(src, "v")).toThrow(/Cannot access the 'Point\.x' field of an undefined object\. The object is 'na'\./);
  });

  it("a WRITE through na is the same error", () => {
    const src = HEAD + POINT + "Point p = na\np.x := 1.0\nv = na(p)\n";
    expect(() => value(src, "v")).toThrow(/Cannot access the 'Point\.x' field of an undefined object\. The object is 'na'\./);
  });

  it("an instance is a REFERENCE — two names see one object", () => {
    const src = HEAD + POINT + "p = Point.new(1.0)\nq = p\nq.x := 42.0\nv = p.x\n";
    expect(value(src, "v")).toBe(42);
  });

  it("copy() breaks that, one level deep", () => {
    const src = HEAD + POINT + "p = Point.new(1.0)\nq = p.copy()\nq.x := 42.0\nv = p.x\n";
    expect(value(src, "v")).toBe(1);
  });

  it("Type.copy(obj) is the same thing, spelled as a function", () => {
    const src = HEAD + POINT + "p = Point.new(1.0)\nq = Point.copy(p)\nq.x := 42.0\nv = p.x\n";
    expect(value(src, "v")).toBe(1);
  });

  it("a `var` instance persists across bars", () => {
    const src = HEAD + [
      "type Counter",
      "    int n = 0",
      "",
      "var c = Counter.new()",
      "c.n := c.n + 1",
      "v = c.n",
    ].join("\n") + "\n";
    expect(series(src, "v", 3)).toEqual([1, 2, 3]);
  });
});

describe("a namespace always wins over a field", () => {
  it("strategy.long stays a namespace member", () => {
    // The rule that keeps UDTs from breaking every existing script.
    const src = '//@version=5\nstrategy("t")\nstrategy.entry("L", strategy.long)\n';
    expect(() => compileScript(src)).not.toThrow();
  });

  it("an unknown root is still an error, not a silent na", () => {
    // The pre-existing guard survives for exactly the case it was written for:
    // a typo. `synfo` is bound nowhere, so it cannot be a receiver.
    expect(() => compileScript(`${HEAD}x = synfo.timezone\n`))
      .toThrow(/'synfo' is not a namespace in Pine Script v5/);
  });
});

describe("methods", () => {
  const SHAPE = [
    "type Rect",
    "    float w",
    "    float h",
    "",
    "method area(Rect self) =>",
    "    self.w * self.h",
    "",
  ].join("\n");

  it("dispatch on the receiver", () => {
    expect(value(HEAD + SHAPE + "r = Rect.new(3.0, 4.0)\nv = r.area()\n", "v")).toBe(12);
  });

  it("are callable as ordinary functions — the same call, spelled differently", () => {
    expect(value(HEAD + SHAPE + "r = Rect.new(3.0, 4.0)\nv = area(r)\n", "v")).toBe(12);
  });

  it("take further arguments after the receiver", () => {
    const src = HEAD + SHAPE + [
      "method scaled(Rect self, float k) =>",
      "    self.w * self.h * k",
      "",
      "r = Rect.new(3.0, 4.0)",
      "v = r.scaled(2.0)",
    ].join("\n") + "\n";
    expect(value(src, "v")).toBe(24);
  });

  it("work on a BUILT-IN type as the receiver", () => {
    const src = HEAD + "method double(int self) =>\n    self * 2\n\nn = 21\nv = n.double()\n";
    expect(value(src, "v")).toBe(42);
  });

  it("a method with no parameters is refused — it has no receiver", () => {
    expect(() => compileScript(`${HEAD}method broken() =>\n    1\n`))
      .toThrow(/method 'broken' has no parameters/);
  });

  it("two methods of one name and one receiver TYPE are refused", () => {
    // Overloads are told apart by the receiver; two that share it are one
    // method written twice, and the second would silently win.
    const src = HEAD + [
      "method size(int self) =>",
      "    self",
      "method size(int self) =>",
      "    self * 2",
    ].join("\n") + "\n";
    expect(() => compileScript(src))
      .toThrow(/method 'size' is already defined for a 'int' receiver/);
  });
});

describe("built-in method-call syntax", () => {
  it("array methods", () => {
    const src = `${HEAD}a = array.new<float>(0)\na.push(2.5)\na.push(3.5)\nn = a.size()\nf = a.get(0)\n`;
    expect(value(src, "n")).toBe(2);
    expect(value(src, "f")).toBe(2.5);
  });

  it("map methods", () => {
    const src = `${HEAD}m = map.new<string, int>()\nm.put("k", 7)\nv = m.get("k")\nn = m.size()\n`;
    expect(value(src, "v")).toBe(7);
    expect(value(src, "n")).toBe(1);
  });

  it("matrix methods — and a matrix is told apart from a plain array", () => {
    // A matrix IS an array of arrays, so `m.get(0, 0)` and `a.get(0)` are
    // indistinguishable by shape. `matrix.new` marks its result; nothing else
    // could route these two calls differently.
    const src = `${HEAD}m = matrix.new<float>(2, 3, 1.0)\nr = m.rows()\nc = m.columns()\ng = m.get(1, 2)\n`;
    expect(value(src, "r")).toBe(2);
    expect(value(src, "c")).toBe(3);
    expect(value(src, "g")).toBe(1);
  });

  it("copy() means the right thing for each receiver", () => {
    const arr = `${HEAD}a = array.from(1, 2)\nb = a.copy()\narray.set(b, 0, 9)\nv = array.get(a, 0)\n`;
    expect(value(arr, "v")).toBe(1);

    const mat = `${HEAD}m = matrix.new<float>(2, 2, 1.0)\nn = m.copy()\nn.set(0, 0, 9.0)\nv = m.get(0, 0)\n`;
    expect(value(mat, "v")).toBe(1);
  });

  it("a method on a value with none is refused, naming the value's kind", () => {
    expect(() => value(`${HEAD}x = 5\nv = x.push(1)\n`, "v"))
      .toThrow(/cannot be called on this value/);
  });

  it("an unknown method on a real collection names the namespace", () => {
    expect(() => value(`${HEAD}a = array.from(1)\nv = a.frobnicate()\n`, "v"))
      .toThrow(/'array' has no method 'frobnicate'/);
  });
});

describe("typed declarations and parameters", () => {
  it("a type prefix on a declaration is accepted and ignored", () => {
    expect(value(`${HEAD}float x = 1.5\n`, "x")).toBe(1.5);
    expect(value(`${HEAD}array<float> a = array.new<float>(3)\nn = array.size(a)\n`, "n")).toBe(3);
  });

  it("typed function parameters", () => {
    expect(value(`${HEAD}f(float x, int n) =>\n    x * n\nv = f(2.0, 3)\n`, "v")).toBe(6);
  });

  it("default parameter values", () => {
    const src = `${HEAD}f(float x, float k = 10.0) =>\n    x * k\na = f(2.0)\nb = f(2.0, 3.0)\n`;
    expect(value(src, "a")).toBe(20);
    expect(value(src, "b")).toBe(6);
  });

  it("v4 has none of this — the declarations are a v5 addition", () => {
    expect(() => compileScript('//@version=4\nstudy("t")\ntype P\n    float x\n'))
      .toThrow(/parsing failed/);
    expect(() => compileScript('//@version=4\nstudy("t")\nf(x, y = 2) =>\n    x\n'))
      .toThrow(/parsing failed/);
  });
});

describe("a `varip` field", () => {
  /**
   * SOURCING. The manual gives a UDT's shape as
   *
   *     [export ]type <UDT_identifier>
   *         [varip ][field_type ]<field_name>[ = <value>]
   *
   * so `varip` precedes the field's type, and the type is itself optional.
   * TradingView's "Objects using `varip` fields demo" is the example.
   *
   * ── What it does here, and what it does not ─────────────────────────────
   *
   * On TradingView `varip` exempts the field from the intra-bar rollback. An
   * object in this engine is a plain JavaScript object, held by reference and
   * not rolled back at all, so every field already behaves the way a `varip`
   * one does and the qualifier changes no result. It is parsed because
   * rejecting it took the whole script with it — a script that uses the word
   * once would not compile, and nothing about it was reported as a field.
   */
  it("is accepted on a field", () => {
    expect(() => compileScript(HEAD + "type Counter\n    int bars = 0\n    varip int ticks = 0\n" +
                           "var Counter c = Counter.new()\nx = c.ticks\n")).not.toThrow();
  });

  it("the field still carries its default", () => {
    const src = HEAD + "type Counter\n    varip int ticks = 7\n" +
                "c = Counter.new()\nv = c.ticks\n";
    expect(value(src, "v")).toBe(7);
  });

  it("...and is still assignable", () => {
    const src = HEAD + "type Counter\n    varip int ticks = 0\n" +
                "c = Counter.new()\nc.ticks += 3\nv = c.ticks\n";
    expect(value(src, "v")).toBe(3);
  });

  it("a field may omit its type entirely", () => {
    // "[varip ][field_type ]<field_name>" — the type is optional in the
    // manual's own shape, with or without `varip`.
    expect(() => compileScript(HEAD + "type T\n    a = 1\n    varip b = 2\n" +
                           "t = T.new()\nx = t.a\n")).not.toThrow();
  });
});

describe("a field holds the value it was given, not the series it came from", () => {
  // TradingView, checked with Pine Logs (dev-docs/tv-parity/_probes/na-drawings/parity-udt-fields.pine):
  // items pushed on bars 0..4 read back born=0..4, each with its own box, and
  // deleting the first item's box leaves the other four intact. Before the
  // fix every item read the CURRENT bar's values, so `box.delete(first.bx)`
  // deleted the newest box and the next `box.set_right` on it threw.
  const SRC = HEAD + [
    "type Item",
    "    box   bx",
    "    int   born",
    "    float top",
    "var array<Item> items = array.new<Item>()",
    "var int firstBorn = -1",
    "var int nextBorn = -1",
    "var string borns = ''",
    "var bool topsMatch = false",
    "if bar_index < 5",
    "    box   b = box.new(bar_index, high + bar_index, bar_index + 1, low)",
    "    float t = high + bar_index",
    "    items.push(Item.new(b, bar_index, t))",
    "if bar_index == 5",
    "    topsMatch := true",
    "    for i = 0 to items.size() - 1",
    "        Item it = items.get(i)",
    "        borns := borns + str.tostring(it.born)",
    "        topsMatch := topsMatch and it.top == box.get_top(it.bx) and it.top == 12 + it.born",
    "    Item first = items.shift()",
    "    box.delete(first.bx)",
    "    firstBorn := first.born",
    "    nextBorn := items.get(0).born",
    "    for i = 0 to items.size() - 1",
    "        box.set_right(items.get(i).bx, bar_index)",
  ].join("\n") + "\n";

  it("each item keeps its own bar's values", () => {
    expect(series(SRC, "borns", 6)[5]).toBe("01234");
    expect(series(SRC, "topsMatch", 6)[5]).toBe(true);
  });

  it("shift returns the oldest, and deleting its box leaves the others", () => {
    expect(series(SRC, "firstBorn", 6)[5]).toBe(0);
    expect(series(SRC, "nextBorn", 6)[5]).toBe(1);
  });

  it("a series passed to a field is stored as its value on that bar", () => {
    const src = HEAD + "type P\n    int b\nvar P first = na\nif bar_index == 0\n    first := P.new(bar_index)\nx = first.b\nplot(x)\n";
    expect(series(src, "x", 4)).toEqual([0, 0, 0, 0]);
  });
});
