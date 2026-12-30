/**
 * A long stop entry placed against a short of 1, the short closed on an EARLIER bar than the stop's fill, opens its own
 * size plus the short's (2), however the short was closed.
 *
 * TradingView probes r2review-2026-12 f2 (BINANCE:BTCUSDT 1h, from 2026-10-01; the same trades in v3, v4, v5 and v6):
 * - f2a: the short's own strategy.exit stop closes it (03:00), the long stop placed at 01:00 fills 12 bars later with 2
 *   (25 such trades of 2 in the history);
 * - f2b: pyramiding = 2, and an unrelated long entry U opens at 07:00 after the exit; the stop fills at 17:00 with 2, on
 *   top of U's 1 (21 such trades);
 * - f2c: no exit; strategy.close("S") on a later bar (03:00, filled 04:00) than the stop's placing bar; the stop fills
 *   at 15:00 with 2 (30 such trades).
 * The bars are the probe's own, 2026-09-30 23:00 to 2026-10-02 00:00 UTC.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const BARS = [
  [1790809200, 83685.86, 83836.07, 83523.65, 83623.6], [1790812800, 83623.59, 83660.01, 83429.8, 83509.03],
  [1790816400, 83509.03, 83692.0, 83482.2, 83518.07], [1790820000, 83518.07, 83668.01, 83410.39, 83490.78],
  [1790823600, 83490.78, 83780.14, 83424.58, 83754.01], [1790827200, 83754.01, 84207.53, 83720.4, 84110.01],
  [1790830800, 84110.01, 84368.0, 84032.0, 84291.48], [1790834400, 84291.49, 84419.69, 84105.76, 84121.45],
  [1790838000, 84121.45, 84214.18, 83321.71, 83429.93], [1790841600, 83429.93, 83582.44, 83186.0, 83566.97],
  [1790845200, 83566.98, 83896.01, 83558.46, 83782.01], [1790848800, 83782.01, 84098.01, 83418.23, 83966.28],
  [1790852400, 83966.27, 84048.01, 83780.8, 83905.76], [1790856000, 83905.76, 84054.01, 83657.02, 83736.02],
  [1790859600, 83736.02, 84023.78, 83400.0, 83939.67], [1790863200, 83938.6, 84332.01, 83552.66, 84050.65],
  [1790866800, 84050.65, 84744.0, 83831.99, 84162.65], [1790870400, 84162.66, 84625.98, 84064.0, 84202.01],
  [1790874000, 84202.0, 85078.85, 84198.0, 84908.01], [1790877600, 84908.0, 85273.65, 84671.01, 84802.02],
  [1790881200, 84802.02, 84892.01, 84585.81, 84675.36], [1790884800, 84675.36, 84860.05, 84563.54, 84634.0],
  [1790888400, 84634.01, 84687.4, 84493.35, 84544.99], [1790892000, 84544.99, 84788.01, 84537.12, 84749.73],
  [1790895600, 84749.74, 84900.0, 84644.69, 84880.05], [1790899200, 84880.05, 84958.48, 84705.04, 84784.89],
].map(([t, o, h, l, c]) => ({ time: t * 1000, open: o, high: h, low: l, close: c, volume: 1 }));

function script(v: number, kind: "a" | "b" | "c"): string {
  const L = "strategy.long", S = "strategy.short";
  const lines = [`${v > 1 ? `//@version=${v}\n` : ""}strategy("t", overlay=true, initial_capital=10000000${kind === "b" ? ", pyramiding=2" : ""})`,
    "on = time >= timestamp(2026, 10, 1, 0, 0)", "h = hour",
    "if on and h == 0", `    strategy.entry("S", ${S}, qty=1)`];
  if (kind !== "c") lines.push(`    strategy.exit("XS", "S", stop=close * 1.003)`);
  lines.push("if on and h == 1 and strategy.position_size < 0", `    strategy.entry("B", ${L}, qty=1, stop=close * ${kind === "b" ? "1.015" : "1.012"})`);
  if (kind === "b") lines.push("if on and h == 6 and strategy.position_size == 0", `    strategy.entry("U", ${L}, qty=1)`);
  if (kind === "c") lines.push("if on and h == 3", `    strategy.close("S")`);
  lines.push("if on and h == 22", `    strategy.cancel("B")`, "    strategy.close_all()", `plot(strategy.position_size, "pos")`);
  return lines.join("\n") + "\n";
}

function trades(v: number, kind: "a" | "b" | "c") {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, mincontract: 0.00001, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(script(v, kind));
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(BARS);
  expect(r.errors ?? []).toEqual([]);
  return (s.render() as any).trades.map((t: any) => [new Date(t.entryTime).toISOString().slice(11, 16), t.entryPrice,
    new Date(t.exitTime).toISOString().slice(11, 16), t.exitPrice, t.qty]);
}

describe.each([3, 4, 5, 6])("v%i: a reversal stop filling bars after the short was closed (r2review f2)", (v) => {
  it("f2a: the short's own exit stop closed it", () => {
    expect(trades(v, "a")).toEqual([
      ["01:00", 83509.03, "03:00", 83759.56, 1],
      ["15:00", 84520.29, "23:00", 84749.74, 2],
    ]);
  });
  it("f2b: pyramiding 2, an unrelated long opened in between", () => {
    expect(trades(v, "b")).toEqual([
      ["01:00", 83509.03, "03:00", 83759.56, 1],
      ["07:00", 84121.45, "23:00", 84749.74, 1],
      ["17:00", 84770.85, "23:00", 84749.74, 2],
    ]);
  });
  it("f2c: strategy.close on a later bar than the stop's placing bar", () => {
    expect(trades(v, "c")).toEqual([
      ["01:00", 83509.03, "04:00", 83754.01, 1],
      ["15:00", 84520.29, "23:00", 84749.74, 2],
    ]);
  });
});
