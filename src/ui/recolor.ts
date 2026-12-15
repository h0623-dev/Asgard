/**
 * 캐릭터 그림의 팀 색 부분만 다른 색으로 칠한다(Phaser 없이 canvas 2D).
 * 판(src/game/art.ts teamChar)과 로비 마당(src/ui/lobby-yard.ts)이 같이 쓴다.
 */

/**
 * 팀 색 픽셀(원본은 빨강 계열)을 tint 색으로: 가장 밝은 값 hi, 어두운 값 lo 로 lo + (hi-lo)*색/255.
 * 에셋 파이프라인(scripts/boomhill/build_assets.py team_color)과 같은 식이다.
 */
export function recolor(src: HTMLImageElement | HTMLCanvasElement, mask: HTMLImageElement | HTMLCanvasElement, tint: number[]): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(mask, 0, 0);
  const m = ctx.getImageData(0, 0, w, h).data;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const t = m[i] / 255;
    if (!t || !d[i + 3]) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const hi = Math.max(r, g, b);
    const lo = Math.min(r, g, b);
    for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * (1 - t) + (lo + ((hi - lo) * tint[c]) / 255) * t);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
