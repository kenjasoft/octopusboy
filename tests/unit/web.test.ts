// The DOM-free parts of the browser runtime (PLAN.md Phase 5).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { keyFromName, type RawEvent } from '../../src/engine/events.ts';
import { NullMixer } from '../../src/engine/mixer.ts';
import { MemoryStore } from '../../src/engine/storage.ts';
import { toRGB } from '../../src/engine/surface.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Surface } from '../../src/engine/surface.ts';
import { Runtime, warmImageCache } from '../../src/game/runtime.ts';
import { CONTENT, ROOT } from '../helpers/fixtures.ts';
import { NodeAssets } from '../helpers/assets.ts';
import { GAME_CODES, sdlKey } from '../../src/web/input.ts';
import { Recorder } from '../../src/web/recorder.ts';
import { sha1Hex } from '../../src/web/sha1.ts';
import { MAX_STEP_MS, TICK_MS, Timeline } from '../../src/web/timeline.ts';
import { loadScenario, parseScenario, runHeadless, runScenario } from '../golden/runner.ts';

/** sav.sav text for level 2 (tests/fixtures/replays/continue-lvl2.json). */
const SAVE_LVL2 = 'lQ==';

describe('Timeline', () => {
  it('uses the Clock.tick(55) period and caps a frame at 4 ticks', () => {
    expect(TICK_MS).toBe(18);
    expect(MAX_STEP_MS).toBe(72);
    const t = new Timeline();
    t.reset(1000);
    expect(t.advance(1016.7)).toBe(16);
    expect(t.advance(1033.4)).toBe(33);
    expect(t.advance(1033.4 + 500)).toBe(33 + MAX_STEP_MS); // a stall: the rest is dropped
    expect(t.dropped).toBeCloseTo(500 - MAX_STEP_MS, 6);
    expect(t.advance(1000)).toBe(33 + MAX_STEP_MS); // time never runs backwards
  });

  it('stamps input at the virtual time it happened, never past the next frame', () => {
    const t = new Timeline();
    t.reset(0);
    expect(t.stamp(-5)).toBe(0); // nothing has run yet: time 0 is still ahead
    t.advance(16);
    expect(t.stamp(26)).toBe(26); // 10 ms after the last frame
    expect(t.stamp(20)).toBe(26); // stamps never go backwards
    expect(t.stamp(5000)).toBe(16 + MAX_STEP_MS); // capped like advance()
    expect(t.advance(5000)).toBe(16 + MAX_STEP_MS); // so the next frame reaches it
    // An OS time older than the frame start, or within its first ms: the game
    // already ran to 88, so the event belongs to the next pump after 88.
    expect(t.stamp(4000)).toBe(16 + MAX_STEP_MS + 1);
    expect(t.stamp(5000.4)).toBe(16 + MAX_STEP_MS + 1);
    expect(t.stamp(Number.NaN)).toBe(16 + MAX_STEP_MS + 1);
  });

  it('does not run while hidden (resync keeps virtual time)', () => {
    const t = new Timeline();
    t.reset(0);
    t.advance(32);
    t.resync(60_000);
    expect(t.advance(60_016)).toBe(48);
    expect(t.dropped).toBe(0);
  });
});

describe('live loop (src/main.ts frame + input) against its recording', () => {
  // A real key event carries the OS time, which can be earlier than the start of
  // the animation frame that runs after it. Its stamp must still lie after the
  // virtual time the game already ran to, or the replay sees it one pump early.
  it.each([60, 120])('replays flip for flip with late OS timestamps at %i Hz', (hz) => {
    const seed = 7n;
    const save = new MemoryStore(SAVE_LVL2);
    const rt = new Runtime(new NodeAssets(), new NullMixer(), { seed, save });
    const live: string[] = [];
    const hash = (px: Parameters<typeof toRGB>[0]) => createHash('sha1').update(toRGB(px)).digest('hex').slice(0, 16);
    rt.pg.disp.onFlip = (screen, i, vtime) => { live.push(`${i} ${vtime} ${hash(screen)}`); };
    const sched = rt.start();
    const tl = new Timeline();
    tl.reset(1000);
    const rec = new Recorder(seed, SAVE_LVL2, new Date());
    const post = (e: RawEvent) => { rt.pg.ev.postRaw(e); rec.add(e); };
    let x = 99;
    const rnd = (n: number): number => { // mulberry32
      x = (x + 0x6d2b79f5) | 0;
      let r = Math.imul(x ^ (x >>> 15), 1 | x);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return (((r ^ (r >>> 14)) >>> 0) % n);
    };
    const K = { down: keyFromName('down'), ret: keyFromName('return'), right: keyFromName('right'), left: keyFromName('left'), z: keyFromName('z') };
    const toggles = [K.right, K.left, K.z];
    const down = new Set<number>();
    let late = 0;
    let taps = 0;
    let now = 1000;
    for (let f = 0; f < hz * 30; f++) {
      now += 1000 / hz + (rnd(5) - 2) * 0.3;
      sched.runUntil(tl.advance(now));
      // Up to two events before the next frame; about half carry an OS time
      // from before this frame started.
      for (let n = rnd(3); n > 0; n--) {
        const ts = now + (rnd(2) ? -rnd(6) - 0.5 : rnd(8));
        if (ts < now) late++;
        const vt = now - 1000;
        let key: number;
        let type: 'down' | 'up';
        if (vt < 8000) {
          // Title keys work from flip 260 (vtime 4698): Down, then Return = "continue" → level 2.
          const tap = Math.floor((vt - 4800) / 300);
          if (tap < 0 || tap > 1 || taps > 2 * tap + 1) continue;
          key = tap === 0 ? K.down : K.ret;
          type = taps++ % 2 ? 'up' : 'down';
        } else {
          key = toggles[rnd(3)];
          type = down.has(key) ? 'up' : 'down';
          if (type === 'down') down.add(key); else down.delete(key);
        }
        post({ t: tl.stamp(ts), type, key });
      }
    }
    expect(late).toBeGreaterThan(hz * 2);
    expect(taps).toBe(4);
    expect(rt.pg.mix.log.some((l) => l.includes('music.load')), 'level 2 started (play_music)').toBe(true);
    const s = parseScenario(rec.toJSON());
    expect(s.save).toBe(SAVE_LVL2);
    const replay = runHeadless({ replay: s.events, seed: s.seed, save: s.save, frames: live.length, maxVtime: rt.pg.vc.now });
    const first = replay.frames.findIndex((l, i) => l !== live[i]);
    expect(first, `first differing flip of ${live.length}`).toBe(-1);
    expect(replay.frames.length).toBe(live.length);
    expect(live.length).toBeGreaterThan(1000);
  });
});

describe('page-wide image cache (src/main.ts warmImageCache)', () => {
  it('a warmed cache shared by several launches gives the oracle goldens', () => {
    const cache = new Map<string, Surface>();
    const pngs = readdirSync(CONTENT).filter((n) => n.endsWith('.png') && !/^lvl\d+\.png$/.test(n));
    warmImageCache(new NodeAssets(), cache, pngs);
    expect(cache.size).toBe(pngs.length);
    // Boss flashes, cutscenes and the ending; game over with a nested Game; a Pole level.
    for (const name of ['lvl15-boss', 'gameover-yes', 'lvl14-cover-pole', 'lvl15-boss']) {
      const r = runScenario(loadScenario(name), { imageCache: cache });
      const dir = join(ROOT, 'tests', 'fixtures', 'golden', name);
      const gold = readFileSync(join(dir, 'frames.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
      const first = r.frames.findIndex((l, i) => l !== gold[i]);
      expect(first, `${name}: first differing flip`).toBe(-1);
      expect(r.frames.length, name).toBe(gold.length);
      expect(r.end, name).toBe(JSON.parse(readFileSync(join(dir, 'end.json'), 'utf8')).end);
    }
  });
});

describe('input map', () => {
  it('uses physical keys (KeyboardEvent.code) and SDL 1.2 key numbers', () => {
    expect(sdlKey('KeyZ')).toBe(keyFromName('z'));
    expect(sdlKey('KeyX')).toBe(keyFromName('x'));
    expect(sdlKey('KeyP')).toBe(keyFromName('p'));
    expect(sdlKey('Enter')).toBe(keyFromName('return'));
    expect(sdlKey('NumpadEnter')).toBe(keyFromName('kp_enter')); // not Return: does not pause or select
    expect(sdlKey('Escape')).toBe(keyFromName('escape'));
    expect(sdlKey('Space')).toBe(keyFromName('space'));
    expect(['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].map(sdlKey)).toEqual(['up', 'down', 'right', 'left'].map(keyFromName));
    expect(sdlKey('KeyA')).toBe(97);
    expect(sdlKey('F1')).toBe(282);
    expect(sdlKey('MetaLeft')).toBe(311); // VK_LWIN → SDLK_LSUPER
    expect(sdlKey('MetaRight')).toBe(312);
    expect(sdlKey('IntlBackslash')).toBe(60); // VK_OEM_102 → SDLK_LESS
    expect(sdlKey('Unidentified')).toBe(0); // SDLK_UNKNOWN: still a key event
    expect(sdlKey('Lang1')).toBe(0);
  });

  it('blocks the browser default action of every game key', () => {
    for (const c of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyZ', 'KeyX', 'Enter', 'Escape', 'Space']) {
      expect(GAME_CODES.has(c), c).toBe(true);
    }
  });
});

describe('Recorder', () => {
  it('writes a scenario that the headless runner and harness read back', () => {
    const seed = (1n << 127n) + 12345n;
    const r = new Recorder(seed, SAVE_LVL2, new Date(2026, 11, 9, 9, 5, 7));
    r.add({ t: 100, type: 'down', key: keyFromName('return') });
    r.add({ t: 150, type: 'up', key: keyFromName('return') });
    r.add({ t: 200, type: 'down', key: 97 });
    r.add({ t: 300, type: 'quit', key: 0 });
    expect(r.fileName()).toBe('ob-replay-20261209-090507.json');
    const text = r.toJSON();
    const raw = JSON.parse(text) as { seed: unknown; save: unknown; events: unknown[] };
    expect(raw.seed).toBe(seed.toString());
    expect(raw.save).toBe(SAVE_LVL2);
    expect(raw.events).toEqual([
      { t: 100, type: 'down', key: 'return' },
      { t: 150, type: 'up', key: 'return' },
      { t: 200, type: 'down', key: 97 },
      { t: 300, type: 'quit' },
    ]);
    const s = parseScenario(text);
    expect(s.seed).toBe(seed);
    expect(s.save).toBe(SAVE_LVL2);
    expect(s.frames).toBeNull();
    const run = runHeadless({ replay: s.events, seed: s.seed, save: s.save, frames: 30 });
    expect(run.end).toBe('stop:frames');
  });

  it('keeps small seeds as JSON numbers and a missing save as null', () => {
    const s = new Recorder(42n, null, new Date()).toScenario();
    expect(s.seed).toBe(42);
    expect(s.save).toBeNull();
    expect(JSON.parse(new Recorder(42n, null, new Date()).toJSON()).save).toBeNull();
  });

  it('keeps any save text byte for byte (corrupt files too)', () => {
    const odd = 'x\u0000ÿ\r\n\u001a"\\';
    expect(parseScenario(new Recorder(1n, odd, new Date()).toJSON()).save).toBe(odd);
  });
});

describe('sha1Hex', () => {
  it('matches node:crypto', () => {
    const lens = [0, 1, 55, 56, 63, 64, 65, 1000, 640 * 480 * 3];
    for (const n of lens) {
      const b = new Uint8Array(n);
      for (let i = 0; i < n; i++) b[i] = (i * 131 + (i >> 7)) & 255;
      expect(sha1Hex(b)).toBe(createHash('sha1').update(b).digest('hex'));
    }
  });
});
