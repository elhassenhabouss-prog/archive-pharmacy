import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertTriangle, Building2, CalendarClock, ChevronLeft, FilePlus2, FileStack, HardDriveDownload, Receipt, Search, ShieldCheck, Wallet } from 'lucide-react';
import { MainActions, Page, TopBar } from '../app/shell';
import { useLedger } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, EmptyState, Money, SectionHeader, Stat, cx, useFormat } from '../ui/core';
import { periodStats } from '../domain/ledger';
import { PeriodPicker, usePeriod } from '../features/period';
import { InvoiceRow, PaymentRow, dueLabel } from '../features/rows';
import { backupAgeDays, needsBackupReminder } from '../features/alerts';
import { CompanyAvatar, useObjectUrl, useStoredFile } from '../ui/media';
import mark from '../assets/mark.svg';

function QuickAction({ icon: Icon, label, onClick, accent }: { icon: typeof Search; label: string; onClick: () => void; accent?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="flex min-w-0 flex-col items-center gap-2 rounded-2xl px-1 py-2 text-center transition-colors duration-150 hover:bg-surface-2 active:bg-surface-2">
      <span className={cx('flex h-[52px] w-[52px] items-center justify-center rounded-[18px]', accent ? 'bg-brand text-gold dark:bg-gold dark:text-[#101D2C]' : 'border border-line bg-surface text-ink')}>
        <Icon size={22} strokeWidth={1.9} aria-hidden />
      </span>
      <span className="text-[12px] font-semibold leading-tight text-ink-2">{label}</span>
    </button>
  );
}

export default function Dashboard() {
  const l = useLedger();
  const { t, settings } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const ps = usePeriod('thisMonth');
  const logo = useObjectUrl(useStoredFile(settings.orgLogoFileId));

  const stats = useMemo(() => (l ? periodStats(l, ps.period) : null), [l, ps.period]);
  const upcoming = useMemo(
    () =>
      (l?.invoices ?? [])
        .filter((v) => v.remaining > 0 && v.invoice.dueDate)
        .sort((a, b) => (a.invoice.dueDate < b.invoice.dueDate ? -1 : 1))
        .slice(0, 5),
    [l],
  );
  const latest = useMemo(() => [...(l?.invoices ?? [])].sort((a, b) => (a.invoice.createdAt < b.invoice.createdAt ? 1 : -1)).slice(0, 5), [l]);
  const latestPay = useMemo(() => [...(l?.payments ?? [])].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1)).slice(0, 5), [l]);

  if (!l || !stats) return null;
  const T = l.totals;
  const empty = l.companies.length === 0 && l.invoices.length === 0;
  const age = backupAgeDays(settings, l.today);

  return (
    <>
      <TopBar
        title={
          <span className="flex items-center gap-2.5">
            <img src={logo ?? mark} alt="" className="h-8 w-8 rounded-[10px] object-cover" />
            <span className="truncate">{settings.orgName || t('appName')}</span>
          </span>
        }
        actions={<MainActions />}
      />
      <Page>
        {/* Hero: grand outstanding */}
        <section className="relative overflow-hidden rounded-[24px] bg-[#101D2C] p-5 text-[#F8F7F4] shadow-pop dark:bg-[#132438]">
          <div className="pointer-events-none absolute -top-16 end-[-60px] h-48 w-48 rounded-full border-[28px] border-[#D4BB88]/[0.07]" aria-hidden />
          <div className="relative">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[#D4BB88]">
              <Wallet size={16} aria-hidden /> {t('outstandingAll')}
            </div>
            <div className="mt-2">
              <Money v={T.due} className="text-[38px] font-semibold leading-none tracking-tight" unitClass="text-[#D4BB88] opacity-100" />
            </div>
            <p className="mt-2 text-[12.5px] text-[#F8F7F4]/60">{t('outstandingHint')}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {T.overdue > 0 && (
                <Link to="/dues" className="inline-flex items-center gap-1.5 rounded-full bg-[#F27B72]/15 px-3 py-1.5 text-[12.5px] font-semibold text-[#FF9C94]">
                  <AlertTriangle size={14} aria-hidden /> {t('overdueAmount')} <Money v={T.overdue} unit={false} />
                </Link>
              )}
              <Link to="/invoices?status=open" className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1.5 text-[12.5px] font-semibold text-[#F8F7F4]/85">
                <FileStack size={14} aria-hidden /> <span className="num">{f.num(T.openCount)}</span> {t('openInvoices')}
              </Link>
            </div>
          </div>
        </section>

        {/* Quick actions */}
        <section className="mt-4 grid grid-cols-4 gap-1">
          <QuickAction icon={FilePlus2} label={t('quickAddInvoice')} onClick={() => nav('/invoices/new')} accent />
          <QuickAction icon={Receipt} label={t('quickPayment')} onClick={() => nav('/payments/new')} />
          <QuickAction icon={Building2} label={t('quickCompany')} onClick={() => nav('/companies/new')} />
          <QuickAction icon={Search} label={t('quickSearch')} onClick={() => nav('/search')} />
        </section>

        {needsBackupReminder(settings, l) && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-warn/25 bg-warn-soft p-3.5">
            <HardDriveDownload size={20} className="shrink-0 text-warn" aria-hidden />
            <p className="flex-1 text-[13px] leading-snug text-ink-2">{age === null ? t('backupNever') : t('backupReminder', { n: age })}</p>
            <Button size="sm" variant="secondary" onClick={() => nav('/backup')}>{t('backupNow')}</Button>
          </div>
        )}

        {empty ? (
          <div className="card mt-5">
            <EmptyState
              icon={ShieldCheck}
              title={t('welcomeTitle')}
              text={t('welcomeText')}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button icon={Building2} variant="secondary" onClick={() => nav('/companies/new')}>{t('quickCompany')}</Button>
                  <Button icon={FilePlus2} onClick={() => nav('/invoices/new')}>{t('quickAddInvoice')}</Button>
                </div>
              }
            />
          </div>
        ) : (
          <>
            <SectionHeader title={t('currentPosition')} hint={t('currentPositionHint')} />
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <Stat label={t('totalInvoices')} value={<Money v={T.purchases} />} />
              <Stat label={t('totalPaid')} value={<Money v={T.paid} />} tone="ok" />
              <Stat label={t('totalRemaining')} value={<Money v={T.due} />} />
              <Stat label={t('totalOverdue')} value={<Money v={T.overdue} />} tone={T.overdue ? 'bad' : undefined} />
              <Stat label={t('companiesCount')} value={<span className="num">{f.num(T.companyCount)}</span>} />
              <Stat label={t('invoicesCount')} value={<span className="num">{f.num(T.invoiceCount)}</span>} sub={<>{t('unpaidCount')}: <span className="num font-semibold">{f.num(T.unpaidCount)}</span></>} />
            </div>

            <SectionHeader title={t('periodStats')} hint={t('periodHint')} />
            <PeriodPicker state={ps} />
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <Stat label={t('invoicedInPeriod')} value={<Money v={stats.invoiced} />} sub={<>{t('invoicesInPeriod')}: <span className="num">{f.num(stats.count)}</span></>} />
              <Stat label={t('paidInPeriod')} value={<Money v={stats.paid} />} tone="ok" sub={<>{t('paymentsInPeriod')}: <span className="num">{f.num(stats.paymentCount)}</span></>} />
            </div>

            <SectionHeader title={t('upcomingDues')} action={<Link to="/dues" className="text-[13px] font-semibold text-gold-ink">{t('seeAll')}</Link>} />
            <div className="card divide-y divide-line overflow-hidden">
              {upcoming.length === 0 && <p className="p-5 text-center text-[14px] text-ink-3">{t('noUpcoming')}</p>}
              {upcoming.map((v) => {
                const c = l.companyById.get(v.invoice.companyId);
                return (
                  <Link key={v.invoice.id} to={`/invoices/${v.invoice.id}`} className="flex items-center gap-3 px-3.5 py-3 hover:bg-surface-2">
                    <CompanyAvatar name={c?.name ?? ''} logoFileId={c?.logoFileId} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">{c?.name}</div>
                      <div className={cx('flex items-center gap-1 text-[12.5px]', v.overdue ? 'font-semibold text-bad' : 'text-ink-3')}>
                        <CalendarClock size={13} aria-hidden /> <span className="num">{f.date(v.invoice.dueDate)}</span> · {dueLabel(v, t)}
                      </div>
                    </div>
                    <Money v={v.remaining} className="text-[15px] font-semibold" />
                  </Link>
                );
              })}
            </div>

            <SectionHeader title={t('latestInvoices')} action={<Link to="/invoices" className="text-[13px] font-semibold text-gold-ink">{t('seeAll')}</Link>} />
            <div className="card p-1.5">
              {latest.map((v) => <InvoiceRow key={v.invoice.id} v={v} />)}
              {latest.length === 0 && <p className="p-5 text-center text-[14px] text-ink-3">{t('noInvoices')}</p>}
            </div>

            <SectionHeader title={t('latestPayments')} action={<Link to="/payments" className="flex items-center text-[13px] font-semibold text-gold-ink">{t('seeAll')}<ChevronLeft size={15} className="ltr:rotate-180" aria-hidden /></Link>} />
            <div className="card p-1.5">
              {latestPay.map((p) => <PaymentRow key={p.id} p={p} />)}
              {latestPay.length === 0 && <p className="p-5 text-center text-[14px] text-ink-3">{t('noPayments')}</p>}
            </div>
          </>
        )}
      </Page>
    </>
  );
}
