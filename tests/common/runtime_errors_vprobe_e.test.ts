/**
 * Error texts and limits from the version probes of errors track E (TradingView v1-v6, synthetic scripts;
 * probes dev-docs/tv-parity/_probes/vprobe-errorsE-2026-12). Goldens are TradingView's: entry/order id and
 * negative literal qty, ta length messages, drawing x past the last bar, history offsets, `for ... by` steps,
 * the request limit.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({
  time: Date.UTC(2020, 0, 1) + i * 86_400_000, open: 100, high: 101, low: 99, close: 100 + (i % 3), volume: 1,
}));

function run(src: string, n = 30) {
  const s = new Session();
  const c = s.compile(src);
  if (c.errors.length) return { errors: c.errors, barsProcessed: 0 } as any;
  return s.runHistory(mk(n)) as any;
}
const msg = (r: any) => r.errors[0]?.message as string | undefined;
/** The error text, without the transpiler's "Pine Script vN Error at L:C:" prefix. */
const text = (r: any) => msg(r)?.replace(/^Pine Script v\d Error at @L\d+:C\d+: /, "");
const bar = (r: any) => r.errors[0]?.bar ?? r.errors[0]?.barIndex;

/** The version's own declaration: study() before v5, indicator() from v5. */
const decl = (v: number) => (v <= 4 ? `study("x")` : `indicator("x")`);

const EID = "Entry id cannot be an empty string.";
describe("entry / order with an empty id", () => {
  const cases: [number, string][] = [
    [1, `//@version=1\nstrategy("S")\nstrategy.entry("", strategy.long, when = n == 5)\n`],
    [2, `//@version=2\nstrategy("S")\nstrategy.entry("", strategy.long, when = n == 5)\n`],
    [3, `//@version=3\nstrategy("S")\nstrategy.entry("", strategy.long, when = n == 5)\n`],
    [4, `//@version=4\nstrategy("S")\nstrategy.entry("", strategy.long, when = bar_index == 5)\n`],
    [5, `//@version=5\nstrategy("S")\nstrategy.entry("", strategy.long, when = bar_index == 5)\n`],
    [6, `//@version=6\nstrategy("S")\nif bar_index == 5\n    strategy.entry("", strategy.long)\n`],
  ];
  for (const [v, src] of cases) {
    it(`v${v} strategy.entry("") is RE10131`, () => expect(msg(run(src))).toBe(EID));
  }
  it("v6 strategy.order(\"\") keeps RE10129", () => {
    expect(msg(run(`//@version=6\nstrategy("S")\nif bar_index == 5\n    strategy.order("", strategy.long)\n`)))
      .toBe("Order id cannot be an empty string.");
  });
});

describe("a literal negative qty", () => {
  const entry = (v: number) => v >= 5
    ? `//@version=${v}\nstrategy("S")\nif bar_index == 5\n    strategy.entry("L", strategy.long, qty = -1)\n`
    : `//@version=${v}\nstrategy("S")\nstrategy.entry("L", strategy.long, qty = -1, when = ${v <= 3 ? "n" : "bar_index"} == 5)\n`;
  for (const v of [1, 2, 3, 4]) {
    it(`v${v} is a runtime RE10024`, () => {
      expect(msg(run(entry(v)))).toBe("Invalid `qty` value (-1) in the `strategy.entry()` call. Use a positive number less or equal to 1000000000000.");
    });
  }
  it("v5 is a compile error at the literal", () => {
    const r = run(entry(5));
    expect(r.barsProcessed).toBe(0);
    expect(msg(r)).toBe("Pine Script v5 Error at @L4:C45: The `strategy.entry()` function cannot have a negative `qty` value. Use a positive value in the function call.");
  });
  it("v5 strategy.order too", () => {
    expect(text(run(entry(5).replace("strategy.entry", "strategy.order"))))
      .toBe("The `strategy.order()` function cannot have a negative `qty` value. Use a positive value in the function call.");
  });
  it("v6 uses double quotes and CE10039", () => {
    expect(text(run(entry(6))))
      .toBe('The "strategy.entry()" function cannot have a negative "qty" value. Use a positive value in the function call.(CE10039)');
  });
  it("a computed negative stays a runtime RE10024 in v6", () => {
    const r = run(`//@version=6\nstrategy("S")\nif bar_index == 5\n    strategy.entry("L", strategy.long, qty = close * 0 - 1)\n`);
    expect(msg(r)).toMatch(/^Invalid `qty` value \(-1\) in the `strategy.entry\(\)` call\./);
  });
});

describe("ta length messages", () => {
  const v6 = (call: string, pre = "") => `//@version=6\nindicator("x")\n${pre}plot(${call})\n`;
  it("sma length 0: doubled quotes", () => {
    expect(msg(run(v6("ta.sma(close, 0)")))).toBe("Invalid value of the 'length' argument (0) in the ''sma'' function. It must be > 0.");
  });
  it("percentrank and wma carry no quotes of their own", () => {
    expect(msg(run(v6("ta.wma(close, 0)")))).toBe("Invalid value of the 'length' argument (0) in the 'wma' function. It must be > 0.");
    expect(msg(run(v6("ta.percentrank(close, 5001)")))).toBe("The percentrank function references too many historical candles (5001), the limit is 5000.");
  });
  it("wma 5001", () => {
    expect(msg(run(v6("ta.wma(close, 5001)")))).toBe("The wma function references too many historical candles (5001), the limit is 5000.");
  });
  it("ema and rma report through sum", () => {
    expect(msg(run(v6("ta.ema(close, 5001)")))).toBe("The 'ema'->'sum' function references too many historical candles (5001), the limit is 5000.");
    expect(msg(run(v6("ta.rma(close, 5001)")))).toBe("The 'rma'->'sum' function references too many historical candles (5001), the limit is 5000.");
  });
  it("sum 5001", () => {
    expect(msg(run(v6("math.sum(close, 5001)")))).toBe("The 'sum' function references too many historical candles (5001), the limit is 5000.");
  });
  it("limits are inclusive: sma 5000 and highest 15000 are clean", () => {
    expect(run(v6("ta.sma(close, 5000)"), 5).errors).toEqual([]);
    expect(run(v6("ta.highest(close, 15000)"), 5).errors).toEqual([]);
  });
  it("an na length is RE10003", () => {
    expect(msg(run(v6("ta.lowest(close, L)", "int L = na\n")))).toBe("Invalid value of the 'length' argument in the ''lowest'' function. It must not be na");
    expect(msg(run(v6("ta.sma(close, na)")))).toBe("Invalid value of the 'length' argument in the ''sma'' function. It must not be na");
  });
  it("an na length in math.sum stays RE10001 with 0", () => {
    expect(msg(run(v6("math.sum(close, L)", "int L = na\n")))).toBe("Invalid value of the 'length' argument (0) in the ''sum'' function. It must be > 0.");
  });
  it("v4 highest(close, na) is RE10003", () => {
    expect(msg(run(`//@version=4\nstudy("x")\nplot(highest(close, na))\n`))).toBe("Invalid value of the 'length' argument in the ''highest'' function. It must not be na");
  });
  it("v1/v2 sma(close, na) and v1-v3 series length are compile errors", () => {
    for (const v of [1, 2]) {
      expect(text(run(`//@version=${v}\nstudy("x")\nx = sma(close, na)\nplot(x)\n`)))
        .toBe("Cannot call `sma` with arguments (series, na); available overloads: sma(series, integer) => series");
    }
    for (const v of [1, 2]) {
      expect(text(run(`//@version=${v}\nstudy("x")\nL = n >= 300 ? 0 : 10\nx = sma(close, L)\nplot(x)\n`)))
        .toBe("Cannot call `sma` with arguments (series, series__integer); available overloads: sma(series, integer) => series");
    }
    expect(text(run(`//@version=3\nstudy("x")\nL = n >= 300 ? 0 : 10\nx = sma(close, L)\nplot(x)\n`)))
      .toBe("Cannot call `sma` with arguments (series, series[integer]); available overloads: sma(series, integer) => series");
  });
  it("v3 accepts a literal na and fails at run time (RE10003)", () => {
    expect(msg(run(`//@version=3\nstudy("x")\nx = sma(close, na)\nplot(x)\n`))).toBe("Invalid value of the 'length' argument in the ''sma'' function. It must not be na");
  });
});

describe("drawings are measured from the last bar", () => {
  const at = (v: number, cond: string, off: number) => `//@version=${v}\n${decl(v).replace(")", ", overlay = true)")}\nif ${cond}\n    line.new(bar_index, close, bar_index + ${off}, close)\nplot(close)\n`;
  it("501 bars ahead of bar 10 is clean when the chart runs on", () => {
    for (const v of [4, 5, 6]) expect(run(at(v, "bar_index == 10", 501), 40).errors).toEqual([]);
  });
  it("+500 from the last bar is clean, +501 is RE10020", () => {
    expect(run(at(6, "barstate.islast", 500), 40).errors).toEqual([]);
    expect(msg(run(at(6, "barstate.islast", 501), 40))).toBe("Objects positioned using xloc.bar_index cannot be drawn further than 500 bars into the future.");
  });
});

describe("history offsets", () => {
  it("a literal offset past the limit is RE10008 with no bar (v4-v6: 10000)", () => {
    for (const v of [4, 5, 6]) {
      const r = run(`//@version=${v}\n${decl(v)}\nplot(close[10001])\n`);
      expect(text(r)).toBe("The script attempts to reference historical data that is too far from the current bar (10001 bars back). The history-referencing length for the expression must be a value between 0 and 10000.");
      expect(r.barsProcessed).toBe(0);
    }
    expect(run(`//@version=6\nindicator("x")\nplot(close[10000])\n`, 5).errors).toEqual([]);
  });
  it("v1-v3 limit a literal offset to 5000", () => {
    for (const v of [1, 2, 3]) {
      expect(text(run(`//@version=${v}\nstudy("x")\nplot(close[5001])\n`)))
        .toBe("The script attempts to reference historical data that is too far from the current bar (5001 bars back). The history-referencing length for the expression must be a value between 0 and 5000.");
    }
    expect(run(`//@version=3\nstudy("x")\nplot(close[5000])\n`, 5).errors).toEqual([]);
  });
  const dyn = (e: string) => `//@version=3\nstudy("x")\nplot(close[${e}], "x")\n`;
  it("v3 close[n] grows the buffer past the limit on bar 4348 (7032 bars back)", () => {
    const r = run(dyn("n"), 5000);
    expect(msg(r)).toBe("The script attempts to reference historical data that is too far from the current bar (7032 bars back). The history-referencing length for the expression must be a value between 0 and 5000.");
    expect(bar(r) ?? r.barsProcessed).toBeGreaterThanOrEqual(4348);
  });
  it("v3 close[min(n, 4347)] is clean", () => {
    expect(run(dyn("min(n, 4347)"), 5200).errors).toEqual([]);
  });
  it("v3 a jump to 6000 errors with the offset, a jump to 4500 is clean", () => {
    expect(msg(run(dyn("n >= 6000 ? 6000 : 0"), 6100))).toBe("The script attempts to reference historical data that is too far from the current bar (6000 bars back). The history-referencing length for the expression must be a value between 0 and 5000.");
    expect(run(dyn("n >= 4500 ? 4500 : 0"), 4600).errors).toEqual([]);
  });
  it("v6 dynamic offsets stay RE10007", () => {
    expect(msg(run(`//@version=6\nindicator("x")\nplot(bar_index > 10000 ? close[bar_index] : na)\n`, 10005)))
      .toMatch(/^Invalid number of bars back specified in the history-referencing operator\./);
  });
});

describe("for ... by a step that is not above zero (RE10021)", () => {
  const STEP = "'step' in loop must be greater than zero.";
  const body = (v: number, head: string) =>
    `//@version=${v}\n${decl(v)}\ncnt = 0\nif ${v <= 3 ? "n" : "bar_index"} == 5\n    for ${head}\n        cnt := cnt + 1\nplot(cnt)\n`;
  for (const v of [2, 3, 4, 5, 6]) {
    it(`v${v} by 0 errors quickly instead of hanging`, () => {
      expect(msg(run(body(v, "i = 0 to 10 by 0")))).toBe(STEP);
    }, 5000);
  }
  it("a negative step errors in either direction (v3-v5)", () => {
    for (const v of [3, 4, 5]) {
      expect(msg(run(body(v, "i = 3 to 0 by -1")))).toBe(STEP);
      expect(msg(run(body(v, "i = 0 to 3 by -1")))).toBe(STEP);
    }
  });
  it("a positive step runs", () => {
    expect(run(body(4, "i = 0 to 10 by 2")).errors).toEqual([]);
  });
});

describe("the request limit", () => {
  const lines = (n: number, fn: string, tail = "") => Array.from({ length: n }, (_, i) =>
    `s${i + 1} = ${fn}(syminfo.tickerid, "D", close + ${i + 1})${tail}`);
  const sum = (n: number) => `plot(${Array.from({ length: n }, (_, i) => `s${i + 1}`).join(" + ")}, "x")`;
  it("v1-v5 refuse 41 used requests at compile time", () => {
    for (const [v, fn, head] of [[3, "security", "study"], [4, "security", "study"], [5, "request.security", "indicator"]] as const) {
      const src = [`//@version=${v}`, `${head}("x")`, ...lines(41, fn), sum(41)].join("\n") + "\n";
      expect(text(run(src))).toBe(`Script requests too many securities: 41. The limit is 40${v === 4 ? "." : ""}`);
    }
  });
  it("40 used requests are clean", () => {
    const src = [`//@version=5`, `indicator("x")`, ...lines(40, "request.security"), sum(40)].join("\n") + "\n";
    expect(run(src, 5).errors).toEqual([]);
  });
  it("requests whose value is never used do not count", () => {
    const src = [`//@version=5`, `indicator("x")`, ...lines(45, "request.security"), "plot(s1 + s2)"].join("\n") + "\n";
    expect(run(src, 5).errors).toEqual([]);
  });
  it("v6 does not enforce the plan's cap", () => {
    const src = [`//@version=6`, `indicator("x")`, ...lines(41, "request.security"), sum(41)].join("\n") + "\n";
    expect(run(src, 5).errors).toEqual([]);
  });
});

describe("history of object series", () => {
  // `a = array.new_float(100000, 0)` on every bar ran clean on TradingView over 17k bars; the engine kept every
  // bar's array through the series history of `a` and ran out of heap.
  const live = (s: Session, name: string) => {
    const series = (s as any).ctx.vars.get(name);
    return (series.buffer as any[]).filter(x => x !== undefined && x !== null).length;
  };
  it("an array nothing subscripts is kept for the current bar only", () => {
    const s = new Session();
    s.compile(`//@version=6\nindicator("x")\na = array.new_float(1000, 0)\nplot(a.size())\n`);
    expect(s.runHistory(mk(200)).errors).toEqual([]);
    expect(live(s, "opsv2_a")).toBe(1);
  });
  it("a subscripted array keeps its history and reads it back", () => {
    const s = new Session();
    s.compile(`//@version=6\nindicator("x")\na = array.new_float(2, bar_index)\nprev = a[1]\nplot(na(prev) ? -1 : prev.get(0), "p")\n`);
    const r: any = s.runHistory(mk(20));
    expect(r.errors).toEqual([]);
    expect(live(s, "opsv2_a")).toBe(20);
    const p = r.series.find((x: any) => x.title === "p");
    expect(p.data.slice(0, 5).map((d: any) => d.value)).toEqual([-1, 0, 1, 2, 3]);
  });
});
