/**
 * `bar_index` inside a requested context is that context's own count, 0 at its first requested bar
 * (TradingView probe t12: `request.security(syminfo.tickerid, "240", bar_index, calc_bars_count = 50)` counts
 * 0..49 within the last 50 requested bars; see security_own_series.test.ts). It was the chart's, so a
 * function run there that keeps a `var` array and indexes it with `bar_index` read past the end once a lower
 * timeframe kept only its last intrabars (the array holds the kept bars, `bar_index` the chart's). Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { Context } from "../../runtime/v1/context";

const H = 3600e3, M5 = 300e3;
const T0 = Date.UTC(2026, 0, 5);
const hourly = Array.from({ length: 40 }, (_, i) => ({ time: T0 + i * H, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1 }));
const intrabars = Array.from({ length: 40 * 12 }, (_, i) => ({ time: T0 + i * M5, open: 100 + i / 12, high: 101 + i / 12, low: 99 + i / 12, close: 100.5 + i / 12, volume: 1 }));
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const na = (a: number[]) => a.map((x) => (Number.isNaN(x) ? "na" : x));

function run(keep: number) {
  const was = Context.LTF_MAX_INTRABARS;
  Context.LTF_MAX_INTRABARS = keep;
  try {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    s.provideData("BINANCE:BTCUSDT", "5", intrabars);
    const c: any = s.compile(`//@version=6
indicator("t")
f() =>
    var array<int> seen = array.new<int>()
    seen.push(bar_index)
    seen.get(bar_index)
g() => bar_index
plot(request.security(syminfo.tickerid, "5", f(), lookahead = barmerge.lookahead_on), "fn")
plot(request.security(syminfo.tickerid, "5", g(), lookahead = barmerge.lookahead_on), "own")
plot(request.security(syminfo.tickerid, "5", bar_index, lookahead = barmerge.lookahead_on), "direct")
`);
    expect(c.errors).toEqual([]);
    return s.runHistory(hourly) as any;
  } finally {
    Context.LTF_MAX_INTRABARS = was;
  }
}

describe("bar_index in a lower-timeframe request that keeps only its last intrabars", () => {
  const r = run(120);   // the last 10 hours of intrabars: from chart bar 30

  it("runs without reading past the end of the context's own array", () => {
    expect(r.errors).toEqual([]);
  });

  it("counts from 0 at the first kept intrabar, in a function and written directly", () => {
    // Chart bar 30 sees intrabar 0 (lookahead_on), bar 31 intrabar 12, and so on: 12 intrabars per hour.
    const want = Array.from({ length: 40 }, (_, i) => (i < 30 ? "na" : (i - 30) * 12));
    expect(na(col(r, "own"))).toEqual(want);
    expect(na(col(r, "direct"))).toEqual(want);
    expect(na(col(r, "fn"))).toEqual(want);
  });
});
