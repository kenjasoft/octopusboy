// titlescreen.py
import { KEYDOWN, KEYUP, K_ESCAPE, QUIT } from '../engine/events.ts';
import type { Font } from '../engine/font.ts';
import { pyDiv, pyMod } from '../engine/pymath.ts';
import type { Surface } from '../engine/surface.ts';
import type { Blocking, Clock } from '../engine/time.ts';
import type { Game as GameT } from './game.ts';
import type { Menu as MenuT } from './menu.ts';
import { sys } from './py.ts';
import type { Runtime } from './runtime.ts';

export function titlescreen_module(rt: Runtime) {
  const pygame = rt.pg;
  const random = rt.random;
  const globals = rt.globals;
  const { filepath, load_sound } = rt.content;
  const { Menu } = rt.menu;
  const { Game, cutscene, load_image } = rt.game;

  // titlescreen.py:10 `global game`. Set by TitleScreen.__init__ (None) and by
  // ContinueGame after its Game returns; RunGame never sets it.
  let game: GameT | null = null;
  /** Change: "yes" on the CONTINUE? screen sets this; the new game starts after the old one has ended. */
  let pendingContinue = false;
  function requestContinue(): void {
    pendingContinue = true;
  }
  function continuePending(): boolean {
    return pendingContinue;
  }

  // titlescreen.py:12
  function* RunGame(screen: Surface, skip: number): Blocking {
    pygame.mixer.stop();
    pygame.mixer.music.stop();
    load_sound('menu-start.wav').play();
    yield* new Game().__init__(screen, false, skip);
    if (pendingContinue) yield* ContinueGame(screen, 0); // change: see requestContinue
  }

  // titlescreen.py:18
  // Change: a loop. Each "yes" on CONTINUE? starts the next game here, after the
  // previous game has ended, so the call depth and memory stay constant.
  function* ContinueGame(screen: Surface, skip: number): Blocking {
    do {
      pendingContinue = false;
      pygame.mixer.stop();
      pygame.mixer.music.stop();
      load_sound('menu-start.wav').play();
      if (game !== null) {
        game.running = 0;
        game = null;
      }
      // `game = Game(...)`: the name is bound only after the whole Game has run.
      const g = new Game();
      yield* g.__init__(screen, true, skip);
      game = g;
      skip = 0;
    } while (pendingContinue);
  }

  // titlescreen.py:28
  function* Help(screen: Surface): Blocking {
    yield* cutscene(screen, ['',
      '',
      '',
      '',
      '',
      '',
      '',
      'help',
      '',
      '',
      '',
      '',
      '                         move: arrow',
      '                                keys',
      '                         jump: z    ',
      '                           hit: x     ',
      '                         pause: enter ',
      '                         quit: esc  '], 'help.png');
  }

  // titlescreen.py:48
  function* Credits(screen: Surface): Blocking {
    yield* cutscene(screen, ['',
      '',
      '',
      '',
      '',
      '',
      '',
      'credits',
      '',
      '',
      '',
      '',
      'graphics                         ',
      '       &                         ',
      '   sound                         ',
      '       &                         ',
      '    code                         ',
      // change: new author name. Each line is centered with its trailing spaces
      // (16 px monospace), and the column is right-aligned at x=184. The name has
      // 10 characters, so it has 27 spaces: it ends at x=184 and starts at x=24.
      'kenjasoft<                           '], 'credits.png');
  }

  // titlescreen.py:68
  class TitleScreen {
    declare screen: Surface;
    declare frame: number;
    declare menu: MenuT;
    declare bg: Surface;
    declare sleepy: Surface;
    declare font: Font;
    declare titleFont: Font;
    declare renTitle: Surface;
    declare renSub1: Surface;
    declare renSub2: Surface;
    declare fontZ1: Surface;
    declare fontZ2: Surface;
    declare fontZ3: Surface;
    declare towerImages: Surface[];
    declare randNum: number;
    declare zcount: number;
    declare titleY: number;
    declare menuY: number;
    declare subX1: number;
    declare subX2: number;
    declare keyblock: boolean;
    declare clock: Clock;

    // titlescreen.py:70. `TitleScreen(screen, skip)` is `yield* new TitleScreen().__init__(screen, skip)`.
    *__init__(screen: Surface, skip: number): Blocking {
      this.screen = screen;
      game = null;
      if (skip === 1) {
        pygame.event.set_allowed([QUIT, KEYDOWN, KEYUP]);
        yield* RunGame(screen, skip);
      } else if (skip === 2) {
        pygame.event.set_allowed([QUIT, KEYDOWN, KEYUP]);
        yield* ContinueGame(screen, skip);
      }

      this.frame = 0;
      this.menu = new Menu(['start', () => RunGame(screen, 0)], ['continue', () => ContinueGame(screen, 0)], ['help', () => Help(screen)], ['credits', () => Credits(screen)], ['quit', sys.exit]);
      this.menu.set_highlight_color(globals.purple);
      this.menu.set_normal_color(globals.white);
      this.menu.set_font(pygame.font.Font(filepath('font.ttf'), 16));
      // change: the asset files have kebab-case names (asset-name.png); the old names are in git history.
      this.bg = load_image('background.png');
      this.sleepy = load_image('sleeping.png');
      this.font = pygame.font.Font(filepath('font.ttf'), 16);
      this.titleFont = pygame.font.Font(filepath('font.ttf'), 32);
      this.renTitle = this.titleFont.render('OctopusBoy', 1, globals.purple);
      this.renSub1 = this.font.render('kenjasoft', 1, globals.white); // change: new author name
      this.renSub2 = this.font.render('© 2015', 1, globals.white); // u"© 2015"
      this.fontZ1 = pygame.font.Font(filepath('font.ttf'), 6).render('z', 1, globals.white);
      this.fontZ2 = pygame.font.Font(filepath('font.ttf'), 8).render('z', 1, globals.white);
      this.fontZ3 = pygame.font.Font(filepath('font.ttf'), 10).render('z', 1, globals.white);
      this.towerImages = [];
      for (let i = 1; i < 8; i++) this.towerImages.push(load_image(`skyline-${i}.png`)); // "skyline%d.png" % i
      const music = load_sound(`city-${random.randint(1, 4)}.ogg`); // "city%d.ogg" % random.randint(1,4)
      this.randNum = random.randint(0, 6);
      this.zcount = 0;

      this.titleY = -70;
      this.menuY = 530;
      this.subX1 = 680;
      this.subX2 = -150;
      this.keyblock = false;

      this.clock = pygame.time.Clock();
      const events = pygame.event.get();
      yield* this.menu.update(events);
      this.menu.draw(this.screen);
      music.play();
      yield* this.main_loop();
    }

    // titlescreen.py:114
    *main_loop(): Blocking {
      for (;;) {
        rt.pauseRequested = false; // change: auto-pause applies only to a running level
        this.frame -= 2;
        yield* this.clock.tick(55);

        const events = pygame.event.get();
        yield* this.menu.update(events); // a whole Game / cutscene may run in here
        for (const e of events) {
          if (e.type === QUIT) {
            pygame.quit();
            return;
          }
          if (e.type === KEYDOWN && e.key === K_ESCAPE) {
            pygame.mixer.stop();
            pygame.mixer.music.stop();
            pygame.quit();
            return;
          }
        }

        // (-320/12) + self.frame / 12 % 640 (Python 2 floor division and modulo)
        this.screen.blit(this.bg, [pyDiv(-320, 12) + pyMod(pyDiv(this.frame, 12), 640), 0]);
        this.screen.blit(this.bg, [pyDiv(-320, 12) + pyMod(pyDiv(this.frame, 12), 640) + 640, 0]);
        this.screen.blit(this.bg, [pyDiv(-320, 12) + pyMod(pyDiv(this.frame, 12), 640) - 640, 0]);

        if (this.titleY !== 190) this.titleY += 1;
        if (this.subX1 >= 329.0) this.subX1 -= 1.35;
        if (this.subX2 < 199.65) this.subX2 += 1.35;
        if (this.menuY !== 400) this.menuY -= .5;
        else if (this.keyblock === false) {
          pygame.event.set_allowed([QUIT, KEYDOWN, KEYUP]); // pumps and drains
          this.keyblock = true;
        }

        this.screen.blit(this.towerImages[this.randNum], [0, 0]);
        this.screen.blit(this.renTitle, [320 - pyDiv(this.renTitle.get_width(), 2), this.titleY]);
        // change: "kenjasoft" is 32 px wider than the old 7-character name. Both parts of
        // the line stop 16 px further left, so "© 2015  kenjasoft" stays centered under the title.
        this.screen.blit(this.renSub1, [this.subX1 - 16, 230]);
        this.screen.blit(this.renSub2, [this.subX2 - 16, 230]);
        this.screen.blit(this.sleepy, [480, 300]);

        this.zcount += 1;
        if (this.zcount > 95 && this.zcount <= 335) this.screen.blit(this.fontZ1, [567, 285]);
        if (this.zcount > 175 && this.zcount <= 335) this.screen.blit(this.fontZ2, [560, 275]);
        if (this.zcount > 255 && this.zcount <= 335) this.screen.blit(this.fontZ3, [570, 263]);
        if (this.zcount > 335) this.zcount = 0;

        this.menu.center_at(320, this.menuY);
        if (this.menuY === 400) {
          this.menu.draw(this.screen);
        }

        pygame.display.flip();

        yield* pygame.time.wait(10);
      }
    }
  }

  return { RunGame, ContinueGame, Help, Credits, TitleScreen, requestContinue, continuePending, get game(): GameT | null { return game; } };
}
