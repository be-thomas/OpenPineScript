/**
 * `na()` of a plain string that looks like a drawing id is false: only ids of drawings that were really deleted or
 * evicted are na (TradingView BINANCE:BTCUSDT 1h, probes r4rev-2026-12 c_str_v5, c_str_v6: with a line on the chart,
 * `na("label_0")`, `na(str.format("box_{0}", 0))` and `na("line_0")` are 0 on every bar). The deleted-drawing side is
 * na_of_deleted_drawing_tv.test.ts.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 60 }, (_, i) => {
  const c = 100 + Math.sin(i / 5) * 3;
  return { time: Date.UTC(2026, 0, 1) + i * 3600000, open: c, high: c + 1, low: c - 1, close: c, volume: 1 };
});
const values = (src: string) => {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  expect(s.compile(src).errors ?? []).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return Object.fromEntries(r.series.map((x: any) => [x.title, [...new Set(x.data.map((d: any) => (typeof d === "number" ? d : d?.value)))]]));
};

describe("na() of a drawing-like string (TradingView v5, v6)", () => {
  for (const v of [5, 6]) {
    it(`v${v}: false for strings never deleted or evicted`, () => {
      expect(values(`//@version=${v}\nindicator("p")\nvar l = line.new(bar_index, close, bar_index + 1, close)\nplot(na("label_0") ? 1 : 0, "na_label0")\nplot(na(str.format("box_{0}", 0)) ? 1 : 0, "na_box0")\nplot(na("line_0") ? 1 : 0, "na_line0")\n`))
        .toEqual({ na_label0: [0], na_box0: [0], na_line0: [0] });
    });
  }
});
