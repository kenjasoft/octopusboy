// The "pygame" facade used by the transliterated game (src/game). One PG per
// launch: relaunch builds a new one (full reset). No DOM access here.
import { Display } from './display.ts';
import { EventSystem, type PgEvent } from './events.ts';
import { Font, type TextAtlas } from './font.ts';
import { loadConvertAlpha } from './image.ts';
import { Mixer, type MixerBackend, type Sound } from './mixer.ts';
import { MemoryStore, type SaveStore } from './storage.ts';
import { flip as flipSurface, rotate as rotateSurface, scale as scaleSurface, Surface } from './surface.ts';
import { Clock, VirtualClock, wait, type Blocking } from './time.ts';

/** Preloaded asset bytes, keyed by file name inside content/ (e.g. "title.png"). */
export interface AssetSource {
  file(name: string): Uint8Array;
  readonly atlas: TextAtlas;
  /**
   * Optional performance cache shared by every launch: loadConvertAlpha(file(name)),
   * decoded once. The returned surface is never modified (image.load hands out copies).
   */
  decoded?(name: string): Surface;
}

/** pygame.error. */
export class PygameError extends Error {
  constructor(msg: string) {
    super(`pygame.error: ${msg}`);
  }
}

// pygame.locals flag values used by main.py.
export const BLEND_RGB_ADD = 0x1;
export { RLEACCEL } from './surface.ts';

const baseName = (path: string): string => path.replace(/^.*[\\/]/, '');

export class PG {
  readonly vc = new VirtualClock();
  readonly ev = new EventSystem(this.vc);
  readonly disp = new Display();
  readonly mix: Mixer;
  /** Decoded PNGs (performance cache; convert_alpha() hands out copies). */
  private readonly decoded = new Map<string, Surface>();
  quitCalled = false;

  constructor(
    private readonly assets: AssetSource,
    backend: MixerBackend,
    /** content/sav.sav (survives a relaunch: the caller passes the same store). */
    readonly save: SaveStore = new MemoryStore(),
  ) {
    this.mix = new Mixer(this.vc, backend);
  }

  // pygame.init / pygame.quit
  init(): void {}
  quit(): void {
    this.quitCalled = true;
  }

  // pygame.time
  readonly time = {
    get_ticks: (): number => this.vc.now,
    wait: (ms: number): Blocking<number> => wait(this.vc, ms),
    Clock: (): Clock => new Clock(this.vc),
  };

  // pygame.event
  readonly event = {
    get: (): PgEvent[] => this.ev.get(),
    pump: (): void => this.ev.pump(),
    wait: (): Blocking<PgEvent> => this.ev.wait(),
    set_allowed: (types: null | number | readonly number[]): void => this.ev.set_allowed(types),
    get_allowed: (type: number): boolean => this.ev.get_allowed(type),
  };

  // pygame.key
  readonly key = {
    get_pressed: (): Uint8Array => this.ev.get_pressed(),
  };

  // pygame.mouse
  readonly mouse = {
    set_visible: (_v: boolean): void => {},
  };

  // pygame.display
  readonly display = {
    set_caption: (_s: string): void => {},
    set_icon: (_s: Surface): void => {},
    set_mode: (size: readonly [number, number], _flags = 0): Surface => this.disp.set_mode(size),
    get_surface: (): Surface => this.disp.get_surface(),
    flip: (): void => this.disp.flip(this.vc.now),
  };

  // pygame.mixer
  readonly mixer = {
    pre_init: (_freq: number, _size: number, _channels: number, _buffer: number): void => {},
    Sound: (filename: string): Sound => {
      // Mix_LoadWAV_RW on a missing file → pygame.error (content.load_sound turns it into SystemExit).
      this.assets.file(baseName(filename));
      return this.mix.Sound(filename);
    },
    stop: (): void => this.mix.stop(),
    pause: (): void => this.mix.pause(),
    unpause: (): void => this.mix.unpause(),
    music: {
      load: (filename: string): void => {
        this.assets.file(baseName(filename));
        this.mix.music.load(filename);
      },
      set_volume: (v: number): void => this.mix.music.set_volume(v),
      play: (loops = 0): void => this.mix.music.play(loops),
      stop: (): void => this.mix.music.stop(),
      pause: (): void => this.mix.music.pause(),
      unpause: (): void => this.mix.music.unpause(),
    },
  };

  // pygame.font
  readonly font = {
    Font: (_path: string, size: number): Font => new Font(this.assets.atlas, size),
  };

  // pygame.image
  readonly image = {
    load: (path: string) => {
      const name = baseName(path);
      let s = this.decoded.get(name);
      if (!s) {
        // IMG_Load failure (missing file, bad data) → pygame.error (image.c).
        try {
          s = this.assets.decoded ? this.assets.decoded(name) : loadConvertAlpha(this.assets.file(name));
        } catch (e) {
          throw new PygameError(`Couldn't open ${path}: ${(e as Error).message}`);
        }
        this.decoded.set(name, s);
      }
      const src = s;
      return {
        convert_alpha: (): Surface => src.freshCopy(),
      };
    },
  };

  // pygame.transform
  readonly transform = {
    scale: (s: Surface, size: readonly [number, number]): Surface => scaleSurface(s, size),
    rotate: (s: Surface, angle: number): Surface => rotateSurface(s, angle),
    flip: (s: Surface, x: boolean | number, y: boolean | number): Surface => flipSurface(s, x, y),
  };

  /** pygame.Surface((w, h)): display format (XRGB), no alpha, zero-filled. */
  Surface(size: readonly [number, number]): Surface {
    return new Surface(size[0], size[1], 'opaque');
  }
}
