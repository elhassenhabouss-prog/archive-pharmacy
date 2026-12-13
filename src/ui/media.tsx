import { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { db } from '../db/db';
import { cx } from './core';

export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** Becomes true once the element scrolls near the viewport (then stays true). */
export function useInView<T extends Element>(rootMargin = '300px') {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    }, { rootMargin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen, rootMargin]);
  return [ref, seen] as const;
}

/** Lazily loads a small stored thumbnail — never the original document. */
export function Thumb({ thumbId, className, alt = '' }: { thumbId: string | null; className?: string; alt?: string }) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let alive = true;
    if (inView && thumbId) db.thumbs.get(thumbId).then((t) => alive && setBlob(t?.blob ?? null));
    return () => {
      alive = false;
    };
  }, [inView, thumbId]);
  const url = useObjectUrl(blob);
  return (
    <div ref={ref} className={cx('relative overflow-hidden bg-surface-2', className)}>
      {url ? (
        <img src={url} alt={alt} className="anim-fade h-full w-full object-cover object-top" draggable={false} />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-ink-3/70">
          <FileText size={22} strokeWidth={1.5} aria-hidden />
        </div>
      )}
    </div>
  );
}

export function useStoredFile(fileId: string | null | undefined) {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let alive = true;
    if (fileId) db.files.get(fileId).then((f) => alive && setBlob(f?.blob ?? null));
    else setBlob(null);
    return () => {
      alive = false;
    };
  }, [fileId]);
  return blob;
}

const PALETTE = ['#1C3549', '#2B4A63', '#3D5A50', '#5B4A6B', '#6B4E3D', '#3E5470'];

export function CompanyAvatar({ name, logoFileId, size = 44, className }: { name: string; logoFileId?: string | null; size?: number; className?: string }) {
  const blob = useStoredFile(logoFileId);
  const url = useObjectUrl(blob);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <div
      className={cx('flex shrink-0 items-center justify-center overflow-hidden rounded-[30%] font-semibold text-[#F8F7F4]', className)}
      style={{ width: size, height: size, background: url ? 'var(--surface-2)' : PALETTE[h % PALETTE.length], fontSize: size * 0.36 }}
      aria-hidden
    >
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : initials || '•'}
    </div>
  );
}
