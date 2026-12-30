/**
 * Tables (TradingView, BINANCE:BTCUSDT 1h, probes drawings-triage-2026-12 r4 and r5). Expected values are the captured
 * drawings.json cells and table counts; the repro scripts do not depend on the bars.
 *
 *  - table.clear(id, start_column, start_row, end_column, end_row) removes only the cells in that range (v4 to v6).
 *  - Tables at one position keep one slot per pane: a table in the script's own pane and a force_overlay one on the chart
 *    are both kept (v5, v6; force_overlay does not exist before v5).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = [0, 1, 2].map((i) => ({
  time: T0 + i * 3600000, open: 46000, high: 46100, low: 45900, close: 46050, volume: 10,
}));

function tables(version: number, body: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const decl = version >= 5 ? 'indicator("t", overlay = true)' : 'study("t", overlay = true)';
  const c = s.compile(`//@version=${version}\n${decl}\n${body}\n`);
  expect(c.errors).toEqual([]);
  return s.runHistory(candles).drawings.filter((d: any) => d.kind === "table") as any[];
}

const cellTexts = (t: any) => [...t.props.cells.entries()].map(([k, c]: [string, any]) => `${k}:${c.text}`).sort();

describe.each([4, 5, 6])("v%i table.clear with a cell range (r4)", (version) => {
  const fn = version >= 5 ? "str.tostring" : "tostring";
  it("clears only the cells in the range", () => {
    const [t] = tables(version, `
var t = table.new(position.top_right, 2, 4)
if barstate.islast
    table.cell(t, 0, 0, "keep A")
    table.cell(t, 1, 0, "keep B")
    for r = 1 to 3
        table.cell(t, 0, r, "gone " + ${fn}(r))
        table.cell(t, 1, r, "gone")
    table.clear(t, 0, 1, 1, 3)`);
    expect(cellTexts(t)).toEqual(["0,0:keep A", "1,0:keep B"]);
  });

  it("with no range clears the whole table", () => {
    const [t] = tables(version, `
var t = table.new(position.top_right, 2, 2)
if barstate.islast
    table.cell(t, 0, 0, "a")
    table.cell(t, 1, 1, "b")
    table.clear(t)`);
    expect(cellTexts(t)).toEqual([]);
  });
});

describe.each([5, 6])("v%i tables at one position in different panes (r5)", (version) => {
  it("keeps the table in the script's pane and the force_overlay one", () => {
    const body = `
indicator("t", overlay = false)
var t1 = table.new(position.top_right, 1, 1)
var t2 = table.new(position.top_right, 1, 1, force_overlay = true)
if barstate.islast
    table.cell(t1, 0, 0, "pane")
    table.cell(t2, 0, 0, "chart")
plot(close)`;
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    const c = s.compile(`//@version=${version}\n${body}\n`);
    expect(c.errors).toEqual([]);
    const ts = s.runHistory(candles).drawings.filter((d: any) => d.kind === "table") as any[];
    expect(ts.map((t) => t.props.position)).toEqual(["top_right", "top_right"]);
    expect(ts.map(cellTexts)).toEqual([["0,0:pane"], ["0,0:chart"]]);
  });

  it("two tables of the same pane and position still leave one (probe t03)", () => {
    const ts = tables(version, `
var a = table.new(position.top_right, 1, 1)
var b = table.new(position.top_right, 1, 1)
if barstate.islast
    table.cell(b, 0, 0, "b")`);
    expect(ts.length).toBe(1);
  });
});
