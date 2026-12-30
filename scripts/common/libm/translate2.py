#!/usr/bin/env python3
"""Translate a HotSpot x86_64 libm stub (stubGenerator_x86_64_<fn>.cpp) into inline TypeScript.

usage: translate2.py <stub.cpp> <generate_fn_name> <ts_fn_name> <constants.cpp> <nargs>
  e.g. translate2.py stubGenerator_x86_64_pow.cpp generate_libmPow stub_pow stubGenerator_x86_64_constants.cpp 2 > runtime/v1/stdlib/jmath/pow.ts
  (sources: openjdk/jdk21u src/hotspot/cpu/x86/)
GP registers become local numbers (two uint32 halves each), xmm registers a shared typed-array
buffer, constant-table operands are inlined as literals, the stack is a small DataView.
Helpers it relies on (sub64, add64, imul64, ...) come from x86rt.ts.
"""
import re, sys, struct

src_path, gen_name, ts_name, const_path = sys.argv[1:5]
nargs = int(sys.argv[5]) if len(sys.argv) > 5 else 1
src = open(src_path).read()
consts = open(const_path).read()

def tables(text):
    out = {}
    for m in re.finditer(r'static const juint\s+(\w+)\[\]\s*=\s*\{(.*?)\};', text, re.S):
        out[m.group(1)] = [int(w, 16) for w in re.findall(r'0x([0-9a-fA-F]+)', m.group(2))]
    return out

T = tables(consts)
T.update(tables(src))
m = re.search(r'address StubGenerator::' + gen_name + r'\(\)\s*\{(.*?)\n\}', src, re.S)
body = m.group(1)
alias = {a: t for a, t in re.findall(r'address\s+(\w+)\s*=\s*\(address\)(\w+);', body)}

lines = []
for raw in body.split('\n'):
    line = re.sub(r'/\*.*?\*/', '', re.sub(r'//.*', '', raw)).strip()
    if line:
        lines.append(line)
flat, i = [], 0
while i < len(lines):
    l = lines[i]
    if re.match(r'if \(VM_Version::supports_\w+\(\)\)\s*\{$', l):
        i += 1
        while lines[i] != '}' and not lines[i].startswith('} else'):
            flat.append(lines[i]); i += 1
        if lines[i] == '}' and i + 1 < len(lines) and lines[i + 1].startswith('else'):
            i += 1
        if lines[i].startswith('} else') or lines[i].startswith('else'):
            i += 1
            while lines[i] != '}':
                i += 1
        i += 1
        continue
    flat.append(l); i += 1

GP = ['rax', 'rcx', 'rdx', 'rbx', 'rsp', 'rbp', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15']

# One flat table memory, addressed by byte offset (for computed addresses).
mem_off, blobs, cursor = {}, [], 4096
def tname(name):
    return alias.get(name, name if name in T else '_' + name)
def table_addr(name):
    global cursor
    t = tname(name)
    if t not in mem_off:
        cursor = (cursor + 15) & ~15
        mem_off[t] = cursor; blobs.append((cursor, T[t])); cursor += 4 * len(T[t])
    return mem_off[t]
def const_words(name, off, n):
    t = T[tname(name)]
    assert off % 4 == 0
    return t[off // 4: off // 4 + n]

def split_args(s):
    args, depth, cur = [], 0, ''
    for ch in s:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == ',' and depth == 0:
            args.append(cur.strip()); cur = ''
        else:
            cur += ch
    if cur.strip():
        args.append(cur.strip())
    return args

def imm(s):
    s = s.replace('UL', '').replace('LL', '').strip()
    return -2147483648 if s == 'INT_MIN' else int(s, 0)

def operand(a):
    a = a.strip()
    if re.fullmatch(r'xmm\d+', a):
        return ('x', int(a[3:]))
    if a in GP:
        return ('r', GP.index(a))
    mm = re.fullmatch(r'ExternalAddress\((\w+)(?:\s*\+\s*(\d+))?\)', a)
    if mm:
        return ('c', (mm.group(1), int(mm.group(2) or 0)))
    mm = re.fullmatch(r'Address\((\w+),\s*(r\w+)\)', a)
    if mm:
        return ('m', f'(rl{GP.index(mm.group(1))} + rl{GP.index(mm.group(2))})')
    mm = re.fullmatch(r'Address\((\w+),\s*(-?\d+)\)', a)
    if mm:
        return ('m', f'(rl{GP.index(mm.group(1))} + ({mm.group(2)}))')
    mm = re.fullmatch(r'Address\((\w+),\s*(\w+),\s*Address::times_(\d+)(?:,\s*(-?\d+))?\)', a)
    if mm:
        return ('m', f'(rl{GP.index(mm.group(1))} + rl{GP.index(mm.group(2))} * {mm.group(3)} + ({mm.group(4) or 0}))')
    return ('i', imm(a))

def dlit(words):
    v = struct.unpack('<d', struct.pack('<II', words[0], words[1]))[0]
    if v != v:
        return 'NaN'
    if v in (float('inf'), float('-inf')):
        return 'Infinity' if v > 0 else '-Infinity'
    r = repr(v)
    if r == '-0.0':
        return '-0'
    return r

labels = {}
def lab(name):
    if name not in labels:
        labels[name] = len(labels) + 1
    return labels[name]

COND = {'equal': 'zf', 'notEqual': '!zf', 'above': '(!cf && !zf)', 'aboveEqual': '!cf', 'below': 'cf',
        'belowEqual': '(cf || zf)', 'greater': '(!zf && sf === of)', 'greaterEqual': '(sf === of)',
        'less': '(sf !== of)', 'lessEqual': '(zf || sf !== of)'}

def memaddr(o):
    """byte-address expression for a memory or constant operand"""
    k, v = o
    if k == 'c':
        return str(table_addr(v[0]) + v[1])
    return v

def ld64(o, dst_u_idx):
    """statements loading 64 bits from operand o into U[dst], U[dst+1]"""
    k, v = o
    if k == 'c':
        w = const_words(v[0], v[1], 2)
        return f'U[{dst_u_idx}] = {hex(w[0])}; U[{dst_u_idx + 1}] = {hex(w[1])};'
    return f'U[{dst_u_idx}] = DV.getUint32({v}, true); U[{dst_u_idx + 1}] = DV.getUint32({v} + 4, true);'

def ldf(o, off=0):
    k, v = o
    if k == 'c':
        return dlit(const_words(v[0], v[1] + off, 2))
    return f'DV.getFloat64({v} + {off}, true)'

def gp32(a, expr):
    return f'rl{a} = ({expr}) >>> 0; rh{a} = 0;'

FL = 'cf = R.cf; zf = R.zf; sf = R.sf; of = R.of;'
out = []
E = out.append
for l in flat:
    mm = re.match(r'__ (\w+)\((.*)\);$', l)
    if not mm:
        continue
    op, argstr = mm.group(1), mm.group(2)
    args = split_args(argstr)
    if len(args) >= 2 and args[-1] in GP and any(x.startswith('ExternalAddress') for x in args[:-1]):
        args = args[:-1]
    if op == 'bind':
        E(f'case {lab(args[0])}:'); continue
    if op == 'jmp':
        E(f'L = {lab(args[0])}; continue;'); continue
    if op in ('jcc', 'jccb'):
        E(f'if ({COND[args[0].split("::")[1]]}) {{ L = {lab(args[1])}; continue; }}'); continue
    if op == 'ret':
        E('return F[0];'); continue
    if op in ('enter', 'leave'):
        continue  # rbp bookkeeping: no effect on results
    o = [operand(a) for a in args]
    sig = ''.join('m' if k == 'c' else k for k, _ in o)
    a = o[0][1] if o else None
    b = o[1][1] if len(o) > 1 else None
    c = o[2][1] if len(o) > 2 else None
    fa, ua = (2 * a, 4 * a) if o and o[0][0] == 'x' else (None, None)
    fb, ub = (2 * b, 4 * b) if len(o) > 1 and o[1][0] == 'x' else (None, None)
    key = f'{op}_{sig}'
    s = None
    # ---------------- GP 32-bit
    if key == 'movl_ri': s = gp32(a, b)
    elif key == 'movl_rr': s = gp32(a, f'rl{b}')
    elif key == 'movl_rm': s = gp32(a, f'DV.getUint32({memaddr(o[1])}, true)')
    elif key == 'movl_mi': s = f'DV.setUint32({memaddr(o[0])}, {b} >>> 0, true);'
    elif key == 'movw_rm': s = f'rl{a} = ((rl{a} & 0xffff0000) | DV.getUint16({memaddr(o[1])}, true)) >>> 0;'
    elif key in ('addl_ri', 'addl_rr', 'subl_ri', 'subl_rr', 'cmpl_ri', 'cmpl_rr'):
        bv = f'rl{b}' if sig[1] == 'r' else f'({b} >>> 0)'
        if op == 'addl':
            s = f't = rl{a} + {bv}; cf = t > 0xffffffff; t2 = t >>> 0; of = ((~(rl{a} ^ {bv}) & (rl{a} ^ t2)) >>> 31) === 1; rl{a} = t2; rh{a} = 0; zf = t2 === 0; sf = t2 >= 0x80000000;'
        else:
            s = f't2 = (rl{a} - {bv}) >>> 0; cf = rl{a} < {bv}; of = (((rl{a} ^ {bv}) & (rl{a} ^ t2)) >>> 31) === 1; zf = t2 === 0; sf = t2 >= 0x80000000;'
            if op == 'subl':
                s += f' rl{a} = t2; rh{a} = 0;'
    elif key in ('andl_ri', 'andl_rr', 'orl_ri', 'orl_rr', 'xorl_rr', 'testl_ri', 'testl_rr'):
        bv = f'rl{b}' if sig[1] == 'r' else f'{b}'
        opc = {'andl': '&', 'orl': '|', 'xorl': '^', 'testl': '&'}[op]
        s = f't2 = (rl{a} {opc} {bv}) >>> 0; zf = t2 === 0; sf = t2 >= 0x80000000; cf = false; of = false;'
        if op != 'testl':
            s += f' rl{a} = t2; rh{a} = 0;'
    elif key == 'negl_r':
        s = f't2 = (0 - rl{a}) >>> 0; cf = rl{a} !== 0; of = rl{a} === 0x80000000; rl{a} = t2; rh{a} = 0; zf = t2 === 0; sf = t2 >= 0x80000000;'
    elif key == 'notl_r': s = gp32(a, f'~rl{a}')
    elif key in ('shll_ri', 'shrl_ri', 'sarl_ri', 'shll_r', 'shrl_r'):
        cnt = f'({b} & 31)' if sig == 'ri' else '(rl1 & 31)'
        expr = {'shll': f'rl{a} << t', 'shrl': f'rl{a} >>> t', 'sarl': f'(rl{a} | 0) >> t'}[op]
        s = f't = {cnt}; if (t) {{ t2 = ({expr}) >>> 0; zf = t2 === 0; sf = t2 >= 0x80000000; rl{a} = t2; }} rh{a} = 0;'
    elif key == 'bsrl_rr':
        s = f'zf = rl{b} === 0; if (!zf) {{ rl{a} = 31 - Math.clz32(rl{b}); rh{a} = 0; }}'
    # ---------------- GP 64-bit
    elif key == 'mov64_ri':
        v = b & ((1 << 64) - 1); s = f'rl{a} = {hex(v & 0xffffffff)}; rh{a} = {hex(v >> 32)};'
    elif key == 'movq_rr': s = f'rl{a} = rl{b}; rh{a} = rh{b};'
    elif key in ('addq_ri', 'subq_ri', 'cmpq_ri'):
        bl, bh = b & 0xffffffff, (0xffffffff if b < 0 else 0)
        fn = 'add64' if op == 'addq' else 'sub64'
        s = f'{fn}(rl{a}, rh{a}, {hex(bl)}, {hex(bh)}, 0); {FL}' + ('' if op == 'cmpq' else f' rl{a} = R.l; rh{a} = R.h;')
    elif key in ('addq_rr', 'subq_rr', 'sbbq_rr'):
        fn = 'add64' if op == 'addq' else 'sub64'
        bor = '(cf ? 1 : 0)' if op == 'sbbq' else '0'
        s = f'{fn}(rl{a}, rh{a}, rl{b}, rh{b}, {bor}); {FL} rl{a} = R.l; rh{a} = R.h;'
    elif key == 'cmp64_rm':
        w = const_words(o[1][1][0], o[1][1][1], 2)
        s = f'sub64(rl{a}, rh{a}, {hex(w[0])}, {hex(w[1])}, 0); {FL}'
    elif key == 'andq_ri':
        s = f'rl{a} = (rl{a} & {b}) >>> 0; rh{a} = {"rh" + str(a) if b < 0 else "0"}; zf = rl{a} === 0 && rh{a} === 0; sf = rh{a} >= 0x80000000; cf = false; of = false;'
    elif key == 'orq_rr':
        s = f'rl{a} = (rl{a} | rl{b}) >>> 0; rh{a} = (rh{a} | rh{b}) >>> 0; zf = rl{a} === 0 && rh{a} === 0; sf = rh{a} >= 0x80000000; cf = false; of = false;'
    elif key == 'imulq_rr':
        s = f'imul64(rl{a}, rh{a}, rl{b}, rh{b}); rl{a} = R.l; rh{a} = R.h;'
    elif key in ('shlq_ri', 'shrq_ri', 'shlq_r', 'shrq_r'):
        cnt = f'{b & 63}' if sig == 'ri' else '(rl1 & 63)'
        fn = 'shl64' if op == 'shlq' else 'shr64'
        s = f'{fn}(rl{a}, rh{a}, {cnt}); rl{a} = R.l; rh{a} = R.h; zf = R.l === 0 && R.h === 0; sf = R.h >= 0x80000000;'
    elif key == 'bsrq_rr':
        s = f'zf = rl{b} === 0 && rh{b} === 0; if (!zf) {{ rl{a} = rh{b} ? 63 - Math.clz32(rh{b}) : 31 - Math.clz32(rl{b}); rh{a} = 0; }}'
    elif key == 'lea_rm':
        s = f'rl{a} = {memaddr(o[1])}; rh{a} = 0;'
    elif key in ('push_r',):
        s = f'rl4 -= 8; DV.setUint32(rl4, rl{a}, true); DV.setUint32(rl4 + 4, rh{a}, true);'
    elif key in ('pop_r',):
        s = f'rl{a} = DV.getUint32(rl4, true); rh{a} = DV.getUint32(rl4 + 4, true); rl4 += 8;'
    # ---------------- xmm moves
    elif key in ('movsd_xm', 'movq_xm'):
        s = ld64(o[1], ua) + f' U[{ua + 2}] = 0; U[{ua + 3}] = 0;'
    elif key in ('movsd_mx', 'movq_mx'):
        p = memaddr(o[0]); s = f'DV.setUint32({p}, U[{ub}], true); DV.setUint32({p} + 4, U[{ub + 1}], true);'
    elif key == 'movdq_xr': s = f'U[{ua}] = rl{b}; U[{ua + 1}] = rh{b}; U[{ua + 2}] = 0; U[{ua + 3}] = 0;'
    elif key == 'movdq_rx': s = f'rl{a} = U[{ub}]; rh{a} = U[{ub + 1}];'
    elif key == 'movdl_xr': s = f'U[{ua}] = rl{b}; U[{ua + 1}] = 0; U[{ua + 2}] = 0; U[{ua + 3}] = 0;'
    elif key == 'movdl_rx': s = f'rl{a} = U[{ub}]; rh{a} = 0;'
    elif key in ('movdqu_xx', 'movapd_xx'): s = ' '.join(f'U[{ua + i}] = U[{ub + i}];' for i in range(4))
    elif key == 'movdqu_xm':
        if o[1][0] == 'c':
            w = const_words(o[1][1][0], o[1][1][1], 4); s = ' '.join(f'U[{ua + i}] = {hex(w[i])};' for i in range(4))
        else:
            p = o[1][1]; s = ' '.join(f'U[{ua + i}] = DV.getUint32({p} + {4 * i}, true);' for i in range(4))
    elif key == 'movddup_xx': s = f't = U[{ub}]; t2 = U[{ub + 1}]; U[{ua}] = t; U[{ua + 1}] = t2; U[{ua + 2}] = t; U[{ua + 3}] = t2;'
    elif key == 'unpcklpd_xx': s = f'U[{ua + 2}] = U[{ub}]; U[{ua + 3}] = U[{ub + 1}];'
    elif key == 'unpckhpd_xx': s = f't = U[{ub + 2}]; t2 = U[{ub + 3}]; U[{ua}] = U[{ua + 2}]; U[{ua + 1}] = U[{ua + 3}]; U[{ua + 2}] = t; U[{ua + 3}] = t2;'
    elif key == 'pshufd_xxi':
        s = f'S0 = U[{ub}]; S1 = U[{ub + 1}]; S2 = U[{ub + 2}]; S3 = U[{ub + 3}]; ' + ' '.join(f'U[{ua + i}] = S{(c >> (2 * i)) & 3};' for i in range(4))
    elif key == 'pextrw_rxi': s = f'rl{a} = W[{8 * b + c}]; rh{a} = 0;'
    elif key == 'pinsrw_xri': s = f'W[{8 * a + c}] = rl{b} & 0xffff;'
    # ---------------- xmm arithmetic
    elif key in ('addsd_xx', 'subsd_xx', 'mulsd_xx', 'divsd_xx'):
        s = f'F[{fa}] = F[{fa}] {dict(addsd="+", subsd="-", mulsd="*", divsd="/")[op]} F[{fb}];'
    elif key == 'sqrtsd_xx': s = f'F[{fa}] = Math.sqrt(F[{fb}]);'
    elif key in ('addsd_xm', 'subsd_xm', 'mulsd_xm'):
        s = f'F[{fa}] = F[{fa}] {dict(addsd="+", subsd="-", mulsd="*")[op]} {ldf(o[1])};'
    elif key in ('addpd_xx', 'subpd_xx', 'mulpd_xx'):
        opc = dict(addpd='+', subpd='-', mulpd='*')[op]
        s = f'F[{fa}] = F[{fa}] {opc} F[{fb}]; F[{fa + 1}] = F[{fa + 1}] {opc} F[{fb + 1}];'
    elif key in ('addpd_xm', 'mulpd_xm'):
        opc = dict(addpd='+', mulpd='*')[op]
        s = f'F[{fa}] = F[{fa}] {opc} {ldf(o[1], 0)}; F[{fa + 1}] = F[{fa + 1}] {opc} {ldf(o[1], 8)};'
    elif key == 'mulss_xx': s = f'S[{ua}] = Math.fround(S[{ua}] * S[{ub}]);'
    # ---------------- xmm bitwise / integer
    elif key in ('pand_xx', 'andpd_xx', 'por_xx', 'pxor_xx', 'xorpd_xx'):
        opc = {'pand': '&', 'andpd': '&', 'por': '|', 'pxor': '^', 'xorpd': '^'}[op]
        if opc == '^' and a == b:
            s = ' '.join(f'U[{ua + i}] = 0;' for i in range(4))
        else:
            s = ' '.join(f'U[{ua + i}] = U[{ua + i}] {opc} U[{ub + i}];' for i in range(4))
    elif key == 'andpd_xm':
        if o[1][0] == 'c':
            w = const_words(o[1][1][0], o[1][1][1], 4); s = ' '.join(f'U[{ua + i}] = U[{ua + i}] & {hex(w[i])};' for i in range(4))
        else:
            p = o[1][1]; s = ' '.join(f'U[{ua + i}] = U[{ua + i}] & DV.getUint32({p} + {4 * i}, true);' for i in range(4))
    elif key in ('paddd_xx', 'psubd_xx'):
        opc = '+' if op == 'paddd' else '-'
        s = ' '.join(f'U[{ua + i}] = U[{ua + i}] {opc} U[{ub + i}];' for i in range(4))
    elif key == 'paddq_xx': s = f'addq2({ua}, {ub}); addq2({ua + 2}, {ub + 2});'
    elif key == 'psllq_xi': s = f'shlq2({ua}, {b}); shlq2({ua + 2}, {b});'
    elif key == 'psrlq_xi': s = f'shrq2({ua}, {b}); shrq2({ua + 2}, {b});'
    elif key == 'psllq_xx': s = f't = U[{ub + 1}] !== 0 ? 64 : Math.min(U[{ub}], 64); shlq2({ua}, t); shlq2({ua + 2}, t);'
    elif key == 'psrld_xi': s = ' '.join(f'U[{ua + i}] = U[{ua + i}] >>> {b};' if b < 32 else f'U[{ua + i}] = 0;' for i in range(4))
    elif key == 'psrad_xi': s = ' '.join(f'U[{ua + i}] = (U[{ua + i}] | 0) >> {min(b, 31)};' for i in range(4))
    # ---------------- conversions
    elif key == 'cvtsi2sdl_xr': s = f'F[{fa}] = rl{b} | 0;'
    elif key == 'cvtsi2sdq_xr': s = f'F[{fa}] = (rh{b} | 0) * 4294967296 + rl{b};'
    elif key == 'cvttsd2sil_rx': s = f't = Math.trunc(F[{fb}]); rl{a} = (t >= -2147483648 && t <= 2147483647) ? t >>> 0 : 0x80000000; rh{a} = 0;'
    elif key == 'cvttsd2siq_rx': s = f'cvtq(F[{fb}]); rl{a} = R.l; rh{a} = R.h;'
    elif key == 'cvttpd2dq_xx': s = f't = cvtd(F[{fb}]); t2 = cvtd(F[{fb + 1}]); U[{ua}] = t; U[{ua + 1}] = t2; U[{ua + 2}] = 0; U[{ua + 3}] = 0;'
    elif key == 'cvtdq2pd_xx': s = f't = U[{ub}] | 0; t2 = U[{ub + 1}] | 0; F[{fa}] = t; F[{fa + 1}] = t2;'
    elif key == 'rcpps_xx': s = ' '.join(f'U[{ua + i}] = rcp1(U[{ub + i}]);' for i in range(4)) if a != b else \
        f'S0 = U[{ub}]; S1 = U[{ub + 1}]; S2 = U[{ub + 2}]; S3 = U[{ub + 3}]; ' + ' '.join(f'U[{ua + i}] = rcp1(S{i});' for i in range(4))
    if s is None:
        raise SystemExit(f'no template for {key} in: {l}')
    E(s)

ts = []
ts.append(f'// Generated by translate2.py from HotSpot {src_path.split("/")[-1]}:{gen_name}. Do not edit.')
ts.append('import { F, U, W, S, R, add64, sub64, imul64, shl64, shr64, addq2, shlq2, shrq2, cvtq, cvtd, rcp1 } from "./x86rt";')
ts.append('const DV = new DataView(new ArrayBuffer(32768));')
ts.append('const loadTables = (blobs: [number, number[]][]) => { for (const [off, w] of blobs) w.forEach((v, i) => DV.setUint32(off + 4 * i, v >>> 0, true)); };')
ts.append(f'export function {ts_name}(x: number{", y: number" if nargs == 2 else ""}): number {{')
ts.append('    let ' + ', '.join(f'rl{i} = 0, rh{i} = 0' for i in range(16)) + ';')
ts.append('    let zf = false, sf = false, cf = false, of = false, t = 0, t2 = 0, S0 = 0, S1 = 0, S2 = 0, S3 = 0;')
ts.append('    rl4 = 4000;')
ts.append('    F[0] = x; F[1] = 0;' + (' F[2] = y; F[3] = 0;' if nargs == 2 else ''))
ts.append('    let L = 0;')
ts.append('    for (;;) switch (L) {')
ts.append('    case 0:')
for oo in out:
    ts.append(('    ' if oo.startswith('case') else '        ') + oo)
ts.append('    default: throw new Error("bad label " + L);')
ts.append('    }')
ts.append('}')
if blobs:
    ts.append(f'loadTables([')
    for off, words in blobs:
        ts.append(f'    [{off}, [{", ".join(hex(w) for w in words)}]],')
    ts.append(']);')
print('\n'.join(ts))
