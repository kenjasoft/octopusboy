# -*- coding: utf-8 -*-
# Bake the game's text with the real pygame 1.9.1 + SDL_ttf 2.0.9 under Wine
# (PLAN.md Phase 1 step 4, Appendix B). Python 2.7.6.
#
# Usage: run.sh bake_text.py --out DIR [--manifest FILE]
# Outputs:
#   DIR/text.json    static entries (manifest fields + w, h, bitsize, flags,
#                    masks, colorkey, offset into text.rgba, blit_check) and
#                    font metrics per size (height, ascent, descent, linesize).
#   DIR/text.rgba    concatenated tostring(surf, 'RGBA') of every static entry.
#                    tostring maps a colorkey to alpha 0 (image.c:345,472).
#   DIR/glyphs.json  per size and character (ASCII 32..126, plus U+00A9 at 16):
#                    metrics() = [minx, maxx, miny, maxy, advance], size(),
#                    offset into glyphs.a8 of the alpha channel of a Blended
#                    white render of that one character (= the FreeType
#                    coverage, SDL_ttf.c:1641,1705).
#   DIR/glyphs.a8    the concatenated alpha bytes.
#   DIR/battery.json oracle renders of the dynamic strings the game can make
#                    (Appendix B gate: the TS glyph composition must match every
#                    one): families [size, fg, bg] and per string
#                    [family, text, w, h, sha1(tostring RGBA)[:16]].
# Self-check: each static surface is blitted onto a patterned display-format
# surface; the result must equal d + ((s-d)*a >> 8) (a=0 skip, a=255 copy)
# computed from the RGBA dump. Exit code 1 on any mismatch.
import sys, os, json, hashlib

def winpath(p):
    return 'Z:' + p.replace('/', '\\') if p.startswith('/') else p

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[1:]
opts = {'--out': None, '--manifest': os.path.join(HERE, 'text_manifest.json')}
for i in range(0, len(args), 2):
    opts[args[i]] = winpath(args[i + 1])
OUT = opts['--out']
if not OUT:
    raise SystemExit('--out is required')
if not os.path.isdir(OUT):
    os.makedirs(OUT)

import pygame
pygame.init()
screen = pygame.display.set_mode((640, 480), 1)   # main.py:12 flags (BLEND_RGB_ADD == 1)
GAME_LIB = os.environ['OB_GAME_LIB']
FONT = os.path.normpath(os.path.join(GAME_LIB, '..', 'content', 'font.ttf'))

manifest = json.load(open(opts['--manifest']))
fonts = {}
def font(size):
    if size not in fonts:
        fonts[size] = pygame.font.Font(FONT, size)
    return fonts[size]

def render(size, text, fg, bg):
    if bg is None:
        return font(size).render(text, 1, tuple(fg))
    return font(size).render(text, 1, tuple(fg), tuple(bg))

def pattern(w, h):
    s = pygame.Surface((w, h))          # display format, no alpha (like cutscene.py:23)
    rows = []
    for y in range(h):
        for x in range(w):
            rows.append(chr((x * 7 + y * 3) & 255) + chr((x * 5 + y * 11) & 255) + chr((x * 13 + y) & 255))
    s.blit(pygame.image.fromstring(''.join(rows), (w, h), 'RGB'), (0, 0))
    return s

def expect(bg, rgba):
    out = []
    for i in range(len(rgba) // 4):
        a = ord(rgba[i * 4 + 3])
        for c in range(3):
            d = ord(bg[i * 3 + c]); s = ord(rgba[i * 4 + c])
            if a == 0: v = d
            elif a == 255: v = s
            else: v = d + (((s - d) * a) >> 8)
            out.append(chr(v))
    return ''.join(out)

def sha16(s):
    return hashlib.sha1(s).hexdigest()[:16]

# ---------------------------------------------------------- static ------
blob = open(os.path.join(OUT, 'text.rgba'), 'wb')
offset = 0
result = {'font': 'font.ttf', 'metrics': {}, 'display': {
    'bitsize': screen.get_bitsize(), 'masks': list(screen.get_masks())}, 'entries': []}
for size in manifest['heights']:
    f = font(size)
    result['metrics'][str(size)] = {'height': f.get_height(), 'ascent': f.get_ascent(),
                                    'descent': f.get_descent(), 'linesize': f.get_linesize()}

bad = 0
partial = 0
for e in manifest['entries']:
    text = e['text'] if e['unicode'] else e['text'].encode('ascii')
    surf = render(e['size'], text, e['fg'], e['bg'])
    w, h = surf.get_size()
    rgba = pygame.image.tostring(surf, 'RGBA')
    blob.write(rgba)
    bg = pattern(w, h)
    before = pygame.image.tostring(bg, 'RGB')
    bg.blit(surf, (0, 0))
    after = pygame.image.tostring(bg, 'RGB')
    ok = after == expect(before, rgba)
    if not ok:
        bad += 1
    alphas = sorted(set(ord(c) for c in rgba[3::4]))
    if [a for a in alphas if a not in (0, 255)]:
        partial += 1
    r = dict(e)
    r.update({'w': w, 'h': h, 'bitsize': surf.get_bitsize(), 'flags': surf.get_flags(),
              'masks': list(surf.get_masks()), 'colorkey': list(surf.get_colorkey()) if surf.get_colorkey() else None,
              'offset': offset, 'blit_check': ok, 'n_alphas': len(alphas), 'sha1': hashlib.sha1(rgba).hexdigest()})
    if surf.get_bitsize() == 8:
        r['palette_len'] = len(surf.get_palette())
    offset += len(rgba)
    result['entries'].append(r)
    print '%3d %-5s %3dx%-3d %2dbit size%-2d alphas%-3d %r' % (e['id'], 'ok' if ok else 'FAIL', w, h, surf.get_bitsize(),
                                                              e['size'], len(alphas), text)
blob.close()
result['bytes'] = offset
json.dump(result, open(os.path.join(OUT, 'text.json'), 'w'), indent=1, sort_keys=True)
print 'metrics', result['metrics']
print 'static entries=%d bytes=%d partial_alpha=%d blit_check_failures=%d' % (len(result['entries']), offset, partial, bad)

# ---------------------------------------------------------- glyphs ------
ga = open(os.path.join(OUT, 'glyphs.a8'), 'wb')
goff = 0
glyphs = {'note': 'alpha channel of font(size).render(ch, 1, (255,255,255)); metrics = Font.metrics(ch)[0]',
          'sizes': {}}
for size in manifest['heights']:
    f = font(size)
    chars = [unichr(c) for c in range(32, 127)]
    if size == 16:
        chars.append(u'©')
    per = {}
    for ch in chars:
        text = ch if ord(ch) > 127 else ch.encode('ascii')
        surf = f.render(text, 1, (255, 255, 255))
        w, h = surf.get_size()
        a = pygame.image.tostring(surf, 'RGBA')[3::4]
        ga.write(a)
        per['%d' % ord(ch)] = {'w': w, 'h': h, 'offset': goff, 'metrics': list(f.metrics(text)[0]),
                               'size': list(f.size(text)), 'bitsize': surf.get_bitsize(),
                               'flags': surf.get_flags()}
        goff += len(a)
    glyphs['sizes'][str(size)] = per
ga.close()
glyphs['bytes'] = goff
json.dump(glyphs, open(os.path.join(OUT, 'glyphs.json'), 'w'), indent=0, sort_keys=True)
print 'glyphs bytes=%d' % goff

# --------------------------------------------------------- battery ------
# The dynamic renders of the game (game.py, sprites.py) and wider ranges
# around them, so the composition is tested on every glyph pair they can make.
WHITE, BLACK, GRAY = [236, 240, 241], [44, 62, 80], [189, 195, 199]
RED, ORANGE, BLUE = [192, 57, 43], [230, 126, 34], [52, 152, 219]
families = []
strings = []
def fam(size, fg, bg, texts, where):
    families.append({'size': size, 'fg': fg, 'bg': bg, 'where': where, 'n': len(texts)})
    for t in texts:
        strings.append((len(families) - 1, t))
nums2 = ['%02d' % n for n in range(-20, 1000)]
fam(32, ORANGE, None, nums2, 'game.py:594 time')
fam(36, BLUE, None, nums2, 'game.py:586 time (droplet)')
fam(36, WHITE, None, nums2, 'game.py:589 time (droplet)')
decs = ['.%02d' % n for n in range(-10, 100)]
fam(10, ORANGE, None, decs, 'game.py:595 decimals')
fam(12, BLUE, None, decs, 'game.py:587 decimals (droplet)')
fam(12, WHITE, None, decs, 'game.py:590 decimals (droplet)')
fam(16, RED, None, nums2, 'game.py:354,770,780 coins')
fam(32, GRAY, None, ['%d' % n for n in range(-9, 100)], 'game.py:620 XP level')
fam(10, RED, None, nums2, 'game.py:622 XP')
fam(16, WHITE, None, ['~%d' % n for n in range(-9, 1000)], 'game.py:436 lives')
fam(12, RED, GRAY, ['+%d' % n for n in range(-9, 100)], 'sprites.py:833 exp')
fam(16, WHITE, None, ['%03d' % n for n in range(0, 10000)], 'game.py:567 stats counters')
fam(20, WHITE, BLACK, ['%03dm %02ds' % (m, s) for m in range(0, 1000, 3) for s in range(0, 60, 3)] +
    ['%03dm %02ds' % (m, s) for m in (0, 1, 2, 7, 10, 59, 99, 100, 101) for s in range(0, 60)],
    'game.py:567 stats time')
bat = {'note': 'font(size).render(text, 1, fg[, bg]); sha1 of tostring RGBA, first 16 hex',
       'families': families, 'strings': []}
for fi, t in strings:
    fm = families[fi]
    surf = render(fm['size'], t, fm['fg'], fm['bg'])
    w, h = surf.get_size()
    bat['strings'].append([fi, t, w, h, sha16(pygame.image.tostring(surf, 'RGBA'))])
json.dump(bat, open(os.path.join(OUT, 'battery.json'), 'w'), separators=(',', ':'), sort_keys=True)
print 'battery families=%d strings=%d' % (len(families), len(bat['strings']))
pygame.quit()
sys.exit(1 if bad else 0)
