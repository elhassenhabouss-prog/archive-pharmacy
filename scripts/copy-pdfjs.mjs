// Copies pdf.js runtime assets (standard fonts, CMaps, wasm decoders) into
// public/ so PDF viewing works fully offline.
import { cpSync, existsSync } from 'node:fs';
const src = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const dst = new URL('../public/pdfjs/', import.meta.url);
for (const dir of ['standard_fonts', 'cmaps', 'wasm']) {
  const from = new URL(dir + '/', src);
  if (existsSync(from)) cpSync(from, new URL(dir + '/', dst), { recursive: true });
}
console.log('pdf.js assets copied');
