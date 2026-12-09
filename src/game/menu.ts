// menu.py
import { KEYDOWN, K_DOWN, K_RETURN, K_UP, type PgEvent } from '../engine/events.ts';
import type { Font } from '../engine/font.ts';
import type { Sound } from '../engine/mixer.ts';
import { pyDiv, pyIndex } from '../engine/pymath.ts';
import type { Surface } from '../engine/surface.ts';
import type { Blocking } from '../engine/time.ts';
import type { Runtime } from './runtime.ts';

type Color = readonly number[];
/** A menu entry `[text, callable]`. A callable that blocks returns a generator; sys.exit throws. */
export type MenuOption = readonly [string, () => Blocking<unknown> | void];

export function menu_module(rt: Runtime) {
  const pygame = rt.pg;
  const { filepath, load_sound } = rt.content;

  // menu.py:4
  class Menu {
    options: readonly MenuOption[];
    x: number;
    y: number;
    font: Font;
    selectsound: Sound;
    startsound: Sound;
    option: number;
    width: number;
    color: Color;
    hcolor: Color;
    height: number;

    // menu.py:6
    constructor(...options: MenuOption[]) {
      this.options = options;
      this.x = 0;
      this.y = 0;
      this.font = pygame.font.Font(filepath('font.ttf'), 16);
      // change: the asset files have kebab-case names (asset-name.png); the old names are in git history.
      this.selectsound = load_sound('menu-select.wav');
      this.startsound = load_sound('menu-start.wav');
      this.option = 0;
      this.width = 1;
      this.color = [0, 0, 0];
      this.hcolor = [255, 255, 255];
      this.height = this.options.length * this.font.get_height();
      for (const o of this.options) {
        const text = o[0];
        const ren = this.font.render(text, 1, [0, 0, 0]);
        if (ren.get_width() > this.width) {
          this.width = ren.get_width();
        }
      }
    }

    // menu.py:24
    draw(surface: Surface): void {
      let i = 0;
      for (const o of this.options) {
        let clr: Color;
        if (i === this.option) {
          clr = this.hcolor;
        } else {
          clr = this.color;
        }
        const text = o[0];
        const ren = this.font.render(text, 1, clr);
        if (ren.get_width() > this.width) {
          this.width = ren.get_width();
        }
        // x is an int; y may be a float (TitleScreen menuY): blit truncates.
        surface.blit(ren, [(this.x + pyDiv(this.width, 2)) - pyDiv(ren.get_width(), 2), this.y + i * (this.font.get_height() + 4)]);
        i += 1;
      }
    }

    // menu.py:38. A callback runs inside this loop (a whole Game may run here);
    // the remaining events of the list are processed after it returns.
    *update(events: readonly PgEvent[]): Blocking {
      for (const e of events) {
        if (e.type === KEYDOWN) {
          if (e.key === K_DOWN) {
            this.selectsound.play();
            this.option += 1;
            if (this.option > this.options.length - 1) this.option = 0; // change: wrap at once
          }
          if (e.key === K_UP) {
            this.selectsound.play();
            this.option -= 1;
            if (this.option < 0) this.option = this.options.length - 1; // change: wrap at once
          }
          if (e.key === K_RETURN) {
            this.startsound.play();
            // Change: the index always is valid here (it wraps at once above). The original
            // wrapped only after the loop, so DOWN/UP + RETURN in one batch crashed or quit.
            const r = pyIndex(this.options, this.option)[1]();
            if (r) yield* r;
          }
        }
      }
      if (this.option > this.options.length - 1) {
        this.option = 0;
      }
      if (this.option < 0) {
        this.option = this.options.length - 1;
      }
    }

    // menu.py:55
    set_pos(x: number, y: number): void {
      this.x = x;
      this.y = y;
    }

    // menu.py:59
    set_font(font: Font): void {
      this.font = font;
    }

    // menu.py:62
    set_highlight_color(color: Color): void {
      this.hcolor = color;
    }

    // menu.py:65
    set_normal_color(color: Color): void {
      this.color = color;
    }

    // menu.py:68. y may be a float (TitleScreen menuY); width and height are ints.
    center_at(x: number, y: number): void {
      this.x = x - pyDiv(this.width, 2);
      this.y = y - pyDiv(this.height, 2);
    }
  }

  return { Menu };
}

export type Menu = InstanceType<ReturnType<typeof menu_module>['Menu']>;
