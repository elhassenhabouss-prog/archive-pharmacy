import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronLeft, ChevronRight, FileUp, Images, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useSettings } from '../../app/settings';
import { IconButton, cx } from '../../ui/core';
import { useOverlay, BusyOverlay } from '../../ui/overlay';
import { useObjectUrl } from '../../ui/media';
import { importImage, importPdf } from '../../docs/process';
import { PageEditor } from './PageEditor';
import { db } from '../../db/db';
import type { NewPage, PageSlot } from '../../db/repo';
import type { Page } from '../../db/types';

/** One page in an editable list: either already stored or newly captured. */
export interface DraftPage {
  key: string;
  existing?: Page;
  page?: NewPage;
}

export const pageCountOf = (pages: DraftPage[]) => pages.reduce((n, p) => n + (p.page?.pdfPages ?? p.existing?.pdfPages ?? 1), 0);
export const toSlots = (pages: DraftPage[]): PageSlot[] => pages.map((p) => (p.page ? { page: p.page } : { existingId: p.existing!.id }));

let keySeq = 0;
export const draftFromNew = (page: NewPage): DraftPage => ({ key: `n${++keySeq}`, page });
export const draftFromExisting = (existing: Page): DraftPage => ({ key: existing.id, existing });

function DraftThumb({ d }: { d: DraftPage }) {
  const [blob, setBlob] = useState<Blob | null>(d.page?.thumb ?? null);
  useEffect(() => {
    let alive = true;
    if (d.page) setBlob(d.page.thumb);
    else if (d.existing?.thumbId) db.thumbs.get(d.existing.thumbId).then((t) => alive && t && setBlob(t.blob));
    return () => {
      alive = false;
    };
  }, [d]);
  const url = useObjectUrl(blob);
  return url ? <img src={url} alt="" className="h-full w-full object-cover object-top" draggable={false} /> : <div className="h-full w-full bg-surface-2" />;
}

async function blobOf(d: DraftPage): Promise<Blob | null> {
  if (d.page) return d.page.blob;
  if (d.existing) return (await db.files.get(d.existing.fileId))?.blob ?? null;
  return null;
}

/**
 * Attachments for one invoice: capture with the camera, import images or PDFs,
 * reorder, replace, remove, enhance, and preview — before anything is saved.
 */
export function DocumentPanel({ pages, onChange }: { pages: DraftPage[]; onChange: (p: DraftPage[]) => void }) {
  const { t } = useSettings();
  const { toast, confirm } = useOverlay();
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ blob: Blob; name: string; index: number; insert: boolean; enhance: boolean } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const replaceAt = useRef<number | null>(null);

  const put = (index: number, page: NewPage, insert: boolean) => {
    const next = [...pages];
    if (insert) next.splice(index, 0, draftFromNew(page));
    else next[index] = draftFromNew(page);
    onChange(next);
  };

  const onCamera = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const at = replaceAt.current ?? pages.length;
    setEditor({ blob: f, name: f.name || 'scan.jpg', index: at, insert: replaceAt.current === null, enhance: true });
    replaceAt.current = null;
  };

  const onFiles = async (files: FileList | null, kind: 'image' | 'pdf') => {
    if (!files?.length) return;
    const list = [...files];
    const at = replaceAt.current;
    replaceAt.current = null;
    setBusy(t('processing'));
    const added: NewPage[] = [];
    try {
      for (const f of list) {
        try {
          if (kind === 'pdf' || f.type === 'application/pdf') added.push(await importPdf(f, f.name));
          else if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) added.push(await importImage(f, f.name));
          else toast(t('fileUnsupported'), 'error');
        } catch {
          toast(kind === 'pdf' ? t('pdfReadError') : t('fileUnsupported'), 'error');
        }
      }
    } finally {
      setBusy(null);
    }
    if (!added.length) return;
    const next = [...pages];
    if (at !== null) next.splice(at, 1, ...added.map(draftFromNew));
    else next.push(...added.map(draftFromNew));
    onChange(next);
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= pages.length) return;
    const next = [...pages];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const remove = async (i: number) => {
    if (!(await confirm({ title: t('removePage'), danger: true, confirmLabel: t('delete') }))) return;
    onChange(pages.filter((_, k) => k !== i));
  };

  const edit = async (i: number) => {
    const d = pages[i];
    const kind = d.page?.kind ?? d.existing?.kind;
    if (kind !== 'image') return;
    const b = await blobOf(d);
    if (b) setEditor({ blob: b, name: d.page?.name ?? 'page.jpg', index: i, insert: false, enhance: false });
  };

  const replace = (i: number) => {
    replaceAt.current = i;
    galRef.current?.click();
  };

  const inputs = (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onCamera(e.target.files); e.target.value = ''; }} />
      <input ref={galRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { onFiles(e.target.files, 'image'); e.target.value = ''; }} />
      <input ref={pdfRef} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { onFiles(e.target.files, 'pdf'); e.target.value = ''; }} />
    </>
  );

  const sources = [
    { icon: Camera, label: t('camera'), run: () => camRef.current?.click(), primary: true },
    { icon: Images, label: t('gallery'), run: () => galRef.current?.click() },
    { icon: FileUp, label: t('pdf'), run: () => pdfRef.current?.click() },
  ];

  return (
    <div>
      {inputs}
      {pages.length === 0 ? (
        <div className="rounded-[20px] border-2 border-dashed border-line-strong bg-surface p-4">
          <div className="mb-3 text-center">
            <div className="text-[15px] font-semibold">{t('addDocument')}</div>
            <div className="text-[12.5px] text-ink-3">{t('addDocumentHint')}</div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {sources.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={s.run}
                className={cx(
                  'flex h-[84px] flex-col items-center justify-center gap-2 rounded-2xl text-[13px] font-semibold transition-transform active:scale-[0.97]',
                  s.primary ? 'bg-brand text-gold dark:bg-gold dark:text-[#101D2C]' : 'bg-surface-2 text-ink',
                )}
              >
                <s.icon size={24} strokeWidth={1.8} aria-hidden />
                {s.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="scroll-x -mx-4 flex gap-3 px-4 pb-1">
          {pages.map((d, i) => {
            const kind = d.page?.kind ?? d.existing?.kind;
            const n = d.page?.pdfPages ?? d.existing?.pdfPages ?? 1;
            return (
              <div key={d.key} className="w-[136px] shrink-0">
                <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                  <button type="button" onClick={() => setPreview(i)} aria-label={`${t('preview')} ${i + 1}`} className="absolute inset-0 block h-full w-full">
                    <DraftThumb d={d} />
                  </button>
                  <span className="num pointer-events-none absolute start-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#101D2C]/85 px-1.5 text-[11.5px] font-bold text-white">{i + 1}</span>
                  {kind === 'pdf' && <span className="pointer-events-none absolute end-1.5 top-1.5 rounded-md bg-bad px-1.5 py-0.5 text-[10.5px] font-bold text-white">PDF · {n}</span>}
                  {pages.length > 1 && (
                    <div className="absolute inset-x-1.5 bottom-1.5 flex justify-between">
                      <MoveButton icon={ChevronRight} label={t('moveUp')} disabled={i === 0} onClick={() => move(i, -1)} />
                      <MoveButton icon={ChevronLeft} label={t('moveDown')} disabled={i === pages.length - 1} onClick={() => move(i, 1)} />
                    </div>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-center gap-1">
                  {kind === 'image' && <IconButton dense icon={Pencil} label={t('editPage')} size={17} onClick={() => edit(i)} />}
                  <IconButton dense icon={RefreshCw} label={t('replace')} size={17} onClick={() => replace(i)} />
                  <IconButton dense icon={Trash2} label={t('removePage')} size={17} tone="danger" onClick={() => remove(i)} />
                </div>
              </div>
            );
          })}
          <div className="flex w-[104px] shrink-0 flex-col gap-2">
            {sources.map((s) => (
              <button key={s.label} type="button" onClick={s.run} className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-semibold', s.primary ? 'bg-brand text-gold dark:bg-gold dark:text-[#101D2C]' : 'border border-line bg-surface text-ink-2')}>
                {s.primary ? <Plus size={16} aria-hidden /> : <s.icon size={16} aria-hidden />}
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {pages.some((p) => (p.page?.kind ?? p.existing?.kind) === 'pdf') && <p className="mt-2 text-[12px] text-ink-3">{t('pdfKept')}</p>}

      {editor && (
        <PageEditor
          source={editor.blob}
          name={editor.name}
          autoEnhance={editor.enhance}
          onCancel={() => setEditor(null)}
          onDone={(p) => {
            put(editor.index, p, editor.insert);
            setEditor(null);
          }}
        />
      )}
      {preview !== null && pages[preview] && <PagePreview d={pages[preview]} onClose={() => setPreview(null)} />}
      <BusyOverlay text={busy} />
    </div>
  );
}

function PagePreview({ d, onClose }: { d: DraftPage; onClose: () => void }) {
  const { t } = useSettings();
  const [blob, setBlob] = useState<Blob | null>(null);
  const kind = d.page?.kind ?? d.existing?.kind;
  useEffect(() => {
    if (kind === 'image') blobOf(d).then(setBlob);
    else if (d.page?.thumb) setBlob(d.page.thumb);
    else if (d.existing?.thumbId) db.thumbs.get(d.existing.thumbId).then((x) => x && setBlob(x.blob));
  }, [d, kind]);
  const url = useObjectUrl(blob);
  return createPortal(
    <div className="anim-fade fixed inset-0 z-[55] flex flex-col bg-[#060c13]/95" onClick={onClose} role="dialog" aria-modal="true">
      <div className="safe-top flex h-14 items-center justify-end px-2">
        <IconButton icon={X} label={t('close')} tone="onBrand" onClick={onClose} />
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">{url && <img src={url} alt="" className="max-h-full max-w-full rounded-md bg-white object-contain" />}</div>
    </div>,
    document.body,
  );
}

function MoveButton({ icon: Icon, label, disabled, onClick }: { icon: typeof ChevronLeft; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-[#101D2C]/80 text-white shadow-sm backdrop-blur-sm transition-opacity disabled:invisible ltr:[&_svg]:rotate-180"
    >
      <Icon size={18} strokeWidth={2.2} aria-hidden />
    </button>
  );
}
