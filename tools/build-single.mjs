// Inline every stylesheet and script referenced by index.html into dist/polyglot-cv.html,
// a single self-contained file that works offline from file:// (extra-script fonts still come from the CDN; PDF.js for
// the Preview is inlined as inert text, run on first use).
// Usage: node tools/build-single.mjs
import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync } from 'node:fs';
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

// PDF.js (the Preview) is inlined as text that does not run at load: js/preview.js runs it (blob: URL) on first use.
const inert = ['pdf.min.js', 'pdf.worker.min.js'].map((f) => `<script type="text/plain" id="pcv-pdfjs-${f.replace(/\W/g, '-')}">${read('js/vendor/pdfjs/' + f).replace(/<\/script/gi, '<\\/script')}</script>`);
// Hyphenation patterns (js/hyphenate.js loads a language's on first use) inlined the same way
for (const f of readdirSync(join(root, 'js/vendor/hyphenation')).filter((x) => x.endsWith('.js')).sort()) inert.push(`<script type="text/plain" id="pcv-hyph-${f.replace(/\.js$/, '')}">${read('js/vendor/hyphenation/' + f).replace(/<\/script/gi, '<\\/script')}</script>`);
const end = html.lastIndexOf('</body>'); // the document's own (inlined scripts may contain the text too)
if (end < 0) throw new Error('no </body>');
html = html.slice(0, end) + inert.join('\n') + '\n' + html.slice(end);

// Every script and stylesheet must be inlined (other links, e.g. llms.txt, are meant to stay links).
if (/<script[^>]+src="(?!https?:)|<link rel="stylesheet" href="(?!https?:)/.test(html)) throw new Error('unresolved local reference');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/polyglot-cv.html'), html);
// Agent-facing files next to the single file, so its "for AI agents" link and <link rel="describedby"> resolve when hosted.
for (const f of ['llms.txt', 'llms-full.txt', 'agents', 'schemas', 'skills', 'icons', 'manifest.webmanifest', 'sw.js']) cpSync(join(root, f), join(root, 'dist', f), { recursive: true });

console.log(`dist/polyglot-cv.html ${(Buffer.byteLength(html) / 1048576).toFixed(2)} MiB`);
