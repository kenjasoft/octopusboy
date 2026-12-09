import { describe, expect, it } from 'vitest';
import { flip, rotate, scale, Surface, toRGBA, withColorkey } from '../../src/engine/surface.ts';
import { ROTATE } from '../../src/engine/mathtable.ts';
import { loadImage } from '../helpers/assets.ts';
import { fixture, sha16 } from '../helpers/fixtures.ts';

type Chain = { kind: string; image: string; facing: string; mode: string; steps: [number, number, number, string][]; flags: number };
const SIZES: Record<string, [number, number]> = { leggy: [14, 17], smiley: [14, 14], shooty: [16, 15], birdie: [30, 14], boss: [20, 27] };
const ANG: Record<string, number> = { r359: 359, r181: 181, r271: 271, r359s: 359, boss: 359 };

describe('transform.rotate / transform.scale vs pygame 1.9.1 (rotscale.json)', () => {
  const { chains, singles } = fixture<{ chains: Chain[]; singles: any[][] }>('rotscale.json');
  for (const c of chains) {
    it(`EnemyDie chain ${c.kind} ${c.facing} ${c.mode} (sprites.py:842-925)`, () => {
      const left = loadImage(c.image);
      let img = c.facing === 'left' ? left : flip(left, 1, 0);
      const [w, h] = SIZES[c.kind];
      let factor = 1;
      const steps: [number, number, number, string][] = [];
      for (let t = c.mode === 'boss' ? 1 : 6; t < 46; t++) {
        if ((c.mode === 'r359' || c.mode === 'r181') && t > 36) break;
        img = rotate(img, ANG[c.mode]);
        if ((c.mode === 'r359s' || c.mode === 'boss') && t % 2 === 0) {
          factor += 1;
          img = scale(img, [w * factor, h * factor]);
        }
        steps.push([t, img.w, img.h, sha16(toRGBA(img))]);
      }
      expect(steps).toEqual(c.steps);
      expect(img.get_flags()).toBe(c.flags);
    });
  }
  it(`${singles.length} single rotations (game angles from the oracle table; 0/90/180/270/360 via rotate90; 1/45/-1 via V8)`, () => {
    const out: any[][] = [];
    for (const s of singles) {
      const [name, ang] = s as [string, number];
      if (name === 'colorkey10x7') {
        const base = new Surface(10, 7, 'opaque');
        base.fill([10, 20, 30]);
        base.fill([200, 100, 50], [2, 1, 5, 4]);
        const r = rotate(withColorkey(base, [10, 20, 30]), ang);
        const k = r.colorkey as number;
        out.push([name, ang, r.w, r.h, sha16(toRGBA(r)), [(k >> 16) & 255, (k >> 8) & 255, k & 255, 255]]);
      } else {
        const r = rotate(loadImage(name), ang);
        out.push([name, ang, r.w, r.h, sha16(toRGBA(r))]);
      }
    }
    expect(out).toEqual(singles);
  });
});

describe('rotate: the per-row interval path equals the per-pixel loop', () => {
  // The plain loop of transform.c rotate() (as in src/engine/surface.ts before the
  // interval fast path), with the same sin/cos inputs taken from rotate() itself.
  function plain(src: Surface, sangle: number, cangle: number, dw: number, dh: number): Uint32Array {
    const bg = src.kind === 'alpha' ? (src.px[0] & 0x00ffffff) >>> 0 : src.px[0];
    const out = new Uint32Array(dw * dh);
    const ccy = Math.trunc(dh / 2);
    const xd = (src.w - dw) << 15;
    const yd = (src.h - dh) << 15;
    const isin = Math.trunc(sangle * 65536);
    const icos = Math.trunc(cangle * 65536);
    const ax = ((dw << 15) - Math.trunc(cangle * ((dw - 1) << 15))) | 0;
    const ay = ((dh << 15) - Math.trunc(sangle * ((dw - 1) << 15))) | 0;
    const xmax = (src.w << 16) - 1;
    const ymax = (src.h << 16) - 1;
    let o = 0;
    for (let yy = 0; yy < dh; yy++) {
      let dx = (ax + Math.imul(isin, ccy - yy) + xd) | 0;
      let dy = (ay - Math.imul(icos, ccy - yy) + yd) | 0;
      for (let xx = 0; xx < dw; xx++) {
        out[o++] = dx < 0 || dy < 0 || dx > xmax || dy > ymax ? bg : src.px[(dy >> 16) * src.w + (dx >> 16)];
        dx = (dx + icos) | 0;
        dy = (dy + isin) | 0;
      }
    }
    return out;
  }

  it('on random sizes and angles, incl. 359/181/271 and large images', () => {
    let x = 3;
    const rnd = (): number => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
    const angles = [359, 181, 271, 1, 45, 89.5, 91, 135, 179, 200, 269, 300, 333.25, -17, 721];
    for (let t = 0; t < 60; t++) {
      const w = 1 + (rnd() % (t < 50 ? 90 : 700));
      const h = 1 + (rnd() % (t < 50 ? 90 : 700));
      const src = new Surface(w, h, 'alpha', new Uint32Array(w * h).map(() => rnd()));
      const angle = angles[t % angles.length];
      const got = rotate(src, angle);
      const f = Math.fround(angle);
      const rad = f * 0.01745329251994329;
      // The game angles take sin/cos from the oracle table, as rotate() does.
      const tab = ROTATE.find((r) => r[0] === f);
      const want = plain(src, tab ? tab[2] : Math.sin(rad), tab ? tab[3] : Math.cos(rad), got.w, got.h);
      expect(got.px, `${w}x${h} angle ${angle}`).toEqual(want);
    }
  });
});
