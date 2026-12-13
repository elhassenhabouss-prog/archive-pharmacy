/**
 * Document edge detection (heuristic). Works when a lighter sheet lies on a
 * darker surface: Otsu threshold → largest bright connected region → its four
 * extreme corners. Returns null when the result is not trustworthy, in which
 * case the user positions the corners by hand.
 */
import { luminance, type Img, type Pt } from './imaging';

export function detectDocument(img: Img): Pt[] | null {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const gray = new Uint8Array(n);
  for (let i = 0; i < n; i++) gray[i] = luminance(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);

  // 5×5 box blur (separable) to suppress text and texture.
  const tmp = new Uint8Array(n);
  const r = 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < w) { s += gray[y * w + xx]; c++; }
      }
      tmp[y * w + x] = s / c;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; c++; }
      }
      gray[y * w + x] = s / c;
    }

  // Otsu threshold
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[gray[i]]++;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = i; }
  }

  // Largest 4-connected bright component
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  let bestLabel = -1, bestArea = 0, cur = 0;
  for (let i = 0; i < n; i++) {
    if (label[i] !== -1 || gray[i] <= thr) continue;
    let sp = 0, area = 0;
    stack[sp++] = i;
    label[i] = cur;
    while (sp) {
      const p = stack[--sp];
      area++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && label[p - 1] === -1 && gray[p - 1] > thr) { label[p - 1] = cur; stack[sp++] = p - 1; }
      if (x < w - 1 && label[p + 1] === -1 && gray[p + 1] > thr) { label[p + 1] = cur; stack[sp++] = p + 1; }
      if (y > 0 && label[p - w] === -1 && gray[p - w] > thr) { label[p - w] = cur; stack[sp++] = p - w; }
      if (y < h - 1 && label[p + w] === -1 && gray[p + w] > thr) { label[p + w] = cur; stack[sp++] = p + w; }
    }
    if (area > bestArea) { bestArea = area; bestLabel = cur; }
    cur++;
  }
  const frac = bestArea / n;
  if (bestLabel < 0 || frac < 0.12 || frac > 0.96) return null;

  let tl = { x: 0, y: 0, v: Infinity }, br = { x: 0, y: 0, v: -Infinity }, tr = { x: 0, y: 0, v: -Infinity }, bl = { x: 0, y: 0, v: Infinity };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (label[y * w + x] !== bestLabel) continue;
      const s = x + y, d = x - y;
      if (s < tl.v) tl = { x, y, v: s };
      if (s > br.v) br = { x, y, v: s };
      if (d > tr.v) tr = { x, y, v: d };
      if (d < bl.v) bl = { x, y, v: d };
    }
  const quad: Pt[] = [tl, tr, br, bl].map((p) => ({ x: p.x / (w - 1), y: p.y / (h - 1) }));

  // The region should fill its quad (a real sheet is a convex quadrilateral).
  const qa = polygonArea(quad.map((p) => ({ x: p.x * w, y: p.y * h })));
  const ratio = bestArea / qa;
  if (!isConvex(quad) || ratio < 0.82 || ratio > 1.12) return null;
  // Reject near-full-frame results (likely the background was selected).
  const minSide = Math.min(dist(quad[0], quad[1]), dist(quad[1], quad[2]), dist(quad[2], quad[3]), dist(quad[3], quad[0]));
  if (minSide < 0.2) return null;
  return quad;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    a += p[i].x * p[j].y - p[j].x * p[i].y;
  }
  return Math.abs(a) / 2;
}

export function isConvex(p: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (z !== 0) {
      if (sign === 0) sign = Math.sign(z);
      else if (Math.sign(z) !== sign) return false;
    }
  }
  return true;
}

export const FULL_QUAD: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

export function isFullQuad(q: Pt[] | null): boolean {
  return !q || q.every((p, i) => Math.abs(p.x - FULL_QUAD[i].x) < 0.002 && Math.abs(p.y - FULL_QUAD[i].y) < 0.002);
}
