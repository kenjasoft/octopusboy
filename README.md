# OctopusBoy — browser version

This project is a browser version of **OctopusBoy** (2015-10-28, by kenjasoft).
The original is a pygame game for Windows: "an action platform game about a boy octopus on a quest to save his baby brother."

The game uses Vite, TypeScript, and an HTML5 canvas.
It started as a pixel-exact port of the original Windows exe (commit `45423d3`).
This version adds balance changes and bug fixes (see "Changes from the original").

## Play

1. Run `npm install`, then `npm run dev`.
2. Open the URL that Vite shows.
3. Click the page or press a key to start. The browser needs this click before it can play sound.

Press Esc on the title screen to quit. The canvas then goes black. Click or press a key to start again.
The game keeps the save (`sav.sav`) in the browser's `localStorage`, under the key `octopusboy-sav`.

## Controls

| Action | Keys |
|---|---|
| Move | arrow keys |
| Jump | z |
| Hit | x |
| Pause | enter |
| Quit | esc |

The game reads physical key positions, as the original does. On a non-US keyboard, use the keys at the US positions of z and x.
A held key does not repeat.

## Changes from the original

- Shooty enemies fire less often, and their shots are slower.
- Birdies fly slower.
- The final boss needs 4 hits instead of 6.
- A hit drops the ink level by one (with 0 XP in that level). In the original, a hit reset all XP.
- The game pauses when the page loses focus or is hidden. Press Enter to continue.
- Bug fixes: a dying boss does no damage; the green flash on the boss shows only for hits that count; fast menu keys do not crash the game; "continue" after a game over does not keep the old game in memory; one bad sound file does not mute all sound; a sushi hit with ink at the top ink level plays its sound; Space does not mean "no" on the CONTINUE? screen; hiding behind a lamp, hydrant or pole does not carry into the next level.

## Build

- `npm run build` — type-check and build a static site into `dist/`.
- `npm run preview` — serve `dist/` on a local server.
- `npm run typecheck` — run `tsc` with no output.

The build uses relative paths. You can copy `dist/` to any static host, in any folder.

## Layout

- `src/engine/` — a pygame 1.9.1 and SDL 1.2 model with no DOM.
- `src/game/` — the game code, in the shape of the original Python modules.
- `src/web/` — the browser runtime: input, audio, save, timeline, and canvas output.
- `public/content/` — the original images, sounds and level maps, and the baked text.

## Credits

The game, its art, its music, and its sounds are by kenjasoft (copyright 2015, all rights reserved).
The original is freeware.
The game text uses the font "Press Start K" by codeman38. The text is baked into images; the font file is not shipped.
