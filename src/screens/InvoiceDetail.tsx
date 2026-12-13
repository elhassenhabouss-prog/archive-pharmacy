import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Download, FileDown, Pencil, Printer, Receipt, Share2, Trash2, Camera } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, EmptyState, IconButton, Money, SectionHeader, StatusBadge, cx, useFormat } from '../ui/core';
import { BusyOverlay, useOverlay } from '../ui/overlay';
import { CompanyAvatar } from '../ui/media';
import { DocumentViewer } from '../features/DocumentViewer';
import { dueLabel } from '../features/rows';
import { deleteInvoice, invoiceDeletionPlan } from '../db/repo';
import { downloadBlob, invoicePageImages, invoicePages, invoicePdf, printImages, safeFileName, shareBlob } from '../docs/output';
import { db } from '../db/db';
import { FileQuestion } from 'lucide-react';

export default function InvoiceDetail() {
  const { id } = useParams();
  const l = useLedger();
  const { methodName } = useLedgerCtx();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const { confirm, toast } = useOverlay();
  const errText = useErrorText();
  const [busy, setBusy] = useState<string | null>(null);

  if (!l) return null;
  const v = id ? l.invoiceById.get(id) : undefined;
  if (!v)
    return (
      <>
        <TopBar back="/invoices" />
        <EmptyState icon={FileQuestion} title={t('err.notFound')} />
      </>
    );
  const inv = v.invoice;
  const c = l.companyById.get(inv.companyId);
  const allocs = (l.allocationsByInvoice.get(inv.id) ?? []).map((a) => ({ a, p: l.paymentById.get(a.paymentId)! })).filter((x) => x.p).sort((x, y) => (x.p.date < y.p.date ? -1 : 1));
  const fileBase = safeFileName(`${c?.name ?? 'invoice'}-${inv.number || inv.ref}`);
  const due = dueLabel(v, t);

  const withPdf = async (fn: (b: Blob) => Promise<void> | void) => {
    setBusy(t('working'));
    try {
      const pdf = await invoicePdf(inv.id);
      if (pdf) await fn(pdf);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const share = () =>
    withPdf(async (pdf) => {
      const ok = await shareBlob(pdf, fileBase + '.pdf', c?.name ?? t('invoice'));
      if (!ok) downloadBlob(pdf, fileBase + '.pdf');
    });

  const print = async () => {
    setBusy(t('working'));
    try {
      const imgs = await invoicePageImages(inv.id);
      await printImages(imgs);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  /** Original files exactly as stored (one file, or a ZIP of all pages). */
  const downloadOriginals = async () => {
    setBusy(t('working'));
    try {
      const pages = await invoicePages(inv.id);
      const files = [];
      for (const p of pages) {
        const fl = await db.files.get(p.fileId);
        if (fl) files.push({ blob: fl.blob, ext: p.kind === 'pdf' ? 'pdf' : fl.blob.type === 'image/png' ? 'png' : 'jpg' });
      }
      if (files.length === 1) downloadBlob(files[0].blob, `${fileBase}.${files[0].ext}`);
      else if (files.length > 1) {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        files.forEach((x, i) => zip.file(`${String(i + 1).padStart(2, '0')}.${x.ext}`, x.blob));
        downloadBlob(await zip.generateAsync({ type: 'blob' }), `${fileBase}.zip`);
      }
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const plan = await invoiceDeletionPlan(inv.id);
    if (plan.blocking.length) {
      toast(t('err.invoice.hasPayments', { count: plan.blocking.length }), 'error');
      return;
    }
    const extra = plan.removable.reduce((s, p) => s + p.amount, 0);
    const ok = await confirm({
      title: t('deleteInvoiceQ'),
      text: (
        <>
          {t('deleteInvoiceText')}
          {extra > 0 && <span className="mt-2 block font-medium text-ink">{t('deleteInvoiceWithPayment', { amount: f.money(extra) + ' MRU' })}</span>}
        </>
      ),
      danger: true,
      confirmLabel: t('delete'),
    });
    if (!ok) return;
    try {
      await deleteInvoice(inv.id);
      toast(t('deleted'));
      nav('/invoices', { replace: true });
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  const hasDocs = inv.pageCount > 0;

  return (
    <>
      <TopBar
        back="/invoices"
        title={inv.number ? `№ ${inv.number}` : inv.ref}
        sub={c?.name}
        actions={
          <>
            <IconButton icon={Pencil} label={t('edit')} onClick={() => nav(`/invoices/${inv.id}/edit`)} />
            <IconButton icon={Trash2} label={t('delete')} tone="danger" onClick={remove} />
          </>
        }
      />
      <Page>
        <DocumentViewer invoiceId={inv.id} emptyAction={<Button size="sm" variant="secondary" icon={Camera} onClick={() => nav(`/invoices/${inv.id}/edit`)}>{t('addDocument')}</Button>} />
        {hasDocs && (
          <div className="mt-2 grid grid-cols-4 gap-2">
            {[
              { icon: Share2, label: t('share'), run: share },
              { icon: FileDown, label: t('exportPdf'), run: () => withPdf((pdf) => downloadBlob(pdf, fileBase + '.pdf')) },
              { icon: Download, label: t('download'), run: downloadOriginals },
              { icon: Printer, label: t('print'), run: print },
            ].map((b) => (
              <button key={b.label} type="button" onClick={b.run} className="flex min-w-0 flex-col items-center gap-1 rounded-xl border border-line bg-surface px-1 py-2.5 text-center text-[12px] leading-tight font-semibold text-ink-2 hover:bg-surface-2 max-[359px]:text-[11px]">
                <b.icon size={19} aria-hidden />
                {b.label}
              </button>
            ))}
          </div>
        )}

        <section className="card mt-4 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[12.5px] text-ink-3">{t('invoiceTotal')}</div>
              <Money v={inv.total} className="text-[26px] font-semibold" />
            </div>
            <StatusBadge status={v.status} overdue={v.overdue} />
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div className="h-full rounded-full bg-ok transition-[width] duration-500" style={{ width: `${inv.total ? Math.min(100, (v.paid / inv.total) * 100) : 0}%` }} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <div className="text-[12.5px] text-ink-3">{t('paid')}</div>
              <Money v={v.paid} className="text-[17px] font-semibold text-ok" />
            </div>
            <div className="text-end">
              <div className="text-[12.5px] text-ink-3">{t('remaining')}</div>
              <Money v={v.remaining} className={cx('text-[17px] font-semibold', v.overdue ? 'text-bad' : v.remaining > 0 ? 'text-ink' : 'text-ok')} />
            </div>
          </div>
          {v.remaining > 0 && (
            <Button block icon={Receipt} className="mt-4" onClick={() => nav(`/payments/new?company=${inv.companyId}&invoice=${inv.id}`)}>
              {t('recordPaymentFor')}
            </Button>
          )}
        </section>

        <SectionHeader title={t('details')} />
        <dl className="card divide-y divide-line text-[14px]">
          <Link to={`/companies/${inv.companyId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <CompanyAvatar name={c?.name ?? ''} logoFileId={c?.logoFileId} size={34} />
            <div className="min-w-0 flex-1">
              <dt className="text-[12px] text-ink-3">{t('company')}</dt>
              <dd className="truncate font-semibold">{c?.name}</dd>
            </div>
          </Link>
          {[
            [t('invoiceNumber'), inv.number || '—'],
            [t('internalRef'), inv.ref],
            [t('invoiceDate'), f.date(inv.invoiceDate)],
            [t('receivedDate'), f.date(inv.receivedDate)],
            [t('dueDate'), inv.dueDate ? `${f.date(inv.dueDate)}${due ? ` · ${due}` : ''}` : t('noDueDate')],
            [t('documents'), t('pagesN', { n: f.num(inv.pageCount) })],
          ].map(([k, val]) => (
            <div key={k} className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-ink-3">{k}</dt>
              <dd className={cx('num text-end font-medium', k === t('dueDate') && v.overdue && 'text-bad')}>{val}</dd>
            </div>
          ))}
          {inv.notes && (
            <div className="px-4 py-3">
              <dt className="text-ink-3">{t('notes')}</dt>
              <dd className="mt-1 whitespace-pre-wrap leading-relaxed">{inv.notes}</dd>
            </div>
          )}
        </dl>

        <SectionHeader title={t('paymentHistory')} />
        <div className="card p-1.5">
          {allocs.length === 0 && <p className="p-5 text-center text-[14px] text-ink-3">{t('noPaymentsYet')}</p>}
          {allocs.map(({ a, p }) => (
            <Link key={a.id} to={`/payments/${p.id}`} className="flex items-center gap-3 rounded-xl p-2.5 hover:bg-surface-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-[30%] bg-ok-soft text-ok">
                <Receipt size={18} aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <div className="num text-[14px] font-semibold">{f.date(p.date)}</div>
                <div className="truncate text-[12.5px] text-ink-3">
                  {methodName(p.methodId)}
                  {p.origin === 'invoice' && ` · ${t('onReceipt')}`}
                  {a.amount !== p.amount && <> · {t('total')} <Money v={p.amount} unit={false} /></>}
                </div>
              </div>
              <Money v={a.amount} className="font-semibold text-ok" />
            </Link>
          ))}
        </div>
        <p className="mt-3 px-1 text-[12px] text-ink-3">
          {t('addedOn')} <span className="num">{f.date(inv.createdAt.slice(0, 10))}</span>
        </p>
      </Page>
      <BusyOverlay text={busy} />
    </>
  );
}
