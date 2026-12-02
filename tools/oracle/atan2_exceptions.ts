// Oracle atan2 values where src/engine/pymathlib.ts atan2 differs (FINDINGS.md "atan2").
// Usage: node --experimental-strip-types tools/oracle/atan2_exceptions.ts oracle-out/math tests/fixtures/oracle/atan2-exceptions.json
// Input: atan2_grid.f64 / atan2_float.f64 from tools/oracle/atan2_raw.py.
// Output: {"grid": [[index, oracle hex bits], ...], "float": [...]}. The unit test puts
// these values in place and must then reproduce the oracle's full atan2 hashes in math.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { atan2 } from '../../src/engine/pymathlib.ts';

const [dir, out] = process.argv.slice(2);
const load = (n: string) => new Float64Array(new Uint8Array(readFileSync(join(dir, n))).buffer);
const grid = load('atan2_grid.f64');
const flt = load('atan2_float.f64');
const bits = (v: number) => Buffer.from(new Float64Array([v]).buffer).readBigUInt64LE().toString(16).padStart(16, '0');

const res: Record<string, [number, string][]> = { grid: [], float: [] };
for (let i = 0; i < grid.length; i++) {
  const y = Math.floor(i / 2001) - 1000;
  const x = (i % 2001) - 1000;
  if (atan2(y, x) !== grid[i]) res.grid.push([i, bits(grid[i])]);
}
let s = 2463534242;
const next = () => { s = (s ^ (s << 13)) >>> 0; s = (s ^ (s >>> 17)) >>> 0; s = (s ^ (s << 5)) >>> 0; return (s - 2 ** 31) / 2097152.0; };
for (let i = 0; i < flt.length; i++) {
  const x = next();
  const y = next();
  if (atan2(y, x) !== flt[i]) res.float.push([i, bits(flt[i])]);
}
writeFileSync(out, JSON.stringify({ note: 'oracle math.atan2 doubles (hex bits, little-endian value) where the engine differs; index into the math_battery.py grid (y outer) / float sequence', ...res }) + '\n');
console.log('grid', res.grid.length, 'float', res.float.length);
