/**
 * `strategy(process_orders_on_close = ...)` does not exist before v4: TradingView's v3 compiler refuses it with
 * "Unknown argument `process_orders_on_close` of type literal bool" (probes dev-docs/tv-parity/_probes/vprobe-trades-2026-12/cof,
 * captures cof/b1-out/06_v3_C_pooc and b2-out/22_v3_scale; v4 to v6 accept it). v1 and v2 were not probed (they have no more
 * arguments than v3). `calc_on_order_fills` is accepted by v1 to v6.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const errors = (src: string) => new Session().compile(src).errors;

describe("strategy() arguments by version", () => {
  for (const v of [1, 2, 3] as const) {
    it(`v${v} refuses process_orders_on_close`, () => {
      const e = errors(`//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true, process_orders_on_close = true)\nplot(close)\n`);
      expect(e).toHaveLength(1);
      // v1 and v2 use the general declaration-argument texts (parity-errors); v3 names the type.
      const text = { 1: "Error: Unknown argument `process_orders_on_close`;", 2: "Unknown argument `process_orders_on_close`;", 3: "Unknown argument `process_orders_on_close` of type literal bool" }[v]!;
      expect(e[0].message).toContain(text);
    });
  }
  for (const v of [4, 5, 6]) {
    it(`v${v} accepts process_orders_on_close`, () => {
      expect(errors(`//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true, process_orders_on_close = true)\nplot(close)\n`)).toEqual([]);
    });
  }
  for (const v of [1, 2, 3, 4, 5, 6]) {
    it(`v${v} accepts calc_on_order_fills`, () => {
      expect(errors(`//@version=${v}\nstrategy("t", overlay = true, calc_on_order_fills = true)\nplot(close)\n`)).toEqual([]);
    });
  }
});
