# OctopusBoy — browser port

This project is a browser port of **OctopusBoy** (2015-10-28, by kenjasoft).
The original is a pygame game for Windows: "an action platform game about a boy octopus on a quest to save his baby brother."

The port uses Vite, TypeScript, and an HTML5 canvas.
It shows the same pixels, plays the same sounds, and uses the same timing and input as the original Windows exe.
Golden tests check every frame and every sound against the original game, which runs under Wine.

## Play

1. Run `npm install`, then `npm run dev`.
2. Open the URL that Vite shows.
3. Click the page or press a key to start. The browser needs this click before it can play sound.

Press Esc on the title screen to quit. The canvas then goes black. Click or press a key to start again.
The game keeps the save (`sav.sav`) in the browser's `localStorage`, under the key `octopusboy-sav`.

## Controls

These are the controls from the original `README.txt`:

| Action | Keys |
|---|---|
| Move | arrow keys |
| Jump | z |
| Hit | x |
| Pause | enter |
| Quit | esc |

The game reads physical key positions, as the original does. On a non-US keyboard, use the keys at the US positions of z and x.
A held key does not repeat.

## Build

- `npm run build` — type-check and build a static site into `dist/`.
- `npm run preview` — serve `dist/` on a local server.

The build uses relative paths. You can copy `dist/` to any static host, in any folder.
The build has no dev options and no test hooks.

## Dev options

These URL options work only with `npm run dev`:

| Option | Effect |
|---|---|
| `?lvl=N` | Write the save for level N. Then choose "continue". |
| `?seed=N` | Use a fixed random seed. |
| `?save=TEXT` | Write TEXT as the save file text. |
| `?record=1` | On quit, download the session as a scenario file (`ob-replay-*.json`: seed, save at launch, keys). |
| `?perf=1` | Show the frame time in a small overlay. |
| `?invincible` | Dev cheat: hits do not remove hearts. A session with this option is never recorded. |

## Tests

- `npm test` (`npx vitest run`) — unit tests on the oracle fixtures, then a headless replay of every scenario against the oracle goldens in `tests/fixtures/golden/`.
- `npx vitest run tests/golden` — only the golden replays.
- `npm run e2e` (`npx playwright test`) — browser tests in the installed Chrome. They check every frame of every scenario on the canvas, the page, the click gate, quit, the save, the record round trip, and the frame-time budget.
- `npx playwright test --project live --no-deps` — run only the live browser tests.
- `npm run typecheck` — run `tsc` with no output.

## Oracle tools

The oracle runs the original game code under Wine with Python 2.7 and pygame 1.9.1.
It records the reference frames and sounds.
It needs the original game in `reference/OctopusBoy/` and a Wine prefix in `~/.octopusboy-oracle/`.

- `tools/oracle/setup_oracle.sh` — set up the Wine oracle.
- `tools/oracle/golden.sh [-j N] [name ...]` — record goldens for scenarios in `tests/fixtures/replays/`.
- `tools/oracle/run.sh harness.py --out DIR --scenario FILE [--grab every:1]` — run the original game with a scenario file and record each frame hash. With `--grab`, it also compares the real game window with the display surface.
- `tools/oracle/visual_exe.sh OUT [tour|startup]` — run the real exe and capture only its window.
- `tools/golden/` — the scenario tools: recorder, level-clear search, and scenario generators.

To check a recorded session, copy the `ob-replay-*.json` file to `tests/fixtures/replays/<name>.json`.
Then run `tools/oracle/golden.sh <name>` and `npx vitest run tests/golden`.

## Layout

- `src/engine/` — a pygame 1.9.1 and SDL 1.2 model with no DOM. It runs in Node and in the browser.
- `src/game/` — the game code, ported line by line from the original Python modules.
- `src/web/` — the browser runtime: frame loop, input, audio, save, recorder, and canvas output.
- `public/content/` — the original images and sounds, and the text atlas from the oracle.
- `tests/` — unit tests, golden replays, and Playwright tests.
- `tools/` — the oracle harness and the scenario tools.

## Credits

The game, its art, its music, and its sounds are by kenjasoft (copyright 2015, all rights reserved).
The original is freeware.
The game text uses the font "Press Start K" by codeman38. The port bakes the text from the oracle; it does not ship the font file.
