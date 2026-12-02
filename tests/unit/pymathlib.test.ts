import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ROTATE, SINCOS } from '../../src/engine/mathtable.ts';
import { atan2, cos, pi, radians, sin } from '../../src/engine/pymathlib.ts';
import { fixture } from '../helpers/fixtures.ts';

// math_battery.py runs Python 2.7.6 with the native msvcr90 (FINDINGS.md "C runtime").
const m = fixture('math.json');

function fromHex(h: string): number {
  const mt = /^(-?)0x([01])\.([0-9a-f]+)p([+-]\d+)$/.exec(h);
  if (!mt) throw new Error(`bad hex float ${h}`);
  const mant = Number(`0x${mt[2]}${mt[3]}`) / 2 ** (4 * mt[3].length);
  const v = mant * 2 ** Number(mt[4]);
  return mt[1] ? -v : v;
}

const angOf = (a: number): number => Math.trunc(270.0 - (a * 180) / pi);

// The oracle values where the engine's atan2 differs (tools/oracle/atan2_exceptions.ts).
// Each test puts them in place: the full oracle hash then proves every other value equal.
const exc = fixture<{ grid: [number, string][]; float: [number, string][] }>('atan2-exceptions.json');
const excMap = (l: [number, string][]) => new Map(l.map(([i, h]) => [i, Buffer.from(h.padStart(16, '0'), 'hex').readDoubleBE(0)]));
const ulpDist = (a: number, b: number): number => {
  const f = new Float64Array([a, b]);
  const i = new BigInt64Array(f.buffer);
  return Number(i[0] - i[1]);
};

describe('math module vs the oracle (math.json)', () => {
  it('the battery comes from the native CRT', () => {
    expect(m.crt.builtin).toBe(false);
  });
  it('radians(k) and the sin/cos table equal the oracle bits for k = 90..450', () => {
    expect(SINCOS.length).toBe(361);
    for (const [k, r, s, c] of m.sincos as [number, string, string, string][]) {
      expect([k, radians(k), sin(radians(k)), cos(radians(k))]).toEqual([k, fromHex(r), fromHex(s), fromHex(c)]);
    }
    expect(() => sin(0.5)).toThrow(/oracle table/);
  });
  it('rotate angles: (float)angle * .01745329251994329 and its sin/cos', () => {
    for (const [ang, r, s, c] of m.rotate as [number, string, string, string][]) {
      const row = ROTATE.find((x) => x[0] === ang)!;
      expect([Math.fround(ang) * 0.01745329251994329, row[2], row[3]]).toEqual([fromHex(r), fromHex(s), fromHex(c)]);
    }
  });
  it(`atan2 doubles and int angles on the integer grid (${m.atan2_grid.n} inputs)`, () => {
    const ha = createHash('sha1');
    const hi = createHash('sha1');
    const rowd = Buffer.alloc(2001 * 8);
    const row = Buffer.alloc(2001 * 2);
    const ex = excMap(exc.grid);
    let differs = 0;
    for (let y = -1000; y <= 1000; y++) {
      for (let x = -1000; x <= 1000; x++) {
        const a = atan2(y, x);
        const o = ex.get((y + 1000) * 2001 + (x + 1000));
        if (o !== undefined && o !== a) {
          expect(Math.abs(ulpDist(a, o))).toBe(1);
          differs++;
        }
        rowd.writeDoubleLE(o ?? a, (x + 1000) * 8);
        row.writeInt16LE(angOf(a), (x + 1000) * 2);
      }
      ha.update(rowd);
      hi.update(row);
    }
    expect(hi.digest('hex')).toBe(m.atan2_grid.angle_sha1);
    expect(ha.digest('hex')).toBe(m.atan2_grid.atan2_sha1);
    expect(differs).toBeLessThanOrEqual(112); // 0.003%: FINDINGS.md "atan2"
  });
  it(`atan2 doubles and int angles on ${m.atan2_float.n} xorshift float pairs`, () => {
    let s = 2463534242;
    const next = (): number => {
      s = (s ^ (s << 13)) >>> 0;
      s = (s ^ (s >>> 17)) >>> 0;
      s = (s ^ (s << 5)) >>> 0;
      return (s - 2 ** 31) / 2097152.0;
    };
    const hi = createHash('sha1');
    const ha = createHash('sha1');
    const buf = Buffer.alloc(2 * 4096);
    const bufd = Buffer.alloc(8 * 4096);
    const ex = excMap(exc.float);
    let differs = 0;
    let n = 0;
    for (let i = 0; i < m.atan2_float.n; i++) {
      const x = next();
      const y = next();
      const a = atan2(y, x);
      const o = ex.get(i);
      if (o !== undefined && o !== a) {
        expect(Math.abs(ulpDist(a, o))).toBe(1);
        differs++;
      }
      if (i < 64) {
        const f = m.atan2_float.first[i];
        expect([x, y, o ?? a, angOf(a)]).toEqual([fromHex(f[0]), fromHex(f[1]), fromHex(f[2]), f[3]]);
      }
      buf.writeInt16LE(angOf(a), n * 2);
      bufd.writeDoubleLE(o ?? a, n * 8);
      if (++n === 4096) { hi.update(buf); ha.update(bufd); n = 0; }
    }
    hi.update(buf.subarray(0, n * 2));
    ha.update(bufd.subarray(0, n * 8));
    expect(hi.digest('hex')).toBe(m.atan2_float.angle_sha1);
    expect(ha.digest('hex')).toBe(m.atan2_float.atan2_sha1);
    expect(differs).toBeLessThanOrEqual(30);
  });
  it(`Birdie/Heart chase paths (${m.birdie_paths.steps} steps, x/y doubles + angle)`, () => {
    const h = createHash('sha1');
    const rec = Buffer.alloc(18);
    let steps = 0;
    for (let sx = -300; sx < 301; sx += 7) {
      for (let sy = -240; sy < 241; sy += 11) {
        for (const speed of [1.5, 1.6, 4]) {
          let x = sx;
          let y = sy;
          for (let step = 0; step < 300; step++) {
            const a = angOf(atan2(y, x));
            x += sin(radians(a)) * speed;
            y += cos(radians(a)) * speed;
            rec.writeDoubleLE(x, 0);
            rec.writeDoubleLE(y, 8);
            rec.writeInt16LE(a, 16);
            h.update(rec);
            steps++;
          }
        }
      }
    }
    expect(steps).toBe(m.birdie_paths.steps);
    expect(h.digest('hex')).toBe(m.birdie_paths.sha1);
  });
});
