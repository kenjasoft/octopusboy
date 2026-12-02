// Python builtins and error behaviour the game uses that are not pygame.
import { SystemExit } from '../engine/scheduler.ts';

/** The `sys` module: sys.exit() raises SystemExit. */
export const sys = {
  exit(code: unknown = null): never {
    throw new SystemExit(code);
  },
};

/** Python AttributeError. */
export class PyAttributeError extends Error {
  constructor(msg: string) {
    super(`AttributeError: ${msg}`);
  }
}

/**
 * `obj.name` where Python can raise AttributeError: an attribute the object never
 * set (e.g. `sprite.on_left` on a moving platform, sprites.py:769), or any
 * attribute of None. JS would return undefined and go on.
 */
export function attr<T>(obj: object | null | undefined, name: string): T {
  if (obj === null || obj === undefined) throw new PyAttributeError(`'NoneType' object has no attribute '${name}'`);
  const v = (obj as Record<string, unknown>)[name];
  if (v === undefined) throw new PyAttributeError(`'${obj.constructor.name}' object has no attribute '${name}'`);
  return v as T;
}

/** A value that Python would use as an object: None raises AttributeError on access. */
export function notNone<T>(v: T | null | undefined, name: string): T {
  if (v === null || v === undefined) throw new PyAttributeError(`'NoneType' object has no attribute '${name}'`);
  return v;
}
