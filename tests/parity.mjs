// Build parity: the source app (index.html + js/ + css/) and the single file (dist/polyglot-cv.html, everything inlined)
// make the same files, byte for byte. Both run in headless Chromium with the same fixed clock and the same seeded
// randomness (document ids, PDF file ids), then make every export: each sample (and an empty CV) in each layout, as
// PDF, Word and Markdown, with the data and without it (PDF without attachments, Word without its Custom XML parts,
// Markdown without data definitions), and its five data files; and a PDF and a Word document with maximum compression (Zopfli:
// slow). Then the single file again with its interface in each translated language (ja, de, ko): the same bytes. Also the same app surface: the PCV modules,
// formats, layouts, WebMCP tools and their schemas, the agent docs. Any difference fails, and both files are written
// to <outDir>/parity/{a,b}/ for a diff.
// The full e2e suite (tests/e2e.mjs) runs on the single file; this check carries its export results over to the source
// build, and `tests/e2e.mjs --subset build` runs the groups whose behaviour depends on how the app is built.
// Usage: node tests/parity.mjs <outDir> [a.html b.html]   (default: index.html and dist/polyglot-cv.html)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = resolve(new URL('..', import.meta.url).pathname);
const out = join(resolve(process.argv[2] || 'test-out'), 'parity');
const [A, B] = process.argv.length > 4 ? [resolve(process.argv[3]), resolve(process.argv[4])] : [join(root, 'index.html'), join(root, 'dist/polyglot-cv.html')];
for (const f of [A, B]) if (!existsSync(f)) { console.error('no such file: ' + f + (f === B ? ' (node tools/build-single.mjs)' : '')); process.exit(2); }
const SAMPLE_LIST = ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all', 'empty'], NODATA_LIST = SAMPLE_LIST;
const NOW = new Date('2026-03-04T05:06:07Z');

const browser = await chromium.launch();
const open = async (file, query = '') => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => {
    // the same "random" numbers in both builds: a PRNG, reseeded before every export (window.__seed)
    let s = 1;
    const next = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
    window.__seed = (n) => { s = n; };
    Math.random = next;
    Object.defineProperty(crypto, 'getRandomValues', { value: (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < b.length; i++) b[i] = Math.floor(next() * 256); return a; } });
    const tools = new Map(); // a minimal WebMCP host (as in tests/e2e.mjs): records registerTool() calls
    Object.defineProperty(document, 'modelContext', { value: { registerTool: async (t) => { tools.set(t.name, t); }, waitForToolsUntil() {} } });
    window.__webmcpTools = tools;
    try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ }
  });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.clock.setFixedTime(NOW);
  await page.goto('file://' + file + query);
  await page.waitForFunction(() => window.PCV && window.PCV.app);
  // the app's own work at start (the preview PDF) done: nothing else draws on the seeded numbers meanwhile
  await page.waitForFunction(() => window.PCV.app.previewPDF && window.PCV.app.previewPDF.n > 0 && !/Typesetting/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 90000 });
  await page.waitForTimeout(500);
  return { page, errors };
};

/** Every export of the build in `page`: key → SHA-256 (hex), and the app surface. */
const exportsOf = (page, SAMPLES = SAMPLE_LIST, NODATA = NODATA_LIST) => page.evaluate(async ([SAMPLES, NODATA]) => {
  const { PCV } = window, U = PCV.util, out = {};
  const hex = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? U.enc(data) : data)), (b) => b.toString(16).padStart(2, '0')).join('');
  const model = (s) => (s === 'empty' ? PCV.model.empty() : PCV.model.sample(s));
  const LAYOUTS = Object.keys(PCV.layouts);
  for (const s of SAMPLES) {
    for (const id of Object.keys(PCV.formats).filter((f) => typeof PCV.formats[f].export === 'function')) { window.__seed(7); out[`${s}/${id}`] = await hex(PCV.formats[id].export(model(s))); }
    for (const layout of LAYOUTS) {
      for (const data of NODATA.includes(s) ? [true, false] : [true]) {
        const k = `${s}/${layout}/${data ? 'data' : 'nodata'}`;
        window.__seed(11); out[k + '.pdf'] = await hex((await PCV.pdf.build(model(s), { layout, attachments: data })).bytes);
        window.__seed(13); out[k + '.docx'] = await hex((await PCV.docx.build(model(s), { layout, attachments: data })).bytes);
        window.__seed(17); out[k + '.md'] = await hex(PCV.markdown.build(model(s), { layout, embed: data }).text);
      }
      if (s === 'all' && layout === 'default') window.__seed(19), out[`${s}/${layout}/data-max.pdf`] = await hex((await PCV.pdf.build(model(s), { layout, compress: 'max' })).bytes);
      if (s === 'all' && layout === 'default') window.__seed(29), out[`${s}/${layout}/data-max.docx`] = await hex((await PCV.docx.build(model(s), { layout, compress: 'max' })).bytes);
    }
  }
  const tools = [...window.__webmcpTools.values()].map((t) => JSON.stringify([t.name, t.description, t.inputSchema, t.annotations || null])).sort();
  const surface = { version: PCV.VERSION, generator: PCV.GENERATOR, modules: Object.keys(PCV).sort(), formats: Object.keys(PCV.formats), layouts: LAYOUTS, docxLayouts: Object.keys(PCV.docxLayouts || {}), tools };
  window.__seed(23);
  const agentDocs = await hex(JSON.stringify(await window.__webmcpTools.get('get_instructions').execute({}, {})));
  return { out, surface: JSON.stringify(surface), agentDocs };
}, [SAMPLES, NODATA]);
/** The file behind an export key (to write a difference out). */
const fileOf = (page, key) => page.evaluate(async (key) => {
  const { PCV } = window, U = PCV.util, [s, a, b] = key.split('/'), m = s === 'empty' ? PCV.model.empty() : PCV.model.sample(s);
  const bytes = (x) => Array.from(typeof x === 'string' ? U.enc(x) : x);
  if (!b) { window.__seed(7); return bytes(PCV.formats[a].export(m)); }
  const [kind, ext] = b.split('.'), data = kind !== 'nodata';
  if (kind === 'data-max' && ext === 'docx') { window.__seed(29); return bytes((await PCV.docx.build(m, { layout: a, compress: 'max' })).bytes); }
  if (kind === 'data-max') { window.__seed(19); return bytes((await PCV.pdf.build(m, { layout: a, compress: 'max' })).bytes); }
  if (ext === 'pdf') { window.__seed(11); return bytes((await PCV.pdf.build(m, { layout: a, attachments: data })).bytes); }
  if (ext === 'docx') { window.__seed(13); return bytes((await PCV.docx.build(m, { layout: a, attachments: data })).bytes); }
  window.__seed(17); return bytes(PCV.markdown.build(m, { layout: a, embed: data }).text);
}, key);

const t0 = Date.now();
const [a, b] = await Promise.all([open(A), open(B)]);
const [ra, rb] = await Promise.all([exportsOf(a.page), exportsOf(b.page)]);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg); };
console.log(`== build parity: ${A.slice(root.length + 1) || A} ↔ ${B.slice(root.length + 1) || B}`);
const keys = [...new Set([...Object.keys(ra.out), ...Object.keys(rb.out)])].sort();
const differ = keys.filter((k) => ra.out[k] !== rb.out[k]);
for (const k of differ.slice(0, 20)) { // (the first 20)
  for (const [side, p] of [['a', a.page], ['b', b.page]]) { const f = join(out, side, k.replace(/\//g, '_')); mkdirSync(join(out, side), { recursive: true }); writeFileSync(f, Buffer.from(await fileOf(p, k))); }
}
check(keys.length > 200 && !differ.length, `${keys.length} exports (${SAMPLE_LIST.length} CVs × ${JSON.parse(ra.surface).layouts.length} layouts × PDF, Word, Markdown, with and without the data; the data files; a PDF and a Word document with maximum compression) are byte-identical` +
  (differ.length ? ` — ${differ.length} differ (written to ${out}/a and /b): ${differ.slice(0, 12).join(' ')}` : ''));
check(ra.surface === rb.surface, 'the same modules, formats, layouts and WebMCP tools (names, descriptions, schemas)' + (ra.surface === rb.surface ? '' : `\n      ${ra.surface}\n      ${rb.surface}`));
check(ra.agentDocs === rb.agentDocs, 'the same agent instructions (WebMCP get_instructions)');
check(!a.errors.length && !b.errors.length, 'no console/page errors in either build' + (a.errors.length || b.errors.length ? ': ' + [...a.errors, ...b.errors].join(' | ') : ''));
// the check itself is deterministic: some of the single file's exports again, in a second page, are the same
const c = await open(B), rc = await exportsOf(c.page, ['ar'], ['ar']), unstable = Object.keys(rc.out).filter((k) => rb.out[k] !== rc.out[k]);
check(!unstable.length, 'the exports are deterministic (fixed clock, seeded randomness): a second run gives the same bytes' + (unstable.length ? ': ' + unstable.slice(0, 12).join(' ') : ''));
// the interface's language changes no export: the single file with its interface in each translated language makes the
// same bytes (the CV's words come from the CV's language and layout, never from the interface's)
for (const [lang, samples, nodata] of [['ja', SAMPLE_LIST, ['all']], ['de', ['all', 'de', 'en'], ['all']], ['ko', ['all', 'ko', 'us'], ['all']]]) {
  const u = await open(B, '?ui-lang=' + lang), shown = await u.page.evaluate(() => window.PCV.ui.lang), ru = await exportsOf(u.page, samples, nodata);
  const diff = Object.keys(ru.out).filter((k) => rb.out[k] !== ru.out[k]);
  check(shown === lang && Object.keys(ru.out).length > 50 && !diff.length && ru.agentDocs === rb.agentDocs && !u.errors.length, `with the interface in ${lang}: the same ${Object.keys(ru.out).length} exports, byte for byte, and the same agent instructions` + (diff.length ? ': ' + diff.slice(0, 12).join(' ') : '') + (u.errors.length ? ' — errors: ' + u.errors.join(' | ') : ''));
  await u.page.context().close();
}
await browser.close();
console.log(`  (${Math.round((Date.now() - t0) / 1000)} s)`);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
