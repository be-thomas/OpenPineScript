/**
 * Loads a capture of TradingView's own run of a probe script (dev-docs/tv-parity/_probes/vprobe-trades-2026-12,
 * BINANCE:BTCUSDT 1h) and runs the engine on its candles, so a test can hold the engine's trades against
 * the trades.csv TradingView exported. dev-docs/ is local only: `probeDir` is null when the capture is absent
 * and the suite skips. `PINE_PROBES` names another folder holding vprobe-trades-2026-12 (and vprobe-trades2-2026-12).
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Session } from "../../runtime/v1/session";

const root = process.env.PINE_PROBES ?? resolve(__dirname, "../../dev-docs/tv-parity/_probes");

/**
 * The capture folder `<batch>/<name>` (e.g. `b3-out/03_v4_G_cycle`), or null when it is not on this machine.
 * `round` names the probe folder: the first trades round by default, `vprobe-trades2-2026-12` for the second.
 */
export function probeDir(rel: string, round = "vprobe-trades-2026-12"): string | null {
  const d = resolve(root, round, rel);
  return existsSync(`${d}/trades.csv`) ? d : null;
}

function rows(path: string): string[][] {
  return readFileSync(path, "utf8").trim().split(/\r?\n/).slice(1).map(l => {
    const out: string[] = []; let cur = "", q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out;
  });
}

export interface ProbeTrade { entryTime: number; entryPrice: number; exitTime: number; exitPrice: number; qty: number; pnl: number; entryId: string; exitId: string; runup: number; drawdown: number }

/** TradingView's trade list of the capture (columns of the List of Trades export). */
export function tvTrades(dir: string): ProbeTrade[] {
  return rows(`${dir}/trades.csv`).map(r => ({
    entryTime: Number(r[5]) * 1000, entryPrice: Number(r[6]), exitTime: Number(r[9]) * 1000, exitPrice: Number(r[10]),
    qty: Number(r[11]), pnl: Number(r[14]), entryId: r[17], exitId: r[18], runup: Number(r[22]), drawdown: Number(r[23]),
  }));
}

/** The engine on the capture's candles and script, with the clock set to when TradingView ran it (`timenow`). */
export function runProbe(dir: string, opts: { rates?: Array<{ time: number; value: number }>; to?: string; warmupBars?: number } = {}): { trades: ProbeTrade[]; result: any; session: Session } {
  const meta = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
  const candles = rows(`${dir}/ohlcv.csv`).map(r => ({ time: Number(r[0]) * 1000, open: Number(r[2]), high: Number(r[3]), low: Number(r[4]), close: Number(r[5]), volume: Number(r[6]) }));
  // `warmupBars` flat candles before the capture's first, one bar each: the bar counter then starts where TradingView's did modulo the
  // script's cycle (a capture holds the last 2,320 bars of a history that is 15,000 bars long).
  for (let i = 1; i <= (opts.warmupBars ?? 0); i++) candles.unshift({ time: candles[0].time - 3600000, open: candles[0].open, high: candles[0].open, low: candles[0].open, close: candles[0].open, volume: 0 });
  const closed = candles.slice(0, -1);
  const si = meta.symbol_info ?? {};
  const realNow = Date.now;
  Date.now = () => meta.ticks_started_unix * 1000;
  try {
    const s = new Session();
    s.setChart({ symbol: meta.symbol, timeframe: "60", mintick: si.mintick, mincontract: si.mincontract, type: "crypto", currency: si.currency, basecurrency: si.basecurrency } as any);
    const c = s.compile(readFileSync(`${dir}/editor.txt`, "utf8"));
    if (c.errors.length) throw new Error(JSON.stringify(c.errors));
    if (opts.rates) s.provideCurrencyRate("USDT", opts.to ?? "USD", opts.rates);
    if (meta.visible_range) s.setVisibleRange(meta.chart_visible_range.from_unix * 1000, meta.chart_visible_range.to_unix * 1000);
    const live = meta.last_bar_is_realtime ? candles[candles.length - 1] : null;
    const result = s.runHistory(live ? closed : candles, live ? { realtimeFollows: { time: live.time } } : {});
    const trades = (s as any).ctx.trades.map((t: any): ProbeTrade => ({
      entryTime: t.entryTime, entryPrice: t.entryPrice, exitTime: t.exitTime, exitPrice: t.exitPrice, qty: t.qty, pnl: t.pnl, entryId: t.entryId, exitId: t.exitId ?? "", runup: t.runup, drawdown: t.drawdown,
    }));
    return { trades, result, session: s };
  } finally { Date.now = realNow; }
}
