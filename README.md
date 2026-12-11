# OctopusBoy

<p>
  <img src="readme-assets/octopusboy-title.png" alt="OctopusBoy title screen" width="360">&nbsp;&nbsp;&nbsp;&nbsp;
  <img src="readme-assets/octopusboy-level.png" alt="OctopusBoy hits two birdies with ink in level XIV" width="360">
</p>

An action platform game about a boy octopus on a quest to save his baby brother.
It runs in the browser, written in TypeScript with [Vite](https://vite.dev/) and an
HTML5 canvas.

I first released OctopusBoy (under the name "quisseh") in 2015 as a Windows game,
written in Python 2.7 with the pygame library. This project is a rewrite of that
game for the browser. The game code keeps the shape of the Python modules, and runs
on a small TypeScript model of the pygame API (`src/engine/`). This version also has
balance changes, bug fixes, and quality-of-life changes.

---

## Controls

| Key | Title screen | In a level |
|-----|--------------|------------|
| **Arrow keys** | Up/Down: select an entry | Left/Right: move |
| **z** | - | Jump; press again in the air to float |
| **x** | - | Shoot ink |
| **Enter** | Confirm | Pause / continue |
| **Esc** | Quit the game | Back to the title screen |

In a scene with text, **Enter**, **Space**, or **Esc** goes to the next scene.

The game reads key positions, not letters. On a keyboard that is not US, use the keys
at the US positions of **z** and **x**. A held key does not repeat.

When the page loses focus or the tab is hidden, a running level pauses. Press
**Enter** to continue.

---

## How to Play

### Levels
The game has 15 levels, numbered I to XV. Run and jump to the goal at the end of each
level before the clock runs out.

### Hearts and Lives
You have 3 hearts. An enemy or an enemy shot takes one heart. Spikes, a fall off the
screen, or the end of the clock kill you at once. When you die, you lose a life and
play the level again from the start. You start with 3 lives. When you have no lives
left, the game is over.

### Ink and XP
Press **x** to shoot ink. Each enemy you hit with ink gives 1 to 3 XP. With enough XP,
your ink goes up one level:

| Ink level | XP needed | Effect |
|-----------|-----------|--------|
| 1 | 0 | Short reach |
| 2 | 7 | Medium reach |
| 3 | 21 | Long reach |
| 4 | 42 | Extra long reach |

A hit that takes a heart drops your ink level by one, with 0 XP in the new level. A
death or a new game sets ink level to 1 and XP to 0.

Defeated enemies sometimes drop a heart.

### Items
Touch an item, or hit it with your ink, to take it.

| Item | Effect |
|------|--------|
| Coin | Take all the coins in a level, then reach the goal, for an extra life |
| Blue droplet | Adds 10 seconds to the clock |
| Sushi | Raises your ink to the next level at once |
| Heart | Gives back one heart (3 maximum) |

### Enemies

| Enemy | Behavior |
|-------|----------|
| Leggy | Walks back and forth on a platform |
| Smiley | Walks back and forth at double speed |
| Shooty | Fires orbs in your direction |
| Birdy | Sleeps until you come near, then flies after you |

Your ink also destroys enemy orbs, so you can use it as a shield.

### Moves and Objects
- **High jump.** Hold **z** to jump higher.
- **Float.** Press **z** again while you are in the air. You then fall slowly while
  you hold **z**.
- **Hide.** Stand behind a lamppost, a fire hydrant, or a pole. Enemies and orbs
  cannot hurt you there.
- **Springs** throw you high into the air.
- **Moving platforms** go up and down, or left and right.
- **The frog** in some levels gives you a tip. Hit the frog with your ink to read the tip.

### End of the Game
At the end of the game (when you win, or when the game is over), a stats screen shows
your total time, the coins, droplets, and sushi you took, the levels you completed, the
enemies you defeated, and how many times you died.

---

## Menus and Saving

| Title screen entry | Action |
|--------------------|--------|
| **start** | A new game from level I, with the opening scene |
| **continue** | A new game from the last level you reached |
| **help** | The controls |
| **credits** | The credits |
| **quit** | Ends the game (black screen). Click or press a key to start again |

The game saves the number of each new level you reach. The save is an encoded text in
the browser's `localStorage`, under the key `octopusboy-sav`. A quit and restart keeps
the save.

After a game over, the **CONTINUE?** screen asks if you want to play again from the
last level you reached. Use the arrow keys to select **yes** or **no**, then press
**Enter**.

---

## Building and Running

### Requirements

- [Node.js](https://nodejs.org/) 22 (tested with 22.9) and npm.
- A current desktop browser with Web Audio (Chrome, Firefox, Safari, or Edge).

### Install

```bash
npm install
```

This installs Vite 6.4, TypeScript 5.9, and `fast-png` (the PNG decoder for the level
maps and the text images).

### Run

```bash
npm run dev         # starts the Vite dev server
```

Open the URL that Vite shows, then click the page or press a key to start. The
browser needs this first click before it can play sound.

### Build

```bash
npm run build       # type check, then a static build into dist/
npm run preview     # serves dist/ on a local server
npm run typecheck   # type check only (tsc --noEmit)
```

The build uses relative paths. You can copy `dist/` to any static host, in any folder.

---

## Project Structure

```
octopusboy/
├── index.html            The page: the canvas and the "click to play" hint
├── src/
│   ├── main.ts           Asset preload, click gate, animation loop, keyboard, auto-pause, quit
│   ├── engine/           A model of the pygame API (no DOM access)
│   │   ├── surface.ts       Software surfaces: blit, fill, rotate, scale, flip
│   │   ├── display.ts       The 640x480 screen and flip()
│   │   ├── image.ts         PNG load and convert_alpha()
│   │   ├── font.ts          Text from the baked text images
│   │   ├── events.ts        Key events and the event queue
│   │   ├── mixer.ts         Sound channels and music
│   │   ├── time.ts          Virtual clock, wait(), and Clock.tick()
│   │   ├── scheduler.ts     Runs the game generator against virtual time
│   │   ├── rect.ts          Rect (integer rectangle math)
│   │   ├── sprite.ts        Sprite and OrderedUpdates
│   │   ├── random.ts        Mersenne Twister random numbers
│   │   ├── pymath.ts        Integer division, modulo, and formatting helpers
│   │   ├── pymathlib.ts     sin/cos/atan2 and friends
│   │   ├── mathtable.ts     The measured sin/cos table (generated; do not edit)
│   │   ├── pybase64.ts      Base64 for the save file
│   │   ├── storage.ts       The save file interface
│   │   └── pg.ts            The "pygame" object the game uses
│   ├── game/             The game
│   │   ├── runtime.ts       One launch of the game: builds every module
│   │   ├── main.ts          Opens the screen, starts the title screen
│   │   ├── titlescreen.ts   Title screen, menu actions, help, credits
│   │   ├── menu.ts          The text menu (title screen, CONTINUE?)
│   │   ├── game.ts          Game loop, camera, HUD, level flow, save, scenes, stats
│   │   ├── sprites.ts       Player, enemies, boss, ink, items, platforms, frog tips
│   │   ├── level.ts         Builds a level from its level-N.png map
│   │   ├── cutscene.ts      Text and picture scenes, CONTINUE? screen
│   │   ├── content.ts       Image, sound, and music loading
│   │   ├── globals.ts       XP, ink level limits, colors, camera position
│   │   └── py.ts            Python built-ins the game uses
│   └── web/              The browser runtime
│       ├── assets.ts        Preloads every file before the gate opens
│       ├── filelist.ts      The list of files in public/content/
│       ├── audio.ts         Web Audio backend for the mixer
│       ├── input.ts         KeyboardEvent.code to SDL key numbers
│       ├── timeline.ts      Real time to virtual time
│       ├── presenter.ts     Puts each frame on the canvas
│       ├── layout.ts        Scales the canvas to fit the window
│       └── savestore.ts     The save in localStorage
├── public/content/       Images, sounds, music, level maps, and text/ (baked text)
├── readme-assets/        Screenshots for this README
├── LICENSE               The MIT license (code only; see License below)
├── vite.config.ts
└── tsconfig.json
```

---

## Editing Levels

Each level is a small PNG in `public/content/`, `level-1.png` to `level-15.png`. One
pixel is one 32x32 tile in the game. Each map is 15 pixels high (one screen); the
width sets the length of the level. The color of a pixel selects the object:

| RGB | Object |
|-----|--------|
| `0, 0, 0` | Ground. The top tile and the edges are chosen from the pixels around it |
| `255, 200, 0` | Floating platform |
| `255, 0, 0` | Moving platform, up and down |
| `255, 28, 28` / `255, 56, 56` | Moving platform, up and down (starts right / left) |
| `255, 0, 50` | Moving platform, left and right |
| `255, 84, 84` / `255, 112, 112` | Moving platform, left and right (starts right / left) |
| `200, 200, 200` | Spikes |
| `0, 200, 0` | Spring |
| `0, 0, 255` | Leggy |
| `0, 255, 255` | Smiley |
| `255, 0, 255` | Shooty |
| `211, 0, 211` | Birdy |
| `255, 255, 0` | Coin |
| `178, 0, 255` | Droplet |
| `171, 54, 37` | Sushi |
| `127, 106, 0` | Lamppost |
| `0, 127, 14` | Fire hydrant |
| `255, 155, 255` | Pole |
| `128, 128, 128` | Tower (scenery, one of 8 at random) |
| `75, 200, 250` / `75, 200, 230` | Frog with a tip (two variants) |
| `0, 255, 0` | Goal |

Any other color is empty space. Some level rules are in the code, not in the map:

- The coin count for the extra life is `numcoinsperlevel` in `src/game/game.ts`. If
  you add or remove coins, change the count for that level.
- The chase levels (6, 12, and 15) are fixed in `src/game/game.ts`.
- The frog's tip for each level is in `TipGuy.getType` in `src/game/sprites.ts`.

A new file in `public/content/` must also go into `src/web/filelist.ts`, because the
game preloads only the files in that list.

---

## Technical Notes

These may be useful if you use this project as a reference for your own browser game.

### Video

- All drawing goes into a software framebuffer: a 640x480 `Uint32Array` of XRGB
  pixels (`src/engine/surface.ts`). The engine does blits, fills, color keys, alpha,
  rotation, and scaling in software.
- `display.flip()` copies the framebuffer. The browser puts the last flipped frame on
  the canvas with one `putImageData` call per animation frame. No game content is
  drawn with the Canvas 2D API.
- The canvas is 640x480. A CSS transform centers it and scales it to fill the
  window, with `image-rendering: pixelated` (`src/web/layout.ts`). Each game pixel
  becomes a whole number of device pixels, so all pixels have the same size at any
  display scaling (100%, 125%, 150%, Retina). A window smaller than 640x480 device
  pixels gets a smaller, non-integer scale. The page updates the scale when the
  window size or the display scaling changes.
- The art files are at half size. `content.load_image` scales each image by 2. All
  images are scaled once at page load, before the "click to play" gate, so no level
  start has to wait for them.

### Text

- The game ships no font file. Each string the game draws is baked into
  `public/content/text/atlas.png`. Other strings, such as numbers, are built from
  single glyphs in `text/glyphs.png`, at fixed sizes.
- A new string with characters or sizes that are not in the glyph set needs new glyph
  data. `fillText` is never used for game text.

### Timing

- Code that waits (a level, a pause, a scene, a menu) is a generator. A wait
  `yield`s a sleep request with a virtual time.
- `Scheduler.runUntil(target)` runs the game until its next sleep is after the target
  time. `src/web/timeline.ts` maps real time to virtual time on each animation frame.
- The game loop runs at 55 frames per second (`clock.tick(55)`). While the tab is
  hidden, virtual time stops.

### Math

- The game code uses Python 2 integer math: floor division and modulo through
  `pyDiv` / `pyMod`, float modulo through `pyFmod`, and `"%02d"` formatting through
  `pyFormat` (`src/engine/pymath.ts`).
- `sin` and `cos` in `src/engine/pymathlib.ts` come from a measured table. They work
  only for whole degrees from 90 to 450 (through `radians(k)`), and throw an error for
  any other angle. For other angles, use `Math.sin` and `Math.cos`.

### Audio

- `src/web/audio.ts` is a Web Audio backend for the engine mixer, with 8 sound
  channels and one music channel. A sound that starts when all channels are busy is
  dropped.
- The `AudioContext` starts inside the first click or key press, because browsers
  block sound before a user gesture. A bad sound file does not mute the other sounds.
- Each level plays one of four city music tracks (`city-1.ogg` to `city-4.ogg`), at
  random.

### Input

- Keys come from `KeyboardEvent.code`, so the game reads key positions, not letters.
- Key repeat is off. When the page loses focus, the game receives a key-up for each
  held key, so no key stays down.

### Program Flow

- Each module in `src/game/` is a factory function. A `Runtime` builds all of them for
  one launch. A quit and restart builds a new `Runtime`, so all game state resets. The
  save survives.

---

## Credits

The game, its art, its music, and its sounds are by kenjasoft. The graphics were drawn
in Paint.NET. The sounds were made in Bfxr and Audacity.

The game text uses the font "Press Start K" by codeman38
([zone38.net](http://www.zone38.net/font/)). The text is baked into images; the font
file is not shipped.

---

## License

The code is under the MIT license. This covers `src/`, `index.html`, the config
files, and this README. See [LICENSE](LICENSE).

The art, music, sounds, and level maps in `public/content/` and the screenshots in
`readme-assets/` are © 2015 kenjasoft, all rights reserved.

The baked text images in `public/content/text/` are rendered with the "Press Start K"
font. That font has its own license from codeman38
([license.txt](http://www.zone38.net/font/license.txt)), which allows its use in free
and commercial projects.
