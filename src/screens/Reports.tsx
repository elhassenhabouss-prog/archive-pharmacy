import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertTriangle, Building2, CalendarClock, Download, FileBarChart2, FileSpreadsheet, FileText, Printer, Receipt, Share2, Wallet } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings, type Lang } from '../app/settings';
import { Button, Field, Segmented, Select, cx } from '../ui/core';
import { BusyOverlay, useOverlay } from '../ui/overlay';
import { useStoredFile } from '../ui/media';
import { PeriodPicker, usePeriod } from '../features/period';
import { buildReport, type ReportType } from '../reports/model';
import { ensureFonts, pagesToPdf, renderReport } from '../reports/render';
import { reportToXlsx } from '../reports/xlsx';
import { downloadBlob, printImages, safeFileName, shareBlob } from '../docs/output';
import { formatDate } from '../lib/dates';
import type { StringKey } from '../i18n/strings';

const TYPES: { k: ReportType; label: StringKey; icon: typeof FileText; period: boolean; company: 'required' | 'optional' | 'none' }[] = [
  { k: 'statement', label: 'rStatement', icon: Building2, period: true, company: 'required' },
  { k: 'companies', label: 'rCompanies', icon: FileBarChart2, period: true, company: 'none' },
  { k: 'invoices', label: 'rInvoices', icon: FileText, period: true, company: 'optional' },
  { k: 'payments', label: 'rPayments', icon: Receipt, period: true, company: 'optional' },
  { k: 'outstanding', label: 'rOutstanding', icon: Wallet, period: false, company: 'optional' },
  { k: 'overdue', label: 'rOverdue', icon: AlertTriangle, period: false, company: 'optional' },
];

export default function Reports() {
  const l = useLedger();
  const { methodName } = useLedgerCtx();
  const { t, settings } = useSettings();
  const { toast } = useOverlay();
  const errText = useErrorText();
  const [sp] = useSearchParams();
  const [type, setType] = useState<ReportType>((sp.get('type') as ReportType) || 'invoices');
  const [companyId, setCompanyId] = useState(sp.get('company') ?? '');
  const [lang, setLang] = useState<Lang>(settings.lang);
  const ps = usePeriod('thisMonth');
  const [pages, setPages] = useState<string[]>([]);
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const logoBlob = useStoredFile(settings.orgLogoFileId);
  const def = TYPES.find((x) => x.k === type)!;

  useEffect(() => {
    setPdf(null);
    setPages((old) => {
      old.forEach((u) => URL.revokeObjectURL(u));
      return [];
    });
  }, [type, companyId, lang, ps.period]);

  const companies = useMemo(() => [...(l?.companies ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [l]);

  const model = () =>
    buildReport({
      type,
      ledger: l!,
      period: def.period ? ps.period : { from: null, to: null },
      companyId: companyId || undefined,
      lang,
      methodName,
      formatDate: (d) => formatDate(d, settings.dateFormat),
    });

  const fileName = () => {
    const c = companyId ? l?.companyById.get(companyId)?.name : '';
    return safeFileName(`${t(def.label)}${c ? '-' + c : ''}-${l?.today}`);
  };

  const generate = async () => {
    if (def.company === 'required' && !companyId) {
      toast(t('selectCompany'), 'warn');
      return;
    }
    setBusy(t('working'));
    try {
      await ensureFonts();
      const logo = logoBlob ? await createImageBitmap(logoBlob).catch(() => null) : null;
      const canvases = renderReport(model(), { org: { name: settings.orgName, phone: settings.orgPhone, address: settings.orgAddress, logo }, grouping: settings.grouping, dateFormat: settings.dateFormat });
      const urls = await Promise.all(canvases.map((c) => new Promise<string>((res) => c.toBlob((b) => res(URL.createObjectURL(b!)), 'image/png'))));
      setPages(urls);
      setPdf(await pagesToPdf(canvases, t(def.label)));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const excel = async () => {
    if (def.company === 'required' && !companyId) return toast(t('selectCompany'), 'warn');
    try {
      downloadBlob(await reportToXlsx(model()), fileName() + '.xlsx');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  if (!l) return null;
  return (
    <>
      <TopBar back="/more" title={t('reports')} />
      <Page>
        <Field label={t('reportType')}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {TYPES.map((x) => (
              <button key={x.k} type="button" onClick={() => setType(x.k)} className={cx('flex items-center gap-2.5 rounded-2xl border p-3 text-start text-[13.5px] font-semibold transition-colors', type === x.k ? 'border-brand bg-gold-soft/60 dark:border-gold' : 'border-line bg-surface hover:bg-surface-2')}>
                <x.icon size={18} className={type === x.k ? 'text-gold-ink' : 'text-ink-3'} aria-hidden />
                {t(x.label)}
              </button>
            ))}
          </div>
        </Field>
        <div className="mt-4 space-y-4">
          {def.company !== 'none' && (
            <Field label={t('company')} optional={def.company === 'optional'}>
              <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                <option value="">{def.company === 'required' ? t('selectCompany') : t('all')}</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          )}
          {def.period ? (
            <Field label={t('period')}>
              <PeriodPicker state={ps} />
            </Field>
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-ink-3"><CalendarClock size={15} aria-hidden /> {t('today')}: <span className="num">{formatDate(l.today, settings.dateFormat)}</span></p>
          )}
          <Field label={t('reportLang')}>
            <Segmented value={lang} onChange={setLang} options={[{ value: 'ar', label: 'العربية' }, { value: 'fr', label: 'Français' }]} />
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Button icon={FileText} onClick={generate}>{t('generate')}</Button>
            <Button icon={FileSpreadsheet} variant="secondary" onClick={excel}>{t('exportExcel')}</Button>
          </div>
          <p className="text-[12px] leading-relaxed text-ink-3">{t('reportHint')}</p>
        </div>

        {pdf && pages.length > 0 && (
          <section className="mt-6">
            <div className="grid grid-cols-3 gap-2">
              <Button variant="secondary" icon={Download} onClick={() => downloadBlob(pdf, fileName() + '.pdf')}>{t('download')}</Button>
              <Button variant="secondary" icon={Share2} onClick={async () => { if (!(await shareBlob(pdf, fileName() + '.pdf', t(def.label)))) downloadBlob(pdf, fileName() + '.pdf'); }}>{t('share')}</Button>
              <Button variant="secondary" icon={Printer} onClick={() => printImages(pages)}>{t('print')}</Button>
            </div>
            <h2 className="section-title mb-2 mt-5 px-1">{t('preview')} · {pages.length}</h2>
            <div className="space-y-3">
              {pages.map((u, i) => (
                <img key={u} src={u} alt={`${t('page')} ${i + 1}`} className="w-full rounded-lg border border-line bg-white shadow-card" />
              ))}
            </div>
          </section>
        )}
      </Page>
      <BusyOverlay text={busy} />
    </>
  );
}
