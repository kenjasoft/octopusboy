// Browser entry point (PLAN.md Phase 5): preload, audio gate, rAF loop on the
// virtual clock, keyboard input, quit and relaunch. Game pixels reach the canvas
// only through Presenter.put (putImageData of the flipped framebuffer).
import type { RawEvent } from './engine/events.ts';
import { NullMixer, type MixerBackend } from './engine/mixer.ts';
import type { Scheduler } from './engine/scheduler.ts';
import type { Surface } from './engine/surface.ts';
import { encode } from './game/game.ts';
import { Runtime, warmImageCache } from './game/runtime.ts';
import type { E2eApi } from './web/e2e.ts';
import { BrowserAssets, OGG_FILES, PNG_FILES, WAV_FILES } from './web/assets.ts';
import { WebAudioMixer } from './web/audio.ts';
import { GAME_CODES, K_UNKNOWN, sdlKey } from './web/input.ts';
import { PerfOverlay } from './web/overlay.ts';
import { Presenter } from './web/presenter.ts';
import { Recorder } from './web/recorder.ts';
import { LocalSaveStore } from './web/savestore.ts';
import { Timeline } from './web/timeline.ts';

type Phase = 'loading' | 'idle' | 'starting' | 'running';

const presenter = new Presenter(document.getElementById('screen') as HTMLCanvasElement);
const hint = document.getElementById('hint') as HTMLElement;
const timeline = new Timeline();
/** content/sav.sav: survives relaunches (and page reloads). */
const save = new LocalSaveStore();
/** content.load_image results for the whole page (performance only; filled before the gate). */
const imageCache = new Map<string, Surface>();

// Dev-only options (`npm run dev`, and the Playwright e2e build); none of them
// exist in the production build.
const E2E = import.meta.env.MODE === 'e2e';
const DEV = import.meta.env.DEV || E2E;
const params = new URLSearchParams(location.search);
const devSeed = DEV && params.has('seed') ? BigInt(params.get('seed')!) : null;
/** DEV CHEAT: infinite hearts (not in the original game). */
const devInvincible = DEV && params.has('invincible');
const devRecord = DEV && params.get('record') === '1';
const overlay = DEV && params.get('perf') === '1' ? new PerfOverlay() : null;
if (DEV && params.has('save')) save.write(params.get('save')!);
if (DEV && params.has('lvl')) {
  // Writes the save text for level N; choose "continue" in the menu to start there.
  save.write(encode('c0327d5d-23cf-4e19-a709-2d732c1498ca', String(Number(params.get('lvl')))));
}

let phase: Phase = 'loading';
let assets: BrowserAssets | null = null;
let audioCtx: AudioContext | null = null;
let mixer: MixerBackend | null = null;
let rt: Runtime | null = null;
let sched: Scheduler | null = null;
let recorder: Recorder | null = null;
let shownFlips = 0;
let e2e: E2eApi | null = null;
/** SDL keys the browser reports as down, for the focus-loss KEYUPs (SDL_ResetKeyboard). */
const held = new Set<number>();

function randomSeed(): bigint {
  // Python 2.7 seeds `random` from 16 bytes of os.urandom.
  const w = crypto.getRandomValues(new Uint32Array(4));
  return w.reduce((acc, v) => (acc << 32n) | BigInt(v), 0n);
}

function showIdle(): void {
  presenter.put(null);
  hint.hidden = false;
  phase = 'idle';
}

function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The program ended (quit, sys.exit, or an uncaught exception): silence, black canvas, hint. */
function quit(): void {
  mixer?.stopAll(rt?.pg.vc.now ?? 0);
  mixer?.musicStop(rt?.pg.vc.now ?? 0);
  if (recorder) {
    download(recorder.fileName(), recorder.toJSON());
    recorder = null;
  }
  rt = null;
  sched = null;
  held.clear();
  showIdle();
}

async function createMixer(ctx: AudioContext): Promise<MixerBackend> {
  try {
    const files = new Map([...WAV_FILES, ...OGG_FILES].map((n) => [n, assets!.file(n)] as const));
    return await WebAudioMixer.create(ctx, files);
  } catch (e) {
    console.error('audio unavailable', e);
    return new NullMixer();
  }
}

/** Gate click or key: start a fresh launch (a new Runtime is a full reset; the save survives). */
async function launch(): Promise<void> {
  if (phase !== 'idle' || !assets) return;
  phase = 'starting';
  hint.hidden = true;
  if (!audioCtx) {
    audioCtx = new AudioContext(); // created inside the user gesture, so it may start
    mixer = await createMixer(audioCtx);
  }
  await audioCtx.resume().catch(() => {});
  held.clear();
  const seed = devSeed ?? randomSeed();
  // The recording replays only without the cheat (the oracle has no infinite hearts).
  recorder = devRecord && !devInvincible ? new Recorder(seed, save.read(), new Date()) : null;
  rt = new Runtime(assets, mixer!, { seed, save, invincible: devInvincible, imageCache });
  rt.pg.mix.logging = E2E; // only the e2e tests read the audio log; elsewhere it would grow all session
  e2e?.onLaunch(rt);
  sched = rt.start();
  shownFlips = 0;
  timeline.reset(performance.now());
  phase = 'running';
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  if (phase !== 'running' || !rt || !sched) return;
  const target = timeline.advance(now);
  const t0 = performance.now();
  if (mixer instanceof WebAudioMixer) mixer.beginBatch(target);
  let state;
  try {
    state = sched.runUntil(target);
  } catch (e) {
    // An uncaught Python exception ends the original program too (e.g. menu-indexerror).
    console.error(e);
    quit();
    return;
  }
  const flips = rt.pg.disp.flips;
  if (flips !== shownFlips) presenter.put(rt.pg.disp.presented);
  overlay?.frame(performance.now() - t0, flips - shownFlips, timeline.dropped);
  shownFlips = flips;
  if (state !== 'running') quit();
}

function post(e: RawEvent): void {
  rt?.pg.ev.postRaw(e);
  recorder?.add(e);
}

window.addEventListener('keydown', (e) => {
  if (GAME_CODES.has(e.code)) e.preventDefault();
  if (e.repeat) return; // SDL 1.2 has key repeat off by default
  if (phase === 'idle') {
    void launch();
    return;
  }
  if (phase !== 'running') return;
  const k = sdlKey(e.code);
  if (k !== K_UNKNOWN) held.add(k); // SDL never marks SDLK_UNKNOWN as pressed
  post({ t: timeline.stamp(e.timeStamp), type: 'down', key: k });
});

window.addEventListener('keyup', (e) => {
  if (GAME_CODES.has(e.code)) e.preventDefault();
  if (phase !== 'running') return;
  const k = sdlKey(e.code);
  held.delete(k);
  post({ t: timeline.stamp(e.timeStamp), type: 'up', key: k });
});

window.addEventListener('mousedown', () => {
  if (phase === 'idle') void launch();
});

window.addEventListener('blur', (e) => {
  if (phase !== 'running') return;
  const t = timeline.stamp(e.timeStamp);
  for (const k of held) post({ t, type: 'up', key: k });
  held.clear();
  if (rt) rt.pauseRequested = true; // a running level shows PAUSED
});

document.addEventListener('visibilitychange', () => {
  // Virtual time stands still while the tab is hidden (rAF does not run then).
  // The audio stops too, and a running level shows PAUSED when the tab comes back.
  if (document.hidden) {
    if (phase === 'running' && rt) rt.pauseRequested = true;
    void audioCtx?.suspend().catch(() => {});
  } else {
    timeline.resync(performance.now());
    if (phase === 'running') void audioCtx?.resume().catch(() => {});
  }
});

presenter.put(null);
requestAnimationFrame(frame);
const loaded = BrowserAssets.load().then((a) => {
  // Scale every image the game loads with content.load_image now, so no launch,
  // level build or cutscene does it in a frame (the lvlN.png maps are not scaled).
  warmImageCache(a, imageCache, PNG_FILES.filter((n) => !/^lvl\d+\.png$/.test(n)));
  return a;
});
loaded.then((a) => {
  assets = a;
  showIdle();
}, (e) => {
  console.error(e);
  hint.textContent = 'failed to load';
  hint.hidden = false;
});

if (E2E) {
  void import('./web/e2e.ts').then(({ makeE2eApi }) => {
    e2e = makeE2eApi(loaded, presenter, () => ({ phase, flips: shownFlips }), imageCache);
    (window as unknown as { __ob: unknown }).__ob = e2e;
  });
}
