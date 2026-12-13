/**
 * Image processing pipeline shared by the worker and the main-thread fallback.
 * Output keeps enough resolution to read every digit (long side ≤ 2800px,
 * JPEG q=0.9, or lossless PNG for black & white).
 */
import { applyFilters, quadSize, warpPerspective, type Img, type Pt, type ScanMode } from './imaging';
import { isFullQuad } from './detect';

export interface EditParams {
  rotation: 0 | 90 | 180 | 270;
  /** normalised corners (TL, TR, BR, BL) in the rotated image; null = whole image */
  quad: Pt[] | null;
  mode: ScanMode;
  brightness: number;
  contrast: number;
  sharpen: boolean;
}

export const DEFAULT_EDIT: EditParams = { rotation: 0, quad: null, mode: 'original', brightness: 0, contrast: 0, sharpen: false };

export interface ProcessResult {
  blob: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

export const MAX_DIM = 2800;
const MAX_SOURCE = 3600;
export const THUMB_W = 360;

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function ctx2d(c: AnyCanvas): Ctx2D {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as Ctx2D | null;
  if (!ctx) throw new Error('canvas-unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

export function canvasToBlob(c: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise((res, rej) => (c as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new Error('encode-failed'))), type, quality));
}

/** Draws the bitmap rotated (multiples of 90°) and scaled by s. */
export function drawRotated(bmp: ImageBitmap, rotation: number, s: number): AnyCanvas {
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const swap = rotation === 90 || rotation === 270;
  const c = makeCanvas(swap ? h : w, swap ? w : h);
  const ctx = ctx2d(c);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  return c;
}

export async function makeThumb(source: CanvasImageSource & { width: number; height: number }): Promise<Blob> {
  const s = Math.min(1, THUMB_W / source.width);
  const c = makeCanvas(Math.max(1, Math.round(source.width * s)), Math.max(1, Math.round(source.height * s)));
  const ctx = ctx2d(c);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source as CanvasImageSource, 0, 0, c.width, c.height);
  return canvasToBlob(c, 'image/jpeg', 0.78);
}

export async function runProcess(blob: Blob, p: EditParams): Promise<ProcessResult> {
  const bmp = await createImageBitmap(blob);
  try {
    const s = Math.min(1, MAX_SOURCE / Math.max(bmp.width, bmp.height));
    let canvas = drawRotated(bmp, p.rotation, s);
    if (!isFullQuad(p.quad)) {
      const ctx = ctx2d(canvas);
      const src = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const q = p.quad!.map((pt) => ({ x: pt.x * (canvas.width - 1), y: pt.y * (canvas.height - 1) }));
      const { w, h } = quadSize(q, MAX_DIM);
      const out = warpPerspective({ data: src.data, width: src.width, height: src.height }, q, w, h);
      canvas = makeCanvas(w, h);
      ctx2d(canvas).putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    } else if (Math.max(canvas.width, canvas.height) > MAX_DIM) {
      const k = MAX_DIM / Math.max(canvas.width, canvas.height);
      const c2 = makeCanvas(Math.round(canvas.width * k), Math.round(canvas.height * k));
      ctx2d(c2).drawImage(canvas as CanvasImageSource, 0, 0, c2.width, c2.height);
      canvas = c2;
    }
    const filtered = p.mode !== 'original' || p.brightness !== 0 || p.contrast !== 0 || p.sharpen;
    if (filtered) {
      const ctx = ctx2d(canvas);
      const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const img: Img = { data: id.data, width: id.width, height: id.height };
      applyFilters(img, p);
      ctx.putImageData(id, 0, 0);
    }
    const out = await canvasToBlob(canvas, p.mode === 'bw' ? 'image/png' : 'image/jpeg', 0.9);
    const thumb = await makeThumb(canvas);
    return { blob: out, thumb, width: canvas.width, height: canvas.height };
  } finally {
    bmp.close();
  }
}
