// sprites.py
import { K_LEFT, K_RIGHT, K_z } from '../engine/events.ts';
import type { Font } from '../engine/font.ts';
import type { Sound } from '../engine/mixer.ts';
import { pyDiv, pyIndex, pyInt, pyMod } from '../engine/pymath.ts';
import { atan2, cos, fabs, pi, radians, sin } from '../engine/pymathlib.ts';
import { Rect } from '../engine/rect.ts';
import { Sprite, type GroupArg, type OrderedUpdates } from '../engine/sprite.ts';
import type { Surface } from '../engine/surface.ts';
import { attr, notNone } from './py.ts';
import type { Runtime } from './runtime.ts';

export type Pos = readonly [number, number];
/** speed_to_side() returns an int, or the tuple (0, 0) when dx == dy == 0. */
export type Side = number | readonly [number, number];
type Groups = readonly OrderedUpdates[];

export function sprites_module(rt: Runtime) {
  const pygame = rt.pg;
  const random = rt.random;
  const globals = rt.globals;
  /** pygame.sprite.Sprite.kill(s): the base kill, never an override. */
  const spriteKill = (s: Sprite): void => Sprite.prototype.kill.call(s);

  /**
   * Change (not in the original): a hit that takes a heart drops the ink level
   * by one, with 0 XP in the new level (4 → 3, 3 → 2, 2 → 1, 1 → 1). The
   * original set XP to 0 on every frame of contact.
   */
  const drop_ink_level = (): void => {
    if (globals.exp >= globals.lvl4) globals.exp = globals.lvl3;
    else if (globals.exp >= globals.lvl3) globals.exp = globals.lvl2;
    else globals.exp = 0;
  };

  const TOP_SIDE = 0; // sprites.py:6
  const BOTTOM_SIDE = 2;
  const LEFT_SIDE = 3;
  const RIGHT_SIDE = 1;
  // sprites.py:10. Module global: only Player.update changes it. It survives deaths,
  // levels and new games, and resets only on relaunch (a new Runtime).
  let frame = 0;

  // sprites.py:12
  function speed_to_side(dx: number, dy: number): Side {
    if (Math.abs(dx) > Math.abs(dy)) {
      dy = 0;
    } else {
      dx = 0;
    }
    if (dy < 0) {
      return 0;
    } else if (dx > 0) {
      return 1;
    } else if (dy > 0) {
      return 2;
    } else if (dx < 0) {
      return 3;
    } else {
      return [0, 0];
    }
  }

  // sprites.py:28
  class Collidable extends Sprite {
    /** Class attribute `X.groups`, assigned by Game.__init__ (game.py:256-284). */
    declare static groups: Groups;
    declare collision_groups: OrderedUpdates[];
    declare xoffset: number;
    declare yoffset: number;

    /** `self.groups` reads the class attribute (it shadows Sprite.groups()). */
    get groups(): Groups {
      return (this.constructor as typeof Collidable).groups;
    }

    // sprites.py:30
    constructor(...groups: GroupArg[]) {
      super(groups); // pygame.sprite.Sprite.__init__(self, groups)
      this.collision_groups = [];
      this.xoffset = 0;
      this.yoffset = 0;
    }

    // sprites.py:36
    collide(group: OrderedUpdates): void {
      if (!this.collision_groups.includes(group)) {
        this.collision_groups.push(group);
      }
    }

    // sprites.py:40
    move(dx: number, dy: number, collide = true): [number, number] {
      if (collide) {
        if (dx !== 0) {
          [dx] = this.__move(dx, 0); // dx, dummy = self.__move(dx,0)
        }
        if (dy !== 0) {
          [, dy] = this.__move(0, dy); // dummy, dy = self.__move(0,dy)
        }
      } else {
        this.rect.move_ip(dx, dy);
      }
      return [dx, dy];
    }

    // sprites.py:50
    clamp_off(sprite: Collidable, side: Side): void {
      if (side === TOP_SIDE) {
        this.rect.top = sprite.rect.bottom;
      }
      if (side === RIGHT_SIDE) {
        this.rect.right = sprite.rect.left;
      }
      if (side === BOTTOM_SIDE) {
        this.rect.bottom = sprite.rect.top;
      }
      if (side === LEFT_SIDE) {
        this.rect.left = sprite.rect.right;
      }
    }

    // sprites.py:60. `oldr` aliases self.rect, so the result is always (0, 0).
    private __move(dx: number, dy: number): [number, number] {
      const oldr = this.rect;
      this.rect.move_ip(dx, dy);
      const side = speed_to_side(dx, dy);

      for (const group of this.collision_groups) {
        for (const spr of group as Iterable<Collidable>) {
          if (spr.rect.colliderect(this.rect)) {
            this.on_collision(side, spr, group);
          }
        }
      }

      return [this.rect.left - oldr.left, this.rect.top - oldr.top];
    }

    // sprites.py:72
    on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      this.clamp_off(sprite, side);
    }

    // sprites.py:75 draw() — never called by the game; not ported.
  }

  // sprites.py:78
  class Player extends Collidable {
    declare static groups: Groups;
    declare static right_images: Surface[];
    declare static walk_right_images: Surface[];
    declare static hurt_images: Surface[];
    declare static jump_sound: Sound;
    declare static spring_sound: Sound;
    declare static ink_sound: Sound[];
    declare static float_sound: Sound;
    declare static hit_sound: Sound;
    declare static die_sound: Sound;
    declare left_images: Surface[];
    declare walk_left_images: Surface[];
    declare jump_speed: number;
    declare jump_accel: number;
    declare jumping: boolean;
    declare facing: number;
    declare shooting: boolean;
    declare shoot_timer: number;
    declare ink: Inker;
    declare still_timer: number;
    declare hp: number;
    declare hit_timer: number;
    declare redflash_timer: number;
    declare dx: number;
    declare dxplus: number;
    declare floating: boolean;
    declare springing: boolean;

    // sprites.py:80
    constructor(pos: Pos) {
      super(Player.groups);
      this.left_images = [];
      this.walk_left_images = [];
      for (const i of Player.right_images) {
        this.left_images.push(pygame.transform.flip(i, 1, 0));
      }
      for (const i of Player.walk_right_images) {
        this.walk_left_images.push(pygame.transform.flip(i, 1, 0));
      }
      this.image = Player.right_images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.jump_speed = 0;
      this.jump_accel = 0.3;
      this.jumping = false;
      this.facing = 1;
      this.shooting = false;
      this.shoot_timer = 0;
      this.ink = new Inker(this.rect.center, this.facing, 0, this);
      this.ink.kill();
      this.still_timer = 0;
      this.hp = 3;
      this.hit_timer = 0;
      this.redflash_timer = 0;
      this.dx = 0;
      this.dxplus = 0;
      this.floating = false;
      this.springing = false;
    }

    // sprites.py:107
    override kill(): void {
      this.hp = 0;
      spriteKill(this);
      new PlayerDie(this.rect.center);
    }

    // sprites.py:112
    override on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      this.clamp_off(sprite, side);
      if (side === TOP_SIDE) {
        this.jump_speed = 0;
      }
      if (side === BOTTOM_SIDE) {
        if (sprite instanceof Spikes) {
          this.hp = 0;
          this.kill();
          Player.hit_sound.play();
          if (this.redflash_timer <= 0) {
            this.redflash_timer = 9;
          }
        }
        this.jump_speed = 0;
        this.jumping = false;
        this.floating = false;
        this.springing = false;
        if (sprite instanceof Spring) {
          this.jump_speed = -15;
          sprite.spring_time = 5;
          this.jumping = true;
          this.springing = true;
          Player.spring_sound.play();
        }
        if (sprite instanceof MovingPlatformHoriz) {
          this.dxplus = sprite.speed;
        }
      }
      if (!(sprite instanceof MovingPlatformHoriz)) {
        this.dxplus = 0;
      }
    }

    // sprites.py:138. `enemy` is an Enemy or an EnemyShot; an EnemyShot has no
    // `speed`, so the AttributeError goes to the bare except (move(0, 0)).
    hit(enemy: Collidable): void {
      if (this.hit_timer <= 0 && this.hp > 0) {
        Player.hit_sound.play();
        this.hit_timer = 50;
        this.redflash_timer = 9;
        drop_ink_level();
        if (!rt.invincible) this.hp -= 1; // DEV CHEAT: infinite hearts
        if (this.hp <= 0) {
          this.kill();
          return;
        }
        try {
          if (this.rect.left < 20) this.move(-this.rect.left, -20);
          else if (attr<number>(enemy, 'speed') === -1 && this.dx === -1) this.move(20, -20);
          else if (attr<number>(enemy, 'speed') === 1 && this.dx === 1) this.move(-20, -20);
          else if (attr<number>(enemy, 'speed') === 1) this.move(20, -20);
          else if (attr<number>(enemy, 'speed') === -1) this.move(-20, -20);
        } catch {
          this.move(0, 0);
        }
      }
    }

    // sprites.py:156
    bosshit(enemy: Boss): void {
      if (this.hit_timer <= 0 && this.hp > 0) {
        Player.hit_sound.play();
        this.hit_timer = 50;
        this.redflash_timer = 9;
        drop_ink_level();
        if (!rt.invincible) this.hp -= 1; // DEV CHEAT: infinite hearts
        if (this.hp <= 0) {
          this.kill();
          return;
        }
        try {
          if (this.rect.left < 20) this.move(-this.rect.left, -20);
          else if (attr<number>(enemy, 'dx') === -1 && this.dx === -1) this.move(20, -20);
          else if (attr<number>(enemy, 'dx') === 1 && this.dx === 1) this.move(-20, -20);
          else if (attr<number>(enemy, 'dx') === 1) this.move(20, -20);
          else if (attr<number>(enemy, 'dx') === -1) this.move(-20, -20);
        } catch {
          this.move(0, 0);
        }
      }
    }

    // sprites.py:174
    jump(): void {
      if (this.hit_timer <= 25) {
        if (!this.jumping && this.still_timer <= 0 && !this.floating) {
          this.jump_speed = -9;
          this.jumping = true;
          this.floating = false;
          Player.jump_sound.play();
          this.move(0, -2);
        } else if (this.jumping && !this.floating) {
          this.jump_speed = -2;
          this.floating = true;
          this.jumping = false;
          Player.float_sound.play();
        }
      }
    }

    // sprites.py:188
    shoot(): void {
      if (this.hit_timer <= 25) {
        if (!this.shooting && this.still_timer <= 0) {
          const exp = globals.exp;
          let lvl = 0;
          if (exp >= globals.lvl4) lvl = 3;
          else if (exp >= globals.lvl3) lvl = 2;
          else if (exp >= globals.lvl2) lvl = 1;
          Player.ink_sound[lvl].play();
          this.shooting = true;
          this.shoot_timer = 30;
        }
      }
    }

    // sprites.py:200 (never called by the game)
    stop_attacking(): void {
      this.shooting = false;
      this.shoot_timer = 0;
      this.still_timer = this.ink.life;
    }

    // sprites.py:205
    override update(): void {
      frame += 1;
      this.still_timer -= 1;
      this.hit_timer -= 1;

      this.dx = 0;

      const key = pygame.key.get_pressed();

      if (key[K_z] && !this.springing) {
        this.jump_accel = 0.3;
      } else {
        this.jump_accel = 0.6;
      }

      if (this.jump_speed < 8) {
        this.jump_speed += this.jump_accel;
      }
      if (this.jump_speed > 3) {
        this.jumping = true;
      }

      if (this.jumping && this.floating && key[K_z] && this.hit_timer <= 25) {
        this.jump_speed -= this.jump_accel;
      }

      if (this.shooting) {
        this.shoot_timer -= 5;
        const id = pyDiv(this.shoot_timer, 5);
        if (pyMod(this.shoot_timer, 5) === 0 && id !== 0) {
          this.ink = new Inker(this.rect.center, this.facing, id, this);
        }
        if (this.shoot_timer <= 0) {
          this.shooting = false;
        }
      } else {
        if (this.still_timer <= 0) {
          if (key[K_LEFT] && this.rect.left >= 2 && this.hit_timer <= 25) {
            this.dx = -1;
            this.facing = this.dx;
          }
          if (key[K_RIGHT] && this.hit_timer <= 25) {
            this.dx = 1;
            this.facing = this.dx;
          }
        }
      }

      if (this.facing > 0 && this.dx === 0) {
        this.image = Player.right_images[pyMod(pyDiv(frame, 30), 2)];
      }
      if (this.facing < 0 && this.dx === 0) {
        this.image = this.left_images[pyMod(pyDiv(frame, 30), 2)];
      }
      if (this.dx > 0) {
        this.image = Player.walk_right_images[pyMod(pyDiv(frame, 6), 4)];
      }
      if (this.dx < 0) {
        this.image = this.walk_left_images[pyMod(pyDiv(frame, 6), 4)];
      }
      if (this.facing > 0 && this.jumping) {
        this.image = Player.right_images[2];
      }
      if (this.facing < 0 && this.jumping) {
        this.image = this.left_images[2];
      }
      if (this.hit_timer > 0) {
        this.image = Player.hurt_images[pyMod(pyDiv(frame, 2), 2)];
      }

      if (this.rect.top >= 475) {
        this.hp = 0;
        spriteKill(this);
        Player.die_sound.play();
      }

      let walk_speed = 0;
      if (this.hit_timer <= 25) {
        if (!this.jumping && !this.floating) {
          walk_speed = (3 * this.dx) + this.dxplus;
          if (walk_speed < -1) walk_speed = -3;
          else if (walk_speed > 1) walk_speed = 3;
        } else {
          walk_speed = 3 * this.dx;
        }
      } else walk_speed = this.dxplus;
      this.move(walk_speed, this.jump_speed);
    }
  }

  // sprites.py:275
  class Boss extends Collidable {
    declare static groups: Groups;
    declare static right_images: Surface[];
    declare static walk_right_images: Surface[];
    declare static hurt_images: Surface[];
    declare left_images: Surface[];
    declare lvl: number;
    declare walk_left_images: Surface[];
    declare jump_speed: number;
    declare jump_accel: number;
    declare jumping: boolean;
    declare facing: number;
    declare shooting: boolean;
    declare turning: number;
    declare shoot_timer: number;
    declare ink: Inker;
    declare still_timer: number;
    declare hp: number;
    declare playerx: number;
    declare hit_timer: number;
    declare dead: boolean;
    declare dx: number;
    declare bossframe: number;
    declare dxplus: number;
    declare startmoving: boolean;
    declare floating: boolean;
    declare springing: boolean;

    // sprites.py:277
    constructor(pos: Pos, lvl: number) {
      super(Boss.groups);
      this.left_images = [];
      this.lvl = lvl;
      this.walk_left_images = [];
      for (const i of Boss.right_images) {
        this.left_images.push(pygame.transform.flip(i, 1, 0));
      }
      for (const i of Boss.walk_right_images) {
        this.walk_left_images.push(pygame.transform.flip(i, 1, 0));
      }
      this.image = Boss.right_images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.jump_speed = 0;
      this.jump_accel = 0.3;
      this.jumping = false;
      if (this.lvl === -15) {
        this.facing = -1;
      } else {
        this.facing = 1;
      }
      this.shooting = false;
      this.turning = 0;
      this.shoot_timer = 0;
      this.ink = new Inker(this.rect.center, this.facing, 0, this);
      this.ink.kill();
      this.still_timer = 0;
      this.hp = 4; // balance: was 6
      this.playerx = 0;
      this.hit_timer = 0;
      this.dead = false;
      this.dx = 0;
      this.bossframe = 0;
      this.dxplus = 0;
      this.startmoving = false;
      this.floating = false;
      this.springing = false;
    }

    // sprites.py:312
    override kill(): void {
      this.hp = 0;
      spriteKill(this);
    }

    // sprites.py:316
    override on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      this.clamp_off(sprite, side);
      if (side === TOP_SIDE) {
        this.jump_speed = 0;
      }
      if (side === BOTTOM_SIDE) {
        this.jump_speed = 0;
        this.jumping = false;
        this.floating = false;
        this.springing = false;
        if (sprite instanceof Spring) {
          this.jump_speed = -15;
          sprite.spring_time = 5;
          this.jumping = true;
          this.springing = true;
        }
        if (sprite instanceof MovingPlatformHoriz) {
          this.dxplus = sprite.speed;
        }
      }
      if (!(sprite instanceof MovingPlatformHoriz)) {
        this.dxplus = 0;
      }
    }

    // sprites.py:335. game.py passes the Player.
    hit(enemy: Player): void {
      if (this.hit_timer <= 0 && this.hp > 0) {
        this.hit_timer = 50;
        this.hp -= 1;
        if (this.hp <= 0) {
          if (this.dead === false) {
            this.dead = true;
            this.hit_timer = 150;
          }
          return;
        }
        try {
          if (this.rect.left < 20) this.move(-this.rect.left, -20);
          else if (attr<number>(enemy, 'dx') === -1 && this.dx === -1) this.move(20, -20);
          else if (attr<number>(enemy, 'dx') === 1 && this.dx === 1) this.move(-20, -20);
          else if (attr<number>(enemy, 'dx') === 1) this.move(20, -20);
          else if (attr<number>(enemy, 'dx') === -1) this.move(-20, -20);
        } catch {
          this.move(0, 0);
        }
      }
    }

    // sprites.py:353
    jump(): void {
      if (this.hit_timer <= 25) {
        if (!this.jumping && this.still_timer <= 0 && !this.floating) {
          this.jump_speed = -9;
          this.jumping = true;
          this.floating = false;
          this.move(0, -2);
        } else if (this.jumping && !this.floating) {
          this.jump_speed = -2;
          this.floating = true;
          this.jumping = false;
        }
      }
    }

    // sprites.py:365
    override update(): void {
      this.bossframe += 1;
      this.still_timer -= 1;
      this.hit_timer -= 1;
      this.dx = 0;

      if (this.hit_timer <= 25 && this.dead === true) {
        this.kill();
        new EnemyDie(this.rect.center, this.dx, 'boss', 0, null);
        return;
      }

      if (!this.springing) {
        this.jump_accel = 0.3;
      } else {
        this.jump_accel = 0.6;
      }

      if (this.jump_speed < 8) {
        this.jump_speed += this.jump_accel;
      }
      if (this.jump_speed > 3) {
        this.jumping = true;
      }

      if (this.shooting) {
        this.shoot_timer -= 5;
        const id = pyDiv(this.shoot_timer, 5);
        if (pyMod(this.shoot_timer, 5) === 0 && id !== 0) {
          this.ink = new Inker(this.rect.center, this.facing, id, this);
        }
        if (this.shoot_timer <= 0) {
          this.shooting = false;
        }
      } else {
        if (this.still_timer <= 0) {
          if (this.hit_timer <= 25) {
            if (this.lvl === 6) {
              if (this.bossframe > 125) {
                this.dx = 1;
                this.facing = this.dx;
              }
              if (this.bossframe === 150) {
                this.jump();
              }
              if (this.bossframe === 300) {
                this.jump();
              }
              if (this.bossframe === 325) {
                this.jump();
              }
            }
            if (this.lvl === 12) {
              if (this.bossframe > 125) {
                this.dx = 1;
                this.facing = this.dx;
              }
              if (this.bossframe === 300) {
                this.jump();
              }
            }
            if (this.lvl === 15) {
              if (this.bossframe === 50) {
                this.jump();
              }
            }
            if (this.lvl === -15) {
              if (this.startmoving === true) {
                this.dx = this.facing;
                if (this.playerx < this.rect.x) {
                  this.turning -= 1;
                } else {
                  this.turning += 1;
                }
                if (this.turning >= 15) {
                  this.dx = 1;
                  this.turning = 0;
                } else if (this.turning <= -15) {
                  this.dx = -1;
                  this.turning = 0;
                }
                this.facing = this.dx;
                if (pyMod(this.bossframe, 15) === 0) {
                  this.jump();
                }
              }
            }
          }
        }
      }

      if (this.facing > 0 && this.dx === 0) {
        this.image = Boss.right_images[pyMod(pyDiv(this.bossframe, 30), 2)];
      }
      if (this.facing < 0 && this.dx === 0) {
        this.image = this.left_images[pyMod(pyDiv(this.bossframe, 30), 2)];
      }
      if (this.dx > 0) {
        this.image = Boss.walk_right_images[pyMod(pyDiv(this.bossframe, 6), 4)];
      }
      if (this.dx < 0) {
        this.image = this.walk_left_images[pyMod(pyDiv(this.bossframe, 6), 4)];
      }
      if (this.facing > 0 && this.jumping) {
        this.image = Boss.right_images[2];
      }
      if (this.facing < 0 && this.jumping) {
        this.image = this.left_images[2];
      }
      if (this.hit_timer > 0) {
        this.image = Boss.hurt_images[pyMod(pyDiv(this.bossframe, 2), 2)];
      }

      let walk_speed = 0;
      if (this.hit_timer <= 25) {
        if (!this.jumping && !this.floating) {
          walk_speed = (3 * this.dx) + this.dxplus;
          if (walk_speed < -1) walk_speed = -3;
          else if (walk_speed > 1) walk_speed = 3;
        } else {
          walk_speed = 3 * this.dx;
        }
      } else walk_speed = this.dxplus;
      this.move(walk_speed, this.jump_speed);
    }
  }

  // sprites.py:458
  class Platform extends Collidable {
    declare static groups: Groups;
    declare static images: Record<string, Surface>;
    declare on_left: boolean;
    declare on_right: boolean;

    // sprites.py:460
    constructor(pos: Pos, tile: string, l: boolean, r: boolean) {
      super(Platform.groups);
      this.image = Platform.images[`platform-${tile}.png`]; // "platform-%s.png" % tile
      this.rect = this.image.get_rect({ topleft: pos });
      this.on_left = l;
      this.on_right = r;
    }
  }

  // sprites.py:467
  class Spikes extends Collidable {
    declare static groups: Groups;
    /** Class attribute; Spikes never sets its own `image`, so `self.image` reads this. */
    declare static image: Surface;
    declare on_left: boolean;
    declare on_right: boolean;

    // sprites.py:469
    constructor(pos: Pos) {
      super(Spikes.groups);
      this.image = Spikes.image; // the class attribute that `self.image` reads (same surface)
      this.rect = this.image.get_rect({ topleft: pos });
      this.on_left = false;
      this.on_right = false;
    }
  }

  // sprites.py:475
  class AirPlatform extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare on_left: boolean;
    declare on_right: boolean;

    // sprites.py:477
    constructor(pos: Pos) {
      super(AirPlatform.groups);
      this.image = AirPlatform.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.on_left = false;
      this.on_right = false;
    }

    // sprites.py:483
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.image = AirPlatform.images[random.randint(0, 4)];
      }
    }
  }

  // sprites.py:487
  class Spring extends Collidable {
    declare static groups: Groups;
    declare static images1: Surface[];
    declare static images2: Surface[];
    declare spring_time: number;
    declare on_left: boolean;
    declare on_right: boolean;

    // sprites.py:489
    constructor(pos: Pos) {
      super(Spring.groups);
      this.image = Spring.images1[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.spring_time = 0;
      this.on_left = false;
      this.on_right = false;
    }

    // sprites.py:496
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.image = Spring.images1[random.randint(0, 4)];
        this.spring_time -= 1;
        if (this.spring_time > 0) {
          this.image = Spring.images2[random.randint(0, 4)];
        }
      }
    }
  }

  // sprites.py:503. No on_left/on_right: an Enemy or TipGuy that lands on it raises AttributeError.
  class MovingPlatformVert extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare static hit_sound: Sound;
    declare oldy: number;
    declare speed: number;
    declare dist: number;
    declare neighbor: string;

    // sprites.py:505
    constructor(pos: Pos, spd: number, dis: number, neighbor = 'none') {
      super(MovingPlatformVert.groups);
      this.image = MovingPlatformVert.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.oldy = this.rect.centery;
      this.speed = spd;
      this.dist = dis;
      this.neighbor = neighbor;
    }

    // sprites.py:513
    override on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      if (sprite instanceof Player) {
        if (side === TOP_SIDE) {
          sprite.rect.bottom = this.rect.top;
        }
        if (side === BOTTOM_SIDE) {
          sprite.rect.top = this.rect.bottom;
          if (!sprite.jumping && !sprite.floating) {
            this.speed = -this.speed;
            MovingPlatformVert.hit_sound.play();
            if (sprite.redflash_timer <= 0) {
              sprite.redflash_timer = 9;
            }
            sprite.kill();
          }
        }
      }
    }

    // sprites.py:525
    override update(): void {
      let update = false;
      if ((globals.camerax - this.rect.centerx) < 0) {
        if (fabs(globals.camerax - this.rect.centerx) < (this.neighbor === 'right' ? 600 : 632)) {
          update = true;
        }
      } else {
        if (fabs(globals.camerax - this.rect.centerx) < (this.neighbor === 'left' ? 600 : 632)) {
          update = true;
        }
      }
      if (update) {
        this.image = MovingPlatformVert.images[random.randint(0, 4)];
        if (this.rect.centery > this.oldy + this.dist) {
          this.speed = -this.speed;
        }
        if (this.rect.centery < this.oldy - this.dist) {
          this.speed = -this.speed;
        }
        this.move(0, this.speed);
      }
    }

    // sprites.py:540
    collide_with_platforms(platform: Collidable): void {
      if (this.rect.colliderect(platform.rect)) {
        this.speed = -this.speed;
        this.move(0, this.speed);
      }
    }
  }

  // sprites.py:545. No on_left/on_right (see MovingPlatformVert).
  class MovingPlatformHoriz extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare oldx: number;
    declare speed: number;
    declare dist: number;
    declare neighbor: string;

    // sprites.py:547
    constructor(pos: Pos, spd: number, dis: number, neighbor = 'none') {
      super(MovingPlatformHoriz.groups);
      this.image = MovingPlatformHoriz.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.oldx = this.rect.centerx;
      this.speed = spd;
      this.dist = dis;
      this.neighbor = neighbor;
    }

    // sprites.py:555
    override on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      if (sprite instanceof Player) {
        if (side === TOP_SIDE) {
          sprite.rect.bottom = this.rect.top;
        }
        if (side === BOTTOM_SIDE) {
          sprite.rect.top = this.rect.bottom;
        }
      }
    }

    // sprites.py:562
    override update(): void {
      let update = false;
      if ((globals.camerax - this.rect.centerx) < 0) {
        if (fabs(globals.camerax - this.rect.centerx) < (this.neighbor === 'right' ? 600 : 632)) {
          update = true;
        }
      } else {
        if (fabs(globals.camerax - this.rect.centerx) < (this.neighbor === 'left' ? 600 : 632)) {
          update = true;
        }
      }
      if (update) {
        this.image = MovingPlatformHoriz.images[random.randint(0, 4)];
        if (this.rect.centerx > this.oldx + this.dist) {
          this.speed = -this.speed;
        }
        if (this.rect.centerx < this.oldx - this.dist) {
          this.speed = -this.speed;
        }
        this.move(this.speed, 0);
      }
    }

    // sprites.py:577
    collide_with_platforms(platform: Collidable): void {
      if (this.rect.colliderect(platform.rect)) {
        this.speed = -this.speed;
        this.move(this.speed, 0);
      }
    }
  }

  // sprites.py:582
  class Brother extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare descend: boolean;
    declare timer: number;
    declare timer2: number;
    declare helpmecreated: boolean;
    declare helpme: Conversations | null;

    // sprites.py:583
    constructor(pos: Pos) {
      super(Brother.groups);
      this.descend = false;
      this.image = Brother.images[0];
      this.rect = this.image.get_rect({ center: pos });
      this.timer = 0;
      this.timer2 = 0;
      this.helpmecreated = false;
      this.helpme = null;
    }

    // sprites.py:592
    override update(): void {
      if (this.descend === true) {
        notNone(this.helpme, 'kill').kill();
        this.image = Brother.images[1];
        this.timer += 1;
        if (this.timer <= 175) {
          this.rect.y += 1;
        }
      } else {
        this.image = Brother.images[pyMod(pyDiv(frame, 30), 2)];
        this.timer2 += 1;
        if (this.timer2 > 120) {
          this.timer2 = -60;
          notNone(this.helpme, 'kill').kill();
          this.helpmecreated = false;
        }
        if (this.timer2 >= 0) {
          if (this.helpmecreated === false) {
            this.helpme = new Conversations(this.rect.center, ' Help me! ', 2, this);
            this.helpmecreated = true;
          }
        }
      }
    }
  }

  /** The owner of an Inker: a Player or a Boss. */
  type InkOwner = Player | Boss;

  // sprites.py:611
  class Inker extends Collidable {
    declare static groups: Groups;
    declare static images1: Surface[];
    declare static images1b: Surface[];
    declare static images2: Surface[];
    declare static images2b: Surface[];
    declare static images3: Surface[];
    declare static images3b: Surface[];
    declare static images4: Surface[];
    declare static images4b: Surface[];
    declare player: InkOwner;
    declare dir: number;
    declare id: number;
    declare exp: number;
    declare life: number;

    // sprites.py:612
    constructor(pos: Pos, dir: number, id: number, player: InkOwner) {
      super(Inker.groups);
      const randomnum = random.randint(0, 2);
      if (globals.exp < globals.lvl2) {
        if (dir === -1) this.image = Inker.images1b[randomnum];
        else this.image = Inker.images1[randomnum];
        this.rect = this.image.get_rect({ center: pos });
        this.move((28 - id * 4) * dir, 0);
        this.move(11 * dir, 0);
      } else if (globals.exp < globals.lvl3) {
        if (dir === -1) this.image = Inker.images2b[randomnum];
        else this.image = Inker.images2[randomnum];
        this.rect = this.image.get_rect({ center: pos });
        this.move((28 - id * 12) * dir, 0);
        this.move(53 * dir, 0);
      } else if (globals.exp < globals.lvl4) {
        if (dir === -1) this.image = Inker.images3b[randomnum];
        else this.image = Inker.images3[randomnum];
        this.rect = this.image.get_rect({ center: pos });
        this.move((28 - id * 16) * dir, 0);
        this.move(76 * dir, 0);
      } else {
        if (dir === -1) this.image = Inker.images4b[randomnum];
        else this.image = Inker.images4[randomnum];
        this.rect = this.image.get_rect({ center: pos });
        this.move((28 - id * 26) * dir, 0);
        this.move(129 * dir, 0);
      }
      this.player = player;
      this.dir = dir;
      this.id = id;
      this.exp = globals.exp;
      this.life = 5 * id;
    }

    // sprites.py:644
    override update(): void {
      this.rect.center = this.player.rect.center;
      if (this.exp < globals.lvl2) {
        this.move((28 - this.id * 4) * this.dir, 0);
        this.move(11 * this.dir, 0);
      } else if (this.exp < globals.lvl3) {
        this.move((28 - this.id * 12) * this.dir, 0);
        this.move(53 * this.dir, 0);
      } else if (this.exp < globals.lvl4) {
        this.move((28 - this.id * 16) * this.dir, 0);
        this.move(76 * this.dir, 0);
      } else {
        this.move((28 - this.id * 26) * this.dir, 0);
        this.move(129 * this.dir, 0);
      }
      this.life -= 1;
      if (this.life <= 0) {
        this.kill();
      }
    }
  }

  // sprites.py:662
  class Enemy extends Collidable {
    declare static groups: Groups;
    declare static left_images1: Surface[];
    declare static left_images2: Surface[];
    declare static left_images3: Surface[];
    declare static left_images4: Surface[];
    declare static left_images4flying: Surface[];
    /** Class attribute set by Game.main_loop every iteration (game.py:638). */
    declare static player: Player;
    declare angle: number;
    declare left_images: Surface[];
    declare right_images: Surface[];
    declare right_images4flying: Surface[];
    declare images: Surface[];
    declare count: number;
    declare hit: boolean;
    declare hitcount: number;
    declare speed: number;
    declare jump_speed: number;
    declare type: string;
    declare prevbottom: number;
    declare flying: boolean;
    declare x: number;
    declare y: number;
    declare up: string;

    // sprites.py:664
    constructor(pos: Pos, type = 'leggy') {
      super(Enemy.groups);
      this.angle = 0;
      if (type === 'leggy') {
        this.left_images = Enemy.left_images1;
      } else if (type === 'smiley') {
        this.left_images = Enemy.left_images2;
      } else if (type === 'shooty') {
        this.left_images = Enemy.left_images3;
      } else if (type === 'birdie') {
        this.left_images = Enemy.left_images4;
      }
      this.right_images = [];
      this.right_images4flying = [];
      for (const i of this.left_images) {
        this.right_images.push(pygame.transform.flip(i, 1, 0));
      }
      for (const j of Enemy.left_images4flying) {
        this.right_images4flying.push(pygame.transform.flip(j, 1, 0));
      }
      if (type !== 'birdie') {
        this.images = this.right_images;
      } else {
        this.images = this.left_images;
      }
      this.image = this.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.count = 0;
      this.hit = false;
      this.hitcount = 0;
      this.speed = 1;
      this.jump_speed = 0;
      this.type = type;
      this.prevbottom = this.rect.bottom;
      this.flying = false;
      [this.x, this.y] = this.rect.center;
      this.up = '';
    }

    // sprites.py:698
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.up = '';
        if (this.type !== 'birdie') {
          if (this.speed > 0) {
            this.images = this.right_images;
          }
          if (this.speed < 0) {
            this.images = this.left_images;
          }
          if (this.jump_speed < 8) {
            this.jump_speed += 0.3;
          }
          if (this.jump_speed <= 3) {
            this.image = this.images[pyMod(pyDiv(this.count, 8), 2)];
          } else {
            this.image = this.images[1];
          }
        }
        let mult = 1;
        if (this.type === 'smiley') {
          mult = 2;
        }
        if (this.type === 'shooty') {
          this.image = this.images[pyMod(pyDiv(this.count, 12), 3)];
          this.move(0, 1);
          if (this.prevbottom > this.rect.bottom) {
            this.up = 'up';
          } else if (this.prevbottom < this.rect.bottom) {
            this.up = 'down';
          }
        } else if (this.type === 'birdie') {
          this.rect.center = [this.x, this.y];
          const x = this.x - Enemy.player.rect.centerx;
          const y = this.y - Enemy.player.rect.centery;
          if (this.flying === false) {
            if (fabs(x) < 150) {
              this.flying = true;
            } else {
              this.image = this.images[pyMod(pyDiv(this.count, 30), 2)];
            }
          }
          if (this.flying === true) {
            const angle = atan2(y, x);
            const oldx = this.x;
            const oldy = this.y;
            this.angle = pyInt(270.0 - (angle * 180) / pi);
            this.x += sin(radians(this.angle)) * 1.3; // balance: was 1.6
            this.y += cos(radians(this.angle)) * 1.3; // balance: was 1.6
            if (this.x < oldx) {
              this.images = Enemy.left_images4flying;
            } else if (this.x > oldx) {
              this.images = this.right_images4flying;
            }
            if (this.hit === true && this.hitcount < 5) {
              if (this.y >= oldy) {
                this.y -= 10;
              } else {
                this.y += 10;
              }
              if (this.x <= oldx) {
                this.x += 10;
              } else {
                this.x -= 10;
              }
              this.hitcount += 1;
            } else {
              this.hit = false;
              this.hitcount = 0;
            }
            this.image = this.images[pyMod(pyDiv(this.count, 8), 2)];
          }
        } else {
          this.move(this.speed * mult, this.jump_speed);
        }
        this.count += 1;
        this.prevbottom = this.rect.bottom;
      }
    }

    // sprites.py:761. `sprite.on_left` raises AttributeError for a moving platform.
    override on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      this.clamp_off(sprite, side);
      if (side === LEFT_SIDE || (side === BOTTOM_SIDE && this.type === 'shooty')) {
        this.speed = 1;
      }
      if (side === RIGHT_SIDE) {
        this.speed = -1;
      }
      if (side === BOTTOM_SIDE && this.type !== 'shooty') {
        this.jump_speed = 0;
        if (attr<boolean>(sprite, 'on_left')) {
          const bottomleft = new Rect(0, 0, 1, 1);
          bottomleft.topright = this.rect.bottomleft;
          if (bottomleft.left < sprite.rect.left) {
            this.speed = 1;
          }
        }
        if (attr<boolean>(sprite, 'on_right')) {
          const bottomright = new Rect(0, 0, 1, 1);
          bottomright.topleft = this.rect.bottomright;
          if (bottomright.right > sprite.rect.right) {
            this.speed = -1;
          }
        }
      }
    }
  }

  // sprites.py:780
  class EnemyDie extends Collidable {
    declare static groups: Groups;
    declare static left_images: Surface[];
    declare static imagesExpSmiley: Surface[];
    declare static imagesExpShooty: Surface[];
    declare static imagesExpLeggy: Surface[];
    declare static imagesExpBirdie: Surface[];
    declare static diesound: Sound;
    declare static expfont: Font;
    declare width: number;
    declare height: number;
    declare poofimages: Surface[] | null;
    declare left_image: Surface;
    declare right_image: Surface;
    declare facing: number;
    /** Not set for the boss (sprites.py:819). */
    declare player: Player;
    declare playerfacing: number;
    declare type: string;
    declare timer: number;
    declare pos: Pos;
    declare hilow: boolean;
    declare exp: number;
    declare addedhearts: boolean;
    declare hitheight: number;
    declare lvls: number[];
    declare addedexp: boolean;
    declare factor: number;
    declare exptext: Surface;
    declare diesoundplayed: boolean;

    // sprites.py:782
    constructor(pos: Pos, facing: number, type: string, enemyexp: number, player: Player | null) {
      super(EnemyDie.groups);
      this.width = 0;
      this.height = 0;
      this.poofimages = [];
      if (type === 'leggy') {
        this.left_image = EnemyDie.left_images[0];
        this.width = 14;
        this.height = 17;
        this.poofimages = EnemyDie.imagesExpLeggy;
      } else if (type === 'smiley') {
        this.left_image = EnemyDie.left_images[1];
        this.width = 14;
        this.height = 14;
        this.poofimages = EnemyDie.imagesExpSmiley;
      } else if (type === 'shooty') {
        this.left_image = EnemyDie.left_images[2];
        this.width = 16;
        this.height = 15;
        this.poofimages = EnemyDie.imagesExpShooty;
      } else if (type === 'birdie') {
        this.left_image = EnemyDie.left_images[3];
        this.width = 30;
        this.height = 14;
        this.poofimages = EnemyDie.imagesExpBirdie;
      } else if (type === 'boss') {
        this.left_image = EnemyDie.left_images[4];
        this.width = 20;
        this.height = 27;
        this.poofimages = null;
      }
      this.right_image = pygame.transform.flip(this.left_image, 1, 0);
      this.facing = facing;
      if (this.facing < 0) {
        this.image = this.right_image;
      } else {
        this.image = this.left_image;
      }
      this.rect = this.image.get_rect({ center: pos });
      if (type !== 'boss') {
        this.player = player as Player;
      }
      this.playerfacing = 0;
      this.type = type;
      this.timer = 0;
      this.pos = pos;
      this.hilow = false;
      this.exp = enemyexp;
      if (this.exp > 3) this.exp = 3;
      this.addedhearts = false;
      this.hitheight = 0;
      this.lvls = [globals.lvl2, globals.lvl3, globals.lvl4];
      this.addedexp = false;
      this.factor = 1;
      this.exptext = EnemyDie.expfont.render(`+${this.exp}`, 1, globals.red, globals.gray); // "+%d" % self.exp
      this.diesoundplayed = false;
    }

    // sprites.py:836
    override update(): void {
      this.timer += 1;
      if (this.timer <= 5 && this.type !== 'boss') {
        this.playerfacing = this.player.facing;

        if (globals.exp >= globals.lvl2 && globals.exp < globals.lvl4) {
          if (this.player.jump_speed < 0) {
            this.hitheight += -7;
            this.hilow = true;
          } else if (this.player.jump_speed > .6) {
            this.hitheight += 7;
            this.hilow = true;
          } else {
            this.hitheight += random.randint(-2, 2);
          }

          if (this.timer === 5 && this.hilow === true) {
            this.hitheight = pyDiv(this.hitheight, 5); // hitheight /= 5 (int, may be negative)
          } else if (this.timer === 5 && this.hilow === false) {
            this.hitheight = random.randint(-1, 1);
          }
        }

        if (globals.exp < globals.lvl2) {
          if (this.player.jump_speed < 0) {
            this.hitheight = -1;
          } else if (this.player.jump_speed > .6) {
            this.hitheight = 1;
          } else {
            this.hitheight = 0;
          }
        } else if (globals.exp >= globals.lvl4) {
          if (this.player.jump_speed < 0) {
            this.hitheight = -12;
          } else if (this.player.jump_speed > .6) {
            this.hitheight = 6;
          } else {
            this.hitheight = -6;
          }
        }
      } else if (this.timer <= 45) {
        if (this.type === 'boss') {
          this.image = pygame.transform.rotate(this.image, 359);
          this.rect = this.rect.move(2, -6);
          if (pyMod(this.timer, 2) === 0) {
            this.factor += 1;
            this.image = pygame.transform.scale(this.image, [this.width * this.factor, this.height * this.factor]);
          }
          if (this.timer > 42 && this.timer <= 45) {
            if (this.diesoundplayed === false) {
              EnemyDie.diesound.play();
              this.diesoundplayed = true;
            }
          }
        } else if (globals.exp < globals.lvl2) {
          this.image = pygame.transform.rotate(this.image, 359);
          this.rect = this.rect.move(1 * this.playerfacing, this.hitheight);
          if (this.timer > 36 && this.timer <= 39) {
            if (this.diesoundplayed === false) {
              EnemyDie.diesound.play();
              this.diesoundplayed = true;
            }
            this.image = notNone(this.poofimages, '__getitem__')[0];
          } else if (this.timer > 39 && this.timer <= 42) {
            this.image = notNone(this.poofimages, '__getitem__')[1];
          } else if (this.timer > 42 && this.timer <= 45) {
            this.image = notNone(this.poofimages, '__getitem__')[2];
          }
        } else if (globals.exp < globals.lvl3) {
          this.image = pygame.transform.rotate(this.image, 181);
          this.rect = this.rect.move(3 * this.playerfacing, this.hitheight);
          if (this.timer > 36 && this.timer <= 39) {
            if (this.diesoundplayed === false) {
              EnemyDie.diesound.play();
              this.diesoundplayed = true;
            }
            this.image = notNone(this.poofimages, '__getitem__')[0];
          } else if (this.timer > 39 && this.timer <= 42) {
            this.image = notNone(this.poofimages, '__getitem__')[1];
          } else if (this.timer > 42 && this.timer <= 45) {
            this.image = notNone(this.poofimages, '__getitem__')[2];
          }
        } else if (globals.exp < globals.lvl4) {
          this.image = pygame.transform.rotate(this.image, 271);
          this.rect = this.rect.move(15 * this.playerfacing, this.hitheight);
          if (this.timer > 36 && this.timer <= 39) {
            if (this.diesoundplayed === false) {
              EnemyDie.diesound.play();
              this.diesoundplayed = true;
            }
          }
        } else {
          this.image = pygame.transform.rotate(this.image, 359);
          if (this.playerfacing === 1) {
            this.rect = this.rect.move(2 * this.playerfacing, this.hitheight);
          } else this.rect = this.rect.move(8 * this.playerfacing, this.hitheight);
          if (pyMod(this.timer, 2) === 0) {
            this.factor += 1;
            this.image = pygame.transform.scale(this.image, [this.width * this.factor, this.height * this.factor]);
          }
          if (this.timer > 42 && this.timer <= 45) {
            if (this.diesoundplayed === false) {
              EnemyDie.diesound.play();
              this.diesoundplayed = true;
            }
          }
        }
      } else if (this.timer <= 75 && this.type !== 'boss') {
        if (this.addedhearts === false && globals.exp < globals.lvl3) {
          this.addedhearts = true;
          if (random.randint(1, 5) === 5) {
            new Heart(this.rect.center);
          }
        }
        if (this.addedexp === false) {
          for (const l of this.lvls) {
            if ((globals.exp < l && globals.exp + this.exp >= l) && this.player.hp > 0) {
              new LevelUp(this.player);
              break;
            }
          }
          globals.exp += this.exp;
          this.addedexp = true;
          this.image = this.exptext;
          this.rect = this.image.get_rect({ center: this.pos });
          this.rect = this.rect.move(0, -10);
        }
        this.rect = this.rect.move(0, -1);
      } else this.kill();
    }
  }

  // sprites.py:944
  class LevelUp extends Collidable {
    declare static groups: Groups;
    declare static levelupsound: Sound;
    declare static lvlupfont: Font;
    declare player: Player;
    declare lvluptext: Surface[];
    declare timer: number;
    declare startedglow: boolean;

    // sprites.py:946
    constructor(player: Player) {
      super(LevelUp.groups);
      this.player = player;
      this.lvluptext = [LevelUp.lvlupfont.render('LV UP!', 1, globals.red),
        LevelUp.lvlupfont.render('LV UP!', 1, globals.gray)];
      this.timer = 0;
      this.startedglow = false;
      this.image = this.lvluptext[0];
      this.rect = this.image.get_rect({ center: this.player.rect.center });
      LevelUp.levelupsound.play();
    }

    // sprites.py:957
    override update(): void {
      this.timer += 1;
      if (this.timer < 49) {
        if (this.startedglow === false) {
          new Glow(this.player);
          this.startedglow = true;
        }
        this.image = this.lvluptext[pyMod(pyDiv(this.timer, 4), 2)];
        this.rect.center = this.player.rect.center;
        this.rect = this.image.get_rect({ center: this.player.rect.center });
        if (pyMod(this.timer, 2) === 0) {
          this.rect = this.rect.move(-3, -35 - this.timer);
        } else {
          this.rect = this.rect.move(3, -35 - this.timer);
        }
      } else this.kill();
    }
  }

  // sprites.py:972. No `speed` attribute (Player.hit falls into its bare except).
  class EnemyShot extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    /** Class attribute set by Game.main_loop every iteration (game.py:636). */
    declare static player: Player;
    declare x: number;
    declare y: number;
    declare angle: number;
    declare count: number;

    // sprites.py:974
    constructor(pos: Pos) {
      super(EnemyShot.groups);
      this.image = EnemyShot.images[0];
      this.rect = this.image.get_rect({ center: pos });
      [this.x, this.y] = this.rect.center;
      const x = this.x - EnemyShot.player.rect.centerx;
      const y = this.y - EnemyShot.player.rect.centery;
      const angle = atan2(y, x);
      this.angle = pyInt(270.0 - (angle * 180) / pi);
      this.count = 0;
    }

    // sprites.py:984
    override update(): void {
      this.rect.center = [this.x, this.y];
      const speed = 3; // balance: was 4
      this.x += sin(radians(this.angle)) * speed;
      this.y += cos(radians(this.angle)) * speed;
      this.image = EnemyShot.images[pyMod(pyDiv(this.count, 3), 2)];
      this.count += 1;
    }
  }

  // sprites.py:992
  class Heart extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    /** Class attribute set by Game.main_loop every iteration (game.py:637). */
    declare static player: Player;
    declare x: number;
    declare y: number;
    declare angle: number;
    declare count: number;

    // sprites.py:993
    constructor(pos: Pos) {
      super(Heart.groups);
      this.image = Heart.images[0];
      this.rect = this.image.get_rect({ center: pos });
      [this.x, this.y] = this.rect.center;
      const x = this.x - Heart.player.rect.centerx;
      const y = this.y - Heart.player.rect.centery;
      const angle = atan2(y, x);
      this.angle = pyInt(270.0 - (angle * 180) / pi);
      this.count = 0;
    }

    // sprites.py:1004
    override update(): void {
      this.rect.center = [this.x, this.y];
      const x = this.x - Heart.player.rect.centerx;
      const y = this.y - Heart.player.rect.centery;
      const angle = atan2(y, x);
      this.angle = pyInt(270.0 - (angle * 180) / pi);
      this.x += sin(radians(this.angle)) * 1.5;
      this.y += cos(radians(this.angle)) * 1.5;
      this.image = Heart.images[pyMod(pyDiv(this.count, 4), 4)];
      this.count += 1;
    }
  }

  // sprites.py:1015
  class Coin extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];

    // sprites.py:1017
    constructor(pos: Pos) {
      super(Coin.groups);
      this.image = Coin.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
    }

    // sprites.py:1022
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.image = Coin.images[pyMod(pyDiv(frame, 6), 6)];
      }
    }
  }

  // sprites.py:1026
  class Sushi extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];

    // sprites.py:1028
    constructor(pos: Pos) {
      super(Sushi.groups);
      this.image = Sushi.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
    }

    // sprites.py:1033
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.image = Sushi.images[pyMod(pyDiv(frame, 5), 5)];
      }
    }
  }

  // sprites.py:1037
  class ItemDie extends Collidable {
    declare static groups: Groups;
    declare static imagesD: Surface[];
    declare static imagesC: Surface[];
    declare static imagesL: Surface[];
    declare images: Surface[];
    declare images2: Surface[];
    declare timer: number;

    // sprites.py:1039
    constructor(pos: Pos, type: string) {
      super(ItemDie.groups);
      if (type === 'coin') {
        this.images = ItemDie.imagesC;
      } else if (type === 'droplet') {
        this.images = ItemDie.imagesD;
      } else if (type === 'sushi') {
        this.images = ItemDie.imagesL;
      }
      const x = random.randint(0, 1);
      const y = random.randint(0, 1);
      this.images2 = [];
      for (const i of this.images) {
        this.images2.push(pygame.transform.flip(i, x, y));
      }
      this.image = this.images2[0];
      this.rect = this.image.get_rect({ center: pos });
      if (type === 'crabby') this.rect = this.rect.move(0, -11);
      this.timer = 0;
    }

    // sprites.py:1057
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.timer += 1;
        this.image = this.images2[pyMod(pyDiv(this.timer, 5), 5)];
      }
    }
  }

  // sprites.py:1062
  class ItemRise extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare timer: number;

    // sprites.py:1064
    constructor(pos: Pos, type: string) {
      super(ItemRise.groups);
      if (type === 'coin') {
        this.image = ItemRise.images[0];
      } else if (type === 'droplet') {
        this.image = ItemRise.images[1];
      } else if (type === 'sushi') {
        this.image = ItemRise.images[2];
      }
      this.rect = this.image.get_rect({ center: pos });
      this.timer = 0;
    }

    // sprites.py:1075
    override update(): void {
      if (this.timer < 24) {
        this.rect = this.rect.move(0, -1);
      } else this.kill();
      this.timer += 1;
    }
  }

  // sprites.py:1081
  class PlayerDie extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare static poofimages: Surface[];
    declare static diesound: Sound;
    declare timer: number;
    declare pos: Pos;
    declare timer2: number;
    declare count: number;
    declare backwards: boolean;
    declare diesoundplayed: boolean;

    // sprites.py:1083
    constructor(pos: Pos) {
      super(PlayerDie.groups);
      this.image = PlayerDie.images[0];
      this.rect = this.image.get_rect({ center: pos });
      this.timer = 0;
      this.pos = pos;
      this.timer2 = 0;
      this.count = 0;
      this.backwards = false;
      this.diesoundplayed = false;
    }

    // sprites.py:1094
    override update(): void {
      if (this.count === 2) {
        if (this.diesoundplayed === false) {
          PlayerDie.diesound.play();
          this.diesoundplayed = true;
        }
        if (this.timer2 <= 2) {
          this.image = PlayerDie.poofimages[0];
          this.rect = this.image.get_rect({ center: this.pos });
        } else if (this.timer2 > 2 && this.timer2 <= 5) {
          this.image = PlayerDie.poofimages[1];
          this.rect = this.image.get_rect({ center: this.pos });
        } else if (this.timer2 > 5 && this.timer2 <= 8) {
          this.image = PlayerDie.poofimages[2];
          this.rect = this.image.get_rect({ center: this.pos });
        } else this.kill();
        this.timer2 += 1;
      }
      if (this.timer === 14 && this.count < 2) {
        this.backwards = true;
        this.timer -= 1;
      }
      if (this.timer <= 13 && this.backwards === false && this.count < 2) {
        this.image = pyIndex(PlayerDie.images, this.timer);
        this.timer += 1;
      }
      if (this.timer <= 13 && this.backwards === true && this.count < 2) {
        this.image = pyIndex(PlayerDie.images, this.timer);
        this.timer -= 1;
        if (this.timer === 0) {
          this.backwards = false;
          this.count += 1;
        }
      }
    }
  }

  // sprites.py:1123
  class Finish extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];

    // sprites.py:1125
    constructor(pos: Pos) {
      super(Finish.groups);
      this.image = Finish.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
    }

    // sprites.py:1130
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.image = Finish.images[pyMod(pyDiv(frame, 4), 5)];
      }
    }
  }

  // sprites.py:1134
  class Droplet extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];

    // sprites.py:1135
    constructor(pos: Pos) {
      super(Droplet.groups);
      this.image = Droplet.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
    }

    // sprites.py:1140
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.image = Droplet.images[pyMod(pyDiv(frame, 5), 5)];
      }
    }
  }

  // sprites.py:1144
  class Lamp extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare count: number;

    // sprites.py:1145
    constructor(pos: Pos) {
      super(Lamp.groups);
      this.image = Lamp.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.count = 0;
    }

    // sprites.py:1150
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.count += 1;
        this.image = Lamp.images[pyMod(pyDiv(frame, 4), 4)];
        if (this.count >= 300 && this.count <= 310) {
          this.image = Lamp.images[4];
        } else if (this.count > 310 && this.count <= 315) {
          this.image = Lamp.images[1];
        } else if (this.count > 315) {
          this.image = Lamp.images[4];
          if (this.count === 450) {
            this.count = 0;
          }
        }
      }
    }
  }

  // sprites.py:1163
  class Hydrant extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare count: number;

    // sprites.py:1164
    constructor(pos: Pos) {
      super(Hydrant.groups);
      this.image = Hydrant.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.count = 0;
    }

    // sprites.py:1169
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        if (this.count <= 28) {
          this.image = Hydrant.images[pyMod(pyDiv(this.count, 2), 14)];
        }
        if (this.count > 128) {
          this.count = 0;
        }
        this.count += 1;
      }
    }
  }

  // sprites.py:1177
  class Tower extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];

    // sprites.py:1178
    constructor(pos: Pos) {
      super(Tower.groups);
      this.image = Tower.images[random.randint(0, 7)];
      this.rect = this.image.get_rect({ topleft: pos });
    }
  }

  // sprites.py:1183
  class Glow extends Collidable {
    declare static groups: Groups;
    declare static images: Surface[];
    declare player: Player;
    declare timer: number;

    // sprites.py:1184
    constructor(player: Player) {
      super(Glow.groups);
      this.player = player;
      this.timer = 0;
      this.image = Glow.images[0];
      this.rect = this.image.get_rect({ center: this.player.rect.center });
    }

    // sprites.py:1191
    override update(): void {
      this.timer += 1;
      if (this.timer < 48) {
        if (this.timer >= 16 && this.timer < 32) {
          this.image = Glow.images[this.timer - 16];
        } else if (this.timer >= 32 && this.timer < 48) {
          this.image = Glow.images[this.timer - 32];
        } else this.image = Glow.images[this.timer];
        this.rect.center = this.player.rect.center;
        this.rect = this.image.get_rect({ center: this.player.rect.center });
      } else {
        this.kill();
      }
    }
  }

  // sprites.py:1204
  class TipGuy extends Collidable {
    declare static groups: Groups;
    declare static right_images: Surface[];
    declare static standing_right: Surface[];
    declare static surprise: Surface;
    declare left_images: Surface[];
    declare standing_left: Surface[];
    declare images: Surface[];
    declare speed: number;
    declare count: number;
    declare facing: number;
    declare speedface: boolean;
    declare hit: boolean;
    declare hitcount: number;
    declare hitme: Conversations | null;
    declare yellhitme: boolean;

    // sprites.py:1206
    constructor(pos: Pos, yellhitme: boolean) {
      super(TipGuy.groups);
      this.left_images = [];
      for (const i of TipGuy.right_images) {
        this.left_images.push(pygame.transform.flip(i, 1, 0));
      }
      this.standing_left = [];
      for (const i of TipGuy.standing_right) {
        this.standing_left.push(pygame.transform.flip(i, 1, 0));
      }
      this.images = this.left_images;
      this.image = this.images[0];
      this.rect = this.image.get_rect({ topleft: pos });
      this.speed = 0;
      this.count = -120;
      this.facing = 1;
      this.speedface = true;
      this.hit = false;
      this.hitcount = -240;
      this.hitme = null;
      this.yellhitme = yellhitme;
    }

    // sprites.py:1226. `sprite.on_left` raises AttributeError for a moving platform.
    override on_collision(side: Side, sprite: Collidable, _group: OrderedUpdates): void {
      this.clamp_off(sprite, side);
      if (side === LEFT_SIDE && this.count >= 0) {
        this.speed = 1;
      }
      if (side === RIGHT_SIDE && this.count >= 0) {
        this.speed = -1;
      }
      if (side === BOTTOM_SIDE && this.count >= 0) {
        if (attr<boolean>(sprite, 'on_left')) {
          const bottomleft = new Rect(0, 0, 1, 1);
          bottomleft.topright = this.rect.bottomleft;
          if (bottomleft.left < sprite.rect.left) {
            this.speed = 1;
          }
        }
        if (attr<boolean>(sprite, 'on_right')) {
          const bottomright = new Rect(0, 0, 1, 1);
          bottomright.topleft = this.rect.bottomright;
          if (bottomright.right > sprite.rect.right) {
            this.speed = -1;
          }
        }
      }
    }

    // sprites.py:1244
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        if (this.hit === true) {
          if (this.hitme !== null) this.hitme.kill();
          if (this.facing === 1) {
            this.image = TipGuy.surprise;
          } else {
            this.image = pygame.transform.flip(TipGuy.surprise, 1, 0);
          }
          if (this.hitcount >= 0) {
            this.hit = false;
            this.hitcount = -240;
          }
          this.hitcount += 1;
        } else {
          if (this.count > 240) {
            this.count = -120;
            this.speed = 0;
            this.speedface = true;
          }
          if (this.count >= 0 && this.speedface) {
            this.speed = this.facing;
            this.speedface = false;
            if (this.yellhitme) {
              this.hitme = new Conversations(this.rect.center, ' Hit me! ', 3, this);
            }
          }
          if (this.speed > 0) {
            this.images = TipGuy.right_images;
          } else if (this.speed < 0) {
            this.images = this.left_images;
          } else {
            if (this.facing === 1) {
              this.images = TipGuy.standing_right;
            } else {
              this.images = this.standing_left;
            }
          }
          if (this.speed !== 0) {
            this.facing = this.speed;
            this.image = this.images[pyMod(pyDiv(this.count, 6), 4)];
          } else {
            this.image = this.images[pyMod(pyDiv(this.count, 30), 2)];
          }
          this.move(this.speed, 1);
          this.count += 1;
        }
      }
    }
  }

  // sprites.py:1283
  class Conversations extends Collidable {
    declare static groups: Groups;
    declare static font7: Font;
    declare static font8: Font;
    declare static font10: Font;
    declare nosprite: boolean;
    /** Not set when `sprite` is None (then sprites.py:1323 raises AttributeError). */
    declare sprite: Collidable;
    declare x: number;
    declare y: number;
    declare timer: number;
    declare type: string | null;
    declare size: number;

    // sprites.py:1285
    constructor(pos: Pos, type: string | null, size: number, sprite: Collidable | null = null, lvl: number | null = null) {
      super(Conversations.groups);
      this.nosprite = false;
      if (sprite !== null) {
        this.sprite = sprite;
        const [x, y] = pos;
        pos = [x, y - 38];
      } else {
        this.nosprite = true;
      }
      [this.x, this.y] = pos;
      this.timer = 0;
      if (lvl === null) {
        this.type = type;
      } else {
        this.type = this.getType(lvl);
      }
      let font: Font | null = null;
      this.size = size;
      if (size === 1) {
        font = Conversations.font7;
      } else if (size === 2) {
        font = Conversations.font8;
      } else if (size === 3) {
        font = Conversations.font10;
      }
      if (typeof this.type === 'string') { // isinstance(self.type, basestring)
        const f = notNone(font, 'render');
        if (this.type.includes('|')) {
          const text = this.type.split('|');
          this.image = pygame.Surface([240, (f.get_height() * 3) + 3]);
          this.image.fill(globals.white);
          let z = 0;
          for (const i of text) {
            if (z === 0) {
              this.image.blit(f.render(i, 1, globals.black), [1, 1]);
            } else {
              this.image.blit(f.render(i, 1, globals.black), [1, (z * f.get_height()) + 1]);
            }
            z += 1;
          }
        } else {
          this.image = f.render(this.type, 1, globals.black, globals.white);
        }
      }
      this.rect = notNone(this.image, 'get_rect').get_rect({ center: pos });
      const [x, y] = attr<Collidable>(this, 'sprite').rect.center;
      if (this.size === 3) {
        if (this.sprite.rect.left <= 20) {
          this.rect.left = 0;
          this.rect.centery = y - 38;
        } else {
          this.rect.center = [x, y - 38];
        }
      } else if (this.size === 1) {
        if (this.sprite.rect.left <= 95) {
          this.rect.left = 0;
          this.rect.centery = y - 38;
        } else {
          this.rect.center = [x, y - 38];
        }
      }
    }

    // sprites.py:1337
    getType(lvl: number): string {
      if (lvl === 1) {
        return ' Glistening tokens.| Take them all and you will find| a pleasant surprise.';
      } else if (lvl === 2) {
        return '     Jumping while midair.|     Seems counterintuitive,|     but you start to float.';
      } else if (lvl === 3) {
        return '      With each monster hit,|      experience rises. New|      powers are soon yours.';
      } else if (lvl === 7) {
        return '    Lampposts and hydrants.|    Behind them you are out of|    sight; surprise your foes.';
      } else if (lvl === 8) {
        return '   Blue drops of water.|   Delicious time machines. Ten|   seconds of freedom.';
      } else if (lvl === 9) {
        return "   Your ink is sticky.|   I don't really like it, but|   I hear items do.";
      } else if (lvl === 13) {
        return '   A stylish attack.|   Foes launched at every angle.|   Nets you more XP.';
      } else if (lvl === 14) {
        return 'Pulsing enemy orbs.|They hurt; drain your hearts away.|Use a shield of ink.';
      } else {
        return "     You should not be here!|     I don't have a haiku for|     this level! Oh, wait.";
      }
    }

    // sprites.py:1357
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.timer += 1;
        if (this.nosprite === false) {
          if (this.timer <= 240) {
            const [x, y] = this.sprite.rect.center;
            if (this.size === 3) {
              if (this.sprite.rect.left <= 20) {
                this.rect.left = 0;
                this.rect.centery = y - 38;
              } else {
                this.rect.center = [x, y - 38];
              }
            } else if (this.size === 1) {
              if (this.sprite.rect.left <= 95) {
                this.rect.left = 0;
                this.rect.centery = y - 38;
              } else {
                this.rect.center = [x, y - 38];
              }
            }
          } else {
            this.kill();
          }
        } else {
          if (this.timer > 240) {
            this.kill();
          }
        }
      }
    }
  }

  // sprites.py:1381
  class Pole extends Collidable {
    declare static groups: Groups;
    /** images[1] is shared: every new Pole blits "GO"/"!!" onto it again (idempotent, FINDINGS "alphablit"). */
    declare static images: Surface[];
    declare static screens: Surface[];
    declare timer: number;
    declare imageblank: Surface;
    declare imagefull: Surface;
    declare random: number;

    // sprites.py:1382
    constructor(pos: Pos) {
      super(Pole.groups);
      this.timer = 0;
      this.imageblank = Pole.images[0];
      this.imagefull = Pole.images[1];
      this.imagefull.blit(Pole.screens[0], [9, 11]);
      this.imagefull.blit(Pole.screens[1], [9, 19]);
      this.random = random.randint(0, 50);
      this.image = this.imagefull;
      this.rect = this.image.get_rect({ topleft: pos });
    }

    // sprites.py:1393
    override update(): void {
      if (fabs(globals.camerax - this.rect.centerx) < 600) {
        this.timer += 1;
        if (this.timer > 150 + this.random && this.timer <= 160 + this.random) {
          this.image = this.imageblank;
        }
        if (this.timer > 160 + this.random && this.timer <= 205 + this.random) {
          this.image = this.imagefull;
        } else if (this.timer > 205 + this.random && this.timer <= 210 + this.random) {
          this.image = this.imageblank;
        } else if (this.timer > 210 + this.random && this.timer <= 215 + this.random) {
          this.image = this.imagefull;
        } else if (this.timer > 215 + this.random && this.timer <= 220 + this.random) {
          this.image = this.imageblank;
        } else if (this.timer > 260 + this.random) {
          this.image = this.imagefull;
          if (this.timer >= 300 + this.random) {
            this.timer = 0;
          }
        }
      }
    }
  }

  return {
    TOP_SIDE, BOTTOM_SIDE, LEFT_SIDE, RIGHT_SIDE, speed_to_side,
    /** sprites.frame (read only from outside). */
    get frame(): number { return frame; },
    Collidable, Player, Boss, Platform, Spikes, AirPlatform, Spring, MovingPlatformVert, MovingPlatformHoriz,
    Brother, Inker, Enemy, EnemyDie, LevelUp, EnemyShot, Heart, Coin, Sushi, ItemDie, ItemRise, PlayerDie,
    Finish, Droplet, Lamp, Hydrant, Tower, Glow, TipGuy, Conversations, Pole,
  };
}

type M = ReturnType<typeof sprites_module>;
export type Collidable = InstanceType<M['Collidable']>;
export type Player = InstanceType<M['Player']>;
export type Boss = InstanceType<M['Boss']>;
export type Brother = InstanceType<M['Brother']>;
export type Enemy = InstanceType<M['Enemy']>;
export type Conversations = InstanceType<M['Conversations']>;
