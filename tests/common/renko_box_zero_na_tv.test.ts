/**
 * A Traditional Renko box of 0 or na stops the script when the Renko ticker is requested, in v1-v6, instead of
 * reading na with a "no data was supplied" warning for the chart's own symbol (TradingView BINANCE:BTCUSDT 1h, probes
 * r4rev-2026-12 h_z_v1..v6: RE10001 "Invalid value of the 'param' argument (0.0) in the 'renko' function. It must be
 * > 0."; h_na_v1..v6: RE10060 "Invalid symbol: ..." naming the Renko ticker).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 50 }, (_, i) => {
  const c = 90000 + Math.sin(i / 4) * 500;
  return { time: Date.UTC(2026, 0, 1) + i * 3600000, open: c, high: c + 100, low: c - 100, close: c, volume: 1 };
});
const src = (v: number, box: string) => v <= 3
  ? `${v === 1 ? "" : `//@version=${v}\n`}study("p")\nr = renko(tickerid, "close", "Traditional", ${box})\nplot(security(r, period, close), "rc")\n`
  : v === 4
    ? `//@version=4\nstudy("p")\nr = renko(syminfo.tickerid, "Traditional", ${box})\nplot(security(r, timeframe.period, close), "rc")\n`
    : `//@version=${v}\nindicator("p")\nr = ticker.renko(syminfo.tickerid, "Traditional", ${box})\nplot(request.security(r, timeframe.period, close), "rc")\n`;

describe("Renko box of 0 or na (TradingView v1-v6)", () => {
  for (const v of [1, 2, 3, 4, 5, 6]) {
    for (const [box, msg] of [["0", "Invalid value of the 'param' argument (0.0) in the 'renko' function. It must be > 0."], ["na", "Invalid symbol: "]]) {
      it(`v${v} box ${box}`, () => {
        const s = new Session();
        s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
        expect(s.compile(src(v, box)).errors ?? []).toEqual([]);
        const r: any = s.runHistory(bars);
        expect(r.errors.map((e: any) => e.bar)).toEqual([0]);
        expect(r.errors[0].message.startsWith(msg)).toBe(true);
        expect((r.warnings ?? []).filter((w: string) => w.includes("no data was supplied"))).toEqual([]);
      });
    }
  }
});
