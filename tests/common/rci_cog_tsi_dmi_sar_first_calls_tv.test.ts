/**
 * More window functions called from some bar on (TradingView, BINANCE:BTCUSDT 1h, probe r3h2-2026-12 c2 xB_v6):
 * - rci reads linreg's ring (zero-filled, length+1 slots by bar): its first call is 70.71 = the rank correlation
 *   with four zeros, where the engine waited for `length` calls.
 * - cog reads the source by bars and its math.sum over the last calls.
 * - tsi smooths with long_length first (its third argument): ema(ema(pc, long), short). The engine had the two
 *   lengths the other way round, which agrees once warm but not on the first values.
 * - dmi's directional movement is na on the first call (no previous high), and rma leaves it out.
 * - sar seeds on the chart's bar 1 only: called first on a later bar it is na throughout.
 * Plus linreg, percentrank, pivots, wma, alma, mom, swma, hma, dev and cci at other lengths.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

// TradingView BINANCE:BTCUSDT 1h, 2026-12-25 22:00 to 2026-12-26 20:00 (probe r3h2-2026-12 c2 xB_v6)
const CANDLES_X = [
  [1798221600, 49400.0, 49534.94, 49340.1, 49490.85, 310.34034],
  [1798225200, 49490.85, 49540.29, 49355.97, 49462.01, 281.83342],
  [1798228800, 49462.0, 49496.09, 49277.1, 49400.12, 362.08354],
  [1798232400, 49400.11, 50077.82, 49397.03, 49823.55, 1007.8216],
  [1798236000, 49823.65, 50299.0, 49691.21, 49939.94, 1246.16511],
  [1798239600, 49939.93, 50107.55, 49843.17, 49907.12, 511.49722],
  [1798243200, 49907.11, 50044.73, 49683.35, 49914.87, 710.43588],
  [1798246800, 49914.88, 50087.53, 49793.65, 50013.41, 697.22989],
  [1798250400, 50013.42, 50143.45, 49453.29, 49530.91, 1414.66825],
  [1798254000, 49530.9, 49621.32, 48867.83, 49024.12, 1596.12213],
  [1798257600, 49024.12, 49110.0, 48741.45, 49087.78, 1039.82807],
  [1798261200, 49087.78, 49140.53, 48922.03, 49002.79, 355.16388],
  [1798264800, 49002.79, 49064.86, 48917.31, 48976.05, 785.59177],
  [1798268400, 48976.05, 49285.41, 48935.81, 49230.27, 805.02704],
  [1798272000, 49230.26, 49318.54, 49087.07, 49141.78, 404.04757],
  [1798275600, 49141.79, 49196.72, 48795.18, 48848.98, 463.28933],
  [1798279200, 48848.98, 49468.0, 48688.0, 49389.52, 982.35042],
  [1798282800, 49389.52, 49456.58, 49230.01, 49282.84, 357.48998],
  [1798286400, 49282.85, 49363.63, 49192.29, 49260.01, 344.50825],
  [1798290000, 49260.01, 49521.31, 49258.6, 49456.28, 440.00465],
  [1798293600, 49456.97, 49554.99, 49302.83, 49333.4, 323.28865],
  [1798297200, 49333.39, 49461.95, 49304.16, 49379.53, 255.93957],
  [1798300800, 49379.52, 49438.19, 49274.69, 49363.49, 392.50969],
  [1798304400, 49363.49, 49456.81, 49349.63, 49391.54, 461.3405],
  [1798308000, 49391.53, 49733.96, 49391.53, 49633.21, 637.03287],
  [1798311600, 49633.21, 49633.21, 49391.97, 49504.36, 245.99241],
  [1798315200, 49504.35, 49504.35, 49318.94, 49445.82, 1171.80187]
];
// time: [rci, cog, tsi, adx, sar, lr3, lr10, pr10, ph31, pl13, wma10, alma9, mom7, sw2, hma, lrs, rngh, dev10, cci10, hb, chg1, xo, med, vari] as TradingView plotted them (null = na)
const TV_X: Record<number, (number | null)[]> = {
  1798221600: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798225200: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798228800: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798232400: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798236000: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798239600: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798243200: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798246800: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798250400: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798254000: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798257600: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798261200: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
  1798264800: [70.71067811865474, null, null, null, null, 40813.375, 16918.999090909092, 0.0, null, null, null, null, null, null, null, 39180.84, null, null, null, 0.0, null, 0.0, null, null],
  1798268400: [89.44271909999159, null, null, null, null, 57350.575, 31254.39872727273, 10.0, null, null, null, null, null, null, null, 68769.846, null, null, null, 0.0, 254.2199999999939, 0.0, null, null],
  1798272000: [87.20815992723809, null, null, null, null, 49198.89833333332, 42873.94163636364, 10.0, null, null, null, null, null, null, null, 88442.006, 253.6800000000003, null, null, 0.0, -88.48999999999796, 0.0, null, null],
  1798275600: [29.999999999999993, null, null, null, null, 48883.031666666684, 51711.874727272734, 0.0, 49318.54, null, null, null, null, 98189.71, null, 98051.57000000002, 121.81999999999971, null, null, -1.0, -292.79999999999563, 0.0, null, null],
  1798279200: [29.999999999999993, -2.9981853651624317, null, null, null, 49250.63, 58072.05, 40.0, null, null, null, null, null, 98200.43666666666, null, 98323.77, 271.27999999999884, null, null, 0.0, 540.5399999999936, 1.0, 49141.78, 35882.48052024841],
  1798282800: [49.999999999999986, -2.9985649065231077, null, null, null, 49390.70999999997, 61701.39836363637, 40.0, 49468.0, null, null, null, null, 98300.54, 49380.28111111111, 98427.932, 271.27999999999884, null, null, -1.0, -106.68000000000029, 0.0, 49230.27, 33605.60785627365],
  1798286400: [49.999999999999986, -2.9972742702160633, null, null, null, 49246.034999999996, 62634.7050909091, 40.0, null, null, null, null, null, 98484.56999999999, 49348.81622222221, 98503.31599999999, 104.37000000000262, null, null, -2.0, -22.82999999999447, 0.0, 49260.01, 34360.861104011536],
  1798290000: [59.999999999999986, -2.9955933217843262, 0.2941301345768471, null, null, 49419.76333333331, 60948.904545454534, 70.0, null, 48688.0, null, null, 480.2299999999959, 98643.83333333333, 49409.87399999999, 98712.06999999998, 157.6800000000003, null, null, 0.0, 196.2699999999968, 1.0, 49282.84, 44796.47430372238],
  1798293600: [9.999999999999998, -2.999751947586363, 0.21107430790074083, null, null, 49386.591666666674, 56523.03927272731, 60.0, null, null, null, 49340.2505697053, 103.13000000000466, 98682.93999999999, 49420.76933333334, 98701.06, 191.36000000000058, null, null, 0.0, -122.87999999999738, 0.0, 49333.4, 5117.050799846649],
  1798297200: [59.999999999999986, -2.9989186989886107, 0.21331093887718244, 34.735846330987194, null, 49351.361666666686, 49422.19709090907, 70.0, 49554.99, 49192.29, 49293.97636363636, 49362.17400588591, 237.75, 98739.63333333335, 49378.81666666667, 98738.178, 93.04000000000087, 144.55760000000083, 69.02162183102259, -1.0, 46.12999999999738, 0.0, 49333.4, 4952.759256362915],
  1798300800: [29.999999999999993, -2.9994723912225774, 0.18779930531901914, 34.23593510681931, null, 49373.851666666684, 49417.594909090905, 70.0, null, null, 49318.271636363635, 49367.57012715812, 514.5099999999948, 98748.54333333333, 49369.670444444455, 98743.12599999999, 116.79999999999563, 118.67999999999884, 53.297382316592696, -2.0, -16.040000000000873, 1.0, 49363.49, 4071.674135684967],
  1798304400: [-9.999999999999998, -3.0004025121227467, 0.213886937512725, 34.55594586352044, null, 49384.19166666667, 49452.39363636363, 90.0, null, null, 49340.62254545454, 49372.969126004704, 2.0200000000040745, 98736.99333333333, 49380.92222222223, 98749.81800000003, 23.75999999999476, 121.06759999999922, 58.81177127489137, -3.0, 28.05000000000291, 0.0, 49379.53, 1655.7310962677002],
  1798308000: [89.99999999999999, -2.997524779020674, 0.5098225877757044, 41.19078637507442, null, 49597.60666666669, 49544.18381818178, 100.0, null, null, 49403.981272727266, 49433.10466558878, 350.3700000000026, 98840.93333333335, 49558.25088888889, 98962.79399999997, 295.7699999999968, 122.05799999999945, 163.49058098062838, 0.0, 241.66999999999825, 0.0, 49379.53, 11719.79258441925],
  1798311600: [79.99999999999999, -2.997899561102984, 0.31580196779637854, 46.49865878431759, null, 49566.113333333364, 49506.09690909093, 90.0, 49733.96, 49274.69, 49434.977636363634, 49483.73678992946, 244.34999999999854, 98972.45, 49618.47822222221, 99012.72799999999, 277.15000000000146, 79.11919999999955, 88.42522843170248, -1.0, -128.84999999999854, 0.0, 49391.54, 10458.10778427124],
  1798315200: [59.999999999999986, -2.998878136279839, 0.13652496905571798, 45.045887851998884, null, 49434.10166666666, 49520.147090909086, 70.0, null, null, 49443.414363636366, 49499.37233608318, -10.459999999999127, 99037.5, 49498.17888888889, 98990.864, 229.61000000000058, 83.8955999999991, 32.398997484178686, -2.0, -58.54000000000087, 0.0, 49445.82, 9175.263704299927]
};
const SRC_X: Record<number, string> = {
  6: "//@version=6\nindicator(\"xB_v6\")\nfloat x_hma = na\nfloat x_cum = na\nfloat x_cog = na\nfloat x_tsi = na\nfloat x_wpr = na\nfloat x_rci = na\nfloat x_sar = na\nfloat x_lr3 = na\nfloat x_lr10 = na\nfloat x_pr10 = na\nfloat x_ph31 = na\nfloat x_pl13 = na\nfloat x_chg1 = na\nfloat x_xo = na\nfloat x_wma10 = na\nfloat x_dev10 = na\nfloat x_alma9 = na\nfloat x_mom7 = na\nfloat x_sw2 = na\nfloat x_vari = na\nfloat x_med = na\nfloat x_mx = na\nfloat x_trr = na\nfloat x_rngh = na\nfloat x_hb = na\nfloat x_cci10 = na\nfloat x_lrs = na\nfloat x_bu = na\nfloat x_ku = na\nfloat x_mh = na\nfloat x_adx = na\nfloat x_st = na\nif time >= 1798264800000\n    x_hma := ta.hma(close, 5)\n    x_cog := ta.cog(close, 5)\n    x_tsi := ta.tsi(close, 3, 5)\n    x_wpr := ta.wpr(5)\n    x_rci := ta.rci(close, 5)\n    x_sar := ta.sar(0.02, 0.02, 0.2)\n    x_lr3 := ta.linreg(close, 3, 0)\n    x_lr10 := ta.linreg(close, 10, 0)\n    x_pr10 := ta.percentrank(close, 10)\n    x_ph31 := ta.pivothigh(high, 3, 1)\n    x_pl13 := ta.pivotlow(low, 1, 3)\n    x_chg1 := ta.change(close)\n    x_xo := ta.crossover(close, ta.sma(close, 3)) ? 1 : 0\n    x_wma10 := ta.wma(close, 10)\n    x_dev10 := ta.dev(close, 10)\n    x_alma9 := ta.alma(close, 9, 0.85, 6)\n    x_mom7 := ta.mom(close, 7)\n    x_sw2 := ta.swma(close * 2)\n    x_vari := ta.variance(close, 5)\n    x_med := ta.median(close, 5)\n    x_mx := ta.max(close)\n    x_trr := ta.tr(true)\n    x_rngh := ta.range(high, 3)\n    x_hb := ta.highestbars(high, 5)\n    x_cci10 := ta.cci(close, 10)\n    x_lrs := ta.linreg(close * 2, 5, 1)\n    [bm, bu, bl] = ta.bb(close, 5, 2)\n    [km, ku, kl] = ta.kc(close, 5, 2)\n    [mc, ms, mh] = ta.macd(close, 3, 6, 4)\n    [dp, dm, adx] = ta.dmi(5, 5)\n    [st, sd] = ta.supertrend(2, 5)\n    x_bu := bu\n    x_ku := ku\n    x_mh := mh\n    x_adx := adx\n    x_st := st\n    x_cum := ta.cum(1)\nplot(x_hma, title=\"hma\")\nplot(x_cog, title=\"cog\")\nplot(x_tsi, title=\"tsi\")\nplot(x_wpr, title=\"wpr\")\nplot(x_rci, title=\"rci\")\nplot(x_sar, title=\"sar\")\nplot(x_lr3, title=\"lr3\")\nplot(x_lr10, title=\"lr10\")\nplot(x_pr10, title=\"pr10\")\nplot(x_ph31, title=\"ph31\")\nplot(x_pl13, title=\"pl13\")\nplot(x_chg1, title=\"chg1\")\nplot(x_xo, title=\"xo\")\nplot(x_wma10, title=\"wma10\")\nplot(x_dev10, title=\"dev10\")\nplot(x_alma9, title=\"alma9\")\nplot(x_mom7, title=\"mom7\")\nplot(x_sw2, title=\"sw2\")\nplot(x_vari, title=\"vari\")\nplot(x_med, title=\"med\")\nplot(x_mx, title=\"mx\")\nplot(x_trr, title=\"trr\")\nplot(x_rngh, title=\"rngh\")\nplot(x_hb, title=\"hb\")\nplot(x_cci10, title=\"cci10\")\nplot(x_lrs, title=\"lrs\")\nplot(x_bu, title=\"bu\")\nplot(x_ku, title=\"ku\")\nplot(x_mh, title=\"mh\")\nplot(x_adx, title=\"adx\")\nplot(x_st, title=\"st\")\nplot(x_cum, title=\"cum\")\n"
};

describe.each([6])("v%i called from 2026-12-26 06:00 on", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_X[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_X.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["rci", "cog", "tsi", "adx", "sar", "lr3", "lr10", "pr10", "ph31", "pl13", "wma10", "alma9", "mom7", "sw2", "hma", "lrs", "rngh", "dev10", "cci10", "hb", "chg1", "xo", "med", "vari"];
    const S = cols.map(t => r.series.find((p: any) => p.title === t));
    const idx = new Map(candles.map((c, i) => [c.time / 1000, i]));
    for (const [t, want] of Object.entries(TV_X)) {
      const i = idx.get(+t)!;
      const got = S.map((p, k) => {
        if (!p) return want[k];   // not in this version
        const x = p.data[i]?.value;
        return x == null || Number.isNaN(x) ? null : x;
      });
      const close = got.map((g, k) => g === null || want[k] === null ? g : Math.abs(g - want[k]!) <= 1e-9 * Math.max(1, Math.abs(want[k]!)) ? want[k] : g);
      expect([+t, ...close]).toEqual([+t, ...want]);
    }
  });
});
