/**
 * macd, dmi and tsi take "simple int" lengths. TradingView refuses a float there at compile time
 * (_probes/r4e8-2026-12: b1 on the chart, BINANCE:BTCUSDT 1h, and check/ from the compile endpoint for the v5/v6 texts):
 * - v5 and v6: a literal float or an `input.float` value in any length slot;
 * - v4: a literal float ("Cannot call 'dmi' with 'diLength'=literal float. The argument should be of type: integer").
 * A computed float (`len / 2` from input(25)) still compiles at v4 and is cut to its integer part
 * (ma_fractional_length_tv.test.ts).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

function errorsOf(src: string): string[] {
  const s = new Session();
  return (s.compile(src).errors ?? []).map((e: any) => String(e.message ?? e));
}
const head = (v: number) => (v >= 5 ? `//@version=${v}\nindicator("t")\n` : `//@version=${v}\nstudy("t")\n`);

describe("float lengths to macd, dmi, tsi at v5 and v6", () => {
  const cases: [string, string, string, string][] = [
    ["[m, s, h] = ta.macd(close, 12.5, 26, 9)\nplot(m)", "ta.macd", "fastlen", "12.5"],
    ["[m, s, h] = ta.macd(close, 12, 26, 9.5)\nplot(m)", "ta.macd", "siglen", "9.5"],
    ["[p, n, a] = ta.dmi(14.5, 14)\nplot(a)", "ta.dmi", "diLength", "14.5"],
    ["[p, n, a] = ta.dmi(14, 14.5)\nplot(a)", "ta.dmi", "adxSmoothing", "14.5"],
    ["plot(ta.tsi(close, 13.5, 25))", "ta.tsi", "short_length", "13.5"],
    ["plot(ta.tsi(close, 13, 25.5))", "ta.tsi", "long_length", "25.5"],
  ];
  it.each(cases)("v5: %s", (body, fn, arg, lit) => {
    const e = errorsOf(head(5) + body + "\n").join("\n");
    expect(e).toContain(`Cannot call '${fn}' with argument '${arg}'='${lit}'. An argument of 'literal float' type was used but a 'simple int' is expected.`);
  });
  it.each(cases)("v6: %s", (body, fn, arg, lit) => {
    const e = errorsOf(head(6) + body + "\n").join("\n");
    expect(e).toContain(`Cannot call "${fn}" with argument "${arg}"="${lit}". An argument of "literal float" type was used but a "simple int"  is expected.`);
  });
  it.each([5, 6])("an input.float length is refused at v%i", (v) => {
    const e = errorsOf(head(v) + `len = input.float(12.5, "len")\n[m, s, h] = ta.macd(close, len, 26, 9)\nplot(m)\n`).join("\n");
    expect(e).toContain(v === 5 ? "An argument of 'input float' type was used but a 'simple int' is expected." : `An argument of "input float" type was used`);
  });
  it.each([5, 6])("a typed `float len = input.float(...)` is refused too at v%i", (v) => {
    const e = errorsOf(head(v) + `float len = input.float(12.5, "len")\n[m, s, h] = ta.macd(close, len, 26, 9)\nplot(m)\n`).join("\n");
    expect(e).toContain(v === 5 ? "An argument of 'input float' type was used but a 'simple int' is expected." : `An argument of "input float" type was used`);
  });
  // An int computed from an input.float compiles: `fast = input.float(1, "mode") > 0 ? 12 : 8` (TradingView
  // BINANCE:BTCUSDT 1h, probes r4rev-2026-12 f_macd_v5, f_macd_v6: runs, m = ta.macd(close, 12, 26, 9)).
  it.each([5, 6])("an int computed from an input.float compiles at v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" } as any);
    expect(s.compile(head(v) + `fast = input.float(1, "mode") > 0 ? 12 : 8\n[m, s, h] = ta.macd(close, fast, 26, 9)\nplot(m, "m")\n[m2, s2, h2] = ta.macd(close, 12, 26, 9)\nplot(m2, "m2")\n`).errors ?? []).toEqual([]);
    const bars = Array.from({ length: 80 }, (_, i) => { const c = 100 + Math.sin(i / 6) * 4; return { time: Date.UTC(2026, 0, 1) + i * 3600000, open: c, high: c + 1, low: c - 1, close: c, volume: 1 }; });
    const r: any = s.runHistory(bars);
    const vals = (t: string) => r.series.find((x: any) => x.title === t).data.map((d: any) => (typeof d === "number" ? d : d?.value ?? null));
    expect(vals("m").slice(40)).toEqual(vals("m2").slice(40));
    expect(vals("m")[79]).not.toBeNull();
  });
  it.each([5, 6])("integer lengths compile at v%i", (v) => {
    expect(errorsOf(head(v) + `len = input.int(12, "len")\n[m, s, h] = ta.macd(close, len, 26, 9)\n[p, n, a] = ta.dmi(14, 14)\nplot(m + a + ta.tsi(close, 13, 25))\n`)).toEqual([]);
  });
});

describe("float literal lengths to macd, dmi, tsi at v4", () => {
  it.each([
    ["[m, s, h] = macd(close, 12.5, 26, 9)\nplot(m)", "Cannot call 'macd' with 'fastlen'=literal float. The argument should be of type: integer"],
    ["[p, n, a] = dmi(14.5, 14)\nplot(a)", "Cannot call 'dmi' with 'diLength'=literal float. The argument should be of type: integer"],
    ["t = tsi(close, 13.5, 25)\nplot(t)", "Cannot call 'tsi' with 'short_length'=literal float. The argument should be of type: integer"],
  ])("%s", (body, msg) => {
    expect(errorsOf(head(4) + body + "\n").join("\n")).toContain(msg);
  });
  it("a computed float length still compiles", () => {
    expect(errorsOf(head(4) + `len = input(25)\nh = len / 2\n[m, s, x] = macd(close, h, 26, 9)\nplot(m)\n`)).toEqual([]);
  });
});
