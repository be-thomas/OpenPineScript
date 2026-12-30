/**
 * A symbol input's bare default is read as TradingView's symbol search top hit, in every Pine version;
 * a bare literal written into the request is not (runtime/v1/symbolSearch.ts). The table is opt-in
 * (Session.setTradingViewSymbols, the CLI's --tradingview-symbols); without it a default stays as written.
 *
 * TradingView probes r4e10-2026-12, BINANCE:BTCUSDT 1h (the logs, labels and plots below are theirs):
 *   c1_in_v5 / a*_in_v6: `s = input.symbol("SPY")`, `request.security(s, "D", syminfo.tickerid + "|" +
 *     syminfo.prefix + "|" + syminfo.ticker)` logs `SPY => BATS:SPY => BATS:SPY|BATS|SPY`;
 *   c2_lit_v5 / b*_lit_v6: `request.security("SPY", "D", ...)` logs `SPY||SPY`;
 *   d1_in_v4: `input("SPY", type = input.symbol)` reads `BATS:SPY`; d2_lit_v4 keeps the literal;
 *   c5_in_v1..v3 / c5_lit_v1: `security(s, "D", volume)` for an input "BTCUSD" is CRYPTO:BTCUSD's
 *     volume (6.96e9 USD), for the literal "BTCUSD" another series' (1026 BTC).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";
import { tvSymbolSearch } from "../../runtime/v1/symbolSearch";

const DAY = 86400e3;
const bars = Array.from({ length: 5 }, (_, i) => ({ time: Date.UTC(2026, 11, 1) + i * DAY, open: 1, high: 2, low: 0.5, close: 1, volume: 1 }));
const daily = (v: number) => bars.map((b) => ({ ...b, close: v, volume: v }));

// What TradingView answered for these defaults (probe logs c1_in_v5, a*_in_v6, d1_in_v4).
const TV: Array<[string, string, string, string]> = [
    ["SPY", "BATS:SPY", "BATS", "SPY"],
    ["AAPL", "BATS:AAPL", "BATS", "AAPL"],
    ["ES1!", "CME_MINI_DL:ES1!", "CME_MINI_DL", "ES1!"],
    ["NQ1!", "CME_MINI_DL:NQ1!", "CME_MINI_DL", "NQ1!"],
    ["SPX", "SP_DLY:SPX", "SP_DLY", "SPX"],
    ["VIX", "TVC:VIX", "TVC", "VIX"],
    ["BTCUSD", "CRYPTO:BTCUSD", "CRYPTO", "BTCUSD"],
    ["BTCUSDTPERP", "OKX:BTCUSDT.P", "OKX", "BTCUSDT.P"],
    ["XAUUSD", "FX_IDC:XAUUSD", "FX_IDC", "XAUUSD"],
    ["EURUSD", "FX_IDC:EURUSD", "FX_IDC", "EURUSD"],
    ["US10Y", "TVC:US10Y", "TVC", "US10Y"],
    ["QQQ", "BATS:QQQ", "BATS", "QQQ"],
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

describe.each([5, 6])("input.symbol bare default, v%i", (v) => {
    const inSrc = [`//@version=${v}`, `indicator("t")`,
        ...TV.flatMap(([b], i) => [`s${i} = input.symbol("${b}", "s${i}")`, `r${i} = request.security(s${i}, "D", ${EXPR}, ignore_invalid_symbol = true)`]),
        `if barstate.islast`, ...TV.map(([b], i) => `    log.info("${b} => " + s${i} + " => " + r${i})`)].join("\n") + "\n";
    const litSrc = [`//@version=${v}`, `indicator("t")`,
        ...TV.map(([b], i) => `r${i} = request.security("${b}", "D", ${EXPR}, ignore_invalid_symbol = true)`),
        `if barstate.islast`, ...TV.map(([b], i) => `    log.info("${b} => " + r${i})`)].join("\n") + "\n";

    it("reads the search's hit; a request of it has that tickerid, prefix and ticker", () => {
        const s = session();
        for (const [, full] of TV) s.provideData(full, "D", daily(1));
        const { c, r } = run(s, inSrc);
        expect(r.logs.map((l: any) => l.message)).toEqual(TV.map(([b, full, pre, tk]) => `${b} => ${full} => ${full}|${pre}|${tk}`));
        // The settings dialog shows it too, as TradingView's does.
        expect(c.inputs.map((i: any) => i.default)).toEqual(TV.map(([, full]) => full));
        expect(r.warnings).toEqual([]);
    });

    it("a literal in the request stays as written: tickerid bare, prefix empty", () => {
        const s = session();
        for (const [b] of TV) s.provideData(b, "D", daily(1));
        const { r } = run(s, litSrc);
        expect(r.logs.map((l: any) => l.message)).toEqual(TV.map(([b]) => `${b} => ${b}||${b}`));
    });

    it("the same on a BYBIT chart", () => {
        const s = session("BYBIT:BTCUSDT");
        for (const [, full] of TV) s.provideData(full, "D", daily(1));
        expect(run(s, inSrc).r.logs[0].message).toBe("SPY => BATS:SPY => BATS:SPY|BATS|SPY");
    });

    it("data supplied under the name the script wrote is still found", () => {
        const s = session();
        s.provideData("SPY", "D", daily(7));
        const src = `//@version=${v}\nindicator("t")\ns = input.symbol("SPY", "s")\nplot(request.security(s, "D", close), "c")\n`;
        const { r } = run(s, src);
        expect(r.series.find((p: any) => p.title === "c").data.map((d: any) => d?.value)).toEqual([7, 7, 7, 7, 7]);
        expect(r.warnings).toEqual([]);
    });

    it("an empty, qualified or unknown default is kept; a host resolver replaces the table", () => {
        const src = `//@version=${v}\nindicator("t")\na = input.symbol("", "a")\nb = input.symbol("COINBASE:BTCUSD", "b")\nc = input.symbol("NOSUCHSYMBOLXYZ", "c")\nd = input.symbol("SPY", "d")\nif barstate.islast\n    log.info(a + "|" + b + "|" + c + "|" + d)\n`;
        expect(run(session(), src).r.logs[0].message).toBe("|COINBASE:BTCUSD|NOSUCHSYMBOLXYZ|BATS:SPY");
        const s = session();
        s.setSymbolResolver((bare) => bare === "SPY" ? "AMEX:SPY" : undefined);
        expect(run(s, src).r.logs[0].message).toBe("|COINBASE:BTCUSD|NOSUCHSYMBOLXYZ|AMEX:SPY");
        s.setSymbolResolver(() => undefined);
        expect(run(s, src).r.logs[0].message).toBe("|COINBASE:BTCUSD|NOSUCHSYMBOLXYZ|SPY");
        s.setSymbolResolver(undefined);
        expect(run(s, src).r.logs[0].message).toBe("|COINBASE:BTCUSD|NOSUCHSYMBOLXYZ|BATS:SPY");
    });
});

describe.each([5, 6])("a request nested in a request of the input, v%i (probe i1_nested_v%i)", (v) => {
    it("reads the same hit inside the requested context", () => {
        const src = `//@version=${v}\nindicator("t")\ns = input.symbol("SPY", "s")\nf() => request.security(s, "D", syminfo.tickerid + "|" + syminfo.prefix)\nr = request.security(s, "D", syminfo.tickerid + " >> " + f())\nif barstate.islast\n    log.info("nested => " + s + " => " + r)\n`;
        const s = session();
        s.provideData("BATS:SPY", "D", daily(1));
        const { r } = run(s, src);
        // TradingView: nested => BATS:SPY => BATS:SPY >> BATS:SPY|BATS|740.23
        expect(r.logs[0].message).toBe("nested => BATS:SPY => BATS:SPY >> BATS:SPY|BATS");
        expect(r.warnings).toEqual([]);
    });
});

describe("input(type = input.symbol) bare default, v4 (probe d1_in_v4 / d2_lit_v4)", () => {
    it("reads the search's hit; the literal is kept", () => {
        const src = `//@version=4\nstudy("t")\n` + TV.map(([b], i) => `s${i} = input("${b}", "s${i}", type=input.symbol)`).join("\n") +
            `\nif barstate.islast\n    label.new(bar_index, close, ${TV.map(([b], i) => `"${b} => " + s${i}`).join(` + "\\n" + `)})\n`;
        const { r } = run(session(), src);
        expect(r.drawings.filter((d: any) => d.kind === "label").at(-1).props.text).toBe(TV.map(([b, full]) => `${b} => ${full}`).join("\n"));
    });
});

describe.each([1, 2, 3])("input(type = symbol) bare default, v%i (probe c5_in_v%i / c5_lit_v1)", (v) => {
    it("requests the search's hit; the literal requests the symbol as written", () => {
        const head = v === 1 ? "" : `//@version=${v}\n`;
        const src = `${head}study("t")\ns = input("BTCUSD", "s", type=symbol)\nplot(security(s, "D", volume), "in")\nplot(security("BTCUSD", "D", volume), "lit")\nplot(s == "CRYPTO:BTCUSD" ? 1 : 0, "pref")\n`;
        const s = session();
        s.provideData("CRYPTO:BTCUSD", "D", daily(6961190027));
        s.provideData("BTCUSD", "D", daily(1026));
        const { r } = run(s, src);
        const col = (t: string) => r.series.find((p: any) => p.title === t).data.map((d: any) => d?.value);
        expect(col("in")).toEqual([6961190027, 6961190027, 6961190027, 6961190027, 6961190027]);
        expect(col("lit")).toEqual([1026, 1026, 1026, 1026, 1026]);
        expect(col("pref")).toEqual([1, 1, 1, 1, 1]);
    });
});

describe("the table", () => {
    it("maps the measured bare symbols to EXCHANGE:SYMBOL; nothing else answers", () => {
        for (const [b, full] of TV) expect(tvSymbolSearch(b)).toBe(full);
        expect(tvSymbolSearch("toString")).toBeUndefined();
        expect(tvSymbolSearch("NASDAQ:toString")).toBeUndefined();
        expect(tvSymbolSearch("TVC:DXY")).toBeUndefined();
    });
});
