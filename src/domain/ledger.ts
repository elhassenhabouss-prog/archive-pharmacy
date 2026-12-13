/**
 * Pure financial computations. Nothing here is stored: every total is derived
 * from the source records (invoices, payments, allocations) on demand.
 *
 *   invoice remaining  = invoice total − Σ allocations to it
 *   company purchases  = Σ its invoice totals
 *   company paid       = Σ its payments
 *   company due        = purchases − paid
 *   grand due          = Σ company due
 */
import type { Allocation, Company, Invoice, Payment } from '../db/types';
import { diffDays, inPeriod, type ISODate, type Period } from '../lib/dates';
import type { Minor } from '../lib/money';

export type PayStatus = 'paid' | 'partial' | 'unpaid';

export interface InvoiceView {
  invoice: Invoice;
  paid: Minor;
  remaining: Minor;
  status: PayStatus;
  overdue: boolean;
  /** days until due (negative = late); null when no due date */
  daysToDue: number | null;
}

export interface CompanySummary {
  company: Company;
  purchases: Minor;
  paid: Minor;
  due: Minor;
  overdue: Minor;
  invoiceCount: number;
  openCount: number;
  nextDue: ISODate | null;
  lastActivity: string;
}

export function payStatus(total: Minor, paid: Minor): PayStatus {
  if (paid <= 0) return total === 0 ? 'paid' : 'unpaid';
  return paid >= total ? 'paid' : 'partial';
}

export function allocatedByInvoice(allocations: Iterable<Allocation>): Map<string, Minor> {
  const m = new Map<string, Minor>();
  for (const a of allocations) m.set(a.invoiceId, (m.get(a.invoiceId) ?? 0) + a.amount);
  return m;
}

export function invoiceView(invoice: Invoice, paid: Minor, today: ISODate): InvoiceView {
  const remaining = invoice.total - paid;
  const daysToDue = invoice.dueDate ? diffDays(invoice.dueDate, today) : null;
  return {
    invoice,
    paid,
    remaining,
    status: payStatus(invoice.total, paid),
    overdue: remaining > 0 && daysToDue !== null && daysToDue < 0,
    daysToDue,
  };
}

export interface Ledger {
  today: ISODate;
  companies: Company[];
  companyById: Map<string, Company>;
  invoices: InvoiceView[];
  invoiceById: Map<string, InvoiceView>;
  payments: Payment[];
  paymentById: Map<string, Payment>;
  allocations: Allocation[];
  allocationsByPayment: Map<string, Allocation[]>;
  allocationsByInvoice: Map<string, Allocation[]>;
  summaries: Map<string, CompanySummary>;
  totals: {
    purchases: Minor;
    paid: Minor;
    due: Minor;
    overdue: Minor;
    invoiceCount: number;
    openCount: number;
    unpaidCount: number;
    companyCount: number;
  };
}

function group<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const arr = m.get(k);
    if (arr) arr.push(it);
    else m.set(k, [it]);
  }
  return m;
}

export function buildLedger(
  companies: Company[],
  invoices: Invoice[],
  payments: Payment[],
  allocations: Allocation[],
  today: ISODate,
): Ledger {
  const alloc = allocatedByInvoice(allocations);
  const views = invoices.map((inv) => invoiceView(inv, alloc.get(inv.id) ?? 0, today));
  const invoiceById = new Map(views.map((v) => [v.invoice.id, v]));
  const companyById = new Map(companies.map((c) => [c.id, c]));

  const summaries = new Map<string, CompanySummary>();
  for (const c of companies) {
    summaries.set(c.id, {
      company: c,
      purchases: 0,
      paid: 0,
      due: 0,
      overdue: 0,
      invoiceCount: 0,
      openCount: 0,
      nextDue: null,
      lastActivity: c.createdAt,
    });
  }
  for (const v of views) {
    const s = summaries.get(v.invoice.companyId);
    if (!s) continue;
    s.purchases += v.invoice.total;
    s.invoiceCount++;
    if (v.remaining > 0) {
      s.openCount++;
      if (v.overdue) s.overdue += v.remaining;
      if (v.invoice.dueDate && (!s.nextDue || v.invoice.dueDate < s.nextDue)) s.nextDue = v.invoice.dueDate;
    }
    if (v.invoice.createdAt > s.lastActivity) s.lastActivity = v.invoice.createdAt;
  }
  for (const p of payments) {
    const s = summaries.get(p.companyId);
    if (!s) continue;
    s.paid += p.amount;
    if (p.createdAt > s.lastActivity) s.lastActivity = p.createdAt;
  }
  let purchases = 0, paid = 0, due = 0, overdue = 0, openCount = 0, unpaidCount = 0;
  for (const s of summaries.values()) {
    s.due = s.purchases - s.paid;
    purchases += s.purchases;
    paid += s.paid;
    due += s.due;
    overdue += s.overdue;
    openCount += s.openCount;
  }
  for (const v of views) if (v.status === 'unpaid') unpaidCount++;

  return {
    today,
    companies,
    companyById,
    invoices: views,
    invoiceById,
    payments,
    paymentById: new Map(payments.map((p) => [p.id, p])),
    allocations,
    allocationsByPayment: group(allocations, (a) => a.paymentId),
    allocationsByInvoice: group(allocations, (a) => a.invoiceId),
    summaries,
    totals: {
      purchases,
      paid,
      due,
      overdue,
      invoiceCount: views.length,
      openCount,
      unpaidCount,
      companyCount: companies.filter((c) => !c.archived).length,
    },
  };
}

/** Statistics restricted to a period (by invoice date / payment date). */
export function periodStats(l: Ledger, p: Period) {
  let invoiced = 0, count = 0, paid = 0, paymentCount = 0;
  for (const v of l.invoices) if (inPeriod(v.invoice.invoiceDate, p)) { invoiced += v.invoice.total; count++; }
  for (const pay of l.payments) if (inPeriod(pay.date, p)) { paid += pay.amount; paymentCount++; }
  return { invoiced, count, paid, paymentCount };
}

/**
 * Open invoices of a company in the order a general payment should settle them:
 * oldest invoice first (invoice date, then received date, then entry time).
 * Due dates do not reorder the list: "oldest first" is what the user expects
 * and can check against the paper invoices.
 */
export function settlementOrder(views: InvoiceView[]): InvoiceView[] {
  return views
    .filter((v) => v.remaining > 0)
    .sort((a, b) => {
      const x = a.invoice;
      const y = b.invoice;
      if (x.invoiceDate !== y.invoiceDate) return x.invoiceDate < y.invoiceDate ? -1 : 1;
      if (x.receivedDate !== y.receivedDate) return x.receivedDate < y.receivedDate ? -1 : 1;
      return x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0;
    });
}

/**
 * Proposes how to spread `amount` over open invoices, oldest first.
 * `available` gives each invoice's open amount (may include the current
 * payment's previous share when editing). Never auto-applied: the UI shows it.
 */
export function suggestAllocation(amount: Minor, ordered: { invoiceId: string; available: Minor }[]): Map<string, Minor> {
  const out = new Map<string, Minor>();
  let left = amount;
  for (const o of ordered) {
    if (left <= 0) break;
    const take = Math.min(left, o.available);
    if (take > 0) {
      out.set(o.invoiceId, take);
      left -= take;
    }
  }
  return out;
}

export interface StatementLine {
  date: ISODate;
  kind: 'invoice' | 'payment';
  id: string;
  label: string;
  debit: Minor;
  credit: Minor;
  balance: Minor;
}

export interface Statement {
  opening: Minor;
  lines: StatementLine[];
  totalDebit: Minor;
  totalCredit: Minor;
  closing: Minor;
}

/**
 * Account statement for one company: balance carried from before the period,
 * the movements inside it, and the closing balance — all from records.
 */
export function companyStatement(
  companyId: string,
  invoices: Invoice[],
  payments: Payment[],
  period: Period,
  labels: { invoice: (i: Invoice) => string; payment: (p: Payment) => string },
): Statement {
  let opening = 0;
  const lines: Omit<StatementLine, 'balance'>[] = [];
  for (const i of invoices) {
    if (i.companyId !== companyId) continue;
    if (period.from && i.invoiceDate < period.from) opening += i.total;
    else if (inPeriod(i.invoiceDate, period)) lines.push({ date: i.invoiceDate, kind: 'invoice', id: i.id, label: labels.invoice(i), debit: i.total, credit: 0 });
  }
  for (const p of payments) {
    if (p.companyId !== companyId) continue;
    if (period.from && p.date < period.from) opening -= p.amount;
    else if (inPeriod(p.date, period)) lines.push({ date: p.date, kind: 'payment', id: p.id, label: labels.payment(p), debit: 0, credit: p.amount });
  }
  lines.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.kind === b.kind ? 0 : a.kind === 'invoice' ? -1 : 1));
  let bal = opening, totalDebit = 0, totalCredit = 0;
  const out: StatementLine[] = lines.map((l) => {
    bal += l.debit - l.credit;
    totalDebit += l.debit;
    totalCredit += l.credit;
    return { ...l, balance: bal };
  });
  return { opening, lines: out, totalDebit, totalCredit, closing: bal };
}

export type DueBucket = 'overdue' | 'today' | 'week' | 'month' | 'later' | 'none';

export function dueBucket(v: InvoiceView): DueBucket | null {
  if (v.remaining <= 0) return null;
  if (v.daysToDue === null) return 'none';
  if (v.daysToDue < 0) return 'overdue';
  if (v.daysToDue === 0) return 'today';
  if (v.daysToDue <= 7) return 'week';
  if (v.daysToDue <= 30) return 'month';
  return 'later';
}
