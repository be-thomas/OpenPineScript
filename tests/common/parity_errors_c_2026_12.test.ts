/**
 * Compile checks and small runtime gaps from the 2026-12 parity set, where the
 * engine and TradingView disagreed (probe/capture sha prefixes in each case).
 * Scripts are minimal synthetic ones.
 *
 *   D1 A `:=`-reassigned variable is "series" only when something series decides it.
 *   D3/A4 An indicator's output counts: alert(), a call into an import, and only what the
 *      global scope reaches.
 *   D4 A parameter named like a namespace; a user method on a built-in value.
 *   D5 ta.rci.   D6 fewer tuple variables than values.
 *   D7 `do` is a tuple target at v5 and v6.   D9 syminfo.cftc_code.
 *   A3 strategy(scale=…).   A5 strategy.account_currency in request.*.
 *   A6 input.string(<color variable>).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const mk = (closes: number[]): Candle[] => closes.map((c, i) => ({
  time: Date.UTC(2025, 0, 1, i), open: 10, high: 12, low: 9, close: c, volume: 1,
}));
const rising = (n: number) => mk(Array.from({ length: n }, (_, i) => 11 + i));

function run(src: string, candles: Candle[] = rising(6), host?: any) {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
  if (host) s.setSymbolInfo?.(host);
  let errors: string[] = [];
  let series: any[] = [];
  try {
    const c = s.compile(src);
    errors = c.errors.map((e: any) => e.message ?? String(e));
    if (!errors.length) series = s.runHistory(candles).series;
  } catch (e: any) { errors = [e.message ?? String(e)]; }
  return { errors, series };
}
const col = (r: ReturnType<typeof run>, t: string) =>
  r.series.find(x => x.title === t)!.data.map((d: any) => d?.value ?? null);
const head = (v: number) => `//@version=${v}\n${v < 5 ? "study" : "indicator"}("t")\n`;

// D1: a length chosen by an input preset stays simple (fork D, 13 rows; e.g. 27586b3738).
describe("a reassigned variable is series only when something series decides it (v6)", () => {
  const src = (cond: string) => head(6) + `preset = input.string("Fast", options=["Fast","Slow"])
int len = 14
if ${cond}
    len := 2
plot(ta.ema(close, len), "e")
`;
  it("an input-condition reassignment compiles and equals the fixed length", () => {
    const r = run(src(`preset == "Fast"`));
    expect(r.errors).toEqual([]);
    const ref = run(head(6) + `plot(ta.ema(close, 2), "e")\n`);
    expect(col(r, "e")).toEqual(col(ref, "e"));
  });
  it("a series condition is still refused", () => {
    expect(run(src("close > open")).errors.join("\n")).toMatch(/simple int/);
  });
  // TradingView compiles both (probes c1_v6_compound, y_c1_v6_selfread): neither is decided by anything series.
  it("a compound assignment stays simple", () => {
    expect(run(head(6) + `int len = 2\nlen += 1\nplot(ta.ema(close, len))\n`).errors).toEqual([]);
  });
  it("so does a value that reads the variable itself", () => {
    expect(run(head(6) + `int len = 2\nlen := len + 1\nplot(ta.ema(close, len))\n`).errors).toEqual([]);
  });
});

// D3 + A4: indicator output (fork D 13caa962df, 6e3d193ab4; fork A capture 4a01192aee).
describe("what counts as an indicator's output (v6)", () => {
  const NONE = /must contain|at least one output/;
  it("alert() alone is an output", () => {
    expect(run(head(6) + `if close > open\n    alert("up")\n`).errors).toEqual([]);
  });
  // A bare import is no output; only a call into the library is (see parity_errors_cd_versions_2026_12.test.ts).
  it("a call into an imported library is an output", () => {
    const lib = `//@version=5\nlibrary("zz")\nexport update() =>\n    label.new(bar_index, high)\n`;
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT" });
    const c = s.compile(head(6) + `import u/zz/1 as zz\nzz.update()\n`, { libraries: { "u/zz/1": lib } });
    expect(c.errors).toEqual([]);
  });
  it("a drawing in a function the script calls is an output", () => {
    expect(run(head(6) + `f() =>\n    label.new(bar_index, high)\nif barstate.islast\n    f()\n`).errors).toEqual([]);
  });
  it("a drawing only in a function nobody calls is not", () => {
    expect(run(head(6) + `f() =>\n    label.new(bar_index, high)\nx = 1\n`).errors.join("\n")).toMatch(NONE);
  });
});

// D4: 9d83f83115, 85f04c4d0f.
describe("a name that shadows a namespace, and a method on a built-in value (v6)", () => {
  it("a parameter named `display` is read as a field", () => {
    const r = run(head(6) + `type VA\n    float vah\nf(VA display) =>\n    display.vah * 2\nv = VA.new(close)\nplot(f(v), "p")\n`);
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([22, 24, 26, 28, 30, 32]);
  });
  it("and written as one", () => {
    const r = run(head(6) + `type VA\n    float vah\nf(VA display) =>\n    display.vah := close\n    display.vah * 2\nv = VA.new(0.)\nplot(f(v), "p")\n`);
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([22, 24, 26, 28, 30, 32]);
  });
  it("a user method is callable on `volume`", () => {
    const r = run(head(6) + `method twice(float x) =>\n    x * 2\nplot(volume.twice(), "p")\n`);
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([2, 2, 2, 2, 2, 2]);
  });
});

// D5: Spearman-style rank correlation (parity capture 1d63a9b64f; no ties here, so the textbook value). The first value
// comes at bar_index == length, not length-1: TradingView's rci(close, 5) on every bar is na through bar 4 (probe yE_v6,
// _probes/r3h2-2026-12).
describe("ta.rci", () => {
  it("is 100 on a rising run, -100 on a falling one, and na before the window", () => {
    const up = run(head(6) + `plot(ta.rci(close, 4), "r")\n`);
    expect(col(up, "r").map((v: number) => (v == null ? null : Math.round(v)))).toEqual([null, null, null, null, 100, 100]);
    const down = run(head(6) + `plot(ta.rci(close, 4), "r")\n`, mk([20, 19, 18, 17, 16, 15]));
    expect(col(down, "r").slice(4).map((v: number) => Math.round(v))).toEqual([-100, -100]);
  });
  it("matches 1 - 6Σd²/(n³-n) with no ties", () => {
    // window 10, 13, 11, 12: time ranks (newest=1) 4,3,2,1; price ranks (highest=1) 4,1,3,2
    // d = 0,2,-1,-1; Σd² = 6; 1 - 36/60 = 0.4
    const r = run(head(6) + `plot(ta.rci(close, 4), "r")\n`, mk([9, 10, 13, 11, 12]));
    expect(col(r, "r")[4]).toBeCloseTo(40, 6);
  });
});

// D6: 236d5cff44 and four more run on TradingView. TradingView skips the size check only for a user function WITH a
// parameter whose value is an if/switch block (probes w_c7_*, vprobe-errorsCD-2026-12); every other shape is refused.
describe("fewer tuple variables than values", () => {
  const plain = (v: number) => head(v) + `f() =>\n    [close, open, high]\n[a, b] = f()\nplot(a - b, "p")\n`;
  const paramIf = (v: number) => head(v) + `f(k) =>\n    if close > k\n        [close, open, high]\n    else\n        [open, close, low]\n[a, b] = f(1)\nplot(a - b, "p")\n`;
  it("a function with a parameter returning an if block drops the trailing values (v4, v5, v6)", () => {
    for (const v of [4, 5, 6]) {
      const r = run(paramIf(v));
      expect(r.errors).toEqual([]);
      expect(col(r, "p")).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });
  it("a plain tuple is refused with the version's text", () => {
    expect(run(plain(5)).errors.join("\n")).toContain(
      "Syntax error: The quantities of tuple elements on each side of the assignment operator do not match. The right side has 3 but the left side has 2.");
    expect(run(plain(6)).errors.join("\n")).toContain(
      "Syntax error: The quantities of tuple elements on each side of the assignment operator do not match. The right side has 3 but the left side has 2.(CE10239)");
  });
  it("through request.security too", () => {
    const r = run(head(6) + `f() =>\n    [close, open, high]\n[c, d] = request.security(syminfo.tickerid, "60", f())\nplot(c - d, "p")\n`);
    expect(r.errors.join("\n")).toMatch(/The right side has 3 but the left side has 2/);
  });
  it("an if block without a parameter, and a plain tuple with one, are refused", () => {
    for (const v of [5, 6]) {
      expect(run(head(v) + `f() =>\n    if close > 1\n        [close, open, high]\n    else\n        [open, close, low]\n[a, b] = f()\nplot(a - b)\n`).errors.join("\n")).toMatch(/right side has 3/);
      expect(run(head(v) + `f(k) =>\n    [close, open, high]\n[a, b] = f(1)\nplot(a - b)\n`).errors.join("\n")).toMatch(/right side has 3/);
    }
  });
  it("more variables than values in the parameter-and-if shape is TradingView's index error", () => {
    const more = (v: number) => paramIf(v).replace("[a, b] = f(1)", "[a, b, c, d] = f(1)");
    expect(run(more(5)).errors.join("\n")).toContain("Syntax error: Array index out of bounds! Array size is 3 index is 3");
    expect(run(more(6)).errors.join("\n")).toContain("Array size is 3 index is 3(CE10239)");
  });
  it("v4 refuses the plain shape (v1-v3 too, in their own words)", () => {
    expect(run(plain(4)).errors.join("\n")).toContain("Syntax error: Tuple lengths are different! lvalue length is 2 rvalue length is 3.");
    expect(run(plain(3)).errors.join("\n")).toContain("Assertion failed: Tuple lengths are different! lvalue length is 2 rvalue lenght is 3");
    expect(run(plain(2)).errors.join("\n")).toContain("Assertion failed: Array lengths are different! lvalue length is 2 rvalue lenght is 3");
    expect(run(plain(1)).errors.join("\n")).toContain("Assertion failed: Array lengths are different!");
  });
});

// D7: 14caa1f2ae.
describe("`do` as a name", () => {
  const src = (v: number) => head(v) + `f() =>\n    [close, open]\n[do, x] = f()\nplot(do - x, "p")\n`;
  it("is a name at v6", () => {
    const r = run(src(6));
    expect(r.errors).toEqual([]);
    expect(col(r, "p")).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("is a tuple target at v5 as well (probe c8_v5_do_tuple)", () => {
    expect(run(src(5)).errors).toEqual([]);
  });
});

// D9: read by TradingView/LibraryCOT/6.
describe("syminfo.cftc_code (v6)", () => {
  it("is na when the host declares none", () => {
    const r = run(head(6) + `plot(na(syminfo.cftc_code) ? 1 : 0, "p")\n`);
    expect(r.errors).toEqual([]);
    expect(col(r, "p")[0]).toBe(1);
  });
});

// A3: captures 79f61ef06f, cc30c90268, 8931a3dfab, 16c61847a2.
describe("strategy(scale=…)", () => {
  it("true is refused with TradingView's message", () => {
    const r = run(`//@version=2\nstrategy("t", scale=true)\nplot(close)\n`);
    expect(r.errors.join("\n")).toMatch(/Invalid argument 'scale' in 'strategy' call\. Possible values: \[scale\.right, scale\.left, scale\.none\]/);
  });
  it("scale.right is accepted", () => {
    expect(run(`//@version=5\nstrategy("t", scale=scale.right)\nplot(close)\n`).errors).toEqual([]);
  });
});

// A5: captures 21c72ea552, 3c37cf5a4a, a44e7bd84d.
describe("strategy.account_currency inside request.* (v5)", () => {
  const src = (decl: string) => `//@version=5\nstrategy("t"${decl})\nc = strategy.account_currency\nx = request.security(c + ":BTC", "60", close)\nplot(close)\n`;
  it("is refused without dynamic_requests", () => {
    expect(run(src("")).errors.join("\n")).toMatch(/'strategy\.account_currency' cannot be used with any parameter of the `request\.\*\(\)` functions/);
  });
  it("is accepted with dynamic_requests=true", () => {
    expect(run(src(", dynamic_requests=true")).errors.join("\n")).not.toMatch(/account_currency/);
  });
});

// A6: captures 2457eb14ab, 43291308b9, dbb1614690.
describe("input.string(<a color variable>)", () => {
  it("is refused like a color literal", () => {
    const r = run(head(5) + `GREEN = #089981\ns = input.string(GREEN, "c")\nplot(close)\n`);
    expect(r.errors.join("\n")).toMatch(/'const color' type was used but a 'const string' is expected/);
  });
  it("a string variable is fine", () => {
    expect(run(head(5) + `G = "x"\ns = input.string(G, "c")\nplot(close)\n`).errors).toEqual([]);
  });
});
