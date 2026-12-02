import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers/fixtures.ts';
import { EventSystem, K_RETURN, K_z, KEYDOWN, KEYUP, QUIT } from '../../src/engine/events.ts';
import { Clock, VirtualClock, wait } from '../../src/engine/time.ts';
import { Scheduler, SystemExit } from '../../src/engine/scheduler.ts';
import type { Blocking } from '../../src/engine/time.ts';

function setup() {
  const vc = new VirtualClock();
  const ev = new EventSystem(vc);
  return { vc, ev };
}

describe('event model (FINDINGS.md "Input")', () => {
  it('events become visible only at a pump at or after their time', () => {
    const { vc, ev } = setup();
    ev.loadReplay([{ t: 100, type: 'down', key: 'z' }, { t: 150, type: 'up', key: 'z' }]);
    vc.now = 99;
    expect(ev.get()).toEqual([]);
    vc.now = 100;
    expect(ev.get()).toEqual([{ type: KEYDOWN, key: K_z }]);
    expect(ev.get_pressed()[K_z]).toBe(1);
    vc.now = 200;
    expect(ev.get()).toEqual([{ type: KEYUP, key: K_z }]);
  });
  it('set_allowed(None) discards; key state still updates; re-enable pumps and drains', () => {
    const { vc, ev } = setup();
    ev.set_allowed(null);
    ev.loadReplay([{ t: 10, type: 'down', key: 'return' }, { t: 20, type: 'up', key: 'return' }, { t: 30, type: 'down', key: 'z' }]);
    vc.now = 10;
    expect(ev.get()).toEqual([]);
    expect(ev.get_pressed()[K_RETURN]).toBe(1);
    vc.now = 30;
    ev.set_allowed([QUIT, KEYDOWN, KEYUP]);   // pumps while KEYDOWN is still ignored, then drains
    expect(ev.get()).toEqual([]);
    expect(ev.get_pressed()[K_z]).toBe(1);
    expect(ev.get_pressed()[K_RETURN]).toBe(0);
  });
  it('drops events that do not change the key state, and caps the queue at 127', () => {
    const { vc, ev } = setup();
    const r: { t: number; type: "up" | "down"; key: string }[] = [];
    for (let i = 0; i < 200; i++) r.push({ t: 1, type: (i % 2 ? 'up' : 'down') as 'up' | 'down', key: 'z' });
    r.push({ t: 1, type: 'up', key: 'z' });
    ev.loadReplay(r);
    vc.now = 1;
    expect(ev.get().length).toBe(127);
  });
  it('SDLK_UNKNOWN (0) has no state and is never dropped (SDL_keyboard.c:499)', () => {
    const { vc, ev } = setup();
    ev.loadReplay([{ t: 1, type: 'down', key: 0 }, { t: 1, type: 'down', key: 0 }, { t: 1, type: 'up', key: 0 }, { t: 1, type: 'up', key: 0 }]);
    vc.now = 1;
    expect(ev.get()).toEqual([{ type: KEYDOWN, key: 0 }, { type: KEYDOWN, key: 0 }, { type: KEYUP, key: 0 }, { type: KEYUP, key: 0 }]);
    expect(ev.get_pressed()[0]).toBe(0);
  });
  it('wait() polls every 10 ms', () => {
    const { vc, ev } = setup();
    ev.loadReplay([{ t: 25, type: 'down', key: 'p' }]);
    function* root(): Blocking<number> {
      const e = yield* ev.wait();
      return e.key * 1000 + vc.now;
    }
    const g = root();
    const s = new Scheduler(vc, g as Blocking<unknown>);
    s.runUntil(1000);
    expect(s.state).toBe('returned');
    expect(vc.now).toBe(30);
  });
});

describe('Clock.tick(55) and wait (time.c, FINDINGS.md "Timing")', () => {
  it('the title flips at 18, 36, 54, ... like the oracle (golden title400)', () => {
    const lines = readFileSync(join(ROOT, 'tests', 'fixtures', 'golden', 'title400', 'frames.txt'), 'utf8').split('\n').filter(Boolean);
    const vc = new VirtualClock();
    const times: number[] = [];
    function* root(): Blocking {
      const c = new Clock(vc);
      // titlescreen.py main loop: tick(55), events, draw, flip, wait(10).
      for (let i = 0; i < lines.length; i++) { yield* c.tick(55); times.push(vc.now); yield* wait(vc, 10); }
    }
    new Scheduler(vc, root()).runUntil(Infinity);
    expect(times).toEqual(lines.map((l) => Number(l.split(' ')[1])));
  });
  it('ticks every 18 ms when the work takes no time', () => {
    const vc = new VirtualClock();
    const times: number[] = [];
    function* root(): Blocking {
      const c = new Clock(vc);
      for (let i = 0; i < 5; i++) { yield* c.tick(55); times.push(vc.now); }
      yield* wait(vc, 3000);
      times.push(vc.now);
      throw new SystemExit();
    }
    const s = new Scheduler(vc, root());
    expect(s.runUntil(Infinity)).toBe('exit');
    expect(times).toEqual([18, 36, 54, 72, 90, 3090]);
  });
  it('does not sleep when the frame is already late', () => {
    const vc = new VirtualClock();
    function* root(): Blocking<number> {
      const c = new Clock(vc);
      yield* wait(vc, 40);
      return yield* c.tick(55);
    }
    const g = root();
    const s = new Scheduler(vc, g);
    s.runUntil(Infinity);
    expect(vc.now).toBe(40);
  });
  it('the scheduler stops at the target time', () => {
    const vc = new VirtualClock();
    function* root(): Blocking {
      const c = new Clock(vc);
      for (;;) yield* c.tick(55);
    }
    const s = new Scheduler(vc, root());
    s.runUntil(100);
    expect(vc.now).toBe(90);
    expect(s.nextWake()).toBe(108);
  });
});
