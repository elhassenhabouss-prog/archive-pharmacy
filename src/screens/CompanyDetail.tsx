import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Archive, ArchiveRestore, Building2, FilePlus2, FileText, MapPin, Pencil, Phone, Receipt, Trash2, User } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, EmptyState, IconButton, Money, Segmented, Stat, cx, useFormat } from '../ui/core';
import { useOverlay } from '../ui/overlay';
import { CompanyAvatar } from '../ui/media';
import { InvoiceRow, PaymentRow } from '../features/rows';
import { PeriodPicker, usePeriod } from '../features/period';
import { companyStatement, dueBucket } from '../domain/ledger';
import { deleteCompany, setCompanyArchived } from '../db/repo';

type Tab = 'invoices' | 'payments' | 'dues' | 'statement';

export default function CompanyDetail() {
  const { id } = useParams();
  const l = useLedger();
  const { methodName } = useLedgerCtx();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const { confirm, toast } = useOverlay();
  const errText = useErrorText();
  const [tab, setTab] = useState<Tab>('invoices');
  const ps = usePeriod('thisYear');

  const data = useMemo(() => {
    if (!l || !id) return null;
    const s = l.summaries.get(id);
    if (!s) return null;
    const invoices = l.invoices.filter((v) => v.invoice.companyId === id).sort((a, b) => (a.invoice.invoiceDate < b.invoice.invoiceDate ? 1 : -1));
    const payments = l.payments.filter((p) => p.companyId === id).sort((a, b) => (a.date < b.date ? 1 : -1));
    return { s, invoices, payments };
  }, [l, id]);

  const statement = useMemo(() => {
    if (!l || !id) return null;
    return companyStatement(id, l.invoices.map((v) => v.invoice), l.payments, ps.period, {
      invoice: (i) => `${t('invoice')} ${i.number ? '№ ' + i.number : i.ref}`,
      payment: (p) => `${t('payment')} · ${methodName(p.methodId)}${p.reference ? ' · ' + p.reference : ''}`,
    });
  }, [l, id, ps.period, t, methodName]);

  if (!l) return null;
  if (!data)
    return (
      <>
        <TopBar back="/companies" />
        <EmptyState icon={Building2} title={t('err.notFound')} />
      </>
    );
  const { s, invoices, payments } = data;
  const c = s.company;
  const open = invoices.filter((v) => v.remaining > 0).sort((a, b) => ((a.invoice.dueDate || '9999') < (b.invoice.dueDate || '9999') ? -1 : 1));

  const archiveToggle = async () => {
    if (!c.archived && !(await confirm({ title: t('archiveCompanyQ'), text: t('archiveCompanyText'), confirmLabel: t('archive') }))) return;
    await setCompanyArchived(c.id, !c.archived);
    toast(t('saved'));
  };
  const remove = async () => {
    if (invoices.length || payments.length) {
      toast(t('err.company.hasRecords', { invoices: invoices.length, payments: payments.length }), 'error');
      return;
    }
    if (!(await confirm({ title: t('deleteCompanyQ'), text: t('deleteCompanyText'), danger: true, confirmLabel: t('delete') }))) return;
    try {
      await deleteCompany(c.id);
      toast(t('deleted'));
      nav('/companies', { replace: true });
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <>
      <TopBar
        back="/companies"
        title={c.name}
        actions={
          <>
            <IconButton icon={Pencil} label={t('edit')} onClick={() => nav(`/companies/${c.id}/edit`)} />
            <IconButton icon={c.archived ? ArchiveRestore : Archive} label={c.archived ? t('unarchive') : t('archive')} onClick={archiveToggle} />
            {invoices.length === 0 && payments.length === 0 && <IconButton icon={Trash2} label={t('delete')} tone="danger" onClick={remove} />}
          </>
        }
      />
      <Page>
        <div className="flex items-center gap-4">
          <CompanyAvatar name={c.name} logoFileId={c.logoFileId} size={64} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[20px] font-semibold">{c.name}</h2>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-ink-3">
              {c.phone && (
                <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="num inline-flex items-center gap-1 font-medium text-gold-ink" dir="ltr">
                  <Phone size={13} aria-hidden /> {c.phone}
                </a>
              )}
              {c.contact && <span className="inline-flex items-center gap-1"><User size={13} aria-hidden /> {c.contact}</span>}
              {c.address && <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden /> {c.address}</span>}
            </div>
          </div>
        </div>
        {c.notes && <p className="mt-3 whitespace-pre-wrap rounded-2xl bg-surface-2 p-3 text-[13.5px] leading-relaxed text-ink-2">{c.notes}</p>}

        <section className="mt-4 rounded-[22px] bg-[#101D2C] p-4 text-[#F8F7F4] dark:bg-[#132438]">
          <div className="text-[12.5px] text-[#D4BB88]">{t('due')}</div>
          <Money v={s.due} className="text-[30px] font-semibold" unitClass="text-[#D4BB88] opacity-100" />
          {s.overdue > 0 && (
            <div className="mt-1 text-[13px] font-semibold text-[#FF9C94]">
              {t('stOverdue')}: <Money v={s.overdue} unit={false} />
            </div>
          )}
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[13px]">
            <div><div className="text-white/55">{t('purchases')}</div><Money v={s.purchases} className="font-semibold" /></div>
            <div><div className="text-white/55">{t('paid')}</div><Money v={s.paid} className="font-semibold" /></div>
          </div>
        </section>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <Button icon={FilePlus2} onClick={() => nav(`/invoices/new?company=${c.id}`)}>{t('quickAddInvoice')}</Button>
          <Button icon={Receipt} variant="secondary" disabled={s.due <= 0} onClick={() => nav(`/payments/new?company=${c.id}`)}>{t('quickPayment')}</Button>
        </div>

        <div className="sticky top-[calc(env(safe-area-inset-top)+56px)] z-20 -mx-4 mt-5 bg-bg/92 px-4 py-2 backdrop-blur-xl">
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            size="sm"
            options={[
              { value: 'invoices', label: `${t('invoices')} ${f.num(invoices.length)}` },
              { value: 'payments', label: t('payments') },
              { value: 'dues', label: t('dues') },
              { value: 'statement', label: t('statementTab') },
            ]}
          />
        </div>

        {tab === 'invoices' && (
          <div className="card mt-2 p-1.5">
            {invoices.map((v) => <InvoiceRow key={v.invoice.id} v={v} showCompany={false} />)}
            {!invoices.length && <EmptyState icon={FileText} title={t('noInvoices')} compact />}
          </div>
        )}
        {tab === 'payments' && (
          <div className="card mt-2 p-1.5">
            {payments.map((p) => <PaymentRow key={p.id} p={p} showCompany={false} />)}
            {!payments.length && <EmptyState icon={Receipt} title={t('noPayments')} compact />}
          </div>
        )}
        {tab === 'dues' && (
          <>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <Stat label={t('duesOverdue')} value={<Money v={open.filter((v) => v.overdue).reduce((a, v) => a + v.remaining, 0)} />} tone="bad" />
              <Stat label={t('duesNone')} value={<Money v={open.filter((v) => dueBucket(v) === 'none').reduce((a, v) => a + v.remaining, 0)} />} />
            </div>
            <div className="card mt-2.5 p-1.5">
              {open.map((v) => <InvoiceRow key={v.invoice.id} v={v} showCompany={false} />)}
              {!open.length && <EmptyState icon={Receipt} title={t('noDues')} compact />}
            </div>
          </>
        )}
        {tab === 'statement' && statement && (
          <div className="mt-2">
            <PeriodPicker state={ps} />
            <div className="card mt-3 overflow-hidden">
              <div className="flex justify-between bg-surface-2 px-4 py-2.5 text-[13.5px]">
                <span className="font-medium text-ink-2">{t('openingBalance')}</span>
                <Money v={statement.opening} className="font-semibold" />
              </div>
              <div className="divide-y divide-line">
                {statement.lines.map((ln) => (
                  <button key={ln.kind + ln.id} type="button" onClick={() => nav(ln.kind === 'invoice' ? `/invoices/${ln.id}` : `/payments/${ln.id}`)} className="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-surface-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium">{ln.label}</div>
                      <div className="num text-[12px] text-ink-3">{f.date(ln.date)}</div>
                    </div>
                    <div className="text-end">
                      <Money v={ln.debit || ln.credit} className={cx('text-[14px] font-semibold', ln.credit ? 'text-ok' : 'text-ink')} unit={false} />
                      <div className="text-[11.5px] text-ink-3">{t('balance')} <Money v={ln.balance} unit={false} /></div>
                    </div>
                  </button>
                ))}
                {!statement.lines.length && <p className="p-5 text-center text-[13.5px] text-ink-3">{t('reportEmpty')}</p>}
              </div>
              <div className="grid grid-cols-3 gap-2 border-t border-line bg-surface-2 px-4 py-3 text-[12px]">
                <div><div className="text-ink-3">{t('debit')}</div><Money v={statement.totalDebit} unit={false} className="font-semibold" /></div>
                <div><div className="text-ink-3">{t('credit')}</div><Money v={statement.totalCredit} unit={false} className="font-semibold text-ok" /></div>
                <div className="text-end"><div className="text-ink-3">{t('closingBalance')}</div><Money v={statement.closing} className="font-semibold" /></div>
              </div>
            </div>
            <Button variant="secondary" block icon={FileText} className="mt-3" onClick={() => nav(`/reports?type=statement&company=${c.id}`)}>
              {t('reports')} PDF · Excel
            </Button>
          </div>
        )}
      </Page>
    </>
  );
}
