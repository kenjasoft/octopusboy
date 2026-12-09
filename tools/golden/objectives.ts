// Search objectives (tools/golden/search.ts --obj NAME). An objective adds a
// score to the cell key (explored more where it is higher) and a goal test,
// evaluated at the start of every main_loop iteration (the state after the
// previous iteration). Names:
//   clear             the level ends (Finish; default)
//   allcoins          clear with every coin of the level (1 UP)
//   exp:N             globals.exp >= N (kills without a hit; sushi)
//   droplet, sushi, spring, frog, heart
//   cover-lamp|cover-hydrant|cover-pole   an enemy or shot overlaps the player inside that cover
//   shot              an EnemyShot overlaps the vulnerable player (a hit)
//   crush             a vertical moving platform kills the player
//   spikes, fall, enemy   that kind of death
//   kill:N            an enemy dies while globals.exp >= N (the EnemyDie path of that XP level)
//   boss              level 15: the boss is dead (score: hits on the boss, then camera progress)
import type { Game } from '../../src/game/game.ts';
import type { Runtime } from '../../src/game/runtime.ts';

export interface Objective {
  readonly name: string;
  /** Part of the cell key; higher is better. */
  score(g: Game, rt: Runtime): number;
  /** Goal reached at this tick (non-clear objectives). */
  goal(g: Game, rt: Runtime): boolean;
  /** The level clear counts as the goal if this is true at the last tick before it. */
  clearOk(lastScore: number, g: Game): boolean;
  /** A death that is the goal (stops the search with success). */
  deathOk(rt: Runtime): boolean;
  /** Called once per run with the new Runtime (instrumentation). */
  hook?(rt: Runtime): void;
}

type Flags = { crushed: boolean; spiked: boolean; hitDeath: boolean };
const flags = new WeakMap<Runtime, Flags>();
const fl = (rt: Runtime): Flags => {
  let f = flags.get(rt);
  if (!f) flags.set(rt, (f = { crushed: false, spiked: false, hitDeath: false }));
  return f;
};

function overlapsAny(g: Game, groupNames: ('enemies' | 'shots')[]): boolean {
  const pr = g.player.rect;
  for (const n of groupNames) for (const s of g[n] as Iterable<{ rect: typeof pr }>) if (s.rect.colliderect(pr)) return true;
  return false;
}

const audioCount = (rt: Runtime, file: string): number => rt.pg.mix.log.filter((l) => l.includes(file)).length;

export function objective(name: string): Objective {
  const base: Objective = {
    name,
    score: () => 0,
    goal: () => false,
    clearOk: () => false,
    deathOk: () => false,
  };
  if (name === 'clear') return { ...base, clearOk: () => true };
  if (name === 'allcoins') {
    return {
      ...base,
      score: (g) => g.numcoinslevel,
      clearOk: (last, g) => last === g.numcoinsperlevel[g.lvl - 2],
    };
  }
  if (name.startsWith('exp:')) {
    const n = Number(name.slice(4));
    return { ...base, score: (_g, rt) => rt.globals.exp, goal: (_g, rt) => rt.globals.exp >= n };
  }
  if (name.startsWith('kill:')) {
    const n = Number(name.slice(5));
    const seen = new WeakMap<Game, number>();
    return {
      ...base,
      score: (_g, rt) => Math.min(rt.globals.exp, n),
      goal: (g, rt) => {
        const before = seen.get(g) ?? g.numenemieskilled;
        seen.set(g, g.numenemieskilled);
        return g.numenemieskilled > before && rt.globals.exp >= n;
      },
    };
  }
  if (name === 'boss') {
    return {
      ...base,
      score: (g) => (g.boss && g.camera.defeathim ? 1 + (6 - g.boss.hp) : 0),
      goal: (g) => g.boss !== null && g.camera.defeathim && !g.boss.alive(),
    };
  }
  if (name === 'droplet') return { ...base, goal: (g) => g.droplet_timer > 0 };
  if (name === 'sushi') return { ...base, goal: (g) => g.numsushistotal > 0 };
  if (name === 'spring') return { ...base, goal: (g) => g.player.springing };
  if (name === 'frog') return { ...base, goal: (g) => [...(g.tipguy as Iterable<{ hit: boolean }>)].some((t) => t.hit) };
  if (name === 'heart') return { ...base, goal: (_g, rt) => audioCount(rt, 'heart.wav') > 0 };
  if (name.startsWith('cover-')) {
    const k = name.slice(6) as 'lamp' | 'hydrant' | 'pole';
    return {
      ...base,
      goal: (g) => {
        const cov = k === 'lamp' ? !g.vulnerable_lamp : k === 'hydrant' ? !g.vulnerable_hydrant : !g.vulnerable_pole;
        return cov && overlapsAny(g, ['enemies', 'shots']);
      },
    };
  }
  if (name === 'shot') {
    return { ...base, goal: (g) => g.vulnerable_lamp && g.vulnerable_hydrant && g.vulnerable_pole && overlapsAny(g, ['shots']) };
  }
  if (name === 'crush' || name === 'spikes' || name === 'enemy') {
    return {
      ...base,
      deathOk: (rt) => (name === 'crush' ? fl(rt).crushed : name === 'spikes' ? fl(rt).spiked : fl(rt).hitDeath),
      hook: (rt) => {
        const f = fl(rt);
        const { MovingPlatformVert, Player } = rt.sprites;
        const mpv = MovingPlatformVert.prototype as unknown as { on_collision: (...a: unknown[]) => void };
        const realM = mpv.on_collision;
        mpv.on_collision = function (this: unknown, side: unknown, spriteU: unknown, group: unknown) {
          const sprite = spriteU as { alive(): boolean };
          const was = sprite.alive();
          realM.call(this, side, sprite, group);
          if (was && !sprite.alive() && sprite instanceof Player) f.crushed = true;
        };
        const pp = Player.prototype as unknown as { on_collision: (...a: unknown[]) => void; hit: (...a: unknown[]) => void };
        const realP = pp.on_collision;
        pp.on_collision = function (this: { alive(): boolean }, ...a: unknown[]) {
          const was = this.alive();
          realP.apply(this, a);
          if (was && !this.alive()) f.spiked = true;
        };
        const realH = pp.hit;
        pp.hit = function (this: { alive(): boolean }, ...a: unknown[]) {
          const was = this.alive();
          realH.apply(this, a);
          if (was && !this.alive()) f.hitDeath = true;
        };
      },
    };
  }
  if (name === 'fall') {
    return { ...base, deathOk: () => true }; // checked in search.ts: rect.top >= 475 at the death
  }
  throw new Error(`unknown objective ${name}`);
}
