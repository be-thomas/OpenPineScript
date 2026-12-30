/**
 * request.security on the live bar, on the tick after the bar's load pass.
 *
 * TradingView computes the forming bar once with the history (the load pass) and re-runs it on each tick. Its
 * capture of 4185265f (BINANCE:BTCUSDT 1h, drawings.json drawn on a tick after the load pass) labels the live bar
 * with ta.ema(close, 610) taken through request.security at the chart's own timeframe, at the TICK's close
 * (49845.16). The engine committed the requested bar on the load pass, so the tick never ran it again and the label
 * kept the load pass's close (49845.19).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const t0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 30 }, (_, i) => ({ time: t0 + i * 3600e3, open: 100, high: 110, low: 90, close: 100 + i, volume: 1 }));

describe("request.security after the load pass", () => {
  it.each([5, 6])("v%i: the tick after the load pass reads the requested bar at the tick", (v) => {
    const run = (load: boolean) => {
      const s: any = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
      const c: any = s.compile(`//@version=${v}
indicator("sec live")
plot(request.security(syminfo.tickerid, timeframe.period, ta.ema(close, 5)), title = "e")
plot(request.security(syminfo.tickerid, timeframe.period, close), title = "c")
`);
      expect(c.errors).toEqual([]);
      const last = bars.at(-1)!;
      s.runHistory(bars.slice(0, -1), { realtimeFollows: { time: last.time } });
      if (load) s.tick({ ...last, close: 150 }, { loadPass: true });
      s.tick(last);
      const out = s.render();
      return ["e", "c"].map(t => out.series.find((x: any) => x.title === t).data.at(-1).value);
    };
    const single = run(false), loaded = run(true);
    expect(single[1]).toBe(129);
    expect(loaded).toEqual(single);
  });
});
