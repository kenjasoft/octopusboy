// Write PNGs of port frames. Usage:
//   tools/golden/run.sh tools/golden/shot.ts <scenario name|file.json> <outdir> <flip|@vtime> ...
// "@vtime" takes the last flip at or before that vtime. Also prints flips/end.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from 'fast-png';
import { loadScenario, parseScenario, runScenario } from '../../tests/golden/runner.ts';
const [src, out, ...picks] = process.argv.slice(2);
const s = src.endsWith('.json') ? parseScenario(readFileSync(src, 'utf8')) : loadScenario(src);
mkdirSync(out, { recursive: true });
const flips = new Set(picks.filter((p) => !p.startsWith('@')).map(Number));
const times = picks.filter((p) => p.startsWith('@')).map((p) => Number(p.slice(1))).sort((a, b) => a - b);
let prev: { i: number; v: number; rgb: Uint8Array } | null = null;
const save = (i: number, v: number, rgb: Uint8Array, tag: string): void => {
  writeFileSync(join(out, `${tag}-${String(i).padStart(6, '0')}-v${v}.png`), encode({ width: 640, height: 480, data: rgb, channels: 3, depth: 8 }));
};
let cur: Uint8Array | null = null;
const r = runScenario(s, {
  onFrame: (_i, rgb) => {
    cur = rgb;
  },
  onFlip: (i, v) => {
    const rgb = cur!;
    while (times.length && v > times[0] && prev) {
      save(prev.i, prev.v, prev.rgb, 'at');
      times.shift();
    }
    if (flips.has(i)) save(i, v, rgb, 'f');
    prev = { i, v, rgb: rgb.slice() };
  },
  maxVtime: Number(process.env.MAXV ?? Infinity),
});
if (prev && times.length) save((prev as { i: number }).i, (prev as { v: number }).v, (prev as { rgb: Uint8Array }).rgb, 'at');
console.log(`flips ${r.frames.length} end ${r.end} vtime ${r.vtime} save ${r.save_end}`);
