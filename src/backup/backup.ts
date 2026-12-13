/**
 * Full backup as a ZIP: data.json (every record), every stored file (invoice
 * pages, receipts, logos), thumbnails, and manifest.json with SHA-256 checksums
 * for each file and for data.json. Restoring never touches current data until
 * the archive has been completely verified.
 */
import JSZip from 'jszip';
import { db, SCHEMA_VERSION } from '../db/db';
import type { Allocation, AuditEntry, Company, Invoice, Page, Payment, PaymentMethod, Setting, StoredFile } from '../db/types';
import { sha256Hex } from '../lib/id';
import { nowStamp } from '../lib/dates';
import { isValidMinor } from '../lib/money';
import { DEVICE_ONLY_SETTINGS } from '../db/deviceSettings';

export const BACKUP_FORMAT = 'archive-backup';
export const BACKUP_FORMAT_VERSION = 1;

export interface FileEntry { id: string; path: string; size: number; mime: string; sha256: string }

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  createdAt: string;
  counts: { companies: number; invoices: number; payments: number; allocations: number; pages: number; files: number; thumbs: number; audit: number; methods: number };
  totals: { purchases: number; paid: number; due: number };
  dataSha256: string;
  files: FileEntry[];
  thumbs: FileEntry[];
}

export interface BackupData {
  companies: Company[];
  invoices: Invoice[];
  payments: Payment[];
  allocations: Allocation[];
  pages: Page[];
  methods: PaymentMethod[];
  settings: Setting[];
  audit: AuditEntry[];
  files: Omit<StoredFile, 'blob'>[];
}

const extOf = (mime: string) => (mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

async function bytesOf(b: Blob): Promise<Uint8Array> {
  return new Uint8Array(await b.arrayBuffer());
}

export function computeTotals(d: Pick<BackupData, 'invoices' | 'payments'>) {
  const purchases = d.invoices.reduce((s, i) => s + i.total, 0);
  const paid = d.payments.reduce((s, p) => s + p.amount, 0);
  return { purchases, paid, due: purchases - paid };
}

export async function createBackup<T extends 'blob' | 'uint8array' = 'blob'>(appVersion: string, type: T = 'blob' as T) {
  // One read transaction gives a consistent snapshot.
  const snap = await db.transaction('r', [db.companies, db.invoices, db.payments, db.allocations, db.pages, db.methods, db.settings, db.audit, db.files, db.thumbs], async () => ({
    companies: await db.companies.toArray(),
    invoices: await db.invoices.toArray(),
    payments: await db.payments.toArray(),
    allocations: await db.allocations.toArray(),
    pages: await db.pages.toArray(),
    methods: await db.methods.toArray(),
    settings: await db.settings.toArray(),
    audit: await db.audit.toArray(),
    files: await db.files.toArray(),
    thumbs: await db.thumbs.toArray(),
  }));
  const zip = new JSZip();
  const files: FileEntry[] = [];
  for (const f of snap.files) {
    const bytes = await bytesOf(f.blob);
    const path = `files/${f.id}.${extOf(f.mime)}`;
    zip.file(path, bytes, { compression: 'STORE' });
    files.push({ id: f.id, path, size: bytes.byteLength, mime: f.mime, sha256: await sha256Hex(bytes) });
  }
  const thumbs: FileEntry[] = [];
  for (const t of snap.thumbs) {
    const bytes = await bytesOf(t.blob);
    const path = `thumbs/${t.id}.jpg`;
    zip.file(path, bytes, { compression: 'STORE' });
    thumbs.push({ id: t.id, path, size: bytes.byteLength, mime: t.blob.type || 'image/jpeg', sha256: await sha256Hex(bytes) });
  }
  const data: BackupData = {
    companies: snap.companies,
    invoices: snap.invoices,
    payments: snap.payments,
    allocations: snap.allocations,
    pages: snap.pages,
    methods: snap.methods,
    settings: snap.settings.filter((s) => !DEVICE_ONLY_SETTINGS.includes(s.key)),
    audit: snap.audit,
    files: snap.files.map(({ blob: _b, ...meta }) => meta),
  };
  const json = JSON.stringify(data);
  zip.file('data.json', json);
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    createdAt: nowStamp(),
    counts: {
      companies: data.companies.length,
      invoices: data.invoices.length,
      payments: data.payments.length,
      allocations: data.allocations.length,
      pages: data.pages.length,
      files: files.length,
      thumbs: thumbs.length,
      audit: data.audit.length,
      methods: data.methods.length,
    },
    totals: computeTotals(data),
    dataSha256: await sha256Hex(json),
    files,
    thumbs,
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('README.txt', 'ARCHIVE backup. Restore it from Settings > Backup inside the app. Do not edit these files.\nنسخة احتياطية لتطبيق أرشيف. استعدها من داخل التطبيق: النسخ الاحتياطي > استيراد.\n');
  const out = await zip.generateAsync({ type, compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const stamp = manifest.createdAt.slice(0, 16).replace(/[:T]/g, '-');
  return { data: out as T extends 'blob' ? Blob : Uint8Array, name: `archive-backup-${stamp}.zip`, manifest };
}

/** Financial consistency checks shared by backup verification and the live integrity check. */
export function financialErrors(d: Pick<BackupData, 'companies' | 'invoices' | 'payments' | 'allocations' | 'pages' | 'files'>): string[] {
  const errors: string[] = [];
  const companies = new Set(d.companies.map((c) => c.id));
  const invoices = new Map(d.invoices.map((i) => [i.id, i]));
  const payments = new Map(d.payments.map((p) => [p.id, p]));
  const fileIds = new Set(d.files.map((f) => f.id));
  const perPayment = new Map<string, number>();
  const perInvoice = new Map<string, number>();
  for (const i of d.invoices) {
    if (!companies.has(i.companyId)) errors.push(`invoice ${i.id}: missing company`);
    if (!isValidMinor(i.total) || i.total <= 0) errors.push(`invoice ${i.id}: invalid total`);
  }
  for (const p of d.payments) {
    if (!companies.has(p.companyId)) errors.push(`payment ${p.id}: missing company`);
    if (!isValidMinor(p.amount) || p.amount <= 0) errors.push(`payment ${p.id}: invalid amount`);
    if (p.receiptFileId && !fileIds.has(p.receiptFileId)) errors.push(`payment ${p.id}: missing receipt file`);
  }
  for (const a of d.allocations) {
    const p = payments.get(a.paymentId);
    const i = invoices.get(a.invoiceId);
    if (!p) errors.push(`allocation ${a.id}: missing payment`);
    if (!i) errors.push(`allocation ${a.id}: missing invoice`);
    if (p && i && p.companyId !== i.companyId) errors.push(`allocation ${a.id}: company mismatch`);
    if (!isValidMinor(a.amount) || a.amount <= 0) errors.push(`allocation ${a.id}: invalid amount`);
    perPayment.set(a.paymentId, (perPayment.get(a.paymentId) ?? 0) + a.amount);
    perInvoice.set(a.invoiceId, (perInvoice.get(a.invoiceId) ?? 0) + a.amount);
  }
  for (const p of d.payments) if ((perPayment.get(p.id) ?? 0) !== p.amount) errors.push(`payment ${p.id}: allocations ≠ amount`);
  for (const [id, s] of perInvoice) {
    const i = invoices.get(id);
    if (i && s > i.total) errors.push(`invoice ${id}: paid more than total`);
  }
  for (const pg of d.pages) {
    if (!invoices.has(pg.invoiceId)) errors.push(`page ${pg.id}: missing invoice`);
    if (!fileIds.has(pg.fileId)) errors.push(`page ${pg.id}: missing file`);
  }
  for (const c of d.companies) if (c.logoFileId && !fileIds.has(c.logoFileId)) errors.push(`company ${c.id}: missing logo file`);
  return errors;
}

export interface BackupPreview {
  ok: boolean;
  errors: string[];
  manifest: BackupManifest | null;
  data: BackupData | null;
  totals: { purchases: number; paid: number; due: number } | null;
  zip: JSZip | null;
}

export async function readBackup(input: Blob | ArrayBuffer | Uint8Array): Promise<BackupPreview> {
  const fail = (e: string): BackupPreview => ({ ok: false, errors: [e], manifest: null, data: null, totals: null, zip: null });
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input instanceof Blob ? await input.arrayBuffer() : input);
  } catch {
    return fail('not a ZIP file');
  }
  const mf = zip.file('manifest.json');
  const df = zip.file('data.json');
  if (!mf || !df) return fail('manifest.json or data.json missing');
  let manifest: BackupManifest;
  let data: BackupData;
  let json: string;
  try {
    manifest = JSON.parse(await mf.async('string'));
    json = await df.async('string');
    data = JSON.parse(json);
  } catch {
    return fail('unreadable JSON');
  }
  const errors: string[] = [];
  if (manifest.format !== BACKUP_FORMAT) errors.push('unknown format');
  if (manifest.formatVersion > BACKUP_FORMAT_VERSION) errors.push('backup made by a newer app version');
  if (manifest.schemaVersion > SCHEMA_VERSION) errors.push('newer data schema');
  if ((await sha256Hex(json)) !== manifest.dataSha256) errors.push('data.json checksum mismatch');
  for (const key of ['companies', 'invoices', 'payments', 'allocations', 'pages', 'methods', 'settings', 'audit', 'files'] as const) {
    if (!Array.isArray(data[key])) errors.push(`data.${key} missing`);
  }
  if (errors.length) return { ok: false, errors, manifest, data: null, totals: null, zip };
  for (const entry of [...manifest.files, ...manifest.thumbs]) {
    const f = zip.file(entry.path);
    if (!f) {
      errors.push(`missing ${entry.path}`);
      continue;
    }
    const bytes = await f.async('uint8array');
    if (bytes.byteLength !== entry.size || (await sha256Hex(bytes)) !== entry.sha256) errors.push(`corrupted ${entry.path}`);
  }
  const listed = new Set(manifest.files.map((f) => f.id));
  for (const f of data.files) if (!listed.has(f.id)) errors.push(`file ${f.id} not in manifest`);
  errors.push(...financialErrors(data));
  const totals = computeTotals(data);
  if (totals.purchases !== manifest.totals.purchases || totals.paid !== manifest.totals.paid) errors.push('totals do not match manifest');
  return { ok: errors.length === 0, errors, manifest, data, totals, zip };
}

async function extractBlobs(p: BackupPreview, ids?: Set<string>) {
  const files: StoredFile[] = [];
  const meta = new Map(p.data!.files.map((f) => [f.id, f]));
  for (const e of p.manifest!.files) {
    if (ids && !ids.has(e.id)) continue;
    const bytes = await p.zip!.file(e.path)!.async('uint8array');
    const m = meta.get(e.id)!;
    files.push({ ...m, blob: new Blob([bytes as BlobPart], { type: e.mime }) });
  }
  const thumbs = [];
  for (const e of p.manifest!.thumbs) {
    if (ids && !ids.has(e.id)) continue;
    const bytes = await p.zip!.file(e.path)!.async('uint8array');
    thumbs.push({ id: e.id, blob: new Blob([bytes as BlobPart], { type: e.mime }) });
  }
  return { files, thumbs };
}

const ALL_TABLES = () => [db.companies, db.invoices, db.payments, db.allocations, db.pages, db.files, db.thumbs, db.methods, db.audit, db.settings];

/** Replaces everything with the backup's content (device-only settings kept). */
export async function restoreReplace(p: BackupPreview) {
  if (!p.ok || !p.data || !p.manifest) throw new Error('invalid backup');
  const d = p.data;
  const { files, thumbs } = await extractBlobs(p); // before the transaction: zip reads are async
  await db.transaction('rw', ALL_TABLES(), async () => {
    const keep = (await db.settings.toArray()).filter((s) => DEVICE_ONLY_SETTINGS.includes(s.key));
    await Promise.all(ALL_TABLES().map((t) => t.clear()));
    await db.companies.bulkAdd(d.companies);
    await db.invoices.bulkAdd(d.invoices);
    await db.payments.bulkAdd(d.payments);
    await db.allocations.bulkAdd(d.allocations);
    await db.pages.bulkAdd(d.pages);
    await db.files.bulkAdd(files);
    await db.thumbs.bulkAdd(thumbs);
    await db.methods.bulkAdd(d.methods);
    await db.audit.bulkAdd(d.audit.map(({ seq: _s, ...a }) => a));
    await db.settings.bulkPut([...d.settings.filter((s) => !DEVICE_ONLY_SETTINGS.includes(s.key)), ...keep]);
    await db.audit.add({ at: nowStamp(), entity: 'backup', entityId: p.manifest!.createdAt, action: 'import', summary: 'replace', changes: [] });
  });
  return p.manifest.counts;
}

/**
 * Adds what is not already here, never duplicating: records with an existing
 * id are skipped; companies are matched by name; an invoice whose number
 * already exists for that company is skipped, along with any payment that
 * would allocate to a skipped invoice (so nothing is counted twice).
 */
export async function restoreMerge(p: BackupPreview) {
  if (!p.ok || !p.data || !p.manifest) throw new Error('invalid backup');
  const d = p.data;
  const cur = {
    companies: await db.companies.toArray(),
    invoiceIds: new Set(await db.invoices.toCollection().primaryKeys()),
    invoiceKeys: new Set((await db.invoices.toArray()).filter((i) => i.numberKey).map((i) => `${i.companyId}|${i.numberKey}`)),
    paymentIds: new Set(await db.payments.toCollection().primaryKeys()),
    methods: await db.methods.toArray(),
  };
  const companyMap = new Map<string, string>();
  const byName = new Map(cur.companies.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const curCompanyIds = new Set(cur.companies.map((c) => c.id));
  const newCompanies: Company[] = [];
  for (const c of d.companies) {
    if (curCompanyIds.has(c.id)) companyMap.set(c.id, c.id);
    else if (byName.has(c.name.trim().toLowerCase())) companyMap.set(c.id, byName.get(c.name.trim().toLowerCase())!);
    else {
      companyMap.set(c.id, c.id);
      newCompanies.push(c);
    }
  }
  const skippedInvoices = new Set<string>();
  const newInvoices: Invoice[] = [];
  for (const i of d.invoices) {
    const companyId = companyMap.get(i.companyId)!;
    if (cur.invoiceIds.has(i.id) || (i.numberKey && cur.invoiceKeys.has(`${companyId}|${i.numberKey}`))) {
      skippedInvoices.add(i.id);
      continue;
    }
    newInvoices.push({ ...i, companyId });
  }
  const newInvoiceIds = new Set(newInvoices.map((i) => i.id));
  const allocsByPayment = new Map<string, Allocation[]>();
  for (const a of d.allocations) allocsByPayment.set(a.paymentId, [...(allocsByPayment.get(a.paymentId) ?? []), a]);
  const newPayments: Payment[] = [];
  const newAllocs: Allocation[] = [];
  let skippedPayments = 0;
  for (const pay of d.payments) {
    const allocs = allocsByPayment.get(pay.id) ?? [];
    if (cur.paymentIds.has(pay.id) || allocs.some((a) => !newInvoiceIds.has(a.invoiceId))) {
      skippedPayments++;
      continue;
    }
    const companyId = companyMap.get(pay.companyId)!;
    newPayments.push({ ...pay, companyId });
    newAllocs.push(...allocs.map((a) => ({ ...a, companyId })));
  }
  const newPages = d.pages.filter((pg) => newInvoiceIds.has(pg.invoiceId));
  const neededFiles = new Set<string>([
    ...newPages.map((pg) => pg.fileId),
    ...newPages.flatMap((pg) => (pg.thumbId ? [pg.thumbId] : [])),
    ...newPayments.flatMap((x) => (x.receiptFileId ? [x.receiptFileId] : [])),
    ...newCompanies.flatMap((c) => (c.logoFileId ? [c.logoFileId] : [])),
  ]);
  const methodIds = new Set(cur.methods.map((m) => m.id));
  const methodByName = new Map(cur.methods.map((m) => [m.name.trim().toLowerCase(), m.id]));
  const methodMap = new Map<string, string>();
  const newMethods: PaymentMethod[] = [];
  for (const m of d.methods) {
    if (methodIds.has(m.id)) methodMap.set(m.id, m.id);
    else if (methodByName.has(m.name.trim().toLowerCase())) methodMap.set(m.id, methodByName.get(m.name.trim().toLowerCase())!);
    else {
      methodMap.set(m.id, m.id);
      newMethods.push({ ...m, order: cur.methods.length + newMethods.length });
    }
  }
  for (const pay of newPayments) pay.methodId = methodMap.get(pay.methodId) ?? pay.methodId;
  const { files, thumbs } = await extractBlobs(p, neededFiles);

  await db.transaction('rw', ALL_TABLES(), async () => {
    await db.companies.bulkAdd(newCompanies);
    await db.invoices.bulkAdd(newInvoices);
    await db.payments.bulkAdd(newPayments);
    await db.allocations.bulkAdd(newAllocs);
    await db.pages.bulkAdd(newPages);
    await db.files.bulkAdd(files);
    await db.thumbs.bulkAdd(thumbs);
    await db.methods.bulkAdd(newMethods);
    await db.audit.add({ at: nowStamp(), entity: 'backup', entityId: p.manifest!.createdAt, action: 'import', summary: 'merge', changes: [] });
  });
  const added = newCompanies.length + newInvoices.length + newPayments.length;
  const skipped = d.companies.length - newCompanies.length + skippedInvoices.size + skippedPayments;
  return { added, skipped, companies: newCompanies.length, invoices: newInvoices.length, payments: newPayments.length };
}

/** Live database integrity check (orphans, over-allocation, missing files). */
export async function checkIntegrity() {
  const [companies, invoices, payments, allocations, pages, files] = await Promise.all([
    db.companies.toArray(),
    db.invoices.toArray(),
    db.payments.toArray(),
    db.allocations.toArray(),
    db.pages.toArray(),
    db.files.toCollection().keys(),
  ]);
  return financialErrors({ companies, invoices, payments, allocations, pages, files: (files as string[]).map((id) => ({ id, mime: '', size: 0, name: '', createdAt: '' })) });
}

export async function storageBreakdown() {
  let docs = 0, thumbs = 0, other = 0;
  const pageFileIds = new Set((await db.pages.toArray()).map((p) => p.fileId));
  await db.files.each((f) => {
    if (pageFileIds.has(f.id)) docs += f.size;
    else other += f.size;
  });
  await db.thumbs.each((t) => {
    thumbs += t.blob.size;
  });
  return { docs, thumbs, other, fileCount: await db.files.count() };
}
