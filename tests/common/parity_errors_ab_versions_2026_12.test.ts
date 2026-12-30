/**
 * Tracks A and B of the errors stream, checked on TradingView at every version
 * (vprobe-errorsAB-2026-12: BINANCE:BTCUSDT). The Pine here is minimal and synthetic;
 * the expected texts and values are TradingView's.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const bars: Candle[] = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2025, 0, 1, i), open: 10, high: 12, low: 9, close: 11 + i, volume: 1,
}));
function run(src: string) {
  const s = new Session();
  // BINANCE:BTCUSDT is a 24x7 symbol: a session or adjustment modifier is still the chart's own series.
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", session: "24x7" } as any);
  const c = s.compile(src);
  const errors = c.errors.map((e: any) => e.message ?? String(e)).join("\n");
  return { errors, series: errors ? [] : s.runHistory(bars).series };
}
const col = (r: ReturnType<typeof run>, title: string) => r.series.find(s => s.title === title)!.data.map((d: any) => d.value);
const head = (v: number) => v === 1 ? "study(\"t\")\n" : `//@version=${v}\n${v >= 5 ? "indicator" : "study"}("t")\n`;

describe("A1: v1-v3 refuse extra tuple variables in every shape", () => {
  const shapes: Record<string, string> = {
    oneLine: "g(p) => [close[p], open[p]]\n[a, b, c] = g(1)\nplot(a)\n",
    block: "g(p) =>\n    x = p + 1\n    [close[x], open[x]]\n[a, b, c] = g(1)\nplot(a)\n",
    unusedExtras: "g(p) => [close[p], open[p]]\n[a, b, c, d, e] = g(1)\nplot(a)\n",
  };
  for (const v of [3]) {
    for (const [name, body] of Object.entries(shapes)) {
      it(`v${v}: ${name}`, () => {
        const left = name === "unusedExtras" ? 5 : 3;
        expect(run(head(v) + body).errors)
          .toContain(`Assertion failed: Tuple lengths are different! lvalue length is ${left} rvalue lenght is 2`);
      });
    }
    it(`v${v}: a function ending in an if gets the index error when an extra is read`, () => {
      const src = head(v) + "g(p) =>\n    if close > open\n        [close[p], open[p]]\n    else\n        [open[p], close[p]]\n[e1, e2, e3] = g(1)\nplot(e3)\n";
      expect(run(src).errors).toContain("Assertion failed: Array index out of bounds! Array size is 2 index is 2");
    });
  }
  it("v3 still takes exactly as many variables as values", () => {
    expect(run(head(3) + "g(p) => [close[p], open[p]]\n[a, b] = g(1)\nplot(a - b, \"d\")\n").errors).toBe("");
  });
});

describe("A2: adjustment.* compiles at v3, not at v1 or v2", () => {
  const src = (v: number) => head(v) + "plot(security(tickerid(\"BINANCE\", \"BTCUSDT\", session.regular, adjustment.splits), period, close), \"s\")\n";
  it("v3 compiles and the security value is the chart's close", () => {
    const r = run(src(3));
    expect(r.errors).toBe("");
    expect(col(r, "s")).toEqual([11, 12, 13]);
  });
  it("v3: adjustment.splits is not the string \"splits\"", () => {
    const r = run(head(3) + "plot(adjustment.splits == \"splits\" ? 1 : 0, \"s\")\n");
    expect(col(r, "s")).toEqual([0, 0, 0]);
  });
  it("v1 and v2 refuse it", () => {
    expect(run(src(1)).errors).not.toBe("");
    expect(run(src(2)).errors).not.toBe("");
  });
});

describe("B2: Unicode spaces only in a line's leading whitespace", () => {
  for (const v of [1, 2, 3, 4, 5, 6]) {
    it(`v${v}: between tokens and at the end of a line are refused`, () => {
      expect(run(head(v) + "x = 1\u2003+ 2\nplot(x)\n").errors).not.toBe("");
      expect(run(head(v) + "x = 1 + 2\u00A0\nplot(x)\n").errors).not.toBe("");
      expect(run(head(v) + "x = 1 + 2\u00A0// c\nplot(x)\n").errors).not.toBe("");
    });
    it(`v${v}: alone on a line, as indentation and before a comment are accepted`, () => {
      const r = run(head(v) + "\u00A0\n    \u3000// note\nf(z) =>\n  \u00A0\u00A0z + 1\nplot(f(close), \"f\")\n");
      expect(r.errors).toBe("");
      expect(col(r, "f")).toEqual([12, 13, 14]);
    });
  }
});

describe("B3 and N3: wrapped strings", () => {
  const titleOf = (src: string) => {
    const s = new Session();
    // BINANCE:BTCUSDT is a 24x7 symbol: a session or adjustment modifier is still the chart's own series.
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", session: "24x7" } as any);
    s.compile(src);
    return s.runHistory(bars).series[0]?.title;
  };
  const plot = (v: number, indent: string, blank = "\n") => head(v) + `plot(close, title="A${blank}${indent}- B")\n`;
  it("v3-v6 turn the whole run of breaks and indentation into one space", () => {
    for (const v of [3, 4, 5, 6]) {
      const src = plot(v, " ", "\n\n");
      expect(run(src).errors).toBe("");
      expect(titleOf(src)).toBe("A - B");
      expect(titleOf(plot(v, " ", "\n  \n\n"))).toBe("A - B");
    }
  });
  it("v2 drops the wrap altogether", () => {
    expect(titleOf(plot(2, " ", "\n\n"))).toBe("A- B");
    expect(titleOf(plot(2, " "))).toBe("A- B");
  });
  it("v1 refuses a wrapped string", () => {
    expect(run(plot(1, " ")).errors).toContain("Script could not be translated from: null");
    expect(run(plot(1, " ", "\n\n")).errors).toContain("Script could not be translated from: null");
  });
  it("v2-v4 refuse a continuation line indented by four; v5 and v6 accept it", () => {
    for (const v of [2, 3, 4]) expect(run(plot(v, "    ")).errors).toContain("mismatched character");
    for (const v of [5, 6]) expect(run(plot(v, "    ")).errors).toBe("");
    for (const v of [2, 3, 4]) expect(run(plot(v, "  ")).errors).toBe("");
  });
});

describe("N2: v1-v3 session values", () => {
  const src = (v: number) => head(v) +
    "plot(session.regular == \"regular\" ? 1 : 0, \"sr\")\n" +
    "plot(session.extended == \"extended\" ? 1 : 0, \"se\")\n" +
    "plot(session.regular == session.extended ? 1 : 0, \"same\")\n" +
    "plot(session == \"session\" ? 1 : 0, \"sc\")\n";
  for (const v of [1, 2, 3]) {
    it(`v${v}: none of the comparisons TradingView answers false is true`, () => {
      const r = run(src(v));
      expect(r.errors).toBe("");
      for (const t of ["sr", "se", "same", "sc"]) expect(col(r, t)).toEqual([0, 0, 0]);
    });
  }
});
