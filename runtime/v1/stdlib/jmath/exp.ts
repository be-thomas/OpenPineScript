// Port of HotSpot's x86_64 libmExp stub (Intel LIBM), main path.
const buf = new ArrayBuffer(8);
const F = new Float64Array(buf);
const U = new Uint32Array(buf); // U[0] low, U[1] high (little endian)

function d(hi: number, lo: number): number { U[0] = lo; U[1] = hi; return F[0]; }

const C64LN2 = d(0x40571547, 0x652b82fe);
const LNHI = d(0x3f862e42, 0xfefa0000);
const LNLO = d(0x3d1cf79a, 0xbc9e3b3a);
const HALF = d(0x3fdfffff, 0xfffffffe);
const P0 = d(0x3f56c15c, 0xe3289860);
const P1 = d(0x3fa55555, 0x555b9e25);
const Q0 = d(0x3f811115, 0xc090cf0f);
const Q1 = d(0x3fc55555, 0x55548ba1);
const SHIFTER = d(0x43380000, 0);

const TBL_RAW = [
    0x00000000, 0x00000000, 0x00000000, 0x00000000, 0x0e03754d,
    0x3cad7bbf, 0x3e778060, 0x00002c9a, 0x3567f613, 0x3c8cd252,
    0xd3158574, 0x000059b0, 0x61e6c861, 0x3c60f74e, 0x18759bc8,
    0x00008745, 0x5d837b6c, 0x3c979aa6, 0x6cf9890f, 0x0000b558,
    0x702f9cd1, 0x3c3ebe3d, 0x32d3d1a2, 0x0000e3ec, 0x1e63bcd8,
    0x3ca3516e, 0xd0125b50, 0x00011301, 0x26f0387b, 0x3ca4c554,
    0xaea92ddf, 0x0001429a, 0x62523fb6, 0x3ca95153, 0x3c7d517a,
    0x000172b8, 0x3f1353bf, 0x3c8b898c, 0xeb6fcb75, 0x0001a35b,
    0x3e3a2f5f, 0x3c9aecf7, 0x3168b9aa, 0x0001d487, 0x44a6c38d,
    0x3c8a6f41, 0x88628cd6, 0x0002063b, 0xe3a8a894, 0x3c968efd,
    0x6e756238, 0x0002387a, 0x981fe7f2, 0x3c80472b, 0x65e27cdd,
    0x00026b45, 0x6d09ab31, 0x3c82f7e1, 0xf51fdee1, 0x00029e9d,
    0x720c0ab3, 0x3c8b3782, 0xa6e4030b, 0x0002d285, 0x4db0abb6,
    0x3c834d75, 0x0a31b715, 0x000306fe, 0x5dd3f84a, 0x3c8fdd39,
    0xb26416ff, 0x00033c08, 0xcc187d29, 0x3ca12f8c, 0x373aa9ca,
    0x000371a7, 0x738b5e8b, 0x3ca7d229, 0x34e59ff6, 0x0003a7db,
    0xa72a4c6d, 0x3c859f48, 0x4c123422, 0x0003dea6, 0x259d9205,
    0x3ca8b846, 0x21f72e29, 0x0004160a, 0x60c2ac12, 0x3c4363ed,
    0x6061892d, 0x00044e08, 0xdaa10379, 0x3c6ecce1, 0xb5c13cd0,
    0x000486a2, 0xbb7aafb0, 0x3c7690ce, 0xd5362a27, 0x0004bfda,
    0x9b282a09, 0x3ca083cc, 0x769d2ca6, 0x0004f9b2, 0xc1aae707,
    0x3ca509b0, 0x569d4f81, 0x0005342b, 0x18fdd78e, 0x3c933505,
    0x36b527da, 0x00056f47, 0xe21c5409, 0x3c9063e1, 0xdd485429,
    0x0005ab07, 0x2b64c035, 0x3c9432e6, 0x15ad2148, 0x0005e76f,
    0x99f08c0a, 0x3ca01284, 0xb03a5584, 0x0006247e, 0x0073dc06,
    0x3c99f087, 0x82552224, 0x00066238, 0x0da05571, 0x3c998d4d,
    0x667f3bcc, 0x0006a09e, 0x86ce4786, 0x3ca52bb9, 0x3c651a2e,
    0x0006dfb2, 0x206f0dab, 0x3ca32092, 0xe8ec5f73, 0x00071f75,
    0x8e17a7a6, 0x3ca06122, 0x564267c8, 0x00075feb, 0x461e9f86,
    0x3ca244ac, 0x73eb0186, 0x0007a114, 0xabd66c55, 0x3c65ebe1,
    0x36cf4e62, 0x0007e2f3, 0xbbff67d0, 0x3c96fe9f, 0x994cce12,
    0x00082589, 0x14c801df, 0x3c951f14, 0x9b4492ec, 0x000868d9,
    0xc1f0eab4, 0x3c8db72f, 0x422aa0db, 0x0008ace5, 0x59f35f44,
    0x3c7bf683, 0x99157736, 0x0008f1ae, 0x9c06283c, 0x3ca360ba,
    0xb0cdc5e4, 0x00093737, 0x20f962aa, 0x3c95e8d1, 0x9fde4e4f,
    0x00097d82, 0x2b91ce27, 0x3c71affc, 0x82a3f090, 0x0009c491,
    0x589a2ebd, 0x3c9b6d34, 0x7b5de564, 0x000a0c66, 0x9ab89880,
    0x3c95277c, 0xb23e255c, 0x000a5503, 0x6e735ab3, 0x3c846984,
    0x5579fdbf, 0x000a9e6b, 0x92cb3387, 0x3c8c1a77, 0x995ad3ad,
    0x000ae89f, 0xdc2d1d96, 0x3ca22466, 0xb84f15fa, 0x000b33a2,
    0xb19505ae, 0x3ca1112e, 0xf2fb5e46, 0x000b7f76, 0x0a5fddcd,
    0x3c74ffd7, 0x904bc1d2, 0x000bcc1e, 0x30af0cb3, 0x3c736eae,
    0xdd85529c, 0x000c199b, 0xd10959ac, 0x3c84e08f, 0x2e57d14b,
    0x000c67f1, 0x6c921968, 0x3c676b2c, 0xdcef9069, 0x000cb720,
    0x36df99b3, 0x3c937009, 0x4a07897b, 0x000d072d, 0xa63d07a7,
    0x3c74a385, 0xdcfba487, 0x000d5818, 0xd5c192ac, 0x3c8e5a50,
    0x03db3285, 0x000da9e6, 0x1c4a9792, 0x3c98bb73, 0x337b9b5e,
    0x000dfc97, 0x603a88d3, 0x3c74b604, 0xe78b3ff6, 0x000e502e,
    0x92094926, 0x3c916f27, 0xa2a490d9, 0x000ea4af, 0x41aa2008,
    0x3c8ec3bc, 0xee615a27, 0x000efa1b, 0x31d185ee, 0x3c8a64a9,
    0x5b6e4540, 0x000f5076, 0x4d91cd9d, 0x3c77893b, 0x819e90d8,
    0x000fa7c1,
];
// per j: TAIL[j] (double), THI[j], TLO[j] (raw words of the 2^(j/64) mantissa qword)
const TAIL = new Float64Array(64), THI = new Uint32Array(64), TLO = new Uint32Array(64);
for (let j = 0; j < 64; j++) {
    TAIL[j] = d(TBL_RAW[4 * j + 1], TBL_RAW[4 * j]);
    TLO[j] = TBL_RAW[4 * j + 2]; THI[j] = TBL_RAW[4 * j + 3];
}

export function jexp(x: number): number {
    F[0] = x;
    const top = (U[1] >>> 16) & 0x7fff;
    if (top < 15504) return x + 1.0;                      // |x| < 2^-54 (the stub's L_2TAG_PACKET_0)
    if (top > 16527) return Math.exp(x);                  // |x| >= 1024, inf, nan: 0, inf or nan, as the stub
    const t = x * C64LN2 + SHIFTER;
    F[0] = t;
    const kbits = U[0] | 0;
    const k = t - SHIFTER;
    const j = kbits & 63;
    const n = kbits >> 6;
    const r = (x - LNHI * k) - LNLO * k;
    const r2 = r * r;
    const r3 = r * r2;
    const r5 = r3 * r2;
    const lo = (r + TAIL[j]) + r5 * (Q0 + P0 * r);
    const res0 = (r3 * (Q1 + P1 * r) + lo) + r2 * HALF;
    // scale bits: ((kbits & ~63) + 0xffc0) << 46, OR'd with the table mantissa
    const e = ((kbits & ~63) + 0xffc0) >>> 0;     // < 2^32 since n in range
    // (e << 46) as 64-bit: high word = (e << 14) & 0xffffffff, low word = 0
    const t2hi = (THI[j] | (e << 14)) >>> 0;
    U[0] = TLO[j]; U[1] = t2hi;
    const T = F[0];
    if (((n + 894) >>> 0) <= 1916) return res0 * T + T;
    return expEdge(res0, TLO[j], t2hi, n);
}

const fromWords = (lo: number, hi: number) => { U[0] = lo >>> 0; U[1] = hi >>> 0; return F[0]; };
const hiWord = (v: number) => { F[0] = v; return U[1]; };
const loWord = (v: number) => { F[0] = v; return U[0]; };

// L_2TAG_PACKET_1 of the stub: the scale 2^n is out of the normal range, so it is applied in two steps.
function expEdge(res0: number, t2lo: number, t2hi: number, n: number): number {
    const rdx = (-1022 - n) | 0;
    // xmm4 = all-ones << rdx (count taken as an unsigned 64-bit value)
    let m4lo = 0, m4hi = 0;
    if (rdx >= 0 && rdx <= 63) {
        if (rdx < 32) { m4lo = (0xffffffff << rdx) >>> 0; m4hi = rdx === 0 ? 0xffffffff : ((0xffffffff << rdx) | (0xffffffff >>> (32 - rdx))) >>> 0; }
        else { m4lo = 0; m4hi = (0xffffffff << (rdx - 32)) >>> 0; }
    }
    const rcx = n;
    const half = n >> 1;
    const x3hi = ((half & 0xfff) << 20) >>> 0;            // xmm3 after pinsrw word3 + psllq 4
    const x2hi = (t2hi - x3hi) >>> 0;                       // psubd
    let x2 = fromWords(t2lo, x2hi);
    let x0 = res0 * x2;
    const x3 = fromWords(0, (x3hi + 0x3ff00000) >>> 0);    // paddd ebias
    if (rdx > 52) {
        // L2
        x0 = x0 + x2;
        return x0 * x3;
    }
    const x4 = fromWords((t2lo & m4lo) >>> 0, (x2hi & m4hi) >>> 0);
    x2 = x2 - x4;
    x0 = x0 + x2;
    if (rcx >= 1023) { x0 = x0 + x4; return x0 * x3; }   // L3 (overflow flagged, value kept)
    const sign = (hiWord(x0) >>> 16) & 0x8000;
    if (((rdx | sign) >>> 0) === 0) { x0 = x0 + x4; return x0 * x3; }   // L4
    const x6 = x0;
    x0 = x0 + x4;
    x0 = x0 * x3;
    if (((hiWord(x0) >>> 16) & 0x7ff0) !== 0) return x0;
    // L5: subnormal result, rebuilt from the two parts with integer adds
    const a = x6 * x3, b = x4 * x3;
    const aLo = loWord(a), aHi = hiWord(a), bLo = loWord(b), bHi = hiWord(b);
    // xmm6 = (a ^ b), sign mask from its top bit, broadcast
    const s = ((aHi ^ bHi) >> 31);                          // 0 or -1
    // xmm0 = |a| (clear sign) ^ mask, + (mask >>> 63), + b   (64-bit integer adds)
    let lo = (aLo ^ s) >>> 0, hi = ((aHi & 0x7fffffff) ^ s) >>> 0;
    const add = (alo: number, ahi: number, blo: number, bhi: number): [number, number] => {
        const l = alo + blo; const c = l > 0xffffffff ? 1 : 0; return [l >>> 0, (ahi + bhi + c) >>> 0];
    };
    [lo, hi] = add(lo, hi, s ? 1 : 0, 0);
    [lo, hi] = add(lo, hi, bLo, bHi);
    return fromWords(lo, hi);
}
