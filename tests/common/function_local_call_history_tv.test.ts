/**
 * A function's own local keeps history per CALL: in a function called only now and then, `x[1]` is the value
 * from the previous call, not from the previous bar. A `switch` branch's local is per run of the branch, like
 * an `if` branch's. A `for`/`while` body's local is not: `z[1]` is the previous bar's last iteration.
 *
 * TradingView probe _probes/r3h-2026-12/b4 (BINANCE:BTCUSDT 1h, blk_v1..v6), rows from bar_index 16019:
 *  - `f() => x = bar_index * 2 / nz(x[1], -1)` called in `if bar_index % 3 == 0`: 32034 at bar 16020 (2 x 16017),
 *    32040 at 16023 ... (v3, v4, v5, v6); called in `bar_index % 6 == 0 ? f() : -2`: 32028 at 16020 (2 x 16014,
 *    v5, v6). v1/v2 evaluate a call inside `?:` on every bar: 32038 at 16020 (2 x 16019), unchanged here.
 *  - `switch bar_index % 5` / `0 => u = bar_index / nz(u[1], -1)`: 16015 at 16020 (v5, v6).
 *  - `for i = 0 to 1` / `z = bar_index * 10 + i` / `nz(z[1], -1)`: 160191 at 16020 (the previous bar's i = 1),
 *    and the same for a `while` loop (v3 to v6).
 * The values depend on bar_index only, so the bars here are synthetic and the expected values are those rules
 * at this chart's bar indices (the first call has no previous one: -1).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 1);
const candles: Candle[] = Array.from({ length: 40 }, (_, i) => ({
  time: T0 + i * 3600000, open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i, volume: 1,
}));

function cols(src: string) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors ?? []).toEqual([]);
  return (t: string) => r.series.find((x: any) => x.title === t).data.map((d: any) => d?.value);
}
/** Every k-th bar: the previous call's bar index times `mul` (-1 on the first), else -2. */
const perCall = (k: number, mul: number) => candles.map((_, b) => b % k !== 0 ? -2 : b === 0 ? -1 : (b - k) * mul);
/** A loop body's z = b * 10 + i, z[1]: the previous bar's last iteration. */
const loop = candles.map((_, b) => b === 0 ? -1 : (b - 1) * 10 + 1);

const body = (v: number) => {
  const bi = v === 3 ? "n" : "bar_index";
  const decl = v <= 4 ? "" : "float ";
  return `f() =>
    x = ${bi} * 2
    nz(x[1], -1)
${decl}p = -2${v <= 4 ? ".0" : ""}
if ${bi} % 3 == 0
    p := f()
${decl}q = -2${v <= 4 ? ".0" : ""}
for i = 0 to 1
    z = ${bi} * 10 + i
    q := nz(z[1], -1)
plot(p, title="p")
plot(q, title="q")
`;
};

describe.each([3, 4, 5, 6])("v%i function local history", (v) => {
  it("is per call; a for body's is per bar", () => {
    const col = cols(`//@version=${v}\n${v <= 4 ? "study" : "indicator"}("blk_v${v}")\n${body(v)}`);
    expect(col("p")).toEqual(perCall(3, 2));
    expect(col("q")).toEqual(loop);
  });
});

describe.each([5, 6])("v%i switch branch, while body, call in ?:", (v) => {
  it("switch per run, while per bar, ?: per call", () => {
    const col = cols(`//@version=${v}
indicator("blk_v${v}")
f() =>
    x = bar_index * 2
    nz(x[1], -1)
float sw = -2
switch bar_index % 5
    0 =>
        u = bar_index
        sw := nz(u[1], -1)
    => sw := -2
float wh = -2
int k = 0
while k < 2
    m = bar_index * 10 + k
    wh := nz(m[1], -1)
    k += 1
float tern = bar_index % 6 == 0 ? f() : -2
plot(sw, title="sw")
plot(wh, title="wh")
plot(tern, title="tern")
`);
    expect(col("sw")).toEqual(perCall(5, 1));
    expect(col("wh")).toEqual(loop);
    expect(col("tern")).toEqual(perCall(6, 2));
  });
});

describe.each([1, 2])("v%i a call inside ?: runs on every bar", (v) => {
  it("x[1] is the previous bar's", () => {
    const col = cols(`//@version=${v}
study("blk_v${v}")
f() =>
    x = n * 2
    nz(x[1], -1)
p = n % 3 == 0 ? f() : -2
plot(p, title="p")
`);
    expect(col("p")).toEqual(candles.map((_, b) => b % 3 !== 0 ? -2 : b === 0 ? -1 : (b - 1) * 2));
  });
});
