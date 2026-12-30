/**
 * TradingView evaluates a security() / request.security() EXPRESSION, and everything it transitively depends on, in the
 * requested context, where `timeframe.period` / `period` is the requested timeframe: function locals (whether or not a user
 * function computes them), the enclosing function's parameters (re-derived from the argument expressions at the call
 * site) and globals derived from `timeframe.period`. The call's own symbol and timeframe arguments stay the chart's.
 *
 * Probes vprobe-secfn-2026-12 in/secfn_v2..v6 and in2/secfn2_v2..v6 (BINANCE:BTCUSDT 1h; identical in v2-v6). Expected values
 * are TradingView's: set 1 plots are constant 0.0 (and E_prevDiff is close - close[1] of the 120 bars), set 2 plots are
 * 1.0 / 2.0 / 2.0 / 1.0 (v5/v6 add 1.0 and 0.0).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 5);
const bars = Array.from({ length: 24 * 3 }, (_, i) => {
  const c = 100 + ((i * 7) % 23) + Math.floor(i / 24) * 5;
  return { time: T0 + i * H, open: c - 1, high: c + 2 + (i % 5), low: c - 3 - (i % 3), close: c, volume: 1 };
});

const col = (r: any, title: string): number[] =>
  r.series.find((p: any) => p.title === title).data.map((x: any) => x?.value ?? NaN);

function run(v: number, body: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(`//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}

const names = (v: number) => ({
  sec: v >= 5 ? "request.security" : "security",
  tid: v >= 4 ? "syminfo.tickerid" : "tickerid",
  per: v >= 4 ? "timeframe.period" : "period",
});

/** The finite values of a plot are all `want`, and the plot has some in its second half. */
function expectConstant(r: any, title: string, want: number): void {
  const a = col(r, title);
  const fin = a.filter((x) => Number.isFinite(x));
  expect(fin.length).toBeGreaterThan(a.length / 2);
  expect(a.slice(a.length / 2).every((x) => x === want)).toBe(true);
  expect(fin.every((x) => x === want)).toBe(true);
}

describe.each([2, 3, 4, 5, 6])("v%i a request's dependencies are the requested context's (set 1)", (v) => {
  const { sec, tid, per } = names(v);
  const body = `
f_conf(_tf) => _tf != ${per}
f_id(x) => x
f_pick(_c) => _c ? 1.0 : 0.0
fA(_tf) =>
    c = f_conf(_tf)
    ${sec}(${tid}, _tf, c ? 1.0 : 0.0)
fB(_tf) =>
    c = f_conf(_tf)
    ${sec}(${tid}, _tf, f_pick(c))
fC(_tf) =>
    c = _tf != ${per}
    ${sec}(${tid}, _tf, c ? 1.0 : 0.0)
fD(_tf) =>
    c = f_conf(_tf)
    ${sec}(${tid}, _tf, f_id(c ? 1.0 : 0.0))
fE(_tf) =>
    c = f_conf(_tf)
    ${sec}(${tid}, _tf, c ? close[1] : close) - ${sec}(${tid}, _tf, close[1])
gc = f_conf("120")
plot(fA("120"), "A_direct")
plot(fB("120"), "B_viaFn")
plot(fC("120"), "C_noUserFn")
plot(fD("120"), "D_wrapped")
plot(fE("120"), "E_prevDiff")
plot(${sec}(${tid}, "120", gc ? 1.0 : 0.0), "G_global")
plot(${sec}(${tid}, "120", f_pick(gc)), "H_globalViaFn")`;
  const r = run(v, body);

  it.each(["A_direct", "B_viaFn", "C_noUserFn", "D_wrapped", "G_global", "H_globalViaFn"])("%s is constant 0.0", (t) => {
    expectConstant(r, t, 0);
  });

  it("E_prevDiff is close - close[1] of the 120 bars (the condition is false)", () => {
    // 120 bars are two chart hours from midnight; an even hour shows the previous completed 120 bar, an odd hour its own
    // (v2 merges with lookahead on: both hours show their own bar).
    const c120 = (k: number) => bars[2 * k + 1].close;
    const want = bars.map((_, i) => {
      const k = i % 2 === 1 ? (i - 1) / 2 : v === 2 ? i / 2 : i / 2 - 1;
      return k >= 1 ? c120(k) - c120(k - 1) : NaN;
    });
    const got = col(r, "E_prevDiff");
    for (let i = 4; i < bars.length; i++) expect(got[i]).toBe(want[i]);
  });
});

describe.each([2, 3, 4, 5, 6])("v%i parameters and globals are re-derived in the requested context (set 2)", (v) => {
  const { sec, tid, per } = names(v);
  const p3 = v >= 5 ? `
useC = true
f_useConfirmed(_tf) =>
    useC and _tf != ${per} and timeframe.in_seconds(_tf) > timeframe.in_seconds(${per})
fU(_tf) =>
    u = f_useConfirmed(_tf)
    ${sec}(${tid}, _tf, u ? 1.0 : 0.0)
plot(fU(gtf), "P3_useConfChain")
plot(fU("120"), "P3_useConfLit")` : "";
  const body = `
f_next(_tf) => _tf == "60" ? "120" : _tf == "120" ? "240" : "D"
f_conf(_tf) => _tf != ${per}
fA(_tf) =>
    c = f_conf(_tf)
    ${sec}(${tid}, _tf, c ? 1.0 : 0.0)
fT(_tf) =>
    ${sec}(${tid}, _tf, _tf == "120" ? 1.0 : _tf == "240" ? 2.0 : 3.0)
gtf = f_next(${per})
plot(fA(gtf), "P1_chainTf")
plot(fT(gtf), "P1_tfSeen")
plot(${sec}(${tid}, gtf, gtf == "120" ? 1.0 : gtf == "240" ? 2.0 : 3.0), "P1_globalTfSeen")
plot(${sec}(${tid}, gtf, ${per} == "120" ? 1.0 : 0.0), "P1_perIsReq")${p3}`;
  const r = run(v, body);

  it("P1_chainTf is 1.0 (the parameter is the next timeframe up in the requested context)", () => expectConstant(r, "P1_chainTf", 1));
  it("P1_tfSeen is 2.0", () => expectConstant(r, "P1_tfSeen", 2));
  it("P1_globalTfSeen is 2.0", () => expectConstant(r, "P1_globalTfSeen", 2));
  it("P1_perIsReq is 1.0", () => expectConstant(r, "P1_perIsReq", 1));
  if (v >= 5) {
    it("P3_useConfChain is 1.0", () => expectConstant(r, "P3_useConfChain", 1));
    it("P3_useConfLit is 0.0 (the literal is the requested timeframe there)", () => expectConstant(r, "P3_useConfLit", 0));
  }
});
