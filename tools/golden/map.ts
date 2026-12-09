// ASCII map of a level (one char per 32 px tile). Usage: tools/golden/run.sh tools/golden/map.ts <lvl>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConvertAlpha } from '../../src/engine/image.ts';
import { CONTENT } from '../../tests/helpers/fixtures.ts';
const C: Record<string, string> = {
  '0,0,0': '#', '255,200,0': '=', '0,0,255': 'L', '0,255,255': 'S', '255,0,255': 'H', '211,0,211': 'B',
  '255,0,0': '|', '255,28,28': '|', '255,56,56': '|', '255,0,50': '-', '255,84,84': '-', '255,112,112': '-',
  '255,255,0': 'o', '178,0,255': 'd', '127,106,0': 'T', '0,127,14': 'h', '128,128,128': ' ', '0,255,0': 'F',
  '200,200,200': '^', '0,200,0': 's', '171,54,37': '$', '75,200,250': 'f', '75,200,230': 'g', '255,155,255': 'P',
};
const lvl = Number(process.argv[2]);
const img = loadConvertAlpha(new Uint8Array(readFileSync(join(CONTENT, `lvl${lvl}.png`))));
const rows: string[] = [];
for (let y = 0; y < img.h; y++) {
  let s = '';
  for (let x = 0; x < img.w; x++) {
    const p = img.px[y * img.w + x];
    const a = p >>> 24;
    const k = `${(p >>> 16) & 255},${(p >>> 8) & 255},${p & 255}`;
    s += a === 255 ? C[k] ?? '?' : '.';
  }
  rows.push(s);
}
let ruler = '';
for (let x = 0; x < img.w; x++) ruler += x % 10 === 0 ? String((x / 10) % 10) : ' ';
console.log(`lvl ${lvl} ${img.w}x${img.h}  (# ground, = air platform, | vert mover, - horiz mover, ^ spikes, s spring, o coin, d droplet, $ sushi, L leggy, S smiley, H shooty, B birdie, T lamp, h hydrant, P pole, f/g frog, F finish)`);
console.log(ruler);
for (const r of rows) console.log(r);
