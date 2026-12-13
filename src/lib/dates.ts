/** Business dates are stored as local "YYYY-MM-DD" strings — no timezone drift. */
export type ISODate = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function todayISO(): ISODate {
  return toISODate(new Date());
}
export function parseISODate(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseISODate(s);
  return toISODate(d) === s;
}
export function addDays(s: ISODate, n: number): ISODate {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}
export function diffDays(a: ISODate, b: ISODate): number {
  // a - b in whole days
  const ms = parseISODate(a).getTime() - parseISODate(b).getTime();
  return Math.round(ms / 86_400_000);
}
export function startOfMonth(s: ISODate): ISODate {
  return s.slice(0, 8) + '01';
}
export function endOfMonth(s: ISODate): ISODate {
  const d = parseISODate(s);
  return toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
export function startOfYear(s: ISODate): ISODate {
  return s.slice(0, 4) + '-01-01';
}
export function endOfYear(s: ISODate): ISODate {
  return s.slice(0, 4) + '-12-31';
}
export function nowStamp(): string {
  return new Date().toISOString();
}

export type DateFormat = 'dmy' | 'ymd';
export function formatDate(s: ISODate | undefined | null, fmt: DateFormat = 'dmy'): string {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return fmt === 'ymd' ? `${y}-${m}-${d}` : `${d}/${m}/${y}`;
}

export interface Period { from: ISODate | null; to: ISODate | null }
export function inPeriod(d: ISODate, p: Period): boolean {
  return (!p.from || d >= p.from) && (!p.to || d <= p.to);
}
