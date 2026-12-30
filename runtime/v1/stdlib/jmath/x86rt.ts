// Runtime shared by the code translate2.py generates from HotSpot's x86_64 libm stubs.
import { RCP12 } from "./log";
const XB = new ArrayBuffer(256);
export const F = new Float64Array(XB), U = new Uint32Array(XB), W = new Uint16Array(XB), S = new Float32Array(XB);
export const R = { l: 0, h: 0, cf: false, zf: false, sf: false, of: false };
export function sub64(al: number, ah: number, bl: number, bh: number, borrow: number) {
    let l = al - bl - borrow; const b = l < 0 ? 1 : 0; l = l >>> 0;
    const hf = ah - bh - b; const h = hf >>> 0;
    R.l = l; R.h = h; R.cf = hf < 0; R.zf = l === 0 && h === 0; R.sf = h >= 0x80000000; R.of = (((ah ^ bh) & (ah ^ h)) >>> 31) === 1;
}
export function add64(al: number, ah: number, bl: number, bh: number, _c: number) {
    let l = al + bl; const c = l > 0xffffffff ? 1 : 0; l = l >>> 0;
    const hf = ah + bh + c; const h = hf >>> 0;
    R.l = l; R.h = h; R.cf = hf > 0xffffffff; R.zf = l === 0 && h === 0; R.sf = h >= 0x80000000; R.of = ((~(ah ^ bh) & (ah ^ h)) >>> 31) === 1;
}
// The low 64 bits of a 64 x 64 product, in Numbers: al * bl in full from 16-bit halves (every partial sum stays below
// 2^32), plus the low halves of the cross products. Bit-identical to the BigInt product on 5M random and 6,561 edge
// operands (PR #46 review), about 40x faster.
export function imul64(al: number, ah: number, bl: number, bh: number) {
    const a0 = al & 0xffff, a1 = al >>> 16, b0 = bl & 0xffff, b1 = bl >>> 16;
    const m1 = a1 * b0 + ((a0 * b0) >>> 16);
    const m2 = a0 * b1 + (m1 & 0xffff);
    const hi = a1 * b1 + (m1 >>> 16) + (m2 >>> 16);
    R.l = Math.imul(al, bl) >>> 0;
    R.h = (hi + Math.imul(al, bh) + Math.imul(ah, bl)) >>> 0;
}
export function shl64(l: number, h: number, c: number) {
    if (c === 0) { R.l = l; R.h = h; } else if (c >= 32) { R.h = (l << (c - 32)) >>> 0; R.l = 0; } else { R.h = ((h << c) | (l >>> (32 - c))) >>> 0; R.l = (l << c) >>> 0; }
}
export function shr64(l: number, h: number, c: number) {
    if (c === 0) { R.l = l; R.h = h; } else if (c >= 32) { R.l = h >>> (c - 32); R.h = 0; } else { R.l = ((l >>> c) | (h << (32 - c))) >>> 0; R.h = h >>> c; }
}
export function addq2(i: number, j: number) { const l = U[i] + U[j]; const c = l > 0xffffffff ? 1 : 0; U[i] = l; U[i + 1] = U[i + 1] + U[j + 1] + c; }
export function shlq2(i: number, c: number) { shl64(U[i], U[i + 1], c >= 64 ? 0 : c); if (c >= 64) { R.l = 0; R.h = 0; } U[i] = R.l; U[i + 1] = R.h; }
export function shrq2(i: number, c: number) { shr64(U[i], U[i + 1], c >= 64 ? 0 : c); if (c >= 64) { R.l = 0; R.h = 0; } U[i] = R.l; U[i + 1] = R.h; }
// cvttsd2si to 64 bits: the truncated value in two's complement, or 0x8000000000000000 when out of range or NaN.
// A truncated double below 2^63 is an exact integer, so its halves are exact; bit-identical to the BigInt conversion
// on 15M random doubles (random bit patterns, |x| ~ 1e12, every magnitude to 2^70).
export function cvtq(d: number) {
    const v = Math.trunc(d);
    if (!(v >= -9223372036854775808 && v < 9223372036854775808)) { R.l = 0; R.h = 0x80000000; return; }
    const a = Math.abs(v), h = Math.floor(a / 4294967296), l = a - h * 4294967296;
    if (v >= 0) { R.l = l; R.h = h; }
    else if (l === 0) { R.l = 0; R.h = (-h) >>> 0; }
    else { R.l = 4294967296 - l; R.h = (~h) >>> 0; }
}
export function cvtd(d: number) { const t = Math.trunc(d); return (t >= -2147483648 && t <= 2147483647) ? t >>> 0 : 0x80000000; }
export function rcp1(bits: number) {
    const sgn = bits & 0x80000000, e = (bits >>> 23) & 0xff, m = bits & 0x7fffff;
    if (e === 0) return (sgn | 0x7f800000) >>> 0;
    if (e === 255) return m ? (bits | 0x400000) >>> 0 : sgn >>> 0;
    const re = 253 - e;
    if (re <= 0) return sgn >>> 0;
    return (sgn | (re << 23) | (RCP12[m >>> 11] & 0x7fffff)) >>> 0;
}
