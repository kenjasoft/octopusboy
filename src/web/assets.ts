// Preloads every asset before the gate opens (PLAN.md Phase 5: no load hitches).
import { decode } from 'fast-png';
import { GlyphSet, TextAtlas, type AtlasJson, type GlyphsJson } from '../engine/font.ts';
import { loadConvertAlpha } from '../engine/image.ts';
import type { AssetSource } from '../engine/pg.ts';
import type { Surface } from '../engine/surface.ts';
import { OGG_FILES, PNG_FILES, WAV_FILES } from './filelist.ts';

export { OGG_FILES, PNG_FILES, WAV_FILES };

async function fetchBytes(base: string, name: string): Promise<Uint8Array> {
  const r = await fetch(base + name);
  if (!r.ok) throw new Error(`fetch ${name}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

export class BrowserAssets implements AssetSource {
  private constructor(
    private readonly files: Map<string, Uint8Array>,
    readonly atlas: TextAtlas,
    private readonly surfaces: Map<string, Surface>,
  ) {}

  static async load(base = './content/'): Promise<BrowserAssets> {
    const names = [...PNG_FILES, ...WAV_FILES, ...OGG_FILES];
    const [bytes, atlasJson, atlasPng, glyphsJson, glyphsPng] = await Promise.all([
      Promise.all(names.map((n) => fetchBytes(base, n))),
      fetch(base + 'text/atlas.json').then((r) => r.json() as Promise<AtlasJson>),
      fetchBytes(base, 'text/atlas.png'),
      fetch(base + 'text/glyphs.json').then((r) => r.json() as Promise<GlyphsJson>),
      fetchBytes(base, 'text/glyphs.png'),
    ]);
    const apng = decode(atlasPng);
    if (apng.channels !== 4 || apng.depth !== 8) throw new Error('atlas.png must be 8-bit RGBA');
    const gpng = decode(glyphsPng);
    if (gpng.channels !== 1 || gpng.depth !== 8) throw new Error('glyphs.png must be 8-bit grey');
    const files = new Map<string, Uint8Array>();
    names.forEach((n, i) => files.set(n, bytes[i]));
    // Decode every PNG now, before the gate opens, so no launch decodes in a frame.
    const surfaces = new Map<string, Surface>();
    for (const n of PNG_FILES) surfaces.set(n, loadConvertAlpha(files.get(n)!));
    const atlas = new TextAtlas(atlasJson, apng.data as Uint8Array, new GlyphSet(glyphsJson, gpng.data as Uint8Array));
    return new BrowserAssets(files, atlas, surfaces);
  }

  /** The shared decoded image (never modified; image.load hands out copies). A missing file throws. */
  decoded(name: string): Surface {
    const s = this.surfaces.get(name);
    if (!s) throw new Error(`No such file: ${name}`);
    return s;
  }

  /** A missing file throws, like a failed open (lvl16.png → Game falls back to level 1). */
  file(name: string): Uint8Array {
    const b = this.files.get(name);
    if (!b) throw new Error(`No such file: ${name}`);
    return b;
  }
}
