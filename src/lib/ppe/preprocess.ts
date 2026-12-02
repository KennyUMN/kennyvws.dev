/** Where a source image sits inside the square model input after an aspect-preserving resize. */
export interface Letterbox {
  size: number;
  scale: number;
  padX: number;
  padY: number;
  width: number;
  height: number;
}

/** Ultralytics pads with grey 114, so the browser feeds the model the same border. */
export const PAD_GREY = 114;

/** Matches Ultralytics `LetterBox` (centered, `round(d - 0.1)` on the leading edge). */
export function letterbox(srcW: number, srcH: number, size: number): Letterbox {
  if (srcW <= 0 || srcH <= 0) throw new Error(`letterbox: image has no area (${srcW}x${srcH})`);
  const scale = Math.min(size / srcW, size / srcH);
  const width = Math.round(srcW * scale);
  const height = Math.round(srcH * scale);
  return {
    size,
    scale,
    width,
    height,
    padX: Math.max(0, Math.round((size - width) / 2 - 0.1)),
    padY: Math.max(0, Math.round((size - height) / 2 - 0.1)),
  };
}

/** RGBA pixels of the letterboxed square to a planar RGB float tensor in [0, 1], shape [1, 3, size, size]. */
export function toCHW(rgba: Uint8ClampedArray, size: number): Float32Array {
  const plane = size * size;
  if (rgba.length !== plane * 4) throw new Error(`toCHW: expected ${plane * 4} bytes, got ${rgba.length}`);
  const out = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    out[i] = rgba[i * 4] / 255;
    out[plane + i] = rgba[i * 4 + 1] / 255;
    out[2 * plane + i] = rgba[i * 4 + 2] / 255;
  }
  return out;
}
