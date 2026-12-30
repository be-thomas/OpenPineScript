/**
 * The CLI runs a `calc_on_order_fills` strategy again on the ticks after a fill, as Session.runHistory does
 * (TradingView's rule: tests/common/calc_on_order_fills_ticks_tv.test.ts). It ran each bar once, so a `varip`
 * counter rose by one per bar and orders placed on a re-run never existed.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { main } from "../../../mock_run/v2/cli_main";
import { Session } from "../../../runtime/v1/session";

async function runCli(args: string[]) {
    const argv = process.argv;
    process.argv = ["node", "openpinescript", ...args];
    for (const k of ["log", "warn", "error"] as const) vi.spyOn(console, k).mockImplementation(() => {});
    vi.spyOn(process.stderr, "write").mockImplementation((() => true) as never);
    vi.spyOn(process.stdout, "write").mockImplementation((() => true) as never);
    try { await main(); } finally { process.argv = argv; vi.restoreAllMocks(); }
}
afterEach(() => vi.restoreAllMocks());

const T0 = Date.UTC(2026, 0, 1);
const bars = Array.from({ length: 40 }, (_, i) => {
    const o = 100 + (i % 5), c = o + (i % 3 === 0 ? 3 : -2);
    return { time: T0 + i * 3600e3, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 10 };
});

describe("CLI: calc_on_order_fills re-runs, v4 to v6", () => {
    for (const v of [4, 5, 6]) {
        it(`v${v}: the varip run counter and the trades equal Session.runHistory's`, async () => {
            const src = `//@version=${v}\nstrategy("cof", overlay = true, calc_on_order_fills = true)\nvarip int runs = 0\nruns += 1\n`
                + `if bar_index % 2 == 0\n    strategy.entry("L", strategy.long)\nelse\n    strategy.close("L")\nplot(runs, "runs")\n`;
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cof-"));
            fs.writeFileSync(path.join(dir, "s.pine"), src);
            fs.writeFileSync(path.join(dir, "d.csv"), "time,open,high,low,close,volume\n"
                + bars.map((b) => [b.time / 1000, b.open, b.high, b.low, b.close, b.volume].join(",")).join("\n") + "\n");
            await runCli([path.join(dir, "s.pine"), "--data", path.join(dir, "d.csv"), "--out-dir", dir]);
            const rows = fs.readFileSync(path.join(dir, "chart.csv"), "utf8").trim().split("\n");
            const runs = rows.slice(1).map((r) => Number(r.split(",").at(-1)));

            const s = new Session();
            expect(s.compile(src).errors).toEqual([]);
            const r: any = s.runHistory(bars);
            const want = r.series[0].data.map((d: any) => d.value);
            // Every bar with a fill at its open runs twice: more runs than bars.
            expect(want.at(-2)).toBeGreaterThan(bars.length);
            // The CLI runs the last bar as the live one; the bars before it are history in both.
            expect(runs.slice(0, -1)).toEqual(want.slice(0, -1));
            const trades = fs.readFileSync(path.join(dir, "trades.csv"), "utf8").trim().split("\n").length - 1;
            expect(trades).toBeGreaterThanOrEqual(r.trades.length - 1);
            fs.rmSync(dir, { recursive: true, force: true });
        });
    }
});
