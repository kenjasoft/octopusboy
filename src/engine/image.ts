// pygame.image.load(path).convert_alpha() with SDL_image 1.2.6 + libpng semantics
// (refsrc/SDL_image-1.2.6/IMG_png.c:330-420, SDL_video.c:936-981 SDL_DisplayFormatAlpha).
//
// Result: an ARGB8888 'alpha' surface.
//   - Palette PNG whose tRNS has exactly one 0 entry and all others 255 →
//     8-bit surface + colorkey → after convert_alpha the key pixels are (0,0,0,0).
//   - Palette PNG with any other tRNS → expanded to RGBA (alpha from tRNS).
//   - RGB / grey with tRNS → colorkey on that colour → (0,0,0,0).
//   - Grey / grey+alpha → grey replicated to RGB.
//   - 16-bit samples → high byte (png_set_strip_16).
//   - Everything else keeps its alpha (255 when the PNG has none).
import { decode } from 'fast-png';
import { Surface } from './surface.ts';

function unpack(data: Uint8Array, w: number, h: number, depth: number, channels: number): Uint8Array {
  // Returns one 8-bit sample per channel per pixel (packing expanded, 16→8 stripped).
  const n = w * h * channels;
  const out = new Uint8Array(n);
  if (depth === 8) {
    out.set(data.subarray(0, n));
    return out;
  }
  if (depth === 16) {
    throw new Error('16-bit PNG decoding is not used by the game');
  }
  const rowBytes = Math.ceil((w * channels * depth) / 8);
  const mask = (1 << depth) - 1;
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < w * channels; i++) {
      const bit = i * depth;
      const byte = data[y * rowBytes + (bit >> 3)];
      out[y * w * channels + i] = (byte >> (8 - depth - (bit & 7))) & mask;
    }
  }
  return out;
}

export function loadConvertAlpha(bytes: Uint8Array): Surface {
  const png = decode(bytes);
  const { width: w, height: h, channels } = png;
  const depth = png.depth as number;
  const px = new Uint32Array(w * h);
  const opaque = (r: number, g: number, b: number): number => (0xff000000 | (r << 16) | (g << 8) | b) >>> 0;

  if (png.palette) {
    // Colour type 3. fast-png keeps the raw packed indices in `data`.
    const idx = unpack(png.data as Uint8Array, w, h, depth, 1);
    const pal = png.palette;
    // fast-png merges tRNS into the palette as a 4th component (255 for entries
    // past the tRNS chunk). SDL_image's test (exactly one 0, all others 255)
    // gives the same result over the merged list.
    const trns = png.transparency ??
      (pal.length > 0 && pal[0].length === 4 ? Uint16Array.from(pal, (c) => c[3]) : undefined);
    let ckey = -1;
    let expand = false;
    if (trns && trns.length > 0) {
      let t = -1;
      let i = 0;
      for (; i < trns.length; i++) {
        if (trns[i] === 0) {
          if (t >= 0) break;
          t = i;
        } else if (trns[i] !== 255) break;
      }
      if (i === trns.length) ckey = t;
      else expand = true;
    }
    for (let i = 0; i < w * h; i++) {
      const k = idx[i];
      const c = pal[k];
      if (!c) throw new Error('PNG palette index out of range');
      if (k === ckey) px[i] = 0;
      else if (expand) {
        const a = k < (trns as Uint16Array).length ? (trns as Uint16Array)[k] : 255;
        px[i] = ((a << 24) | (c[0] << 16) | (c[1] << 8) | c[2]) >>> 0;
      } else px[i] = opaque(c[0], c[1], c[2]);
    }
    return new Surface(w, h, 'alpha', px);
  }

  const s = unpack(png.data as Uint8Array, w, h, depth, channels);
  const trns = png.transparency;
  // Grey tRNS is one sample, RGB tRNS is three samples (16-bit values; 8-bit images use the low byte).
  const keyed = !!trns && trns.length > 0 && (channels === 1 || channels === 3);
  for (let i = 0; i < w * h; i++) {
    let r: number, g: number, b: number, a = 255;
    if (channels === 1) {
      r = g = b = s[i];
      if (keyed && s[i] === (trns as Uint16Array)[0]) a = -1;
    } else if (channels === 2) {
      r = g = b = s[i * 2];
      a = s[i * 2 + 1];
    } else if (channels === 3) {
      r = s[i * 3]; g = s[i * 3 + 1]; b = s[i * 3 + 2];
      if (keyed && r === (trns as Uint16Array)[0] && g === (trns as Uint16Array)[1] && b === (trns as Uint16Array)[2]) a = -1;
    } else {
      r = s[i * 4]; g = s[i * 4 + 1]; b = s[i * 4 + 2]; a = s[i * 4 + 3];
    }
    px[i] = a === -1 ? 0 : ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
  }
  return new Surface(w, h, 'alpha', px);
}
