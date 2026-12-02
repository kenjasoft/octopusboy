// Python 2 arithmetic and formatting. Inputs are JS numbers (ints or doubles).

/** Python 2 `a / b` on ints: floor division. */
export function pyDiv(a: number, b: number): number {
  if (b === 0) throw new Error('ZeroDivisionError: integer division or modulo by zero');
  return Math.floor(a / b) + 0;
}

/** Python `a % b` on ints: the result takes the sign of the divisor. */
export function pyMod(a: number, b: number): number {
  if (b === 0) throw new Error('ZeroDivisionError: integer division or modulo by zero');
  const r = a % b;
  return (r !== 0 && (r < 0) !== (b < 0) ? r + b : r) + 0;
}

/**
 * Python `a % b` on floats (floatobject.c float_rem): mod = fmod(a, b); a non-zero
 * mod with the wrong sign gets b added; a zero mod takes the sign of b.
 * JS `%` on doubles is an exact fmod.
 */
export function pyFmod(a: number, b: number): number {
  if (b === 0) throw new Error('ZeroDivisionError: float modulo');
  let mod = a % b;
  if (mod) {
    if ((b < 0) !== (mod < 0)) mod += b;
  } else {
    mod = b < 0 ? -0 : 0;
  }
  return mod;
}

/** Python `int(x)` / C `PyInt_AsLong` on a float: truncate toward zero. */
export function pyInt(x: number): number {
  return Math.trunc(x) + 0;
}

/** Python `seq[i]`: a negative index counts from the end; out of range raises IndexError. */
export function pyIndex<T>(seq: readonly T[], i: number): T {
  const j = i < 0 ? i + seq.length : i;
  if (j < 0 || j >= seq.length) throw new PyIndexError('list index out of range');
  return seq[j];
}

/** Python 2 `x in range(a, b)` for ints (range() builds a list; `in` compares with ==). */
export function inRange(x: number, a: number, b: number): boolean {
  return Number.isInteger(x) && x >= a && x < b;
}

/** Python IndexError. */
export class PyIndexError extends Error {
  constructor(msg: string) {
    super(`IndexError: ${msg}`);
  }
}

/**
 * Python 2 `fmt % args` for the conversions the game uses: `%d`, `%Nd`, `%0Nd`,
 * `%s`, `%%`. `%d` of a float converts with int() (truncation toward zero), then
 * pads; with the 0 flag the zeros go after the sign (stringobject.c formatint).
 */
export function pyFormat(fmt: string, ...args: (number | string)[]): string {
  let out = '';
  let ai = 0;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c !== '%') {
      out += c;
      continue;
    }
    let j = i + 1;
    if (fmt[j] === '%') {
      out += '%';
      i = j;
      continue;
    }
    let zero = false;
    if (fmt[j] === '0') {
      zero = true;
      j++;
    }
    let width = 0;
    while (fmt[j] >= '0' && fmt[j] <= '9') width = width * 10 + Number(fmt[j++]);
    const conv = fmt[j];
    if (ai >= args.length) throw new Error('TypeError: not enough arguments for format string');
    const a = args[ai++];
    let s: string;
    if (conv === 'd') {
      if (typeof a !== 'number') throw new Error('TypeError: %d format: a number is required');
      const n = pyInt(a);
      const digits = String(Math.abs(n));
      const sign = n < 0 ? '-' : '';
      if (zero) s = sign + digits.padStart(Math.max(0, width - sign.length), '0');
      else s = (sign + digits).padStart(width, ' ');
    } else if (conv === 's') {
      s = String(a).padStart(width, ' ');
    } else {
      throw new Error(`pyFormat: conversion %${conv} is not modelled`);
    }
    out += s;
    i = j;
  }
  if (ai !== args.length) throw new Error('TypeError: not all arguments converted during string formatting');
  return out;
}

/** Python 2.7 `repr(float)` for the values the logs use (shortest round-trip, like JS). */
export function pyFloatRepr(x: number): string {
  if (!Number.isFinite(x)) throw new Error('pyFloatRepr: non-finite values are not modelled');
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e16 || a < 1e-4)) throw new Error('pyFloatRepr: exponent form is not modelled');
  const s = String(x);
  if (Object.is(x, -0)) return '-0.0';
  return Number.isInteger(x) ? `${s}.0` : s;
}

/** Python ValueError. */
export class PyValueError extends Error {
  constructor(msg: string) {
    super(`ValueError: ${msg}`);
  }
}

const isCSpace = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\v' || c === '\f';

/**
 * Python 2.7 `int(s)` of a str (intobject.c PyInt_FromString, base 10): a NUL byte
 * fails; leading C-locale whitespace, an optional sign, then PyOS_strtoul (which skips
 * whitespace again), at least one digit, trailing whitespace, nothing else.
 * Large values become longs in Python; here they stay JS numbers (exact up to 2**53).
 */
export function pyIntOfStr(s: string): number {
  if (s.includes('\0')) throw new PyValueError('null byte in argument for int()');
  let i = 0;
  while (i < s.length && isCSpace(s[i])) i++;
  let sign = 1;
  if (s[i] === '+' || s[i] === '-') {
    if (s[i] === '-') sign = -1;
    i++;
  }
  while (i < s.length && isCSpace(s[i])) i++;
  const start = i;
  while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
  if (i === start) throw new PyValueError(`invalid literal for int() with base 10: ${JSON.stringify(s)}`);
  const digits = s.slice(start, i);
  while (i < s.length && isCSpace(s[i])) i++;
  if (i !== s.length) throw new PyValueError(`invalid literal for int() with base 10: ${JSON.stringify(s)}`);
  return sign * Number(digits) + 0;
}
