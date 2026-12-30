/**
 * plotcandle and plotbar on a bar whose colour is na keep the bar's OHLC (probe _probes/r4e7-2026-12/pc1,
 * BINANCE:BTCUSDT 1h, 2026-12-28, v4, v5 and v6; v1-v3 have no plotcandle with these arguments). TradingView
 * exports the values with an na colour on 246 of 246 such bars, for plotcandle with color, wickcolor and
 * bordercolor all na, for plotcandle with only color given, and for plotbar; nothing is drawn there.
 * The bars below are 30 consecutive bars of the v5 run; TradingView's colour is na on bars 16, 20, 22 and 26
 * (|close - open| <= 30) and its OHLC columns equal the bar's OHLC on every bar.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const OHLC: number[][] = [[81808.0,81996.01,81603.52,81974.0],[81974.01,82356.2,81910.44,82113.4],[82113.41,82438.28,82045.45,82427.72],[82427.73,82521.38,82209.2,82250.01],[82250.0,82617.23,82224.84,82352.39],[82352.39,82660.0,82352.38,82574.75],[82574.75,82666.0,82494.0,82664.01],[82664.01,82749.5,82522.0,82704.0],[82704.0,82704.01,82550.0,82658.01],[82658.01,82726.41,82400.0,82567.04],[82567.03,83528.98,82464.96,83246.82],[83246.82,83418.0,82935.14,83031.68],[83031.69,83172.01,82492.0,82627.6],[82627.59,83304.93,82468.99,83040.2],[83040.2,83084.01,82822.0,82884.0],[82884.0,83016.0,82716.69,82746.0],[82746.01,82788.01,82519.15,82717.85],[82717.85,82737.59,82329.6,82458.73],[82458.73,82573.44,82285.71,82337.03],[82337.03,82525.89,82317.6,82514.01],[82514.01,82598.02,82509.57,82536.78],[82536.79,82647.51,82446.0,82635.95],[82635.94,82686.0,82580.68,82635.55],[82635.56,82644.86,82545.82,82564.35],[82564.35,82767.71,82564.34,82694.0],[82694.0,82724.94,82614.02,82619.96],[82619.96,82646.27,82560.0,82596.83],[82596.84,82724.94,82596.83,82686.87],[82686.87,82844.01,82666.02,82844.01],[82844.0,82892.01,82709.06,82738.01]];

describe.each(["4", "5", "6"])("plotcandle / plotbar with an na colour keep their OHLC (v%s)", (v) => {
  it("exports open, high, low and close on every bar", () => {
    const decl = Number(v) >= 5 ? 'indicator("t", overlay=true)' : 'study("t", overlay=true)';
    const src = `//@version=${v}
${decl}
up = close > open + 30
dn = close < open - 30
c = up ? color.green : dn ? color.red : na
plotcandle(open, high, low, close, title="cnd", color=c, wickcolor=c, bordercolor=c)
plotbar(open, high, low, close, title="bar", color=c)
plotcandle(open, high, low, close, title="cnd2", color=c)
`;
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", mintick: 0.01 } as any);
    expect(s.compile(src).errors).toEqual([]);
    const r: any = s.runHistory(OHLC.map(([o, h, l, c], i) => ({ time: (1_790_000_000 + i * 3600) * 1000, open: o, high: h, low: l, close: c, volume: 1 })));
    for (const t of ["cnd", "bar", "cnd2"]) {
      const d = r.series.find((x: any) => x.title === t).data;
      OHLC.forEach((b, i) => expect([t, i, d[i] && [d[i].open, d[i].high, d[i].low, d[i].close]]).toEqual([t, i, b]));
      for (const i of [16, 20, 22, 26]) expect([t, i, d[i].color]).toEqual([t, i, "#00000000"]);
    }
  });
});
