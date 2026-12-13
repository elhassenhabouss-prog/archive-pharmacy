import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { FilePlus2, FileStack, LayoutGrid, List, Search, SlidersHorizontal, X } from 'lucide-react';
import { MainActions, Page, TopBar } from '../app/shell';
import { useLedger } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, Chip, EmptyState, Field, IconButton, Money, Select, TextInput, cx, useFormat } from '../ui/core';
import { Sheet } from '../ui/overlay';
import { InvoiceRow, InvoiceTile } from '../features/rows';
import { invoiceMatcher } from '../features/search';
import { parseMoney } from '../lib/money';
import type { InvoiceView } from '../domain/ledger';

type StatusFilter = 'all' | 'paid' | 'partial' | 'unpaid' | 'overdue' | 'open';
type Sort = 'newest' | 'oldest' | 'amountDesc' | 'amountAsc' | 'remaining';
const PAGE = 40;

export default function Archive() {
  const l = useLedger();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const dq = useDeferredValue(q);
  const [sheet, setSheet] = useState(false);
  const status = (sp.get('status') as StatusFilter) || 'all';
  const company = sp.get('company') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const min = sp.get('min') ?? '';
  const max = sp.get('max') ?? '';
  const sort = (sp.get('sort') as Sort) || 'newest';
  const view = sp.get('view') === 'grid' ? 'grid' : 'list';
  const [limit, setLimit] = useState(PAGE);

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
    setLimit(PAGE);
  };
  useEffect(() => {
    const id = setTimeout(() => set('q', q.trim()), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  // Follow the URL when it changes from outside (a link, back/forward, the nav tab).
  const urlQ = sp.get('q') ?? '';
  useEffect(() => {
    if (urlQ !== q.trim()) setQ(urlQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ]);

  const { list, counts } = useMemo(() => {
    if (!l) return { list: [] as InvoiceView[], counts: {} as Record<StatusFilter, number> };
    const match = invoiceMatcher(dq, l.companyById);
    const minV = min ? parseMoney(min) : null;
    const maxV = max ? parseMoney(max) : null;
    const base = l.invoices.filter(
      (v) =>
        (!company || v.invoice.companyId === company) &&
        (!from || v.invoice.invoiceDate >= from) &&
        (!to || v.invoice.invoiceDate <= to) &&
        (minV === null || v.invoice.total >= minV) &&
        (maxV === null || v.invoice.total <= maxV) &&
        match(v),
    );
    const counts: Record<StatusFilter, number> = { all: base.length, paid: 0, partial: 0, unpaid: 0, overdue: 0, open: 0 };
    for (const v of base) {
      counts[v.status]++;
      if (v.overdue) counts.overdue++;
      if (v.remaining > 0) counts.open++;
    }
    const list = base.filter((v) => status === 'all' || (status === 'overdue' ? v.overdue : status === 'open' ? v.remaining > 0 : v.status === status));
    const cmp: Record<Sort, (a: InvoiceView, b: InvoiceView) => number> = {
      newest: (a, b) => (a.invoice.invoiceDate !== b.invoice.invoiceDate ? (a.invoice.invoiceDate < b.invoice.invoiceDate ? 1 : -1) : a.invoice.createdAt < b.invoice.createdAt ? 1 : -1),
      oldest: (a, b) => (a.invoice.invoiceDate !== b.invoice.invoiceDate ? (a.invoice.invoiceDate < b.invoice.invoiceDate ? -1 : 1) : a.invoice.createdAt < b.invoice.createdAt ? -1 : 1),
      amountDesc: (a, b) => b.invoice.total - a.invoice.total,
      amountAsc: (a, b) => a.invoice.total - b.invoice.total,
      remaining: (a, b) => b.remaining - a.remaining,
    };
    list.sort(cmp[sort]);
    return { list, counts };
  }, [l, dq, status, company, from, to, min, max, sort]);

  // Progressive rendering: more rows appear as the sentinel nears the viewport.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && setLimit((n) => n + PAGE), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length]);

  if (!l) return null;
  const totalShown = list.reduce((s, v) => s + v.invoice.total, 0);
  const remainingShown = list.reduce((s, v) => s + v.remaining, 0);
  const advanced = [company, from, to, min, max].filter(Boolean).length;
  const companies = [...l.companies].sort((a, b) => a.name.localeCompare(b.name));

  const statusChips: { k: StatusFilter; label: string; tone?: 'bad' | 'warn' | 'ok' }[] = [
    { k: 'all', label: t('all') },
    { k: 'unpaid', label: t('stUnpaid') },
    { k: 'partial', label: t('stPartial'), tone: 'warn' },
    { k: 'paid', label: t('stPaid'), tone: 'ok' },
    { k: 'overdue', label: t('stOverdue'), tone: 'bad' },
  ];

  return (
    <>
      <TopBar title={t('archiveTitle')} large actions={<MainActions />} />
      <Page>
        <div className="sticky top-[calc(env(safe-area-inset-top)+56px)] z-20 -mx-4 bg-bg/92 px-4 pb-2 pt-1 backdrop-blur-xl">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={19} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-3" aria-hidden />
              <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchInvoices')} className="h-[50px] rounded-2xl ps-11 pe-10 text-[15px]" type="search" enterKeyHint="search" aria-label={t('search')} />
              {q && <IconButton icon={X} label={t('clearFilters')} size={18} className="absolute inset-y-0 end-0.5 my-auto" onClick={() => setQ('')} />}
            </div>
            <button type="button" onClick={() => setSheet(true)} aria-label={t('filters')} className={cx('relative flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-2xl border transition-colors', advanced ? 'border-transparent bg-brand text-on-brand dark:bg-gold dark:text-[#101D2C]' : 'border-line-strong/70 bg-surface text-ink-2')}>
              <SlidersHorizontal size={20} aria-hidden />
              {advanced > 0 && <span className="num absolute -top-1 -end-1 flex h-5 w-5 items-center justify-center rounded-full bg-gold text-[11px] font-bold text-[#101D2C]">{advanced}</span>}
            </button>
          </div>
          <div className="scroll-x -mx-4 mt-2.5 flex gap-2 px-4">
            {statusChips.map((c) => (
              <Chip key={c.k} active={status === c.k || (c.k === 'all' && status === 'open')} tone={c.tone} count={counts[c.k]} onClick={() => set('status', c.k === 'all' ? '' : c.k)}>
                {c.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="mb-2 mt-2 flex items-center justify-between gap-2 px-1">
          <div className="min-w-0 text-[12.5px] text-ink-3">
            <span className="num font-semibold text-ink-2">{t('results', { n: f.num(list.length) })}</span>
            {list.length > 0 && (
              <>
                {' · '}
                <Money v={totalShown} unit={false} className="font-medium" />
                {remainingShown > 0 && (
                  <>
                    {' · '}
                    {t('remaining')} <Money v={remainingShown} unit={false} className="font-medium text-ink-2" />
                  </>
                )}
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Select value={sort} onChange={(e) => set('sort', e.target.value === 'newest' ? '' : e.target.value)} className="h-9 min-h-0 rounded-lg py-0 text-[13px]" aria-label={t('sortBy')}>
              <option value="newest">{t('sNewest')}</option>
              <option value="oldest">{t('sOldest')}</option>
              <option value="amountDesc">{t('sAmountDesc')}</option>
              <option value="amountAsc">{t('sAmountAsc')}</option>
              <option value="remaining">{t('sRemaining')}</option>
            </Select>
            <IconButton icon={view === 'grid' ? List : LayoutGrid} label={view === 'grid' ? t('listView') : t('gridView')} onClick={() => set('view', view === 'grid' ? '' : 'grid')} size={19} />
          </div>
        </div>

        {l.invoices.length === 0 ? (
          <div className="card">
            <EmptyState icon={FileStack} title={t('noInvoices')} text={t('noInvoicesText')} action={<Button icon={FilePlus2} onClick={() => nav('/invoices/new')}>{t('newInvoice')}</Button>} />
          </div>
        ) : list.length === 0 ? (
          <div className="card">
            <EmptyState icon={Search} title={t('noResults')} text={t('noResultsText')} action={<Button variant="secondary" onClick={() => { setQ(''); setSp(new URLSearchParams(), { replace: true }); }}>{t('clearFilters')}</Button>} />
          </div>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
            {list.slice(0, limit).map((v) => <InvoiceTile key={v.invoice.id} v={v} />)}
          </div>
        ) : (
          <div className="card p-1.5">
            {list.slice(0, limit).map((v) => <InvoiceRow key={v.invoice.id} v={v} />)}
          </div>
        )}
        {limit < list.length && <div ref={sentinel} className="h-10" />}
      </Page>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title={t('filters')}
        footer={
          <div className="flex gap-2.5">
            <Button variant="secondary" block onClick={() => { ['company', 'from', 'to', 'min', 'max'].forEach((k) => sp.delete(k)); setSp(new URLSearchParams(sp), { replace: true }); }}>{t('clearFilters')}</Button>
            <Button block onClick={() => setSheet(false)}>{t('done')}</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Field label={t('company')}>
            <Select value={company} onChange={(e) => set('company', e.target.value)}>
              <option value="">{t('all')}</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label={`${t('invoiceDate')} — ${t('from')}`}><TextInput type="date" value={from} onChange={(e) => set('from', e.target.value)} /></Field>
            <Field label={t('to')}><TextInput type="date" value={to} onChange={(e) => set('to', e.target.value)} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label={t('minAmount')}><TextInput inputMode="decimal" dir="ltr" className="num" value={min} onChange={(e) => set('min', e.target.value)} /></Field>
            <Field label={t('maxAmount')}><TextInput inputMode="decimal" dir="ltr" className="num" value={max} onChange={(e) => set('max', e.target.value)} /></Field>
          </div>
        </div>
      </Sheet>
    </>
  );
}
