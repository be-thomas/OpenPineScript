/**
 * Number formatting in drawing text (TradingView, BINANCE:BTCUSDT 1h, probes drawings-triage-2026-12 r1, r2, r3).
 * The expected cell texts are TradingView's captured table cells; the inputs are the repro scripts' own constants
 * (they do not depend on the bars), so the synthetic bars only give the script something to run on.
 *
 *  - str.format: the space after the comma in "{0, number, #.##}" is part of the pattern (a literal prefix).
 *  - a pattern ending in "." keeps the point ("#." prints "40.").
 *  - str.tostring(x) of a non-constant float with 7+ integer digits prints the shortest decimal form.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = [0, 1, 2].map((i) => ({
  time: T0 + i * 3600000, open: 46000, high: 46100, low: 45900, close: 46050, volume: 10,
}));

/** The text of every cell of the script's one table, in row order. */
function cells(version: number, body: string): string[] {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${version}\n${version >= 5 ? "indicator" : "study"}("t", overlay = true)\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  const t = r.drawings.find((d: any) => d.kind === "table") as any;
  return [...t.props.cells.entries()]
    .map(([k, cell]: [string, any]) => [Number(k.split(",")[1]), cell.text] as const)
    .sort((a, b) => a[0] - b[0]).map((e) => e[1]);
}

describe.each([5, 6])("v%i str.format number patterns (r1)", (version) => {
  it("keeps the space after the comma as part of the pattern", () => {
    expect(cells(version, `
x = 89.126 + close * 0
if barstate.islast
    var t = table.new(position.top_right, 1, 4)
    table.cell(t, 0, 0, "[" + str.format("{0, number, #.##}%", x) + "]")
    table.cell(t, 0, 1, "[" + str.format("{0, number, #.#}K", 8234.0 / 1000) + "]")
    table.cell(t, 0, 2, "[" + str.format("{0,number,#.##}", x) + "]")
    table.cell(t, 0, 3, "[" + str.format("{0, number,  0.0 }", x) + "]")`))
      .toEqual(["[ 89.13%]", "[ 8.2K]", "[89.13]", "[  89.1 ]"]);
  });
});

describe.each([4, 5, 6])("v%i a pattern ending in the point (r2)", (version) => {
  it("prints the point", () => {
    const fn = version >= 5 ? "str.tostring" : "tostring";
    expect(cells(version, `
x = 40.2 + close * 0
if barstate.islast
    t = table.new(position.top_right, 1, 3)
    table.cell(t, 0, 0, "[" + ${fn}(x, "#.") + "]")
    table.cell(t, 0, 1, "[" + ${fn}(40.6 + close * 0, "0.") + "]")
    table.cell(t, 0, 2, "[" + ${fn}(1234.4 + close * 0, "#,##0.") + "]")`))
      .toEqual(["[40.]", "[41.]", "[1,234.]"]);
  });
});

describe.each([4, 5, 6])("v%i tostring of a large float (r3)", (version) => {
  it("prints the shortest decimal form", () => {
    const fn = version >= 5 ? "str.tostring" : "tostring";
    expect(cells(version, `
z = close * 0
a = ${version >= 5 ? "math.floor" : "floor"}((1030281.81 + z) * 100) / 100
if barstate.islast
    t = table.new(position.top_right, 1, 4)
    table.cell(t, 0, 0, "[" + ${fn}(a) + "]")
    table.cell(t, 0, 1, "[" + ${fn}(35055.63 + z) + "]")
    table.cell(t, 0, 2, "[" + ${fn}(123456789.12 + z) + "]")
    table.cell(t, 0, 3, "[" + ${fn}(9007199.254740993 + z) + "]")`))
      .toEqual(["[1030281.81]", "[35055.63]", "[123456789.12]", "[9007199.254740993]"]);
  });
});
