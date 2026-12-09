// Inline every stylesheet and script referenced by index.html into dist/polyglot-cv.html,
// a single self-contained file that works offline from file:// (extra-script fonts still come from the CDN; PDF.js for
// the Preview is loaded on first use from dist/js/vendor/pdfjs/, else from the CDN).
// Usage: node tools/build-single.mjs
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let html = read('index.html');

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, href) =>
  `<style>\n${read(href).replace(/<\/style/gi, '<\\/style')}\n</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) =>
  // "</script" inside JS strings, regexes or comments would end the element early; "<\/script" is equivalent JS.
  `<script>/* ${src} */\n${read(src).replace(/<\/script/gi, '<\\/script')}\n</script>`);

// Every script and stylesheet must be inlined (other links, e.g. llms.txt, are meant to stay links).
if (/<script[^>]+src="(?!https?:)|<link rel="stylesheet" href="(?!https?:)/.test(html)) throw new Error('unresolved local reference');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/polyglot-cv.html'), html);
// Agent-facing files next to the single file, so its "for AI agents" link and <link rel="describedby"> resolve when hosted.
for (const f of ['llms.txt', 'llms-full.txt', 'agents', 'schemas', 'skills', 'icons', 'manifest.webmanifest', 'sw.js']) cpSync(join(root, f), join(root, 'dist', f), { recursive: true });
// PDF.js (the Preview) is too large to inline and is loaded on first use from js/vendor/pdfjs/ next to the page; a lone
// copy of the single file (no folder next to it) falls back to the integrity-checked CDN copy (js/preview.js).
cpSync(join(root, 'js/vendor/pdfjs'), join(root, 'dist/js/vendor/pdfjs'), { recursive: true });
console.log(`dist/polyglot-cv.html ${(Buffer.byteLength(html) / 1048576).toFixed(2)} MiB`);
