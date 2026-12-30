/**
 * Stop and limit entries already through at the placing bar's close (TradingView; probe
 * dev-docs/tv-parity/_probes/vprobe-trades2-2026-12/bent, captures b1-out/01..06): with process_orders_on_close, v4 fills them at
 * the placing bar's close like v5 and v6; v3 (no such argument) and v4 / v6 without it fill at the next open.
 */
import { describe, it, expect } from "vitest";
import { probeDir, runProbe, tvTrades } from "./vprobe";

describe("breached stop and limit entries, TradingView's probe captures", () => {
  const caps: Array<[string, number]> = [["01_v3_bent", 49], ["02_v4_bent", 49], ["03_v4_bent_pooc", 49], ["04_v5_bent_pooc", 49], ["05_v6_bent", 59], ["06_v6_bent_pooc", 84]]
    .map(([c, n]) => [`b1-out/${c}`, n as number]);
  if (!caps.some(([c]) => probeDir(c, "vprobe-trades2-2026-12"))) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  for (const [cap, count] of caps) {
    const dir = probeDir(cap, "vprobe-trades2-2026-12");
    if (!dir) continue;
    it(`${cap}: TradingView's ${count} closed trades`, () => {
      const tv = tvTrades(dir).filter(t => t.exitTime > 0);
      expect(tv).toHaveLength(count);
      const mine = runProbe(dir).trades;
      expect(mine).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        expect([mine[i].entryTime, mine[i].entryPrice, mine[i].exitTime, mine[i].exitPrice]).toEqual(
          [tv[i].entryTime, tv[i].entryPrice, tv[i].exitTime, tv[i].exitPrice]);
      }
    });
  }
});
