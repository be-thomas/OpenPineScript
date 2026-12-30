/**
 * color.new with an na colour or an na transparency (TradingView, BINANCE:BTCUSDT 1h, probes _probes/r2d-2026-12
 * colna-v6/v5 (run4), colna2-v4, colna3-v6/v5 (run5), 2026-12-26). Expected values are the captured drawings.json
 * colours (ABGR decoded; TV transp 49.8 = alpha 0x80, 29.8 = 0xb3, 100 = alpha 0) and the logged na() results:
 * - an na colour variable gives black at the given transparency, v4 to v6;
 * - an na transparency gives the colour fully transparent (alpha 0), v5 and v6 (v4 rejects it at compile time);
 * - color.new(cna, tna) with both na variables is black at alpha 0, and na() of all these is false;
 * - v6 only: a literal `na` colour argument gives na (the drawing has no colour, na() is true); in v5 the literal
 *   behaves as the variable does.
 * The engine gave an opaque "#000000" for an na colour and "#RRGGBBNaN" for an na transparency.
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

const props = (ds: any[], kind: string, keys: string[]) =>
  ds.filter(d => d.kind === kind).map(d => keys.map(k => {
    const x = d.props[k];
    return x === undefined || x === null || Number.isNaN(x) ? null : x; // na colour: no colour
  }));

const COLNA = `
color cna = na
if barstate.islast
    box.new(bar_index - 10, high, bar_index - 5, low, border_color = color.new(na, na), bgcolor = color.new(cna, 50))
    box.new(bar_index - 20, high, bar_index - 15, low, border_color = color.new(color.red, na), bgcolor = color.new(#00FF00, na))
    label.new(bar_index, high, "a", color = color.new(cna, 30), textcolor = color.new(color.blue, na))
    log.info("na(new(na,na))={0} na(new(cna,50))={1} na(new(red,na))={2}", na(color.new(na, na)), na(color.new(cna, 50)), na(color.new(color.red, na)))`;

const COLNA3 = `
color cna = na
float tna = na
if barstate.islast
    box.new(bar_index - 10, high, bar_index - 5, low, border_color = color.new(cna, tna), bgcolor = color.new(na, 50))
    log.info("na(new(cna,tna))={0} na(new(na,50))={1} na(new(cna,0))={2}", na(color.new(cna, tna)), na(color.new(na, 50)), na(color.new(cna, 0)))`;

describe("color.new with na arguments", () => {
  it("v6: literal na colour is na, na variable is black, na transp is alpha 0", () => {
    const a = draw(6, COLNA);
    expect(props(a.drawings, "box", ["border_color", "bgcolor"])).toEqual([[null, "#00000080"], ["#F2364500", "#00FF0000"]]);
    expect(props(a.drawings, "label", ["color", "textcolor"])).toEqual([["#000000b3", "#2962FF00"]]);
    expect(a.logs).toEqual(["na(new(na,na))=true na(new(cna,50))=false na(new(red,na))=false"]);
    const b = draw(6, COLNA3);
    expect(props(b.drawings, "box", ["border_color", "bgcolor"])).toEqual([["#00000000", null]]);
    expect(b.logs).toEqual(["na(new(cna,tna))=false na(new(na,50))=true na(new(cna,0))=false"]);
  });

  it("v5: literal na colour behaves as an na variable", () => {
    const a = draw(5, COLNA);
    expect(props(a.drawings, "box", ["border_color", "bgcolor"])).toEqual([["#00000000", "#00000080"], ["#FF525200", "#00FF0000"]]);
    expect(props(a.drawings, "label", ["color", "textcolor"])).toEqual([["#000000b3", "#2962FF00"]]);
    expect(a.logs).toEqual(["na(new(na,na))=false na(new(cna,50))=false na(new(red,na))=false"]);
    const b = draw(5, COLNA3);
    expect(props(b.drawings, "box", ["border_color", "bgcolor"])).toEqual([["#00000000", "#00000080"]]);
    expect(b.logs).toEqual(["na(new(cna,tna))=false na(new(na,50))=false na(new(cna,0))=false"]);
  });

  it("v4: na colour variable is black at the transparency", () => {
    const a = draw(4, `
color cna = na
if barstate.islast
    box.new(bar_index - 10, high, bar_index - 5, low, border_color = color.new(cna, 0), bgcolor = color.new(cna, 50))
    label.new(bar_index, high, "a", color = color.new(cna, 30))
    label.new(bar_index - 3, high, "b " + tostring(na(color.new(cna, 50))))`);
    expect(props(a.drawings, "box", ["border_color", "bgcolor"])).toEqual([["#000000ff", "#00000080"]]);
    expect(props(a.drawings, "label", ["text", "color"])).toEqual([["a", "#000000b3"], ["b false", "#2196F3"]]);
  });
});
