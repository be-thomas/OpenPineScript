/**
 * `security(heikinashi(sym), ...)`: the engine asks the host for the BASE symbol's bars and makes the Heikin-Ashi bars
 * itself, as it does for Renko and Line Break; bars a host supplies under the `heikinashi:<symbol>` ticker are plain bars
 * and are transformed too, as on main (PR #46 review: OpenChartingView's library pipeline strips the marker, fetches
 * plain klines and supplies them under the marked name; round 4 had read those untransformed).
 *
 * TradingView probes dev-docs/tv-parity/_probes/r4e5-2026-12/h-ha-v1 .. h-ha-v6 (BINANCE:BTCUSDT 1h, 2026-12-28):
 * `security(heikinashi("EURUSD"), "D", close / open)` next to the plain `security("EURUSD", "D", open/high/low/close)`.
 * On every bar of every version the Heikin-Ashi close is the plain bar's (O + H + L + C) / 4 and each new day's open is
 * (previous open + previous close) / 2: one transform of the plain bars. The values below are the probes' rows at
 * 12:00 UTC (EURUSD's daily bar opens at 22:00 UTC). v1 and v2 read the day still forming there (lookahead was their
 * default); v3 to v6 read the day that closed at 22:00 the evening before. The plain bars are TradingView's
 * (_tvdata/EURUSD__1D.csv), from 50 days earlier, so the transform's first open has died out by 12-06.
 * Scripts are synthetic.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

// EURUSD daily bars from 2026-10-17 to 12-10 (TradingView).
const PLAIN: [number, number, number, number, number][] = [
  [1790805600000, 1.1331, 1.1337, 1.12152, 1.12386],
  [1790892000000, 1.12382, 1.12854, 1.1221, 1.12507],
  [1791151200000, 1.1257, 1.1261, 1.11613, 1.12183],
  [1791237600000, 1.12185, 1.12767, 1.1203, 1.12585],
  [1791324000000, 1.12581, 1.12629, 1.11647, 1.11967],
  [1791410400000, 1.11946, 1.1227, 1.1172, 1.12117],
  [1791496800000, 1.12117, 1.1243, 1.11877, 1.1201],
  [1791756000000, 1.11862, 1.12171, 1.11526, 1.11569],
  [1791842400000, 1.11572, 1.12046, 1.1154, 1.11979],
  [1791928800000, 1.1198, 1.12114, 1.1113, 1.11553],
  [1792015200000, 1.11553, 1.12407, 1.11553, 1.12207],
  [1792101600000, 1.12207, 1.12694, 1.1208, 1.12368],
  [1792360800000, 1.122, 1.1235, 1.1183, 1.12135],
  [1792447200000, 1.12132, 1.12608, 1.12046, 1.1237],
  [1792533600000, 1.12352, 1.1241, 1.12141, 1.12323],
  [1792620000000, 1.12323, 1.12561, 1.11886, 1.12169],
  [1792706400000, 1.1216, 1.12265, 1.11847, 1.1201],
  [1792965600000, 1.1199, 1.12266, 1.11736, 1.1174],
  [1793052000000, 1.1174, 1.1177, 1.11222, 1.11276],
  [1793138400000, 1.11276, 1.11695, 1.11131, 1.11545],
  [1793224800000, 1.11535, 1.11855, 1.11046, 1.11761],
  [1793311200000, 1.1176, 1.12147, 1.11365, 1.11577],
  [1793570400000, 1.11559, 1.12372, 1.11543, 1.11858],
  [1793656800000, 1.11875, 1.1207, 1.1175, 1.11904],
  [1793743200000, 1.11929, 1.12731, 1.11868, 1.12277],
  [1793829600000, 1.12286, 1.12682, 1.12031, 1.12165],
  [1793916000000, 1.12168, 1.12346, 1.11312, 1.1141],
  [1794175200000, 1.11351, 1.1225, 1.11351, 1.12221],
  [1794261600000, 1.12235, 1.12513, 1.11455, 1.11609],
  [1794348000000, 1.11639, 1.11701, 1.10826, 1.1087],
  [1794434400000, 1.10896, 1.1103, 1.10458, 1.1054],
  [1794520800000, 1.10507, 1.10728, 1.10202, 1.10205],
  [1794780000000, 1.1027, 1.1033, 1.09908, 1.09952],
  [1794866400000, 1.09973, 1.10236, 1.09682, 1.09969],
  [1794952800000, 1.09963, 1.0999, 1.09533, 1.09722],
  [1795039200000, 1.09738, 1.10101, 1.09556, 1.09643],
  [1795125600000, 1.0966, 1.09999, 1.0957, 1.09653],
  [1795384800000, 1.0973, 1.10058, 1.08812, 1.08998],
  [1795471200000, 1.09024, 1.09802, 1.08961, 1.09632],
  [1795557600000, 1.09645, 1.09929, 1.09314, 1.09728],
  [1795644000000, 1.09755, 1.09892, 1.09574, 1.09668],
  [1795730400000, 1.09684, 1.09865, 1.09315, 1.09322],
  [1795989600000, 1.09409, 1.0943, 1.0864, 1.08798],
  [1796076000000, 1.08784, 1.09256, 1.08524, 1.08556],
  [1796162400000, 1.08566, 1.08734, 1.08317, 1.0836],
  [1796248800000, 1.0837, 1.0844, 1.08065, 1.0816],
  [1796335200000, 1.08178, 1.08598, 1.07898, 1.08248],
  [1796594400000, 1.08153, 1.08784, 1.08153, 1.08703],
  [1796680800000, 1.08701, 1.08772, 1.08356, 1.08625],
  [1796767200000, 1.08638, 1.08954, 1.08139, 1.089],
  [1796853600000, 1.08939, 1.08977, 1.07544, 1.07615],
  [1796940000000, 1.07631, 1.08499, 1.07603, 1.07811],
  [1797199200000, 1.07857, 1.07945, 1.0737, 1.07421],
  [1797285600000, 1.07423, 1.07789, 1.07219, 1.07614],
];
const BARS = PLAIN.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 0 }));

// The Heikin-Ashi open and close TradingView showed for 12-06 .. 12-10 in the probes.
const DAYS = [
  { time: Date.UTC(2026, 11, 6, 22), hao: 1.0837373469063953, hac: 1.0844825 },
  { time: Date.UTC(2026, 11, 7, 22), hao: 1.0841099234531977, hac: 1.086135 },
  { time: Date.UTC(2026, 11, 8, 22), hao: 1.0851224617265989, hac: 1.0865774999999998 },
  { time: Date.UTC(2026, 11, 9, 22), hao: 1.0858499808632993, hac: 1.0826875 },
  { time: Date.UTC(2026, 11, 10, 22), hao: 1.0842687404316496, hac: 1.07886 },
];

const chart: Candle[] = Array.from({ length: 24 * 6 }, (_, i) => ({ time: Date.UTC(2026, 11, 7) + i * 3600_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 }));

function head(v: number): string {
  if (v === 1) return `study("t", precision=8)\n`;
  if (v <= 4) return `//@version=${v}\nstudy("t", precision=8)\n`;
  return `//@version=${v}\nindicator("t", precision=8)\n`;
}

function run(v: number, supply: (s: Session) => void) {
  const ha = v >= 5 ? `ticker.heikinashi("EURUSD")` : `heikinashi("EURUSD")`;
  const sec = v >= 5 ? "request.security" : "security";
  const body = `plot(${sec}(${ha}, "D", close), title="hac")\nplot(${sec}(${ha}, "D", open), title="hao")\n`;
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC", session: "24x7" } as any);
  const c = s.compile(head(v) + body);
  expect(c.errors).toEqual([]);
  supply(s);
  const r: any = s.runHistory(chart);
  expect(r.errors ?? []).toEqual([]);
  expect(r.warnings ?? []).toEqual([]);
  const plot = (t: string) => r.series.find((x: any) => x.title === t).data.map((p: any) => p?.value ?? null);
  // Chart rows at 12:00 UTC on 12-08 .. 12-11.
  const at = [1, 2, 3, 4].map(d => chart.findIndex(b => b.time === Date.UTC(2026, 11, 7 + d, 12)));
  return { hac: at.map(i => plot("hac")[i]), hao: at.map(i => plot("hao")[i]) };
}

describe.each([1, 2, 3, 4, 5, 6])("security() on a heikinashi ticker, v%i (h-ha probes)", (v) => {
  // 12-08 .. 12-11 at 12:00: v1/v2 the day forming (opened 22:00 the evening before), v3+ the day before it.
  const want = DAYS.slice(v <= 2 ? 1 : 0, (v <= 2 ? 1 : 0) + 4);
  it("is the Heikin-Ashi of the base symbol's bars, which are what the host is asked for", () => {
    const { hac, hao } = run(v, (s) => s.provideData("EURUSD", "D", BARS));
    expect(hac).toEqual(want.map(d => d.hac));
    expect(hao).toEqual(want.map(d => d.hao));
  });
  it("plain bars supplied under the heikinashi ticker are transformed the same", () => {
    const { hac, hao } = run(v, (s) => s.provideData("heikinashi:EURUSD", "D", BARS));
    expect(hac).toEqual(want.map(d => d.hac));
    expect(hao).toEqual(want.map(d => d.hao));
  });
  it("with nothing supplied, the warning asks for the base symbol", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "UTC", session: "24x7" } as any);
    const ha = v >= 5 ? `ticker.heikinashi("EURUSD")` : `heikinashi("EURUSD")`;
    expect(s.compile(head(v) + `plot(${v >= 5 ? "request.security" : "security"}(${ha}, "D", close))\n`).errors).toEqual([]);
    const r: any = s.runHistory(chart);
    expect(r.warnings.filter((w: string) => w.startsWith("no data was supplied"))
      .map((w: string) => /^no data was supplied for (\S+) at timeframe (\S+?):/.exec(w)!.slice(1, 3))).toEqual([["EURUSD", "D"]]);
  });
});
