/**
 * Over-limit deletion on the LIVE bar, in its load pass as on its ticks, v4 to v6 (TradingView, BINANCE:BTCUSDT 1h,
 * probes _probes/r2d-2026-12 gc2-n61-v6, gc2-n61-v5 (gc2, gc3), gc2-n61-v4 and gc-var-v4 (gc4), 2026-12-25).
 *
 * 61 lines a bar, default limit 50. Historical bars saw 50..55 (the count after each line.new). On the live bar, load
 * pass (isrealtime false) and ticks alike, starting from 50 lines of earlier bars, TradingView logged
 *   51,52,53,54,55,50, ... ,51,52,53,54,55,54,55,50,51,52,53,54,55
 * the 54: a pass removes earlier bars' lines first and stops when they run out; and kept that bar's newest 55 lines.
 * The engine applied that rule on realtime ticks only and on v5+ only (the load pass and v4 cut plainly oldest first).
 * v4 also keeps a line a `var` holds and drops one held only in an array (gc-var-v4: 53 lines, the var one included).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3_600_000, t0 = Date.UTC(2026, 11, 20);
// The live bar is bar 8: TradingView's history phase gives it 50 lines from earlier bars (its bar 17372, c0=50).
const hist = Array.from({ length: 8 }, (_, i) => ({ time: t0 + i * H, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
const liveBar = { time: t0 + 8 * H, open: 100, high: 101, low: 99, close: 100, volume: 1 };

const TV_LIVE = "51,52,53,54,55,50,51,52,53,54,55,50,51,52,53,54,55,50,51,52,53,54,55,50,51,52,53,54,55,50,51,52,53,54,55,"
  + "50,51,52,53,54,55,50,51,52,53,54,55,50,51,52,53,54,55,54,55,50,51,52,53,54,55,";

function liveRun(version: number, body: string, loadPass: boolean) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
  const decl = version >= 5 ? 'indicator("gc", overlay = true)' : 'study("gc", overlay = true)';
  expect(s.compile(`//@version=${version}\n${decl}\n${body}\nplot(close)\n`).errors).toEqual([]);
  s.runHistory(hist, { realtimeFollows: { time: liveBar.time } });
  s.tick(liveBar, { loadPass });
  const ctx: any = (s as any).ctx;
  return { logs: ctx.logs.map((l: any) => l.message) as string[], lines: [...ctx.drawings.values()].filter((d: any) => d.kind === "line") };
}

const LOGGED = `
c0 = line.all.size()
s = ""
for k = 0 to 60
    line.new(bar_index - 1, bar_index * 1000 + k, bar_index, bar_index * 1000 + k)
    s += str.tostring(line.all.size()) + ","
if barstate.isrealtime or bar_index == 8
    log.info("c0={0} | {1}", c0, s)`;

describe.each([5, 6])("v%i live bar, 61 lines a bar", (version) => {
  for (const loadPass of [true, false]) {
    it(`${loadPass ? "load pass" : "realtime tick"}: earlier bars' lines go first, the bar keeps its newest 55`, () => {
      const { logs, lines } = liveRun(version, LOGGED, loadPass);
      expect(logs.at(-1)).toBe(`c0=50 | ${TV_LIVE}`);
      expect(lines.map(d => d.props.y1)).toEqual(Array.from({ length: 55 }, (_, i) => 8006 + i));
    });
  }
});

describe("v4 live bar and var-held lines", () => {
  it("load pass: the bar keeps its newest 55 of 61", () => {
    const { lines } = liveRun(4, `
for k = 0 to 60
    line.new(bar_index - 1, bar_index * 1000 + k, bar_index, bar_index * 1000 + k)`, true);
    expect(lines.map(d => d.props.y1)).toEqual(Array.from({ length: 55 }, (_, i) => 8006 + i));
  });
  it("a var-held line is never deleted; an array-held one is", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    expect(s.compile(`//@version=4
study("gc", overlay = true)
var line keep = line.new(0, 5, 1, 5)
var arr = array.new_line()
if bar_index == 1
    array.push(arr, line.new(0, 7, 1, 7))
line.new(bar_index - 1, bar_index * 1000, bar_index, bar_index * 1000)
plot(close)
`).errors).toEqual([]);
    const r = s.runHistory(Array.from({ length: 120 }, (_, i) => ({ time: t0 + i * H, open: 1, high: 2, low: 0.5, close: 1, volume: 1 })));
    const ys = r.drawings.filter((d: any) => d.kind === "line").map((d: any) => d.props.y1);
    expect(ys).toContain(5);
    expect(ys).not.toContain(7);
  });
});
