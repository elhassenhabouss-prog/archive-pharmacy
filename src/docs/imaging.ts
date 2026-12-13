/**
 * Pure, dependency-free image operations on RGBA pixel buffers. They run in a
 * Web Worker when available (see process.worker.ts) and on the main thread
 * otherwise. Nothing leaves the device.
 */
export interface Img {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface Pt {
  x: number;
  y: number;
}

/** Solves the 3×3 homography H mapping each src[i] → dst[i] (4 points). */
export function homography(src: Pt[], dst: Pt[]): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // Gaussian elimination with partial pivoting on the 8×9 augmented matrix.
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    if (Math.abs(d) < 1e-12) throw new Error('degenerate quad');
    for (let k = c; k < 9; k++) A[c][k] /= d;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const m = A[r][c];
      if (m) for (let k = c; k < 9; k++) A[r][k] -= m * A[c][k];
    }
  }
  return [A[0][8], A[1][8], A[2][8], A[3][8], A[4][8], A[5][8], A[6][8], A[7][8], 1];
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Output size of a rectified quad (TL, TR, BR, BL), capped at maxDim. */
export function quadSize(q: Pt[], maxDim: number) {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const s = Math.min(1, maxDim / Math.max(w, h));
  w = Math.max(1, Math.round(w * s));
  h = Math.max(1, Math.round(h * s));
  return { w, h };
}

/** Perspective-corrects the quad (TL, TR, BR, BL in src pixels) into a w×h rectangle. */
export function warpPerspective(src: Img, quad: Pt[], w: number, h: number): Img {
  // Map destination → source so every output pixel is sampled exactly once.
  const H = homography([{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }], quad);
  const out = new Uint8ClampedArray(w * h * 4);
  const sw = src.width, sh = src.height, sd = src.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const den = H[6] * x + H[7] * y + 1;
      let sx = (H[0] * x + H[1] * y + H[2]) / den;
      let sy = (H[3] * x + H[4] * y + H[5]) / den;
      if (sx < 0) sx = 0; else if (sx > sw - 1) sx = sw - 1;
      if (sy < 0) sy = 0; else if (sy > sh - 1) sy = sh - 1;
      const x0 = sx | 0, y0 = sy | 0;
      const x1 = x0 + 1 < sw ? x0 + 1 : x0, y1 = y0 + 1 < sh ? y0 + 1 : y0;
      const fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * fx;
        const bot = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * fx;
        out[o + c] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

export function luminance(r: number, g: number, b: number) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Stretches tones so paper becomes white and ink becomes dark (colour kept). */
export function autoLevels(img: Img, clip = 0.01) {
  const hist = new Uint32Array(256);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) hist[luminance(d[i], d[i + 1], d[i + 2]) | 0]++;
  const total = img.width * img.height;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) if ((acc += hist[lo]) > total * clip) break;
  acc = 0;
  for (; hi > 0; hi--) if ((acc += hist[hi]) > total * clip * 4) break;
  if (hi - lo < 30) return;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = ((v - lo) * 255) / (hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
}

export function toGray(img: Img) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = luminance(d[i], d[i + 1], d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = l;
  }
}

/**
 * Bradley adaptive threshold: each pixel is compared to the mean of its
 * neighbourhood (integral image), which survives shadows and uneven light.
 */
export function adaptiveThreshold(img: Img, t = 0.13) {
  const { width: w, height: h, data: d } = img;
  const s = Math.max(8, Math.round(Math.max(w, h) / 22)) | 1;
  const half = s >> 1;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      row += luminance(d[i], d[i + 1], d[i + 2]);
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - half), y2 = Math.min(h - 1, y + half);
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - half), x2 = Math.min(w - 1, x + half);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum = integral[(y2 + 1) * (w + 1) + x2 + 1] - integral[y1 * (w + 1) + x2 + 1] - integral[(y2 + 1) * (w + 1) + x1] + integral[y1 * (w + 1) + x1];
      const i = (y * w + x) * 4;
      const v = luminance(d[i], d[i + 1], d[i + 2]) * count <= sum * (1 - t) ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
}

/** brightness and contrast in −100…100 */
export function brightnessContrast(img: Img, brightness: number, contrast: number) {
  if (!brightness && !contrast) return;
  const c = (259 * (contrast * 1.275 + 255)) / (255 * (259 - contrast * 1.275));
  const b = brightness * 1.5;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = c * (v - 128) + 128 + b;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
}

/** Unsharp mask with a 3×3 box blur. */
export function sharpen(img: Img, amount = 0.7) {
  const { width: w, height: h, data: d } = img;
  const src = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy) * w + x + dx) * 4 + c];
        d[o + c] = src[o + c] + amount * (src[o + c] - s / 9);
      }
    }
  }
}

export type ScanMode = 'original' | 'color' | 'gray' | 'bw';

export function applyFilters(img: Img, p: { mode: ScanMode; brightness: number; contrast: number; sharpen: boolean }) {
  if (p.mode === 'color') autoLevels(img);
  if (p.mode === 'gray') {
    toGray(img);
    autoLevels(img);
  }
  brightnessContrast(img, p.brightness, p.contrast);
  if (p.sharpen && p.mode !== 'bw') sharpen(img);
  if (p.mode === 'bw') adaptiveThreshold(img);
}
