// The real page (PLAN.md Phase 5 "Page, gate, quit", "Runner", "Input", "Save"):
// layout, the click-to-play gate, the rAF loop on the virtual clock, quit to a
// black canvas with the hint (title Esc, menu "quit" = sys.exit, an uncaught
// exception), relaunch with a full reset, the localStorage save, and ?record=1.
import { expect, test, type Page } from '@playwright/test';
import type { E2eScenario } from '../../src/web/e2e.ts';
import { BLACK, openIdle, titleHashes } from './helpers.ts';

const SAVE_KEY = 'octopusboy-sav';
const state = (page: Page) => page.evaluate(() => window.__ob!.state());
const canvasHash = (page: Page) => page.evaluate(() => window.__ob!.canvasHash());
const flipsAtLeast = (page: Page, n: number) => page.waitForFunction((m) => window.__ob!.state().flips >= m, n);
const idle = (page: Page) => page.waitForFunction(() => window.__ob!.state().phase === 'idle');
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);

/** Title keys work from flip 260 (menuY reaches 400); wait a little longer. */
const MENU_READY = 280;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

/** Press Escape every 300 ms until the app is idle (a fresh title discards keys until flip 260). */
async function escapeToIdle(page: Page): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if ((await state(page)).phase === 'idle') return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  throw new Error('the app did not quit');
}

async function readDownload(d: import('@playwright/test').Download): Promise<string> {
  const chunks = await (await d.createReadStream()).toArray();
  return Buffer.concat(chunks).toString('utf8');
}

test('page layout', async ({ page }) => {
  await openIdle(page);
  const canvas = page.locator('#screen');
  const hint = page.locator('#hint');
  expect(await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([640, 480]);
  const box = (await canvas.boundingBox())!;
  expect([box.width, box.height]).toEqual([640, 480]);
  const vp = page.viewportSize()!;
  expect(box.x).toBe((vp.width - 640) / 2);
  expect(box.y).toBe((vp.height - 480) / 2);
  const css = await canvas.evaluate((c) => {
    const s = getComputedStyle(c);
    return [s.imageRendering, s.cursor];
  });
  expect(css).toEqual(['pixelated', 'none']);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(0, 0, 0)');
  expect(await page.title()).toBe('OctopusBoy');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('click to play');
  const hb = (await hint.boundingBox())!;
  expect(hb.y).toBeGreaterThanOrEqual(box.y + box.height); // below, outside the canvas
  expect(await canvasHash(page)).toBe(BLACK);
});

test('gate, title on the real loop, Esc quit, relaunch', async ({ page }) => {
  const errors = collectErrors(page);
  const title = titleHashes(); // oracle title400: seed 1
  await openIdle(page, '?seed=1');
  expect(await canvasHash(page)).toBe(BLACK);

  await page.locator('#screen').click();
  await page.waitForFunction(() => window.__ob!.state().phase === 'running' && window.__ob!.state().flips >= 30);
  await expect(page.locator('#hint')).toBeHidden();
  const h1 = await canvasHash(page);
  expect(title.has(h1), `canvas ${h1} is a title frame`).toBe(true);

  // Esc is discarded until title flip 260, then quits (Esc on the title returns from main()).
  await page.keyboard.press('Escape');
  await flipsAtLeast(page, 300);
  expect((await state(page)).phase).toBe('running');
  const h2 = await canvasHash(page);
  expect(title.has(h2), `canvas ${h2} is a title frame`).toBe(true);
  await page.keyboard.press('Escape');
  await idle(page);
  expect(await canvasHash(page)).toBe(BLACK);
  await expect(page.locator('#hint')).toBeVisible();

  // Any key relaunches from a full reset: the title starts again from flip 0.
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__ob!.state().phase === 'running');
  expect((await state(page)).flips).toBeLessThan(100);
  await flipsAtLeast(page, 10);
  const h3 = await canvasHash(page);
  expect(title.has(h3), `canvas ${h3} is a title frame`).toBe(true);
  expect(errors).toEqual([]);
});

test('menu "quit" (sys.exit) and an uncaught IndexError both end on the black canvas', async ({ page }) => {
  await openIdle(page, '?seed=1');
  // Up wraps from "start" to "quit" (after the event loop); Return in a later pump selects it.
  await page.locator('#screen').click();
  await flipsAtLeast(page, MENU_READY);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await idle(page);
  expect(await canvasHash(page)).toBe(BLACK);
  await expect(page.locator('#hint')).toBeVisible();

  // DOWN ×4 to "quit", then DOWN and RETURN in one pump: options[5] → IndexError (menu-indexerror).
  const logged: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') logged.push(m.text()); });
  await page.locator('#screen').click();
  await flipsAtLeast(page, MENU_READY);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => {
    for (const code of ['ArrowDown', 'Enter']) window.dispatchEvent(new KeyboardEvent('keydown', { code }));
  });
  await idle(page);
  expect(await canvasHash(page)).toBe(BLACK);
  expect(logged.some((t) => /IndexError/.test(t)), logged.join('\n')).toBe(true);
});

test('virtual time follows real time at 55.6 flips per second', async ({ page }) => {
  await openIdle(page);
  await page.locator('#screen').click();
  await page.waitForFunction(() => window.__ob!.state().phase === 'running');
  const a = await state(page);
  const t0 = Date.now();
  await page.waitForTimeout(2000);
  const b = await state(page);
  const rate = ((b.flips - a.flips) * 1000) / (Date.now() - t0);
  expect(rate).toBeGreaterThan(50); // 1000 / 18 = 55.6
  expect(rate).toBeLessThan(60);
});

test('save: a fresh run writes "1"; the text survives relaunch and reload; ?lvl=N writes N', async ({ page }) => {
  await openIdle(page, '?seed=3');
  expect(await stored(page)).toBeNull();
  await page.locator('#screen').click();
  await flipsAtLeast(page, MENU_READY);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(100);
  await page.keyboard.press('Enter'); // continue: no valid save → the game writes the encoded "1"
  await page.waitForFunction((k) => localStorage.getItem(k) !== null, SAVE_KEY);
  expect(await stored(page)).toBe('lA==');
  await escapeToIdle(page);
  await page.reload();
  await page.waitForFunction(() => window.__ob?.state().phase === 'idle');
  expect(await stored(page)).toBe('lA==');
  await openIdle(page, '?lvl=12');
  expect(await stored(page)).toBe('lGI='); // tests/fixtures/replays/continue-lvl12.json
});

test('?record=1: a live session replays flip for flip from its download', async ({ page }) => {
  await openIdle(page, '?record=1&lvl=2');
  await page.locator('#screen').click();
  await flipsAtLeast(page, MENU_READY);
  const kb = page.keyboard;
  await kb.press('ArrowDown');
  await kb.press('ArrowUp');
  await kb.press('ArrowDown');
  await page.waitForTimeout(100);
  await kb.press('Enter'); // continue at level 2 (the level intro freeze discards keys)
  await page.waitForTimeout(2500);
  await kb.down('ArrowRight');
  await page.waitForTimeout(400);
  await kb.press('KeyZ');
  await page.waitForTimeout(150);
  await kb.press('KeyZ'); // float
  await page.waitForTimeout(300);
  await kb.press('KeyX'); // ink
  await page.evaluate(() => window.dispatchEvent(new Event('blur'))); // focus loss: KEYUP for ArrowRight
  await page.waitForTimeout(300);
  await kb.up('ArrowRight');
  await kb.press('Enter'); // pause
  await page.waitForTimeout(200);
  await kb.press('KeyP'); // wakes event.wait, does not unpause
  await page.waitForTimeout(200);
  await kb.press('Enter'); // unpause
  await page.waitForTimeout(300);
  const download = page.waitForEvent('download');
  await escapeToIdle(page); // game → title → quit: the recording downloads
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^ob-replay-\d{8}-\d{6}\.json$/);
  const rec = JSON.parse(await readDownload(d)) as E2eScenario;
  expect(rec.save).toBe('lQ==');
  expect(rec.events.length).toBeGreaterThan(20);
  const live = await page.evaluate(() => window.__ob!.liveSums());
  const replay = await page.evaluate((s) => window.__ob!.runScenario(s, { capture: [], sums: true }), rec);
  expect(replay.end).toBe('returned'); // Esc on the title returns from main()
  expect(replay.sums.length).toBe(live.length);
  expect(replay.sums).toEqual(live);
});

test('?record=1: dense input in a level still replays flip for flip', async ({ page }) => {
  // Many key changes at random real times in a level. (Synthetic keys carry the
  // dispatch time; the case of an OS time from before the frame started is
  // tested on the live loop in Node: tests/unit/web.test.ts.)
  await openIdle(page, '?record=1&lvl=2&seed=7');
  await page.locator('#screen').click();
  await flipsAtLeast(page, MENU_READY);
  const kb = page.keyboard;
  await kb.press('ArrowDown');
  await page.waitForTimeout(100);
  await kb.press('Enter'); // continue at level 2
  await page.waitForTimeout(2500);
  let x = 12345;
  const rnd = (n: number) => ((x = (x * 1103515245 + 12345) % 2147483648) % n);
  const keys = ['ArrowRight', 'ArrowLeft', 'KeyZ', 'KeyX'];
  const down = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const k = keys[rnd(keys.length)];
    if (down.has(k)) { await kb.up(k); down.delete(k); } else { await kb.down(k); down.add(k); }
    await page.waitForTimeout(rnd(30));
  }
  for (const k of down) await kb.up(k);
  const download = page.waitForEvent('download');
  await escapeToIdle(page);
  const rec = JSON.parse(await readDownload(await download)) as E2eScenario;
  expect(rec.events.length).toBeGreaterThan(400);
  const live = await page.evaluate(() => window.__ob!.liveSums());
  const replay = await page.evaluate((s) => window.__ob!.runScenario(s, { capture: [], sums: true }), rec);
  expect(replay.end).toBe('returned');
  const first = replay.sums.findIndex((v, i) => v !== live[i]);
  expect(first, `first differing flip of ${live.length}`).toBe(-1);
  expect(replay.sums.length).toBe(live.length);
});
