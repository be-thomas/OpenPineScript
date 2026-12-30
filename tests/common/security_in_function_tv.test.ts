/**
 * A security() / request.security call inside a user function whose expression reads the function's own locals
 * built from `:=` state, directly or through single-assignment locals the expression inlines. Per version
 * (TradingView, BINANCE:BTCUSDT 1h; probes vprobe-secfn-2026-12, synthetic):
 *  - v5, v6: the whole body is computed in the requested context, one copy per call site (sf_A, sf_B, sf_D_direct,
 *    sf_L l5: `e := close * 2` read in the request is 2 * the daily close).
 *  - v2, v3: the expression reads a `:=` local as its DECLARATION; the reassignments are not requested
 *    (sf_B: `e = close`, `e := nz(e[1]) * k + close * (1 - k)`, `g = e - close` -> 0 on every bar; sf_G, sf_L l5).
 *  - v4: refused, "Cannot use a mutable variable as an argument of the security function.", at the security
 *    statement (sf_A, sf_B, sf_D_direct, sf_E_hist, sf_G).
 *  - v2-v4 also refuse a script-scope global computed from a `:=` global (sf_F_glob), as they refuse the global.
 * The v3 capture this started from, vprobe-tuple3-2026-12 b2-out/17_h_nosecond (`hi := ...`, `pr = (hi + lo) / 2`,
 * `h1 = highest(pr, n)`, `security(tickerid, rz, h1[1], lookahead = true)`: 4219.285 all day on 2026-12-20, the
 * engine 0, all 2,320 bars off) now matches exactly; so do sf_A_v2/v3/v5/v6 at two call sites ("D" and "240").
 *
 * Synthetic bars here; the expected values are the body computed on the daily bars, as TradingView does.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 5); // a Monday, UTC midnight
const DAYS = 6;
const bars = Array.from({ length: 24 * DAYS }, (_, i) => {
  const c = 100 + ((i * 7) % 23) + Math.floor(i / 24) * 5;
  return { time: T0 + i * H, open: c - 1, high: c + 2 + (i % 5), low: c - 3 - (i % 3), close: c, volume: 1 };
});
const day = (d: number) => bars.slice(d * 24, d * 24 + 24);
const dClose = (d: number) => day(d)[23].close;

const col = (r: any, title: string): number[] =>
  r.series.find((p: any) => p.title === title).data.map((x: any) => x?.value ?? NaN);

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}

const names = (v: number) => ({
  decl: v >= 5 ? "indicator" : "study",
  sec: v >= 5 ? "request.security" : "security",
  tid: v >= 4 ? "syminfo.tickerid" : "tickerid",
});

/** The daily decaying state `e` and `g = e - close` of day d, with nz(e[1]) = 0 before the first day. */
function dailyG(k: number): number[] {
  const out: number[] = [];
  let e = 0;
  for (let d = 0; d < DAYS; d++) { e = e * k + dClose(d) * (1 - k); out.push(e - dClose(d)); }
  return out;
}

const decayingState = (v: number, sec: string, tid: string) => `//@version=${v}
${names(v).decl}("t")
f(k, rz) =>
    e = close
    e := nz(e[1]) * k + close * (1 - k)
    g = e - close
    ${sec}(${tid}, rz, g)
plot(f(0.5, "D"), title = "a")
plot(f(0.25, "D"), title = "b")
`;

describe.each([5, 6])("request.security in a function reading the function's := state, v%i", (v) => {
  const { sec, tid } = names(v);
  it("is the requested timeframe's state, one copy per call site (sf_B_v5/v6)", () => {
    const r = run(decayingState(v, sec, tid));
    for (const [title, k] of [["a", 0.5], ["b", 0.25]] as const) {
      const got = col(r, title), want = dailyG(k);
      // The last hour of each day closes the daily bar (lookahead off): its value is that day's g.
      for (let d = 0; d < DAYS; d++) expect(got[d * 24 + 23]).toBeCloseTo(want[d], 9);
      // and the chart's hourly state is not what is read
      expect(got[DAYS * 24 - 1]).not.toBe(0);
    }
  });
});

describe.each([2, 3])("security() in a function reading the function's := local, v%i", (v) => {
  const { sec, tid } = names(v);
  it("reads the local's declaration: the reassignment is not requested (sf_B_v2/v3: 0 on every bar)", () => {
    const r = run(decayingState(v, sec, tid));
    // (na only before the first daily bar is available)
    for (const title of ["a", "b"]) {
      const got = col(r, title);
      expect(new Set(got.slice(24))).toEqual(new Set([0]));
    }
  });
});

describe("security() in a function reading the function's := local, v4", () => {
  it("is refused at the security statement (sf_B_v4: line 7)", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    const c: any = s.compile(decayingState(4, "security", "syminfo.tickerid"));
    expect(c.errors.length).toBe(1);
    expect(c.errors[0].message).toContain("Cannot use a mutable variable as an argument of the security function.");
    expect(c.errors[0].line).toBe(7);
  });
});

const capturedShape = (v: number) => {
  const { decl, sec, tid } = names(v);
  const la = v === 2 ? "" : v === 3 ? ", lookahead = true" : ", lookahead = barmerge.lookahead_on";
  const ta = (f: string) => (v >= 5 ? `ta.${f}` : f);
  const m = (f: string) => (v >= 5 ? `math.${f}` : f);
  return `//@version=${v}
${decl}("t")
calc(n, rz) =>
    st = ${sec}(${tid}, rz, time${la})
    fresh = ${ta("change")}(st) != 0
    hi = high
    hi := fresh ? high : ${m("max")}(nz(hi[1]), high)
    lo = low
    lo := fresh ? low : ${m("min")}(nz(lo[1]), low)
    pr = (hi + lo) / 2
    h1 = ${ta("highest")}(pr, n)
    ${sec}(${tid}, rz, h1[1]${la})
plot(calc(2, "D"), title = "h2")
`;
};

describe.each([2, 3, 5, 6])("the capture's shape (h_nosecond, sf_A), v%i", (v) => {
  it("security(h1[1], lookahead on) of locals built over := state is the daily computation", () => {
    const r = run(capturedShape(v));
    // On the daily bars `st` is new every bar, so hi/lo are the day's high/low (v5/v6, computed there; v2/v3, read
    // as their declarations `high`/`low`); h1 = highest of the daily (high + low) / 2 over 2 days and, with
    // lookahead on, every hour of day d reads h1[1] of day d.
    const pr = Array.from({ length: DAYS }, (_, d) => (Math.max(...day(d).map(b => b.high)) + Math.min(...day(d).map(b => b.low))) / 2);
    const got = col(r, "h2");
    for (let d = 3; d < DAYS; d++) {
      const want = Math.max(pr[d - 1], pr[d - 2]);
      for (let h = 0; h < 24; h++) expect(got[d * 24 + h]).toBeCloseTo(want, 9);
    }
  });
});

describe("the capture's shape, v4", () => {
  it("is refused at the security statement (sf_A_v4: line 12)", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    const c: any = s.compile(capturedShape(4));
    expect(c.errors.map((e: any) => [e.line, e.message.replace(/^.*: (?=Cannot)/, "")]))
      .toEqual([[12, "Cannot use a mutable variable as an argument of the security function."]]);
  });
});

describe.each([
  [2, "Cannot use mutable variable as an argument for security function!"],
  [3, "Cannot use mutable variable as an argument for security function!"],
  [4, "Cannot use a mutable variable as an argument of the security function."],
])("a global computed from a := global, as a security argument, v%i", (v, msg) => {
  it("is refused like the := global itself (sf_F_glob_v2..v4: line 6)", () => {
    const tid = v === 4 ? "syminfo.tickerid" : "tickerid";
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01 } as any);
    const c: any = s.compile(`//@version=${v}
study("t")
e = close
e := nz(e[1]) * 0.5 + close * 0.5
g = e - close
plot(security(${tid}, "D", g), title = "fD")
`);
    expect(c.errors.map((x: any) => [x.line, x.message.replace(/^.*?: (?=Cannot)/, "")])).toEqual([[6, msg]]);
  });
});
