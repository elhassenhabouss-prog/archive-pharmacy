// Rasterises the original SVG mark into PWA / Android / iOS icons.
import sharp from 'sharp';
import { readFileSync } from 'node:fs';

const mark = readFileSync(new URL('../src/assets/mark.svg', import.meta.url));
const inner = mark.toString().replace(/<svg[^>]*>/, '').replace('</svg>', '').replace(/<rect width="512" height="512" rx="116" fill="#101D2C"\/>/, '');
// Maskable: full-bleed background, mark scaled into the 70% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#101D2C"/><g transform="translate(76.8 76.8) scale(0.7)">${inner}</g></svg>`;
// iOS: square, no transparency.
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#101D2C"/><g transform="translate(38.4 38.4) scale(0.85)">${inner}</g></svg>`;

import { fileURLToPath } from 'node:url';
const out = fileURLToPath(new URL('../public/icons/', import.meta.url));
await sharp(mark).resize(192, 192).png().toFile(out + 'icon-192.png');
await sharp(mark).resize(512, 512).png().toFile(out + 'icon-512.png');
await sharp(Buffer.from(maskable)).resize(512, 512).png().toFile(out + 'maskable-512.png');
await sharp(Buffer.from(square)).resize(180, 180).png().toFile(out + 'apple-touch-icon.png');
console.log('icons written to', out);
