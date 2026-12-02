import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AtlasJson } from '../../src/engine/font.ts';
import { toRGBA } from '../../src/engine/surface.ts';
import { loadAtlas } from '../helpers/assets.ts';
import { CONTENT, fixture, sha1, sha16 } from '../helpers/fixtures.ts';

const json = JSON.parse(readFileSync(join(CONTENT, 'text', 'atlas.json'), 'utf8')) as AtlasJson;

describe('text atlas (bake_text.py + pack_atlas.py)', () => {
  const atlas = loadAtlas();
  it(`all ${json.entries.length} baked entries round-trip to their oracle hash`, () => {
    expect(json.entries.length).toBe(147);
    for (const e of json.entries) {
      const s = atlas.baked(e.size, e.text, e.aa, e.fg, e.bg)!;
      expect(`${e.text}:${sha1(toRGBA(s))}`).toBe(`${e.text}:${e.sha1}`);
    }
  });
  it('font heights (bake_text.py metrics)', () => {
    const h: Record<number, number> = { 6: 7, 7: 8, 8: 9, 10: 11, 12: 13, 14: 15, 16: 17, 20: 21, 24: 25, 32: 33, 36: 37, 78: 79 };
    for (const [size, height] of Object.entries(h)) expect(atlas.height(Number(size))).toBe(height);
  });
});

describe('SDL_ttf 2.0.9 glyph composition (PLAN.md Appendix B gate)', () => {
  const atlas = loadAtlas();
  it(`equals the oracle render of every static string (${json.entries.length})`, () => {
    const bad: string[] = [];
    for (const e of json.entries) {
      const c = atlas.compose(e.size, e.text, e.aa, e.fg, e.bg);
      const ok = c.w === e.w && c.h === e.h && c.kind === e.mode && sha1(toRGBA(c)) === e.sha1;
      if (!ok) bad.push(`${e.size} ${JSON.stringify(e.text)} ${e.mode}`);
    }
    expect(bad).toEqual([]);
  });
  it('equals the oracle render of the dynamic battery', () => {
    const bat = fixture<{ families: { size: number; fg: number[]; bg: number[] | null; where: string }[]; strings: [number, string, number, number, string][] }>('text-battery.json');
    expect(bat.strings.length).toBe(23877);
    const bad: string[] = [];
    for (const [fi, t, w, h, hash] of bat.strings) {
      const f = bat.families[fi];
      const c = atlas.compose(f.size, t, 1, f.fg, f.bg);
      if (c.w !== w || c.h !== h || sha16(toRGBA(c)) !== hash) bad.push(`${f.where} ${JSON.stringify(t)}`);
    }
    expect(bad.slice(0, 20)).toEqual([]);
    expect(bad.length).toBe(0);
  });
  it('Font.render uses the bake first and caches compositions', () => {
    const a = atlas.get(16, '~3', 1, [236, 240, 241], null);
    expect(atlas.get(16, '~3', 1, [236, 240, 241], null)).toBe(a);
    expect(atlas.get(16, '', 1, [236, 240, 241], null)).toBe(atlas.baked(16, '', 1, [236, 240, 241], null));
  });
});
