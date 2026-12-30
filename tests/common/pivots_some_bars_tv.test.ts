/**
 * ta.pivothigh / ta.pivotlow called on some bars only (TradingView, BINANCE:BTCUSDT 1h and 1W; probes
 * r3h2-2026-12 c1, c2, c2b, c3, c6, c7h). The pivot is the extreme of the last leftbars+rightbars+1 CALLS, ties
 * going to the latest, when that call was made exactly `rightbars` BARS ago (from bar leftbars+rightbars on): a
 * skipped bar is never a pivot, and the left side can be short of calls. The engine needed
 * leftbars+rightbars+1 calls and counted the offset in calls. The same values on v2 to v6 (v1 runs both branches of its ternaries, so its calls never skip a bar; its probes match the engine too).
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
// time: [ph, pl] as TradingView plotted them (null = na)
const TV_D: Record<number, (number | null)[]> = {
  1792116000: [null, null],
  1792119600: [null, null],
  1792123200: [null, null],
  1792126800: [null, 81688.0],
  1792130400: [null, null],
  1792134000: [82430.01, null],
  1792137600: [null, null],
  1792141200: [null, null],
  1792144800: [82388.0, null],
  1792148400: [null, null],
  1792152000: [null, null],
  1792155600: [82940.81, null],
  1792159200: [null, null],
  1792162800: [null, null],
  1792166400: [null, null],
  1792170000: [null, null],
  1792173600: [null, null],
  1792177200: [null, 80809.25],
  1792180800: [null, null],
  1792184400: [null, null],
  1792188000: [null, null],
  1792191600: [null, null],
  1792195200: [null, null],
  1792198800: [81814.68, null],
  1792202400: [null, null],
  1792206000: [null, null],
  1792209600: [null, 81416.0],
  1792213200: [null, null],
  1792216800: [null, null],
  1792220400: [null, null],
  1792224000: [null, null],
  1792227600: [81770.01, null],
  1792231200: [null, null],
  1792234800: [null, null],
  1792238400: [null, null]
};
const SRC_D: Record<number, string> = {
  2: "//@version=2\nstudy(\"pD_v2\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif floor(time / 3600000) % 10 == 0\n    x_ph := na\nelse\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pD_v3\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif floor(time / 3600000) % 10 == 0\n    x_ph := na\nelse\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pD_v4\")\nfloat x_ph = na\nfloat x_pl = na\nif floor(time / 3600000) % 10 == 0\n    x_ph := na\nelse\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pD_v5\")\nfloat x_ph = na\nfloat x_pl = na\nif math.floor(time / 3600000) % 10 == 0\n    x_ph := na\nelse\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pD_v6\")\nfloat x_ph = na\nfloat x_pl = na\nif math.floor(time / 3600000) % 10 == 0\n    x_ph := na\nelse\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called on 9 bars of 10 (else branch)", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_D[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_D.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["ph", "pl"];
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
// time: [ph, pl] as TradingView plotted them (null = na)
const TV_B: Record<number, (number | null)[]> = {
  1798236000: [null, null],
  1798239600: [null, null],
  1798243200: [null, null],
  1798246800: [null, null],
  1798250400: [null, null],
  1798254000: [null, null],
  1798257600: [null, null],
  1798261200: [null, null],
  1798264800: [null, null],
  1798268400: [null, null],
  1798272000: [null, 48917.31],
  1798275600: [null, null],
  1798279200: [null, null],
  1798282800: [null, null],
  1798286400: [49468.0, 48688.0],
  1798290000: [null, null],
  1798293600: [null, null],
  1798297200: [null, null],
  1798300800: [49554.99, null],
  1798304400: [null, null],
  1798308000: [null, 49274.69],
  1798311600: [null, null],
  1798315200: [49733.96, null]
};
const SRC_B: Record<number, string> = {
  2: "//@version=2\nstudy(\"pB_v2\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif time >= 1798264800000\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pB_v3\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif time >= 1798264800000\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pB_v4\")\nfloat x_ph = na\nfloat x_pl = na\nif time >= 1798264800000\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pB_v5\")\nfloat x_ph = na\nfloat x_pl = na\nif time >= 1798264800000\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pB_v6\")\nfloat x_ph = na\nfloat x_pl = na\nif time >= 1798264800000\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called from 2026-12-26 06:00 on", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_B[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_B.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["ph", "pl"];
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
// time: [ph, pl] as TradingView plotted them (null = na)
const TV_WE: Record<number, (number | null)[]> = {
  1502668800: [null, null],
  1503273600: [null, null],
  1503878400: [null, null],
  1504483200: [null, null],
  1505088000: [null, null],
  1505692800: [null, null],
  1506297600: [null, null],
  1506902400: [null, null],
  1507507200: [null, null],
  1508112000: [null, null],
  1508716800: [null, null],
  1509321600: [null, null],
  1509926400: [null, null],
  1510531200: [null, null],
  1511136000: [null, null],
  1511740800: [null, null],
  1512345600: [null, null],
  1512950400: [null, null],
  1513555200: [null, null],
  1514160000: [null, null],
  1514764800: [null, null],
  1515369600: [null, null],
  1515974400: [null, null],
  1516579200: [null, null],
  1517184000: [null, null],
  1517788800: [null, null],
  1518393600: [null, null],
  1518998400: [null, null],
  1519603200: [null, null],
  1520208000: [null, null],
  1520812800: [null, null]
};
const SRC_WE: Record<number, string> = {
  2: "//@version=2\nstudy(\"pE_v2\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif n % 3 == 0\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pE_v3\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif n % 3 == 0\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pE_v4\")\nfloat x_ph = na\nfloat x_pl = na\nif bar_index % 3 == 0\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pE_v5\")\nfloat x_ph = na\nfloat x_pl = na\nif bar_index % 3 == 0\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pE_v6\")\nfloat x_ph = na\nfloat x_pl = na\nif bar_index % 3 == 0\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called on every 3rd bar from bar 0", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "1W", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_WE[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_WE.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["ph", "pl"];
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
// time: [ph, pl] as TradingView plotted them (null = na)
const TV_WF: Record<number, (number | null)[]> = {
  1502668800: [null, null],
  1503273600: [null, null],
  1503878400: [null, null],
  1504483200: [null, null],
  1505088000: [4939.19, null],
  1505692800: [null, null],
  1506297600: [null, 2817.0],
  1506902400: [null, null],
  1507507200: [null, null],
  1508112000: [null, null],
  1508716800: [null, null],
  1509321600: [null, null],
  1509926400: [null, null],
  1510531200: [null, null],
  1511136000: [null, null],
  1511740800: [null, null],
  1512345600: [null, null],
  1512950400: [null, null],
  1513555200: [null, null],
  1514160000: [19798.68, null],
  1514764800: [null, null],
  1515369600: [null, null],
  1515974400: [null, null],
  1516579200: [null, null],
  1517184000: [null, null],
  1517788800: [null, null],
  1518393600: [null, null],
  1518998400: [null, 6000.01],
  1519603200: [null, null],
  1520208000: [11786.01, null],
  1520812800: [null, null]
};
const SRC_WF: Record<number, string> = {
  2: "//@version=2\nstudy(\"pF_v2\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif n >= 2\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  3: "//@version=3\nstudy(\"pF_v3\")\nx_ph = 0.0\nx_ph := na\nx_pl = 0.0\nx_pl := na\nif n >= 2\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  4: "//@version=4\nstudy(\"pF_v4\")\nfloat x_ph = na\nfloat x_pl = na\nif bar_index >= 2\n    x_ph := pivothigh(high, 2, 2)\n    x_pl := pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  5: "//@version=5\nindicator(\"pF_v5\")\nfloat x_ph = na\nfloat x_pl = na\nif bar_index >= 2\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n",
  6: "//@version=6\nindicator(\"pF_v6\")\nfloat x_ph = na\nfloat x_pl = na\nif bar_index >= 2\n    x_ph := ta.pivothigh(high, 2, 2)\n    x_pl := ta.pivotlow(low, 2, 2)\nplot(x_ph, title=\"ph\")\nplot(x_pl, title=\"pl\")\nplot(close, title=\"c\")\n"
};

describe.each([2, 3, 4, 5, 6])("v%i called from bar 2 on", (v) => {
  it("matches TradingView", () => {
    const s = new Session();
    s.setChart({ timeframe: "1W", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    expect(s.compile(SRC_WF[v]).errors).toEqual([]);
    const candles: Candle[] = CANDLES_WF.map(([t, o, h, l, c, vol]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: vol }));
    const r: any = s.runHistory(candles);
    const cols = ["ph", "pl"];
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
