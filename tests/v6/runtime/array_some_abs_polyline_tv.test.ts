/**
 * `array.some`, `array.every`, `array.abs` and `polyline.new(na)`, against
 * TradingView (BINANCE:SOLUSDT 4h, owner's probe scripts, 2026-12-03).
 *
 * Evidence covers v5 and v6 only; v4 was not probed, so these names stay
 * refused there (renames5.ts V5_ONLY_NAMES).
 *
 *   some / every   bool arrays only (`array.some(array.from(0.0, 1.0))` is a
 *                  v6 compile error). [t,f,t] some=true every=false;
 *                  [t,t] true/true; EMPTY bool array some=false AND
 *                  every=false (not vacuously true); [f,f] some=false.
 *                  Method forms `b.some()` / `b.every()` work.
 *   abs            returns a NEW array; the source is unchanged; na stays na.
 *                  [-1.5, 2.0, -3.0, na] -> [1.5, 2.0, 3.0, na], size 4,
 *                  source get(0) still -1.5. An int array stays usable:
 *                  array.abs(array.from(-2, 5)).get(0) == 2.
 *   polyline.new   `chart.point[] pts = na` then `polyline.new(pts)` on the
 *                  last bar runs, creating ONE polyline with no points.
 */
import { runScript } from "../../../runtime/v1/session";
import { describe, it, expect } from "vitest";
import { compileScript, transpile } from "../../../transpiler/common";
import { compile as compile5, Context as Context5 } from "../../../runtime/v5";
import { compile as compile6, Context as Context6 } from "../../../runtime/v6";

function run(version: 5 | 6, body: string, bars = 3) {
  const src = `//@version=${version}\nindicator("t")\n${body}\n`;
  const { js, profile } = compileScript(src);
  const [Ctx, comp] = version === 6 ? [Context6, compile6] : [Context5, compile5];
  const ctx = new (Ctx as any)(profile);
  const exec = (comp as any)(js.replace(/\blet\b/g, "var "), ctx, Object.create(null));
  for (let i = 0; i < bars; i++) {
    ctx.setBar(i * 86400000, 10, 12, 9, 11, 100);
    exec();
    ctx.finalizeBar();
  }
  return ctx;
}

const get = (ctx: any, name: string) => ctx.vars.get("opsv2_" + name)?.valueOf();
const once = (version: 5 | 6, body: string, name: string) => get(run(version, body, 1), name);

describe.each([5, 6] as const)("array.some / array.every at v%i", version => {
  it("[true, false, true]: some true, every false", () => {
    const body = "a = array.from(true, false, true)\ns = array.some(a)\ne = array.every(a)";
    expect(once(version, body, "s")).toBe(true);
    expect(once(version, body, "e")).toBe(false);
  });

  it("[true, true]: some true, every true", () => {
    const body = "b = array.from(true, true)\ns = array.some(b)\ne = array.every(b)";
    expect(once(version, body, "s")).toBe(true);
    expect(once(version, body, "e")).toBe(true);
  });

  it("an EMPTY bool array: some false and every false", () => {
    const body = "c = array.new<bool>()\ns = array.some(c)\ne = array.every(c)";
    expect(once(version, body, "s")).toBe(false);
    expect(once(version, body, "e")).toBe(false);
  });

  it("[false, false]: some false", () => {
    expect(once(version, "d = array.from(false, false)\ns = array.some(d)", "s")).toBe(false);
  });

  it("method forms b.some() and b.every()", () => {
    const body = "a = array.from(true, false)\ns = a.some()\ne = a.every()";
    expect(once(version, body, "s")).toBe(true);
    expect(once(version, body, "e")).toBe(false);
  });

  it("a float array is a compile error", () => {
    expect(() => transpile(`//@version=${version}\nindicator("t")\nx = array.some(array.from(0.0, 1.0))\n`))
      .toThrow(/array\.some.*array<float>.*array<bool>/);
    expect(() => transpile(`//@version=${version}\nindicator("t")\narray<float> f = array.new<float>()\nx = array.every(f)\n`))
      .toThrow(/array\.every.*array<float>.*array<bool>/);
    expect(() => transpile(`//@version=${version}\nindicator("t")\nf = array.from(0.0, 1.0)\nx = f.some()\n`))
      .toThrow(/array\.some.*array<float>.*array<bool>/);
  });

  it("a non-bool array whose type cannot be read off the source still fails at run time", () => {
    const body = "f() => array.from(1.0, 2.0)\nx = array.some(f())";
    expect(() => run(version, body, 1)).toThrow(/array\.some/);
  });
});

describe("array.some / array.every are not v4", () => {
  it("v4 refuses them", () => {
    expect(() => transpile('//@version=4\nstudy("t")\nx = array.some(array.from(true))\n')).toThrow();
    expect(() => transpile('//@version=4\nstudy("t")\nx = array.abs(array.from(1.0))\n')).toThrow();
  });
});

describe.each([5, 6] as const)("array.abs at v%i", version => {
  const body =
    "a = array.from(-1.5, 2.0, -3.0, na)\n" +
    "b = array.abs(a)\n" +
    "sz = b.size()\n" +
    "b0 = b.get(0)\nb1 = b.get(1)\nb2 = b.get(2)\nb3 = b.get(3)\n" +
    "a0 = a.get(0)\nsame = a == b\n";

  it("returns |x| per element, na stays na, size 4", () => {
    const ctx = run(version, body, 1);
    expect(get(ctx, "sz")).toBe(4);
    expect(get(ctx, "b0")).toBe(1.5);
    expect(get(ctx, "b1")).toBe(2);
    expect(get(ctx, "b2")).toBe(3);
    expect(Number.isNaN(get(ctx, "b3"))).toBe(true);
  });

  it("returns a NEW array: the source still holds -1.5", () => {
    const ctx = run(version, body, 1);
    expect(get(ctx, "a0")).toBe(-1.5);
    expect(get(ctx, "same")).toBe(false);
  });

  it("method form a.abs()", () => {
    const ctx = run(version, "a = array.from(-1.5, 2.0)\nb = a.abs()\nb0 = b.get(0)\na0 = a.get(0)", 1);
    expect(get(ctx, "b0")).toBe(1.5);
    expect(get(ctx, "a0")).toBe(-1.5);
  });

  it("an int array: array.abs(array.from(-2, 5)).get(0) == 2", () => {
    expect(once(version, "x = array.abs(array.from(-2, 5)).get(0)\ny = array.abs(array.from(-2, 5)).get(1)", "x")).toBe(2);
    expect(once(version, "y = array.abs(array.from(-2, 5)).get(1)", "y")).toBe(5);
  });
});

describe.each([5, 6] as const)("polyline.new(na) at v%i", version => {
  const candles = Array.from({ length: 5 }, (_, i) => ({
    time: Date.UTC(2024, 0, 1) + i * 14_400_000, open: 100, high: 102, low: 98, close: 100, volume: 1,
  }));
  const go = (extra = "") => runScript(
    `//@version=${version}\nindicator("t", overlay = true)\n` +
    "chart.point[] pts = na\nif barstate.islast\n    polyline.new(pts)\n" + extra,
    { candles },
  );

  it("does not throw and creates one polyline with no points", () => {
    const polylines = go().drawings.filter((d: any) => d.kind === "polyline");
    expect(polylines.length).toBe(1);
    expect((polylines[0] as any).props.points).toEqual([]);
  });

  it("is counted like any other polyline: polyline.all() holds it", () => {
    const r = go("var int n = 0\nif barstate.islast\n    n := polyline.all.size()\nplot(n)\n");
    expect(r.series[0].data.at(-1)).toMatchObject({ value: 1 });
  });
});
