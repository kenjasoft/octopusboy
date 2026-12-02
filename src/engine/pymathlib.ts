// Python 2.7.6 `math` module as the game uses it (FINDINGS.md "C runtime").
// sin/cos come from the oracle table: V8 differs from the native msvcr90 on 25 of
// the 361 inputs the game can make. atan2 models msvcr90's x87 FPATAN (64-bit
// steps, then rounded to a double): V8's fdlibm atan2 differs on ~18% of inputs,
// and one ulp changes int(270 - atan2*180/pi) near a diagonal (a Birdie or Heart chase).
// tests/unit/pymathlib.test.ts checks the oracle hashes.
import { SINCOS, SINCOS64 } from './mathtable.ts';

export const pi = Math.PI;

const DEG_TO_RAD = pi / 180.0; // mathmodule.c: degToRad = Py_MATH_PI / 180.0

/** math.radians(x) = x * degToRad. */
export function radians(x: number): number {
  return x * DEG_TO_RAD;
}

const SIN = new Map<number, number>();
const COS = new Map<number, number>();
for (const [, r, s, c] of SINCOS) {
  SIN.set(r, s);
  COS.set(r, c);
}

/** math.sin for the inputs the game can make (radians(90..450)). Others throw. */
export function sin(x: number): number {
  const v = SIN.get(x);
  if (v === undefined) throw new Error(`math.sin(${x}): input outside the oracle table`);
  return v;
}

/** math.cos for the inputs the game can make (radians(90..450)). Others throw. */
export function cos(x: number): number {
  const v = COS.get(x);
  if (v === undefined) throw new Error(`math.cos(${x}): input outside the oracle table`);
  return v;
}

// ---- double-double helpers (Dekker / Knuth; no FMA needed) ----
type DD = [number, number];
const SPLITTER = 134217729; // 2^27 + 1

function twoSum(a: number, b: number): DD {
  const s = a + b;
  const bb = s - a;
  return [s, (a - (s - bb)) + (b - bb)];
}

function quickTwoSum(a: number, b: number): DD {
  const s = a + b;
  return [s, b - (s - a)];
}

function twoProd(a: number, b: number): DD {
  const p = a * b;
  let t = SPLITTER * a;
  const ah = t - (t - a);
  const al = a - ah;
  t = SPLITTER * b;
  const bh = t - (t - b);
  const bl = b - bh;
  return [p, ((ah * bh - p) + ah * bl + al * bh) + al * bl];
}

function ddAdd(a: DD, b: DD): DD {
  const [s, e] = twoSum(a[0], b[0]);
  return quickTwoSum(s, e + a[1] + b[1]);
}

function ddMul(a: DD, b: DD): DD {
  const [p, e] = twoProd(a[0], b[0]);
  return quickTwoSum(p, e + a[0] * b[1] + a[1] * b[0]);
}

function ddMulD(a: DD, b: number): DD {
  const [p, e] = twoProd(a[0], b);
  return quickTwoSum(p, e + a[1] * b);
}

/** 1/n! as a double-double. */
function invFact(n: number): DD {
  let f = 1;
  for (let i = 2; i <= n; i++) f *= i; // exact for n <= 18
  const hi = 1 / f;
  const [p, e] = twoProd(hi, f);
  return [hi, ((1 - p) - e) / f];
}

// Taylor coefficients (-1)^j / (2j+1)! and (-1)^j / (2j)!, highest first (Horner).
const SIN_C: DD[] = [];
const COS_C: DD[] = [];
for (let j = 6; j >= 0; j--) {
  const c = invFact(2 * j + 1);
  SIN_C.push(j % 2 ? [-c[0], -c[1]] : c);
}
for (let j = 7; j >= 0; j--) {
  const c = invFact(2 * j);
  COS_C.push(j % 2 ? [-c[0], -c[1]] : c);
}

function horner(coef: readonly DD[], z: DD): DD {
  let p: DD = coef[0];
  for (let i = 1; i < coef.length; i++) p = ddAdd(ddMul(p, z), coef[i]);
  return p;
}

/** sin and cos of a double a, |a| <= 3.15, as double-doubles (~2^-104 relative). */
function sinCosDD(a: number): [DD, DD] {
  const t = Math.abs(a);
  const k = Math.round(t * 64);
  const d = t - k / 64; // exact: |d| <= 1/128 and both are multiples of ulp(t)
  const z = twoProd(d, d);
  const sd = ddMulD(horner(SIN_C, z), d);
  const cd = horner(COS_C, z);
  const row = SINCOS64[k];
  const st: DD = [row[0], row[1]];
  const ct: DD = [row[2], row[3]];
  let s = ddAdd(ddMul(st, cd), ddMul(ct, sd));
  const sdn = ddMul(st, sd);
  const c = ddAdd(ddMul(ct, cd), [-sdn[0], -sdn[1]]);
  if (a < 0) s = [-s[0], -s[1]];
  return [s, c];
}

const F64 = new Float64Array(1);
const I64 = new BigInt64Array(F64.buffer);

function nextUp(x: number): number {
  F64[0] = x;
  I64[0] += x >= 0 ? 1n : -1n; // x is finite and non-zero here
  return F64[0];
}

function nextDown(x: number): number {
  F64[0] = x;
  I64[0] += x > 0 ? -1n : 1n;
  return F64[0];
}

function norm(a: number, b: number): DD {
  const s = a + b;
  return [s, b - (s - a)];
}

function ddSub(a: DD, b: DD): DD {
  return ddAdd(a, [-b[0], -b[1]]);
}

/** Round half to even (for k = lo / ulp64). */
function roundHalfEven(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** Round a double-double to a 64-bit significand (x87 extended), ties to even. */
function round64(v: DD): DD {
  const [h, l] = norm(v[0], v[1]);
  const a = Math.abs(h);
  let u = (nextUp(a) - a) / 2048;
  // Below a power of two the grid is twice as fine.
  if (l !== 0 && Math.sign(l) !== Math.sign(h) && a - nextDown(a) < nextUp(a) - a) u = (a - nextDown(a)) / 2048;
  return norm(h, roundHalfEven(l / u) * u);
}

/** Round a double-double to a double (the FSTP to a qword), ties to even. */
function round53(v: DD): number {
  const [h, l] = norm(v[0], v[1]);
  if (l === 0) return h;
  const nb = l > 0 ? nextUp(h) : nextDown(h);
  const half = Math.abs(nb - h) / 2;
  if (Math.abs(l) < half) return h;
  if (Math.abs(l) > half) return nb;
  F64[0] = h;
  return (I64[0] & 1n) === 0n ? h : nb;
}

const PI_DD: DD = [Math.PI, 1.2246467991473532e-16];
const PIH_DD: DD = [Math.PI / 2, 1.2246467991473532e-16 / 2];
const PI64 = round64(PI_DD); // FLDPI: pi rounded to 64 bits
const PIH64: DD = [PI64[0] / 2, PI64[1] / 2];

/** atan2(|y|, x) as a double-double (error ~1e-31), from V8's estimate and the residual. */
function thetaDD(ay: number, x: number): DD {
  const a0 = Math.atan2(ay, x);
  const [s, c] = sinCosDD(a0);
  const yc = ddMulD(c, ay);
  const xs = ddMulD(s, x);
  const n = ddSub(yc, xs);
  const den = x * c[0] + ay * s[0];
  return norm(a0, (n[0] + n[1]) / den);
}

/**
 * math.atan2(y, x) as the native msvcr90 computes it on the oracle (FINDINGS.md
 * "C runtime", "atan2"): x87 FPATAN works with 64-bit significands, and the store to a
 * double rounds again (ties to even). The steps per octant (|t| = atan2(|y|, x)):
 *   x > 0:              round64(t)
 *   x < 0, |y| <= |x|:  round64(pi64 - round64(pi - t))
 *   x < 0, |y| >  |x|:  round64(pi64 - round64(pi/2_64 - (t - pi/2)))
 * with pi64 = FLDPI. t comes from V8's atan2 plus a double-double residual
 * atan((|y| cos a0 - x sin a0) / (x cos a0 + |y| sin a0)).
 * Oracle check (tests/unit/pymathlib.test.ts): equal on all but 142 of 5,000,000
 * inputs; those differ by 1 ulp, each within 1/2048 ulp of a rounding midpoint, where
 * the oracle's emulated FPATAN (Rosetta 2) rounds differently. Every int angle and
 * every chase-path step matches.
 */
export function atan2(y: number, x: number): number {
  const a0 = Math.atan2(y, x);
  // Zeros, infinities, NaN: exact constants (±0, ±pi, ±pi/2, ...), as the CRT returns them.
  if (x === 0 || y === 0 || !Number.isFinite(x) || !Number.isFinite(y) || a0 === 0) return a0;
  const ay = Math.abs(y);
  const ax = Math.abs(x);
  const m = Math.max(ax, ay);
  if (m > 1e150 || m < 1e-150) throw new Error('math.atan2: magnitude outside the modelled range');
  const t = thetaDD(ay, x);
  let ext: DD;
  if (x > 0) ext = round64(t);
  else if (ay <= ax) ext = round64(ddSub(PI64, round64(ddSub(PI_DD, t))));
  else ext = round64(ddSub(PI64, round64(ddSub(PIH64, ddSub(t, PIH_DD)))));
  const r = round53(ext);
  return y < 0 ? -r : r;
}

/** math.fabs(x). */
export function fabs(x: number): number {
  return Math.abs(x);
}

/** math.fmod(x, y) = C fmod (JS `%` on doubles is exact). */
export function fmod(x: number, y: number): number {
  if (y === 0) throw new Error('ValueError: math domain error');
  return x % y;
}
