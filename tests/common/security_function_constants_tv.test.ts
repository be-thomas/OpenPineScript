/**
 * A user function called inside security() that reads only globals built from inputs and literals needs no
 * second run of the script in the requested context: those globals are the same there, so the function's value
 * is the chart's (TradingView reads them alike: security_function_context_tv.test.ts is the series case).
 *
 * Running the script in the requested context anyway re-ran its own security() calls there: with
 * `timeframe.in_seconds()` of the requested timeframe, a computed timeframe became invalid ('3840' for a
 * 240-minute context x 16) and the run stopped on bar 0. Synthetic bars.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 5);
const bars = Array.from({ length: 96 }, (_, i) => ({
  time: T0 + i * H, open: 100 + ((i * 7) % 11), high: 130 + (i % 5), low: 80 - (i % 3), close: 100 + ((i * i) % 13), volume: 1,
}));
const col = (r: any, title: string) => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const na = (a: number[]) => a.map((x) => (Number.isNaN(x) ? "na" : x));

function run(body: string) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(`//@version=5\nindicator("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  return s.runHistory(bars) as any;
}

describe("function in security() reading only input-built globals", () => {
  it("does not re-run the script's own security() calls in the requested context", () => {
    const r = run(`
mode = input.string("a", "m", options = ["a", "b"])
len = mode == "a" ? 3 : 5
f() => ta.highest(high, len)
chartSec = timeframe.in_seconds()
tf = timeframe.from_seconds(chartSec * 4)
tf2 = timeframe.from_seconds(chartSec * 16)
x = request.security(syminfo.tickerid, tf, f()[1], lookahead = barmerge.lookahead_on)
y = request.security(syminfo.tickerid, tf2, f()[1], lookahead = barmerge.lookahead_on)
plot(x, "x")
plot(y, "y")
plot(request.security(syminfo.tickerid, tf, ta.highest(high, 3)[1], lookahead = barmerge.lookahead_on), "x_direct")
`);
    expect(r.errors).toEqual([]);
    expect(na(col(r, "x"))).toEqual(na(col(r, "x_direct")));
    expect(col(r, "y").some((v: number) => !Number.isNaN(v))).toBe(true);
  });
});
