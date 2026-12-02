// Maps real time (performance.now / Event.timeStamp, ms) to the game's virtual
// clock (PLAN.md Phase 5 "Runner"). No DOM access, so it is unit-tested in Node.
//   - Each animation frame advances virtual time by the real time elapsed.
//   - At most 4 game ticks (4 × 18 ms) run per animation frame; the rest of a
//     long gap is dropped, so a stall never causes a catch-up spiral.
//   - While the tab is hidden, virtual time does not run (pause() / resume()).
//   - An input event gets the virtual time at which it really happened, so a
//     catch-up batch delivers it at the correct pump. That time is always later
//     than the virtual time the game already ran to: the game has done every
//     pump up to there without the event, and a replay must not see it earlier.

/** pygame 1.9.1 Clock.tick(55) period: int((1.0f/55)*1000) = 18 (FINDINGS.md "Timing"). */
export const TICK_MS = 18;
export const MAX_TICKS_PER_FRAME = 4;
export const MAX_STEP_MS = TICK_MS * MAX_TICKS_PER_FRAME;

export class Timeline {
  /** Virtual time (ms, fractional) reached by the last advance(). */
  vt = 0;
  /** The real time that corresponds to `vt`. */
  private lastReal = 0;
  /** The last value advance() returned: the game has run every wake up to it (-1: none yet). */
  private ranTo = -1;
  /** The last virtual time handed to an input event (stamps never go backwards). */
  private lastStamp = 0;
  /** Real milliseconds dropped by the per-frame cap (for the dev overlay). */
  dropped = 0;

  /** Start at virtual time 0 at real time `now`. */
  reset(now: number): void {
    this.vt = 0;
    this.lastReal = now;
    this.ranTo = -1;
    this.lastStamp = 0;
    this.dropped = 0;
  }

  /** Re-anchor the real clock without moving virtual time (tab shown again). */
  resync(now: number): void {
    this.lastReal = now;
  }

  /** An animation frame at real time `now`: returns the integer virtual time to run to. */
  advance(now: number): number {
    let dt = now - this.lastReal;
    this.lastReal = now;
    if (dt < 0) dt = 0;
    if (dt > MAX_STEP_MS) {
      this.dropped += dt - MAX_STEP_MS;
      dt = MAX_STEP_MS;
    }
    this.vt += dt;
    this.ranTo = Math.floor(this.vt);
    return this.ranTo;
  }

  /**
   * The integer virtual time of an input event that happened at real time
   * `timeStamp`. It lies after the time the last advance() returned (the OS
   * time of a real key event can be earlier than the start of the frame that
   * ran before it is dispatched) and no later than the next advance() can
   * reach, so the next frame sees it at the same pump as a replay does.
   */
  stamp(timeStamp: number): number {
    let since = timeStamp - this.lastReal;
    if (!(since > 0)) since = 0; // also catches NaN
    if (since > MAX_STEP_MS) since = MAX_STEP_MS;
    let t = Math.floor(this.vt + since);
    if (t <= this.ranTo) t = this.ranTo + 1;
    if (t < this.lastStamp) t = this.lastStamp;
    this.lastStamp = t;
    return t;
  }
}
