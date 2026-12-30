/**
 * max_boxes_count above 500 (TradingView, BINANCE:BTCUSDT 1h, probe _probes/r3h-2026-12/b9, drawings.json).
 * A script that makes one box per bar with max_boxes_count = 1000 compiles on v4, v5 and v6 and keeps 502 boxes
 * on a 17,392-bar chart (last bar index 17391): the 500 cap with its 500..505 collection cycle, not 1000.
 * max_labels_count = 800 and max_lines_count = 600 are compile errors there ("greater than the maximum possible
 * value (500)"), so only boxes are capped here. The bars are synthetic: the count depends only on their number.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const N = 17392;
const T0 = Date.UTC(2025, 0, 1);
const candles: Candle[] = Array.from({ length: N }, (_, i) => ({
  time: T0 + i * 3600000, open: 100 + (i % 7), high: 102 + (i % 7), low: 99 + (i % 7), close: 101 + (i % 7), volume: 1,
}));

const src = (version: number) => `//@version=${version}
${version >= 5 ? "indicator" : "study"}("bx_v${version}", overlay=true, max_boxes_count=1000)
box.new(bar_index, high, bar_index + 1, low)
plot(close)
`;

describe.each([4, 5, 6])("v%i max_boxes_count = 1000", (version) => {
  it("keeps 502 boxes, as TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(src(version)).errors).toEqual([]);
    const r = s.runHistory(candles);
    expect(r.drawings.filter((d: any) => d.kind === "box").length).toBe(502);
  });
});
