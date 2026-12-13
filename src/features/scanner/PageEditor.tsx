import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Crop, Maximize, RotateCcw, RotateCw, ScanLine, SlidersHorizontal, X } from 'lucide-react';
import { useSettings } from '../../app/settings';
import { Button, IconButton, Segmented, Toggle, cx } from '../../ui/core';
import { useOverlay } from '../../ui/overlay';
import { DEFAULT_EDIT, ctx2d, drawRotated, makeCanvas, type EditParams } from '../../docs/pipeline';
import { FULL_QUAD, detectDocument, isFullQuad } from '../../docs/detect';
import { applyFilters, quadSize, warpPerspective, type Pt, type ScanMode } from '../../docs/imaging';
import { processImage } from '../../docs/process';
import type { NewPage } from '../../db/repo';

const PREVIEW_MAX = 1400;

function rotateQuad(q: Pt[], dir: 1 | -1): Pt[] {
  if (dir === 1) {
    const f = (p: Pt) => ({ x: 1 - p.y, y: p.x });
    return [f(q[3]), f(q[0]), f(q[1]), f(q[2])];
  }
  const g = (p: Pt) => ({ x: p.y, y: 1 - p.x });
  return [g(q[1]), g(q[2]), g(q[3]), g(q[0])];
}

function detectOn(canvas: HTMLCanvasElement | OffscreenCanvas): Pt[] | null {
  const s = Math.min(1, 360 / Math.max(canvas.width, canvas.height));
  const c = makeCanvas(Math.round(canvas.width * s), Math.round(canvas.height * s));
  const ctx = ctx2d(c);
  ctx.drawImage(canvas as CanvasImageSource, 0, 0, c.width, c.height);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  return detectDocument({ data: id.data, width: id.width, height: id.height });
}

/**
 * Full-screen editor for one page: crop with perspective correction (4 corner
 * handles, optional automatic detection), 90° rotation, colour / grey / black
 * and white modes, brightness, contrast and sharpening. Output is produced at
 * full resolution only when the user applies.
 */
export function PageEditor({ source, name, autoEnhance, onDone, onCancel }: { source: Blob; name: string; autoEnhance?: boolean; onDone: (p: NewPage) => void; onCancel: () => void }) {
  const { t } = useSettings();
  const { toast } = useOverlay();
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [params, setParams] = useState<EditParams>({ ...DEFAULT_EDIT, mode: autoEnhance ? 'color' : 'original' });
  const [quad, setQuad] = useState<Pt[]>(FULL_QUAD);
  const [tab, setTab] = useState<'crop' | 'adjust'>('crop');
  const [busy, setBusy] = useState(false);
  const rotated = useRef<HTMLCanvasElement | OffscreenCanvas | null>(null);
  const cropCanvas = useRef<HTMLCanvasElement>(null);
  const previewCanvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [, force] = useState(0);

  // Downscaled bitmap for interactive editing.
  useEffect(() => {
    let alive = true;
    (async () => {
      const full = await createImageBitmap(source);
      const s = Math.min(1, PREVIEW_MAX / Math.max(full.width, full.height));
      const small = s < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * s), resizeHeight: Math.round(full.height * s), resizeQuality: 'high' }) : full;
      if (s < 1) full.close();
      if (alive) setBmp(small);
    })().catch(() => toast(t('fileUnsupported'), 'error'));
    return () => {
      alive = false;
    };
  }, [source, toast, t]);

  // Redraw rotated preview when rotation changes; auto-detect on first open.
  const first = useRef(true);
  useEffect(() => {
    if (!bmp) return;
    const c = drawRotated(bmp, params.rotation, 1);
    rotated.current = c;
    const view = cropCanvas.current;
    if (view) {
      view.width = c.width;
      view.height = c.height;
      view.getContext('2d')!.drawImage(c as CanvasImageSource, 0, 0);
    }
    if (first.current) {
      first.current = false;
      const q = detectOn(c);
      if (q) setQuad(q);
    }
    force((n) => n + 1);
  }, [bmp, params.rotation]);

  // Live filter preview (main thread, small image).
  useEffect(() => {
    if (tab !== 'adjust' || !rotated.current || !previewCanvas.current) return;
    const id = setTimeout(() => {
      const src = rotated.current!;
      const sctx = ctx2d(src);
      let img = sctx.getImageData(0, 0, src.width, src.height);
      let w = src.width, h = src.height;
      let data = img.data;
      if (!isFullQuad(quad)) {
        const q = quad.map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) }));
        const size = quadSize(q, 1000);
        const out = warpPerspective({ data, width: w, height: h }, q, size.w, size.h);
        data = out.data as Uint8ClampedArray<ArrayBuffer>;
        w = size.w;
        h = size.h;
      }
      const pimg = { data, width: w, height: h };
      applyFilters(pimg, params);
      img = new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h);
      const pc = previewCanvas.current!;
      pc.width = w;
      pc.height = h;
      pc.getContext('2d')!.putImageData(img, 0, 0);
    }, 90);
    return () => clearTimeout(id);
  }, [tab, quad, params]);

  useEffect(() => () => bmp?.close(), [bmp]);

  const rotate = (dir: 1 | -1) => {
    setParams((p) => ({ ...p, rotation: (((p.rotation + dir * 90) % 360) + 360) % 360 as EditParams['rotation'] }));
    setQuad((q) => rotateQuad(q, dir));
  };

  const autoDetect = () => {
    if (!rotated.current) return;
    const q = detectOn(rotated.current);
    if (q) setQuad(q);
    else toast(t('autoDetectFail'), 'warn');
  };

  const onPointer = useCallback(
    (e: React.PointerEvent) => {
      if (drag === null || !cropCanvas.current) return;
      const r = cropCanvas.current.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      setQuad((q) => q.map((p, i) => (i === drag ? { x, y } : p)));
    },
    [drag],
  );

  const apply = async () => {
    setBusy(true);
    try {
      const r = await processImage(source, { ...params, quad: isFullQuad(quad) ? null : quad });
      onDone({ kind: 'image', blob: r.blob, thumb: r.thumb, width: r.width, height: r.height, pdfPages: 1, name });
    } catch {
      toast(t('fileUnsupported'), 'error');
      setBusy(false);
    }
  };

  const modes: { value: ScanMode; label: string }[] = [
    { value: 'original', label: t('modeOriginal') },
    { value: 'color', label: t('modeColor') },
    { value: 'gray', label: t('modeGray') },
    { value: 'bw', label: t('modeBw') },
  ];

  const cw = cropCanvas.current?.getBoundingClientRect();
  return createPortal(
    <div className="anim-fade fixed inset-0 z-[55] flex flex-col bg-[#0A131D] text-[#F1EEE7]" role="dialog" aria-modal="true" aria-label={t('editPage')}>
      <div className="safe-top flex h-14 shrink-0 items-center gap-2 px-2">
        <IconButton icon={X} label={t('cancel')} tone="onBrand" onClick={onCancel} />
        <h2 className="flex-1 text-[16px] font-semibold">{t('editPage')}</h2>
        <Button variant="gold" size="sm" icon={Check} loading={busy} onClick={apply} className="me-1 h-10 px-4">
          {t('apply')}
        </Button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-6 py-4">
        {!bmp && <span className="h-7 w-7 rounded-full border-2 border-[#D4BB88] border-e-transparent" style={{ animation: 'spin .7s linear infinite' }} />}
        <div ref={box} className={cx('relative max-h-full max-w-full', tab !== 'crop' && 'hidden')} onPointerMove={onPointer} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)} style={{ touchAction: 'none' }}>
          <canvas ref={cropCanvas} className="block max-h-[calc(100dvh-260px)] max-w-full select-none" style={{ objectFit: 'contain' }} />
          {bmp && cw && (
            <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
              <defs>
                <mask id="quad-mask">
                  <rect width="100" height="100" fill="white" />
                  <polygon points={quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')} fill="black" />
                </mask>
              </defs>
              <rect width="100" height="100" fill="rgba(5,10,16,.55)" mask="url(#quad-mask)" />
              <polygon points={quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')} fill="none" stroke="#D4BB88" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          {bmp &&
            quad.map((p, i) => (
              <button
                key={i}
                type="button"
                aria-label={`corner ${i + 1}`}
                onPointerDown={(e) => {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDrag(i);
                }}
                className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, touchAction: 'none' }}
              >
                <span className={cx('h-6 w-6 rounded-full border-[3px] border-[#D4BB88] bg-[#101D2C]/70 shadow-lg transition-transform', drag === i && 'scale-125')} />
              </button>
            ))}
        </div>
        <canvas ref={previewCanvas} className={cx('block max-h-[calc(100dvh-300px)] max-w-full rounded-md bg-white shadow-2xl', tab !== 'adjust' && 'hidden')} />
      </div>

      <div className="safe-bottom shrink-0 border-t border-white/10 bg-[#101D2C] px-4 pb-3 pt-3">
        <div className="mx-auto max-w-lg">
          <div className="mb-3 flex gap-1 rounded-xl bg-white/5 p-1">
            {(['crop', 'adjust'] as const).map((k) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cx('flex h-10 flex-1 items-center justify-center gap-2 rounded-lg text-[13.5px] font-semibold transition-colors', tab === k ? 'bg-[#D4BB88] text-[#101D2C]' : 'text-white/70')}>
                {k === 'crop' ? <Crop size={17} aria-hidden /> : <SlidersHorizontal size={17} aria-hidden />}
                {k === 'crop' ? t('crop') : t('enhance')}
              </button>
            ))}
          </div>
          {tab === 'crop' ? (
            <>
              <p className="mb-2.5 text-center text-[12.5px] text-white/55">{t('dragCorners')}</p>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { icon: RotateCcw, label: t('rotateLeft'), run: () => rotate(-1) },
                  { icon: RotateCw, label: t('rotateRight'), run: () => rotate(1) },
                  { icon: ScanLine, label: t('autoDetect'), run: autoDetect },
                  { icon: Maximize, label: t('resetCrop'), run: () => setQuad(FULL_QUAD) },
                ].map((b) => (
                  <button key={b.label} type="button" onClick={b.run} className="flex flex-col items-center gap-1 rounded-xl py-2 text-[11.5px] font-medium text-white/80 hover:bg-white/5">
                    <b.icon size={21} aria-hidden />
                    {b.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="[&_[role=tablist]]:bg-white/5 [&_[aria-selected=false]]:text-white/60 [&_[aria-selected=true]]:bg-[#1C3549] [&_[aria-selected=true]]:text-white">
                <Segmented value={params.mode} onChange={(mode) => setParams((p) => ({ ...p, mode }))} options={modes} size="sm" />
              </div>
              {(['brightness', 'contrast'] as const).map((k) => (
                <label key={k} className="flex items-center gap-3 text-[13px]">
                  <span className="w-20 shrink-0 text-white/70">{t(k)}</span>
                  <input type="range" min={-60} max={60} step={1} value={params[k]} onChange={(e) => setParams((p) => ({ ...p, [k]: Number(e.target.value) }))} className="flex-1 accent-[#D4BB88]" />
                  <span className="num w-8 text-end text-white/60">{params[k]}</span>
                </label>
              ))}
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-white/70">{t('sharpen')}</span>
                <Toggle checked={params.sharpen} onChange={(v) => setParams((p) => ({ ...p, sharpen: v }))} label={t('sharpen')} disabled={params.mode === 'bw'} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
