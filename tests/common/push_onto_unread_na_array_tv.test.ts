/**
 * `array.push` onto an array declared `= na` that nothing else in the script reads.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch8, v5 and v6):
 *   e6-q-pushunused: `var line[] lines = na` then `array.push(lines, line.new(...))` every 10 bars, and nothing reads
 *     `lines`: no error, the lines are drawn (the push is dropped, as a dead field write is).
 *   e6-r-pushread: the same, plus `log.info("na={0}", na(lines))` on the last bar: RE10052 "Cannot call array
 *     methods when id of array is na" on bar 0.
 * The engine ran every push, so the first script stopped on bar 0 with one line drawn.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 40 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 110 + i, low: 90, close: 101, volume: 1,
}));

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  return s.runHistory(bars);
}

const script = (v: number, read: boolean, method: boolean) => `//@version=${v}
indicator("r3a e6 push v${v}", overlay = true)
var line[] lines = na
if bar_index % 10 == 0
    newLine = line.new(bar_index - 1, high, bar_index, high)
    ${method ? "lines.push(newLine)" : "array.push(lines, newLine)"}
plot(close, title="c")
${read ? 'if barstate.islast\n    log.info("na={0}", na(lines))' : ""}
`;

describe("push onto an unread na array", () => {
  it.each([[5, false], [6, false], [5, true], [6, true]])("v%i (method form %s): nothing reads it, so no error", (v, method) => {
    const r = run(script(v as number, false, method as boolean));
    expect(r.errors ?? []).toEqual([]);
    expect(r.drawings.filter((d: any) => d.kind === "line").length).toBe(4);
  });

  it.each([5, 6])("v%i: read on the last bar, the push on na is an error on bar 0", (v) => {
    const r = run(script(v, true, false));
    expect(r.errors.length).toBe(1);
    expect(r.errors[0].bar).toBe(0);
  });

  it.each([[5, false], [6, false], [5, true], [6, true]])("v%i (method form %s): the dropped push still draws the line it is given", (v, method) => {
    const push = method ? "lines.push(line.new(bar_index - 1, high, bar_index, high))"
      : "array.push(lines, line.new(bar_index - 1, high, bar_index, high))";
    const r = run(`//@version=${v}
indicator("t", overlay = true)
var line[] lines = na
var int n = 0
if bar_index % 10 == 0
    ${push}
    n += 1
plot(n, title="n")
`);
    expect(r.errors ?? []).toEqual([]);
    expect(r.drawings.filter((d: any) => d.kind === "line").length).toBe(4);
    expect(r.series[0].data[39].value).toBe(4);
  });
});
