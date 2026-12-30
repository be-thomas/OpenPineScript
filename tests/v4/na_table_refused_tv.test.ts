/**
 * v4's `na(x)` takes a number, and a table is refused at compile time (TradingView, _probes/r4e8-2026-12 b1,
 * BINANCE:BTCUSDT 1h): `var table t = na` (t1_v4) and `var table t = table.new(...)` (t2_v4) followed by `na(t)` stop
 * with "Cannot call 'na' with 'x'=series[table]. The argument should be of type: float". v5 and v6 compile the same
 * script (t1_v5, t1_v6).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const errorsOf = (src: string) => (new Session().compile(src).errors ?? []).map((e: any) => String(e.message ?? e));
const MSG = "Cannot call 'na' with 'x'=series[table]. The argument should be of type: float";

describe("na(table)", () => {
  it("v4 refuses na of a table declared na", () => {
    expect(errorsOf(`//@version=4\nstudy("t")\nvar table t = na\nplot(na(t) ? 1 : 0)\n`).join("\n")).toContain(MSG);
  });
  it("v4 refuses na of a table from table.new", () => {
    expect(errorsOf(`//@version=4\nstudy("t")\nvar table t = table.new(position.top_right, 1, 1)\nplot(na(t) ? 1 : 0)\n`).join("\n")).toContain(MSG);
  });
  it.each([5, 6])("v%i compiles it", (v) => {
    expect(errorsOf(`//@version=${v}\nindicator("t")\nvar table t = na\nplot(na(t) ? 1 : 0)\n`)).toEqual([]);
  });
  it("v4 still takes na of a number", () => {
    expect(errorsOf(`//@version=4\nstudy("t")\nx = close > open ? close : na\nplot(na(x) ? 1 : 0)\n`)).toEqual([]);
  });
});
