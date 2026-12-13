/**
 * All writes go through this module. Every operation that touches more than
 * one record runs inside a single Dexie transaction, so it is applied entirely
 * or not at all, and writes its own audit entry in that same transaction.
 */
import { db, isQuotaError, StorageFullError } from './db';
import type { Allocation, AuditChange, AuditEntry, Company, Invoice, Page, PageKind, Payment, PaymentMethod } from './types';
import { internalRef, invoiceNumberKey, uid } from '../lib/id';
import { isISODate, nowStamp, todayISO, type ISODate } from '../lib/dates';
import { isValidMinor, type Minor } from '../lib/money';

export class LedgerError extends Error {
  constructor(public code: string, public params: Record<string, string | number> = {}) {
    super(code);
  }
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (isQuotaError(e)) throw new StorageFullError();
    throw e;
  }
}

function diff<T extends object>(before: T, after: T, fields: (keyof T)[]): AuditChange[] {
  const out: AuditChange[] = [];
  for (const f of fields) if (before[f] !== after[f]) out.push({ field: String(f), before: before[f], after: after[f] });
  return out;
}

async function audit(e: Omit<AuditEntry, 'at' | 'seq'>) {
  await db.audit.add({ ...e, at: nowStamp() });
}

/* ───────────────────────────── Companies ───────────────────────────── */

export interface CompanyInput {
  name: string;
  phone?: string;
  address?: string;
  contact?: string;
  notes?: string;
  logo?: Blob | null; // undefined = keep, null = remove
}

export async function saveCompany(input: CompanyInput, id?: string): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new LedgerError('company.nameRequired');
  return guard(() =>
    db.transaction('rw', [db.companies, db.files, db.audit], async () => {
      const dup = await db.companies.filter((c) => c.name.trim().toLowerCase() === name.toLowerCase() && c.id !== id).first();
      if (dup) throw new LedgerError('company.duplicate', { name: dup.name });
      const now = nowStamp();
      const prev = id ? await db.companies.get(id) : undefined;
      if (id && !prev) throw new LedgerError('notFound');
      let logoFileId = prev?.logoFileId ?? null;
      if (input.logo !== undefined) {
        if (logoFileId) await db.files.delete(logoFileId);
        logoFileId = null;
        if (input.logo) {
          logoFileId = uid();
          await db.files.add({ id: logoFileId, blob: input.logo, mime: input.logo.type, size: input.logo.size, name: 'logo', createdAt: now });
        }
      }
      const rec: Company = {
        id: id ?? uid(),
        name,
        phone: input.phone?.trim() ?? '',
        address: input.address?.trim() ?? '',
        contact: input.contact?.trim() ?? '',
        notes: input.notes?.trim() ?? '',
        logoFileId,
        archived: prev?.archived ?? 0,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      };
      await db.companies.put(rec);
      await audit({
        entity: 'company',
        entityId: rec.id,
        action: prev ? 'update' : 'create',
        summary: rec.name,
        changes: prev ? diff(prev, rec, ['name', 'phone', 'address', 'contact', 'notes']) : [],
      });
      return rec.id;
    }),
  );
}

export async function setCompanyArchived(id: string, archived: boolean) {
  await db.transaction('rw', [db.companies, db.audit], async () => {
    const c = await db.companies.get(id);
    if (!c) throw new LedgerError('notFound');
    await db.companies.update(id, { archived: archived ? 1 : 0, updatedAt: nowStamp() });
    await audit({ entity: 'company', entityId: id, action: archived ? 'archive' : 'restore', summary: c.name, changes: [] });
  });
}

/** Deletion is only allowed for a company with no financial history. */
export async function deleteCompany(id: string) {
  await db.transaction('rw', [db.companies, db.invoices, db.payments, db.files, db.audit], async () => {
    const c = await db.companies.get(id);
    if (!c) throw new LedgerError('notFound');
    const [inv, pay] = await Promise.all([db.invoices.where('companyId').equals(id).count(), db.payments.where('companyId').equals(id).count()]);
    if (inv || pay) throw new LedgerError('company.hasRecords', { invoices: inv, payments: pay });
    if (c.logoFileId) await db.files.delete(c.logoFileId);
    await db.companies.delete(id);
    await audit({ entity: 'company', entityId: id, action: 'delete', summary: c.name, changes: [] });
  });
}

/* ───────────────────────────── Documents ───────────────────────────── */

export interface NewPage {
  kind: PageKind;
  blob: Blob;
  name: string;
  thumb: Blob | null;
  width: number;
  height: number;
  pdfPages: number;
}

/** A slot in an ordered page list: an existing stored page, or a new one. */
export type PageSlot = { existingId: string } | { page: NewPage };

async function storeNewPage(invoiceId: string, order: number, p: NewPage): Promise<Page> {
  const fileId = uid();
  const now = nowStamp();
  await db.files.add({ id: fileId, blob: p.blob, mime: p.blob.type || (p.kind === 'pdf' ? 'application/pdf' : 'image/jpeg'), size: p.blob.size, name: p.name, createdAt: now });
  let thumbId: string | null = null;
  if (p.thumb) {
    thumbId = uid();
    await db.thumbs.add({ id: thumbId, blob: p.thumb });
  }
  const page: Page = { id: uid(), invoiceId, order, kind: p.kind, fileId, thumbId, pdfPages: Math.max(1, p.pdfPages), width: p.width, height: p.height };
  await db.pages.add(page);
  return page;
}

async function removePage(page: Page) {
  await db.files.delete(page.fileId);
  if (page.thumbId) await db.thumbs.delete(page.thumbId);
  await db.pages.delete(page.id);
}

/** Applies a new ordered page list to an invoice (add / replace / reorder / delete). */
async function applyPages(invoiceId: string, slots: PageSlot[]) {
  const current = await db.pages.where('invoiceId').equals(invoiceId).toArray();
  const keep = new Set(slots.flatMap((s) => ('existingId' in s ? [s.existingId] : [])));
  for (const p of current) if (!keep.has(p.id)) await removePage(p);
  const result: Page[] = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if ('existingId' in s) {
      const p = current.find((c) => c.id === s.existingId);
      if (!p) throw new LedgerError('notFound');
      if (p.order !== i) await db.pages.update(p.id, { order: i });
      result.push({ ...p, order: i });
    } else {
      result.push(await storeNewPage(invoiceId, i, s.page));
    }
  }
  const pageCount = result.reduce((n, p) => n + p.pdfPages, 0);
  const coverThumbId = result.find((p) => p.thumbId)?.thumbId ?? null;
  return { pageCount, coverThumbId };
}

/* ───────────────────────────── Invoices ───────────────────────────── */

export interface InvoiceInput {
  companyId: string;
  number: string;
  invoiceDate: ISODate;
  receivedDate: ISODate;
  total: Minor;
  dueDate: ISODate | '';
  notes: string;
}

function validateInvoice(i: InvoiceInput) {
  if (!i.companyId) throw new LedgerError('invoice.companyRequired');
  if (!isValidMinor(i.total) || i.total <= 0) throw new LedgerError('invoice.totalInvalid');
  if (!isISODate(i.invoiceDate)) throw new LedgerError('invoice.dateInvalid');
  if (!isISODate(i.receivedDate)) throw new LedgerError('invoice.dateInvalid');
  if (i.dueDate && !isISODate(i.dueDate)) throw new LedgerError('invoice.dateInvalid');
}

export async function findDuplicateNumber(companyId: string, number: string, excludeId?: string): Promise<Invoice | undefined> {
  const key = invoiceNumberKey(number);
  if (!key) return undefined;
  const list = await db.invoices.where('[companyId+numberKey]').equals([companyId, key]).toArray();
  return list.find((i) => i.id !== excludeId);
}

/** Similar invoices (same company, date and amount) — a hint, never proof. */
export async function findSimilar(companyId: string, invoiceDate: ISODate, total: Minor, excludeId?: string): Promise<Invoice[]> {
  const list = await db.invoices.where('companyId').equals(companyId).toArray();
  return list.filter((i) => i.id !== excludeId && i.invoiceDate === invoiceDate && i.total === total);
}

export interface CreateInvoiceOptions {
  pages: NewPage[];
  /** amount paid on receipt (creates a linked payment record) */
  paidNow: Minor;
  paidMethodId: string;
  allowDuplicateNumber?: boolean;
}

export async function createInvoice(input: InvoiceInput, opts: CreateInvoiceOptions): Promise<string> {
  validateInvoice(input);
  if (!isValidMinor(opts.paidNow)) throw new LedgerError('payment.amountInvalid');
  if (opts.paidNow > input.total) throw new LedgerError('invoice.paidExceedsTotal');
  if (opts.paidNow > 0 && !opts.paidMethodId) throw new LedgerError('payment.methodRequired');
  return guard(() =>
    db.transaction('rw', [db.companies, db.invoices, db.payments, db.allocations, db.pages, db.files, db.thumbs, db.audit], async () => {
      const company = await db.companies.get(input.companyId);
      if (!company) throw new LedgerError('invoice.companyRequired');
      const number = input.number.trim();
      if (number && !opts.allowDuplicateNumber) {
        const dup = await findDuplicateNumber(input.companyId, number);
        if (dup) throw new LedgerError('invoice.duplicateNumber', { id: dup.id });
      }
      const id = uid();
      const now = nowStamp();
      const { pageCount, coverThumbId } = await applyPages(id, opts.pages.map((page) => ({ page })));
      const inv: Invoice = {
        id,
        companyId: input.companyId,
        number,
        numberKey: invoiceNumberKey(number),
        ref: internalRef(input.receivedDate),
        invoiceDate: input.invoiceDate,
        receivedDate: input.receivedDate,
        total: input.total,
        dueDate: input.dueDate,
        notes: input.notes.trim(),
        pageCount,
        coverThumbId,
        createdAt: now,
        updatedAt: now,
      };
      await db.invoices.add(inv);
      await audit({ entity: 'invoice', entityId: id, action: 'create', summary: `${company.name} · ${number || inv.ref}`, changes: [{ field: 'total', before: null, after: inv.total }] });
      if (opts.paidNow > 0) {
        await insertPayment(
          { companyId: input.companyId, amount: opts.paidNow, date: input.receivedDate, methodId: opts.paidMethodId, reference: '', notes: '', allocations: [{ invoiceId: id, amount: opts.paidNow }] },
          'invoice',
        );
      }
      await db.companies.update(company.id, { updatedAt: now });
      return id;
    }),
  );
}

export async function updateInvoice(id: string, input: InvoiceInput, opts: { pages?: PageSlot[]; allowDuplicateNumber?: boolean } = {}) {
  validateInvoice(input);
  return guard(() =>
    db.transaction('rw', [db.companies, db.invoices, db.allocations, db.pages, db.files, db.thumbs, db.audit], async () => {
      const prev = await db.invoices.get(id);
      if (!prev) throw new LedgerError('notFound');
      const allocs = await db.allocations.where('invoiceId').equals(id).toArray();
      const allocated = allocs.reduce((s, a) => s + a.amount, 0);
      if (input.total < allocated) throw new LedgerError('invoice.totalBelowPaid', { paid: allocated });
      if (input.companyId !== prev.companyId && allocs.length) throw new LedgerError('invoice.companyLocked');
      if (!(await db.companies.get(input.companyId))) throw new LedgerError('invoice.companyRequired');
      const number = input.number.trim();
      if (number && !opts.allowDuplicateNumber) {
        const dup = await findDuplicateNumber(input.companyId, number, id);
        if (dup) throw new LedgerError('invoice.duplicateNumber', { id: dup.id });
      }
      let { pageCount, coverThumbId } = prev;
      if (opts.pages) ({ pageCount, coverThumbId } = await applyPages(id, opts.pages));
      const next: Invoice = {
        ...prev,
        companyId: input.companyId,
        number,
        numberKey: invoiceNumberKey(number),
        invoiceDate: input.invoiceDate,
        receivedDate: input.receivedDate,
        total: input.total,
        dueDate: input.dueDate,
        notes: input.notes.trim(),
        pageCount,
        coverThumbId,
        updatedAt: nowStamp(),
      };
      await db.invoices.put(next);
      const changes = diff(prev, next, ['companyId', 'number', 'invoiceDate', 'receivedDate', 'total', 'dueDate', 'notes', 'pageCount']);
      if (changes.length) await audit({ entity: 'invoice', entityId: id, action: 'update', summary: number || prev.ref, changes });
    }),
  );
}

/**
 * Whether an invoice can be deleted and what goes with it. Payments that
 * only cover this invoice and were recorded on receipt are removed with it;
 * any other payment must be edited or removed first so no record is orphaned.
 */
export async function invoiceDeletionPlan(id: string) {
  const allocs = await db.allocations.where('invoiceId').equals(id).toArray();
  const removable: Payment[] = [];
  const blocking: Payment[] = [];
  for (const a of allocs) {
    const p = await db.payments.get(a.paymentId);
    if (!p) continue;
    const all = await db.allocations.where('paymentId').equals(p.id).toArray();
    if (p.origin === 'invoice' && all.every((x) => x.invoiceId === id)) removable.push(p);
    else blocking.push(p);
  }
  return { removable, blocking };
}

export async function deleteInvoice(id: string) {
  await db.transaction('rw', [db.invoices, db.payments, db.allocations, db.pages, db.files, db.thumbs, db.audit], async () => {
    const inv = await db.invoices.get(id);
    if (!inv) throw new LedgerError('notFound');
    const plan = await invoiceDeletionPlan(id);
    if (plan.blocking.length) throw new LedgerError('invoice.hasPayments', { count: plan.blocking.length });
    for (const p of plan.removable) await removePaymentRecords(p);
    const pages = await db.pages.where('invoiceId').equals(id).toArray();
    for (const p of pages) await removePage(p);
    await db.invoices.delete(id);
    await audit({ entity: 'invoice', entityId: id, action: 'delete', summary: inv.number || inv.ref, changes: [{ field: 'total', before: inv.total, after: null }] });
  });
}

/* ───────────────────────────── Payments ───────────────────────────── */

export interface PaymentInput {
  companyId: string;
  amount: Minor;
  date: ISODate;
  methodId: string;
  reference: string;
  notes: string;
  allocations: { invoiceId: string; amount: Minor }[];
  receipt?: Blob | null; // undefined keep, null remove
}

/**
 * Validates a payment against the live records. `editingId` excludes that
 * payment's own previous allocations, so editing never double counts.
 */
async function validatePayment(p: PaymentInput, editingId?: string) {
  if (!p.companyId) throw new LedgerError('payment.companyRequired');
  if (!isValidMinor(p.amount) || p.amount <= 0) throw new LedgerError('payment.amountInvalid');
  if (!isISODate(p.date)) throw new LedgerError('payment.dateInvalid');
  if (!p.methodId) throw new LedgerError('payment.methodRequired');
  const lines = p.allocations.filter((a) => a.amount !== 0);
  if (!lines.length) throw new LedgerError('payment.noAllocation');
  const seen = new Set<string>();
  let total = 0;
  for (const a of lines) {
    if (!isValidMinor(a.amount) || a.amount <= 0) throw new LedgerError('payment.amountInvalid');
    if (seen.has(a.invoiceId)) throw new LedgerError('payment.duplicateLine');
    seen.add(a.invoiceId);
    const inv = await db.invoices.get(a.invoiceId);
    if (!inv || inv.companyId !== p.companyId) throw new LedgerError('payment.foreignInvoice');
    const others = (await db.allocations.where('invoiceId').equals(a.invoiceId).toArray()).filter((x) => x.paymentId !== editingId);
    const open = inv.total - others.reduce((s, x) => s + x.amount, 0);
    if (a.amount > open) throw new LedgerError('payment.exceedsInvoice', { ref: inv.number || inv.ref, open });
    total += a.amount;
  }
  if (total !== p.amount) throw new LedgerError('payment.allocationMismatch', { allocated: total, amount: p.amount });
  return lines;
}

async function insertPayment(p: PaymentInput, origin: Payment['origin']): Promise<string> {
  const lines = await validatePayment(p);
  const id = uid();
  const now = nowStamp();
  let receiptFileId: string | null = null;
  if (p.receipt) {
    receiptFileId = uid();
    await db.files.add({ id: receiptFileId, blob: p.receipt, mime: p.receipt.type, size: p.receipt.size, name: 'receipt', createdAt: now });
  }
  await db.payments.add({ id, companyId: p.companyId, amount: p.amount, date: p.date, methodId: p.methodId, reference: p.reference.trim(), notes: p.notes.trim(), receiptFileId, origin, createdAt: now, updatedAt: now });
  await db.allocations.bulkAdd(lines.map<Allocation>((a) => ({ id: uid(), paymentId: id, invoiceId: a.invoiceId, companyId: p.companyId, amount: a.amount })));
  await audit({ entity: 'payment', entityId: id, action: 'create', summary: origin === 'invoice' ? 'on-receipt' : 'manual', changes: [{ field: 'amount', before: null, after: p.amount }] });
  return id;
}

export async function createPayment(p: PaymentInput): Promise<string> {
  return guard(() => db.transaction('rw', [db.payments, db.allocations, db.invoices, db.files, db.audit, db.companies], () => insertPayment(p, 'manual')));
}

export async function updatePayment(id: string, p: PaymentInput) {
  return guard(() =>
    db.transaction('rw', [db.payments, db.allocations, db.invoices, db.files, db.audit], async () => {
      const prev = await db.payments.get(id);
      if (!prev) throw new LedgerError('notFound');
      if (p.companyId !== prev.companyId) throw new LedgerError('payment.companyLocked');
      const lines = await validatePayment(p, id);
      const prevAllocs = await db.allocations.where('paymentId').equals(id).toArray();
      let receiptFileId = prev.receiptFileId;
      if (p.receipt !== undefined) {
        if (receiptFileId) await db.files.delete(receiptFileId);
        receiptFileId = null;
        if (p.receipt) {
          receiptFileId = uid();
          await db.files.add({ id: receiptFileId, blob: p.receipt, mime: p.receipt.type, size: p.receipt.size, name: 'receipt', createdAt: nowStamp() });
        }
      }
      const next: Payment = { ...prev, amount: p.amount, date: p.date, methodId: p.methodId, reference: p.reference.trim(), notes: p.notes.trim(), receiptFileId, updatedAt: nowStamp() };
      await db.payments.put(next);
      await db.allocations.bulkDelete(prevAllocs.map((a) => a.id));
      await db.allocations.bulkAdd(lines.map<Allocation>((a) => ({ id: uid(), paymentId: id, invoiceId: a.invoiceId, companyId: p.companyId, amount: a.amount })));
      const changes = diff(prev, next, ['amount', 'date', 'methodId', 'reference', 'notes']);
      const fmt = (as: { invoiceId: string; amount: Minor }[]) => as.map((a) => `${a.invoiceId.slice(0, 8)}:${a.amount}`).sort().join(',');
      if (fmt(prevAllocs) !== fmt(lines)) changes.push({ field: 'allocations', before: fmt(prevAllocs), after: fmt(lines) });
      if (changes.length) await audit({ entity: 'payment', entityId: id, action: 'update', summary: prev.origin, changes });
    }),
  );
}

async function removePaymentRecords(p: Payment) {
  const allocs = await db.allocations.where('paymentId').equals(p.id).toArray();
  await db.allocations.bulkDelete(allocs.map((a) => a.id));
  if (p.receiptFileId) await db.files.delete(p.receiptFileId);
  await db.payments.delete(p.id);
  await audit({ entity: 'payment', entityId: p.id, action: 'delete', summary: p.origin, changes: [{ field: 'amount', before: p.amount, after: null }] });
}

/** Removing a payment removes its allocations with it; invoices reopen. */
export async function deletePayment(id: string) {
  await db.transaction('rw', [db.payments, db.allocations, db.files, db.audit], async () => {
    const p = await db.payments.get(id);
    if (!p) throw new LedgerError('notFound');
    await removePaymentRecords(p);
  });
}

/* ───────────────────────────── Methods & settings ───────────────────────────── */

export async function saveMethod(name: string, id?: string) {
  const n = name.trim();
  if (!n) throw new LedgerError('method.nameRequired');
  await db.transaction('rw', [db.methods, db.audit], async () => {
    if (id) {
      const prev = await db.methods.get(id);
      if (!prev) throw new LedgerError('notFound');
      await db.methods.update(id, { name: n });
      await audit({ entity: 'method', entityId: id, action: 'update', summary: n, changes: [{ field: 'name', before: prev.name, after: n }] });
    } else {
      const count = await db.methods.count();
      const m: PaymentMethod = { id: uid(), name: n, builtin: 0, archived: 0, order: count };
      await db.methods.add(m);
      await audit({ entity: 'method', entityId: m.id, action: 'create', summary: n, changes: [] });
    }
  });
}

export async function setMethodArchived(id: string, archived: boolean) {
  await db.methods.update(id, { archived: archived ? 1 : 0 });
}

export async function deleteMethod(id: string) {
  await db.transaction('rw', [db.methods, db.payments, db.audit], async () => {
    const used = await db.payments.where('methodId').equals(id).count();
    if (used) throw new LedgerError('method.inUse', { count: used });
    const m = await db.methods.get(id);
    await db.methods.delete(id);
    await audit({ entity: 'method', entityId: id, action: 'delete', summary: m?.name ?? '', changes: [] });
  });
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return (s?.value as T) ?? fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value });
}

export { todayISO };
