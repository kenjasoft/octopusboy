// level.py
import { colorEq, type Surface } from '../engine/surface.ts';
import type { Runtime } from './runtime.ts';

type Rgba = [number, number, number, number];

/** `color != (0, 0, 0)` where `color` may be None (level.py:20-25): None is "not black". */
const notBlack = (c: Rgba | null): boolean => !(c !== null && colorEq(c, [0, 0, 0]));

export function level_module(rt: Runtime) {
  const pygame = rt.pg;
  const { filepath } = rt.content;
  const {
    Platform, AirPlatform, Enemy, Spikes, MovingPlatformVert, Finish, Coin, Spring,
    MovingPlatformHoriz, Sushi, Droplet, Lamp, Hydrant, Tower, TipGuy, Pole,
  } = rt.sprites;

  // level.py:6
  class Level {
    level: Surface;
    x: number;
    y: number;

    // level.py:8. A missing lvlN.png raises pygame.error (Game.__init__ and next_level catch it).
    constructor(lvl = 1) {
      this.level = pygame.image.load(filepath(`level-${lvl}.png`)).convert_alpha(); // "lvl%d.png" % lvl; change: assets renamed to kebab-case
      this.x = 0;
      this.y = 0;
      const height = this.level.get_height();
      for (let y = 0; y < height; y++) {
        this.y = y;
        const width = this.level.get_width();
        for (let x = 0; x < width; x++) {
          this.x = x;
          const color = this.level.get_at(this.x, this.y);
          if (colorEq(color, [0, 0, 0])) {
            let l = false;
            let r = false;
            let tile = 'middle';
            if (notBlack(this.get_at(0, -1)) && this.y !== 0) {
              tile = 'top';
            }
            if (notBlack(this.get_at(-1, 0))) {
              l = true;
            }
            if (notBlack(this.get_at(1, 0))) {
              r = true;
            }
            new Platform([this.x * 32, this.y * 32], tile, l, r);
          }
          if (colorEq(color, [255, 200, 0])) {
            new AirPlatform([this.x * 32, this.y * 32]);
          }
          if (colorEq(color, [0, 0, 255])) {
            new Enemy([this.x * 32, this.y * 32], 'leggy');
          }
          if (colorEq(color, [0, 255, 255])) {
            new Enemy([this.x * 32, this.y * 32], 'smiley');
          }
          if (colorEq(color, [255, 0, 255])) {
            new Enemy([this.x * 32, this.y * 32], 'shooty');
          }
          if (colorEq(color, [211, 0, 211])) {
            new Enemy([this.x * 32 - 13, this.y * 32 + 4], 'birdie');
          }
          if (colorEq(color, [255, 0, 0])) {
            new MovingPlatformVert([this.x * 32, this.y * 32], 1, 48);
          }
          if (colorEq(color, [255, 28, 28])) {
            new MovingPlatformVert([this.x * 32, this.y * 32], 1, 48, 'right');
          }
          if (colorEq(color, [255, 56, 56])) {
            new MovingPlatformVert([this.x * 32, this.y * 32], 1, 48, 'left');
          }
          if (colorEq(color, [255, 0, 50])) {
            new MovingPlatformHoriz([this.x * 32, this.y * 32], 1, 48);
          }
          if (colorEq(color, [255, 84, 84])) {
            new MovingPlatformHoriz([this.x * 32, this.y * 32], 1, 48, 'right');
          }
          if (colorEq(color, [255, 112, 112])) {
            new MovingPlatformHoriz([this.x * 32, this.y * 32], 1, 48, 'left');
          }
          if (colorEq(color, [255, 255, 0])) {
            new Coin([this.x * 32 + 2, this.y * 32 + 2]);
          }
          if (colorEq(color, [178, 0, 255])) {
            new Droplet([this.x * 32 + 1, this.y * 32 + 2]);
          }
          if (colorEq(color, [127, 106, 0])) {
            new Lamp([this.x * 32, this.y * 32 - 82]);
          }
          if (colorEq(color, [0, 127, 14])) {
            new Hydrant([this.x * 32, this.y * 32 - 18]);
          }
          if (colorEq(color, [128, 128, 128])) {
            new Tower([this.x * 32, this.y * 32]);
          }
          if (colorEq(color, [0, 255, 0])) {
            new Finish([this.x * 32 - 8, this.y * 32 - 32]);
          }
          if (colorEq(color, [200, 200, 200])) {
            new Spikes([this.x * 32, this.y * 32]);
          }
          if (colorEq(color, [0, 200, 0])) {
            new Spring([this.x * 32, this.y * 32]);
          }
          if (colorEq(color, [171, 54, 37])) {
            new Sushi([this.x * 32 + 1, this.y * 32 + 3]);
          }
          if (colorEq(color, [75, 200, 250])) {
            new TipGuy([this.x * 32, this.y * 32], true);
          }
          if (colorEq(color, [75, 200, 230])) {
            new TipGuy([this.x * 32, this.y * 32], false);
          }
          if (colorEq(color, [255, 155, 255])) {
            new Pole([this.x * 32 - 2, this.y * 32 - 106]);
          }
        }
      }
    }

    // level.py:73. Bare except: get_at out of range (IndexError) → None.
    get_at(dx: number, dy: number): Rgba | null {
      try {
        return this.level.get_at(this.x + dx, this.y + dy);
      } catch {
        return null;
      }
    }

    // level.py:79
    get_size(): [number, number] {
      return [this.level.get_size()[0] * 32, this.level.get_size()[1] * 32];
    }
  }

  return { Level };
}

export type Level = InstanceType<ReturnType<typeof level_module>['Level']>;
