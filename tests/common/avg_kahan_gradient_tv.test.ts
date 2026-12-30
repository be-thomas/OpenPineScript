/**
 * math.avg (avg before v5) and the color.from_gradient alpha it feeds, against TradingView
 * (probes _probes/alpha-2026-12, BINANCE:BTCUSDT 1h, 2026-12-25):
 *
 *   - p3/p4: TradingView sums math.avg's arguments in order with classic Kahan compensation,
 *     then divides by the count, in every version v1-v6. A plain sum is 1 ulp off on 547 of
 *     1372 bars of an 11-term average; Neumaier differs on cancelling inputs.
 *   - p1: color.from_gradient between two opaque colours has alpha trunc(255 * (1 - f) + 255 * f),
 *     254 or 255 depending on the last bit of f: the same in v4, v5 and v6. So a 1-ulp error in
 *     a gradient's input flips the alpha (dataset script 6db5178d, whose value is a math.avg).
 *   - p5: v4's from_gradient is v6's (premultiplied, truncated), not per-channel rounding.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

function run(src: string, n: number): any[] {
  const bars = Array.from({ length: n }, (_, i) => ({
    time: 1_700_000_000 + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1,
  }));
  const s = new Session();
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r.series;
}
const last = (series: any[], title: string) => series.find((p) => p.title === title).data.at(-1).value;

// [inputs, TradingView's average]. Sets of up to 5 inputs run on v1-v3 too (avg there takes 2-6).
const SETS: Array<[string, number]> = [
  ["1.0, 1e100, 1.0, -1e100", 0],          // Neumaier 0.5
  ["1e16, 1.0, 1.0, 1.0, -1e16", 0.8],     // plain 0, Neumaier 0.6
  ["3.0, 1e16, -1e16, 0.1", 1.025],        // Neumaier 0.775
  ["1e100, 1.0, -1e100, 1.0, 1e-100", 0.2],
  ["1.0, 9007199254740992.0, 1.0, 1.0", 2251799813685249],  // plain ...248
  ["9007199254740992.0, 1.0, 1.0, -9007199254740992.0, 0.5", 0.5], // plain 0.1
];
const LONG: Array<[string, number]> = [
  ["0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1", 0.1], // plain 0.09999999999999999
  ["0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1", 0.6], // Neumaier 0.6000000000000001
];

function avgScript(v: string, sets: Array<[string, number]>): string {
  const f = Number(v) >= 5 ? "math.avg" : "avg";
  const decl = Number(v) >= 5 ? 'indicator("t")' : 'study("t")';
  // Each input + close * 0, so nothing is folded at compile time (as in the probes).
  const lines = sets.map(([xs], i) =>
    `plot(${f}(${xs.split(", ").map((x) => `(${x} + z)`).join(", ")}), "s${i}")`);
  return `//@version=${v}\n${decl}\nz = close * 0\n${lines.join("\n")}\n`;
}

describe("math.avg sums with Kahan compensation (probe p4)", () => {
  it.each(["1", "2", "3"])("v%s", (v) => {
    const out = run(avgScript(v, SETS), 2);
    expect(SETS.map((_, i) => last(out, `s${i}`))).toEqual(SETS.map(([, a]) => a));
  });
  it.each(["4", "5", "6"])("v%s", (v) => {
    const all = [...SETS, ...LONG];
    const out = run(avgScript(v, all), 2);
    expect(all.map((_, i) => last(out, `s${i}`))).toEqual(all.map(([, a]) => a));
  });
});

// Probe p3: 11 terms sqrt(b * 11 + k) * 3.3 + k * 1.1 at bar_index b = 15997.., TradingView's
// math.avg on its first 24 bars (9 of them differ from a plain sum).
const P3 = [
  1390.92148355983, 1390.9647495675763, 1391.008014223158, 1391.051277526702, 1391.094539478335,
  1391.137800078184, 1391.181059326375, 1391.224317223035, 1391.267573768291, 1391.3108289622696,
  1391.354082805097, 1391.3973352968999, 1391.4405864378052, 1391.4838362279395, 1391.5270846674289,
  1391.5703317564003, 1391.61357749498, 1391.6568218832947, 1391.7000649214706, 1391.7433066096346,
  1391.7865469479127, 1391.8297859364313, 1391.8730235753171, 1391.9162598646963,
];

describe("math.avg of 11 terms, bit for bit (probe p3)", () => {
  it.each(["4", "5", "6"])("v%s", (v) => {
    const sq = v === "4" ? "sqrt" : "math.sqrt";
    const f = v === "4" ? "avg" : "math.avg";
    const xs = Array.from({ length: 11 }, (_, i) => `x${i + 1}`);
    const src = `//@version=${v}\n${v === "4" ? "study" : "indicator"}("t")\nb = bar_index + 15997\n` +
      xs.map((x, i) => `${x} = ${sq}(b * 11 + ${i + 1}) * 3.3 + ${i + 1} * 1.1`).join("\n") +
      `\nplot(${f}(${xs.join(", ")}), "avg")\n`;
    const out = run(src, P3.length);
    expect(out.find((p) => p.title === "avg").data.map((d: any) => d.value)).toEqual(P3);
  });
});

// Probe p1: pairs of adjacent doubles, TradingView's colour for each (RRGGBBAA).
const P1: Array<[number, string]> = [
  [38.943833779423095, "#962861fe"], [38.9438337794231, "#962861ff"],
  [28.788047731701305, "#ad1f49ff"], [28.788047731701308, "#ad1f49fe"],
  [8.989127778798784, "#dc0e1bfe"], [8.989127778798785, "#dc0e1bff"],
  [30.467524262116715, "#aa214dfe"], [30.46752426211672, "#aa214dff"],
  [42.179923009042824, "#8e2b68fe"], [42.17992300904283, "#8e2b68ff"],
  [31.258035321546195, "#a8214fff"], [31.2580353215462, "#a8214ffe"],
];

describe("color.from_gradient alpha flips on the last bit of its input (probe p1)", () => {
  it.each(["4", "5", "6"])("v%s", (v) => {
    const chain = P1.map(([x], i) => `bar_index == ${i} ? ${x} : `).join("") + "na";
    const src = `//@version=${v}\n${v === "4" ? "study" : "indicator"}("t")\nx = ${chain}\n` +
      `plot(x, "x", color = color.from_gradient(x, 0, 100, #f10707, #085def))\n`;
    const out = run(src, P1.length);
    const plot = out.find((p) => p.title === "x");
    // A bar whose colour is the plot's own carries none of its own.
    const colours = plot.data.map((d: any) => (d.color ?? plot.color).toLowerCase());
    expect(colours).toEqual(P1.map(([, c]) => c));
  });
});

describe("color.from_gradient on v4 is v6's (probe p5)", () => {
  it.each(["4", "6"])("v%s", (v) => {
    const g = (x: number, a: string, b: string) => `color.from_gradient(${x} + close * 0, 0, 100, ${a}, ${b})`;
    const cases: Array<[string, string]> = [
      [g(50, "#000000", "#010101"), "#000000ff"],
      [g(70, "#000000", "#ffffff"), "#b2b2b2ff"],
      [g(50, "color.new(#ff0000, 80)", "color.new(#0000ff, 20)"), "#3300cc7f"],
      [g(30, "color.new(#ff0000, 100)", "#00ff00"), "#00ff004c"],
      [g(33, "color.new(#123456, 37)", "color.new(#fedcba, 63)"), "#46596c8a"],
    ];
    const src = `//@version=${v}\n${v === "4" ? "study" : "indicator"}("t")\n` +
      cases.map(([e], i) => `plot(close, "c${i}", color = ${e})`).join("\n") + "\n";
    const out = run(src, 2);
    const colourOf = (p: any) => (p.data.at(-1).color ?? p.color).toLowerCase();
    expect(cases.map((_, i) => colourOf(out.find((p) => p.title === `c${i}`)))).toEqual(cases.map(([, c]) => c));
  });
});
