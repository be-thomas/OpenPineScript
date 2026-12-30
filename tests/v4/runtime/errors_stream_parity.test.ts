/**
 * Scripts TradingView ran that the engine refused or mis-ran (errors stream, 2026-12).
 * Evidence: the parity set's TradingView captures for the scripts named in each comment
 * (sha prefixes); the Pine here is minimal and synthetic.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../../runtime/v1/session";

const H = 3_600_000;
const t0 = Date.UTC(2024, 0, 1);
const bars = Array.from({ length: 8 }, (_, i) => ({
  time: t0 + i * 24 * H, open: 100 + i, high: 102 + i, low: 98 + i, close: 101 + i * 2, volume: 1,
}));

function run(src: string, timeframe = "D"): { s: Session; errors: any[]; plot: (i: number) => any[] } {
  const s = new Session();
  s.setChart({ symbol: "TEST:X", timeframe, mintick: 0.01 });
  const c = s.compile(src);
  if (c.errors.length) return { s, errors: c.errors, plot: () => [] };
  const r: any = s.runHistory(bars);
  const plot = (i: number): any[] => [...(s as any).ctx.plots.values()][i].map((x: any) => x.value);
  return { s, errors: r.errors ?? [], plot };
}

describe("chart timeframe 1D/1W/1M (5fd85c051b, 1feb0f9a83, 177c333759)", () => {
  const src = `//@version=6
indicator("t")
plot(timeframe.isdaily ? 1 : 0)
plot(timeframe.isweekly ? 1 : 0)
plot(timeframe.multiplier)
`;
  it('"1D" is a daily chart with multiplier 1', () => {
    const r = run(src, "1D");
    expect(r.errors).toEqual([]);
    expect(r.plot(0).at(-1)).toBe(1);
    expect(r.plot(1).at(-1)).toBe(0);
    expect(r.plot(2).at(-1)).toBe(1);
  });
  it('"1W" is weekly, "5D" is daily with multiplier 5', () => {
    expect(run(src, "1W").plot(1).at(-1)).toBe(1);
    const r = run(src, "5D");
    expect(r.plot(0).at(-1)).toBe(1);
    expect(r.plot(2).at(-1)).toBe(5);
  });
  it('v5 timeframe.period is "D" on a "1D" chart', () => {
    const r = run(`//@version=5\nindicator("t")\nplot(timeframe.period == "D" ? 1 : 0)\n`, "1D");
    expect(r.plot(0).at(-1)).toBe(1);
  });
  it("v3 interval is the multiplier on D", () => {
    const r = run(`//@version=3\nstudy("t")\nplot(interval)\nplot(isintraday ? 1 : 0)\n`, "D");
    expect(r.plot(0).at(-1)).toBe(1);
    expect(r.plot(1).at(-1)).toBe(0);
  });
});

describe("v1-v4 names TradingView accepts (errors stream)", () => {
  it("offset(x, n) equals x[n] at v3 (ba379e2d7e, d2c7406c06)", () => {
    const r = run(`//@version=3\nstudy("t")\nplot(offset(close, 2))\nplot(close[2])\n`);
    expect(r.errors).toEqual([]);
    const a = r.plot(0), b = r.plot(1);
    expect(a.length).toBe(bars.length);
    a.forEach((v, i) => (Number.isNaN(b[i]) ? expect(Number.isNaN(v)).toBe(true) : expect(v).toBe(b[i])));
  });

  it("v4 accepts str.format, adjustment.*, tonumber, strategy.max_drawdown, security-as-variable (5b4181b715, 4da14d069f, a1aa446c81, 06079b8e9a)", () => {
    const r = run(`//@version=4
strategy("t")
security = input("TEST:X")
offset = input(1)
c = security(security, "", close)
o = offset(close, offset)
n = tonumber("12.5")
s = str.format("{0}-{1}", 1, 2)
t = tickerid("BINANCE", "BTCUSDT", session.regular, adjustment.splits)
plot(n, "n")
plot(strategy.max_drawdown, "dd")
plot(timeframe.isdwm ? 1 : 0, "dwm")
`);
    expect(r.errors).toEqual([]);
    expect(r.plot(0).at(-1)).toBe(12.5);
  });

  it("flat isdwm and session.regular at v3 (f7288b40c7, 592eb50e3b)", () => {
    const r = run(`//@version=3
study("t")
t = tickerid(syminfo.prefix, ticker, session.regular)
plot(isdwm ? 1 : 0)
x = input("0930-1600", type=session)
`);
    expect(r.errors).toEqual([]);
    expect(r.plot(0).at(-1)).toBe(1);
  });

  it("flat isdwm is not a v4 name", () => {
    const r = run(`//@version=4\nstudy("t")\nplot(isdwm ? 1 : 0)\n`);
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it("strategy.max_contracts_held_* (6edfb5a283)", () => {
    const r = run(`//@version=4
strategy("t")
if bar_index == 2
    strategy.entry("L", strategy.long, qty = 2)
plot(strategy.max_contracts_held_all, "all")
plot(strategy.max_contracts_held_long, "long")
plot(strategy.max_contracts_held_short, "short")
`);
    expect(r.errors).toEqual([]);
    expect(r.plot(0).at(-1)).toBe(2);
    expect(r.plot(1).at(-1)).toBe(2);
    expect(r.plot(2).at(-1)).toBe(0);
  });
});

describe("v3/v4 tuple shapes (6333bc9c0b, aa4abadd06, 1e838ed757)", () => {
  it("v4 function whose last statement is a tuple declaration", () => {
    const r = run(`//@version=4
study("t")
f(p) => [m, u, l] = bb(close[p], 5, 2)
[a, b, c] = f(0)
plot(a, "a")
plot(b - a, "ub")
`);
    expect(r.errors).toEqual([]);
    expect(r.plot(1).at(-1)).toBeGreaterThan(0);
  });

  it("v3 refuses extra tuple variables (TradingView compiles none of the shapes), and a tuple may come from an if", () => {
    const r = run(`//@version=3
study("t")
[a, b] = if close > open
    [1, close]
else
    [2, open]
plot(a, "a")
`);
    expect(r.errors).toEqual([]);
    expect(r.plot(0).at(-1)).toBe(1);
    const more = run(`//@version=3
study("t")
f() => [close, open]
[x, y, z] = f()
plot(x)
`);
    expect(more.errors.map((e: any) => e.message ?? String(e)).join("\n"))
      .toContain("Assertion failed: Tuple lengths are different! lvalue length is 3 rvalue lenght is 2");
  });
});
