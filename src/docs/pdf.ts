/** pdf.js is loaded only when a PDF is actually viewed or imported. */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { makeThumb } from './pipeline';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const base = new URL('./pdfjs/', document.baseURI).href;

const tasks = new WeakMap<PDFDocumentProxy, { destroy(): Promise<void> }>();

export async function loadPdf(blob: Blob): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(await blob.arrayBuffer());
  const task = pdfjs.getDocument({
    data,
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/',
  });
  const pdf = await task.promise;
  tasks.set(pdf, task);
  return pdf;
}

/** Releases the document and its worker resources. */
export async function closePdf(pdf: PDFDocumentProxy) {
  await tasks.get(pdf)?.destroy();
}

export async function renderPdfPage(pdf: PDFDocumentProxy, pageNo: number, targetWidth: number): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNo);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = targetWidth / vp1.width;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport, background: '#ffffff' }).promise;
  page.cleanup();
  return canvas;
}

export async function pdfInfo(blob: Blob) {
  const pdf = await loadPdf(blob);
  try {
    const first = await renderPdfPage(pdf, 1, 720);
    const thumb = await makeThumb(first);
    const vp = (await pdf.getPage(1)).getViewport({ scale: 1 });
    return { pages: pdf.numPages, thumb, width: Math.round(vp.width), height: Math.round(vp.height) };
  } finally {
    await closePdf(pdf);
  }
}
