/**
 * A LOWER-timeframe request.security on the live (forming) chart bar.
 *
 * TradingView probes r2l-2026-12 p1, p2 and p3 (BINANCE:BTCUSDT 1h, `security(tickerid, "15", close / volume / cum(1))`,
 * 45-90 s of live ticks, every study frame read from the chart's websocket):
 * - v3, v4, v5 and v6: on the live bar the request reads the intrabar still forming at the tick. Its close is the
 *   live close on every frame, its volume is the forming 15m bar's volume so far (75.33 against the hour's 572.67),
 *   and `cum(1)` counts up to that intrabar (history ended at 40312 on the 21:00 bar; the 22:00 bar read 40315 at
 *   22:3x and 40316 at 22:4x). The load pass reads it too (first frame: the 15m close equals the live close).
 * - v1 and v2: the live bar reads its FIRST intrabar (the 22:00 15m bar: the same close, volume and count, 40313, on
 *   every frame), as their history reads each chart bar's first intrabar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000, M = 15 * 60_000, t0 = Date.UTC(2026, 0, 1), HOURS = 50;
const bar15 = (i: number) => ({ time: t0 + i * M, open: 99.5 + i, high: 101 + i, low: 99 + i, close: 100 + i, volume: 10 + i });
const m15All = Array.from({ length: HOURS * 4 + 4 }, (_, i) => bar15(i));
const hourOf = (p: any[], time: number) => ({ time, open: p[0].open, high: Math.max(...p.map((x) => x.high)),
  low: Math.min(...p.map((x) => x.low)), close: p.at(-1).close, volume: p.reduce((a, b) => a + b.volume, 0) });
const hist = Array.from({ length: HOURS }, (_, h) => hourOf(m15All.slice(h * 4, h * 4 + 4), t0 + h * H));
const liveT = t0 + HOURS * H;
/** the live hour as it stands when `k` of its 15m bars have opened (the k-th still forming) */
const liveAt = (k: number) => hourOf(m15All.slice(HOURS * 4, HOURS * 4 + k), liveT);
const m15Upto = (k: number) => m15All.slice(0, HOURS * 4 + k);

function script(v: number) {
  const tk = v >= 4 ? "syminfo.tickerid" : "tickerid", sec = v >= 5 ? "request.security" : "security", cum = v >= 5 ? "ta.cum" : "cum";
  return `${v > 1 ? `//@version=${v}\n` : ""}${v >= 5 ? "indicator" : "study"}("t")
c = ${sec}(${tk}, "15", close)
vo = ${sec}(${tk}, "15", volume)
n = ${sec}(${tk}, "15", ${cum}(1))
plot(c, "c")
plot(vo, "vo")
plot(n, "n")
`;
}

function start(v: number, k: number) {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  expect(s.compile(script(v)).errors).toEqual([]);
  s.provideData("BINANCE:BTCUSDT", "15", m15Upto(k));
  const r: any = s.runHistory(hist, { realtimeFollows: { time: liveT } });
  expect(r.errors).toEqual([]);
  return s;
}
const last = (s: Session) => {
  const out: Record<string, number> = {};
  for (const ser of (s.render() as any).series ?? []) out[ser.title] = ser.data.at(-1)?.value;
  return out;
};
// the forming intrabar when 3 of the live hour's 15m bars have opened: index HOURS*4+2
const forming = bar15(HOURS * 4 + 2), first = bar15(HOURS * 4);

describe.each([3, 4, 5, 6])("v%i: a lower timeframe on the live bar reads the forming intrabar", (v) => {
  it("on a realtime tick", () => {
    const s = start(v, 3);
    s.tick(liveAt(3));
    expect(last(s)).toEqual({ c: forming.close, vo: forming.volume, n: HOURS * 4 + 3 });
  });

  it("on the load pass", () => {
    const s = start(v, 3);
    s.tick(liveAt(3), { loadPass: true });
    expect(last(s)).toEqual({ c: forming.close, vo: forming.volume, n: HOURS * 4 + 3 });
  });

  it("moves to the next intrabar once the host gives it, and the closed ones are not counted twice", () => {
    const s = start(v, 2);
    s.tick(liveAt(2));
    expect(last(s).n).toBe(HOURS * 4 + 2);
    s.provideData("BINANCE:BTCUSDT", "15", m15Upto(3));
    s.tick(liveAt(3));
    expect(last(s)).toEqual({ c: forming.close, vo: forming.volume, n: HOURS * 4 + 3 });
    s.tick({ ...liveAt(3) });
    expect(last(s).n).toBe(HOURS * 4 + 3);
  });
});

describe.each([1, 2])("v%i: a lower timeframe on the live bar reads the chart bar's first intrabar", (v) => {
  it("on a realtime tick", () => {
    const s = start(v, 3);
    s.tick(liveAt(3));
    expect(last(s)).toEqual({ c: first.close, vo: first.volume, n: HOURS * 4 + 1 });
  });
});
