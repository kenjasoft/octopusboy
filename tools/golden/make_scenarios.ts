// Writes the Phase 4 scenarios to tests/fixtures/replays/ (PLAN.md Phase 4 step 2).
// Usage: tools/golden/run.sh tools/golden/make_scenarios.ts [--list] [name-or-prefix ...]
// Recorded scenarios (record()) are verified with a normal replay before they are written.
// Level-clear plans come from tools/golden/plans/*.txt (tools/golden/search.ts).
import type { Scenario } from '../../tests/golden/runner.ts';
import {
  DONE, Events, INK, JUMP, LEFT, menuContinue, menuStart, record, RIGHT, rng, savText, skipIntro, TITLE_READY,
  verifyRecorded, writeScenario, type Controller, type Key, type Recorded, type RecordSpec,
} from './lib.ts';
import { featureScenarios } from './features.ts';

type Maker = () => Scenario | Recorded;
export const makers = new Map<string, { desc: string; make: Maker }>();
export function def(name: string, desc: string, make: Maker): void {
  if (makers.has(name)) throw new Error(`duplicate scenario ${name}`);
  makers.set(name, { desc, make });
}
export function sc(description: string, ev: Events, o: { seed?: number; save?: string | null; frames?: number | null } = {}): Scenario {
  return { description, seed: o.seed ?? 0, save: o.save === undefined ? null : o.save, frames: o.frames ?? null, events: ev.sorted() };
}
export function rec(spec: RecordSpec): Recorded {
  return record(spec);
}
/** Esc (to the title) at t+100, Esc on the title at t+600 (pygame.quit, main returns). */
export const escEsc = (t: number, ev: Events): void => {
  ev.tap(t + 100, 'escape').tap(t + 600, 'escape');
};
/**
 * Wrap a controller: when it returns DONE, wait until the player is alive (a
 * dying player and the boss cutscene block events), then tap Esc in that iteration (the game loop
 * returns) and return DONE. The tail then only needs the title Esc.
 */
export function endWithEsc(c: Controller): Controller {
  let stopping = false;
  return (g, it, api, rt) => {
    if (!stopping) {
      const v = c(g, it, api, rt);
      if (v !== DONE) return v;
      stopping = true;
    }
    // A dying player and the boss cutscene both run with events off (set_allowed(None)).
    if (!g.player.alive() || g.bossflag) return 0;
    api.tap('escape');
    return DONE;
  };
}
export const lvlName = (l: number): string => `lvl${String(l).padStart(2, '0')}`;

// --- Title -----------------------------------------------------------------
// Seeds for every skyline (randint(0,6)) and title track (randint(1,4)).
for (const [seed, sky, music] of [[4, 0, 1], [7, 1, 2], [9, 2, 2], [10, 3, 3], [20, 4, 4], [5, 5, 3], [2, 6, 4]] as const) {
  def(`title-sky${sky}`, `title, seed ${seed}: skyline ${sky}, city${music}.ogg; 280 flips (the menu appears at flip 259)`, () =>
    sc(`title, seed ${seed}: skyline ${sky}, title music city${music}.ogg as a Sound; 280 flips`, new Events(), { seed, frames: 280 }),
  );
}

def('title-intro-keys', 'keys and QUIT before the menu appears are discarded; a key held across it; menu moves after', () => {
  // set_allowed(None) at start; flip 260 (vtime 4698) enables keys after its event.get.
  const ev = new Events()
    .tap(500, 'return').tap(1000, 'escape').quit(1500).tap(2000, 'down').tap(2500, 'up')
    .down(4600, 'down').up(4900, 'down') // held across 4698: the state only; its KEYUP is delivered
    .tap(4698, 'return', 2) // same vtime as the set_allowed drain: discarded
    .tap(5000, 'up') // start -> option -1 -> wraps to quit (4)
    .tap(5200, 'down') // 5 -> wraps to start
    .tap(5400, 'down').tap(5600, 'down').tap(5800, 'up');
  return sc('title reveal; keys and QUIT before flip 260 are discarded; key held across the enable; menu moves', ev, { seed: 3, frames: 340 });
});

def('menu-wrap-escape', 'menu wrap-around up and down, three moves in one pump, Esc quits from the title', () => {
  const ev = new Events();
  let t = TITLE_READY;
  for (const k of ['up', 'up', 'up', 'up', 'up', 'down', 'down', 'down', 'down', 'down', 'down'] as const) {
    ev.tap(t, k, 30);
    t += 100;
  }
  ev.tap(t, 'down', 5).tap(t + 1, 'down', 6).tap(t + 2, 'up', 6); // same pump
  ev.tap(t + 300, 'escape');
  return sc('menu wrap-around up and down, three moves in one pump, Esc quits from the title', ev, { seed: 11 });
});

def('menu-help-credits-quit', 'help and credits, non-skip keys, Space/Return/Esc skips, menu quit (sys.exit)', () => {
  const ev = new Events()
    .tap(TITLE_READY, 'down').tap(4900, 'down').tap(5000, 'return') // help
    .tap(5300, 'z').tap(5400, 'p').tap(5500, 'up').tap(5600, 'kp_enter').tap(5700, 'x').tap(5800, 'left')
    .tap(5900, 'space'); // skip help
  ev.tap(6800, 'down').tap(6900, 'return') // credits
    .tap(7400, 'escape') // skip credits (Esc: mixer.stop, music.stop)
    .tap(8000, 'up').tap(8100, 'return') // help again
    .tap(8600, 'return') // skip with Return
    .tap(9400, 'down').tap(9500, 'down') // credits, quit
    .tap(9700, 'return'); // sys.exit
  return sc('help and credits screens, non-skip keys, Space/Esc/Return skips, menu quit (sys.exit)', ev, { seed: 12 });
});

def('menu-up-return-one-pump', 'UP and RETURN in one pump on "start": options[-1] = quit (sys.exit)', () => {
  const ev = new Events().tap(TITLE_READY, 'up', 10).tap(TITLE_READY, 'return', 10);
  return sc('UP and RETURN in one pump on "start": options[-1] runs quit (sys.exit)', ev, { seed: 13 });
});

def('menu-indexerror', 'DOWN and RETURN in one pump on "quit": options[5] raises IndexError', () => {
  const ev = new Events().tap(TITLE_READY, 'down').tap(4900, 'down').tap(5000, 'down').tap(5100, 'down');
  ev.tap(5300, 'down', 10).tap(5300, 'return', 10);
  return sc('DOWN and RETURN in one pump on "quit": options[5] raises IndexError', ev, { seed: 14 });
});

def('quit-title', 'window close (QUIT) on the title: pygame.quit, main returns', () =>
  sc('window close (QUIT) on the title after the menu appears: pygame.quit, main returns', new Events().quit(5000), { seed: 15 }),
);

def('quit-cutscene', 'QUIT during the third intro cutscene: sys.exit', () => {
  const ev = menuStart(new Events()).tap(6000, 'return').tap(7000, 'space').quit(8000);
  return sc('QUIT during the third intro cutscene: sys.exit', ev, { seed: 16 });
});

// --- Start: intro cutscenes ------------------------------------------------
def('intro-skips', 'start; the 7 intro cutscenes skipped with Space/Return/Esc plus non-skip keys; walk and jump; Esc to the title; Esc', () => {
  const pre = new Events();
  // Return + Down in one title pump: the game runs inside Menu.update; Down is handled after it returns.
  pre.tap(TITLE_READY, 'return', 20).tap(TITLE_READY, 'down', 20);
  const skips: Key[] = ['space', 'return', 'escape', 'space', 'escape', 'return', 'space'];
  let t = 6000;
  for (let i = 0; i < 7; i++) {
    if (i === 1) pre.tap(t - 400, 'z').tap(t - 300, 'kp_enter').tap(t - 200, 'up').tap(t - 100, 'x');
    pre.down(t, skips[i]).up(t + 120, skips[i]);
    t += 1000;
  }
  const control: Controller = (_g, it, api) => {
    if (it < 100) return RIGHT | (it >= 40 && it < 60 ? JUMP : 0);
    if (it === 100) {
      api.tap('escape');
      return DONE;
    }
    return DONE;
  };
  return rec({
    description: 'start (Return+Down in one pump); 7 intro cutscenes skipped with Space/Return/Esc and non-skip keys; walk/jump; Esc to the title (option "continue" after the deferred Down); Esc',
    seed: 21, save: null, pre, control,
    tail: (t2, ev) => ev.tap(t2 + 500, 'escape'),
  });
});

def('intro-wait-out', 'start; the intro cutscenes are not skipped until they fade in fully, then Return', () => {
  const ev = menuStart(new Events(), TITLE_READY);
  // Each cutscene fades in 5 per poll (51 polls); keys late in the fade, and one at full fade.
  let t = 7000;
  for (let i = 0; i < 7; i++) {
    ev.tap(t, i % 2 ? 'space' : 'return');
    t += 2500;
  }
  ev.tap(t + 3000, 'escape').tap(t + 3600, 'escape');
  return sc('start; each intro cutscene fully faded in before Return/Space; level 1 intro; idle; Esc, Esc', ev, { seed: 22 });
});

// --- Continue ----------------------------------------------------------------
for (const [tag, save, desc] of [
  ['lvl1', savText(1), 'save "1": level 1 with the intro cutscenes'],
  ['lvl2', savText(2), 'save "2": level 2, no cutscenes'],
  ['lvl5', savText(5), 'save "5": level 5'],
  ['lvl6', savText(6), 'save "6": level 6 (forced scroll, no boss cutscene)'],
  ['lvl12', savText(12), 'save "12": level 12'],
  ['lvl15', savText(15), 'save "15": level 15 (boss and brother)'],
  ['lvl16', savText(16), 'save "16": Level(16) fails, level 1 with cutscenes'],
  ['empty', '', 'empty sav.sav: decode gives "", int("") fails, rewritten as "1"'],
  ['corrupt', 'not base64!', 'corrupt sav.sav: rewritten as "1"'],
  ['lvl0', savText(0), 'save "0": Level(0) fails (no lvl0.png), level 1'],
] as const) {
  def(`continue-${tag}`, desc, () => {
    const pre = menuContinue(new Events());
    if (['lvl1', 'lvl16', 'empty', 'corrupt', 'lvl0'].includes(tag)) skipIntro(pre, 6000);
    // Level intro (2 s), 250 idle iterations (an idle player may die), Esc, Esc.
    return rec({
      description: `continue: ${desc}; 250 idle iterations; Esc, Esc`,
      seed: 30 + Number(tag.replace(/\D/g, '') || 0), save, pre,
      control: endWithEsc((_g, it) => (it < 250 ? 0 : DONE)),
      tail: (t, ev) => ev.tap(t + 500, 'escape'),
    });
  });
}

// --- Pause -----------------------------------------------------------------
def('pause', 'pause guard (frame < -10), keys and QUIT inside pause, held key through pause, Return+Z in one pump, pause in the air', () => {
  const control: Controller = (g, it, api) => {
    const at = (dt: number, type: 'down' | 'up', key: Key): void => api.at(api.now + dt, type, key);
    void g;
    switch (it) {
      case 2: api.tap('return', 0); return 0; // frame -6: no pause
      case 4: api.tap('return', 0); return 0; // frame -10: no pause
      case 5: // frame -12: pause; right goes down in the same pump (held through the pause)
        api.tap('return', 0);
        at(40, 'down', 'z'); at(48, 'up', 'z');
        api.at(api.now + 80, 'quit');
        at(120, 'down', 'escape'); at(130, 'up', 'escape');
        at(200, 'down', 'p'); at(210, 'up', 'p');
        at(400, 'down', 'return'); at(410, 'up', 'return');
        return RIGHT;
    }
    if (it < 40) return RIGHT;
    if (it === 40) { api.tap('return', 0); api.tap('z', 0); at(300, 'down', 'return'); at(305, 'up', 'return'); return 0; }
    if (it === 80) return JUMP;
    if (it === 84) { api.tap('return', 0); at(250, 'down', 'return'); at(260, 'up', 'return'); return JUMP; }
    if (it < 95) return it > 80 ? JUMP : 0;
    if (it === 120) { api.tap('x', 0); api.tap('return', 0); at(500, 'down', 'return'); at(505, 'up', 'return'); return 0; }
    if (it < 160) return 0;
    if (it === 160) { api.tap('escape', 0); return DONE; }
    return DONE;
  };
  return rec({
    description: 'level 2: pause guard (frame < -10 only), keys/QUIT/Esc/P inside pause, a held key through the pause, Z+Return in one pump, pause in the air, pause with a sound playing, Esc, Esc',
    seed: 40, save: savText(2), pre: menuContinue(new Events()), control,
    tail: (t, ev) => ev.tap(t + 500, 'escape'),
  });
});

def('pause-other-keys', 'keys the game never names: SDLK_UNKNOWN (stateless), a, LSUPER; each wakes the pause', () => {
  const control: Controller = (_g, it, api) => {
    const at = (dt: number, type: 'down' | 'up', key: Key): void => api.at(api.now + dt, type, key);
    if (it === 20) {
      api.tap('return', 0);
      at(100, 'down', 0); at(140, 'down', 0); at(180, 'up', 0); at(220, 'up', 0);
      at(300, 'down', 97); at(310, 'up', 97); at(400, 'down', 311); at(410, 'up', 311);
      at(600, 'down', 'return'); at(610, 'up', 'return');
      return 0;
    }
    if (it === 60) { api.tap(0, 0); return 0; }
    if (it === 62) { api.tap(97, 0); return 0; }
    if (it === 80) { api.tap('escape', 0); return DONE; }
    return 0;
  };
  return rec({
    description: 'level 3: keys the game never names (SDLK_UNKNOWN 0 stateless and never dropped, a, LSUPER) inside pause and in play; Esc, Esc',
    seed: 41, save: savText(3), pre: menuContinue(new Events()), control,
    tail: (t, ev) => ev.tap(t + 500, 'escape'),
  });
});

// --- Levels: basic moves on every level via continue ------------------------
for (let lvl = 1; lvl <= 15; lvl++) {
  def(`${lvlName(lvl)}-moves`, `level ${lvl}: idle, walk, hop, held jump, float, ink, seeded random moves, Esc, Esc`, () => {
    const R = rng(1000 + lvl);
    const plan: number[] = [];
    const put = (n: number, v: number): void => {
      for (let i = 0; i < n; i++) plan.push(v);
    };
    put(40, 0); // idle
    put(30, RIGHT);
    put(1, RIGHT | JUMP); // short hop: tap
    put(30, RIGHT);
    put(30, RIGHT | JUMP); // held jump (z held: slow fall)
    put(5, RIGHT);
    put(10, RIGHT | JUMP); // jump, then float (second press)
    put(3, RIGHT);
    put(30, RIGHT | JUMP);
    put(10, 0);
    put(2, INK);
    put(20, 0);
    put(30, LEFT);
    put(1, LEFT | JUMP);
    put(25, LEFT);
    while (plan.length < 900) {
      const d = R();
      const v = (d < 0.55 ? RIGHT : d < 0.8 ? LEFT : 0) | (R() < 0.35 ? JUMP : 0) | (R() < 0.15 ? INK : 0);
      put(1 + Math.floor(R() * 25), v);
    }
    const pre = menuContinue(new Events());
    if (lvl === 1) skipIntro(pre, 6000);
    return rec({
      description: `level ${lvl} via continue: idle, walk, short hop, held jump, float, ink, seeded random moves (deaths allowed), Esc, Esc`,
      seed: lvl, save: savText(lvl), pre,
      control: endWithEsc((g, it) => (it < plan.length && g.lives > 0 ? plan[it] : DONE)),
      tail: (t, ev) => ev.tap(t + 500, 'escape'),
    });
  });
}

featureScenarios();

// --- CLI ---------------------------------------------------------------------
if (process.argv[1]?.endsWith('make_scenarios.mjs')) {
  const args = process.argv.slice(2);
  if (args[0] === '--list') {
    for (const [n, m] of makers) console.log(`${n.padEnd(28)} ${m.desc}`);
  } else {
    const glob = (a: string): RegExp => new RegExp(`^${a.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    const pick = [...makers.keys()].filter((n) => !args.length || args.some((a) => glob(a).test(n)));
    for (const name of pick) {
      const t0 = performance.now();
      const r = makers.get(name)!.make();
      let s: Scenario;
      if ('scenario' in r) {
        verifyRecorded(r);
        s = r.scenario;
      } else s = r;
      writeScenario(name, s);
      const extra = 'scenario' in r ? ` end=${r.sim.end} flips=${r.sim.frames.length} vtime=${r.sim.vtime}` : '';
      console.log(`wrote ${name} (${s.events.length} events)${extra} ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    }
  }
}
