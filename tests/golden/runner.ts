// Headless runner. Same outputs as tools/oracle/harness.py: frames.txt lines
// "flipIndex vtime sha1(RGB)[:16]", audio.txt lines (the engine mixer log), and the
// end state in the harness format ("stop:frames", "returned", "sys.exit:None",
// "exception:<Python type>"), plus the final sav.sav text.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ReplayEvent } from '../../src/engine/events.ts';
import { NullMixer } from '../../src/engine/mixer.ts';
import { PygameError } from '../../src/engine/pg.ts';
import { PyIndexError, PyValueError } from '../../src/engine/pymath.ts';
import { StopRun, type RunState } from '../../src/engine/scheduler.ts';
import { MemoryStore } from '../../src/engine/storage.ts';
import { toRGB, type Surface } from '../../src/engine/surface.ts';
import { PyAttributeError } from '../../src/game/py.ts';
import { Runtime } from '../../src/game/runtime.ts';
import { NodeAssets } from '../helpers/assets.ts';
import { ROOT } from '../helpers/fixtures.ts';

export interface RunOptions {
  replay?: readonly ReplayEvent[];
  frames?: number | null;
  seed?: number | bigint;
  /** Initial sav.sav text (null = no file). */
  save?: string | null;
  onFrame?: (index: number, rgb: Uint8Array) => void;
  onRuntime?: (rt: Runtime) => void;
  noHash?: boolean;
  onFlip?: (index: number, vtime: number) => void;
  maxVtime?: number;
  /** A shared content.load_image cache (the browser's page-wide cache). */
  imageCache?: Map<string, Surface>;
}

export interface RunResult {
  frames: string[];
  audio: string[];
  state: RunState | 'exception';
  end: string;
  vtime: number;
  save_end: string | null;
  error?: unknown;
}

/** A scenario file (tools/oracle/replays/<name>.json; Phase 4: tests/fixtures/replays). */
export interface Scenario {
  description?: string;
  seed: number | bigint;
  save: string | null;
  frames: number | null;
  events: ReplayEvent[];
}

export const SCENARIO_DIRS = [join(ROOT, 'tests', 'fixtures', 'replays'), join(ROOT, 'tools', 'oracle', 'replays')];
export const GOLDEN_DIR = join(ROOT, 'tests', 'fixtures', 'golden');

export function goldenNames(): string[] {
  return readdirSync(GOLDEN_DIR).sort();
}

/** Every scenario name in SCENARIO_DIRS (tests/fixtures/replays first). */
export function scenarioNames(): string[] {
  const names = new Set<string>();
  for (const d of SCENARIO_DIRS) {
    let files: string[] = [];
    try {
      files = readdirSync(d);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    for (const f of files) if (f.endsWith('.json')) names.add(f.slice(0, -5));
  }
  return [...names].sort();
}

export function parseScenario(text: string): Scenario {
  const s = JSON.parse(text) as Omit<Partial<Scenario>, 'seed'> & { seed?: number | string };
  const seed = typeof s.seed === 'string' ? BigInt(s.seed) : s.seed ?? 0;
  return { description: s.description, seed, save: s.save ?? null, frames: s.frames ?? null, events: s.events ?? [] };
}

export function loadScenario(name: string): Scenario {
  for (const d of SCENARIO_DIRS) {
    try {
      return parseScenario(readFileSync(join(d, `${name}.json`), 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  throw new Error(`no scenario ${name}`);
}

export function runScenario(s: Scenario, extra: Omit<RunOptions, 'replay' | 'frames' | 'seed' | 'save'> = {}): RunResult {
  return runHeadless({ ...extra, replay: s.events, frames: s.frames, seed: s.seed, save: s.save });
}

/** Python exception type names for errors the port can raise. */
function pyTypeName(e: unknown): string {
  if (e instanceof PyIndexError) return 'IndexError';
  if (e instanceof PyAttributeError) return 'AttributeError';
  if (e instanceof PyValueError) return 'ValueError';
  if (e instanceof PygameError) return 'error';
  return `JS:${e instanceof Error ? e.name : typeof e}`;
}

let assets: NodeAssets | null = null;

export function runHeadless(opts: RunOptions = {}): RunResult {
  assets ??= new NodeAssets();
  const store = new MemoryStore(opts.save ?? null);
  const rt = new Runtime(assets, new NullMixer(), { seed: opts.seed ?? 0, save: store, imageCache: opts.imageCache });
  rt.pg.ev.loadReplay(opts.replay ?? []);
  opts.onRuntime?.(rt);
  const frames: string[] = [];
  const limit = opts.frames ?? undefined;
  rt.pg.disp.onFlip = (screen, i, vtime) => {
    if (opts.noHash && !opts.onFrame) {
      frames.push(`${i} ${vtime} -`);
    } else {
      const rgb = toRGB(screen);
      frames.push(`${i} ${vtime} ${opts.noHash ? '-' : createHash('sha1').update(rgb).digest('hex').slice(0, 16)}`);
      opts.onFrame?.(i, rgb);
    }
    opts.onFlip?.(i, vtime);
    if (limit !== undefined && i + 1 >= limit) throw new StopRun('frames');
  };
  let state: RunState | 'exception';
  let end: string;
  let error: unknown;
  try {
    state = rt.start().runUntil(opts.maxVtime ?? Infinity);
    // Every sys.exit() in the game passes no code, so the harness logs None.
    end = state === 'stopped' ? 'stop:frames' : state === 'returned' ? 'returned' : state === 'exit' ? 'sys.exit:None' : 'timeout';
  } catch (e) {
    state = 'exception';
    end = `exception:${pyTypeName(e)}`;
    error = e;
  }
  return { frames, audio: [...rt.pg.mix.log], state, end, vtime: rt.pg.vc.now, save_end: store.read(), error };
}
