// pygame.font.Font (pygame 1.9.1 font.c:265-370 + SDL_ttf 2.0.9), no FreeType at runtime.
//   - Static strings: the whole-string atlas baked from the original game's runtime
//     during the port (public/content/text/atlas.*). Any other string uses the glyph
//     composition below (printable ASCII at sizes 6, 7, 8, 10, 12, 14, 16, 20, 24, 32, 36, 78).
//   - Other strings (numbers): composed from the oracle's per-glyph coverage with a
//     port of the SDL_ttf 2.0.9 render loops:
//     TTF_SizeUNICODE width, font height, no kerning (the font has no `kern` table),
//     first-glyph negative-minx compensation, row clipping, no column clipping
//     (a long row wraps into the next one, stopped only at the buffer end),
//     Blended `*dst |= fg | alpha << 24`, Shaded `*dst |= index` with the palette
//     bg + (i*diff)/255 and an 8-bit pitch padded to 4 bytes.
import { fromRGBA, Surface, type SurfaceKind } from './surface.ts';

export interface AtlasEntry {
  size: number;
  text: string;
  aa: number;
  fg: number[];
  bg: number[] | null;
  x: number;
  y: number;
  w: number;
  h: number;
  mode: SurfaceKind;
  sha1: string;
}

export interface FontMetrics {
  height: number;
  ascent: number;
  descent: number;
  linesize: number;
}

export interface AtlasJson {
  width: number;
  height: number;
  metrics: Record<string, FontMetrics>;
  entries: AtlasEntry[];
}

export interface GlyphEntry {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Font.metrics(ch)[0] = [minx, maxx, miny, maxy, advance]. */
  metrics: [number, number, number, number, number];
  /** Font.size(ch). */
  size: [number, number];
}

export interface GlyphsJson {
  width: number;
  height: number;
  sizes: Record<string, { metrics: FontMetrics; glyphs: Record<string, GlyphEntry> }>;
}

type Color = readonly number[];

export function textKey(size: number, text: string, aa: number, fg: Color, bg: Color | null): string {
  const c = (v: Color | null) => (v ? `${v[0]},${v[1]},${v[2]}` : '-');
  return `${size}|${aa ? 1 : 0}|${c(fg)}|${c(bg)}|${text}`;
}

/** One glyph: the coverage of a single-character Blended render, and its metrics. */
interface Glyph {
  /** Single-character render width (TTF_SizeUNICODE of the one character). */
  readonly sw: number;
  readonly minx: number;
  readonly maxx: number;
  readonly advance: number;
  /** Coverage rows (sw × height), alpha of the oracle render. */
  readonly cov: Uint8Array;
}

/** Glyph coverage per size (glyphs.png + glyphs.json). */
export class GlyphSet {
  private readonly sizes = new Map<number, { height: number; glyphs: Map<number, Glyph> }>();

  constructor(json: GlyphsJson, gray: Uint8Array) {
    if (gray.length !== json.width * json.height) throw new Error('GlyphSet: gray size mismatch');
    for (const [s, per] of Object.entries(json.sizes)) {
      const height = per.metrics.height;
      const glyphs = new Map<number, Glyph>();
      for (const [cp, g] of Object.entries(per.glyphs)) {
        if (g.h !== height || g.size[0] !== g.w || g.size[1] !== g.h) throw new Error(`GlyphSet: bad glyph ${s}/${cp}`);
        const cov = new Uint8Array(g.w * g.h);
        for (let row = 0; row < g.h; row++) {
          const o = (g.y + row) * json.width + g.x;
          cov.set(gray.subarray(o, o + g.w), row * g.w);
        }
        const [minx, maxx, , , advance] = g.metrics;
        glyphs.set(Number(cp), { sw: g.w, minx, maxx, advance, cov });
      }
      this.sizes.set(Number(s), { height, glyphs });
    }
  }

  height(size: number): number {
    const s = this.sizes.get(size);
    if (!s) throw new Error(`GlyphSet: no size ${size}`);
    return s.height;
  }

  private glyphs(size: number, text: string): { height: number; list: Glyph[] } {
    const s = this.sizes.get(size);
    if (!s) throw new Error(`GlyphSet: no size ${size}`);
    const list: Glyph[] = [];
    for (const ch of text) {
      const g = s.glyphs.get(ch.codePointAt(0) as number);
      if (!g) throw new Error(`GlyphSet: no glyph U+${(ch.codePointAt(0) as number).toString(16)} at size ${size}`);
      list.push(g);
    }
    return { height: s.height, list };
  }

  /** TTF_SizeUNICODE width (SDL_ttf.c:901-1020): maxx - minx over the pen positions. */
  static width(list: readonly Glyph[]): number {
    let minx = 0;
    let maxx = 0;
    let x = 0;
    for (const g of list) {
      let z = x + g.minx;
      if (minx > z) minx = z;
      z = g.advance > g.maxx ? x + g.advance : x + g.maxx;
      if (maxx < z) maxx = z;
      x += g.advance;
    }
    return maxx - minx;
  }

  /**
   * The SDL_ttf render loop over a linear buffer of `pitch` × height units.
   * `put(index, coverage)` ORs one value. Returns nothing; the caller owns the buffer.
   */
  private static compose(list: readonly Glyph[], height: number, pitch: number, put: (i: number, v: number) => void): void {
    const end = pitch * height; // dst_check
    let xstart = 0;
    for (let k = 0; k < list.length; k++) {
      const g = list[k];
      // Compensate for the wrap around bug with negative minx's (first glyph only).
      if (k === 0 && g.minx < 0) xstart -= g.minx;
      // The pixmap occupies columns [col0, col0 + width) of the single-character
      // render: its xstart there is -minx (if negative), so col0 = max(minx, 0).
      // Columns past the real pixmap width are zero there, so OR-ing them changes nothing.
      const col0 = g.minx < 0 ? 0 : g.minx;
      const width = g.maxx - g.minx;
      for (let row = 0; row < height; row++) {
        let dst = row * pitch + xstart + g.minx;
        let src = row * g.sw + col0;
        for (let col = width; col > 0 && dst < end; --col) put(dst++, g.cov[src++]);
      }
      xstart += g.advance;
    }
  }

  /** TTF_RenderUNICODE_Blended: ARGB, fill fg with alpha 0, then `|= fg | alpha << 24`. */
  blended(size: number, text: string, fg: Color): Surface {
    const { height, list } = this.glyphs(size, text);
    const w = GlyphSet.width(list);
    if (!w) throw new Error('pygame.error: Text has zero width');
    const a = new Uint8Array(w * height);
    GlyphSet.compose(list, height, w, (i, v) => { a[i] |= v; });
    const pixel = ((fg[0] << 16) | (fg[1] << 8) | fg[2]) >>> 0;
    const px = new Uint32Array(w * height);
    for (let i = 0; i < px.length; i++) px[i] = (pixel | (a[i] << 24)) >>> 0;
    return new Surface(w, height, 'alpha', px);
  }

  /** TTF_RenderUNICODE_Shaded: 8-bit, pitch (w+3)&~3, `|= index`, palette bg + (i*diff)/255. */
  shaded(size: number, text: string, fg: Color, bg: Color): Surface {
    const { height, list } = this.glyphs(size, text);
    const w = GlyphSet.width(list);
    if (!w) throw new Error('pygame.error: Text has zero width');
    const pitch = (w + 3) & ~3; // SDL_CalculatePitch
    const idx = new Uint8Array(pitch * height);
    GlyphSet.compose(list, height, pitch, (i, v) => { idx[i] |= v; });
    const pal = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      const r = bg[0] + Math.trunc((i * (fg[0] - bg[0])) / 255);
      const g = bg[1] + Math.trunc((i * (fg[1] - bg[1])) / 255);
      const b = bg[2] + Math.trunc((i * (fg[2] - bg[2])) / 255);
      pal[i] = (0xff000000 | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255)) >>> 0;
    }
    const px = new Uint32Array(w * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < w; x++) px[y * w + x] = pal[idx[y * pitch + x]];
    return new Surface(w, height, 'opaque', px);
  }
}

/** The text renderer shared by every launch: whole-string atlas + glyph composition. */
export class TextAtlas {
  private readonly surfaces = new Map<string, Surface>();
  private readonly composed = new Map<string, Surface>();
  readonly metrics: Record<string, FontMetrics>;

  constructor(json: AtlasJson, rgba: Uint8Array, readonly glyphs: GlyphSet | null = null) {
    if (rgba.length !== json.width * json.height * 4) throw new Error('TextAtlas: RGBA size mismatch');
    this.metrics = json.metrics;
    for (const e of json.entries) {
      const px = new Uint8Array(e.w * e.h * 4);
      for (let row = 0; row < e.h; row++) {
        const o = ((e.y + row) * json.width + e.x) * 4;
        px.set(rgba.subarray(o, o + e.w * 4), row * e.w * 4);
      }
      const s = fromRGBA(e.w, e.h, px, e.mode, e.mode === 'key' ? 0 : null);
      this.surfaces.set(textKey(e.size, e.text, e.aa, e.fg, e.bg), s);
    }
  }

  /** The baked whole-string surface, or null. */
  baked(size: number, text: string, aa: number, fg: Color, bg: Color | null): Surface | null {
    return this.surfaces.get(textKey(size, text, aa, fg, bg)) ?? null;
  }

  /** font.render(...): the baked surface if there is one, else the composition (cached). */
  get(size: number, text: string, aa: number, fg: Color, bg: Color | null): Surface {
    const key = textKey(size, text, aa, fg, bg);
    const s = this.surfaces.get(key) ?? this.composed.get(key);
    if (s) return s;
    const c = this.compose(size, text, aa, fg, bg);
    if (this.composed.size >= 50000) this.composed.clear(); // bound the cache; same output
    this.composed.set(key, c);
    return c;
  }

  /** The composition only (no atlas lookup). */
  compose(size: number, text: string, aa: number, fg: Color, bg: Color | null): Surface {
    if (!this.glyphs) throw new Error(`TextAtlas: no baked text for ${JSON.stringify({ size, text, aa, fg, bg })}`);
    if (!aa) throw new Error('TextAtlas: Solid (antialias 0) rendering is not used by the game');
    const height = this.glyphs.height(size);
    if (text === '') {
      // font.c:303-320: a 1×height XRGB surface; filled with bg, else colorkey 0 (all key).
      if (bg) {
        const v = (0xff000000 | (bg[0] << 16) | (bg[1] << 8) | bg[2]) >>> 0;
        return new Surface(1, height, 'opaque', new Uint32Array(height).fill(v));
      }
      return new Surface(1, height, 'key', new Uint32Array(height), 0);
    }
    return bg ? this.glyphs.shaded(size, text, fg, bg) : this.glyphs.blended(size, text, fg);
  }

  height(size: number): number {
    const m = this.metrics[String(size)];
    if (!m) throw new Error(`TextAtlas: no metrics for size ${size}`);
    return m.height;
  }
}

export class Font {
  constructor(private readonly atlas: TextAtlas, readonly size: number) {}

  /** font.render(text, antialias, color[, background]). The returned surface is shared; never draw onto it. */
  render(text: string, antialias: number | boolean, color: Color, background?: Color | null): Surface {
    return this.atlas.get(this.size, text, antialias ? 1 : 0, color, background ?? null);
  }

  get_height(): number {
    return this.atlas.height(this.size);
  }
}
