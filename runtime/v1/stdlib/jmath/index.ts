/**
 * TradingView's math library, bit for bit.
 *
 * TradingView evaluates Pine on a 64-bit x86 Java VM: math.exp, math.log, math.log10, math.pow, math.sin,
 * math.cos and math.tan give exactly what HotSpot's x86_64 intrinsics give (Intel LIBM, the
 * `StubGenerator::generate_libm*` stubs), not the correctly rounded value and not V8's fdlibm. Probe
 * r4e7-2026-12/m1 (v6, 2,019 bars): every value of all seven matched an x86_64 JDK 21 `Math.*`
 * (2,019 of 2,019 each), while V8 matched exp on 1,794, log10 on 1,975, sin on 1,936.
 * math.sqrt is exact in both, and asin/acos/atan/atan2 are fdlibm (StrictMath) in both.
 *
 * exp, log and log10 are hand ports of the stubs' code; pow, sin, cos and tan are translated
 * instruction by instruction from the stubs by scripts/common/libm/translate2.py (x86rt.ts emulates the
 * few integer instructions). All seven were checked bit for bit against Math.* of an x86_64 JDK 21 on
 * 400,000 values each plus 200,000 edge values (zeros, subnormals, huge, infinities, NaN, negative bases).
 * rcpps, whose exact output is CPU specific, is the measured x86 table (RCP12); the results did not
 * change with a different table.
 *
 * Origin: algorithms and constants from OpenJDK (src/hotspot/cpu/x86/stubGenerator_x86_64_{exp,log,pow,
 * sin,cos,tan}.cpp, Copyright Intel Corporation and Oracle, GPLv2 with the Classpath exception).
 */
import { jexp } from "./exp";
import { jlog, jlog10 } from "./log";
import { stub_pow } from "./pow";
import { stub_sin } from "./sin";
import { stub_cos } from "./cos";
import { stub_tan } from "./tan";

export { jexp, jlog, jlog10 };
export const jpow = (x: number, y: number): number => stub_pow(x, y);
export const jsin = (x: number): number => stub_sin(x);
export const jcos = (x: number): number => stub_cos(x);
export const jtan = (x: number): number => stub_tan(x);
