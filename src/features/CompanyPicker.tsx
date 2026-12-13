import { useMemo, useState } from 'react';
import { Building2, Check, ChevronDown, Plus, Search } from 'lucide-react';
import { useLedger } from '../app/ledger';
import { useSettings } from '../app/settings';
import { useErrorText } from '../app/shell';
import { Button, Field, Money, TextInput, cx } from '../ui/core';
import { Sheet, useOverlay } from '../ui/overlay';
import { CompanyAvatar } from '../ui/media';
import { companyMatches } from './search';
import { saveCompany } from '../db/repo';

/** Company selector with search and inline creation (form data is kept). */
export function CompanyPicker({ value, onChange, disabled, invalid }: { value: string; onChange: (id: string) => void; disabled?: boolean; invalid?: boolean }) {
  const l = useLedger();
  const { t } = useSettings();
  const { toast } = useOverlay();
  const errText = useErrorText();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const selected = value ? l?.companyById.get(value) : undefined;

  const list = useMemo(() => {
    if (!l) return [];
    return [...l.summaries.values()]
      .filter((s) => !s.company.archived && companyMatches(s.company, q))
      .sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : -1));
  }, [l, q]);

  const create = async () => {
    setSaving(true);
    try {
      const id = await saveCompany({ name, phone });
      onChange(id);
      setAdding(false);
      setOpen(false);
      setName('');
      setPhone('');
      toast(t('saved'));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-invalid={invalid || undefined}
        className={cx('field flex items-center gap-3 text-start disabled:opacity-60', invalid && 'border-bad')}
      >
        {selected ? (
          <>
            <CompanyAvatar name={selected.name} logoFileId={selected.logoFileId} size={30} />
            <span className="flex-1 truncate font-semibold">{selected.name}</span>
          </>
        ) : (
          <>
            <Building2 size={20} className="text-ink-3" aria-hidden />
            <span className="flex-1 text-ink-3">{t('selectCompany')}</span>
          </>
        )}
        <ChevronDown size={18} className="text-ink-3" aria-hidden />
      </button>

      <Sheet open={open} onClose={() => { setOpen(false); setAdding(false); }} title={adding ? t('addNewCompany') : t('selectCompany')} size="lg">
        {adding ? (
          <div className="space-y-4 pt-1">
            <Field label={t('companyName')}>
              <TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim() && create()} />
            </Field>
            <Field label={t('phone')} optional>
              <TextInput value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" dir="ltr" className="num text-start" />
            </Field>
            <div className="flex gap-2.5 pt-1">
              <Button variant="secondary" block onClick={() => setAdding(false)}>{t('back')}</Button>
              <Button block loading={saving} disabled={!name.trim()} onClick={create}>{t('save')}</Button>
            </div>
          </div>
        ) : (
          <div className="pt-1">
            <div className="relative mb-3">
              <Search size={18} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-3" aria-hidden />
              <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchCompany')} className="ps-10" autoFocus />
            </div>
            <button type="button" onClick={() => { setAdding(true); setName(q); }} className="mb-2 flex w-full items-center gap-3 rounded-2xl border border-dashed border-line-strong p-3 text-start font-semibold text-gold-ink hover:bg-surface-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-soft"><Plus size={19} aria-hidden /></span>
              {t('addNewCompany')}{q && <span className="truncate text-ink-2">«{q}»</span>}
            </button>
            <div className="divide-y divide-line">
              {list.map((s) => (
                <button key={s.company.id} type="button" onClick={() => { onChange(s.company.id); setOpen(false); setQ(''); }} className="flex w-full items-center gap-3 px-1 py-2.5 text-start hover:bg-surface-2">
                  <CompanyAvatar name={s.company.name} logoFileId={s.company.logoFileId} size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{s.company.name}</div>
                    {s.due > 0 && <div className="text-[12.5px] text-ink-3">{t('remaining')} <Money v={s.due} unit={false} /></div>}
                  </div>
                  {value === s.company.id && <Check size={19} className="text-ok" aria-hidden />}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
