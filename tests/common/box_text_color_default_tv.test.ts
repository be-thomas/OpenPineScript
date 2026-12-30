/**
 * box.new's default text colour (TradingView, BINANCE:BTCUSDT 1h, probe _probes/r3h-2026-12/b1, drawings.json).
 * A box made with `text = "A"` and no `text_color`, and a box made without text then given one by box.set_text,
 * both carry text colour #363A45 (the palette's black) on v5 and #FFFFFF (white) on v6, as label.new's default
 * textcolor does. v4's box.new has no text argument (TradingView: "Unknown argument 'text'"), so v4 is not tested.
 * The bars are synthetic: the colour does not depend on them.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 0);
const candles: Candle[] = Array.from({ length: 120 }, (_, i) => ({
  time: T0 + i * 3600000, open: 46000 + i, high: 46100 + i, low: 45900 + i, close: 46050 + i, volume: 10,
}));

const src = (version: number) => `//@version=${version}
indicator("btc_v${version}", overlay=true, max_boxes_count=50)
if bar_index % 100 == 0
    box.new(bar_index, high, bar_index + 3, low, text="A")
if bar_index % 100 == 50
    b = box.new(bar_index, high, bar_index + 3, low)
    box.set_text(b, "B")
plot(close)
`;

describe.each([[5, "#363A45"], [6, "#FFFFFF"]])("v%i box.new default text_color", (version, colour) => {
  it(`is ${colour}`, () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(src(version as number)).errors).toEqual([]);
    const r = s.runHistory(candles);
    const boxes = r.drawings.filter((d: any) => d.kind === "box");
    expect(boxes.map((d: any) => d.props.text).sort()).toEqual(["A", "A", "B"]);
    for (const b of boxes) expect(String((b as any).props.text_color).toUpperCase()).toBe(colour);
  });
});
