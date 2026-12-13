import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Archive, ArchiveRestore, Building, Check, Database, Globe, ImagePlus, Info, Lock, Pencil, Plus, ShieldCheck, Trash2, Wallet } from 'lucide-react';
import { Page, TopBar, useErrorText } from '../app/shell';
import { useLedgerCtx } from '../app/ledger';
import { useSettings, type Lang, type Theme } from '../app/settings';
import { Button, Field, IconButton, Segmented, Select, TextInput, Toggle, useFormat } from '../ui/core';
import { Sheet, useOverlay } from '../ui/overlay';
import { useObjectUrl, useStoredFile } from '../ui/media';
import { db, SCHEMA_VERSION } from '../db/db';
import { deleteMethod, saveMethod, setMethodArchived, setSetting } from '../db/repo';
import { checkIntegrity, storageBreakdown } from '../backup/backup';
import { compressImage } from '../docs/process';
import { hashPin } from '../features/lock';
import { uid } from '../lib/id';
import { nowStamp } from '../lib/dates';
import mark from '../assets/mark.svg';

declare const __APP_VERSION__: string;

function Group({ title, icon: Icon, children }: { title: string; icon: typeof Info; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 flex items-center gap-2 px-1 text-[13px] font-semibold text-ink-3">
        <Icon size={15} aria-hidden /> {title}
      </h2>
      <div className="card divide-y divide-line">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[14.5px] font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

export default function Settings() {
  const { t, settings, update } = useSettings();
  const { methods } = useLedgerCtx();
  const { toast, confirm } = useOverlay();
  const errText = useErrorText();
  const nav = useNavigate();
  const f = useFormat();
  const logo = useObjectUrl(useStoredFile(settings.orgLogoFileId));
  const logoRef = useRef<HTMLInputElement>(null);
  const [org, setOrg] = useState({ name: settings.orgName, phone: settings.orgPhone, address: settings.orgAddress });
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persisted: boolean; docs: number; thumbs: number; other: number; files: number } | null>(null);
  const [methodEdit, setMethodEdit] = useState<{ id?: string; name: string } | null>(null);
  const [pinSheet, setPinSheet] = useState(false);
  const [pin, setPin] = useState({ a: '', b: '', err: '' });

  useEffect(() => {
    setOrg({ name: settings.orgName, phone: settings.orgPhone, address: settings.orgAddress });
  }, [settings.orgName, settings.orgPhone, settings.orgAddress]);

  const loadStorage = async () => {
    const est = (await navigator.storage?.estimate?.()) ?? {};
    const persisted = (await navigator.storage?.persisted?.()) ?? false;
    const b = await storageBreakdown();
    setStorage({ usage: est.usage, quota: est.quota, persisted, docs: b.docs, thumbs: b.thumbs, other: b.other, files: b.fileCount });
  };
  useEffect(() => {
    loadStorage();
  }, []);

  const saveOrg = async () => {
    await update('orgName', org.name.trim());
    await update('orgPhone', org.phone.trim());
    await update('orgAddress', org.address.trim());
    toast(t('saved'));
  };

  const setLogo = async (file?: File) => {
    if (!file) return;
    try {
      const blob = await compressImage(file, 512, 0.9);
      const id = uid();
      await db.transaction('rw', db.files, db.settings, async () => {
        if (settings.orgLogoFileId) await db.files.delete(settings.orgLogoFileId);
        await db.files.add({ id, blob, mime: blob.type, size: blob.size, name: 'org-logo', createdAt: nowStamp() });
        await db.settings.put({ key: 'orgLogoFileId', value: id });
      });
    } catch {
      toast(t('fileUnsupported'), 'error');
    }
  };
  const removeLogo = async () => {
    await db.transaction('rw', db.files, db.settings, async () => {
      if (settings.orgLogoFileId) await db.files.delete(settings.orgLogoFileId);
      await db.settings.put({ key: 'orgLogoFileId', value: null });
    });
  };

  const notifToggle = async (on: boolean) => {
    if (!on) return update('systemNotifications', false);
    if (typeof Notification === 'undefined') return toast(t('notifUnsupported'), 'warn');
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') return toast(t('notifDenied'), 'warn');
    await update('lastNotifiedDate', null);
    await update('systemNotifications', true);
  };

  const savePin = async () => {
    if (!/^\d{4,8}$/.test(pin.a)) return setPin((p) => ({ ...p, err: t('newPin') }));
    if (pin.a !== pin.b) return setPin((p) => ({ ...p, err: t('pinMismatch') }));
    const salt = uid();
    await setSetting('pinSalt', salt);
    await setSetting('pinHash', await hashPin(pin.a, salt));
    await setSetting('pinLength', pin.a.length);
    setPinSheet(false);
    setPin({ a: '', b: '', err: '' });
    toast(t('saved'));
  };

  const runIntegrity = async () => {
    const errs = await checkIntegrity();
    if (!errs.length) toast(t('integrityOk'));
    else toast(`${t('errorsFound')}: ${errs.length} — ${errs[0]}`, 'error');
  };

  const pct = storage?.usage && storage.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : 0;

  return (
    <>
      <TopBar back="/more" title={t('settings')} />
      <Page>
        <Group title={t('organization')} icon={Building}>
          <div className="space-y-4 p-4">
            <div className="flex items-center gap-4">
              <img src={logo ?? mark} alt="" className="h-16 w-16 rounded-2xl border border-line object-cover" />
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" icon={ImagePlus} onClick={() => logoRef.current?.click()}>{t('orgLogo')}</Button>
                {settings.orgLogoFileId && <IconButton icon={Trash2} label={t('delete')} tone="danger" onClick={removeLogo} />}
              </div>
              <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => { setLogo(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            <Field label={t('orgName')}><TextInput value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label={t('phone')}><TextInput value={org.phone} onChange={(e) => setOrg({ ...org, phone: e.target.value })} dir="ltr" className="num text-start" inputMode="tel" /></Field>
              <Field label={t('address')}><TextInput value={org.address} onChange={(e) => setOrg({ ...org, address: e.target.value })} /></Field>
            </div>
            <Button size="sm" icon={Check} onClick={saveOrg} disabled={org.name === settings.orgName && org.phone === settings.orgPhone && org.address === settings.orgAddress}>{t('save')}</Button>
          </div>
        </Group>

        <Group title={t('appearance')} icon={Globe}>
          <div className="space-y-3 p-4">
            <Field label={t('language')}>
              <Segmented<Lang> value={settings.lang} onChange={(v) => update('lang', v)} options={[{ value: 'ar', label: 'العربية' }, { value: 'fr', label: 'Français' }]} />
            </Field>
            <Field label={t('theme')}>
              <Segmented<Theme> value={settings.theme} onChange={(v) => update('theme', v)} options={[{ value: 'light', label: t('themeLight') }, { value: 'dark', label: t('themeDark') }, { value: 'system', label: t('themeSystem') }]} />
            </Field>
          </div>
        </Group>

        <Group title={t('numbersDates')} icon={Info}>
          <Row label={t('grouping')} hint={f.money(123456789)}>
            <Select value={settings.grouping} onChange={(e) => update('grouping', e.target.value as typeof settings.grouping)} className="h-10 min-h-0 w-36 py-0">
              <option value="space">1 234 567</option>
              <option value="comma">1,234,567</option>
              <option value="dot">1.234.567</option>
            </Select>
          </Row>
          <Row label={t('dateFormat')} hint={f.date('2026-12-31')}>
            <Select value={settings.dateFormat} onChange={(e) => update('dateFormat', e.target.value as typeof settings.dateFormat)} className="h-10 min-h-0 w-36 py-0">
              <option value="dmy">31/12/2026</option>
              <option value="ymd">2026-12-31</option>
            </Select>
          </Row>
          <Row label={t('arabicDigits')}>
            <Toggle checked={settings.arabicDigits} onChange={(v) => update('arabicDigits', v)} label={t('arabicDigits')} />
          </Row>
        </Group>

        <Group title={t('paymentMethods')} icon={Wallet}>
          {methods.map((m) => (
            <div key={m.id} className="flex items-center gap-2 px-4 py-2.5">
              <span className={`flex-1 text-[14.5px] ${m.archived ? 'text-ink-3 line-through' : 'font-medium'}`}>{m.name}</span>
              <IconButton icon={Pencil} label={t('edit')} size={17} onClick={() => setMethodEdit({ id: m.id, name: m.name })} />
              <IconButton icon={m.archived ? ArchiveRestore : Archive} label={m.archived ? t('show') : t('hide')} size={17} onClick={() => setMethodArchived(m.id, !m.archived)} />
              {!m.builtin && (
                <IconButton
                  icon={Trash2}
                  label={t('delete')}
                  size={17}
                  tone="danger"
                  onClick={async () => {
                    try {
                      await deleteMethod(m.id);
                    } catch (e) {
                      toast(errText(e), 'error');
                    }
                  }}
                />
              )}
            </div>
          ))}
          <div className="p-3">
            <Button size="sm" variant="subtle" icon={Plus} onClick={() => setMethodEdit({ name: '' })}>{t('newMethod')}</Button>
          </div>
        </Group>

        <Group title={t('notifications')} icon={Info}>
          <Row label={t('alertLead')}>
            <Select value={String(settings.alertLeadDays)} onChange={(e) => update('alertLeadDays', Number(e.target.value))} className="h-10 min-h-0 w-28 py-0">
              {[1, 2, 3, 5, 7, 14].map((n) => <option key={n} value={n}>{t('days', { n })}</option>)}
            </Select>
          </Row>
          <Row label={t('systemNotif')} hint={t('systemNotifHint')}>
            <Toggle checked={settings.systemNotifications} onChange={notifToggle} label={t('systemNotif')} />
          </Row>
        </Group>

        <Group title={t('storage')} icon={Database}>
          {storage && (
            <div className="space-y-2 p-4 text-[13.5px]">
              {storage.usage !== undefined && storage.quota !== undefined && (
                <>
                  <div className="flex justify-between"><span className="text-ink-3">{t('storageUsed')}</span><span className="num font-semibold" dir="ltr">{fmtBytes(storage.usage)} / {fmtBytes(storage.quota)}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(1, pct)}%` }} /></div>
                </>
              )}
              <div className="flex justify-between"><span className="text-ink-3">{t('docsSize')} ({f.num(storage.files)})</span><span className="num font-medium" dir="ltr">{fmtBytes(storage.docs + storage.other)}</span></div>
              <div className="flex justify-between"><span className="text-ink-3">{t('thumbsSize')}</span><span className="num font-medium" dir="ltr">{fmtBytes(storage.thumbs)}</span></div>
              <div className="flex items-start justify-between gap-3 border-t border-line pt-3">
                <div>
                  <div className="font-medium">{t('persistent')}</div>
                  <div className={`text-[12.5px] ${storage.persisted ? 'text-ok' : 'text-warn'}`}>{storage.persisted ? t('persistentOn') : t('persistentOff')}</div>
                </div>
                {!storage.persisted && navigator.storage?.persist && (
                  <Button size="sm" variant="secondary" onClick={async () => { await navigator.storage.persist(); loadStorage(); }}>{t('requestPersistent')}</Button>
                )}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2 p-3">
            <Button size="sm" variant="subtle" icon={ShieldCheck} onClick={runIntegrity}>{t('integrity')}</Button>
            <Button size="sm" variant="subtle" onClick={() => nav('/backup')}>{t('backup')}</Button>
          </div>
        </Group>

        <Group title={t('security')} icon={Lock}>
          <Row label={t('pinLock')} hint={t('pinHint')}>
            {settings.pinHash ? (
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  if (await confirm({ title: t('removePin'), danger: true })) {
                    await setSetting('pinHash', null);
                    await setSetting('pinSalt', null);
                  }
                }}
              >
                {t('removePin')}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setPinSheet(true)}>{t('setPin')}</Button>
            )}
          </Row>
        </Group>

        <Group title={t('about')} icon={Info}>
          <div className="flex items-center gap-3 p-4">
            <img src={mark} alt="" className="h-12 w-12 rounded-2xl" />
            <div>
              <div className="font-semibold">أرشيف | ARCHIVE</div>
              <div className="text-[12.5px] text-ink-3">{t('appDesc')}</div>
            </div>
          </div>
          <Row label={t('version')}><span className="num text-[13.5px] font-semibold">{__APP_VERSION__}</span></Row>
          <Row label={t('dataSchema')}><span className="num text-[13.5px] font-semibold">{SCHEMA_VERSION}</span></Row>
        </Group>
      </Page>

      <Sheet open={!!methodEdit} onClose={() => setMethodEdit(null)} title={methodEdit?.id ? t('edit') : t('newMethod')}>
        <Field label={t('methodName')}>
          <TextInput value={methodEdit?.name ?? ''} onChange={(e) => setMethodEdit((m) => m && { ...m, name: e.target.value })} autoFocus />
        </Field>
        <Button
          block
          className="mt-4"
          onClick={async () => {
            try {
              await saveMethod(methodEdit!.name, methodEdit!.id);
              setMethodEdit(null);
            } catch (e) {
              toast(errText(e), 'error');
            }
          }}
        >
          {t('save')}
        </Button>
      </Sheet>

      <Sheet open={pinSheet} onClose={() => setPinSheet(false)} title={t('setPin')}>
        <p className="mb-3 text-[13px] text-ink-3">{t('pinHint')}</p>
        <div className="space-y-3">
          <Field label={t('newPin')}><TextInput type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={pin.a} onChange={(e) => setPin({ ...pin, a: e.target.value.replace(/\D/g, ''), err: '' })} className="num tracking-[0.4em]" /></Field>
          <Field label={t('confirmPin')} error={pin.err}><TextInput type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={pin.b} onChange={(e) => setPin({ ...pin, b: e.target.value.replace(/\D/g, ''), err: '' })} className="num tracking-[0.4em]" /></Field>
        </div>
        <Button block className="mt-4" onClick={savePin}>{t('save')}</Button>
      </Sheet>
    </>
  );
}
