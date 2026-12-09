// Determinism check: the same random plans run twice in one process (after other
// runs) and must give the same trajectories. Usage: determ.ts <lvl> [n]
import { rng } from './lib.ts';
import { runPlan } from './search.ts';
const lvl = Number(process.argv[2]);
const n = Number(process.argv[3] ?? 6);
const R = rng(5);
const plans: Uint8Array[] = [];
for (let i = 0; i < n; i++) {
  const p = new Uint8Array(400);
  for (let k = 1; k < p.length; k++) p[k] = R() < 0.6 ? 2 : R() < 0.5 ? 6 : R() < 0.5 ? 1 : 8;
  plans.push(p);
}
const a = plans.map((p) => runPlan(lvl, p, 100 + lvl).cells.join('|'));
const b = plans.slice().reverse().map((p) => runPlan(lvl, p, 100 + lvl).cells.join('|')).reverse();
a.forEach((x, i) => {
  if (x !== b[i]) {
    const xa = x.split('|');
    const xb = b[i].split('|');
    let j = 0;
    while (xa[j] === xb[j]) j++;
    console.log(`plan ${i}: DIFFER at iteration ${j}: ${xa[j]} vs ${xb[j]}`);
  } else console.log(`plan ${i}: same (${x.split('|').length} cells)`);
});
