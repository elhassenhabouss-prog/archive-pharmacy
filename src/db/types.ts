import type { Minor } from '../lib/money';
import type { ISODate } from '../lib/dates';

export interface Company {
  id: string;
  name: string;
  phone: string;
  address: string;
  contact: string;
  notes: string;
  logoFileId: string | null;
  archived: 0 | 1;
  createdAt: string;
  updatedAt: string;
}

export interface Invoice {
  id: string;
  companyId: string;
  /** Supplier's printed number, may be empty. */
  number: string;
  /** Canonical form of `number` for duplicate detection ('' when no number). */
  numberKey: string;
  /** Unique internal reference, always present. */
  ref: string;
  invoiceDate: ISODate;
  receivedDate: ISODate;
  total: Minor;
  dueDate: ISODate | '';
  notes: string;
  pageCount: number;
  coverThumbId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PaymentOrigin = 'manual' | 'invoice';

export interface Payment {
  id: string;
  companyId: string;
  amount: Minor;
  date: ISODate;
  methodId: string;
  reference: string;
  notes: string;
  receiptFileId: string | null;
  /** 'invoice' = recorded automatically as the amount paid on receipt. */
  origin: PaymentOrigin;
  createdAt: string;
  updatedAt: string;
}

/** Share of a payment applied to one invoice. Sum per payment === payment.amount. */
export interface Allocation {
  id: string;
  paymentId: string;
  invoiceId: string;
  companyId: string;
  amount: Minor;
}

export type PageKind = 'image' | 'pdf';

export interface Page {
  id: string;
  invoiceId: string;
  order: number;
  kind: PageKind;
  fileId: string;
  thumbId: string | null;
  /** number of pages inside the file (1 for images). */
  pdfPages: number;
  width: number;
  height: number;
}

export interface StoredFile {
  id: string;
  blob: Blob;
  mime: string;
  size: number;
  name: string;
  createdAt: string;
}

export interface Thumb {
  id: string;
  blob: Blob;
}

export interface PaymentMethod {
  id: string;
  name: string;
  builtin: 0 | 1;
  archived: 0 | 1;
  order: number;
}

export interface AuditChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface AuditEntry {
  seq?: number;
  at: string;
  entity: 'company' | 'invoice' | 'payment' | 'method' | 'backup' | 'settings';
  entityId: string;
  action: 'create' | 'update' | 'delete' | 'archive' | 'restore' | 'import';
  summary: string;
  changes: AuditChange[];
}

export interface Setting {
  key: string;
  value: unknown;
}
