/**
 * Locals of one name in sibling blocks are separate variables with separate history (TradingView, BINANCE:BTCUSDT 1h,
 * probes drawings-triage-2026-12 r7, v4 to v6). Captured: each block's `label.delete(lbl[1])` deletes that block's own
 * previous label, so one "A" and one "B" label are left (drawings.json), and block 1's `x[1] / close[1]` is
 * 2 on every bar (plots.csv "should be 2"); sharing the series made it 3 (B's x) or the A labels pile up.
 * The bars are synthetic; the expected values follow from the rule (x = close * 2 in block 1, so x[1] / close[1] = 2).
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 0);
const candles: Candle[] = Array.from({ length: 30 }, (_, i) => ({
  time: T0 + i * 3600000, open: 46000 + i, high: 46100 + i * 3, low: 45900 + i, close: 46050 + i * 7, volume: 10,
}));

const src = (version: number) => `//@version=${version}
${version >= 5 ? "indicator" : "study"}("r7", overlay = true, max_labels_count = 500)
a = ${version >= 5 ? "input.bool" : "input"}(true, 'a')
b = ${version >= 5 ? "input.bool" : "input"}(true, 'b')
if a
    lbl = label.new(bar_index, high, "A")
    label.delete(lbl[1])
if b
    lbl = label.new(bar_index, low, "B")
    label.delete(lbl[1])
float p = na
if a
    x = close * 2
    p := x[1] / close[1]
if b
    x = close * 3
    p := p
plot(p, "should be 2")
`;

describe.each([4, 5, 6])("v%i sibling blocks with a local of the same name (r7)", (version) => {
  it("each block keeps its own history", () => {
    const s = new Session();
    s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
    const c = s.compile(src(version));
    expect(c.errors).toEqual([]);
    const r = s.runHistory(candles);
    const labels = r.drawings.filter((d: any) => d.kind === "label").map((d: any) => d.props.text).sort();
    expect(labels).toEqual(["A", "B"]);
    const p = (r.series.find((x: any) => x.title === "should be 2")!.data as any[]).map((d) => d?.value);
    expect(p.slice(1)).toEqual(Array(candles.length - 1).fill(2));
  });
});

// A keyword argument's NAME spells the callee's parameter: it is never renamed with a block-local of the same name.
const run = (code: string) => {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(code);
  expect(c.errors).toEqual([]);
  return s.runHistory(candles);
};
const head = (version: number) => `//@version=${version}
${version >= 5 ? "indicator" : "study"}("kw", overlay = true, max_lines_count = 100)
`;
const last = candles.length - 1;

describe.each([4, 5, 6])("v%i keyword argument named like a renamed block-local", (version) => {
  it("line.new(x1 = x1, ...) in sibling blocks", () => {
    const r = run(head(version) + `a = array.new_line()
if barstate.islast
    if true
        for s = 0 to 2
            ${version >= 5 ? "int " : ""}x1 = bar_index - 10 + s
            ${version >= 5 ? "int " : ""}x2 = x1 + 1
            ${version >= 5 ? "float " : ""}y1 = close
            if x2 > x1
                array.push(a, line.new(x1 = x1, y1 = y1, x2 = x2, y2 = y1))
    if true
        for s = 0 to 2
            ${version >= 5 ? "int " : ""}x1 = bar_index - 20 + s
            ${version >= 5 ? "int " : ""}x2 = x1 + 1
            ${version >= 5 ? "float " : ""}y1 = open
            if x2 > x1
                array.push(a, line.new(x1 = x1, y1 = y1, x2 = x2, y2 = y1))
`);
    const lines = r.drawings.filter((d: any) => d.kind === "line").map((d: any) => d.props);
    const got = lines.map((p: any) => [p.x1, p.x2, p.y1, p.y2]).sort((m: number[], n: number[]) => m[0] - n[0]);
    const exp: number[][] = [];
    for (const [off, f] of [[20, (i: number) => candles[i].open], [10, (i: number) => candles[i].close]] as const) {
      for (let s = 0; s <= 2; s++) { const x = last - off + s; exp.push([x, x + 1, f(last), f(last)]); }
    }
    exp.sort((m, n) => m[0] - n[0]);
    expect(got).toEqual(exp);
  });

  it("user function called with a keyword argument of a renamed local's name", () => {
    const r = run(head(version) + `mk(x1, y1) => line.new(bar_index - 1, y1, x1, y1)
if barstate.islast
    if true
        ${version >= 5 ? "int " : ""}x1 = bar_index
        ${version >= 5 ? "float " : ""}y1 = close
        mk(x1 = x1, y1 = y1)
    if true
        ${version >= 5 ? "int " : ""}x1 = bar_index - 5
        ${version >= 5 ? "float " : ""}y1 = open
        mk(x1 = x1, y1 = y1)
`);
    const lines = r.drawings.filter((d: any) => d.kind === "line").map((d: any) => d.props);
    const got = lines.map((p: any) => [p.x2, p.y1, p.y2]).sort((m: number[], n: number[]) => n[0] - m[0]);
    expect(got).toEqual([
      [last, candles[last].close, candles[last].close],
      [last - 5, candles[last].open, candles[last].open],
    ]);
  });

  if (version >= 5) {
    it("UDT field named like a renamed local", () => {
      const r = run(head(version) + `type T
    int x1
    float y1
if barstate.islast
    if true
        int x1 = bar_index - 3
        float y1 = close
        t = T.new(x1 = x1, y1 = y1)
        line.new(t.x1, t.y1, t.x1 + 1, t.y1)
    if true
        int x1 = bar_index - 8
        float y1 = open
        t = T.new(x1 = x1, y1 = y1)
        line.new(t.x1, t.y1, t.x1 + 1, t.y1)
`);
      const lines = r.drawings.filter((d: any) => d.kind === "line").map((d: any) => d.props);
      const got = lines.map((p: any) => [p.x1, p.x2, p.y1, p.y2]).sort((m: number[], n: number[]) => n[0] - m[0]);
      expect(got).toEqual([
        [last - 3, last - 2, candles[last].close, candles[last].close],
        [last - 8, last - 7, candles[last].open, candles[last].open],
      ]);
    });
  }
});

// `var`/`varip` locals of one name in sibling blocks are separate variables too (different declarations in different
// scopes): each counts on its own, 1, 2, 3, ... when it is entered on every bar.
describe.each([
  [4, "var"], [5, "var"], [6, "var"], [5, "varip"], [6, "varip"],
])("v%i sibling blocks with a %s local of the same name", (version, kw) => {
  it("each block counts on its own", () => {
    const r = run(head(version) + `a = ${version >= 5 ? "input.bool" : "input"}(true, 'a')
b = ${version >= 5 ? "input.bool" : "input"}(true, 'b')
float pa = na
float pb = na
if a
    ${kw} cnt = 0
    cnt += 1
    pa := cnt
if b
    ${kw} cnt = 0
    cnt += 2
    pb := cnt
plot(pa, "pa")
plot(pb, "pb")
`);
    const vals = (t: string) => (r.series.find((x: any) => x.title === t)!.data as any[]).map((d) => d?.value);
    const n = candles.length;
    expect(vals("pa")).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    expect(vals("pb")).toEqual(Array.from({ length: n }, (_, i) => 2 * (i + 1)));
  });

  it("a renamed var used as a keyword-argument value, whose name is not renamed", () => {
    const r = run(head(version) + `float p = na
if bar_index >= 0
    ${kw} x1 = 0
    x1 += 1
    p := x1
if bar_index >= 0
    ${kw} x1 = 10
    x1 += 1
    l = line.new(x1 = x1, y1 = close, x2 = x1 + 1, y2 = close)
    line.delete(l)
plot(p, "p")
`);
    const vals = (t: string) => (r.series.find((x: any) => x.title === t)!.data as any[]).map((d) => d?.value);
    expect(vals("p")).toEqual(Array.from({ length: candles.length }, (_, i) => i + 1));
  });
});
