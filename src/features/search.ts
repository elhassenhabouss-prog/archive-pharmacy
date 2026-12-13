import { normalizeText, invoiceNumberKey } from '../lib/id';
import { latinDigits, parseMoney } from '../lib/money';
import type { Company } from '../db/types';
import type { InvoiceView } from '../domain/ledger';

/**
 * Turns a free-text query into a matcher for invoices. A query may hold
 * several words; every word must match one of: company name, invoice number,
 * internal ref, notes, amount, or date (dd/mm/yyyy, mm/yyyy, yyyy-mm-dd, yyyy).
 */
export function invoiceMatcher(query: string, companyById: Map<string, Company>) {
  const words = latinDigits(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  const tests = words.map((w) => {
    const norm = normalizeText(w);
    const numKey = invoiceNumberKey(w);
    const money = /^[\d.,]+$/.test(w) ? parseMoney(w) : null;
    const date = parseDateQuery(w);
    return (v: InvoiceView) => {
      const i = v.invoice;
      const c = companyById.get(i.companyId);
      if (c && normalizeText(c.name).includes(norm)) return true;
      if (numKey && i.numberKey.includes(numKey)) return true;
      if (i.ref.toLowerCase().includes(w.toLowerCase())) return true;
      if (i.notes && normalizeText(i.notes).includes(norm)) return true;
      if (money !== null && money > 0 && (i.total === money || v.remaining === money || String(i.total / 100).startsWith(w.replace(/[.,\s]/g, '')))) return true;
      if (date && (date(i.invoiceDate) || date(i.receivedDate))) return true;
      return false;
    };
  });
  return (v: InvoiceView) => tests.every((t) => t(v));
}

export function parseDateQuery(w: string): ((iso: string) => boolean) | null {
  let m = w.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return (d) => d === iso;
  }
  m = w.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (m) {
    const p = m[3] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[1]}-${m[2]}`;
    return (d) => d.startsWith(p);
  }
  m = w.match(/^(\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const p = `${m[2]}-${m[1].padStart(2, '0')}`;
    return (d) => d.startsWith(p);
  }
  m = w.match(/^(19|20)\d{2}$/);
  if (m) return (d) => d.startsWith(w);
  return null;
}

export function companyMatches(c: Company, query: string): boolean {
  const q = normalizeText(latinDigits(query));
  if (!q) return true;
  return [c.name, c.phone, c.contact, c.address, c.notes].some((f) => f && normalizeText(latinDigits(f)).includes(q));
}
