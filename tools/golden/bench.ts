// Sim speed: iterations per second on a level (idle-safe plan: hold right + periodic jumps).
import { simulate } from './sim.ts';
import { Events, menuContinue, savText, RIGHT, JUMP } from './lib.ts';
import { keyFromName } from '../../src/engine/events.ts';
const lvl = Number(process.argv[2] ?? 8);
const n = Number(process.argv[3] ?? 1000);
for (let rep = 0; rep < 3; rep++) {
  const t0 = performance.now();
  let tFirst = 0;
  let held = 0;
  const r = simulate({
    events: menuContinue(new Events()).sorted(), seed: 1, save: savText(lvl),
    onTick: (_g, it, rt) => {
      if (it === 0) tFirst = performance.now();
      const want = it % 60 < 20 ? RIGHT | JUMP : RIGHT;
      if ((want ^ held) & JUMP) rt.pg.ev.postRaw({ t: rt.pg.vc.now + 1, type: want & JUMP ? 'down' : 'up', key: keyFromName('z') });
      if (!(held & RIGHT)) rt.pg.ev.postRaw({ t: rt.pg.vc.now + 1, type: 'down', key: keyFromName('right') });
      held = want;
      if (it >= n) throw new (class extends Error {})();
    },
  });
  const t1 = performance.now();
  console.log(`lvl ${lvl}: startup ${(tFirst - t0).toFixed(0)} ms, ${n} iterations ${(t1 - tFirst).toFixed(0)} ms (${((t1 - tFirst) / n).toFixed(3)} ms/it) end ${r.end}`);
}
