import { useEffect, useMemo } from 'react';
import { useLedger } from '../app/ledger';
import { translate, useSettings, type Settings } from '../app/settings';
import type { Ledger, InvoiceView } from '../domain/ledger';
import { diffDays, todayISO } from '../lib/dates';
import { setSetting } from '../db/repo';

export interface AlertItem {
  key: string;
  kind: 'overdue' | 'due' | 'backup';
  view?: InvoiceView;
  date: string;
}

export function backupAgeDays(s: Settings, today = todayISO()): number | null {
  if (!s.lastBackupAt) return null;
  return diffDays(today, s.lastBackupAt.slice(0, 10));
}

export function needsBackupReminder(s: Settings, l: Ledger | null): boolean {
  if (!l || l.invoices.length === 0) return false;
  const age = backupAgeDays(s, l.today);
  return age === null || age >= s.backupReminderDays;
}

export function computeAlerts(l: Ledger | null, s: Settings): AlertItem[] {
  if (!l) return [];
  const out: AlertItem[] = [];
  for (const v of l.invoices) {
    if (v.remaining <= 0 || v.daysToDue === null) continue;
    if (v.daysToDue < 0) out.push({ key: `o:${v.invoice.id}`, kind: 'overdue', view: v, date: v.invoice.dueDate });
    else if (v.daysToDue <= s.alertLeadDays) out.push({ key: `d:${v.invoice.id}:${v.invoice.dueDate}`, kind: 'due', view: v, date: v.invoice.dueDate });
  }
  out.sort((a, b) => (a.date < b.date ? -1 : 1));
  if (needsBackupReminder(s, l)) out.push({ key: `b:${l.today.slice(0, 7)}`, kind: 'backup', date: l.today });
  return out;
}

export function useAlerts() {
  const l = useLedger();
  const { settings } = useSettings();
  return useMemo(() => {
    const items = computeAlerts(l, settings);
    const seen = new Set(settings.seenAlerts);
    const unseen = items.filter((i) => !seen.has(i.key)).length;
    return { items, unseen, seen };
  }, [l, settings]);
}

export async function markAlertsSeen(keys: string[]) {
  // keep the list bounded to current keys only
  await setSetting('seenAlerts', keys);
}

/**
 * System notification, once per day when the app is opened, only after the
 * user enabled it and granted permission. No background delivery is promised.
 */
export function useDailyNotification() {
  const l = useLedger();
  const { settings } = useSettings();
  useEffect(() => {
    if (!l || !settings.systemNotifications) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (settings.lastNotifiedDate === l.today) return;
    const items = computeAlerts(l, settings);
    const overdue = items.filter((i) => i.kind === 'overdue').length;
    const soon = items.filter((i) => i.kind === 'due').length;
    setSetting('lastNotifiedDate', l.today);
    if (!overdue && !soon) return;
    const title = translate(settings.lang, 'notifTitle');
    const body = translate(settings.lang, 'notifBody', { overdue, soon });
    const opts = { body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'archive-dues', lang: settings.lang, dir: settings.lang === 'ar' ? 'rtl' : 'ltr' } as NotificationOptions;
    navigator.serviceWorker?.getRegistration().then((reg) => {
      if (reg) reg.showNotification(title, opts);
      else new Notification(title, opts);
    }).catch(() => undefined);
  }, [l, settings]);
}
