/**
 * A symbol input's default that already has an exchange is replaced too, when TradingView has a feed for
 * it the account reads: `NASDAQ:AAPL` -> `BATS:AAPL`, `NSE:NIFTY` -> `NSE_DLY:NIFTY`; others (`TVC:DXY`,
 * `OANDA:XAUUSD`, `BINANCE:ETHUSDT`) stay as written. A literal in the request keeps its exchange
 * (runtime/v1/symbolSearch.ts, PREFIXED).
 *
 * TradingView probes r4e10-2026-12 (the logs, labels and plots below are theirs):
 *   j1_in_v6 / j2_in_v5 (BINANCE:BTCUSDT 1h), k1 (NSE:NIFTY chart), k2 (NASDAQ:AAPL chart):
 *     `s = input.symbol("NASDAQ:AAPL")`, `request.security(s, "D", syminfo.tickerid + "|" + syminfo.prefix +
 *     "|" + syminfo.ticker)` logs `NASDAQ:AAPL => BATS:AAPL => BATS:AAPL|BATS|AAPL`, the same in each run;
 *     k3 (j1 again, later) sent the same inputs in create_study, as did h1 hours before;
 *   h2_lit_v6: `request.security("NASDAQ:AAPL", ...)` logs `NASDAQ:AAPL|NASDAQ|AAPL`;
 *   j3_in_v4: `input("NASDAQ:AAPL", type = input.symbol)` reads `BATS:AAPL`;
 *   l_eq_v1..v3: `input("NASDAQ:AAPL", type = symbol) == "BATS:AAPL"` is true.
 * The tables are opt-in (Session.setTradingViewSymbols); without them every default stays as written.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { tvSymbolSearch } from "../../runtime/v1/symbolSearch";

const DAY = 86400e3;
const bars = Array.from({ length: 5 }, (_, i) => ({ time: Date.UTC(2026, 11, 1) + i * DAY, open: 1, high: 2, low: 0.5, close: 1, volume: 1 }));

// written default, what TradingView's input reads, its syminfo.prefix and syminfo.ticker (probe j1_in_v6)
const TV: Array<[string, string, string, string]> = [
    ["AMEX:SPY", "BATS:SPY", "BATS", "SPY"],
    ["NASDAQ:AAPL", "BATS:AAPL", "BATS", "AAPL"],
    ["NYSE:ORCL", "BATS:ORCL", "BATS", "ORCL"],
    ["CME_MINI:ES1!", "CME_MINI_DL:ES1!", "CME_MINI_DL", "ES1!"],
    ["NSE:NIFTY", "NSE_DLY:NIFTY", "NSE_DLY", "NIFTY"],
    ["CBOE:VIX", "CBOE_DLY:VIX", "CBOE_DLY", "VIX"],
    ["SP:SPX", "SP_DLY:SPX", "SP_DLY", "SPX"],
    ["COMEX:GC1!", "COMEX_DL:GC1!", "COMEX_DL", "GC1!"],
    ["NASDAQ:NDX", "NASDAQ_DLY:NDX", "NASDAQ_DLY", "NDX"],
    ["EUREX:FDAX1!", "EUREX_DLY:FDAX1!", "EUREX_DLY", "FDAX1!"],
    ["INDEX:BTCUSD", "CRYPTO:BTCUSD", "CRYPTO", "BTCUSD"],
    ["BIST:THYAO", "BIST_DLY:THYAO", "BIST_DLY", "THYAO"],
    ["TWSE:TAIEX", "TWSE_DLY:IX0001", "TWSE_DLY", "IX0001"],
    ["CAPITALCOM:US100", "CAPITALCOM:NAS100", "CAPITALCOM", "NAS100"],
    ["CBOE:SPX", "TVC:SPX", "TVC", "SPX"],
    ["OANDA:XAUUSD", "OANDA:XAUUSD", "OANDA", "XAUUSD"],
    ["TVC:DXY", "TVC:DXY", "TVC", "DXY"],
    ["BINANCE:ETHUSDT", "BINANCE:ETHUSDT", "BINANCE", "ETHUSDT"],
];

function session(chart = "BINANCE:BTCUSDT") {
    const s = new Session();
    s.setChart({ symbol: chart, timeframe: "D", session: "24x7", timezone: "Etc/UTC" } as any);
    s.setTradingViewSymbols(true);
    return s;
}

function run(s: Session, src: string) {
    const c: any = s.compile(src);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    return { c, r };
}

const EXPR = `syminfo.tickerid + "|" + syminfo.prefix + "|" + syminfo.ticker`;

describe.each([5, 6])("input.symbol default with an exchange, v%i (probes j2_in_v5, j1_in_v6)", (v) => {
    const src = [`//@version=${v}`, `indicator("t")`,
        ...TV.flatMap(([w], i) => [`s${i} = input.symbol("${w}", "s${i}")`, `r${i} = request.security(s${i}, "D", ${EXPR}, ignore_invalid_symbol = true)`]),
        `if barstate.islast`, ...TV.map(([w], i) => `    log.info("${w} => " + s${i} + " => " + r${i})`)].join("\n") + "\n";
    it.each(["BINANCE:BTCUSDT", "NSE:NIFTY", "NASDAQ:AAPL"])("reads TradingView's replacement on a %s chart (j1, k1, k2)", (chart) => {
        const s = session(chart);
        for (const [, full] of TV) s.provideData(full, "D", bars);
        const { r, c } = run(s, src);
        // A default equal to the chart's own symbol names the chart: TradingView's chart there IS the replacement
        // (r4rev-2026-12 aN, aA, v5 and v6: on NSE:NIFTY syminfo.tickerid is NSE_DLY:NIFTY and the input reads it;
        // on NASDAQ:AAPL both are BATS:AAPL), so the engine keeps the chart's name for it and serves the chart's bars.
        const want = (w: string, full: string) => (w === chart ? w : full);
        expect(r.logs.map((l: any) => l.message)).toEqual(TV.map(([w, full, pre, tk]) =>
            w === chart ? `${w} => ${w} => ${w}|${w.split(":")[0]}|${w.split(":")[1]}` : `${w} => ${full} => ${full}|${pre}|${tk}`));
        expect(c.inputs.map((i: any) => i.default)).toEqual(TV.map(([w, full]) => want(w, full)));
        expect(r.warnings).toEqual([]);
    });
    it("a literal in the request keeps its exchange (h2_lit_v6)", () => {
        const lit = [`//@version=${v}`, `indicator("t")`,
            ...TV.map(([w], i) => `r${i} = request.security("${w}", "D", ${EXPR}, ignore_invalid_symbol = true)`),
            `if barstate.islast`, ...TV.map(([w], i) => `    log.info(r${i})`)].join("\n") + "\n";
        const s = session();
        for (const [w] of TV) s.provideData(w, "D", bars);
        const { r } = run(s, lit);
        expect(r.logs.map((l: any) => l.message)).toEqual(TV.map(([w]) => `${w}|${w.split(":")[0]}|${w.split(":")[1]}`));
    });
    it("data supplied under the written name is still found", () => {
        const s = session();
        s.provideData("NASDAQ:AAPL", "D", bars.map((b) => ({ ...b, close: 343.63 })));
        const one = `//@version=${v}\nindicator("t")\ns = input.symbol("NASDAQ:AAPL", "s")\nplot(request.security(s, "D", close), "c")\n`;
        const { r } = run(s, one);
        expect(r.series.find((p: any) => p.title === "c").data.map((d: any) => d?.value)).toEqual([343.63, 343.63, 343.63, 343.63, 343.63]);
        expect(r.warnings).toEqual([]);
    });
    it("a host resolver gets the bare defaults only; ones with an exchange follow the tables", () => {
        const s = session();
        const seen: string[] = [];
        s.setSymbolResolver((x) => { seen.push(x); return undefined; });
        const one = `//@version=${v}\nindicator("t")\na = input.symbol("NASDAQ:AAPL", "a")\nb = input.symbol("NSE:NIFTY", "b")\nif barstate.islast\n    log.info(a + "|" + b)\n`;
        expect(run(s, one).r.logs[0].message).toBe("BATS:AAPL|NSE_DLY:NIFTY");
        expect(seen).toEqual([]);
        s.setTradingViewSymbols(false);
        expect(run(s, one).r.logs[0].message).toBe("NASDAQ:AAPL|NSE:NIFTY");
    });
});

describe("input(type = input.symbol) default with an exchange, v4 (probe j3_in_v4)", () => {
    it("reads TradingView's replacement", () => {
        const src = `//@version=4\nstudy("t")\n` + TV.map(([w], i) => `s${i} = input("${w}", "s${i}", type=input.symbol)`).join("\n") +
            `\nif barstate.islast\n    label.new(bar_index, close, ${TV.map(([w], i) => `"${w} => " + s${i}`).join(` + "\\n" + `)})\n`;
        const { r } = run(session(), src);
        expect(r.drawings.filter((d: any) => d.kind === "label").at(-1).props.text).toBe(TV.map(([w, full]) => `${w} => ${full}`).join("\n"));
    });
});

describe.each([1, 2, 3])("input(type = symbol) default with an exchange, v%i (probe l_eq_v%i)", (v) => {
    it("holds TradingView's replacement (1), or the written name where it is kept (2)", () => {
        const head = v === 1 ? "" : `//@version=${v}\n`;
        const src = head + `study("t")\n` + TV.map(([w, full], i) =>
            `s${i} = input("${w}", "s${i}", type=symbol)\nplot(s${i} == "${full}" ? 1 : s${i} == "${w}" ? 2 : 0, "q${i}")`).join("\n") + "\n";
        const { r } = run(session(), src);
        const got = TV.map((_, i) => r.series.find((p: any) => p.title === `q${i}`).data.at(-1)?.value);
        // TradingView: 1 for every row (a kept default equals its own replacement, so the first test is true too).
        expect(got).toEqual(TV.map(() => 1));
    });
});

describe("the prefixed table", () => {
    it("answers the probed replacements and nothing for a kept default", () => {
        for (const [w, full] of TV) expect(tvSymbolSearch(w)).toBe(w === full ? undefined : full);
    });
});
