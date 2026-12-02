// content/sav.sav in the browser (PLAN.md Phase 5 "Save"): localStorage key
// `octopusboy-sav` holds the exact file text; on storage errors the text stays in memory.
import type { SaveStore } from '../engine/storage.ts';

export const SAVE_KEY = 'octopusboy-sav';

export class LocalSaveStore implements SaveStore {
  private mem: string | null = null;
  private useMem = false;

  read(): string | null {
    if (!this.useMem) {
      try {
        return localStorage.getItem(SAVE_KEY);
      } catch {
        this.useMem = true;
      }
    }
    return this.mem;
  }

  write(text: string): void {
    this.mem = text;
    if (this.useMem) return;
    try {
      localStorage.setItem(SAVE_KEY, text);
    } catch {
      this.useMem = true;
    }
  }
}
