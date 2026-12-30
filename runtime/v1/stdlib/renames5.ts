/**
 * The v4 → v5 rename table.
 *
 * ── What this is ────────────────────────────────────────────────────────────
 *
 * v5 is, in bulk, one enormous renaming. §4a of the migration guide moves the
 * entire technical-analysis library under `ta.`, the maths under `math.`, the
 * data requests under `request.`, the ticker constructors under `ticker.` and
 * string handling under `str.`. Nothing about what any of them MEAN changed:
 * `sma(close, 20)` and `ta.sma(close, 20)` are the same function.
 *
 * So this is DATA, exactly as ./renames.ts is for v3 → v4, and it shares that
 * file's `RenameSpec` shape. Each entry names the v5 spelling and the v4
 * registry key it renames, and the alias inherits that key's entry wholesale —
 * `uses_context`, `is_getter`, `args`, `returns`, `ref`. Re-implementing
 * `ta.sma` beside `sma` would be two things to keep in step with no test that
 * could catch them drifting.
 *
 * ── The source list, and the two names that are not on it ───────────────────
 *
 * The lists below are transcribed from docs/common/VERSIONS.md §4a,
 * which in turn is transcribed from TradingView's v4 → v5 migration guide.
 *
 * `trix` is the exception: it does not appear in the guide's enumeration and is
 * moved here anyway, because the rule the guide states is that the
 * technical-analysis library moved to `ta.` — the enumeration is the list of
 * members, not a set of exceptions to it.
 *
 * `fixnan` was treated the same way and that was WRONG. It is na HANDLING, like
 * `na` and `nz`, and none of that family moved. The argument for moving it
 * cited conformance/v5/golden/harness_state.pine calling `ta.fixnan` — which
 * was circular: the generator produced that spelling from this very list.
 * TradingView's own compiler settled it, rejecting the generated harness with
 *
 *     Could not find function or function reference 'ta.fixnan'
 *
 * so `ta.fixnan` does not resolve here either. The FLAT name is the v5
 * spelling, and the next block keeps it.
 *
 * ── The bar counter is NOT here ─────────────────────────────────────────────
 *
 * `n` → `bar_index` happened at v4 and v5 inherits it. It is a poison pill on
 * the language profile rather than an alias, for the reasons in ./renames.ts.
 *
 * ── Source ──────────────────────────────────────────────────────────────────
 *
 * https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-5/
 * transcribed into docs/common/VERSIONS.md §4.
 */

import type { RenameSpec } from "./renames";

const group = (namespace: string, names: readonly string[]): RenameSpec[] =>
    names.map(n => ({ to: `${namespace}.${n}`, from: n }));

/**
 * The technical-analysis library.
 *
 * The migration guide lists ~65 members; only the ones this engine actually
 * implements are named, because a rename pointing at a missing source is an
 * error (see V5_REGISTRY in ./index.ts) rather than a placeholder. The volume
 * family — accdist, iii, nvi, obv, pvi, pvt, wad, wvad — is here from v4's
 * flat names, as probed on TradingView at v4, v5 and v6.
 */
const TA = group("ta", [
    "accdist", "alma", "atr", "barssince", "bb", "bbw", "cci", "change", "cmo", "cog",
    "correlation", "cross", "crossover", "crossunder", "cum", "dev", "dmi",
    "ema", "falling", "highest", "highestbars", "hma", "iii", "kc", "kcw",
    "linreg", "lowest", "lowestbars", "macd", "median", "mfi", "mode", "mom", "nvi", "obv",
    "percentile_linear_interpolation", "percentile_nearest_rank", "percentrank",
    "pivothigh", "pivotlow", "pvi", "pvt", "range", "rising", "rma", "roc", "rsi", "sar",
    "sma", "stdev", "stoch", "supertrend", "swma", "tr", "trix", "tsi",
    "valuewhen", "variance", "vwap", "vwma", "wad", "wma", "wpr", "wvad",
]);

/**
 * The maths library.
 *
 * `random`, `todegrees`, `toradians` and `round_to_mintick` ARE here. They were
 * previously excluded on the grounds that they had no v1–v4 spelling to inherit
 * from; TradingView's v4 release notes list all four as v4 additions, so they
 * are ordinary renames like the rest of the library. See ./math.ts.
 */
const MATH = group("math", [
    "abs", "acos", "asin", "atan", "avg", "ceil", "cos", "exp", "floor", "log",
    "log10", "max", "min", "pow", "round", "sign", "sin", "sqrt", "sum", "tan",
    "random", "todegrees", "toradians", "round_to_mintick",
]);

/**
 * Data requests.
 *
 * Only `security` is a RENAME — the rest of `request.*` has no v1–v4 spelling
 * to inherit from, so `financial`, `quandl`, `dividends`, `splits` and
 * `earnings` are implemented directly in ./request.ts and reach v5 through
 * V5_ONLY_NAMESPACES instead.
 */
const REQUEST: RenameSpec[] = [{ to: "request.security", from: "security" }];

/**
 * Chart-type ticker constructors, plus `tickerid()` → `ticker.new()`.
 *
 * `ticker.new` inherits the v1–v4 FUNCTION `tickerid(prefix, ticker, session)`,
 * which is the thing v5 renamed. The ticker-id STRING is a different built-in
 * and is `syminfo.tickerid` from v4 on — see runtime/v1/stdlib/syminfo.ts for
 * why the two were one entry here until now, and what that cost.
 */
const TICKER: RenameSpec[] = [
    { to: "ticker.heikinashi", from: "heikinashi" },
    { to: "ticker.new", from: "tickerid" },
    // The non-standard chart types. All four are documented on the v3 page as
    // well as the v4 one, so they are v1–v4 flat names that v5 namespaced —
    // the same shape as heikinashi. Their implementations refuse rather than
    // approximate; see runtime/v1/stdlib/chart.ts.
    { to: "ticker.renko", from: "renko" },
    { to: "ticker.linebreak", from: "linebreak" },
    { to: "ticker.kagi", from: "kagi" },
    { to: "ticker.pointfigure", from: "pointfigure" },
];

/** Strings. The rest of `str.*` is new at v5 and lives in ./str.ts. */
const STR: RenameSpec[] = [{ to: "str.tostring", from: "tostring" }, { to: "str.tonumber", from: "tonumber" }];

/**
 * Namespaces that exist ONLY from v5, and are therefore removed from the v1–v4
 * registry views.
 *
 * They live in the ordinary stdlib source files — the runtime is one
 * implementation across versions by design — so without this list the generator
 * would make `str.length` and `matrix.new` resolvable at v1, where TradingView
 * reports `Undeclared identifier`.
 *
 * Dates, from the v5 release notes:
 *   str, math, ta, request, ticker, log, runtime   v5 launch
 *   matrix                                          May 2022
 *   map                                             August 2023
 *
 * `ta`, `math` and `ticker` carry no generated keys of their own — every member
 * arrives as an ALIAS — so listing them removes nothing today. They are here so
 * that a future `ta.*` implemented directly rather than aliased is gated by
 * default rather than by remembering to.
 */
export const V5_ONLY_NAMESPACES: readonly string[] = [
    "str", "math", "matrix", "map", "log", "runtime", "ta", "request", "ticker",
    // Presentation and chart-state namespaces, all v5:
    //   chart    chart.bg_color / fg_color (blog announcement, 2022),
    //            chart.is_standard, chart.left/right_visible_bar_time
    //   format   the price-axis and Data Window formats
    //   display  where a plot's values appear
    //   font     the two label/table typefaces
    //
    // `session` is NOT here: it is a v4 namespace (see V4_ONLY_NAMESPACES).
    // Only its four bar-position members are v5, and those are gated by name
    // in V5_ONLY_NAMES below.
    //
    // `chart` gates only the DOTTED keys. The flat v1–v3 names in
    // runtime/v1/stdlib/chart.ts — `period`, `interval`, `isdaily` — are a
    // different set of built-ins that happen to live in the same file, and
    // `isV5Only` skips a key equal to its own root, so they survive the cut.
    "chart", "format", "display", "font",
    // Drawing types added after v4:
    //   polyline  October 2023 — "polylines were introduced as drawings that
    //             sequentially connect the coordinates from an array of up to
    //             10,000 chart points"; `chart.point.new()` arrived with it,
    //             and is covered by the `chart` root above
    //   linefill  absent from every v4 release note and from all 148 v4
    //             examples vendored from the manual
    "polyline", "linefill",
    // Field selectors for the non-price `request.*` calls, and the price
    // adjustment a ticker id can carry. All v5, like the requests themselves.
    "dividends", "splits", "earnings", "adjustment", "backadjustment", "settlement_as_close",
];

/**
 * EXACT keys that exist only from v5 — the typed input functions, and the
 * dataset-extent variables.
 *
 * Separate from V5_ONLY_NAMESPACES because `input.*` is not a v5-only
 * namespace: v4 has `input.float` as a CONSTANT and v5 has it as a FUNCTION, so
 * gating the whole root would take v4's constants away with it. See the header
 * of ./inputs.ts for how one runtime object serves both readings.
 */
export const V5_ONLY_NAMES: readonly string[] = [
    // Members of namespaces that predate them, each dated from the release
    // notes. `timeframe` is a v4 namespace and `array` a v4 one, so a member
    // added years later has to be named rather than gated with its root.
    //
    //   "The typical number of seconds in the chart's timeframe."      May 2024
    //   "Converts a specified number of `seconds` into a valid
    //    timeframe string ..."                                       Sept 2023
    //   "Returns `true` on the first bar of a new `timeframe` ..."    June 2022
    //   "Returns the array's first element" / "... last element"       Jan 2023
    "timeframe.in_seconds", "timeframe.from_seconds", "timeframe.change",
    // Probe c10_v4: v4 says "Undeclared identifier 'strategy.account_currency'".
    "strategy.account_currency",
    "array.first", "array.last", "array.binary_search",
    // v5 built-ins this engine lacked until v6 needed them; their behaviour
    // is pinned against TradingView by conformance/common/v5_gaps_golden.test.ts.
    "array.sort_indices", "array.binary_search_leftmost", "array.binary_search_rightmost",
    // Probed on TradingView at v5 and v6 only; v4 is unprobed, so it stays refused
    // (array.percentrank: v4 is a TradingView compile error too).
    "array.some", "array.every", "array.abs", "array.percentrank",
    // Probed at v5 and v6 (_probes/r3a-2026-12/e1 g-std); v4 unprobed, so refused.
    "array.standardize",

    // `text` is a v4 namespace for its five alignments; wrapping is a property
    // of a BOX's text, which arrived with box text in June 2022.
    "text.wrap_auto", "text.wrap_none",

    // Strategy built-ins added after v4: the liquidation price arrived with
    // margin in v5, and trade comments in 2023.
    "strategy.margin_liquidation_price", "strategy.closedtrades.exit_comment",
    "strategy.max_drawdown_percent", "strategy.max_runup",
    "strategy.max_runup_percent", "strategy.convert_to_symbol", "strategy.convert_to_account",
    "strategy.default_entry_qty",

    // The per-trade accessors: v4 has only the two counters `strategy.closedtrades` and
    // `strategy.opentrades`. TradingView v4 refuses `strategy.closedtrades.profit(0)`,
    // `strategy.opentrades.size(0)` and `strategy.closedtrades.entry_price(0)` with
    // "Could not find function or function reference" (vprobe-drawings-2026-12 b4-out/01, 02).
    "strategy.closedtrades.entry_price", "strategy.closedtrades.exit_price",
    "strategy.closedtrades.entry_id", "strategy.closedtrades.exit_id",
    "strategy.closedtrades.entry_comment", "strategy.closedtrades.commission",
    "strategy.closedtrades.entry_bar_index", "strategy.closedtrades.exit_bar_index",
    "strategy.closedtrades.entry_time", "strategy.closedtrades.exit_time",
    "strategy.closedtrades.profit", "strategy.closedtrades.profit_percent", "strategy.closedtrades.size",
    "strategy.closedtrades.max_drawdown", "strategy.closedtrades.max_runup",
    "strategy.closedtrades.max_drawdown_percent", "strategy.closedtrades.max_runup_percent",
    "strategy.opentrades.entry_price", "strategy.opentrades.entry_bar_index",
    "strategy.opentrades.entry_id", "strategy.opentrades.entry_time", "strategy.opentrades.entry_comment",
    "strategy.opentrades.profit", "strategy.opentrades.profit_percent", "strategy.opentrades.size",
    "strategy.opentrades.commission", "strategy.opentrades.max_drawdown", "strategy.opentrades.max_runup",
    "strategy.opentrades.max_drawdown_percent", "strategy.opentrades.max_runup_percent",

    // Drawing, array, symbol and ticker members added through v5's life.
    "table.all", "table.set_border_color", "table.set_border_width",
    "table.set_frame_color", "table.set_frame_width",
    "label.style_text_outline", "label.set_text_font_family",
    "array.new_linefill", "array.percentile_nearest_rank", "array.percentile_linear_interpolation",
    "syminfo.pricescale", "syminfo.minmove", "syminfo.sector", "syminfo.industry",
    "syminfo.country", "syminfo.expiration_date",
    "ticker.standard", "syminfo.volumetype",
    "strategy.avg_trade_percent", "strategy.openprofit_percent",
    "syminfo.shares_outstanding_float", "syminfo.shares_outstanding_total", "syminfo.employees",
    "syminfo.shareholders", "syminfo.recommendations_buy", "syminfo.recommendations_buy_strong",
    "syminfo.recommendations_date", "syminfo.recommendations_hold", "syminfo.recommendations_sell",
    "syminfo.recommendations_sell_strong", "syminfo.recommendations_total",
    "syminfo.target_price_average", "syminfo.target_price_date", "syminfo.target_price_estimates",
    "syminfo.target_price_high", "syminfo.target_price_low", "syminfo.target_price_median",

    "input.int", "input.float", "input.bool", "input.string", "input.color",
    "input.timeframe", "input.session", "input.symbol", "input.source",
    "input.time", "input.price", "input.text_area",
    // June 2024, with enums: they "enable convenient dropdown input creation
    // with the new input.enum() function".
    "input.enum",

    // Added December 2021, per the v5 release notes: "Added new built-in
    // variables that return the bar_index and time values of the last bar in
    // the dataset. Their values are known at the beginning of the script's
    // calculation." Flat names rather than a namespace, so they are listed
    // here rather than in V5_ONLY_NAMESPACES. See ./dataset.ts.
    "last_bar_index", "last_bar_time", "hlcc4",

    // The `session` NAMESPACE is v4 (April 2021 for its three market-state
    // booleans; `session.regular` is in the v4 manual). These four are not:
    // they appear in no v4 release note and in none of the 148 v4 examples
    // vendored from the manual, so they are gated by exact key rather than by
    // root. See ./session.ts.
    "session.isfirstbar", "session.isfirstbar_regular",
    "session.islastbar", "session.islastbar_regular",
];

/**
 * Plot styles v5 ADDS, which are therefore values rather than renames.
 *
 * `plot.style_stepline_diamond` has no v1–v4 spelling — the style itself is
 * new — so there is nothing for it to inherit from, and it is declared here the
 * way `plot.style_cross` is in the v4 table: by value.
 */
const PLOT_STYLES_V5: RenameSpec[] = [
    { to: "plot.style_stepline_diamond", value: "stepline_diamond" },
    // A step line that, like `linebr`, leaves a gap across `na`.
    { to: "plot.style_steplinebr", value: "steplinebr" },
];

export const V5_RENAMES: readonly RenameSpec[] = [
    ...TA,
    ...MATH,
    ...REQUEST,
    ...TICKER,
    ...STR,
    ...PLOT_STYLES_V5,
];

/**
 * v4 spellings that v5 removes with NO replacement of the same meaning.
 *
 * `iff(cond, t, f)` becomes the ternary `cond ? t : f`, and `offset(x, n)`
 * becomes `x[n]` — neither is a rename, so neither can be an alias. `offset` is
 * absent from the list because it is absent from the registry at every version.
 *
 * The two `input.*` entries are removals of a different kind: the CONSTANT is
 * gone and a FUNCTION of a different name replaced it (`integer` → `int`,
 * `resolution` → `timeframe`, §4c). The other six constants keep their
 * spelling, so they are not removed — they are re-declared as functions by
 * V5_ONLY_NAMES above.
 */
const V5_DROPPED: readonly string[] = [
    "iff", "input.integer", "input.resolution", "offset",
    // v4-only spellings added by value (see LABEL_STYLES in ./renames.ts); not
    // probed at v5, so they stay as they were: refused.
    "label.style_labelup", "label.style_labeldown",
];

/**
 * Every v4 spelling that is not writable at v5.
 *
 * The `from` side of every rename above, plus the outright removals. Removal is
 * what makes a v5 script fail on `sma(close, 20)` the way TradingView does,
 * instead of silently accepting both dialects — which is the failure mode this
 * whole table exists to prevent.
 */
export const V5_REMOVED: readonly string[] = (() => {
    const removed = new Set(
        V5_RENAMES.map(r => r.from).filter((f): f is string => Boolean(f)),
    );
    for (const name of V5_DROPPED) removed.add(name);

    // `syminfo.tickerid` is the SOURCE of `ticker.new` but survives v5 under its
    // own spelling: it is a live v5 variable, and only the FUNCTION moved. See
    // the note on TICKER above for why one entry currently serves both.
    removed.delete("syminfo.tickerid");

    // `fixnan` was never renamed, so it is no longer in the TA group above and
    // nothing here has to put it back. TradingView's v5 plots page writes
    //
    //     pivotHigh = fixnan(ta.pivothigh(3,3))
    //
    // with `ta.` on one call and not the other, its prose links the word to the
    // reference entry `#fun_fixnan` rather than `#fun_ta.fixnan`, and the
    // v4-to-v5 migration guide lists no rename for it. Three of TradingView's
    // published v5 examples were rejected by treating it as one, and
    // TradingView's compiler rejects `ta.fixnan` outright.
    //
    // Kept as an assertion rather than deleted: if a future edit puts it back
    // into a rename group, the flat spelling would silently stop resolving.
    if (removed.has("fixnan")) {
        throw new Error(
            "`fixnan` was marked as renamed at v5. It was not — TradingView " +
            "rejects `ta.fixnan`. See the note above the TA group.",
        );
    }

    return [...removed];
})();

/**
 * v5 positional orders that differ from the order of this engine's
 * parameters, mapped by NAME the way V6_POSITIONAL is for v6.
 *
 * `strategy.exit`: v5's reference puts `comment_profit`, `comment_loss` and
 * `comment_trailing` between `comment` and `when`. The engine's signature keeps
 * v4's order, where `when` follows `comment`, and appends the three — so
 * without this a v5 call passing them by position bound the first to `when`
 * and the second to `alert_message`.
 */
export const V5_POSITIONAL: Readonly<Record<string, readonly string[]>> = {
    // `plotshape`/`plotchar` have no `transp` in v5: the sixth positional
    // argument is `offset`. The engine's shared signature keeps v4's `transp`
    // there, so `plotshape(x, "t", shape.labelup, location.absolute, col, -4)`
    // bound -4 to a transparency nothing reads and the markers stayed on the
    // bar their value was computed on, four bars late. TradingView draws them
    // shifted (LuxAlgo "Trendlines with Breaks", OpenChartingView screenshot
    // 15.png: each "B" sits on the breakout bar, `length` bars before the
    // confirmation).
    "plotshape": ["series", "title", "style", "location", "color", "offset", "text",
                  "textcolor", "editable", "size", "show_last", "display", "format",
                  "precision", "force_overlay"],
    "plotchar": ["series", "title", "char", "location", "color", "offset", "text",
                 "textcolor", "editable", "size", "show_last", "display", "format",
                 "precision", "force_overlay"],
    // `plotarrow` likewise: v5's fifth positional argument is `offset`.
    "plotarrow": ["series", "title", "colorup", "colordown", "offset", "minheight", "maxheight", "editable",
                  "show_last", "display", "format", "precision", "force_overlay"],
    "strategy.exit": ["id", "from_entry", "qty", "qty_percent", "profit", "limit", "loss",
                      "stop", "trail_price", "trail_points", "trail_offset", "oca_name",
                      "comment", "comment_profit", "comment_loss", "comment_trailing",
                      "when", "alert_message"],
    // `when` comes first before v6: TradingView v4 and v5 (_probes/r3s-2026-12/cab), `strategy.close_all(true, "EXP")`
    // closes with the exit signal "EXP", and `strategy.close_all(false, "NEVER")` on every bar closes nothing.
    "strategy.close_all": ["when", "comment", "alert_message", "immediately", "disable_alert"],
};

/**
 * The same for v1 to v4. `strategy.close_all(when, comment, alert_message)` at v4 (_probes/r3s-2026-12/cab t_v4, as v5
 * above); v2 and v3 take `when` alone (`strategy.close_all(true, "EXP")` does not compile there), so a single positional
 * argument is `when` there too. The engine bound it to `comment` and closed on every bar.
 */
export const V4_POSITIONAL: Readonly<Record<string, readonly string[]>> = {
    "strategy.close_all": ["when", "comment", "alert_message"],
};

/**
 * Keyword names that v5 renamed, by the name a v1-v4 script wrote, mapped to
 * the engine's parameter. Read by Context.call when binding keywords below v5.
 *
 * docs/common/VERSIONS.md §4b, from the migration guide:
 * `strategy.entry(long=)` -> `strategy.entry(direction=)`, and the same for
 * `strategy.order`. The engine's `strategy.order` calls the parameter `dir`.
 * Positionally nothing moved, so only keyword use needs this; before it
 * `strategy.entry(id = "L", long = false)` dropped the direction and opened a
 * long, or, with the argument recorded and ignored, nothing at all.
 */
export const V4_RENAMED_PARAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    "strategy.entry": { long: "direction" },
    "strategy.order": { long: "dir" },
    // v4 `crossover(x, y)`; v5 renamed them `source1`, `source2` (v5 `ta.crossover(source1 = out2,
    // source2 = out1)` dropped both and never traded).
    "cross": { x: "source1", y: "source2" },
    "crossover": { x: "source1", y: "source2" },
    "crossunder": { x: "source1", y: "source2" },
};

/**
 * Keyword names of the maths functions, by the name a script writes, mapped to the engine's parameter (the shared
 * signature keeps v4's `x`, `y`). Read by Context.call when binding keywords. TradingView probes fx1-2026-12/e6:
 * v5 and v6 compile `math.abs(number =)`, `math.round(number =, precision =)`, `math.pow(base =, exponent =)`,
 * `math.sin(angle =)` and refuse `math.abs(x =)`; v4 runs `abs(x =)`, `round(x =)`, `sqrt(x =)` and
 * `pow(base =, exponent =)` and refuses `pow(y =)`. Before this every such keyword was dropped and the call was na:
 * `math.max(math.round(number = d), 1)` handed `math.sum` a length of na.
 */
const NUMBER = { number: "x" }, ANGLE = { angle: "x" };
export const V5_KEYWORD_PARAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.fromEntries([
    ...["abs", "ceil", "exp", "floor", "log", "log10", "round", "sign", "sqrt"].map((f) => [f, NUMBER]),
    ...["acos", "asin", "atan", "cos", "sin", "tan"].map((f) => [f, ANGLE]),
    ["pow", { base: "x", exponent: "y" }],
].flatMap(([f, m]) => [[f, m], [`math.${f}`, m]]));
export const POW_KEYWORD_PARAMS: Readonly<Record<string, string>> = { base: "x", exponent: "y" };
