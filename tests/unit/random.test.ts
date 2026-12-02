import { describe, expect, it } from 'vitest';
import { PyRandom } from '../../src/engine/random.ts';
import { fixture } from '../helpers/fixtures.ts';

type Seed = { seed: string; out: number[]; random: string[] };
describe('PyRandom vs Python 2.7.6 random (rng.json)', () => {
  const { seeds, calls, picks } = fixture<{ seeds: Seed[]; calls: [string, number, number | null][]; picks: number[] }>('rng.json');
  for (const s of seeds) {
    it(`seed ${s.seed}: ${picks.length} mixed randint/randrange calls and random()`, () => {
      const r = new PyRandom(BigInt(s.seed));
      const out = picks.map((p) => {
        const [name, a, b] = calls[p];
        return name === 'randint' ? r.randint(a, b as number) : r.randrange(a);
      });
      expect(out).toEqual(s.out);
      r.seed(BigInt(s.seed));
      expect(Array.from({ length: s.random.length }, () => r.random())).toEqual(s.random.map(Number));
    });
  }
});
