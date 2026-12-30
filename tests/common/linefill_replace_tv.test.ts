/**
 * linefill.new on a pair of lines that already has a linefill replaces it, in either
 * argument order. TradingView probe dev-docs/tv-parity/_probes/drawings-2026-12/linefill-semantics
 * (linefill-semantics-out): S0 `linefill.new(u, d)` on every bar leaves 1 (not one per
 * bar); S1 the same pair twice adds 1, not 2; S2 the reversed pair adds nothing; S3
 * line.delete takes its linefill with it; S4 20 distinct pairs with max_lines_count = 10
 * leave 13 lines and 15 linefills (the lines' limit does not take their linefills).
 * The probe also shows `linefill.get_line1(f1)` on the replaced f1 still returns a
 * line, so the new call takes over the existing linefill (new colour) instead of
 * deleting it.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 5 }, (_, i) => ({ time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 }));

const probe = (v: string) => `//@version=${v}
indicator("t", overlay = true, max_lines_count = 10)
var line u = line.new(bar_index, high, bar_index + 1, high)
var line d = line.new(bar_index, low, bar_index + 1, low)
linefill.new(u, d, color.new(color.green, 80))
if barstate.islast
    log.info("S0|lf=" + str.tostring(linefill.all.size()) + "|lines=" + str.tostring(line.all.size()))
    l1 = line.new(bar_index - 5, high, bar_index, high)
    l2 = line.new(bar_index - 5, low, bar_index, low)
    f1 = linefill.new(l1, l2, color.red)
    f2 = linefill.new(l1, l2, color.blue)
    log.info("S1|lf=" + str.tostring(linefill.all.size()) + "|f1line1=" + str.tostring(na(linefill.get_line1(f1)) ? "na" : "ok"))
    f3 = linefill.new(l2, l1, color.green)
    log.info("S2|lf=" + str.tostring(linefill.all.size()))
    line.delete(l1)
    log.info("S3|lf=" + str.tostring(linefill.all.size()) + "|lines=" + str.tostring(line.all.size()))
    for i = 0 to 19
        x = line.new(bar_index - 3, close + i, bar_index, close + i)
        y = line.new(bar_index - 3, close - i, bar_index, close - i)
        linefill.new(x, y, color.yellow)
    log.info("S4|lf=" + str.tostring(linefill.all.size()) + "|lines=" + str.tostring(line.all.size()))
plot(close)
`;

describe.each(["5", "6"])("linefill.new on an existing pair, v%s", (v) => {
  it("matches the TradingView probe counts", () => {
    const s = new Session();
    expect(s.compile(probe(v)).errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors).toEqual([]);
    expect(r.logs.map((l: any) => l.message)).toEqual([
      "S0|lf=1|lines=2",
      "S1|lf=2|f1line1=ok",
      "S2|lf=2",
      "S3|lf=1|lines=3",
      "S4|lf=15|lines=13",
    ]);
  });
});
