/**
 * A `var` table, label and box first created inside `if barstate.islast` stay on every later live tick, through the
 * load pass and the ticks after it.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch16 e6-v-nesteddraw v5 and v6,
 * batch17 e6-w-nesteddraw v4): a varip counter of executions on the live bar and three varip counters of the
 * executions where the table, label and box were not na all read the same at the end of the capture (v4 149 of 149,
 * v5 146 of 146, v6 102 of 102), and the final frame holds one table, one label and one box. An engine that rolled a `var` back to
 * na but kept its "already initialised" mark lost all three after the first execution (counters 1 of 5, no drawings).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3, t0 = Date.UTC(2026, 0, 1), N = 30;
const bars = Array.from({ length: N }, (_, i) => ({ time: t0 + i * H, open: 100 + i, high: 103 + i, low: 98 + i, close: 101 + i, volume: 60 }));

function script(v: number): string {
  const ts = v === 4 ? "tostring" : "str.tostring";
  const head = v === 4 ? `study("nested var drawings", overlay=true)` : `indicator("nested var drawings", overlay=true)`;
  // v4 refuses na() on a table (TradingView: "Cannot call 'na' with 'x'=series[table]"): its label and box are read.
  const okT = v === 4 ? "okT := okT + 1" : "okT := okT + (na(t) ? 0 : 1)";
  const okL = v === 4 ? "okL := okL + (na(label.get_x(l)) ? 0 : 1)" : "okL := okL + (na(l) ? 0 : 1)";
  const okB = v === 4 ? "okB := okB + (na(box.get_left(b)) ? 0 : 1)" : "okB := okB + (na(b) ? 0 : 1)";
  return `//@version=${v}
${head}
varip int ticks = 0
varip int okT = 0
varip int okL = 0
varip int okB = 0
if barstate.islast
    var table t = table.new(position.top_right, 1, 1)
    var label l = label.new(bar_index, high, "L")
    var box b = box.new(bar_index, high, bar_index + 1, low)
    table.cell(t, 0, 0, "T" + ${ts}(ticks))
    label.set_text(l, "L" + ${ts}(ticks))
    box.set_right(b, bar_index + 2)
    ticks := ticks + 1
    ${okT}
    ${okL}
    ${okB}
plot(ticks, title="ticks")
plot(okT, title="okT")
plot(okL, title="okL")
plot(okB, title="okB")
`;
}

describe("var drawings first created on the live bar", () => {
  for (const v of [4, 5, 6]) {
    for (const load of [true, false]) {
      it(`v${v}: every live execution${load ? " after the load pass" : ""} sees them, and the frame holds one of each`, () => {
        const s: any = new Session();
        s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
        const c: any = s.compile(script(v));
        expect(c.errors).toEqual([]);
        s.runHistory(bars.slice(0, -1), { realtimeFollows: { time: bars[N - 1].time } });
        const L = bars[N - 1];
        s.tick({ ...L, close: L.close - 1 }, load ? { loadPass: true } : {});
        for (let k = 0; k < 4; k++) s.tick({ ...L, close: L.close + k * 0.1 });
        const r: any = s.render();
        const at = (t: string) => r.series.find((x: any) => x.title === t).data.at(-1)?.value;
        expect(at("ticks")).toBe(5);
        expect([at("okT"), at("okL"), at("okB")]).toEqual([5, 5, 5]);
        const kinds: Record<string, number> = {};
        for (const d of r.drawings ?? []) kinds[d.kind] = (kinds[d.kind] ?? 0) + 1;
        expect(kinds).toEqual({ table: 1, label: 1, box: 1 });
        expect(r.drawings.find((d: any) => d.kind === "label").props.text).toBe("L4");
      });
    }
  }
});
