/**
 * `na` in the `timezone` slot of `time()` / `time_close()`: not a bar offset. Expected behaviour from TradingView
 * probes _probes/fx12r-2026-12/D, E (time) and F (time_close), BINANCE:BTCUSDT 1h, v5 and v6. Synthetic scripts only.
 *
 *  - time(timeframe.period, "", na) and time("240", "0930-1600", na) raise RE10134 on bar 0 in v5 and v6:
 *    Incorrect value of the `session` parameter in the `time()` function: "<session>".
 *  - time("240", "", na, 1) raises the same in v6; in v5 it equals time("240", "", 1) on all 1,372 bars.
 *  - time_close: the same, naming `time_close()`.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600e3;
const T0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 48 }, (_, i) => ({
  time: T0 + i * H, open: 100 + i, high: 110 + i, low: 90 + i, close: 100 + (i % 9), volume: 1000,
}));

function exec(src: string): any {
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", mintick: 0.01, timezone: "Etc/UTC", session: "24x7" } as any);
  const c: any = s.compile(src);
  expect(c.errors ?? []).toEqual([]);
  return s.runHistory(bars);
}
const col = (r: any, title: string): number[] => r.series.find((p: any) => p.title === title).data.map((d: any) => d?.value ?? NaN);
const script = (v: number, body: string) => `//@version=${v}\nindicator("t")\n${body}\n`;

describe("time() with na as the timezone (TradingView fx12r-2026-12 D/E/F)", () => {
  const errs: [number, string, string][] = [
    [5, 'plot(time(timeframe.period, "", na))', "Incorrect value of the `session` parameter in the `time()` function: \"\"."],
    [6, 'plot(time(timeframe.period, "", na))', "Incorrect value of the `session` parameter in the `time()` function: \"\"."],
    [5, 'plot(time("240", "0930-1600", na))', "Incorrect value of the `session` parameter in the `time()` function: \"0930-1600\"."],
    [6, 'plot(time("240", "0930-1600", na))', "Incorrect value of the `session` parameter in the `time()` function: \"0930-1600\"."],
    [6, 'plot(time("240", "", na, 1))', "Incorrect value of the `session` parameter in the `time()` function: \"\"."],
    [6, 'plot(time_close("240", "", na, 1))', "Incorrect value of the `session` parameter in the `time_close()` function: \"\"."],
    [6, 'plot(time_close(timeframe.period, "", na))', "Incorrect value of the `session` parameter in the `time_close()` function: \"\"."],
    [5, 'plot(time_close(timeframe.period, "", na))', "Incorrect value of the `session` parameter in the `time_close()` function: \"\"."],
  ];
  for (const [v, body, msg] of errs) {
    it(`v${v} ${body} raises RE10134 on bar 0`, () => {
      const r = exec(script(v, body));
      expect(r.errors?.length).toBe(1);
      expect(r.errors[0].message).toBe(msg);
      expect(r.errors[0].bar ?? 0).toBe(0);
    });
  }

  it('v5 time("240", "", na, 1) equals time("240", "", 1)', () => {
    const r = exec(script(5, 'plot(time("240", "", na, 1), "x")\nplot(time("240", "", 1), "ref")'));
    expect(r.errors ?? []).toEqual([]);
    const x = col(r, "x"), ref = col(r, "ref");
    expect(x).toEqual(ref);
    // The 4h period holding the previous bar: bar 1 is in the 00:00 period, bar 4 (04:00) still reads 00:00.
    expect(x[1]).toBe(T0);
    expect(x[4]).toBe(T0);
    expect(x[5]).toBe(T0 + 4 * H);
  });

  it('v5 time_close("240", "", na, 1) equals time_close("240", "", 1)', () => {
    const r = exec(script(5, 'plot(time_close("240", "", na, 1), "x")\nplot(time_close("240", "", 1), "ref")'));
    expect(r.errors ?? []).toEqual([]);
    expect(col(r, "x")).toEqual(col(r, "ref"));
  });
});
