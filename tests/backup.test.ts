import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { ArchiveDB, useDatabase, db } from '../src/db/db';
import * as repo from '../src/db/repo';
import { createBackup, readBackup, restoreMerge, restoreReplace, checkIntegrity } from '../src/backup/backup';
import { buildLedger } from '../src/domain/ledger';

const MRU = (n: number) => n * 100;

async function fresh(name: string) {
  const d = new ArchiveDB(name + Math.random().toString(36).slice(2));
  await d.open();
  useDatabase(d);
  return d;
}

const img = (seed: number) => new Blob([new Uint8Array(2000).map((_, i) => (i * seed) % 251)], { type: 'image/jpeg' });
const page = (seed: number): repo.NewPage => ({ kind: 'image', blob: img(seed), name: `p${seed}.jpg`, thumb: new Blob([new Uint8Array([seed, 1, 2])], { type: 'image/jpeg' }), width: 100, height: 140, pdfPages: 1 });

async function snapshot() {
  const [c, i, p, a] = await Promise.all([db.companies.toArray(), db.invoices.toArray(), db.payments.toArray(), db.allocations.toArray()]);
  const l = buildLedger(c, i, p, a, '2026-12-13');
  return {
    counts: { companies: c.length, invoices: i.length, payments: p.length, allocations: a.length, pages: await db.pages.count(), files: await db.files.count(), thumbs: await db.thumbs.count() },
    totals: l.totals,
    perCompany: [...l.summaries.values()].map((s) => [s.company.name, s.purchases, s.paid, s.due]).sort(),
    fileHashes: (await db.files.toArray()).map((f) => f.id + ':' + f.size).sort(),
  };
}

describe('backup round trip', () => {
  it('exports a full ZIP and restores identically into a separate database', async () => {
    await fresh('src');
    const a = await repo.saveCompany({ name: 'Pharma A', phone: '22 33 44 55', logo: img(9) });
    const b = await repo.saveCompany({ name: 'Pharma B' });
    // a 3-page invoice; pages reordered afterwards
    const i1 = await repo.createInvoice({ companyId: a, number: '100', invoiceDate: '2026-10-01', receivedDate: '2026-10-01', total: MRU(20000), dueDate: '2026-11-01', notes: 'urgent' }, { pages: [page(1), page(2), page(3)], paidNow: MRU(5000), paidMethodId: 'cash' });
    const pages = await db.pages.where('invoiceId').equals(i1).sortBy('order');
    await repo.updateInvoice(i1, { companyId: a, number: '100', invoiceDate: '2026-10-01', receivedDate: '2026-10-01', total: MRU(20000), dueDate: '2026-11-01', notes: 'urgent' }, { pages: [pages[2], pages[0], pages[1]].map((p) => ({ existingId: p.id })) });
    const i2 = await repo.createInvoice({ companyId: b, number: '', invoiceDate: '2026-11-01', receivedDate: '2026-11-01', total: MRU(30000), dueDate: '', notes: '' }, { pages: [page(4)], paidNow: 0, paidMethodId: '' });
    await repo.createPayment({ companyId: b, amount: MRU(12000), date: '2026-11-20', methodId: 'bankily', reference: 'R1', notes: '', allocations: [{ invoiceId: i2, amount: MRU(12000) }], receipt: img(7) });

    const before = await snapshot();
    const reordered = (await db.pages.where('invoiceId').equals(i1).sortBy('order')).map((p) => p.id);
    expect(reordered).toEqual([pages[2].id, pages[0].id, pages[1].id]);
    expect(before.counts).toMatchObject({ companies: 2, invoices: 2, payments: 2, pages: 4, files: 6 });

    const { data: zipBytes, manifest } = await createBackup('test', 'uint8array');
    expect(manifest.counts.files).toBe(6);
    expect(manifest.totals.due).toBe(MRU(50000 - 17000));

    // restore into a brand-new, separate database
    await fresh('dst');
    const preview = await readBackup(zipBytes);
    expect(preview.errors).toEqual([]);
    expect(preview.ok).toBe(true);
    await restoreReplace(preview);
    const after = await snapshot();
    expect(after.counts).toEqual(before.counts);
    expect(after.totals).toEqual(before.totals);
    expect(after.perCompany).toEqual(before.perCompany);
    expect(after.fileHashes).toEqual(before.fileHashes);
    expect((await db.pages.where('invoiceId').equals(i1).sortBy('order')).map((p) => p.id)).toEqual(reordered);
    expect(await checkIntegrity()).toEqual([]);

    // merging the same backup again adds nothing (no duplicates)
    const merged = await restoreMerge(await readBackup(zipBytes));
    expect(merged.added).toBe(0);
    expect((await snapshot()).counts).toEqual(before.counts);
  });

  it('rejects a tampered backup before touching current data', async () => {
    await fresh('tamper');
    const c = await repo.saveCompany({ name: 'X' });
    await repo.createInvoice({ companyId: c, number: '1', invoiceDate: '2026-01-01', receivedDate: '2026-01-01', total: MRU(10), dueDate: '', notes: '' }, { pages: [page(5)], paidNow: 0, paidMethodId: '' });
    const { data } = await createBackup('test', 'uint8array');
    const zip = await JSZip.loadAsync(data);
    const path = Object.keys(zip.files).find((p) => /^files\/.+/.test(p))!;
    zip.file(path, new Uint8Array([1, 2, 3]));
    const bad = await zip.generateAsync({ type: 'uint8array' });
    const preview = await readBackup(bad);
    expect(preview.ok).toBe(false);
    expect(preview.errors.some((e) => e.includes('corrupted'))).toBe(true);
    await expect(restoreReplace(preview)).rejects.toThrow();
    expect(await db.invoices.count()).toBe(1);
  });

  it('merges into an existing database without double counting', async () => {
    await fresh('m1');
    const a = await repo.saveCompany({ name: 'Shared Co' });
    await repo.createInvoice({ companyId: a, number: 'S-1', invoiceDate: '2026-01-01', receivedDate: '2026-01-01', total: MRU(100), dueDate: '', notes: '' }, { pages: [], paidNow: MRU(40), paidMethodId: 'cash' });
    await repo.createInvoice({ companyId: a, number: 'S-2', invoiceDate: '2026-01-02', receivedDate: '2026-01-02', total: MRU(50), dueDate: '', notes: '' }, { pages: [], paidNow: 0, paidMethodId: '' });
    const { data } = await createBackup('test', 'uint8array');

    // another device already has "Shared Co" (different id) with invoice S-1
    await fresh('m2');
    const local = await repo.saveCompany({ name: 'shared co' });
    await repo.createInvoice({ companyId: local, number: 'S-1', invoiceDate: '2026-01-01', receivedDate: '2026-01-01', total: MRU(100), dueDate: '', notes: '' }, { pages: [], paidNow: 0, paidMethodId: '' });
    const r = await restoreMerge(await readBackup(data));
    expect(r.invoices).toBe(1); // only S-2
    expect(r.payments).toBe(0); // S-1's payment skipped with its invoice
    expect(await db.companies.count()).toBe(1);
    expect(await checkIntegrity()).toEqual([]);
  });
});
