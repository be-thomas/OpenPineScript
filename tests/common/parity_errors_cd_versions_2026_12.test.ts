/**
 * Version probes of errors tracks C and D (probes dev-docs/tv-parity/_probes/vprobe-errorsCD-2026-12; TradingView's
 * texts come from its editor and compile endpoint). Scripts are minimal synthetic ones; the texts are TradingView's.
 *
 *   D1 a `:=` variable under a series condition is series at v2-v6 (v6 `+=` / self-read stay simple).
 *   Output rule: a bare import is no output (v5/v6); v4 has the rule too.
 *   `do` at v5/v6; strategy.account_currency in request.*; ta.rci; a float method on bar_index; v4 input colour.
 *   One declaration; strategy() arguments by version; strategy(scale=…) by version.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const compile = (src: string, libraries?: Record<string, string>) => new Session().compile(src, libraries ? { libraries } : {});
const errs = (src: string, libraries?: Record<string, string>) => compile(src, libraries).errors.map((e: any) => e.message as string);
const text = (src: string) => errs(src).join("\n");
const decl = (v: number) => (v < 5 ? "study" : "indicator");
const head = (v: number) => `//@version=${v}\n${decl(v)}("t")\n`;

describe("a variable reassigned under a series condition (v2-v6)", () => {
  const body = (cond: string, fn: string) => `len = 14\nif ${cond}\n    len := 2\nplot(${fn}(close, len))\n`;
  const texts: Record<number, string> = {
    2: "Cannot call `ema` with arguments (series, series__integer); available overloads: ema(series, integer) => series",
    3: "Cannot call `ema` with arguments (series, series[integer]); available overloads: ema(series, integer) => series",
    4: "Cannot call 'ema' with 'length'=series[integer]. The argument should be of type: integer",
    5: "Cannot call 'ta.ema' with argument 'length'='len'. An argument of 'series int' type was used but a 'simple int' is expected.",
    6: 'Cannot call "ta.ema" with argument "length"="len". An argument of "series int" type was used but a "simple int"  is expected.(CE10123)',
  };
  for (const v of [2, 3, 4, 5, 6]) {
    const fn = v < 5 ? "ema" : "ta.ema";
    it(`v${v}: a series condition is refused with the version's text`, () => {
      expect(text(head(v) + body("close > open", fn))).toContain(texts[v]);
    });
    it(`v${v}: a condition on an input is accepted`, () => {
      const inp = v < 4 ? `flag = input(true)\n` : v === 4 ? `flag = input(true, type=input.bool)\n` : `flag = input.bool(true)\n`;
      expect(errs(head(v) + inp + body("flag", fn))).toEqual([]);
    });
  }
  it("v5 and v6: `+=` and a self-read stay simple", () => {
    for (const v of [5, 6]) {
      expect(errs(head(v) + `int len = 2\nlen += 1\nplot(ta.ema(close, len))\n`)).toEqual([]);
      expect(errs(head(v) + `int len = 2\nlen := len + 1\nplot(ta.ema(close, len))\n`)).toEqual([]);
    }
  });
  it("v6: a loop, a series value and `+=` under a series condition are series", () => {
    expect(text(head(6) + `int len = 2\nfor i = 0 to 1\n    len := 3\nplot(ta.ema(close, len))\n`)).toMatch(/"simple int"/);
    expect(text(head(6) + `int len = 2\nlen := bar_index > 5 ? 3 : 2\nplot(ta.ema(close, len))\n`)).toMatch(/"simple int"/);
    expect(text(head(6) + `int len = 2\nif close > open\n    len += 1\nplot(ta.ema(close, len))\n`)).toMatch(/"simple int"/);
  });
});

describe("what counts as an indicator's output: imports and v4", () => {
  const lib = `//@version=5\nlibrary("zz")\nexport update() =>\n    label.new(bar_index, high)\n`;
  const V5 = "An indicator must contain at least one of the following: any `plot*()` function, `barcolor()`, `bgcolor()`, `hline()`, `alertcondition()`, or any drawing (line, label, box, table, polyline).";
  const V6 = 'An indicator must contain at least one of the following: any "plot*()" function, "barcolor()", "bgcolor()", "hline()", "alertcondition()", or any drawing (line, label, box, table, polyline).(CE10246)';
  const V4 = "The script must have at least one output function call (e.g. plot, barcolor, etc.). Reason: AST is Empty";
  const libs = { "u/zz/1": lib };
  it("a bare import is refused at v5 and v6, with each version's text", () => {
    expect(errs(head(5) + `import u/zz/1 as zz\nx = 1\n`, libs).join("\n")).toContain(V5);
    expect(errs(head(6) + `import u/zz/1 as zz\nx = 1\n`, libs).join("\n")).toContain(V6);
  });
  it("a call into the library is an output (v5 and v6)", () => {
    for (const v of [5, 6]) expect(errs(head(v) + `import u/zz/1 as zz\nzz.update()\n`, libs)).toEqual([]);
  });
  it("v6 says no output with its own text and code", () => {
    expect(text(head(6) + `x = 1\n`)).toContain(V6);
  });
  it("v4 refuses a study with no output, also when the drawing is in a function nobody calls", () => {
    expect(text(head(4) + `x = 1\n`)).toContain(V4);
    expect(text(head(4) + `f() =>\n    plot(close)\nx = 1\n`)).toContain(V4);
  });
  it("v4 accepts alert(), a called function and a plot", () => {
    expect(errs(head(4) + `if close > open\n    alert("up")\n`)).toEqual([]);
    expect(errs(head(4) + `f() =>\n    plot(close)\nf()\n`)).toEqual([]);
    expect(errs(head(4) + `plot(close)\n`)).toEqual([]);
  });
});

describe("`do` as a name (v5 and v6)", () => {
  const msg = (v: number) => (v === 5 ? "'do' cannot be used as a variable or function name." : '"do" cannot be used as a variable or function name.(CE10150)');
  for (const v of [5, 6]) {
    it(`v${v}: a tuple target is a name, readable and assignable`, () => {
      expect(errs(head(v) + `f() =>\n    [close, open]\n[do, x] = f()\ndo := do + 1\nplot(do - x)\n`)).toEqual([]);
    });
    it(`v${v}: \`do = …\`, a typed declaration and a parameter are refused`, () => {
      expect(text(head(v) + `do = close\nplot(do)\n`)).toContain(msg(v));
      expect(text(head(v) + `float do = close\nplot(do)\n`)).toContain(msg(v));
      expect(text(head(v) + `f(do) =>\n    do + 1\nplot(f(1))\n`)).toContain(msg(v));
    });
  }
});

describe("strategy.account_currency in request.*", () => {
  const strat = (v: number, extra: string, body: string) => `//@version=${v}\nstrategy("t"${extra})\n${body}plot(close)\n`;
  it("v6 with dynamic_requests=false refuses it (CE10062); the default and true accept it", () => {
    const body = `x = request.security("COINBASE:BTC" + strategy.account_currency, "60", close)\n`;
    expect(text(strat(6, ", dynamic_requests=false", body))).toContain(
      'strategy.account_currency cannot be used with any parameter of the "request.*()" functions. Use "dynamic_requests" argument with "true" in the "strategy()" function to avoid this error.(CE10062)');
    expect(errs(strat(6, "", body))).toEqual([]);
    expect(errs(strat(6, ", dynamic_requests=true", body))).toEqual([]);
  });
  it("v5: written directly as `currency=` it is accepted, through a variable it is refused", () => {
    expect(errs(strat(5, "", `x = request.security(syminfo.tickerid, "60", close, currency=strategy.account_currency)\n`))).toEqual([]);
    expect(text(strat(5, "", `c = strategy.account_currency\nx = request.security(syminfo.tickerid, "60", close, currency=c)\n`)))
      .toContain("'strategy.account_currency' cannot be used with any parameter of the `request.*()` functions");
  });
  it("v4 has no strategy.account_currency", () => {
    expect(text(strat(4, "", `c = strategy.account_currency\n`))).toContain("Undeclared identifier 'strategy.account_currency';");
  });
});

describe("smaller version gaps", () => {
  it("ta.rci is v6-only: v5 says it cannot find the function", () => {
    expect(errs(head(6) + `plot(ta.rci(close, 10))\n`)).toEqual([]);
    expect(text(head(5) + `plot(ta.rci(close, 10))\n`)).toContain("Could not find function or function reference 'ta.rci'");
  });
  it("a float method is callable on volume but not on bar_index", () => {
    const m = `method twice(float x) =>\n    x * 2\n`;
    for (const v of [5, 6]) expect(errs(head(v) + m + `plot(volume.twice())\n`)).toEqual([]);
    expect(text(head(5) + m + `plot(bar_index.twice())\n`)).toContain("Could not find method or method reference 'twice' for 'bar_index'");
    expect(text(head(6) + m + `plot(bar_index.twice())\n`)).toContain("Could not find method or method reference 'bar_index.twice'(CE10271)");
    expect(errs(head(6) + `method twice(int x) =>\n    x * 2\nplot(bar_index.twice())\n`)).toEqual([]);
  });
  it("v4: input(<colour>, type=input.string) is refused, without a type it is fine", () => {
    expect(text(head(4) + `GREEN = #089981\ns = input(GREEN, "c", input.string)\nplot(close)\n`))
      .toContain("Type of 'defval' (literal color) is not compatible with the type of input being used (INPUT_STRING).");
    expect(errs(head(4) + `GREEN = #089981\ns = input(GREEN, "c")\nplot(close)\n`)).toEqual([]);
  });
  it("v5 and v6 name a colour literal 'literal color'", () => {
    expect(text(head(5) + `s = input.string(#089981, "c")\nplot(close)\n`)).toContain("An argument of 'literal color' type was used");
    expect(text(head(6) + `s = input.string(#089981, "c")\nplot(close)\n`)).toContain('An argument of "literal color" type was used');
  });
});

describe("one declaration per script", () => {
  const V14 = "The script must have one study() or strategy() function call";
  it("v1-v4: none, two, or study with strategy is refused", () => {
    for (const v of [1, 2, 3, 4]) {
      expect(text(`//@version=${v}\nplot(close)\n`)).toContain(V14);
      expect(text(`//@version=${v}\nstudy("a")\nstudy("b")\nplot(close)\n`)).toContain(V14);
      expect(text(`//@version=${v}\nstudy("a")\nstrategy("b")\nplot(close)\n`)).toContain(V14);
    }
    expect(text(`plot(close)\n`)).toContain(V14);
  });
  it("v5 reports line 1 with backticks, v6 the second declaration's line with quotes and a code", () => {
    const none5 = compile(`//@version=5\nplot(close)\n`).errors[0] as any;
    expect(none5.message).toContain("Scripts must contain one declaration statement: `indicator()`, `strategy()` or `library()`. Your script has 0.");
    expect(none5.line).toBe(1);
    const two5 = compile(`//@version=5\nindicator("a")\nstrategy("b")\nplot(close)\n`).errors[0] as any;
    expect(two5.message).toContain("Your script has 2.");
    expect(two5.line).toBe(1);
    const none6 = compile(`//@version=6\nplot(close)\n`).errors[0] as any;
    expect(none6.message).toContain('Scripts must contain one declaration statement: "indicator()", "strategy()" or "library()". Your script has 0.(CE10243)');
    expect(none6.line).toBe(1);
    const two6 = compile(`//@version=6\nindicator("a")\n\nindicator("b")\nplot(close)\n`).errors[0] as any;
    expect(two6.message).toContain("Your script has 2.(CE10243)");
    expect(two6.line).toBe(4);
  });
  it("one declaration, and a script of only comments, are unchanged", () => {
    for (const v of [1, 4, 5, 6]) expect(errs(head(v) + `plot(close)\n`)).toEqual([]);
    expect(errs(`//@version=5\n// nothing\n`).join("\n")).toContain("doesn't contain any statements");
  });
});

describe("strategy() arguments by version", () => {
  const strat = (v: number, args: string) => `//@version=${v}\nstrategy("t"${args})\nplot(close)\n`;
  const lost13 = ["process_orders_on_close=true", "margin_long=100", "margin_short=100", 'close_entries_rule="FIFO"', "risk_free_rate=2",
    "use_bar_magnifier=false", "fill_orders_on_standard_ohlc=true", "max_lines_count=100", "max_labels_count=100"];
  it("v1-v3 refuse every argument that came later", () => {
    for (const v of [1, 2, 3]) for (const a of lost13) {
      expect(errs(strat(v, ", " + a)).length, `v${v} ${a}`).toBe(1);
    }
  });
  it("each version's unknown-argument text", () => {
    expect(text(strat(1, ", process_orders_on_close=true"))).toContain("Error: Unknown argument `process_orders_on_close`;");
    expect(text(strat(2, ", process_orders_on_close=true"))).toContain("Unknown argument `process_orders_on_close`;");
    expect(text(strat(3, ", process_orders_on_close=true"))).toContain("Unknown argument `process_orders_on_close` of type literal bool;");
    expect(text(strat(3, ", margin_long=100"))).toContain("Unknown argument `margin_long` of type literal integer;");
    expect(text(strat(4, ", use_bar_magnifier=false"))).toContain("Unknown argument 'use_bar_magnifier' of type 'literal bool'");
  });
  it("v4 refuses only what came with v5 and accepts the v4 arguments", () => {
    for (const a of ["risk_free_rate=2", "use_bar_magnifier=false", "fill_orders_on_standard_ohlc=true"]) expect(errs(strat(4, ", " + a)).length, a).toBe(1);
    for (const a of ["process_orders_on_close=true", "margin_long=100", 'close_entries_rule="FIFO"', "max_lines_count=100", "max_labels_count=100"]) {
      expect(errs(strat(4, ", " + a)), a).toEqual([]);
    }
  });
  it("v5 and v6 accept them all, and every version accepts the old arguments", () => {
    for (const v of [5, 6]) for (const a of lost13) expect(errs(strat(v, ", " + a)), `v${v} ${a}`).toEqual([]);
    for (const v of [1, 2, 3, 4, 5, 6]) expect(errs(strat(v, ", calc_on_order_fills=true, pyramiding=2, overlay=true")), `v${v}`).toEqual([]);
  });
});

describe("strategy(scale=true) by version", () => {
  const at = (v: number) => compile(`//@version=${v}\nstrategy("t", scale=true)\nplot(close)\n`).errors[0] as any;
  it("reports the declaration line and the version's text", () => {
    expect(at(2).line).toBe(2);
    expect(at(2).message).toContain("Invalid argument 'scale' in 'strategy' call. Possible values: [scale.right, scale.left, scale.none]");
    expect(at(5).message).toContain("Invalid argument 'scale' in 'strategy' call. Possible values: [scale.right, scale.left, scale.none]");
    expect(at(6).message).toContain('Invalid argument "scale" in "strategy" call. Possible values: [scale.right, scale.left, scale.none](CE10068)');
    expect(at(6).message).not.toContain("undefined");
    expect(at(3).message).toContain("Cannot call `strategy` with arguments (literal string, scale=literal bool); available overloads: strategy(const string,");
    expect(at(4).message).toContain("Cannot call 'strategy' with 'scale'=literal bool. The argument should be of type: const integer");
  });
  it("scale.right is accepted everywhere", () => {
    for (const v of [1, 2, 3, 4, 5, 6]) expect(errs(`//@version=${v}\nstrategy("t", scale=scale.right)\nplot(close)\n`)).toEqual([]);
  });
});
