// Browser entry point. Phase 2 only paints the black canvas; the runtime
// (gate, input, audio, presenter) comes in Phase 5 (PLAN.md).
const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d');
if (ctx) {
  const img = ctx.createImageData(640, 480);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  ctx.putImageData(img, 0, 0);
}
