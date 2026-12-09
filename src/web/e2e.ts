// Playwright hook, built only with `vite build --mode e2e` (never in the
// production bundle). It runs a Phase 4 scenario on the real page: every
// chosen flip goes through the real presenter (putImageData) and is read back
// from the canvas with getImageData, then hashed like the oracle harness
// (sha1(RGB)[:16]). It can also time every game tick for the performance budget.
import type { ReplayEvent } from '../engine/events.ts';
import { NullMixer } from '../engine/mixer.ts';
import { PygameError } from '../engine/pg.ts';
import { PyIndexError, PyValueError } from '../engine/pymath.ts';
import { StopRun } from '../engine/scheduler.ts';
import { MemoryStore } from '../engine/storage.ts';
import { PyAttributeError } from '../game/py.ts';
import { Runtime } from '../game/runtime.ts';
import type { Surface } from '../engine/surface.ts';
import type { BrowserAssets } from './assets.ts';
import type { Presenter } from './presenter.ts';
import { sha1Hex } from './sha1.ts';

export interface E2eScenario {
  seed: number | string;
  /** Initial sav.sav text (null = no file). */
  save: string | null;
  frames: number | null;
  events: ReplayEvent[];
}

export interface E2eOptions {
  /** Flip indexes to capture from the canvas; 'all' captures every flip. */
  capture: number[] | 'all';
  /** Record the duration of every game tick (one scheduler resume). */
  timing?: boolean;
  /** Return frameSum() of every flip. */
  sums?: boolean;
}

export interface E2eResult {
  /** "flipIndex vtime hash" for each captured flip (golden frames.txt format). */
  frames: string[];
  flips: number;
  vtime: number;
  end: string;
  /** The mixer log (golden audio.txt format). */
  audio: string[];
  /** The final sav.sav text. */
  saveEnd: string | null;
  /**
   * [vtime at the end of the tick, ms, 1 if the tick is a load tick else 0], when
   * timing was asked for. Load ticks: the program start (title setup) and every
   * tick that builds a level (loads lvlN.png).
   */
  ticks: [number, number, number][];
  /** frameSum() per flip, when sums were asked for. */
  sums: number[];
}

export interface E2eApi {
  ready: Promise<void>;
  /** The app phase ('loading' | 'idle' | 'starting' | 'running') and flips shown. */
  state(): { phase: string; flips: number };
  /** Hash of what the canvas shows now. */
  canvasHash(): string;
  runScenario(s: E2eScenario, o: E2eOptions): E2eResult;
  /** frameSum() of every flip of the last live launch (the real rAF loop). */
  liveSums(): number[];
  /** Called by main.ts for each live launch. */
  onLaunch(rt: Runtime): void;
}

/** A cheap per-flip checksum (FNV-1a over the XRGB words), fast enough for the live loop. */
export function frameSum(px: Uint32Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 0x01000193);
  return h >>> 0;
}

/** Python exception type names, as in tests/golden/runner.ts pyTypeName(). */
function pyTypeName(e: unknown): string {
  if (e instanceof PyIndexError) return 'IndexError';
  if (e instanceof PyAttributeError) return 'AttributeError';
  if (e instanceof PyValueError) return 'ValueError';
  if (e instanceof PygameError) return 'error';
  return `JS:${e instanceof Error ? e.name : typeof e}`;
}

export function makeE2eApi(
  ready: Promise<BrowserAssets>,
  presenter: Presenter,
  state: () => { phase: string; flips: number },
  imageCache: Map<string, Surface>,
): E2eApi {
  let assets: BrowserAssets | null = null;
  const hashCanvas = (): string => sha1Hex(presenter.readRGB()).slice(0, 16);
  let live: number[] = [];
  return {
    liveSums: () => live.slice(),
    onLaunch(rt) {
      const sums: number[] = [];
      live = sums;
      rt.pg.disp.onFlip = () => { sums.push(frameSum(rt.pg.disp.presented)); };
    },
    ready: ready.then((a) => { assets = a; }),
    state,
    canvasHash: hashCanvas,
    runScenario(s, o) {
      if (!assets) throw new Error('assets are not loaded');
      if (state().phase !== 'idle') throw new Error('the app must be idle');
      const seed = typeof s.seed === 'string' ? BigInt(s.seed) : s.seed;
      const store = new MemoryStore(s.save ?? null);
      const rt = new Runtime(assets, new NullMixer(), { seed, save: store, imageCache });
      rt.pg.ev.loadReplay(s.events);
      const want = o.capture === 'all' ? null : new Set(o.capture);
      const frames: string[] = [];
      const sums: number[] = [];
      rt.pg.disp.onFlip = (_screen, i, vtime) => {
        if (o.sums) sums.push(frameSum(rt.pg.disp.presented));
        if (!want || want.has(i)) {
          presenter.put(rt.pg.disp.presented);
          frames.push(`${i} ${vtime} ${hashCanvas()}`);
        }
        if (s.frames !== null && i + 1 >= s.frames) throw new StopRun('frames');
      };
      let built = 0;
      const load = rt.pg.image.load;
      rt.pg.image.load = (path) => {
        if (/lvl\d+\.png$/.test(path)) built = 1;
        return load(path);
      };
      const sched = rt.start();
      const ticks: [number, number, number][] = [];
      let end: string;
      try {
        if (o.timing) {
          built = 1; // the first tick is the program start
          while (sched.state === 'running') {
            const a = performance.now();
            sched.runUntil(sched.nextWake());
            ticks.push([rt.pg.vc.now, performance.now() - a, built]);
            built = 0;
          }
        } else {
          sched.runUntil(Infinity);
        }
        // The harness end-state names (tests/golden/runner.ts).
        end = sched.state === 'stopped' ? 'stop:frames' : sched.state === 'returned' ? 'returned' : 'sys.exit:None';
      } catch (e) {
        end = `exception:${pyTypeName(e)}`;
      }
      presenter.put(null);
      return {
        frames,
        flips: rt.pg.disp.flips,
        vtime: rt.pg.vc.now,
        end,
        audio: [...rt.pg.mix.log],
        saveEnd: store.read(),
        ticks,
        sums,
      };
    },
  };
}
