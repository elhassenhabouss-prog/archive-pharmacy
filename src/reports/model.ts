/**
 * Report data, independent of output format (PDF pages or Excel sheet).
 * Every figure is computed from the records through the ledger.
 */
import type { Ledger } from '../domain/ledger';
import { companyStatement } from '../domain/ledger';
import { inPeriod, type ISODate, type Period } from '../lib/dates';
import type { Minor } from '../lib/money';
import { translate, type Lang } from '../app/settings';
import type { StringKey } from '../i18n/strings';

export type ReportType = 'statement' | 'companies' | 'invoices' | 'payments' | 'outstanding' | 'overdue';

export type Cell = string | { money: Minor } | { date: ISODate } | { int: number };
export type RowTone = 'invoice' | 'payment' | 'overdue' | 'opening' | 'total' | undefined;

export interface Column {
  label: string;
  width: number; // relative weight
  align: 'start' | 'end';
}

export interface ReportModel {
  type: ReportType;
  lang: Lang;
  title: string;
  subtitle: string;
  periodLabel: string;
  summary: { label: string; value: Minor; tone?: 'ok' | 'bad' | 'gold' }[];
  columns: Column[];
  rows: { cells: Cell[]; tone?: RowTone }[];
}

export interface ReportInput {
  type: ReportType;
  ledger: Ledger;
  period: Period;
  companyId?: string;
  lang: Lang;
  methodName: (id: string) => string;
  formatDate: (d: ISODate) => string;
}

export function buildReport(inp: ReportInput): ReportModel {
  const { ledger: l, period, lang } = inp;
  const t = (k: StringKey, p?: Record<string, string | number>) => translate(lang, k, p);
  const periodLabel =
    inp.type === 'outstanding' || inp.type === 'overdue'
      ? `${t('today')}: ${inp.formatDate(l.today)}`
      : period.from || period.to
        ? `${t('from')} ${period.from ? inp.formatDate(period.from) : '…'}  ${t('to')} ${period.to ? inp.formatDate(period.to) : '…'}`
        : t('allPeriods');
  const company = (id: string) => l.companyById.get(id)?.name ?? '—';
  const invLabel = (n: string, ref: string) => n || ref;
  const statusText = (s: 'paid' | 'partial' | 'unpaid', overdue: boolean) => (overdue ? t('stOverdue') : t(s === 'paid' ? 'stPaid' : s === 'partial' ? 'stPartial' : 'stUnpaid'));
  const base = { type: inp.type, lang, periodLabel, subtitle: '' };

  switch (inp.type) {
    case 'statement': {
      const id = inp.companyId!;
      const st = companyStatement(id, l.invoices.map((v) => v.invoice), l.payments, period, {
        invoice: (i) => `${t('invoice')} ${invLabel(i.number, i.ref)}`,
        payment: (p) => `${t('payment')} · ${inp.methodName(p.methodId)}${p.reference ? ' · ' + p.reference : ''}`,
      });
      return {
        ...base,
        title: t('statement'),
        subtitle: company(id),
        summary: [
          { label: t('openingBalance'), value: st.opening },
          { label: t('debit'), value: st.totalDebit },
          { label: t('credit'), value: st.totalCredit, tone: 'ok' },
          { label: t('closingBalance'), value: st.closing, tone: 'gold' },
        ],
        columns: [
          { label: t('date'), width: 1.1, align: 'start' },
          { label: t('movement'), width: 3, align: 'start' },
          { label: t('debit'), width: 1.4, align: 'end' },
          { label: t('credit'), width: 1.4, align: 'end' },
          { label: t('balance'), width: 1.5, align: 'end' },
        ],
        rows: [
          { cells: [period.from ? { date: period.from } : '', t('openingBalance'), '', '', { money: st.opening }], tone: 'opening' },
          ...st.lines.map((ln) => ({ cells: [{ date: ln.date }, ln.label, ln.debit ? { money: ln.debit } : '', ln.credit ? { money: ln.credit } : '', { money: ln.balance }] as Cell[], tone: ln.kind as RowTone })),
          { cells: ['', t('total'), { money: st.totalDebit }, { money: st.totalCredit }, { money: st.closing }], tone: 'total' },
        ],
      };
    }
    case 'companies': {
      const rows: { cells: Cell[]; tone?: RowTone }[] = [];
      let sp = 0, sd = 0, sb = 0, sn = 0;
      const comps = [...l.companies].sort((a, b) => a.name.localeCompare(b.name));
      for (const c of comps) {
        let purchases = 0, paid = 0, count = 0, balance = 0;
        for (const v of l.invoices) {
          if (v.invoice.companyId !== c.id) continue;
          if (inPeriod(v.invoice.invoiceDate, period)) { purchases += v.invoice.total; count++; }
          if (!period.to || v.invoice.invoiceDate <= period.to) balance += v.invoice.total;
        }
        for (const p of l.payments) {
          if (p.companyId !== c.id) continue;
          if (inPeriod(p.date, period)) paid += p.amount;
          if (!period.to || p.date <= period.to) balance -= p.amount;
        }
        if (!purchases && !paid && !balance) continue;
        rows.push({ cells: [c.name, { int: count }, { money: purchases }, { money: paid }, { money: balance }] });
        sp += purchases; sd += paid; sb += balance; sn += count;
      }
      rows.push({ cells: [t('total'), { int: sn }, { money: sp }, { money: sd }, { money: sb }], tone: 'total' });
      return {
        ...base,
        title: t('rCompanies'),
        summary: [
          { label: t('totalInvoices'), value: sp },
          { label: t('totalPaid'), value: sd, tone: 'ok' },
          { label: t('balanceAtEnd'), value: sb, tone: 'gold' },
        ],
        columns: [
          { label: t('company'), width: 3, align: 'start' },
          { label: t('count'), width: 0.8, align: 'end' },
          { label: t('purchases'), width: 1.6, align: 'end' },
          { label: t('paid'), width: 1.6, align: 'end' },
          { label: t('balanceAtEnd'), width: 1.7, align: 'end' },
        ],
        rows,
      };
    }
    case 'invoices': {
      const list = l.invoices.filter((v) => inPeriod(v.invoice.invoiceDate, period) && (!inp.companyId || v.invoice.companyId === inp.companyId)).sort((a, b) => (a.invoice.invoiceDate < b.invoice.invoiceDate ? -1 : 1));
      const tot = list.reduce((s, v) => s + v.invoice.total, 0), paid = list.reduce((s, v) => s + v.paid, 0), rem = list.reduce((s, v) => s + v.remaining, 0);
      return {
        ...base,
        title: t('rInvoices'),
        subtitle: inp.companyId ? company(inp.companyId) : '',
        summary: [
          { label: t('totalInvoices'), value: tot },
          { label: t('totalPaid'), value: paid, tone: 'ok' },
          { label: t('totalRemaining'), value: rem, tone: 'gold' },
        ],
        columns: [
          { label: t('date'), width: 1.5, align: 'start' },
          { label: t('company'), width: 2.0, align: 'start' },
          { label: t('invoiceNumber'), width: 1.3, align: 'start' },
          { label: t('total'), width: 1.4, align: 'end' },
          { label: t('paid'), width: 1.3, align: 'end' },
          { label: t('remaining'), width: 1.3, align: 'end' },
          { label: t('status'), width: 1.2, align: 'start' },
        ],
        rows: [
          ...list.map((v) => ({ cells: [{ date: v.invoice.invoiceDate }, company(v.invoice.companyId), invLabel(v.invoice.number, v.invoice.ref), { money: v.invoice.total }, { money: v.paid }, { money: v.remaining }, statusText(v.status, v.overdue)] as Cell[], tone: (v.overdue ? 'overdue' : undefined) as RowTone })),
          { cells: [t('total'), { int: list.length }, '', { money: tot }, { money: paid }, { money: rem }, ''], tone: 'total' },
        ],
      };
    }
    case 'payments': {
      const list = l.payments.filter((p) => inPeriod(p.date, period) && (!inp.companyId || p.companyId === inp.companyId)).sort((a, b) => (a.date < b.date ? -1 : 1));
      const tot = list.reduce((s, p) => s + p.amount, 0);
      return {
        ...base,
        title: t('rPayments'),
        subtitle: inp.companyId ? company(inp.companyId) : '',
        summary: [{ label: t('totalPaid'), value: tot, tone: 'ok' }],
        columns: [
          { label: t('date'), width: 1.5, align: 'start' },
          { label: t('company'), width: 2.4, align: 'start' },
          { label: t('method'), width: 1.5, align: 'start' },
          { label: t('invoicesCovered'), width: 1.8, align: 'start' },
          { label: t('amount'), width: 1.5, align: 'end' },
        ],
        rows: [
          ...list.map((p) => ({
            cells: [
              { date: p.date },
              company(p.companyId),
              inp.methodName(p.methodId) + (p.reference ? ` · ${p.reference}` : ''),
              (l.allocationsByPayment.get(p.id) ?? []).map((a) => { const v = l.invoiceById.get(a.invoiceId); return v ? invLabel(v.invoice.number, v.invoice.ref) : ''; }).join('، '),
              { money: p.amount },
            ] as Cell[],
            tone: 'payment' as RowTone,
          })),
          { cells: [t('total'), { int: list.length }, '', '', { money: tot }], tone: 'total' },
        ],
      };
    }
    case 'outstanding':
    case 'overdue': {
      const od = inp.type === 'overdue';
      const list = l.invoices
        .filter((v) => v.remaining > 0 && (!od || v.overdue) && (!inp.companyId || v.invoice.companyId === inp.companyId))
        .sort((a, b) => company(a.invoice.companyId).localeCompare(company(b.invoice.companyId)) || ((a.invoice.dueDate || a.invoice.invoiceDate) < (b.invoice.dueDate || b.invoice.invoiceDate) ? -1 : 1));
      const tot = list.reduce((s, v) => s + v.invoice.total, 0), paid = list.reduce((s, v) => s + v.paid, 0), rem = list.reduce((s, v) => s + v.remaining, 0);
      const overdue = list.filter((v) => v.overdue).reduce((s, v) => s + v.remaining, 0);
      return {
        ...base,
        title: od ? t('rOverdue') : t('rOutstanding'),
        subtitle: inp.companyId ? company(inp.companyId) : '',
        summary: [
          { label: t('totalInvoices'), value: tot },
          { label: t('totalPaid'), value: paid, tone: 'ok' },
          { label: t('totalRemaining'), value: rem, tone: 'gold' },
          ...(od ? [] : [{ label: t('totalOverdue'), value: overdue, tone: 'bad' as const }]),
        ],
        columns: [
          { label: t('company'), width: 1.55, align: 'start' },
          { label: t('invoiceNumber'), width: 1.45, align: 'start' },
          { label: t('date'), width: 1.45, align: 'start' },
          { label: od ? t('daysLateCol') : t('dueDate'), width: 1.45, align: od ? 'end' : 'start' },
          { label: t('total'), width: 1.35, align: 'end' },
          { label: t('paid'), width: 1.25, align: 'end' },
          { label: t('remaining'), width: 1.35, align: 'end' },
        ],
        rows: [
          ...list.map((v) => ({
            cells: [company(v.invoice.companyId), invLabel(v.invoice.number, v.invoice.ref), { date: v.invoice.invoiceDate }, od ? { int: -(v.daysToDue ?? 0) } : v.invoice.dueDate ? { date: v.invoice.dueDate } : '—', { money: v.invoice.total }, { money: v.paid }, { money: v.remaining }] as Cell[],
            tone: (v.overdue ? 'overdue' : undefined) as RowTone,
          })),
          { cells: [t('total'), { int: list.length }, '', '', { money: tot }, { money: paid }, { money: rem }], tone: 'total' },
        ],
      };
    }
  }
}
