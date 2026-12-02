import { describe, expect, it } from 'vitest';
import { loadConvertAlpha } from '../../src/engine/image.ts';
import { flip, scale, Surface, toRGB, toRGBA } from '../../src/engine/surface.ts';
import { contentBytes, fixture, sha1, sha16 } from '../helpers/fixtures.ts';

type Img = {
  name: string; w: number; h: number; sha1: string; sha1_scaled: string; sha1_scaled_flip00: string;
  sha1_scaled_flip01: string; sha1_scaled_flip10: string; sha1_scaled_flip11: string; sha1_onscreen: string;
  converted: { flags: number }; scaled_flags: number;
};

// dump_fixtures.py: the display filled with ((x*7+y*3)&255, (x*5+y*11)&255, (x*13+y)&255).
function pattern(): Surface {
  const px = new Uint32Array(640 * 480);
  for (let y = 0; y < 480; y++) for (let x = 0; x < 640; x++) {
    px[y * 640 + x] = (((x * 7 + y * 3) & 255) << 16) | (((x * 5 + y * 11) & 255) << 8) | ((x * 13 + y) & 255);
  }
  return new Surface(640, 480, 'opaque', px);
}

describe('PNG load + convert_alpha + scale + flip + blit vs SDL_image 1.2.6 / pygame 1.9.1 (images.json)', () => {
  const { images } = fixture<{ images: Img[] }>('images.json');
  const pat = pattern();
  it('covers all 226 PNGs', () => expect(images.length).toBe(226));
  for (const im of images) {
    it(im.name, () => {
      const s = loadConvertAlpha(contentBytes(im.name));
      expect([s.w, s.h, s.get_flags()]).toEqual([im.w, im.h, im.converted.flags]);
      expect(sha1(toRGBA(s))).toBe(im.sha1);
      const sc = scale(s, [s.w * 2, s.h * 2]);
      expect(sc.get_flags()).toBe(im.scaled_flags);
      expect(sha1(toRGBA(sc))).toBe(im.sha1_scaled);
      expect(sha1(toRGBA(flip(sc, 0, 0)))).toBe(im.sha1_scaled_flip00);
      expect(sha1(toRGBA(flip(sc, 0, 1)))).toBe(im.sha1_scaled_flip01);
      expect(sha1(toRGBA(flip(sc, 1, 0)))).toBe(im.sha1_scaled_flip10);
      expect(sha1(toRGBA(flip(sc, 1, 1)))).toBe(im.sha1_scaled_flip11);
      const screen = new Surface(640, 480, 'opaque', pat.px.slice());
      screen.blit(sc, [3, 5]);
      screen.blit(sc, [-7, 200]);
      expect(sha16(toRGB(screen))).toBe(im.sha1_onscreen);
    });
  }
});
