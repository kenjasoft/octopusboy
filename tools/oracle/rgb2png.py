#!/usr/bin/env python3
# Convert raw 640x480 RGB dumps from harness.py (--dump) to PNG files.
# Usage: python3 tools/oracle/rgb2png.py FILE.rgb [...]  -> FILE.png
import struct, sys, zlib

W, H = 640, 480

def png(rgb):
    raw = b''.join(b'\x00' + rgb[y * W * 3:(y + 1) * W * 3] for y in range(H))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))

for path in sys.argv[1:]:
    data = open(path, 'rb').read()
    assert len(data) == W * H * 3, path
    open(path[:-4] + '.png', 'wb').write(png(data))
