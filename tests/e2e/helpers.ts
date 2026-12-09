// Shared helpers for the Playwright tests (PLAN.md Phase 5).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { E2eApi, E2eOptions, E2eResult, E2eScenario } from '../../src/web/e2e.ts';

declare global {
  interface Window {
    __ob?: E2eApi;
  }
}

export const ROOT = join(import.meta.dirname, '..', '..');
/** The same scenario folders as tests/golden/runner.ts (tests/fixtures/replays first). */
const SCENARIO_DIRS = [join(ROOT, 'tests', 'fixtures', 'replays'), join(ROOT, 'tools', 'oracle', 'replays')];
const GOLDEN = join(ROOT, 'tests', 'fixtures', 'golden');

export const lines = (p: string): string[] => readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);

/** Every scenario that has an oracle golden. */
export function scenarioNames(): string[] {
  const names = new Set<string>();
  for (const d of SCENARIO_DIRS) for (const f of readdirSync(d)) if (f.endsWith('.json')) names.add(f.slice(0, -5));
  const gold = new Set(readdirSync(GOLDEN));
  return [...names].filter((n) => gold.has(n)).sort();
}

export function loadScenario(name: string): E2eScenario {
  for (const d of SCENARIO_DIRS) {
    let text: string;
    try {
      text = readFileSync(join(d, `${name}.json`), 'utf8');
    } catch {
      continue;
    }
    const s = JSON.parse(text) as Partial<E2eScenario>;
    return { seed: s.seed ?? 0, save: s.save ?? null, frames: s.frames ?? null, events: s.events ?? [] };
  }
  throw new Error(`no scenario ${name}`);
}

export interface Golden {
  frames: string[];
  audio: string[];
  end: { end: string; flips: number; save_end: string | null; vtime_end: number };
}

export function loadGolden(name: string): Golden {
  const dir = join(GOLDEN, name);
  return {
    frames: lines(join(dir, 'frames.txt')),
    audio: lines(join(dir, 'audio.txt')),
    end: JSON.parse(readFileSync(join(dir, 'end.json'), 'utf8')) as Golden['end'],
  };
}

/** The 400 title flips with no input (oracle title400 run, seed 1). */
export function titleHashes(): Set<string> {
  return new Set(lines(join(GOLDEN, 'title400', 'frames.txt')).map((l) => l.split(' ')[2]));
}

/** sha1(RGB)[:16] of an all-black 640x480 frame. */
export const BLACK = createHash('sha1').update(new Uint8Array(640 * 480 * 3)).digest('hex').slice(0, 16);

/** Load the e2e build and wait until the gate is open (assets preloaded). */
export async function openIdle(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__ob?.state().phase === 'idle');
}

export async function runInPage(page: Page, s: E2eScenario, o: E2eOptions): Promise<E2eResult> {
  return page.evaluate(([sc, op]) => window.__ob!.runScenario(sc, op), [s, o] as const);
}
