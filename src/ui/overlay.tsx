import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { Button, IconButton, cx } from './core';
import { useSettings } from '../app/settings';

/* ── Sheet: bottom sheet on phones, centered dialog on larger screens ── */

export function Sheet({ open, onClose, title, children, footer, size = 'md', dismissible = true }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' | 'full'; dismissible?: boolean }) {
  const { t } = useSettings();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismissible && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    setTimeout(() => panel.current?.querySelector<HTMLElement>('[autofocus],input,select,textarea,button')?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose, dismissible]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="anim-fade absolute inset-0 bg-[#060c13]/55 backdrop-blur-[2px]" onClick={() => dismissible && onClose()} />
      <div
        ref={panel}
        className={cx(
          'anim-sheet relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[26px] bg-surface shadow-pop sm:rounded-[22px]',
          size === 'lg' ? 'sm:max-w-2xl' : size === 'full' ? 'h-[92dvh] sm:max-w-3xl' : 'sm:max-w-lg',
        )}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" />
        {title !== undefined && (
          <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-3 sm:pt-4">
            <h2 className="text-[17px] font-semibold">{title}</h2>
            {dismissible && <IconButton icon={X} label={t('close')} onClick={onClose} className="-me-2" />}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="safe-bottom shrink-0 border-t border-line bg-surface px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ── Confirm dialog (promise based) ── */

interface ConfirmOpts {
  title: string;
  text?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}
type ConfirmFn = (o: ConfirmOpts) => Promise<boolean>;

/* ── Toasts ── */

type ToastTone = 'ok' | 'error' | 'info' | 'warn';
interface ToastItem { id: number; tone: ToastTone; text: string; action?: { label: string; run: () => void } }
type ToastFn = (text: string, tone?: ToastTone, action?: ToastItem['action']) => void;

const OverlayCtx = createContext<{ confirm: ConfirmFn; toast: ToastFn } | null>(null);

export function OverlayProvider({ children }: { children: ReactNode }) {
  const { t } = useSettings();
  const [dialog, setDialog] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const confirm = useCallback<ConfirmFn>((o) => new Promise((resolve) => setDialog({ ...o, resolve })), []);
  const toast = useCallback<ToastFn>((text, tone = 'ok', action) => {
    const id = ++seq.current;
    setToasts((ts) => [...ts.slice(-2), { id, tone, text, action }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3200);
  }, []);

  const close = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  return (
    <OverlayCtx.Provider value={{ confirm, toast }}>
      {children}
      <Sheet
        open={!!dialog}
        onClose={() => close(false)}
        title={dialog?.title}
        footer={
          <div className="flex gap-2.5">
            <Button variant="secondary" block onClick={() => close(false)}>{t('cancel')}</Button>
            <Button variant={dialog?.danger ? 'danger' : 'primary'} block onClick={() => close(true)} autoFocus>
              {dialog?.confirmLabel ?? t('confirm')}
            </Button>
          </div>
        }
      >
        {dialog?.text && <div className="text-[15px] leading-relaxed text-ink-2">{dialog.text}</div>}
      </Sheet>
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+12px)]" aria-live="polite">
          {toasts.map((x) => {
            const Icon = x.tone === 'ok' ? CheckCircle2 : x.tone === 'error' ? XCircle : x.tone === 'warn' ? AlertTriangle : Info;
            return (
              <div key={x.id} className="anim-page pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl bg-[#101D2C] px-4 py-3 text-[14px] text-[#F8F7F4] shadow-pop dark:bg-[#1C3549]" role={x.tone === 'error' ? 'alert' : 'status'}>
                <Icon size={19} className={cx('mt-0.5 shrink-0', x.tone === 'ok' ? 'text-[#6fd4a1]' : x.tone === 'error' ? 'text-[#ff8f86]' : x.tone === 'warn' ? 'text-[#f5b56a]' : 'text-[#D4BB88]')} aria-hidden />
                <span className="flex-1 leading-snug">{x.text}</span>
                {x.action && (
                  <button className="shrink-0 font-semibold text-[#D4BB88]" onClick={x.action.run}>
                    {x.action.label}
                  </button>
                )}
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </OverlayCtx.Provider>
  );
}

export function useOverlay() {
  const c = useContext(OverlayCtx);
  if (!c) throw new Error('OverlayProvider missing');
  return c;
}

/** Full-screen blocking progress for heavy operations. */
export function BusyOverlay({ text }: { text: string | null }) {
  if (!text) return null;
  return createPortal(
    <div className="anim-fade fixed inset-0 z-[70] flex items-center justify-center bg-[#060c13]/60 backdrop-blur-[2px]" role="alertdialog" aria-busy="true">
      <div className="flex items-center gap-3 rounded-2xl bg-surface px-5 py-4 text-[15px] font-medium shadow-pop">
        <span className="h-5 w-5 rounded-full border-2 border-gold border-e-transparent" style={{ animation: 'spin .7s linear infinite' }} />
        {text}
      </div>
    </div>,
    document.body,
  );
}
