// One launch of the game. Every Python module is a factory that runs once per
// Runtime, so module globals (globals.exp, globals.camerax, sprites.frame,
// titlescreen.game) and class attributes (Player.right_images, X.groups,
// Enemy.player, Pole.images, ...) reset on relaunch (PLAN.md Phase 3).
// The save file (content/sav.sav) is the caller's SaveStore: it survives a relaunch.
// No DOM access here.
import { NullMixer, type MixerBackend } from '../engine/mixer.ts';
import { PG, type AssetSource } from '../engine/pg.ts';
import { PyRandom } from '../engine/random.ts';
import { Scheduler } from '../engine/scheduler.ts';
import { MemoryStore, type SaveStore } from '../engine/storage.ts';
import type { Surface } from '../engine/surface.ts';
import { content_module } from './content.ts';
import { cutscene_module } from './cutscene.ts';
import { game_module } from './game.ts';
import { globals_module } from './globals.ts';
import { level_module } from './level.ts';
import { main_module } from './main.ts';
import { menu_module } from './menu.ts';
import { sprites_module } from './sprites.ts';
import { titlescreen_module } from './titlescreen.ts';

export interface RuntimeOptions {
  /** random.seed(seed). Production uses 128 random bits, like Python's urandom seeding. */
  seed: number | bigint;
  /** content/sav.sav. Default: a new empty store (no file). */
  save?: SaveStore;
  /** DEV CHEAT (`?invincible` in `npm run dev` only): infinite hearts, a hit does not take one. */
  invincible?: boolean;
  /**
   * The content.load_image cache (performance only, PLAN.md Phase 3): pass one map
   * to share it across launches (the browser fills it before the gate with
   * warmImageCache). Default: a new map for this launch.
   */
  imageCache?: Map<string, Surface>;
}

/**
 * Fill `cache` with the load_image result of each file, through the game's own
 * content.load_image (same code, same pixels), and compute each blit cache.
 * The browser calls it once per page, before the gate opens.
 */
export function warmImageCache(assets: AssetSource, cache: Map<string, Surface>, files: readonly string[]): void {
  const rt = new Runtime(assets, new NullMixer(), { seed: 0, imageCache: cache });
  for (const f of files) {
    rt.content.load_image(f);
    cache.get(rt.content.filepath(f))!.prepareBlit();
  }
}

export class Runtime {
  readonly pg: PG;
  /** The process-wide Python `random` module state. */
  readonly random: PyRandom;
  /** Performance cache for content.load_image (scaled results; callers get copies). */
  readonly imageCache: Map<string, Surface>;
  /** DEV CHEAT, see RuntimeOptions.invincible. Always false in tests and in the production build. */
  readonly invincible: boolean;
  /**
   * Set by the browser when the page loses focus or is hidden. A running level
   * pauses at its next possible frame (Game.main_loop); the title and the
   * cutscenes clear it (nothing to pause there).
   */
  pauseRequested = false;

  // Modules. Python imports them in a cycle (main → titlescreen → game → cutscene →
  // titlescreen); the port builds them in dependency order, and cutscene.Yes looks up
  // titlescreen.ContinueGame at call time, as Python does.
  readonly content: ReturnType<typeof content_module>;
  readonly globals: ReturnType<typeof globals_module>;
  readonly sprites: ReturnType<typeof sprites_module>;
  readonly level: ReturnType<typeof level_module>;
  readonly menu: ReturnType<typeof menu_module>;
  readonly cutscene: ReturnType<typeof cutscene_module>;
  readonly game: ReturnType<typeof game_module>;
  readonly titlescreen: ReturnType<typeof titlescreen_module>;
  readonly main: ReturnType<typeof main_module>;

  constructor(assets: AssetSource, backend: MixerBackend, opts: RuntimeOptions) {
    this.pg = new PG(assets, backend, opts.save ?? new MemoryStore());
    this.random = new PyRandom(opts.seed);
    this.invincible = opts.invincible ?? false;
    this.imageCache = opts.imageCache ?? new Map();
    this.content = content_module(this);
    this.globals = globals_module();
    this.sprites = sprites_module(this);
    this.level = level_module(this);
    this.menu = menu_module(this);
    this.cutscene = cutscene_module(this);
    this.game = game_module(this);
    this.titlescreen = titlescreen_module(this);
    this.main = main_module(this);
  }

  /** A scheduler that runs the cx_Freeze `__main__`: `import main; main.main(0)`. */
  start(): Scheduler {
    return new Scheduler(this.pg.vc, this.main.main(0));
  }
}
