/**
 * A higher-timeframe bar that holds the live bar is still forming on history when a live bar follows: a
 * lookahead_on request that sees it early does not commit it, and the live bar is evaluated into it once.
 *
 *     var int k = 0
 *     k += 1
 *     x2 = request.security(syminfo.tickerid, "120", k[1], lookahead = barmerge.lookahead_on)
 *     a2 = request.security(syminfo.tickerid, "120", k)
 *     (the same for "180" and "240")
 *
 * Both requests of a timeframe run the script in one requested context. x committed the requested bar holding the
 * live bar on the history bar where lookahead_on first saw it; the live bar then ran it again on top of itself for
 * a: one count too many.
 * TradingView probe r4e4-2026-12 fbk (BINANCE:BTCUSDT 1h, live bar 02:00, v5 and v6): on the live bar a2, a3 and a4
 * are each one more than on the 01:00 bar (8713 -> 8714, 5808 -> 5809, 4356 -> 4357); the live bar opens the 2h
 * bar and is the third 1h bar of the 3h and 4h ones. The engine had 5810 and 4358 (and one more on a 2h bar the
 * history opened).
 * Seen first in cfe1a66b's last-bar table: four `ta.barssince` cells one higher than TradingView's.
 * v1 to v4 cannot write it: a `:=` variable in security() is refused there (probe varctx v4, varctx2 v2).
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const H = 3600_000;
const t0 = Date.UTC(2025, 0, 1);
const bar = (i: number) => ({ time: t0 + i * H, open: 1, high: 2, low: 0, close: 1 + (i % 3), volume: 1 });
const TFS = ["120", "180", "240"];

function run(v: number, lookahead: boolean, n: number) {
  const src = `//@version=${v}
indicator("t")
var int k = 0
k += 1
${TFS.map((tf) => `${lookahead ? `x${tf} = request.security(syminfo.tickerid, "${tf}", k[1], lookahead = barmerge.lookahead_on)\n` : ""}a${tf} = request.security(syminfo.tickerid, "${tf}", k)\nplot(a${tf}, "a${tf}")`).join("\n")}
`;
  const s = new Session();
  s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60" });
  expect(s.compile(src).errors).toEqual([]);
  const r: any = s.runHistory(Array.from({ length: n }, (_, i) => bar(i)), { realtimeFollows: true });
  expect(r.errors).toEqual([]);
  const hist = TFS.map((tf) => r.series.find((x: any) => x.title === `a${tf}`).data.at(-1).value);
  // A tick's series come in plot order.
  const values = (d: any) => d.series.map((x: any) => x.value);
  const first = values(s.tick(bar(n)));
  const second = values(s.tick({ ...bar(n), close: 9 }));
  return { hist, first, second };
}

describe("a forming higher-timeframe bar holding the live bar is evaluated once (probe fbk)", () => {
  for (const v of [5, 6]) {
    for (const lookahead of [true, false]) {
      it(`v${v}${lookahead ? ", with a lookahead_on request beside it" : ""}: one more than at the previous close`, () => {
        // Live bar at hour 26 (02:00): it opens the 2h bar, and is the third of the 3h and 4h bars.
        const { hist, first, second } = run(v, lookahead, 26);
        expect(first).toEqual(hist.map((x: number) => x + 1));
        expect(second).toEqual(first);
      });
    }
    it(`v${v}: the live bar the second of a 2h bar the history opened`, () => {
      const { hist, first } = run(v, true, 27);
      expect(first[0]).toBe(hist[0] + 1);
    });
  }
});
