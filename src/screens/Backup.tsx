import { useRef, useState } from 'react';
import { CheckCircle2, HardDriveDownload, HardDriveUpload, ShieldAlert, XCircle } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useSettings } from '../app/settings';
import { Button, Money, Select, useFormat } from '../ui/core';
import { BusyOverlay, Sheet, useOverlay } from '../ui/overlay';
import { createBackup, readBackup, restoreMerge, restoreReplace, type BackupPreview } from '../backup/backup';
import { downloadBlob } from '../docs/output';
import { setSetting } from '../db/repo';
import { nowStamp } from '../lib/dates';

declare const __APP_VERSION__: string;

export async function exportBackupNow() {
  const r = await createBackup(__APP_VERSION__, 'blob');
  downloadBlob(r.data, r.name);
  await setSetting('lastBackupAt', nowStamp());
  return r;
}

export default function Backup() {
  const { t, settings, update } = useSettings();
  const f = useFormat();
  const { toast, confirm } = useOverlay();
  const errText = useErrorText();
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    setBusy(t('working'));
    try {
      await exportBackupNow();
      toast(t('backupDone'));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(t('verifying'));
    try {
      setPreview(await readBackup(file));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const replace = async () => {
    if (!preview?.ok) return;
    // Safety copy of the current data first.
    setBusy(t('safetyBackup'));
    try {
      await exportBackupNow();
    } catch (e) {
      setBusy(null);
      toast(errText(e), 'error');
      return;
    }
    setBusy(null);
    if (!(await confirm({ title: t('restoreQ'), text: t('restoreQText'), danger: true, confirmLabel: t('confirm') }))) return;
    setBusy(t('working'));
    try {
      const c = await restoreReplace(preview);
      setPreview(null);
      toast(t('restoreDone', { companies: c.companies, invoices: c.invoices, payments: c.payments, files: c.files }));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const merge = async () => {
    if (!preview?.ok) return;
    setBusy(t('working'));
    try {
      const r = await restoreMerge(preview);
      setPreview(null);
      toast(t('mergeDone', { added: r.added, skipped: r.skipped }));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const m = preview?.manifest;
  return (
    <>
      <TopBar back="/more" title={t('backupTitle')} />
      <Page>
        <div className="flex gap-3 rounded-2xl border border-warn/30 bg-warn-soft p-4">
          <ShieldAlert size={22} className="shrink-0 text-warn" aria-hidden />
          <p className="text-[13.5px] leading-relaxed text-ink-2">{t('backupWarn')}</p>
        </div>

        <section className="card mt-4 p-4">
          <div className="flex items-center justify-between text-[13.5px]">
            <span className="text-ink-3">{t('lastBackup')}</span>
            <span className="num font-semibold">{settings.lastBackupAt ? `${f.date(settings.lastBackupAt.slice(0, 10))} ${new Date(settings.lastBackupAt).toTimeString().slice(0, 5)}` : t('never')}</span>
          </div>
          <Button block size="lg" icon={HardDriveDownload} className="mt-4" onClick={doExport}>{t('exportBackup')}</Button>
          <p className="mt-2 text-center text-[12px] text-ink-3">{t('exportBackupHint')}</p>
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4 text-[13.5px]">
            <span className="text-ink-2">{t('reminderEvery')}</span>
            <Select value={String(settings.backupReminderDays)} onChange={(e) => update('backupReminderDays', Number(e.target.value))} className="h-10 min-h-0 w-32 py-0">
              {[1, 3, 7, 14, 30].map((n) => <option key={n} value={n}>{t('days', { n })}</option>)}
            </Select>
          </div>
        </section>

        <section className="card mt-3 p-4">
          <Button block size="lg" variant="secondary" icon={HardDriveUpload} onClick={() => fileRef.current?.click()}>{t('importBackup')}</Button>
          <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        </section>
      </Page>

      <Sheet open={!!preview} onClose={() => setPreview(null)} title={t('backupContents')} size="lg">
        {preview && (
          <div>
            <div className={`flex items-center gap-2 rounded-2xl p-3 text-[14px] font-semibold ${preview.ok ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>
              {preview.ok ? <CheckCircle2 size={20} aria-hidden /> : <XCircle size={20} aria-hidden />}
              {preview.ok ? t('backupValid') : t('backupInvalid')}
            </div>
            {m && (
              <dl className="mt-3 divide-y divide-line rounded-2xl border border-line text-[14px]">
                {[
                  [t('createdAt'), `${f.date(m.createdAt.slice(0, 10))} ${m.createdAt.slice(11, 16)}`],
                  [t('companies'), f.num(m.counts.companies)],
                  [t('invoices'), f.num(m.counts.invoices)],
                  [t('payments'), f.num(m.counts.payments)],
                  [t('documentsCount'), f.num(m.counts.files)],
                  [t('version'), `${m.appVersion} · schema ${m.schemaVersion}`],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between px-4 py-2.5"><dt className="text-ink-3">{k}</dt><dd className="num font-semibold">{v}</dd></div>
                ))}
                {preview.totals && (
                  <>
                    <div className="flex justify-between px-4 py-2.5"><dt className="text-ink-3">{t('totalInvoices')}</dt><dd><Money v={preview.totals.purchases} className="font-semibold" /></dd></div>
                    <div className="flex justify-between px-4 py-2.5"><dt className="text-ink-3">{t('totalPaid')}</dt><dd><Money v={preview.totals.paid} className="font-semibold" /></dd></div>
                    <div className="flex justify-between px-4 py-2.5"><dt className="text-ink-3">{t('totalRemaining')}</dt><dd><Money v={preview.totals.due} className="font-semibold" /></dd></div>
                  </>
                )}
              </dl>
            )}
            {!preview.ok && (
              <div className="mt-3 max-h-40 overflow-auto rounded-xl bg-surface-2 p-3 text-[12px] text-bad" dir="ltr">
                <div className="mb-1 font-semibold">{t('errorsFound')}: {preview.errors.length}</div>
                {preview.errors.slice(0, 50).map((e, i) => <div key={i}>• {e}</div>)}
              </div>
            )}
            {preview.ok && (
              <div className="mt-4 space-y-3">
                <div>
                  <Button block variant="danger" onClick={replace}>{t('restoreReplace')}</Button>
                  <p className="mt-1 text-center text-[12px] text-ink-3">{t('restoreReplaceHint')}</p>
                </div>
                <div>
                  <Button block variant="secondary" onClick={merge}>{t('restoreMerge')}</Button>
                  <p className="mt-1 text-center text-[12px] text-ink-3">{t('restoreMergeHint')}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </Sheet>
      <BusyOverlay text={busy} />
    </>
  );
}
