// Python 2.7.6 base64.urlsafe_b64encode / urlsafe_b64decode (base64.py +
// binascii.c b2a_base64 / a2b_base64). Strings are binary strings (char codes 0..255),
// like Python 2 `str`. Used by the save cipher (game.py:103-118).

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** binascii.c table_a2b_base64: -1 = invalid; '=' maps to 0 (it is "valid" for find_valid). */
const A2B = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) A2B[B64.charCodeAt(i)] = i;
A2B['='.charCodeAt(0)] = 0;

/** Python TypeError raised by base64.b64decode on a binascii.Error. */
export class PyTypeError extends Error {
  constructor(msg: string) {
    super(`TypeError: ${msg}`);
  }
}

function b64encode(s: string): string {
  let out = '';
  let i = 0;
  for (; i + 2 < s.length; i += 3) {
    const n = (s.charCodeAt(i) << 16) | (s.charCodeAt(i + 1) << 8) | s.charCodeAt(i + 2);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = s.length - i;
  if (rest === 1) {
    const n = s.charCodeAt(i) << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rest === 2) {
    const n = (s.charCodeAt(i) << 16) | (s.charCodeAt(i + 1) << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return out;
}

/** base64.urlsafe_b64encode(s): b64encode, then '+/' → '-_'. */
export function urlsafe_b64encode(s: string): string {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 255) throw new Error('urlsafe_b64encode: not a byte string');
  return b64encode(s).replace(/\+/g, '-').replace(/\//g, '_');
}

/** binascii.c binascii_find_valid: the (num+1)-th valid character after position p, or -1. */
function findValid(s: string, p: number, num: number): number {
  let ret = -1;
  while (p < s.length && ret === -1) {
    const c = s.charCodeAt(p);
    const v = A2B[c & 0x7f];
    if (c <= 0x7f && v !== -1) {
      if (num === 0) ret = c;
      num--;
    }
    p++;
  }
  return ret;
}

/** binascii.a2b_base64 (Python 2.7.6): skips invalid characters, stops at a pad sequence. */
function a2b_base64(s: string): string {
  let out = '';
  let leftbits = 0;
  let leftchar = 0;
  let quadPos = 0;
  for (let p = 0; p < s.length; p++) {
    const ch = s.charCodeAt(p);
    if (ch > 0x7f || ch === 0x0d || ch === 0x0a || ch === 0x20) continue;
    if (ch === 0x3d) { // '='
      if (quadPos < 2 || (quadPos === 2 && findValid(s, p + 1, 0) !== 0x3d)) continue;
      // A pad sequence means no more input.
      leftbits = 0;
      break;
    }
    const v = A2B[ch];
    if (v === -1) continue;
    quadPos = (quadPos + 1) & 3;
    leftchar = (leftchar << 6) | v;
    leftbits += 6;
    if (leftbits >= 8) {
      leftbits -= 8;
      out += String.fromCharCode((leftchar >> leftbits) & 0xff);
      leftchar &= (1 << leftbits) - 1;
    }
  }
  if (leftbits !== 0) throw new PyTypeError('Incorrect padding');
  return out;
}

/** base64.urlsafe_b64decode(s): '-_' → '+/', then binascii.a2b_base64 (errors → TypeError). */
export function urlsafe_b64decode(s: string): string {
  return a2b_base64(s.replace(/-/g, '+').replace(/_/g, '/'));
}
