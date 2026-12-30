/**
 * ta.wma / ta.linreg / ta.percentrank called on every bar read their window in place.
 *
 * These read their source by bars (TradingView probes r3h2-2026-12 c1, c3), so a call skipped on some bars needs a
 * window rebuilt from the calls on record. Called on every bar, the window is simply the last `length` calls, and
 * rebuilding it per bar made a length-2000 linreg 4.6x slower and wma/percentrank/dev/cci/cog about 2x (PR #45
 * review). The values must stay the ones TradingView's float order gives (fx1-2026-12/p4-algos, bit-identical):
 * recomputed here from the closes, oldest first, the same sums in the same order.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const N = 14000, L = 2000;
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const closes: number[] = [];
{ let p = 100; for (let i = 0; i < N; i++) { p = Math.max(1, p + (rnd() - 0.5) * 2); closes.push(p); } }
const bars = closes.map((c, i) => ({ time: Date.UTC(2024, 0, 1) + i * 3600e3, open: c, high: c + 1, low: c - 1, close: c, volume: 1 }));

function wma(i: number): number {
  if (i < L - 1) return NaN;
  let num = 0;
  for (let k = 0; k < L; k++) num += closes[i - L + 1 + k] * (k + 1);
  return num / (L * (L + 1) / 2);
}
function linreg(i: number): number {
  if (i < L - 1) return NaN;
  let sx = 0, sy = 0, sxy = 0, sx2 = 0;
  for (let k = 0; k < L; k++) { const y = closes[i - L + 1 + k], x = k + 1; sx += x; sy += y; sxy += x * y; sx2 += x * x; }
  const slope = (L * sxy - sx * sy) / (L * sx2 - sx * sx);
  return sy / L - slope * sx / L + slope + slope * (L - 1);
}
function percentrank(i: number): number {
  if (i < L) return NaN;
  let c = 0;
  for (let k = 0; k < L; k++) if (closes[i - L + k] <= closes[i]) c++;
  return 100 * c / L;
}

describe("long windows called on every bar", () => {
  it("equal TradingView's sums and run without a copy per bar", () => {
    const s: any = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", timezone: "Etc/UTC", session: "24x7" } as any);
    const c: any = s.compile(`//@version=6
indicator("t")
plot(ta.wma(close, ${L}), "wma")
plot(ta.linreg(close, ${L}, 0), "linreg")
plot(ta.percentrank(close, ${L}), "pr")
`);
    expect(c.errors).toEqual([]);
    const t0 = performance.now();
    const r: any = s.runHistory(bars);
    const ms = performance.now() - t0;
    expect(r.errors).toEqual([]);
    const col = (k: number) => r.series[k].data.map((d: any) => (d?.value ?? NaN));
    const pick = (xs: number[]) => [L - 2, L - 1, L, 3000, N - 1].map((i) => xs[i]);
    expect(pick(col(0))).toEqual(pick(closes.map((_, i) => wma(i))));
    expect(pick(col(1))).toEqual(pick(closes.map((_, i) => linreg(i))));
    expect(pick(col(2))).toEqual(pick(closes.map((_, i) => percentrank(i))));
    // A 2000-value copy per bar per call was about 0.95 s here (three calls, 14,000 bars); in place about 0.2 s.
    expect(ms).toBeLessThan(600);
  });
});
