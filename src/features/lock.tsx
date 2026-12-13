import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Delete, Lock } from 'lucide-react';
import { useSettings } from '../app/settings';
import { sha256Hex } from '../lib/id';
import { cx } from '../ui/core';
import mark from '../assets/mark.svg';

export async function hashPin(pin: string, salt: string) {
  return sha256Hex(`${salt}:${pin}`);
}

const RELOCK_MS = 60_000;

/**
 * Optional PIN screen. It locks the interface only; stored documents are not
 * encrypted (stated in Settings). Re-locks after a minute in the background.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const { settings, ready, t } = useSettings();
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const hiddenAt = useRef<number | null>(null);
  const enabled = !!settings.pinHash && !!settings.pinSalt;

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_MS) setUnlocked(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (pin.length < 4 || !settings.pinSalt) return;
    let alive = true;
    hashPin(pin, settings.pinSalt).then((h) => {
      if (!alive) return;
      if (h === settings.pinHash) {
        setUnlocked(true);
        setPin('');
      } else if (pin.length >= (settings.pinLength ?? 8)) {
        setError(true);
        setPin('');
      }
    });
    return () => {
      alive = false;
    };
  }, [pin, settings.pinHash, settings.pinSalt, settings.pinLength]);

  useEffect(() => {
    if (!enabled || unlocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 8 ? p + e.key : p));
      if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled, unlocked]);

  if (!ready) return null;
  if (!enabled || unlocked) return <>{children}</>;

  const press = (d: string) => {
    setError(false);
    setPin((p) => (p.length < 8 ? p + d : p));
  };
  return (
    <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-[#101D2C] px-6 text-[#F8F7F4]">
      <img src={mark} alt="" className="mb-5 h-16 w-16 rounded-2xl" />
      <div className="flex items-center gap-2 text-[15px] font-medium text-[#D4BB88]">
        <Lock size={16} aria-hidden /> {t('enterPin')}
      </div>
      <div className={cx('my-7 flex h-4 gap-3', error && 'animate-pulse')} aria-live="polite">
        {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
          <span key={i} className={cx('h-3.5 w-3.5 rounded-full border-2', i < pin.length ? 'border-[#D4BB88] bg-[#D4BB88]' : error ? 'border-[#F27B72]' : 'border-white/30')} />
        ))}
      </div>
      {error && <p className="-mt-3 mb-3 text-[13px] text-[#FF9C94]">{t('wrongPin')}</p>}
      <div className="grid grid-cols-3 gap-4" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) =>
          k === '' ? (
            <span key="blank" />
          ) : (
            <button
              key={k}
              type="button"
              aria-label={k === 'del' ? 'delete' : k}
              onClick={() => (k === 'del' ? setPin((p) => p.slice(0, -1)) : press(k))}
              className="num flex h-[72px] w-[72px] items-center justify-center rounded-full bg-white/[0.06] text-[26px] font-medium transition-colors active:bg-white/15"
            >
              {k === 'del' ? <Delete size={24} aria-hidden /> : k}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
