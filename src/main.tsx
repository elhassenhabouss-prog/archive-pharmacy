import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { db } from './db/db';

// Open the database early so a blocked/failed upgrade is reported clearly.
db.open().catch((e) => {
  const root = document.getElementById('root')!;
  root.innerHTML = `<div style="padding:32px;font-family:system-ui;text-align:center;color:#B3261E">
    <h2>تعذر فتح قاعدة البيانات المحلية</h2><p>Base de données locale indisponible.</p>
    <pre style="white-space:pre-wrap;color:#4A5768;font-size:12px">${String(e?.message ?? e)}</pre></div>`;
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
