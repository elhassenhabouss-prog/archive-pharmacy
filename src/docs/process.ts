import { makeThumb, runProcess, type EditParams, type ProcessResult } from './pipeline';
import type { NewPage } from '../db/repo';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (r: ProcessResult) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  try {
    worker = new Worker(new URL('./process.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const { id, result, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (error) p.reject(new Error(error));
      else p.resolve(result);
    };
    worker.onerror = () => {
      for (const p of pending.values()) p.reject(new Error('worker-failed'));
      pending.clear();
      worker = null;
    };
    return worker;
  } catch {
    return null;
  }
}

/** Processes an image off the main thread when possible, otherwise inline. */
export async function processImage(blob: Blob, params: EditParams): Promise<ProcessResult> {
  const w = getWorker();
  if (w) {
    try {
      return await new Promise<ProcessResult>((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        w.postMessage({ id, blob, params });
      });
    } catch {
      /* fall through to main thread */
    }
  }
  return runProcess(blob, params);
}

/** Imports a camera/gallery image as-is (orientation fixed, size capped). */
export async function importImage(file: Blob, name: string): Promise<NewPage> {
  const r = await processImage(file, { rotation: 0, quad: null, mode: 'original', brightness: 0, contrast: 0, sharpen: false });
  return { kind: 'image', blob: r.blob, thumb: r.thumb, width: r.width, height: r.height, pdfPages: 1, name };
}

/** Imports a PDF untouched; only a first-page thumbnail is generated. */
export async function importPdf(file: Blob, name: string): Promise<NewPage> {
  const { pdfInfo } = await import('./pdf');
  const info = await pdfInfo(file);
  return { kind: 'pdf', blob: file.type ? file : new Blob([file], { type: 'application/pdf' }), thumb: info.thumb, width: info.width, height: info.height, pdfPages: info.pages, name };
}

export async function imageThumb(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  try {
    return await makeThumb(bmp);
  } finally {
    bmp.close();
  }
}

/** Small image for receipts/logos (long side ≤ max). */
export async function compressImage(blob: Blob, max = 1600, quality = 0.85): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  try {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', quality));
  } finally {
    bmp.close();
  }
}
