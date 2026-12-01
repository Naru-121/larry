// Copies pdf.js's JS fallback decoders (JBIG2, JPEG 2000) into public/pdfjs-wasm/ so the
// installed pdfjs-dist version and the served files can never drift apart. Runs before dev/build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules', 'pdfjs-dist', 'wasm');
const dst = path.join(root, 'public', 'pdfjs-wasm');
fs.mkdirSync(dst, { recursive: true });
const files = fs.readdirSync(src).filter((f) => f.endsWith('_nowasm_fallback.js'));
if (!files.length) throw new Error(`no *_nowasm_fallback.js in ${src}`);
for (const f of files) fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log(`pdfjs fallbacks: ${files.join(', ')}`);
