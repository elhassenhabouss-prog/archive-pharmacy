import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { AlertTriangle, CalendarDays, Check } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, Chip, Field, Money, MoneyInput, TextArea, TextInput, cx } from '../ui/core';
import { useOverlay } from '../ui/overlay';
import { CompanyPicker } from '../features/CompanyPicker';
import { DocumentPanel, draftFromExisting, pageCountOf, toSlots, type DraftPage } from '../features/scanner/DocumentPanel';
import { useDraft } from '../features/drafts';
import { createInvoice, findDuplicateNumber, findSimilar, LedgerError, updateInvoice } from '../db/repo';
import { db } from '../db/db';
import type { Invoice } from '../db/types';
import { addDays, todayISO } from '../lib/dates';
import { minorToInput, parseMoney } from '../lib/money';

interface FormState {
  companyId: string;
  number: string;
  invoiceDate: string;
  receivedDate: string;
  total: string;
  paidNow: string;
  methodId: string;
  dueDate: string;
  notes: string;
  pages: DraftPage[];
  allowDuplicate: boolean;
  loadedId: string | null;
}

const blank = (companyId = ''): FormState => ({
  companyId,
  number: '',
  invoiceDate: todayISO(),
  receivedDate: todayISO(),
  total: '',
  paidNow: '',
  methodId: 'cash',
  dueDate: '',
  notes: '',
  pages: [],
  allowDuplicate: false,
  loadedId: null,
});

export default function InvoiceForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const editing = !!id;
  const l = useLedger();
  const { methods } = useLedgerCtx();
  const { t } = useSettings();
  const { toast } = useOverlay();
  const errText = useErrorText();
  const nav = useNavigate();
  const [s, set, clearDraft] = useDraft<FormState>(editing ? `invoice:${id}` : 'invoice:new', () => blank(sp.get('company') ?? ''));
  const [dup, setDup] = useState<Invoice | null>(null);
  const [similar, setSimilar] = useState<Invoice[]>([]);
  const [saving, setSaving] = useState<'save' | 'new' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Load the invoice being edited (once per draft).
  useEffect(() => {
    if (!editing || s.loadedId === id) return;
    (async () => {
      const inv = await db.invoices.get(id!);
      if (!inv) return;
      const pages = (await db.pages.where('invoiceId').equals(id!).toArray()).sort((a, b) => a.order - b.order);
      set({
        companyId: inv.companyId,
        number: inv.number,
        invoiceDate: inv.invoiceDate,
        receivedDate: inv.receivedDate,
        total: minorToInput(inv.total),
        dueDate: inv.dueDate,
        notes: inv.notes,
        pages: pages.map(draftFromExisting),
        loadedId: id!,
      });
    })();
  }, [editing, id, s.loadedId, set]);

  const total = parseMoney(s.total);
  const paidNow = s.paidNow.trim() ? parseMoney(s.paidNow) : 0;
  const view = editing && id ? l?.invoiceById.get(id) : undefined;
  const alreadyPaid = view?.paid ?? 0;
  const remaining = total !== null && paidNow !== null ? total - (editing ? alreadyPaid : paidNow) : null;
  const companyLocked = editing && alreadyPaid > 0;

  // Duplicate number (same company) and similar invoice detection.
  useEffect(() => {
    let alive = true;
    const h = setTimeout(async () => {
      if (!s.companyId) return alive && (setDup(null), setSimilar([]));
      const d = s.number.trim() ? await findDuplicateNumber(s.companyId, s.number, id) : undefined;
      const sim = !s.number.trim() && total ? await findSimilar(s.companyId, s.invoiceDate, total, id) : [];
      if (alive) {
        setDup(d ?? null);
        setSimilar(sim);
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [s.companyId, s.number, s.invoiceDate, total, id]);

  const dueChips = useMemo(() => [15, 30, 45, 60], []);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!s.companyId) e.company = t('err.invoice.companyRequired');
    if (total === null || total <= 0) e.total = t('err.invoice.totalInvalid');
    if (!editing && (paidNow === null || (total !== null && paidNow > total))) e.paidNow = paidNow === null ? t('err.payment.amountInvalid') : t('err.invoice.paidExceedsTotal');
    if (editing && total !== null && total < alreadyPaid) e.total = t('err.invoice.totalBelowPaid', { paid: minorToInput(alreadyPaid) });
    if (dup && !s.allowDuplicate) e.number = t('duplicateNumber');
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (mode: 'save' | 'new') => {
    if (!validate()) return;
    setSaving(mode);
    const input = { companyId: s.companyId, number: s.number, invoiceDate: s.invoiceDate, receivedDate: s.receivedDate, total: total!, dueDate: s.dueDate, notes: s.notes };
    try {
      if (editing) {
        await updateInvoice(id!, input, { pages: toSlots(s.pages), allowDuplicateNumber: s.allowDuplicate });
        clearDraft();
        toast(t('saved'));
        nav(`/invoices/${id}`, { replace: true });
      } else {
        const newId = await createInvoice(input, { pages: s.pages.map((p) => p.page!).filter(Boolean), paidNow: paidNow ?? 0, paidMethodId: s.methodId, allowDuplicateNumber: s.allowDuplicate });
        clearDraft();
        toast(t('invoiceSaved'), 'ok', { label: t('open'), run: () => nav(`/invoices/${newId}`) });
        if (mode === 'new') set(() => ({ ...blank(s.companyId), methodId: s.methodId }));
        else nav(`/invoices/${newId}`, { replace: true });
      }
    } catch (e) {
      if (e instanceof LedgerError && e.code === 'invoice.duplicateNumber') setErrors({ number: t('duplicateNumber') });
      toast(errText(e), 'error');
    } finally {
      setSaving(null);
    }
  };

  if (!l || (editing && s.loadedId !== id)) return <TopBar back title={t('editInvoice')} />;

  return (
    <>
      <TopBar back={editing ? `/invoices/${id}` : '/invoices'} title={editing ? t('editInvoice') : t('newInvoice')} sub={s.pages.length ? t('pagesN', { n: pageCountOf(s.pages) }) : undefined} />
      <Page nav={false}>
        <section>
          <h2 className="section-title mb-2.5 px-1">{t('documents')}</h2>
          <DocumentPanel pages={s.pages} onChange={(pages) => set({ pages })} />
        </section>

        <section className="mt-6 space-y-4">
          <Field label={t('company')} error={errors.company}>
            <CompanyPicker value={s.companyId} onChange={(companyId) => set({ companyId, allowDuplicate: false })} disabled={companyLocked} invalid={!!errors.company} />
          </Field>

          <Field label={t('invoiceTotal')} error={errors.total}>
            <MoneyInput big value={s.total} onChange={(e) => set({ total: e.target.value })} placeholder="0" invalid={!!errors.total} />
          </Field>

          {!editing && (
            <div className="grid grid-cols-2 gap-2.5">
              <Field label={t('paidOnReceipt')} error={errors.paidNow}>
                <MoneyInput value={s.paidNow} onChange={(e) => set({ paidNow: e.target.value })} placeholder="0" invalid={!!errors.paidNow} />
              </Field>
              <Field label={t('remainingAuto')}>
                <div className={cx('field num flex items-center bg-surface-2 font-semibold', remaining !== null && remaining < 0 && 'text-bad')} dir="ltr">
                  {remaining !== null ? <Money v={Math.max(0, remaining)} /> : '—'}
                </div>
              </Field>
            </div>
          )}
          {!editing && paidNow !== null && paidNow > 0 && (
            <Field label={t('paymentMethod')}>
              <div className="scroll-x -mx-4 flex gap-2 px-4">
                {methods.filter((m) => !m.archived).map((m) => (
                  <Chip key={m.id} active={s.methodId === m.id} onClick={() => set({ methodId: m.id })}>{m.name}</Chip>
                ))}
              </div>
            </Field>
          )}
          {editing && alreadyPaid > 0 && (
            <div className="flex justify-between rounded-2xl bg-surface-2 px-4 py-3 text-[14px]">
              <span className="text-ink-2">{t('paid')}: <Money v={alreadyPaid} className="font-semibold" /></span>
              <span className="text-ink-2">{t('remaining')}: <Money v={Math.max(0, remaining ?? 0)} className="font-semibold" /></span>
            </div>
          )}

          <Field label={t('invoiceNumber')} hint={t('invoiceNumberHint')} error={errors.number} optional>
            <TextInput value={s.number} onChange={(e) => set({ number: e.target.value, allowDuplicate: false })} dir="ltr" className="num text-start" autoComplete="off" aria-invalid={!!errors.number || undefined} />
          </Field>
          {dup && (
            <div className="rounded-2xl border border-bad/30 bg-bad-soft p-3.5 text-[13.5px]">
              <div className="flex items-start gap-2 font-semibold text-bad">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden /> {t('duplicateNumber')}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <Link to={`/invoices/${dup.id}`} className="inline-flex h-9 items-center rounded-lg bg-surface px-3 font-semibold text-ink">{t('openExisting')}</Link>
                <label className="inline-flex cursor-pointer items-center gap-2 text-ink-2">
                  <input type="checkbox" checked={s.allowDuplicate} onChange={(e) => set({ allowDuplicate: e.target.checked })} className="h-4 w-4 accent-[#101D2C]" />
                  {t('saveAnyway')}
                </label>
              </div>
            </div>
          )}
          {!dup && similar.length > 0 && (
            <div className="flex items-start gap-2 rounded-2xl border border-warn/30 bg-warn-soft p-3.5 text-[13px] text-ink-2">
              <AlertTriangle size={17} className="mt-0.5 shrink-0 text-warn" aria-hidden />
              <span>
                {t('similarWarning', { n: similar.length })}{' '}
                <Link to={`/invoices/${similar[0].id}`} className="font-semibold text-ink underline">{t('openExisting')}</Link>
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <Field label={t('invoiceDate')}>
              <TextInput type="date" value={s.invoiceDate} max={todayISO()} onChange={(e) => set({ invoiceDate: e.target.value || todayISO() })} />
            </Field>
            <Field label={t('receivedDate')}>
              <TextInput type="date" value={s.receivedDate} onChange={(e) => set({ receivedDate: e.target.value || todayISO() })} />
            </Field>
          </div>

          <Field label={t('dueDate')} optional>
            <TextInput type="date" aria-label={t('dueDate')} value={s.dueDate} min={s.invoiceDate} onChange={(e) => set({ dueDate: e.target.value })} />
            <div className="scroll-x -mx-4 mt-2 flex gap-2 px-4">
              <Chip active={!s.dueDate} onClick={() => set({ dueDate: '' })}>{t('noDueDate')}</Chip>
              {dueChips.map((n) => {
                const d = addDays(s.receivedDate, n);
                return (
                  <Chip key={n} active={s.dueDate === d} onClick={() => set({ dueDate: d })}>
                    <CalendarDays size={13} aria-hidden /> {t('plusDays', { n })}
                  </Chip>
                );
              })}
            </div>
          </Field>

          <Field label={t('notes')} optional>
            <TextArea value={s.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
          </Field>
          {!s.pages.length && <p className="px-1 text-[12.5px] text-ink-3">{t('noDocWarning')}</p>}
        </section>
      </Page>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl gap-2.5 px-4 py-3">
          {!editing && (
            <Button variant="secondary" size="lg" className="flex-1" loading={saving === 'new'} disabled={!!saving} onClick={() => submit('new')}>
              {t('saveAndNew')}
            </Button>
          )}
          <Button size="lg" icon={Check} className="flex-[1.4]" loading={saving === 'save'} disabled={!!saving} onClick={() => submit('save')}>
            {t('save')}
          </Button>
        </div>
      </div>
    </>
  );
}
