// Build parity: the source app (index.html + js/ + css/) and the single file (dist/polyglot-cv.html, everything inlined)
// make the same files, byte for byte. Both run in headless Chromium with the same fixed clock and the same seeded
// randomness (document ids, PDF file ids), then make every export: each sample (and an empty CV) in each layout, as
// PDF, Word and Markdown, with the data and without it (PDF without attachments, Word without its Custom XML parts,
// Markdown without data definitions), and its five data files; and a PDF and a Word document with maximum compression (Zopfli:
// slow). Then the single file again with its interface in the translated languages (ja, de, ko and fr; the other wave-2 languages take the same code path): the same bytes. Also the same app surface: the PCV modules,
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
    // Only the exports may draw on these numbers once the page has started (window.__started, set by open()): PDF.js,
    // loaded when the Preview first draws its pages, draws one as its scripts run (core-js), and the code of
    // js/vendor/pdfjs/ (a blob: URL in the single file) runs nothing else that draws. Such a draw during an export shifts
    // every number after it (the files' ids, a font subset's tag), so it is recorded and fails the run.
    window.__stray = [];
    const stray = () => {
      if (!window.__started) return;
      const at = String(new Error().stack).split('\n').slice(3, 4).join('').trim(); // (the caller of Math.random / getRandomValues)
      if (/blob:|\/vendor\/pdfjs\//.test(at)) window.__stray.push(at);
    };
    const next = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
    window.__seed = (n) => { s = n; };
    Math.random = () => { stray(); return next(); };
    Object.defineProperty(crypto, 'getRandomValues', { value: (a) => { stray(); const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < b.length; i++) b[i] = Math.floor(next() * 256); return a; } });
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
  // the app's own work at start done, so nothing else draws on the seeded numbers meanwhile: the preview PDF built and
  // drawn (PDF.js, loaded on its first drawing, draws on them as its scripts run: a fixed pause after the build was
  // not enough on a busy runner, and the first export of a page then got the numbers shifted by one)
  await page.waitForFunction(() => window.PCV.app.previewPDF && window.PCV.app.previewPDF.n > 0 && !/Typesetting/.test(document.querySelector('#pdf-status').textContent)
    && window.pdfjsLib && window.pdfjsWorker && document.querySelector('#pdf-view canvas'), null, { timeout: 90000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__started = true; });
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
  return { out, surface: JSON.stringify(surface), agentDocs, stray: window.__stray.slice() };
}, [SAMPLES, NODATA]);
/** PDF.js draws on the seeded numbers recorded during the exports (any makes the files compared differ by chance). */
const strayNote = (list) => (list.length ? ' — PDF.js drew on the seeded numbers during the exports: ' + [...new Set(list)].slice(0, 3).join(' | ') : '');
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

// the interface's language changes no export: the single file with its interface in each translated language makes the
// same bytes (the CV's words come from the CV's language and layout, never from the interface's): the same files, the
// same WebMCP tools (names, descriptions, schemas), agent instructions and get_warnings, and the same files from the
// app's own export path (export_format, makePDF / makeDOCX / makeMD of the open master and of a derived CV). The three
// languages run side by side.
const appExports = (page) => page.evaluate(async () => {
  const { PCV } = window, U = PCV.util, a = PCV.app, tools = window.__webmcpTools, out = {};
  const hex = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? U.enc(data) : data)), (b) => b.toString(16).padStart(2, '0')).join('');
  const idle = async () => { // (the preview's own PDF done: it draws on the seeded numbers too)
    let last = -1;
    for (let i = 0; i < 600; i++) { await new Promise((r) => setTimeout(r, 100)); const n = a.previewPDF.n; if (n === last && !/Typesetting|\u2026/.test(document.querySelector('#pdf-status').textContent)) return; last = n; }
  };
  window.__seed(31); a.doc = PCV.cvs.migrate(PCV.model.sample('all')); a.switchTo(null); a.refresh(); await idle();
  const views = [['master', null]];
  window.__seed(41); views.push(['cv', PCV.cvs.createCV(a.doc, { layout: 'jp-rirekisho', locale: 'ja-JP', applyingTo: 'Example Co' })]);
  // the WebMCP CV tools: create_cv (a language with a catalog: its title the same whatever the interface; one without:
  // renamed to a fixed title, its default follows the interface by design), list_cvs, get_model
  window.__seed(67);
  const made = [await tools.get('create_cv').execute({ layout: 'kr-standard', locale: 'ko-KR', applyingTo: 'Example Co' }), await tools.get('create_cv').execute({ layout: 'default', locale: 'fr-FR' })];
  PCV.cvs.renameCV(a.doc, made[1].id, 'Fixed title'); a.refresh(); await idle();
  out['tools/create_cv'] = await hex(JSON.stringify(made[0]));
  out['tools/list_cvs'] = await hex(JSON.stringify(await tools.get('list_cvs').execute({})));
  for (const [v, id] of views.concat([['tool-cv', made[1].id]])) {
    a.switchTo(id); a.refresh(); await idle();
    window.__seed(71); out[`${v}/get_model`] = await hex(JSON.stringify(await tools.get('get_model').execute({})));
    window.__seed(43); out[`${v}/get_warnings`] = await hex(JSON.stringify(await tools.get('get_warnings').execute({})));
    for (const f of ['pdf', 'docx', 'md', 'jsonresume']) { window.__seed(47); out[`${v}/export_format.${f}`] = await hex(JSON.stringify(await tools.get('export_format').execute({ format: f, embed: true }))); }
    window.__seed(53); out[`${v}/makePDF`] = await hex((await a.makePDF({ compress: 'fast' })).bytes);
    window.__seed(59); out[`${v}/makeDOCX`] = await hex((await a.makeDOCX()).bytes);
    window.__seed(61); out[`${v}/makeMD`] = await hex(a.makeMD().text);
  }
  return { out, stray: window.__stray.slice() };
});
const t0 = Date.now();
// (the app's own export path in English and in Japanese, each in a page of its own, side by side with the build parity)
const appRuns = Promise.all([open(B), open(B, '?ui-lang=ja')]).then(async (pages) => {
  const res = await Promise.all(pages.map((x) => appExports(x.page)));
  const errors = pages.flatMap((x) => x.errors), stray = res.flatMap((x) => x.stray), shown = await pages[1].page.evaluate(() => window.PCV.ui.lang);
  await Promise.all(pages.map((x) => x.page.context().close()));
  return { en: res[0].out, ja: res[1].out, errors, stray, shown };
});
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
check(!a.errors.length && !b.errors.length && !ra.stray.length && !rb.stray.length, 'no console/page errors in either build' + (a.errors.length || b.errors.length ? ': ' + [...a.errors, ...b.errors].join(' | ') : '') + strayNote([...ra.stray, ...rb.stray]));
// the check itself is deterministic: some of the single file's exports again, in a second page, are the same
// (run side by side with the interface-language runs below)
const determinism = (async () => { const c = await open(B), rc = await exportsOf(c.page, ['ar'], ['ar']); await c.page.context().close(); return Object.keys(rc.out).filter((k) => rb.out[k] !== rc.out[k]).concat(rc.stray.length ? [strayNote(rc.stray)] : []); })();
// (the engine's exports in the wave-1 languages, French (the longest wording of wave 2; es, it, pt and nl take the
// same code path) and Arabic (the right-to-left interface: isolated values, Western digits; zh takes the LTR path),
// side by side; the app's own export path, the WebMCP tools and get_warnings in one, Japanese: the most different from
// English; they share every code path with the engine's exports)
await Promise.all([['ja', ['all', 'ja'], ['all']], ['de', ['all'], []], ['ko', ['all'], []], ['fr', ['all'], []], ['ar', ['all'], []]].map(async ([lang, samples, nodata]) => {
  const u = await open(B, '?ui-lang=' + lang), shown = await u.page.evaluate(() => window.PCV.ui.lang), ru = await exportsOf(u.page, samples, nodata);
  const diff = Object.keys(ru.out).filter((k) => rb.out[k] !== ru.out[k]);
  check(shown === lang && Object.keys(ru.out).length > 20 && !diff.length && ru.surface === rb.surface && ru.agentDocs === rb.agentDocs && !u.errors.length && !ru.stray.length,
    `with the interface in ${lang}: the same ${Object.keys(ru.out).length} exports byte for byte, the same WebMCP tools and agent instructions` + (diff.length ? ': ' + diff.slice(0, 12).join(' ') : '') + (ru.surface !== rb.surface ? ' — the tools differ' : '') + (u.errors.length ? ' — errors: ' + u.errors.join(' | ') : '') + strayNote(ru.stray));
  await u.page.context().close();
}));
{
  const r = await appRuns, adiff = Object.keys(r.en).filter((k) => r.en[k] !== r.ja[k]);
  check(r.shown === 'ja' && Object.keys(r.en).length >= 24 && !adiff.length && !r.errors.length && !r.stray.length, `with the interface in ja: the same ${Object.keys(r.en).length} results of the app's own export path (export_format, makePDF / makeDOCX / makeMD), get_warnings, create_cv, list_cvs and get_model (master and derived CVs)` + (adiff.length ? ': ' + adiff.slice(0, 12).join(' ') : '') + (r.errors.length ? ' — errors: ' + r.errors.join(' | ') : '') + strayNote(r.stray));
}
const unstable = await determinism;
check(!unstable.length, 'the exports are deterministic (fixed clock, seeded randomness): a second run gives the same bytes' + (unstable.length ? ': ' + unstable.slice(0, 12).join(' ') : ''));
await browser.close();
console.log(`  (${Math.round((Date.now() - t0) / 1000)} s)`);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
