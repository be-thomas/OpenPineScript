/**
 * runtime/v1/stdlib/jmath/x86rt.ts: imul64 (low 64 bits of a 64 x 64 product) and cvtq (cvttsd2si to 64 bits)
 * work on Numbers, not BigInt (PR #46 review: 13-14 calls per sin/cos/tan). They must give the same bits as the
 * BigInt definitions they replaced, which are the reference here; math_hotspot_libm_tv.test.ts pins the
 * functions built on them to TradingView's values.
 */
import { describe, it, expect } from "vitest";
import { imul64, cvtq, R } from "../../runtime/v1/stdlib/jmath/x86rt";

function imul64Ref(al: number, ah: number, bl: number, bh: number): [number, number] {
  const r = BigInt.asUintN(64, ((BigInt(ah) << 32n) | BigInt(al)) * ((BigInt(bh) << 32n) | BigInt(bl)));
  return [Number(r & 0xffffffffn), Number(r >> 32n)];
}
function cvtqRef(d: number): [number, number] {
  const v = Math.trunc(d);
  const r = Number.isFinite(v) && v >= -9223372036854775808 && v < 9223372036854775808 ? BigInt.asUintN(64, BigInt(v)) : 0x8000000000000000n;
  return [Number(r & 0xffffffffn), Number(r >> 32n)];
}
let seed = 0x9e3779b9;
const r32 = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>>= 0); };

describe("jmath x86rt without BigInt", () => {
  it("imul64 matches the BigInt product on edge and random operands", () => {
    const edges = [0, 1, 2, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff];
    let bad = 0;
    const check = (a: number, b: number, c: number, d: number) => {
      imul64(a, b, c, d);
      const [l, h] = imul64Ref(a, b, c, d);
      if (R.l !== l || R.h !== h) bad++;
    };
    for (const a of edges) for (const b of edges) for (const c of edges) for (const d of edges) check(a, b, c, d);
    for (let i = 0; i < 200_000; i++) check(r32(), r32(), r32(), r32());
    expect(bad).toBe(0);
  });

  it("cvtq matches the BigInt conversion, out-of-range and NaN included", () => {
    const f = new Float64Array(1), u = new Uint32Array(f.buffer);
    const xs = [0, -0, 0.5, -0.5, 1, -1, 2 ** 32, -(2 ** 32), 2 ** 32 - 1, -(2 ** 32) + 1, 2 ** 53, -(2 ** 53), 2 ** 63,
      -(2 ** 63), 2 ** 63 - 1024, -(2 ** 63) + 1024, 2 ** 64, NaN, Infinity, -Infinity, 1e12, -1e12, -4294967296.7];
    for (let i = 0; i < 100_000; i++) {
      u[0] = r32(); u[1] = r32(); xs.push(f[0]);
      xs.push((r32() / 2 ** 32 - 0.5) * 2e12, (r32() / 2 ** 32 - 0.5) * 2 ** (r32() % 70));
    }
    let bad = 0;
    for (const x of xs) {
      cvtq(x);
      const [l, h] = cvtqRef(x);
      if (R.l !== l || R.h !== h) bad++;
    }
    expect(bad).toBe(0);
  });
});
