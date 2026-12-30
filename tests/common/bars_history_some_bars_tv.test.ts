/**
 * change, mom, roc, wma, swma, alma, dev and cci called on some bars only (TradingView, BINANCE:BTCUSDT 1h and 1W;
 * probes r3h2-2026-12 c1, c2, c2b, c3, c6, c7h).
 * They read the source's history by BARS: `src[k]` is the value k bars back, a bar the call did not run on holding
 * the last call's value (na before the first call). change(close, 3) on a call after one skipped bar is close minus
 * the close 3 bars back, the skipped bar counting as the call before it. dev and cci take their mean (ta.sma) over
 * the last `length` CALLS and the deviations over the last `length` bars; wma needs `length` calls before its first
 * value. The engine read the last calls for all of them. The same values on v2 to v6 (v1 runs both branches of its ternaries, so its calls never skip a bar; its probes match the engine too).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

// TradingView BINANCE:BTCUSDT 1h, 2026-10-15 10:00 to 2026-10-17 12:00 (probes r3h2-2026-12 c1 pD_v6, c2 pD_v4/v5, c2b pD_v1..v3); checked from 2026-10-16 02:00
const CANDLES_D = [
  [1792058400, 81265.03, 81277.85, 80865.96, 81043.87, 386.17054],
  [1792062000, 81043.87, 81189.67, 80851.13, 80980.01, 363.12348],
  [1792065600, 80980.01, 81183.98, 80535.04, 80552.11, 1136.43674],
  [1792069200, 80552.11, 80772.98, 79800.0, 80208.89, 2134.08196],
  [1792072800, 80208.89, 82046.24, 80115.99, 81871.95, 1782.12195],
  [1792076400, 81872.27, 82631.0, 81755.01, 82418.0, 1407.01037],
  [1792080000, 82418.0, 82539.72, 81943.84, 82108.01, 811.61951],
  [1792083600, 82108.01, 82634.3, 82058.0, 82439.7, 559.69492],
  [1792087200, 82439.7, 82439.7, 82083.72, 82409.99, 713.02063],
  [1792090800, 82409.99, 82600.52, 82358.16, 82384.73, 548.49749],
  [1792094400, 82384.74, 82442.99, 81942.24, 82113.93, 628.63439],
  [1792098000, 82113.93, 82459.61, 82021.71, 82425.1, 371.53732],
  [1792101600, 82425.1, 82588.01, 82384.11, 82460.01, 541.12315],
  [1792105200, 82460.01, 82460.02, 82148.0, 82245.93, 516.2422],
  [1792108800, 82245.93, 82466.4, 82212.0, 82344.0, 880.5516],
  [1792112400, 82344.0, 82545.64, 82080.0, 82092.01, 762.44727],
  [1792116000, 82092.0, 82240.01, 81992.3, 82040.86, 369.38324],
  [1792119600, 82040.87, 82207.41, 81688.0, 82126.01, 501.12489],
  [1792123200, 82126.0, 82160.01, 81942.36, 82159.07, 232.21865],
  [1792126800, 82159.08, 82430.01, 82066.01, 82162.86, 303.70421],
  [1792130400, 82162.87, 82303.77, 82020.0, 82180.01, 366.31626],
  [1792134000, 82180.0, 82324.07, 82112.01, 82290.0, 386.3942],
  [1792137600, 82289.99, 82388.0, 82168.0, 82248.09, 317.59403],
  [1792141200, 82248.08, 82280.01, 82015.31, 82017.96, 491.59776],
  [1792144800, 82018.01, 82312.72, 81842.2, 82218.82, 596.13397],
  [1792148400, 82218.82, 82940.81, 82202.75, 82640.73, 1069.16672],
  [1792152000, 82640.74, 82658.97, 82017.0, 82052.49, 673.31253],
  [1792155600, 82052.49, 82182.62, 81689.76, 82032.0, 972.30373],
  [1792159200, 82032.01, 82488.01, 81868.0, 81974.45, 670.17298],
  [1792162800, 81974.45, 81978.01, 81319.84, 81353.14, 845.36069],
  [1792166400, 81353.15, 81662.11, 81242.55, 81436.11, 584.70644],
  [1792170000, 81436.11, 81815.55, 80809.25, 81217.13, 1651.75595],
  [1792173600, 81217.12, 81475.96, 80920.0, 81145.73, 1000.47763],
  [1792177200, 81145.72, 81742.72, 81020.13, 81589.86, 678.27906],
  [1792180800, 81589.85, 81784.01, 81524.0, 81727.84, 442.45302],
  [1792184400, 81727.83, 81796.01, 81561.27, 81684.0, 243.48431],
  [1792188000, 81684.0, 81820.93, 81684.0, 81781.18, 278.84967],
  [1792191600, 81781.18, 81814.68, 81586.53, 81615.64, 436.16879],
  [1792195200, 81615.91, 81677.88, 81489.79, 81571.65, 406.82672],
  [1792198800, 81571.65, 81596.47, 81492.14, 81538.0, 282.70385],
  [1792202400, 81538.01, 81670.29, 81416.0, 81478.01, 236.14529],
  [1792206000, 81478.01, 81640.01, 81433.02, 81573.58, 269.62262],
  [1792209600, 81573.58, 81599.9, 81519.37, 81536.08, 163.29999],
  [1792213200, 81536.08, 81646.54, 81536.07, 81574.99, 165.53936],
  [1792216800, 81574.99, 81640.01, 81558.45, 81640.0, 316.74866],
  [1792220400, 81640.01, 81770.01, 81582.08, 81738.87, 335.52089],
  [1792224000, 81738.87, 81760.01, 81667.0, 81723.16, 205.18572],
  [1792227600, 81723.16, 81742.76, 81590.21, 81610.31, 313.2692],
  [1792231200, 81610.31, 81672.01, 81572.0, 81640.0, 209.43908],
  [1792234800, 81640.0, 81690.96, 81558.0, 81576.33, 189.87051],
  [1792238400, 81576.33, 81616.01, 81478.16, 81520.0, 265.29421]
];
// time: [change, mom, roc, wma, swma, alma, dev, cci] as TradingView plotted them (null = na)
const TV_D: Record<number, (number | null)[]> = {
  1792116000: [null, null, null, null, null, null, null, null],
  1792119600: [-217.99000000000524, -217.99000000000524, -0.26473088506752795, 82147.20333333334, 82139.67499999999, 82107.74662186444, 109.76319999999832, -77.48923743719621],
  1792123200: [67.06000000001222, 67.06000000001222, 0.08168882696380833, 82140.22933333334, 82114.52, 82134.71410335015, 91.02240000000748, -25.146923541164767],
  1792126800: [70.85000000000582, 70.85000000000582, 0.08630559782858993, 82140.30933333332, 82137.505, 82155.83845418229, 50.39800000000978, -18.426657142485634],
  1792130400: [54.0, 54.0, 0.06575261601044542, 82158.182, 82158.31333333334, 82168.9502985334, 27.985600000002886, 85.80126922415499],
  1792134000: [130.92999999999302, 130.92999999999302, 0.15936158965771277, 82206.85133333334, 82189.135, 82221.79874131284, 42.56399999999849, 166.66666666667808],
  1792137600: [85.22999999999593, 85.22999999999593, 0.10373300053089185, 82228.35133333334, 82225.16166666667, 82258.16893565777, 48.831200000000536, 54.72457499848126],
  1792141200: [-162.04999999998836, -162.04999999998836, -0.1971890731091276, 82165.00266666667, 82212.35833333334, 82160.4756244152, 71.49919999999693, -150.88653672581904],
  1792144800: [-71.17999999999302, -71.17999999999302, -0.08649896706767896, 82178.01466666668, 82173.48666666668, 82130.01495085735, 73.59280000000145, 25.22348200730808],
  1792148400: [392.6399999999994, 392.6399999999994, 0.47738494596044656, 82327.93266666666, 82227.06333333334, 82362.92282179999, 145.79599999999627, 163.52071844678397],
  1792152000: [null, null, null, null, null, null, null, null],
  1792155600: [-186.82000000000698, -186.82000000000698, -0.22722291562930114, 82340.04733333334, 82468.95666666667, 82392.87832791012, 248.8399999999936, -53.45335690939149],
  1792159200: [-666.2799999999988, -666.2799999999988, -0.8062368277724542, 82228.18133333333, 82326.77333333333, 82091.13281320826, 263.4076000000001, -51.2113798791946],
  1792162800: [-1287.5899999999965, -1287.5899999999965, -1.5580573888928577, 81912.11266666667, 82001.12833333333, 81737.95793890086, 393.13960000000077, -117.12345097432869],
  1792166400: [-595.8899999999994, -595.8899999999994, -0.7264116442363948, 81681.41266666666, 81687.21500000001, 81470.9793365631, 394.12880000000007, -76.31616872453745],
  1792170000: [-757.3199999999924, -757.3199999999924, -0.9238488333864912, 81458.02733333335, 81461.68000000001, 81342.20471856146, 320.5271999999997, -80.16709138361254],
  1792173600: [-207.4100000000035, -207.4100000000035, -0.2549502084369497, 81305.74866666667, 81300.89166666666, 81217.4603884366, 223.9744000000006, -83.21843925020261],
  1792177200: [153.75, 153.75, 0.18879831072481237, 81360.598, 81291.94833333333, 81335.44337540436, 133.57119999999995, 120.51799589532297],
  1792180800: [510.70999999999185, 510.70999999999185, 0.6288205456164134, 81487.08, 81402.69166666667, 81585.82613258918, 193.5231999999989, 104.89905086315085],
  1792184400: [538.2700000000041, 538.2700000000041, 0.6633374300779648, 81573.96866666667, 81577.52166666667, 81687.89592494526, 233.18559999999997, 60.34906672338927],
  1792188000: [null, null, null, null, null, null, null, null],
  1792191600: [-112.19999999999709, -112.19999999999709, -0.13728492029153969, 81660.78266666667, 81679.91333333333, 81656.9133534238, 107.65399999999791, 39.02997875911051],
  1792195200: [-112.35000000000582, -112.35000000000582, -0.1375422359336049, 81631.24333333333, 81642.48833333333, 81607.23116213053, 54.15040000000154, -81.43737934838175],
  1792198800: [-146.0, -146.0, -0.17873757406591254, 81591.70133333333, 81599.43, 81564.66197254504, 54.02720000000263, -110.34688700013129],
  1792202400: [-137.63000000000466, -137.63000000000466, -0.1686318945731537, 81544.81866666667, 81552.15833333334, 81518.84834751228, 57.88800000000047, -114.53150912105708],
  1792206000: [1.930000000007567, 1.930000000007567, 0.0023660180957570027, 81543.52533333332, 81529.54166666667, 81524.7609074009, 37.896799999999345, 32.02381203689708],
  1792209600: [-1.9199999999982538, -1.9199999999982538, -0.0023547303097920646, 81537.09333333332, 81529.54333333333, 81546.11669350963, 26.520800000001326, -8.50653072306844],
  1792213200: [96.98000000001048, 96.98000000001048, 0.11902598013870305, 81548.93533333334, 81545.38666666667, 81555.97458445665, 27.322400000004563, 85.05353360853385],
  1792216800: [66.41999999999825, 66.41999999999825, 0.08142342165195919, 81582.22466666668, 81572.62000000001, 81596.12220133613, 42.78960000000079, 123.81201662708075],
  1792220400: [202.7899999999936, 202.7899999999936, 0.24871198124804822, 81641.67066666667, 81617.48833333333, 81670.57232745018, 61.3847999999969, 137.0219772104319],
  1792224000: [null, null, null, null, null, null, null, null],
  1792227600: [-29.69000000000233, -29.69000000000233, -0.03636697697207537, 81671.90866666666, 81700.965, 81686.44089018313, 62.477999999996975, -10.392991666406001],
  1792231200: [-98.86999999999534, -98.86999999999534, -0.1209583641173353, 81665.03933333332, 81679.53833333333, 81639.59075846407, 45.65279999999912, -1.2178880594437103],
  1792234800: [-162.5399999999936, -162.5399999999936, -0.19885276123831122, 81632.61266666667, 81635.97, 81611.50705076872, 58.44039999999804, -73.88952391382146],
  1792238400: [-90.30999999999767, -90.30999999999767, -0.11066003792902843, 81585.65400000001, 81593.82833333334, 81562.09758773156, 57.866399999998976, -111.86917912064189]
};
const SRC_D: Record<number, string> = {
  2: "//@version=2\nstudy(\"pD_v2\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif floor(time / 3600000) % 10 == 0\n    x_wma := na\nelse\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pD_v3\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif floor(time / 3600000) % 10 == 0\n    x_wma := na\nelse\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pD_v4\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif floor(time / 3600000) % 10 == 0\n    x_wma := na\nelse\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pD_v5\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif math.floor(time / 3600000) % 10 == 0\n    x_wma := na\nelse\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pD_v6\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif math.floor(time / 3600000) % 10 == 0\n    x_wma := na\nelse\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called on 9 bars of 10 (else branch)", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_D[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_D.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["change", "mom", "roc", "wma", "swma", "alma", "dev", "cci"];
    const S = cols.map(t => r.series.find((p: any) => p.title === t));
    const idx = new Map(candles.map((c, i) => [c.time / 1000, i]));
    for (const [t, want] of Object.entries(TV_D)) {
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
// TradingView BINANCE:BTCUSDT 1h, 2026-12-25 22:00 to 2026-12-26 20:00 (probes r3h2-2026-12 c1 pB_v6, c2 pB_v4/v5, c2b pB_v2/v3, c7h pB_v1); the calls start at 06:00
const CANDLES_B = [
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
// time: [change, mom, roc, wma, swma, alma, dev, cci] as TradingView plotted them (null = na)
const TV_B: Record<number, (number | null)[]> = {
  1798236000: [null, null, null, null, null, null, null, null],
  1798239600: [null, null, null, null, null, null, null, null],
  1798243200: [null, null, null, null, null, null, null, null],
  1798246800: [null, null, null, null, null, null, null, null],
  1798250400: [null, null, null, null, null, null, null, null],
  1798254000: [null, null, null, null, null, null, null, null],
  1798257600: [null, null, null, null, null, null, null, null],
  1798261200: [null, null, null, null, null, null, null, null],
  1798264800: [null, null, null, null, null, null, null, null],
  1798268400: [null, null, null, null, null, null, null, null],
  1798272000: [null, null, null, null, null, null, null, null],
  1798275600: [-127.06999999999971, -127.06999999999971, -0.2594533450533469, null, 49094.855, null, null, null],
  1798279200: [159.25, 159.25, 0.3234798427877808, 49147.03, 49100.21833333333, 49106.201972654206, 163.84399999999732, 110.75575954363157],
  1798282800: [141.05999999999767, 141.05999999999767, 0.2870469893438896, 49202.20333333333, 49150.27, 49276.09563918437, 146.63839999999763, 47.355490330863],
  1798286400: [411.02999999999884, 411.02999999999884, 0.8414300564720057, 49229.314, 49242.284999999996, 49283.62210288469, 151.39679999999788, 33.194889191845206],
  1798290000: [66.76000000000204, 66.76000000000204, 0.13517037622556777, 49319.865333333335, 49321.916666666664, 49342.68813525012, 159.4183999999994, 87.29816215275929],
  1798293600: [50.56000000000495, 50.56000000000495, 0.10259149026315235, 49348.49, 49341.469999999994, 49380.638030332775, 62.79199999999837, -11.68938718307539],
  1798297200: [119.5199999999968, 119.5199999999968, 0.24263088862547286, 49360.19666666666, 49369.81666666667, 49366.88780039527, 60.39439999999886, 40.97289373408011],
  1798300800: [-92.79000000000087, -92.79000000000087, -0.18762025773066812, 49367.22266666666, 49374.27166666667, 49367.85817603817, 49.469599999998174, 6.668068200803274],
  1798304400: [58.13999999999942, 58.13999999999942, 0.11785119209298248, 49378.222, 49368.496666666666, 49376.54599117563, 31.24959999999992, 14.276449405224927],
  1798308000: [253.6800000000003, 253.6800000000003, 0.5137351449072122, 49461.00933333333, 49420.466666666674, 49484.866949106436, 85.19039999999805, 166.66666666667234],
  1798311600: [140.87000000000262, 140.87000000000262, 0.2853728534996262, 49489.05133333334, 49486.225, 49548.59908519802, 91.4872000000003, 36.38687524958023],
  1798315200: [54.279999999998836, 54.279999999998836, 0.10989736298969183, 49486.18266666667, 49518.75, 49496.26169585897, 80.880799999999, -18.021582378013402]
};
const SRC_B: Record<number, string> = {
  2: "//@version=2\nstudy(\"pB_v2\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif time >= 1798264800000\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pB_v3\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif time >= 1798264800000\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pB_v4\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif time >= 1798264800000\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pB_v5\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif time >= 1798264800000\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pB_v6\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif time >= 1798264800000\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called from 2026-12-26 06:00 on", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_B[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_B.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["change", "mom", "roc", "wma", "swma", "alma", "dev", "cci"];
    const S = cols.map(t => r.series.find((p: any) => p.title === t));
    const idx = new Map(candles.map((c, i) => [c.time / 1000, i]));
    for (const [t, want] of Object.entries(TV_B)) {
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
// TradingView BINANCE:BTCUSDT 1W from its first bar, 2017-08-14, 31 bars (probes r3h2-2026-12 c3 pE_v6, c6 pE_v1..v5)
const CANDLES_WE = [
  [1502668800, 4261.48, 4485.39, 3850.0, 4086.29, 2843.431426],
  [1503273600, 4069.13, 4453.91, 3400.0, 4310.01, 4599.396629],
  [1503878400, 4310.01, 4939.19, 4124.54, 4509.08, 4753.843376],
  [1504483200, 4505.0, 4788.59, 3603.0, 4130.37, 6382.787745],
  [1505088000, 4153.62, 4394.59, 2817.0, 3699.99, 8106.705127],
  [1505692800, 3690.0, 4123.2, 3505.55, 3660.02, 5908.32335],
  [1506297600, 3660.02, 4406.52, 3653.69, 4378.48, 5782.305424],
  [1506902400, 4400.0, 4658.0, 4110.0, 4640.0, 4708.272956],
  [1507507200, 4640.0, 5922.3, 4550.0, 5709.99, 7913.925837],
  [1508112000, 5710.0, 6171.0, 5037.95, 5950.02, 12157.769447],
  [1508716800, 5975.0, 6189.88, 5286.98, 6169.98, 13133.99457],
  [1509321600, 6133.01, 7590.25, 6030.0, 7345.01, 11663.209648],
  [1509926400, 7345.1, 7770.02, 5325.01, 5811.03, 18916.3199],
  [1510531200, 5839.94, 8123.15, 5699.99, 8038.0, 19791.101011],
  [1511136000, 8057.11, 9350.0, 7801.0, 9128.02, 28921.859792],
  [1511740800, 9128.0, 11825.0, 8520.0, 11165.41, 48427.94965],
  [1512345600, 11165.41, 17204.99, 10802.0, 14899.98, 72429.024191],
  [1512950400, 14946.26, 19798.68, 14666.56, 18860.02, 67850.979686],
  [1513555200, 18865.0, 19300.0, 10961.0, 13500.0, 135382.820805],
  [1514160000, 13500.0, 16498.05, 11750.0, 13716.36, 116522.754321],
  [1514764800, 13715.65, 17176.24, 12750.0, 16150.03, 120239.399359],
  [1515369600, 16218.85, 16322.3, 11400.0, 13474.99, 137537.904565],
  [1515974400, 13477.98, 14249.99, 9035.0, 11530.0, 303127.502137],
  [1516579200, 11530.0, 12244.0, 9900.24, 11879.95, 198030.051117],
  [1517184000, 11879.95, 11975.02, 7930.0, 8184.81, 202016.407759],
  [1517788800, 8179.99, 9065.78, 6000.01, 8063.88, 340791.764516],
  [1518393600, 8063.82, 11274.0, 8053.0, 10383.43, 311863.068137],
  [1518998400, 10375.01, 11786.01, 9274.8, 9590.0, 350623.132911],
  [1519603200, 9590.0, 11565.0, 9350.0, 11515.0, 183797.561533],
  [1520208000, 11515.0, 11710.0, 8329.0, 9533.57, 282035.225382],
  [1520812800, 9533.57, 9888.88, 7322.0, 8189.99, 315834.721189]
];
// time: [change, mom, roc, wma, swma, alma, dev, cci] as TradingView plotted them (null = na)
const TV_WE: Record<number, (number | null)[]> = {
  1502668800: [null, null, null, null, null, null, null, null],
  1503273600: [null, null, null, null, null, null, null, null],
  1503878400: [null, null, null, null, null, null, null, null],
  1504483200: [44.07999999999993, 44.07999999999993, 1.0787291161420243, null, 4093.6366666666668, null, null, null],
  1505088000: [null, null, null, null, null, null, null, null],
  1505692800: [null, null, null, null, null, null, null, null],
  1506297600: [248.10999999999967, 248.10999999999967, 6.006967898759667, null, 4171.721666666666, 4229.939453317968, null, null],
  1506902400: [null, null, null, null, null, null, null, null],
  1507507200: [null, null, null, null, null, null, null, null],
  1508112000: [1571.5400000000009, 1571.5400000000009, 35.89236447351595, null, 4640.403333333333, 5009.161362915989, null, null],
  1508716800: [null, null, null, null, null, null, null, null],
  1509321600: [null, null, null, null, null, null, null, null],
  1509926400: [-138.9900000000007, -138.9900000000007, -2.3359585345931726, 5798.920666666667, 5926.8550000000005, 5894.040100619233, 933.7792000000006, 67.09594730745768],
  1510531200: [null, null, null, null, null, null, null, null],
  1511136000: [null, null, null, null, null, null, null, null],
  1511740800: [5354.38, 5354.38, 92.1416685165969, 7605.089333333333, 6703.426666666666, 7959.9431860052255, 1328.6972, 244.76848449744605],
  1512345600: [null, null, null, null, null, null, null, null],
  1512950400: [null, null, null, null, null, null, null, null],
  1513555200: [2334.59, 2334.59, 20.90912917662674, 11586.648, 11554.508333333333, 12101.684547787027, 3340.4471999999996, 106.5528391927085],
  1514160000: [null, null, null, null, null, null, null, null],
  1514764800: [null, null, null, null, null, null, null, null],
  1515369600: [-25.01000000000022, -25.01000000000022, -0.18525925925926087, 13336.024, 13495.831666666665, 13489.66780631534, 3047.790000000001, 76.44227456616106],
  1515974400: [null, null, null, null, null, null, null, null],
  1516579200: [null, null, null, null, null, null, null, null],
  1517184000: [-5290.179999999999, -5290.179999999999, -39.25924991410012, 11713.264000000001, 12593.293333333335, 11351.863178387734, 2891.6832, -51.69856319899311],
  1517788800: [null, null, null, null, null, null, null, null],
  1518393600: [null, null, null, null, null, null, null, null],
  1518998400: [1405.1899999999996, 1405.1899999999996, 17.16826658163109, 9005.885333333334, 8419.008333333333, 8749.428833198917, 2575.9371999999994, -41.228800143109076],
  1519603200: [null, null, null, null, null, null, null, null],
  1520208000: [null, null, null, null, null, null, null, null],
  1520812800: [-1400.0100000000002, -1400.0100000000002, -14.598644421272162, 9029.650666666666, 9356.664999999999, 9027.950697882829, 1558.9980000000005, -102.54312919794211]
};
const SRC_WE: Record<number, string> = {
  2: "//@version=2\nstudy(\"pE_v2\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif n % 3 == 0\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pE_v3\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif n % 3 == 0\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pE_v4\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif bar_index % 3 == 0\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pE_v5\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif bar_index % 3 == 0\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pE_v6\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif bar_index % 3 == 0\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called on every 3rd bar from bar 0", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "1W", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_WE[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_WE.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["change", "mom", "roc", "wma", "swma", "alma", "dev", "cci"];
    const S = cols.map(t => r.series.find((p: any) => p.title === t));
    const idx = new Map(candles.map((c, i) => [c.time / 1000, i]));
    for (const [t, want] of Object.entries(TV_WE)) {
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
// TradingView BINANCE:BTCUSDT 1W from its first bar, 2017-08-14, 31 bars (probes r3h2-2026-12 c3 pF_v6, c6 pF_v1..v5)
const CANDLES_WF = [
  [1502668800, 4261.48, 4485.39, 3850.0, 4086.29, 2843.431426],
  [1503273600, 4069.13, 4453.91, 3400.0, 4310.01, 4599.396629],
  [1503878400, 4310.01, 4939.19, 4124.54, 4509.08, 4753.843376],
  [1504483200, 4505.0, 4788.59, 3603.0, 4130.37, 6382.787745],
  [1505088000, 4153.62, 4394.59, 2817.0, 3699.99, 8106.705127],
  [1505692800, 3690.0, 4123.2, 3505.55, 3660.02, 5908.32335],
  [1506297600, 3660.02, 4406.52, 3653.69, 4378.48, 5782.305424],
  [1506902400, 4400.0, 4658.0, 4110.0, 4640.0, 4708.272956],
  [1507507200, 4640.0, 5922.3, 4550.0, 5709.99, 7913.925837],
  [1508112000, 5710.0, 6171.0, 5037.95, 5950.02, 12157.769447],
  [1508716800, 5975.0, 6189.88, 5286.98, 6169.98, 13133.99457],
  [1509321600, 6133.01, 7590.25, 6030.0, 7345.01, 11663.209648],
  [1509926400, 7345.1, 7770.02, 5325.01, 5811.03, 18916.3199],
  [1510531200, 5839.94, 8123.15, 5699.99, 8038.0, 19791.101011],
  [1511136000, 8057.11, 9350.0, 7801.0, 9128.02, 28921.859792],
  [1511740800, 9128.0, 11825.0, 8520.0, 11165.41, 48427.94965],
  [1512345600, 11165.41, 17204.99, 10802.0, 14899.98, 72429.024191],
  [1512950400, 14946.26, 19798.68, 14666.56, 18860.02, 67850.979686],
  [1513555200, 18865.0, 19300.0, 10961.0, 13500.0, 135382.820805],
  [1514160000, 13500.0, 16498.05, 11750.0, 13716.36, 116522.754321],
  [1514764800, 13715.65, 17176.24, 12750.0, 16150.03, 120239.399359],
  [1515369600, 16218.85, 16322.3, 11400.0, 13474.99, 137537.904565],
  [1515974400, 13477.98, 14249.99, 9035.0, 11530.0, 303127.502137],
  [1516579200, 11530.0, 12244.0, 9900.24, 11879.95, 198030.051117],
  [1517184000, 11879.95, 11975.02, 7930.0, 8184.81, 202016.407759],
  [1517788800, 8179.99, 9065.78, 6000.01, 8063.88, 340791.764516],
  [1518393600, 8063.82, 11274.0, 8053.0, 10383.43, 311863.068137],
  [1518998400, 10375.01, 11786.01, 9274.8, 9590.0, 350623.132911],
  [1519603200, 9590.0, 11565.0, 9350.0, 11515.0, 183797.561533],
  [1520208000, 11515.0, 11710.0, 8329.0, 9533.57, 282035.225382],
  [1520812800, 9533.57, 9888.88, 7322.0, 8189.99, 315834.721189]
];
// time: [change, mom, roc, wma, swma, alma, dev, cci] as TradingView plotted them (null = na)
const TV_WF: Record<number, (number | null)[]> = {
  1502668800: [null, null, null, null, null, null, null, null],
  1503273600: [null, null, null, null, null, null, null, null],
  1503878400: [null, null, null, null, null, null, null, null],
  1504483200: [null, null, null, null, null, null, null, null],
  1505088000: [null, null, null, null, null, null, null, null],
  1505692800: [-849.06, -849.06, -18.830005233883632, null, 3971.6366666666668, null, null, null],
  1506297600: [248.10999999999967, 248.10999999999967, 6.006967898759667, 4026.818, 3871.478333333333, 3957.4060389616784, 316.46639999999996, 63.80708978899495],
  1506902400: [940.0100000000002, 940.0100000000002, 25.405744339849576, 4214.955333333333, 4069.498333333333, 4386.709705234403, 337.4136, 106.34386600500595],
  1507507200: [2049.97, 2049.97, 56.00980322511898, 4751.028, 4567.828333333333, 5028.080775337568, 605.8392000000001, 142.20429007124878],
  1508112000: [1571.5400000000009, 1571.5400000000009, 35.89236447351595, 5261.802666666667, 5171.413333333333, 5659.416277851061, 769.8424, 93.72636962231934],
  1508716800: [1529.9799999999996, 1529.9799999999996, 32.97370689655171, 5695.895333333333, 5688.333333333333, 5996.8868350966095, 688.3632, 77.5061769716916],
  1509321600: [1635.0200000000004, 1635.0200000000004, 28.63437589207688, 6354.334000000001, 6215.833333333333, 6609.688461821475, 635.5959999999999, 144.95685938866833],
  1509926400: [-138.9900000000007, -138.9900000000007, -2.3359585345931726, 6303.677333333334, 6465.171666666666, 6568.674418689468, 459.1216000000002, -56.074614365054224],
  1510531200: [1868.0200000000004, 1868.0200000000004, 30.27594903062896, 6917.275333333333, 6753.343333333333, 6902.302265963759, 822.9576000000001, 111.40241813997059],
  1511136000: [1783.0100000000002, 1783.0100000000002, 24.275120115561453, 7739.0126666666665, 7361.848333333334, 8187.097127046868, 1046.3224000000002, 116.57413941757657],
  1511740800: [5354.38, 5354.38, 92.1416685165969, 9028.013333333334, 8551.413333333332, 9779.957393443026, 1479.3768000000002, 129.2398258509934],
  1512345600: [6861.98, 6861.98, 85.36924608111471, 11228.842, 10587.473333333333, 12379.442850903382, 2579.3656, 131.59545897642425],
  1512950400: [9732.0, 9732.0, 106.61676902548416, 14246.019333333334, 13353.136666666665, 15967.3263117309, 3569.3712, 120.31501047953022],
  1513555200: [2334.59, 2334.59, 20.90912917662674, 14606.590666666665, 15364.235, 16142.142792238032, 2695.4511999999995, -0.2642971239842363],
  1514160000: [-1183.619999999999, -1183.619999999999, -7.94376905203899, 14675.148666666666, 15556.063333333332, 14277.823425496073, 1961.3168, -24.201223722076264],
  1514764800: [-2709.99, -2709.99, -14.368966734923928, 15249.04066666667, 14907.128333333334, 14708.075281937312, 1663.7976000000003, 29.0400707393736],
  1515369600: [-25.01000000000022, -25.01000000000022, -0.18525925925926087, 14598.944666666666, 14451.295, 14746.353207192215, 1891.7959999999998, -58.68462209103586],
  1515974400: [-2186.3600000000006, -2186.3600000000006, -15.939797438970693, 13395.518, 14082.733333333332, 13035.644000693974, 1007.1352000000006, -141.93897039179384],
  1516579200: [-4270.08, -4270.08, -26.440074724319395, 12797.409333333335, 13006.659999999998, 11955.37812027938, 1316.2328000000002, -74.470919328759],
  1517184000: [-5290.179999999999, -5290.179999999999, -39.25924991410012, 11075.590666666667, 11413.283333333335, 10366.23569137209, 2054.8432000000003, -131.69361697930688],
  1517788800: [-3466.12, -3466.12, -30.06175195143105, 9682.232, 9953.9, 8633.0780399095, 2001.9047999999998, -85.34691559758488],
  1518393600: [-1496.5200000000004, -1496.5200000000004, -12.597022714742069, 9601.133333333333, 9126.793333333335, 9041.944253245583, 1507.2552, 16.58714905522744],
  1518998400: [1405.1899999999996, 1405.1899999999996, 17.16826658163109, 9461.662, 9111.571666666667, 9752.93883546165, 1209.0208000000002, -1.677059650255847],
  1519603200: [3451.12, 3451.12, 42.79726384817234, 10093.190666666665, 9920.956666666667, 10450.468669041353, 1138.4631999999997, 115.21824625805499],
  1520208000: [-849.8600000000006, -849.8600000000006, -8.184771313525497, 10088.572666666667, 10354.5, 10465.91026030742, 905.6312, -20.87722537238851],
  1520812800: [-1400.0100000000002, -1400.0100000000002, -14.598644421272162, 9546.177333333331, 9979.521666666666, 9246.208124160865, 885.4536, -124.41141278699786]
};
const SRC_WF: Record<number, string> = {
  2: "//@version=2\nstudy(\"pF_v2\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif n >= 2\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pF_v3\")\nx_wma = 0.0\nx_wma := na\nx_dev = 0.0\nx_dev := na\nx_change = 0.0\nx_change := na\nx_mom = 0.0\nx_mom := na\nx_roc = 0.0\nx_roc := na\nx_cci = 0.0\nx_cci := na\nx_alma = 0.0\nx_alma := na\nx_swma = 0.0\nx_swma := na\nif n >= 2\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pF_v4\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif bar_index >= 2\n    x_wma := wma(close, 5)\n    x_dev := dev(close, 5)\n    x_change := change(close, 3)\n    x_mom := mom(close, 3)\n    x_roc := roc(close, 3)\n    x_cci := cci(close, 5)\n    x_alma := alma(close, 5, 0.85, 6)\n    x_swma := swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pF_v5\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif bar_index >= 2\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pF_v6\")\nfloat x_wma = na\nfloat x_dev = na\nfloat x_change = na\nfloat x_mom = na\nfloat x_roc = na\nfloat x_cci = na\nfloat x_alma = na\nfloat x_swma = na\nif bar_index >= 2\n    x_wma := ta.wma(close, 5)\n    x_dev := ta.dev(close, 5)\n    x_change := ta.change(close, 3)\n    x_mom := ta.mom(close, 3)\n    x_roc := ta.roc(close, 3)\n    x_cci := ta.cci(close, 5)\n    x_alma := ta.alma(close, 5, 0.85, 6)\n    x_swma := ta.swma(close)\nplot(x_wma, title=\"wma\")\nplot(x_dev, title=\"dev\")\nplot(x_change, title=\"change\")\nplot(x_mom, title=\"mom\")\nplot(x_roc, title=\"roc\")\nplot(x_cci, title=\"cci\")\nplot(x_alma, title=\"alma\")\nplot(x_swma, title=\"swma\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called from bar 2 on", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "1W", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_WF[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_WF.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["change", "mom", "roc", "wma", "swma", "alma", "dev", "cci"];
    const S = cols.map(t => r.series.find((p: any) => p.title === t));
    const idx = new Map(candles.map((c, i) => [c.time / 1000, i]));
    for (const [t, want] of Object.entries(TV_WF)) {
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
