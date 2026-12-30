/** A reused Context forgets its deleted linefills on reset(): ids are reused, and a stale entry would answer for a live linefill. */
import { describe, it, expect } from "vitest";
import { build } from "../helpers";

describe("deletedLinefills and Context.reset()", () => {
  it("is empty after a reset of a Context that deleted a linefill", () => {
    const { ctx, exec } = build(`//@version=6
indicator("t", overlay = true)
l1 = line.new(0, 1, 1, 1)
l2 = line.new(0, 2, 1, 2)
lf = linefill.new(l1, l2, color.red)
linefill.delete(lf)
`);
    for (let i = 0; i < 3; i++) { ctx.setBar(i * 86400000, 10, 12, 9, 11, 100); exec(); ctx.finalizeBar(); }
    expect(ctx.deletedLinefills.size).toBe(3);
    ctx.reset();
    expect(ctx.deletedLinefills.size).toBe(0);
  });
});
