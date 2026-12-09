// Full-run check: title, start, intro skipped, then fullPlans() level by level
// (search.ts). Reports per level: start vtime, deaths, hp, clear, and where the
// run stops (first death or a plan that runs out).
// Usage: tools/golden/run.sh tools/golden/fullcheck.ts
import { StopRun } from './lib.ts';
import { record } from './lib.ts';
import { FULL_SEED, fullPlans, fullPre, levelController } from './search.ts';
const plans = fullPlans();
console.log(`plans for levels ${[...plans.keys()].join(',')}`);
const ctl = levelController(plans);
let lvl = 0;
let player: unknown = null;
let k = 0;
let lastHp = 0;
let firstHit = -1; // first plan iteration of this level with an hp loss (the repair starts before it)
const r = record({
  description: 'fullcheck', seed: FULL_SEED, save: null, pre: fullPre(), allowNoDone: true, maxVtime: 3 * 3600 * 1000,
  control: (g, it, api, rt) => {
    if (g.bossflag) return 0;
    if (g.lvl !== lvl) {
      console.log(`level ${g.lvl}: start at vtime ${api.now} (iteration ${it}), lives ${g.lives}, exp ${rt.globals.exp}`);
      lvl = g.lvl;
      player = g.player;
      k = 0;
      lastHp = g.player.hp;
      firstHit = -1;
    } else if (g.player !== player) {
      console.log(`level ${g.lvl}: DEATH at plan iteration ${k} (x ${(player as typeof g.player).rect.x}), first hp loss at ${firstHit}`);
      console.log(`FAIL ${g.lvl} ${k} ${firstHit}`);
      throw new StopRun('death');
    }
    if (g.player.hp < lastHp && firstHit < 0) firstHit = k;
    lastHp = g.player.hp;
    const p = plans.get(g.lvl);
    if (!p || k > p.length + 300) {
      console.log(`level ${g.lvl}: no plan or the plan ended without a clear (k ${k}, x ${g.player.rect.x}, y ${g.player.rect.y})`);
      console.log(p ? `FAIL ${g.lvl} ${p.length}` : `MISSING ${g.lvl}`);
      throw new StopRun('stuck');
    }
    k++;
    return ctl(g, it, api, rt);
  },
});
console.log(`end ${r.sim.end} vtime ${r.sim.vtime}`);
if (r.sim.end === 'returned' || r.sim.end === 'timeout') console.log('PASSED');
