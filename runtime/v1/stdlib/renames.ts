/**
 * The v3 → v4 rename table.
 *
 * ── What this is ────────────────────────────────────────────────────────────
 *
 * §3a of the v3→v4 migration guide is a pure alias list: v4 moved a pile of
 * loose globals into namespaces and changed nothing about what they mean.
 * `red` became `color.red`, `period` became `timeframe.period`, `ticker` became
 * `syminfo.ticker`. Same value, same implementation, new spelling.
 *
 * So this is DATA, not code. Each entry names the v4 spelling and the v1–v3
 * registry key it renames, and the alias inherits that key's entry wholesale —
 * `uses_context`, `is_getter`, `args`, `returns`, `ref`. Re-implementing
 * `timeframe.period` as a second function beside `period` would be two things
 * to keep in step with no test that could catch them drifting.
 *
 * ── The bar counter is NOT here ─────────────────────────────────────────────
 *
 * `n` → `bar_index` is the one rename that is not an alias: v4 REMOVES `n`.
 * Every other old spelling below is also removed at v4, but they are removed by
 * absence from v4's registry view, which costs nothing. The bar counter needs a
 * real poison pill because the runtime binds it directly as a series rather
 * than through the registry — so it lives in LANGUAGE_PROFILES[4].banned.
 *
 * ── Source ──────────────────────────────────────────────────────────────────
 *
 * https://www.tradingview.com/pine-script-docs/migration-guides/to-pine-version-4/
 * transcribed into docs/common/VERSIONS.md §3a.
 */

/** One rename: the v4 spelling, and where its value comes from. */
export interface RenameSpec {
  /** The v4 spelling, e.g. "color.red". */
  readonly to: string;
  /** The v1–v3 registry key it renames, e.g. "red". */
  readonly from?: string;
  /**
   * A literal, for the handful of v4 constants with no reachable v1–v3
   * spelling in this engine. Used only where `from` genuinely cannot be given.
   */
  readonly value?: unknown;
}

const group = (namespace: string, names: readonly string[], prefix = ""): RenameSpec[] =>
  names.map(n => ({ to: `${namespace}.${prefix}${n}`, from: n }));

/**
 * The 17 named colours. v4 keeps every one, moved under `color.`.
 */
const COLORS = group("color", [
  "aqua", "black", "blue", "fuchsia", "gray", "green", "lime", "maroon",
  "navy", "olive", "orange", "purple", "red", "silver", "teal", "white",
  "yellow",
]);

/**
 * `input()`'s `type=` constants. The FUNCTION `input()` keeps its flat name in
 * v4 — only the type constants move — so `input` is deliberately absent from
 * the removal list at the bottom of this file.
 */
const INPUT_TYPES: RenameSpec[] = [
  ...group("input", [
    "integer", "float", "bool", "string", "resolution", "session", "symbol",
    "source",
  ]),
  // `input.color` is a v4 ADDITION rather than a rename — v3 has no input type
  // constant of that name, and flat `color` at v3 is the `color()` function.
  // The v4 release notes introduce it directly:
  //
  //     color c_labelColor = input(color.green, "Main Color", input.color)
  //
  // so it is declared by value, the way `plot.style_cross` is. v5 turns the
  // same spelling into a FUNCTION, which V5_ONLY_NAMES installs over this.
  { to: "input.color", value: "color" },
  // `input.time` is the same kind of v4 constant: TradingView v4 compiles
  // `input(defval = timestamp(...), type = input.time)` and returns the
  // timestamp (dev-docs/tv-parity/_probes/corpus98/p1_v4_input_time, 2026-11-14).
  // v5's `input.time()` function takes over the spelling via V5_ONLY_NAMES.
  { to: "input.time", value: "time" },
];

/**
 * Plot styles gain a `style_` prefix as well as a namespace:
 * `histogram` → `plot.style_histogram`.
 */
const PLOT_STYLES: RenameSpec[] = [
  ...group("plot", ["histogram", "line", "stepline", "area", "columns",
                    "circles", "linebr", "areabr"], "style_"),
  // v3's plot style `cross` is unreachable in this engine: the flat name `cross`
  // resolves to ta.cross(). Pine keeps functions and variables in separate
  // namespaces and can tell them apart; one flat registry cannot, and the
  // function won. v4 removes the ambiguity by renaming the style, so the v4
  // spelling CAN be given a value even though the v3 one cannot.
  { to: "plot.style_cross", value: "cross" },
];

/**
 * v4 also spells two label styles without the underscore, and draws the same
 * shapes as `label.style_label_up` / `label.style_label_down` (TradingView
 * drawing styles "lup" / "ldn", dev-docs/tv-parity/_probes/corpus98/
 * p3_v4_label_styles, 2026-11-14). By value, because the underscore forms are
 * v4-only keys and so not in the v1–v3 view an alias would inherit from. v5/v6
 * were not probed: V5_DROPPED keeps them refused there.
 */
const LABEL_STYLES: RenameSpec[] = [
  { to: "label.style_labelup", value: "label_up" },
  { to: "label.style_labeldown", value: "label_down" },
];

/** hline styles, same shape: `dotted` → `hline.style_dotted`. */
const HLINE_STYLES = group("hline", ["dotted", "dashed", "solid"], "style_");

/** Weekday constants. */
const WEEKDAYS = group("dayofweek", [
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
]);

/**
 * Chart-timeframe globals. `interval` is the one that also changes NAME rather
 * than just gaining a namespace.
 */
const TIMEFRAME: RenameSpec[] = [
  ...group("timeframe", ["period", "isintraday", "isdaily", "isweekly", "ismonthly"]),
  { to: "timeframe.multiplier", from: "interval" },
];

/** Symbol information. */
const SYMINFO: RenameSpec[] = [
  { to: "syminfo.ticker", from: "ticker" },
  { to: "syminfo.tickerid", from: "tickerid" },
];

/**
 * Namespaces that exist ONLY from v4, and are therefore removed from the v1–v3
 * registry view.
 *
 * They live in the ordinary stdlib source files — the runtime is one
 * implementation across versions by design — so without this list the
 * generator would make `array.new_float` and `label.new` resolvable at v1,
 * where TradingView reports `Undeclared identifier`.
 *
 * Dates, from the v4 release notes:
 *   line, label      June 2019
 *   array            September 2020
 *   box, table       May 2021
 *
 * `xloc`, `yloc`, `extend`, `position` and `text` are the constant namespaces
 * that only exist to parameterise the above, so they are v4-only for the same
 * reason.
 */
export const V4_ONLY_NAMESPACES: readonly string[] = [
  "array", "line", "label", "box", "table",
  "xloc", "yloc", "extend", "position", "text", "order",
  // `session` is v4, not v5. From the v4 release notes, April 2021:
  //
  //   "session.ismarket - returns true if the current bar is a part of the
  //    regular trading hours ... session.ispremarket ... session.ispostmarket"
  //
  // and `session.regular` appears in the v4 manual's own extended-session
  // examples. The four `is*bar*` members ARE v5 and are gated by name in
  // renames5.ts — a namespace can arrive in one version and grow in another.
  //
  // The flat v1–v3 `session` input-type constant is untouched: the gate skips a
  // key equal to its own root.
  "session",

  // Not a namespace a script can spell — see the header of ./cast.ts. `cast.*`
  // is listed here so the three casting functions land in v4's namespace
  // registry, which is where index.ts picks them up and re-keys them onto the
  // flat names `float`, `bool` and `string`.
  "cast",
];

/**
 * FLAT names that exist only from v4 — the indicator functions TradingView
 * added in March 2020.
 *
 * Separate from V4_ONLY_NAMESPACES because these are not namespaces: they are
 * bare function names sitting in the same flat space as `sma` and `rsi`, so
 * gating them needs an exact-name list rather than a root-prefix one.
 *
 * Until this existed, a //@version=3 script calling `bb()` compiled and ran
 * here while TradingView answered
 *
 *     Could not find function or function reference 'bb'
 *
 * — a parity gap in the opposite direction from most: the engine was too
 * permissive, not too strict. It was recorded in conformance/golden/README.md
 * as unfixable-for-now, because gating it would have made
 * golden/v4/harness_builtins.pine unrunnable while v4 had no pipeline. It has
 * one now, so the gate costs nothing.
 *
 * The volume family — obv, pvt, nvi, pvi, iii, wad, wvad — is gated here too.
 * TradingView probes (dev-docs/tv-parity/_probes/volume-builtins, run-20261113-v1v3)
 * show these seven are `Undeclared identifier` at v1–v3 and exist from v4.
 * `accdist` is NOT here: it exists at v1–v3 with values identical to v4's, so
 * every version shares one implementation.
 */
export const V4_ONLY_NAMES: readonly string[] = [
    "bb", "wpr", "mfi",
    "bbw", "kc", "kcw", "hma", "cmo", "dmi", "supertrend",
    "range", "median", "mode",
    "iii", "nvi", "obv", "pvi", "pvt", "wad", "wvad",

    // The rest of the March-2020 and 2021 batches, from the v4 release notes:
    //
    //   "todegrees(radians) … toradians(degrees) … random(min, max, seed) -
    //    returns a pseudo-random value."
    //   "New function was added: round_to_mintick(x)"
    //   "New variable was added: time_tradingday" (February 2021)
    //   "New argument for time and time_close functions was added: timezone"
    //    (July 2021 — so time_close predates it, and it is absent from the v3
    //    documentation, which places it in v4)
    //   "max_bars_back function to control series variables internal history
    //    buffer sizes" and "functions for explicit type casting" (June 2019)
    "random", "todegrees", "toradians", "round_to_mintick",
    // v4–v6 by probe (dev-docs/tv-parity/_probes/corpus98/p6_v{4,5,6}_entry_name,
    // 2026-11-14); v2 and v3 were not probed and keep refusing it.
    "strategy.position_entry_name",
    "time_close", "time_tradingday", "max_bars_back", "int",

    // The May-2021 colour batch. Every other member of it — color.rgb,
    // color.r/g/b/t — was already implemented and gated; from_gradient was
    // missed, and a missing MEMBER of a real namespace fails silently.
    "color.from_gradient",

    // `alert()` and its frequency constants. v3 has `alertcondition()` only —
    // the v3 documentation has no `alert(` anywhere — so this is v4+.
    "alert", "alert.freq_once_per_bar", "alert.freq_once_per_bar_close",
    "alert.freq_all",

    // Seconds-based timeframes, and the `is*` member that reports one. The
    // other five `timeframe.is*` are v1–v3 flat names the table below renames;
    // this one never had a flat spelling because seconds postdate them.
    "timeframe.isseconds", "timeframe.isminutes", "timeframe.isdwm", "timeframe.isticks",

    // The only two `syminfo.` members that are v4.
    //
    // The NAMESPACE is not a v4 addition, which is the opposite of what this
    // list used to say. The v3-to-v4 migration guide renames exactly two things
    // into it — "The `ticker` and `tickerid` variables are renamed to
    // `syminfo.ticker` and `syminfo.tickerid` respectively" — and renames
    // nothing to `syminfo.mintick`, `syminfo.prefix`, `syminfo.pointvalue`,
    // `syminfo.currency` or `syminfo.timezone`. A member that v4 did not rename
    // already had its dotted spelling, and TradingView's v3-archive
    // documentation confirms it directly: two `//@version=2` examples on the
    // strategies and how-tos pages read `syminfo.mintick` and `syminfo.prefix`.
    //
    // How far back beyond v2 that goes cannot be checked — there is no archived
    // v1 documentation — so the namespace is treated as always having been
    // there, and only what the guide names is gated.
    "syminfo.ticker", "syminfo.tickerid",

    // The one `str.` name that predates the namespace's own version.
    //
    // `str.*` is v5 — `tostring` becomes `str.tostring`, and the other twenty
    // members arrive with it — but `str.replace_all` is on the v4 manual's
    // TABLES and ARRAYS pages, inside `//@version=4` examples:
    //
    //     _s := str.replace_all(_s, "25", "00")
    //
    // under "Produces a string format usable with tostring() to restrict
    // precision to ticks". It is the ONLY `str.` name any v4 example spells,
    // which is why the namespace stays v5 and this one member is named here.
    "str.replace_all",

    // Probed on TradingView at v4 only (a chart run of
    // `array.size(str.split("a,b,c", ","))` plots 3); v1-v3 stay refused.
    "str.split",

    // TradingView ran //@version=4 scripts using each of these (errors stream, 2026-12):
    //   str.format             5b4181b715, ca8e503306, b220e6e990
    //   tickerid(..., adjustment.splits)   4da14d069f, 9ceef74621, 0d160cd0d9
    //   tonumber(timeframe.period)          a1aa446c81, 70107af107, 2c606af78c, 06079b8e9a
    "str.format", "str.length",
    "adjustment.none", "adjustment.splits", "adjustment.dividends",
    "tonumber",
];

export const V4_RENAMES: readonly RenameSpec[] = [
  ...COLORS,
  ...INPUT_TYPES,
  ...PLOT_STYLES,
  ...LABEL_STYLES,
  ...HLINE_STYLES,
  ...WEEKDAYS,
  ...TIMEFRAME,
  ...SYMINFO,
];

/**
 * The v1–v3 spellings v4 removes.
 *
 * Every `from` above, minus the names that survive v4 under their old spelling
 * because something ELSE of that name is what moved. `line` is the clearest
 * case: `plot.style_line` is the renamed constant, but v4 also has a `line`
 * DRAWING type, so the word itself is very much still in the language.
 *
 * Removal is what makes a v4 script fail on a v3 spelling the way TradingView
 * does, instead of silently accepting both dialects.
 */
export const V4_REMOVED: readonly string[] = (() => {
  const removed = new Set(
    V4_RENAMES.map(r => r.from).filter((f): f is string => Boolean(f)),
  );
  // `line` and `area` are removed as PLOT STYLES but the words remain in v4 —
  // `line` as a drawing type, `area` only ever as a style. Keeping `line`
  // spellable matters; `area` is genuinely gone.
  removed.delete("line");

  // `tickerid` is the same shape, and the migration guide says so in as many
  // words: "The `ticker` and `tickerid` VARIABLES are renamed to
  // `syminfo.ticker` and `syminfo.tickerid` respectively." Only the variables.
  // The FUNCTION `tickerid(prefix, ticker, session)` is still v4 — it appears
  // in three of TradingView's own v4 examples — and does not become
  // `ticker.new` until v5.
  removed.delete("tickerid");

  // `heikenashi`, the older spelling of `heikinashi`, is known only at v1 (chart.ts).
  removed.add("heikenashi");
  // v1-v3's flat `isdwm` (chart.ts); v4 spells it `timeframe.isdwm`.
  removed.add("isdwm");
  return [...removed];
})();

/**
 * Pine names this engine knows about and deliberately does NOT implement.
 *
 * Empty. It held the volume family (accdist, iii, nvi, obv, pvi, pvt, wad,
 * wvad) while v1–v3 were unprobed. TradingView probes
 * (dev-docs/tv-parity/_probes/volume-builtins, run-20261113-v1v3 and
 * run-20261113-accdist-v1v3) settled it: at v1–v3 `accdist` exists with values
 * identical to v4's, and the other seven are compile errors (TradingView says
 * `Undeclared identifier`; the V4_ONLY_NAMES gate here says the name "is not
 * available in Pine Script v3", which is also a compile-time refusal).
 *
 * The mechanism stays: runtime/v1/index.ts binds a name listed here as a poison
 * pill that throws only when READ, and the transpiler skips its
 * undeclared-identifier check for it. A name goes here when it is real Pine but
 * this engine cannot yet run it, because "absent from the registry" and "not a
 * Pine name at all" must not produce the same diagnostic.
 */
export const UNIMPLEMENTED_BUILTINS: ReadonlySet<string> = new Set<string>();
