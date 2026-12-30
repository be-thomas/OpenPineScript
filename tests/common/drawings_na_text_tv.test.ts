/**
 * An na string as a drawing's text or tooltip is the empty text (TradingView, BINANCE:BTCUSDT 1h, probes
 * _probes/r2d-2026-12 natext-v6, natext-v5 and natext2-v4, 2026-12-25). Expected values are the captured
 * drawings.json texts: "" for every case, literal `na` and an na string variable alike, in label.new,
 * label.set_text, box.new(text =), box.set_text, table.cell, table.cell_set_text and the tooltip arguments.
 * The engine printed a literal `na` as "NaN". v4 has no box text.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = Array.from({ length: 100 }, (_, i) => ({
  time: T0 + i * 3600000, open: 46000, high: 46100, low: 45900, close: 46050, volume: 10,
}));

function draw(version: number, body: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const decl = version >= 5 ? 'indicator("t", overlay = true)' : 'study("t", overlay = true)';
  const c = s.compile(`//@version=${version}\n${decl}\n${body}\nplot(close)\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  return { drawings: r.drawings as any[], logs: r.logs.map((l: any) => l.message) };
}

const texts = (ds: any[], kind: string, key = "text") => ds.filter(d => d.kind === kind).map(d => d.props[key]);
const cells = (ds: any[]) => ds.filter(d => d.kind === "table").map(t => [...t.props.cells.values()].map((c: any) => c.text));

describe.each([5, 6])("v%i na text on labels, boxes and tables", (version) => {
  it("is the empty text, literal na or an na variable", () => {
    const { drawings, logs } = draw(version, `
string s = na
if barstate.islast
    l1 = label.new(bar_index, high, s)
    l2 = label.new(bar_index - 5, high, "x")
    label.set_text(l2, s)
    label.new(bar_index - 10, high, close > 0 ? na : "y")
    label.new(bar_index - 12, high, "tt", tooltip = s)
    box.new(bar_index - 20, high, bar_index - 15, low, text = s)
    b2 = box.new(bar_index - 30, high, bar_index - 25, low, text = "z")
    box.set_text(b2, s)
    t = table.new(position.top_right, 2, 2)
    table.cell(t, 0, 0, s)
    table.cell(t, 1, 0, "a")
    table.cell_set_text(t, 1, 0, s)
    table.cell(t, 0, 1, close > 0 ? na : "q")
    table.cell(t, 1, 1, "a" + s + "b")
    log.info("get_text=[{0}] na={1} eqEmpty={2} concat=[{3}] len={4}", label.get_text(l1), na(label.get_text(l1)), label.get_text(l1) == "", "a" + s + "b", str.length(label.get_text(l1)))
    label.new(bar_index - 50, high, na)
    l3 = label.new(bar_index - 55, high, "w")
    label.set_text(l3, na)
    box.new(bar_index - 70, high, bar_index - 65, low, text = na)
    b3 = box.new(bar_index - 80, high, bar_index - 75, low, text = "v")
    box.set_text(b3, na)
    t2 = table.new(position.bottom_right, 2, 1)
    table.cell(t2, 0, 0, na)
    table.cell(t2, 1, 0, "c")
    table.cell_set_text(t2, 1, 0, na)
    label.new(bar_index - 60, high, "tt2", tooltip = na)`);
    expect(texts(drawings, "label")).toEqual(["", "", "", "tt", "", "", "tt2"]);
    expect(texts(drawings, "label", "tooltip")).toEqual(["", "", "", "", "", "", ""]);
    expect(texts(drawings, "box")).toEqual(["", "", "", ""]);
    expect(cells(drawings)).toEqual([["", "", "", "ab"], ["", ""]]);
    expect(logs).toEqual(["get_text=[] na=true eqEmpty=true concat=[ab] len=0"]);
  });
});

describe("v4 na text on labels and tables", () => {
  it("is the empty text, literal na or an na variable", () => {
    const { drawings } = draw(4, `
string s = na
if barstate.islast
    l1 = label.new(bar_index, high, s)
    l2 = label.new(bar_index - 5, high, "x")
    label.set_text(l2, s)
    label.new(bar_index - 10, high, close > 0 ? s : "y")
    t = table.new(position.top_right, 2, 2)
    table.cell(t, 0, 0, s)
    table.cell(t, 1, 0, "a")
    table.cell_set_text(t, 1, 0, s)
    table.cell(t, 0, 1, close > 0 ? s : "q")
    table.cell(t, 1, 1, "a" + s + "b")
    label.new(bar_index - 40, high, "get=[" + label.get_text(l1) + "]")
    label.new(bar_index - 50, high, na)
    l3 = label.new(bar_index - 55, high, "w")
    label.set_text(l3, na)
    t2 = table.new(position.bottom_right, 2, 1)
    table.cell(t2, 0, 0, na)
    table.cell(t2, 1, 0, "c")
    table.cell_set_text(t2, 1, 0, na)`);
    expect(texts(drawings, "label")).toEqual(["", "", "", "get=[]", "", ""]);
    expect(cells(drawings)).toEqual([["", "", "", "ab"], ["", ""]]);
  });
});
