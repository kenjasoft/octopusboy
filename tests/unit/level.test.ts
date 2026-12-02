import { describe, expect, it } from 'vitest';
import { PG, PygameError } from '../../src/engine/pg.ts';
import { NullMixer } from '../../src/engine/mixer.ts';
import { colorEq, type Surface } from '../../src/engine/surface.ts';
import { NodeAssets } from '../helpers/assets.ts';
import { fixture } from '../helpers/fixtures.ts';

// A test-only replay of level.py:7-77 (the Phase 3 port is src/game/level.ts) that
// records the constructor calls, like dump_fixtures.py does with the exe's level.pyc.
// It checks image loading, get_at and the Color == 3-tuple rule on every level map.
type Call = (string | number | boolean | number[])[];
function scan(pg: PG, lvl: number): { size: number[]; calls: Call[] } {
  const level: Surface = pg.image.load(`content/lvl${lvl}.png`).convert_alpha();
  const calls: Call[] = [];
  let sx = 0, sy = 0;
  const get_at = (dx: number, dy: number): number[] | null => {
    try { return level.get_at(sx + dx, sy + dy); } catch { return null; }
  };
  const ne = (c: number[] | null) => !(c !== null && colorEq(c, [0, 0, 0]));
  const is = (c: number[], r: number, g: number, b: number) => colorEq(c, [r, g, b]);
  for (let y = 0; y < level.get_height(); y++) {
    sy = y;
    for (let x = 0; x < level.get_width(); x++) {
      sx = x;
      const c = level.get_at(sx, sy);
      const X = sx * 32, Y = sy * 32;
      if (is(c, 0, 0, 0)) {
        let l = false, r = false;
        let tile = 'middle';
        if (ne(get_at(0, -1)) && sy !== 0) tile = 'top';
        if (ne(get_at(-1, 0))) l = true;
        if (ne(get_at(1, 0))) r = true;
        calls.push(['Platform', [X, Y], tile, l, r]);
      }
      if (is(c, 255, 200, 0)) calls.push(['AirPlatform', [X, Y]]);
      if (is(c, 0, 0, 255)) calls.push(['Enemy', [X, Y], 'leggy']);
      if (is(c, 0, 255, 255)) calls.push(['Enemy', [X, Y], 'smiley']);
      if (is(c, 255, 0, 255)) calls.push(['Enemy', [X, Y], 'shooty']);
      if (is(c, 211, 0, 211)) calls.push(['Enemy', [X - 13, Y + 4], 'birdie']);
      if (is(c, 255, 0, 0)) calls.push(['MovingPlatformVert', [X, Y], 1, 48]);
      if (is(c, 255, 28, 28)) calls.push(['MovingPlatformVert', [X, Y], 1, 48, 'right']);
      if (is(c, 255, 56, 56)) calls.push(['MovingPlatformVert', [X, Y], 1, 48, 'left']);
      if (is(c, 255, 0, 50)) calls.push(['MovingPlatformHoriz', [X, Y], 1, 48]);
      if (is(c, 255, 84, 84)) calls.push(['MovingPlatformHoriz', [X, Y], 1, 48, 'right']);
      if (is(c, 255, 112, 112)) calls.push(['MovingPlatformHoriz', [X, Y], 1, 48, 'left']);
      if (is(c, 255, 255, 0)) calls.push(['Coin', [X + 2, Y + 2]]);
      if (is(c, 178, 0, 255)) calls.push(['Droplet', [X + 1, Y + 2]]);
      if (is(c, 127, 106, 0)) calls.push(['Lamp', [X, Y - 82]]);
      if (is(c, 0, 127, 14)) calls.push(['Hydrant', [X, Y - 18]]);
      if (is(c, 128, 128, 128)) calls.push(['Tower', [X, Y]]);
      if (is(c, 0, 255, 0)) calls.push(['Finish', [X - 8, Y - 32]]);
      if (is(c, 200, 200, 200)) calls.push(['Spikes', [X, Y]]);
      if (is(c, 0, 200, 0)) calls.push(['Spring', [X, Y]]);
      if (is(c, 171, 54, 37)) calls.push(['Sushi', [X + 1, Y + 3]]);
      if (is(c, 75, 200, 250)) calls.push(['TipGuy', [X, Y], true]);
      if (is(c, 75, 200, 230)) calls.push(['TipGuy', [X, Y], false]);
      if (is(c, 255, 155, 255)) calls.push(['Pole', [X - 2, Y - 106]]);
    }
  }
  return { size: [level.get_width() * 32, level.get_height() * 32], calls };
}

describe("level maps: the constructor calls of the exe's level.pyc (levels.json)", () => {
  const { levels } = fixture<{ levels: { lvl: number; size?: number[]; calls?: Call[]; error?: string }[] }>('levels.json');
  const pg = new PG(new NodeAssets(), new NullMixer());
  for (const lv of levels) {
    it(`lvl${lv.lvl}`, () => {
      if (lv.error) {
        expect(() => scan(pg, lv.lvl)).toThrow(PygameError);
        return;
      }
      const got = scan(pg, lv.lvl);
      expect(got.size).toEqual(lv.size);
      expect(got.calls.length).toBe(lv.calls!.length);
      expect(got.calls).toEqual(lv.calls);
    });
  }
});
