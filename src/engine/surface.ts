// Software surfaces with SDL 1.2.13 / pygame 1.9.1 blit semantics.
// Pixels are Uint32 0xAARRGGBB (SDL ARGB8888 / XRGB8888 layout).
//
// Kinds (FINDINGS.md "Blits and pixel formats", "Images", "Text"):
//   alpha  ARGB8888 + SRCALPHA (convert_alpha images, Blended text, their
//          rotations and scalings)
//   key    colorkey surface; the key pixels are those whose alpha byte is 0
//          (the "" text). Other pixels have alpha byte 255. `colorkey` holds the key RGB.
//   opaque XRGB8888 / 8-bit without key (display, pygame.Surface((w,h)), Shaded
//          text). May carry a per-surface alpha (set_alpha): `surfaceAlpha`.
import { Rect } from './rect.ts';
import { ROTATE } from './mathtable.ts';

export type SurfaceKind = 'alpha' | 'key' | 'opaque';

/** SDL 1.2 surface flags (SDL_video.h), as get_flags() reports them. */
export const SRCCOLORKEY = 0x00001000;
export const RLEACCELOK = 0x00002000;
export const RLEACCEL = 0x00004000;
export const SRCALPHA = 0x00010000;

export class Surface {
  readonly w: number;
  readonly h: number;
  readonly px: Uint32Array;
  readonly kind: SurfaceKind;
  /** 'key' surfaces: the colorkey as 0x00RRGGBB. */
  readonly colorkey: number | null;
  /** SDL_SRCALPHA on a surface without an alpha mask: the per-surface alpha (null = flag off). */
  surfaceAlpha: number | null = null;
  /** SDL_RLEACCELOK flag (set_alpha with RLEACCEL); no effect on any pixel. */
  private rleok = false;
  /**
   * Performance cache (PLAN.md rule 9: same output). `ver` counts mutations made
   * through blit() and fill(); px must not be written any other way after the
   * surface is first used as a blit source.
   */
  private ver = 0;
  private opaqueVer = -1;
  private opaqueRows: Uint32Array | null = null;
  private solidVer = -1;
  private solidPx: number | null = null;
  /** alphaRuns() cache: built on the second blit of the same version (one-use surfaces never pay for it). */
  private runsVer = -1;
  private runsSeen = -1;
  private runs: AlphaRuns | null = null;

  constructor(w: number, h: number, kind: SurfaceKind = 'opaque', px?: Uint32Array, colorkey: number | null = null) {
    this.w = w;
    this.h = h;
    this.kind = kind;
    this.px = px ?? new Uint32Array(w * h);
    if (this.px.length !== w * h) throw new Error('Surface: pixel buffer size mismatch');
    if ((kind === 'key') !== (colorkey !== null)) throw new Error('Surface: a key surface needs a colorkey');
    this.colorkey = colorkey;
  }

  /**
   * A copy as a fresh load gives it (image.load().convert_alpha(), the
   * load_image cache): same pixels, kind and colorkey, no surface alpha.
   * Performance (PLAN.md rule 9): while this surface is unmodified, the copy
   * shares its opaqueMasked() result (never written), so it is not computed again.
   */
  freshCopy(): Surface {
    const c = new Surface(this.w, this.h, this.kind, this.px.slice(), this.colorkey);
    if (this.opaqueVer === this.ver) {
      c.opaqueVer = c.ver;
      c.opaqueRows = this.opaqueRows;
    }
    if (this.runsVer === this.ver) {
      c.runsVer = c.ver;
      c.runs = this.runs;
    }
    return c;
  }

  get_width(): number { return this.w; }
  get_height(): number { return this.h; }
  get_size(): [number, number] { return [this.w, this.h]; }

  /** get_rect(**kw): a Rect at (0, 0), then each keyword set as an attribute (surface.c surf_get_rect). */
  get_rect(opts?: { topleft?: readonly [number, number]; center?: readonly [number, number] }): Rect {
    const r = new Rect(0, 0, this.w, this.h);
    if (opts?.topleft) r.topleft = opts.topleft;
    if (opts?.center) r.center = opts.center;
    return r;
  }

  /**
   * set_alpha(value, flags) — surface.c:1028-1078 + SDL_SetAlpha (SDL_surface.c:225-282).
   * A number (truncated by int(), clamped to 0..255) sets SRCALPHA; None clears it.
   * On 'alpha' surfaces the per-pixel alpha wins (SDL_CalculateBlit); the game never
   * calls it there, so it is not modelled.
   */
  set_alpha(value?: number | null, flags = 0): void {
    if (this.kind === 'alpha') throw new Error('set_alpha on a per-pixel alpha surface is not modelled');
    let flag = flags;
    let a = 255;
    if (value !== undefined && value !== null) {
      a = Math.trunc(value);
      flag |= SRCALPHA;
    }
    if (a > 255) a = 255;
    else if (a < 0) a = 0;
    if (flag & SRCALPHA) {
      this.surfaceAlpha = a;
      this.rleok = (flag & (RLEACCEL | RLEACCELOK)) !== 0;
    } else {
      this.surfaceAlpha = null;
    }
  }

  /** get_alpha(): the surface alpha while SRCALPHA is set, else None. */
  get_alpha(): number | null {
    if (this.kind === 'alpha') return 255;
    return this.surfaceAlpha;
  }

  /** get_flags() for the flags this model tracks (SRCALPHA, SRCCOLORKEY, RLEACCELOK). */
  get_flags(): number {
    let f = 0;
    if (this.kind === 'alpha' || this.surfaceAlpha !== null) f |= SRCALPHA;
    if (this.kind === 'key') f |= SRCCOLORKEY;
    if (this.rleok && this.surfaceAlpha !== null) f |= RLEACCELOK;
    return f;
  }

  /** fill((r,g,b)[, rect]): SDL_FillRect with SDL_MapRGB (alpha 255 on ARGB surfaces). */
  fill(rgb: readonly number[], rect?: readonly [number, number, number, number]): void {
    if (this.kind === 'key') throw new Error('fill on a colorkey surface is not modelled');
    const a = this.kind === 'alpha' ? 0xff000000 : 0;
    const v = (a | (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]) >>> 0;
    this.ver++;
    if (!rect) {
      this.px.fill(v);
      // A whole-surface fill is solid: no scan needed (solidPixel cache, same result).
      this.solidVer = this.ver;
      this.solidPx = this.px.length > 0 ? v : null;
      return;
    }
    // SDL_FillRect clips the rect to the surface.
    const x0 = Math.max(0, Math.trunc(rect[0]));
    const y0 = Math.max(0, Math.trunc(rect[1]));
    const x1 = Math.min(this.w, Math.trunc(rect[0]) + Math.trunc(rect[2]));
    const y1 = Math.min(this.h, Math.trunc(rect[1]) + Math.trunc(rect[3]));
    for (let y = y0; y < y1; y++) this.px.fill(v, y * this.w + x0, y * this.w + Math.max(x0, x1));
  }

  /** get_at((x, y)) → [r, g, b, a]. Surfaces without an alpha mask report a = 255. */
  get_at(x: number, y: number): [number, number, number, number] {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) throw new Error('IndexError: pixel index out of range');
    const p = this.px[y * this.w + x];
    const a = this.kind === 'alpha' ? p >>> 24 : 255;
    return [(p >>> 16) & 255, (p >>> 8) & 255, p & 255, a];
  }

  /**
   * surface.blit(src, (x, y)) — surface.c PySurface_Blit with SDL clipping.
   * Position values are truncated to ints (TwoIntsFromObj).
   */
  blit(src: Surface, pos: readonly [number, number] | Rect): void {
    let dx: number;
    let dy: number;
    if (pos instanceof Rect) {
      dx = pos.x;
      dy = pos.y;
    } else {
      dx = Math.trunc(pos[0]) + 0;
      dy = Math.trunc(pos[1]) + 0;
    }
    if (dx < -32768 || dx > 32767 || dy < -32768 || dy > 32767) {
      throw new Error('blit: position outside Sint16 range (not modelled)');
    }
    // Clip against the destination (SDL_LowerBlit / SDL_BlitSurface clipping).
    let sx = 0;
    let sy = 0;
    let w = src.w;
    let h = src.h;
    if (dx < 0) { sx = -dx; w += dx; dx = 0; }
    if (dy < 0) { sy = -dy; h += dy; dy = 0; }
    if (dx + w > this.w) w = this.w - dx;
    if (dy + h > this.h) h = this.h - dy;
    if (w <= 0 || h <= 0) return;

    this.ver++;
    if (this.kind === 'alpha') {
      // surface.c:2264: pygame handles ARGB+SRCALPHA destinations itself.
      if (src.surfaceAlpha !== null) throw new Error('surface alpha onto an ARGB surface is not modelled');
      blitPygameAlpha(src, this, sx, sy, dx, dy, w, h);
    } else if (this.kind === 'key') {
      throw new Error('blit onto a colorkey surface is not modelled');
    } else {
      blitSdl(src, this, sx, sy, dx, dy, w, h);
    }
  }

  /**
   * For an 'alpha' surface whose every pixel has alpha 255: px & 0x00ffffff
   * (what blitSdl writes for each pixel). Otherwise null. Cached per version.
   */
  opaqueMasked(): Uint32Array | null {
    if (this.opaqueVer !== this.ver) {
      this.opaqueVer = this.ver;
      this.opaqueRows = null;
      const p = this.px;
      let all = this.kind === 'alpha';
      for (let i = 0; all && i < p.length; i++) if (p[i] >>> 24 !== 255) all = false;
      if (all) {
        const m = new Uint32Array(p.length);
        for (let i = 0; i < p.length; i++) m[i] = p[i] & 0x00ffffff;
        this.opaqueRows = m;
      }
    }
    return this.opaqueRows;
  }

  /**
   * For an 'alpha' surface: per row, the runs of opaque (alpha 255) and partial
   * pixels; alpha 0 pixels (skipped by the blit) are not listed. Null until the
   * second blit of the same version. Cached per version.
   */
  alphaRuns(): AlphaRuns | null {
    if (this.runsVer === this.ver) return this.runs;
    if (this.runsSeen !== this.ver) {
      this.runsSeen = this.ver;
      return null;
    }
    this.runsVer = this.ver;
    const p = this.px;
    const w = this.w;
    const rowStart = new Int32Array(this.h + 1);
    let list = new Int32Array(64);
    let n = 0;
    for (let y = 0; y < this.h; y++) {
      rowStart[y] = n;
      let x = 0;
      const o = y * w;
      while (x < w) {
        const a = p[o + x] >>> 24;
        const k = a === 255 ? RUN_OPAQUE : a === 0 ? 0 : RUN_BLEND;
        let e = x + 1;
        if (k === RUN_OPAQUE) while (e < w && p[o + e] >>> 24 === 255) e++;
        else if (k === 0) while (e < w && p[o + e] >>> 24 === 0) e++;
        else while (e < w && p[o + e] >>> 24 !== 255 && p[o + e] >>> 24 !== 0) e++;
        if (k !== 0) {
          if (n + 3 > list.length) {
            const g = new Int32Array(list.length * 2);
            g.set(list);
            list = g;
          }
          list[n] = x;
          list[n + 1] = e;
          list[n + 2] = k;
          n += 3;
        }
        x = e;
      }
    }
    rowStart[this.h] = n;
    this.runs = { rowStart, list: list.slice(0, n) };
    return this.runs;
  }

  /**
   * Build the blit caches now (opaqueMasked, else the alpha runs), so that the
   * first blits of this surface and of its fresh copies do not (preload only).
   */
  prepareBlit(): void {
    if (this.opaqueMasked() === null && this.kind === 'alpha') {
      this.runsSeen = this.ver;
      this.alphaRuns();
    }
  }

  /** The one pixel value of a surface whose pixels are all equal (e.g. a filled flash), else null. Cached per version. */
  solidPixel(): number | null {
    if (this.solidVer !== this.ver) {
      this.solidVer = this.ver;
      const p = this.px;
      const v = p.length > 0 ? p[0] : 0;
      let all = p.length > 0;
      for (let i = 1; all && i < p.length; i++) if (p[i] !== v) all = false;
      this.solidPx = all ? v : null;
    }
    return this.solidPx;
  }
}

const RUN_OPAQUE = 1;
const RUN_BLEND = 2;

/** Per-row pixel runs of an 'alpha' surface: list holds [x0, x1, kind] triples; row y uses list[rowStart[y] .. rowStart[y+1]). */
export interface AlphaRuns {
  readonly rowStart: Int32Array;
  readonly list: Int32Array;
}

/**
 * Surface-alpha blend of one XRGB pixel: d + ((s-d)*a >> 8) per channel, the
 * destination's top byte kept (the generic loop of blitSdl). The fast paths
 * below compute the same values (PLAN.md rule 9).
 */
function blitSurfaceAlpha(s: Uint32Array, d: Uint32Array, sw: number, dw: number, sx: number, sy: number, dx: number, dy: number, w: number, h: number, a: number, solid: number | null): void {
  if (solid !== null && a === 128) {
    // floor((s+d)/2) per channel with the source halves as constants (see the a === 128 path below).
    const sHalf = (solid & 0xfefefe) >>> 1;
    const sLow = solid & 0x010101;
    for (let row = 0; row < h; row++) {
      let di = (dy + row) * dw + dx;
      for (const end = di + w; di < end; di++) {
        const dp = d[di];
        d[di] = ((dp & 0xff000000) | (((dp & 0xfefefe) >>> 1) + sHalf + (dp & sLow))) >>> 0;
      }
    }
    return;
  }
  if (solid !== null) {
    // One source colour: per-channel tables over the 256 destination values.
    const tr = new Uint32Array(256);
    const tg = new Uint32Array(256);
    const tb = new Uint32Array(256);
    const sr = (solid >>> 16) & 255;
    const sg = (solid >>> 8) & 255;
    const sb = solid & 255;
    for (let v = 0; v < 256; v++) {
      tr[v] = (v + (((sr - v) * a) >> 8)) << 16;
      tg[v] = (v + (((sg - v) * a) >> 8)) << 8;
      tb[v] = v + (((sb - v) * a) >> 8);
    }
    for (let row = 0; row < h; row++) {
      let di = (dy + row) * dw + dx;
      for (const end = di + w; di < end; di++) {
        const dp = d[di];
        d[di] = ((dp & 0xff000000) | tr[(dp >>> 16) & 255] | tg[(dp >>> 8) & 255] | tb[dp & 255]) >>> 0;
      }
    }
    return;
  }
  if (a === 128) {
    // d + ((s-d)*128 >> 8) = floor((s+d)/2) per channel, computed on all three at once.
    for (let row = 0; row < h; row++) {
      let si = (sy + row) * sw + sx;
      let di = (dy + row) * dw + dx;
      for (const end = si + w; si < end; si++, di++) {
        const sp = s[si];
        const dp = d[di];
        d[di] = ((dp & 0xff000000) | (((sp & 0xfefefe) >>> 1) + ((dp & 0xfefefe) >>> 1) + (sp & dp & 0x010101))) >>> 0;
      }
    }
    return;
  }
  for (let row = 0; row < h; row++) {
    let si = (sy + row) * sw + sx;
    let di = (dy + row) * dw + dx;
    for (const end = si + w; si < end; si++, di++) {
      const sp = s[si];
      const dp = d[di];
      const dr = (dp >>> 16) & 255;
      const dg = (dp >>> 8) & 255;
      const db = dp & 255;
      const r = dr + (((((sp >>> 16) & 255) - dr) * a) >> 8);
      const g = dg + (((((sp >>> 8) & 255) - dg) * a) >> 8);
      const b = db + ((((sp & 255) - db) * a) >> 8);
      d[di] = ((dp & 0xff000000) | (r << 16) | (g << 8) | b) >>> 0;
    }
  }
}

/** SDL_BlitSurface onto a destination without an alpha mask (XRGB). */
function blitSdl(src: Surface, dst: Surface, sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
  const s = src.px;
  const d = dst.px;
  const sw = src.w;
  const dw = dst.w;
  if (src.kind === 'opaque' && src.surfaceAlpha !== null && src.surfaceAlpha !== 255) {
    // BlitRGBtoRGBSurfaceAlpha(128)MMX (SDL_blit_A.c:228-330, 2768-2779):
    // d + ((s-d)*a >> 8) per channel; alpha 128 = floor((s+d)/2), the same values.
    // SDL_CalculateBlit (SDL_blit.c:297): alpha 255 without Amask is a plain copy.
    const a = src.surfaceAlpha;
    if (a === 0) return;
    // A solid source is checked over the whole surface (cached), so a clipped blit uses the tables too.
    blitSurfaceAlpha(s, d, sw, dw, sx, sy, dx, dy, w, h, a, src.solidPixel());
    return;
  }
  if (src.kind === 'key' && src.surfaceAlpha !== null) throw new Error('colorkey + surface alpha is not modelled');
  // The kind is checked once per blit, not per pixel (performance; same output).
  const rows = src.kind === 'opaque' ? s : src.opaqueMasked();
  if (rows) {
    // An opaque source, or an alpha source with alpha 255 everywhere: row copies.
    for (let row = 0; row < h; row++) {
      const si = (sy + row) * sw + sx;
      d.set(rows.subarray(si, si + w), (dy + row) * dw + dx);
    }
    return;
  }
  if (src.kind === 'key') {
    for (let row = 0; row < h; row++) {
      let si = (sy + row) * sw + sx;
      let di = (dy + row) * dw + dx;
      for (const end = si + w; si < end; si++, di++) {
        const sp = s[si];
        if (sp >>> 24 !== 0) d[di] = sp & 0x00ffffff; // colorkey skip
      }
    }
    return;
  }
  const runs = src.alphaRuns();
  if (runs) {
    // The same per-pixel rule as the loop below, run by run (performance; same output).
    const { rowStart, list } = runs;
    const xEnd = sx + w;
    for (let row = 0; row < h; row++) {
      const y = sy + row;
      const so = y * sw;
      const doff = (dy + row) * dw + dx - sx;
      for (let k = rowStart[y], kEnd = rowStart[y + 1]; k < kEnd; k += 3) {
        const x0 = list[k] > sx ? list[k] : sx;
        const x1 = list[k + 1] < xEnd ? list[k + 1] : xEnd;
        if (x0 >= x1) continue;
        let si = so + x0;
        let di = doff + x0;
        const end = so + x1;
        if (list[k + 2] === RUN_OPAQUE) {
          for (; si < end; si++, di++) d[di] = s[si] & 0x00ffffff;
        } else {
          for (; si < end; si++, di++) {
            const sp = s[si];
            const a = sp >>> 24;
            const dp = d[di];
            const dr = (dp >>> 16) & 255;
            const dg = (dp >>> 8) & 255;
            const db = dp & 255;
            const r = dr + (((((sp >>> 16) & 255) - dr) * a) >> 8);
            const g = dg + (((((sp >>> 8) & 255) - dg) * a) >> 8);
            const b = db + ((((sp & 255) - db) * a) >> 8);
            d[di] = ((dp & 0xff000000) | (r << 16) | (g << 8) | b) >>> 0;
          }
        }
      }
    }
    return;
  }
  for (let row = 0; row < h; row++) {
    let si = (sy + row) * sw + sx;
    let di = (dy + row) * dw + dx;
    for (const end = si + w; si < end; si++, di++) {
      const sp = s[si];
      const a = sp >>> 24;
      if (a === 255) {
        d[di] = sp & 0x00ffffff;
      } else if (a !== 0) { // alpha 0: skip
        // BlitRGBtoRGBPixelAlphaMMX (SDL_blit_A.c:364-436): d + ((s-d)*a >> 8).
        const dp = d[di];
        const dr = (dp >>> 16) & 255;
        const dg = (dp >>> 8) & 255;
        const db = dp & 255;
        const r = dr + (((((sp >>> 16) & 255) - dr) * a) >> 8);
        const g = dg + (((((sp >>> 8) & 255) - dg) * a) >> 8);
        const b = db + ((((sp & 255) - db) * a) >> 8);
        d[di] = ((dp & 0xff000000) | (r << 16) | (g << 8) | b) >>> 0;
      }
    }
  }
}

/**
 * pygame_AlphaBlit onto an ARGB + SRCALPHA destination (alphablit.c:149-156,
 * surface.h:276,290-306). Source alpha: per-pixel for 'alpha', key → 0 else
 * surface alpha 255 for 'key', 255 for 'opaque'.
 */
function blitPygameAlpha(src: Surface, dst: Surface, sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
  const s = src.px;
  const d = dst.px;
  for (let row = 0; row < h; row++) {
    let si = (sy + row) * src.w + sx;
    let di = (dy + row) * dst.w + dx;
    for (let i = 0; i < w; i++, si++, di++) {
      const sp = s[si];
      const sR = (sp >>> 16) & 255;
      const sG = (sp >>> 8) & 255;
      const sB = sp & 255;
      let sA: number;
      if (src.kind === 'alpha') sA = sp >>> 24;
      else if (src.kind === 'key') sA = (sp >>> 24) === 0 ? 0 : 255;
      else sA = 255;
      const dp = d[di];
      let dR = (dp >>> 16) & 255;
      let dG = (dp >>> 8) & 255;
      let dB = dp & 255;
      let dA = dp >>> 24;
      if (dA) {
        dR = (((sR - dR) * sA + sR) >> 8) + dR;
        dG = (((sG - dG) * sA + sG) >> 8) + dG;
        dB = (((sB - dB) * sA + sB) >> 8) + dB;
        dA = sA + dA - Math.trunc((sA * dA) / 255);
      } else {
        dR = sR;
        dG = sG;
        dB = sB;
        dA = sA;
      }
      d[di] = ((dA << 24) | (dR << 16) | (dG << 8) | dB) >>> 0;
    }
  }
}

/** transform.c:78-111 newsurf_fromsurf: same format, colorkey and surface alpha. */
function newsurfFromsurf(src: Surface, w: number, h: number, px: Uint32Array): Surface {
  const out = new Surface(w, h, src.kind, px, src.colorkey);
  if (src.surfaceAlpha !== null) out.set_alpha(src.surfaceAlpha, src.get_flags());
  return out;
}

/**
 * transform.scale(surf, (w, h)) — transform.c surf_scale + stretch() (351-475):
 * Bresenham nearest neighbour with doubled error terms.
 */
export function scale(src: Surface, size: readonly [number, number]): Surface {
  const dw = Math.trunc(size[0]);
  const dh = Math.trunc(size[1]);
  if (dw < 0 || dh < 0) throw new Error('ValueError: Cannot scale to negative size');
  if (dw === src.w * 2 && dh === src.h * 2) return scale2x(src); // the same pixels, faster
  const out = new Uint32Array(dw * dh);
  if (dw && dh) {
    const s = src.px;
    const dstwidth2 = dw << 1;
    const dstheight2 = dh << 1;
    const srcwidth2 = src.w << 1;
    const srcheight2 = src.h << 1;
    // The column walk is the same for every row: computed once (performance; same output).
    const cols = new Int32Array(dw);
    {
      let sp = 0;
      let wErr = srcwidth2 - dstwidth2;
      for (let loopw = 0; loopw < dw; ++loopw) {
        cols[loopw] = sp;
        while (wErr >= 0) {
          ++sp;
          wErr -= dstwidth2;
        }
        wErr += srcwidth2;
      }
    }
    let hErr = srcheight2 - dstheight2;
    let srcrow = 0;
    let o = 0;
    for (let looph = 0; looph < dh; ++looph) {
      for (let loopw = 0; loopw < dw; ++loopw) out[o++] = s[srcrow + cols[loopw]];
      while (hErr >= 0) {
        srcrow += src.w;
        hErr -= dstheight2;
      }
      hErr += srcheight2;
    }
  }
  return newsurfFromsurf(src, dw, dh, out);
}

/** transform.scale(img, (2w, 2h)): stretch() at exactly 2x duplicates each pixel 2×2. */
export function scale2x(src: Surface): Surface {
  const w = src.w * 2;
  const h = src.h * 2;
  const out = new Uint32Array(w * h);
  for (let y = 0; y < src.h; y++) {
    const row = y * 2 * w;
    for (let x = 0; x < src.w; x++) {
      const p = src.px[y * src.w + x];
      const o = row + x * 2;
      out[o] = p;
      out[o + 1] = p;
      out[o + w] = p;
      out[o + w + 1] = p;
    }
  }
  return newsurfFromsurf(src, w, h, out);
}

/** transform.c:113-230 rotate90 (angle a multiple of 90). */
function rotate90(src: Surface, angle: number): Surface {
  let numturns = Math.trunc(angle / 90) % 4;
  if (numturns < 0) numturns = 4 + numturns;
  const { w, h } = src;
  const odd = numturns % 2 === 1;
  const dw = odd ? h : w;
  const dh = odd ? w : h;
  const out = new Uint32Array(dw * dh);
  const s = src.px;
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let sxx: number;
      let syy: number;
      if (numturns === 0) { sxx = x; syy = y; }
      else if (numturns === 1) { sxx = w - 1 - y; syy = x; }
      else if (numturns === 2) { sxx = w - 1 - x; syy = h - 1 - y; }
      else { sxx = y; syy = h - 1 - x; }
      out[y * dw + x] = s[syy * w + sxx];
    }
  }
  return newsurfFromsurf(src, dw, dh, out);
}

const ROT = new Map<number, readonly [number, number]>(ROTATE.map(([a, , s, c]) => [a, [s, c]]));

/**
 * transform.rotate(surf, angle) — transform.c:595-692 surf_rotate + rotate() (236-349).
 * The angle is a C float. sin/cos of the game's angles (359, 181, 271) come from the
 * oracle table (msvcr90, FINDINGS.md "C runtime"); other angles use V8 (tests only).
 */
export function rotate(src: Surface, angleIn: number): Surface {
  const angle = Math.fround(angleIn);
  if (angle % 90 === 0) return rotate90(src, Math.trunc(angle)); // !fmod(angle, 90)
  const radangle = angle * 0.01745329251994329;
  const t = ROT.get(angle);
  const sangle = t ? t[0] : Math.sin(radangle);
  const cangle = t ? t[1] : Math.cos(radangle);

  const x = src.w;
  const y = src.h;
  const cx = cangle * x;
  const cy = cangle * y;
  const sx = sangle * x;
  const sy = sangle * y;
  const nxmax = Math.trunc(Math.max(Math.abs(cx + sy), Math.abs(cx - sy), Math.abs(-cx + sy), Math.abs(-cx - sy)));
  const nymax = Math.trunc(Math.max(Math.abs(sx + cy), Math.abs(sx - cy), Math.abs(-sx + cy), Math.abs(-sx - cy)));

  // Background: the colorkey, else the top-left pixel with the alpha bits cleared.
  let bgcolor: number;
  if (src.kind === 'key') bgcolor = (src.colorkey as number) >>> 0; // key pixels carry alpha byte 0
  else if (src.kind === 'alpha') bgcolor = (src.px[0] & 0x00ffffff) >>> 0;
  else bgcolor = src.px[0];

  const dw = nxmax;
  const dh = nymax;
  const out = new Uint32Array(dw * dh);
  const s = src.px;
  const ccy = Math.trunc(dh / 2);
  const xd = (src.w - dw) << 15;
  const yd = (src.h - dh) << 15;
  const isin = Math.trunc(sangle * 65536);
  const icos = Math.trunc(cangle * 65536);
  const ax = ((dw << 15) - Math.trunc(cangle * ((dw - 1) << 15))) | 0;
  const ay = ((dh << 15) - Math.trunc(sangle * ((dw - 1) << 15))) | 0; // sic: dst->w (transform.c)
  const xmaxval = (src.w << 16) - 1;
  const ymaxval = (src.h << 16) - 1;
  let o = 0;
  for (let yy = 0; yy < dh; yy++) {
    let dx = (ax + Math.imul(isin, ccy - yy) + xd) | 0;
    let dy = (ay - Math.imul(icos, ccy - yy) + yd) | 0;
    // Performance (same output): dx and dy move linearly with xx, so the pixels
    // inside the source form one interval [lo, hi) of the row. Used only when the
    // row's sums cannot wrap in 32 bits (then `| 0` changes nothing).
    if (Math.abs(dx) + Math.abs(icos) * dw < 0x7fffffff && Math.abs(dy) + Math.abs(isin) * dw < 0x7fffffff) {
      const [lo, hi] = insideSpan(dx, dy, icos, isin, xmaxval, ymaxval, dw);
      out.fill(bgcolor, o, o + lo);
      dx += icos * lo;
      dy += isin * lo;
      for (let xx = lo; xx < hi; xx++, dx += icos, dy += isin) out[o + xx] = s[(dy >> 16) * src.w + (dx >> 16)];
      out.fill(bgcolor, o + hi, o + dw);
      o += dw;
      continue;
    }
    for (let xx = 0; xx < dw; xx++) {
      if (dx < 0 || dy < 0 || dx > xmaxval || dy > ymaxval) out[o++] = bgcolor;
      else out[o++] = s[(dy >> 16) * src.w + (dx >> 16)];
      dx = (dx + icos) | 0;
      dy = (dy + isin) | 0;
    }
  }
  return newsurfFromsurf(src, dw, dh, out);
}

/**
 * The interval [lo, hi) of xx in [0, n) with 0 <= x0 + cx*xx <= xmax and
 * 0 <= y0 + cy*xx <= ymax (exact integers; empty → lo === hi).
 */
function insideSpan(x0: number, y0: number, cx: number, cy: number, xmax: number, ymax: number, n: number): [number, number] {
  let lo = 0;
  let hi = n;
  for (const [v0, c, m] of [[x0, cx, xmax], [y0, cy, ymax]]) {
    if (c === 0) {
      if (v0 < 0 || v0 > m) return [0, 0];
    } else if (c > 0) {
      lo = Math.max(lo, Math.ceil(-v0 / c));
      hi = Math.min(hi, Math.floor((m - v0) / c) + 1);
    } else {
      lo = Math.max(lo, Math.ceil((m - v0) / c));
      hi = Math.min(hi, Math.floor(-v0 / c) + 1);
    }
  }
  if (hi <= lo) return [0, 0];
  // Exact checks at both ends (the divisions above are of integers below 2^31).
  const inside = (xx: number): boolean => {
    const x = x0 + cx * xx;
    const y = y0 + cy * xx;
    return x >= 0 && y >= 0 && x <= xmax && y <= ymax;
  };
  while (lo < hi && !inside(lo)) lo++;
  while (lo > 0 && inside(lo - 1)) lo--;
  while (hi > lo && !inside(hi - 1)) hi--;
  while (hi < n && inside(hi)) hi++;
  return [lo, hi];
}

/** transform.flip(img, xbool, ybool). */
export function flip(src: Surface, xflip: boolean | number, yflip: boolean | number): Surface {
  const { w, h } = src;
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = yflip ? h - 1 - y : y;
    for (let x = 0; x < w; x++) {
      const sx = xflip ? w - 1 - x : x;
      out[y * w + x] = src.px[sy * w + sx];
    }
  }
  return newsurfFromsurf(src, w, h, out);
}

/** A 'key' copy of an opaque surface: set_colorkey((r,g,b)) as a new surface (tests). */
export function withColorkey(src: Surface, rgb: readonly number[]): Surface {
  if (src.kind !== 'opaque') throw new Error('withColorkey: opaque surfaces only');
  const key = ((rgb[0] << 16) | (rgb[1] << 8) | rgb[2]) >>> 0;
  const px = new Uint32Array(src.px.length);
  for (let i = 0; i < px.length; i++) {
    const rgbv = src.px[i] & 0x00ffffff;
    px[i] = rgbv === key ? rgbv : (0xff000000 | rgbv) >>> 0;
  }
  return new Surface(src.w, src.h, 'key', px, key);
}

/** pygame.image.tostring(surf, 'RGB'). */
export function toRGB(s: Surface): Uint8Array {
  const out = new Uint8Array(s.w * s.h * 3);
  for (let i = 0, o = 0; i < s.px.length; i++, o += 3) {
    const p = s.px[i];
    out[o] = (p >>> 16) & 255;
    out[o + 1] = (p >>> 8) & 255;
    out[o + 2] = p & 255;
  }
  return out;
}

/** pygame.image.tostring(surf, 'RGBA'): no Amask → 255; colorkey → 0 on key pixels (image.c). */
export function toRGBA(s: Surface): Uint8Array {
  const out = new Uint8Array(s.w * s.h * 4);
  for (let i = 0, o = 0; i < s.px.length; i++, o += 4) {
    const p = s.px[i];
    out[o] = (p >>> 16) & 255;
    out[o + 1] = (p >>> 8) & 255;
    out[o + 2] = p & 255;
    out[o + 3] = s.kind === 'opaque' ? 255 : p >>> 24;
  }
  return out;
}

/** Build a surface from RGBA bytes (as stored in the text atlas / fixtures). */
export function fromRGBA(w: number, h: number, rgba: Uint8Array, kind: SurfaceKind, colorkey: number | null = null): Surface {
  const px = new Uint32Array(w * h);
  for (let i = 0, o = 0; i < px.length; i++, o += 4) {
    px[i] = ((rgba[o + 3] << 24) | (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2]) >>> 0;
  }
  return new Surface(w, h, kind, px, colorkey);
}

/**
 * `surface.get_at(pos) == (r, g, b)`: pygame 1.9.1 Color compares all 4 bytes and a
 * 3-tuple gets alpha 255 (color.c:1740-1766, base.c:386).
 */
export function colorEq(c: readonly number[], rgb: readonly [number, number, number]): boolean {
  return c[0] === rgb[0] && c[1] === rgb[1] && c[2] === rgb[2] && c[3] === 255;
}
