/**
 * The value of a `while` loop, and of a loop left by `break` or `continue` (TradingView, v3 to v6, 2316 to 2320
 * bars each; probes dev-docs/tv-parity/_probes/vprobe-trades2-2026-12/loops, captures b1-out/{20_v5,21_v6}_whileif,
 * b2-out/{04_v5,05_v6}_whileval, {06_v5,07_v6}_whileasg, {08_v3,09_v4}_forbreak):
 *  - a `while` is an expression with the same value rule as `for`: the last statement of the last COMPLETED
 *    iteration; an untaken trailing `if` makes it na (false for a bool). `r = while ...` compiles (v5, v6);
 *  - an iteration left by `break` or `continue` does not change the value: it stays the previous completed
 *    iteration's, na when there was none.
 * Before: a `while` had no value at all (na, bool false) and `r = while ...` did not parse; `break` and
 * `continue` reset the value to na.
 */
import { describe, it, expect } from "vitest";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 0, 1);
// a deterministic up/down pattern with runs of every length
const pattern = [1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1];
const candles: Candle[] = pattern.map((u, i) => ({ time: T0 + i * 3600000, open: 100, high: 102, low: 98, close: u ? 101 : 99, volume: 1 }));
const up = pattern.map(Boolean);
const na = (x: number | undefined) => x === undefined || Number.isNaN(x);

function plots(version: number, defs: string, titles: string[]): Record<string, Array<number | undefined>> {
  const head = version >= 5 ? `//@version=${version}\nindicator("t", overlay = false)` : `//@version=${version}\nstudy("t", overlay = false)`;
  const s = new Session();
  const c = s.compile(`${head}\nup = close > open\n${defs}`);
  expect(c.errors).toEqual([]);
  const r: any = s.runHistory(candles);
  expect(r.errors).toEqual([]);
  const out: Record<string, Array<number | undefined>> = {};
  for (const t of titles) out[t] = r.series.find((x: any) => x.title === t).data.map((d: any) => d?.value);
  return out;
}

const FOR_BREAK = `fb(x) =>
    for i = 1 to 3
        if x[i - 1]
            break
        if x[i]
            50 + i
plot(fb(up), "fb")
`;

/** up0 ? na : up1 ? 51 : up2 ? 52 : up3 ? 53 : na, with upK the K-th bar back */
function expectBreakTable(got: Array<number | undefined>) {
  for (let i = 3; i < up.length; i++) {
    const u = (k: number) => up[i - k];
    const want = u(0) ? undefined : u(1) ? 51 : u(2) ? 52 : u(3) ? 53 : undefined;
    if (want === undefined) expect(na(got[i]), `bar ${i}`).toBe(true); else expect(got[i], `bar ${i}`).toBe(want);
  }
}

describe("break leaves the value as the previous completed iteration's, na when there is none", () => {
  for (const v of [3, 4, 5, 6]) {
    it(`v${v}: for ... break`, () => {
      expectBreakTable(plots(v, FOR_BREAK, ["fb"]).fb);
    });
  }
});

describe("a while loop has a value like a for loop, v5 and v6", () => {
  const defs = `f1() =>
    i = 0
    while i < 3
        i += 1
        i * 10
f3() =>
    k = 0
    while k < 4
        k += 1
f5(x) =>
    m = 0
    while m < 3
        m += 1
        if x[m - 1]
            continue
        m + 200
w1(x) =>
    i = 0
    while i <= 2
        i += 1
        if x[i - 1]
            i
w2(x) =>
    r = false
    i = 0
    while i <= 2
        i += 1
        if x[i - 1] == true
            r = true
w3(x) =>
    i = 0
    while i <= 2
        i += 1
        if x[i - 1]
            10 + i
        else if x[i]
            20 + i
w4(x) =>
    s = 0
    while s < 3
        s += 1
        if x[s - 1]
            100 + s
w5(x) =>
    i = 0
    while i <= 2
        i += 1
        if x[i - 1]
            break
        if x[i]
            50 + i
plot(f1(), "f1")
plot(f3(), "f3")
plot(f5(up), "f5")
plot(w1(up), "w1")
plot(w2(up) ? 1 : 0, "w2")
plot(w3(up), "w3")
plot(w4(up), "w4")
plot(w5(up), "w5")
`;
  for (const v of [5, 6]) {
    it(`v${v}: the last statement of the last completed iteration`, () => {
      const p = plots(v, defs, ["f1", "f3", "f5", "w1", "w2", "w3", "w4", "w5"]);
      for (let i = 3; i < up.length; i++) {
        const u = (k: number) => up[i - k];
        expect(p.f1[i], `f1 bar ${i}`).toBe(30);
        expect(p.f3[i], `f3 bar ${i}`).toBe(4);
        // `continue` keeps the previous iteration's value: 203 unless up2 (202 unless up1 (201 unless up0 (na)))
        const f5 = !u(2) ? 203 : !u(1) ? 202 : !u(0) ? 201 : undefined;
        if (f5 === undefined) expect(na(p.f5[i]), `f5 bar ${i}`).toBe(true); else expect(p.f5[i], `f5 bar ${i}`).toBe(f5);
        // the untaken trailing `if` of the last iteration is na (false for a bool), as in a `for`
        if (u(2)) expect(p.w1[i], `w1 bar ${i}`).toBe(3); else expect(na(p.w1[i]), `w1 bar ${i}`).toBe(true);
        expect(p.w2[i], `w2 bar ${i}`).toBe(u(2) ? 1 : 0);
        if (u(2)) expect(p.w3[i], `w3 bar ${i}`).toBe(13); else if (u(3)) expect(p.w3[i], `w3 bar ${i}`).toBe(23); else expect(na(p.w3[i]), `w3 bar ${i}`).toBe(true);
        if (u(2)) expect(p.w4[i], `w4 bar ${i}`).toBe(103); else expect(na(p.w4[i]), `w4 bar ${i}`).toBe(true);
      }
      expectBreakTable(p.w5);
    });

    it(`v${v}: r = while ... binds the value`, () => {
      const p = plots(v, `f2() =>
    j = 0
    r = while j < 2
        j += 1
        j + 100
    r
plot(f2(), "f2")
`, ["f2"]);
      for (let i = 1; i < up.length; i++) expect(p.f2[i], `bar ${i}`).toBe(102);
    });
  }

  it("a while with no completed iteration is na, and a nested statement-while still runs", () => {
    const p = plots(5, `f(x) =>
    i = 5
    while i < 3
        i += 1
        i
g() =>
    total = 0
    for k = 0 to 2
        j = 0
        while j < 3
            j += 1
            total += 1
    total
plot(f(up), "f")
plot(g(), "g")
`, ["f", "g"]);
    expect(na(p.f[5])).toBe(true);
    expect(p.g[5]).toBe(9);
  });
});
