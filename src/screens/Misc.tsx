import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Bell, BellRing, Building2, CalendarClock, CalendarX2, ChevronLeft, FileBarChart2, HardDriveDownload, History, Receipt, Search, Settings2, X } from 'lucide-react';
import { MainActions, Page, TopBar } from '../app/shell';
import { useLedger } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, EmptyState, IconButton, Money, Segmented, TextInput, cx, useFormat } from '../ui/core';
import { CompanyAvatar } from '../ui/media';
import { InvoiceRow, PaymentRow, dueLabel } from '../features/rows';
import { dueBucket, type DueBucket } from '../domain/ledger';
import { markAlertsSeen, useAlerts } from '../features/alerts';
import { companyMatches, invoiceMatcher } from '../features/search';
import { normalizeText } from '../lib/id';
import { parseMoney } from '../lib/money';
import { db } from '../db/db';
import type { StringKey } from '../i18n/strings';
import mark from '../assets/mark.svg';

/* ── Dues ───────────────────────────────────────────── */

export function Dues() {
  const l = useLedger();
  const { t } = useSettings();
  const f = useFormat();
  const [tab, setTab] = useState<DueBucket>('overdue');
  const groups = useMemo(() => {
    const g: Record<DueBucket, NonNullable<typeof l>['invoices']> = { overdue: [], today: [], week: [], month: [], later: [], none: [] };
    for (const v of l?.invoices ?? []) {
      const b = dueBucket(v);
      if (b) g[b].push(v);
    }
    for (const k of Object.keys(g) as DueBucket[]) g[k].sort((a, b) => ((a.invoice.dueDate || a.invoice.invoiceDate) < (b.invoice.dueDate || b.invoice.invoiceDate) ? -1 : 1));
    // "within 7 days" includes today; "within 30 days" includes the week
    return g;
  }, [l]);
  if (!l) return null;
  const sets: Record<DueBucket, typeof groups.overdue> = {
    overdue: groups.overdue,
    today: groups.today,
    week: [...groups.today, ...groups.week],
    month: [...groups.today, ...groups.week, ...groups.month],
    later: groups.later,
    none: groups.none,
  };
  const meta: { k: DueBucket; label: StringKey; icon: typeof Bell; tone: string }[] = [
    { k: 'overdue', label: 'duesOverdue', icon: AlertTriangle, tone: 'text-bad bg-bad-soft' },
    { k: 'today', label: 'duesToday', icon: BellRing, tone: 'text-warn bg-warn-soft' },
    { k: 'week', label: 'duesWeek', icon: CalendarClock, tone: 'text-ink bg-surface-2' },
    { k: 'month', label: 'duesMonth', icon: CalendarClock, tone: 'text-ink bg-surface-2' },
    { k: 'none', label: 'duesNone', icon: CalendarX2, tone: 'text-ink-2 bg-surface-2' },
  ];
  const list = sets[tab];
  return (
    <>
      <TopBar back="/more" title={t('dues')} actions={<MainActions />} />
      <Page>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {meta.map((m) => {
            const total = sets[m.k].reduce((s, v) => s + v.remaining, 0);
            return (
              <button key={m.k} type="button" onClick={() => setTab(m.k)} className={cx('rounded-2xl border p-3.5 text-start transition-colors', tab === m.k ? 'border-brand bg-surface shadow-card dark:border-gold' : 'border-line bg-surface hover:bg-surface-2')}>
                <div className="flex items-center gap-2">
                  <span className={cx('flex h-8 w-8 items-center justify-center rounded-xl', m.tone)}><m.icon size={16} aria-hidden /></span>
                  <span className="text-[13px] font-semibold text-ink-2">{t(m.label)}</span>
                </div>
                <Money v={total} className={cx('mt-2 block text-[18px] font-semibold', m.k === 'overdue' && total > 0 && 'text-bad')} />
                <div className="text-[12px] text-ink-3">{t('invoicesN', { n: f.num(sets[m.k].length) })}</div>
              </button>
            );
          })}
        </div>
        <div className="card mt-4 p-1.5">
          {list.map((v) => <InvoiceRow key={v.invoice.id} v={v} />)}
          {!list.length && <EmptyState icon={CalendarClock} title={t('noDues')} compact />}
        </div>
      </Page>
    </>
  );
}

/* ── Alerts ─────────────────────────────────────────── */

export function Alerts() {
  const l = useLedger();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const { items, seen } = useAlerts();
  if (!l) return null;
  return (
    <>
      <TopBar back title={t('alertCenter')} actions={items.length ? <Button size="sm" variant="ghost" onClick={() => markAlertsSeen(items.map((i) => i.key))}>{t('markAllRead')}</Button> : undefined} />
      <Page>
        {!items.length ? (
          <div className="card"><EmptyState icon={Bell} title={t('noAlerts')} text={t('noAlertsText')} /></div>
        ) : (
          <div className="card divide-y divide-line overflow-hidden">
            {items.map((a) => {
              const unseen = !seen.has(a.key);
              if (a.kind === 'backup')
                return (
                  <button key={a.key} type="button" onClick={() => nav('/backup')} className="flex w-full items-center gap-3 px-4 py-3.5 text-start hover:bg-surface-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-warn-soft text-warn"><HardDriveDownload size={19} aria-hidden /></span>
                    <span className="flex-1 font-semibold">{t('alertBackup')}</span>
                    {unseen && <span className="h-2.5 w-2.5 rounded-full bg-bad" />}
                  </button>
                );
              const v = a.view!;
              const c = l.companyById.get(v.invoice.companyId);
              return (
                <Link key={a.key} to={`/invoices/${v.invoice.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                  <CompanyAvatar name={c?.name ?? ''} logoFileId={c?.logoFileId} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className={cx('truncate text-[14.5px]', unseen ? 'font-semibold' : 'font-medium text-ink-2')}>{t(a.kind === 'overdue' ? 'alertOverdue' : 'alertDue', { company: c?.name ?? '' })}</div>
                    <div className={cx('num text-[12.5px]', a.kind === 'overdue' ? 'text-bad' : 'text-ink-3')}>
                      {v.invoice.number || v.invoice.ref} · {f.date(v.invoice.dueDate)} · {dueLabel(v, t)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Money v={v.remaining} className="text-[14px] font-semibold" />
                    {unseen && <span className="h-2.5 w-2.5 rounded-full bg-bad" />}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Page>
    </>
  );
}

/* ── More ───────────────────────────────────────────── */

export function More() {
  const { t, settings } = useSettings();
  const { unseen } = useAlerts();
  const l = useLedger();
  const f = useFormat();
  const overdueCount = l?.invoices.filter((v) => v.overdue).length ?? 0;
  const items: { to: string; icon: typeof Bell; label: StringKey; badge?: number; tone: string }[] = [
    { to: '/payments', icon: Receipt, label: 'payments', tone: 'bg-ok-soft text-ok' },
    { to: '/dues', icon: CalendarClock, label: 'dues', badge: overdueCount, tone: 'bg-bad-soft text-bad' },
    { to: '/alerts', icon: Bell, label: 'alerts', badge: unseen, tone: 'bg-warn-soft text-warn' },
    { to: '/reports', icon: FileBarChart2, label: 'reports', tone: 'bg-gold-soft text-gold-ink' },
    { to: '/backup', icon: HardDriveDownload, label: 'backup', tone: 'bg-surface-2 text-ink' },
    { to: '/settings', icon: Settings2, label: 'settings', tone: 'bg-surface-2 text-ink' },
    { to: '/audit', icon: History, label: 'auditLog', tone: 'bg-surface-2 text-ink' },
  ];
  return (
    <>
      <TopBar title={t('navMore')} large actions={<MainActions />} />
      <Page>
        <div className="flex items-center gap-3 rounded-[22px] bg-[#101D2C] p-4 text-[#F8F7F4] dark:bg-[#132438]">
          <img src={mark} alt="" className="h-12 w-12 rounded-2xl" />
          <div className="min-w-0">
            <div className="truncate text-[17px] font-semibold">{settings.orgName || t('appName')}</div>
            <div className="text-[12.5px] text-[#D4BB88]">{t('tagline')}</div>
          </div>
        </div>
        <nav className="card mt-4 divide-y divide-line overflow-hidden">
          {items.map((it) => (
            <Link key={it.to} to={it.to} className="flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-surface-2">
              <span className={cx('flex h-10 w-10 items-center justify-center rounded-xl', it.tone)}><it.icon size={19} aria-hidden /></span>
              <span className="flex-1 text-[15px] font-semibold">{t(it.label)}</span>
              {!!it.badge && <span className="num rounded-full bg-bad px-2 py-0.5 text-[12px] font-bold text-white">{f.num(it.badge)}</span>}
              <ChevronLeft size={18} className="text-ink-3 ltr:rotate-180" aria-hidden />
            </Link>
          ))}
        </nav>
      </Page>
    </>
  );
}

/* ── Global search ──────────────────────────────────── */

export function GlobalSearch() {
  const l = useLedger();
  const { t } = useSettings();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const res = useMemo(() => {
    if (!l || !q.trim()) return null;
    const match = invoiceMatcher(q, l.companyById);
    const nq = normalizeText(q);
    const money = parseMoney(q);
    return {
      companies: l.companies.filter((c) => companyMatches(c, q)).slice(0, 8),
      invoices: l.invoices.filter(match).sort((a, b) => (a.invoice.invoiceDate < b.invoice.invoiceDate ? 1 : -1)).slice(0, 40),
      payments: l.payments.filter((p) => (nq && normalizeText(p.reference).includes(nq)) || (money !== null && money > 0 && p.amount === money)).slice(0, 10),
    };
  }, [l, q]);
  const total = res ? res.companies.length + res.invoices.length + res.payments.length : 0;
  return (
    <>
      <header className="safe-top sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-2 px-3">
          <div className="relative flex-1">
            <Search size={19} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-3" aria-hidden />
            <TextInput ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('globalSearch')} className="h-12 rounded-2xl ps-11" type="search" enterKeyHint="search" />
          </div>
          <IconButton icon={X} label={t('close')} onClick={() => nav(-1)} />
        </div>
      </header>
      <Page nav={false}>
        {!res && <p className="mt-10 px-6 text-center text-[14px] leading-relaxed text-ink-3">{t('searchHint')}</p>}
        {res && total === 0 && <EmptyState icon={Search} title={t('noResults')} text={t('noResultsText')} />}
        {res && res.companies.length > 0 && (
          <>
            <h2 className="section-title mb-2 mt-3 px-1">{t('companies')}</h2>
            <div className="card divide-y divide-line overflow-hidden">
              {res.companies.map((c) => (
                <Link key={c.id} to={`/companies/${c.id}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-surface-2">
                  <CompanyAvatar name={c.name} logoFileId={c.logoFileId} size={36} />
                  <span className="flex-1 truncate font-semibold">{c.name}</span>
                  <Money v={l!.summaries.get(c.id)?.due ?? 0} className="text-[14px] font-semibold" />
                </Link>
              ))}
            </div>
          </>
        )}
        {res && res.invoices.length > 0 && (
          <>
            <h2 className="section-title mb-2 mt-5 px-1">{t('invoices')}</h2>
            <div className="card p-1.5">{res.invoices.map((v) => <InvoiceRow key={v.invoice.id} v={v} />)}</div>
          </>
        )}
        {res && res.payments.length > 0 && (
          <>
            <h2 className="section-title mb-2 mt-5 px-1">{t('payments')}</h2>
            <div className="card p-1.5">{res.payments.map((p) => <PaymentRow key={p.id} p={p} />)}</div>
          </>
        )}
      </Page>
    </>
  );
}

/* ── Audit log ──────────────────────────────────────── */

export function AuditLog() {
  const { t } = useSettings();
  const f = useFormat();
  const [entity, setEntity] = useState<'all' | 'invoice' | 'payment' | 'company'>('all');
  const rows = useLiveQuery(() => db.audit.orderBy('seq').reverse().limit(500).toArray(), []);
  const actionKey: Record<string, StringKey> = { create: 'aCreate', update: 'aUpdate', delete: 'aDelete', archive: 'aArchive', restore: 'aRestore', import: 'aImport' };
  const entityKey: Record<string, StringKey> = { company: 'eCompany', invoice: 'eInvoice', payment: 'ePayment', method: 'eMethod', backup: 'eBackup', settings: 'eSettings' };
  const fmt = (field: string, v: unknown) => {
    if (v === null || v === undefined || v === '') return '—';
    if ((field === 'total' || field === 'amount') && typeof v === 'number') return f.money(v);
    return String(v);
  };
  const list = (rows ?? []).filter((r) => entity === 'all' || r.entity === entity);
  return (
    <>
      <TopBar back="/more" title={t('auditLog')} />
      <Page>
        <p className="mb-3 rounded-2xl bg-surface-2 px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">{t('auditHint')}</p>
        <Segmented
          size="sm"
          value={entity}
          onChange={setEntity}
          options={[
            { value: 'all', label: t('all') },
            { value: 'invoice', label: t('invoices') },
            { value: 'payment', label: t('payments') },
            { value: 'company', label: t('companies') },
          ]}
        />
        <div className="card mt-3 divide-y divide-line">
          {list.map((r) => {
            const link = r.entity === 'invoice' ? `/invoices/${r.entityId}` : r.entity === 'payment' ? `/payments/${r.entityId}` : r.entity === 'company' ? `/companies/${r.entityId}` : null;
            const body = (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold">
                    {t(entityKey[r.entity] ?? 'eSettings')} · {t(actionKey[r.action] ?? 'aUpdate')}
                  </span>
                  <span className="num text-[11.5px] text-ink-3">{f.date(r.at.slice(0, 10))} {new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                {r.summary && !['manual', 'invoice', 'on-receipt'].includes(r.summary) && <div className="truncate text-[12.5px] text-ink-3">{r.summary}</div>}
                {r.changes.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-[12px] text-ink-2">
                    {r.changes.map((c, i) => (
                      <li key={i} className="num truncate">
                        <span className="text-ink-3">{c.field}:</span> <span className="line-through opacity-60">{fmt(c.field, c.before)}</span> → <span className="font-medium">{fmt(c.field, c.after)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            );
            return link && r.action !== 'delete' ? (
              <Link key={r.seq} to={link} className="block px-4 py-3 hover:bg-surface-2">{body}</Link>
            ) : (
              <div key={r.seq} className="px-4 py-3">{body}</div>
            );
          })}
          {!list.length && <EmptyState icon={History} title={t('noAudit')} compact />}
        </div>
      </Page>
    </>
  );
}

export function NotFound() {
  const { t } = useSettings();
  return (
    <>
      <TopBar back="/" />
      <EmptyState icon={Building2} title={t('err.notFound')} />
    </>
  );
}
