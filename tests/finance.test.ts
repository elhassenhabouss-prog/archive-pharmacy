import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ArchiveDB, useDatabase, db } from '../src/db/db';
import * as repo from '../src/db/repo';
import { buildLedger, companyStatement, suggestAllocation, settlementOrder } from '../src/domain/ledger';
import { parseMoney, formatMinor } from '../src/lib/money';

const MRU = (n: number) => n * 100;
const TODAY = '2026-12-13';

async function ledger() {
  const [c, i, p, a] = await Promise.all([db.companies.toArray(), db.invoices.toArray(), db.payments.toArray(), db.allocations.toArray()]);
  return buildLedger(c, i, p, a, TODAY);
}

async function seed() {
  const companyId = await repo.saveCompany({ name: 'شركة الاختبار' });
  const base = { companyId, receivedDate: '2026-12-01', dueDate: '' as const, notes: '' };
  const i1 = await repo.createInvoice({ ...base, number: 'F-001', invoiceDate: '2026-11-01', total: MRU(20000) }, { pages: [], paidNow: 0, paidMethodId: 'cash' });
  const i2 = await repo.createInvoice({ ...base, number: 'F-002', invoiceDate: '2026-11-10', total: MRU(30000) }, { pages: [], paidNow: 0, paidMethodId: 'cash' });
  const i3 = await repo.createInvoice({ ...base, number: 'F-003', invoiceDate: '2026-11-20', total: MRU(50000) }, { pages: [], paidNow: 0, paidMethodId: 'cash' });
  return { companyId, i1, i2, i3 };
}

beforeEach(async () => {
  const name = 'test-' + Math.random().toString(36).slice(2);
  const fresh = new ArchiveDB(name);
  await fresh.open();
  useDatabase(fresh);
});

describe('money', () => {
  it('parses user amounts exactly', () => {
    expect(parseMoney('20000')).toBe(2_000_000);
    expect(parseMoney('20 000')).toBe(2_000_000);
    expect(parseMoney('20,000')).toBe(2_000_000);
    expect(parseMoney('1.234.567')).toBe(123_456_700);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('12.50')).toBe(1250);
    expect(parseMoney('١٢٣٤')).toBe(123_400);
    expect(parseMoney('-5')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('0.1')! + parseMoney('0.2')!).toBe(parseMoney('0.3'));
  });
  it('formats', () => {
    expect(formatMinor(2_000_000, { grouping: 'comma' })).toBe('20,000');
    expect(formatMinor(1250, { grouping: 'comma' })).toBe('12.50');
  });
});

describe('mandatory accounting scenario', () => {
  it('oldest-first ignores due dates (an undated newer invoice does not jump ahead)', async () => {
    const companyId = await repo.saveCompany({ name: 'ترتيب' });
    const mk = (number: string, total: number, d: string, due: string) =>
      repo.createInvoice({ companyId, number, invoiceDate: d, receivedDate: d, total: MRU(total), dueDate: due, notes: '' }, { pages: [], paidNow: 0, paidMethodId: '' });
    const a = await mk('S-20', 20000, '2026-10-01', '2026-11-01');
    const b = await mk('S-30', 30000, '2026-11-01', '2026-12-20');
    const c = await mk('S-50', 50000, '2026-12-01', '');
    const l = await ledger();
    const order = settlementOrder(l.invoices.filter((v) => v.invoice.companyId === companyId));
    expect(order.map((v) => v.invoice.id)).toEqual([a, b, c]);
    const sug = suggestAllocation(MRU(40000), order.map((v) => ({ invoiceId: v.invoice.id, available: v.remaining })));
    expect([sug.get(a), sug.get(b), sug.get(c)]).toEqual([MRU(20000), MRU(20000), undefined]);
  });

  it('3 invoices, 40,000 split across first two', async () => {
    const { companyId, i1, i2, i3 } = await seed();
    let l = await ledger();
    expect(l.summaries.get(companyId)!.purchases).toBe(MRU(100000));

    // suggestion = oldest first
    const order = settlementOrder(l.invoices.filter((v) => v.invoice.companyId === companyId));
    const sug = suggestAllocation(MRU(40000), order.map((v) => ({ invoiceId: v.invoice.id, available: v.remaining })));
    expect(sug.get(i1)).toBe(MRU(20000));
    expect(sug.get(i2)).toBe(MRU(20000));
    expect(sug.has(i3)).toBe(false);

    const payId = await repo.createPayment({
      companyId, amount: MRU(40000), date: '2026-12-05', methodId: 'bankily', reference: 'TX1', notes: '',
      allocations: [...sug].map(([invoiceId, amount]) => ({ invoiceId, amount })),
    });
    l = await ledger();
    const s = l.summaries.get(companyId)!;
    expect(s.paid).toBe(MRU(40000));
    expect(s.due).toBe(MRU(60000));
    expect(l.invoiceById.get(i1)!.status).toBe('paid');
    expect(l.invoiceById.get(i2)!.remaining).toBe(MRU(10000));
    expect(l.invoiceById.get(i2)!.status).toBe('partial');
    expect(l.invoiceById.get(i3)!.remaining).toBe(MRU(50000));
    expect(l.invoiceById.get(i3)!.status).toBe('unpaid');
    expect(l.totals.due).toBe(MRU(60000));

    // edit: 40,000 → 25,000 on invoice 1 + 5,000 on invoice 3
    await repo.updatePayment(payId, {
      companyId, amount: MRU(25000), date: '2026-12-05', methodId: 'bankily', reference: 'TX1', notes: '',
      allocations: [{ invoiceId: i1, amount: MRU(20000) }, { invoiceId: i3, amount: MRU(5000) }],
    });
    l = await ledger();
    expect(l.summaries.get(companyId)!.paid).toBe(MRU(25000));
    expect(l.summaries.get(companyId)!.due).toBe(MRU(75000));
    expect(l.invoiceById.get(i2)!.remaining).toBe(MRU(30000));
    expect(l.invoiceById.get(i3)!.remaining).toBe(MRU(45000));
    expect(await db.allocations.count()).toBe(2);

    // delete: everything reopens, no orphan allocation remains
    await repo.deletePayment(payId);
    l = await ledger();
    expect(l.summaries.get(companyId)!.paid).toBe(0);
    expect(l.totals.due).toBe(MRU(100000));
    expect(await db.allocations.count()).toBe(0);
    const audit = await db.audit.where('entity').equals('payment').toArray();
    expect(audit.map((a) => a.action)).toEqual(['create', 'update', 'delete']);
  });

  it('rejects over-payment, negative and mismatched allocations atomically', async () => {
    const { companyId, i1, i2 } = await seed();
    const bad = (amount: number, allocations: { invoiceId: string; amount: number }[]) =>
      repo.createPayment({ companyId, amount, date: '2026-12-05', methodId: 'cash', reference: '', notes: '', allocations });
    await expect(bad(MRU(25000), [{ invoiceId: i1, amount: MRU(25000) }])).rejects.toMatchObject({ code: 'payment.exceedsInvoice' });
    await expect(bad(MRU(30000), [{ invoiceId: i1, amount: MRU(20000) }])).rejects.toMatchObject({ code: 'payment.allocationMismatch' });
    await expect(bad(-100, [{ invoiceId: i1, amount: -100 }])).rejects.toMatchObject({ code: 'payment.amountInvalid' });
    await expect(bad(MRU(200000), [{ invoiceId: i1, amount: MRU(20000) }, { invoiceId: i2, amount: MRU(180000) }])).rejects.toMatchObject({ code: 'payment.exceedsInvoice' });
    expect(await db.payments.count()).toBe(0);
    expect(await db.allocations.count()).toBe(0);
  });

  it('paid-on-receipt creates a linked payment; total cannot drop below paid', async () => {
    const companyId = await repo.saveCompany({ name: 'X' });
    const id = await repo.createInvoice(
      { companyId, number: '77', invoiceDate: TODAY, receivedDate: TODAY, total: MRU(1000), dueDate: '2026-12-01', notes: '' },
      { pages: [], paidNow: MRU(400), paidMethodId: 'cash' },
    );
    const l = await ledger();
    expect(l.payments).toHaveLength(1);
    expect(l.payments[0].origin).toBe('invoice');
    expect(l.invoiceById.get(id)!.remaining).toBe(MRU(600));
    expect(l.invoiceById.get(id)!.overdue).toBe(true);
    await expect(
      repo.updateInvoice(id, { companyId, number: '77', invoiceDate: TODAY, receivedDate: TODAY, total: MRU(300), dueDate: '', notes: '' }),
    ).rejects.toMatchObject({ code: 'invoice.totalBelowPaid' });
    // duplicate number in the same company is caught (case/space-insensitive)
    await expect(
      repo.createInvoice({ companyId, number: ' 0077 ', invoiceDate: TODAY, receivedDate: TODAY, total: MRU(5), dueDate: '', notes: '' }, { pages: [], paidNow: 0, paidMethodId: '' }),
    ).rejects.toMatchObject({ code: 'invoice.duplicateNumber' });
    // deleting the invoice removes its on-receipt payment with it
    await repo.deleteInvoice(id);
    expect(await db.payments.count()).toBe(0);
    expect(await db.allocations.count()).toBe(0);
  });

  it('company with records cannot be deleted; statement balances', async () => {
    const { companyId, i1 } = await seed();
    await expect(repo.deleteCompany(companyId)).rejects.toMatchObject({ code: 'company.hasRecords' });
    await repo.createPayment({ companyId, amount: MRU(5000), date: '2026-11-15', methodId: 'cash', reference: '', notes: '', allocations: [{ invoiceId: i1, amount: MRU(5000) }] });
    const st = companyStatement(companyId, await db.invoices.toArray(), await db.payments.toArray(), { from: '2026-11-05', to: '2026-11-30' }, { invoice: () => 'i', payment: () => 'p' });
    expect(st.opening).toBe(MRU(20000));
    expect(st.totalDebit).toBe(MRU(80000));
    expect(st.totalCredit).toBe(MRU(5000));
    expect(st.closing).toBe(MRU(95000));
    expect(st.lines.at(-1)!.balance).toBe(st.closing);
  });
});
