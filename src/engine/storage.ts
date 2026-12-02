// The save file content/sav.sav (FINDINGS.md "Save file"). The engine keeps the
// exact file text; the browser runtime (Phase 5) backs it with localStorage.
// No DOM access here.

export interface SaveStore {
  /** The file bytes as a binary string (char codes 0..255), or null when the file does not exist. */
  read(): string | null;
  /** open(path, "w").write(text): replaces the whole file. */
  write(text: string): void;
}

/** In-memory store (Node tests, headless runner, and the browser fallback). */
export class MemoryStore implements SaveStore {
  constructor(private text: string | null = null) {}
  read(): string | null {
    return this.text;
  }
  write(text: string): void {
    this.text = text;
  }
}

/**
 * `open(path).read()` in Python 2.7 on Windows: MSVCRT text mode. CR LF becomes LF
 * and a Ctrl-Z (0x1A) ends the data. A missing file raises IOError (here: null).
 */
export function textModeRead(raw: string): string {
  const z = raw.indexOf('\x1a');
  const s = z >= 0 ? raw.slice(0, z) : raw;
  return s.replace(/\r\n/g, '\n');
}

/**
 * `open(path, "w").write(text)` on Windows: LF becomes CR LF in the file.
 * (The game only writes base64 text, which has no LF.)
 */
export function textModeWrite(text: string): string {
  return text.replace(/\n/g, '\r\n');
}
