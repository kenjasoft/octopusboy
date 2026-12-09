// Dev-only frame-time overlay (PLAN.md Phase 5), drawn in the DOM next to the
// canvas, never on it. Enabled with `?perf=1` in `npm run dev`.
export class PerfOverlay {
  private readonly el: HTMLDivElement;
  private frames = 0;
  private gameMs = 0;
  private worstMs = 0;
  private ticks = 0;
  private maxTicks = 0;
  private windowStart = performance.now();

  constructor() {
    this.el = document.createElement('div');
    this.el.style.cssText =
      'position:fixed;left:8px;top:8px;color:#0f0;background:rgba(0,0,0,.6);' +
      'font:12px/1.4 monospace;white-space:pre;pointer-events:none;z-index:1';
    document.body.appendChild(this.el);
  }

  /** One animation frame: game work in ms, flips presented, and real ms dropped so far. */
  frame(gameMs: number, flips: number, droppedMs: number): void {
    this.frames++;
    this.gameMs += gameMs;
    if (gameMs > this.worstMs) this.worstMs = gameMs;
    this.ticks += flips;
    if (flips > this.maxTicks) this.maxTicks = flips;
    const now = performance.now();
    if (now - this.windowStart < 500) return;
    const n = this.frames || 1;
    this.el.textContent =
      `game ms/frame  avg ${(this.gameMs / n).toFixed(2)}  worst ${this.worstMs.toFixed(2)}\n` +
      `flips/frame    avg ${(this.ticks / n).toFixed(2)}  max ${this.maxTicks}\n` +
      `rAF            ${((n * 1000) / (now - this.windowStart)).toFixed(1)} Hz  dropped ${droppedMs.toFixed(0)} ms`;
    this.frames = 0;
    this.gameMs = 0;
    this.worstMs = 0;
    this.ticks = 0;
    this.maxTicks = 0;
    this.windowStart = now;
  }
}
