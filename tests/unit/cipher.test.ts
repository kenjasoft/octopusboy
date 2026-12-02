import { describe, expect, it } from 'vitest';
import { PyTypeError, urlsafe_b64decode, urlsafe_b64encode } from '../../src/engine/pybase64.ts';
import { pyIntOfStr, pyMod, PyValueError } from '../../src/engine/pymath.ts';
import { MemoryStore, textModeRead, textModeWrite } from '../../src/engine/storage.ts';
import { fixture } from '../helpers/fixtures.ts';

// Test-only copies of game.py:103-118 (the Phase 3 port is src/game/game.ts).
function encode(key: string, clear: string): string {
  const enc: string[] = [];
  for (let i = 0; i < clear.length; i++) {
    const keyC = key[pyMod(i, key.length)];
    enc.push(String.fromCharCode(pyMod(clear.charCodeAt(i) + keyC.charCodeAt(0), 256)));
  }
  return urlsafe_b64encode(enc.join(''));
}
function decode(key: string, encIn: string): string {
  const dec: string[] = [];
  const enc = urlsafe_b64decode(encIn);
  for (let i = 0; i < enc.length; i++) {
    const keyC = key[pyMod(i, key.length)];
    dec.push(String.fromCharCode(pyMod(256 + enc.charCodeAt(i) - keyC.charCodeAt(0), 256)));
  }
  return dec.join('');
}

const hexToBin = (h: string) => Buffer.from(h, 'hex').toString('latin1');
const binToHex = (s: string) => Buffer.from(s, 'latin1').toString('hex');

describe('save cipher: base64 + int() vs the exe (cipher.json)', () => {
  const c = fixture('cipher.json');
  it('encode / decode round trips', () => {
    for (const [clearHex, enc, decHex] of c.encode as [string, string, string][]) {
      const clear = hexToBin(clearHex);
      expect(encode(c.key, clear)).toBe(enc);
      expect(binToHex(decode(c.key, enc))).toBe(decHex);
    }
  });
  it('decode + int() of odd file contents (lenient Python 2 base64)', () => {
    for (const [textHex, out] of c.decode as [string, any[]][]) {
      const text = hexToBin(textHex);
      let got: any[];
      try {
        const d = decode(c.key, text);
        try {
          got = ['ok', binToHex(d), pyIntOfStr(d)];
        } catch (e) {
          if (!(e instanceof PyValueError)) throw e;
          got = ['decoded', binToHex(d), 'int: ValueError'];
        }
      } catch (e) {
        if (!(e instanceof PyTypeError)) throw e;
        got = ['error', 'TypeError', e.message.replace(/^TypeError: /, '')];
      }
      expect([textHex, got]).toEqual([textHex, out]);
    }
  });
  it('int() of strings like PyInt_FromString (oracle-checked 2026-12-02, FINDINGS.md "Save file")', () => {
    expect([pyIntOfStr(' 5'), pyIntOfStr('5 '), pyIntOfStr('+7'), pyIntOfStr('-1'), pyIntOfStr('007'), pyIntOfStr('- 5'),
      pyIntOfStr('\t9\n'), pyIntOfStr('\v3\f')]).toEqual([5, 5, 7, -1, 7, -5, 9, 3]);
    for (const bad of ['', 'abc', '\0', '5x', '1 2', '+', '0x10']) expect(() => pyIntOfStr(bad)).toThrow(PyValueError);
  });
});

describe('save file store (storage.ts)', () => {
  it('keeps the exact text; null when the file does not exist', () => {
    const s = new MemoryStore();
    expect(s.read()).toBeNull();
    s.write('lA==');
    expect(s.read()).toBe('lA==');
  });
  it('MSVCRT text mode: CR LF → LF on read, Ctrl-Z ends the data, LF → CR LF on write (oracle-checked)', () => {
    expect(textModeRead('x\r\r\ny')).toBe('x\r\ny');
    expect(textModeRead('lA==\r\n')).toBe('lA==\n');
    expect(textModeRead('lQ==\x1alA==')).toBe('lQ==');
    expect(textModeRead('a\rb')).toBe('a\rb');
    expect(textModeWrite('a\nb')).toBe('a\r\nb');
  });
});
