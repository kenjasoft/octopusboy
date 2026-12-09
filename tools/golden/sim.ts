// Fast deterministic simulation for scenario recording and input search
// (PLAN.md Phase 4). It changes nothing in src/. It runs the real port through
// tests/golden/runner.ts with speed-ups that cannot change game logic:
//   - blit/fill onto the display surface are skipped (the game never reads the
//     screen back; level maps, cutscene images and Pole images are other surfaces);
//   - no frame hashing;
//   - decoded images are shared across runs (load_image hands out copies).
// Every recorded scenario is re-checked in a normal run (all drawing, hashes)
// and then in the oracle.
import type { ReplayEvent } from '../../src/engine/events.ts';
import { StopRun } from '../../src/engine/scheduler.ts';
import { Surface } from '../../src/engine/surface.ts';
import type { Game } from '../../src/game/game.ts';
import type { Runtime } from '../../src/game/runtime.ts';
import { runHeadless, type RunResult } from '../../tests/golden/runner.ts';

let skipScreen: Surface | null = null;
const realBlit = Surface.prototype.blit;
const realFill = Surface.prototype.fill;
Surface.prototype.blit = function (this: Surface, src, pos) {
  if (this === skipScreen) return;
  realBlit.call(this, src, pos);
};
Surface.prototype.fill = function (this: Surface, rgb, rect) {
  if (this === skipScreen) return;
  realFill.call(this, rgb, rect);
};

const sharedImages = new Map<string, Surface>();

/**
 * Called in every Game.main_loop iteration right after clock.tick returns
 * (vtime = the time of that iteration's event.get, unless a freeze comes
 * between). `iter` counts the iterations of all Game objects of the run.
 */
export type TickObserver = (g: Game, iter: number, rt: Runtime) => void;

export interface SimOptions {
  events: readonly ReplayEvent[];
  seed?: number | bigint;
  save?: string | null;
  maxVtime?: number;
  /** Flip limit, like a scenario's `frames`. */
  frames?: number | null;
  onTick?: TickObserver;
  /** Draw normally (default false: screen drawing is skipped). */
  draw?: boolean;
  /** Called with the new Runtime before the game starts (instrumentation). */
  hook?: (rt: Runtime) => void;
}

export interface SimResult extends RunResult {
  game: Game | null;
  rt: Runtime;
  iters: number;
}

export function simulate(o: SimOptions): SimResult {
  let game: Game | null = null;
  let rtRef: Runtime | null = null;
  let iter = 0;
  try {
    const r = runHeadless({
      replay: o.events,
      seed: o.seed ?? 0,
      save: o.save ?? null,
      noHash: true,
      maxVtime: o.maxVtime ?? Infinity,
      frames: o.frames ?? null,
      onRuntime: (rt) => {
        rtRef = rt;
        for (const [k, v] of sharedImages) rt.imageCache.set(k, v);
        if (!o.draw) {
          const disp = rt.pg.disp;
          const realSetMode = disp.set_mode.bind(disp);
          disp.set_mode = (size) => (skipScreen = realSetMode(size));
        }
        o.hook?.(rt);
        const proto = rt.game.Game.prototype;
        const realMainLoop = proto.main_loop;
        proto.main_loop = function* (this: Game) {
          game = this;
          const g = this;
          const realTick = g.clock.tick.bind(g.clock);
          g.clock.tick = function* (fps: number) {
            const v = yield* realTick(fps);
            o.onTick?.(g, iter++, rt);
            return v;
          } as typeof g.clock.tick;
          return yield* realMainLoop.call(this);
        };
      },
    });
    const rt = rtRef as unknown as Runtime;
    for (const [k, v] of rt.imageCache) if (!sharedImages.has(k)) sharedImages.set(k, v);
    return { ...r, game, rt, iters: iter };
  } finally {
    skipScreen = null;
  }
}

export { StopRun };
