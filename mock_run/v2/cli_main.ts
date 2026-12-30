/**
 * mock_run/v2/cli_main.ts - the body of the OpenPineScript v2 CLI.
 *
 * run.ts is the entry point that calls `main` and `onFatal` below. The code lives here, apart from
 * the entry point, so the docs site can bundle it with `fs`, `path`, `process` and `console` swapped
 * for browser stand-ins and run the very same code in a Web Worker (site/src/sim.js).
 *
 * Usage:
 *   openpinescript <script.pine> --data <data.csv> [flags]
 *   npx openpinescript <script.pine> --data <data.csv> [flags]
 *   (from a source checkout: npm run opsv2 -- <script.pine> --data <data.csv> [flags])
 *
 * Output flags:
 *   --out-dir <dir>        Write chart.csv, trades.csv, and summary.json to <dir>
 *   --out-chart <file>     Write chart + plots as CSV
 *   --out-trades <file>    Write trade log as CSV (strategy scripts only)
 *   --out-summary <file>   Write performance summary as JSON
 *
 * Comparison flags (validate against TradingView exports):
 *   --compare-dir <dir>    Directory containing chart_data.csv, trades.csv, summary.json
 *   --compare-chart <file> Compare chart/indicator data against this TV export
 *   --compare-trades <file>Compare trade log against this TV export
 *   --compare-summary <file> Compare summary against this TV export
 *   --tolerance <float>    Floating-point epsilon for comparisons (default: 0.0001)
 *
 * Input overrides:
 *   --input <key=value>    Override a Pine Script input (e.g. --input input_0=20)
 *                          Repeat for multiple inputs. Run once to see available IDs.
 *
 * Debug:
 *   --tradingview-symbols  Read symbol input defaults as TradingView renames them (see Session.setTradingViewSymbols)
 *   --show-transpiled      Print the compiled JavaScript before running
 *   --dry-run              Run one bar only, emit inputs JSON, then exit
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { Context } from "../../runtime/v1/context";
import { compile } from "../../runtime/v1";
import { compileScript } from "../../transpiler/common";
import type { PineVersion } from "../../transpiler/common/version";
import { DEFAULT_PROFILE } from "../../transpiler/common/profiles";
import { runComparison } from "../../utils/v2/comparison_engine";
import { buildPerformance } from "../../runtime/v1/session";
import { tvSymbolSearch } from "../../runtime/v1/symbolSearch";

// --- Terminal Colors ---
const C = {
    Cyan:   "\x1b[36m",
    Gray:   "\x1b[90m",
    Green:  "\x1b[32m",
    Red:    "\x1b[31m",
    Yellow: "\x1b[33m",
    Bold:   "\x1b[1m",
    Reset:  "\x1b[0m",
};

// --- Argument Parser ---
interface CliArgs {
    scriptPath: string;
    dataPath: string;
    // Output flags
    outDir:     string | null;
    outChart:   string | null;
    outTrades:  string | null;
    outSummary: string | null;
    // Comparison flags
    compareDir:     string | null;
    compareChart:   string | null;
    compareTrades:  string | null;
    compareSummary:    string | null;
    outComparison:     string | null;
    tolerance: number;
    // Misc
    inputs: Record<string, string>;
    tradingViewSymbols: boolean;
    showTranspiled: boolean;
    dryRun: boolean;
}

function getFlag(args: string[], flag: string): string | null {
    const i = args.indexOf(flag);
    return i !== -1 && i + 1 < args.length ? args[i + 1] : null;
}

function parseArgs(argv: string[]): CliArgs {
    const args = argv.slice(2);

    if (args.includes("--help") || args.includes("-h")) {
        printUsage(console.log);
        process.exit(0);
    }

    const scriptPath = args.find(a => a.endsWith(".pine")) ?? null;
    if (!scriptPath) {
        console.error(`${C.Red}Error:${C.Reset} No .pine script file specified.\n`);
        printUsage(console.error);
        process.exit(1);
    }

    const dataPath = getFlag(args, "--data");
    if (!dataPath) {
        console.error(`${C.Red}Error:${C.Reset} --data <csv> is required.\n`);
        printUsage(console.error);
        process.exit(1);
    }

    // Collect all --input key=value pairs
    const inputs: Record<string, string> = {};
    for (let i = 0; i < args.length; i++) {
        if (args[i] === "--input" && i + 1 < args.length) {
            const kv = args[i + 1];
            const eqIdx = kv.indexOf("=");
            if (eqIdx > 0) {
                inputs[kv.slice(0, eqIdx)] = kv.slice(eqIdx + 1);
            } else {
                console.warn(`${C.Yellow}⚠ Warning:${C.Reset} --input value "${kv}" is not in key=value format, skipping.`);
            }
            i++;
        }
    }

    const rawTol = getFlag(args, "--tolerance");
    const tolerance = rawTol !== null ? parseFloat(rawTol) : 0.0001;
    if (rawTol !== null && isNaN(tolerance)) {
        console.error(`${C.Red}Error:${C.Reset} --tolerance must be a number (got "${rawTol}").`);
        process.exit(1);
    }

    return {
        scriptPath,
        dataPath,
        outDir:         getFlag(args, "--out-dir"),
        outChart:       getFlag(args, "--out-chart"),
        outTrades:      getFlag(args, "--out-trades"),
        outSummary:     getFlag(args, "--out-summary"),
        compareDir:     getFlag(args, "--compare-dir"),
        compareChart:   getFlag(args, "--compare-chart"),
        compareTrades:  getFlag(args, "--compare-trades"),
        compareSummary: getFlag(args, "--compare-summary"),
        outComparison:  getFlag(args, "--out-comparison"),
        tolerance,
        inputs,
        tradingViewSymbols: args.includes("--tradingview-symbols"),
        showTranspiled: args.includes("--show-transpiled"),
        dryRun:         args.includes("--dry-run"),
    };
}

function printUsage(out: (text: string) => void) {
    out(
`${C.Bold}Usage:${C.Reset} openpinescript <script.pine> --data <data.csv> [flags]
       npx openpinescript <script.pine> --data <data.csv> [flags]

${C.Bold}Output flags:${C.Reset}
  --out-dir <dir>        Write chart.csv, trades.csv, and summary.json to <dir>
  --out-chart <file>     Write chart + plots as CSV
  --out-trades <file>    Write trade log as CSV (strategy scripts only)
  --out-summary <file>   Write performance summary as JSON

  If no output flag is given, a formatted summary is printed to the terminal.

${C.Bold}Data CSV:${C.Reset}
  One bar per row, oldest first: time,open,high,low,close,volume (a header row is optional).
  time may be ISO 8601 (2024-03-01T00:00:00Z; no zone means UTC), a date (2024-03-01 or 20240301),
  or a Unix epoch number in seconds or milliseconds (micro- and nanoseconds too).

${C.Bold}Comparison flags (validate against TradingView exports):${C.Reset}
  --compare-dir <dir>    Directory with chart_data.csv, trades.csv, summary.json
  --compare-chart <file> Compare chart/indicator data against this TV export
  --compare-trades <file>Compare trade log against this TV export
  --compare-summary <file> Compare performance summary against this TV export
  --out-comparison <dir> Write comparison_report.json here (falls back to --out-dir)
  --tolerance <float>    Epsilon for floating-point comparisons (default: 0.0001)

${C.Bold}Input overrides:${C.Reset}
  --input <key=value>    Override a Pine Script input by its sequential ID.
                         E.g. --input input_0=20 --input input_1=0.5
                         Run the script once to discover available input IDs.
  --tradingview-symbols  Read input.symbol defaults as TradingView renames them when the script
                         is added (SPY -> BATS:SPY, NSE:NIFTY -> NSE_DLY:NIFTY); off: as written.

${C.Bold}Debug:${C.Reset}
  --show-transpiled      Print the compiled JavaScript before running
  --dry-run              Run one bar only, emit inputs JSON to stdout, then exit
`);
}

// --- CSV Parsing ---
interface Bar {
    time:   number;
    open:   number;
    high:   number;
    low:    number;
    close:  number;
    volume: number;
}

/** A data CSV the CLI cannot use, with a message fit to print as it is. */
export class CsvFormatError extends Error {}

/**
 * The time column of one CSV row, as epoch milliseconds, or NaN when it is not
 * a time at all.
 *
 * A number is a Unix epoch and its unit is read off its size, since nothing
 * else in the row says it: below 1e11 it is seconds (1e11 seconds is the year
 * 5138), below 1e14 milliseconds, below 1e17 microseconds (Binance's spot
 * archives since 2025), else nanoseconds. An 8-digit integer from 19000101 to
 * 21001231 is a compact YYYYMMDD date (UTC midnight), not seconds in August 1970;
 * one that is no calendar date (20241340) is unreadable. Anything else goes to Date.parse:
 * ISO 8601, or a bare YYYY-MM-DD (read as UTC midnight); an ISO date-time
 * with no zone is read as UTC too.
 */
export function parseCsvTime(raw: string): number {
    const v = (raw ?? "").trim().replace(/^"(.*)"$/, "$1").trim();
    if (v === "") return NaN;
    const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    if (compact && Number(v) >= 19000101 && Number(v) <= 21001231) {
        const [y, m, d] = [Number(compact[1]), Number(compact[2]), Number(compact[3])];
        const t = Date.UTC(y, m - 1, d);
        const back = new Date(t);
        return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? t : NaN;
    }
    if (/^-?\d+(\.\d+)?$/.test(v)) {
        const n = Number(v);
        const a = Math.abs(n);
        if (a < 1e11) return Math.round(n * 1000);
        if (a < 1e14) return Math.round(n);
        if (a < 1e17) return Math.round(n / 1e3);
        return Math.round(n / 1e6);
    }
    // An ISO date-time with no zone ("2024-03-01 09:30", "2024-03-01T09:30:00")
    // is read as UTC, as a bare date already is: JavaScript would read it in
    // the machine's local zone, so the same file would give different bar
    // times on different machines.
    const zoneless = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2}(\.\d+)?)?)$/.exec(v);
    if (zoneless) return Date.parse(`${zoneless[1]}T${zoneless[2]}Z`);
    return Date.parse(v);
}

/** The bars of a data CSV's text. Throws CsvFormatError on a time it cannot read. */
export function parseCsv(content: string): Bar[] {
    const lines = content.trim().split(/\r?\n/);
    // Auto-detect header row
    const start = lines[0].toLowerCase().includes("time") ? 1 : 0;

    const bars: Bar[] = [];
    for (let i = start; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.length === 0) continue;
        const cols = line.split(",");
        const close = parseFloat(cols[4]);
        // A row whose close is not a number is not a bar (an unrecognised
        // header such as `Date,Open,...`): it has always been dropped, and is
        // dropped before its time is looked at.
        if (isNaN(close)) continue;
        const time = parseCsvTime(cols[0]);
        if (!Number.isFinite(time)) {
            throw new CsvFormatError(
                `line ${i + 1}: cannot read the time "${(cols[0] ?? "").trim()}". ` +
                `Use ISO 8601 (2024-03-01T00:00:00Z), a date (2024-03-01), or Unix epoch seconds or milliseconds.`,
            );
        }
        bars.push({
            time,
            open:   parseFloat(cols[1]),
            high:   parseFloat(cols[2]),
            low:    parseFloat(cols[3]),
            close,
            volume: parseFloat(cols[5]) || 0,
        });
    }
    return bars;
}

function loadCsv(csvPath: string): Bar[] {
    return parseCsv(fs.readFileSync(path.resolve(csvPath), "utf8"));
}

// --- Output Generators ---

/**
 * Builds a CSV with OHLCV columns + one column per plot().
 * Headers use each plot's `title` as the column name.
 */
function generateChartCsv(bars: Bar[], ctx: Context): string {
    const plotEntries = [...ctx.plots.entries()];

    // Derive a display name for each plot series from the first non-null data point.
    // Guard against runtime cases where title ends up as a non-string (e.g. a color object).
    const plotHeaders = plotEntries.map(([, series], idx) => {
        const first = series.find(p => p !== null);
        const raw   = first?.title;
        const title = typeof raw === "string" && raw.length > 0 ? raw : `Plot_${idx + 1}`;
        return title.replace(/,/g, ";"); // Escape commas so CSV stays valid
    });

    const header = ["time", "open", "high", "low", "close", "volume", ...plotHeaders].join(",");

    const rows = bars.map((bar, i) => {
        const ts = new Date(bar.time).toISOString();
        const ohlcv = [ts, bar.open, bar.high, bar.low, bar.close, bar.volume];
        const plotValues = plotEntries.map(([, series]) => {
            const pt = series[i];
            if (pt === null || pt === undefined) return "";
            if ('value' in pt) {
                return !isNaN(pt.value) ? pt.value.toFixed(6) : "";
            }
            if (pt.type === 'candle') {
                return `${pt.open}/${pt.high}/${pt.low}/${pt.close}`;
            }
            return "";
        });
        return [...ohlcv, ...plotValues].join(",");
    });

    return [header, ...rows].join("\n");
}

/**
 * Builds a TradingView-style trade log CSV.
 * Each Trade in ctx.trades produces one Entry row and one Exit row.
 */
function generateTradesCsv(ctx: Context): string {
    if (ctx.trades.length === 0) return "";

    const header = "Trade #,Type,Signal,Date/Time,Price,Contracts,Profit,Profit %,Cum. Profit";

    let cumProfit = 0;
    const rows: string[] = [];

    ctx.trades.forEach((trade, i) => {
        const num      = i + 1;
        const isLong   = trade.direction === "long";
        const signal   = trade.id.replace(/^(Close|Exit)\s*/i, "").trim() || "Signal";
        const entryDt  = trade.entryTime ? new Date(trade.entryTime).toISOString() : "N/A";
        const exitDt   = new Date(trade.exitTime).toISOString();
        // TradingView's per-trade "Profit %" is the return on what the entry
        // cost, not on the account.
        const entryValue = Math.abs(trade.entryPrice * trade.qty);
        const profitPct = entryValue > 0 ? (trade.pnl / entryValue) * 100 : 0;
        cumProfit += trade.pnl;

        // Entry row — profit columns are 0 at entry
        rows.push([
            num,
            isLong ? "Entry Long" : "Entry Short",
            signal,
            entryDt,
            trade.entryPrice.toFixed(4),
            trade.qty,
            "0.00",
            "0.00",
            (cumProfit - trade.pnl).toFixed(2),
        ].join(","));

        // Exit row
        rows.push([
            num,
            isLong ? "Exit Long" : "Exit Short",
            trade.id,
            exitDt,
            trade.exitPrice.toFixed(4),
            trade.qty,
            trade.pnl.toFixed(2),
            profitPct.toFixed(2),
            cumProfit.toFixed(2),
        ].join(","));
    });

    return [header, ...rows].join("\n");
}

/**
 * The performance summary, read off the same report Zeal Terminal and every
 * other host get (session.ts buildPerformance), so the CLI cannot drift from
 * them: money against the strategy's own initial capital (its
 * `initial_capital`, else the version's default), and max drawdown as
 * TradingView measures it (see Context.maxEquityDrawdown).
 */
export function generateSummary(ctx: Context): Record<string, number | null> {
    const trades = ctx.trades;
    const capital = ctx.initialCapital;
    const perf = buildPerformance(ctx)?.all;

    const winners = trades.filter(t => t.pnl > 0);
    const losers  = trades.filter(t => t.pnl < 0);

    const netProfit   = perf?.netProfit ?? 0;
    const grossProfit = perf?.grossProfit ?? 0;
    const grossLoss   = perf?.grossLoss ?? 0;
    const rawPF       = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : 0);

    // Averages over closed trades only, as TradingView's "Avg winning/losing trade": the report's
    // gross loss also carries an open position's entry commission (buildPerformance).
    const winRate = trades.length > 0 ? (winners.length / trades.length) * 100 : 0;
    const avgWin  = winners.length > 0 ? winners.reduce((s, t) => s + t.pnl, 0) / winners.length : 0;
    const avgLoss = losers.length  > 0 ? -losers.reduce((s, t) => s + t.pnl, 0) / losers.length : 0;

    const pct = (n: number) => (capital > 0 ? (n / capital) * 100 : 0);
    const fmt = (n: number, d = 2) => (Number.isFinite(n) ? parseFloat(n.toFixed(d)) : 0);

    return {
        initial_capital:      fmt(capital),
        net_profit:           fmt(netProfit),
        net_profit_percent:   fmt(pct(netProfit)),
        gross_profit:         fmt(grossProfit),
        gross_loss:           fmt(grossLoss),
        total_closed_trades:  trades.length,
        winning_trades:       winners.length,
        losing_trades:        losers.length,
        win_rate:             fmt(winRate),
        avg_win:              fmt(avgWin),
        avg_loss:             fmt(avgLoss),
        profit_factor:        isFinite(rawPF) ? fmt(rawPF, 3) : null,
        max_drawdown:         fmt(perf?.maxDrawdown ?? 0),
        max_drawdown_percent: fmt(perf?.maxDrawdownPercent ?? 0),
    };
}

// --- Console Summary (stderr — human-readable, safe to pipe away) ---
function printConsoleSummary(ctx: Context, totalBars: number, scriptName: string) {
    const isStrategy = ctx.trades.length > 0 || ctx.position.size !== 0;
    const plotCount  = ctx.plots.size;
    const err = (s: string) => process.stderr.write(s + "\n");

    err(`\n${C.Bold}${C.Cyan}=== ${path.basename(scriptName)} — Summary ===${C.Reset}`);
    err(`${C.Gray}Bars processed : ${totalBars}${C.Reset}`);
    err(`${C.Gray}Plots recorded : ${plotCount}${C.Reset}`);

    if (isStrategy) {
        const s = generateSummary(ctx);
        const profit = s.net_profit as number;
        const sign   = profit >= 0 ? "+" : "";
        const pc     = s.net_profit_percent as number;
        const col    = profit >= 0 ? C.Green : C.Red;

        err(`\n${C.Bold}Performance:${C.Reset}`);
        err(`  Initial Capital    $${(s.initial_capital as number).toFixed(2)}`);
        err(`  Net Profit         ${col}${sign}$${profit.toFixed(2)} (${sign}${pc.toFixed(2)}%)${C.Reset}`);
        err(`  Total Trades       ${s.total_closed_trades}`);
        err(`  Win Rate           ${(s.win_rate as number).toFixed(1)}%  (${s.winning_trades}W / ${s.losing_trades}L)`);
        err(`  Profit Factor      ${s.profit_factor ?? "N/A"}`);
        err(`  Max Drawdown       $${(s.max_drawdown as number).toFixed(2)} (${(s.max_drawdown_percent as number).toFixed(2)}%)`);
        err(`  Avg Win / Avg Loss $${(s.avg_win as number).toFixed(2)} / $${(s.avg_loss as number).toFixed(2)}`);
    }

    if (ctx.inputDefs.length > 0) {
        err(`\n${C.Bold}Script Inputs:${C.Reset}`);
        ctx.inputDefs.forEach(def => {
            const override = ctx.userInputs[def.id];
            const valStr   = override !== undefined
                ? `${override} ${C.Gray}(overridden from ${def.defval})${C.Reset}`
                : `${def.defval} ${C.Gray}(default)${C.Reset}`;
            err(`  ${C.Cyan}${def.id}${C.Reset}  "${def.title}"  [${def.type}]  = ${valStr}`);
        });
        if (Object.keys(ctx.userInputs).length === 0) {
            err(`  ${C.Gray}Tip: override with --input input_0=<value>${C.Reset}`);
        }
    }
}

// --- Structured Output (stdout — strict JSON, designed to be piped/parsed) ---
function outputStructured(ctx: Context, totalBars: number, scriptName: string) {
    const isStrategy = ctx.trades.length > 0 || ctx.position.size !== 0;

    const inputs = ctx.inputDefs.map(def => ({
        id:         def.id,
        title:      def.title,
        type:       def.type,
        default:    def.defval,
        current:    ctx.userInputs[def.id] ?? def.defval,
        overridden: def.id in ctx.userInputs,
    }));

    const output = {
        script:          path.basename(scriptName),
        bars_processed:  totalBars,
        inputs,
        performance:     isStrategy ? generateSummary(ctx) : null,
    };

    process.stdout.write(JSON.stringify(output, null, 2) + "\n");
}

// --- Main ---
export async function main(argv: string[] = process.argv) {
    const cli = parseArgs(argv);

    // 1. Load and Transpile
    process.stderr.write(`${C.Cyan}Compiling:${C.Reset} ${path.basename(cli.scriptPath)}...\n`);

    let pineSource: string;
    try {
        pineSource = fs.readFileSync(path.resolve(cli.scriptPath), "utf8");
    } catch {
        console.error(`${C.Red}Error:${C.Reset} Cannot read script: ${cli.scriptPath}`);
        process.exit(1);
    }

    let jsCode: string;
    let pineVersion: PineVersion = 1;
    let profile = DEFAULT_PROFILE;
    try {
        const compiled = compileScript(pineSource);
        jsCode = compiled.js;
        pineVersion = compiled.version;
        profile = compiled.profile;
        process.stderr.write(`${C.Cyan}Pine Script:${C.Reset} v${pineVersion}\n`);
    } catch (e: any) {
        console.error(`${C.Red}Transpilation failed:${C.Reset} ${e.message}`);
        if (Array.isArray(e.errors)) {
            e.errors.forEach((err: any) => {
                const line = err.line ?? err.startLineNumber ?? "?";
                const col  = err.column ?? err.startColumn ?? "?";
                console.error(`  ${C.Red}[Line ${line}:${col}]${C.Reset} ${err.message ?? "Unknown error"}`);
            });
        }
        process.exit(1);
    }

    if (cli.showTranspiled) {
        console.log(`\n${C.Gray}--- Transpiled JavaScript ---${C.Reset}\n${jsCode}\n${C.Gray}-----------------------------${C.Reset}\n`);
    }

    // 2. Load CSV data
    let bars: Bar[];
    try {
        bars = loadCsv(cli.dataPath);
    } catch (e) {
        if (e instanceof CsvFormatError) {
            console.error(`${C.Red}Error:${C.Reset} ${cli.dataPath}, ${e.message}`);
        } else {
            console.error(`${C.Red}Error:${C.Reset} Cannot read CSV: ${cli.dataPath}`);
        }
        process.exit(1);
    }

    if (bars.length === 0) {
        console.error(`${C.Red}Error:${C.Reset} CSV has no valid data rows.`);
        process.exit(1);
    }

    // 3. Setup Context — apply any input overrides before first bar
    const ctx = new Context(profile);
    if (cli.tradingViewSymbols) ctx.symbolResolver = tvSymbolSearch;

    for (const [key, rawVal] of Object.entries(cli.inputs)) {
        const numVal = parseFloat(rawVal);
        ctx.userInputs[key] = isNaN(numVal) ? rawVal : numVal;
    }

    // `last_bar_index` / `last_bar_time` must be answerable on bar 1, and the
    // CSV is the only thing that knows how far the run goes.
    ctx.provideDatasetExtent(bars.length, bars[bars.length - 1].time);
    // The loop below runs the final bar as REALTIME, so the last SETTLED bar is
    // the one before it — which is what `barstate.islastconfirmedhistory` asks for.
    ctx.realtimeBars = 1;

    const sandbox = { ctx };
    const executeBar = compile(jsCode, ctx, sandbox);

    if (cli.dryRun) {
        process.stderr.write(`${C.Cyan}Dry run:${C.Reset} executing 1 bar to discover inputs...\n`);
        const bar = bars[0];
        ctx.is_new = true; ctx.is_last = true; ctx.is_history = false; ctx.is_realtime = true;
        ctx.setBar(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume);
        executeBar();
        ctx.finalizeBar();
        outputStructured(ctx, 1, cli.scriptPath);
        process.exit(0);
    }

    process.stderr.write(`${C.Cyan}Running backtest:${C.Reset} ${bars.length} bars...\n`);

    // 4. Bar-by-bar execution loop
    bars.forEach((bar, i) => {
        ctx.is_new      = true;
        ctx.is_last     = i === bars.length - 1;
        ctx.is_history  = !ctx.is_last;
        ctx.is_realtime = ctx.is_last;

        // `calc_on_order_fills`: the script runs again on the bar's ticks after a fill, as Session.runHistory runs it
        // (the CLI ran each bar once, so a varip counter rose once per bar).
        if (ctx.calcOnOrderFills) {
            ctx.runBarWithFills(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, executeBar);
        } else {
            ctx.setBar(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume);
            executeBar();
        }
        ctx.finalizeBar();
    });

    process.stderr.write(`${C.Green}✔ Done.${C.Reset}\n`);

    // 5. Generate output data (always in-memory; written to disk only if flags are set)
    const isStrategy  = ctx.trades.length > 0 || ctx.position.size !== 0;
    const chartCsv    = generateChartCsv(bars, ctx);
    const tradesCsv   = isStrategy ? generateTradesCsv(ctx) : "";
    const summaryJson = generateSummary(ctx);

    // 6. Write output files
    const hasOutputFlag = cli.outDir || cli.outChart || cli.outTrades || cli.outSummary;

    if (hasOutputFlag) {
        if (cli.outDir) {
            fs.mkdirSync(path.resolve(cli.outDir), { recursive: true });
        }

        /** Resolve a file path: use explicit flag > fallback under --out-dir > skip */
        const resolve = (flag: string | null, fallback: string): string | null =>
            flag ?? (cli.outDir ? path.join(cli.outDir, fallback) : null);

        const chartFile   = resolve(cli.outChart,   "chart.csv");
        const tradesFile  = resolve(cli.outTrades,  "trades.csv");
        const summaryFile = resolve(cli.outSummary, "summary.json");

        if (chartFile) {
            fs.writeFileSync(path.resolve(chartFile), chartCsv, "utf8");
            console.log(`${C.Green}✔${C.Reset} Chart    → ${chartFile}`);
        }

        if (tradesFile) {
            if (!isStrategy) {
                console.warn(`${C.Yellow}⚠ Warning:${C.Reset} --out-trades requested but no trades were recorded. Is this an indicator rather than a strategy?`);
            } else {
                fs.writeFileSync(path.resolve(tradesFile), tradesCsv, "utf8");
                console.log(`${C.Green}✔${C.Reset} Trades   → ${tradesFile}  (${ctx.trades.length} trades)`);
            }
        }

        if (summaryFile) {
            if (!isStrategy) {
                console.warn(`${C.Yellow}⚠ Warning:${C.Reset} --out-summary requested but no trades were recorded.`);
            }
            fs.writeFileSync(path.resolve(summaryFile), JSON.stringify(summaryJson, null, 2), "utf8");
            console.log(`${C.Green}✔${C.Reset} Summary  → ${summaryFile}`);
        }
    }

    // 7. Comparison engine
    const hasCompareFlag = cli.compareDir || cli.compareChart || cli.compareTrades || cli.compareSummary;

    if (hasCompareFlag) {
        // --compare-dir expands to individual file paths (conventional TV export names)
        const tvChartPath   = cli.compareChart   ?? (cli.compareDir ? path.join(cli.compareDir, "chart_data.csv") : undefined);
        const tvTradesPath  = cli.compareTrades  ?? (cli.compareDir ? path.join(cli.compareDir, "trades.csv")     : undefined);
        const tvSummaryPath = cli.compareSummary ?? (cli.compareDir ? path.join(cli.compareDir, "summary.json")   : undefined);

        // The report lands in --out-dir if set, otherwise the compare source directory
        const reportOutDir = cli.outDir ?? cli.outComparison ?? undefined;

        runComparison(
            {
                chartCsv:      tvChartPath   ? chartCsv    : undefined,
                tradesCsv:     tvTradesPath  ? tradesCsv   : undefined,
                summaryJson:   tvSummaryPath ? summaryJson : undefined,
                tvChartPath,
                tvTradesPath,
                tvSummaryPath,
            },
            {
                tolerance:    cli.tolerance,
                reportOutDir,
            }
        );
    }

    // 8. Output results
    // No file/dir flags → strict JSON to stdout (pipeable) + human summary to stderr.
    // File flags set    → human summary to stderr only (stdout carries file confirmations).
    if (!hasOutputFlag && !hasCompareFlag) {
        outputStructured(ctx, bars.length, cli.scriptPath);
    }
    printConsoleSummary(ctx, bars.length, cli.scriptPath);
}

/** What the process does with an exception that escapes `main`. */
export function onFatal(err: any) {
    console.error(`\n${C.Red}Critical error:${C.Reset}`, err.stack ?? err.message);
    process.exit(1);
}
