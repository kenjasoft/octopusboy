import { describe, expect, it } from 'vitest';
import { Rect } from '../../src/engine/rect.ts';
import { Surface } from '../../src/engine/surface.ts';
import { fixture } from '../helpers/fixtures.ts';

type Case = { r: number[]; op: string; args?: any[]; out?: any; error?: string };
const rt = (r: Rect) => [r.x, r.y, r.w, r.h];

describe('Rect vs pygame 1.9.1 (rect.json)', () => {
  const { cases } = fixture<{ cases: Case[] }>('rect.json');
  it(`matches ${cases.length} cases`, () => {
    const seen = new Set<string>();
    for (const c of cases) {
      expect(c.error).toBeUndefined();
      const r = new Rect(c.r[0], c.r[1], c.r[2], c.r[3]);
      const a = c.args ?? [];
      let got: any;
      switch (c.op) {
        case 'move_ip': r.move_ip(a[0], a[1]); got = rt(r); break;
        case 'move': got = [...rt(r.move(a[0], a[1])), ...rt(r)]; break;
        case 'set': (r as any)[a[0]] = a[1]; got = rt(r); break;
        case 'set_tuple': (r as any)[a[0]] = [a[1][0], a[1][1]]; got = rt(r); break;
        case 'get': { const v = (r as any)[a[0]]; got = Array.isArray(v) ? [...v] : v; break; }
        case 'clamp_ip': r.clamp_ip(new Rect(a[0], a[1], a[2], a[3])); got = rt(r); break;
        case 'colliderect': got = r.colliderect(new Rect(a[0], a[1], a[2], a[3])); break;
        case 'collidepoint': got = r.collidepoint([a[0], a[1]]); break;
        case 'get_rect_topleft': got = rt(new Surface(c.r[2], c.r[3]).get_rect({ topleft: [a[0], a[1]] })); break;
        case 'get_rect_center': got = rt(new Surface(c.r[2], c.r[3]).get_rect({ center: [a[0], a[1]] })); break;
        case 'iadd': (r as any)[a[0]] += a[1]; got = rt(r); break;
        default: throw new Error(c.op);
      }
      seen.add(c.op);
      if (JSON.stringify(got) !== JSON.stringify(c.out)) expect({ c, got }).toEqual({ c, got: c.out });
    }
    expect(seen.size).toBe(11);
  });
});
