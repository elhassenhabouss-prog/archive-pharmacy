import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Check, ImagePlus, Trash2 } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useSettings } from '../app/settings';
import { Button, Field, TextArea, TextInput } from '../ui/core';
import { useOverlay } from '../ui/overlay';
import { CompanyAvatar, useObjectUrl } from '../ui/media';
import { useDraft } from '../features/drafts';
import { saveCompany } from '../db/repo';
import { db } from '../db/db';
import { compressImage } from '../docs/process';

interface S {
  name: string;
  phone: string;
  address: string;
  contact: string;
  notes: string;
  logo: Blob | null | undefined;
  logoFileId: string | null;
  loaded: boolean;
}

export default function CompanyForm() {
  const { id } = useParams();
  const { t } = useSettings();
  const { toast } = useOverlay();
  const errText = useErrorText();
  const nav = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [s, set, clear] = useDraft<S>(id ? `company:${id}` : 'company:new', () => ({ name: '', phone: '', address: '', contact: '', notes: '', logo: undefined, logoFileId: null, loaded: !id }));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const logoUrl = useObjectUrl(s.logo ?? null);

  useEffect(() => {
    if (!id || s.loaded) return;
    db.companies.get(id).then((c) => c && set({ name: c.name, phone: c.phone, address: c.address, contact: c.contact, notes: c.notes, logoFileId: c.logoFileId, loaded: true }));
  }, [id, s.loaded, set]);

  const submit = async () => {
    if (!s.name.trim()) return setErr(t('err.company.nameRequired'));
    setSaving(true);
    try {
      const cid = await saveCompany({ name: s.name, phone: s.phone, address: s.address, contact: s.contact, notes: s.notes, logo: s.logo }, id);
      clear();
      toast(t('saved'));
      nav(`/companies/${cid}`, { replace: true });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setSaving(false);
    }
  };

  if (!s.loaded) return <TopBar back />;
  return (
    <>
      <TopBar back={id ? `/companies/${id}` : '/companies'} title={id ? t('editCompany') : t('newCompany')} />
      <Page nav={false}>
        <div className="flex items-center gap-4">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="h-20 w-20 rounded-[30%] object-cover" />
          ) : s.logo === null ? (
            <CompanyAvatar name={s.name || '?'} size={80} />
          ) : (
            <CompanyAvatar name={s.name || '?'} logoFileId={s.logoFileId} size={80} />
          )}
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-ink-2">{t('companyLogo')} <span className="text-ink-3">({t('optional')})</span></span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" icon={ImagePlus} onClick={() => fileRef.current?.click()}>{t('add')}</Button>
              {(s.logo || (s.logoFileId && s.logo !== null)) && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => set({ logo: null })}>{t('delete')}</Button>}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  set({ logo: await compressImage(file, 512, 0.88) });
                } catch {
                  toast(t('fileUnsupported'), 'error');
                }
              }}
            />
          </div>
        </div>
        <div className="mt-6 space-y-4">
          <Field label={t('companyName')} error={err}>
            <TextInput value={s.name} onChange={(e) => { set({ name: e.target.value }); setErr(null); }} autoFocus={!id} aria-invalid={!!err || undefined} />
          </Field>
          <Field label={t('phone')} optional>
            <TextInput value={s.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" dir="ltr" className="num text-start" />
          </Field>
          <Field label={t('contactPerson')} optional>
            <TextInput value={s.contact} onChange={(e) => set({ contact: e.target.value })} />
          </Field>
          <Field label={t('address')} optional>
            <TextInput value={s.address} onChange={(e) => set({ address: e.target.value })} />
          </Field>
          <Field label={t('notes')} optional>
            <TextArea value={s.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} />
          </Field>
        </div>
      </Page>
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl">
        <div className="mx-auto max-w-3xl px-4 py-3">
          <Button size="lg" block icon={Check} loading={saving} onClick={submit}>{t('save')}</Button>
        </div>
      </div>
    </>
  );
}
