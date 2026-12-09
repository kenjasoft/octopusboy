// Golden parity (PLAN.md Phase 4), used by tests/golden/golden-<k>.test.ts: every scenario (tests/fixtures/replays/,
// tools/oracle/replays/) runs headless and must match the oracle recording in
// tests/fixtures/golden/<name>/: every flip hash and vtime, every audio call,
// the end state, the final vtime and the final sav.sav text.
// Record goldens with tools/oracle/golden.sh.
//
// On a frame mismatch the test writes PNGs to test-results/golden/<name>/:
//   ts-NNNNNN.png      the port's frame at the first differing flip
//   oracle-NNNNNN.png  the oracle frame, if oracle-out/golden/<name>/rgb/NNNNNN.rgb exists
//   diff-NNNNNN.png    differing pixels in red over a dimmed oracle frame
// To get the oracle frame: tools/oracle/run.sh harness.py --out oracle-out/golden/<name>
//   --scenario <scenario file> --dump NNN
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from 'fast-png';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers/fixtures.ts';
import { GOLDEN_DIR, loadScenario, runScenario, scenarioNames, type RunResult } from './runner.ts';

const W = 640;
const H = 480;

const lines = (p: string): string[] => readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);

function png(path: string, rgb: Uint8Array): void {
  writeFileSync(path, encode({ width: W, height: H, data: rgb, channels: 3, depth: 8 }));
}

function dumpMismatch(name: string, flip: number): string {
  const dir = join(ROOT, 'test-results', 'golden', name);
  mkdirSync(dir, { recursive: true });
  const tag = String(flip).padStart(6, '0');
  let ts: Uint8Array | null = null;
  runScenario(loadScenario(name), {
    onFrame: (i, rgb) => {
      if (i === flip) ts = rgb.slice();
    },
  });
  const notes: string[] = [];
  if (ts) {
    png(join(dir, `ts-${tag}.png`), ts);
    notes.push(`wrote ${join(dir, `ts-${tag}.png`)}`);
  }
  const oraclePath = join(ROOT, 'oracle-out', 'golden', name, 'rgb', `${tag}.rgb`);
  if (existsSync(oraclePath)) {
    const or = new Uint8Array(readFileSync(oraclePath));
    png(join(dir, `oracle-${tag}.png`), or);
    if (ts) {
      const t: Uint8Array = ts;
      const diff = new Uint8Array(W * H * 3);
      let n = 0;
      for (let p = 0; p < W * H * 3; p += 3) {
        if (t[p] !== or[p] || t[p + 1] !== or[p + 1] || t[p + 2] !== or[p + 2]) {
          diff[p] = 255;
          n++;
        } else {
          diff[p] = or[p] >> 2;
          diff[p + 1] = or[p + 1] >> 2;
          diff[p + 2] = or[p + 2] >> 2;
        }
      }
      png(join(dir, `diff-${tag}.png`), diff);
      notes.push(`${n} pixels differ; wrote oracle and diff PNGs`);
    }
  } else {
    notes.push(`no oracle frame; run: tools/oracle/run.sh harness.py --out oracle-out/golden/${name} --scenario <file> --dump ${flip}`);
  }
  return notes.join('\n');
}

function firstDiff(a: readonly string[], b: readonly string[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

interface GoldEnd {
  end: string;
  flips: number;
  save_end: string | null;
  vtime_end: number;
}

function check(name: string, r: RunResult): void {
  const dir = join(GOLDEN_DIR, name);
  const goldFrames = lines(join(dir, 'frames.txt'));
  const goldAudio = lines(join(dir, 'audio.txt'));
  const goldEnd = JSON.parse(readFileSync(join(dir, 'end.json'), 'utf8')) as GoldEnd;
  if (r.error && r.end.startsWith('exception:JS')) console.error(r.error);

  const fd = firstDiff(r.frames, goldFrames);
  if (fd >= 0) {
    const both = fd < r.frames.length && fd < goldFrames.length;
    const note = both ? dumpMismatch(name, Number(r.frames[fd].split(' ')[0])) : 'frame count differs';
    expect.fail(
      `${name}: first frame mismatch at line ${fd}\n  port:   ${r.frames[fd] ?? '(none)'}\n  oracle: ${goldFrames[fd] ?? '(none)'}\n` +
        `  (port ${r.frames.length} flips, oracle ${goldFrames.length})\n${note}`,
    );
  }
  const ad = firstDiff(r.audio, goldAudio);
  if (ad >= 0) {
    expect.fail(`${name}: first audio mismatch at line ${ad}\n  port:   ${r.audio[ad] ?? '(none)'}\n  oracle: ${goldAudio[ad] ?? '(none)'}`);
  }
  expect({ end: r.end, flips: r.frames.length, save_end: r.save_end, vtime_end: r.vtime }).toEqual(goldEnd);
}

/**
 * Shard k of n (tests/golden/golden-<k>.test.ts): Vitest runs test files in
 * parallel. Scenario i belongs to shard i % n; shard 0 also checks that every
 * scenario has a golden.
 */
export function goldenShard(k: number, n: number): void {
  const names = scenarioNames();
  describe(`golden parity: port vs oracle (shard ${k}/${n})`, () => {
    names.forEach((name, i) => {
      if (i % n !== k) return;
      const has = existsSync(join(GOLDEN_DIR, name, 'end.json'));
      it.skipIf(!has)(name, () => {
        check(name, runScenario(loadScenario(name)));
      });
    });
    if (k === 0) {
      it('every scenario has a golden recording', () => {
        const missing = names.filter((m) => !existsSync(join(GOLDEN_DIR, m, 'end.json')));
        expect(missing).toEqual([]);
      });
    }
  });
}
