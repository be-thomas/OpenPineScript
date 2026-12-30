/**
 * A variable declared in an `if` branch has its own history, which moves on only when the branch runs:
 * `x[1]` is its value the previous time the branch ran, not on the previous bar.
 *
 * TradingView probe _probes/r3h-2026-12/b2 (BINANCE:BTCUSDT 1h, v2 to v6, every version the same):
 *  - `if bar_index % 7 == 0` / `x = bar_index` / `p := nz(x[1], -1)` gives the bar index 7 bars back;
 *  - `if bar_index % 5 == 0` (nested in `if not na(close)` on v4-v6) / `y = close` / `q := y[1]` gives the
 *    close of 5 bars back;
 *  - `lbl = label.new(...)` / `label.delete(lbl[1])` in an `if bar_index % 11 == 0` branch (and the same with
 *    lines every 13 bars) leaves ONE label and ONE line (drawings.json final_count), not one per branch run.
 * v2/v3 have no labels: they use the `p = if (...)` expression form, with `n`.
 * The candles are TradingView's (50 bars from bar_index 16030, a multiple of 35, so `bar_index % 7` and
 * `% 5` fall on the same bars here); the expected p and q are its plots, p less 16030. The first run of each
 * branch has no previous one here, unlike on TradingView's longer history, so it is not compared.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const rows: number[][] = [
  [1793397600, 76721.99, 77014.01, 76721.99, 76970.35],
  [1793401200, 76970.35, 77384.01, 76930.0, 77368.77],
  [1793404800, 77368.76, 77569.86, 77271.2, 77568.81],
  [1793408400, 77568.81, 77654.44, 77380.0, 77405.99],
  [1793412000, 77405.98, 77515.06, 77325.91, 77452.0],
  [1793415600, 77452.0, 77454.83, 77136.2, 77170.74],
  [1793419200, 77170.74, 77359.74, 77114.01, 77193.47],
  [1793422800, 77193.46, 77334.01, 77193.46, 77270.01],
  [1793426400, 77270.0, 77518.01, 77250.18, 77388.85],
  [1793430000, 77388.86, 77480.76, 77313.6, 77356.0],
  [1793433600, 77356.0, 77537.0, 77262.72, 77358.26],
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
  [1793545200, 78055.85, 78138.01, 77983.85, 77988.03],
  [1793548800, 77988.03, 78150.01, 77976.0, 78149.99],
  [1793552400, 78150.0, 78172.7, 77964.0, 77980.54],
  [1793556000, 77980.54, 77996.89, 77870.0, 77892.0],
  [1793559600, 77892.01, 77902.01, 77622.81, 77799.29],
  [1793563200, 77799.29, 77929.5, 77717.75, 77906.33],
  [1793566800, 77906.34, 77977.1, 77834.0, 77889.64],
  [1793570400, 77889.65, 77914.67, 77620.0, 77823.88],
  [1793574000, 77823.88, 78422.23, 77820.56, 78354.0],
];
const candles: Candle[] = rows.map(([t, o, h, l, c]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: 1 }));
/** TradingView's p (bar index less 16030; -2 = branch not run) and q (null = na) on those bars. */
const TV_P: (number | null)[] = [-7.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 0.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 7.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 14.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 21.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 28.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 35.0, -2.0, -2.0, -2.0, -2.0, -2.0, -2.0, 42.0];
const TV_Q: (number | null)[] = [77192.45, null, null, null, null, 76970.35, null, null, null, null, 77170.74, null, null, null, null, 77358.26, null, null, null, null, 77543.02, null, null, null, null, 77635.25, null, null, null, null, 77582.02, null, null, null, null, 77820.73, null, null, null, null, 78125.26, null, null, null, null, 78055.84, null, null, null, null];

const legacy = (v: number) => `//@version=${v}
study("lbh_v${v}")
p = if (n % 7 == 0)
    x = n
    nz(x[1], -1)
else
    -2
q = if (n % 5 == 0)
    y = close
    y[1]
else
    na
plot(p, title="p")
plot(q, title="q")
`;
const modern = (v: number) => `//@version=${v}
${v === 4 ? "study" : "indicator"}("lbh_v${v}", overlay=false, max_labels_count=500, max_lines_count=500)
float p = -2
if bar_index % 7 == 0
    x = bar_index
    p := nz(x[1], -1)
float q = na
if not na(close)
    if bar_index % 5 == 0
        y = close
        q := y[1]
if bar_index % 11 == 0
    lbl = label.new(bar_index, high, "A")
    label.delete(lbl[1])
if bar_index % 13 == 0
    ln = line.new(bar_index, low, bar_index + 1, low)
    line.delete(ln[1])
plot(p, title="p")
plot(q, title="q")
`;

function run(src: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  const col = (t: string) => r.series.find((x: any) => x.title === t).data.map((d: any) => {
    const v = d?.value; return typeof v === "number" && Number.isNaN(v) ? null : v ?? null;
  });
  return { p: col("p"), q: col("q"), drawings: r.drawings };
}

describe.each([2, 3, 4, 5, 6])("v%i: a block-local's history is per run of its block", (v) => {
  it("x[1] is the previous run's value", () => {
    const { p, q, drawings } = run(v <= 3 ? legacy(v) : modern(v));
    // From the second run of each branch (bars 7 and 5) on.
    expect(p.slice(7)).toEqual(TV_P.slice(7));
    expect(q.slice(5)).toEqual(TV_Q.slice(5));
    if (v >= 4) {
      expect(drawings.filter((d: any) => d.kind === "label").length).toBe(1);
      expect(drawings.filter((d: any) => d.kind === "line").length).toBe(1);
    }
  });
});

describe.each([2, 3, 4, 5, 6])("v%i: a block-local's self-read at the first skipped bar", (v) => {
  it("y = nz(y[1]) + 1 in a branch run every third bar counts its runs from the first one", () => {
    const cond = v <= 3 ? "n % 3 == 0" : "bar_index % 3 == 0";
    // v2 lets a declaration read itself; v3 on declare, then :=.
    const src = v <= 3 ? `//@version=${v}
study("t")
r = na
if ${cond}
${v === 2 ? "    y = nz(y[1]) + 1" : "    y = 0.0\n    y := nz(y[1]) + 1"}
    r := y
plot(r, title="p")
plot(r, title="q")
` : `//@version=${v}
${v === 4 ? "study" : "indicator"}("t")
float r = na
if ${cond}
    y = 0.0
    y := nz(y[1]) + 1
    r := y
plot(r, title="p")
plot(r, title="q")
`;
    const { p } = run(src);
    expect(p.slice(0, 13)).toEqual([1, null, null, 2, null, null, 3, null, null, 4, null, null, 5]);
  });
});
