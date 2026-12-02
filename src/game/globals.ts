// globals.py. A module object per Runtime: `exp` and `camerax` are module globals
// that game.py and sprites.py change (reset only on relaunch).
export type Color = readonly [number, number, number];

export function globals_module() {
  return {
    exp: 0, // globals.py:1
    lvl2: 7,
    lvl3: 21,
    lvl4: 42,

    white: [236, 240, 241] as Color, // globals.py:6
    purple: [142, 68, 173] as Color,
    black: [44, 62, 80] as Color,
    gray: [189, 195, 199] as Color,
    red: [192, 57, 43] as Color,
    lightred: [231, 76, 60] as Color,
    lightgreen: [46, 204, 113] as Color,
    orange: [230, 126, 34] as Color,
    blue: [52, 152, 219] as Color,

    camerax: 0, // globals.py:16
  };
}

export type Globals = ReturnType<typeof globals_module>;
