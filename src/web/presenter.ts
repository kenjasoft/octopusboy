// Puts finished 640×480 XRGB frames on the canvas. This is the only path by
// which game pixels reach the page (CLAUDE.md rule 4: putImageData only).
export class Presenter {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly words: Uint32Array;

  constructor(readonly canvas: HTMLCanvasElement) {
    if (canvas.width !== 640 || canvas.height !== 480) throw new Error('the canvas backing store must be 640x480');
    this.ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false })!;
    this.image = this.ctx.createImageData(640, 480);
    this.words = new Uint32Array(this.image.data.buffer);
  }

  /** Show an XRGB frame (0x00RRGGBB words), or black when `src` is null. */
  put(src: Uint32Array | null): void {
    const out = this.words;
    if (src) {
      for (let i = 0; i < src.length; i++) {
        const p = src[i]; // → RGBA bytes = little-endian word 0xAABBGGRR
        out[i] = (0xff000000 | ((p & 0xff) << 16) | (p & 0xff00) | ((p >>> 16) & 0xff)) >>> 0;
      }
    } else {
      out.fill(0xff000000);
    }
    this.ctx.putImageData(this.image, 0, 0);
  }

  /** The canvas pixels as RGB bytes (pygame tostring 'RGB' layout), read back from the canvas. */
  readRGB(): Uint8Array {
    const d = this.ctx.getImageData(0, 0, 640, 480).data;
    const rgb = new Uint8Array(640 * 480 * 3);
    for (let i = 0, o = 0; i < d.length; i += 4, o += 3) {
      rgb[o] = d[i];
      rgb[o + 1] = d[i + 1];
      rgb[o + 2] = d[i + 2];
    }
    return rgb;
  }
}
