#!/usr/bin/env python3
# Pack the oracle text bake (bake_text.py output) into the runtime atlas.
# Usage: python3 -I tools/oracle/pack_atlas.py oracle-out/text public/content/text
# Writes:
#   atlas.png  (RGBA, one static entry per row band at x=0) + atlas.json
#   glyphs.png (8-bit grayscale = coverage; one band per font size, glyphs
#              side by side) + glyphs.json (metrics, size(), rect per glyph)
# Each atlas entry keeps the exact tostring(surf,'RGBA') bytes; "mode" tells
# the engine how SDL/pygame blits it:
#   "alpha"  per-pixel alpha (Blended; SRCALPHA flag 0x10000)
#   "key"    colorkey; key pixels are the ones with alpha 0 ("" renders)
#   "opaque" no alpha, no key (Shaded)
import hashlib, json, os, struct, sys, zlib

src, dst = sys.argv[1], sys.argv[2]
meta = json.load(open(os.path.join(src, 'text.json')))
blob = open(os.path.join(src, 'text.rgba'), 'rb').read()
SRCCOLORKEY, SRCALPHA = 0x1000, 0x10000

def png(w, h, data, color_type, bpp):
    raw = b''.join(b'\x00' + bytes(data[r * w * bpp:(r + 1) * w * bpp]) for r in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, color_type, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))

os.makedirs(dst, exist_ok=True)

# ------------------------------------------------------------ static ----
W = max(e['w'] for e in meta['entries'])
H = sum(e['h'] for e in meta['entries'])
canvas = bytearray(W * H * 4)
out = []
y = 0
for e in meta['entries']:
    if not e['blit_check']:
        sys.exit('entry %d failed the oracle blit check' % e['id'])
    w, h = e['w'], e['h']
    px = blob[e['offset']:e['offset'] + w * h * 4]
    assert hashlib.sha1(px).hexdigest() == e['sha1']
    flags = e['flags']
    if flags & SRCALPHA:
        mode = 'alpha'
    elif flags & SRCCOLORKEY:
        mode = 'key'
    else:
        mode = 'opaque'
    if mode == 'key':
        assert set(px[3::4]) <= {0, 255}
    elif mode == 'opaque':
        assert set(px[3::4]) == {255}
    for row in range(h):
        o = ((y + row) * W) * 4
        canvas[o:o + w * 4] = px[row * w * 4:(row + 1) * w * 4]
    out.append({'size': e['size'], 'text': e['text'], 'aa': e['aa'], 'fg': e['fg'], 'bg': e['bg'],
                'x': 0, 'y': y, 'w': w, 'h': h, 'mode': mode,
                'sha1': e['sha1']})
    y += h

open(os.path.join(dst, 'atlas.png'), 'wb').write(png(W, H, canvas, 6, 4))
json.dump({'source': 'tools/oracle/bake_text.py (pygame 1.9.1 + SDL_ttf 2.0.9 under Wine)',
           'width': W, 'height': H,
           'metrics': {k: v for k, v in sorted(meta['metrics'].items(), key=lambda kv: int(kv[0]))},
           'entries': out},
          open(os.path.join(dst, 'atlas.json'), 'w'), indent=1, ensure_ascii=True)
print('atlas %dx%d, %d entries' % (W, H, len(out)))

# ------------------------------------------------------------ glyphs ----
g = json.load(open(os.path.join(src, 'glyphs.json')))
a8 = open(os.path.join(src, 'glyphs.a8'), 'rb').read()
sizes = sorted(g['sizes'], key=int)
GW = max(sum(v['w'] for v in g['sizes'][s].values()) for s in sizes)
GH = sum(max(v['h'] for v in g['sizes'][s].values()) for s in sizes)
gc = bytearray(GW * GH)
gout = {}
y = 0
for s in sizes:
    per = g['sizes'][s]
    x = 0
    band = max(v['h'] for v in per.values())
    ents = {}
    for cp in sorted(per, key=int):
        v = per[cp]
        w, h = v['w'], v['h']
        px = a8[v['offset']:v['offset'] + w * h]
        for row in range(h):
            o = (y + row) * GW + x
            gc[o:o + w] = px[row * w:(row + 1) * w]
        ents[cp] = {'x': x, 'y': y, 'w': w, 'h': h, 'metrics': v['metrics'], 'size': v['size']}
        x += w
    gout[s] = {'metrics': meta['metrics'][s], 'glyphs': ents}
    y += band
open(os.path.join(dst, 'glyphs.png'), 'wb').write(png(GW, GH, gc, 0, 1))
json.dump({'source': 'tools/oracle/bake_text.py: alpha of render(ch, 1, white) per character',
           'width': GW, 'height': GH, 'sizes': gout},
          open(os.path.join(dst, 'glyphs.json'), 'w'), separators=(',', ':'), sort_keys=True)
print('glyphs %dx%d, %d sizes' % (GW, GH, len(sizes)))
