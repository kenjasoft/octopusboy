// pygame.display: one 640x480 XRGB software screen. flip() publishes a copy of
// the framebuffer; the browser presenter draws the latest published frame.
import { Surface } from './surface.ts';

export type FlipHook = (screen: Surface, flipIndex: number, vtime: number) => void;

export class Display {
  screen: Surface | null = null;
  /** The last flipped frame (what the player sees). */
  readonly presented = new Uint32Array(640 * 480);
  flips = 0;
  onFlip: FlipHook | null = null;

  /** set_mode((640, 480), flags): a zero-filled XRGB surface. */
  set_mode(size: readonly [number, number]): Surface {
    if (size[0] !== 640 || size[1] !== 480) throw new Error('only 640x480 is modelled');
    this.screen = new Surface(640, 480, 'opaque');
    return this.screen;
  }

  get_surface(): Surface {
    if (!this.screen) throw new Error('pygame.error: video system not initialized');
    return this.screen;
  }

  flip(vtime: number): void {
    const s = this.get_surface();
    this.presented.set(s.px);
    const i = this.flips++;
    if (this.onFlip) this.onFlip(s, i, vtime);
  }
}
