/**
 * A float line or box border width is truncated to whole pixels (TradingView, BINANCE:BTCUSDT 1h, probe
 * _probes/r2d-2026-12 width-v6 (run4), 2026-12-26). v6 makes int / int a float, so `1 + h3 / 2` is 2.5; the
 * captured drawings.json widths are line 1 (1.5), line 2 (2.5), line.set_width 2 (2.67), box 2 (2.5) and
 * box.set_border_width 2 (2.67). The engine kept the float. In v4 and v5 int / int is an int, so the same
 * expressions are already whole there.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = Array.from({ length: 100 }, (_, i) => ({
  time: T0 + i * 3600000, open: 46000, high: 46100, low: 45900, close: 46050, volume: 10,
}));

describe("v6 float drawing widths", () => {
  it("truncate to whole pixels", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    const c = s.compile(`//@version=6
indicator("t", overlay = true)
int h1 = 1
int h3 = 3
int h5 = 5
if barstate.islast
    line.new(bar_index - 10, high, bar_index, high, width = 1 + h1 / 2)
    line.new(bar_index - 10, low, bar_index, low, width = 1 + h3 / 2)
    l3 = line.new(bar_index - 10, close, bar_index, close)
    line.set_width(l3, 1 + h5 / 3)
    box.new(bar_index - 20, high, bar_index - 15, low, border_width = 1 + h3 / 2)
    b2 = box.new(bar_index - 30, high, bar_index - 25, low)
    box.set_border_width(b2, 1 + h5 / 3)
plot(close)
`);
    expect(c.errors).toEqual([]);
    const ds = s.runHistory(candles).drawings as any[];
    expect(ds.filter(d => d.kind === "line").map(d => d.props.width)).toEqual([1, 2, 2]);
    expect(ds.filter(d => d.kind === "box").map(d => d.props.border_width)).toEqual([2, 2]);
  });
});
