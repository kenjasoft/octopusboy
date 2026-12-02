import { describe, expect, it } from 'vitest';
import { OrderedUpdates, Sprite } from '../../src/engine/sprite.ts';

describe('pygame 1.9.1 Sprite / OrderedUpdates', () => {
  it('adds through a nested groups tuple, in order, once per group', () => {
    const a = new OrderedUpdates(), b = new OrderedUpdates();
    const s1 = new Sprite([a, b]);         // Collidable.__init__(self, self.groups)
    const s2 = new Sprite([a, [b, a]]);
    expect(a.sprites()).toEqual([s1, s2]);
    expect(b.sprites()).toEqual([s1, s2]);
  });
  it('iterates over a snapshot', () => {
    const g = new OrderedUpdates();
    const s = [new Sprite([g]), new Sprite([g]), new Sprite([g])];
    const seen: Sprite[] = [];
    for (const x of g) { seen.push(x); x.kill(); }
    expect(seen).toEqual(s);
    expect(g.length).toBe(0);
    expect(g.nonzero()).toBe(false);
  });
  it('kill removes from every group; later adds append at the end', () => {
    const g = new OrderedUpdates(), h = new OrderedUpdates();
    const s1 = new Sprite([g, h]), s2 = new Sprite([g]);
    s1.kill();
    expect(g.sprites()).toEqual([s2]);
    expect(h.sprites()).toEqual([]);
    s1.add(g);
    expect(g.sprites()).toEqual([s2, s1]);
  });
});
