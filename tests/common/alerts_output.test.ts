/**
 * `alerts` and `alertConditions` on the run result, and the live read through
 * the session API (`tick`, `commit`, `currentAlerts`).
 *
 * TradingView: `alertcondition()` declares an alert the user can create from
 * the chart whether or not its condition is ever true; `alert()` triggers only
 * on realtime bars (v4 manual, "Alerts"). Contract: OpenChartingView
 * docs/alerts.md, "Engine output".
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000;
const t0 = 1_700_000_000_000;
const history = Array.from({ length: 10 }, (_, i) => ({
  time: t0 + i * H, open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 1,
}));
const live = { time: t0 + 10 * H, open: 21, high: 23, low: 20, close: 22, volume: 1 };

const decl = (v: string) => (v === "4" ? 'study("t")' : 'indicator("t")');
const start = (src: string, opts: any = {}) => {
  const s = new Session();
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(history, opts);
  expect(r.errors).toEqual([]);
  return { s, r };
};

describe.each(["4", "5", "6"])("alerts output, v%s", (v) => {
  const head = `//@version=${v}\n${decl(v)}\n`;

  it("an alertcondition that is never true is declared, and nothing fired", () => {
    const { r } = start(head + 'alertcondition(close > 1000, title="Never", message="never msg")\nalertcondition(close > 2000, title="Also", message="m2")\nplot(close)');
    expect(r.alertConditions).toEqual([
      { title: "Never", message: "never msg" },
      { title: "Also", message: "m2" },
    ]);
    expect(r.alerts).toEqual([]);
  });

  it("an alertcondition true on bar N records bar, time, title and message; declared once", () => {
    const { r } = start(head + 'alertcondition(bar_index == 4, title="Four", message="bar four")\nplot(close)');
    expect(r.alerts).toEqual([{ bar: 4, time: t0 + 4 * H, title: "Four", message: "bar four" }]);
    expect(r.alertConditions).toEqual([{ title: "Four", message: "bar four" }]);
  });

  // calc_bars_count is an indicator() argument from v5; v4's study() has no such argument.
  it.skipIf(v === "4")("bar is shifted by calc_bars_count like logs", () => {
    const { r } = start(head.replace(/\)\n$/, ', calc_bars_count=5)\n') + 'alertcondition(bar_index == 4, title="Four", message="m")\nplot(close)');
    // the run starts 5 bars into the chart, so its bar 4 is chart bar 9
    expect(r.alerts.map((a: any) => a.bar)).toEqual([9]);
  });

  it("alert() on history fires nothing", () => {
    const { r } = start(head + 'alert("hi")\nplot(close)');
    expect(r.alerts).toEqual([]);
  });

  it("alert() on a realtime tick via the session gives one entry, readable per execution", () => {
    const { s } = start(head + 'alert("hi", alert.freq_all)\nplot(close)', { realtimeFollows: { time: live.time } });
    const d1 = s.tick(live);
    expect(d1.alerts).toEqual([{ bar: 10, time: live.time, title: "", message: "hi", freq: "freq_all" }]);
    // a second tick re-runs the bar after a rollback: one entry, not two
    const d2 = s.tick({ ...live, close: 23 });
    expect(d2.alerts.length).toBe(1);
    expect(s.currentAlerts()).toEqual(d2.alerts);
    expect(s.render().alerts.length).toBe(1);
    // the closing execution is one more execution of the same bar
    const c = s.commit();
    expect(c.barIndex).toBe(10);
    expect(c.alerts.length).toBe(1);
    expect(s.render().alerts.length).toBe(1);
  });

  it("alertcondition true on the live bar shows in the tick's alerts; false ticks show none", () => {
    const { s, r } = start(head + 'alertcondition(close > 21.5, title="Hi", message="m")\nplot(close)', { realtimeFollows: { time: live.time } });
    expect(r.alertConditions).toEqual([{ title: "Hi", message: "m" }]);
    expect(s.tick({ ...live, close: 20 }).alerts).toEqual([]);
    expect(s.tick({ ...live, close: 22 }).alerts.map((a) => a.title)).toEqual(["Hi"]);
    expect(s.tick({ ...live, close: 20 }).alerts).toEqual([]);
    expect(s.render().alerts).toEqual([]);
  });
});
