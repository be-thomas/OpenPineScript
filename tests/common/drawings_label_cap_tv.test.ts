/**
 * max_labels_count garbage collection (TradingView, BINANCE:BTCUSDT 1h, probes drawings-triage-2026-12 r6, v5 and v6).
 * K labels are created, one per bar, on the K bars before the last bar, with max_labels_count = 500. TradingView's
 * captured finals (label.all.size() and drawings.json): K=503 -> 503, K=506 -> 500, K=509 -> 503, K=512 -> 500, and in
 * each capture the survivors are the newest labels (K=506 keeps the last 500 of 506, K=509 the last 503 of 509).
 * The rule: labels pile up to limit + 5 and are cut back to the newest `limit` on the creation that makes limit + 6.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 1, 0);

function run(version: number, K: number) {
  const candles: Candle[] = Array.from({ length: K + 20 }, (_, i) => ({
    time: T0 + i * 3600000, open: 46000, high: 46100 + i, low: 45900, close: 46050, volume: 10,
  }));
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${version}
indicator("t", overlay = true, max_labels_count = 500)
K = ${K}
if bar_index > last_bar_index - 1 - K and bar_index <= last_bar_index - 1 and not barstate.isrealtime
    label.new(bar_index, high, str.tostring(bar_index), size = size.tiny)
if barstate.islast
    var t = table.new(position.top_right, 1, 1)
    table.cell(t, 0, 0, "alive " + str.tostring(label.all.size()))
`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  const labels = r.drawings.filter((d: any) => d.kind === "label").map((d: any) => Number(d.props.text)).sort((a, b) => a - b);
  const table = r.drawings.find((d: any) => d.kind === "table") as any;
  return { labels, alive: [...table.props.cells.values()][0].text as string, last: candles.length - 1 };
}

describe.each([5, 6])("v%i max_labels_count 500 (r6)", (version) => {
  it.each([[503, 503], [506, 500], [509, 503], [512, 500]])("K=%i labels created leaves %i", (K, left) => {
    const { labels, alive, last } = run(version, K);
    expect(alive).toBe(`alive ${left}`);
    expect(labels.length).toBe(left);
    // the survivors are the newest `left` labels: bars last-1-left+1 .. last-1
    expect(labels[0]).toBe(last - left);
    expect(labels.at(-1)).toBe(last - 1);
  });
});
