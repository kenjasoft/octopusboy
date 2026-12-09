// SDL 1.2.13 + pygame 1.9.1 event model (FINDINGS.md "Input"). This is the same
// model as tools/oracle/harness.py; both must change together.
//   - Raw OS events with t <= now are processed only at a pump.
//   - A key event updates the key state; it is dropped if it does not change
//     the state (SDL_keyboard.c:500), except SDLK_UNKNOWN (0), which has no
//     state and is never dropped (SDL_keyboard.c:499); it is queued only if its type is allowed
//     and the queue holds fewer than 127 events (SDL_events.c:41,267).
//   - get() = pump + take all; pump(); wait() = loop { pump; take one; else sleep 10 }.
//   - set_allowed(null): ignore all types, then pump + empty the queue.
//     set_allowed([a, b]): per type in order: enable, pump, empty (SDL_events.c:436-475).
import type { Blocking, VirtualClock } from './time.ts';

export const ACTIVEEVENT = 1;
export const KEYDOWN = 2;
export const KEYUP = 3;
export const QUIT = 12;
export const SYSWMEVENT = 13;
const NUMEVENTS = 32;
const SDLK_LAST = 323;
const MAXEVENTS = 128; // ring buffer; holds MAXEVENTS-1

// pygame.locals key constants (SDL 1.2 SDLKey values).
export const K_RETURN = 13;
export const K_ESCAPE = 27;
export const K_SPACE = 32;
export const K_p = 112;
export const K_x = 120;
export const K_z = 122;
export const K_KP_ENTER = 271;
export const K_UP = 273;
export const K_DOWN = 274;
export const K_RIGHT = 275;
export const K_LEFT = 276;

export const KEY_NAMES: Record<string, number> = {
  return: K_RETURN, escape: K_ESCAPE, space: K_SPACE, p: K_p, x: K_x, z: K_z,
  kp_enter: K_KP_ENTER, up: K_UP, down: K_DOWN, right: K_RIGHT, left: K_LEFT,
};

export interface PgEvent {
  readonly type: number;
  readonly key: number;
}

export interface RawEvent {
  readonly t: number;
  readonly type: 'down' | 'up' | 'quit';
  readonly key: number;
}

/** Replay file entry: key is a pygame K_ suffix ("z", "return", "up", ...) or an SDLKey number. */
export interface ReplayEvent {
  t: number;
  type: 'down' | 'up' | 'quit';
  key?: string | number;
}

export function keyFromName(k: string | number | undefined): number {
  if (typeof k === 'number') return k;
  if (k === undefined) return 0;
  const v = KEY_NAMES[k.toLowerCase()];
  if (v === undefined) throw new Error(`unknown key name ${k}`);
  return v;
}

export class EventSystem {
  private readonly raw: RawEvent[] = [];
  private rawPos = 0;
  private queue: PgEvent[] = [];
  private readonly allowed = new Uint8Array(NUMEVENTS).fill(1);
  readonly keystate = new Uint8Array(SDLK_LAST);

  constructor(private readonly vc: VirtualClock) {
    this.allowed[SYSWMEVENT] = 0; // SDL_events.c:240
  }

  /**
   * Add OS input. Events must arrive in time order; an event stamped earlier
   * than the last one is moved to the last time (it cannot be seen earlier).
   */
  postRaw(e: RawEvent): void {
    const last = this.raw.length ? this.raw[this.raw.length - 1].t : -Infinity;
    this.raw.push(e.t < last ? { ...e, t: last } : e);
  }

  /** Load a whole replay (stable sort by t, like the harness). */
  loadReplay(events: readonly ReplayEvent[]): void {
    const sorted = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t || a.i - b.i);
    for (const { e } of sorted) this.postRaw({ t: Math.trunc(e.t), type: e.type, key: keyFromName(e.key) });
  }

  /** The time of the next unprocessed raw event, or Infinity. */
  nextRawTime(): number {
    return this.rawPos < this.raw.length ? this.raw[this.rawPos].t : Infinity;
  }

  /** Keys that are currently down (for synthesizing focus-loss KEYUPs). */
  heldKeys(): number[] {
    const out: number[] = [];
    this.keystate.forEach((v, k) => { if (v) out.push(k); });
    return out;
  }

  private enqueue(ev: PgEvent): void {
    if (this.allowed[ev.type] && this.queue.length < MAXEVENTS - 1) this.queue.push(ev);
  }

  /** SDL_PumpEvents. */
  pump(): void {
    const now = this.vc.now;
    while (this.rawPos < this.raw.length && this.raw[this.rawPos].t <= now) {
      const r = this.raw[this.rawPos++];
      if (r.type === 'quit') {
        this.enqueue({ type: QUIT, key: 0 });
        continue;
      }
      const down = r.type === 'down' ? 1 : 0;
      if (r.key !== 0) {
        // SDL_keyboard.c:499-511: SDLK_UNKNOWN (0) has no state; it is always posted.
        if (this.keystate[r.key] === down) continue;
        this.keystate[r.key] = down;
      }
      this.enqueue({ type: down ? KEYDOWN : KEYUP, key: r.key });
    }
    // Forget processed events, so the list does not grow for the whole session.
    // Keep the last processed one: postRaw orders new events after its time.
    if (this.rawPos >= 256) {
      this.raw.splice(0, this.rawPos - 1);
      this.rawPos = 1;
    }
  }

  /** pygame.event.get_allowed(type). */
  get_allowed(type: number): boolean {
    return this.allowed[type] === 1;
  }

  /** pygame.event.get(). */
  get(): PgEvent[] {
    this.pump();
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** pygame.event.wait() = SDL_WaitEvent (SDL_events.c:402-410). */
  *wait(): Blocking<PgEvent> {
    for (;;) {
      this.pump();
      const e = this.queue.shift();
      if (e) return e;
      yield { until: this.vc.now + 10 };
    }
  }

  private drain(): void {
    this.pump();
    this.queue = [];
  }

  /** pygame.event.set_allowed(None | type | [types]) (event.c:880-906). */
  set_allowed(types: null | number | readonly number[]): void {
    if (types === null) {
      this.allowed.fill(0);
      this.drain();
    } else if (typeof types === 'number') {
      this.allowed[types] = 1;
      this.drain();
    } else {
      for (const t of types) {
        this.allowed[t] = 1;
        this.drain();
      }
    }
  }

  /** pygame.key.get_pressed(): a snapshot of the state as of the last pump. */
  get_pressed(): Uint8Array {
    return this.keystate.slice();
  }
}
