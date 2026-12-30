/**
 * time(intraday, session) with an overnight session at v1 to v3: the buckets run in elapsed time from the session's
 * open, the morning part included, as at v4 to v6 (session_daily_and_intraday_buckets_dst_tv.test.ts).
 *
 * TradingView, BINANCE:BTCUSDT 1h (_probes/r3rev-2026-12/ind s_v1, s_v2, s_v3, s_v4: the four identical), on
 * 2026-11-01 17:00Z to 11-02 06:00Z: time("240", "1900-0200") is 23:00 on the 00:00 and 01:00 bars (the clock grid
 * from midnight gave 00:00); "1700-0200" 01:00 on 01:00; "2130-0330" 23:30 and 01:30; "2000-0400" 00:00 and 03:00.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

// [bar time (s), a, b, c, d] with TradingView's values (null = na).
const TV: Array<[number, number | null, number | null, number | null, number | null]> = [[1793552400, null, 1793552400000, null, null], [1793556000, null, 1793552400000, null, null], [1793559600, 1793559600000, 1793552400000, null, null], [1793563200, 1793559600000, 1793552400000, null, 1793563200000], [1793566800, 1793559600000, 1793566800000, null, 1793563200000], [1793570400, 1793559600000, 1793566800000, 1793568600000, 1793563200000], [1793574000, 1793574000000, 1793566800000, 1793568600000, 1793574000000], [1793577600, 1793574000000, 1793566800000, 1793575800000, 1793574000000], [1793581200, 1793574000000, 1793581200000, 1793575800000, 1793574000000], [1793584800, null, null, 1793583000000, 1793584800000], [1793588400, null, null, 1793583000000, 1793584800000], [1793592000, null, null, null, null], [1793595600, null, null, null, null], [1793599200, null, null, null, null]];

describe.each([1, 2, 3, 4])("v%i: time(intraday, overnight session)", (v) => {
  it("counts its buckets from the session's open", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`${v > 1 ? `//@version=${v}\n` : ""}study("t")
plot(time("240", "1900-0200"), title="a")
plot(time("240", "1700-0200"), title="b")
plot(time("120", "2130-0330"), title="c")
plot(time("180", "2000-0400"), title="d")
`);
    expect(c.errors).toEqual([]);
    // From 2026-10-31 00:00Z, a Saturday, so the window above is reached with the evening before it.
    const start = Date.UTC(2026, 9, 31);
    const bars = Array.from({ length: 60 }, (_, i) => ({ time: start + i * 3600e3, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const col = (t: string) => r.series.find((x: any) => x.title === t).data;
    const at = (t: string, sec: number) => {
      const d = col(t)[bars.findIndex((b) => b.time === sec * 1000)];
      const x = d?.value;
      return x == null || Number.isNaN(x) ? null : x;
    };
    expect(TV.map(([sec]) => [sec, at("a", sec), at("b", sec), at("c", sec), at("d", sec)])).toEqual(TV);
  });
});
