/**
 * A script-scope runtime.error does not fire when the script's state is evaluated in a requested context; one
 * inside the requested function does.
 *
 * TradingView, BINANCE:BTCUSDT 1h, v5 and v6 identical (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch2):
 *   i-secerrvar: `if timeframe.in_seconds() > 86400` / `runtime.error(...)` at the top, `var float acc` counted
 *     every bar, `w = request.security(syminfo.tickerid, "W", f())` with `f() => acc + close`: runs, w plotted.
 *   j-secerrfn: the same guard inside f: RE10142 "in f, W context", a user-defined error.
 * The engine raised the top-level one too (a published script guarding the chart timeframe stopped on bar 119).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const hours = Array.from({ length: 24 * 6 }, (_, i) => ({
  time: Date.UTC(2026, 0, 5) + i * 3600e3, open: 100, high: 102, low: 99, close: 100 + (i % 24), volume: 1,
}));
const days = Array.from({ length: 6 }, (_, d) => ({
  time: Date.UTC(2026, 0, 5) + d * 86400e3, open: 100, high: 125, low: 99, close: 123, volume: 24,
}));

function run(v: number, body: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  s.provideData("BINANCE:BTCUSDT", "D", days);
  const c: any = s.compile(`//@version=${v}\nindicator("t")\n${body}`);
  expect(c.errors).toEqual([]);
  return s.runHistory(hours);
}

describe("runtime.error and requested contexts", () => {
  it.each([5, 6])("v%i: a script-scope guard true only in the requested context does not stop the script", (v) => {
    const r = run(v, `if timeframe.in_seconds() > 3600
    runtime.error("only in the D context")
var float acc = 0.0
acc += 1
f() =>
    acc + close
w = request.security(syminfo.tickerid, "D", f())
plot(w, title="w")
`);
    expect(r.errors).toEqual([]);
    expect(r.series.find((x: any) => x.title === "w").data.at(-1).value).not.toBeNaN();
  });

  it.each([5, 6])("v%i: the same guard inside the requested function stops it", (v) => {
    const r = run(v, `var float acc = 0.0
acc += 1
f() =>
    if timeframe.in_seconds() > 3600
        runtime.error("in f, D context")
    acc + close
w = request.security(syminfo.tickerid, "D", f())
plot(w, title="w")
`);
    expect(r.errors.map((e: any) => e.message)).toEqual(["in f, D context"]);
  });
});
