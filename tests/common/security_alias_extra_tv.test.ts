/**
 * An invalid-timeframe request whose value goes into an array or object the requested expression reads, through
 * another name for it. The script runs in the "240" context for the outer request, where `tf` is "4H".
 *
 * TradingView probes r2rev-2026-12/a1 (BINANCE:BTCUSDT 1h, v6): the push through `b = a`, through `b = h.arr`, and the
 * field write through `other = bx` all stop the script with RE10061 on bar 0, as the same push into `a` itself does.
 * Through a tuple (`[b, d] = f()` with `f() => [a, c]`) the script runs on, and the outer request plots -1 (the
 * requested context never pushes). The engine counted only statements naming `a`, so the alias statement was "extra"
 * there: the inner request returned na and the push went on, so `v` was na on every bar instead of the error.
 *
 * v4 and v5 give no error on TradingView in any of these: a request met inside another request's context asks there
 * with the timeframe its arguments read on the chart ("60"); that rule is not on this branch.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { setSecuritySlicing } from "../../runtime/v1/context";

// The first 12 bars of the probe's chart (BINANCE:BTCUSDT 1h from 2026-11-01T23:00Z): [time (s), o, h, l, c, v].
const BARS: number[][] = [
  [1793574000, 77823.88, 78422.23, 77820.56, 78354.0, 394.06973],
  [1793577600, 78354.01, 78523.0, 78044.11, 78138.0, 394.39582],
  [1793581200, 78138.0, 78631.0, 78108.0, 78415.63, 483.38825],
  [1793584800, 78415.64, 78549.28, 78358.0, 78458.02, 263.00104],
  [1793588400, 78458.01, 78878.01, 78448.0, 78634.01, 679.76865],
  [1793592000, 78634.01, 78723.76, 78409.42, 78414.45, 294.02015],
  [1793595600, 78414.46, 78470.72, 78250.0, 78377.96, 301.02181],
  [1793599200, 78377.96, 78412.32, 78140.63, 78168.01, 365.74575],
  [1793602800, 78168.01, 78262.59, 77926.7, 78113.85, 364.15149],
  [1793606400, 78113.85, 78405.66, 78078.01, 78246.86, 750.09185],
  [1793610000, 78246.85, 78357.23, 78041.07, 78082.91, 478.34524],
  [1793613600, 78082.91, 78082.91, 77960.43, 77973.99, 388.96166],
];
const TEXT = "Invalid value of the 'timeframe' argument ('4H') in the 'security' function.";
const TF = `tf = timeframe.period == "240" ? "4H" : "60"\n`;
const LAST = (x: string) => `array.size(${x}) > 0 ? array.get(${x}, array.size(${x}) - 1) : -1.0`;

const CASES: Record<string, string> = {
  direct: `var a = array.new_float(0)\n${TF}array.push(a, request.security(syminfo.tickerid, tf, close))\n`
    + `v = request.security(syminfo.tickerid, "240", ${LAST("a")})\nplot(v)\n`,
  alias: `var a = array.new_float(0)\nb = a\n${TF}array.push(b, request.security(syminfo.tickerid, tf, close))\n`
    + `v = request.security(syminfo.tickerid, "240", ${LAST("a")})\nplot(v)\nplot(array.size(a))\n`,
  field: `type Hold\n    array<float> arr\nvar h = Hold.new(array.new_float(0))\nb = h.arr\n${TF}array.push(b, request.security(syminfo.tickerid, tf, close))\n`
    + `v = request.security(syminfo.tickerid, "240", ${LAST("h.arr")})\nplot(v)\n`,
  object: `type Bx\n    float x = 0.0\nvar bx = Bx.new()\nother = bx\n${TF}other.x := request.security(syminfo.tickerid, tf, close)\n`
    + `v = request.security(syminfo.tickerid, "240", bx.x)\nplot(v)\n`,
  tuple: `var a = array.new_float(0)\nvar c = array.new_float(0)\nf() => [a, c]\n[b, d] = f()\n${TF}array.push(b, request.security(syminfo.tickerid, tf, close))\n`
    + `v = request.security(syminfo.tickerid, "240", ${LAST("a")})\nplot(v)\n`,
};

function run(body: string, slicing: boolean): any {
  setSecuritySlicing(slicing);
  try {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    const c = s.compile(`//@version=6\nindicator("t")\n${body}`);
    expect(c.errors).toEqual([]);
    return s.runHistory(BARS.map(([t, o, h, l, cl, v]) => ({ time: t * 1000, open: o, high: h, low: l, close: cl, volume: v })));
  } finally { setSecuritySlicing(true); }
}

describe.each([true, false])("v6: a request writing through another name for what the expression reads (slicing %s)", (slicing) => {
  for (const name of ["direct", "alias", "field", "object"]) {
    it(`${name}: RE10061 on bar 0`, () => {
      const r = run(CASES[name], slicing);
      expect(r.errors.map((e: any) => [e.bar, e.message])).toEqual([[0, TEXT]]);
    });
  }
  it("tuple: no error", () => {
    const r = run(CASES.tuple, slicing);
    expect(r.errors).toEqual([]);
  });
});
