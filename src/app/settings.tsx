import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { setSetting } from '../db/repo';
import type { Grouping } from '../lib/money';
import type { DateFormat } from '../lib/dates';
import { STRINGS, type StringKey } from '../i18n/strings';

export type Lang = 'ar' | 'fr';
export type Theme = 'light' | 'dark' | 'system';

export interface Settings {
  lang: Lang;
  theme: Theme;
  orgName: string;
  orgPhone: string;
  orgAddress: string;
  orgLogoFileId: string | null;
  grouping: Grouping;
  arabicDigits: boolean;
  dateFormat: DateFormat;
  alertLeadDays: number;
  backupReminderDays: number;
  lastBackupAt: string | null;
  pinHash: string | null;
  pinSalt: string | null;
  pinLength: number | null;
  systemNotifications: boolean;
  lastNotifiedDate: string | null;
  seenAlerts: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  lang: (typeof localStorage !== 'undefined' && (localStorage.getItem('archive.lang') as Lang)) || 'ar',
  theme: (typeof localStorage !== 'undefined' && (localStorage.getItem('archive.theme') as Theme)) || 'system',
  orgName: '',
  orgPhone: '',
  orgAddress: '',
  orgLogoFileId: null,
  grouping: 'space',
  arabicDigits: false,
  dateFormat: 'dmy',
  alertLeadDays: 3,
  backupReminderDays: 7,
  lastBackupAt: null,
  pinHash: null,
  pinSalt: null,
  pinLength: null,
  systemNotifications: false,
  lastNotifiedDate: null,
  seenAlerts: [],
};


type T = (key: StringKey, params?: Record<string, string | number>) => string;

interface Ctx {
  settings: Settings;
  ready: boolean;
  update: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
  t: T;
  dir: 'rtl' | 'ltr';
}

const SettingsContext = createContext<Ctx | null>(null);

export function translate(lang: Lang, key: StringKey, params?: Record<string, string | number>): string {
  const pair = STRINGS[key];
  let s: string = pair ? pair[lang === 'ar' ? 0 : 1] : key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const rows = useLiveQuery(() => db.settings.toArray(), []);
  const settings = useMemo<Settings>(() => {
    const s: Settings = { ...DEFAULT_SETTINGS };
    for (const r of rows ?? []) (s as unknown as Record<string, unknown>)[r.key] = r.value;
    return s;
  }, [rows]);

  // Apply language + theme to the document.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.lang;
    root.dir = settings.lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('archive.lang', settings.lang);
  }, [settings.lang]);

  useEffect(() => {
    localStorage.setItem('archive.theme', settings.theme);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B1520' : '#101D2C');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  const update = useCallback(async <K extends keyof Settings>(key: K, value: Settings[K]) => {
    await setSetting(key, value);
  }, []);

  const t = useCallback<T>((key, params) => translate(settings.lang, key, params), [settings.lang]);

  const value = useMemo<Ctx>(() => ({ settings, ready: rows !== undefined, update, t, dir: settings.lang === 'ar' ? 'rtl' : 'ltr' }), [settings, rows, update, t]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const c = useContext(SettingsContext);
  if (!c) throw new Error('SettingsProvider missing');
  return c;
}

export function useT() {
  return useSettings().t;
}
