import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { buildLedger, type Ledger } from '../domain/ledger';
import { todayISO } from '../lib/dates';
import type { PaymentMethod } from '../db/types';

interface Ctx {
  ledger: Ledger | null;
  methods: PaymentMethod[];
  methodName: (id: string) => string;
}

const LedgerContext = createContext<Ctx | null>(null);

/** Keeps "today" fresh if the app stays open past midnight. */
function useToday() {
  const [today, setToday] = useState(todayISO());
  useEffect(() => {
    const id = setInterval(() => setToday(todayISO()), 60_000);
    const onVis = () => setToday(todayISO());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return today;
}

export function LedgerProvider({ children }: { children: ReactNode }) {
  const data = useLiveQuery(async () => {
    const [companies, invoices, payments, allocations, methods] = await Promise.all([
      db.companies.toArray(),
      db.invoices.toArray(),
      db.payments.toArray(),
      db.allocations.toArray(),
      db.methods.orderBy('order').toArray(),
    ]);
    return { companies, invoices, payments, allocations, methods };
  }, []);
  const today = useToday();
  const ledger = useMemo(
    () => (data ? buildLedger(data.companies, data.invoices, data.payments, data.allocations, today) : null),
    [data, today],
  );
  const value = useMemo<Ctx>(() => {
    const methods = data?.methods ?? [];
    const byId = new Map(methods.map((m) => [m.id, m.name]));
    return { ledger, methods, methodName: (id) => byId.get(id) ?? id };
  }, [ledger, data]);
  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedgerCtx() {
  const c = useContext(LedgerContext);
  if (!c) throw new Error('LedgerProvider missing');
  return c;
}

export function useLedger(): Ledger | null {
  return useLedgerCtx().ledger;
}
