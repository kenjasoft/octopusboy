// Performance budget (PLAN.md Phase 5): game work per tick, in the built game in
// a real browser. Each scenario runs three times: the first run is cold (fresh
// JIT), the next two are warm. The game is deterministic, so every run does the
// same work in the same tick; the warm cost of a tick is its minimum over the two
// warm runs (an OS or GC pause in one run is not work of that tick).
//   - A normal tick must take under 2 ms (warm).
//   - A load tick (program start, game start, death, next level, continue) must
//     still fit in one frame (16 ms), so it never delays a flip.
//   - In the cold run, no tick may take 16 ms or more.
// Scenarios: the final boss (flashes, EnemyDie rotate/scale chains, brother,
// ending, stats), the level 12 forced scroll (many objects), game over →
// CONTINUE? yes (rebuilds).
import { expect, test } from '@playwright/test';
import { loadScenario, openIdle, runInPage } from './helpers.ts';

type Tick = [number, number, number];

function report(label: string, ticks: Tick[]): { normal: number; build: number } {
  const ms = ticks.map((t) => t[1]).sort((a, b) => a - b);
  const top = [...ticks].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([v, d, b]) => `${d.toFixed(1)}@${v}${b ? '(load)' : ''}`);
  const normal = Math.max(0, ...ticks.filter((t) => !t[2]).map((t) => t[1]));
  const build = Math.max(0, ...ticks.filter((t) => t[2]).map((t) => t[1]));
  console.log(`${label}: ticks ${ms.length} p50 ${ms[ms.length >> 1].toFixed(2)} p99 ${ms[Math.floor(ms.length * 0.99)].toFixed(2)} ` +
    `worst normal ${normal.toFixed(2)} worst load ${build.toFixed(2)} | top ${top.join(' ')}`);
  return { normal, build };
}

for (const name of ['lvl15-boss', 'lvl12-clear', 'gameover-yes']) {
  test(`tick time ${name}`, async ({ page }) => {
    await openIdle(page);
    const s = loadScenario(name);
    const cold = await runInPage(page, s, { capture: [], timing: true });
    const w1 = await runInPage(page, s, { capture: [], timing: true });
    const w2 = await runInPage(page, s, { capture: [], timing: true });
    expect(w2.ticks.map((t) => t[0])).toEqual(w1.ticks.map((t) => t[0])); // the same ticks
    const warm: Tick[] = w1.ticks.map((t, i) => [t[0], Math.min(t[1], w2.ticks[i][1]), t[2]]);
    const c = report(`${name} cold`, cold.ticks);
    report(`${name} warm 1`, w1.ticks);
    report(`${name} warm 2`, w2.ticks);
    const w = report(`${name} warm min`, warm);
    expect(w.normal).toBeLessThan(2);
    expect(w.build).toBeLessThan(16);
    expect(Math.max(c.normal, c.build)).toBeLessThan(16); // even the first run never misses a frame
  });
}
