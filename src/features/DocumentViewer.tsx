import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, FileText, Maximize2, Minus, Plus, X } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { db } from '../db/db';
import type { Page } from '../db/types';
import { useSettings } from '../app/settings';
import { IconButton, cx, useFormat } from '../ui/core';
import { useObjectUrl } from '../ui/media';

interface ViewPage { page: Page; pdfIndex: number }

const pdfCache = new Map<string, Promise<PDFDocumentProxy>>();
async function getPdf(fileId: string) {
  if (!pdfCache.has(fileId)) {
    pdfCache.set(
      fileId,
      (async () => {
        const f = await db.files.get(fileId);
        const { loadPdf } = await import('../docs/pdf');
        return loadPdf(f!.blob);
      })(),
    );
  }
  return pdfCache.get(fileId)!;
}

function PageCanvas({ vp, zoom }: { vp: ViewPage; zoom: number }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const url = useObjectUrl(blob);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    if (vp.page.kind === 'image') {
      setBlob(null);
      db.files.get(vp.page.fileId).then((f) => alive && setBlob(f?.blob ?? null));
    } else {
      (async () => {
        const pdf = await getPdf(vp.page.fileId);
        const { renderPdfPage } = await import('../docs/pdf');
        const width = Math.min(3000, (wrap.current?.clientWidth || 800) * (window.devicePixelRatio || 1) * zoom);
        const c = await renderPdfPage(pdf, vp.pdfIndex, width);
        if (!alive || !canvasRef.current) return;
        canvasRef.current.width = c.width;
        canvasRef.current.height = c.height;
        canvasRef.current.getContext('2d')!.drawImage(c, 0, 0);
        setLoading(false);
      })().catch(() => setLoading(false));
    }
    return () => {
      alive = false;
    };
  }, [vp, zoom]);

  const fit = zoom === 1;
  const media = vp.page.kind === 'image' ? (
    url ? <img src={url} alt="" onLoad={() => setLoading(false)} className={cx('block bg-white shadow-card', fit ? 'max-h-full max-w-full object-contain' : 'mx-auto h-auto w-full')} draggable={false} /> : null
  ) : (
    <canvas ref={canvasRef} className={cx('block bg-white shadow-card', fit ? 'max-h-full max-w-full' : 'mx-auto h-auto w-full')} />
  );
  return (
    <div ref={wrap} className={cx('h-full w-full overscroll-contain', fit ? 'overflow-hidden' : 'overflow-auto')} style={{ touchAction: fit ? 'pan-y' : 'pan-x pan-y' }}>
      {fit ? (
        <div className="flex h-full w-full items-center justify-center p-3">{media}</div>
      ) : (
        <div className="mx-auto p-3" style={{ width: `${zoom * 100}%` }}>
          {media}
        </div>
      )}
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="h-7 w-7 rounded-full border-2 border-gold border-e-transparent" style={{ animation: 'spin .7s linear infinite' }} />
        </div>
      )}
    </div>
  );
}

/** Original documents of an invoice: page navigation, zoom, full screen. */
export function DocumentViewer({ invoiceId, emptyAction }: { invoiceId: string; emptyAction?: React.ReactNode }) {
  const { t } = useSettings();
  const f = useFormat();
  const pages = useLiveQuery(() => db.pages.where('invoiceId').equals(invoiceId).sortBy('order'), [invoiceId]);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  const flat = useMemo<ViewPage[]>(() => (pages ?? []).flatMap((p) => Array.from({ length: p.pdfPages }, (_, i) => ({ page: p, pdfIndex: i + 1 }))), [pages]);
  const cur = flat[Math.min(index, flat.length - 1)];
  const touch = useRef<number | null>(null);

  useEffect(() => {
    setZoom(1);
  }, [index, full]);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false);
      if (e.key === 'ArrowLeft') setIndex((i) => Math.min(flat.length - 1, i + (document.dir === 'rtl' ? 1 : -1)));
      if (e.key === 'ArrowRight') setIndex((i) => Math.max(0, i + (document.dir === 'rtl' ? -1 : 1)));
    };
    document.addEventListener('keydown', onKey);
    document.documentElement.requestFullscreen?.().catch(() => undefined);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
  }, [full, flat.length]);

  if (!pages) return <div className="aspect-[3/4] max-h-[60vh] w-full animate-pulse rounded-2xl bg-surface-2" />;
  if (!flat.length)
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
        <FileText size={30} className="text-ink-3" strokeWidth={1.5} aria-hidden />
        <div className="text-[14px] text-ink-3">{t('noDocument')}</div>
        {emptyAction}
      </div>
    );

  const go = (d: number) => setIndex((i) => Math.max(0, Math.min(flat.length - 1, i + d)));
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => (touch.current = e.touches.length === 1 ? e.touches[0].clientX : null),
    onTouchEnd: (e: React.TouchEvent) => {
      if (touch.current === null || zoom > 1) return;
      const dx = e.changedTouches[0].clientX - touch.current;
      if (Math.abs(dx) > 60) go((dx < 0 ? 1 : -1) * (document.dir === 'rtl' ? -1 : 1));
      touch.current = null;
    },
  };

  const controls = (dark: boolean) => (
    <div className={cx('flex items-center justify-between gap-2', dark ? 'text-white' : '')}>
      <div className="flex items-center">
        <IconButton dense icon={ChevronRight} label={t('moveUp')} disabled={index === 0} onClick={() => go(-1)} tone={dark ? 'onBrand' : 'default'} className="ltr:[&_svg]:rotate-180" />
        <span dir="ltr" className="num min-w-[46px] text-center text-[13.5px] font-semibold">{t('pageOf', { a: f.num(index + 1), b: f.num(flat.length) })}</span>
        <IconButton dense icon={ChevronLeft} label={t('moveDown')} disabled={index >= flat.length - 1} onClick={() => go(1)} tone={dark ? 'onBrand' : 'default'} className="ltr:[&_svg]:rotate-180" />
      </div>
      <div className="flex items-center">
        <IconButton dense icon={Minus} label={t('zoomOut')} disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} tone={dark ? 'onBrand' : 'default'} />
        <span className="num hidden w-10 text-center text-[12.5px] min-[360px]:inline">{Math.round(zoom * 100)}%</span>
        <IconButton dense icon={Plus} label={t('zoomIn')} disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z + 0.5))} tone={dark ? 'onBrand' : 'default'} />
        {!full && <IconButton dense icon={Maximize2} label={t('fullscreen')} onClick={() => setFull(true)} />}
      </div>
    </div>
  );

  return (
    <div>
      <div className="relative h-[min(62vh,560px)] overflow-hidden rounded-2xl border border-line bg-surface-2" onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))} {...swipe}>
        {cur && <PageCanvas key={`${cur.page.id}:${cur.pdfIndex}`} vp={cur} zoom={zoom} />}
      </div>
      <div className="mt-1">{controls(false)}</div>
      {full &&
        createPortal(
          <div className="anim-fade fixed inset-0 z-[55] flex flex-col bg-[#060c13]" role="dialog" aria-modal="true">
            <div className="safe-top flex h-14 shrink-0 items-center justify-end px-2">
              <IconButton icon={X} label={t('close')} tone="onBrand" onClick={() => setFull(false)} />
            </div>
            <div className="relative min-h-0 flex-1" onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))} {...swipe}>
              {cur && <PageCanvas key={`f${cur.page.id}:${cur.pdfIndex}:${zoom}`} vp={cur} zoom={zoom} />}
            </div>
            <div className="safe-bottom shrink-0 px-2 pb-2">{controls(true)}</div>
          </div>,
          document.body,
        )}
    </div>
  );
}
