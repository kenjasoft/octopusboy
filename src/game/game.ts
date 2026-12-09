// game.py. Ported from the version inside the shipped exe; "(exe)" marks its 3
// differences from the published source. Line references are to that Python file.
import { KEYDOWN, KEYUP, K_ESCAPE, K_RETURN, K_x, K_z, QUIT } from '../engine/events.ts';
import type { Font } from '../engine/font.ts';
import type { Sound } from '../engine/mixer.ts';
import { urlsafe_b64decode, urlsafe_b64encode } from '../engine/pybase64.ts';
import { inRange, pyDiv, pyFmod, pyFormat, pyIndex, pyIntOfStr, pyMod } from '../engine/pymath.ts';
import { Rect } from '../engine/rect.ts';
import { OrderedUpdates, Sprite } from '../engine/sprite.ts';
import { textModeRead, textModeWrite } from '../engine/storage.ts';
import type { Surface } from '../engine/surface.ts';
import type { Blocking, Clock } from '../engine/time.ts';
import type { Level as LevelT } from './level.ts';
import { notNone, sys } from './py.ts';
import type { Runtime } from './runtime.ts';
import type { Boss as BossT, Brother as BrotherT, Collidable, Conversations as ConversationsT, Enemy as EnemyT, Player as PlayerT } from './sprites.ts';

const SAVE_KEY = 'c0327d5d-23cf-4e19-a709-2d732c1498ca';

// game.py:103. `clear` and the result are Python 2 byte strings (char codes 0..255).
export function encode(key: string, clear: string): string {
  const enc: string[] = [];
  for (let i = 0; i < clear.length; i++) {
    const key_c = key[pyMod(i, key.length)];
    const enc_c = String.fromCharCode(pyMod(clear.charCodeAt(i) + key_c.charCodeAt(0), 256));
    enc.push(enc_c);
  }
  return urlsafe_b64encode(enc.join(''));
}

// game.py:111
export function decode(key: string, encIn: string): string {
  const dec: string[] = [];
  const enc = urlsafe_b64decode(encIn);
  for (let i = 0; i < enc.length; i++) {
    const key_c = key[pyMod(i, key.length)];
    const dec_c = String.fromCharCode(pyMod(256 + enc.charCodeAt(i) - key_c.charCodeAt(0), 256));
    dec.push(dec_c);
  }
  return dec.join('');
}

export function game_module(rt: Runtime) {
  const pygame = rt.pg;
  const random = rt.random;
  const globals = rt.globals;
  const { filepath, cutscene } = rt.cutscene;
  const { load_image, load_sound, play_music, stop_music } = rt.content;
  const {
    Player, Platform, MovingPlatformVert, MovingPlatformHoriz, Enemy, Inker, Glow, ItemRise, LevelUp, Sushi, Heart,
    EnemyDie, Coin, ItemDie, PlayerDie, Finish, Spikes, EnemyShot, Spring, AirPlatform, Droplet, Lamp, Hydrant,
    Tower, TipGuy, Conversations, Pole, Boss, Brother,
  } = rt.sprites;
  const { Level } = rt.level;
  /** pygame.sprite.Sprite.kill(s): the base kill, never an override. */
  const spriteKill = (s: Sprite): void => Sprite.prototype.kill.call(s);

  // game.py:13
  function RelRect(actor: Collidable, camera: Camera): Rect {
    return new Rect(actor.rect.x - camera.rect.x, actor.rect.y, actor.rect.w, actor.rect.h);
  }

  // game.py:16
  class Camera {
    lvl: number;
    player: PlayerT;
    rect: Rect;
    world: Rect;
    reachedAutoScrollThreshold: boolean;
    defeathimren: Surface;
    defeathim: boolean;
    alive: boolean;

    // game.py:17
    constructor(player: PlayerT, width: number, level: number) {
      this.lvl = level;
      this.player = player;
      this.rect = pygame.display.get_surface().get_rect();
      this.world = new Rect(0, 0, width, 480);
      this.rect.center = this.player.rect.center;
      this.reachedAutoScrollThreshold = false;
      this.defeathimren = pygame.font.Font(filepath('font.ttf'), 24).render('                       DEFEAT HIM                       ', 1, globals.white, globals.black);
      this.defeathim = false;
      this.alive = true;
      globals.camerax = this.rect.centerx;
    }

    // game.py:28. Blocks (flip + wait) once for DEFEAT HIM; the exe has no set_allowed here (exe).
    *update(): Blocking {
      if ([-6, -12, -15].includes(this.lvl)) {
        this.player.rect.y -= 20;
      } else if (!([6, 12, 15].includes(this.lvl))) {
        if (this.player.rect.centerx > this.rect.centerx + 64) {
          this.rect.centerx = this.player.rect.centerx - 64;
        }

        if (this.player.rect.centerx < this.rect.centerx - 64) {
          this.rect.centerx = this.player.rect.centerx + 64;
        }
      } else {
        if (this.player.rect.centerx > 120 || this.reachedAutoScrollThreshold) {
          this.reachedAutoScrollThreshold = true;
          if (this.alive === true) {
            if (this.lvl === 12) {
              this.rect.centerx += 2;
            } else if ([6, 15].includes(this.lvl)) {
              if (this.lvl === 15 && this.player.rect.centerx >= 2900) {
                this.rect.centerx += 4;
              } else {
                this.rect.centerx += 1;
              }
            }
            if (this.lvl === 15 && globals.camerax === this.rect.centerx && this.defeathim === false) {
              pygame.display.get_surface().blit(this.defeathimren, [320 - pyDiv(this.defeathimren.get_width(), 2), 240]);
              pygame.display.flip();
              yield* pygame.time.wait(1500);
              this.defeathim = true;
            }
          }
        }
      }

      globals.camerax = this.rect.centerx;
      this.rect.clamp_ip(this.world);
    }

    // game.py:57
    draw_sprites(surf: Surface, sprites: OrderedUpdates, players: OrderedUpdates, lamps: OrderedUpdates, hydrants: OrderedUpdates,
      towers: OrderedUpdates, enemydie: OrderedUpdates, enemies: OrderedUpdates, playerdie: OrderedUpdates, itemrise: OrderedUpdates,
      conversations: OrderedUpdates, tipguy: OrderedUpdates, poles: OrderedUpdates, bosses: OrderedUpdates, brothers: OrderedUpdates): void {
      const draw = (group: OrderedUpdates): void => {
        for (const s of group as Iterable<Collidable>) {
          if (s.rect.colliderect(this.rect)) {
            surf.blit(s.image, RelRect(s, this));
          }
        }
      };
      draw(towers);
      for (const s of sprites as Iterable<Collidable>) {
        const g = s.groups; // `X in s.groups`: the class attribute tuple
        if (g.includes(players) || g.includes(lamps) || g.includes(hydrants) || g.includes(towers) || g.includes(enemydie) ||
          g.includes(enemies) || g.includes(playerdie) || g.includes(itemrise) || g.includes(conversations) || g.includes(tipguy) ||
          g.includes(poles) || g.includes(bosses) || g.includes(brothers)) {
          continue;
        } else if (s.rect.colliderect(this.rect)) {
          surf.blit(s.image, RelRect(s, this));
        }
      }
      draw(itemrise);
      draw(tipguy);
      draw(players);
      draw(bosses);
      draw(brothers);
      draw(lamps);
      draw(hydrants);
      draw(poles);
      draw(enemies);
      draw(enemydie);
      draw(conversations);
      draw(playerdie);
    }
  }

  // game.py:120
  function save_level(lvl: number): void {
    const enc = encode(SAVE_KEY, String(lvl));
    pygame.save.write(textModeWrite(String(enc))); // open(filepath("sav.sav"), "w").write(str(lvl))
  }

  // game.py:124. Bare except: a missing file (IOError), bad base64 (TypeError) or a
  // non-integer (ValueError) rewrites the file with encode("1") and returns 1.
  function get_saved_level(): number {
    try {
      const raw = pygame.save.read(); // open(file).read(): MSVCRT text mode
      if (raw === null) throw new Error('IOError: No such file or directory');
      return pyIntOfStr(decode(SAVE_KEY, textModeRead(raw)));
    } catch {
      pygame.save.write(textModeWrite(String(encode(SAVE_KEY, String(1)))));
      return 1;
    }
  }

  // game.py:132
  class Game {
    declare screen: Surface;
    declare pause: boolean;
    declare lamps: OrderedUpdates;
    declare poles: OrderedUpdates;
    declare hydrants: OrderedUpdates;
    declare towers: OrderedUpdates;
    declare glow: OrderedUpdates;
    declare itemrise: OrderedUpdates;
    declare sprites: OrderedUpdates;
    declare players: OrderedUpdates;
    declare platforms: OrderedUpdates;
    declare movingplatforms: OrderedUpdates;
    declare ink: OrderedUpdates;
    declare enemies: OrderedUpdates;
    declare nomoveplatforms: OrderedUpdates;
    declare coins: OrderedUpdates;
    declare playerdying: OrderedUpdates;
    declare finish: OrderedUpdates;
    declare droplets: OrderedUpdates;
    declare hearts: OrderedUpdates;
    declare levelups: OrderedUpdates;
    declare sushis: OrderedUpdates;
    declare spikes: OrderedUpdates;
    declare shots: OrderedUpdates;
    declare springs: OrderedUpdates;
    declare enemydie: OrderedUpdates;
    declare itemdie: OrderedUpdates;
    declare tipguy: OrderedUpdates;
    declare conversations: OrderedUpdates;
    declare bosses: OrderedUpdates;
    declare brothers: OrderedUpdates;
    declare skyline: Surface[];
    declare nextlevelsound: Sound;
    declare finishsound: Sound;
    declare coinsound: Sound;
    declare dropletsound: Sound;
    declare heartsound: Sound;
    declare levelupsound: Sound;
    declare oneupsound: Sound;
    declare frog: Sound;
    declare numcoinstotal: number;
    declare numdropletstotal: number;
    declare numsushistotal: number;
    declare numlevelscompleted: number;
    declare numenemieskilled: number;
    declare numplayerdied: number;
    declare totalruntime: number;
    declare numcoinslevel: number;
    declare vulnerable_lamp: boolean;
    declare vulnerable_hydrant: boolean;
    declare vulnerable_pole: boolean;
    declare numcoinsperlevel: number[];
    declare levelnames: string[];
    declare lives: number;
    declare bossflag: boolean;
    declare boss: BossT | null;
    declare brother: BrotherT | null;
    declare frame: number;
    declare lvl: number;
    declare enemyexp: number;
    declare fontXXXS: Font;
    declare fontXXS: Font;
    declare fontXS: Font;
    declare fontS: Font;
    declare font: Font;
    declare fontL: Font;
    declare fontXL: Font;
    declare fontXLS: Font;
    declare fontXXL: Font;
    declare player: PlayerT;
    declare clock: Clock;
    declare bg: Surface;
    declare stats: string;
    declare level: LevelT;
    declare camera: Camera;
    declare droplet_timer: number;
    declare whiteflash: Surface;
    declare whiteflash_timer: number;
    declare redflash: Surface;
    declare greenflash: Surface;
    declare greenflash_timer: number;
    declare heart1: Surface;
    declare heart2: Surface;
    declare hud: Surface;
    declare heroimg: Surface;
    declare coinimg: Surface;
    declare coinren: Surface;
    declare tilde: Surface;
    declare dash: Surface;
    declare doubledash: Surface;
    declare levelhudtext: Surface;
    declare lvlcoinren: Surface;
    declare timeupren: Surface;
    declare dieren: Surface;
    declare pauseren: Surface;
    declare winren: Surface;
    declare congratsren: Surface;
    declare saveyourbrotherren: Surface;
    declare running: number;
    declare remaining_time: number;
    declare hitme: ConversationsT;

    // game.py:133. `Game(screen, ...)` is `yield* new Game().__init__(screen, ...)`.
    *__init__(screen: Surface, continuing = false, skip = 0): Blocking {
      this.screen = screen;
      this.pause = false;
      this.lamps = new OrderedUpdates();
      this.poles = new OrderedUpdates();
      this.hydrants = new OrderedUpdates();
      this.towers = new OrderedUpdates();
      this.glow = new OrderedUpdates();
      this.itemrise = new OrderedUpdates();
      this.sprites = new OrderedUpdates();
      this.players = new OrderedUpdates();
      this.platforms = new OrderedUpdates();
      this.movingplatforms = new OrderedUpdates();
      this.ink = new OrderedUpdates();
      this.enemies = new OrderedUpdates();
      this.nomoveplatforms = new OrderedUpdates();
      this.coins = new OrderedUpdates();
      this.playerdying = new OrderedUpdates();
      this.finish = new OrderedUpdates();
      this.droplets = new OrderedUpdates();
      this.hearts = new OrderedUpdates();
      this.levelups = new OrderedUpdates();
      this.sushis = new OrderedUpdates();
      this.spikes = new OrderedUpdates();
      this.shots = new OrderedUpdates();
      this.springs = new OrderedUpdates();
      this.enemydie = new OrderedUpdates();
      this.itemdie = new OrderedUpdates();
      this.tipguy = new OrderedUpdates();
      this.conversations = new OrderedUpdates();
      this.bosses = new OrderedUpdates();
      this.brothers = new OrderedUpdates();

      const range = (a: number, b: number): number[] => Array.from({ length: b - a }, (_, k) => a + k);
      const imgs = (fmt: (i: number) => string, a: number, b: number): Surface[] => range(a, b).map((i) => load_image(fmt(i)));
      const flipAll = (list: Surface[]): Surface[] => {
        const out: Surface[] = [];
        for (const i of list) out.push(pygame.transform.flip(i, 1, 0));
        return out;
      };

      // change: the asset files have kebab-case names (asset-name.png); the old names are in git history.
      Player.right_images = [load_image('octo-1.png'), load_image('octo-2.png'), load_image('octo-9.png'), load_image('octo-5.png')];
      Player.walk_right_images = [load_image('octo-3.png'), load_image('octo-4.png'), load_image('octo-7.png'), load_image('octo-8.png')];
      Player.hurt_images = [load_image('octo-10.png'), load_image('octo-5.png')];
      Boss.right_images = [load_image('octo-boss-1.png'), load_image('octo-boss-2.png'), load_image('octo-boss-9.png'), load_image('octo-boss-5.png')];
      Boss.walk_right_images = [load_image('octo-boss-3.png'), load_image('octo-boss-4.png'), load_image('octo-boss-7.png'), load_image('octo-boss-8.png')];
      Boss.hurt_images = [load_image('octo-boss-10.png'), load_image('octo-boss-5.png')];
      Brother.images = [load_image('brother-1.png'), load_image('brother-2.png')];
      Player.jump_sound = load_sound('jump.wav');
      Player.spring_sound = load_sound('spring.wav');
      Player.ink_sound = [load_sound('attack-1.wav'), load_sound('attack-2.wav'), load_sound('attack-3.wav'), load_sound('attack-4.wav')];
      Player.float_sound = load_sound('select.wav');
      Player.hit_sound = load_sound('hit.wav');
      MovingPlatformVert.hit_sound = load_sound('hit.wav');
      Player.die_sound = load_sound('die.wav');
      Platform.images = { 'platform-top.png': load_image('platform-top.png'), 'platform-middle.png': load_image('platform-middle.png') };
      const airPlatformImages = imgs((i) => `platform-${i}.png`, 1, 6);
      MovingPlatformVert.images = airPlatformImages;
      MovingPlatformHoriz.images = airPlatformImages;
      const images1 = imgs((i) => `ink-1-${i}.png`, 1, 4);
      const images2 = imgs((i) => `ink-2-${i}.png`, 1, 4);
      const images3 = imgs((i) => `ink-3-${i}.png`, 1, 4);
      const images4 = imgs((i) => `ink-4-${i}.png`, 1, 4);
      Inker.images1 = images1;
      Inker.images1b = flipAll(images1);
      Inker.images2 = images2;
      Inker.images2b = flipAll(images2);
      Inker.images3 = images3;
      Inker.images3b = flipAll(images3);
      Inker.images4 = images4;
      Inker.images4b = flipAll(images4);
      Enemy.left_images2 = imgs((i) => `smiley-${i}.png`, 1, 3);
      Enemy.left_images1 = imgs((i) => `leggy-${i}.png`, 1, 3);
      Enemy.left_images3 = imgs((i) => `shooty-${i}.png`, 1, 4);
      Enemy.left_images4 = [load_image('birdie-3.png'), load_image('birdie-4.png')];
      Enemy.left_images4flying = [load_image('birdie-1.png'), load_image('birdie-2.png')];
      TipGuy.right_images = [load_image('froggy-1.png'), load_image('froggy-2.png'), load_image('froggy-3.png'), load_image('froggy-4.png')];
      TipGuy.standing_right = [load_image('froggy-6.png'), load_image('froggy-7.png')];
      TipGuy.surprise = load_image('froggy-5.png');
      EnemyDie.left_images = [load_image('leggy-3.png'), load_image('smiley-3.png'), load_image('shooty-4.png'), load_image('birdie-5.png'), load_image('octo-boss-10.png')];
      EnemyDie.imagesExpSmiley = imgs((i) => `smiley-exp-${i}.png`, 1, 4);
      EnemyDie.imagesExpShooty = imgs((i) => `shooty-exp-${i}.png`, 1, 4);
      EnemyDie.imagesExpLeggy = imgs((i) => `leggy-exp-${i}.png`, 1, 4);
      EnemyDie.imagesExpBirdie = [load_image('birdie-exp-1.png'), load_image('birdie-exp-2.png'), load_image('birdie-exp-3.png')];
      EnemyDie.diesound = load_sound('enemy-poof.wav');
      PlayerDie.diesound = load_sound('die.wav');
      Glow.images = imgs((i) => `glow-${i}.png`, 1, 17);
      ItemRise.images = [load_image('coin-5.png'), load_image('droplet-4.png'), load_image('sushi-4.png')];
      Heart.images = imgs((i) => `heart-${i}.png`, 1, 5);
      Sushi.images = imgs((i) => `sushi-${i}.png`, 0, 5);
      LevelUp.levelupsound = load_sound('level-up.wav');
      Coin.images = imgs((i) => `coin-${i}.png`, 0, 6); // "coin0%s.png" % i
      ItemDie.imagesD = imgs((i) => `sparkle-1-${i}.png`, 1, 6);
      ItemDie.imagesC = imgs((i) => `sparkle-2-${i}.png`, 1, 6);
      ItemDie.imagesL = imgs((i) => `sparkle-3-${i}.png`, 1, 6);
      PlayerDie.images = imgs((i) => `split-${i}.png`, 1, 15);
      PlayerDie.poofimages = imgs((i) => `player-exp-${i}.png`, 1, 4);
      Finish.images = imgs((i) => `goal-${i}.png`, 1, 6);
      Droplet.images = imgs((i) => `droplet-${i}.png`, 0, 5);
      Lamp.images = [load_image('lamp-1.png'), load_image('lamp-2.png'), load_image('lamp-3.png'), load_image('lamp-2.png'), load_image('lamp-4.png')];
      Pole.images = [load_image('pole-1.png'), load_image('pole-2.png')];
      Hydrant.images = imgs((i) => `hydrant-${i}.png`, 1, 15);
      Tower.images = imgs((i) => `tower-${i}.png`, 1, 9);
      Spikes.image = load_image('spikes.png');
      EnemyShot.images = imgs((i) => `shot-${i}.png`, 1, 3);
      Spring.images1 = imgs((i) => `spring-1-${i}.png`, 1, 6);
      Spring.images2 = imgs((i) => `spring-2-${i}.png`, 1, 6);
      AirPlatform.images = airPlatformImages;
      this.skyline = imgs((i) => `skyline-${i}.png`, 1, 8);

      this.nextlevelsound = load_sound('next.wav');
      this.finishsound = load_sound('start.wav');
      this.coinsound = load_sound('squish.wav');
      this.dropletsound = load_sound('droplet.wav');
      this.heartsound = load_sound('heart.wav');
      this.levelupsound = load_sound('level-up.wav');
      this.oneupsound = load_sound('1up.wav');
      this.frog = load_sound('frog.wav');

      Platform.groups = [this.sprites, this.platforms, this.nomoveplatforms];
      MovingPlatformVert.groups = [this.sprites, this.platforms, this.movingplatforms];
      MovingPlatformHoriz.groups = [this.sprites, this.platforms, this.movingplatforms];
      Inker.groups = [this.sprites, this.ink];
      Enemy.groups = [this.sprites, this.enemies];
      EnemyDie.groups = [this.sprites, this.enemydie];
      Glow.groups = [this.sprites, this.glow];
      ItemRise.groups = [this.sprites, this.itemrise];
      Coin.groups = [this.sprites, this.coins];
      ItemDie.groups = [this.sprites, this.itemdie];
      PlayerDie.groups = [this.sprites, this.playerdying];
      Finish.groups = [this.sprites, this.finish];
      Droplet.groups = [this.sprites, this.droplets];
      Heart.groups = [this.sprites, this.hearts];
      LevelUp.groups = [this.sprites, this.levelups];
      Sushi.groups = [this.sprites, this.sushis];
      Lamp.groups = [this.sprites, this.lamps];
      Pole.groups = [this.sprites, this.poles];
      Hydrant.groups = [this.sprites, this.hydrants];
      Tower.groups = [this.sprites, this.towers];
      Spikes.groups = [this.sprites, this.spikes];
      EnemyShot.groups = [this.sprites, this.shots];
      Spring.groups = [this.sprites, this.springs];
      AirPlatform.groups = [this.sprites, this.platforms, this.nomoveplatforms];
      Player.groups = [this.sprites, this.players];
      TipGuy.groups = [this.sprites, this.tipguy];
      Conversations.groups = [this.sprites, this.conversations];
      Boss.groups = [this.sprites, this.bosses];
      Brother.groups = [this.sprites, this.brothers];

      this.numcoinstotal = 0;
      this.numdropletstotal = 0;
      this.numsushistotal = 0;
      this.numlevelscompleted = 0;
      this.numenemieskilled = 0;
      this.numplayerdied = 0;
      this.totalruntime = 0;

      globals.exp -= globals.exp;
      this.numcoinslevel = 0;
      this.vulnerable_lamp = true;
      this.vulnerable_hydrant = true;
      this.vulnerable_pole = true;
      this.numcoinsperlevel = [13, 14, 25, 46, 19, 16, 38, 67, 57, 64, 52, 52, 28, 30, -1];
      this.levelnames = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
      this.lives = 3;
      this.bossflag = false;
      this.boss = null;
      this.brother = null;
      this.frame = 0;
      this.lvl = 1;
      this.enemyexp = 0;
      const fontsrc = filepath('font.ttf');
      this.fontXXXS = pygame.font.Font(fontsrc, 6);
      this.fontXXS = pygame.font.Font(fontsrc, 8);
      this.fontXS = pygame.font.Font(fontsrc, 10);
      this.fontS = pygame.font.Font(fontsrc, 12);
      this.font = pygame.font.Font(fontsrc, 16);
      this.fontL = pygame.font.Font(fontsrc, 24);
      this.fontXL = pygame.font.Font(fontsrc, 32);
      this.fontXLS = pygame.font.Font(fontsrc, 36);
      this.fontXXL = pygame.font.Font(fontsrc, 78);
      EnemyDie.expfont = this.fontS;
      Conversations.font7 = pygame.font.Font(fontsrc, 7);
      Conversations.font8 = this.fontXXS;
      Conversations.font10 = this.fontXS;
      LevelUp.lvlupfont = pygame.font.Font(fontsrc, 14);
      Pole.screens = [this.fontXXS.render('GO', 1, globals.white), this.fontXXS.render('!!', 1, globals.white)];

      if (continuing) {
        this.lvl = get_saved_level();
      }
      this.player = new Player([0, 0]); // before the Level: first in `sprites`
      this.clock = pygame.time.Clock();
      this.bg = load_image('background.png');
      this.stats = 'stats.png';
      try {
        this.level = new Level(this.lvl);
      } catch { // bare except (e.g. level-16.png does not exist)
        this.lvl = 1;
        this.level = new Level(this.lvl);
      }
      this.camera = new Camera(this.player, this.level.get_size()[0], this.lvl);
      this.droplet_timer = 0;
      this.whiteflash = pygame.Surface([640, 480]);
      this.whiteflash.fill(globals.white);
      this.whiteflash.set_alpha(128);
      this.whiteflash_timer = 0;
      this.redflash = pygame.Surface([640, 480]);
      this.redflash.fill(globals.lightred);
      this.redflash.set_alpha(128);
      this.greenflash = pygame.Surface([640, 480]);
      this.greenflash.fill(globals.lightgreen);
      this.greenflash.set_alpha(128);
      this.greenflash_timer = 0;
      this.heart1 = load_image('heart-full.png');
      this.heart2 = load_image('heart-empty.png');
      this.hud = load_image('hud.png');
      this.heroimg = load_image('octo-1.png');
      this.coinimg = load_image('coin-2.png');
      this.coinren = this.font.render(pyFormat('%02d', this.numcoinslevel), 1, globals.red);
      this.tilde = this.font.render('~', 1, globals.gray);
      this.dash = this.fontL.render('-', 1, globals.gray);
      this.doubledash = this.fontXS.render('--', 1, globals.red);
      this.levelhudtext = this.fontXXS.render('LV', 1, globals.red);
      this.lvlcoinren = this.fontL.render('                         1 UP!                         ', 1, globals.white, globals.black);
      this.timeupren = this.fontL.render('                         TIME IS UP                         ', 1, globals.white, globals.black);
      this.dieren = this.fontL.render('                         YOU DIED                         ', 1, globals.white, globals.black);
      this.pauseren = this.fontL.render('                         PAUSED                         ', 1, globals.white, globals.black);
      this.winren = this.fontL.render('                         ONWARD                         ', 1, globals.white, globals.black);
      this.congratsren = this.fontL.render('                     CONGRATULATIONS                     ', 1, globals.white, globals.black);
      this.saveyourbrotherren = this.fontL.render('                 YOU SAVED YOUR BROTHER                 ', 1, globals.white, globals.black);
      this.running = 1;

      if ((!continuing || this.lvl === 1) && skip < 1) {
        yield* cutscene(this.screen, ['',
          '',
          '',
          '',
          '',
          '',
          '',
          'IT IS                    ',
          'A QUIET NIGHT IN THE CITY'], 'start-cutscene-1.png', true);
        yield* cutscene(this.screen, ['',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          'YOU                       ',
          'AND YOUR                  ',
          'BROTHER                   ',
          'ARE ASLEEP                ',
          'ON THE                    ',
          'SIDEWALK                  ',
          '',
          ''], 'start-cutscene-2.png', true);
        yield* cutscene(this.screen, ['SUDDENLY       ',
          'AN ABRUPT SOUND',
          'WAKES YOU      ',
          ''], null, true);
        yield* cutscene(this.screen, [''], 'start-cutscene-3-1.png;start-cutscene-3-2.png;start-cutscene-3-3.png;start-cutscene-3-4.png', true);
        yield* cutscene(this.screen, ['',
          '',
          '',
          '',
          'YOUR',
          'BROTHER',
          'HAS',
          'BEEN',
          'TAKEN',
          '',
          ''],
        'start-cutscene-4.png', true);
        yield* cutscene(this.screen, ['UP AHEAD                ',
          'A SINISTER RED FIGURE   ',
          'HASTENS AWAY            ',
          'WITH YOUR BROTHER IN TOW',
          '', ''], null, true);
        yield* cutscene(this.screen, ['SAVE YOUR BROTHER',
          ''], null, true);
      }
      yield* this.intro_level();
      yield* this.main_loop();
    }

    // game.py:424
    *intro_level(): Blocking {
      this.numcoinslevel = 0;
      this.remaining_time = 3300;
      // Change: hiding behind a lamp, hydrant or pole does not carry into the next level.
      this.vulnerable_lamp = true;
      this.vulnerable_hydrant = true;
      this.vulnerable_pole = true;

      this.player.redflash_timer = -1;
      this.greenflash_timer = -1;
      this.whiteflash_timer = -1;
      this.droplet_timer = -1;

      this.screen.fill([0, 0, 0]);
      let ren = this.font.render(pyIndex(this.levelnames, this.lvl - 1), 1, globals.white);
      this.screen.blit(ren, [320 - pyDiv(ren.get_width(), 2), 190]);
      ren = this.font.render(pyFormat('~%d', this.lives), 1, globals.white);
      this.screen.blit(ren, [(320 - pyDiv(ren.get_width(), 2)) + 15, 295]);
      this.screen.blit(this.heroimg, [(320 - pyDiv(ren.get_width(), 2)) - 15, 285]);
      if (this.lvl === 15) {
        this.boss = new Boss([3400, 290], -15);
        this.brother = new Brother([3200, 146]);
      }
      pygame.display.flip();
      pygame.event.set_allowed(null);
      yield* pygame.time.wait(2000);
      pygame.event.set_allowed([QUIT, KEYDOWN, KEYUP]);
      this.frame = 0;
      this.nextlevelsound.play();
      play_music(`city-${random.randint(1, 4)}.ogg`); // "city%d.ogg" % random.randint(1,4)
    }

    // game.py:450
    boss_cutscene(): void {
      this.screen.fill([0, 0, 0]);
      this.bossflag = true;
      pygame.event.set_allowed(null);
      this.clear_sprites();
      this.level = new Level(this.lvl);
      this.player = new Player([0, -50]);
      this.camera = new Camera(this.player, this.level.get_size()[0], this.lvl * -1);
      this.remaining_time = 3300;
      this.boss = new Boss([0, -50], this.lvl);
    }

    // game.py:461
    *after_boss_cutscene(): Blocking {
      this.screen.fill([0, 0, 0]);
      pygame.display.flip();
      this.clear_sprites();
      this.level = new Level(this.lvl);
      this.player = new Player([0, 0]);
      this.camera = new Camera(this.player, this.level.get_size()[0], this.lvl);
      save_level(this.lvl);
      yield* this.intro_level();
    }

    // game.py:471. Bare except: any error (also inside intro_level) → ending().
    *next_level(): Blocking {
      try {
        this.lvl += 1;
        if ([6, 12, 15].includes(this.lvl)) {
          this.boss_cutscene();
          return;
        }
        this.screen.fill([0, 0, 0]);
        pygame.display.flip();
        this.clear_sprites();
        this.level = new Level(this.lvl);
        this.player = new Player([0, 0]);
        this.camera = new Camera(this.player, this.level.get_size()[0], this.lvl);
        save_level(this.lvl);
        yield* this.intro_level();
      } catch {
        if (this.lives === 0) {
          this.lives += 1;
        }
        yield* this.ending();
      }
    }

    // game.py:490
    *redo_level(): Blocking {
      if (this.running) {
        globals.exp -= globals.exp;
        this.screen.fill([0, 0, 0]);
        pygame.display.flip();
        this.clear_sprites();
        this.level = new Level(this.lvl);
        this.player = new Player([0, 0]);
        this.camera = new Camera(this.player, this.level.get_size()[0], this.lvl);
        yield* this.intro_level();
      }
    }

    // game.py:501
    *ending(): Blocking {
      yield* cutscene(this.screen, ['',
        '',
        '',
        'TOGETHER                  ',
        'YOU AND YOUR              ',
        'BROTHER                   ',
        'WALK BACK TO              ',
        'YOUR LONELY SPOT          ',
        'ON THE                    ',
        'SIDEWALK                  ',
        '',
        '',
        '',
        ''], null, true);
      yield* cutscene(this.screen, ['',
        '',
        '',
        'HOPING                    ',
        'TO GET SOME               ',
        'SLEEP BEFORE              ',
        'THE SUN                   ',
        'COMES UP                  ',
        '',
        '',
        '',
        '',
        '',
        ''], null, true);
      yield* cutscene(this.screen, ['',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '                       FIN'], 'end-cutscene-1.png', true);
      yield* this.show_stat_screen();
      this.running = 0;
    }

    // game.py:550. Blocks in event.wait(); only Return unpauses.
    *paused(): Blocking {
      if (this.frame < -10) {
        pygame.mixer.pause();
        pygame.mixer.music.pause();
        for (;;) {
          this.screen.blit(this.pauseren, [320 - pyDiv(this.pauseren.get_width(), 2), 240]);
          pygame.display.flip();
          const e = yield* pygame.event.wait();
          if (e.type === KEYDOWN && e.key === K_RETURN) {
            rt.pauseRequested = false; // change: a focus loss during the pause does not pause again
            pygame.mixer.unpause();
            pygame.mixer.music.unpause();
            return;
          }
        }
      }
    }

    // game.py:563
    *show_stat_screen(): Blocking {
      const totaltime = (this.totalruntime * 1.819) / 100.0;
      const min = totaltime / 60; // float division
      const sec = pyFmod(totaltime, 60);
      yield* cutscene(this.screen, ['', '', '', pyFormat('%03dm %02ds', min, sec), '', '', pyFormat('%03d', this.numcoinstotal), '', '',
        pyFormat('%03d', this.numdropletstotal), '', '', pyFormat('%03d', this.numsushistotal), '', '',
        pyFormat('%03d', this.numlevelscompleted), '', '',
        pyFormat('%03d', this.numenemieskilled), '', '',
        pyFormat('%03d', this.numplayerdied), '', ''],
      this.stats);
    }

    // game.py:573
    clear_sprites(): void {
      for (const s of this.sprites) {
        spriteKill(s);
      }
    }

    // game.py:577
    draw_stats(): void {
      if (this.bossflag === false) {
        if (this.boss !== null && !this.boss.alive()) {
          return;
        }
        this.screen.blit(this.hud, [0, 0]);

        const time = (this.remaining_time * 1.819) / 100.0;
        if (this.droplet_timer > 0) {
          let ren: Surface;
          let decren: Surface;
          if (pyMod(this.droplet_timer, 2) !== 0) {
            ren = this.fontXLS.render(pyFormat('%02d', time), 1, globals.blue);
            decren = this.fontS.render(pyFormat('.%02d', pyFmod(time, 1) * 100), 1, globals.blue);
          } else {
            ren = this.fontXLS.render(pyFormat('%02d', time), 1, globals.white);
            decren = this.fontS.render(pyFormat('.%02d', pyFmod(time, 1) * 100), 1, globals.white);
          }
          this.screen.blit(ren, [20, 8]);
          this.screen.blit(decren, [87, 12]);
        } else {
          const ren = this.fontXL.render(pyFormat('%02d', time), 1, globals.orange);
          const decren = this.fontXS.render(pyFormat('.%02d', pyFmod(time, 1) * 100), 1, globals.orange);
          this.screen.blit(ren, [20, 10]);
          this.screen.blit(decren, [80, 12]);
        }

        if ([550, 495, 440, 385, 330, 275, 220, 165, 110, 55].includes(this.remaining_time)) {
          this.whiteflash_timer = 7;
        }

        for (let i = 0; i < 3; i++) {
          this.screen.blit(this.heart2, [350 + i * 36, 10]);
        }
        for (let i = 0; i < this.player.hp; i++) {
          this.screen.blit(this.heart1, [350 + i * 36, 10]);
        }

        this.screen.blit(this.coinimg, [540, 10]);
        this.screen.blit(this.tilde, [572, 16]);
        this.screen.blit(this.coinren, [590, 17]);

        let exp = globals.exp;
        let lvl = 1;
        if (exp >= globals.lvl4) lvl = 4;
        else if (exp >= globals.lvl3) lvl = 3;
        else if (exp >= globals.lvl2) lvl = 2;
        if (lvl === 2) exp -= globals.lvl2;
        else if (lvl === 3) exp -= globals.lvl3;

        this.screen.blit(this.levelhudtext, [195, 31]);
        this.screen.blit(this.fontXL.render(pyFormat('%d', lvl), 1, globals.gray), [213, 10]);
        if (lvl === 4) this.screen.blit(this.doubledash, [245, 12]);
        else this.screen.blit(this.fontXS.render(pyFormat('%02d', exp), 1, globals.red), [245, 12]);
        this.screen.blit(this.dash, [243, 15]);
        if (lvl === 1) this.screen.blit(this.fontXS.render(pyFormat('%02d', globals.lvl2), 1, globals.red), [245, 29]);
        else if (lvl === 2) this.screen.blit(this.fontXS.render(pyFormat('%02d', globals.lvl3 - globals.lvl2), 1, globals.red), [245, 29]);
        else if (lvl === 3) this.screen.blit(this.fontXS.render(pyFormat('%02d', globals.lvl4 - globals.lvl3), 1, globals.red), [245, 29]);
        else if (lvl === 4) this.screen.blit(this.doubledash, [245, 29]);
      }
    }

    // game.py:629
    *main_loop(): Blocking {
      while (this.running) {
        this.player.redflash_timer -= 1;
        this.greenflash_timer -= 1;
        this.whiteflash_timer -= 1;
        this.droplet_timer -= 1;
        this.totalruntime += 1;
        EnemyShot.player = this.player;
        Heart.player = this.player;
        Enemy.player = this.player;

        if (!this.running) {
          return;
        }

        yield* this.clock.tick(55);

        this.frame -= 2;
        this.enemyexp = 0;

        if (!(this.boss !== null && !this.boss.alive())) {
          this.remaining_time -= 1;
        }

        yield* this.camera.update();
        for (const s of this.sprites) {
          s.update();
        }

        this.player.collide(this.platforms);
        this.player.collide(this.springs);
        this.player.collide(this.spikes);

        if (this.boss !== null) {
          this.boss.collide(this.platforms);
          this.boss.collide(this.springs);
          if (this.bossflag === true) {
            if (!this.boss.rect.colliderect(this.camera.rect)) {
              this.boss.kill();
              this.boss = null;
              this.bossflag = false;
              pygame.event.set_allowed([QUIT, KEYDOWN, KEYUP]);
              yield* this.after_boss_cutscene();
            }
            yield* pygame.time.wait(30);
          } else {
            if (this.camera.defeathim === true) {
              this.boss.startmoving = true;
              this.boss.playerx = this.player.rect.x;
              if (this.boss.alive()) {
                for (const s of this.ink as Iterable<Collidable>) {
                  if (s.rect.colliderect(this.boss.rect)) {
                    // Change: flash only when the hit counts (not during the boss's 50-frame immunity).
                    const hpBefore = this.boss.hp;
                    this.boss.hit(this.player);
                    if (this.boss.hp < hpBefore) this.greenflash_timer = 9;
                  }
                }
                // Change: a dying boss does no contact damage. The XP drop is in Player.bosshit.
                if (this.player.rect.colliderect(this.boss.rect) && !this.boss.dead) {
                  this.player.bosshit(this.boss);
                }
              } else {
                stop_music();
                for (const s of this.nomoveplatforms) {
                  if (s instanceof AirPlatform) {
                    spriteKill(s);
                  }
                }
                notNone(this.brother, 'descend').descend = true;
                if (notNone(this.brother, 'timer').timer >= 200) {
                  // (exe) game.py:689-697: no set_allowed; keys stay queued.
                  this.screen.blit(this.congratsren, [320 - pyDiv(this.winren.get_width(), 2), 240]);
                  pygame.display.flip();
                  this.finishsound.play();
                  this.numlevelscompleted += 1;
                  yield* pygame.time.wait(2500);
                  this.screen.blit(this.saveyourbrotherren, [320 - pyDiv(this.winren.get_width(), 2), 240]);
                  pygame.display.flip();
                  yield* pygame.time.wait(2500);
                  yield* this.ending();
                }
              }
            }
          }
        }

        for (const f of this.finish as Iterable<Collidable>) {
          if (this.player.rect.colliderect(f.rect)) {
            // (exe) game.py:701-713: no set_allowed; keys stay queued.
            stop_music();
            this.finishsound.play();
            this.screen.blit(this.winren, [320 - pyDiv(this.winren.get_width(), 2), 240]);
            pygame.display.flip();
            if (pyIndex(this.numcoinsperlevel, this.lvl - 1) === this.numcoinslevel) {
              yield* pygame.time.wait(2000);
              this.lives += 1;
              this.screen.blit(this.lvlcoinren, [320 - pyDiv(this.lvlcoinren.get_width(), 2), 240]);
              pygame.display.flip();
              this.oneupsound.play();
            }
            yield* pygame.time.wait(2000);
            this.numlevelscompleted += 1;
            yield* this.next_level();
          }
        }

        for (const l of this.lamps as Iterable<Collidable>) {
          if (l.rect.collidepoint(this.player.rect.center)) {
            this.vulnerable_lamp = false;
            break;
          } else this.vulnerable_lamp = true;
        }

        for (const p of this.poles as Iterable<Collidable>) {
          if (p.rect.collidepoint(this.player.rect.center)) {
            this.vulnerable_pole = false;
            break;
          } else this.vulnerable_pole = true;
        }

        for (const h of this.hydrants as Iterable<Collidable>) {
          if (h.rect.collidepoint(this.player.rect.center)) {
            this.vulnerable_hydrant = false;
            break;
          } else this.vulnerable_hydrant = true;
        }

        for (const s of this.shots as Iterable<Collidable>) {
          if (!s.rect.colliderect(this.camera.rect)) {
            s.kill();
          }
          if (s.rect.colliderect(this.player.rect)) {
            if (this.vulnerable_lamp === true && this.vulnerable_hydrant === true && this.vulnerable_pole === true) {
              this.player.hit(s); // change: the XP drop is in Player.hit
              s.kill();
            }
          }
          for (const i of this.ink as Iterable<Collidable>) {
            if (i.rect.colliderect(s.rect)) {
              s.kill();
            }
          }
        }

        for (const h of this.hearts as Iterable<Collidable>) {
          if (!h.rect.colliderect(this.camera.rect)) {
            h.kill();
          }
          if (this.player.hp > 0) {
            if (h.rect.colliderect(this.player.rect)) {
              this.heartsound.play();
              if (this.player.hp < 3) {
                this.player.hp += 1;
              }
              h.kill();
            } else {
              for (const s of this.ink as Iterable<Collidable>) {
                if (s.rect.colliderect(h.rect)) {
                  this.heartsound.play();
                  if (this.player.hp < 3) {
                    this.player.hp += 1;
                  }
                  h.kill();
                  break;
                }
              }
            }
          }
        }

        for (const c of this.coins as Iterable<Collidable>) {
          if (this.player.rect.colliderect(c.rect)) {
            c.kill();
            this.coinsound.play();
            new ItemDie(c.rect.center, 'coin');
            this.numcoinstotal += 1;
            this.numcoinslevel += 1;
            this.coinren = this.font.render(pyFormat('%02d', this.numcoinslevel), 1, globals.red);
            new ItemRise(c.rect.center, 'coin');
          } else {
            for (const s of this.ink as Iterable<Collidable>) {
              if (s.rect.colliderect(c.rect)) {
                c.kill();
                this.coinsound.play();
                new ItemDie(c.rect.center, 'coin');
                this.numcoinstotal += 1;
                this.numcoinslevel += 1;
                this.coinren = this.font.render(pyFormat('%02d', this.numcoinslevel), 1, globals.red);
                new ItemRise(c.rect.center, 'coin');
                break;
              }
            }
          }
        }

        for (const c of this.droplets as Iterable<Collidable>) {
          if (this.player.rect.colliderect(c.rect)) {
            c.kill();
            this.dropletsound.play();
            this.droplet_timer = 550;
            new ItemDie(c.rect.center, 'droplet');
            this.remaining_time += 550;
            this.numdropletstotal += 1;
            new ItemRise(c.rect.center, 'droplet');
          } else {
            for (const s of this.ink as Iterable<Collidable>) {
              if (s.rect.colliderect(c.rect)) {
                c.kill();
                this.dropletsound.play();
                this.droplet_timer = 550;
                new ItemDie(c.rect.center, 'droplet');
                this.remaining_time += 550;
                this.numdropletstotal += 1;
                new ItemRise(c.rect.center, 'droplet');
                break;
              }
            }
          }
        }

        for (const c of this.sushis as Iterable<Collidable>) {
          if (this.player.rect.colliderect(c.rect)) {
            c.kill();
            new ItemDie(c.rect.center, 'sushi');
            if (globals.exp < globals.lvl4) {
              new LevelUp(this.player);
            } else {
              this.levelupsound.play();
            }
            if (globals.exp < globals.lvl2) {
              globals.exp = globals.lvl2;
            } else if (globals.exp >= globals.lvl2 && globals.exp < globals.lvl3) {
              globals.exp = globals.lvl3;
            } else if (globals.exp >= globals.lvl3 && globals.exp < globals.lvl4) {
              globals.exp = globals.lvl4;
            }
            this.numsushistotal += 1;
            new ItemRise(c.rect.center, 'sushi');
          } else {
            for (const s of this.ink as Iterable<Collidable>) {
              if (s.rect.colliderect(c.rect)) {
                c.kill();
                new ItemDie(c.rect.center, 'sushi');
                if (globals.exp < globals.lvl4) {
                  new LevelUp(this.player);
                } else {
                  this.levelupsound.play(); // change: as for a sushi taken by touch
                }
                if (globals.exp < globals.lvl2) {
                  globals.exp = globals.lvl2;
                } else if (globals.exp >= globals.lvl2 && globals.exp < globals.lvl3) {
                  globals.exp = globals.lvl3;
                } else if (globals.exp >= globals.lvl3 && globals.exp < globals.lvl4) {
                  globals.exp = globals.lvl4;
                }
                this.numsushistotal += 1;
                new ItemRise(c.rect.center, 'sushi');
                break;
              }
            }
          }
        }

        let diff = 5;
        for (const p of this.movingplatforms as Iterable<InstanceType<typeof MovingPlatformVert> | InstanceType<typeof MovingPlatformHoriz>>) {
          p.collide(this.players);
          for (const p2 of this.platforms as Iterable<Collidable>) {
            if (p !== p2) {
              p.collide_with_platforms(p2);
            }
          }
          if (p instanceof MovingPlatformVert) {
            const pr = this.player.rect;
            if (inRange(p.rect.top - pr.bottom, 0, 5) &&
              (inRange(pr.bottomright[0] - 1, p.rect.topleft[0], p.rect.topright[0]) ||
                inRange(pr.bottomleft[0] + 1, p.rect.topleft[0], p.rect.topright[0]))) {
              const tmpdiff = p.rect.top - pr.bottom;
              if (diff > tmpdiff) diff = tmpdiff;
            }
          }
        }
        if (diff < 5) this.player.rect.bottom += diff;

        for (const t of this.tipguy as Iterable<InstanceType<typeof TipGuy>>) {
          t.collide(this.spikes);
          t.collide(this.springs);
          t.collide(this.movingplatforms);
          t.collide(this.nomoveplatforms);
          for (const i of this.ink as Iterable<Collidable>) {
            if (i.rect.colliderect(t.rect) && t.hit === false) {
              t.hit = true;
              this.frog.play();
              this.hitme = new Conversations(t.rect.center, null, 1, t, this.lvl);
              break;
            }
          }
        }

        for (const b of this.enemies as Iterable<EnemyT>) {
          if (b.rect.colliderect(this.camera.rect)) {
            if (b.type === 'shooty') {
              if (!random.randrange(60)) { // balance: was 40
                new EnemyShot(b.rect.center);
              }
            }
          }
          if (this.player.rect.colliderect(b.rect)) {
            if (this.vulnerable_lamp === true && this.vulnerable_hydrant === true && this.vulnerable_pole === true) {
              this.player.hit(b); // change: the XP drop is in Player.hit
            }
            if (b.type === 'birdie') {
              b.hit = true;
            }
          }
          if (b.type === 'leggy' || b.type === 'toothy') {
            b.collide(this.spikes);
            b.collide(this.springs);
          } else if (b.type === 'shooty') {
            if (b.up === 'up') {
              b.rect.bottom -= 1;
            } else if (b.up === 'down') {
              b.rect.bottom += 1;
            }
          }
          b.collide(this.movingplatforms);
          b.collide(this.nomoveplatforms);
          for (const s of this.ink as Iterable<Collidable>) {
            if (s.rect.colliderect(b.rect)) {
              this.greenflash_timer = 9;
              this.enemyexp += 1;
              b.kill();
            }
          }
          if (!b.alive()) {
            this.numenemieskilled += 1;
            if (this.enemyexp > 3) {
              this.enemyexp = 3;
            }
            new EnemyDie(b.rect.center, b.speed, b.type, this.enemyexp, this.player);
          }
        }

        if (this.player.rect.right > this.camera.world.w) {
          this.player.rect.right = this.camera.world.w;
        }

        for (const e of pygame.event.get()) {
          if (e.type === QUIT) {
            sys.exit();
          }
          if (e.type === KEYDOWN) {
            if (e.key === K_ESCAPE) {
              pygame.mixer.stop();
              pygame.mixer.music.stop();
              this.running = 0;
            }
            if (e.key === K_z) {
              this.player.jump();
            }
            if (e.key === K_x) {
              this.player.shoot();
            }
            if (e.key === K_RETURN) {
              yield* this.paused();
            }
          }
        }
        // Change: pause when the page lost focus or was hidden (the browser sets the request).
        // Only when Return can unpause (keys allowed) and paused() can run (frame < -10);
        // otherwise the request waits for such a frame.
        if (rt.pauseRequested && this.running && this.frame < -10 && pygame.event.get_allowed(KEYDOWN)) {
          yield* this.paused();
        }
        pygame.event.pump();

        if (!this.running) {
          return;
        }

        // (-self.camera.rect.x/12) + self.frame / 12 % 640 (Python 2 floor division and modulo)
        const cx = this.camera.rect.x;
        this.screen.blit(this.bg, [pyDiv(-cx, 12) + pyMod(pyDiv(this.frame, 12), 640), 0]);
        this.screen.blit(this.bg, [pyDiv(-cx, 12) + pyMod(pyDiv(this.frame, 12), 640) + 640, 0]);
        this.screen.blit(this.bg, [pyDiv(-cx, 12) + pyMod(pyDiv(this.frame, 12), 640) - 640, 0]);

        // skyline[(lvl % 8) - 1]: index -1 (the last) on level 8
        const sky = pyIndex(this.skyline, pyMod(this.lvl, 8) - 1);
        this.screen.blit(sky, [pyMod(pyDiv(-cx, 3), 640), 0]);
        this.screen.blit(sky, [pyMod(pyDiv(-cx, 3), 640) + 640, 0]);
        this.screen.blit(sky, [pyMod(pyDiv(-cx, 3), 640) - 640, 0]);

        this.camera.draw_sprites(this.screen, this.sprites, this.players, this.lamps, this.hydrants, this.towers, this.enemydie, this.enemies,
          this.playerdying, this.itemrise, this.conversations, this.tipguy, this.poles, this.bosses, this.brothers);

        const scrolledOff = (): boolean => this.player.rect.right < this.camera.rect.x - 60 && [6, 12, 15].includes(this.lvl);
        if (!((!this.player.alive()) || this.remaining_time <= 0 || scrolledOff())) {
          this.draw_stats();
        }

        if (!this.player.alive() && this.playerdying.nonzero()) {
          this.camera.alive = false;
          pygame.event.set_allowed(null);
        }

        if ((!this.player.alive() && !this.playerdying.nonzero()) || this.remaining_time <= 0 || scrolledOff()) {
          stop_music();
          this.numplayerdied += 1;
          if (this.remaining_time <= 0) {
            Player.die_sound.play(); // self.player.die_sound (class attribute)
            spriteKill(this.player);
            this.screen.blit(this.timeupren, [320 - pyDiv(this.timeupren.get_width(), 2), 240]);
          } else if (scrolledOff()) {
            Player.die_sound.play();
            spriteKill(this.player);
            this.screen.blit(this.dieren, [320 - pyDiv(this.dieren.get_width(), 2), 240]);
          } else {
            this.screen.blit(this.dieren, [320 - pyDiv(this.dieren.get_width(), 2), 240]);
          }
          pygame.display.flip();
          pygame.event.set_allowed(null);
          yield* pygame.time.wait(2000);
          pygame.event.set_allowed([QUIT, KEYDOWN, KEYUP]);
          if (this.lives <= 0) {
            yield* cutscene(this.screen, ['GAME OVER'], null);
            yield* this.show_stat_screen();
            this.running = 0;
            yield* cutscene(this.screen, ['CONTINUE?'], null, false, true); // "yes" nests a new Game in here
          } else {
            this.lives -= 1;
            yield* this.redo_level();
          }
        }

        if (!this.running) {
          return;
        }

        if (this.player.redflash_timer > 0 && pyMod(this.player.redflash_timer, 2) !== 0) {
          this.screen.blit(this.redflash, [0, 0]);
        }
        if (this.greenflash_timer > 0 && pyMod(this.greenflash_timer, 2) !== 0) {
          this.screen.blit(this.greenflash, [0, 0]);
        }
        if (this.whiteflash_timer > 0 && pyMod(this.whiteflash_timer, 2) !== 0) {
          this.screen.blit(this.whiteflash, [0, 0]);
        }

        if (this.remaining_time < 3298 || this.droplet_timer > 0) {
          pygame.display.flip();
        }

        if (!this.running) {
          return;
        }

        yield* pygame.time.wait(10);
      }
    }
  }

  return { RelRect, Camera, encode, decode, save_level, get_saved_level, Game, cutscene, load_image, filepath };
}

export type Game = InstanceType<ReturnType<typeof game_module>['Game']>;
