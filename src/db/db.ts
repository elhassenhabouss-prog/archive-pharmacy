import Dexie, { type Table } from 'dexie';
import type { Allocation, AuditEntry, Company, Invoice, Page, Payment, PaymentMethod, Setting, StoredFile, Thumb } from './types';

export const SCHEMA_VERSION = 1;
export const DEFAULT_DB_NAME = 'archive-invoices';

export class ArchiveDB extends Dexie {
  companies!: Table<Company, string>;
  invoices!: Table<Invoice, string>;
  payments!: Table<Payment, string>;
  allocations!: Table<Allocation, string>;
  pages!: Table<Page, string>;
  files!: Table<StoredFile, string>;
  thumbs!: Table<Thumb, string>;
  methods!: Table<PaymentMethod, string>;
  audit!: Table<AuditEntry, number>;
  settings!: Table<Setting, string>;

  constructor(name = DEFAULT_DB_NAME) {
    super(name);
    // Version history. Never edit a published version: add a new one with an
    // .upgrade() so existing user data is migrated in place.
    this.version(1).stores({
      companies: 'id, name, archived, updatedAt',
      invoices: 'id, companyId, [companyId+numberKey], ref, invoiceDate, dueDate, total, createdAt',
      payments: 'id, companyId, date, methodId, createdAt',
      allocations: 'id, paymentId, invoiceId, companyId',
      pages: 'id, invoiceId, [invoiceId+order], fileId',
      files: 'id',
      thumbs: 'id',
      methods: 'id, order',
      audit: '++seq, at, entity, entityId',
      settings: 'key',
    });
    this.on('populate', (tx) => {
      const methods = tx.table('methods');
      DEFAULT_METHODS.forEach((m, i) => methods.add({ ...m, builtin: 1, archived: 0, order: i }));
    });
  }
}

export const DEFAULT_METHODS: { id: string; name: string }[] = [
  { id: 'cash', name: 'نقدًا' },
  { id: 'bankily', name: 'بنكيلي Bankily' },
  { id: 'masrvi', name: 'مصرفي Masrvi' },
  { id: 'sedad', name: 'السداد Sedad' },
  { id: 'bimbank', name: 'بيم بنك BimBank' },
  { id: 'bcipay', name: 'BCI PAY' },
];

/** The live database. Tests create their own isolated instances. */
export let db = new ArchiveDB();

export function useDatabase(instance: ArchiveDB) {
  db = instance;
}

export class StorageFullError extends Error {
  constructor() {
    super('storage-full');
  }
}

export function isQuotaError(e: unknown): boolean {
  const err = e as { name?: string; inner?: { name?: string } };
  return err?.name === 'QuotaExceededError' || err?.inner?.name === 'QuotaExceededError';
}
