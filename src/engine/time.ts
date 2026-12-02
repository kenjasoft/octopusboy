// Virtual time (FINDINGS.md "Timing"). Blocking calls are generators that
// yield a Sleep request; the scheduler sets `clock.now = until` and resumes.

export interface Sleep {
  readonly until: number;
}

/** A blocking pygame call ported as a generator. */
export type Blocking<T = void> = Generator<Sleep, T, void>;

export class VirtualClock {
  /** Virtual milliseconds since launch (SDL_GetTicks). */
  now = 0;
}

/** pygame.time.wait(ms) = SDL_Delay(ms); no event pump (time.c:139). */
export function* wait(vc: VirtualClock, ms: number): Blocking<number> {
  const d = Math.trunc(ms);
  if (d > 0) yield { until: vc.now + d };
  return d;
}

/** pygame.time.Clock (time.c:195-241, 387). */
export class Clock {
  private last_tick: number;
  private timepassed = 0;

  constructor(private readonly vc: VirtualClock) {
    this.last_tick = vc.now;
  }

  /** tick(framerate): endtime = (int)((1.0f/fps)*1000.0f) = 18 for 55 (FINDINGS.md "Timing"). */
  *tick(framerate = 0): Blocking<number> {
    if (framerate) {
      const endtime = Math.trunc(Math.fround(Math.fround(1 / framerate) * 1000));
      const rawpassed = this.vc.now - this.last_tick;
      let delay = endtime - rawpassed;
      if (delay < 0) delay = 0;
      if (delay > 0) yield { until: this.vc.now + delay };
    }
    const nowtime = this.vc.now;
    this.timepassed = nowtime - this.last_tick;
    this.last_tick = nowtime;
    return this.timepassed;
  }
}
