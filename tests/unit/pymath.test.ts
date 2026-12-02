import { describe, expect, it } from 'vitest';
import { pyDiv, pyFloatRepr, pyFmod, pyFormat, pyIndex, pyInt, pyMod } from '../../src/engine/pymath.ts';
import { fixture } from '../helpers/fixtures.ts';

const pm = fixture('pymath.json');

describe('pymath vs Python 2.7.6 (pymath.json)', () => {
  it(`int / and % (${pm.intdivmod.length} cases)`, () => {
    for (const [a, b, q, r] of pm.intdivmod as number[][]) {
      expect([a, b, pyDiv(a, b), pyMod(a, b)]).toEqual([a, b, q, r]);
    }
  });
  it('title background offset (-320/12) + f/12 % 640 (titlescreen.py:131-133)', () => {
    const got: number[] = [];
    for (let f = 0; f > -20000; f -= 2) got.push(pyDiv(-320, 12) + pyMod(pyDiv(f, 12), 640));
    expect(got).toEqual(pm.title_bg);
  });
  it('game background offsets (game.py:916-922)', () => {
    for (const [cx, f, a, b] of pm.game_bg as number[][]) {
      expect([cx, f, pyDiv(-cx, 12) + pyMod(pyDiv(f, 12), 640), pyMod(pyDiv(-cx, 3), 640)]).toEqual([cx, f, a, b]);
    }
  });
  it('HUD time strings "%02d" % t and ".%02d" % ((t % 1) * 100) (game.py:583-595)', () => {
    const { start, values } = pm.hud_time as { start: number; values: [string, string][] };
    for (let i = 0; i < values.length; i++) {
      const t = ((start + i) * 1.819) / 100.0;
      const got = [pyFormat('%02d', t), pyFormat('.%02d', pyFmod(t, 1) * 100)];
      if (got[0] !== values[i][0] || got[1] !== values[i][1]) expect({ rt: start + i, got }).toEqual({ rt: start + i, got: values[i] });
    }
  });
  it('stats time "%03dm %02ds" % (tt/60, tt % 60) (game.py:564-567)', () => {
    for (const [tr, s] of pm.stats_time as [number, string][]) {
      const tt = (tr * 1.819) / 100.0;
      const got = pyFormat('%03dm %02ds', tt / 60, pyFmod(tt, 60));
      if (got !== s) expect({ tr, got }).toEqual({ tr, got: s });
    }
  });
  it('subX1 / subX2 / menuY float accumulators (titlescreen.py:136-138)', () => {
    let s1 = 680, s2 = -150, my = 530;
    for (let k = 0; k < 600; k++) {
      if (s1 >= 329.0) s1 -= 1.35;
      if (s2 < 199.65) s2 += 1.35;
      if (my !== 400) my -= 0.5;
      expect([s1, s2, my]).toEqual([Number(pm.subX1[k]), Number(pm.subX2[k]), Number(pm.menuY[k])]);
    }
  });
  it('hitheight /= 5 on negative ints (game.py:845)', () => {
    for (const [v, q] of pm.hitheight_div5 as number[][]) expect(pyDiv(v, 5)).toBe(q);
  });
  it('int() of floats', () => {
    for (const [r, v] of pm.int_of_float as [string, number][]) expect(pyInt(Number(r))).toBe(v);
    expect(Object.is(pyInt(-0.3), 0)).toBe(true);
  });
});

describe('pyFormat / pyFmod / pyIndex / pyFloatRepr', () => {
  it('pads after the sign and truncates floats', () => {
    expect(pyFormat('%02d', -5)).toBe('-5');
    expect(pyFormat('%03d', -5)).toBe('-05');
    expect(pyFormat('%02d', -0.5)).toBe('00');
    expect(pyFormat('~%d', 3)).toBe('~3');
    expect(pyFormat('%d%%', 7)).toBe('7%');
    expect(pyFormat('lvl%d.png', 12)).toBe('lvl12.png');
    expect(() => pyFormat('%02d', 1, 2)).toThrow();
  });
  it('float % takes the divisor sign', () => {
    expect(pyFmod(-0.25, 1)).toBe(0.75);
    expect(Object.is(pyFmod(-2, 1), 0)).toBe(true);
    expect(pyFmod(61.5, 60)).toBe(1.5);
  });
  it('negative list index (skyline[-1])', () => {
    expect(pyIndex(['a', 'b', 'c'], -1)).toBe('c');
    expect(() => pyIndex(['a'], 1)).toThrow(/IndexError/);
  });
  it('repr of floats as the harness logs them', () => {
    expect(pyFloatRepr(0.3984375)).toBe('0.3984375');
    expect(pyFloatRepr(0.5)).toBe('0.5');
    expect(pyFloatRepr(1)).toBe('1.0');
  });
});
