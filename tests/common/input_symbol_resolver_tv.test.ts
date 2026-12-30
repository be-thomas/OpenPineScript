/**
 * input.symbol / `input(type = symbol)` with a bare default. TradingView replaces it, when the script is
 * added, with the full ticker of its own symbol search's top hit, whatever the chart's exchange
 * (vprobe-open-2026-12 c8_sym_v1..v6 on BINANCE:BTCUSDT, b3-bybit-out on BYBIT:BTCUSDT):
 *   BTCUSDTPERP -> OKX:BTCUSDT.P, BTCUSDT -> BINANCE:BTCUSDT, SPX -> SP_DLY:SPX, AAPL -> BATS:AAPL.
 * Only the host can know that, so the engine takes a resolver; without one the default stays as written.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 3 }, (_, i) => ({ time: Date.UTC(2025, 0, 1) + i * 3600e3, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
const TV: Record<string, string> = { BTCUSDTPERP: "OKX:BTCUSDT.P", BTCUSDT: "BINANCE:BTCUSDT", SPX: "SP_DLY:SPX", AAPL: "BATS:AAPL" };

function run(v: number, resolver?: (bare: string) => string | undefined, symbol = "BINANCE:BTCUSDT") {
  const s = new Session();
  s.setChart({ symbol, timeframe: "60" } as any);
  if (resolver) s.setSymbolResolver(resolver);
  const src = v >= 5
    ? `//@version=${v}\nindicator("t")\na = input.symbol("BTCUSDTPERP", "a")\nb = input.symbol("BTCUSDT", "b")\nc = input.symbol("SPX", "c")\ne = input.symbol("COINBASE:BTCUSD", "e")\ng = input.symbol("", "g")\nlog.info("a={0}|b={1}|c={2}|e={3}|g={4}", a, b, c, e, g)\n`
    : `//@version=${v}\nstudy("t")\nb = input("BTCUSDT", "b", type=${v === 4 ? "input.symbol" : "symbol"})\nplot(b == "BINANCE:BTCUSDT" ? 1 : 0, "pref")\nplot(b == "BTCUSDT" ? 1 : 0, "bare")\n`;
  const c: any = s.compile(src);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return { r, c };
}
const col = (r: any, t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value);

describe.each([5, 6])("input.symbol, v%i", (v) => {
  it("a bare default goes through the resolver; a qualified or empty one is kept", () => {
    const seen: string[] = [];
    const { r, c } = run(v, (b) => { seen.push(b); return TV[b]; });
    expect(r.logs[0].message).toBe("a=OKX:BTCUSDT.P|b=BINANCE:BTCUSDT|c=SP_DLY:SPX|e=COINBASE:BTCUSD|g=");
    expect(new Set(seen)).toEqual(new Set(["BTCUSDTPERP", "BTCUSDT", "SPX"]));
    expect(c.inputs.map((i: any) => i.default)).toEqual(["OKX:BTCUSDT.P", "BINANCE:BTCUSDT", "SP_DLY:SPX", "COINBASE:BTCUSD", ""]);
  });
  it("the same on a BYBIT chart", () => {
    expect(run(v, (b) => TV[b], "BYBIT:BTCUSDT").r.logs[0].message).toBe("a=OKX:BTCUSDT.P|b=BINANCE:BTCUSDT|c=SP_DLY:SPX|e=COINBASE:BTCUSD|g=");
  });
  it("a resolver that returns undefined keeps the default", () => {
    expect(run(v, () => undefined).r.logs[0].message).toBe("a=BTCUSDTPERP|b=BTCUSDT|c=SPX|e=COINBASE:BTCUSD|g=");
  });
  it("without a resolver the default is unchanged", () => {
    expect(run(v).r.logs[0].message).toBe("a=BTCUSDTPERP|b=BTCUSDT|c=SPX|e=COINBASE:BTCUSD|g=");
  });
});

describe.each([1, 2, 3, 4])("input(type = symbol), v%i", (v) => {
  it("is qualified by the resolver (b == \"BINANCE:BTCUSDT\"), and bare without one", () => {
    const withIt = run(v, (b) => "BINANCE:" + b).r;
    expect(col(withIt, "pref")).toEqual([1, 1, 1]);
    expect(col(withIt, "bare")).toEqual([0, 0, 0]);
    const without = run(v).r;
    expect(col(without, "pref")).toEqual([0, 0, 0]);
    expect(col(without, "bare")).toEqual([1, 1, 1]);
  });
});
