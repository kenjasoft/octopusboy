// Feature scenarios (PLAN.md Phase 4 step 2): level clears, items, cover,
// deaths, game over, boss, full run. They play plans found by
// tools/golden/search.ts (tools/golden/plans/*.txt); a scenario whose plan is
// missing is not registered.
import type { Game } from '../../src/game/game.ts';
import type { Runtime } from '../../src/game/runtime.ts';
import { def, endWithEsc, lvlName, rec, sc } from './make_scenarios.ts';
import { simulate } from './sim.ts';
import { DONE, Events, menuContinue, menuStart, RIGHT, savText, skipIntro, type Controller, type CtlApi, type Key } from './lib.ts';
import { continuePre, levelController, planFile } from './search.ts';

/** Taps inside a freeze that starts in this iteration (api.at, times after now). */
function freezeKeys(api: CtlApi, keys: readonly [number, Key][], hold = 40): void {
  for (const [dt, key] of keys) {
    api.at(api.now + dt, 'down', key);
    api.at(api.now + dt + hold, 'up', key);
  }
}

/**
 * Play `plan` from the first tick of the run, then (also after a death or a
 * level change) idle for `idle` iterations, then Esc. `atEnd` runs in the last
 * plan iteration (e.g. keys inside the freeze it causes).
 */
function playThen(plan: ArrayLike<number>, idle: number, atEnd?: (api: CtlApi, g: Game) => void, after?: Controller, atIdle?: (api: CtlApi, g: Game) => void): Controller {
  let k = 0;
  let idleLeft = idle;
  return endWithEsc((g, it, api, rt) => {
    const kk = k++;
    if (kk < plan.length) {
      if (kk === plan.length - 1) atEnd?.(api, g);
      return plan[kk];
    }
    atIdle?.(api, g);
    if (after) return after(g, it, api, rt);
    if (g.bossflag) return 0; // idle counts on the next level, not in the boss cutscene
    return idleLeft-- > 0 ? 0 : DONE;
  });
}

const titleEsc = (t: number, ev: Events): void => {
  ev.tap(t + 500, 'escape');
};

export function featureScenarios(): void {
  // --- Level clears: plan, keys during ONWARD (queued, then drained by the next intro), next level idle, Esc, Esc
  for (let l = 1; l <= 14; l++) {
    const plan = planFile(lvlName(l));
    if (!plan) continue;
    const boss = l === 5 || l === 11 || l === 14;
    def(`${lvlName(l)}-clear`, `level ${l}: a searched clear, keys in the ONWARD freeze${boss ? ', the boss cutscene' : ''}, level ${l + 1} idle, Esc, Esc`, () =>
      rec({
        description: `level ${l} via continue: a searched clear; z/return/escape/x taps and a held right inside the ONWARD freeze (queued, drained by the next intro or boss cutscene)${boss ? `; boss cutscene; level ${l + 1}` : `; level ${l + 1}`} idle 60 iterations; Esc, Esc`,
        seed: 100 + l, save: savText(l), pre: continuePre(l),
        control: playThen(plan, 60, (api) => {
          freezeKeys(api, [[300, 'z'], [700, 'return'], [1100, 'escape'], [1500, 'x']]);
          api.at(api.now + 1800, 'down', 'right'); // queued in the freeze
          // Next level: the KEYUP comes inside the intro wait (state only). Boss cutscene: it has
          // no wait before its first tick, so the KEYUP stays inside the ONWARD freeze.
          api.at(api.now + (boss ? 1950 : 3000), 'up', 'right');
        }),
        tail: titleEsc,
      }),
    );
  }

  // --- Items, cover, XP, hits and deaths found by objective searches (plan name lvlNN-<obj>).
  const found: [number, string, string, number][] = [
    // [level, plan suffix, description, idle after]
    [1, 'allcoins', 'all 13 coins, ONWARD + 1 UP (lives 4), level 2 idle', 60],
    [1, 'frog', 'ink the frog: "Hit me!"', 120],
    [4, 'cover-lamp', 'an enemy passes the player under a lamp', 80],
    [14, 'cover-pole', 'an enemy passes the player at a pole (no enemy reaches the level 2 pole)', 80],
    [8, 'cover-hydrant', 'an enemy passes the player at a hydrant (the level 4 hydrant is out of reach of enemies)', 80],
    [5, 'spring', 'a spring jump', 80],
    [6, 'droplet', 'a droplet: +550 time, blue blinking HUD', 120],
    [6, 'sushi', 'a sushi: LV UP to XP level 2', 120],
    [8, 'shot', 'hit by an enemy shot', 80],
    [3, 'heart', 'a heart from a killed enemy', 80],
    [11, 'kill7', 'an enemy killed at XP level 2 (exp >= 7)', 80],
    [14, 'kill21', 'an enemy killed at XP level 3 (exp >= 21)', 80],
    [14, 'kill42', 'an enemy killed at XP level 4 (exp >= 42)', 80],
    [3, 'enemy', 'death by enemy hits (3 hearts), respawn', 80],
    [2, 'spikes', 'death on spikes, respawn', 80],
    [7, 'fall', 'death by a fall into the pit at columns 83-89, respawn (level 4 has no pit)', 80],
    [5, 'crush', 'crushed by a vertical moving platform, respawn', 80],
  ];
  for (const [l, suffix, desc, idle] of found) {
    const name = `${lvlName(l)}-${suffix}`;
    const plan = planFile(name);
    if (!plan) continue;
    def(name, `level ${l}: ${desc}`, () =>
      rec({
        description: `level ${l} via continue: ${desc} (searched plan ${name}); ${idle} idle iterations; Esc, Esc`,
        seed: 100 + l, save: savText(l), pre: continuePre(l),
        control: playThen(plan, idle, (api) => {
          if (suffix === 'allcoins') freezeKeys(api, [[500, 'z'], [2500, 'return'], [3500, 'x']]); // in ONWARD and in 1 UP
          // a fall or a crush (sprite.kill() in MovingPlatformVert.on_collision, sprites.py:524) kills at once: the 2 s freeze starts in this iteration
          if (suffix === 'fall' || suffix === 'crush') freezeKeys(api, [[60, 'z']]);
        }, undefined, (api, g) => {
          // spikes, enemy: a PlayerDie animation first; its update with count 2 and timer2 > 8 kills it,
          // and the 2 s death freeze starts in that iteration (sprites.py:1095-1108, game.py:933)
          if (suffix !== 'spikes' && suffix !== 'enemy') return;
          for (const s of g.playerdying.sprites()) {
            const d = s as unknown as { count: number; timer2: number };
            if (d.count === 2 && d.timer2 > 8) freezeKeys(api, [[60, 'z']]);
          }
        }),
        tail: titleEsc,
      }),
    );
  }

  // --- Time-out: idle on level 1 until TIME IS UP (white flashes at 550, 495, ...), respawn, Esc
  def('lvl01-timeout', 'level 1: idle until TIME IS UP, respawn with 2 lives, Esc, Esc', () =>
    rec({
      description: 'level 1 via continue: idle 3400 iterations: the time runs out (white flashes in the last 10 s), TIME IS UP, respawn; Esc, Esc',
      seed: 51, save: savText(1), pre: continuePre(1),
      control: endWithEsc((_g, it) => (it < 3400 ? 0 : DONE)),
      tail: titleEsc,
    }),
  );

  // --- Forced scroll: walk past x 120, then idle until scrolled off ("YOU DIED"), respawn
  for (const l of [6, 12, 15]) {
    def(`${lvlName(l)}-scrolloff`, `level ${l}: walk past x 120, idle until the camera leaves the player`, () => {
      let firstPlayer: unknown = null;
      return rec({
        description: `level ${l} via continue: walk right past x 120 (the camera starts to scroll), stand still until the player is 60 px left of the camera (YOU DIED), respawn; Esc, Esc`,
        seed: 60 + l, save: savText(l), pre: continuePre(l),
        control: endWithEsc((g, it) => {
          if (it === 0) firstPlayer = g.player;
          if (g.player !== firstPlayer) return DONE;
          if (it === 0) return 0;
          return g.player.rect.centerx <= 125 && it < 200 ? RIGHT : it < 2000 ? 0 : DONE;
        }),
        tail: titleEsc,
      });
    });
  }

  // --- Game over on level 15 (an idle player falls at once): GAME OVER, stats, CONTINUE? yes / no.
  // No game-loop input: a probe run gives the exact time of the 4th fall.
  for (const answer of ['yes', 'no'] as const) {
    def(`gameover-${answer}`, `level 15: 4 falls, GAME OVER, stats, CONTINUE? ${answer}`, () => {
      const pre = continuePre(15);
      const probe = simulate({ events: pre.sorted(), seed: 70, save: savText(15), maxVtime: 120_000 });
      const dies = probe.audio.filter((l) => l.includes('die.wav')).map((l) => Number(l.split(' ')[0]));
      if (dies.length < 4) throw new Error(`gameover probe: ${dies.length} falls`);
      const t = dies[3] + 2000; // the death freeze ends; GAME OVER fades in (10 ms polls)
      const ev = pre;
      ev.tap(t + 800, 'z').tap(t + 1000, 'return'); // GAME OVER: z does nothing, Return fades out
      ev.tap(t + 2500, 'space'); // stats screen
      if (answer === 'yes') {
        ev.tap(t + 3600, 'return'); // CONTINUE?: yes -> a nested Game (save 15), then the cutscene returns
        ev.tap(t + 3600 + 2100, 'escape'); // nested game, iteration ~5: Esc
        ev.tap(t + 3600 + 3000, 'escape'); // title: quit
      } else {
        ev.tap(t + 3600, 'down').tap(t + 3800, 'up').tap(t + 4000, 'down').tap(t + 4200, 'return'); // "no"
        ev.tap(t + 4800, 'escape'); // title: quit
      }
      return sc(
        `level 15 via continue, no input: 4 falls (lives 3..0); GAME OVER (z ignored, Return), stats (Space), CONTINUE? ${
          answer === 'yes' ? '"yes": a nested Game continues at level 15, Esc ends it and the same Return ends CONTINUE?; title' : 'Down/Up/Down, "no"; title'
        }; Esc`,
        ev, { seed: 70, save: savText(15) },
      );
    });
  }

  // --- Level 15: boss fight (searched), DEFEAT HIM, brother descends, CONGRATULATIONS, ending, stats, title
  const p15 = planFile('lvl15-boss');
  if (p15) {
    def('lvl15-boss', 'level 15: to the boss, DEFEAT HIM (queued Return: pause), the fight, brother, CONGRATULATIONS (queued Return), ending, stats, title', () =>
      rec({
        description: 'level 15 via continue: a searched route and boss fight; Return queued in the DEFEAT HIM freeze pauses after it; the brother descends; CONGRATULATIONS + SAVED with a queued Return (skips the first ending cutscene); ending cutscenes; stats; title; Esc',
        seed: 115, save: savText(15), pre: continuePre(15),
        control: bossControl(p15),
        tail: titleEsc,
      }),
    );
  }

  // --- Full run: title, start, intro, levels 1..15, ending, stats, title, Esc
  const plans = new Map<number, Uint8Array>();
  for (let l = 1; l <= 14; l++) {
    const p = planFile(`full-${lvlName(l)}`) ?? planFile(lvlName(l));
    if (p) plans.set(l, p);
  }
  const p15full = planFile('full-lvl15') ?? p15;
  if (plans.size === 14 && p15full) {
    plans.set(15, p15full);
    def('full-run', 'title, start, 7 intro skips, levels 1-15, boss, ending, stats, title, Esc', () => {
      const pre = menuStart(new Events());
      skipIntro(pre, 6000);
      return rec({
        description: 'title, start, intro skipped, levels 1-15 in one game (searched plans), boss fight, ending, stats, title, Esc',
        seed: 7, save: null, pre,
        control: levelController(plans, bossAfter()),
        tail: titleEsc,
      });
    });
  }
  void menuContinue;
}

/** DEFEAT HIM comes in this iteration's camera.update (game.py:38-54). */
function defeatHimNow(g: Game, rt: Runtime): boolean {
  const c = g.camera;
  if (g.lvl !== 15 || c.defeathim || !c.alive || !c.reachedAutoScrollThreshold) return false;
  return rt.globals.camerax === c.rect.centerx + (g.player.rect.centerx >= 2900 ? 4 : 1);
}

/**
 * After the boss plan: idle; in the iteration where brother.timer reaches 200
 * (CONGRATULATIONS), queue Return inside the freeze (the first ending cutscene
 * sees it and returns at once), then skip the other ending cutscenes and the
 * stats screen; DONE (the tail quits on the title).
 */
function bossAfter(): Controller {
  return (g, _it, api) => {
    if (g.lvl === 15 && g.brother && g.brother.descend && g.brother.timer === 199) {
      const t = api.now;
      api.at(t + 1000, 'down', 'return');
      api.at(t + 1050, 'up', 'return'); // queued in CONGRATULATIONS
      api.at(t + 6500, 'down', 'space'); // ending 2
      api.at(t + 6550, 'up', 'space');
      api.at(t + 8500, 'down', 'return'); // ending 3 (FIN)
      api.at(t + 8550, 'up', 'return');
      api.at(t + 10500, 'down', 'return'); // stats
      api.at(t + 10550, 'up', 'return');
      return DONE;
    }
    return 0;
  };
}

/** Level 15 alone: the searched plan, a Return queued in DEFEAT HIM (pause, then Return), then bossAfter. */
function bossControl(plan: Uint8Array): Controller {
  const after = bossAfter();
  let k = 0;
  let paused = false;
  return (g, it, api, rt) => {
    if (!paused && defeatHimNow(g, rt)) {
      paused = true;
      api.at(api.now + 700, 'down', 'return'); // queued: the get after the freeze pauses
      api.at(api.now + 750, 'up', 'return');
      api.at(api.now + 2500, 'down', 'return'); // unpause
      api.at(api.now + 2550, 'up', 'return');
    }
    const kk = k++;
    if (kk < plan.length) return plan[kk];
    return after(g, it, api, rt);
  };
}
