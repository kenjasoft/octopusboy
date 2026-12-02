// Drives the root game generator against virtual time.
import type { Blocking, Sleep, VirtualClock } from './time.ts';

/** Python SystemExit (sys.exit()). */
export class SystemExit extends Error {
  constructor(readonly code: unknown = null) {
    super('SystemExit');
  }
}

/** Thrown by a flip hook to end a headless run (like the harness --frames). */
export class StopRun extends Error {
  constructor(reason = 'frames') {
    super(`StopRun: ${reason}`);
  }
}

export type RunState = 'running' | 'returned' | 'exit' | 'stopped';

export class Scheduler {
  private pending: Sleep | null = null;
  private started = false;
  state: RunState = 'running';

  constructor(private readonly vc: VirtualClock, private readonly gen: Blocking<unknown>) {}

  /** Virtual time at which the game wants to resume (Infinity when finished). */
  nextWake(): number {
    if (this.state !== 'running') return Infinity;
    return this.pending ? this.pending.until : this.vc.now;
  }

  /** Resume the game until it sleeps past `target` (ms) or ends. */
  runUntil(target: number): RunState {
    while (this.state === 'running') {
      if (this.started) {
        if (!this.pending) throw new Error('scheduler: no pending sleep');
        if (this.pending.until > target) return this.state;
        this.vc.now = this.pending.until;
      }
      this.started = true;
      let r: IteratorResult<Sleep, unknown>;
      try {
        r = this.gen.next();
      } catch (e) {
        if (e instanceof SystemExit) this.state = 'exit';
        else if (e instanceof StopRun) this.state = 'stopped';
        else throw e;
        return this.state;
      }
      if (r.done) {
        this.state = 'returned';
        return this.state;
      }
      if (r.value.until < this.vc.now) throw new Error('scheduler: sleep into the past');
      this.pending = r.value;
    }
    return this.state;
  }
}
