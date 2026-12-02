import { describe, expect, it } from 'vitest';
import { flip, rotate, scale, Surface, toRGBA, withColorkey } from '../../src/engine/surface.ts';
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
