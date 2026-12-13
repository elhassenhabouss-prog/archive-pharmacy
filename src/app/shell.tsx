import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { ArrowRight, Bell, Building2, FileStack, Home, LayoutGrid, Plus, Search } from 'lucide-react';
import { IconButton, cx } from '../ui/core';
import { useSettings } from './settings';
import { useAlerts } from '../features/alerts';
import { LedgerError } from '../db/repo';
import { StorageFullError } from '../db/db';
import type { StringKey } from '../i18n/strings';

export function useBack(fallback = '/') {
  const nav = useNavigate();
  return () => {
    if (window.history.state && window.history.state.idx > 0) nav(-1);
    else nav(fallback, { replace: true });
  };
}

export function TopBar({ title, back, actions, sub, large }: { title?: ReactNode; back?: string | true; actions?: ReactNode; sub?: ReactNode; large?: boolean }) {
  const { t } = useSettings();
  const goBack = useBack(typeof back === 'string' ? back : '/');
  return (
    <header className="safe-top sticky top-0 z-30 border-b border-line/70 bg-bg/88 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-1 px-2">
        {back && <IconButton icon={ArrowRight} label={t('back')} onClick={goBack} className="[&_svg]:rotate-0 ltr:[&_svg]:rotate-180" />}
        <div className={cx('min-w-0 flex-1', !back && 'ps-2')}>
          {title && <h1 className={cx('truncate font-semibold', large ? 'text-[20px]' : 'text-[17px]')}>{title}</h1>}
          {sub && <div className="-mt-0.5 truncate text-[12px] text-ink-3">{sub}</div>}
        </div>
        <div className="flex items-center">{actions}</div>
      </div>
    </header>
  );
}

/** Search + alerts actions shown on the main screens. */
export function MainActions() {
  const { t } = useSettings();
  const nav = useNavigate();
  const { unseen } = useAlerts();
  return (
    <>
      <IconButton icon={Search} label={t('search')} onClick={() => nav('/search')} />
      <IconButton icon={Bell} label={t('alerts')} badge={unseen} onClick={() => nav('/alerts')} />
    </>
  );
}

export function Page({ children, className, nav = true }: { children: ReactNode; className?: string; nav?: boolean }) {
  return <main className={cx('anim-page mx-auto w-full max-w-3xl px-4 pt-3', nav ? 'pb-[calc(env(safe-area-inset-bottom)+104px)]' : 'pb-[calc(env(safe-area-inset-bottom)+112px)]', className)}>{children}</main>;
}

const HIDE_NAV = [/\/new$/, /\/edit$/, /^\/search$/, /^\/payments\/new/];

export function BottomNav() {
  const { t } = useSettings();
  const loc = useLocation();
  const nav = useNavigate();
  if (HIDE_NAV.some((r) => r.test(loc.pathname))) return null;
  const items: { to: string; label: StringKey; icon: typeof Home; end?: boolean }[] = [
    { to: '/', label: 'navHome', icon: Home, end: true },
    { to: '/invoices', label: 'navInvoices', icon: FileStack },
    { to: '/companies', label: 'navCompanies', icon: Building2 },
    { to: '/more', label: 'navMore', icon: LayoutGrid },
  ];
  const link = (it: (typeof items)[number]) => (
    <NavLink
      key={it.to}
      to={it.to}
      end={it.end}
      className={({ isActive }) =>
        cx('flex h-full flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors duration-150', isActive ? 'text-ink' : 'text-ink-3 hover:text-ink-2')
      }
    >
      {({ isActive }) => (
        <>
          <span className={cx('flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150', isActive && 'bg-gold-soft text-gold-ink')}>
            <it.icon size={21} strokeWidth={isActive ? 2.2 : 1.8} aria-hidden />
          </span>
          {t(it.label)}
        </>
      )}
    </NavLink>
  );
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/92 backdrop-blur-xl" aria-label="main">
      <div className="relative mx-auto flex h-[68px] max-w-3xl items-stretch px-1">
        {items.slice(0, 2).map(link)}
        <div className="flex flex-1 items-start justify-center">
          <button
            type="button"
            onClick={() => nav('/invoices/new')}
            aria-label={t('navAdd')}
            title={t('navAdd')}
            className="-mt-5 flex h-[60px] w-[60px] items-center justify-center rounded-[22px] bg-brand text-gold shadow-pop ring-4 ring-bg transition-transform duration-150 active:scale-95 dark:bg-gold dark:text-[#101D2C]"
          >
            <Plus size={28} strokeWidth={2.2} aria-hidden />
          </button>
        </div>
        {items.slice(2).map(link)}
      </div>
    </nav>
  );
}

export function useErrorText() {
  const { t } = useSettings();
  return (e: unknown): string => {
    if (e instanceof StorageFullError) return t('storageFull');
    if (e instanceof LedgerError) {
      const key = ('err.' + e.code) as StringKey;
      return t(key, e.params);
    }
    console.error(e);
    return t('unknownError');
  };
}
