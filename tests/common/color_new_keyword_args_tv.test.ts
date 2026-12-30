/**
 * `color.new(color = c, transp = t)`: both arguments passed by name.
 *
 * TradingView, BINANCE:BTCUSDT 1h (probes dev-docs/tv-parity/_probes/r3a-2026-12/batch5 p8-b-cnewkw, v4, v5 and v6):
 *   color.new(color = #00c3ff, transp = 40)    -> r 0, g 195, b 255, t 40
 *   color.new(transp = 70, color = color.red)  -> color.red's channels (v4/v5 #FF5252, v6 #F23645), t 70
 *   plot(close, color = color.new(color = cond ? #00c3ff : #ff0062, transp = 0)) draws the chosen colour.
 * The engine named the first parameter `colorStr`, so `color =` was dropped: the colour was na, drawn black.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const bars = Array.from({ length: 6 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: i % 2 ? 101 : 99, volume: 1,
}));

function run(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
  const c: any = s.compile(src);
  if (c.errors.length) throw new Error(JSON.stringify(c.errors));
  const r: any = s.runHistory(bars);
  expect(r.errors).toEqual([]);
  return r;
}

describe("color.new with named arguments", () => {
  it.each([4, 5, 6])("v%i: TradingView's channels and transparency", (v) => {
    const r = run(`//@version=${v}
${v >= 5 ? "indicator" : "study"}("r3a p8 cnewkw v${v}")
c = color.new(color = #00c3ff, transp = 40)
d = color.new(transp = 70, color = color.red)
plot(color.r(c) * 1e6 + color.g(c) * 1e3 + color.b(c), title="c")
plot(color.t(c), title="ct")
plot(color.r(d) * 1e6 + color.g(d) * 1e3 + color.b(d), title="d")
plot(color.t(d), title="dt")
plot(close, color = color.new(color = close > open ? #00c3ff : #ff0062, transp = 0), title="p")
`);
    const at = (t: string) => r.series.find((s: any) => s.title === t).data[5].value;
    expect(at("c")).toBe(195255);
    expect(at("ct")).toBe(40);
    expect(at("d")).toBe(v === 6 ? 242054069 : 255082082);
    expect(at("dt")).toBe(70);
    const p = r.series.find((s: any) => s.title === "p");
    const colourAt = (i: number) => (p.data[i].color ?? p.color).toLowerCase();
    expect(colourAt(1)).toBe("#00c3ffff");
    expect(colourAt(2)).toBe("#ff0062ff");
  });

  // batch5 p8-b-colkw, v4-v6: the other colour functions by keyword.
  it.each([4, 5, 6])("v%i: color.rgb, from_gradient and color.r/g/b/t by keyword", (v) => {
    const r = run(`//@version=${v}
${v >= 5 ? "indicator" : "study"}("r3a p8 colkw v${v}")
a = color.rgb(red = 10, green = 20, blue = 30, transp = 50)
g = color.from_gradient(value = 25, bottom_value = 0, top_value = 100, bottom_color = color.rgb(0, 0, 0), top_color = color.rgb(200, 100, 40))
plot(color.r(color = a) * 1e6 + color.g(color = a) * 1e3 + color.b(color = a), title="a")
plot(color.t(color = a), title="at")
plot(color.r(g) * 1e6 + color.g(g) * 1e3 + color.b(g), title="g")
`);
    const at = (t: string) => r.series.find((s: any) => s.title === t).data[5].value;
    expect(at("a")).toBe(10020030);
    expect(at("at")).toBe(50);
    expect(at("g")).toBe(50025010);
  });
});
