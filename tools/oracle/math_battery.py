# -*- coding: utf-8 -*-
# Math battery (PLAN.md Phase 1 steps 3 and 4). Python 2.7.6 under Wine.
# Every float function the game can reach, through the MSVCR90 that python27.dll
# and pygame.transform.pyd import. Run it with the builtin and with the native
# CRT (run.sh, OB_CRT=native) to decide which CRT the oracle uses.
#
# Usage: run.sh math_battery.py --out DIR      -> DIR/math.json
#
# Content (all doubles as float.hex(), all hashes sha1 hex):
#   crt                 path and sha1 of the msvcr90.dll the process loaded
#   sincos              k = 90..450: radians(k), sin(radians(k)), cos(radians(k))
#                       (sprites.py:736-737,987-988,1010-1011; the angle is
#                       int(270 - atan2*180/pi) in [90, 450])
#   rotate              transform.c:621-626: radangle = (float)angle * .01745329251994329,
#                       sin, cos for the angles the game uses (359, 181, 271)
#   atan2_grid          x, y integers in [-1000, 1000] (row-major, y outer):
#                       sha1 of '<d' atan2(y, x) and sha1 of '<h' int(270.0 - (a*180)/pi)
#   atan2_float         1,000,000 pairs from xorshift32 (see gen below), same two hashes,
#                       plus the first 64 cases in full
#   birdie_paths        realistic float inputs: Birdie/Heart chase paths (start offsets
#                       on a grid, 300 steps), every step's x, y, angle as hashes
import sys, os, json, math, struct, hashlib

def winpath(p):
    return 'Z:' + p.replace('/', '\\') if p.startswith('/') else p

args = sys.argv[1:]
OUT = winpath(args[args.index('--out') + 1])
if not os.path.isdir(OUT):
    os.makedirs(OUT)

import ctypes
k32 = ctypes.windll.kernel32
h = k32.GetModuleHandleA('msvcr90.dll')
buf = ctypes.create_string_buffer(520)
k32.GetModuleFileNameA(h, buf, 520)
crt_path = buf.value
try:
    crt_sha1 = hashlib.sha1(open(crt_path, 'rb').read()).hexdigest()
except IOError:
    crt_sha1 = None
# Wine reports the native file's path even when it runs its builtin code, so
# look at the PE header in memory: a Wine builtin carries 'Wine builtin DLL'.
crt = {'path': crt_path, 'file_sha1': crt_sha1,
       'builtin': 'Wine builtin DLL' in ctypes.string_at(h, 0x200),
       'overrides': os.environ.get('WINEDLLOVERRIDES', '')}
print 'crt', crt

res = {'crt': crt, 'python': sys.version}

sc = []
for k in range(90, 451):
    r = math.radians(k)
    sc.append([k, r.hex(), math.sin(r).hex(), math.cos(r).hex()])
res['sincos'] = sc

rot = []
for ang in (359, 181, 271):
    fa = struct.unpack('<f', struct.pack('<f', ang))[0]
    ra = fa * .01745329251994329
    rot.append([ang, ra.hex(), math.sin(ra).hex(), math.cos(ra).hex(),
                math.fmod(fa, 90.0).hex()])
res['rotate'] = rot

def ang_of(a):
    return int(270.0 - (a * 180) / math.pi)

ha = hashlib.sha1(); hi = hashlib.sha1()
pk_d = struct.Struct('<d').pack; pk_h = struct.Struct('<h').pack
for y in range(-1000, 1001):
    da = []; di = []
    for x in range(-1000, 1001):
        a = math.atan2(y, x)
        da.append(pk_d(a)); di.append(pk_h(ang_of(a)))
    ha.update(''.join(da)); hi.update(''.join(di))
res['atan2_grid'] = {'atan2_sha1': ha.hexdigest(), 'angle_sha1': hi.hexdigest(), 'n': 2001 * 2001}

# xorshift32, seed 2463534242; x = (u - 2**31) / 2**21, y likewise from the next draw.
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
ha = hashlib.sha1(); hi = hashlib.sha1(); first = []
for i, (x, y) in enumerate(gen(1000000)):
    a = math.atan2(y, x)
    ha.update(pk_d(a)); hi.update(pk_h(ang_of(a)))
    if i < 64:
        first.append([x.hex(), y.hex(), a.hex(), ang_of(a)])
res['atan2_float'] = {'atan2_sha1': ha.hexdigest(), 'angle_sha1': hi.hexdigest(), 'n': 1000000,
                      'first': first}

# Chase paths as Heart.update does them (sprites.py:1003-1011), target fixed at (0, 0),
# start at integer offsets; each step: angle from atan2, then x += sin*s, y += cos*s.
ha = hashlib.sha1(); n = 0
for sx in range(-300, 301, 7):
    for sy in range(-240, 241, 11):
        for speed in (1.5, 1.6, 4):
            x = float(sx); y = float(sy)
            for step in range(300):
                a = ang_of(math.atan2(y, x))
                x += math.sin(math.radians(a)) * speed
                y += math.cos(math.radians(a)) * speed
                ha.update(pk_d(x) + pk_d(y) + pk_h(a))
                n += 1
res['birdie_paths'] = {'sha1': ha.hexdigest(), 'steps': n,
                       'note': 'sx in range(-300,301,7), sy in range(-240,241,11), speed in (1.5,1.6,4), 300 steps; sha1 of <d x, <d y, <h angle per step'}

f = open(os.path.join(OUT, 'math.json'), 'w')
json.dump(res, f, indent=0, sort_keys=True)
f.close()
print 'grid', res['atan2_grid']
print 'float', res['atan2_float']['atan2_sha1'], res['atan2_float']['angle_sha1']
print 'paths', res['birdie_paths']['sha1'], n
