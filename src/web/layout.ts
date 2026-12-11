// Sizes the canvas to fill the window with whole-number pixel scaling.
// Every game pixel becomes n × n device pixels, so all pixels have the same
// size at any display scaling (100 %, 125 %, 150 %, Retina). A window smaller
// than 640 × 480 device pixels gets a smaller, non-integer scale instead.
//
// The canvas keeps its 640 × 480 CSS size and gets a CSS transform. Chrome
// rounds a fractional CSS width (such as 1280 / 1.5 = 853.333 px) to the wrong
// device width (1279 or 1281), which gives one game column a different width.
// A transform maps the canvas to exact device pixels.

export function fitScreen(canvas: HTMLCanvasElement, hint: HTMLElement): void {
  const dpr = window.devicePixelRatio || 1;
  const W = window.innerWidth;
  const H = window.innerHeight;
  // Do the math in whole device pixels. The epsilon stops a float error such as
  // 1535.99999 from becoming 1535.
  const dW = Math.floor(W * dpr + 1e-6);
  const dH = Math.floor(H * dpr + 1e-6);
  const n = Math.floor(Math.min(dW / 640, dH / 480));
  let scale: number;
  let left: number;
  let top: number;
  if (n >= 1) {
    scale = n / dpr;
    // Put the top-left corner on a whole device pixel.
    left = Math.floor((dW - 640 * n) / 2) / dpr;
    top = Math.floor((dH - 480 * n) / 2) / dpr;
  } else {
    scale = Math.min(W / 640, H / 480);
    left = (W - 640 * scale) / 2;
    top = (H - 480 * scale) / 2;
  }
  canvas.style.transform = `matrix(${scale}, 0, 0, ${scale}, ${left}, ${top})`;
  // The hint sits over the middle of the canvas, which is black while the hint shows.
  const w = 640 * scale;
  const h = 480 * scale;
  Object.assign(hint.style, { left: `${left}px`, width: `${w}px`, top: `${top + h / 2}px`, fontSize: `${Math.max(12, Math.round((14 * w) / 640))}px` });
}

/** Call `cb` now and whenever the window size or the display scaling changes. */
export function watchLayout(cb: () => void): void {
  // A scaling change (a move to another monitor, browser zoom) does not always
  // fire a resize or media-query event, so each animation frame also checks it.
  let dpr = window.devicePixelRatio;
  const check = (): void => {
    if (window.devicePixelRatio !== dpr) {
      dpr = window.devicePixelRatio;
      cb();
    }
    requestAnimationFrame(check);
  };
  window.addEventListener('resize', cb);
  requestAnimationFrame(check);
  cb();
}
