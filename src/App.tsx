import { lazy, Suspense, useEffect, useState } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { SettingsProvider, useSettings } from './app/settings';
import { LedgerProvider } from './app/ledger';
import { BottomNav } from './app/shell';
import { OverlayProvider } from './ui/overlay';
import { Button } from './ui/core';
import { LockGate } from './features/lock';
import { useDailyNotification } from './features/alerts';
import Dashboard from './screens/Dashboard';
import Archive from './screens/Archive';
import InvoiceDetail from './screens/InvoiceDetail';
import InvoiceForm from './screens/InvoiceForm';
import Companies from './screens/Companies';
import CompanyDetail from './screens/CompanyDetail';
import CompanyForm from './screens/CompanyForm';
import PaymentForm from './screens/PaymentForm';
import { PaymentDetail, PaymentsList } from './screens/Payments';
import { Alerts, AuditLog, Dues, GlobalSearch, More, NotFound } from './screens/Misc';

// Heavier, less frequent screens are code-split.
const Reports = lazy(() => import('./screens/Reports'));
const Backup = lazy(() => import('./screens/Backup'));
const Settings = lazy(() => import('./screens/Settings'));

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Service worker updates wait for the user: nothing reloads mid-entry, data stays in IndexedDB. */
function UpdateBanner() {
  const { t } = useSettings();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (reg) setInterval(() => reg.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-[65] flex justify-center px-4 pt-[calc(env(safe-area-inset-top)+10px)]">
      <div className="anim-page flex w-full max-w-md items-center gap-3 rounded-2xl bg-[#101D2C] px-4 py-3 text-[13.5px] text-[#F8F7F4] shadow-pop">
        <RefreshCw size={18} className="shrink-0 text-[#D4BB88]" aria-hidden />
        <span className="flex-1">{t('updateAvailable')}</span>
        <Button size="sm" variant="gold" onClick={() => updateServiceWorker(true)}>{t('updateNow')}</Button>
      </div>
    </div>
  );
}

function Persist() {
  // Ask once for persistent storage so the browser does not evict the archive.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (asked) return;
    setAsked(true);
    navigator.storage?.persisted?.().then((p) => !p && navigator.storage.persist?.()).catch(() => undefined);
  }, [asked]);
  return null;
}

function Shell() {
  useDailyNotification();
  return (
    <>
      <ScrollTop />
      <Persist />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/invoices" element={<Archive />} />
          <Route path="/invoices/new" element={<InvoiceForm key="new" />} />
          <Route path="/invoices/:id" element={<InvoiceDetail />} />
          <Route path="/invoices/:id/edit" element={<InvoiceForm key="edit" />} />
          <Route path="/companies" element={<Companies />} />
          <Route path="/companies/new" element={<CompanyForm key="new" />} />
          <Route path="/companies/:id" element={<CompanyDetail />} />
          <Route path="/companies/:id/edit" element={<CompanyForm key="edit" />} />
          <Route path="/payments" element={<PaymentsList />} />
          <Route path="/payments/new" element={<PaymentForm key="new" />} />
          <Route path="/payments/:id" element={<PaymentDetail />} />
          <Route path="/payments/:id/edit" element={<PaymentForm key="edit" />} />
          <Route path="/dues" element={<Dues />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/backup" element={<Backup />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/audit" element={<AuditLog />} />
          <Route path="/more" element={<More />} />
          <Route path="/search" element={<GlobalSearch />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <BottomNav />
      <UpdateBanner />
    </>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <OverlayProvider>
        <LockGate>
          <LedgerProvider>
            <HashRouter>
              <Shell />
            </HashRouter>
          </LedgerProvider>
        </LockGate>
      </OverlayProvider>
    </SettingsProvider>
  );
}
