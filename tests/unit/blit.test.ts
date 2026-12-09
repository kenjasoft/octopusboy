import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { RLEACCEL, SRCALPHA, Surface, toRGB, toRGBA } from '../../src/engine/surface.ts';
import { loadAtlas, loadImage } from '../helpers/assets.ts';
import { fixture, sha1, sha16 } from '../helpers/fixtures.ts';

// Oracle battery pattern (tools/oracle/dump_fixtures.py): src (x,x,255-x[,a]), dst (y,y,255-y[,dA]).
function src(a: number): Surface {
  const px = new Uint32Array(65536);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) px[y * 256 + x] = ((a << 24) | (x << 16) | (x << 8) | (255 - x)) >>> 0;
  return new Surface(256, 256, 'alpha', px);
}
function srcOpaque(): Surface {
  const px = new Uint32Array(65536);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) px[y * 256 + x] = ((x << 16) | (x << 8) | (255 - x)) >>> 0;
  return new Surface(256, 256, 'opaque', px);
}
function dst(kind: 'opaque' | 'alpha', dA = 0): Surface {
  const px = new Uint32Array(65536);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) px[y * 256 + x] = (((kind === 'alpha' ? dA : 0) << 24) | (y << 16) | (y << 8) | (255 - y)) >>> 0;
  return new Surface(256, 256, kind, px);
}
const WHITE = [236, 240, 241];
const BLACK = [44, 62, 80];

describe('SDL per-pixel alpha blit onto XRGB (blend.json)', () => {
  it('oracle verified the formula for all alphas', () => {
    const b = fixture('blend.json');
    expect(b.formula_verified).toBe(true);
    expect(b.alphas_tested).toBe(256);
  });
  it('our blit equals d + ((s-d)*a >> 8), copy at 255, skip at 0, for all 256 alphas', () => {
    for (let a = 0; a < 256; a++) {
      const d = dst('opaque');
      d.blit(src(a), [0, 0]);
      const rgb = toRGB(d);
      const f = (s: number, dd: number) => (a === 0 ? dd : a === 255 ? s : dd + (((s - dd) * a) >> 8));
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const o = (y * 256 + x) * 3;
        if (rgb[o] !== f(x, y) || rgb[o + 1] !== f(x, y) || rgb[o + 2] !== f(255 - x, 255 - y)) throw new Error(`mismatch a=${a} x=${x} y=${y}`);
      }
    }
  });
});

describe('per-surface alpha XRGB → XRGB (surfalpha.json)', () => {
  const sa = fixture('surfalpha.json');
  it('oracle verified the formula for all alphas', () => {
    expect(sa.formula_verified).toBe(true);
  });
  it('every alpha 0..255 gives the oracle frame', () => {
    const s = srcOpaque();
    expect([s.get_flags(), s.get_alpha()]).toEqual(sa.flags.fresh.slice(0, 2));
    for (let a = 0; a < 256; a++) {
      s.set_alpha(a);
      const d = dst('opaque');
      d.blit(s, [0, 0]);
      expect(`${a}:${sha16(toRGB(d))}`).toBe(`${a}:${sa.hashes[a]}`);
      const fl = sa.flags[`after_set_alpha_${a}`];
      if (fl) expect([s.get_flags(), s.get_alpha()]).toEqual(fl);
    }
  });
  it('the cutscene fade sequence on one purple surface (cutscene.py:23-24,121)', () => {
    const s = new Surface(256, 256, 'opaque');
    s.fill([142, 68, 173]);
    for (const [a, h, flags, alpha] of sa.cutscene_seq as [number, string, number, number][]) {
      s.set_alpha(a);
      const d = dst('opaque');
      d.blit(s, [0, 0]);
      expect([a, sha16(toRGB(d)), s.get_flags(), s.get_alpha()]).toEqual([a, h, flags, alpha]);
    }
  });
  it('the solid-colour and alpha-128 fast paths equal the formula for every alpha, clipped too', () => {
    // Performance paths of blitSdl (PLAN.md rule 9): a filled source uses per-channel
    // tables, alpha 128 a 3-channel average; both must give d + ((s-d)*a >> 8).
    let x = 1;
    const rnd = (): number => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
    const base = new Uint32Array(40 * 30).map(() => rnd());
    const mixed = new Uint32Array(24 * 20).map(() => rnd() & 0xffffff);
    for (let a = 0; a < 256; a++) {
      for (const solid of [true, false]) {
        const s = new Surface(24, 20, 'opaque', solid ? new Uint32Array(24 * 20).fill(0x8e44ad) : mixed.slice());
        s.set_alpha(a);
        const d = new Surface(40, 30, 'opaque', base.slice());
        d.blit(s, [-3, 17]); // clipped on the left and at the bottom
        for (let y = 0; y < 30; y++) {
          for (let xx = 0; xx < 40; xx++) {
            const dp = base[y * 40 + xx];
            let want = dp;
            const sx = xx + 3;
            const sy = y - 17;
            if (a !== 0 && sx >= 0 && sx < 24 && sy >= 0 && sy < 20) {
              const sp = s.px[sy * 24 + sx];
              const ch = (k: number) => {
                const dc = (dp >>> k) & 255;
                return (dc + (((((sp >>> k) & 255) - dc) * a) >> 8)) << k;
              };
              want = a === 255 ? sp : ((dp & 0xff000000) | ch(16) | ch(8) | ch(0)) >>> 0;
            }
            if (d.px[y * 40 + xx] !== want) throw new Error(`a ${a} solid ${solid} at ${xx},${y}: ${d.px[y * 40 + xx].toString(16)} != ${want.toString(16)}`);
          }
        }
      }
    }
  });
  it('the per-row run path (from the 2nd blit) equals the per-pixel loop (1st blit), clipped too', () => {
    let x = 7;
    const rnd = (): number => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
    for (let t = 0; t < 40; t++) {
      const w = 1 + (rnd() % 70);
      const h = 1 + (rnd() % 50);
      // Runs of alpha 0, 255 and partial values, like the skylines and towers.
      const px = new Uint32Array(w * h);
      let a = 0;
      for (let i = 0; i < px.length; i++) {
        if (rnd() % 9 === 0) a = [0, 255, 1 + (rnd() % 254)][rnd() % 3];
        const aa = a > 0 && a < 255 ? 1 + (rnd() % 254) : a;
        px[i] = ((aa << 24) | (rnd() & 0xffffff)) >>> 0;
      }
      const src = new Surface(w, h, 'alpha', px);
      const base = new Uint32Array(80 * 60).map(() => rnd() & 0xffffff);
      for (const pos of [[0, 0], [-5, 3], [40, 30], [75, -10], [-70, -49], [79, 59]] as [number, number][]) {
        const first = new Surface(80, 60, 'opaque', base.slice());
        const second = new Surface(80, 60, 'opaque', base.slice());
        const plain = new Surface(w, h, 'alpha', px.slice()); // no caches: its first blit is the per-pixel loop
        first.blit(plain, pos);
        second.blit(src, pos); // seen once ...
        second.px.set(base);
        second.blit(src, pos); // ... now from the run cache
        expect(src.alphaRuns(), 'runs built').not.toBeNull();
        expect(second.px).toEqual(first.px);
        const copy = src.freshCopy(); // shares the runs
        const third = new Surface(80, 60, 'opaque', base.slice());
        third.blit(copy, pos);
        expect(third.px).toEqual(first.px);
      }
    }
  });

  it('set_alpha clamps and truncates; None clears SRCALPHA', () => {
    const s = new Surface(4, 4, 'opaque');
    for (const [r, alpha, flags] of sa.clamp as [string, number | null, number][]) {
      s.set_alpha(r === 'None' ? null : Number(r));
      expect([r, s.get_alpha(), s.get_flags()]).toEqual([r, alpha, flags]);
    }
  });
});

describe('Surface defaults (defaults.json)', () => {
  const d = fixture('defaults.json');
  it('pygame.Surface((w,h)) is XRGB, flags 0, no alpha, zero pixels', () => {
    const s = new Surface(33, 7, 'opaque');
    expect([s.get_flags(), s.get_alpha()]).toEqual([d.surface.flags, d.surface.alpha]);
    expect(d.surface.all_zero).toBe(true);
    expect(s.px.every((p) => (p & 0xffffff) === 0)).toBe(true);
    expect(d.display.bitsize).toBe(32);
    expect(d.display.masks.slice(0, 3)).toEqual([0xff0000, 0xff00, 0xff]);
  });
  it('screen.set_alpha(255, RLEACCEL) and the 128 flash surfaces', () => {
    const screen = new Surface(640, 480, 'opaque');
    expect(screen.get_flags()).toBe(d.display.flags);
    screen.set_alpha(255, RLEACCEL);
    expect([screen.get_flags(), screen.get_alpha()]).toEqual([d.display_after_set_alpha.flags, d.display_after_set_alpha.alpha]);
    const s = new Surface(33, 7, 'opaque');
    s.fill(WHITE);
    s.set_alpha(128);
    expect([s.get_flags(), s.get_alpha(), s.get_at(0, 0)]).toEqual([d.flash.flags, d.flash.alpha, d.flash.pixel]);
    expect(SRCALPHA).toBe(65536);
  });
});

describe('pygame_AlphaBlit onto ARGB+SRCALPHA (alphablit.json)', () => {
  const ab = fixture('alphablit.json');
  const atlas = loadAtlas();
  const text: Record<string, Surface> = {
    blended16: atlas.get(16, '                         move: arrow', 1, WHITE, null),
    blended24: atlas.get(24, 'YOU OPEN YOUR EYES', 1, WHITE, null),
    partial7: atlas.get(7, ' Glistening tokens.', 1, BLACK, null),
    shaded20: atlas.get(20, 'help', 1, WHITE, BLACK),
    empty16: atlas.get(16, '', 1, WHITE, null),
    empty24: atlas.get(24, '', 1, WHITE, null),
  };
  it('atlas text equals the battery text, with the same flags', () => {
    for (const [k, s] of Object.entries(text)) {
      expect(`${k}:${sha1(toRGBA(s))}`).toBe(`${k}:${ab.text_rgba_sha1[k]}`);
      expect(`${k}:${s.get_flags()}`).toBe(`${k}:${ab.text_flags[k][0]}`);
    }
  });
  for (const dA of ab.dAs as number[]) {
    it(`per-pixel source, all 256 sA, dA=${dA}`, () => {
      const chain = createHash('sha1');
      for (let sA = 0; sA < 256; sA++) {
        const d = dst('alpha', dA);
        d.blit(src(sA), [0, 0]);
        chain.update(sha1(toRGBA(d)));
      }
      expect(chain.digest('hex')).toBe(ab.per_pixel[String(dA)]);
    });
    it(`texts, dA=${dA}`, () => {
      for (const [k, s] of Object.entries(text)) {
        const d = dst('alpha', dA);
        d.blit(s, [3, 5]);
        expect(`${k}_${dA}:${sha1(toRGBA(d))}`).toBe(`${k}_${dA}:${ab.text[`${k}_${dA}`]}`);
      }
    });
  }
  it('"YOU OPEN YOUR EYES" re-blitted 60 times onto start_cutscene3-4.png (cutscene.py:118-120)', () => {
    const img = loadImage('start_cutscene3-4.png');
    const ren = text.blended24;
    const out: string[] = [];
    for (let i = 0; i < 60; i++) {
      img.blit(ren, [320 - Math.floor(ren.w / 2), 2 * (atlas.height(24) + 3)]);
      out.push(sha16(toRGBA(img)));
    }
    expect(out).toEqual(ab.repeat_cutscene3_4);
  });
  it('GO / !! re-blitted 40 times onto pole2.png (sprites.py:1384-1388)', () => {
    const img = loadImage('pole2.png');
    const go = atlas.get(8, 'GO', 1, WHITE, null);
    const ex = atlas.get(8, '!!', 1, WHITE, null);
    const out: string[] = [];
    for (let i = 0; i < 40; i++) {
      img.blit(go, [9, 11]);
      img.blit(ex, [9, 19]);
      out.push(sha16(toRGBA(img)));
    }
    expect(out).toEqual(ab.repeat_pole2);
  });
});
