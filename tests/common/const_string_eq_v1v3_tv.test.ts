/**
 * `==` / `!=` between compile-time-constant strings at v1 to v3 (TradingView, BINANCE:BTCUSDT 1h, probes
 * dev-docs/tv-parity/_probes/vprobe-final4-2026-12 r1, r1fix, r2; the three versions identical, v4 to v6 compare by value):
 * a constant built with `+` from constant strings ("cat") is never equal to a plain constant ("plain": a literal, or a name
 * bound to one), whatever the values; `"x" + "a" == "xa"` is false and `!=` true. Two of one kind compare by value, and
 * anything not constant (`input()`, `tostring()`, a parameter, a call result, a `:=`-mutated name) compares by value too.
 * A ternary / `iff` with a literal condition takes the chosen branch's kind. The value of `+` is unchanged.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Session, type Candle } from "../../runtime/v1/session";

const T0 = Date.UTC(2026, 11, 20, 10);
const candles: Candle[] = [0, 1, 2, 3].map(i => ({ time: T0 + i * 3600000, open: 100 + i, high: 110 + i, low: 90 + i, close: 105 + i, volume: 10 }));

function run(version: number, body: string): Record<string, number> {
  const s = new Session();
  s.setChart({ timeframe: "60", symbol: "BINANCE:BTCUSDT", timezone: "Etc/UTC" } as any);
  const c = s.compile(`//@version=${version}\n${version >= 5 ? "indicator" : "study"}("t")\n${body}\n`);
  expect(c.errors).toEqual([]);
  const r = s.runHistory(candles);
  expect(r.errors).toEqual([]);
  return Object.fromEntries(r.series.map(x => [x.title, (x.data.at(-1) as any).value]));
}

/** `defs` then one plot per `[title, expr, v1to3, v4to6]`. */
type Row = [string, string, number, number];
const check = (defs: string, rows: Row[]) => {
  for (const v of [1, 2, 3, 4, 5, 6]) {
    const body = `${defs}\n` + rows.map(([t, e]) => `plot(${e} ? 1 : 0, "${t}")`).join("\n");
    it(`v${v}`, () => {
      expect(run(v, body)).toEqual(Object.fromEntries(rows.map(([t, , a, b]) => [t, v <= 3 ? a : b])));
    });
  }
};

describe("literals and concatenations", () => {
  check("", [
    ["c_lit", `"x" + "a" == "xa"`, 0, 1],
    ["lit_c", `"xa" == "x" + "a"`, 0, 1],
    ["ne_lit", `"x" + "a" != "xa"`, 1, 0],
    ["emp_emp", `"" + "" == ""`, 0, 1],
    ["emp_ne", `"" + "" != ""`, 1, 0],
    ["cat_par", `("x" + "a") == "xa"`, 0, 1],
    ["par2", `(("x")) + "a" == "xa"`, 0, 1],
    ["x3_lit", `"x" + "y" + "z" == "xyz"`, 0, 1],
    ["x3_x_yz", `"x" + "y" + "z" == "x" + "yz"`, 1, 1],
    ["x3_par", `("x" + "y") + "z" == "x" + ("y" + "z")`, 1, 1],
    ["cat_catb", `"x" + "a" == "x" + "b"`, 0, 0],
    ["cat_cat", `"x" + "a" == "x" + "a"`, 1, 1],
    ["ne_cat", `"x" + "a" != "x" + "a"`, 0, 0],
    ["cat_xb", `"x" + "a" == "xb"`, 0, 0],
    ["ne_xb", `"x" + "a" != "xb"`, 1, 1],
    ["cat_e", `"x" + "a" == "xa" + ""`, 1, 1],
    ["lit_lit", `"xa" == "xa"`, 1, 1],
    ["xa_xb", `"xa" == "xb"`, 0, 0],
    ["bool_eq", `("x" + "a" == "xa") == false`, 1, 0],
  ]);
});

describe("names bound once and aliases", () => {
  check(`t = "xa"\nw = "x" + "a"\nw3 = "x" + "a"\np = "x"\nq = "a"\ne = "xa" + ""\nt2 = t\nw2 = w\ncs = "x" + "a" == "xa"`, [
    ["w_t", `w == t`, 0, 1],
    ["t_w", `t == w`, 0, 1],
    ["ne_t", `w != t`, 1, 0],
    ["w_cat", `w == "x" + "a"`, 1, 1],
    ["w_w3", `w == w3`, 1, 1],
    ["w_e", `w == e`, 1, 1],
    ["e_lit", `e == "xa"`, 0, 1],
    ["pq_lit", `p + q == "xa"`, 0, 1],
    ["pq_cat", `p + q == "x" + "a"`, 1, 1],
    ["w_pq", `w == p + q`, 1, 1],
    ["pa_lit", `p + "a" == "xa"`, 0, 1],
    ["t_lit", `t == "xa"`, 1, 1],
    ["t2_cat", `t2 == "x" + "a"`, 0, 1],
    ["t2_lit", `t2 == "xa"`, 1, 1],
    ["w2_lit", `w2 == "xa"`, 0, 1],
    ["w2_w", `w2 == w`, 1, 1],
    ["w2_t2", `w2 == t2`, 0, 1],
    ["cstore", `cs`, 0, 1],
    ["tern_in", `("x" + "a" == "xa" ? "p" : "q") == "p"`, 0, 1],
  ]);
});

describe("ternary and iff with a constant condition", () => {
  check(`b = true\nbi = input(true)\ntm1 = false ? "x" + "a" : "xa"\ntm2 = true ? "xa" : "x" + "b"\ntm3 = b ? "x" + "a" : "xa"\ntm4 = b ? "xa" : "x" + "a"\nti = bi ? "x" + "a" : "b"\ntn = true ? "xa" : "b"\ntc = true ? "x" + "a" : "b"`, [
    ["tm1_lit", `tm1 == "xa"`, 1, 1],
    ["tm1_cat", `tm1 == "x" + "a"`, 0, 1],
    ["tm2_lit", `tm2 == "xa"`, 1, 1],
    ["tm2_cat", `tm2 == "x" + "a"`, 0, 1],
    ["tm3_lit", `tm3 == "xa"`, 0, 1],
    ["tm3_cat", `tm3 == "x" + "a"`, 1, 1],
    ["tm4_lit", `tm4 == "xa"`, 1, 1],
    ["tm4_cat", `tm4 == "x" + "a"`, 0, 1],
    ["ti_lit", `ti == "xa"`, 1, 1],
    ["ti_cat", `ti == "x" + "a"`, 1, 1],
    ["tn_cat", `tn == "x" + "a"`, 0, 1],
    ["tc_lit", `tc == "xa"`, 0, 1],
    ["tc_cat", `tc == "x" + "a"`, 1, 1],
    ["tcat_lit", `"x" + (true ? "a" : "b") == "xa"`, 0, 1],
    ["tcat_cat", `"x" + (true ? "a" : "b") == "x" + "a"`, 1, 1],
  ]);
});

describe("iff", () => {
  // iff is gone at v5; the ternary form is the same expression there.
  const iff = (v: number, c: string, a: string, b: string) => v <= 4 ? `iff(${c}, ${a}, ${b})` : `(${c} ? ${a} : ${b})`;
  {
    for (const v of [1, 2, 3, 4, 5, 6]) {
      it(`v${v}`, () => {
        const body = `iff1 = ${iff(v, "true", `"x" + "a"`, `"b"`)}\niff2 = ${iff(v, "true", `"xa"`, `"b"`)}\n` +
          `plot(iff1 == "xa" ? 1 : 0, "iff1_lit")\nplot(iff1 == "x" + "a" ? 1 : 0, "iff1_cat")\n` +
          `plot(iff2 == "xa" ? 1 : 0, "iff2_lit")\nplot(iff2 == "x" + "a" ? 1 : 0, "iff2_cat")\n` +
          `plot(${iff(v, `"x" + "a" == "xa"`, "1", "0")}, "iff_c")\nplot(${iff(v, `"x" + "a" == "x" + "a"`, "1", "0")}, "iff_cat")`;
        expect(run(v, body)).toEqual(v <= 3
          ? { iff1_lit: 0, iff1_cat: 1, iff2_lit: 1, iff2_cat: 0, iff_c: 0, iff_cat: 1 }
          : { iff1_lit: 1, iff1_cat: 1, iff2_lit: 1, iff2_cat: 1, iff_c: 1, iff_cat: 1 });
      });
    }
  }
});

describe("user functions", () => {
  check(`t = "xa"\nw = "x" + "a"\nfn() => "x" + "a" == "xa"\nfz() => w == t\nf(a) => a\ng() => "x" + "a"\nh(a, b) => a + b\nk(a) => a == "xa"\nm(a) => a + "a"`, [
    ["fn_in", `fn()`, 0, 1],
    ["fz_in", `fz()`, 0, 1],
    ["f_w_lit", `f(w) == "xa"`, 1, 1],
    ["f_cat_lit", `f("x" + "a") == "xa"`, 1, 1],
    ["f_t_cat", `f(t) == "x" + "a"`, 1, 1],
    ["g_lit", `g() == "xa"`, 1, 1],
    ["g_cat", `g() == "x" + "a"`, 1, 1],
    ["g_w", `g() == w`, 1, 1],
    ["h_lit", `h("x", "a") == "xa"`, 1, 1],
    ["k_cat", `k("x" + "a")`, 1, 1],
    ["k_w", `k(w)`, 1, 1],
    ["m_lit", `m("x") == "xa"`, 1, 1],
    ["m_cat", `m("x") == "x" + "a"`, 1, 1],
  ]);
});

describe("not constant: compared by value", () => {
  const ts = (v: number) => v >= 5 ? "str.tostring" : "tostring";
  for (const v of [1, 2, 3, 4, 5, 6]) {
    it(`v${v}`, () => {
      const body = `w = "x" + "a"\nt = "xa"\ni = input("xa")\nix = input("x")\nts = ${ts(v)}(7)\n` +
        `plot(i == "xa" ? 1 : 0, "i_lit")\nplot(i == "x" + "a" ? 1 : 0, "i_cat")\nplot(i == w ? 1 : 0, "i_w")\nplot("x" + "a" == i ? 1 : 0, "cat_i")\n` +
        `plot(ix + "a" == "xa" ? 1 : 0, "ixa_lit")\nplot(ix + "a" == "x" + "a" ? 1 : 0, "ixa_cat")\nplot(ix + "a" == t ? 1 : 0, "ixa_t")\n` +
        `plot(ts + "a" == "7a" ? 1 : 0, "tsa_lit")\nplot(${ts(v)}(7) + "a" == "7" + "a" ? 1 : 0, "tsl_cat")\nplot(${ts(v)}(7) == "" + "7" ? 1 : 0, "ts_cat")\n` +
        `plot(${v >= 4 ? "syminfo.tickerid" : "tickerid"} == "BINANCE:" + "BTCUSDT" ? 1 : 0, "tick_cat")\nplot(${v >= 4 ? "timeframe.period" : "period"} == "6" + "0" ? 1 : 0, "per_cat")`;
      const r = run(v, body);
      for (const [k, x] of Object.entries(r)) expect([k, x]).toEqual([k, 1]);
    });
  }

  for (const v of [2, 3, 4, 5, 6]) {
    it(`v${v}: a name reassigned with := compares by value`, () => {
      const body = `mv = "xa"\nmv := "xa"\nmc = "x" + "a"\nmc := "x" + "a"\n` +
        `plot(mv == "x" + "a" ? 1 : 0, "mv_cat")\nplot(mv == "xa" ? 1 : 0, "mv_lit")\nplot(mc == "xa" ? 1 : 0, "mc_lit")\nplot(mc == "x" + "a" ? 1 : 0, "mc_cat")`;
      expect(run(v, body)).toEqual({ mv_cat: 1, mv_lit: 1, mc_lit: 1, mc_cat: 1 });
    });
  }

  for (const v of [1, 2, 3]) {
    it(`v${v}: a same-named string in another block never counts, and the value of + is unchanged`, () => {
      const body = `w = "x" + "a"\nplot(w == "x" + "a" ? 1 : 0, "same")\nplot("x" + "a" == "xa" ? 1 : 0, "diff")\n` +
        `s = "x" + "a" + "b"\nplot(s == "xab" ? 1 : 0, "cat3_lit")\nplot(security("BINANCE:" + "BTCUSDT", period, close) == close ? 1 : 0, "sec")`;
      expect(run(v, body)).toEqual({ same: 1, diff: 0, cat3_lit: 0, sec: 1 });
    });
  }
});

// TradingView's captures of the probe sources: the engine's last-bar plot values against the capture's.
const probes = process.env.PINE_PROBES ?? resolve(__dirname, "../../dev-docs/tv-parity/_probes");
const root = resolve(probes, "vprobe-final4-2026-12");
describe("TradingView probe captures (vprobe-final4-2026-12)", () => {
  if (!existsSync(root)) { it.skip("needs the local dev-docs probe captures (PINE_PROBES)", () => {}); return; }
  const caps: Array<{ out: string; dir: string; src: string; version: number }> = [];
  const add = (out: string, dir: string, srcDir: string) => {
    const full = resolve(root, out, dir);
    const m = /^\d+_([A-D])_v(\d)$/.exec(dir);
    if (!m || !existsSync(`${full}/data.csv`)) return;
    caps.push({ out: `${out}/${dir}`, dir: full, src: resolve(root, srcDir, `${m[1]}_v${m[2]}.pine`), version: Number(m[2]) });
  };
  for (const d of readdirSync(resolve(root, "r1-out"))) if (!/^1[0-2]_B_v/.test(d)) add("r1-out", d, "r1");
  for (const d of readdirSync(resolve(root, "r2-out"))) add("r2-out", d, /^0[1-3]_/.test(d) ? "r1fix" : "r2");

  const csv = (p: string) => readFileSync(p, "utf8").trim().split(/\r?\n/).map(l => l.split(","));
  for (const c of caps) {
    it(`${c.out}: every plot matches TradingView`, () => {
      const ohlcv = csv(`${c.dir}/ohlcv.csv`).slice(1).map(r => ({ time: Number(r[0]) * 1000, open: Number(r[2]), high: Number(r[3]), low: Number(r[4]), close: Number(r[5]), volume: Number(r[6]) }));
      const s = new Session();
      s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", timezone: "Etc/UTC" } as any);
      const comp = s.compile(readFileSync(c.src, "utf8"));
      expect(comp.errors).toEqual([]);
      const r = s.runHistory(ohlcv);
      const [head, ...data] = csv(`${c.dir}/data.csv`);
      const last = data[data.length - 1];
      const tv: Record<string, number> = {};
      head.forEach((h, i) => { if (i >= 7) tv[h] = Number(last[i]); });
      const mine = Object.fromEntries(r.series.map(x => [x.title, (x.data.at(-1) as any).value]));
      for (const [title, value] of Object.entries(tv)) {
        // `ok` plots close: the capture's last bar was live, so its close differs from the data.csv/ohlcv.csv taken at another tick.
        if (title === "plot_0" || title === "ok") continue;
        expect([title, mine[title]]).toEqual([title, value]);
      }
    });
  }
});
