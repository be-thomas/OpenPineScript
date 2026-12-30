/**
 * Method calls across two imported libraries, the second importing the first.
 *
 * TradingView ran 8e-corpus script 2fc6ba4b (Alien_Algorithms/NeuraLib/1 with NeuraLib_Models/1) through history.
 * The engine stopped it with "Cannot access the 'outFeatures' field of an undefined object" because:
 *   - `model.blockArray.size()`, the model coming from NeuraLib's function, so of no type the emitter could read,
 *     went to NeuraLib_Models' only `size`, `size(PrioritizedReplayBuffer self)`, which read a field of the array
 *     and gave na. Pine dispatches on the receiver: an array's `size()` is array.size.
 *   - inside NeuraLib_Models, `model.blockArray.size()` on its `nl.Sequential` parameter called its own `size` too.
 *   - `model.globalAvgPool1d(...)` on a `var nl.Sequential model` went to NeuraLib's `globalAvgPool1d(MatrixTensor)`
 *     because the type is qualified with `nl`, though NeuraLib_Models' `globalAvgPool1d(nl.Sequential)` takes it.
 * Libraries cannot be published to TradingView from a probe, so the shape is rebuilt here with two small ones.
 */
import { describe, it, expect } from "vitest";
import { Session } from "../../runtime/v1/session";

const core = `//@version=6
library("Core")
export type Blk
    int width = 0
export type Tensor
    float v = 0.0
export type Seq
    string name
    array<Blk> blocks
export sequential(string name = "m") =>
    Seq.new(name, array.new<Blk>())
export method add(Seq m, int width) =>
    m.blocks.push(Blk.new(width))
    m
export method pool(Tensor self) =>
    -1
`;

const models = `//@version=6
library("Models")
import me/Core/1 as nl
export type Buffer
    array<float> rows
export method size(Buffer self) =>
    self.rows.size() * 100
_lastWidth(nl.Seq model) =>
    int n = model.blocks.size()
    nl.Blk last = model.blocks.get(n - 1)
    last.width
export method pool(nl.Seq model) =>
    model.add(_lastWidth(model) / 2)
`;

const bars = Array.from({ length: 3 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1) + i * 3600e3, open: 100, high: 102, low: 99, close: 101, volume: 1,
}));

describe("library method dispatch", () => {
  it("an array's size() beside a library's size(Buffer), and the library whose method takes the receiver", () => {
    const s = new Session();
    s.setChart({ symbol: "BINANCE:BTCUSDT", timeframe: "60", type: "crypto", currency: "USDT", timezone: "Etc/UTC", session: "24x7" });
    const c: any = s.compile(`//@version=6
indicator("lib dispatch")
import me/Core/1 as nl
import me/Models/1 as models
var nl.Seq model = nl.sequential("x")
if barstate.isfirst
    m = nl.sequential("y").add(40)
    model := m.pool()
plot(nl.sequential("z").add(8).blocks.size(), title = "chained")
plot(model.blocks.size(), title = "blocks")
plot(model.blocks.get(model.blocks.size() - 1).width, title = "last")
`, { libraries: { "me/Core/1": core, "me/Models/1": models } } as any);
    expect(c.errors).toEqual([]);
    const r: any = s.runHistory(bars);
    expect(r.errors ?? []).toEqual([]);
    const at = (t: string) => r.series.find((x: any) => x.title === t).data[2].value;
    expect(at("chained")).toBe(1);
    expect(at("blocks")).toBe(2);
    expect(at("last")).toBe(20);
  });
});
