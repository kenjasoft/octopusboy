# -*- coding: utf-8 -*-
# Raw math.atan2 doubles of the math battery inputs (math_battery.py), for
# tools/oracle/atan2_exceptions.ts. Python 2.7.6 + native msvcr90 under Wine.
# Usage: run.sh atan2_raw.py --out DIR  ->  DIR/atan2_grid.f64, DIR/atan2_float.f64 ('<d' each)
#   grid:  y outer, x inner, both in range(-1000, 1001)
#   float: 1,000,000 (x, y) pairs from xorshift32 (math_battery.py gen)
import sys, os, math, struct

def winpath(p):
    return 'Z:' + p.replace('/', '\\') if p.startswith('/') else p

args = sys.argv[1:]
OUT = winpath(args[args.index('--out') + 1])
if not os.path.isdir(OUT):
    os.makedirs(OUT)
pk = struct.Struct('<d').pack

f = open(os.path.join(OUT, 'atan2_grid.f64'), 'wb')
for y in range(-1000, 1001):
    f.write(''.join(pk(math.atan2(y, x)) for x in range(-1000, 1001)))
f.close()

def gen(n):
    s = 2463534242
    for _ in xrange(n):
        out = []
        for _ in (0, 1):
            s ^= (s << 13) & 0xffffffff
            s ^= s >> 17
            s ^= (s << 5) & 0xffffffff
            out.append((s - 2 ** 31) / 2097152.0)
        yield out[0], out[1]

f = open(os.path.join(OUT, 'atan2_float.f64'), 'wb')
f.write(''.join(pk(math.atan2(y, x)) for x, y in gen(1000000)))
f.close()
print 'wrote atan2_grid.f64 atan2_float.f64'
