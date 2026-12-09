// cutscene.py
import { KEYDOWN, K_ESCAPE, K_RETURN, K_SPACE, QUIT } from '../engine/events.ts';
import { pyDiv } from '../engine/pymath.ts';
import type { Surface } from '../engine/surface.ts';
import type { Blocking } from '../engine/time.ts';
import type { Menu as MenuT } from './menu.ts';
import { sys } from './py.ts';
import type { Runtime } from './runtime.ts';

export function cutscene_module(rt: Runtime) {
  const pygame = rt.pg;
  const globals = rt.globals;
  const { Menu } = rt.menu;
  const { filepath, load_image } = rt.content;

  // cutscene.py:9. Module global, never changed: Yes() and No() assign a local `quit`.
  const mod = { quit: false };
  /** Reads the module global at each check (as Python does). */
  const quitNow = (): boolean => mod.quit;

  // cutscene.py:11. Change: the original ran a whole new Game in here, inside the old
  // one, so every continue kept the old game in memory. Now "yes" only asks for a
  // continue: the CONTINUE? screen returns, the old game ends, and
  // titlescreen.RunGame/ContinueGame start the new game (titlescreen.ts).
  function Yes(_screen: Surface, _skip: number): void {
    rt.titlescreen.requestContinue();
    const quit = true; // a local (no `global quit`)
    void quit;
  }

  // cutscene.py:15
  function No(): void {
    const quit = true; // a local (no `global quit`)
    void quit;
  }

  // cutscene.py:18
  function* cutscene(screen: Surface, text: readonly string[], img: string | null, bigcutscene = false, continueScreen = false): Blocking {
    const src = filepath('font.ttf');
    const font = pygame.font.Font(src, 16);
    const fontL = pygame.font.Font(src, 24);
    const titleFont = pygame.font.Font(src, 20);
    const black = pygame.Surface([640, 480]);
    black.fill(globals.purple);
    const images: Surface[] = [];
    let alpha = 255;
    let intro = true;
    let imagetimer = 0;
    let outro = false;
    const height = text.length * (font.get_height() + 3);
    let image: Surface;
    if (img === null) {
      image = pygame.Surface([640, height]);
    } else if (img.includes(';')) {
      const imglist = img.split(';'); // string.split(img, ";")
      for (const i of imglist) {
        images.push(load_image(i));
      }
      image = images[0];
    } else {
      image = load_image(img);
    }
    let y = 0;
    if (bigcutscene === false) {
      for (const line of text) {
        if (line === 'credits') {
          const ren = titleFont.render(line, 1, globals.white, globals.black);
          image.blit(ren, [36, y * (font.get_height() + 3)]);
        } else if (line === 'help') {
          const ren = titleFont.render(line, 1, globals.white, globals.black);
          image.blit(ren, [416, y * (font.get_height() + 3)]);
        } else if (line.includes('kenjasoft') || line.includes('mawia')) { // change: new credits name (drawn in black)
          const ren = font.render(line, 1, globals.black);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (font.get_height() + 3)]);
        } else if (line.includes('m ') && line.includes('s')) {
          const ren = titleFont.render(line, 1, globals.white, globals.black);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (font.get_height() + 3)]);
        } else if (line.includes('GAME OVER')) {
          const ren = fontL.render(line, 1, globals.white);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (fontL.get_height() + 3)]);
        } else if (line.includes('CONTINUE?')) {
          const ren = fontL.render(line, 1, globals.white);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (fontL.get_height() + 3)]);
        } else {
          const ren = font.render(line, 1, globals.white);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (font.get_height() + 3)]);
        }
        y += 1;
      }
    } else {
      for (const line of text) {
        if (line.includes('FIN')) {
          const ren = fontL.render(line, 1, globals.black);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (fontL.get_height() + 3)]);
        } else {
          const ren = fontL.render(line, 1, globals.white);
          image.blit(ren, [320 - pyDiv(ren.get_width(), 2), y * (fontL.get_height() + 3)]);
        }
        y += 1;
      }
    }
    let menu: MenuT | null = null;
    if (continueScreen === true) {
      menu = new Menu(['yes', () => Yes(screen, 0)], ['no', () => No()]);
      menu.set_highlight_color(globals.purple);
      menu.set_normal_color(globals.white);
      menu.set_font(pygame.font.Font(filepath('font.ttf'), 20));
      const events = pygame.event.get();
      yield* menu.update(events);
      if (rt.titlescreen.continuePending()) return; // change: "yes" ends this screen at once
      menu.draw(screen);
    }
    for (;;) {
      rt.pauseRequested = false; // change: auto-pause applies only to a running level
      if (quitNow() === true) {
        return;
      }
      yield* pygame.time.wait(10);

      const events = pygame.event.get();
      if (continueScreen) {
        yield* menu!.update(events);
        if (rt.titlescreen.continuePending()) return; // change: "yes" ends this screen at once
      }
      for (const e of events) {
        if (e.type === QUIT) {
          sys.exit();
        }
        if (e.type === KEYDOWN) {
          if (e.key === K_ESCAPE) {
            pygame.mixer.stop();
            pygame.mixer.music.stop();
            return;
          }
          // Change: on the CONTINUE? screen only Return chooses (Space always meant "no").
          if (e.key === K_RETURN || (e.key === K_SPACE && !continueScreen)) {
            if (continueScreen) {
              return;
            }
            intro = false;
            outro = true;
          }
        }
      }
      if (intro) {
        if (alpha > 0) {
          alpha -= 5;
        }
      }
      if (outro) {
        if (alpha < 255) {
          alpha += 5;
        } else {
          return;
        }
      }
      if (images.length > 0) {
        image = images[0];
        if (imagetimer > 50 && imagetimer <= 75) {
          image = images[1];
        } else if (imagetimer > 75 && imagetimer <= 100) {
          image = images[2];
        } else if (imagetimer > 100) {
          image = images[3];
          const tmpren = fontL.render('YOU OPEN YOUR EYES', 1, globals.white);
          image.blit(tmpren, [320 - pyDiv(tmpren.get_width(), 2), 2 * (fontL.get_height() + 3)]);
        }
      }
      black.set_alpha(alpha);
      if (quitNow() === true) {
        return;
      }
      screen.fill([0, 0, 0]);
      screen.blit(image, [0, 240 - pyDiv(image.get_height(), 2)]);
      screen.blit(black, [0, 0]);
      if (continueScreen) {
        menu!.center_at(320, 400);
        menu!.draw(screen);
      }
      if (quitNow() === true) {
        return;
      }
      pygame.display.flip();
      imagetimer += 1;
    }
  }

  return { get quit(): boolean { return mod.quit; }, Yes, No, cutscene, filepath };
}
