/**
 * Turning stored documents into deliverables: a multi-page PDF (original PDF
 * pages are copied as-is, never rasterised), downloads, sharing and printing.
 */
import { db } from '../db/db';
import type { Page } from '../db/types';

export async function toJpegBytes(blob: Blob): Promise<Uint8Array> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const b: Blob = await new Promise((res, rej) => c.toBlob((x) => (x ? res(x) : rej(new Error('encode'))), 'image/jpeg', 0.92));
  return new Uint8Array(await b.arrayBuffer());
}

export async function buildPdf(items: { kind: 'image' | 'pdf'; blob: Blob }[]): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (const it of items) {
    if (it.kind === 'pdf') {
      const src = await PDFDocument.load(await it.blob.arrayBuffer(), { ignoreEncryption: true });
      const copied = await doc.copyPages(src, src.getPageIndices());
      copied.forEach((p) => doc.addPage(p));
      continue;
    }
    const bytes = new Uint8Array(await it.blob.arrayBuffer());
    const img = it.blob.type === 'image/png' ? await doc.embedPng(bytes) : it.blob.type === 'image/jpeg' ? await doc.embedJpg(bytes) : await doc.embedJpg(await toJpegBytes(it.blob));
    // Page keeps the scan's aspect ratio at A4 width (595.28pt).
    const W = 595.28;
    const H = (W * img.height) / img.width;
    const page = doc.addPage([W, H]);
    page.drawImage(img, { x: 0, y: 0, width: W, height: H });
  }
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

export async function invoicePages(invoiceId: string): Promise<Page[]> {
  return (await db.pages.where('invoiceId').equals(invoiceId).toArray()).sort((a, b) => a.order - b.order);
}

export async function invoicePdf(invoiceId: string): Promise<Blob | null> {
  const pages = await invoicePages(invoiceId);
  if (!pages.length) return null;
  // A single original PDF is returned untouched.
  if (pages.length === 1 && pages[0].kind === 'pdf') {
    const f = await db.files.get(pages[0].fileId);
    return f?.blob ?? null;
  }
  const items = [];
  for (const p of pages) {
    const f = await db.files.get(p.fileId);
    if (f) items.push({ kind: p.kind, blob: f.blob });
  }
  return buildPdf(items);
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Uses the system share sheet when it accepts files; returns false otherwise. */
export async function shareBlob(blob: Blob, name: string, title: string): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return true;
    }
  }
  return false;
}

/** Prints a list of page images through a dedicated print-only container. */
export async function printImages(sources: (Blob | string)[]) {
  let root = document.getElementById('print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'print-root';
    document.body.appendChild(root);
  }
  root.innerHTML = '';
  const urls: string[] = [];
  await Promise.all(
    sources.map(
      (s) =>
        new Promise<void>((res) => {
          const img = new Image();
          const url = typeof s === 'string' ? s : URL.createObjectURL(s);
          if (typeof s !== 'string') urls.push(url);
          img.onload = img.onerror = () => res();
          img.src = url;
          root!.appendChild(img);
        }),
    ),
  );
  const cleanup = () => {
    root!.innerHTML = '';
    urls.forEach((u) => URL.revokeObjectURL(u));
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 50);
}

/** Every visible page of an invoice as an image (PDF pages rendered). */
export async function invoicePageImages(invoiceId: string, width = 1654): Promise<Blob[]> {
  const pages = await invoicePages(invoiceId);
  const out: Blob[] = [];
  for (const p of pages) {
    const f = await db.files.get(p.fileId);
    if (!f) continue;
    if (p.kind === 'image') out.push(f.blob);
    else {
      const { loadPdf, renderPdfPage, closePdf } = await import('./pdf');
      const pdf = await loadPdf(f.blob);
      for (let i = 1; i <= pdf.numPages; i++) {
        const c = await renderPdfPage(pdf, i, width);
        out.push(await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.92)));
      }
      await closePdf(pdf);
    }
  }
  return out;
}

export function safeFileName(s: string) {
  return s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').slice(0, 80);
}
