/**
 * A lower-timeframe request on the live chart bar, AFTER its load pass: every realtime tick reads the forming intrabar
 * anew, and the load pass's partial intrabar stays out of the requested context's history.
 *
 * TradingView probe r2review-2026-12 f1 (BINANCE:BTCUSDT 1h, 2026-12-26 03:00 live bar, 90 s of live ticks, every study
 * frame decoded from the chart's websocket; `security(tickerid, "15", close / volume / cum(1) / sma(close, 3))`):
 * - load frame (isrealtime 0): close 49496.22 (v4) / 49511.23 (v5); the 15m close is the live close, its volume the
 *   forming 03:30 bar's (86.6007 / 111.3162), cum(1) 40335 (three intrabars into the hour), sma(close, 3) 49429.5267 /
 *   49434.53: the 03:00 and 03:15 closes sum to 98792.36 in both.
 * - the realtime frames after it (isrealtime 1): the 15m close follows the live close (49494.37 next in v4, 49508.83 in
 *   v5), the volume grows (86.748 / 111.4754), cum(1) stays 40335, and sma(close, 3) is (98792.36 + live) / 3
 *   (49428.91 / 49433.73). v3 and v6 the same.
 * The engine committed the load pass's intrabar (the load pass reads as history), so every later tick kept 49496.22 and
 * 86.6007, and the sma took the partial bar as a closed one.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000, M = 15 * 60_000, t0 = Date.UTC(2026, 11, 24), HOURS = 51;
const bar15 = (i: number) => ({ time: t0 + i * M, open: 49300 + i, high: 49400 + i, low: 49200 + i, close: 49350 + i, volume: 20 });
const m15 = Array.from({ length: HOURS * 4 }, (_, i) => bar15(i));
// the live hour 03:00: 03:00 and 03:15 closed (closes summing to 98792.36), 03:30 forming
const liveT = t0 + HOURS * H;
const c0 = { time: liveT, open: 49530.9, high: 49621.32, low: 49300, close: 49400.0, volume: 300 };
const c1 = { time: liveT + M, open: 49400.0, high: 49560, low: 49350, close: 49392.36, volume: 260.6 };
const forming = (close: number, volume: number) => ({ time: liveT + 2 * M, open: 49392.36, high: 49600, low: 49380, close, volume });
const hourOf = (p: any[], time: number) => ({ time, open: p[0].open, high: Math.max(...p.map((x) => x.high)),
  low: Math.min(...p.map((x) => x.low)), close: p.at(-1).close, volume: p.reduce((a, b) => a + b.volume, 0) });
const hist = Array.from({ length: HOURS }, (_, h) => hourOf(m15.slice(h * 4, h * 4 + 4), t0 + h * H));

function script(v: number) {
  const tk = v >= 4 ? "syminfo.tickerid" : "tickerid", sec = v >= 5 ? "request.security" : "security";
  const ta = (f: string) => (v >= 5 ? `ta.${f}` : f);
  return `//@version=${v}
${v >= 5 ? "indicator" : "study"}("t")
plot(${sec}(${tk}, "15", close), "m15")
plot(${sec}(${tk}, "15", volume), "m15v")
plot(${sec}(${tk}, "15", ${ta("cum")}(1)), "m15n")
plot(${sec}(${tk}, "15", ${ta("sma")}(close, 3)), "m15s")
`;
}
const last = (s: Session) => {
  const out: Record<string, number> = {};
  for (const ser of (s.render() as any).series ?? []) out[ser.title] = ser.data.at(-1)?.value;
  return out;
};

describe.each([3, 4, 5, 6])("v%i: a 15m request on the live 1h bar after its load pass (r2review f1)", (v) => {
  it("each tick reads the forming intrabar anew", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
    expect(s.compile(script(v)).errors).toEqual([]);
    const at = (close: number, volume: number) => {
      s.provideData("BINANCE:BTCUSDT", "15", [...m15, c0, c1, forming(close, volume)]);
      return hourOf([c0, c1, forming(close, volume)], liveT);
    };
    const r: any = s.runHistory(hist, { realtimeFollows: { time: liveT } });
    expect(r.errors).toEqual([]);
    s.tick(at(49496.22, 86.6007), { loadPass: true });
    let o = last(s);
    expect(o.m15).toBe(49496.22);
    expect(o.m15v).toBe(86.6007);
    expect(o.m15n).toBe(HOURS * 4 + 3);
    expect(o.m15s).toBeCloseTo(49429.5267, 4);
    s.tick(at(49494.37, 86.748));
    o = last(s);
    expect(o.m15).toBe(49494.37);
    expect(o.m15v).toBe(86.748);
    expect(o.m15n).toBe(HOURS * 4 + 3);
    expect(o.m15s).toBeCloseTo(49428.91, 4);
    s.tick(at(49480.53, 92.5));
    o = last(s);
    expect(o.m15).toBe(49480.53);
    expect(o.m15n).toBe(HOURS * 4 + 3);
    expect(o.m15s).toBeCloseTo((98792.36 + 49480.53) / 3, 4);
  });
});
