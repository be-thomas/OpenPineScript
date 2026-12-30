/**
 * Names the compile-time checks resolve in their own scope (review of PR 41): a same-named variable, parameter or
 * local in another scope must not trigger a check meant for a bool or a strategy.account_currency name.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 0);
const candles: Candle[] = Array.from({ length: 12 }, (_, i) => ({
  time: T0 + i * 3600000, open: i % 2 ? 110 : 100, high: 120, low: 90, close: i % 2 ? 100 : 110, volume: 10,
}));

function run(src: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(src);
  if (c.errors.length) return { errors: c.errors.map((e: any) => e.message as string), plots: [] as any[][] };
  const r = s.runHistory(candles);
  return { errors: [] as string[], plots: r.series.map((x: any) => (x.data as any[]).map(d => d?.value ?? null)) };
}

describe("x := na is refused only for a bool declared in the same scope", () => {
  it("a bool local in another function does not count", () => {
    const r = run(`//@version=6
indicator("t")
f() =>
    bool done = close > open
    done
g() =>
    float done = close
    done := na
    done
plot(g())
plot(f() ? 1 : 0)
`);
    expect(r.errors).toEqual([]);
  });
  it("a global var float next to a function-local bool of the same name", () => {
    const r = run(`//@version=6
indicator("t")
f() =>
    bool hit = close > open
    hit
var float hit = 1.0
hit := na
plot(hit)
plot(f() ? 1 : 0)
`);
    expect(r.errors).toEqual([]);
  });
  it("a bool then x := na in the same scope is still refused", () => {
    for (const body of [`bool x = true\nx := na\nplot(x ? 1 : 0)`, `if true\n    bool x = true\n    x := na\nplot(1)`]) {
      const r = run(`//@version=6\nindicator("t")\n${body}\n`);
      expect(r.errors.length).toBe(1);
      expect(r.errors[0]).toContain('Cannot assign a value of the "na" type to the "x" variable. The variable is declared with the "bool" type.');
    }
  });
});

describe("CE10235 and the if fallthrough resolve a bool name in scope", () => {
  const head = `//@version=6
indicator("t")
bool flag = close > open
f(float flag) =>
`;
  const tail = `plot(f(1.5))
plot(flag ? 1 : 0)
`;
  it("a float parameter named like a global bool: with else na it plots the parameter", () => {
    const r = run(`${head}    r = if close > 0
        flag
    else
        na
    r
${tail}`);
    expect(r.errors).toEqual([]);
    expect(r.plots[0]).toEqual(Array(candles.length).fill(1.5));
  });
  it("without else it is na where the condition is false, 1.5 where it is true", () => {
    const r = run(`${head}    r = if close > 105
        flag
    r
${tail}`);
    expect(r.errors).toEqual([]);
    expect(r.plots[0]).toEqual(candles.map(c => (c.close > 105 ? 1.5 : null)));
  });
  it("a bool if-block with else na still raises CE10235", () => {
    const r = run(`//@version=6
indicator("t")
bool flag = close > open
f(float x) =>
    r = if close > 0
        flag
    else
        na
    r
plot(f(1.5))
`);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toContain('Return type of one of the "if" or "switch" blocks is not compatible');
  });
});

describe("a name derived from strategy.account_currency is derived only in its own scope (v5, editor rules)", () => {
  const msg = "'strategy.account_currency' cannot be used with any parameter of the `request.*()` functions.";
  it("a function-local derived name does not make a global of the same name derived", () => {
    const r = run(`//@version=5
strategy("t")
f() =>
    sym = strategy.account_currency
    sym
sym = syminfo.tickerid
x = request.security(sym, "D", close)
plot(x)
plot(f() == "USD" ? 1 : 0)
`);
    expect(r.errors).toEqual([]);
  });
  it("a global derived name is still refused", () => {
    const r = run(`//@version=5
strategy("t")
sym = strategy.account_currency
x = request.security(sym, "D", close)
plot(x)
`);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toContain(msg);
  });
  it("a function-local derived name used in a request in the same function is still refused", () => {
    const r = run(`//@version=5
strategy("t")
f() =>
    sym = strategy.account_currency
    request.security(sym, "D", close)
plot(f())
`);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toContain(msg);
  });
  it("a name derived through another derived name is still refused", () => {
    const r = run(`//@version=5
strategy("t")
a = strategy.account_currency
b = a + "x"
x = request.security(b, "D", close)
plot(x)
`);
    expect(r.errors.length).toBe(1);
    expect(r.errors[0]).toContain(msg);
  });
});
