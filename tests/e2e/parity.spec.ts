// Browser parity (PLAN.md Phase 5): every Phase 4 scenario runs in the built
// game in a real browser. Each captured flip goes through putImageData, is read
// back with getImageData, and must hash like the oracle golden. The audio log,
// flip count, end state, final virtual time and final sav.sav text must match too.
// E2E_STRIDE=N captures every Nth flip (default 1: every flip).
import { expect, test } from '@playwright/test';
import { loadGolden, loadScenario, openIdle, runInPage, scenarioNames } from './helpers.ts';

const STRIDE = Number(process.env.E2E_STRIDE ?? 1);

for (const name of scenarioNames()) {
  test(`golden ${name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openIdle(page);
    const g = loadGolden(name);
    const capture: number[] = [];
    for (let i = 0; i < g.end.flips; i++) if (i % STRIDE === 0 || i === g.end.flips - 1) capture.push(i);
    const r = await runInPage(page, loadScenario(name), { capture });
    const want = new Set(capture);
    const gold = g.frames.filter((l) => want.has(Number(l.split(' ')[0])));
    const first = r.frames.findIndex((l, i) => l !== gold[i]);
    expect(first, `first differing captured flip: ${r.frames[first]} vs ${gold[first]}`).toBe(-1);
    expect(r.frames.length).toBe(gold.length);
    expect(r.audio).toEqual(g.audio);
    expect(r.flips).toBe(g.end.flips);
    expect(r.end).toBe(g.end.end);
    expect(r.vtime).toBe(g.end.vtime_end);
    expect(r.saveEnd).toBe(g.end.save_end);
    expect(errors).toEqual([]);
  });
}
