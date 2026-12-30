/**
 * `s := na` on a string variable holds the empty string, v4 to v6, as `string s = na` does (TradingView, probes
 * vprobe-final1-2026-12 sn/): `s + "x"` is `x`, `str.tostring(s)` empty, `str.length(s)` 0, and `na(s)`, `s == ""` hold.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1, i), open: 10, high: 11, low: 9, close: 10 + i, volume: 1,
}));

function run(version: number, body: string, plots: string): Record<string, number> {
  const decl = version >= 5 ? "indicator" : "study";
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
  const c = s.compile(`//@version=${version}\n${decl}("sn")\n${body}\n${plots}\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(bars);
  return Object.fromEntries(r.series.map(x => [x.title, (x.data.at(-1) as any).value]));
}

describe.each([4, 5, 6])("v%i string na reassignment", (version) => {
  const str = version === 4 ? { len: "length", tos: "tostring" } : { len: "str.length", tos: "str.tostring" };
  const len = (e: string) => version === 4 ? `${e} == "" ? 0 : ${str.tos}(${e}) == "" ? 0 : 1` : `${str.len}(${e})`;
  const eqNa = version === 6 ? "na(s) ? 1 : 0" : "s == na ? 1 : 0";

  it("reads as the empty string after `s := na`", () => {
    const r = run(version, `string s = "abc"\ns := na`, `
plot(${len('s + "x"')}, "lenx")
plot(${version === 4 ? '(s == "" ? 0 : 3)' : "str.length(s)"}, "len")
plot(${eqNa}, "eqna")
plot(na(s) ? 1 : 0, "isna")
plot(s == "" ? 1 : 0, "eqempty")
plot(${str.tos}(s) == "" ? 1 : 0, "tos")`);
    expect(r).toEqual({ lenx: 1, len: 0, eqna: 1, isna: 1, eqempty: 1, tos: 1 });
  });

  it("an na in a branch of the assigned expression is the empty string too", () => {
    const r = run(version, `string s = "abc"\ns := bar_index >= 0 ? na : "q"`, `
plot(s + "x" == "x" ? 1 : 0, "x")
plot(s == "" ? 1 : 0, "eqempty")`);
    expect(r).toEqual({ x: 1, eqempty: 1 });
  });

  it("a function parameter passed such a string concatenates as empty", () => {
    const r = run(version, `string s = "a"\ns := na\ng(${version === 4 ? "" : "string "}q) =>\n    q + "x"`, `plot(g(s) == "x" ? 1 : 0, "g")`);
    expect(r).toEqual({ g: 1 });
  });

  it("a real string value is untouched", () => {
    const r = run(version, `string s = "a"\ns := bar_index >= 0 ? "b" : na`, `plot(s == "b" ? 1 : 0, "b")`);
    expect(r).toEqual({ b: 1 });
  });
});
