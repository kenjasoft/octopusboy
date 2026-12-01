# -*- coding: utf-8 -*-
# Dump JSON fixtures for the TS unit tests (PLAN.md Phase 1 step 4).
# Python 2.7.6 + the shipped pygame 1.9.1 + native msvcr90 under Wine.
#
# Usage: run.sh dump_fixtures.py --out DIR [--only name,name]
# Writes DIR/<name>.json for name in:
#   rect rng pymath blend surfalpha alphablit images levels rotscale defaults
#   audio cipher
# (math.json comes from math_battery.py.) Output is deterministic: no timings in the JSON.
import sys, os, json, random, hashlib, glob, time, struct

def winpath(p):
    return 'Z:' + p.replace('/', '\\') if p.startswith('/') else p

args = sys.argv[1:]
OUT = winpath(args[args.index('--out') + 1])
ONLY = set(args[args.index('--only') + 1].split(',')) if '--only' in args else None
if not os.path.isdir(OUT):
    os.makedirs(OUT)
GAME_LIB = os.environ['OB_GAME_LIB']
CONTENT = os.path.normpath(os.path.join(GAME_LIB, '..', 'content'))

import pygame
from pygame.locals import Rect
pygame.mixer.pre_init(44100, -16, 2, 1024)   # main.py:7
pygame.init()
screen = pygame.display.set_mode((640, 480), 1)   # main.py:12 (BLEND_RGB_ADD == 1)

def want(name):
    return ONLY is None or name in ONLY

def dump(name, obj):
    f = open(os.path.join(OUT, name), 'w')
    json.dump(obj, f, separators=(',', ':'), sort_keys=True)
    f.close()
    print 'wrote', name

def log(*a):
    print ' '.join(str(x) for x in a)

def h16(surf):
    return hashlib.sha1(pygame.image.tostring(surf, 'RGBA')).hexdigest()[:16]

def hfull(surf):
    return hashlib.sha1(pygame.image.tostring(surf, 'RGBA')).hexdigest()

def load_image(name):
    # content.py:12-19
    image = pygame.image.load(os.path.join(CONTENT, name)).convert_alpha()
    return pygame.transform.scale(image, (image.get_width() * 2, image.get_height() * 2))

CHR = [chr(i) for i in range(256)]

# ---------------------------------------------------------------- Rect ----
if want('rect'):
    R = random.Random(1234)
    def rnd_num():
        k = R.randint(0, 5)
        if k == 0: return R.randint(-40, 40)
        if k == 1: return R.uniform(-20, 20)
        if k == 2: return R.choice([0.3, -0.3, 0.6, -0.6, 7.9999, -7.9999, 8.0, -15.0, 0.5, -0.5, 2.5, -2.5, 1.35, -1.35])
        if k == 3: return R.randint(-2, 2) + R.random()
        if k == 4: return R.choice([0, 1, -1, 2, -2, 10, -10, 15, -15, 32, 240, 480, 640])
        return R.uniform(-1, 1)
    def rnd_rect():
        return [R.randint(-60, 60), R.randint(-60, 60), R.choice([0, 0, 1, 2, 3]) if R.random() < 0.2 else R.randint(0, 50),
                R.choice([0, 1, 2]) if R.random() < 0.2 else R.randint(0, 50)]
    def rt(r):
        return [r.x, r.y, r.w, r.h]

    SETTERS = ['x', 'y', 'w', 'h', 'left', 'top', 'right', 'bottom', 'centerx', 'centery']
    TSETTERS = ['center', 'topleft', 'topright', 'bottomleft', 'bottomright']
    GETTERS = ['x', 'y', 'w', 'h', 'left', 'top', 'right', 'bottom', 'centerx', 'centery',
               'center', 'topleft', 'topright', 'bottomleft', 'bottomright', 'size']
    cases = []
    for i in range(8000):
        r0 = rnd_rect()
        r = Rect(*r0)
        op = R.choice(['move_ip', 'move', 'set', 'set_tuple', 'get', 'clamp_ip', 'colliderect', 'collidepoint',
                       'get_rect_topleft', 'get_rect_center', 'iadd'])
        c = {'r': r0, 'op': op}
        try:
            if op == 'move_ip':
                a = [rnd_num(), rnd_num()]
                r.move_ip(a[0], a[1]); c['args'] = a; c['out'] = rt(r)
            elif op == 'move':
                a = [rnd_num(), rnd_num()]
                n = r.move(a[0], a[1]); c['args'] = a; c['out'] = rt(n) + rt(r)
            elif op == 'set':
                name = R.choice(SETTERS); v = rnd_num()
                if name in ('w', 'h') and v < 0:
                    v = -v
                setattr(r, name, v); c['args'] = [name, v]; c['out'] = rt(r)
            elif op == 'set_tuple':
                name = R.choice(TSETTERS); v = [rnd_num(), rnd_num()]
                setattr(r, name, v); c['args'] = [name, v]; c['out'] = rt(r)
            elif op == 'get':
                name = R.choice(GETTERS); v = getattr(r, name)
                c['args'] = [name]; c['out'] = list(v) if isinstance(v, tuple) else v
            elif op == 'clamp_ip':
                o = [R.randint(-30, 30), R.randint(-30, 30), R.randint(0, 80), R.randint(0, 80)]
                r.clamp_ip(Rect(*o)); c['args'] = o; c['out'] = rt(r)
            elif op == 'colliderect':
                o = rnd_rect()
                if R.random() < 0.5:   # bias toward edge contact
                    o[0] = r0[0] + R.choice([-o[2], -o[2] + 1, r0[2], r0[2] - 1, 0])
                    o[1] = r0[1] + R.choice([-o[3], -o[3] + 1, r0[3], r0[3] - 1, 0])
                c['args'] = o; c['out'] = bool(r.colliderect(Rect(*o)))
            elif op == 'collidepoint':
                p = [r0[0] + R.choice([-1, 0, 1, r0[2] - 1, r0[2], r0[2] + 1, R.randint(-5, 55)]),
                     r0[1] + R.choice([-1, 0, 1, r0[3] - 1, r0[3], r0[3] + 1, R.randint(-5, 55)])]
                c['args'] = p; c['out'] = bool(r.collidepoint(p))
            elif op == 'get_rect_topleft':
                s = pygame.Surface((r0[2], r0[3]))
                p = [R.randint(-100, 3000), R.randint(-100, 3000)]
                c['args'] = p; c['out'] = rt(s.get_rect(topleft=p))
            elif op == 'get_rect_center':
                s = pygame.Surface((r0[2], r0[3]))
                p = [rnd_num() * 50, rnd_num() * 50]
                c['args'] = p; c['out'] = rt(s.get_rect(center=p))
            elif op == 'iadd':
                name = R.choice(['centerx', 'bottom', 'y', 'top', 'left']); v = R.choice([1, -1, 2, -2, 20, -20, 4])
                setattr(r, name, getattr(r, name) + v); c['args'] = [name, v]; c['out'] = rt(r)
        except Exception as e:
            c['error'] = '%s: %s' % (type(e).__name__, e)
        cases.append(c)
    dump('rect.json', {'pygame': pygame.version.ver, 'cases': cases})

# ----------------------------------------------------------------- RNG ----
if want('rng'):
    CALLS = [('randint', 0, 4), ('randint', -2, 2), ('randint', -1, 1), ('randint', 1, 5), ('randint', 0, 50),
             ('randint', 0, 6), ('randint', 1, 4), ('randint', 0, 7), ('randint', 0, 2), ('randint', 0, 1),
             ('randrange', 40, None)]
    rng = {'note': 'random.seed(n); calls = [name, a, b]; mixed: picks[i] is the call index (from Random(99)), out[i] its result; random() x 64',
           'calls': CALLS, 'seeds': []}
    picker = random.Random(99)
    picks = [picker.randint(0, len(CALLS) - 1) for _ in range(5000)]
    for seed in [0, 1, 2, 3, 42, 1234, 65535, 2 ** 31 - 1, 2 ** 32, 2 ** 32 + 7, 2 ** 53 + 1, 123456789012345678,
                 2 ** 127 + 12345, 2 ** 128 - 1, 0xd3adbeefcafef00d1234567890abcdef]:  # 128-bit: browser seeds
        random.seed(seed)
        out = []
        for p in picks:
            name, a, b = CALLS[p]
            out.append(random.randint(a, b) if name == 'randint' else random.randrange(a))
        random.seed(seed)
        rf = [repr(random.random()) for _ in range(64)]
        rng['seeds'].append({'seed': str(seed), 'out': out, 'random': rf})
    rng['picks'] = picks
    dump('rng.json', rng)

# -------------------------------------------------------------- pymath ----
if want('pymath'):
    pm = []
    for a in range(-100, 101):
        for b in [-480, -12, -7, -6, -5, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8, 12, 30, 480, 640]:
            pm.append([a, b, a / b, a % b])
    for a in [-1000, -959, -481, -480, -479, -241, -240, 479, 480, 481, 959, 1000, -2880, -1440, -7681, -7680, 7679]:
        for b in [2, 3, 480, 12, 6, 640]:
            pm.append([a, b, a / b, a % b])
    # titlescreen.py:131-133 and game.py:916-922 offsets
    title_bg = [(-320 / 12) + f / 12 % 640 for f in range(0, -20000, -2)]
    game_bg = [[cx, f, (-cx / 12) + f / 12 % 640, (-cx / 3) % 640] for cx in range(0, 12000, 37) for f in (0, -2, -24, -7680, -15362)]
    # game.py:583-595 HUD time, game.py:564-567 stats time (Python 2 float %, "%02d" of floats)
    hud = []
    for rt_ in range(-60, 30000):
        t = (rt_ * 1.819) / 100.0
        hud.append(['%02d' % t, '.%02d' % ((t % 1) * 100)])
    stats = []
    for tr in range(0, 400000, 11):
        tt = (tr * 1.819) / 100.0
        mn = tt / 60
        sc = tt % 60
        stats.append([tr, '%03dm %02ds' % (mn, sc)])
    # titlescreen.py:136-138 float accumulators, game.py:845 hitheight /= 5 (ints, can be negative)
    sub1 = []; sub2 = []; menuy = []
    s1, s2, my = 680, -150, 530
    for k in range(600):
        if s1 >= 329.0: s1 -= 1.35
        if s2 < 199.65: s2 += 1.35
        if my != 400: my -= .5
        sub1.append(repr(s1)); sub2.append(repr(s2)); menuy.append(repr(my))
    hh = [[v, v / 5] for v in range(-40, 41)]
    dump('pymath.json', {'note': 'Python 2 semantics', 'intdivmod': pm, 'title_bg': title_bg, 'game_bg': game_bg,
                         'hud_time': {'start': -60, 'values': hud}, 'stats_time': stats,
                         'subX1': sub1, 'subX2': sub2, 'menuY': menuy, 'hitheight_div5': hh,
                         'int_of_float': [[repr(x), int(x)] for x in (-2.5, -0.5, -0.0, 0.5, 1.9999999, 2.5, -1.35, 329.0, 199.65, 1e9 + 0.5)]})

# --------------------------------------------------------------- blend ----
# Source: per-pixel-alpha ARGB (convert_alpha), pixel (x,y) = (x, x, 255-x, a).
# Destination: the display surface, pixel (x,y) = (y, y, 255-y).
src_rgb = []
dst_rgb = []
for y in range(256):
    for x in range(256):
        src_rgb.append(chr(x) + chr(x) + chr(255 - x))
        dst_rgb.append(chr(y) + chr(y) + chr(255 - y))
src_rgb = ''.join(src_rgb)
dst_rgb = ''.join(dst_rgb)
dst_surf = pygame.image.fromstring(dst_rgb, (256, 256), 'RGB').convert()

def expected(a):
    if a == 0:
        return ''.join(CHR[d] for d in range(256) for s in range(256))
    if a == 255:
        return ''.join(CHR[s] for d in range(256) for s in range(256))
    return ''.join(CHR[d + (((s - d) * a) >> 8)] for d in range(256) for s in range(256))

if want('blend'):
    t0 = time.time()
    bad = []
    src_masks = None
    for a in range(256):
        src = pygame.image.fromstring(''.join(src_rgb[i:i + 3] + CHR[a] for i in range(0, len(src_rgb), 3)),
                                      (256, 256), 'RGBA').convert_alpha()
        src_masks = list(src.get_masks())
        screen.blit(dst_surf, (0, 0))
        screen.blit(src, (0, 0))
        res = pygame.image.tostring(screen.subsurface((0, 0, 256, 256)), 'RGB')
        tt = expected(a)
        if not (res[0::3] == tt and res[1::3] == tt and res[2::3] == tt[::-1]):
            bad.append(a)
    blend = {'src_masks': src_masks, 'dst_masks': list(screen.get_masks()),
             'alphas_tested': 256, 'pixels_per_alpha': 65536,
             'formula': 'a==0: d; a==255: s; else d + ((s-d)*a >> 8)',
             'mismatching_alphas': bad, 'formula_verified': not bad}
    log('blend:', blend, round(time.time() - t0, 1), 's')
    dump('blend.json', blend)

# ---------------------------------------------------- surface alpha -------
# pygame.Surface((256,256)) (display format XRGB, like cutscene.py:23 and
# game.py:338-347), set_alpha(a), blitted onto the display surface.
if want('surfalpha'):
    t0 = time.time()
    bad = []
    hashes = []
    flags = {}
    s = pygame.Surface((256, 256))
    s.blit(pygame.image.fromstring(src_rgb, (256, 256), 'RGB'), (0, 0))
    flags['fresh'] = [s.get_flags(), s.get_alpha(), s.get_bitsize(), list(s.get_masks())]
    for a in range(256):
        s.set_alpha(a)
        screen.blit(dst_surf, (0, 0))
        screen.blit(s, (0, 0))
        res = pygame.image.tostring(screen.subsurface((0, 0, 256, 256)), 'RGB')
        hashes.append(hashlib.sha1(res).hexdigest()[:16])
        tt = expected(a)
        if not (res[0::3] == tt and res[1::3] == tt and res[2::3] == tt[::-1]):
            bad.append(a)
        if a in (0, 1, 128, 254, 255):
            flags['after_set_alpha_%d' % a] = [s.get_flags(), s.get_alpha()]
    # The cutscene sequence on one surface (cutscene.py:26,103-121): 250..0, 0, 5..255.
    seq = list(range(250, -1, -5)) + [0] + list(range(5, 256, 5))
    s2 = pygame.Surface((256, 256))
    s2.fill((142, 68, 173))
    seq_out = []
    for a in seq:
        s2.set_alpha(a)
        screen.blit(dst_surf, (0, 0))
        screen.blit(s2, (0, 0))
        seq_out.append([a, hashlib.sha1(pygame.image.tostring(screen.subsurface((0, 0, 256, 256)), 'RGB')).hexdigest()[:16],
                        s2.get_flags(), s2.get_alpha()])
    # set_alpha clamping and None
    s3 = pygame.Surface((4, 4))
    clamp = []
    for v in (-5, 300, 128.7, 0, 255):
        s3.set_alpha(v)
        clamp.append([repr(v), s3.get_alpha(), s3.get_flags()])
    s3.set_alpha(None)
    clamp.append(['None', s3.get_alpha(), s3.get_flags()])
    sa = {'note': 'src (x,x,255-x) XRGB with set_alpha(a) onto display (y,y,255-y); hash = sha1(RGB)[:16]',
          'formula': 'a==0: d; a==255: s; else d + ((s-d)*a >> 8)', 'mismatching_alphas': bad,
          'formula_verified': not bad, 'hashes': hashes, 'flags': flags, 'cutscene_seq': seq_out,
          'clamp': clamp}
    log('surfalpha: bad', bad, round(time.time() - t0, 1), 's')
    dump('surfalpha.json', sa)

# ----------------------------------------------------------- alphablit ----
# pygame_AlphaBlit: destination ARGB + SRCALPHA (a convert_alpha() surface, as
# load_image gives). Destination pixel (x,y) = (y, y, 255-y, dA).
FONT = os.path.join(CONTENT, 'font.ttf')
if want('alphablit'):
    t0 = time.time()
    DAS = [0, 1, 77, 128, 254, 255]
    f16 = pygame.font.Font(FONT, 16); f20 = pygame.font.Font(FONT, 20); f24 = pygame.font.Font(FONT, 24)
    f7 = pygame.font.Font(FONT, 7); f8 = pygame.font.Font(FONT, 8)
    WHITE, BLACK = (236, 240, 241), (44, 62, 80)
    texts = {'blended16': f16.render('                         move: arrow', 1, WHITE),
             'blended24': f24.render('YOU OPEN YOUR EYES', 1, WHITE),
             'partial7': f7.render(' Glistening tokens.', 1, BLACK),
             'shaded20': f20.render('help', 1, WHITE, BLACK),
             'empty16': f16.render('', 1, WHITE),
             'empty24': f24.render('', 1, WHITE)}
    ab = {'note': 'dst (y,y,255-y,dA) convert_alpha 256x256; src blitted at (0,0); chain = sha1 over per-blit sha1 hex',
          'dAs': DAS, 'per_pixel': {}, 'text': {},
          'text_rgba_sha1': dict((k, hfull(v)) for k, v in texts.items()),
          'text_flags': dict((k, [v.get_flags(), v.get_bitsize()]) for k, v in texts.items())}
    srcs = []
    for sA in range(256):
        srcs.append(pygame.image.fromstring(''.join(src_rgb[i:i + 3] + CHR[sA] for i in range(0, len(src_rgb), 3)),
                                            (256, 256), 'RGBA').convert_alpha())
    for dA in DAS:
        dstr = ''.join(dst_rgb[i:i + 3] + CHR[dA] for i in range(0, len(dst_rgb), 3))
        chain = hashlib.sha1()
        for sA in range(256):
            d = pygame.image.fromstring(dstr, (256, 256), 'RGBA').convert_alpha()
            d.blit(srcs[sA], (0, 0))
            chain.update(hashlib.sha1(pygame.image.tostring(d, 'RGBA')).hexdigest())
        ab['per_pixel'][str(dA)] = chain.hexdigest()
        for name, s in texts.items():
            d = pygame.image.fromstring(dstr, (256, 256), 'RGBA').convert_alpha()
            d.blit(s, (3, 5))
            ab['text']['%s_%d' % (name, dA)] = hfull(d)
    # Repeated blits onto the same image, as the game does them.
    # cutscene.py:118-120: every poll after imagetimer 100.
    img = load_image('start_cutscene3-4.png')
    ren = texts['blended24']
    rep = []
    for i in range(60):
        img.blit(ren, (320 - ren.get_width() / 2, 2 * (f24.get_height() + 3)))
        rep.append(h16(img))
    ab['repeat_cutscene3_4'] = rep
    # sprites.py:1384-1388 Pole: every Pole() blits GO and !! onto the shared pole2 image.
    img = load_image('pole2.png')
    go = f8.render('GO', 1, (236, 240, 241)); ex = f8.render('!!', 1, (236, 240, 241))
    rep = []
    for i in range(40):
        img.blit(go, (9, 11)); img.blit(ex, (9, 19))
        rep.append(h16(img))
    ab['repeat_pole2'] = rep
    log('alphablit:', round(time.time() - t0, 1), 's')
    dump('alphablit.json', ab)

# -------------------------------------------------------------- images ----
if want('images'):
    imgs = []
    for path in sorted(glob.glob(os.path.join(CONTENT, '*.png'))):
        name = os.path.basename(path)
        raw = pygame.image.load(path)
        conv = raw.convert_alpha()
        data = pygame.image.tostring(conv, 'RGBA')
        scaled = pygame.transform.scale(conv, (conv.get_width() * 2, conv.get_height() * 2))  # content.py:16
        alphas = sorted(set(ord(c) for c in data[3::4]))
        imgs.append({'name': name, 'w': conv.get_width(), 'h': conv.get_height(),
                     'loaded': {'bitsize': raw.get_bitsize(), 'flags': raw.get_flags(), 'masks': list(raw.get_masks()),
                                'colorkey': list(raw.get_colorkey()) if raw.get_colorkey() else None,
                                'palette_len': len(raw.get_palette()) if raw.get_bitsize() == 8 else None},
                     'converted': {'bitsize': conv.get_bitsize(), 'flags': conv.get_flags(), 'masks': list(conv.get_masks())},
                     'n_alphas': len(alphas), 'partial_alpha_px': sum(1 for c in data[3::4] if 0 < ord(c) < 255),
                     'sha1': hfull(conv),
                     'sha1_scaled': hfull(scaled),
                     'sha1_scaled_flip01': hfull(pygame.transform.flip(scaled, 0, 1)),
                     'sha1_scaled_flip10': hfull(pygame.transform.flip(scaled, 1, 0)),
                     'sha1_scaled_flip11': hfull(pygame.transform.flip(scaled, 1, 1)),
                     'sha1_scaled_flip00': hfull(pygame.transform.flip(scaled, 0, 0)),
                     'scaled_flags': scaled.get_flags(), 'scaled_masks': list(scaled.get_masks())})
    # Every PNG blitted (scaled) onto the patterned display surface: the per-pixel
    # path with real partial alpha.
    pat = pygame.Surface((640, 480))
    rows = []
    for y in range(480):
        for x in range(640):
            rows.append(chr((x * 7 + y * 3) & 255) + chr((x * 5 + y * 11) & 255) + chr((x * 13 + y) & 255))
    pat.blit(pygame.image.fromstring(''.join(rows), (640, 480), 'RGB'), (0, 0))
    for e in imgs:
        sc = load_image(e['name'])
        screen.blit(pat, (0, 0))
        screen.blit(sc, (3, 5))
        screen.blit(sc, (-7, 200))
        e['sha1_onscreen'] = hashlib.sha1(pygame.image.tostring(screen, 'RGB')).hexdigest()[:16]
    dump('images.json', {'note': 'sha1 over tostring RGBA of convert_alpha() (unscaled) and scaled x2 (content.py:16); '
                                 'sha1_onscreen: scaled image blitted at (3,5) and (-7,200) onto the pattern '
                                 '((x*7+y*3)&255, (x*5+y*11)&255, (x*13+y)&255) on the display, sha1(RGB)[:16]',
                         'images': imgs})

# -------------------------------------------------------------- levels ----
# Run the exe's own level.pyc with recorder classes in place of sprites.py.
if want('levels'):
    import types
    CALLS = []
    fake = types.ModuleType('sprites')
    for cls in ['Platform', 'AirPlatform', 'Enemy', 'Spikes', 'MovingPlatformVert', 'Finish', 'Coin', 'Spring',
                'MovingPlatformHoriz', 'Sushi', 'Droplet', 'Lamp', 'Hydrant', 'Tower', 'TipGuy', 'Pole']:
        def mk(cls):
            def init(self, *a):
                CALLS.append([cls] + [list(x) if isinstance(x, tuple) else x for x in a])
            return type(cls, (object,), {'__init__': init})
        setattr(fake, cls, mk(cls))
    sys.modules['sprites'] = fake
    sys.path.insert(0, GAME_LIB)
    import level
    levels = []
    for n in range(1, 18):
        del CALLS[:]
        try:
            lv = level.Level(n)
            levels.append({'lvl': n, 'size': lv.get_size(), 'calls': list(CALLS)})
        except Exception as e:
            levels.append({'lvl': n, 'error': '%s: %s' % (type(e).__name__, e), 'calls_before_error': len(CALLS)})
    del sys.modules['sprites']
    del sys.modules['level']
    sys.path.remove(GAME_LIB)
    dump('levels.json', {'note': "constructor calls made by the exe's level.pyc (Level(n)) in order; sprites.py replaced by recorders",
                         'levels': levels})

# ------------------------------------------------------ rotate / scale ----
# EnemyDie.update (sprites.py:842-925) image chains, exactly as the game makes them.
if want('rotscale'):
    t0 = time.time()
    KINDS = [('leggy', 'leggy3.png', 14, 17), ('smiley', 'smiley3.png', 14, 14), ('shooty', 'shooty4.png', 16, 15),
             ('birdie', 'birdie5.png', 30, 14), ('boss', 'octo101.png', 20, 27)]
    chains = []
    for kind, name, w, hgt in KINDS:
        left = load_image(name)
        right = pygame.transform.flip(left, 1, 0)       # sprites.py:812
        for facing, start in (('left', left), ('right', right)):
            modes = ['boss'] if kind == 'boss' else ['r359', 'r181', 'r271', 'r359s']
            for mode in modes:
                img = start
                steps = []
                factor = 1
                timers = range(1, 46) if mode == 'boss' else range(6, 46)
                for t in timers:
                    if mode in ('r359', 'r181') and t > 36:
                        break                            # later images are replaced by poof images
                    ang = {'r359': 359, 'r181': 181, 'r271': 271, 'r359s': 359, 'boss': 359}[mode]
                    img = pygame.transform.rotate(img, ang)
                    if mode in ('r359s', 'boss') and t % 2 == 0:
                        factor += 1
                        img = pygame.transform.scale(img, (w * factor, hgt * factor))
                    steps.append([t, img.get_width(), img.get_height(), h16(img)])
                chains.append({'kind': kind, 'image': name, 'facing': facing, 'mode': mode, 'steps': steps,
                               'flags': img.get_flags()})
    # Single rotations of every scaled enemy/boss image and of a colour-keyed surface.
    singles = []
    for name in ['leggy3.png', 'smiley3.png', 'shooty4.png', 'birdie5.png', 'octo101.png', 'coin00.png', 'spikes.png']:
        img = load_image(name)
        for ang in (359, 181, 271, 90, 180, 270, 0, 360, 1, 45, -1):
            r = pygame.transform.rotate(img, ang)
            singles.append([name, ang, r.get_width(), r.get_height(), h16(r)])
    ck = pygame.Surface((10, 7))
    ck.fill((10, 20, 30)); ck.fill((200, 100, 50), (2, 1, 5, 4)); ck.set_colorkey((10, 20, 30))
    for ang in (359, 181, 271):
        r = pygame.transform.rotate(ck, ang)
        singles.append(['colorkey10x7', ang, r.get_width(), r.get_height(), h16(r),
                        list(r.get_colorkey()) if r.get_colorkey() else None])
    dump('rotscale.json', {'note': 'per step [timer, w, h, sha1(RGBA)[:16]]; modes: r359/r181 (exp<lvl2/lvl3, timers 6..36), '
                                   'r271 (exp<lvl4, 6..45), r359s (exp>=lvl4: rotate 359 + scale at even timers), '
                                   'boss (timers 1..45, 20x27)',
                           'chains': chains, 'singles': singles})
    log('rotscale:', round(time.time() - t0, 1), 's')

# ------------------------------------------------------------ defaults ----
if want('defaults'):
    s = pygame.Surface((33, 7))
    d = {'surface': {'bitsize': s.get_bitsize(), 'flags': s.get_flags(), 'masks': list(s.get_masks()),
                     'alpha': s.get_alpha(), 'colorkey': s.get_colorkey(),
                     'all_zero': pygame.image.tostring(s, 'RGBA') == ('\x00\x00\x00\xff' * (33 * 7))},
         'display': {'bitsize': screen.get_bitsize(), 'flags': screen.get_flags(), 'masks': list(screen.get_masks()),
                     'driver': pygame.display.get_driver()}}
    screen.set_alpha(255, pygame.locals.RLEACCEL)   # main.py:14
    d['display_after_set_alpha'] = {'flags': screen.get_flags(), 'alpha': screen.get_alpha()}
    s.fill((236, 240, 241))
    s.set_alpha(128)
    d['flash'] = {'flags': s.get_flags(), 'alpha': s.get_alpha(), 'pixel': list(s.get_at((0, 0)))}
    dump('defaults.json', d)

# --------------------------------------------------------------- audio ----
if want('audio'):
    snd = []
    for path in sorted(glob.glob(os.path.join(CONTENT, '*.wav')) + glob.glob(os.path.join(CONTENT, '*.ogg'))):
        s = pygame.mixer.Sound(path)
        v0 = s.get_volume()
        s.set_volume(0.4)                              # content.py:21,25
        snd.append({'name': os.path.basename(path), 'length_s': repr(s.get_length()),
                    'volume_default': repr(v0), 'volume_after_0_4': repr(s.get_volume())})
    pygame.mixer.music.load(os.path.join(CONTENT, 'city1.ogg'))
    mv0 = pygame.mixer.music.get_volume()
    pygame.mixer.music.set_volume(0.5)                 # content.py:30,34
    dump('audio.json', {'mixer_init': list(pygame.mixer.get_init() or ()), 'num_channels': pygame.mixer.get_num_channels(),
                        'music_volume_default': repr(mv0), 'music_volume_after_0_5': repr(pygame.mixer.music.get_volume()),
                        'sounds': snd})

# -------------------------------------------------------------- cipher ----
# The exe's own game.encode/decode (game.py:103-118) and the int() step of
# get_saved_level (game.py:124-130).
if want('cipher'):
    sys.path.insert(0, GAME_LIB)
    import main                       # import order of __main__.pyc (import cycles)
    import game
    KEY = 'c0327d5d-23cf-4e19-a709-2d732c1498ca'
    enc = []
    for clear in [str(n) for n in range(0, 40)] + ['', '100', '-1', ' 5', '5 ', 'abc', '\x00', '\xff' * 3, KEY + KEY]:
        e = game.encode(KEY, clear)
        enc.append([clear.encode('hex'), e, game.decode(KEY, e).encode('hex')])
    dec = []
    for text in ['', 'lA==', 'nA==', 'lQ==', 'lJc=', 'lA', 'lA=', '!!!', 'lA==\n', 'lA==\r\n', ' lA==', 'AAAA', 'mpo=',
                 'lA==lA==', '////', '____', '----', '++++', 'l A==', '\xff']:
        try:
            d = game.decode(KEY, text)
            try:
                out = ['ok', d.encode('hex'), int(d)]
            except Exception as ex:
                out = ['decoded', d.encode('hex'), 'int: %s' % type(ex).__name__]
        except Exception as ex:
            out = ['error', type(ex).__name__, str(ex)]
        dec.append([text.encode('hex'), out])
    dump('cipher.json', {'key': KEY, 'note': 'hex-encoded byte strings', 'encode': enc, 'decode': dec})

pygame.quit()
