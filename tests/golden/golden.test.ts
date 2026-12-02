// Golden parity: every recorded oracle run (tests/fixtures/golden/<name>/) against
// the headless port: every flip hash, every audio call, end state, vtime, final save.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GOLDEN_DIR, goldenNames, loadScenario, runScenario } from './runner.ts';

const lines = (p: string): string[] => readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);

describe('golden: oracle runs', () => {
  for (const name of goldenNames()) {
    it(name, () => {
      const dir = join(GOLDEN_DIR, name);
      const end = JSON.parse(readFileSync(join(dir, 'end.json'), 'utf8')) as { end: string; flips: number; save_end: string | null; vtime_end: number };
      const r = runScenario(loadScenario(name));
      if (r.error) console.error(r.error);
      const want = lines(join(dir, 'frames.txt'));
      // First mismatch, for a readable failure.
      const n = Math.min(want.length, r.frames.length);
      let first = -1;
      for (let i = 0; i < n && first < 0; i++) if (want[i] !== r.frames[i]) first = i;
      expect(first, `first differing flip: ${first >= 0 ? `${want[first]} vs ${r.frames[first]}` : ''}`).toBe(-1);
      expect(r.frames.length).toBe(want.length);
      expect(r.audio).toEqual(lines(join(dir, 'audio.txt')));
      expect(r.end).toBe(end.end);
      expect(r.frames.length).toBe(end.flips);
      expect(r.vtime).toBe(end.vtime_end);
      expect(r.save_end).toBe(end.save_end);
    });
  }
});
