// Input search for level clears (PLAN.md Phase 4 step 3), Go-Explore style.
// Usage: tools/golden/run.sh tools/golden/search.ts <lvl> [budget_runs] [rng_seed] [workers]
//          [--goal x0,y0,x1,y1,tx,ty] [--prefix NAME] [--out NAME] [--seed N]
//   --goal   stage goal instead of a clear: the player's rect.topleft enters the
//            box (x0..x1, y0..y1). Cells nearer the point (tx, ty) are explored more.
//   --prefix start from the end of tools/golden/plans/NAME.txt (an earlier stage).
//   --prefixlen N  use only the first N iterations of the prefix plan.
//   --out    plan name (default lvlNN).
//   --seed   game seed (random.seed) of the continue run (default 100 + lvl).
//   --rbias P  probability of a right segment in random continuations (default 0.55).
//   --toward tx,ty  explore cells near this point more (instead of large x).
//   --full 1  base: the full run (title, start, levels < lvl with fullPlans) instead of continue.
//   --obj    objective (tools/golden/objectives.ts; default clear).
//   --seedplans A,B  plans whose trajectories seed the archive (e.g. lvl08).
//   --tbucket N  add floor(iteration / N) to the cell key, so the archive keeps later
//            arrivals too (waiting: e.g. level 6, where the movers stand still until
//            the camera comes within 632 px).
//   --minhp N  the goal box counts only with player.hp >= N.
//   --minexp N  the goal box counts only with globals.exp >= N.
// The run: title, "continue" with the save text for <lvl> (level 1: intro
// skipped), then the plan from main_loop iteration 0 (levelController).
// Writes tools/golden/plans/<out>.txt (planRLE) when it finds a clear:
//   levels 1-14: Game.lvl changes (the player touched the Finish);
//   level 15:    see boss.ts.
// Plans never include a death. plan[0] is always 0 (see levelController).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import type { Game } from '../../src/game/game.ts';
import { ROOT } from '../../tests/helpers/fixtures.ts';
import { objective } from './objectives.ts';
import { DONE, Events, INK, JUMP, LEFT, menuContinue, menuStart, parseRLE, planRLE, record, RIGHT, rng, savText, skipIntro, StopRun, type Controller } from './lib.ts';

export const PLANS_DIR = join(ROOT, 'tools', 'golden', 'plans');
export const SCROLL = new Set([6, 12, 15]);

export function planFile(name: string): Uint8Array | null {
  const p = join(PLANS_DIR, `${name}.txt`);
  return existsSync(p) ? parseRLE(readFileSync(p, 'utf8')) : null;
}

/**
 * Plays plans[L] on level L. Iteration k of a level counts the main_loop ticks
 * since the first tick with g.lvl === L, no boss cutscene, and the current
 * Player object (a death restarts the count). Outside a plan: no keys.
 * plan[0] must be 0: in a continue run, iteration 0 comes at the vtime of the
 * intro set_allowed drain, so its events would be stamped +1 ms and seen one
 * iteration later than in a full run (lib.ts record()).
 */
export function levelController(plans: ReadonlyMap<number, ArrayLike<number>>, after?: Controller): Controller {
  let curLvl = -1;
  let curPlayer: unknown = null;
  let k = 0;
  return (g, it, api, rt) => {
    if (g.lvl !== curLvl || g.player !== curPlayer) {
      curLvl = g.lvl;
      curPlayer = g.player;
      k = 0;
    }
    if (g.bossflag) return 0;
    const p = plans.get(g.lvl);
    const kk = k++;
    if (p && kk < p.length) return p[kk];
    return after ? after(g, it, api, rt) : 0;
  };
}

export interface Outcome {
  cleared: boolean;
  /** Plan index of the clearing iteration (-1: none). */
  clearIter: number;
  died: boolean;
  /** Plan index at whose start the player was first inside the goal box (-1: never). */
  goalIter: number;
  cells: string[];
  ys: number[];
  xs: number[];
  hps: number[];
  scores: number[];
}

/** x0, y0, x1, y1, tx, ty. */
export type Goal = [number, number, number, number, number, number];

export function continuePre(lvl: number): Events {
  const pre = menuContinue(new Events());
  if (lvl === 1) skipIntro(pre, 6000);
  return pre;
}

/** Time bucket size for the cell key (0: none). Set by --tbucket (also in the workers). */
let tbucket = 0;
/** Minimum hp for the goal box (--minhp; also in the workers). */
let minhp = 0;
/** Minimum globals.exp for the goal box (--minexp; also in the workers). */
let minexp = 0;
export function cellKey(g: Game, lvl: number, score: number, k = 0): string {
  const r = g.player.rect;
  const air = g.player.jumping ? 1 : g.player.floating ? 2 : 0;
  // Forced-scroll levels: no camera term. The archive keeps the earliest arrival
  // per cell, and an earlier arrival always has more slack to the camera.
  void lvl;
  const key = `${Math.floor(r.x / 16)},${Math.floor(r.y / 16)},${air},${g.player.hp},${score}`;
  return tbucket ? `${key},t${Math.floor(k / tbucket)}` : key;
}

/** Plans for the full run: full-lvlNN if present, else lvlNN (level 15: full-lvl15, else lvl15-boss). */
export function fullPlans(below = 16): Map<number, Uint8Array> {
  const m = new Map<number, Uint8Array>();
  for (let l = 1; l < below; l++) {
    const p = planFile(`full-lvl${String(l).padStart(2, '0')}`) ?? planFile(l === 15 ? 'lvl15-boss' : `lvl${String(l).padStart(2, '0')}`);
    if (p) m.set(l, p);
  }
  return m;
}
/** The full-run base: title, start, intro skipped, seed 7, no save (features.ts full-run). */
export const FULL_SEED = 7;
export function fullPre(): Events {
  const pre = menuStart(new Events());
  skipIntro(pre, 6000);
  return pre;
}
const fullCache = new Map<number, Map<number, Uint8Array>>();

/**
 * One search run. Base "continue": continue at `lvl` (game seed `seed`).
 * Base "full" (full = true): the full run from the title with the plans of
 * levels < lvl (fullPlans), then `plan` on level `lvl`.
 */
export function runPlan(lvl: number, plan: Uint8Array, seed: number, goal: Goal | null = null, objName = 'clear', full = false): Outcome {
  const obj = objective(objName);
  let prior: Controller | null = null;
  if (full) {
    let fp = fullCache.get(lvl);
    if (!fp) fullCache.set(lvl, (fp = fullPlans(lvl)));
    if (fp.size !== lvl - 1) throw new Error(`full base: plans for levels < ${lvl} missing`);
    prior = levelController(fp);
  }
  let started = !full;
  let lastScore = 0;
  let rtRef: import('../../src/game/runtime.ts').Runtime | null = null;
  const scores: number[] = [];
  const cells: string[] = [];
  const ys: number[] = [];
  const xs: number[] = [];
  const hps: number[] = [];
  let firstPlayer: unknown = null;
  let died = false;
  let cleared = false;
  let clearIter = -1;
  let goalIter = -1;
  let k = 0;
  const control: Controller = (g, it, api, rt) => {
    if (!started) {
      if (g.lvl !== lvl || g.bossflag) {
        if (g.lvl > lvl) throw new Error('full base: passed the level');
        return prior!(g, it, api, rt);
      }
      started = true;
      firstPlayer = g.player;
    }
    if (it === 0) firstPlayer = g.player;
    if (g.lvl !== lvl) {
      cleared = obj.clearOk(lastScore, g);
      clearIter = k - 1; // next_level ran in the previous iteration
      throw new StopRun('clear');
    }
    if (g.player !== firstPlayer || !g.player.alive()) {
      const fp = firstPlayer as Game['player'];
      if (obj.deathOk(rt) && (obj.name !== 'fall' || fp.rect.top >= 475)) {
        goalIter = k;
        throw new StopRun('goal');
      }
      died = true;
      throw new StopRun('death');
    }
    const r = g.player.rect;
    const sc = obj.score(g, rt);
    lastScore = sc;
    cells.push(cellKey(g, lvl, sc, k));
    ys.push(r.y);
    xs.push(r.x);
    hps.push(g.player.hp);
    scores.push(sc);
    if ((goal && r.x >= goal[0] && r.x <= goal[2] && r.y >= goal[1] && r.y <= goal[3] && g.player.hp >= minhp && rt.globals.exp >= minexp) || obj.goal(g, rt)) {
      goalIter = k;
      throw new StopRun('goal');
    }
    if (k >= plan.length + 1) throw new StopRun('end');
    return k < plan.length ? plan[k++] : (k++, 0);
  };
  record({
    description: 'search', seed: full ? FULL_SEED : seed, save: full ? null : savText(lvl), pre: full ? fullPre() : continuePre(lvl), control, allowNoDone: true, maxVtime: 90 * 60 * 1000,
    hook: (rt) => {
      rtRef = rt;
      obj.hook?.(rt);
    },
  });
  void DONE;
  void rtRef;
  return { cleared, clearIter, goalIter, died, cells, ys, xs, hps, scores };
}

interface Cell {
  plan: Uint8Array; // prefix that reaches the cell (length = iteration index)
  chosen: number;
  y: number;
  x: number;
  hp: number;
  score: number;
}

function continuation(R: () => number, prefix: Uint8Array, rbias = 0.55): Uint8Array {
  const extra = 30 + Math.floor(R() * 90);
  const plan = new Uint8Array(prefix.length + extra);
  plan.set(prefix);
  let k = prefix.length;
  if (k === 0) plan[k++] = 0; // plan[0] = 0
  let prevJump = k ? plan[k - 1] & JUMP : 0;
  while (k < plan.length) {
    const d = R();
    const dir = d < rbias ? RIGHT : d < rbias + (1 - rbias) * 0.55 ? LEFT : 0;
    const len = 1 + Math.floor(R() * 20);
    let j = 0;
    const jr = R();
    if (jr < 0.45) j = prevJump ? 0 : JUMP; // toggle: a press or a release
    else if (jr < 0.75) j = prevJump;
    const ink = R() < 0.08 ? INK : 0;
    for (let i = 0; i < len && k < plan.length; i++, k++) plan[k] = dir | j | (i === 0 ? ink : 0);
    prevJump = j;
  }
  return plan;
}

interface StageOpts {
  obj: string;
  full: boolean;
  rbias: number;
  /** Weight cells by the distance to this point instead of by x. */
  toward: [number, number] | null;
  /** Plans whose whole trajectories seed the archive. */
  seedPlans: Uint8Array[];
  goal: Goal | null;
  prefix: Uint8Array | null;
  tag: string;
  seed: number;
}

async function explore(lvl: number, budget: number, rseed: number, nworkers: number, st: StageOpts): Promise<Uint8Array | null> {
  const R = rng(rseed);
  const archive = new Map<string, Cell>();
  const archPath = join(process.env.TMPDIR ?? '/tmp', 'ob-golden-tools', `archive-${st.tag}-s${st.seed}.json`);
  if (existsSync(archPath)) {
    const saved = JSON.parse(readFileSync(archPath, 'utf8')) as [string, string, number, number, number, number, number][];
    for (const [key, rle, chosen, y, x, hp, score] of saved) archive.set(key, { plan: rle ? parseRLE(rle) : new Uint8Array(0), chosen, y, x, hp, score });
    console.log(`  resumed ${archive.size} cells from ${archPath}`);
  } else {
    const start = st.prefix ?? new Uint8Array(1);
    const n = start.length;
    const o = runPlan(lvl, start, st.seed, null, st.obj, st.full);
    if (o.died || o.cells.length <= n) throw new Error('prefix plan dies or ends early');
    archive.set(o.cells[n], { plan: start.slice(), chosen: 0, y: o.ys[n], x: o.xs[n], hp: o.hps[n], score: o.scores[n] });
    for (const sp of st.seedPlans) absorb(sp, 1, runPlan(lvl, sp, st.seed, null, st.obj, st.full));
    console.log(`  archive seeded with ${archive.size} cells`);
  }
  const save = (): void => {
    writeFileSync(archPath, JSON.stringify([...archive].map(([key, c]) => [key, planRLE(c.plan), c.chosen, c.y, c.x, c.hp, c.score])));
  };
  const t0 = performance.now();
  const workers = Array.from({ length: nworkers }, () => new Worker(fileURLToPath(import.meta.url)));
  let runs = 0;
  let found: Uint8Array | null = null;

  const pickCell = (): Cell => {
    const cells = [...archive.values()];
    let minX = Infinity;
    let maxX = -Infinity;
    let minS = Infinity;
    let maxS = -Infinity;
    for (const c of cells) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minS = Math.min(minS, c.score);
      maxS = Math.max(maxS, c.score);
    }
    const span = Math.max(1, maxX - minX);
    const spanS = Math.max(1, maxS - minS);
    const xw = st.obj === 'clear' || st.obj === 'allcoins' ? 4 : 1.5;
    const ws = cells.map((c) => {
      const tgt = st.goal ? [st.goal[4], st.goal[5]] : st.toward;
      const prog = tgt ? Math.exp(-Math.hypot(c.x - tgt[0], c.y - tgt[1]) / 64) : Math.exp((xw * (c.x - minX)) / span);
      return (prog * Math.exp((4 * (c.score - minS)) / spanS) * (c.hp / 3) ** 2) / Math.sqrt(c.chosen + 1);
    });
    let pick = R() * ws.reduce((a, b) => a + b, 0);
    let ci = 0;
    while (pick > ws[ci] && ci < ws.length - 1) pick -= ws[ci++];
    cells[ci].chosen++;
    return cells[ci];
  };

  function absorb(plan: Uint8Array, from: number, o: Outcome): void {
    for (let it = from; it < o.cells.length; it++) {
      const key = o.cells[it];
      const ex = archive.get(key);
      if (!ex || ex.plan.length > it) {
        archive.set(key, { plan: plan.slice(0, it), chosen: ex ? ex.chosen : 0, y: o.ys[it], x: o.xs[it], hp: o.hps[it], score: o.scores[it] });
      }
    }
  }

  await new Promise<void>((resolve) => {
    let inFlight = 0;
    const dispatch = (w: Worker): void => {
      if (found || runs >= budget) {
        if (inFlight === 0) resolve();
        return;
      }
      const cell = pickCell();
      const plan = continuation(R, cell.plan, st.rbias);
      runs++;
      inFlight++;
      w.once('message', (o: Outcome) => {
        inFlight--;
        if (o.goalIter >= 0 && !found) {
          found = plan.slice(0, o.goalIter);
          console.log(`  run ${runs}: GOAL at iteration ${o.goalIter} (archive ${archive.size}, ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
        } else if (o.cleared && !found) {
          found = plan.slice(0, o.clearIter + 1);
          console.log(`  run ${runs}: CLEAR at iteration ${o.clearIter} (archive ${archive.size}, ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
        }
        absorb(plan, Math.max(1, cell.plan.length), o);
        if (runs % 500 === 0) {
          let maxX = -Infinity;
          for (const c of archive.values()) maxX = Math.max(maxX, c.x);
          console.log(`  run ${runs}: archive ${archive.size}, max x ${maxX}, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
          save();
        }
        dispatch(w);
      });
      w.postMessage({ lvl, plan, seed: st.seed, goal: st.goal, obj: st.obj, full: st.full, tbucket, minhp, minexp });
    };
    for (const w of workers) dispatch(w);
  });
  await Promise.all(workers.map((w) => w.terminate()));
  save();
  return found;
}

if (!isMainThread) {
  parentPort!.on('message', (m: { lvl: number; plan: Uint8Array; seed: number; goal: Goal | null; obj: string; full: boolean; tbucket: number; minhp: number; minexp: number }) => {
    tbucket = m.tbucket;
    minhp = m.minhp;
    minexp = m.minexp;
    parentPort!.postMessage(runPlan(m.lvl, m.plan, m.seed, m.goal, m.obj, m.full));
  });
} else if (process.argv[1]?.endsWith('search.mjs')) {
  const pos: string[] = [];
  const flags: Record<string, string> = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  const lvl = Number(pos[0]);
  const budget = Number(pos[1] ?? 3000);
  const rseed = Number(pos[2] ?? 1);
  const nworkers = Number(pos[3] ?? 7);
  const seed = Number(flags.seed ?? 100 + lvl);
  const goal = flags.goal ? (flags.goal.split(',').map(Number) as Goal) : null;
  if (goal && goal.length !== 6) throw new Error('--goal needs x0,y0,x1,y1,tx,ty');
  let prefix = flags.prefix ? planFile(flags.prefix) : null;
  if (prefix && flags.prefixlen) prefix = prefix.slice(0, Number(flags.prefixlen));
  if (flags.prefix && !prefix) throw new Error(`no plan ${flags.prefix}`);
  const obj = flags.obj ?? 'clear';
  const full = 'full' in flags;
  tbucket = Number(flags.tbucket ?? 0);
  minhp = Number(flags.minhp ?? 0);
  minexp = Number(flags.minexp ?? 0);
  const seedPlans = (flags.seedplans ?? '').split(',').filter(Boolean).map((n) => {
    const p = planFile(n);
    if (!p) throw new Error(`no plan ${n}`);
    return p;
  });
  const out = flags.out ?? `lvl${String(lvl).padStart(2, '0')}${obj === 'clear' ? '' : `-${obj.replace(':', '')}`}`;
  console.log(`search lvl ${lvl}, budget ${budget}, rng ${rseed}, workers ${nworkers}, game seed ${seed}, goal ${goal ?? 'clear'}, prefix ${flags.prefix ?? '-'}, out ${out}`);
  const toward = flags.toward ? (flags.toward.split(',').map(Number) as [number, number]) : null;
  const sol = await explore(lvl, budget, rseed, nworkers, { obj, full, toward, seedPlans, goal, prefix, tag: full ? `full-${out}` : out, seed, rbias: Number(flags.rbias ?? 0.55) });
  if (!sol) {
    console.log(goal ? 'goal not reached' : 'no clear found');
    process.exit(1);
  }
  if (!existsSync(PLANS_DIR)) mkdirSync(PLANS_DIR, { recursive: true });
  writeFileSync(join(PLANS_DIR, `${out}.cand`), `${planRLE(sol)}\n`); // kept if the verify fails
  const check = runPlan(lvl, sol, seed, goal, obj, full);
  if (check.cleared && !check.died && goal) {
    // A stage search can stumble on a clear: keep it as the level's clear plan.
    const name = `lvl${String(lvl).padStart(2, '0')}`;
    writeFileSync(join(PLANS_DIR, `${name}.txt`), `${planRLE(sol)}\n`);
    console.log(`verify: CLEAR during the stage search at ${check.clearIter}; wrote tools/golden/plans/${name}.txt`);
    process.exit(0);
  }
  if (goal || check.goalIter >= 0) {
    console.log(`verify: goal at ${check.goalIter} (plan ${sol.length}) died=${check.died}`);
    if (check.goalIter !== sol.length || check.died) process.exit(1);
  } else {
    console.log(`verify: cleared=${check.cleared} iter=${check.clearIter} died=${check.died}`);
    if (!check.cleared || check.died) process.exit(1);
  }
  if (!existsSync(PLANS_DIR)) mkdirSync(PLANS_DIR, { recursive: true });
  writeFileSync(join(PLANS_DIR, `${out}.txt`), `${planRLE(sol)}\n`);
  console.log(`wrote tools/golden/plans/${out}.txt (${sol.length} iterations)`);
}
