// KeyboardEvent.code → SDL 1.2 SDLKey. windib maps by scancode through the US
// layout, so letters are physical positions (FINDINGS.md "Input"). VK_keymap
// (windib/SDL_dibevents.c:310-432): the Windows keys are LSUPER/RSUPER, the
// ISO key beside left Shift (VK_OEM_102) is LESS, and every other key is
// SDLK_UNKNOWN (0), which SDL still posts as a key event.
const MAP: Record<string, number> = {
  Backspace: 8, Tab: 9, Enter: 13, Pause: 19, Escape: 27, Space: 32,
  Quote: 39, Comma: 44, Minus: 45, Period: 46, Slash: 47, Semicolon: 59, Equal: 61,
  BracketLeft: 91, Backslash: 92, BracketRight: 93, Backquote: 96, Delete: 127,
  NumpadDecimal: 266, NumpadDivide: 267, NumpadMultiply: 268, NumpadSubtract: 269,
  NumpadAdd: 270, NumpadEnter: 271, NumpadEqual: 272,
  ArrowUp: 273, ArrowDown: 274, ArrowRight: 275, ArrowLeft: 276,
  Insert: 277, Home: 278, End: 279, PageUp: 280, PageDown: 281,
  NumLock: 300, CapsLock: 301, ScrollLock: 302, ShiftRight: 303, ShiftLeft: 304,
  ControlRight: 305, ControlLeft: 306, AltRight: 307, AltLeft: 308,
  MetaLeft: 311, MetaRight: 312, OSLeft: 311, OSRight: 312, IntlBackslash: 60,
  PrintScreen: 316, ContextMenu: 319,
};

/** SDLK_UNKNOWN. */
export const K_UNKNOWN = 0;

export function sdlKey(code: string): number {
  if (code in MAP) return MAP[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1].toLowerCase().charCodeAt(0); // K_a..K_z = 97..122
  m = /^Digit([0-9])$/.exec(code);
  if (m) return 48 + Number(m[1]);
  m = /^Numpad([0-9])$/.exec(code);
  if (m) return 256 + Number(m[1]); // K_KP0..K_KP9
  m = /^F([0-9]{1,2})$/.exec(code);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 15) return 281 + Number(m[1]); // K_F1 = 282
  return K_UNKNOWN;
}

/** Keys whose browser default action (scrolling, focus moves) must not run. */
export const GAME_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Escape', 'KeyZ', 'KeyX', 'Tab']);
