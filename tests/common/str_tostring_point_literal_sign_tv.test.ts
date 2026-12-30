/**
 * str.tostring(x, fmt) where the format's point is followed by a literal rather than by digit placeholders ("#.2",
 * "0.2"): TradingView keeps the minus sign of a negative x even when the number prints as zero (probe
 * r3m-2026-12/H, v5 and v6 identical). The engine dropped it for every x in (-1, 0). Formats with fraction
 * placeholders still drop the sign of a zero result ("#.#": -0.04 is "0").
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const VALS = "-0.2, -0.04, -0.24, -1.24, 0.24, 1.24, 0.0, -0.06, 0.06, -12.345, -0.0049";
const TV: Record<string, string> = {
  "#.2": "-0.2|-0.2|-0.2|-1.2|0.2|1.2|0.2|-0.2|0.2|-12.2|-0.2|",
  "0.2": "-0.2|-0.2|-0.2|-1.2|0.2|1.2|0.2|-0.2|0.2|-12.2|-0.2|",
  "#.#": "-0.2|0|-0.2|-1.2|0.2|1.2|0|-0.1|0.1|-12.3|0|",
  "#.##": "-0.2|-0.04|-0.24|-1.24|0.24|1.24|0|-0.06|0.06|-12.35|0|",
  "0.00": "-0.20|-0.04|-0.24|-1.24|0.24|1.24|0.00|-0.06|0.06|-12.35|0.00|",
  "#": "0|0|0|-1|0|1|0|0|0|-12|0|",
};

describe.each([5, 6])("str.tostring with a literal after the point, v%i", (v) => {
  it.each(Object.keys(TV))("format %s", (fmt) => {
    const s = new Session();
    const c = s.compile(`//@version=${v}\nindicator("t")\nvals = array.from(${VALS})\nvar string out = ""\n`
      + `if barstate.islast\n    for x in vals\n        out := out + str.tostring(x, "${fmt}") + "|"\n    log.info(out)\nplot(close)\n`);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory([{ time: 1767225600000, open: 1, high: 1, low: 1, close: 1, volume: 1 }]);
    expect(r.errors ?? []).toEqual([]);
    const msg = (r.logs ?? []).map((l: any) => l.message).join("");
    expect(msg).toBe(TV[fmt]);
  });
});
