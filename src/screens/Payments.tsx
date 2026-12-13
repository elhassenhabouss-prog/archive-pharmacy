import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Pencil, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { MainActions, Page, TopBar, useErrorText } from '../app/shell';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, EmptyState, IconButton, Money, SectionHeader, Select, StatusBadge, TextInput, useFormat } from '../ui/core';
import { useOverlay } from '../ui/overlay';
import { CompanyAvatar, useObjectUrl, useStoredFile } from '../ui/media';
import { PaymentRow } from '../features/rows';
import { PeriodPicker, usePeriod } from '../features/period';
import { inPeriod } from '../lib/dates';
import { normalizeText } from '../lib/id';
import { parseMoney } from '../lib/money';
import { deletePayment } from '../db/repo';

export function PaymentsList() {
  const l = useLedger();
  const { methods, methodName } = useLedgerCtx();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [method, setMethod] = useState('');
  const [company, setCompany] = useState('');
  const ps = usePeriod('all');

  const list = useMemo(() => {
    if (!l) return [];
    const nq = normalizeText(q);
    const money = parseMoney(q);
    return l.payments
      .filter((p) => (!method || p.methodId === method) && (!company || p.companyId === company) && inPeriod(p.date, ps.period))
      .filter((p) => {
        if (!nq) return true;
        const c = l.companyById.get(p.companyId);
        return (c && normalizeText(c.name).includes(nq)) || normalizeText(p.reference).includes(nq) || normalizeText(p.notes).includes(nq) || normalizeText(methodName(p.methodId)).includes(nq) || (money !== null && p.amount === money);
      })
      .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
  }, [l, q, method, company, ps.period, methodName]);

  if (!l) return null;
  const total = list.reduce((s, p) => s + p.amount, 0);
  return (
    <>
      <TopBar back="/more" title={t('payments')} actions={<><IconButton icon={Plus} label={t('newPayment')} onClick={() => nav('/payments/new')} /><MainActions /></>} />
      <Page>
        {l.payments.length === 0 ? (
          <div className="card">
            <EmptyState icon={Receipt} title={t('noPayments')} text={t('noPaymentsText')} action={<Button icon={Plus} onClick={() => nav('/payments/new')}>{t('newPayment')}</Button>} />
          </div>
        ) : (
          <>
            <div className="relative">
              <Search size={19} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-3" aria-hidden />
              <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPayments')} className="h-[50px] rounded-2xl ps-11" type="search" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Select value={company} onChange={(e) => setCompany(e.target.value)} className="h-11 min-h-0 py-0 text-[13.5px]" aria-label={t('company')}>
                <option value="">{t('companies')} · {t('all')}</option>
                {[...l.companies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select value={method} onChange={(e) => setMethod(e.target.value)} className="h-11 min-h-0 py-0 text-[13.5px]" aria-label={t('method')}>
                <option value="">{t('allMethods')}</option>
                {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            </div>
            <div className="mt-3"><PeriodPicker state={ps} presets={['all', 'thisMonth', 'lastMonth', 'thisYear', 'custom']} /></div>
            <div className="mb-2 mt-4 px-1 text-[12.5px] text-ink-3">
              <span className="num font-semibold text-ink-2">{t('results', { n: f.num(list.length) })}</span> · {t('total')} <Money v={total} unit={false} className="font-semibold text-ok" />
            </div>
            <div className="card p-1.5">
              {list.map((p) => <PaymentRow key={p.id} p={p} />)}
              {!list.length && <EmptyState icon={Search} title={t('noResults')} compact />}
            </div>
          </>
        )}
      </Page>
    </>
  );
}

export function PaymentDetail() {
  const { id } = useParams();
  const l = useLedger();
  const { methodName } = useLedgerCtx();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const { confirm, toast } = useOverlay();
  const errText = useErrorText();
  const p = id && l ? l.paymentById.get(id) : undefined;
  const receipt = useObjectUrl(useStoredFile(p?.receiptFileId));
  const [zoom, setZoom] = useState(false);
  if (!l) return null;
  if (!p)
    return (
      <>
        <TopBar back="/payments" />
        <EmptyState icon={Receipt} title={t('err.notFound')} />
      </>
    );
  const c = l.companyById.get(p.companyId);
  const allocs = l.allocationsByPayment.get(p.id) ?? [];

  const remove = async () => {
    if (!(await confirm({ title: t('deletePaymentQ'), text: t('deletePaymentText'), danger: true, confirmLabel: t('delete') }))) return;
    try {
      await deletePayment(p.id);
      toast(t('deleted'));
      nav(-1);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <>
      <TopBar
        back="/payments"
        title={t('payment')}
        sub={c?.name}
        actions={
          <>
            <IconButton icon={Pencil} label={t('edit')} onClick={() => nav(`/payments/${p.id}/edit`)} />
            <IconButton icon={Trash2} label={t('delete')} tone="danger" onClick={remove} />
          </>
        }
      />
      <Page>
        <section className="card p-5 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-ok-soft text-ok"><Receipt size={26} aria-hidden /></div>
          <Money v={p.amount} className="text-[32px] font-semibold" />
          <div className="num mt-1 text-[13.5px] text-ink-3">{f.date(p.date)} · {methodName(p.methodId)}</div>
          {p.origin === 'invoice' && <div className="mt-2 inline-flex rounded-full bg-surface-2 px-3 py-1 text-[12px] font-semibold text-ink-2">{t('onReceipt')}</div>}
        </section>
        <dl className="card mt-3 divide-y divide-line text-[14px]">
          <Link to={`/companies/${p.companyId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <CompanyAvatar name={c?.name ?? ''} logoFileId={c?.logoFileId} size={34} />
            <div><dt className="text-[12px] text-ink-3">{t('company')}</dt><dd className="font-semibold">{c?.name}</dd></div>
          </Link>
          {p.reference && <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-ink-3">{t('reference')}</dt><dd className="num font-medium" dir="ltr">{p.reference}</dd></div>}
          {p.notes && <div className="px-4 py-3"><dt className="text-ink-3">{t('notes')}</dt><dd className="mt-1 whitespace-pre-wrap">{p.notes}</dd></div>}
        </dl>
        {receipt && (
          <>
            <SectionHeader title={t('receipt')} />
            <button type="button" onClick={() => setZoom((z) => !z)} className="card block w-full overflow-hidden">
              <img src={receipt} alt={t('receipt')} className={zoom ? 'w-full' : 'max-h-72 w-full object-contain'} />
            </button>
          </>
        )}
        <SectionHeader title={t('coversInvoices')} />
        <div className="card divide-y divide-line">
          {allocs.map((a) => {
            const v = l.invoiceById.get(a.invoiceId);
            if (!v) return null;
            return (
              <Link key={a.id} to={`/invoices/${a.invoiceId}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2">
                <div className="min-w-0">
                  <div className="num truncate font-semibold" dir="auto">{v.invoice.number ? `№ ${v.invoice.number}` : v.invoice.ref}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                    <span className="num">{f.date(v.invoice.invoiceDate)}</span>
                    <StatusBadge status={v.status} overdue={v.overdue} size="sm" />
                  </div>
                </div>
                <div className="text-end">
                  <Money v={a.amount} className="font-semibold text-ok" />
                  <div className="text-[11.5px] text-ink-3">{t('remaining')} <Money v={v.remaining} unit={false} /></div>
                </div>
              </Link>
            );
          })}
        </div>
      </Page>
    </>
  );
}
