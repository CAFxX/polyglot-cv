// Checks a built site (tools/build-site.mjs) before it is deployed: served over HTTP with every other host blocked,
// the app must build PDFs in many scripts and every layout without warnings, show its Preview (PDF.js, inlined in
// the page, in a worker), and must not try to contact any third-party server (fonts come only from its own mirror).
// Usage: node tests/site-check.mjs [siteDir]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const dir = resolve(process.argv[2] || 'site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown' };
const served = new Set();
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  served.add(p);
  const f = join(dir, p);
  if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
const external = [], errors = [];
await ctx.route((u) => !u.href.startsWith(origin), (r) => { external.push(r.request().url()); return r.abort(); });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(origin + '/'); await page.waitForFunction(() => window.PCV && window.PCV.app);
// The Preview: the PDF's pages drawn on canvases (headless Chromium has no built-in PDF viewer).
const previewDrawn = await page.waitForFunction(() => [...document.querySelectorAll('#pdf-view canvas')].some((c) => {
  if (!c.width) return false;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let ink = 0; for (let i = 0; i < d.length; i += 28) if (d[i] < 160) ink++;
  return ink > 200;
}), null, { timeout: 60000, polling: 250 }).then(() => true, () => false);
const previewWorker = await page.evaluate(() => !!(window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions.workerSrc && !window.pdfjsWorker));

const result = await page.evaluate(async () => {
  const { PCV } = window, out = [];
  const many = PCV.model.sample('en');
  many.basics.summary = 'हिन्दी · ไทย · עברית · العربية · 한국어 · 中文 · 日本語 · ⴰⵎⴰⵣⵉⵖ · ქართული · ᎣᏏᏲ · 🙂 ∑ ♫';
  const cases = [['en', 'default'], ['ar', 'default'], ['ja', 'jp-rirekisho'], ['ja', 'jp-shokumu'], ['ko', 'kr-standard'], ['us', 'us-federal'], ['de', 'de-lebenslauf']];
  for (const [k, layout] of cases) { const r = await PCV.pdf.build(PCV.model.sample(k), { layout }); out.push([k + '/' + layout, r.pages, r.warnings.map((w) => w.message)]); }
  const r = await PCV.pdf.build(many, { layout: 'default' }); out.push(['many scripts', r.pages, r.warnings.map((w) => w.message)]);
  // the Word document in every layout, with the same fonts (embedded from the same origin)
  for (const [k, layout] of cases) { const w = await PCV.docx.build(PCV.model.sample(k), { layout, compress: 'max' }); out.push([`${k}/${layout}: Word document, ${Math.round(w.bytes.length / 1024)} KB, built`, w.bytes.length > 1000 ? 1 : 0, w.warnings.map((x) => x.message)]); }
  return { out, sameOriginOnly: PCV.pdf.sameOriginOnly };
});
await browser.close(); server.close();

let failed = !result.sameOriginOnly;
console.log(result.sameOriginOnly ? 'ok   fonts restricted to the same origin' : 'FAIL the build is not marked same-origin');
const inlined = ![...served].some((p) => /pdfjs|pdf\.(worker\.)?min\.js/.test(p));
const previewOk = previewDrawn && inlined && previewWorker; failed ||= !previewOk;
console.log(`${previewOk ? 'ok  ' : 'FAIL'} the Preview draws the PDF with PDF.js inlined in the page, in a worker (drawn: ${previewDrawn}, inlined: ${inlined}, worker: ${previewWorker})`);
for (const [name, pages, warnings] of result.out) {
  const ok = pages > 0 && warnings.length === 0; failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${pages} page(s)${warnings.length ? ' — ' + warnings.join(' | ') : ''}`);
}
if (external.length) { failed = true; console.log('FAIL third-party requests:\n  ' + [...new Set(external)].join('\n  ')); }
else console.log('ok   no third-party requests');
if (errors.length) { failed = true; console.log('FAIL page errors: ' + errors.join(' | ')); }
process.exit(failed ? 1 : 0);
