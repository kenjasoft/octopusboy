// pygame 1.9.1 Rect (refsrc/pygame-1.9.1release/src/rect.c). Fields are C ints.
// Every value written goes through `toInt` (IntFromObj: truncation toward zero).
import { pyInt } from './pymath.ts';

const toInt = (v: number): number => pyInt(v);
const half = (v: number): number => v >> 1; // rect.c centerx/centery use `w >> 1`
const cdiv2 = (v: number): number => Math.trunc(v / 2) + 0; // C `/ 2`

export class Rect {
  private _x: number;
  private _y: number;
  private _w: number;
  private _h: number;

  constructor(x: number, y: number, w: number, h: number) {
    this._x = toInt(x);
    this._y = toInt(y);
    this._w = toInt(w);
    this._h = toInt(h);
  }

  get x(): number { return this._x; }
  set x(v: number) { this._x = toInt(v); }
  get y(): number { return this._y; }
  set y(v: number) { this._y = toInt(v); }
  get w(): number { return this._w; }
  set w(v: number) { this._w = toInt(v); }
  get h(): number { return this._h; }
  set h(v: number) { this._h = toInt(v); }

  copy(): Rect {
    return new Rect(this.x, this.y, this.w, this.h);
  }

  get left(): number { return this.x; }
  set left(v: number) { this.x = toInt(v); }
  get top(): number { return this.y; }
  set top(v: number) { this.y = toInt(v); }
  get right(): number { return this.x + this.w; }
  set right(v: number) { this.x = toInt(v) - this.w; }
  get bottom(): number { return this.y + this.h; }
  set bottom(v: number) { this.y = toInt(v) - this.h; }
  get centerx(): number { return this.x + half(this.w); }
  set centerx(v: number) { this.x = toInt(v) - half(this.w); }
  get centery(): number { return this.y + half(this.h); }
  set centery(v: number) { this.y = toInt(v) - half(this.h); }
  get width(): number { return this.w; }
  get height(): number { return this.h; }

  get center(): [number, number] { return [this.centerx, this.centery]; }
  set center(v: readonly [number, number]) {
    // rect.c rect_setcenter: both values are converted before either is stored.
    const a = toInt(v[0]);
    const b = toInt(v[1]);
    this.x = a - half(this.w);
    this.y = b - half(this.h);
  }
  get topleft(): [number, number] { return [this.x, this.y]; }
  set topleft(v: readonly [number, number]) {
    const a = toInt(v[0]);
    const b = toInt(v[1]);
    this.x = a;
    this.y = b;
  }
  get topright(): [number, number] { return [this.x + this.w, this.y]; }
  set topright(v: readonly [number, number]) {
    const a = toInt(v[0]);
    const b = toInt(v[1]);
    this.x = a - this.w;
    this.y = b;
  }
  get bottomleft(): [number, number] { return [this.x, this.y + this.h]; }
  set bottomleft(v: readonly [number, number]) {
    const a = toInt(v[0]);
    const b = toInt(v[1]);
    this.x = a;
    this.y = b - this.h;
  }
  get bottomright(): [number, number] { return [this.x + this.w, this.y + this.h]; }
  set bottomright(v: readonly [number, number]) {
    const a = toInt(v[0]);
    const b = toInt(v[1]);
    this.x = a - this.w;
    this.y = b - this.h;
  }
  get size(): [number, number] { return [this.w, this.h]; }
  set size(v: readonly [number, number]) {
    const a = toInt(v[0]);
    const b = toInt(v[1]);
    this.w = a;
    this.h = b;
  }

  /** `rect[i]` indexing (sprites.py:76). */
  at(i: number): number {
    return [this.x, this.y, this.w, this.h][i];
  }

  /** rect.c:205-215 — TwoIntsFromObj truncates each value. */
  move_ip(dx: number, dy: number): void {
    const a = toInt(dx);
    const b = toInt(dy);
    this.x += a;
    this.y += b;
  }

  /** rect.c:193-201 — a new Rect moved by the truncated offsets. */
  move(dx: number, dy: number): Rect {
    return new Rect(this.x + toInt(dx), this.y + toInt(dy), this.w, this.h);
  }

  /** rect.c:374-387 — half-open; the point is truncated (TwoIntsFromObj). */
  collidepoint(p: readonly [number, number]): boolean {
    const x = toInt(p[0]);
    const y = toInt(p[1]);
    return x >= this.x && x < this.x + this.w && y >= this.y && y < this.y + this.h;
  }

  /** rect.c:165-171 DoRectsIntersect (half-open). */
  colliderect(o: Rect): boolean {
    const A = this;
    const B = o;
    return ((A.x >= B.x && A.x < B.x + B.w) || (B.x >= A.x && B.x < A.x + A.w)) &&
      ((A.y >= B.y && A.y < B.y + B.h) || (B.y >= A.y && B.y < A.y + A.h));
  }

  /** rect.c:711-745. */
  clamp_ip(a: Rect): void {
    let x: number;
    let y: number;
    if (this.w >= a.w) x = a.x + cdiv2(a.w) - cdiv2(this.w);
    else if (this.x < a.x) x = a.x;
    else if (this.x + this.w > a.x + a.w) x = a.x + a.w - this.w;
    else x = this.x;

    if (this.h >= a.h) y = a.y + cdiv2(a.h) - cdiv2(this.h);
    else if (this.y < a.y) y = a.y;
    else if (this.y + this.h > a.y + a.h) y = a.y + a.h - this.h;
    else y = this.y;

    this.x = x;
    this.y = y;
  }
}
