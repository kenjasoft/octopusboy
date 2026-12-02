import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

// OB_ROOT: for bundled scripts that run outside the repo.
export const ROOT = process.env.OB_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONTENT = join(ROOT, 'public', 'content');

export function fixture<T = any>(name: string): T {
  return JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'oracle', name), 'utf8')) as T;
}

export function contentBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(CONTENT, name)));
}

export function sha1(data: Uint8Array | string): string {
  return createHash('sha1').update(data).digest('hex');
}

export function sha16(data: Uint8Array | string): string {
  return sha1(data).slice(0, 16);
}
