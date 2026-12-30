/**
 * Dependency slicing of the script run in a requested context (Context.runInContext, transpiler/common/passes/SliceAnalysis.ts):
 * a requested-context run executes only the statements the requested expression depends on, and must give
 * exactly what the whole-script run gives.
 *
 * Each script here runs twice on the same data, with slicing on and with `setSecuritySlicing(false)` (every
 * requested-context run is the whole script, the reference), and the full output must be identical: plots, drawings,
 * logs, alerts, trades and errors. The scripts cover `var` state, loops with break/continue, functions with
 * state, arrays/maps/objects (which fall back to the whole script), nested requests, lower-timeframe and several
 * higher-timeframe requests, other symbols, strategies and the older language versions.
 */
import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Session } from "../../runtime/v1/session";
import { Context, setSecuritySlicing, setNestedSharing, setRunGroupUnion, setNestedCap } from "../../runtime/v1/context";

const H = 3600_000;
const t0 = Date.UTC(2026, 0, 5);   // a Monday, midnight UTC
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

function walk(n: number, step: number, from: number, start: number) {
  let c = start;
  return Array.from({ length: n }, (_, i) => {
    const o = c;
    c = Math.max(1, c + (rnd() - 0.5) * 4);
    return { time: from + i * step, open: o, high: Math.max(o, c) + rnd(), low: Math.min(o, c) - rnd(), close: c, volume: 10 + Math.floor(rnd() * 50) };
  });
}
const N = 170;
const chart = walk(N, H, t0, 100);
const eth = walk(N + 24, H, t0 - 24 * H, 500);
const min15 = (() => {
  // Four quarter-hour bars inside each chart hour: the hour's own range, so higher timeframes agree.
  const out: any[] = [];
  for (const b of chart) {
    const q = [b.open, b.open + (b.close - b.open) / 3, b.open + 2 * (b.close - b.open) / 3, b.close];
    for (let k = 0; k < 4; k++) {
      const o = q[k], c = k === 3 ? b.close : q[k + 1];
      out.push({ time: b.time + k * 900_000, open: o, high: Math.max(o, c) + rnd() * 0.3, low: Math.min(o, c) - rnd() * 0.3, close: c, volume: 3 });
    }
  }
  return out;
})();

interface Case {
  name: string;
  src: string;
  /** "sliced": a site is sliced; "whole": every site falls back to the whole script; "plain": no site runs the script. */
  expect: "sliced" | "whole" | "plain";
  strategy?: boolean;
  version?: number;
}

function run(src: string, slicing: boolean) {
  setSecuritySlicing(slicing);
  try {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" });
    s.provideData("BINANCE:ETHUSDT", "60", eth);
    s.provideData("BINANCE:BTCUSDT", "15", min15);
    const comp = s.compile(src);
    expect(comp.errors).toEqual([]);
    const r: any = s.runHistory(chart);
    const { meta, ...rest } = r;
    return { out: JSON.parse(JSON.stringify(rest)), js: (s as any).js as string, r };
  } finally { setSecuritySlicing(true); }
}

const CASES: Case[] = [
  {
    name: "var state, += under a condition, history of state",
    expect: "sliced",
    src: `//@version=5
indicator("c1", overlay=true)
var float firstLow = low
var int flips = 0
var float peak = 0.0
if close > close[1] and close[1] <= close[2]
    flips += 1
peak := math.max(peak, high)
junk = ta.sma(close, 7) * 2
plot(junk, "junk")
[a, b, c] = request.security(syminfo.tickerid, "240", [firstLow, flips, nz(flips[1]) + ta.sma(peak, 3)])
plot(a, "a")
plot(b, "b")
plot(c, "c")
plot(flips, "own")
label.new(bar_index, high, str.tostring(flips), color = color.red)
`,
  },
  {
    name: "loops with break and continue, a while loop, an unrelated heavy loop",
    expect: "sliced",
    src: `//@version=5
indicator("c2")
var float acc = 0.0
var int steps = 0
float other = 0.0
for i = 0 to 9
    if i == 7
        break
    if i % 2 == 0
        continue
    acc += i * 0.01
    steps += 1
k = 0
while k < 5
    k += 1
    acc += k * 0.001
for j = 0 to 49
    other += math.sin(j + close)
plot(other, "other")
v = request.security(syminfo.tickerid, "120", acc + steps)
plot(v, "v")
plot(acc, "own")
`,
  },
  {
    name: "a function with state called from the expression and elsewhere",
    expect: "sliced",
    src: `//@version=5
indicator("c3")
var int n = 0
n += 1
counter(x) =>
    var float s = 0.0
    s += x * n
    s
smooth(x) => ta.ema(x, 5) + n
unrelated = counter(close * 2)
plot(unrelated, "unrelated")
v = request.security(syminfo.tickerid, "60", counter(1) + smooth(close))
w = request.security(syminfo.tickerid, "240", counter(close))
plot(v, "v")
plot(w, "w")
`,
  },
  {
    name: "an array read in the expression: the whole script runs",
    expect: "whole",
    src: `//@version=5
indicator("c4")
var arr = array.new_float()
array.push(arr, close)
if array.size(arr) > 20
    array.shift(arr)
v = request.security(syminfo.tickerid, "240", array.size(arr) + array.avg(arr))
plot(v, "v")
plot(array.size(arr), "own")
`,
  },
  {
    name: "a request nested in the run is requested from the requested context",
    expect: "sliced",
    src: `//@version=5
indicator("c5")
w = request.security(syminfo.tickerid, "D", close)
var cnt = 0.0
cnt := w
d = request.security(syminfo.tickerid, "240", cnt)
plot(d, "d")
plot(w, "w")
plot(request.security(syminfo.tickerid, "240", close), "c240")
`,
  },
  {
    name: "lower-timeframe request reading state, with a higher one",
    expect: "sliced",
    src: `//@version=5
indicator("c6")
var int n = 0
var float hi = 0.0
n += 1
hi := math.max(hi, high)
plot(ta.rsi(close, 5), "noise")
a = request.security(syminfo.tickerid, "15", n * 1000 + hi)
b = request.security(syminfo.tickerid, "240", n + 0.5 * hi)
plot(a, "a")
plot(b, "b")
`,
  },
  {
    name: "several timeframes and symbols, different state per site, switch, tuples, if/else",
    expect: "sliced",
    src: `//@version=5
indicator("c7")
var int up = 0
var int down = 0
var float best = na
var string mood = "flat"
if close > open
    up += 1
    mood := "up"
else if close < open
    down += 1
    mood := "down"
best := na(best) ? close : math.max(best, close)
tag = switch mood
    "up" => 1
    "down" => -1
    => 0
pair() => [up - down, best]
[d, bb] = pair()
plot(d * 0 + tag, "tag")
a = request.security(syminfo.tickerid, "60", up)
b = request.security(syminfo.tickerid, "120", down + tag)
c = request.security("BINANCE:ETHUSDT", "60", up - down)
dd = request.security(syminfo.tickerid, "D", best)
[e, f] = request.security(syminfo.tickerid, "240", [up, pair()])
plot(a, "a")
plot(b, "b")
plot(c, "c")
plot(dd, "dd")
plot(e, "e")
plot(f, "f")
`,
  },
  {
    name: "a strategy: the expression does not read the broker, strategy calls are skipped",
    expect: "sliced",
    strategy: true,
    src: `//@version=5
strategy("c8", overlay=true, initial_capital=10000)
var int bars = 0
bars += 1
if bars % 10 == 0
    strategy.entry("L", strategy.long)
if bars % 10 == 5
    strategy.close("L")
v = request.security(syminfo.tickerid, "240", bars)
plot(v, "v")
`,
  },
  {
    name: "a strategy: the expression reads the position, so the whole script runs",
    expect: "whole",
    strategy: true,
    src: `//@version=5
strategy("c9", overlay=true, initial_capital=10000)
var int bars = 0
bars += 1
if bars % 10 == 0
    strategy.entry("L", strategy.long)
if bars % 10 == 5
    strategy.close("L")
v = request.security(syminfo.tickerid, "240", bars + strategy.position_size)
plot(v, "v")
`,
  },
  {
    name: "an object mutated through a field: the whole script runs",
    expect: "whole",
    src: `//@version=5
indicator("c10")
type Box
    float hi
    int n
var b = Box.new(0.0, 0)
b.hi := math.max(b.hi, high)
b.n += 1
v = request.security(syminfo.tickerid, "240", b.hi + b.n)
plot(v, "v")
`,
  },
  {
    name: "a map and a drawing handle: the whole script runs",
    expect: "whole",
    src: `//@version=5
indicator("c11", overlay=true)
var m = map.new<string, float>()
map.put(m, "c", close)
var lb = label.new(bar_index, high, "x")
label.set_x(lb, bar_index)
v = request.security(syminfo.tickerid, "240", map.get(m, "c"))
plot(v, "v")
`,
  },
  {
    name: "inputs keep their order when the statements between them are skipped",
    expect: "sliced",
    src: `//@version=5
indicator("c12")
len = input.int(5, "len")
var float s = 0.0
s += close
skipped = ta.sma(close, len) + 1
mult = input.float(2.0, "mult")
plot(skipped, "skipped")
v = request.security(syminfo.tickerid, "240", s * mult + len)
plot(v, "v")
`,
  },
  {
    name: "a site inside a function with its own state",
    expect: "sliced",
    src: `//@version=5
indicator("c13")
f() =>
    var int c = 0
    c += 1
    request.security(syminfo.tickerid, "240", c)
var int g = 0
g += 1
plot(f(), "f")
plot(g, "g")
`,
  },
  {
    name: "two sites of one timeframe with different state share one run",
    expect: "sliced",
    src: `//@version=5
indicator("c14")
var int a = 0
var int b = 0
a += 1
if close > open
    b += 1
junk = ta.atr(7)
plot(junk, "junk")
x = request.security(syminfo.tickerid, "60", a)
y = request.security(syminfo.tickerid, "60", b)
plot(x, "x")
plot(y, "y")
`,
  },
  {
    name: "a site that first runs late",
    expect: "sliced",
    src: `//@version=5
indicator("c15")
var int a = 0
var int b = 0
a += 1
b += 2
x = request.security(syminfo.tickerid, "60", a)
y = bar_index > 40 ? request.security(syminfo.tickerid, "60", b) : na
plot(x, "x")
plot(y, "y")
`,
  },
  {
    name: "v6: once, a while loop, enum-free string state, history of a state variable",
    expect: "sliced",
    src: `//@version=6
indicator("c16")
var int stage = 0
var float level = na
once close > open
    level := close
stage += 1
n = 0
while n < 3
    n += 1
    stage += n
[s, l, h1, hh] = request.security(syminfo.tickerid, "120", [stage, level, stage[1], ta.highest(stage, 4)])
plot(s, "s")
plot(l, "l")
plot(h1, "h1")
plot(hh, "hh")
`,
  },
  {
    name: "v4: a var that is never reassigned reads the series, security",
    expect: "sliced",
    version: 4,
    src: `//@version=4
study("c17")
var firstLow = low
var firstClose = close
junk = sma(close, 5)
plot(junk, "junk")
v = security(syminfo.tickerid, "240", firstLow + firstClose)
w = security(syminfo.tickerid, "120", firstLow)
plot(v, "v")
plot(w, "w")
`,
  },
  {
    name: "v3: no script state: the expression is evaluated in place",
    expect: "plain",
    version: 3,
    src: `//@version=3
study("c18")
junk = sma(close, 5)
plot(junk, "junk")
v = security(tickerid, "240", sma(close, 3))
plot(v, "v")
`,
  },
  {
    name: "v2: no script state: the expression is evaluated in place",
    expect: "plain",
    version: 2,
    src: `//@version=2
study("c19")
plot(sma(close, 5), "junk")
v = security(tickerid, "240", rsi(close, 3))
plot(v, "v")
`,
  },
  {
    name: "a request whose symbol differs by context is kept and still requested",
    expect: "sliced",
    src: `//@version=5
indicator("c20")
var int n = 0
n += 1
nested = request.security(syminfo.tickerid, "240", close)
plot(nested, "nested")
v = request.security("BINANCE:ETHUSDT", "60", n + nested)
plot(v, "v")
`,
  },
  {
    name: "drawings, tables and logs in the script around a sliced request",
    expect: "sliced",
    src: `//@version=5
indicator("c21", overlay=true)
var int n = 0
n += 1
var tbl = table.new(position.top_right, 2, 2)
if barstate.islast
    table.cell(tbl, 0, 0, str.tostring(n))
if n % 25 == 0
    line.new(bar_index, low, bar_index + 1, high)
    log.info("n={0}", n)
    alert("n")
v = request.security(syminfo.tickerid, "240", n)
plot(v, "v")
`,
  },
  // A lower-timeframe request runs its expression once per intrabar; it is sliced as request.security is (PR #45 review).
  {
    name: "a lower-timeframe request of another request's value, beside an unrelated heavy loop",
    expect: "sliced",
    src: `//@version=5
indicator("ltf1")
float other = 0.0
for j = 0 to 49
    other += math.sin(j * close)
b = request.security(syminfo.tickerid, "D", ta.rsi(close, 14))
m = request.security_lower_tf(syminfo.tickerid, "15", b)
plot(array.size(m) > 0 ? array.get(m, array.size(m) - 1) : na, "last")
plot(array.size(m), "n")
plot(other, "other")
`,
  },
  {
    name: "a lower-timeframe request of var state through a function, under a condition",
    expect: "sliced",
    src: `//@version=5
indicator("ltf2", dynamic_requests = true)
var float acc = 0.0
var int ups = 0
if close > open
    ups += 1
acc += close - open
junk = ta.wma(close, 9)
getIt() => acc * 10 + ups
plot(junk, "junk")
float s0 = na
if bar_index % 3 != 1
    a = request.security_lower_tf(syminfo.tickerid, "15", getIt())
    s0 := array.size(a) > 0 ? array.sum(a) : na
plot(s0, "s0")
`,
  },
  {
    name: "a lower-timeframe request of var state, v6",
    expect: "sliced",
    version: 6,
    src: `//@version=6
indicator("ltf3")
var float acc = 0.0
acc += high - low
float other = 0.0
for j = 0 to 29
    other += math.cos(j + close)
f() => acc + ta.sma(close, 3)
a = request.security_lower_tf(syminfo.tickerid, "15", f())
plot(a.size() > 0 ? a.first() : na, "first")
plot(a.size() > 0 ? a.last() : na, "last")
plot(other, "other")
`,
  },
];

describe("a requested-context run that executes only the slice of the script its expression depends on", () => {
  for (const c of CASES) {
    it(c.name, () => {
      const inSlice = vi.spyOn(Context.prototype, "inSlice");
      // A group's run executes the body with its guards decided (`__mainFor`), so the statements it leaves out are
      // counted from the masks it was given as well as from the guards evaluated.
      const masks = vi.spyOn(Context.prototype as any, "groupMask");
      try {
        const sliced = run(c.src, true);
        const skipped = inSlice.mock.results.filter((x) => x.value === false).length
          + masks.mock.results.reduce((n, x) => n + (x.value ? (x.value as Uint8Array).filter((b) => b === 0).length : 0), 0);
        const whole = run(c.src, false);
        expect(sliced.out).toEqual(whole.out);
        expect(sliced.out.errors).toEqual([]);
        // The run is not an empty one: something was plotted and a requested value is not all na.
        const plotted = sliced.out.series.filter((s: any) => s.data.some((p: any) => p && typeof p.value === "number" && !Number.isNaN(p.value)));
        expect(plotted.length).toBeGreaterThan(0);
        if (c.expect === "sliced") {
          expect(sliced.js).toMatch(/ctx\.inContext\(\(\) => [\s\S]*?, \d+\)/);
          expect(skipped).toBeGreaterThan(0);
        } else if (c.expect === "plain") {
          expect(sliced.js).not.toContain("ctx.inContext(");
          expect(skipped).toBe(0);
        } else {
          // The site has no slice: its list only marks the statements its expression can depend on (`markOnly`).
          expect(sliced.js).toMatch(/"markOnly":\[\d/);
          expect(skipped).toBe(0);
        }
      } finally { inSlice.mockRestore(); masks.mockRestore(); }
    });
  }
});

// A request made inside a requested context and asked the same way from several of them (nested sharing), and sites that
// share one run (run-group union): each shortcut has its own switch, and every combination gives the output of none.
const NESTED: Array<{ name: string; src: string; version?: number }> = [
  {
    name: "a nested request in a function the script calls, read by two higher-timeframe requests that run the script",
    src: `//@version=5
indicator("n1")
var int g = 0
g += 1
inner() =>
    var int k = 0
    k += 1
    ta.ema(close, 3) + k + g
fetch() => request.security(syminfo.tickerid, "15", inner())
m = fetch()
a = request.security(syminfo.tickerid, "120", g * 2)
b = request.security(syminfo.tickerid, "240", g + ta.sma(close, 2))
plot(m, "m"), plot(a, "a"), plot(b, "b")
`,
  },
  {
    name: "a nested lower-timeframe and a nested higher-timeframe request, stateful, in functions the script calls",
    src: `//@version=5
indicator("n2")
var int g = 0
g += 1
lowv() =>
    var float acc = 0.0
    acc += volume
    acc + g
hi() =>
    var int bars = 0
    bars += 1
    ta.rsi(close, 3) + bars + g
look() => request.security(syminfo.tickerid, "15", lowv())
look2() => request.security(syminfo.tickerid, "240", hi())
l = look()
h = look2()
a = request.security(syminfo.tickerid, "60", g)
b = request.security(syminfo.tickerid, "120", g * 2)
c = request.security(syminfo.tickerid, "240", g + 1)
plot(a, "a"), plot(b, "b"), plot(c, "c"), plot(l, "l"), plot(h, "h")
`,
  },
  {
    name: "a nested request first reached late by one of two readers",
    src: `//@version=5
indicator("n5")
var int g = input.int(1) * 2
tfv = close > 0 ? "15" : "5"
inner() =>
    var int k = 0
    k += 1
    ta.ema(close, 3) + k + g
fetch() => request.security(syminfo.tickerid, tfv, inner())
m = bar_index >= 40 ? fetch() : na
a = request.security(syminfo.tickerid, "60", g)
b = request.security(syminfo.tickerid, "240", g)
plot(a, "a"), plot(b, "b"), plot(m, "m")
`,
  },
  {
    name: "a nested request whose expression reads a parameter of its function is not shared",
    src: `//@version=5
indicator("n3")
f(len) =>
    request.security(syminfo.tickerid, "15", ta.ema(close, len))
x = request.security(syminfo.tickerid, "120", f(2))
y = request.security(syminfo.tickerid, "240", f(5))
plot(x, "x"), plot(y, "y")
`,
  },
  {
    name: "v4 nested request in a function the script calls",
    version: 4,
    src: `//@version=4
study("n4")
var cnt = low
inner() => sma(close, 2) + cnt
fetch() => security(syminfo.tickerid, "15", inner())
m = fetch()
x = security(syminfo.tickerid, "120", cnt)
y = security(syminfo.tickerid, "240", cnt + 1)
plot(m, "m"), plot(x, "x"), plot(y, "y")
`,
  },
];

describe("nested request sharing and shared run groups give the output of the whole-script, unshared run", () => {
  for (const c of NESTED) {
    it(c.name, () => {
      const go = (slicing: boolean, nested: boolean, union: boolean) => {
        setNestedSharing(nested); setRunGroupUnion(union);
        try { return run(c.src, slicing).out; } finally { setNestedSharing(true); setRunGroupUnion(true); }
      };
      const none = go(false, false, false);
      expect(none.errors).toEqual([]);
      expect(go(true, true, true)).toEqual(none);
      expect(go(true, false, true)).toEqual(none);
      expect(go(true, true, false)).toEqual(none);
      expect(go(true, false, false)).toEqual(none);
      // Shared, a request asked the same way from several requested contexts is never evaluated more times.
      if (c.name.startsWith("a nested") && !c.name.includes("parameter")) {
        const evals = vi.spyOn(Context.prototype, "evalSecurityBar");
        try {
          go(true, true, true); const shared = evals.mock.calls.length;
          evals.mockClear();
          go(true, false, true); const apart = evals.mock.calls.length;
          expect(shared).toBeLessThanOrEqual(apart);
        } finally { evals.mockRestore(); }
      }
    });
  }
});

describe("the shared record of a nested request is bounded", () => {
  it("with a tiny cap, a reader that needs a trimmed bar leaves the shared context and the output is unchanged", () => {
    const c = NESTED.find((x) => x.name.includes("late"))!;
    const unshared = (() => { setNestedSharing(false); try { return run(c.src, true).out; } finally { setNestedSharing(true); } })();
    const subs = vi.spyOn(Context.prototype, "securitySubContext");
    try {
      run(c.src, true); const normal = subs.mock.calls.length; subs.mockClear();
      for (const [cap, keep] of [[4, 2], [8, 3], [3, 1]]) {
        setNestedCap(cap, keep);
        try { expect(run(c.src, true).out).toEqual(unshared); } finally { setNestedCap(20002, 10001); }
      }
      // Readers that fell back made contexts of their own.
      expect(subs.mock.calls.length).toBeGreaterThan(3 * normal);
    } finally { subs.mockRestore(); }
  });
});

// Scripts with many statements the requested expressions do not depend on: the slice stays under 60 per cent of the
// script, so a group's run executes the body specialized to it (`__mainFor`) rather than the guarded one.
const SPECIALIZED: Array<{ name: string; src: string }> = [
  { name: "one request, unrelated if/for/var/function statements outside the slice", src: `//@version=5
indicator("sp1")
var int n = 0
n += 1
var int cnt = 0
var float acc = 0.0
cnt += 1
acc += close
g(x) => x * 2 + 1
plot(g(acc), "g")
if close > open
    acc := acc + 1
    plot(acc, "acc-up")
tot = 0.0
for i = 0 to 4
    tot += close[i] * i
plot(tot, "tot")
u1 = close * 1 + open
plot(u1, "u1")
u2 = close * 2 + open
plot(u2, "u2")
u3 = close * 3 + open
plot(u3, "u3")
u4 = close * 4 + open
plot(u4, "u4")
u5 = close * 5 + open
plot(u5, "u5")
u6 = close * 6 + open
plot(u6, "u6")
u7 = close * 7 + open
plot(u7, "u7")
u8 = close * 8 + open
plot(u8, "u8")
u9 = close * 9 + open
plot(u9, "u9")
u10 = close * 10 + open
plot(u10, "u10")
u11 = close * 11 + open
plot(u11, "u11")
u12 = close * 12 + open
plot(u12, "u12")
v = request.security(syminfo.tickerid, "240", n)
plot(v, "v")
` },
  { name: "two request groups with different masks (own state, another symbol)", src: `//@version=5
indicator("sp2")
var int n = 0
var int m = 0
n += 1
if n % 3 == 0
    m += 2
var int cnt = 0
var float acc = 0.0
cnt += 1
acc += close
g(x) => x * 2 + 1
plot(g(acc), "g")
if close > open
    acc := acc + 1
    plot(acc, "acc-up")
tot = 0.0
for i = 0 to 4
    tot += close[i] * i
plot(tot, "tot")
u1 = close * 1 + open
plot(u1, "u1")
u2 = close * 2 + open
plot(u2, "u2")
u3 = close * 3 + open
plot(u3, "u3")
u4 = close * 4 + open
plot(u4, "u4")
u5 = close * 5 + open
plot(u5, "u5")
u6 = close * 6 + open
plot(u6, "u6")
u7 = close * 7 + open
plot(u7, "u7")
u8 = close * 8 + open
plot(u8, "u8")
u9 = close * 9 + open
plot(u9, "u9")
u10 = close * 10 + open
plot(u10, "u10")
u11 = close * 11 + open
plot(u11, "u11")
u12 = close * 12 + open
plot(u12, "u12")
v = request.security(syminfo.tickerid, "240", n)
w = request.security("BINANCE:ETHUSDT", "60", m + close)
plot(v, "v")
plot(w, "w")
` },
  { name: "v6 `once` and a loop-nested if outside the slice", src: `//@version=6
indicator("sp3")
var int n = 0
var int m = 0
n += 1
if n % 3 == 0
    m += 2
var int cnt = 0
var float seen = 0.0
once
    seen := close
var float acc = 0.0
cnt += 1
acc += close
g(x) => x * 2 + 1
plot(g(acc), "g")
if close > open
    acc := acc + 1
    plot(acc, "acc-up")
tot = 0.0
for i = 0 to 4
    tot += close[i] * i
    if i == 2
        tot += 1
plot(tot, "tot")
u1 = close * 1 + open
plot(u1, "u1")
u2 = close * 2 + open
plot(u2, "u2")
u3 = close * 3 + open
plot(u3, "u3")
u4 = close * 4 + open
plot(u4, "u4")
u5 = close * 5 + open
plot(u5, "u5")
u6 = close * 6 + open
plot(u6, "u6")
u7 = close * 7 + open
plot(u7, "u7")
u8 = close * 8 + open
plot(u8, "u8")
u9 = close * 9 + open
plot(u9, "u9")
u10 = close * 10 + open
plot(u10, "u10")
u11 = close * 11 + open
plot(u11, "u11")
u12 = close * 12 + open
plot(u12, "u12")
v = request.security(syminfo.tickerid, "240", n)
w = request.security("BINANCE:ETHUSDT", "60", m + close)
plot(v, "v")
plot(w, "w")
` },
];

describe("a group's run over a slice under 60 per cent of the script executes the specialized body", () => {
  for (const c of SPECIALIZED) {
    it(c.name, () => {
      const inSlice = vi.spyOn(Context.prototype, "inSlice");
      const masks = vi.spyOn(Context.prototype as any, "groupMask");
      try {
        const sliced = run(c.src, true);
        // The specialized body decides every guard itself: none is evaluated in a run (the chart's run short-circuits).
        expect(inSlice.mock.calls.length).toBe(0);
        const found = masks.mock.results.filter((x) => x.value).map((x) => x.value as Uint8Array);
        expect(found.length).toBeGreaterThan(0);
        for (const m of found) expect(m.filter((b) => b === 0).length).toBeGreaterThan(m.length * 0.4);
        const whole = run(c.src, false);
        expect(sliced.out.errors).toEqual([]);
        expect(sliced.out).toEqual(whole.out);
      } finally { inSlice.mockRestore(); masks.mockRestore(); }
    });
  }
});

// A mutation made through a function's parameter reaches the argument at every call site: the slice must keep the
// statement that makes it, whatever the argument is (a chart.point, an object, an array), also through another call.
const MUTATED: Array<{ name: string; src: string }> = [
  { name: "a chart.point written through a parameter", src: `//@version=6
indicator("cp")
var p = chart.point.from_index(0, 0.0)
setp(chart.point q) =>
    q.price := close
    0
dummy = setp(p)
v = request.security(syminfo.tickerid, "240", p.price)
plot(v)
` },
  { name: "a chart.point written through a parameter of a function called by another", src: `//@version=6
indicator("cp2")
var p = chart.point.from_index(0, 0.0)
setp(chart.point q) =>
    q.price := close
    0
wrap(chart.point r) =>
    setp(r)
dummy = wrap(p)
v = request.security(syminfo.tickerid, "240", p.price)
plot(v)
` },
  { name: "an object field written through a parameter", src: `//@version=6
indicator("udt")
type Box
    float v
var b = Box.new(0.0)
setb(Box q) =>
    q.v := close
    0
dummy = setb(b)
v = request.security(syminfo.tickerid, "240", b.v)
plot(v)
` },
  { name: "an array pushed through a parameter", src: `//@version=6
indicator("arr")
var a = array.new_float()
pushit(array<float> arr) =>
    array.push(arr, close)
    0
dummy = pushit(a)
v = request.security(syminfo.tickerid, "240", array.size(a) + array.last(a))
plot(v)
` },
];

describe("a mutation through a function's parameter is kept in the slice", () => {
  for (const c of MUTATED) {
    it(c.name, () => {
      const sliced = run(c.src, true);
      const whole = run(c.src, false);
      expect(sliced.out.errors).toEqual([]);
      expect(sliced.out).toEqual(whole.out);
      const v = sliced.out.series[0].data.filter((p: any) => p && typeof p.value === "number" && !Number.isNaN(p.value) && p.value !== 0);
      expect(v.length).toBeGreaterThan(0);
    });
  }
});

describe("a closed nested request is shared only when it reads nothing that differs between enclosing contexts", () => {
  const varGlobal = `//@version=6
indicator("nested")
var float s = 0.0
s += close
f() => request.security("BINANCE:BTCUSDT", "240", s)
float r = 0.0
for i = 0 to 1
    sym = i == 0 ? "BINANCE:ETHUSDT" : "BINANCE:BTCUSDT"
    tf = i == 0 ? "60" : "15"
    r += request.security(sym, tf, f())
plot(r)
`;
  const viaInput = `//@version=6
indicator("nested-in")
len = input.int(3)
var int base = len * 2
f() => request.security("BINANCE:BTCUSDT", "240", base)
float r = 0.0
for i = 0 to 1
    sym = i == 0 ? "BINANCE:ETHUSDT" : "BINANCE:BTCUSDT"
    tf = i == 0 ? "60" : "15"
    r += request.security(sym, tf, f())
plot(r)
`;
  const viaCalled = `//@version=6
indicator("nested-fn")
var float s = 0.0
s += close
g() => s * 2
f() => request.security("BINANCE:BTCUSDT", "240", g())
float r = 0.0
for i = 0 to 1
    sym = i == 0 ? "BINANCE:ETHUSDT" : "BINANCE:BTCUSDT"
    tf = i == 0 ? "60" : "15"
    r += request.security(sym, tf, f())
plot(r)
`;
  const go = (src: string, slicing: boolean, nested: boolean) => {
    setNestedSharing(nested);
    try { return run(src, slicing).out; } finally { setNestedSharing(true); }
  };
  const evalCount = (src: string, nested: boolean) => {
    const evals = vi.spyOn(Context.prototype, "evalSecurityBar");
    try { go(src, true, nested); return evals.mock.calls.length; } finally { evals.mockRestore(); }
  };
  for (const [name, src] of [["a script variable", varGlobal], ["a script variable read by a function the expression calls", viaCalled], ["an input", viaInput]] as const) {
    it(`reading ${name}: the output is that of the unshared run`, () => {
      const none = go(src, false, false);
      expect(none.errors).toEqual([]);
      expect(go(src, true, true)).toEqual(none);
      expect(go(src, true, false)).toEqual(none);
    });
  }
  it("reading an input still shares", () => {
    expect(evalCount(viaInput, true)).toBeLessThan(evalCount(viaInput, false));
  });
  it("reading a var variable does not share", () => {
    expect(evalCount(varGlobal, true)).toBe(evalCount(varGlobal, false));
  });
});

/** The whole output of one script on the chart's data, sliced and not: the two must be identical. */
function same(src: string) {
  const sliced = run(src, true).out, whole = run(src, false).out;
  expect(sliced).toEqual(whole);
  return whole;
}
const numbers = (out: any, k = 0): number[] => out.series[k].data.map((p: any) => p?.value).filter((v: any) => typeof v === "number" && !Number.isNaN(v));

describe("what a statement reads beyond its own text is in the slice", () => {
  it("a function parameter's default", () => {
    const out = same(`//@version=5
indicator("dflt")
LEN = 4
f(n = LEN) =>
    ta.sma(close, n)
var float acc = 0.0
acc += nz(f())
plot(request.security(syminfo.tickerid, "240", acc), "v")
`);
    expect(out.errors).toEqual([]);
    expect(numbers(out).length).toBeGreaterThan(0);
  });

  it("a user type's field default, read through a constructor in a function", () => {
    const out = same(`//@version=5
indicator("udt-default")
K = 3.0
type T
    float x = K
g() =>
    t = T.new()
    t.x
var float acc = 0.0
acc += close
plot(request.security(syminfo.tickerid, "240", acc + g()), "v")
`);
    expect(out.errors).toEqual([]);
    expect(numbers(out).length).toBeGreaterThan(0);
  });

  it("the array ta.pivot_point_levels returns is changed by calls", () => {
    const out = same(`//@version=5
indicator("pivots")
var a = ta.pivot_point_levels("Traditional", ta.change(time("D")) != 0)
if bar_index % 3 == 0
    array.set(a, 0, close)
plot(request.security(syminfo.tickerid, "240", array.get(a, 0)), "v")
`);
    expect(out.errors).toEqual([]);
    expect(numbers(out).length).toBeGreaterThan(0);
  });

  it("a chart.point written through a method", () => {
    const out = same(`//@version=5
indicator("cp-method")
method bump(chart.point p) =>
    p.price := p.price + close
    0
var p = chart.point.from_index(0, 0.0)
x = p.bump()
plot(request.security(syminfo.tickerid, "240", p.price), "v")
`);
    expect(out.errors).toEqual([]);
    expect(numbers(out).length).toBeGreaterThan(0);
  });
});

// TradingView compiles a requested expression's dependencies on their own (probes
// dev-docs/tv-parity/_probes/vprobe-slice-err-2026-12/out, BTCUSDT 1h): a statement outside them neither raises in the
// requested context nor draws from its seeded stream. Running the whole script (slicing off) does both, so here the two
// modes differ, and the sliced run is the one that matches.
describe("a statement outside the slice does not run in the requested context", () => {
  const unrelated: Array<[string, number, string]> = [
    ["an array method, v6", 6, `a = array.new_float(3, 0)
bad = timeframe.period == "240" ? a.get(9) : 0.0`],
    ["an array method, v5", 5, `a = array.new_float(3, 0)
bad = timeframe.period == "240" ? a.get(9) : 0.0`],
    ["an array function inside a user function", 6, `f() =>
    b = array.new_float(1, 0)
    array.get(b, 3)
bad = timeframe.period == "240" ? f() : 0.0`],
    ["a ta length", 6, `bad = ta.sma(close, timeframe.period == "240" ? -1 : 2)`],
    ["a length handed to a function", 6, `f(n) => ta.ema(close, n)
bad = f(timeframe.period == "240" ? -1 : 2)`],
  ];
  const script = (version: number, body: string, expression: string) => `//@version=${version}
indicator("raises")
var c = 0
${body}
c += 1
plot(request.security(syminfo.tickerid, "240", ${expression}), "v")
`;
  for (const [name, version, body] of unrelated) {
    // Probes 01_se_v6_unrel and 03_se_v5_unrel: TradingView plots `c` with no error.
    it(`raises nothing when the request does not depend on it: ${name}`, () => {
      const sliced = run(script(version, body, "c"), true).out;
      expect(sliced.errors).toEqual([]);
      const plain = run(script(version, "", "c"), false).out;
      expect(numbers(sliced)).toEqual(numbers(plain));
      expect(numbers(sliced).length).toBeGreaterThan(0);
      expect(numbers(sliced).at(-1)).toBeGreaterThan(numbers(sliced)[0]);
    });
    // Probes 02_se_v6_dep and 04_se_v5_dep: TradingView raises in `#security.expr`.
    it(`raises when the request depends on it: ${name}`, () => {
      expect(same(script(version, body, "c + bad")).errors.length).toBe(1);
    });
  }

  // Probes 07_sr_v6_with and 08_sr_v6_without: the same requested values on every historical bar.
  it("an unrelated draw with the same seed leaves the requested values unchanged", () => {
    const script = (unrelatedDraw: string) => `//@version=6
indicator("seeded")
${unrelatedDraw}
var float acc = 0.0
acc += math.random(0, 10, 42)
plot(request.security(syminfo.tickerid, "240", acc), "v")
`;
    const withDraw = run(script("r1 = math.random(0, 10, 42)"), true).out;
    const without = run(script(""), true).out;
    expect(withDraw.errors).toEqual([]);
    expect(numbers(withDraw)).toEqual(numbers(without));
    expect(numbers(without)).toEqual(numbers(run(script(""), false).out));
    expect(numbers(without).length).toBeGreaterThan(0);
  });

  // Both modes stop with the same error on the same bar. What `a` shows on that bar is not compared: with slicing off,
  // `a`'s whole-script run also meets `b`'s request (a statement `a` does not depend on) and stops before `a` is
  // plotted; the sliced run does not (TradingView, probes above).
  for (const [name, expression] of [["a ta length", "n + ta.sma(close, n > 5 ? -1 : 1)"], ["an array index", "n + array.get(arr, n > 5 ? 9 : 0)"]]) {
    it(`a failing request raises the same error in both modes: ${name}`, () => {
      const src = `//@version=5
indicator("partial")
var int n = 0
n += 1
a = request.security(syminfo.tickerid, "240", n)
plot(a, "a")
var arr = array.new_float(3, 0)
b = request.security(syminfo.ticker, "240", ${expression})
plot(b, "b")
`;
      const sliced = run(src, true).out, whole = run(src, false).out;
      expect(sliced.errors.length).toBe(1);
      expect(sliced.errors).toEqual(whole.errors);
    });
  }
});

describe("what is learned or cached is kept per script", () => {
  const script = (k: number) => `//@version=5
indicator("shape")
var int n = 0
n += ${k}
plot(request.security(syminfo.tickerid, "240", n), "v")
`;
  const session = (src: string) => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" });
    s.provideData("BINANCE:BTCUSDT", "15", min15);
    s.compile(src);
    s.runHistory(chart);
    return s as any;
  };

  it("two scripts of one shape learn their call sites apart", () => {
    const a = session(script(1)), b = session(script(2));
    expect(a.ctx.learnedSites).not.toBe(b.ctx.learnedSites);
    expect(session(script(1)).ctx.learnedSites).toBe(a.ctx.learnedSites);
    same(script(2));
  });

  it("a specialized body in use outlives bodies used once", () => {
    const ctx = session(script(1)).ctx;
    const mask = (k: number) => Uint8Array.from({ length: 6 }, (_, i) => (k >> i) & 1);
    const first = ctx.__mainFor(mask(0));
    for (let k = 1; k < 16; k++) ctx.__mainFor(mask(k));
    expect(ctx.__mainFor(mask(0))).toBe(first);
    ctx.__mainFor(mask(16));
    expect(ctx.__mainFor(mask(0))).toBe(first);
  });

  it("a nested request asked with another lookahead is not the same shared request", () => {
    const src = `//@version=6
indicator("nested-lookahead")
len = input.int(3)
var int base = len * 2
f() => request.security("BINANCE:BTCUSDT", "15", base + close, lookahead = timeframe.period == "120" ? barmerge.lookahead_on : barmerge.lookahead_off)
m = f()
a = request.security(syminfo.tickerid, "120", base + m)
b = request.security(syminfo.tickerid, "240", base + m)
plot(m), plot(a), plot(b)
`;
    const unshared = (() => { setNestedSharing(false); try { return run(src, false).out; } finally { setNestedSharing(true); } })();
    const sliced = run(src, true);
    expect(sliced.out.errors).toEqual([]);
    expect(sliced.out).toEqual(unshared);
    const s = session(src);
    const modes = [...s.ctx.sharedNested.keys()].map((k: string) => k.split("|").find((x) => x === "on" || x === "off"));
    expect(new Set(modes)).toEqual(new Set(["on", "off"]));
  });
});

// Zeal Terminal and the docs site's Web Worker load the built bundle where there is no `process`.
describe("the built bundle", () => {
  const bundle = resolve(__dirname, "../../dist/index.mjs");
  it.skipIf(!existsSync(bundle))("loads, compiles and runs without `process`", () => {
    const script = `
      const out = process.stdout;
      delete globalThis.process;
      const { Session } = await import(${JSON.stringify(pathToFileURL(bundle).href)});
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" });
      s.compile('//@version=5\\nindicator("x")\\nplot(close * 2)\\n');
      const r = s.runHistory([{ time: 0, open: 1, high: 2, low: 1, close: 2, volume: 1 }]);
      out.write(JSON.stringify([typeof process, r.errors, r.series[0].data[0].value]));
    `;
    const printed = execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
    expect(JSON.parse(printed)).toEqual(["undefined", [], 4]);
  });
});

describe("a nested request that reads script variables constant within a context shares by their values", () => {
  const head = `//@version=6
indicator("nested-ctx")
`;
  const tail = `float r = 0.0
for i = 0 to 1
    sym = i == 0 ? "BINANCE:ETHUSDT" : "BINANCE:BTCUSDT"
    tf = i == 0 ? "60" : "15"
    r += request.security(sym, tf, f())
plot(r)
`;
  const viaPeriod = `${head}per = timeframe.period
g() => per == "60" ? close * 2 : close * 3
f() => request.security("BINANCE:BTCUSDT", "240", g())
${tail}`;
  const viaThreshold = `${head}big = timeframe.in_seconds() > 100
g() => big ? close * 2 : close * 3
f() => request.security("BINANCE:BTCUSDT", "240", g())
${tail}`;
  const viaVar = `${head}var float s = 0.0
s += close
var int tfs = timeframe.in_seconds()
g() => s + tfs
f() => request.security("BINANCE:BTCUSDT", "240", g())
${tail}`;
  const viaChange = `${head}ch = timeframe.change("240")
g() => ch ? close : -close
f() => request.security("BINANCE:BTCUSDT", "240", g())
${tail}`;
  const go = (src: string, slicing: boolean, nested: boolean) => {
    setNestedSharing(nested);
    try { return run(src, slicing).out; } finally { setNestedSharing(true); }
  };
  const evalCount = (src: string, nested: boolean) => {
    const evals = vi.spyOn(Context.prototype, "evalSecurityBar");
    try { go(src, true, nested); return evals.mock.calls.length; } finally { evals.mockRestore(); }
  };
  for (const [name, src] of [["timeframe.period", viaPeriod], ["a comparison of timeframe.in_seconds()", viaThreshold], ["a var variable", viaVar], ["timeframe.change", viaChange]] as const) {
    it(`reading ${name}: the output is that of the unshared run`, () => {
      const none = go(src, false, false);
      expect(none.errors).toEqual([]);
      expect(go(src, true, true)).toEqual(none);
      expect(go(src, true, false)).toEqual(none);
    });
  }
  it("a value that differs between enclosing timeframes gives each its own record", () => {
    const on = go(viaPeriod, true, true);
    const vals = new Set(on.series[0].data.map((p: any) => p?.value).filter((v: any) => typeof v === "number"));
    expect(vals.size).toBeGreaterThan(1);
    expect(evalCount(viaPeriod, true)).toBe(evalCount(viaPeriod, false));
  });
  it("a value equal across enclosing timeframes shares", () => {
    expect(evalCount(viaThreshold, true)).toBeLessThan(evalCount(viaThreshold, false));
  });
  it("a var variable does not share", () => {
    expect(evalCount(viaVar, true)).toBe(evalCount(viaVar, false));
  });
  it("timeframe.change does not share", () => {
    expect(evalCount(viaChange, true)).toBe(evalCount(viaChange, false));
  });
});
