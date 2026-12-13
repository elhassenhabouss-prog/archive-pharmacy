import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Camera, Check, ListChecks, Trash2, Wand2 } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useLedger, useLedgerCtx } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, Chip, EmptyState, Field, Money, MoneyInput, Segmented, StatusBadge, TextArea, TextInput, cx, useFormat } from '../ui/core';
import { Sheet, useOverlay } from '../ui/overlay';
import { useObjectUrl, useStoredFile } from '../ui/media';
import { CompanyPicker } from '../features/CompanyPicker';
import { useDraft } from '../features/drafts';
import { settlementOrder, suggestAllocation } from '../domain/ledger';
import { createPayment, updatePayment } from '../db/repo';
import { minorToInput, parseMoney, type Minor } from '../lib/money';
import { todayISO } from '../lib/dates';
import { compressImage } from '../docs/process';

interface S {
  companyId: string;
  mode: 'specific' | 'general';
  invoiceId: string;
  amount: string;
  date: string;
  methodId: string;
  reference: string;
  notes: string;
  receipt: Blob | null | undefined;
  alloc: Record<string, string>;
  manual: boolean;
  loaded: string | null;
}

export default function PaymentForm() {
  const { id } = useParams();
  const editing = !!id;
  const [sp] = useSearchParams();
  const l = useLedger();
  const { methods, methodName } = useLedgerCtx();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const { toast } = useOverlay();
  const errText = useErrorText();
  const presetInvoice = sp.get('invoice') ?? '';
  const [s, set, clear] = useDraft<S>(editing ? `payment:${id}` : `payment:new:${sp.get('company') ?? ''}:${presetInvoice}`, () => ({
    companyId: sp.get('company') ?? '',
    mode: presetInvoice || !sp.get('company') ? 'specific' : 'general',
    invoiceId: presetInvoice,
    amount: '',
    date: todayISO(),
    methodId: 'cash',
    reference: '',
    notes: '',
    receipt: undefined,
    alloc: {},
    manual: false,
    loaded: null,
  }));
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const prevPayment = editing && l ? l.paymentById.get(id!) : undefined;
  const existingReceipt = useObjectUrl(useStoredFile(s.receipt === undefined ? prevPayment?.receiptFileId : null));
  const newReceipt = useObjectUrl(s.receipt ?? null);

  // Prefill when editing.
  useEffect(() => {
    if (!editing || !l || s.loaded === id) return;
    const p = l.paymentById.get(id!);
    if (!p) return;
    const allocs = l.allocationsByPayment.get(p.id) ?? [];
    set({
      companyId: p.companyId,
      mode: allocs.length === 1 ? 'specific' : 'general',
      invoiceId: allocs.length === 1 ? allocs[0].invoiceId : '',
      amount: minorToInput(p.amount),
      date: p.date,
      methodId: p.methodId,
      reference: p.reference,
      notes: p.notes,
      alloc: Object.fromEntries(allocs.map((a) => [a.invoiceId, minorToInput(a.amount)])),
      manual: true,
      loaded: id!,
    });
  }, [editing, l, id, s.loaded, set]);

  /** this payment's previous share per invoice (counts as available again) */
  const prevShare = useMemo(() => {
    const m = new Map<string, Minor>();
    if (editing && l) for (const a of l.allocationsByPayment.get(id!) ?? []) m.set(a.invoiceId, a.amount);
    return m;
  }, [editing, l, id]);

  const open = useMemo(() => {
    if (!l || !s.companyId) return [];
    const views = l.invoices.filter((v) => v.invoice.companyId === s.companyId).map((v) => ({ ...v, remaining: v.remaining + (prevShare.get(v.invoice.id) ?? 0) }));
    return settlementOrder(views).map((v) => ({ v, available: v.remaining }));
  }, [l, s.companyId, prevShare]);

  const outstanding = open.reduce((a, o) => a + o.available, 0);
  const amount = parseMoney(s.amount);

  // General mode: keep the oldest-first suggestion in sync until the user edits lines.
  useEffect(() => {
    if (s.mode !== 'general' || s.manual) return;
    const sug = amount ? suggestAllocation(amount, open.map((o) => ({ invoiceId: o.v.invoice.id, available: o.available }))) : new Map();
    const next = Object.fromEntries([...sug].map(([k, v]) => [k, minorToInput(v)]));
    if (JSON.stringify(next) !== JSON.stringify(s.alloc)) set({ alloc: next });
  }, [s.mode, s.manual, amount, open, s.alloc, set]);

  const lines: { invoiceId: string; amount: Minor }[] = useMemo(() => {
    if (s.mode === 'specific') return s.invoiceId && amount ? [{ invoiceId: s.invoiceId, amount }] : [];
    // empty or zero lines are ignored; unparsable text is kept as -1 to flag it
    return Object.entries(s.alloc).flatMap(([invoiceId, txt]) => {
      if (!txt.trim()) return [];
      const a = parseMoney(txt);
      return a === 0 ? [] : [{ invoiceId, amount: a ?? -1 }];
    });
  }, [s.mode, s.invoiceId, s.alloc, amount]);
  const allocated = lines.reduce((a, x) => a + Math.max(0, x.amount), 0);
  const badLine = lines.find((x) => {
    const o = open.find((o) => o.v.invoice.id === x.invoiceId);
    return x.amount < 0 || !o || x.amount > o.available;
  });

  const check = (): string | null => {
    if (!s.companyId) return t('err.payment.companyRequired');
    if (amount === null || amount <= 0) return t('err.payment.amountInvalid');
    if (amount > outstanding) return t('exceedsOutstanding', { max: f.money(outstanding) });
    if (!s.methodId) return t('err.payment.methodRequired');
    if (s.mode === 'specific' && !s.invoiceId) return t('chooseInvoice');
    if (badLine) {
      const o = open.find((o) => o.v.invoice.id === badLine.invoiceId);
      return t('err.payment.exceedsInvoice', { ref: o?.v.invoice.number || o?.v.invoice.ref || '', open: f.money(o?.available ?? 0) });
    }
    if (!lines.length) return t('err.payment.noAllocation');
    if (allocated !== amount) return t('err.payment.allocationMismatch', { allocated: f.money(allocated), amount: f.money(amount) });
    return null;
  };

  const submit = async () => {
    setSaving(true);
    const input = { companyId: s.companyId, amount: amount!, date: s.date, methodId: s.methodId, reference: s.reference, notes: s.notes, allocations: lines, receipt: s.receipt };
    try {
      const pid = editing ? (await updatePayment(id!, input), id!) : await createPayment(input);
      clear();
      setReview(false);
      toast(t('paymentSaved'));
      nav(`/payments/${pid}`, { replace: true });
    } catch (e) {
      setReview(false);
      setErr(errText(e));
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!l || (editing && s.loaded !== id)) return <TopBar back title={t('editPayment')} />;
  const selected = open.find((o) => o.v.invoice.id === s.invoiceId);

  return (
    <>
      <TopBar back={editing ? `/payments/${id}` : '/payments'} title={editing ? t('editPayment') : t('newPayment')} />
      <Page nav={false}>
        <div className="space-y-4">
          <Field label={t('company')}>
            <CompanyPicker value={s.companyId} disabled={editing} onChange={(companyId) => set({ companyId, invoiceId: '', alloc: {}, manual: false })} />
          </Field>
          {s.companyId && (
            <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3">
              <span className="text-[13px] text-ink-2">{t('companyOutstanding')}</span>
              <Money v={outstanding} className="text-[17px] font-semibold" />
            </div>
          )}
          {s.companyId && open.length === 0 && <EmptyState icon={ListChecks} title={t('noOpenInvoices')} compact />}

          {s.companyId && open.length > 0 && (
            <>
              <Segmented
                value={s.mode}
                onChange={(mode) => set({ mode, manual: false, alloc: {} })}
                options={[
                  { value: 'specific', label: t('modeSpecific') },
                  { value: 'general', label: t('modeGeneral') },
                ]}
              />
              <Field label={t('paymentAmount')}>
                <MoneyInput big value={s.amount} onChange={(e) => { set({ amount: e.target.value }); setErr(null); }} placeholder="0" invalid={amount !== null && amount > outstanding} />
              </Field>
              {amount !== null && amount > outstanding && <p className="-mt-2 text-[13px] font-medium text-bad">{t('exceedsOutstanding', { max: f.money(outstanding) })}</p>}

              {s.mode === 'specific' ? (
                <Field label={t('chooseInvoice')}>
                  <div className="space-y-2">
                    {open.map(({ v, available }) => {
                      const active = s.invoiceId === v.invoice.id;
                      return (
                        <button
                          key={v.invoice.id}
                          type="button"
                          onClick={() => set({ invoiceId: v.invoice.id, amount: s.amount && !active ? s.amount : minorToInput(available) })}
                          className={cx('flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition-colors', active ? 'border-brand bg-gold-soft/60 dark:border-gold' : 'border-line bg-surface hover:bg-surface-2')}
                        >
                          <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2', active ? 'border-brand bg-brand dark:border-gold dark:bg-gold' : 'border-line-strong')}>
                            {active && <Check size={12} className="text-white dark:text-[#101D2C]" strokeWidth={3} aria-hidden />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="num truncate text-[14px] font-semibold" dir="auto">{v.invoice.number ? `№ ${v.invoice.number}` : v.invoice.ref}</div>
                            <div className="num text-[12px] text-ink-3">{f.date(v.invoice.invoiceDate)}{v.invoice.dueDate && ` · ${t('dueDate')} ${f.date(v.invoice.dueDate)}`}</div>
                          </div>
                          <div className="text-end">
                            <Money v={available} className="text-[14.5px] font-semibold" />
                            <div><StatusBadge status={v.status} overdue={v.overdue} size="sm" /></div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </Field>
              ) : (
                <Field label={t('allocation')}>
                  <div className="card overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                      <Button size="sm" variant="subtle" icon={Wand2} onClick={() => set({ manual: false })} disabled={!amount}>{t('suggestOldest')}</Button>
                      <span className={cx('num text-[12.5px] font-semibold', allocated === amount ? 'text-ok' : 'text-warn')}>
                        {t('allocated')} {f.money(allocated)} / {f.money(amount ?? 0)}
                      </span>
                    </div>
                    <div className="divide-y divide-line">
                      {open.map(({ v, available }) => {
                        const txt = s.alloc[v.invoice.id] ?? '';
                        const val = parseMoney(txt) ?? 0;
                        const over = val > available;
                        return (
                          <div key={v.invoice.id} className="flex items-center gap-3 px-3 py-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="num truncate text-[13.5px] font-semibold" dir="auto">{v.invoice.number ? `№ ${v.invoice.number}` : v.invoice.ref}</div>
                              <div className="num text-[11.5px] text-ink-3">
                                {f.date(v.invoice.dueDate || v.invoice.invoiceDate)} · {t('remaining')} {f.money(available)}
                              </div>
                              {val > 0 && !over && <div className="num text-[11.5px] font-medium text-ok">{t('afterPayment')}: {f.money(available - val)}</div>}
                            </div>
                            <input
                              inputMode="decimal"
                              dir="ltr"
                              value={txt}
                              placeholder="0"
                              aria-label={`${t('allocation')} ${v.invoice.number || v.invoice.ref}`}
                              aria-invalid={over || undefined}
                              onChange={(e) => set({ manual: true, alloc: { ...s.alloc, [v.invoice.id]: e.target.value } })}
                              className={cx('field num h-11 min-h-0 w-[118px] py-0 text-end text-[14.5px] font-semibold', over && 'border-bad text-bad')}
                            />
                          </div>
                        );
                      })}
                    </div>
                    {amount !== null && allocated !== amount && (
                      <div className="num border-t border-line bg-warn-soft px-3 py-2 text-[12.5px] font-medium text-warn">
                        {t('unallocated')}: {f.money(amount - allocated)}
                      </div>
                    )}
                  </div>
                </Field>
              )}

              <Field label={t('paymentMethod')}>
                <div className="flex flex-wrap gap-2">
                  {methods.filter((m) => !m.archived || m.id === s.methodId).map((m) => (
                    <Chip key={m.id} active={s.methodId === m.id} onClick={() => set({ methodId: m.id })}>{m.name}</Chip>
                  ))}
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label={t('paymentDate')}>
                  <TextInput type="date" value={s.date} max={todayISO()} onChange={(e) => set({ date: e.target.value || todayISO() })} />
                </Field>
                <Field label={t('reference')} optional>
                  <TextInput value={s.reference} onChange={(e) => set({ reference: e.target.value })} dir="ltr" className="num text-start" />
                </Field>
              </div>
              <Field label={t('receipt')} optional>
                {newReceipt || existingReceipt ? (
                  <div className="flex items-center gap-3">
                    <img src={newReceipt ?? existingReceipt!} alt="" className="h-20 w-16 rounded-lg border border-line object-cover" />
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => set({ receipt: null })}>{t('delete')}</Button>
                  </div>
                ) : (
                  <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-[14px] font-semibold text-ink-2 hover:bg-surface-2">
                    <Camera size={18} aria-hidden /> {t('add')}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) {
                          try {
                            set({ receipt: await compressImage(file, 1800, 0.88) });
                          } catch {
                            toast(t('fileUnsupported'), 'error');
                          }
                        }
                      }}
                    />
                  </label>
                )}
              </Field>
              <Field label={t('notes')} optional>
                <TextArea value={s.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
              </Field>
              {selected && s.mode === 'specific' && amount !== null && amount > 0 && amount <= selected.available && (
                <p className="num px-1 text-[13px] text-ink-2">{t('afterPayment')}: <span className="font-semibold">{f.money(selected.available - amount)}</span> MRU</p>
              )}
            </>
          )}
          {err && <p className="rounded-xl bg-bad-soft px-3 py-2.5 text-[13.5px] font-medium text-bad" role="alert">{err}</p>}
        </div>
      </Page>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl">
        <div className="mx-auto max-w-3xl px-4 py-3">
          <Button size="lg" block icon={ListChecks} disabled={!s.companyId || !open.length} onClick={() => { const e = check(); setErr(e); if (!e) setReview(true); }}>
            {t('reviewPayment')}
          </Button>
        </div>
      </div>

      <Sheet
        open={review}
        onClose={() => setReview(false)}
        title={t('reviewPayment')}
        footer={
          <div className="flex gap-2.5">
            <Button variant="secondary" block onClick={() => setReview(false)}>{t('edit')}</Button>
            <Button block icon={Check} loading={saving} onClick={submit}>{t('confirm')}</Button>
          </div>
        }
      >
        <p className="mb-3 text-[13px] text-ink-3">{t('reviewText')}</p>
        <div className="rounded-2xl bg-surface-2 p-4">
          <div className="text-[12.5px] text-ink-3">{t('paymentAmount')}</div>
          <Money v={amount ?? 0} className="text-[26px] font-semibold text-ok" />
          <div className="num mt-1 text-[13px] text-ink-2">{l.companyById.get(s.companyId)?.name} · {methodName(s.methodId)} · {f.date(s.date)}</div>
        </div>
        <h3 className="mb-2 mt-4 text-[13.5px] font-semibold">{t('coversInvoices')}</h3>
        <div className="divide-y divide-line rounded-2xl border border-line">
          {lines.map((x) => {
            const o = open.find((o) => o.v.invoice.id === x.invoiceId)!;
            return (
              <div key={x.invoiceId} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13.5px]">
                <div className="min-w-0">
                  <div className="num truncate font-semibold" dir="auto">{o.v.invoice.number ? `№ ${o.v.invoice.number}` : o.v.invoice.ref}</div>
                  <div className="num text-[12px] text-ink-3">{t('afterPayment')}: {f.money(o.available - x.amount)} {o.available - x.amount === 0 && `· ${t('stPaid')}`}</div>
                </div>
                <Money v={x.amount} className="font-semibold" />
              </div>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}
