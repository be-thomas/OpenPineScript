/**
 * A series handed to a user function as a KEYWORD argument has the parameter's history, as a positional one
 * does: `p[1]` in a branch that runs only now and then is the argument of the previous call (the previous
 * bar here), not the value the last time the branch ran.
 *
 * TradingView probe _probes/r3h-2026-12/b3 (BINANCE:BTCUSDT 1h, kwh_v4/v5/v6): `g(x, k) => ... if bar_index % k
 * == 0 / r := x[1]` gives the same column for `g(s, 3)`, `g(x = s, k = 3)` and `g(k = 3, x = s)` on all 1372
 * bars, and `h(src)` (keeps `src[1]` when the 120-minute bar changes) gives the same for `h(raw)` and
 * `h(src = raw)`, raw being a 120-minute request.security. The engine read a keyword argument as an outer
 * variable, so `g(x = s, k = 3)` was 3 bars late, and SimpleCryptoLife/HighTimeframeSampling's f_HTF_Float called
 * with keyword arguments one higher-timeframe bar late.
 * The candles are TradingView's (30 bars starting on a bar where bar_index % 3 == 0); TV_NAMED is its
 * `g(x = s, k = 3)` plot on them (-1 = branch not run). The first run has no previous bar here, so it is skipped.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const rows: number[][] = [
  [1793437200, 77358.27, 77483.31, 77358.26, 77473.28],
  [1793440800, 77473.27, 77550.01, 77405.05, 77424.17],
  [1793444400, 77424.17, 77699.99, 77417.54, 77618.97],
  [1793448000, 77618.97, 77745.33, 77525.3, 77557.45],
  [1793451600, 77557.45, 77623.95, 77455.1, 77543.02],
  [1793455200, 77543.01, 77597.22, 77438.0, 77440.0],
  [1793458800, 77440.01, 77638.37, 77392.01, 77622.01],
  [1793462400, 77622.01, 77696.01, 77576.71, 77626.27],
  [1793466000, 77626.28, 77796.01, 77568.0, 77718.9],
  [1793469600, 77718.9, 77767.17, 77632.0, 77635.25],
  [1793473200, 77635.25, 77691.59, 77562.94, 77588.83],
  [1793476800, 77588.83, 77647.78, 77562.0, 77565.87],
  [1793480400, 77565.87, 77682.01, 77450.0, 77682.01],
  [1793484000, 77682.0, 77764.01, 77537.83, 77548.01],
  [1793487600, 77548.01, 77596.26, 77515.3, 77582.02],
  [1793491200, 77582.02, 77715.5, 77517.2, 77690.41],
  [1793494800, 77690.41, 77783.79, 77662.91, 77728.38],
  [1793498400, 77728.38, 77897.03, 77665.64, 77742.02],
  [1793502000, 77742.02, 77862.15, 77729.51, 77802.0],
  [1793505600, 77802.01, 77858.04, 77721.14, 77820.73],
  [1793509200, 77820.73, 77922.0, 77789.4, 77922.0],
  [1793512800, 77922.0, 78068.0, 77900.0, 78035.6],
  [1793516400, 78035.61, 78035.61, 77850.0, 77991.28],
  [1793520000, 77991.28, 78285.0, 77931.39, 78284.98],
  [1793523600, 78284.98, 78284.98, 77968.0, 78125.26],
  [1793527200, 78125.25, 78166.34, 78003.66, 78037.88],
  [1793530800, 78037.88, 78037.89, 77913.66, 77962.62],
  [1793534400, 77962.63, 78025.53, 77749.09, 77890.02],
  [1793538000, 77890.01, 78042.31, 77890.01, 78035.45],
  [1793541600, 78035.45, 78123.52, 77922.99, 78055.84],
];
const candles: Candle[] = rows.map(([t, o, h, l, c]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: 1 }));
const TV_NAMED: number[] = [154716.52, -1.0, -1.0, 155237.94, -1.0, -1.0, 154880.0, -1.0, -1.0, 155437.8, -1.0, -1.0, 155131.74, -1.0, -1.0, 155164.04, -1.0, -1.0, 155484.04, -1.0, -1.0, 155844.0, -1.0, -1.0, 156569.96, -1.0, -1.0, 155925.24, -1.0, -1.0];

const src = (v: number) => `//@version=${v}
${v === 4 ? "study" : "indicator"}("kwh_v${v}", overlay=false)
g(x, k) =>
    float r = -1.0
    if bar_index % k == 0
        r := x[1]
    r
h(src) =>
    var float keep = na
    if ${v === 4 ? 'change(time("120")) != 0' : 'timeframe.change("120")'}
        keep := src[1]
    keep
s = close * 2
raw = ${v === 4 ? "security" : "request.security"}(syminfo.tickerid, "120", close)
plot(g(s, 3), title="pos")
plot(g(x=s, k=3), title="named")
plot(g(k=3, x=s), title="named_rev")
plot(h(raw), title="h_pos")
plot(h(src=raw), title="h_named")
`;

describe.each([4, 5, 6])("v%i keyword argument history", (v) => {
  it("equals the positional call's", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(src(v)).errors).toEqual([]);
    const r: any = s.runHistory(candles);
    const col = (t: string) => r.series.find((x: any) => x.title === t).data.map((d: any) => d?.value ?? NaN);
    expect(col("named").slice(1)).toEqual(TV_NAMED.slice(1));
    expect(col("named_rev").slice(1)).toEqual(TV_NAMED.slice(1));
    expect(col("pos").slice(1)).toEqual(TV_NAMED.slice(1));
    expect(col("h_named")).toEqual(col("h_pos"));
    expect(col("h_pos").filter((x: number) => !Number.isNaN(x)).length).toBeGreaterThan(5);
  });
});
