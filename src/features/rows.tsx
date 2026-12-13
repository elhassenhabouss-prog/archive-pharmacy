import { Link } from 'react-router';
import { CalendarClock, ChevronLeft, Files, Receipt } from 'lucide-react';
import type { InvoiceView, CompanySummary } from '../domain/ledger';
import type { Payment } from '../db/types';
import { Money, StatusBadge, cx, useFormat } from '../ui/core';
import { CompanyAvatar, Thumb } from '../ui/media';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings } from '../app/settings';

export function dueLabel(v: InvoiceView, t: ReturnType<typeof useSettings>['t']): string | null {
  if (v.remaining <= 0 || v.daysToDue === null) return null;
  if (v.daysToDue < 0) return t('daysLate', { n: -v.daysToDue });
  if (v.daysToDue === 0) return t('dueToday');
  return t('dueIn', { n: v.daysToDue });
}

export function InvoiceRow({ v, showCompany = true }: { v: InvoiceView; showCompany?: boolean }) {
  const l = useLedger();
  const { t } = useSettings();
  const f = useFormat();
  const c = l?.companyById.get(v.invoice.companyId);
  const due = dueLabel(v, t);
  return (
    <Link to={`/invoices/${v.invoice.id}`} className="flex items-stretch gap-3 rounded-2xl p-2.5 transition-colors duration-150 hover:bg-surface-2 active:bg-surface-2">
      <Thumb thumbId={v.invoice.coverThumbId} className="h-[74px] w-[58px] shrink-0 rounded-xl border border-line" />
      <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{showCompany ? c?.name ?? '—' : v.invoice.number ? `№ ${v.invoice.number}` : v.invoice.ref}</div>
            <div className="num mt-0.5 flex items-center gap-1.5 truncate text-[12.5px] text-ink-3">
              {showCompany && <span className="truncate" dir="ltr">{v.invoice.number ? `№ ${v.invoice.number}` : v.invoice.ref}</span>}
              {showCompany && <span aria-hidden>·</span>}
              <span>{f.date(v.invoice.invoiceDate)}</span>
              {v.invoice.pageCount > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <span aria-hidden>·</span>
                  <Files size={12} aria-hidden />
                  {f.num(v.invoice.pageCount)}
                </span>
              )}
            </div>
          </div>
          <Money v={v.invoice.total} className="text-[15px] font-semibold" />
        </div>
        <div className="flex items-center justify-between gap-2">
          <StatusBadge status={v.status} overdue={v.overdue} size="sm" />
          {v.remaining > 0 && v.status !== 'unpaid' ? (
            <span className="text-[12.5px] text-ink-3">
              {t('remaining')} <Money v={v.remaining} className="font-semibold text-ink-2" unit={false} />
            </span>
          ) : due ? (
            <span className={cx('text-[12px] font-medium', v.overdue ? 'text-bad' : 'text-ink-3')}>{due}</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

export function InvoiceTile({ v }: { v: InvoiceView }) {
  const l = useLedger();
  const f = useFormat();
  const c = l?.companyById.get(v.invoice.companyId);
  return (
    <Link to={`/invoices/${v.invoice.id}`} className="group overflow-hidden rounded-2xl border border-line bg-surface transition-shadow duration-150 hover:shadow-card">
      <div className="relative">
        <Thumb thumbId={v.invoice.coverThumbId} className="aspect-[3/4] w-full" />
        <div className="absolute start-2 top-2">
          <StatusBadge status={v.status} overdue={v.overdue} size="sm" />
        </div>
        {v.invoice.pageCount > 1 && (
          <span className="num absolute bottom-2 end-2 inline-flex items-center gap-1 rounded-full bg-[#101D2C]/80 px-2 py-0.5 text-[11px] font-semibold text-white">
            <Files size={11} aria-hidden /> {v.invoice.pageCount}
          </span>
        )}
      </div>
      <div className="p-2.5">
        <div className="truncate text-[13.5px] font-semibold">{c?.name}</div>
        <div className="num truncate text-[11.5px] text-ink-3">
          {v.invoice.number || v.invoice.ref} · {f.date(v.invoice.invoiceDate)}
        </div>
        <Money v={v.invoice.total} className="mt-1 block text-[14px] font-semibold" />
        {v.remaining > 0 && v.status === 'partial' && (
          <div className="text-[11.5px] text-ink-3">
            <Money v={v.remaining} unit={false} className="font-medium text-warn" />
          </div>
        )}
      </div>
    </Link>
  );
}

export function PaymentRow({ p, showCompany = true }: { p: Payment; showCompany?: boolean }) {
  const l = useLedger();
  const { methodName } = useLedgerCtx();
  const { t } = useSettings();
  const f = useFormat();
  const c = l?.companyById.get(p.companyId);
  const n = l?.allocationsByPayment.get(p.id)?.length ?? 0;
  return (
    <Link to={`/payments/${p.id}`} className="flex items-center gap-3 rounded-2xl p-2.5 transition-colors duration-150 hover:bg-surface-2">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[30%] bg-ok-soft text-ok">
        <Receipt size={20} strokeWidth={1.8} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold">{showCompany ? c?.name : methodName(p.methodId)}</div>
        <div className="num truncate text-[12.5px] text-ink-3">
          {f.date(p.date)} · {showCompany ? methodName(p.methodId) : t('invoicesN', { n })}
          {p.origin === 'invoice' && ` · ${t('onReceipt')}`}
        </div>
      </div>
      <Money v={p.amount} className="text-[15px] font-semibold text-ok" />
    </Link>
  );
}

export function CompanyCard({ s }: { s: CompanySummary }) {
  const { t } = useSettings();
  const today = useLedger()?.today ?? '';
  const f = useFormat();
  return (
    <Link to={`/companies/${s.company.id}`} className="card block p-4 transition-shadow duration-150 hover:shadow-pop">
      <div className="flex items-center gap-3">
        <CompanyAvatar name={s.company.name} logoFileId={s.company.logoFileId} size={46} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[16px] font-semibold">{s.company.name}</span>
            {s.company.archived === 1 && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-ink-3">{t('archived')}</span>}
          </div>
          <div className="text-[12.5px] text-ink-3">{t('invoicesN', { n: f.num(s.invoiceCount) })}</div>
        </div>
        <ChevronLeft size={18} className="shrink-0 text-ink-3 ltr:rotate-180" aria-hidden />
      </div>
      <div className="mt-3.5 flex items-end justify-between gap-3 border-t border-line pt-3">
        <div>
          <div className="text-[12px] text-ink-3">{t('remaining')}</div>
          <Money v={s.due} className={cx('text-[20px] font-semibold', s.overdue > 0 ? 'text-bad' : s.due > 0 ? 'text-ink' : 'text-ok')} />
        </div>
        <div className="text-end text-[12px] leading-relaxed text-ink-3">
          <div>
            {t('purchases')} <Money v={s.purchases} unit={false} className="font-medium text-ink-2" />
          </div>
          <div>
            {t('paid')} <Money v={s.paid} unit={false} className="font-medium text-ink-2" />
          </div>
        </div>
      </div>
      {s.nextDue && (
        <div className={cx('mt-2.5 flex items-center gap-1.5 text-[12.5px] font-medium', s.nextDue < today ? 'text-bad' : 'text-ink-2')}>
          <CalendarClock size={14} aria-hidden /> {t('nextDue')}: <span className="num">{f.date(s.nextDue)}</span>
        </div>
      )}
    </Link>
  );
}
