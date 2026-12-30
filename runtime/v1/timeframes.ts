/**
 * Timeframe arithmetic: which PERIOD a timestamp belongs to, and how to build
 * higher-timeframe candles out of lower-timeframe ones.
 *
 * ── Why this is not in stdlib/ ──────────────────────────────────────────────
 *
 * Everything under runtime/v1/stdlib/ is scanned by
 * scripts/common/generate-metadata.ts and every exported name there becomes a
 * Pine BUILT-IN. `periodIndex` is not a Pine name and must not become one, so
 * it lives one level up, where the generator does not look. `stdlib/chart.ts`
 * and `context.ts` both import it.
 *
 * ── The specification format ────────────────────────────────────────────────
 *
 * From the manual: a timeframe string is a count and a unit — "S" seconds, no
 * suffix minutes, "D" days, "W" weeks, "M" months — so "1", "60", "240", "D",
 * "3D", "W", "12M" are all valid, and a bare unit means one of it.
 */

const seconds = new Map<string, number>();

/** Seconds in one period of `spec`, or NaN. "The typical number of seconds". */
export function specSeconds(spec: string): number {
  let n = seconds.get(spec);
  if (n === undefined) {
    n = secondsOf(spec);
    if (seconds.size > 1000) seconds.clear();
    seconds.set(spec, n);
  }
  return n;
}

/**
 * One spelling for each timeframe: "1D" is "D", "1W" is "W", "d" is "D". A
 * minute count keeps its number ("1", "60"), and what is not a timeframe is
 * returned as it came.
 */
export function canonicalTimeframe(spec: string): string {
  const s = String(spec).trim().toUpperCase();
  const match = /^(\d*)([SDWM]?)$/.exec(s);
  if (!match || s === "") return String(spec);
  return match[2] !== "" && (match[1] === "" || Number(match[1]) === 1) ? match[2] : s;
}

function secondsOf(spec: string): number {
  const s = String(spec).trim().toUpperCase();
  if (s === "") return NaN;

  const match = /^(\d*)([SDWM]?)$/.exec(s);
  if (!match) return NaN;
  const count = match[1] === "" ? 1 : Number(match[1]);
  if (!Number.isFinite(count) || count <= 0) return NaN;

  // NOMINAL lengths — `timeframe.in_seconds` is documented as "the typical
  // number of seconds". A month is TradingView's 2628003 seconds (365.25 / 12
  // days, rounded up), not 30 days: its log gives in_seconds("1M") = 2628003
  // and in_seconds("12M") = 31536036
  // (conformance/v6/golden/harness_v6_language.BTCUSDT.1.log).
  const UNIT: Record<string, number> = { S: 1, "": 60, D: 86400, W: 604800, M: 2628003 };
  return count * UNIT[match[2]];
}

/**
 * The end of the bar's timeframe, given its opening time.
 *
 * Here rather than in stdlib/time.ts, which uses it, because
 * stdlib/mtf.ts needs it too and every export under stdlib/ is a Pine
 * built-in.
 *
 * Pine reports a bar's CLOSING time as the instant the next bar of the same
 * timeframe opens, so this is calendar arithmetic rather than a fixed offset:
 * a month is not 30 days and a week is not always 7 × 24 h across a DST
 * boundary. Days/weeks/months are advanced on the UTC calendar for the same
 * reason every other accessor in this file reads UTC — see the header.
 *
 * Resolution strings follow TradingView's spelling: "1"/"5"/"60" are minutes,
 * "30S" is seconds, and "D"/"W"/"M" carry an optional multiplier ("2W").
 */
export function periodEnd(openTime: number, resolution: string, clock = true): number {
    const parsed = parseSpec(String(resolution ?? ""));
    if (!parsed) return NaN;
    const { count, unit } = parsed;

    // Intraday: a plain number is MINUTES, "S" is seconds. Both are fixed spans, except that on a
    // symbol that runs around the clock (`clock`) a span which does not divide 24h restarts at 00:00
    // UTC, so its last bucket of the day ends there (TradingView, BINANCE:BTCUSDT: the 22:30 bucket
    // of "150" closes at 00:00; "300" and "540" too). Other symbols restart at their session's open
    // (FX:EURUSD 21:00Z, CME_MINI:ES1! 22:00Z: "150" buckets run through 00:00Z), which is not known
    // here, so their span is left whole.
    if (unit === "" || unit === "S") {
        const span = count * (unit === "" ? 60_000 : 1_000);
        const end = openTime + span;
        if (!clock || span >= DAY_MS || DAY_MS % span === 0) return end;
        return Math.min(end, (Math.floor(openTime / DAY_MS) + 1) * DAY_MS);
    }

    const d = new Date(openTime);
    if (unit === "D") d.setUTCDate(d.getUTCDate() + count);
    else if (unit === "W") d.setUTCDate(d.getUTCDate() + count * 7);
    else d.setUTCMonth(d.getUTCMonth() + count);
    const end = d.getTime();
    // nD and nW (n >= 2) restart every calendar year, so the year's last bucket is short.
    if (count > 1 && unit === "D") return Math.min(end, Date.UTC(new Date(openTime).getUTCFullYear() + 1, 0, 1));
    if (count > 1 && unit === "W") return Math.min(end, firstMonday(new Date(openTime).getUTCFullYear() + 1));
    return end;
}

/** 00:00 UTC of the first Monday on or after Jan 1 of `year`. */
function firstMonday(year: number): number {
  const jan1 = Date.UTC(year, 0, 1);
  return jan1 + ((8 - new Date(jan1).getUTCDay()) % 7) * DAY_MS;
}

type Spec = { count: number; unit: string };
const specs = new Map<string, Spec | null>();

/**
 * The count and unit of a spec, or null if it is not one. Read once per
 * spelling: a script that asks for a higher timeframe works one out for every
 * bar it folds.
 */
function parseSpec(spec: string): Spec | null {
  let parsed = specs.get(spec);
  if (parsed !== undefined) return parsed;
  const s = String(spec).trim().toUpperCase();
  const match = /^(\d*)([SDWM]?)$/.exec(s);
  const count = match ? (match[1] === "" ? 1 : Number(match[1])) : NaN;
  parsed = match && Number.isFinite(count) && count > 0 ? { count, unit: match[2] } : null;
  if (specs.size > 1000) specs.clear();
  specs.set(spec, parsed);
  return parsed;
}

/**
 * The opening time of the `spec` period that contains `t`: the ONE bucket rule of the engine.
 * `time(tf)`, `time_close(tf)`, `timeframe.change(tf)`, `request.security` buckets,
 * `timeframe_bars_back` and the session-less `W`/`M` all read it. TradingView's rules (probes
 * dev-docs/tv-parity/_probes/vprobe-pr41-buckets, BINANCE:BTCUSDT; time("3D"), time_close("3D"),
 * timeframe.change("3D") and request.security(.., "3D", time, lookahead_on) agree in v2 to v6):
 * - seconds and minutes count from the epoch; on a symbol that runs around the clock (`clock`) a span
 *   under a day restarts at 00:00 UTC, so one that does not divide 24h ends its last bucket early
 *   (5h: 00-05, 05-10, 10-15, 15-20, 20-24; "150": 00:00, 02:30, ... 22:30);
 * - "D" is the UTC day; nD (n >= 2) counts from Jan 1 of each year, the year's last bucket short;
 * - "W" is the week from Monday; nW (n >= 2) counts from the year's first Monday on or after Jan 1,
 *   a week belongs to the year of its Monday, the year's last bucket short;
 * - "M" counts calendar months from year 0 (as before), so "5M" is not tied to the calendar year.
 * Weeks and months have a visible origin (the day a bar starts on); the rest only needs to be stable.
 *
 * Returns NaN for a spec that is not a timeframe, which no bar can match.
 */
export function periodStart(t: number, spec: string, clock = true): number {
  const parsed = parseSpec(spec);
  if (!parsed || !Number.isFinite(t)) return NaN;
  const { count, unit } = parsed;

  if (unit === "M") {
    const d = new Date(t);
    const index = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const aligned = index - (((index % count) + count) % count);
    return Date.UTC(Math.floor(aligned / 12), ((aligned % 12) + 12) % 12, 1);
  }
  const midnight = Math.floor(t / DAY_MS) * DAY_MS;
  if (unit === "W") {
    // 1970-01-01 was a THURSDAY, so `floor(t / 604800000)` groups Thursday to Wednesday; a Pine
    // weekly bar starts on Monday, three days earlier.
    const monday = Math.floor((midnight + 3 * DAY_MS) / WEEK_MS) * WEEK_MS - 3 * DAY_MS;
    if (count === 1) return monday;
    let y = new Date(monday).getUTCFullYear();
    let fm = firstMonday(y);
    if (monday < fm) fm = firstMonday(--y);
    return fm + Math.floor((monday - fm) / WEEK_MS / count) * count * WEEK_MS;
  }
  if (unit === "D") {
    if (count === 1) return midnight;
    const jan1 = Date.UTC(new Date(t).getUTCFullYear(), 0, 1);
    return jan1 + Math.floor((t - jan1) / (count * DAY_MS)) * count * DAY_MS;
  }
  const spanMs = count * (unit === "" ? 60_000 : 1_000);
  return clock ? clockStart(t, spanMs) : Math.floor(t / spanMs) * spanMs;
}

/**
 * `timeframe_bars_back` (v6): the opening time of the period `steps` periods before the one that
 * contains `t` (a negative `steps` goes forward). TradingView (probes vprobe-pr41-buckets tbb, 1D and
 * 1h charts of BINANCE:BTCUSDT):
 * - minutes and seconds step through the buckets `periodStart` makes, so the short last bucket of a
 *   day on a 24x7 symbol is one period ("150": 20:00, 22:30, 00:00, 02:30 ...);
 * - nD and nW move the BAR's time by `steps` nominal periods and take the bucket of that instant, so
 *   across a year's short last bucket the answer depends on the bar inside the bucket (3D, bars of
 *   2023-12-28 and 12-29 both in the 12-27 bucket: one period ahead is 12-30 and 2024-01-01);
 * - months step by calendar month.
 * Arithmetic, not a loop over periods: the offset is a script value, and stepping one period at a time
 * made `timeframe_bars_back = 50000000` on "1" take seconds per bar. NaN for a spec that is not a timeframe.
 */
export function periodStep(t: number, spec: string, steps: number, clock = true): number {
  const parsed = parseSpec(spec);
  if (!parsed || !Number.isFinite(t) || !Number.isFinite(steps)) return NaN;
  const { count, unit } = parsed;
  const start = periodStart(t, spec, clock);
  if (unit === "M") {
    const d = new Date(start);
    const index = d.getUTCFullYear() * 12 + d.getUTCMonth() - steps * count;
    return Date.UTC(Math.floor(index / 12), ((index % 12) + 12) % 12, 1);
  }
  if (unit === "D" || unit === "W") return periodStart(t - steps * count * (unit === "D" ? DAY_MS : WEEK_MS), spec, clock);
  const span = count * (unit === "" ? 60_000 : 1_000);
  if (!clock || span >= DAY_MS || DAY_MS % span === 0) return start - steps * span;
  const per = Math.ceil(DAY_MS / span);
  const day = Math.floor(start / DAY_MS);
  const at = day * per + (start - day * DAY_MS) / span - steps;
  const to = Math.floor(at / per);
  return to * DAY_MS + (at - to * per) * span;
}

/** Which period of `spec` the instant `t` falls in: two bars share it exactly when they are in one bar of that timeframe. */
export function periodIndex(t: number, spec: string, clock = true): number {
  return periodStart(t, spec, clock);
}

const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;

/**
 * The opening time of the clock bucket of `t` for a span of `spanMs`. A span under a day restarts at
 * 00:00 UTC each day; from a day up there is no restart to make.
 */
function clockStart(t: number, spanMs: number): number {
  if (spanMs >= DAY_MS) return Math.floor(t / spanMs) * spanMs;
  const day = Math.floor(t / DAY_MS) * DAY_MS;
  return day + Math.floor((t - day) / spanMs) * spanMs;
}

/** One OHLCV bar — the same shape `SecurityCandle` has in context.ts. */
export interface Candle {
  time: number; open: number; high: number; low: number; close: number; volume: number;
  /** Set on a DERIVED candle whose last chart bar is known: when it ends. See `DerivedSeries`. */
  closeTime?: number;
}

/**
 * Fold consecutive bars into the bars of a HIGHER timeframe.
 *
 * A higher-timeframe bar IS the aggregate of the lower-timeframe bars inside
 * it: it opens where the first one opened, closes where the last one closed,
 * spans their extremes, and carries their total volume. Nothing here is an
 * approximation — this is the relationship between the two series.
 *
 * `bars` must be in ascending time order and must contain ONLY bars the script
 * has already seen. Aggregating the whole dataset would hand a script the
 * future: the last group would close before its final bar had arrived.
 */
export function aggregate(bars: readonly Candle[], spec: string): Candle[] {
  const out: Candle[] = [];
  let period: number | null = null;

  for (const bar of bars) {
    const at = periodIndex(bar.time, spec);
    if (!Number.isFinite(at)) return [];

    if (period !== at) {
      out.push({ ...bar });
      period = at;
      continue;
    }
    const open = out[out.length - 1];
    open.high = Math.max(open.high, bar.high);
    open.low = Math.min(open.low, bar.low);
    open.close = bar.close;
    open.volume += bar.volume;
  }
  return out;
}

/**
 * A higher-timeframe series that grows one chart bar at a time, giving what
 * `aggregate` gives over the same bars without folding them all again.
 *
 * Only the LAST chart bar can change between two calls (a live re-tick
 * overwrites it), so the fold is undone for that bar and redone from it:
 * `before` is the last candle as it stood before that bar was folded in, or
 * null when that bar opened the candle.
 */
export class DerivedSeries {
  readonly candles: Candle[] = [];
  /** How many chart bars are folded in. */
  upto = 0;
  private before: Candle | null = null;
  private valid = true;
  /** The bar before the last one folded: if it is not there now, `bars` is another run's. */
  private anchor: Candle | undefined;

  // Session state, for an intraday spec when the chart's own interval is known.
  /** Where the current session began, once a gap has shown there is one; null until then. */
  private session: number | null = null;
  private prevT: number | undefined;
  private curKey = "";
  /** The three of them as they stood before the last bar was folded, to undo it. */
  private saved: { session: number | null; prevT: number | undefined; curKey: string } = { session: null, prevT: undefined, curKey: "" };
  private readonly spanMs: number;
  private readonly intraday: boolean;

  /**
   * `chartMs` is the chart's own bar length. With it, an intraday spec (minutes,
   * hours) is anchored at the first bar of each SESSION, which the engine
   * infers: a gap between consecutive chart bars longer than both one chart
   * interval and the requested span starts a new one. A stock's hourly bars then
   * open at 09:30, 10:30, ... as TradingView's do
   * (conformance/v5/parity/harness_security_session.AAPL.5.csv), where clock
   * buckets would open at 09:00. A 24/7 series has no such gap, so its buckets
   * stay on the clock; so does the first session of the series, whose start is
   * not known. Days, weeks and months are calendar buckets either way.
   */
  constructor(private readonly spec: string, private readonly chartMs?: number) {
    const p = parseSpec(spec);
    this.intraday = !!p && (p.unit === "" || p.unit === "S") && chartMs !== undefined && chartMs > 0;
    this.spanMs = this.intraday ? specSeconds(spec) * 1000 : 0;
  }

  /** The bucket of a bar at `t`; moves the session state on. */
  private keyOf(t: number): string {
    if (!this.intraday) {
      this.prevT = t;
      return String(periodIndex(t, this.spec));
    }
    if (this.prevT !== undefined && t - this.prevT > Math.max(this.chartMs!, this.spanMs)) this.session = t;
    this.prevT = t;
    return this.session === null ? `c${clockStart(t, this.spanMs)}` : `s${this.session}:${Math.floor((t - this.session) / this.spanMs)}`;
  }

  /** The bucket a bar at `t` WOULD be in, leaving the state alone. */
  private peekKey(t: number): string {
    const at = this.session, p = this.prevT;
    const key = this.keyOf(t);
    this.session = at; this.prevT = p;
    return key;
  }

  /**
   * Folds `bars[0 .. seen)`, of which those before `upto - 1` are as they were.
   *
   * `nextTime` is the open of the chart bar after the last one folded, when the
   * caller knows it (a history run: the dataset is in hand). The last candle is
   * then complete if that bar falls in another bucket (or after a session gap),
   * and ends with its own last bar, which `closeTime` records: 15:55 + 5 minutes
   * for a session's last hourly or daily bar, instead of a clock end that comes
   * later. Where it is not known (the live bar), `closeTime` stays unset and the
   * calendar end applies.
   */
  extend(bars: readonly Candle[], seen: number, nextTime?: number): void {
    if (this.upto >= 2 && bars[this.upto - 2] !== this.anchor) {
      this.candles.length = 0; this.upto = 0; this.before = null; this.valid = true;
      this.session = null; this.prevT = undefined; this.curKey = "";
    }
    if (!this.valid) return;
    let i = this.upto;
    if (i > 0) {
      i--;   // the last bar may have been re-ticked: undo it, fold it again
      if (this.before === null) this.candles.pop();
      else this.candles[this.candles.length - 1] = this.before;
      this.session = this.saved.session; this.prevT = this.saved.prevT; this.curKey = this.saved.curKey;
    }
    for (; i < seen; i++) {
      const bar = bars[i];
      this.saved = { session: this.session, prevT: this.prevT, curKey: this.curKey };
      const key = this.keyOf(bar.time);
      if (!Number.isFinite(this.intraday ? 0 : periodIndex(bar.time, this.spec))) { this.candles.length = 0; this.valid = false; this.upto = seen; this.anchor = undefined; return; }
      if (this.curKey !== key || this.candles.length === 0) {
        this.candles.push({ ...bar });
        this.before = null;
        this.curKey = key;
        continue;
      }
      const last = this.candles[this.candles.length - 1];
      this.before = { ...last };
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
      last.volume += bar.volume;
    }
    this.upto = seen;
    this.anchor = seen >= 2 ? bars[seen - 2] : undefined;
    // Complete? Only if the bar after the last one is known to open elsewhere.
    const last = this.candles[this.candles.length - 1];
    if (last && this.chartMs !== undefined && seen > 0) {
      const lastBar = bars[seen - 1];
      if (nextTime !== undefined && this.peekKey(nextTime) !== this.curKey) last.closeTime = lastBar.time + this.chartMs;
      else delete last.closeTime;
    }
  }
}
