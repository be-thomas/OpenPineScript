/**
 * time(timeframe.period, session, "America/New_York") on a 1h chart over the clock change of 2026-11-01, sessions
 * that do not start or end on the hour.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch13 p12-p12c, v4, v5, v6):
 * only a close AT the change (02:00 local) moves the open to the close minus the session's length ("0000-0200" is
 * 05:00Z to 07:00Z). A later close keeps the open as written, its first occurrence when the clocks repeat it:
 * "0112-0212" is 05:12Z to 07:12Z, "0030-0230" 04:30Z to 07:30Z (the engine had 06:12Z and 05:30Z, close minus
 * length). A close the clocks repeat is its second occurrence: "0045-0145" ends at 06:45Z, "2330-0130" at 06:30Z
 * (the engine had 05:45Z and 05:30Z).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const start = Date.UTC(2026, 9, 31, 0);
const bars = Array.from({ length: 48 }, (_, i) => ({
  time: start + i * 3600e3, open: 100, high: 102, low: 99, close: 100, volume: 1,
}));

const at = (hhmm: string) => Date.parse(`2026-11-01T${hhmm}:00Z`);
// TradingView's values on the 04:00Z..07:00Z bars of 2026-11-01 (na: null).
const TV: Record<string, Array<string | null>> = {
  a: [null, null, "05:12", "06:12"],
  b: [null, "04:30", "05:30", "06:30"],
  c: [null, null, "05:30", "06:30"],
  d: [null, "04:45", "05:45", null],
  e: [null, "05:00", "06:00", null],
  f: [null, null, "06:00", null],
  g: [null, null, "05:30", "06:30"],
  h: ["03:30", "04:30", "05:30", null],
};

describe("time() with a session not on the hour, over a daylight-saving change", () => {
  it.each([4, 5, 6])("v%i", (v) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=${v}
${v === 4 ? "study" : "indicator"}("r3a p12c v${v}")
ny = "America/New_York"
plot(time(timeframe.period, "0112-0212:1234567", ny), title="a")
plot(time(timeframe.period, "0030-0230:1234567", ny), title="b")
plot(time(timeframe.period, "0130-0230:1234567", ny), title="c")
plot(time(timeframe.period, "0045-0145:1234567", ny), title="d")
plot(time(timeframe.period, "0000-0200:1234567", ny), title="e")
plot(time(timeframe.period, "0100-0200:1234567", ny), title="f")
plot(time(timeframe.period, "0130-0300:1234567", ny), title="g")
plot(time(timeframe.period, "2330-0130:1234567", ny), title="h")
`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    for (const [title, want] of Object.entries(TV)) {
      const data = r.series.find((p: any) => p.title === title).data;
      want.forEach((w, k) => {
        const bar = ["04:00", "05:00", "06:00", "07:00"][k];
        const got = data[bars.findIndex(b => b.time === at(bar))]?.value ?? NaN;
        expect([title, bar, Number.isNaN(got) ? null : got]).toEqual([title, bar, w === null ? null : at(w)]);
      });
    }
  });
});
