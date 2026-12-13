/**
 * Renders a report to A4 pages on canvas (150 dpi). The browser's own text
 * engine shapes Arabic and applies bidi, so letters join correctly and mixed
 * Arabic/Latin/number runs keep their order — something PDF text embedding
 * cannot guarantee without a full shaping engine. Pages are then wrapped into
 * a PDF. Rows are paginated explicitly so tables never overflow a page.
 */
import type { Cell, ReportModel } from './model';
import { formatMinor, type Grouping } from '../lib/money';
import { formatDate, nowStamp, type DateFormat } from '../lib/dates';
import { translate } from '../app/settings';

export const PAGE_W = 1240;
export const PAGE_H = 1754;
const M = 84; // page margin
const ROW_H = 46;
const HEAD_H = 50;
const FOOT_H = 70;

const C = {
  navy: '#101D2C',
  navy2: '#1C3549',
  gold: '#D4BB88',
  goldInk: '#7D6331',
  ivory: '#F8F7F4',
  line: '#E3DED3',
  zebra: '#FAF9F6',
  ink: '#101D2C',
  ink2: '#4A5768',
  ink3: '#7A8594',
  ok: '#1D7A4C',
  bad: '#B3261E',
  totalBg: '#F1EDE3',
};

export interface RenderOpts {
  org: { name: string; phone: string; address: string; logo: ImageBitmap | null };
  grouping: Grouping;
  dateFormat: DateFormat;
}

const FONT = (w: number, px: number) => `${w} ${px}px Inter, "IBM Plex Sans Arabic", sans-serif`;

export async function ensureFonts() {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all([
    document.fonts.load(FONT(400, 20), 'أبجد 123 Abc'),
    document.fonts.load(FONT(600, 20), 'أبجد 123 Abc'),
    document.fonts.load(FONT(700, 20), 'أبجد 123 Abc'),
  ]).catch(() => undefined);
}

function cellText(c: Cell, o: RenderOpts): string {
  if (typeof c === 'string') return c;
  if ('money' in c) return formatMinor(c.money, { grouping: o.grouping });
  if ('date' in c) return formatDate(c.date, o.dateFormat);
  return String(c.int);
}

function fit(ctx: CanvasRenderingContext2D, s: string, max: number): string {
  if (ctx.measureText(s).width <= max) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(s.slice(0, mid) + '…').width <= max) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + '…';
}

export function renderReport(model: ReportModel, o: RenderOpts): HTMLCanvasElement[] {
  const rtl = model.lang === 'ar';
  const t = (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate(model.lang, k, p);
  const generated = `${t('generatedAt')}: ${formatDate(nowStamp().slice(0, 10), o.dateFormat)} ${new Date().toTimeString().slice(0, 5)}`;

  // Column geometry (visual order mirrors in RTL).
  const tableW = PAGE_W - 2 * M;
  const totalWeight = model.columns.reduce((s, c) => s + c.width, 0);
  const widths = model.columns.map((c) => (c.width / totalWeight) * tableW);
  const xs: number[] = [];
  let acc = 0;
  for (const w of widths) {
    xs.push(rtl ? PAGE_W - M - acc - w : M + acc);
    acc += w;
  }

  // Pagination
  const firstHeader = 430;
  const nextHeader = 210;
  const perFirst = Math.floor((PAGE_H - firstHeader - HEAD_H - FOOT_H - M) / ROW_H);
  const perNext = Math.floor((PAGE_H - nextHeader - HEAD_H - FOOT_H - M) / ROW_H);
  const chunks: (typeof model.rows)[] = [];
  let i = 0;
  chunks.push(model.rows.slice(0, perFirst));
  i = perFirst;
  while (i < model.rows.length) {
    chunks.push(model.rows.slice(i, i + perNext));
    i += perNext;
  }
  const pages: HTMLCanvasElement[] = [];

  chunks.forEach((rows, pi) => {
    const cv = document.createElement('canvas');
    cv.width = PAGE_W;
    cv.height = PAGE_H;
    const ctx = cv.getContext('2d')!;
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    const startX = rtl ? PAGE_W - M : M;
    const endX = rtl ? M : PAGE_W - M;
    const alignStart: CanvasTextAlign = rtl ? 'right' : 'left';
    const alignEnd: CanvasTextAlign = rtl ? 'left' : 'right';

    // Top band
    ctx.fillStyle = C.navy;
    ctx.fillRect(0, 0, PAGE_W, 14);
    ctx.fillStyle = C.gold;
    ctx.fillRect(0, 14, PAGE_W, 4);

    let y = 64;
    // Organisation block
    const logoSize = 84;
    if (o.org.logo) {
      const lx = rtl ? PAGE_W - M - logoSize : M;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(lx, y, logoSize, logoSize, 18);
      ctx.clip();
      ctx.drawImage(o.org.logo, lx, y, logoSize, logoSize);
      ctx.restore();
    }
    const textX = o.org.logo ? (rtl ? startX - logoSize - 22 : startX + logoSize + 22) : startX;
    ctx.textAlign = alignStart;
    ctx.fillStyle = C.ink;
    ctx.font = FONT(700, 30);
    ctx.fillText(fit(ctx, o.org.name || t('appName'), 560), textX, y + 26);
    ctx.font = FONT(400, 19);
    ctx.fillStyle = C.ink3;
    const contact = [o.org.phone, o.org.address].filter(Boolean).join('  ·  ');
    if (contact) ctx.fillText(fit(ctx, contact, 560), textX, y + 62);

    // App mark on the opposite side
    ctx.textAlign = alignEnd;
    ctx.font = FONT(700, 22);
    ctx.fillStyle = C.goldInk;
    ctx.fillText(t('appName'), endX, y + 26);
    ctx.font = FONT(400, 16);
    ctx.fillStyle = C.ink3;
    ctx.fillText(generated, endX, y + 60);

    y = pi === 0 ? 196 : 150;
    // Title
    ctx.textAlign = alignStart;
    ctx.fillStyle = C.ink;
    ctx.font = FONT(700, pi === 0 ? 40 : 28);
    const title = model.subtitle ? `${model.title} — ${model.subtitle}` : model.title;
    ctx.fillText(fit(ctx, title, tableW), startX, y);
    if (pi === 0) {
      ctx.font = FONT(500, 20);
      ctx.fillStyle = C.ink2;
      ctx.fillText(`${t('period')}: ${model.periodLabel}`, startX, y + 44);
      // Summary boxes
      const n = model.summary.length;
      const gap = 16;
      const bw = (tableW - gap * (n - 1)) / n;
      const by = y + 82;
      model.summary.forEach((s, k) => {
        const bx = rtl ? PAGE_W - M - (k + 1) * bw - k * gap : M + k * (bw + gap);
        ctx.fillStyle = s.tone === 'gold' ? C.navy : C.ivory;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, 96, 14);
        ctx.fill();
        if (s.tone !== 'gold') {
          ctx.strokeStyle = C.line;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        const tx = rtl ? bx + bw - 20 : bx + 20;
        ctx.textAlign = alignStart;
        ctx.font = FONT(500, 17);
        ctx.fillStyle = s.tone === 'gold' ? C.gold : C.ink3;
        ctx.fillText(fit(ctx, s.label, bw - 40), tx, by + 30);
        ctx.font = FONT(700, 28);
        ctx.fillStyle = s.tone === 'gold' ? C.ivory : s.tone === 'ok' ? C.ok : s.tone === 'bad' ? C.bad : C.ink;
        ctx.direction = 'ltr';
        const val = formatMinor(s.value, { grouping: o.grouping }) + ' MRU';
        ctx.textAlign = rtl ? 'right' : 'left';
        ctx.fillText(fit(ctx, val, bw - 40), tx, by + 66);
        ctx.direction = rtl ? 'rtl' : 'ltr';
      });
    }

    // Table header
    let ty = pi === 0 ? firstHeader : nextHeader;
    ctx.fillStyle = C.navy2;
    ctx.beginPath();
    ctx.roundRect(M, ty, tableW, HEAD_H, 10);
    ctx.fill();
    ctx.font = FONT(600, 18);
    ctx.fillStyle = C.ivory;
    model.columns.forEach((col, k) => {
      const pad = 14;
      const isEnd = col.align === 'end';
      const x = rtl ? (isEnd ? xs[k] + pad : xs[k] + widths[k] - pad) : isEnd ? xs[k] + widths[k] - pad : xs[k] + pad;
      ctx.textAlign = rtl ? (isEnd ? 'left' : 'right') : isEnd ? 'right' : 'left';
      ctx.fillText(fit(ctx, col.label, widths[k] - pad * 2), x, ty + HEAD_H / 2 + 1);
    });
    ty += HEAD_H;

    if (pi === 0 && model.rows.every((r) => r.tone === 'total' || r.tone === 'opening')) {
      ctx.font = FONT(400, 20);
      ctx.fillStyle = C.ink3;
      ctx.textAlign = 'center';
      ctx.fillText(t('reportEmpty'), PAGE_W / 2, ty + rows.length * ROW_H + 60);
    }

    rows.forEach((row, r) => {
      const ry = ty + r * ROW_H;
      if (row.tone === 'total' || row.tone === 'opening') {
        ctx.fillStyle = C.totalBg;
        ctx.fillRect(M, ry, tableW, ROW_H);
      } else if (r % 2 === 1) {
        ctx.fillStyle = C.zebra;
        ctx.fillRect(M, ry, tableW, ROW_H);
      }
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(M, ry + ROW_H);
      ctx.lineTo(M + tableW, ry + ROW_H);
      ctx.stroke();
      // tone marker
      if (row.tone === 'invoice' || row.tone === 'payment' || row.tone === 'overdue') {
        ctx.fillStyle = row.tone === 'payment' ? C.ok : row.tone === 'overdue' ? C.bad : C.gold;
        ctx.fillRect(rtl ? M + tableW - 4 : M, ry + 8, 4, ROW_H - 16);
      }
      const bold = row.tone === 'total' || row.tone === 'opening';
      row.cells.forEach((cell, k) => {
        const col = model.columns[k];
        const pad = 14;
        const isNum = typeof cell !== 'string';
        const isEnd = col.align === 'end';
        const x = rtl ? (isEnd ? xs[k] + pad : xs[k] + widths[k] - pad) : isEnd ? xs[k] + widths[k] - pad : xs[k] + pad;
        ctx.textAlign = rtl ? (isEnd ? 'left' : 'right') : isEnd ? 'right' : 'left';
        ctx.font = FONT(bold ? 700 : isNum ? 500 : 400, 18);
        let color = C.ink;
        if (typeof cell !== 'string' && 'money' in cell && row.tone === 'payment' && k === row.cells.length - 1) color = C.ok;
        if (row.tone === 'payment' && model.type === 'statement' && k === 3) color = C.ok;
        if (row.tone === 'overdue' && (k === row.cells.length - 1 || (typeof cell === 'string' && cell === t('stOverdue')))) color = C.bad;
        ctx.fillStyle = color;
        const text = cellText(cell, o);
        if (isNum) ctx.direction = 'ltr';
        ctx.fillText(fit(ctx, text, widths[k] - pad * 2), x, ry + ROW_H / 2 + 1);
        ctx.direction = rtl ? 'rtl' : 'ltr';
      });
    });

    // Footer
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(M, PAGE_H - FOOT_H);
    ctx.lineTo(PAGE_W - M, PAGE_H - FOOT_H);
    ctx.stroke();
    ctx.font = FONT(500, 16);
    ctx.fillStyle = C.ink3;
    ctx.textAlign = alignStart;
    ctx.fillText(`${t('appName')} — ${t('tagline')}`, startX, PAGE_H - FOOT_H / 2);
    ctx.textAlign = alignEnd;
    ctx.fillText(t('pageXofY', { a: pi + 1, b: chunks.length }), endX, PAGE_H - FOOT_H / 2);
    pages.push(cv);
  });
  return pages;
}

export async function pagesToPdf(pages: HTMLCanvasElement[], title: string): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('ARCHIVE');
  for (const cv of pages) {
    const blob: Blob = await new Promise((res) => cv.toBlob((b) => res(b!), 'image/png'));
    const img = await doc.embedPng(new Uint8Array(await blob.arrayBuffer()));
    const page = doc.addPage([595.28, 841.89]);
    page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
}
