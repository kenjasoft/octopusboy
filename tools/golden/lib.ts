// Helpers to write Phase 4 scenarios (tests/fixtures/replays/*.json).
// Times are virtual ms. A key event with time t is seen at the first pump with
// vtime >= t (FINDINGS.md "Input").
//
// Game-loop input is recorded, not computed: record() runs the deterministic
// port (tools/golden/sim.ts) and a controller chooses the key state in every
// Game.main_loop iteration. The recorder posts the key changes at the vtime of
// that iteration's tick (= its event.get, unless a freeze comes between) and
// writes them into the scenario with their exact times. A replay of the file
// gives the same run in the port and in the oracle (same event model).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { keyFromName, type ReplayEvent } from '../../src/engine/events.ts';
import { encode, type Game } from '../../src/game/game.ts';
import type { Runtime } from '../../src/game/runtime.ts';
import { runScenario, SCENARIO_DIRS, type Scenario } from '../../tests/golden/runner.ts';
import { simulate, StopRun, type SimResult } from './sim.ts';

export type Key = 'return' | 'escape' | 'space' | 'p' | 'x' | 'z' | 'up' | 'down' | 'left' | 'right' | 'kp_enter' | number; // number: an SDLKey

export const REPLAYS_DIR = SCENARIO_DIRS[0];

export class Events {
  readonly list: ReplayEvent[] = [];
  down(t: number, key: Key): this {
    this.list.push({ t, type: 'down', key });
    return this;
  }
  up(t: number, key: Key): this {
    this.list.push({ t, type: 'up', key });
    return this;
  }
  /** down at t, up at t + hold. */
  tap(t: number, key: Key, hold = 50): this {
    return this.down(t, key).up(t + hold, key);
  }
  quit(t: number): this {
    this.list.push({ t, type: 'quit' });
    return this;
  }
  add(evs: readonly ReplayEvent[]): this {
    this.list.push(...evs);
    return this;
  }
  /** Events sorted by time; equal times keep insertion order (the harness sorts by (t, index)). */
  sorted(): ReplayEvent[] {
    return this.list.map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([e]) => e);
  }
}

/** sav.sav text for a level (game.py:120 save_level). */
export const SAVE_KEY = 'c0327d5d-23cf-4e19-a709-2d732c1498ca';
export const savText = (lvl: number | string): string => encode(SAVE_KEY, String(lvl));

/**
 * Title flip i (0-based) is at vtime 18*(i+1). menuY reaches 400 in flip 259;
 * flip 260 (vtime 4698) enables keys after its event.get, so a key at
 * t > 4698 is seen by the menu. TITLE_READY is the first safe round time.
 */
export const TITLE_READY = 4800;

/** Title: "continue" (Down, Return). Level 1 then shows the 7 intro cutscenes. */
export function menuContinue(ev: Events, t = TITLE_READY): Events {
  return ev.tap(t, 'down').tap(t + 100, 'return');
}
/** Title: "start" (Return). */
export function menuStart(ev: Events, t = TITLE_READY): Events {
  return ev.tap(t, 'return');
}
/**
 * Skip the 7 intro cutscenes with `keys`, 1000 ms apart from t. A cutscene
 * fades in 5 per 10 ms poll and a Space/Return fade-out takes as many polls as
 * the fade-in had run (at most 51), so each key lands in the next cutscene.
 */
export function skipIntro(ev: Events, t: number, keys: readonly Key[] = Array(7).fill('return')): number {
  for (let i = 0; i < 7; i++) ev.tap(t + 1000 * i, keys[i]);
  return t + 1000 * 6;
}

// --- Key plans ---------------------------------------------------------------

/** Bits of a per-iteration key state. */
export const LEFT = 1;
export const RIGHT = 2;
export const JUMP = 4; // z
export const INK = 8; // x
const BIT_KEYS: readonly [number, Key][] = [[LEFT, 'left'], [RIGHT, 'right'], [JUMP, 'z'], [INK, 'x']];

/** Run-length form: "hex:count" tokens joined by spaces (hex = key bits). */
export function planRLE(plan: ArrayLike<number>): string {
  const out: string[] = [];
  for (let i = 0; i < plan.length; ) {
    let j = i;
    while (j < plan.length && plan[j] === plan[i]) j++;
    out.push(`${plan[i].toString(16)}:${j - i}`);
    i = j;
  }
  return out.join(' ');
}

export function parseRLE(rle: string): Uint8Array {
  const vals: number[] = [];
  for (const tok of rle.trim().split(/\s+/).filter(Boolean)) {
    const [v, n] = tok.split(':');
    const b = parseInt(v, 16);
    if (!(b >= 0 && b < 16) || !(Number(n) > 0)) throw new Error(`bad plan token ${tok}`);
    for (let i = 0; i < Number(n); i++) vals.push(b);
  }
  return Uint8Array.from(vals);
}

// --- Recorder ----------------------------------------------------------------

/** What a controller can do besides returning key bits. */
export interface CtlApi {
  readonly now: number;
  /** Tap a key now (down now, up `holdIters` iterations later; 0 = up now). */
  tap(key: Key, holdIters?: number): void;
  /** Post a QUIT now. */
  quit(): void;
  /**
   * Post an event at an absolute time >= now (e.g. inside a pause or freeze
   * that this iteration starts). Every later event must not be earlier.
   */
  at(t: number, type: 'down' | 'up' | 'quit', key?: Key): void;
}

/**
 * Called in every main_loop iteration (all Game objects). Return the key bits
 * to hold from now on, or DONE to release every bit key and stop controlling.
 * Throw StopRun to end the simulation (search only).
 */
export type Controller = (g: Game, iter: number, api: CtlApi, rt: Runtime) => number | typeof DONE;
export const DONE = -1;

export interface RecordSpec {
  description: string;
  seed: number;
  save: string | null;
  /** Events before the first main_loop iteration (title, menu, cutscenes). */
  pre: Events;
  control: Controller;
  /** Events after DONE, from the DONE time `t` on (e.g. Esc, Esc). */
  tail?: (t: number, ev: Events) => void;
  frames?: number | null;
  /** Safety limit for the recording run. */
  maxVtime?: number;
  /** Search runs: the controller may end the run with StopRun before DONE. */
  allowNoDone?: boolean;
  /** Instrumentation of the new Runtime (search objectives). */
  hook?: (rt: Runtime) => void;
}

export interface Recorded {
  scenario: Scenario;
  sim: SimResult;
  doneAt: number;
}

export function record(spec: RecordSpec): Recorded {
  const pre = spec.pre.sorted();
  const out: ReplayEvent[] = [...pre];
  let lastT = pre.length ? pre[pre.length - 1].t : 0;
  let held = 0;
  let done = false;
  let doneAt = -1;
  const pendingUps: { iter: number; key: Key }[] = [];
  let rtRef: Runtime | null = null;
  let lastPump = -1;
  const post = (e: ReplayEvent): void => {
    if (e.t < lastT) throw new Error(`recorder: event at ${e.t} before ${lastT} (${JSON.stringify(e)})`);
    lastT = e.t;
    out.push(e);
    rtRef!.pg.ev.postRaw({ t: e.t, type: e.type, key: keyFromName(e.key) });
  };
  const sim = simulate({
    events: pre,
    seed: spec.seed,
    save: spec.save,
    frames: spec.frames ?? null,
    maxVtime: spec.maxVtime ?? 30 * 60 * 1000,
    hook: (rt) => {
      rtRef = rt;
      const ev = rt.pg.ev;
      const realPump = ev.pump.bind(ev);
      ev.pump = () => {
        lastPump = rt.pg.vc.now;
        realPump();
      };
      spec.hook?.(rt);
    },
    onTick: (g, iter, rt) => {
      if (done) return;
      // A pump earlier at this same vtime (e.g. the set_allowed drain that ends a
      // freeze) would see an event stamped `now` in a replay. Stamp it now+1:
      // the next pump sees it, in the recording and in the replay.
      const now = rt.pg.vc.now + (lastPump === rt.pg.vc.now ? 1 : 0);
      for (let i = 0; i < pendingUps.length; ) {
        if (pendingUps[i].iter <= iter) {
          post({ t: now, type: 'up', key: pendingUps[i].key });
          pendingUps.splice(i, 1);
        } else i++;
      }
      const api: CtlApi = {
        now,
        tap: (key, holdIters = 1) => {
          post({ t: now, type: 'down', key });
          if (holdIters <= 0) post({ t: now, type: 'up', key });
          else pendingUps.push({ iter: iter + holdIters, key });
        },
        quit: () => post({ t: now, type: 'quit' }),
        at: (t, type, key) => {
          if (t < now) throw new Error(`recorder: at(${t}) before now ${now}`);
          later.push(type === 'quit' ? { t, type } : { t, type, key });
        },
      };
      const later: ReplayEvent[] = [];
      const want = spec.control(g, iter, api, rt);
      const bits = want === DONE ? 0 : want;
      for (const [b, key] of BIT_KEYS) if (held & b && !(bits & b)) post({ t: now, type: 'up', key });
      for (const [b, key] of BIT_KEYS) if (!(held & b) && bits & b) post({ t: now, type: 'down', key });
      held = bits;
      if (want === DONE) for (const p of pendingUps.splice(0)) post({ t: now, type: 'up', key: p.key });
      for (const e of later.map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1])) post(e[0]);
      if (want === DONE) {
        done = true;
        doneAt = lastT;
        if (spec.tail) {
          const ev = new Events();
          spec.tail(lastT, ev);
          for (const e of ev.sorted()) post(e);
        }
      }
    },
  });
  if (!done && !spec.allowNoDone) throw new Error(`recorder: "${spec.description}" never reached DONE (end ${sim.end}, vtime ${sim.vtime})${sim.error ? `: ${String(sim.error)}` : ''}`);
  return {
    scenario: { description: spec.description, seed: spec.seed, save: spec.save, frames: spec.frames ?? null, events: out },
    sim,
    doneAt,
  };
}

/** A controller that plays a fixed plan from iteration `from` on, then returns DONE after `idleAfter` idle iterations. */
export function planController(plan: ArrayLike<number>, from = 0, idleAfter = 0): Controller {
  return (_g, iter) => {
    const k = iter - from;
    if (k < 0) return 0;
    if (k < plan.length) return plan[k];
    return k < plan.length + idleAfter ? 0 : DONE;
  };
}

export function writeScenario(name: string, s: Scenario): void {
  const body = { description: s.description, seed: typeof s.seed === 'bigint' ? s.seed.toString() : s.seed, save: s.save, frames: s.frames, events: s.events };
  writeFileSync(join(REPLAYS_DIR, `${name}.json`), JSON.stringify(body, null, 0).replace(/},{/g, '},\n{') + '\n');
}

/** Normal run (all drawing, hashes) of a recorded scenario; it must agree with the recording run. */
export function verifyRecorded(r: Recorded): void {
  const n = runScenario(r.scenario);
  const s = r.sim;
  const problems: string[] = [];
  if (n.end !== s.end) problems.push(`end ${n.end} vs ${s.end}`);
  if (n.frames.length !== s.frames.length) problems.push(`flips ${n.frames.length} vs ${s.frames.length}`);
  if (n.vtime !== s.vtime) problems.push(`vtime ${n.vtime} vs ${s.vtime}`);
  if (n.audio.join('\n') !== s.audio.join('\n')) problems.push('audio differs');
  if (n.save_end !== s.save_end) problems.push(`save ${n.save_end} vs ${s.save_end}`);
  if (problems.length) throw new Error(`replay differs from the recording run: ${problems.join('; ')}`);
}

/** Deterministic PRNG for fuzz scenarios (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { StopRun };
