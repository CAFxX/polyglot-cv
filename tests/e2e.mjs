// End-to-end checks in headless Chromium: render, export every format, round-trip import, PDF build + extract.
// Usage: node tests/e2e.mjs <outDir> [fontDir] [--jobs N [--source dir] [--task label=command]…] [--group a,b,…]
//                            [--shard i/n] [--subset build] [--list] [--self-check]
//   fontDir: a node_modules/@expo-google-fonts directory; CDN font requests are served from it (offline tests).
//   Without it, fonts come from the real mirrors (as for users), which also checks their SRI hashes.
// The checks come in independent groups (G below): each runs in a fresh browser context (its own storage, its own app
// page) and makes every file it reads, so any set of groups can run in any order, in one process or in several.
//   --jobs N        run the groups in N worker processes at once (one browser each), longest first; their output is
//                   printed group by group. The reference validators (PDFA_CHECK, DOCX_CHECK) run per group.
//     --source dir  in the same pool, also the build-dependent groups (--subset build) on the source app (PCV_PAGE
//                   unset), output in dir
//     --task l=cmd  in the same pool, also this shell command (e.g. the unit tests or tests/parity.mjs), labelled l
//   --group a,b     only these groups; --shard i/n: the i-th of n balanced, disjoint parts (their union is every group)
//   --subset build  only the groups whose behaviour depends on how the app is built (source vs single file); see BUILD
//   --list          print the groups and exit
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname, basename, extname } from 'node:path';
import { spawn, spawnSync as spawnL } from 'node:child_process';
import { layoutScan } from './layout-scan.mjs';

const argv = process.argv.slice(2), flags = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) { pos.push(a); continue; }
  const eq = a.indexOf('='), k = a.slice(2, eq < 0 ? undefined : eq);
  const v = eq >= 0 ? a.slice(eq + 1) : argv[i + 1] && !argv[i + 1].startsWith('--') && k !== 'list' && k !== 'self-check' ? argv[++i] : true;
  flags[k] = k === 'task' ? (flags[k] || []).concat(v) : v; // (--task may be given several times)
}
const out = resolve(pos[0] || 'test-out');
const fontDir = pos[1] && resolve(pos[1]);
mkdirSync(out, { recursive: true });
const root = resolve(new URL('..', import.meta.url).pathname);
const APP_URL = 'file://' + (process.env.PCV_PAGE || join(root, 'index.html'));

let browser = null; // launched only where groups run (not in the --jobs parent)
const errors = [];
// Fonts: every mirror the app may try. npm-package mirrors are served from the local fontDir (same bytes, so the
// SRI hashes match); GitHub mirrors answer 404, which also exercises the fallback order.
/** Serves CDN font requests (page or browser context) from the local fontDir, when given. */
const serveFonts = async (target) => {
  if (!fontDir) return;
  await target.route((u) => /^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|raw\.githubusercontent\.com)\//.test(u.href), async (route) => {
    const m = /@expo-google-fonts\/([^@/]+)@[^/]+\/(.+)$/.exec(route.request().url());
    const p = m && join(fontDir, m[1], m[2]);
    if (p && existsSync(p)) return route.fulfill({ body: readFileSync(p), contentType: 'font/ttf', headers: { 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: 404, body: 'not available offline', headers: { 'access-control-allow-origin': '*' } });
  });
};
/** The app in a fresh browser context (nothing stored, no state of another group), loaded and ready. */
const appPage = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await serveFonts(ctx);
  // Minimal WebMCP host (Chromium has none without a flag/origin trial): records registerTool() calls.
  await ctx.addInitScript(() => {
    const tools = new Map();
    Object.defineProperty(document, 'modelContext', { value: { registerTool: async (t) => { tools.set(t.name, t); }, waitForToolsUntil() {} } });
    window.__webmcpTools = tools;
    try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* first-visit welcome would cover the UI */ }
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await p.goto(APP_URL);
  await p.waitForFunction(() => window.PCV && window.PCV.app);
  await p.evaluate(() => window.PCV.markdown.ready); // (the Markdown file's data are compressed from then on)
  return p;
};
/** The app page of the group that is running (made by appPage for each group). */
let page = null;

// How long an export may take before a wait for its download (or share) gives up, or the click that starts it (the page
// compresses on its main thread): Zopfli-compressed files take seconds each, many more when the CPUs are shared by groups
// running side by side (a hang still fails).
const SLOW = 180000;

let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg); };

/** The groups: name → [async functions, run in order]. Registered below, run at the end of this file. */
const GROUPS = new Map();
const G = (name, fn) => { if (!GROUPS.has(name)) GROUPS.set(name, []); GROUPS.get(name).push(fn); };
// Files for the reference validators run after the groups (PDFA_CHECK, DOCX_CHECK): each group adds what it makes.
const pdfaFiles = [], docxFiles = [];

G('samples', async () => {
  // 'en-extras': the English sample plus what the samples leave out because a format cannot hold it as such (pronouns,
  // projects, awards, interests, a national phone number), so their round trips stay covered.
  for (const sample of ['en', 'en-extras', 'ar', 'ja', 'ko', 'de', 'us', 'all']) {
    console.log(`\n== sample ${sample}`);
    const res = await page.evaluate(async (sample) => {
      const { PCV } = window; const M = PCV.model;
      const m = sample === 'en-extras' ? M.normalize(Object.assign(M.sample('en'), {
        basics: Object.assign(M.sample('en').basics, { pronouns: 'she/her', phone: '07700 900123' }),
        projects: [{ name: 'Open bridge-inspection dataset', description: 'Volunteer-maintained dataset of 3,000 annotated inspection photos.', roles: ['Maintainer'], startDate: '2021', url: 'https://example.org/bridges' }],
        awards: [{ title: 'Young Engineer of the Year', awarder: 'Example Society of Civil Engineers', date: '2023' }],
        interests: [{ name: 'Urban cycling', keywords: ['bike-infrastructure advocacy'] }],
      })) : M.sample(sample);
      PCV.app.model = m;
      const strip = (o) => { const c = JSON.parse(JSON.stringify(PCV.model.forExport(o))); delete c.meta.lastModified; return c; };
      const exports = {}, rt = {};
      for (const id of ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume']) {
        const f = PCV.formats[id];
        exports[id] = f.export(m);
        const back = PCV.app.importText(exports[id], f.filename);
        rt[id] = { source: back.source, model: strip(back.model) };
      }
      const pdf = await PCV.pdf.build(m);
      const files = await PCV.pdf.extract(pdf.bytes);
      // annotations of every page: their subtypes (FileAttachment ones would make viewers list each file twice)
      const loaded = await window.PDFLib.PDFDocument.load(pdf.bytes);
      const annots = loaded.getPages().flatMap((pg) => { const a = pg.node.Annots(); return a ? a.asArray().map((r) => String(loaded.context.lookup(r).get(window.PDFLib.PDFName.of('Subtype')))) : []; });
      const fromPdf = await PCV.app.importFile('x.pdf', pdf.bytes);
      const zip = PCV.util.zip(files.map((f) => ({ name: f.name, data: f.data })));
      const fromZip = await PCV.app.importFile('x.zip', new Uint8Array(await zip.arrayBuffer()));
      return {
        exports, rt, orig: strip(m), pdf: Array.from(pdf.bytes), warnings: pdf.warnings.map((w) => w.message), pages: pdf.pages,
        attached: files.map((f) => f.name), annots, fromPdf: strip(fromPdf.model), pdfSource: fromPdf.source, fromZip: strip(fromZip.model),
      };
    }, sample);
    const dir = join(out, sample); mkdirSync(dir, { recursive: true });
    const PCV_FILENAMES = await page.evaluate(() => Object.fromEntries(Object.values(window.PCV.formats).map((f) => [f.id, f.filename])));
    for (const [id, text] of Object.entries(res.exports)) writeFileSync(join(dir, PCV_FILENAMES[id]), text);
    writeFileSync(join(dir, 'resume.pdf'), Buffer.from(res.pdf)); pdfaFiles.push(join(dir, 'resume.pdf'));
    check(res.attached.join() === 'resume.json,attachment.xml,hr-open-candidate.json,schema-org-person.jsonld,hresume.html', `PDF embeds 5 files under standard / self-describing names: ${res.attached.join(', ')}`);
    check(res.attached.length === 5 && !res.annots.includes('/FileAttachment'), `PDF: exactly 5 embedded files and no FileAttachment annotations (annotations: ${[...new Set(res.annots)].join(' ') || 'none'})`);
    check(JSON.stringify(res.fromPdf) === JSON.stringify(res.orig), `PDF → import is lossless (via ${res.pdfSource})`);
    check(JSON.stringify(res.fromZip) === JSON.stringify(res.orig), 'ZIP → import is lossless');
    check(JSON.stringify(res.rt.jsonresume.model) === JSON.stringify(res.orig), 'JSON Resume round-trip is lossless');
    check(JSON.stringify(res.rt.hresume.model) === JSON.stringify(res.orig), 'hResume HTML round-trip is lossless (embedded JSON)');
    for (const id of ['europass', 'hropen', 'jsonld']) {
      const a = res.orig, b = res.rt[id].model;
      const same = (p) => JSON.stringify(p(a)) === JSON.stringify(p(b));
      check(res.rt[id].source.length > 0 && same((x) => id === 'europass' && (x.basics.givenName || x.basics.familyName) ? [x.basics.givenName, x.basics.familyName] : x.basics.name) && same((x) => x.basics.email || '') && same((x) => x.work.map((w) => [w.position, w.name || '', w.startDate, w.endDate || ''])) && same((x) => x.education.map((e) => [e.institution, e.startDate])),
        `${id}: name/email/work/education survive round-trip (detected as ${res.rt[id].source})`);
      check(same((x) => x.languages.map((l) => [l.native || false, JSON.stringify(l.cefr || {})])), `${id}: languages (native + CEFR) survive`);
      // A number in national form (07700 900123) is kept as written, or comes back in international form
      // (+44 7700 900123 from Europass): then the national significant number must survive with a calling code.
      const digits = (x) => (x.basics.phone || '').replace(/\D/g, '');
      const national = !/^\s*(\+|00)/.test(a.basics.phone || '');
      const phoneOk = same(digits) || (national && !!digits(a) && /^\+/.test(b.basics.phone || '') && digits(b).endsWith(digits(a).replace(/^0/, '')));
      check(phoneOk, `${id}: phone survives (${a.basics.phone || '—'} → ${b.basics.phone || '—'})`);
      const counts = (x) => ['projects', 'awards', 'interests', 'references', 'certificates', 'publications', 'volunteer', 'skills'].map((k) => k + ':' + (x[k] || []).length).join(' ');
      check(same(counts), `${id}: every section survives (${counts(b)})`);
      check(same((x) => [(x.awards || []).map((a) => a.title), (x.projects || []).map((p) => p.name), (x.interests || []).map((i) => i.name), (x.references || []).map((r) => r.name)]), `${id}: awards/projects/interests/references content survives`);
    }
    console.log('  pages:', res.pages, 'warnings:', res.warnings);
    if (sample === 'en' || sample === 'ja') await microChecks(sample, join(dir, 'resume.pdf'), res.orig);
  }
});
/** Microtypography (js/microtype.js): the text extracted from the PDF is the person's text, word for word (protrusion
 *  only shifts whole lines); text stays ragged, so no font expansion (Tz) is ever written. */
/** The PDF readers of tests/extract.mjs (found once). */
let pdfReaders = null;
/** The font environments LibreOffice renders the Word documents without their embedded fonts in: the system's fonts (in
 *  CI the runner's: DejaVu, Liberation, WenQuanYi Zen Hei, IPA Gothic …), and a typical Linux desktop's (Noto, Noto CJK,
 *  Nanum, DejaVu, Liberation) when NOFONTS_DESKTOP names its fontconfig configuration (tests/validators/desktop-fonts.sh;
 *  required in CI). → [{ id, dir (the output folder, and the documents' prefix in EXEMPT), label, fontconfig }] */
const nofontsEnvs = (report) => {
  const fc = process.env.NOFONTS_DESKTOP, envs = [{ id: 'system', dir: 'nofonts', label: '', fontconfig: null }];
  if (fc && existsSync(fc)) envs.push({ id: 'desktop', dir: 'desktop', label: ', a desktop\'s fonts', fontconfig: resolve(fc) });
  else if (process.env.GITHUB_ACTIONS) report(false, 'CI: NOFONTS_DESKTOP names a fontconfig configuration with a desktop\'s fonts (tests/validators/desktop-fonts.sh)');
  else console.log('  (NOFONTS_DESKTOP not set: the Word documents without their fonts are rendered with this system\'s fonts only; CI also renders them with a desktop\'s)');
  return envs;
};
const readersOf = async () => (pdfReaders = pdfReaders || (await import('./extract.mjs')).tools(check));
async function microChecks(sample, file, model) {
  const zlib = createRequire(import.meta.url)('node:zlib');
  if (sample === 'en') { // every PDF reader (tests/extract.mjs)
    const X = await import('./extract.mjs');
    const b = model.basics || {}, one = (t) => t.replace(/\s+/g, ' ').trim();
    const paras = [b.summary, ...(model.work || []).flatMap((w) => [w.summary, ...(w.highlights || [])]), ...(model.projects || []).map((p) => p.description)]
      .filter(Boolean).flatMap((p) => String(p).split(/\n\s*\n/)).map((p) => one(p.split('\n').map((l) => l.replace(/^\s*[-•*]\s+/, '')).join(' ')));
    for (const { id, text: raw, error } of await X.readPdf(file, await readersOf(), { page })) {
      const text = (raw || '').replace(/([-\u2010\u2013\u2014/])\n/g, '$1').replace(/\s+/g, ' ');
      const missing = paras.filter((p) => !text.includes(p));
      check(error == null && paras.length > 3 && !missing.length, `${sample}: ${id}: text extracted from the PDF is the source text, word for word (${paras.length} paragraphs)` + (missing.length ? ': ' + missing.join(' | ') : error ? ': ' + error : ''));
    }
  }
  const buf = readFileSync(file), str = buf.toString('latin1'), ops = [];
  for (let i = str.indexOf('stream'); i >= 0; i = str.indexOf('stream', i + 6)) {
    if (str.slice(i - 3, i) === 'end') continue;
    const st = i + 6 + (str[i + 6] === '\r' ? 2 : 1), en = str.indexOf('endstream', st);
    try { ops.push(zlib.inflateSync(buf.subarray(st, en), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('latin1')); } catch (e) { /* not Flate */ }
  }
  const tz = [...ops.join('\n').matchAll(/(-?[\d.]+) Tz/g)].map((m) => +m[1]);
  check(ops.length > 0 && tz.length === 0, `${sample}: ragged text, no font expansion (no Tz in ${ops.length} streams)`);
}
G('samples-ui', async () => {
  // Every sample, loaded as a person would (⋯ → Samples…) into a fresh app, shows no warning and no notice at all once its
  // preview PDF is built: none in the list above the preview, none under a field, and every generated file validates.
  // One true limit is allowed, and only where the name is family-first: Europass keeps a given and a family part and its
  // editor shows them given-first, so a Japanese or Korean name cannot be shown as written there (without the parts it
  // would warn that they are missing instead). Writing these names given-first would be false.
  // The last sample, "Everything", fills every field on purpose: it must show exactly the true warnings listed below, no
  // other, and its files must still validate.
  console.log('\n== samples are warning-free');
  {
    const ALLOWED = { '日本語 — Japanese (履歴書)': [/^Europass CV \(XML\): Europass stores only given and family name parts, not how your full name is written; the Europass editor will display it as “花子 佐藤”\./],
      '한국어 — Korean (표준이력서)': [/^Europass CV \(XML\): Europass stores only given and family name parts, not how your full name is written; the Europass editor will display it as “하린 남궁”\./] };
    const EVERYTHING = 'Everything (shows format warnings)';
    const pronouns = 'Europass CV (XML): Europass has no field for pronouns; they are left out of the Europass file.';
    const EXPECTED = { // the warnings list, and the notes under fields
      list: [pronouns,
        'HR Open Standards 4.3 (JSON): HR Open 4.3 has no property for projects or interests; they are kept under the extension keys “x-projects” and “x-interests”, which other HR Open software will ignore.',
        'HR Open Standards 4.3 (JSON): HR Open has no awards list; awards are exported as certifications of type “award”.'],
      notes: [pronouns] };
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await serveFonts(ctx);
    await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
    const sp = await ctx.newPage();
    sp.on('pageerror', (e) => errors.push('pageerror (samples): ' + e.message));
    await sp.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html'))); await sp.waitForFunction(() => window.PCV && window.PCV.app);
    await sp.click('#more-btn'); await sp.click('#more-menu [role^=menuitem]:has-text("Samples…")');
    await sp.locator('dialog.ask[open]').waitFor({ timeout: 10000 });
    const offered = await sp.locator('dialog.ask[open] .ask-actions button:not(.ghost)').allInnerTexts();
    await sp.click('dialog.ask[open] button.ghost');
    check(offered.length >= 7 && offered.at(-1) === EVERYTHING, 'the Samples dialog offers ' + offered.length + ' samples, “Everything” last');
    for (const label of offered) {
      await sp.evaluate(() => { window.PCV.app.doc = window.PCV.model.empty(); });
      await sp.waitForFunction(() => !/Typesetting/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 60000 });
      const before = await sp.evaluate(() => window.PCV.app.previewPDF.n);
      await sp.click('#more-btn'); await sp.click('#more-menu [role^=menuitem]:has-text("Samples…")');
      await sp.locator('dialog.ask[open]').waitFor({ timeout: 10000 });
      await sp.click(`dialog.ask[open] button:text-is("${label}")`);
      // the preview PDF of the sample as loaded is built (and nothing is waiting to be built again)
      const settled = await sp.waitForFunction((n) => {
        const a = window.PCV.app, s = document.querySelector('#pdf-status').textContent;
        return a.previewPDF.n > n && !/Typesetting/.test(s) && !document.querySelector('dialog.ask[open]');
      }, before, { timeout: 90000 }).then(() => true, () => false);
      // settled: no typesetting under way and no further build for a second (loading a sample may build twice)
      for (let last = -1, n; settled && (n = await sp.evaluate(() => window.PCV.app.previewPDF.n)) !== last;) {
        last = n; await sp.waitForTimeout(1000);
        await sp.waitForFunction(() => !/Typesetting/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 90000 });
      }
      const r = await sp.evaluate(async () => {
        const { PCV } = window, m = PCV.app.model;
        const invalid = [];
        for (const id of PCV.validate.formats) {
          const v = await PCV.validate(id, PCV.formats[id].export(m));
          if (!v.ok) invalid.push(`${PCV.formats[id].label} (${v.validator}): ${v.errors.slice(0, 5).join('; ')}`);
        }
        return {
          name: m.basics.name, layout: PCV.model.settings(m).layout || 'default', status: document.querySelector('#pdf-status').textContent,
          list: [...document.querySelectorAll('#warnings li')].map((li) => li.textContent.replace(/\s*Go to the field$/, '')),
          notes: [...document.querySelectorAll('#editor .field-note')].map((n) => n.textContent.replace(/^⚠Note: /, '')),
          invalid,
        };
      });
      if (label === EVERYTHING) {
        const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
        check(settled && same(r.list, EXPECTED.list) && same(r.notes, EXPECTED.notes) && !r.invalid.length,
          `${label} — ${r.name} in ${r.layout} (${r.status}): exactly the expected ${EXPECTED.list.length} warnings (${EXPECTED.notes.length} under a field), every file valid` +
          (same(r.list, EXPECTED.list) && same(r.notes, EXPECTED.notes) && !r.invalid.length ? '' : '\n      ' + [...r.list.map((x) => 'list: ' + x), ...r.notes.map((x) => 'field: ' + x), ...r.invalid.map((x) => 'invalid: ' + x)].join('\n      ')));
        continue;
      }
      const allowed = (x) => (ALLOWED[label] || []).some((re) => re.test(x));
      r.list.concat(r.notes).filter(allowed).forEach((x) => console.log('    (allowed, a true limit) ' + x));
      const all = [...r.list.filter((x) => !allowed(x)).map((x) => 'list: ' + x), ...r.notes.filter((x) => !allowed(x)).map((x) => 'field: ' + x), ...r.invalid.map((x) => 'invalid: ' + x)];
      check(settled && !all.length, `${label} — ${r.name} in ${r.layout} (${r.status}): no warnings, no notes, every file valid${(ALLOWED[label] || []).length ? ' (but the allowed one)' : ''}` + (all.length ? '\n      ' + all.join('\n      ') : ''));
    }
    await ctx.close();
  }
});

G('samples', async () => {
  // torture test: mononym, nothing but a name, missing dates/employers, many scripts, long tokens
  console.log('\n== torture');
  const torture = await page.evaluate(async () => {
    const { PCV } = window;
    const empty = await PCV.pdf.build(PCV.model.empty());
    const m = PCV.model.normalize({
      basics: { name: 'Aroha', label: 'सॉफ़्टवेयर इंजीनियर · מהנדסת תוכנה', summary: 'ภาษาไทยไม่มีการเว้นวรรคระหว่างคำซึ่งต้องตัดบรรทัดอย่างถูกต้องตามพจนานุกรม และ한국어도 지원합니다. Ελληνικά επίσης. 🙂\n\nhttps://example.org/a/very/long/path/that/does/not/contain/any/spaces/at/all/and/must/still/wrap/somewhere/safely/index.html', location: { countryCode: 'NZ' } },
      work: [{ position: 'Kaitiaki (guardian) of a community garden' }, { position: 'ⴰⵙⵍⵎⴰⴷ ⵏ ⵜⵎⴰⵣⵉⵖⵜ', name: 'Tifinagh: no bold weight exists, so bold is synthetic' }, { name: 'דוגמה בע״מ', position: 'מפתחת', startDate: '2015' }, { position: 'Freelance', startDate: '2001-02-03', endDate: '2001-02-03' }],
      education: [{ area: 'Self-taught' }],
      languages: [{ language: 'te reo Māori', code: 'mi', native: true }, { language: 'English', code: 'en', native: true }, { language: 'NZ Sign Language', code: 'nzs' }],
      meta: { polyglotcv: { locale: 'mi-NZ' } },
    });
    const pdf = await PCV.pdf.build(m);
    const outs = {}; for (const id of ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume']) outs[id] = PCV.formats[id].export(m);
    return { emptyPages: empty.pages, pdf: Array.from(pdf.bytes), warnings: pdf.warnings.map((w) => w.message), europass: outs.europass, hropen: outs.hropen };
  });
  writeFileSync(join(out, 'torture.pdf'), Buffer.from(torture.pdf)); pdfaFiles.push(join(out, 'torture.pdf'));
  writeFileSync(join(out, 'torture-europass.xml'), torture.europass);
  writeFileSync(join(out, 'torture-hropen.json'), torture.hropen);
  check(torture.emptyPages === 1, 'an empty resume still produces a valid PDF');
  check(torture.warnings.length === 0, 'all scripts found fonts: ' + JSON.stringify(torture.warnings));
});

// National PDF layouts: build each one for suitable samples, extract its text, check the form's key labels and that
// nothing the form leaves out (or the law bars) is printed.
const pdfText = (f) => spawnL('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8' }).stdout || '';
const squash = (t) => t.replace(/\s+/g, '');
/** A PDF as every extractor reads it (tests/extract.mjs, PDF.js too), squashed: .has(string | RegExp) holds in every
 *  reading, .lacks in none, .ids the readers. */
const readings = async (f) => {
  const rs = await (await import('./extract.mjs')).readPdf(f, await readersOf(), { page }), a = rs.map((r) => squash(r.text || ''));
  const test = (t, x) => (typeof x === 'string' ? t.includes(x) : x.test(t));
  rs.filter((r) => r.error != null).forEach((r) => check(false, `${basename(f)}: ${r.id} reads the PDF: ${r.error}`));
  return Object.assign(a, { ids: rs.map((r) => r.id), has: (x) => a.length > 0 && a.every((t) => test(t, x)), lacks: (x) => a.every((t) => !test(t, x)) });
};
/** The Preview's canvases (PDF.js): true once at least one is drawn with ink on it (not a blank sheet). */
const inked = (p, timeout = 60000) => p.waitForFunction(() => [...document.querySelectorAll('#pdf-view canvas')].some((c) => {
  if (!c.width || !c.height) return false;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let ink = 0; for (let i = 0; i < d.length; i += 4 * 7) if (d[i] < 160 && d[i + 1] < 160 && d[i + 2] < 160) ink++;
  return ink > 200;
}), null, { timeout, polling: 250 }).then(() => true, () => false);
/** How many preview PDFs the app has built so far. */
const built = (p) => p.evaluate(() => window.PCV.app.previewPDF.n);
G('layouts', async () => {
  console.log('\n== PDF layouts');
  mkdirSync(join(out, 'layouts'), { recursive: true });
  const LAYOUT_CASES = [
    // [file, layout, sample, patch (applied in the page), labels that must be extracted, strings that must NOT appear, expected pages]
    ['default-ja', 'default', 'ja', null, ['佐藤 花子', '職務経歴'], [], null],
    ['jp-rirekisho-ja', 'jp-rirekisho', 'ja', null, ['履歴書', '日現在', 'ふりがな', 'さとうはなこ', '氏名', '※性別', '現住所', '連絡先', '学歴・職歴（各別にまとめて書く）', '学歴', '職歴', '入学', '卒業', '修了', '入社', '一身上の都合により退社', '現在に至る', '以上', '免許・資格', '志望の動機、特技、好きな学科、アピールポイントなど', '本人希望記入欄', '※「性別」欄：記載は任意です。'], ['Hanako', 'pronouns'], 2],
    ['jp-rirekisho-era', 'jp-rirekisho', 'ja', { meta: { polyglotcv: { calendar: 'japanese', documentDate: '2026-12-08' } }, basics: { gender: '女性', birthDate: '1992-06-15' } }, ['令和8年12月8日現在', '平成4年6月15日生', '（満34歳）', '女性', '平成19', '令和元'], [], 2],
    ['jp-rirekisho-overflow', 'jp-rirekisho', 'ja', { overflow: 12 }, ['株式会社第12', '以上'], ['学歴・職歴（続き）'], 3],
    ['jp-rirekisho-rtl', 'jp-rirekisho', 'ar', null, ['履歴書', 'ليلى حداد', 'شركة المثال للتقنية'], [], 2],
    ['jp-shokumu-ja', 'jp-shokumu', 'ja', null, ['職務経歴書', '佐藤 花子', '■職務要約', '■職務経歴', '期間', '業務内容', '株式会社テスト工業（正社員）', '（2年0ヶ月）', '【実績】', '退職理由：一身上の都合により退社', '■活かせる能力', '■語学力', '■資格・免許', '■自己PR', '以上', '株式会社サンプル'], ['■略歴', 'さとう', '性別'], 1],
    ['jp-shokumu-career', 'jp-shokumu', 'ja', { meta: { polyglotcv: { jpOrder: 'career', calendar: 'japanese', documentDate: '2026-12-08' } }, basics: { application: { position: 'データサイエンティスト' } }, work: [{ name: '株式会社サンプル', category: 'データ分析', startDate: '2018-04', description: '製造業向けソフトウェアの開発（従業員120人）' }, { name: '株式会社テスト工業', category: '品質管理', startDate: '2014-04', endDate: '2016-03' }] }, ['■応募職種', '■略歴', '平成26年4月～平成28年3月', '【データ分析】', '【品質管理】', '事業内容：製造業向けソフトウェアの開発（従業員120人）', '（8年9ヶ月）'], [], null],
    ['kr-standard-ko', 'kr-standard', 'ko', { basics: { birthDate: '1993-02-01', gender: '여성', nationalities: ['KR'] } }, ['응시원서[이력서 포함]', '구분', '신입( ), 경력(○)', '지원직무', '접수번호', '지원자 성명', '(한글) 남궁하린', '(영문) Namgung Harin', '(현거주지)', '연락처', '(휴대전화)', '전자우편', '경력사항', '회사명', '업무(직무내용)', '직급', '근무기간(연, 월)', '자격명', '자격증번호', '발급기관', '취득일자', '학력사항', '학력(■표시)', '졸업 여부(■표시)', '■ 대학교', '컴퓨터공학', '■ 졸업', '훈련/교육명', '훈련/교육내용', '교육시간(학점)', '120시간', '보훈번호', '장애종별', '장애인 등록번호', '□ 기본 사항', '1. 주요 경력사항', '주요업무실적', '(50개월)', '2. 자격증 보유 현황', '자격종목', '합격년월일', '2016.8.19.', '3. 직업훈련 및 기타 교육', '□ 필요시 추가사항', '4. 기타 실적, 능력 등', '자기소개서', '1. 우리 회사를 지원한 동기와 포부에 대해 기술하여 주십시오.', '안정적인 결제 경험이 곧 신뢰라고 믿습니다.'], ['1993', '여성', '생년월일', '성별', '사진', '가나다대학교', '위 사항은', '(서명)', '4. 취업지원대상자 여부', '5. 저소득층 여부'], 3],
    ['kr-standard-blind', 'kr-standard', 'ko', { meta: { polyglotcv: { blind: true } } }, ['응시원서[이력서 포함]', '훈련/교육명', '빅데이터 분석 실무', 'Spark 기반 대용량 데이터 처리'], ['학력사항', '가나다대학교', '컴퓨터공학'], 3],
    ['kr-standard-extras', 'kr-standard', 'ko', { basics: { application: { applicantType: 'new', veteranNumber: '12-345678', disability: { type: '지체', degree: '심하지 않은 장애', number: '1234-56' }, lowIncome: 'singleParent', collaboration: '팀 간 장애 대응 훈련을 함께 설계했습니다.' } }, publications: [{ name: '결제 시스템의 장애 격리', publisher: '가나다정보학회', releaseDate: '2023-06-15', summary: '서킷 브레이커 설계 사례' }], awards: [{ title: '사내 해커톤 대상', awarder: '주식회사 가나다페이', date: '2022-11' }] }, ['신입(○), 경력( )', '4. 취업지원대상자 여부', '12-345678', '5. 장애인 여부', '심하지 않은 장애', '1. 연구실적', '가나다정보학회', '2023.6.15.', '1-1. 연구실적별 주요내용', '3. 수상 실적', '사내 해커톤 대상', '5. 저소득층 여부', '｢한부모가족지원법｣ 상 보호대상자', '팀 간 장애 대응 훈련을 함께 설계했습니다.'], [], null],
    ['us-federal-us', 'us-federal', 'us', { basics: { birthDate: '1985-04-02', gender: 'Female', pronouns: 'she/her', nationalities: ['US'] } }, ['María José Rodríguez', 'Work Experience', '06/2020 – Present', '40 hours per week', 'GS-2210-12', 'Supervisor: Alex Chen', 'may contact: Yes', 'Education', 'Credits: 120 semester hours', 'Certifications and Licenses', 'Citizenship: U.S. Citizen'], ['1985', 'Female', 'she/her', 'Page 1 of'], null],
    ['us-federal-long', 'us-federal', 'us', { long: true }, ['Work Experience'], [], null],
    ['us-federal-rtl', 'us-federal', 'ar', null, ['ليلى حداد', 'Work Experience'], [], 1],
    ['de-lebenslauf-de', 'de-lebenslauf', 'de', { photo: true }, ['Lebenslauf', 'Persönliche Daten', 'Anschrift', 'Berufserfahrung', 'seit 04/2021', '10/2017 – 05/2020', 'Ausbildung', 'Note: 1,7', 'Sprachen', 'Muttersprache', 'Ort, Datum', 'Berlin,', 'Unterschrift'], [], null],
    ['de-lebenslauf-nosig', 'de-lebenslauf', 'de', { meta: { polyglotcv: { signature: false } } }, ['Lebenslauf'], ['Ort, Datum', 'Unterschrift'], null],
  ];
  const labelXs = new (await import('./extract.mjs')).Exemptions();
  for (const [file, layout, sample, patch, want, unwanted, pages] of LAYOUT_CASES) {
    const r = await page.evaluate(async ({ layout, sample, patch }) => {
      const { PCV } = window;
      const m = PCV.model.sample(sample);
      const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (v && typeof v === 'object' && !Array.isArray(v)) merge(a[k] = a[k] || {}, v); else a[k] = v; } };
      if (patch) {
        const { overflow, long, photo, ...rest } = patch;
        merge(m, rest);
        if (overflow) for (let i = 1; i <= overflow; i++) m.work.push({ name: `株式会社第${i}`, startDate: `19${50 + i}-04`, endDate: `19${50 + i}-09` });
        if (long) for (let i = 0; i < 4; i++) m.work.push(...m.work.slice(0, 3).map((w) => Object.assign({}, w, { highlights: (w.highlights || []).concat(w.highlights || []) })));
        if (photo) { // a small PNG drawn in the page
          const c = document.createElement('canvas'); c.width = 70; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#8aa'; g.fillRect(0, 0, 70, 90); g.fillStyle = '#355'; g.beginPath(); g.arc(35, 34, 18, 0, 7); g.fill(); g.fillRect(10, 58, 50, 32);
          m.basics.image = c.toDataURL('image/png');
        }
      }
      const pdf = await PCV.pdf.build(m, { layout });
      return { bytes: Array.from(pdf.bytes), warnings: pdf.warnings.map((w) => w.message), pages: pdf.pages, rtl: PCV.model.direction(m) === 'rtl' };
    }, { layout, sample, patch });
    const f = join(out, 'layouts', file + '.pdf');
    writeFileSync(f, Buffer.from(r.bytes));
    pdfaFiles.push(f);
    // every PDF reader (tests/extract.mjs, PDF.js too): the form's labels whole, nothing the layout must leave out (a
    // reader spared only as EXEMPT says, check 'labels', document "<case>-case")
    const X = await import('./extract.mjs');
    for (const { id, text: raw, error } of await X.readPdf(f, await readersOf(), { page })) {
      const text = squash(raw || ''), leaked = unwanted.filter((w) => text.includes(squash(w)));
      const missing = labelXs.spare(id, 'labels', { sample: file, layout: 'case' }, want.filter((w) => !text.includes(squash(w))).map((w) => `missing: “${w}”`));
      check(error == null && !missing.length, `${file}: ${id}: text extracts with the form's labels` + (missing.length ? ` — ${missing.join(' | ')}` : error ? ': ' + error : ''));
      check(!leaked.length, `${file}: ${id}: prints nothing the layout must leave out` + (leaked.length ? ` — found: ${leaked.join(' | ')}` : ''));
    }
    if (pages) check(r.pages === pages, `${file}: ${r.pages} page(s), expected ${pages}`);
    const expectWarn = /overflow|long|us-federal-rtl/.test(file); // the Arabic sample has no hours per week
    const fontWarn = r.warnings.filter((w) => /font|glyph/i.test(w));
    check(!fontWarn.length && (expectWarn ? r.warnings.length > 0 : r.warnings.length === 0), `${file}: ${expectWarn ? 'warns' : 'no warnings'}` + (r.warnings.length ? ': ' + r.warnings.join(' | ') : ''));
    if (file === 'us-federal-long') check(r.pages > 2 && r.warnings.some((w) => /2 pages/.test(w)), `us-federal-long: ${r.pages} pages → two-page-limit warning`);
    if (file === 'us-federal-us') check(r.pages <= 2, `us-federal-us: fits the two-page limit (${r.pages})`);
    // the embedded-standards note sits on the last page (every reader of that page; right-to-left readers in visual
    // order still read its Latin names in order)
    for (const { id, text, error } of await X.readPdf(f, await readersOf(), { page, first: r.pages })) {
      check(error == null && /JSONResume.*Europass.*HROpen.*schema\.org.*hResume/.test(squash(text || '')), `${file}: ${id}: embedded-standards note on the last page`);
    }
  }
  for (const [ok, msg] of labelXs.done((await import('./extract.mjs')).rowsOf('layouts'))) check(ok, msg);
});

G('pdf-text', async () => {
  // What tag-aware readers get (tests/pdf-text.mjs): every sample in its own layout, and the English, Arabic and
  // "Everything" samples in every layout. The text in structure-tree (tag) order must hold every value the layout prints,
  // whole, in a sensible order (name and contact first; every entry whole, its title, organisation and dates before its
  // text), with real spaces between words and no ligature or control characters; the tree reaches every piece of text once.
  // The structure itself: the elements each layout is tagged with, its form's words in their own language. (What
  // extractors read without the tags is the pdf-extract group's.)
  console.log('\n== PDF text in tag order, and the structure');
  {
    const { expectations, checkText, checkEntries, tagText, rtlLogical } = await import('./pdf-text.mjs');
    mkdirSync(join(out, 'text'), { recursive: true });
    const ALL = ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard'];
    const cases = [...['en', 'ar', 'ja', 'ko', 'de', 'us', 'all'].map((s) => [s, null]), ...['en', 'ar', 'all'].flatMap((s) => ALL.map((l) => [s, l]))]
      .filter(([s, l], i, a) => a.findIndex(([s2, l2]) => s2 === s && (l2 || null) === (l || null)) === i);
    // elements every PDF of a layout has (the English sample; the photo case adds a Figure)
    const ROLES = { default: ['H1', 'H2', 'H3', 'Sect', 'Div', 'L', 'LI', 'Lbl', 'LBody', 'Link'], 'us-federal': ['H1', 'H2', 'H3', 'Sect', 'L', 'LI', 'Lbl', 'LBody'],
      'de-lebenslauf': ['H1', 'H2', 'H3', 'Table', 'TR', 'TH', 'TD', 'L', 'LI'], 'jp-shokumu': ['H1', 'H2', 'H3', 'Table', 'TR', 'TH', 'TD', 'L', 'LI'],
      'jp-rirekisho': ['H1', 'H2', 'Table', 'TR', 'TH', 'TD'], 'kr-standard': ['H1', 'H2', 'H3', 'Table', 'TR', 'TH', 'TD'] };
    const LANG = { 'us-federal': 'en', 'de-lebenslauf': 'de', 'jp-shokumu': 'ja', 'jp-rirekisho': 'ja', 'kr-standard': 'ko' };
    for (const [sample, lay] of cases) {
      const r = await page.evaluate(async ({ sample, lay, ex, tt, rl }) => {
        const { PCV } = window, m = PCV.model.sample(sample), layout = lay || PCV.model.settings(m).layout || 'default';
        const pdf = await PCV.pdf.build(m, { layout }), bytes = Array.from(pdf.bytes), fn = (src) => new Function('return (' + src + ')')(), rlf = fn(rl);
        const L = await PCV.preview.load(), doc = await L.getDocument({ data: pdf.bytes.slice(), isEvalSupported: false }).promise;
        const roles = new Set(), langs = new Set();
        const walk = (n) => { if (!n || n.type === 'content') return; if (n.role) roles.add(n.role); if (n.lang) langs.add(n.role + ':' + n.lang); (n.children || []).forEach(walk); };
        for (let i = 1; i <= doc.numPages; i++) walk(await (await doc.getPage(i)).getStructTree());
        await doc.destroy();
        return { bytes, layout, rtl: PCV.model.direction(m) === 'rtl', exp: fn(ex)(m, layout), tags: await fn(tt)(bytes, rlf), roles: [...roles], langs: [...langs] };
      }, { sample, lay, ex: expectations.toString(), tt: tagText.toString(), rl: rtlLogical.toString() });
      const name = `${sample}-${lay ? '' : 'own-'}${r.layout}` /* (unique per case: a sample in its own layout and in that layout named apart) */, f = join(out, 'text', name + '.pdf');
      writeFileSync(f, Buffer.from(r.bytes)); pdfaFiles.push(f);
      writeFileSync(f + '.tags.txt', r.tags.text);
      // the whole tree, from the StructTreeRoot: every piece of text drawn is reached once (nothing left out of the tags)
      check(r.tags.refs > 0 && !r.tags.unreached.length && !r.tags.twice.length, `${name}: the structure tree, walked from its root, reaches each of the ${r.tags.refs} marked-content items once` + (r.tags.unreached.length || r.tags.twice.length ? ` — unreached: ${r.tags.unreached.slice(0, 5).join(' ')}; twice: ${r.tags.twice.slice(0, 5).join(' ')}` : ''));
      // (the extractors' readings, tags ignored, are the pdf-extract group's: every sample in every layout)
      for (const [how, text] of [['tag order (StructTreeRoot)', r.tags.text]]) {
        const problems = [...checkText(text, r.exp, { rtl: r.rtl }), ...checkEntries(text, r.exp, { rtl: r.rtl })];
        const n = r.exp.head.length + r.exp.sections.reduce((a, s) => a + s.entries.reduce((b, e) => b + e.values.length + (e.dates || []).length, 0), 0);
        check(!problems.length, `${name}: ${how}: all ${n} values whole, in order, with real spaces` + (problems.length ? ' — ' + problems.slice(0, 8).join(' | ') : ''));
      }
      if (sample === 'en' || lay == null) {
        const missing = (ROLES[r.layout] || []).filter((x) => !r.roles.includes(x));
        check(!missing.length, `${name}: tagged with ${(ROLES[r.layout] || []).join(' ')}` + (missing.length ? ' — missing: ' + missing.join(' ') : ''));
      }
      const want = LANG[r.layout];
      if (want && sample === 'ar') check(r.langs.some((x) => x.endsWith(':' + want)), `${name}: the form's own words say Lang ${want} (${r.langs.slice(0, 4).join(' ')})`);
    }
    // The photo is content: a Figure with alternative text, in every layout that prints one; links nest in Link elements.
    const fig = await page.evaluate(async () => {
      const { PCV } = window, out = {};
      const c = document.createElement('canvas'); c.width = 60; c.height = 80; c.getContext('2d').fillRect(10, 10, 40, 60);
      for (const layout of ['default', 'de-lebenslauf', 'jp-rirekisho']) {
        const m = PCV.model.sample('en'); m.basics.image = c.toDataURL('image/png');
        const pdf = await PCV.pdf.build(m, { layout }), L = await PCV.preview.load(), doc = await L.getDocument({ data: pdf.bytes.slice(), isEvalSupported: false }).promise;
        const found = [];
        const walk = (n) => { if (!n || n.type === 'content') return; if (n.role === 'Figure') found.push(n.alt || ''); (n.children || []).forEach(walk); };
        walk(await (await doc.getPage(1)).getStructTree());
        await doc.destroy();
        out[layout] = found;
      }
      return out;
    });
    for (const [layout, alts] of Object.entries(fig)) check(alts.length === 1 && alts[0] === 'Photo of Minh Khai Nguyễn', `${layout}: the photo is a Figure with Alt “Photo of …” (${JSON.stringify(alts)})`);
  }
});

G('pdf-extract', async () => {
  // What every text extractor gets, tags ignored (tests/extract.mjs: pdftotext's default mode and -raw on two poppler
  // builds, pdfminer.six; and PDF.js in content-stream order), for every sample in every layout:
  //  - no running element or form instruction (page numbers, running headers and footers, a table header drawn again, the
  //    履歴書's photo box instructions: artifacts, drawn as outlines, so they are no text at all; PDF.js finds no text
  //    inside Artifact marked content), no letters spaced apart, letter-spaced labels verbatim (checkClean);
  //  - every value the layout prints, whole, with real spaces, no ligature, private-use or control characters, the name and
  //    contact first, an entry's values together (checkText);
  //  - every entry found, whole and in order, its title, organisation and dates before its text (checkEntries).
  // A reading is spared a check only where tests/extract.mjs EXEMPT says so (reader × layout × reason); in CI a missing
  // reader fails.
  console.log('\n== PDF text as every extractor reads it (every sample × layout)');
  {
    const { expectations, running, artifactText, checkClean, checkText, checkEntries, streamText, rtlLogical } = await import('./pdf-text.mjs');
    const X = await import('./extract.mjs');
    mkdirSync(join(out, 'extract'), { recursive: true });
    const t = X.tools(check), xs = new X.Exemptions();
    const CI = !!process.env.GITHUB_ACTIONS;
    for (const [, label] of t.pdftotexts) console.log(`  ${label}: ${t[label]}`);
    const ALL = ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard'];
    // Pages of every sample in every layout (a change that adds a page fails here: update the table only on purpose)
    const PAGES = { // default, us-federal, de-lebenslauf, jp-shokumu, jp-rirekisho, kr-standard
      en: [2, 2, 2, 2, 2, 4], ar: [1, 1, 1, 1, 2, 2], ja: [1, 1, 2, 1, 2, 4], ko: [1, 1, 2, 1, 2, 3], de: [1, 1, 2, 1, 2, 2], us: [1, 1, 2, 2, 2, 3], all: [2, 2, 2, 2, 2, 5] };
    // Known defects awaiting a decision (the Korean form's narrow 직급 cell): listed so that they stay visible; each must
    // still occur (a fixed one fails until it is removed from here)
    const PENDING = { pages: {}, cuts: {} }; // e.g. { pages: { 'de-kr-standard': 3 }, cuts: { 'us-kr-standard': ['Adminis'] } }
    const pendingSeen = new Set();
    for (const sample of ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all']) for (const lay of ALL) {
      const r = await page.evaluate(async ({ sample, lay, ex, rn, at }) => {
        const { PCV } = window, m = PCV.model.sample(sample), fn = (src) => new Function('return (' + src + ')')();
        const pdf = await PCV.pdf.build(m, { layout: lay }), bytes = Array.from(pdf.bytes);
        return { bytes, pages: pdf.pages, cuts: pdf.cuts, rtl: PCV.model.direction(m) === 'rtl', exp: fn(ex)(m, lay), run: fn(rn)(m, lay, pdf.pages), art: await fn(at)(bytes) };
      }, { sample, lay, ex: expectations.toString(), rn: running.toString(), at: artifactText.toString() });
      const name = `${sample}-${lay}`, f = join(out, 'extract', name + '.pdf'), doc = { layout: lay, sample };
      const wantPages = PAGES[sample][ALL.indexOf(lay)], pendPages = PENDING.pages[name];
      if (pendPages != null && r.pages === pendPages && r.pages !== wantPages) { pendingSeen.add('pages ' + name); console.log(`  ! ${name}: ${r.pages} pages, ${wantPages} before (PENDING: the 직급 cell decision)`); }
      else check(r.pages === wantPages, `${name}: ${r.pages} page(s), as before (${wantPages})`);
      // no word cut in two without a hyphen (the line breaker cuts a word only when it is wider than its line)
      const cuts = (r.cuts || []).map((l) => l.trim().split(/\s+/).pop()), pend = PENDING.cuts[name] || [];
      const unexpected = cuts.filter((c) => !pend.includes(c));
      pend.filter((c) => cuts.includes(c)).forEach((c) => { pendingSeen.add(`cut ${name} ${c}`); console.log(`  ! ${name}: “${c}…” cut without a hyphen (PENDING: the 직급 cell decision)`); });
      check(!unexpected.length, `${name}: no word cut in two without a hyphen` + (unexpected.length ? ' — cut after: ' + unexpected.map((c) => `“${c}”`).join(' ') : ''));
      writeFileSync(f, Buffer.from(r.bytes));
      check(!r.art.length, `${name}: no text inside artifacts (running elements and form instructions are outlines)` + (r.art.length ? ' — ' + r.art.slice(0, 6).join(' | ') : ''));
      for (const { id, text, error } of await X.readPdf(f, t, { page })) {
        if (error != null) { check(false, `${name}: ${id} reads the PDF: ${error}`); continue; }
        writeFileSync(f + '.' + id.replace(/\W+/g, '_') + '.txt', text);
        const clean = xs.spare(id, 'clean', doc, checkClean(text, r.exp, r.run));
        check(!clean.length, `${name}: ${id}: no running elements or form instructions, no letters spaced apart, letter-spaced labels whole` + (clean.length ? ' — ' + clean.slice(0, 6).join(' | ') : ''));
        const problems = xs.spare(id, 'values', doc, checkText(text, r.exp, { rtl: r.rtl }));
        check(!problems.length, `${name}: ${id}: every value whole, with real spaces, the name and contact first, each entry's values together` + (problems.length ? ' — ' + problems.slice(0, 6).join(' | ') : ''));
        const all = checkEntries(text, r.exp, { rtl: r.rtl }), order = xs.spare(id, 'order', doc, all);
        check(!order.length, `${name}: ${id}: all ${all.expected} entries found, whole and in order, their title, organisation and dates before their text (${all.checked} checked)` + (order.length ? ' — ' + order.slice(0, 6).join(' | ') : ''));
      }
    }
    // The person's own text keeps its spaces, even when it looks like a wide-set word of the form (근 무 처 is set as
    // 근무처 only in the form's labels): positions written "홍 길 동" and "A B C".
    {
      const r = await page.evaluate(async () => {
        const { PCV } = window, m = PCV.model.sample('ko');
        m.work[0].position = '홍 길 동'; m.work[1].position = 'A B C'; // cells of their own (직급, 직위)
        const pdf = await PCV.pdf.build(m, { layout: 'kr-standard' });
        return Array.from(pdf.bytes);
      });
      const f = join(out, 'extract', 'ko-kr-standard-user-spaces.pdf');
      writeFileSync(f, Buffer.from(r));
      for (const { id, text, error } of await X.readPdf(f, t, { page })) {
        const x = (text || '').replace(/[ \t]+/g, ' ');
        const lost = xs.spare(id, 'values', { sample: 'ko-spaces', layout: 'kr-standard' }, ['홍 길 동', 'A B C'].filter((v) => !x.includes(v)).map((v) => `work: missing: “${v}”`));
        check(error == null && !lost.length, `kr-standard: ${id}: the person's "홍 길 동" and "A B C" keep their spaces` + (lost.length ? ' — ' + lost.join(' | ') : error ? ': ' + error : ''));
      }
    }
    const stillPending = [...Object.keys(PENDING.pages).map((n) => 'pages ' + n), ...Object.entries(PENDING.cuts).flatMap(([n, cs]) => cs.map((c) => `cut ${n} ${c}`))];
    check(stillPending.every((k) => pendingSeen.has(k)), 'every PENDING defect still occurs (remove the fixed ones)' + (stillPending.some((k) => !pendingSeen.has(k)) ? ' — fixed: ' + stillPending.filter((k) => !pendingSeen.has(k)).join(' | ') : ''));
    for (const [ok, msg] of xs.done(X.rowsOf('pdf-extract'))) check(ok, msg);
    { const readme = readFileSync(join(root, 'README.md'), 'utf8'), absent = X.EXEMPT.filter((e) => !readme.includes('| `' + e.id + '` |')).map((e) => e.id);
      check(!absent.length, `README.md (Tests) lists every exemption row` + (absent.length ? ' — missing: ' + absent.join(' ') : '')); }
    // Outlines look like the text they replace: each page drawn with its artifacts as outlines and (a test switch) as
    // text, rendered by pdftocairo; every band of 16 pixel rows holds the same ink within 10 % (a running element that
    // vanished leaves its band nearly empty). Footers and headers in Japanese, Korean, Arabic and Latin, the rirekisho's
    // photo box and its letter-spaced header row (page 2), and a synthetic bold, letter-spaced artifact line.
    {
      const { inflateSync } = await import('node:zlib');
      const cairo = spawnL('pdftocairo', ['-v'], { encoding: 'utf8' }).status === 0;
      if (!cairo) { if (CI) check(false, 'pdftocairo runs (CI)'); else console.log('  (pdftocairo not available: the outline ink check is skipped)'); }
      /** an 8-bit greyscale non-interlaced PNG (pdftocairo -gray) → { w, h, d } */
      const png = (file) => {
        const b = readFileSync(file); let p = 8, w = 0, h = 0; const idat = [];
        while (p < b.length) {
          const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), data = b.subarray(p + 8, p + 8 + len);
          if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); if (data[8] !== 8 || data[9] !== 0 || data[12]) throw new Error('not an 8-bit grey PNG'); } else if (type === 'IDAT') idat.push(data);
          p += 12 + len;
        }
        const raw = inflateSync(Buffer.concat(idat)), d = Buffer.alloc(w * h);
        for (let y = 0; y < h; y++) {
          const ft = raw[y * (w + 1)], src = y * (w + 1) + 1;
          for (let x = 0; x < w; x++) {
            const a = x ? d[y * w + x - 1] : 0, up = y ? d[(y - 1) * w + x] : 0, c = x && y ? d[(y - 1) * w + x - 1] : 0, pp = a + up - c;
            const pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c);
            d[y * w + x] = (raw[src + x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][ft]) & 255;
          }
        }
        return { w, h, d };
      };
      const worstBand = (a, b, k = 16) => {
        let worst = 0;
        for (let y = 0; y < a.h; y += k) {
          let sa = 0, sb = 0;
          for (let q = y * a.w; q < Math.min(a.h, y + k) * a.w; q++) { sa += 255 - a.d[q]; sb += 255 - b.d[q]; }
          worst = Math.max(worst, Math.abs(sa - sb) / (Math.max(sa, sb) + 2000));
        }
        return worst;
      };
      const INK = [['ja', 'default'], ['ko', 'default'], ['ar', 'default'], ['us', 'us-federal'], ['ja', 'jp-rirekisho'], ['ko', 'kr-standard'], ['de', 'de-lebenslauf'], ['all', 'jp-shokumu'], ['synthetic', null]];
      for (const [sample, lay] of cairo ? INK : []) {
        const r = await page.evaluate(async ({ sample, lay }) => {
          const { PCV } = window;
          if (sample !== 'synthetic') {
            const m = PCV.model.sample(sample), a = await PCV.pdf.build(m, { layout: lay }), b = await PCV.pdf.build(m, { layout: lay, _artifactText: true });
            return [Array.from(a.bytes), Array.from(b.bytes)];
          }
          const make = async (asText) => { // a letter-spaced line in synthetic bold (filled and stroked), as a running element
            const T = await PCV.pdf._typesetter('en', { tagged: true }), tg = T.tagger, pg = tg.page(T.doc.addPage([400, 200]));
            T.fakeBold.add(T.faces.sansSemi); T.artifactText = asText;
            const st = { face: 'sansSemi', size: 14, color: [0.2, 0.2, 0.2], tracking: 2.5, upper: true };
            tg.artifact(() => T.drawLine(pg, T.layout([Object.assign({ text: 'Experience — Page 1 / 2' }, st)], 380, {}).lines[0], 120, { x0: 10, x1: 390 }, 'start', 'ltr'), { type: 'Pagination' });
            return Array.from(await T.doc.save());
          };
          return [await make(false), await make(true)];
        }, { sample, lay });
        const name = lay ? `${sample}-${lay}` : sample, base = join(out, 'extract', `ink-${name}`);
        writeFileSync(base + '-outlines.pdf', Buffer.from(r[0])); writeFileSync(base + '-text.pdf', Buffer.from(r[1]));
        for (const v of ['outlines', 'text']) spawnL('pdftocairo', ['-png', '-gray', '-r', '100', `${base}-${v}.pdf`, `${base}-${v}`]);
        for (let p = 1; existsSync(`${base}-text-${p}.png`) || existsSync(`${base}-text-${String(p).padStart(2, '0')}.png`); p++) {
          const fp = (v) => [`${base}-${v}-${p}.png`, `${base}-${v}-${String(p).padStart(2, '0')}.png`].find(existsSync);
          const w = worstBand(png(fp('outlines')), png(fp('text')));
          check(w < 0.1, `${name} p${p}: artifacts drawn as outlines carry the ink of the text they replace (worst band ${(w * 100).toFixed(1)} %)`);
        }
      }
    }
  }
});

// (in DOCX_PARTS parts, each its own group: LibreOffice is slow, and the parts can run side by side)
const DOCX_PARTS = 4;
for (let part = 0; part < DOCX_PARTS; part++) G('docx-' + (part + 1), async () => {
  // The Word document (js/docx.js): for every sample in its own layout and the English, Arabic and "Everything" samples in
  // every layout (the cases of the PDF text checks above):
  //  - it is valid ISO/IEC 29500 Transitional (DOCX_CHECK=tests/validators/docx-check.sh: the Open XML SDK validator);
  //  - its Custom XML parts are exactly the files the PDF attaches, and importing it restores the CV exactly;
  //  - what dumb extractors read (python-docx in document order and its plain Document.paragraphs, docx2txt, mammoth's raw
  //    text, pandoc -t plain, LibreOffice's text export; each where installed) holds every value the layout prints, whole, in
  //    order, with real spaces (tests/pdf-text.mjs checkText), every entry whole with its title and dates before its text
  //    (checkEntries), and no running header or footer repeats the document's text;
  //  - nothing a dumb extractor misses or reads twice: no text boxes, frames, alternate content, complex fields, hidden text,
  //    floating objects, no-break spaces; links are hyperlinks with their text;
  //  - LibreOffice (SOFFICE, or soffice on the PATH) opens it and makes a PDF of the PDF's page count, using only the
  //    embedded fonts; with the embedded fonts taken out it still
  //    renders every value; a LibreOffice re-save keeps the Custom XML parts.
  console.log('\n== Word documents (DOCX): validity, embedded data, text as extractors read it, LibreOffice');
  {
    const { spawnSync } = await import('node:child_process');
    const { expectations, checkText, checkEntries } = await import('./pdf-text.mjs');
    const req = createRequire(import.meta.url);
    let mammoth = null; try { mammoth = req('mammoth'); } catch (e) { console.log('  (mammoth not installed: its reading is skipped)'); }
    const has = (cmd, args = ['--version']) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return !r.error && r.status === 0; };
    const pandoc = has('pandoc'), soffice = process.env.SOFFICE || (has('soffice') ? 'soffice' : null), python = has('python3', ['-c', 'import docx']) && has('python3', ['-c', 'import docx2txt']);
    if (process.env.CI) check(pandoc && soffice && python && mammoth, `CI: every DOCX reader is installed (pandoc ${pandoc}, LibreOffice ${!!soffice}, python-docx + docx2txt ${python}, mammoth ${!!mammoth})`);
    if (!pandoc) console.log('  (pandoc not installed: its reading is skipped)');
    if (!soffice) console.log('  (LibreOffice not installed: its checks are skipped)');
    if (!python) console.log('  (python-docx not installed: its readings are skipped)');
    const dir = join(out, 'docx'); mkdirSync(dir, { recursive: true });
    /** LibreOffice, one process per file (it keeps the first embedded copy of a font family for a whole session, so a
     *  process must not convert two documents), with one profile for the whole run (made once: much faster). */
    const prof = join(out, 'lo-profile-' + (part + 1)); rmSync(prof, { recursive: true, force: true }); // (a profile per part: LibreOffice locks it)
    const lo = (file, to, outDir, env) => spawnSync(soffice, [`-env:UserInstallation=file://${env ? prof + '-' + env.id : prof}`, '--headless', '--convert-to', to, '--outdir', outDir, file], { encoding: 'utf8', timeout: 180000, env: env ? Object.assign({}, process.env, { FONTCONFIG_FILE: env.fontconfig }) : process.env });
    const fontEnvs = nofontsEnvs(check);
    const plusOne = [], t0 = Date.now();
    const pagesOf = (pdf) => +((/Pages:\s+(\d+)/.exec(spawnSync('pdfinfo', [pdf], { encoding: 'utf8' }).stdout || '') || [])[1] || 0);
    const fontsOf = (pdf) => (spawnSync('pdffonts', [pdf], { encoding: 'utf8' }).stdout || '').split('\n').slice(2).map((l) => l.split(/\s+/)[0]).filter(Boolean).map((n) => n.replace(/^[A-Z]{6}\+/, ''));
    const ALL = ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard'];
    const cases = [...['en', 'ar', 'ja', 'ko', 'de', 'us', 'all'].map((s) => [s, null]), ...['en', 'ar', 'all'].flatMap((s) => ALL.map((l) => [s, l]))]
      .filter(([s, l], i, a) => a.findIndex(([s2, l2]) => s2 === s && (l2 || null) === (l || null)) === i)
      .filter((c, i) => i % DOCX_PARTS === part);
    for (const [sample, lay] of cases) {
      const r = await page.evaluate(async ({ sample, lay, ex }) => {
        const { PCV } = window, U = PCV.util, m = PCV.model.sample(sample), layout = lay || PCV.model.settings(m).layout || 'default';
        const strip = (o) => { const c = JSON.parse(JSON.stringify(PCV.model.forExport(o))); delete c.meta.lastModified; return c; };
        // (maximum compression, as the app's downloads use, for the English and Japanese documents; it only changes how
        // the ZIP entries are deflated, and Zopfli takes seconds per document, so the other cases use the default)
        const max = !lay && (sample === 'en' || sample === 'ja');
        const docx = await PCV.docx.build(m, { layout, compress: max ? 'max' : undefined }), pdf = await PCV.pdf.build(m, { layout });
        const files = await U.unzip(docx.bytes), text = (n) => { const f = files.find((x) => x.name === n); return f ? U.dec(f.data) : null; };
        const fromPdf = (await PCV.pdf.extract(pdf.bytes)).map((f) => [f.name, U.dec(f.data)]);
        const fromDocx = (await PCV.docx.extract(docx.bytes)).map((f) => [f.name, f.data]);
        const imported = await PCV.app.importFile('x.docx', docx.bytes);
        // every Custom XML part (and the main parts) must parse as XML: the validator does not look inside them
        const notXml = files.filter((f) => /\.xml$|\.rels$/.test(f.name)).filter((f) => { try { U.parseXML(U.dec(f.data)); return false; } catch (e) { return true; } }).map((f) => f.name);
        // headings: each a paragraph of its own with a Heading style: [style, text]
        const headings = [...text('word/document.xml').matchAll(/<w:p>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g)].map((x) => x[0]).filter((p) => /<w:pStyle w:val="Heading\d"/.test(p))
          .map((p) => [/Heading(\d)/.exec(p)[1], (p.match(/<w:t[^>]*>[^<]*/g) || []).map((t) => t.replace(/<w:t[^>]*>/, '')).join(''), /<w:tab\/>/.test(p.replace(/<w:tabs>[\s\S]*?<\/w:tabs>/, ''))]);
        // the section titles each layout prints as Heading 2 paragraphs, in order (as js/docx-layouts/* decide them)
        const S = PCV.model.settings(m), hidden = S.hidden || [], b = m.basics || {}, app = b.application || {}, has = (k) => !hidden.includes(k) && (m[k] || []).length > 0;
        const T = (id) => (PCV.layouts[id] || {}).T_ || {};
        const sectionTitles = layout === 'default' ? (S.order || []).filter((k) => !hidden.includes(k) && (k === 'summary' ? b.summary : (m[k] || []).length)).map((k) => { const t = PCV.i18n.labels(m)[k] || k; return /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Zs}\p{S}]*$/u.test(t) ? t.toLocaleUpperCase(S.locale || 'en') : t; })
          : layout === 'us-federal' ? ['summary', 'work', 'education', 'certificates', 'languages', 'skills', 'awards', 'volunteer', 'publications', 'projects', 'references'].filter((k) => (k === 'summary' ? b.summary : has(k)) && !hidden.includes(k)).map((k) => T(layout)[k])
          : layout === 'de-lebenslauf' ? [b.name || b.location || b.phone || b.email ? 'personal' : null, b.summary ? 'summary' : null, ...['work', 'education', 'certificates'].filter(has), (has('skills') || has('languages')) && !hidden.includes('skills') ? 'skills' : null, ...['projects', 'volunteer', 'awards', 'publications', 'interests', 'references'].filter(has)].filter(Boolean).map((k) => T(layout)[k])
          : layout === 'jp-shokumu' ? [app.position && 'position', b.summary && 'summary', S.jpOrder === 'career' && (m.work || []).length && 'brief', (m.work || []).length && 'work', (m.skills || []).length && 'skills', (m.languages || []).length && 'languages', (m.certificates || []).length && 'certs', (m.projects || []).length && 'projects', (m.awards || []).length && 'awards', app.selfPR && 'pr'].filter(Boolean).map((k) => T(layout)[k])
          : layout === 'jp-rirekisho' ? [T(layout).motivation, T(layout).requests + T(layout).requestsNote]
          : layout === 'kr-standard' ? (() => { const K = T(layout), ap = app, dis = ap.disability || {};
              const basics = (m.work || []).length || (m.certificates || []).length || (m.education || []).some((e) => e.level === 'nonFormal') || ap.veteranNumber || ['type', 'degree', 'number'].some((k) => dis[k]);
              const extras = (m.publications || []).length || (m.awards || []).length || (m.languages || []).length || (m.skills || []).length || (m.projects || []).length || (m.volunteer || []).length || ap.lowIncome === 'basicLivelihood' || ap.lowIncome === 'singleParent';
              return [basics && K.basic, extras && K.extra].filter(Boolean); })() : null;
        // the font table: a CJK face's character set and its w:sig code pages agree (Word matches fonts by them)
        const ft = text('word/fontTable.xml'), CS = { '80': 1 << 17, '86': 1 << 18, '81': 1 << 19, '88': 1 << 20 };
        const fontSigs = [...ft.matchAll(/<w:font w:name="([^"]+)">([\s\S]*?)<\/w:font>/g)].map(([, n, body]) => { const cs = (/<w:charset w:val="([0-9A-F]+)"/.exec(body) || [])[1], csb0 = parseInt((/w:csb0="([0-9A-F]+)"/.exec(body) || [])[1] || '0', 16); return [n, cs, !CS[cs] || (csb0 & CS[cs]) !== 0]; });
        // the same package without its fonts (an engine that ignores embedded fonts) and without its data (a foreign DOCX)
        const repack = (drop, fix) => U.zip(files.filter((f) => !drop(f.name)).map((f) => ({ name: f.name, data: fix ? fix(f) : f.data })));
        const noFonts = new Uint8Array(await repack((n) => /^word\/fonts\/|fontTable\.xml\.rels$/.test(n), (f) => (f.name === 'word/fontTable.xml' ? U.dec(f.data).replace(/<w:embed\w+ [^>]*\/>/g, '') : f.data)).arrayBuffer());
        const foreign = new Uint8Array(await repack((n) => /^customXml\//.test(n), (f) => (/document\.xml\.rels$/.test(f.name) ? U.dec(f.data).replace(/<Relationship [^>]*customXml"[^>]*\/>/g, '') : f.name === '[Content_Types].xml' ? U.dec(f.data).replace(/<Override PartName="\/customXml[^>]*\/>/g, '') : f.data)).arrayBuffer());
        let foreignErr = ''; try { await PCV.app.importFile('x.docx', foreign); } catch (e) { foreignErr = e.message; }
        const fn = new Function('return (' + ex + ')')();
        return { layout, rtl: PCV.model.direction(m) === 'rtl', exp: fn(m, layout), name: PCV.model.displayName(m.basics || {}), label: (m.basics || {}).label || '', bytes: Array.from(docx.bytes), noFonts: Array.from(noFonts), pdf: Array.from(pdf.bytes), pdfPages: pdf.pages,
          doc: text('word/document.xml'), rels: text('word/_rels/document.xml.rels'), footer: text('word/footer1.xml'), header: files.some((f) => /^word\/header/.test(f.name)), app: text('docProps/app.xml'), custom: text('docProps/custom.xml'), core: text('docProps/core.xml'), styles: text('word/styles.xml'), fontTable: text('word/fontTable.xml'),
          fromPdf, fromDocx, notXml, headings, sectionTitles, fontSigs, same: JSON.stringify(strip(imported.model)) === JSON.stringify(strip(m)), source: imported.source, foreignErr, generator: PCV.GENERATOR };
      }, { sample, lay, ex: expectations.toString() });
      const name = `${sample}-${lay ? '' : 'own-'}${r.layout}` /* (unique per case: a sample in its own layout and in that layout named apart) */, f = join(dir, name + '.docx');
      writeFileSync(f, Buffer.from(r.bytes)); docxFiles.push(f);
      writeFileSync(join(dir, name + '.pdf'), Buffer.from(r.pdf));
      // (each export gets a new document id and its own time stamp: the PDF and the DOCX are made seconds apart)
      const ids = (x) => JSON.stringify(x).replace(/pcv-[a-z0-9]+/g, 'pcv-ID').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?/g, 'TIME');
      check(r.fromDocx.length === 5 && ids(r.fromDocx) === ids(r.fromPdf), `${name}: the Custom XML parts are exactly the PDF's five embedded files (${r.fromDocx.map((x) => x[0]).join(', ')})`);
      check(!r.notXml.length, `${name}: every XML part, the Custom XML parts included, is well-formed XML` + (r.notXml.length ? ': ' + r.notXml.join(' ') : ''));
      const h2 = r.headings.filter((h) => h[0] === '2');
      check(h2.length > 0 && h2.every((h) => !h[2]) && JSON.stringify(h2.map((h) => h[1].trim())) === JSON.stringify(r.sectionTitles.map((t) => t.trim())), `${name}: every section title, in order, is a Heading 2 paragraph of its own (${h2.map((h) => h[1]).join(' · ')})` + (JSON.stringify(h2.map((h) => h[1].trim())) === JSON.stringify(r.sectionTitles.map((t) => t.trim())) ? '' : ' — expected ' + r.sectionTitles.join(' · ')));
      check(r.fontSigs.every((x) => x[2]), `${name}: the font table's character sets and code pages (w:sig) agree: ${r.fontSigs.map((x) => x[0] + ' ' + x[1]).join(', ')}`);
      if (!lay) check(r.same && /DOCX/.test(r.source), `${name}: importing the DOCX restores the CV exactly (via ${r.source})`);
      if (sample === 'en' && !lay) check(/no embedded resume data/i.test(r.foreignErr), `a DOCX without the app's data gets a clear message: ${r.foreignErr}`);
      check(r.app.includes(r.generator) && r.custom.includes(r.generator) && /<dc:title>/.test(r.core) && (!r.name || r.core.includes('<dc:creator>')), `${name}: generator and version in docProps/app.xml and custom.xml; title and creator in core.xml`);
      const doc = r.doc;
      const banned = ['<w:txbxContent', '<w:framePr', 'AlternateContent', '<w:fldChar', '<w:instrText', '<w:vanish', '<w:specVanish', '<wp:anchor', '<w:pict', '<w:object', '<w:sdt'].filter((t) => doc.includes(t) || (r.footer || '').includes(t));
      check(!banned.length, `${name}: no text boxes, frames, alternate content, complex fields, hidden text or floating objects` + (banned.length ? ': ' + banned.join(' ') : ''));
      const texts = [...doc.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join('');
      check(!/[   ­]/.test(texts), `${name}: real spaces only (no no-break or soft hyphens in the text)`);
      const links = [...doc.matchAll(/<w:hyperlink r:id="([^"]+)"[^>]*>([\s\S]*?)<\/w:hyperlink>/g)];
      check(links.every(([, id, inner]) => new RegExp(`Id="${id}"[^>]*TargetMode="External"`).test(r.rels) && /<w:t[^>]*>[^<]+</.test(inner)), `${name}: ${links.length} links are hyperlinks (external relationships) around their visible text`);
      const ftr = (r.footer || '').replace(/<w:instr[^>]*>|<[^>]+>/g, '');
      check(!r.header && (!r.footer || (!(r.name && ftr.includes(r.name)) && !(r.label && ftr.includes(r.label)) && ftr.length < 40)), `${name}: no header; the footer holds the page number only (${JSON.stringify(ftr)})`);
      check(/<w:lang w:val="/.test(r.styles) && /w:embedTrueTypeFonts|w:embed(Regular|Bold|Italic) /.test(r.fontTable) && (!r.rtl || (/<w:bidi\/>/.test(doc) && /<w:rtl\/>/.test(doc))), `${name}: document languages set${r.rtl ? ', right-to-left paragraphs and runs marked' : ''}; fonts embedded`);
      // (what every Word reader gets: the docx-read group)
      if (soffice) {
        const lp = join(dir, 'lo'); mkdirSync(lp, { recursive: true });
        rmSync(join(lp, name + '.pdf'), { force: true }); // (never a stale file when LibreOffice fails)
        const c = lo(f, 'pdf', lp), lpdf = join(lp, name + '.pdf'), n = existsSync(lpdf) ? pagesOf(lpdf) : 0;
        // (a line is at least the PDF's leading, more where a font asks for more: a document may run one page longer)
        if (n === r.pdfPages + 1) plusOne.push(name);
        // (and rows that do not add their rules' width, as LibreOffice before 25.8, can make a long form a page shorter)
        if (n === r.pdfPages - 1) plusOne.push(name + ' (one page shorter)');
        check(c.status === 0 && n >= r.pdfPages - 1 && n <= r.pdfPages + 1, `${name}: LibreOffice converts it to PDF: ${n} page(s), the PDF ${r.pdfPages}`);
        if (n > 1) { // the end note never stands alone on the last page
          for (const { id, text: lastText, error } of await (await import('./extract.mjs')).readPdf(lpdf, await readersOf(), { page, first: n })) {
            const content = (lastText || '').split('\n').map((l) => l.trim()).filter((l) => l && !/JSON Resume|hResume|schema\.org|Europass/.test(l) && !/^[-–\s\d/|]*$|^(Page|صفحة)\b/.test(l));
            check(error == null && content.length >= 1, `${name}: ${id}: the end note is not alone on the last page (${content.length} other lines)`);
          }
        }
        const foreign = fontsOf(lpdf).filter((x) => !/^(SourceSerif4|SourceSans3|Noto)/.test(x));
        check(n > 0 && !foreign.length, `${name}: LibreOffice uses the embedded fonts only` + (foreign.length ? ' — substituted: ' + foreign.join(' ') : ''));
        if (!lay) for (const env of fontEnvs) { // fallback fonts: still every value, and no more than two pages longer
          const nf = join(dir, env.dir); mkdirSync(nf, { recursive: true });
          writeFileSync(join(nf, name + '.docx'), Buffer.from(r.noFonts));
          rmSync(join(nf, name + '.pdf'), { force: true }); lo(join(nf, name + '.docx'), 'pdf', nf, env.fontconfig ? env : null);
          const pdfNf = join(nf, name + '.pdf'), m2 = existsSync(pdfNf) ? pagesOf(pdfNf) : 0;
          // (a substitute CJK font gets Word's and LibreOffice 25.8+'s 27 % taller lines: a Korean form may run two pages
          // longer; what every PDF reader gets from that rendering: the docx-read group)
          check(m2 > 0 && m2 <= r.pdfPages + 2, `${name}: without its embedded fonts (substitutes${env.label}) LibreOffice still renders it, ${m2} page(s), the PDF ${r.pdfPages}`);
        }
        if (sample === 'en' && !lay || sample === 'ja' && !lay) { // a LibreOffice re-save keeps the data
          const rs = join(dir, 'resaved'); mkdirSync(rs, { recursive: true });
          rmSync(join(rs, name + '.docx'), { force: true }); lo(f, 'docx:MS Word 2007 XML', rs);
          const again = existsSync(join(rs, name + '.docx')) ? await page.evaluate(async (b) => (await window.PCV.docx.extract(new Uint8Array(b))).map((x) => [x.name, x.data]), Array.from(readFileSync(join(rs, name + '.docx')))) : [];
          const decl = (l) => l.map(([n, x]) => [n, x.replace(/^<\?xml[^>]*\?>\s*/, '')]); // (LibreOffice rewrites the XML declaration)
          check(ids(decl(again)) === ids(decl(r.fromDocx)) && again.length === 5, `${name}: a LibreOffice re-save keeps the five Custom XML parts, content unchanged (${again.length})`);
        }
      }
    }
    if (soffice) console.log(`  LibreOffice (${(spawnSync(soffice, ['--version'], { encoding: 'utf8' }).stdout || '').trim()}): ${plusOne.length} document(s) with another page count than the PDF${plusOne.length ? ': ' + plusOne.join(', ') : ''}; DOCX checks took ${Math.round((Date.now() - t0) / 1000)} s`);
  }
});

G('docx-read', async () => {
  // What every Word reader gets (tests/extract.mjs: python-docx in document order and its Document.paragraphs, docx2txt,
  // mammoth's raw text, pandoc -t plain, LibreOffice's text export), for every sample in every layout: every value whole,
  // in order, with real spaces (checkText); every entry found, whole and in order, its title, organisation and dates
  // before its text (checkEntries). And every PDF reader on LibreOffice's rendering of each sample's document in its own
  // layout without its embedded fonts (substitutes) (checkText), and on documents whose titles grow a word at a time: an
  // entry's dates follow its title on its line, or start the next line, never cut between two lines (English and Arabic
  // titles, the default layout and the federal resume; each entry's dates have years of their own, so a line holding every
  // word of them, in Arabic their numbers, is theirs). A reading is spared a check only as EXEMPT says (stale or unused
  // exemptions fail).
  console.log('\n== Word documents as every extractor reads them (every sample × layout), and LibreOffice\'s renderings');
  {
    const { spawnSync } = await import('node:child_process');
    const { expectations, checkText, checkEntries } = await import('./pdf-text.mjs');
    const X = await import('./extract.mjs'), xt = X.tools(check), pt = await readersOf(), xs = new X.Exemptions();
    const soffice = process.env.SOFFICE || (spawnSync('soffice', ['--version'], { encoding: 'utf8' }).status === 0 ? 'soffice' : null);
    if (!soffice) { if (process.env.GITHUB_ACTIONS) check(false, 'CI: LibreOffice is installed'); else console.log('  (LibreOffice not installed: its readings are skipped here; CI requires it)'); }
    const dir = join(out, 'docx-read'); mkdirSync(dir, { recursive: true });
    const prof = join(out, 'lo-profile-read'); rmSync(prof, { recursive: true, force: true });
    const lo = (file, to, outDir, env) => spawnSync(soffice, [`-env:UserInstallation=file://${env ? prof + '-' + env.id : prof}`, '--headless', '--convert-to', to, '--outdir', outDir, file], { encoding: 'utf8', timeout: 180000, env: env ? Object.assign({}, process.env, { FONTCONFIG_FILE: env.fontconfig }) : process.env });
    const fontEnvs = nofontsEnvs(check);
    const ALL = ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard'];
    for (const sample of ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all']) for (const lay of ALL) {
      const own = await page.evaluate((smp) => window.PCV.model.settings(window.PCV.model.sample(smp)).layout || 'default', sample) === lay;
      const r = await page.evaluate(async ({ sample, lay, own, ex }) => {
        const { PCV } = window, U = PCV.util, m = PCV.model.sample(sample), fn = new Function('return (' + ex + ')')();
        const docx = await PCV.docx.build(m, { layout: lay }), files = await U.unzip(docx.bytes);
        let noFonts = null;
        if (own) noFonts = Array.from(new Uint8Array(await U.zip(files.filter((f) => !/^word\/fonts\/|fontTable\.xml\.rels$/.test(f.name)).map((f) => ({ name: f.name, data: f.name === 'word/fontTable.xml' ? U.dec(f.data).replace(/<w:embed\w+ [^>]*\/>/g, '') : f.data }))).arrayBuffer()));
        return { rtl: PCV.model.direction(m) === 'rtl', exp: fn(m, lay), bytes: Array.from(docx.bytes), noFonts };
      }, { sample, lay, own, ex: expectations.toString() });
      const name = `${sample}-${lay}`, f = join(dir, name + '.docx'), doc = { sample, layout: lay };
      writeFileSync(f, Buffer.from(r.bytes));
      for (const { id, text, error } of await X.readDocx(f, xt, root, soffice ? lo : null)) {
        if (error != null) { check(false, `${name}: ${id} reads the file: ${error}`); continue; }
        writeFileSync(join(dir, `${name}.${id.replace(/\W+/g, '-')}.txt`), text);
        const values = xs.spare(id, 'values', doc, checkText(text, r.exp, {})), all = checkEntries(text, r.exp, {}), order = xs.spare(id, 'order', doc, all);
        check(text.length > 0 && !values.length && !order.length, `${name}: ${id}: every value whole, in order, with real spaces; all ${all.expected} entries whole and in order, their title and dates before their text` + (values.length || order.length ? ' — ' + [...values, ...order].slice(0, 6).join(' | ') : ''));
      }
      if (own && soffice) for (const env of fontEnvs) { // LibreOffice's rendering with substitute fonts, read by every PDF reader
        const nf = join(dir, env.dir); mkdirSync(nf, { recursive: true });
        writeFileSync(join(nf, name + '.docx'), Buffer.from(r.noFonts)); rmSync(join(nf, name + '.pdf'), { force: true }); lo(join(nf, name + '.docx'), 'pdf', nf, env.fontconfig ? env : null);
        const nd = { sample: env.dir + '-' + sample, layout: lay }; // (EXEMPT names these documents nofonts-… and desktop-…)
        for (const { id, text, error } of existsSync(join(nf, name + '.pdf')) ? await X.readPdf(join(nf, name + '.pdf'), pt, { page }) : [{ id: 'LibreOffice', error: 'no PDF' }]) {
          if (error != null) { check(false, `${name} without fonts${env.label}: ${id} reads LibreOffice's PDF: ${error}`); continue; }
          const problems = xs.spare(id, 'values', nd, checkText(text, Object.assign({}, r.exp, { labels: [] }), { rtl: r.rtl })); // (letter-spaced labels: LibreOffice sets their glyphs apart)
          check(!problems.length, `${name} without its embedded fonts${env.label}: ${id}: LibreOffice's PDF holds every value whole, in order` + (problems.length ? ' — ' + problems.slice(0, 4).join(' | ') : ''));
        }
      }
    }
    if (soffice) {
      const dd = join(dir, 'dates'); mkdirSync(dd, { recursive: true });
      const WORDS = { en: 'Senior principal structural engineering consultant for movable bridge design and long span timber composite decks in coastal regions with ageing harbour infrastructure', ar: 'مهندس أول في تطوير البرمجيات وأنظمة الدفع الإلكتروني متعددة اللغات للشركات الكبيرة في المنطقة العربية ودعم الكتابة من اليمين إلى اليسار في المنتجات' };
      for (const sample of ['en', 'ar']) for (const lay of ['default', 'us-federal']) {
        const r = await page.evaluate(async ({ sample, lay, words, ex }) => {
          const { PCV } = window, m = PCV.model.sample(sample), w = words.split(' ');
          m.work = w.map((_, i) => ({ name: m.work[0].name, position: w.slice(0, i + 1).join(' '), hoursPerWeek: 40, startDate: `${1900 + 3 * i}-0${1 + (i % 9)}`, endDate: `${1901 + 3 * i}-1${i % 3}` }));
          const x = PCV.model.normalize(m), exp = new Function('return (' + ex + ')')()(x, lay);
          return { bytes: Array.from((await PCV.docx.build(x, { layout: lay })).bytes), dates: exp.sections.find((s) => s.key === 'work').entries.map((e) => e.dates[0]) };
        }, { sample, lay, words: WORDS[sample], ex: expectations.toString() });
        const name = `dates-${sample}-${lay}`, f = join(dd, name + '.docx');
        writeFileSync(f, Buffer.from(r.bytes)); rmSync(join(dd, name + '.pdf'), { force: true }); lo(f, 'pdf', dd);
        for (const { id, text, error } of await X.readPdf(join(dd, name + '.pdf'), pt, { page })) {
          // (each line without its spaces: a reader may drop the spaces between LibreOffice's runs; the date's words, in
          // Arabic its numbers, each in that line)
          const lines = (text || '').normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\s]/g, (c) => (c === '\n' ? '\n' : '')).split('\n');
          const cut = xs.spare(id, 'dates', { sample: 'dates-' + sample, layout: lay }, r.dates.filter((dt) => !lines.some((l) => dt.normalize('NFKC').split(/\s+/).filter((t) => !/^[–-]$/.test(t) && (sample !== 'ar' || /\p{N}/u.test(t))).every((t) => l.includes(t)))));
          check(error == null && lines.length > 10 && !cut.length, `${name}: ${id}: LibreOffice keeps each of ${r.dates.length} entries' dates on one line, after titles of 1 to ${r.dates.length} words` + (cut.length ? ' — cut: ' + cut.slice(0, 4).join(' | ') : error ? ': ' + error : ''));
        }
      }
    }
    for (const [ok, msg] of xs.done(X.rowsOf('docx-read'))) check(ok, msg);
  }
});

G('optical', async () => {
  // Optical spacing (tests/optical.mjs): the default layout's PDF, and its DOCX as LibreOffice draws it, measured on the page's
  // pixels (144 dpi, 2 px per point), from the baseline above to the ink below. Gaps of one kind look the same whatever the
  // lines around them (a list item, a paragraph, a small meta line, a URL, an attribution, a run of names): within ±1 px
  //  - from the last line of a section to its rule, and from the rule to the next section's first line (the header's own rule aside);
  //  - between paragraphs of a text, around a list, before a meta line, a URL or an attribution;
  //  - between two entries of a section, whatever the first one ends with;
  //  - from an entry's head (title, organisation) to its text.
  // Every measured line is short (no line wraps, so no engine's line breaking matters); the tolerance is ±1.5 px for the PDF
  // (one px of headroom over what it measures) and ±2 px for LibreOffice's rendering of the DOCX (its line placement varies
  // between versions).
  console.log('\n== Optical spacing (default layout, PDF and DOCX)');
  {
    const { spawnSync } = await import('node:child_process');
    const { measure, spread } = await import('./optical.mjs');
    const has = (cmd, args = ['-v']) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return !r.error; };
    const soffice = process.env.SOFFICE || (has('soffice', ['--version']) ? 'soffice' : null);
    if (!has('pdftoppm') || !has('pdftotext')) console.log('  (pdftoppm / pdftotext not installed: skipped)');
    else {
      const dir = join(out, 'optical'); mkdirSync(dir, { recursive: true });
      const r = await page.evaluate(async () => {
        const { PCV } = window, M = PCV.model, a = M.sample('all');
        a.basics.summary = 'First paragraph of the summary.\n\nSecond paragraph of the summary.';
        a.volunteer.push({ organization: 'Example Arts Trust', position: 'Volunteer guide', startDate: '2015', endDate: '2017', summary: 'Tours for school groups.', highlights: ['Arts and Culture'] });
        a.work.splice(1, 0, { name: 'Example Agency', position: 'Intern', startDate: '2017-06', endDate: '2017-08', summary: 'A summary that ends the entry.' });
        a.references = [{ name: 'Alex Sample, Director', reference: 'First paragraph of the reference.\n\nSecond paragraph of the reference.' }, { name: 'Sam Example', reference: 'One-line reference.' }];
        a.skills = [{ name: 'R' }, { name: 'Python' }, { name: 'SQL' }, { name: 'Data analysis', level: 'Advanced', keywords: ['QGIS'] }, { name: 'Writing' }];
        a.interests = [{ name: 'Cycling' }, { name: 'Choir singing' }];
        const m = M.normalize(a);
        return { pdf: Array.from((await PCV.pdf.build(m, { layout: 'default' })).bytes), docx: Array.from((await PCV.docx.build(m, { layout: 'default' })).bytes) };
      });
      const pdfFile = join(dir, 'spacing.pdf'), docxFile = join(dir, 'spacing-docx.docx');
      writeFileSync(pdfFile, Buffer.from(r.pdf)); writeFileSync(docxFile, Buffer.from(r.docx));
      const files = [['PDF', pdfFile]];
      if (soffice) {
        const prof = join(out, 'lo-profile-optical');
        spawnSync(soffice, [`-env:UserInstallation=file://${prof}`, '--headless', '--convert-to', 'pdf', '--outdir', dir, docxFile], { encoding: 'utf8', timeout: 180000 });
        if (existsSync(join(dir, 'spacing-docx.pdf'))) files.push(['DOCX (LibreOffice)', join(dir, 'spacing-docx.pdf')]);
        else check(false, 'optical spacing: LibreOffice converts the DOCX to PDF');
      } else console.log('  (LibreOffice not installed: the DOCX is not measured)');
      for (const [what, file] of files) {
        const mm = measure(file, join(dir, what === 'PDF' ? 'pdf' : 'docx')), missing = [];
        const line = (t) => { try { return mm.lineOf(t); } catch (e) { missing.push(t); return null; } };
        const pairs = (l) => l.map(([a, b]) => [line(a), line(b)]).filter(([a, b]) => a && b).map(([a, b]) => mm.gap(a, b));
        const above = [], below = [];
        // (the PDF sets a section's heading beside its first line, in the gutter: the line under the rule is the content column's)
        mm.pages.forEach((p, pi) => p.rules.forEach((rl, ri) => {
          if (pi === 0 && ri === 0) return; // the header's rule
          const up = p.lines.filter((l) => l.base < rl.top).sort((a, b) => b.base - a.base)[0];
          const dn = p.lines.filter((l) => l.top > rl.bottom && (what !== 'PDF' || l.x0 > 150)).sort((a, b) => a.top - b.top)[0];
          if (up) above.push(rl.top - up.base); if (dn) below.push(dn.top - rl.bottom);
        }));
        const kinds = {
          'last line → section rule': above,
          'section rule → first line': below,
          'paragraph, list, meta line, URL, attribution': pairs([['First paragraph of the summary', 'Second paragraph of the summary'], ['Analysis of bus', 'Published the open'], ['Dissertation', 'Grade:'], ['Grade:', 'Courses:'], ['Used by 12', 'R · Shiny'], ['R · Shiny', 'buses.example'], ['A method any', 'journal.example'], ['First paragraph of the reference', 'Second paragraph of the reference'], ['Second paragraph of the reference', '— Alex']]),
          'between entries of every kind (jobs, schools, skill and language rows, references; after a list item, a meta line, a text)': pairs([['Trained 30', 'Intern'], ['A summary that ends', 'Junior Analyst'], ['Courses:', 'Data engineering'], ['Mentored 40', 'Volunteer guide'], ['QGIS', 'Writing'], ['R · Python', 'Data analysis'], ['English', 'Irish'], ['— Alex Sample', 'One-line reference']]),
          'entry head → its text': pairs([['Example City Council', 'Analysis of bus'], ['Sample Planning', 'Housing-need'], ['Example Agency', 'A summary'], ['University of Example', 'Dissertation']]),
        };
        check(!missing.length, `optical spacing, ${what}: every measured line found` + (missing.length ? ': missing ' + missing.join(' | ') : ''));
        const tol = what === 'PDF' ? 1.5 : 2;
        for (const [k, gs] of Object.entries(kinds)) {
          const sp = spread(gs, tol);
          check(gs.length >= 3 && sp.ok, `optical spacing, ${what}: ${k}: ${gs.length} gaps within ±${tol} px (${sp.lo}–${sp.hi} px at 144 dpi: ${gs.join(' ')})`);
        }
      }
    }
  }
});

G('markdown', async () => {
  // Markdown (js/markdown.js), for every sample in its own layout, the English, Arabic and "Everything" samples in every
  // layout, and a CV whose text is made to look like the data (lines like its definitions, its labels, HTML comments, a
  // fence):
  //  - UTF-8 with LF line ends; the CV first, then (after a thematic break) the end note and the five files the PDF attaches,
  //    hidden: each in a link reference definition whose title holds it in Base64 (markdown-it and CommonMark's own rules
  //    read every definition, the files byte for byte); without the data it is the same CV text and nothing else;
  //  - no raw HTML, only headings, paragraphs, lists, pipe tables, links and the break;
  //  - rendered, the page a reader sees (a browser's text of the HTML; pandoc's plain text and Word document) is the CV and
  //    the end note, nothing of the data: markdown-it with raw HTML off (its default) and on, its CommonMark preset,
  //    commonmark.js, marked, micromark (CommonMark, GFM), and pandoc reading GFM, CommonMark and its own Markdown;
  //  - the CV's text as a plain text reader, markdown-it and pandoc read it holds every value the layout prints, whole, in
  //    order (tests/pdf-text.mjs checkText);
  //  - importing it restores the CV exactly; without the data, importing says so;
  //  - adversarial text (every character Markdown reads as syntax) prints as written in every renderer.
  console.log('\n== Markdown: content and order, hidden embedded data, renderers, escaping, re-import');
  {
    const { spawnSync } = await import('node:child_process');
    const { expectations, checkText } = await import('./pdf-text.mjs');
    const { inflateRawSync } = await import('node:zlib');
    const req = createRequire(import.meta.url);
    const tryReq = (n) => { try { return req(n); } catch (e) { console.log(`  (${n} not installed: its readings are skipped)`); return null; } };
    const MarkdownIt = tryReq('markdown-it'), commonmark = tryReq('commonmark'), markedLib = tryReq('marked'), micromarkLib = tryReq('micromark'), mmGfm = tryReq('micromark-extension-gfm');
    const pandoc = !spawnSync('pandoc', ['--version']).error;
    if (process.env.CI) check(!!MarkdownIt && !!commonmark && !!markedLib && !!micromarkLib && !!mmGfm && pandoc, `CI: markdown-it (${!!MarkdownIt}), commonmark.js (${!!commonmark}), marked (${!!markedLib}), micromark (${!!micromarkLib && !!mmGfm}) and pandoc (${pandoc}) are installed`);
    if (!pandoc) console.log('  (pandoc not installed: its readings are skipped)');
    const dir = join(out, 'md'); mkdirSync(dir, { recursive: true });
    const ALLOWED = new Set(['h1', 'h2', 'h3', 'h4', 'p', 'ul', 'li', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'pre', 'code']);
    const unent = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#(\d+);/g, (x, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
    /** HTML → its text, a line per block (what a reader of the rendered page gets). */
    const textOf = (html) => unent(html.replace(/<\/(p|h\d|li|th|td|tr|pre)>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, ''));
    const tagsOf = (html) => [...new Set([...html.matchAll(/<([a-z][a-z0-9]*)\b/g)].map((x) => x[1]))];
    const mdGfm = MarkdownIt && new MarkdownIt({ html: true }), mdCm = MarkdownIt && new MarkdownIt('commonmark', { html: true });
    const pandocHtml = (file, from = 'gfm') => spawnSync('pandoc', ['-f', from, '-t', 'html', '--no-highlight', file], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout || '';
    const pandocPlain = (file, from = 'gfm') => spawnSync('pandoc', ['-f', from, '-t', 'plain', '--wrap=none', file], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout || '';
    const pandocDocx = (file, from) => { const o = file + '.' + from + '.docx'; spawnSync('pandoc', ['-f', from, '-o', o, file]); return spawnSync('pandoc', ['-f', 'docx', '-t', 'plain', '--wrap=none', o], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout || ''; };
    // what a reader sees of rendered HTML: a browser's text of it (comments are not shown; nothing is fetched or run)
    const viewer = await page.context().newPage();
    await viewer.route('**/*', (r) => r.abort());
    const seen = async (html) => { await viewer.setContent(`<!DOCTYPE html><meta charset="utf-8"><body>${html}</body>`); return viewer.evaluate(() => document.body.innerText); };
    /** Renderers of a whole file → what a reader gets: [label, (text, file) → visible text]. */
    const VIEWS = [];
    if (MarkdownIt) VIEWS.push(['markdown-it', (t) => seen(mdGfm.render(t))], ['markdown-it, raw HTML off', (t) => seen(new MarkdownIt().render(t))], ['markdown-it CommonMark', (t) => seen(mdCm.render(t))]);
    if (micromarkLib && mmGfm) VIEWS.push(['micromark', (t) => seen(micromarkLib.micromark(t))], ['micromark GFM', (t) => seen(micromarkLib.micromark(t, { extensions: [mmGfm.gfm()], htmlExtensions: [mmGfm.gfmHtml()] }))]);
    if (commonmark) VIEWS.push(['commonmark.js', (t) => seen(new commonmark.HtmlRenderer().render(new commonmark.Parser().parse(t)))], ['commonmark.js safe', (t) => seen(new commonmark.HtmlRenderer({ safe: true }).render(new commonmark.Parser().parse(t)))]);
    if (markedLib) VIEWS.push(['marked', (t) => seen(new markedLib.Marked().parse(t))]);
    if (pandoc) for (const from of ['gfm', 'commonmark', 'markdown']) VIEWS.push([`pandoc -f ${from}`, (t, f) => seen(pandocHtml(f, from))], [`pandoc -f ${from} -t plain`, (t, f) => pandocPlain(f, from)]);
    if (pandoc) VIEWS.push(['pandoc -f gfm → docx', (t, f) => pandocDocx(f, 'gfm')], ['pandoc -f markdown → docx', (t, f) => pandocDocx(f, 'markdown')]);
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    const EVIL = ['[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "JSON Resume; application/json; base64,e30="', '[polyglot-cv:resume.json]', '[ Polyglot-CV:about ] and [polyglot-cv:generator][x]', 'evil --> end <!-- start --!> x', '<!-- resume.json (JSON Resume 1.0.0, application/json)', '```json resume.json', '[//]: # "x"'];
    const ALL = ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard'];
    const cases = [...['en', 'ar', 'ja', 'ko', 'de', 'us', 'all'].map((s) => [s, null]), ...['en', 'ar', 'all'].flatMap((s) => ALL.map((l) => [s, l])), ...['default', 'us-federal'].map((l) => ['evil', l])]
      .filter(([s, l], i, a) => a.findIndex(([s2, l2]) => s2 === s && (l2 || null) === (l || null)) === i);
    for (const [sample, lay] of cases) {
      const r = await page.evaluate(async ({ sample, lay, ex, EVIL }) => {
        const { PCV } = window, m = PCV.model.sample(sample === 'evil' ? 'all' : sample), layout = lay || PCV.model.settings(m).layout || 'default';
        if (sample === 'evil') { m.basics.summary = EVIL.join('\n'); m.work[0].highlights = EVIL.slice(); m.work[0].summary = EVIL.join('\n\n'); m.basics.label = EVIL[0]; }
        const strip = (o) => { const c = JSON.parse(JSON.stringify(PCV.model.forExport(o))); delete c.meta.lastModified; return JSON.stringify(c); };
        const md = PCV.markdown.build(m, { layout }), plain = PCV.markdown.build(m, { layout, embed: false });
        const imported = await PCV.app.importText(md.text, 'cv.md');
        let plainErr = ''; try { await PCV.app.importText(plain.text, 'cv.md'); } catch (e) { plainErr = e.message; }
        const fn = new Function('return (' + ex + ')')();
        return { layout, rtl: PCV.model.direction(m) === 'rtl', exp: fn(m, layout), text: md.text, plain: plain.text, att: PCV.pdf.attachmentsFor(m).map((f) => [f.name, f.data]),
          back: (await PCV.markdown.extract(md.text)).map((f) => [f.name, f.data]), same: strip(imported.model) === strip(m), source: imported.source, plainErr, generator: PCV.GENERATOR,
          note: String(PCV.i18n.labels(m).embedded) };
      }, { sample, lay, ex: expectations.toString(), EVIL });
      const name = `${sample}-${lay ? '' : 'own-'}${r.layout}` /* (unique per case: a sample in its own layout and in that layout named apart) */, f = join(dir, name + '.md'), fp = join(dir, name + '-nodata.md');
      writeFileSync(f, r.text); writeFileSync(fp, r.plain);
      const exp = Object.assign({}, r.exp, { labels: [] }); // (headings are not set in capitals here)
      const cv = r.text.slice(0, r.text.indexOf('\n* * *\n'));
      const endNote = `${r.note}: JSON Resume · Europass · HR Open · schema.org · hResume`;
      // (each export has its own time stamp: the file and the PDF attachments it is compared with are made moments apart)
      const T = (x) => JSON.stringify(x).replace(/pcv-[a-z0-9]+/g, 'pcv-ID').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?/g, 'TIME');
      check(!/\r/.test(r.text) && r.text.endsWith('\n') && Buffer.from(r.text, 'utf8').toString('utf8') === r.text && r.text.startsWith(r.plain.trimEnd() + '\n\n* * *\n\n') && !/^(```|<!--|\[polyglot-cv:|\[\/\/\]:)/m.test(r.plain),
        `${name}: UTF-8, LF; the CV first, then a thematic break and the data; without the data the same CV and nothing else`);
      check(T(r.back) === T(r.att) && r.text.includes(`\n\n${endNote}\n\n[polyglot-cv:about]: `) && r.text.endsWith(`"\n[polyglot-cv:generator]: urn:polyglot-cv:generator "${r.generator}"\n`),
        `${name}: the five data files exactly as the PDF attaches them (${r.back.map((x) => x[0]).join(', ')}), the end note, the generator`);
      if (!lay || sample === 'evil') check(r.same && /Markdown/.test(r.source), `${name}: importing the Markdown file restores the CV exactly (via ${r.source})`);
      if (!lay && sample === 'en') check(/no embedded resume data/.test(r.plainErr), 'a Markdown file without the data gets a clear message: ' + r.plainErr);
      // (the evil CV's text is read rendered only: as plain text its escapes stand between the characters)
      const readings = sample === 'evil' ? [] : [['plain text', cv.replace(/^\|.*\|$/gm, (l) => (/^\|(\s*---\s*\|)+$/.test(l) ? '' : l.replace(/^\|\s*|\s*\|$/g, '').replace(/\s+\|\s+/g, ' ')))]]; // (a table row's cells, as a reader takes them)
      if (mdGfm) {
        for (const [label, it] of [['markdown-it', mdGfm], ['CommonMark', mdCm]]) {
          const env = {}, toks = it.parse(r.text, env), html = it.render(r.text), tags = tagsOf(html);
          const raw = toks.filter((t) => t.type === 'html_block' || (t.children || []).some((c) => c.type === 'html_inline'));
          check(!raw.length && tags.every((t) => ALLOWED.has(t) || (label === 'CommonMark' && t === 'p')) && !toks.some((t) => t.type === 'fence' || t.type === 'code_block'), `${name} (${label}): no raw HTML, no code block; only ${tags.join(' ')}`);
          // the data: link reference definitions as markdown-it reads them (labels are case-folded), a title per file
          const refs = env.references || {};
          const files = r.att.map(([n]) => { const d = refs[`POLYGLOT-CV:${n.toUpperCase()}`]; const m = d && /; deflate\+base64,([A-Za-z0-9+/=]*)$/.exec(d.title || ''); return [n, m ? inflateRawSync(Buffer.from(m[1], 'base64')).toString('utf8') : null]; });
          check(Object.keys(refs).filter((k) => k.startsWith('POLYGLOT-CV:')).length === 7 && refs['POLYGLOT-CV:GENERATOR'] && refs['POLYGLOT-CV:GENERATOR'].title === r.generator && T(files) === T(r.att),
            `${name} (${label}): the data are seven link reference definitions (about, one per file, the generator), each file byte for byte (raw DEFLATE, Base64)`);
        }
        readings.push(['markdown-it', textOf(mdGfm.render(r.plain))]);
      }
      if (pandoc) readings.push(['pandoc', pandocPlain(fp)]);
      for (const [label, text] of readings) {
        const problems = checkText(text, exp, { rtl: false });
        check(!problems.length, `${name} (${label}): every value the layout prints, whole and in order` + (problems.length ? ' — ' + problems.slice(0, 5).join(' | ') : ''));
      }
      // rendered: the CV, then the end note, and nothing else (a thematic break of dashes in plain text)
      const hiddenIn = [];
      for (const [label, view] of VIEWS) {
        const a = norm(await view(r.text, f)), b = norm(await view(r.plain, fp));
        const rest = a.startsWith(b) ? a.slice(b.length).trim().replace(/^-{3,}\s*/, '') : null;
        if (rest === endNote) hiddenIn.push(label);
        else check(false, `${name} (${label}): rendered, the data stay hidden: the CV, then only the end note — got after the CV: ${rest == null ? '(the CV differs)' : JSON.stringify(rest.slice(0, 160))}`);
      }
      if (hiddenIn.length) check(hiddenIn.length === VIEWS.length, `${name}: rendered, the CV and the end note only, the data hidden (${hiddenIn.join(', ')})`);
    }
    await viewer.close();

    // Adversarial text: everything Markdown (CommonMark, GFM, Obsidian, pandoc) reads as syntax prints as written
    const ADV = ['*star* **bold** _under_ __dunder__ a*b*c', '`code` ``two`` ```three```', '~~strike~~ ~one~ ~~~', '$x^2$ and $$y$$ cost $5', '# hash heading', '## not a heading #', '> quote', '- dash item', '+ plus item', '* star item',
      '1. ordered', '2) ordered', '<b>bold</b> <script>alert(1)</script> <!-- c --> <https://example.com>', '&amp; &#169; &copy; & plain', '[link](https://example.com) ![img](x.png) [ref] [^1] [//]: # "x"', 'a | b | c',
      'C:\\Users\\*name*\\ back\\slash \\* \\_', '==mark== %%comment%%', ':smile: :+1:', '#tag', '```fence', '~~~tilde', '---', '===', '***', '___', 'https://example.com/a_b_c_', 'www.example.com',
      'مرحبا *بالعالم* | ١٢٣', '日本語＊テキスト｜全角_下線_ と **強調**', '😀 emoji 👩🏽‍💻', '1\\. escaped', '    four spaces', 'trailing spaces   ', 'snake_case_name and C++ and R&D', 'https://en.wikipedia.org/wiki/Foo_(bar)', '(see https://x.example/a)', 'https://x.example/b.', '(https://x.example/c),', 'Acme [UK] (Ltd) [sic]', '[ ] task [x] done', '[[wiki link]] and [a] [b]'];
    const adv = await page.evaluate((ADV) => {
      const { PCV } = window, out = {};
      for (const layout of ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard']) {
        const m = PCV.model.sample('en');
        m.basics.name = ADV[0]; m.basics.label = ADV[1]; m.basics.summary = ADV.join(' ');
        m.work[0].name = ADV[2]; m.work[0].position = ADV[3]; m.work[0].highlights = ADV.slice(4);
        m.skills = ADV.slice(10, 14).map((name) => ({ name }));
        m.meta.polyglotcv.layout = layout;
        out[layout] = PCV.markdown.build(m, { layout, embed: false }).text;
      }
      return out;
    }, ADV);
    // the sample's own phone number: its link (exactly this URI around exactly its text) is the only tel: link allowed
    const advTel = await page.evaluate(() => { const p = window.PCV.model.sample('en').basics.phone; return { text: p, uri: window.PCV.util.telHref(p) }; });
    for (const [layout, text] of Object.entries(adv)) {
      const f = join(dir, 'adversarial-' + layout + '.md'); writeFileSync(f, text);
      const renders = [];
      if (mdGfm) renders.push(['markdown-it', mdGfm.render(text)], ['CommonMark', mdCm.render(text)]);
      if (pandoc) renders.push(['pandoc', pandocHtml(f)]);
      for (const [label, html] of renders) {
        const tags = tagsOf(html), all = norm(textOf(html));
        // (links of the sample's contact line aside — its web addresses, its phone number's tel: link —, the only links are
        // web addresses written as such: their text is the address)
        const links = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((x) => [unent(x[1]), unent(x[2].replace(/<[^>]+>/g, ''))])
          .filter(([u, t]) => !(advTel.uri && u === advTel.uri && t === advTel.text))
          .filter(([u, t]) => /x\.png/.test(u) || (t !== u && (!/example\.(org|com|net)|\.example/.test(u) || /a_b_c|wikipedia|x\.example\/[abc]/.test(u)))).map(([u]) => u);
        const missing = layout === 'default' ? ADV.map(norm).filter((a) => !all.includes(a)) : [ADV[0], ADV[2], ADV[3]].filter((a) => !['jp-rirekisho', 'kr-standard'].includes(layout) || a !== ADV[3]).map(norm).filter((a) => !all.includes(a));
        check(tags.every((t) => ALLOWED.has(t) || (label === 'pandoc' && t === 'span')) && !links.length && !missing.length, `adversarial text, ${layout} (${label}): prints as written, no emphasis, code, strikethrough, math, HTML or links of its own (${tags.join(' ')})` + (missing.length ? ' — missing: ' + missing.slice(0, 4).join(' ‖ ') : '') + (links.length ? ' — links: ' + links.join(' ') : ''));
      }
    }
    // Block starts: a line of the person's text that CommonMark would read as a block of its own (thematic break, setext
    // underline, list item, quote, heading, fence, HTML) gives the same structure as plain words in its place
    const BLOCK = ['---', '-- --', '----', '- - -', '-', '***', '* * *', '___', '_ _ _', '===', '=', '+', '*', '~~~', '```', '> q', '# h', '1. x', '1) x', '<div>x</div>', '- [ ] x', '[x]: https://a.example', '[ // ]'];
    const blocks = await page.evaluate((BLOCK) => {
      const { PCV } = window, out = {};
      for (const layout of ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard']) {
        const make = (list) => { const m = PCV.model.sample('en'); m.work[0].highlights = list; m.basics.summary = list.join('\n'); m.basics.application = { motivation: list.join('\n'), selfPR: list.join('\n') }; m.meta.polyglotcv.layout = layout; return PCV.markdown.build(m, { layout }).text; };
        out[layout] = [make(BLOCK), make(BLOCK.map((x, i) => 'w' + i))];
      }
      return out;
    }, BLOCK);
    const structure = (html) => [...html.matchAll(/<(\/?[a-z][a-z0-9]*)\b/g)].map((x) => x[1]).filter((t) => !/^\/?(span|a)$/.test(t)).join(' ');
    for (const [layout, [adv, plain]] of Object.entries(blocks)) {
      const fa = join(dir, 'blocks-' + layout + '.md'), fb = join(dir, 'blocks-plain-' + layout + '.md'); writeFileSync(fa, adv); writeFileSync(fb, plain);
      const renders = [];
      if (mdGfm) renders.push(['markdown-it', (t) => mdGfm.render(t)], ['CommonMark', (t) => mdCm.render(t)]);
      if (pandoc) renders.push(['pandoc', (t, f) => pandocHtml(f)]);
      for (const [label, render] of renders) {
        const a = render(adv, fa), b = render(plain, fb), ta = norm(textOf(a));
        const missing = BLOCK.filter((x) => !ta.includes(norm(x)));
        check(structure(a) === structure(b) && !missing.length, `block starts in the person's text, ${layout} (${label}): the same structure as plain words, every line printed as written` + (structure(a) === structure(b) ? '' : ' — structure differs') + (missing.length ? ' — missing: ' + missing.join(' ‖ ') : ''));
      }
    }
    const mf = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
    check(JSON.stringify(mf.file_handlers[0].accept['text/markdown']) === '[".md",".markdown"]' && mf.share_target.params.files[0].accept.includes('.markdown'), 'the installed app opens .md and .markdown files (file handlers, share target)');

    // fences: a file with backtick runs of every length (and a line that looks like a fence) cannot close its block
    const fenced = await page.evaluate(() => { const t = 'a ` b `` c ``` d\n```\n````json x.json\n``````````\nend'; return { t, md: window.PCV.markdown.fence(t, 'text x.txt') }; });
    if (mdGfm) check(mdGfm.parse(fenced.md, {}).filter((x) => x.type === 'fence').map((x) => x.content).join('|') === fenced.t + '\n' && await page.evaluate(async (md) => (await window.PCV.markdown.extract(md))[0].data, fenced.md) === fenced.t, 'a code block is fenced with more backticks than any run inside: the file reads back exactly');

    // Without the data: the PDF (no attachments, no AF, no end note) stays PDF/A-3a + PDF/UA-1 (PDFA_CHECK below); the DOCX
    // (no Custom XML parts) stays valid (DOCX_CHECK below)
    for (const layout of ALL) {
      const r = await page.evaluate(async (layout) => {
        const { PCV } = window, U = PCV.util, m = PCV.model.sample('all'), L = PCV.i18n.labels(m);
        const pdf = await PCV.pdf.build(m, { layout, attachments: false, compress: 'max' }), docx = await PCV.docx.build(m, { layout, attachments: false });
        const doc = await PDFLib.PDFDocument.load(pdf.bytes, { updateMetadata: false });
        const files = await U.unzip(docx.bytes), xml = U.dec(files.find((f) => f.name === 'word/document.xml').data);
        return { pdf: Array.from(pdf.bytes), docx: Array.from(docx.bytes), att: (await PCV.pdf.extract(pdf.bytes)).length, af: !!doc.catalog.get(PDFLib.PDFName.of('AF')), names: !!doc.catalog.get(PDFLib.PDFName.of('Names')),
          parts: files.filter((f) => /^customXml\//.test(f.name)).length, docxNote: xml.includes('JSON Resume'), label: L.embedded };
      }, layout);
      const fp = join(out, `nodata-all-${layout}.pdf`), fd = join(out, `nodata-all-${layout}.docx`);
      writeFileSync(fp, Buffer.from(r.pdf)); writeFileSync(fd, Buffer.from(r.docx)); pdfaFiles.push(fp); docxFiles.push(fd);
      const txt = await readings(fp);
      check(r.att === 0 && !r.af && !r.names && txt.lacks(squash(r.label)) && txt.lacks(/JSONResume·Europass/), `${layout}: the PDF without data has no attachments, no AF array and no end note (every extractor)`);
      check(r.parts === 0 && !r.docxNote, `${layout}: the Word document without data has no Custom XML parts and no end note`);
    }
  }
});

G('tel', async () => {
  // Phone numbers are links wherever a document prints one (PCV.util.telHref: the number's RFC 3966 tel: URI; the text
  // stays as written): in every layout's PDF a Link annotation (URI action, in a Link structure element: StructParent) over
  // the number's text; in every layout's DOCX a hyperlink (external relationship) around it; in Markdown [number](tel:…); in
  // hResume the p-tel link. The CV's own number (with an extension), the 連絡先 number of the 履歴書 (written with a slash:
  // one number) and a supervisor's number on the federal resume. A phone field that is not exactly one number (labels, two
  // numbers) is printed as written with no tel: link in any document. (These files go to the PDF/A + PDF/UA and DOCX validators below.)
  console.log('\n== Phone numbers are tel: links in every document');
  {
    const { spawnSync } = await import('node:child_process');
    const req = createRequire(import.meta.url);
    let MarkdownIt = null; try { MarkdownIt = req('markdown-it'); } catch (e) { /* (regex reading below) */ }
    const dir = join(out, 'tel'); mkdirSync(dir, { recursive: true });
    for (const layout of ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard']) {
      const r = await page.evaluate(async (layout) => {
        const { PCV } = window, U = PCV.util, P = window.PDFLib;
        const m = PCV.model.sample('all');
        m.basics.phone = '+44 20 7946 0123 ext. 45';
        m.basics.contactAddress.phone = '020 / 7946 0456'; // a slash inside a number: one number
        m.work.find((w) => w.supervisor && w.supervisor.phone).supervisor.phone = '+44 20 7946 0789 ext. 3';
        const phones = [m.basics.phone, ...(layout === 'jp-rirekisho' ? [m.basics.contactAddress.phone] : []), ...(layout === 'us-federal' ? m.work.map((w) => (w.supervisor || {}).phone).filter(Boolean) : [])];
        const pdf = await PCV.pdf.build(m, { layout, attachments: false }), docx = await PCV.docx.build(m, { layout, attachments: false });
        const doc = await P.PDFDocument.load(pdf.bytes, { updateMetadata: false }), N = (n) => P.PDFName.of(n);
        const annots = doc.getPages().flatMap((pg, i) => { const a = pg.node.Annots(); return a ? a.asArray().map((ref) => doc.context.lookup(ref)).filter((d) => String(d.get(N('Subtype'))) === '/Link').map((d) => {
          const act = d.lookup(N('A')), uri = act && act.lookup(N('URI'));
          return { page: i, height: pg.getHeight(), rect: d.lookup(N('Rect')).asArray().map((x) => x.asNumber()), uri: uri ? uri.decodeText() : '', sp: d.get(N('StructParent')) != null };
        }) : []; });
        const files = await U.unzip(docx.bytes), xml = (n) => U.dec(files.find((f) => f.name === n).data);
        const rels = Object.fromEntries([...xml('word/_rels/document.xml.rels').matchAll(/<Relationship [^>]*\/>/g)].map(([x]) => [/\sId="([^"]+)"/.exec(x)[1], { target: (/\sTarget="([^"]+)"/.exec(x) || [])[1].replace(/&amp;/g, '&'), external: /\sTargetMode="External"/.test(x) }]));
        const links = [...xml('word/document.xml').matchAll(/<w:hyperlink r:id="([^"]+)"[^>]*>([\s\S]*?)<\/w:hyperlink>/g)].map((x) => ({ rel: rels[x[1]] || {}, text: (x[2].match(/<w:t[^>]*>[^<]*/g) || []).map((t) => t.replace(/<w:t[^>]*>/, '')).join('').replace(/&amp;/g, '&') }));
        return { phones: U.telLinks(...phones).map((l) => ({ text: l.text, uri: l.link })), annots, links, md: PCV.markdown.build(m, { layout, embed: false }).text, pdf: Array.from(pdf.bytes), docx: Array.from(docx.bytes) };
      }, layout);
      const fp = join(dir, `tel-${layout}.pdf`), fd = join(dir, `tel-${layout}.docx`);
      writeFileSync(fp, Buffer.from(r.pdf)); writeFileSync(fd, Buffer.from(r.docx)); pdfaFiles.push(fp); docxFiles.push(fd);
      for (const ph of r.phones) {
        // the text under each annotation, as pdftotext reads it (top-left origin, 72 dpi: points)
        const under = r.annots.filter((a) => a.uri === ph.uri).map((a) => spawnSync('pdftotext', ['-f', String(a.page + 1), '-l', String(a.page + 1), '-r', '72', '-x', String(Math.floor(a.rect[0] - 1)), '-y', String(Math.floor(a.height - a.rect[3])), '-W', String(Math.ceil(a.rect[2] - a.rect[0] + 2)), '-H', String(Math.ceil(a.rect[3] - a.rect[1])), fp, '-'], { encoding: 'utf8' }).stdout || '');
        const anns = r.annots.filter((a) => a.uri === ph.uri);
        // (the box reaches 1 pt past the text on each side: a neighbour's punctuation may show at an end)
        const seen = under.join(' ').replace(/\s+/g, ' ').trim().replace(/^[^+\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        check(ph.uri && anns.length >= 1 && anns.every((a) => a.sp) && seen === ph.text, `${layout} (PDF): “${ph.text}” is a link to ${ph.uri}, over its text (“${seen}”${anns.length > 1 ? `, ${anns.length} lines` : ''}), in a Link element`);
        const hl = r.links.filter((l) => l.rel.target === ph.uri);
        check(hl.length === 1 && hl[0].rel.external && hl[0].text.replace(/[‎‏]/g, '') === ph.text, `${layout} (DOCX): “${ph.text}” is a hyperlink to ${ph.uri} (${hl.map((l) => l.text).join(' | ') || 'none'})`);
        const mdLink = `[${ph.text}](${ph.uri})`;
        let mdOk = r.md.includes(mdLink);
        if (MarkdownIt) {
          const toks = new MarkdownIt().parse(r.md, {}).flatMap((t) => t.children || []);
          mdOk = mdOk && toks.some((t, i) => t.type === 'link_open' && t.attrGet('href') === ph.uri && toks[i + 1].content === ph.text);
        }
        check(mdOk, `${layout} (Markdown): ${mdLink}`);
      }
      const tels = [...new Set(r.annots.map((a) => a.uri).filter((u) => /^tel:/.test(u)))];
      check(JSON.stringify(tels.sort()) === JSON.stringify(r.phones.map((p) => p.uri).sort()), `${layout}: the PDF's tel: links are those of the numbers printed (${tels.join(' ')})`);
    }
    for (const layout of ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard']) {
      const r = await page.evaluate(async (layout) => {
        const { PCV } = window, U = PCV.util, P = window.PDFLib, m = PCV.model.sample('all');
        m.basics.phone = 'Tel +44 20 7946 0123 / Fax +44 20 7946 0124';
        m.basics.contactAddress.phone = '+44 20 7946 0456, +44 7700 900456';
        m.work.forEach((w) => { if (w.supervisor) w.supervisor.phone = '2020-2023'; });
        const pdf = await PCV.pdf.build(m, { layout, attachments: false }), docx = await PCV.docx.build(m, { layout, attachments: false });
        const doc = await P.PDFDocument.load(pdf.bytes, { updateMetadata: false }), N = (n) => P.PDFName.of(n);
        const uris = doc.getPages().flatMap((pg) => { const a = pg.node.Annots(); return a ? a.asArray().map((ref) => doc.context.lookup(ref)).map((d) => { const act = d.lookup(N('A')), u = act && act.lookup(N('URI')); return u ? u.decodeText() : ''; }) : []; });
        const rels = U.dec((await U.unzip(docx.bytes)).find((f) => f.name === 'word/_rels/document.xml.rels').data);
        const md = PCV.markdown.build(m, { layout, embed: false }).text;
        return { pdf: uris.filter((u) => /^tel:/i.test(u)), docx: /Target="tel:/i.test(rels), md: /\(tel:|<tel:/i.test(md), shown: md.includes('Tel +44 20 7946 0123 / Fax +44 20 7946 0124') };
      }, layout);
      check(!r.pdf.length && !r.docx && !r.md && r.shown, `${layout}: phone fields that are not one number (labels, two numbers, a date) are printed as written, with no tel: link in the PDF, DOCX or Markdown` + (r.pdf.length ? ': ' + r.pdf.join(' ') : ''));
    }
    const h = await page.evaluate(() => { const m = window.PCV.model.sample('all'); m.basics.phone = '+44 20 7946 0123 ext. 45'; return window.PCV.formats.hresume.export(m); });
    check(h.includes('class="p-tel tel" href="tel:+442079460123;ext=45">+44 20 7946 0123 ext. 45</a>'), 'hResume: the p-tel link has the tel: URI, the text as written');
  }
});

G('import-misc', async () => {
  mkdirSync(join(out, 'layouts'), { recursive: true });
  // LinkedIn "Get a copy of your data" export (synthetic, with the real headers)
  // (The Twitter handle contains a dot, which X does not allow, so the https://x.com/… URL the importer builds
  // cannot point at a real account.)
  const li = await page.evaluate(async () => {
    const { PCV } = window;
    const files = [
      ['Profile.csv', 'First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers\nAmaka,Okafor,,,Mar 4,Data engineer,"Builds pipelines, ""at scale"".",Software,,"Lagos, Nigeria",[amaka.example],"[PERSONAL:https://amaka.example.org,PORTFOLIO:https://x.example.org/a,b]",\n'],
      ['Positions.csv', 'Company Name,Title,Description,Location,Started On,Finished On\nExample &amp; Co,Engineer,"- Built X\n- Ran Y",Lagos,Feb 2021,\nOld Example Corp,Intern,Did things,,2019,Dec 2020\n'],
      ['Education.csv', 'School Name,Start Date,End Date,Notes,Degree Name,Activities\nLagoon Example University,2015,2019,,BSc,Chess club\n'],
      ['Languages.csv', 'Name,Proficiency\nIgbo,Native or bilingual proficiency\nFrench,Limited working proficiency\n'],
      ['Certifications.csv', 'Name,Url,Authority,Started On,Finished On,License Number\nCloud Cert,https://c.example,CloudOrg,Jan 2022,,ABC-1\n'],
      ['Email Addresses.csv', 'Email Address,Confirmed,Primary,Updated On\nold@example.org,Yes,No,1/1/20\namaka@example.org,Yes,Yes,1/1/24\n'],
      ['Publications.csv', 'Name,Published On,Description,Publisher,Url\nA paper,"Mar 5, 2023",,Journal,\n'],
    ].map(([name, t]) => ({ name, data: new TextEncoder().encode(t) }));
    const zip = new Uint8Array(await PCV.util.zip(files).arrayBuffer());
    const r = await PCV.app.importFile('Basic_LinkedInDataExport_01-01-2026.zip', zip);
    const m = r.model;
    return { source: r.source, name: m.basics.name, given: m.basics.givenName, email: m.basics.email, url: m.basics.url, summary: m.basics.summary, work: m.work.map((w) => [w.name, w.startDate, w.endDate || '', (w.highlights || []).length]), edu: m.education[0].endDate, native: m.languages.filter((l) => l.native).map((l) => l.language), cert: m.certificates[0].issuer + '|' + m.certificates[0].date, pub: m.publications[0].releaseDate, profiles: m.basics.profiles.length };
  });
  console.log('\n== LinkedIn import', JSON.stringify(li));
  check(li.source === 'LinkedIn data export' && li.name === 'Amaka Okafor' && li.given === 'Amaka' && li.email === 'amaka@example.org' && li.url === 'https://amaka.example.org' && li.summary === 'Builds pipelines, "at scale".', 'LinkedIn export: profile, primary email, website, quoted CSV');
  check(JSON.stringify(li.work) === JSON.stringify([['Example & Co', '2021-02', '', 2], ['Old Example Corp', '2019', '2020-12', 0]]) && li.edu === '2019' && li.native.join() === 'Igbo' && li.cert === 'CloudOrg|2022-01' && li.pub === '2023-03-05' && li.profiles === 2, 'LinkedIn export: positions, dates, languages, certifications (mapped by header), publications');

  // Default layout with long, LinkedIn-like content (synthetic): pagination leaves no page mostly empty mid-document,
  // skills without level or keywords print inline, an education entry without school or degree gets a heading.
  {
    const r = await page.evaluate(async () => {
      const { PCV } = window;
      const m = PCV.model.empty();
      const words = 'design build measure improve platform service team review deploy pipeline example network storage latency budget roadmap customer quality release process'.split(' ');
      let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const sentence = (n) => { const w = Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]); w[0] = w[0][0].toUpperCase() + w[0].slice(1); return w.join(' ') + '.'; };
      const para = (k, n = 14) => Array.from({ length: k }, () => sentence(n)).join(' ');
      Object.assign(m.basics, { name: 'Robin Sample', label: 'Example Engineer', email: 'robin@example.com', summary: para(5) });
      const shape = [[3, 2], [9, 14], [2, 1], [6, 6], [4, 8], [1, 0], [7, 5], [3, 3], [5, 10], [2, 2]];
      m.work = shape.map(([k, h], i) => ({ name: `Example Org ${i + 1}`, position: `Example Role ${i + 1}`, location: 'Example City', startDate: `${2020 - i}-01`, endDate: `${2021 - i}-01`, summary: para(k), highlights: Array.from({ length: h }, () => sentence(18)) }));
      m.education = [{ institution: 'Example University', studyType: 'MSc', startDate: '2010', endDate: '2012', summary: 'Thesis on examples.' },
        { startDate: '2009', endDate: '2010', summary: 'Exchange student\n\nChess club' }, { studyType: 'BSc', startDate: '2005', endDate: '2009' }, { institution: 'Example High School', startDate: '2000', endDate: '2005' }];
      m.skills = [{ name: 'Example Modeling', level: 'Expert' }, ...Array.from({ length: 60 }, (_, i) => ({ name: `Example Skill ${String(i + 1).padStart(2, '0')}` }))];
      m.references = [{ name: 'Alex Example', reference: para(2) + '\n\n---\n\n' + para(2) }];
      const pdf = await PCV.pdf.build(m);
      return { bytes: Array.from(pdf.bytes), pages: pdf.pages };
    });
    const f = join(out, 'layouts', 'default-long.pdf');
    writeFileSync(f, Buffer.from(r.bytes));
    const bbox = spawnL('pdftotext', ['-bbox', f, '-'], { encoding: 'utf8' }).stdout || '';
    // largest empty band between the top margin, the lines of text and the bottom margin, as a share of the text area
    const gaps = bbox.split('<page ').slice(1).map((pg) => {
      const H = +/height="([\d.]+)"/.exec(pg)[1], top = 52, bottom = H - 58;
      const ys = [...pg.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">/g)].map((x) => [+x[1], +x[2]]).filter(([y0]) => y0 < bottom + 4).sort((a, b) => a[0] - b[0]);
      let at = top, gap = 0;
      for (const [y0, y1] of ys) { gap = Math.max(gap, y0 - at); at = Math.max(at, y1); }
      return Math.max(gap, bottom - at) / (bottom - top);
    });
    const blank = gaps.slice(0, -1);
    check(r.pages === gaps.length && blank.every((b) => b <= 0.35), `default-long: no page but the last has an empty band over 35% of its height (largest: ${blank.map((b) => Math.round(b * 100) + '%').join(', ')} on ${r.pages} pages)`);
    const text = pdfText(f), lines = text.split('\n');
    const skillLines = lines.filter((l) => /Example Skill \d\d/.test(l)).length;
    check(skillLines > 0 && skillLines <= 20 && /Example Modeling\s+Expert/.test(text), `default-long: skills without level or keywords print inline (${skillLines} lines for 60 skills); a skill with a level keeps its own line`);
    const eduLine = lines.find((l) => /2009 – 2010/.test(l)) || '';
    check(/Exchange student/.test(eduLine), `default-long: an education entry without school or degree has a heading next to its dates (“${eduLine.trim()}”)`);
    check(!/---/.test(text), 'default-long: a --- line between paragraphs of a reference prints as a break, not as dashes');
  }
  { // education entries without school or degree (LinkedIn): courses alone are headed "Courses", a list item never
    // becomes a heading, no layout prints an empty heading or a blank row
    const r = await page.evaluate(async () => {
      const out = {};
      const extra = [{ courses: ['Example Course A', 'Example Course B'] }, { startDate: '2009', endDate: '2010', summary: '- a list item first\n- second item' },
        { startDate: '2011', endDate: '2012', summary: '– en dash item\n\nMore text.' }, { startDate: '2013', endDate: '2014', summary: '▪ square item\n\nMore text.' }, { startDate: '2015', endDate: '2016', summary: '1. numbered item\n\nMore text.' }];
      for (const [layout, sample] of [['default', 'en'], ['us-federal', 'us'], ['de-lebenslauf', 'de'], ['jp-rirekisho', 'ja']]) {
        const m = window.PCV.model.sample(sample);
        m.education.push(...JSON.parse(JSON.stringify(extra)));
        out[layout] = Array.from((await window.PCV.pdf.build(m, { layout })).bytes);
      }
      const k = window.PCV.model.sample('ko'); k.education.push(extra[0]);
      out.kr = window.PCV.layouts['kr-standard'].warnings(k).map((w) => w.message);
      return out;
    });
    const lines = (layout) => { const f = join(out, 'layouts', layout + '-courses.pdf'); writeFileSync(f, Buffer.from(r[layout])); return pdfText(f).split('\n').map((l) => l.trim()).filter(Boolean); };
    const before = (ls, re) => { const i = ls.findIndex((l) => re.test(l)); return i > 0 ? ls[i - 1] : ''; };
    const d = lines('default'), us = lines('us-federal'), de = lines('de-lebenslauf'), ja = lines('jp-rirekisho');
    check(before(d, /^Example Course A/) === 'Courses' && !d.some((l) => /^a list item first/.test(l) && !/^–/.test(l)), `default: courses alone are headed “Courses” (“${before(d, /^Example Course A/)}”); a list item is not made a heading`);
    check(before(us, /^Example Course A/) === 'Courses' && !us.some((l) => /a list item first/.test(l)), `us-federal: courses alone are headed “Courses” (“${before(us, /^Example Course A/)}”); a list item is not made a heading`);
    check(/^Kurse\b/.test(before(de, /Example Course A/)) || de.some((l) => /^Kurse\s*$/.test(l)), 'de-lebenslauf: courses alone are headed “Kurse”');
    check(ja.some((l) => /履修科目：Example Course A/.test(l)), '履歴書: courses alone print as 履修科目：…, not a blank row');
    const heads = (ls) => ls.filter((l) => /(en dash|square|numbered) item.*20(12|14|16)|20(11|13|15).*(en dash|square|numbered) item/.test(l));
    check(!heads(d).length && !us.some((l) => /(en dash|square|numbered) item/.test(l)) && !ja.some((l) => /(en dash|square|numbered) item/.test(l)), `default, us-federal, 履歴書: a first paragraph opening with –, ▪ or 1. is not made a heading (${heads(d).join(' | ')})`);
    check(r.kr.some((w) => /Courses: Example Course A/.test(w)) && !r.kr.some((w) => /this entry/.test(w)), `kr-standard: the no-level warning names the courses entry (${r.kr.filter((w) => /Course/.test(w)).join(' | ')})`);
  }
  { // the other layouts: skills without level or keywords share a wrapping row too
    const r = await page.evaluate(async () => {
      const out = {};
      for (const [layout, sample] of [['de-lebenslauf', 'de'], ['us-federal', 'us'], ['jp-shokumu', 'ja']]) {
        const m = window.PCV.model.sample(sample);
        m.skills = [{ name: 'Example Modeling', level: 'Expert' }, ...Array.from({ length: 40 }, (_, i) => ({ name: `Example Skill ${String(i + 1).padStart(2, '0')}` }))];
        out[layout] = Array.from((await window.PCV.pdf.build(m, { layout })).bytes);
      }
      return out;
    });
    for (const [layout, bytes] of Object.entries(r)) {
      const f = join(out, 'layouts', layout + '-skills.pdf');
      writeFileSync(f, Buffer.from(bytes));
      const n = pdfText(f).split('\n').filter((l) => /Example Skill \d\d/.test(l)).length;
      check(n > 0 && n <= 12, `${layout}: 40 skills without level or keywords take ${n} rows, not one each`);
    }
  }

  // WebMCP tools for agents
  const mcp = await page.evaluate(async () => {
    const T = window.__webmcpTools, call = (n, a = {}) => T.get(n).execute(a, {});
    const before = JSON.parse(JSON.stringify(window.PCV.app.doc));
    const names = [...T.keys()];
    const guide = (await call('get_instructions')).markdown;
    const schema = await call('get_schema');
    await call('set_model', { model: window.PCV.model.sample('en') });
    await call('apply_patch', { patch: [{ op: 'replace', path: '/basics/label', value: 'Bridge Engineer' }, { op: 'add', path: '/skills/-', value: { name: 'Diving' } }, { op: 'add', path: '/projects/-', value: { name: 'Bridge sketchbook' } }] }); // a project: HR Open warns
    let bad = null; try { await call('apply_patch', { patch: [{ op: 'test', path: '/basics/label', value: 'nope' }] }); } catch (e) { bad = e.message; }
    const m = await call('get_model');
    const jr = await call('export_format', { format: 'jsonresume' });
    const pdf = await call('export_format', { format: 'pdf', layout: 'de-lebenslauf' });
    const docx = await call('export_format', { format: 'docx', layout: 'de-lebenslauf' });
    const md = await call('export_format', { format: 'md', layout: 'de-lebenslauf' }), mdNo = await call('export_format', { format: 'md', embed: false });
    const pdfNo = await call('export_format', { format: 'pdf', embed: false }), docxNo = await call('export_format', { format: 'docx', embed: false });
    const origBuild = PCV.pdf.build; PCV.pdf.build = async () => { throw new Error('typesetting failed (test)'); };
    let dlErr = ''; try { await call('download', { format: 'pdf' }); } catch (e) { dlErr = e.message; } finally { PCV.pdf.build = origBuild; }
    let embErr = ''; try { await call('export_format', { format: 'md', embed: 'false' }); } catch (e) { embErr = e.message; }
    let embErr2 = ''; try { await call('download', { format: 'md', embed: 0 }); } catch (e) { embErr2 = e.message; }
    const agentErrors = { dlErr, embErr, embErr2 };
    const noDataAt = async () => ({ md: (await PCV.markdown.extract(md.text)).length, mdNo: (await PCV.markdown.extract(mdNo.text)).length, mdHead: md.text.split('\n')[0], pdfNo: (await PCV.pdf.extract(PCV.util.b64ToBytes(pdfNo.base64))).length,
      docxNo: (await PCV.docx.extract(PCV.util.b64ToBytes(docxNo.base64))).length, flags: [md.embed, mdNo.embed, pdfNo.embed, docxNo.embed], mdListed: formats.export.some((x) => x.id === 'md'),
      schemaEmbed: T.get('export_format').inputSchema.properties.embed.type + '|' + T.get('download').inputSchema.properties.embed.type });
    const formats = await call('list_formats');
    // master / derived CVs
    await call('switch_cv', { id: null });
    const withIds = await call('get_model', { ids: true });
    const workId = withIds.work[0].id, hid = withIds.work[0]._ids.highlights[0];
    const err = async (n, a) => { try { await call(n, a); return null; } catch (e) { return e.message; } };
    const noCvTailor = await err('tailor_field', { path: 'basics.summary', value: 'x' });
    const created = await call('create_cv', { layout: 'de-lebenslauf', locale: 'de', applyingTo: 'Example GmbH' });
    const stillMaster = (await call('list_cvs')).active;
    await call('switch_cv', { id: created.id });
    const tailored = await call('tailor_field', { path: 'basics.summary', value: 'Tailored for the bridge job.' });
    await call('tailor_field', { path: `work[${workId}].highlights[${hid}]`, value: 'Tailored bullet.' });
    const numInText = await err('tailor_field', { path: 'basics.summary', value: 42 });
    const nullVal = await err('tailor_field', { path: 'basics.summary', value: null });
    const boolVal = await err('tailor_field', { path: 'basics.summary', value: true });
    const summaryAfterRefusals = window.PCV.app.model.basics.summary;
    const wholeEntry = await err('tailor_field', { path: `work[${workId}]`, value: {} });
    const wholeList = await err('tailor_field', { path: `work[${workId}].highlights`, value: ['a'] });
    const unknownCv = await err('switch_cv', { id: 'cv-nope' });
    const inCv = await call('get_model');
    const cleared = await call('tailor_field', { path: 'basics.summary', clear: true });
    const afterClear = window.PCV.app.model.basics.summary;
    await call('tailor_field', { path: 'basics.summary', value: 'Tailored for the bridge job.' });
    const masterSummary = window.PCV.app.master.basics.summary;
    await call('set_settings', { accent: '#112233', layout: 'us-federal' });
    const cvSettings = window.PCV.app.doc.meta.polyglotcv.cvs.find((x) => x.id === created.id).settings;
    const masterAccent = window.PCV.app.master.meta.polyglotcv.accent;
    const jrCv = JSON.parse((await call('export_format', { format: 'jsonresume' })).text);
    const warnings = await call('get_warnings');
    const wl = Object.values(warnings).flat();
    const list = await call('list_cvs'), docTotal = window.PCV.app.doc.meta.polyglotcv.cvs.length;
    await call('apply_patch', { patch: [{ op: 'replace', path: '/basics/label', value: 'Master label' }] }); // always the master
    const masterLabel = window.PCV.app.master.basics.label, cvLabel = window.PCV.app.model.basics.label;
    await call('switch_cv', { id: null });
    const noCvLayout = await err('set_settings', { layout: 'us-federal' });
    await call('set_settings', { locale: 'fr' });
    const masterLocale = window.PCV.app.master.meta.polyglotcv.locale;
    window.PCV.app.doc = before;
    return { cvTools: { numInText, nullVal, boolVal, summaryAfterRefusals, cleared: cleared.ok, afterClear, noCvTailor, created: /^cv-/.test(created.id), createdId: created.id, stillMaster, tailored: tailored.ok, wholeEntry, wholeList, unknownCv, inCvSummary: inCv.basics.summary, masterSummary, cvAccent: cvSettings.accent, cvLayout: cvSettings.layout, masterAccent, jrLocale: jrCv.meta.polyglotcv.locale, jrCvs: 'cvs' in jrCv.meta.polyglotcv, jrIds: JSON.stringify(jrCv).includes('"_ids"') || JSON.stringify(jrCv).includes('"id":'), warnShape: wl.length > 0 && wl.every((w) => typeof w.message === 'string' && (w.path === undefined || typeof w.path === 'string')), listed: list.cvs.filter((c) => c.id === created.id).map((c) => [c.title, c.applyingTo, c.layout, c.locale]), total: list.cvs.length, docTotal, listActive: list.active, masterLabel, cvLabel, noCvLayout, masterLocale }, names, guide: guide.includes('Never split or reorder a name'), schema: !!(schema.allOf && schema.$schema), label: m.basics.label, skills: m.skills.length, bad, jrValid: jr.validation && jr.validation.ok, pdf: pdf.base64.slice(0, 8), docx: docx.base64.slice(0, 4) + docx.mime, noData: await noDataAt(), agentErrors, docxListed: formats.export.some((x) => x.id === 'docx'), layouts: formats.layouts.length, annotated: [...T.values()].filter((t) => t.annotations && t.annotations.consequentialHint).length };
  });
  console.log('\n== WebMCP tools', JSON.stringify(mcp));
  check(mcp.names.length === 15 && mcp.guide && mcp.schema && mcp.layouts === 6, 'WebMCP: 15 tools registered; guide, schema and layouts served');
  {
    const c = mcp.cvTools;
    check(/text/i.test(c.numInText || '') && /text|clear/i.test(c.nullVal || '') && /text/i.test(c.boolVal || '') && c.summaryAfterRefusals === 'Tailored for the bridge job.', 'WebMCP: tailor_field refuses a number in a text field, null and booleans (the tailored text stays)');
    check(c.cleared === true && c.afterClear === c.masterSummary, 'WebMCP: tailor_field { clear: true } restores the master value');
    check(/no cv/i.test(c.noCvTailor || '') && c.created && c.stillMaster === null && c.tailored === true && c.inCvSummary === 'Tailored for the bridge job.' && c.masterSummary !== c.inCvSummary, 'WebMCP: create_cv / switch_cv / tailor_field tailor the active CV only (refused with no CV open)');
    check(/whole|entry/i.test(c.wholeEntry || '') && /whole|list/i.test(c.wholeList || '') && /unknown/i.test(c.unknownCv || ''), 'WebMCP: tailor_field refuses whole entries and lists; switch_cv refuses an unknown CV');
    check(c.cvAccent === '#112233' && c.cvLayout === 'us-federal' && c.masterAccent !== '#112233' && /cv/i.test(c.noCvLayout || '') && c.masterLocale === 'fr', 'WebMCP: set_settings changes the active CV (the master language when none is open)');
    check(c.jrLocale === 'de', 'WebMCP: export_format of a CV carries its locale');
    check(!c.jrCvs && !c.jrIds, 'WebMCP: a CV export has no cvs and no internal ids');
    check(c.warnShape && c.masterLabel === 'Master label' && c.cvLabel === 'Master label', 'WebMCP: warnings are { message, path? }; apply_patch edits the master');
    check(c.total === c.docTotal && c.listed.length === 1 && c.listed[0][1] === 'Example GmbH' && c.listed[0][3] === 'de' && c.listActive === c.createdId, 'WebMCP: list_cvs');
  }
  check(mcp.label === 'Bridge Engineer' && mcp.skills === 3 && /Test failed/.test(mcp.bad || ''), 'WebMCP: set_model + apply_patch (RFC 6902, all-or-nothing)');
  check(mcp.jrValid === true && mcp.pdf === 'JVBERi0x' && mcp.annotated >= 5, 'WebMCP: export_format returns validated files and PDFs; mutating tools are marked consequential');
  check(mcp.docx === 'UEsDapplication/vnd.openxmlformats-officedocument.wordprocessingml.document' && mcp.docxListed, 'WebMCP: list_formats lists "docx"; export_format returns the Word document (base64)');
  { const n = mcp.noData;
    check(n.mdListed && n.md === 5 && /^# Lebenslauf$/.test(n.mdHead) && n.mdNo === 0 && n.pdfNo === 0 && n.docxNo === 0 && JSON.stringify(n.flags) === '[true,false,false,false]' && n.schemaEmbed === 'boolean|boolean',
      'WebMCP: list_formats lists "md"; export_format returns the Markdown file (in a layout), and with embed: false the PDF, Word and Markdown files carry no data: ' + JSON.stringify(n)); }
  { const e = mcp.agentErrors;
    check(/typesetting failed/.test(e.dlErr) && /embed must be true or false/.test(e.embErr) && /embed must be true or false/.test(e.embErr2), 'WebMCP: download reports a failed export as an error; an embed that is not a boolean is refused: ' + JSON.stringify(e)); }

  // Residuals: get_model { master: true } is the base for set_model / apply_patch (private data kept); indexed apply_patch
  // paths with a CV open need master: true; with no master language no export claims 'en' (Europass, which requires one: und).
  {
    const r = await page.evaluate(async () => {
      const T = window.__webmcpTools, call = (n, a = {}) => T.get(n).execute(a, {}), { PCV } = window, a = PCV.app, C = PCV.cvs;
      const before = a.doc, act = a.activeCv;
      const err = async (n, x) => { try { await call(n, x); return null; } catch (e) { return e.message; } };
      try {
        const d = C.migrate(PCV.model.sample('en'));
        d.basics.application = { citizenship: 'U.S. Citizen', veteransPreference: '10-point (CPS)' };
        d.basics.nameReading = 'reading';
        a.doc = d; a.switchTo(null);
        await call('set_model', { model: await call('get_model') });
        const kept = [a.doc.basics.application.citizenship, a.doc.basics.application.veteransPreference, a.doc.basics.nameReading].join('|');
        const raw = await call('get_model', { master: true });
        await call('set_model', { model: raw });
        const same = JSON.stringify(await call('get_model', { master: true })) === JSON.stringify(raw) || null;
        const cv = C.createCV(a.doc, { layout: 'default' });
        C.setShown(a.doc, cv, a.doc.work[0].id, false);
        a.switchTo(cv);
        const refused = await err('apply_patch', { patch: [{ op: 'replace', path: '/work/0/position', value: 'Edited' }] });
        await call('apply_patch', { patch: [{ op: 'replace', path: '/work/0/position', value: 'Edited' }], master: true });
        const edited = a.doc.work.map((w) => w.position);
        a.switchTo(null);
        a.doc.meta.polyglotcv.locale = ''; a.refresh(); // no master language
        const eu = await call('export_format', { format: 'europass' });
        const hr = await call('export_format', { format: 'hresume' });
        const lang = async () => {
          const { bytes } = await a.makePDF({ compress: 'fast' });
          const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
          const md = doc.catalog.lookup(PDFLib.PDFName.of('Metadata'));
          const xmp = new TextDecoder().decode(md instanceof PDFLib.PDFRawStream ? PDFLib.decodePDFRawStream(md).decode() : md.getContents());
          const l = doc.catalog.get(PDFLib.PDFName.of('Lang'));
          return { bytes: Array.from(bytes), lang: l ? l.decodeText() : null, dc: (/<dc:language>[\s\S]*?<\/dc:language>/.exec(xmp) || [''])[0] };
        };
        const none = await lang();
        a.doc.meta.polyglotcv.locale = 'fr'; a.refresh();
        const fr = await lang();
        return { kept, same, refused, edited, euLang: (/languageCode="([^"]*)"/.exec(eu.text) || [])[1], euValid: eu.validation && eu.validation.ok, euWarn: eu.warnings.some((w) => /und/.test(w.message)), hrLang: /<html[^>]*\slang=/.test(hr.text), none: { lang: none.lang, dc: none.dc }, noneBytes: none.bytes, fr: { lang: fr.lang, dc: fr.dc } };
      } finally { a.doc = before; a.switchTo(act); }
    });
    writeFileSync(join(out, 'no-language.pdf'), Buffer.from(r.noneBytes)); pdfaFiles.push(join(out, 'no-language.pdf')); delete r.noneBytes;
    console.log('\n== residuals', JSON.stringify(r));
    check(r.kept === 'U.S. Citizen|10-point (CPS)|reading' && r.same === true, 'WebMCP: get_model → set_model keeps the master’s private data; get_model { master: true } → set_model round-trips');
    check(/master: ?true/.test(r.refused || '') && r.edited[0] === 'Edited' && r.edited.slice(1).every((p) => p !== 'Edited'), 'WebMCP: with a CV open, indexed apply_patch paths need master: true (then master entry 0 is edited)');
    check(r.euLang === 'und' && r.euValid === true && r.euWarn && !r.hrLang, 'No master language: Europass says und (required, XSD-valid, warned); hResume states none');
    check(r.none.lang === 'und' && r.none.dc === '' && r.fr.lang === 'fr' && /fr/.test(r.fr.dc), 'No master language: the PDF says /Lang (und) — undetermined, as PDF/UA needs a language and RFC 5646 reserves und for this — and no dc:language (a set language is stated)');
  }

  // The model schema (schemas/polyglot-cv.schema.json) accepts what the app writes: every sample as the document with
  // its CVs and ids, a backup, and one CV's export; and rejects a broken CV record.
  // Needs python3 with jsonschema and JSONRESUME_VALIDATOR (its schema.json is the official JSON Resume schema).
  {
    const { spawnSync } = await import('node:child_process');
    const have = process.env.JSONRESUME_VALIDATOR && spawnSync('python3', ['-c', 'import jsonschema, referencing']).status === 0;
    console.log('\n== model schema');
    if (!have) console.log('  (skipped: set JSONRESUME_VALIDATOR and install python3 jsonschema)');
    else {
      const docs = await page.evaluate(() => {
        const { PCV } = window, out = {};
        for (const k of ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all']) {
          PCV.app.doc = PCV.model.sample(k);
          const d = PCV.app.doc;
          d.meta.polyglotcv.i18n = { 'fr': { 'basics.summary': { text: 'Résumé', from: d.basics.summary } } };
          PCV.app.refresh();
          out[k + '-doc'] = JSON.stringify(d);
          out[k + '-backup'] = PCV.cvs.backup(d);
          const cv = d.meta.polyglotcv.cvs[0];
          if (cv) out[k + '-cv'] = JSON.stringify(PCV.model.forExport(PCV.cvs.materialize(d, cv.id)));
        }
        // a broken CV record: made here, not taken from whichever sample came last (some samples bring no CV)
        PCV.app.doc = PCV.model.sample('en');
        const d = PCV.app.doc, cvId = PCV.cvs.createCV(d, { layout: 'default', locale: 'en-GB' });
        const bad = d.meta.polyglotcv.cvs.find((c) => c.id === cvId);
        bad.id = 3; bad.show = { x: 'yes' };
        out.broken = JSON.stringify(d);
        return out;
      });
      const sdir = join(out, 'schema'); mkdirSync(sdir, { recursive: true });
      const jr = join(resolve(process.env.JSONRESUME_VALIDATOR), 'schema.json');
      for (const [name, text] of Object.entries(docs)) {
        writeFileSync(join(sdir, name + '.json'), text);
        const x = spawnSync('python3', ['-I', join(root, 'tests/validators/schema-check.py'), join(root, 'schemas/polyglot-cv.schema.json'), jr, join(sdir, name + '.json')], { encoding: 'utf8' });
        check((x.status === 0) === (name !== 'broken'), `schema: ${name} ${name === 'broken' ? 'rejected' : 'valid'}` + (x.status !== 0 && name !== 'broken' ? '\n      ' + (x.stdout + x.stderr).slice(0, 600) : ''));
      }
    }
    await page.evaluate(() => { window.PCV.app.doc = window.PCV.model.sample('en'); });
  }

  // microformats-only import (no embedded JSON)
  const mf = await page.evaluate(() => {
    const { PCV } = window;
    const html = PCV.formats.hresume.export(PCV.model.sample('en')).replace(/<script[\s\S]*?<\/script>/g, '');
    const m = PCV.app.importText(html, 'mf.html').model;
    return { name: m.basics.name, work: m.work.length, edu: m.education.length, skills: m.skills.length, email: m.basics.email, city: m.basics.location.city };
  });
  console.log('\n== microformats-only import', mf);
  check(mf.name === 'Minh Khai Nguyễn' && mf.work === 3 && mf.edu === 2 && mf.email && mf.city === 'Bristol', 'h-resume microformats parsed without embedded JSON');

  // hResume skills follow the PDF/Markdown grouping, and the official mf2 parser still returns each skill name on its own
  const sk = await page.evaluate(() => {
    const { PCV, PCVVendor } = window;
    const mm = PCV.model.sample('en');
    mm.skills = [{ name: 'Alpha' }, { name: 'Beta · Gamma' }, { name: 'Delta', level: 'Expert', keywords: ['k1', 'k · 2'] }, { name: 'Zeta' }];
    const html = PCV.formats.hresume.export(mm);
    const doc = PCVVendor.mf2(html, { baseUrl: 'https://example.invalid/' });
    const r = doc.items.find((i) => (i.type || []).includes('h-resume'));
    const back = PCV.formats.hresume.import(html.replace(/<script[\s\S]*?<\/script>/g, ''));
    return { skill: r.properties.skill, runs: (html.match(/<li class="pcv-run">/g) || []).length, back: back.skills, v: null };
  });
  check(JSON.stringify(sk.skill) === JSON.stringify(['Alpha', 'Beta · Gamma', 'Delta', 'Zeta']) && sk.runs === 2, 'hResume skills grouped like the PDF; mf2 parser returns each p-skill');
  check(JSON.stringify(sk.back) === JSON.stringify([{ name: 'Alpha', level: '', keywords: [] }, { name: 'Beta · Gamma', level: '', keywords: [] }, { name: 'Delta', level: 'Expert', keywords: ['k1', 'k · 2'] }, { name: 'Zeta', level: '', keywords: [] }]), 'hResume grouped skills re-import losslessly (microformats only)');

  // hResume vertical rhythm is optical (js/resume-css.js): measured from the descender line of the text above (baseline
  // + 0.22 em) to the cap height of the text below, every gap of a kind is the same wherever it is — paragraphs, an
  // attribution or a meta line after text; entries (jobs, references, skill and language rows); the space above and
  // below every section rule, whatever ends or starts the section.
  const rhythm = await page.evaluate(async () => {
    const { PCV } = window, M = PCV.model;
    const m = M.sample('all');
    m.work[0].summary = 'Analysis of bus, cycling and road-safety data.\n\nSecond paragraph: monthly reporting to residents and councillors, written in plain language with every figure sourced.';
    m.skills.push({ name: 'Writing' }, { name: 'Teaching' });
    m.references = [
      { name: 'Jordan Example, Head of Transport Planning', reference: 'Robin makes complicated data clear.\n\nTheir reports are the ones councillors actually read: short, sourced and honest about uncertainty.' },
      { name: 'Sam Sample, Director', reference: 'A careful analyst and a generous colleague.' },
    ];
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden';
    host.innerHTML = PCV.render.render(M.normalize(m));
    document.body.append(host);
    await document.fonts.ready;
    const PT = 0.75, cv = document.createElement('canvas').getContext('2d');
    const texts = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() && n.parentElement.closest('data,h2') === (el.closest('h2') || null) ? 1 : 2) }); const a = []; let n; while ((n = w.nextNode())) a.push(n); return a; };
    // baseline of the first / last line of el (a zero-size inline-block marker sits on the baseline), cap height and size of its font
    const line = (el, last) => {
      const ts = texts(el), n = last ? ts[ts.length - 1] : ts[0], mk = document.createElement('span');
      mk.style.cssText = 'display:inline-block;width:0;height:0';
      if (last) n.after(mk); else n.before(mk);
      const base = mk.getBoundingClientRect().bottom; mk.remove();
      const cs = getComputedStyle(n.parentElement), fs = parseFloat(cs.fontSize);
      // cap height measured at 100 px and scaled: canvas glyph bounds at small sizes come in whole pixels, rounded
      // differently from one machine to the next
      cv.font = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
      return { base, fs, cap: (cv.measureText('H').actualBoundingBoxAscent / 100) * fs };
    };
    const gap = (a, b) => { const x = line(a, true), y = line(b, false); return ((y.base - y.cap) - (x.base + 0.22 * x.fs)) * PT; };
    const sec = (k) => host.querySelector(`[data-section="${k}"]`);
    const refs = sec('references').querySelectorAll('.pcv-ref');
    const work = sec('work').querySelectorAll('.pcv-entry'), wp = work[0].querySelectorAll('.p-description > p');
    const edu = sec('education').querySelector('.pcv-entry');
    const para = {
      'work p→p': gap(wp[0], wp[1]), 'reference p→p': gap(refs[0].children[0], refs[0].children[1]),
      'reference text→attribution': gap(refs[0].children[1], refs[0].querySelector('footer')),
      'education text→grade': gap(edu.querySelector('.p-description > p:not(.pcv-meta)'), edu.querySelector('.pcv-meta')),
    };
    // a list directly after a paragraph is one more paragraph gap (as in the PDF); its items keep natural leading
    const wl = work[0].querySelector('.p-description > ul');
    if (wl && wl.previousElementSibling && wl.previousElementSibling.tagName === 'P') para['work p→list'] = gap(wl.previousElementSibling, wl);
    const rows = (k) => sec(k).querySelectorAll('.pcv-rows > li');
    const entry = {
      'work entries': gap(work[0], work[1]), 'references': gap(refs[0], refs[1]),
      'skill rows': gap(rows('skills')[0], rows('skills')[1]), 'language rows': gap(rows('languages')[0], rows('languages')[1]),
      'interest rows': gap(rows('interests')[0], rows('interests')[1]),
    };
    const secs = [...host.querySelectorAll('.pcv-section')], rule = { above: {}, below: {} };
    // rule centre → capitals below, as in the PDF (rules are drawn centred): the section rules (0.4 pt) and the accent rule under the name (0.8 pt)
    const cap0 = (s) => { const kids = [...s.children].filter((c) => c.tagName !== 'H2'); return Math.min(...[s.querySelector('h2'), kids[0]].map((el) => { const y = line(el, false); return y.base - y.cap; })); };
    const hd = host.querySelector('.pcv-header'), headRule = (cap0(secs[0]) - (hd.getBoundingClientRect().bottom - 0.4 / PT)) * PT;
    rule.belowC = {};
    secs.forEach((s, i) => {
      if (i) rule.belowC[s.dataset.section] = (cap0(s) - (s.getBoundingClientRect().top + 0.2 / PT)) * PT;
      const kids = [...s.children].filter((c) => c.tagName !== 'H2');
      if (i < secs.length - 1) { const x = line(kids[kids.length - 1], true); rule.above[s.dataset.section] = (secs[i + 1].getBoundingClientRect().top - (x.base + 0.22 * x.fs)) * PT; }
      if (i) {
        const top = Math.min(...[s.querySelector('h2'), kids[0]].map((el) => { const y = line(el, false); return y.base - y.cap; }));
        rule.below[s.dataset.section] = (top - s.getBoundingClientRect().top - parseFloat(getComputedStyle(s).borderTopWidth)) * PT;
      }
    });
    host.remove();
    return { para, entry, rule, headRule };
  });
  const spread = (o) => { const v = Object.values(o); return Math.max(...v) - Math.min(...v); };
  const fmt = (o) => Object.entries(o).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
  console.log('\n== hResume optical rhythm (pt)\n  paragraphs: ' + fmt(rhythm.para) + '\n  entries: ' + fmt(rhythm.entry) + '\n  above rules: ' + fmt(rhythm.rule.above) + '\n  below rules: ' + fmt(rhythm.rule.below) + '\n  from rule centres: ' + fmt(rhythm.rule.belowC) + ', header rule ' + rhythm.headRule.toFixed(2));
  check(Object.values(rhythm.para).every((v) => v > 6) && spread(rhythm.para) < 0.5, 'hResume: paragraph gaps (between paragraphs, before an attribution or a meta line) are real and the same everywhere: ' + fmt(rhythm.para));
  check(Object.values(rhythm.entry).every((v) => v > Math.max(...Object.values(rhythm.para)) + 2) && spread(rhythm.entry) < 0.75, 'hResume: the gap between entries (jobs, references, skill / language / interest rows) is the same everywhere, larger than a paragraph gap: ' + fmt(rhythm.entry));
  check(spread(rhythm.rule.above) < 0.5 && spread(rhythm.rule.below) < 0.5 && Object.keys(rhythm.rule.above).length > 8, 'hResume: every section rule has the same space above (from the last text, list or attribution) and below');
  check(Object.keys(rhythm.para).includes('work p→list'), 'hResume: the sample has a list directly after a paragraph (measured with the paragraph gaps, 8 pt like the PDF)');
  check(Object.values(rhythm.para).every((v) => Math.abs(v - 8) < 0.6), 'hResume: paragraph gaps, a list after a paragraph included, are the PDF\'s 8 pt: ' + fmt(rhythm.para));
  check(Math.abs(rhythm.headRule - 14) < 0.6, `hResume: accent rule under the name → first heading is the PDF's 14 pt (${rhythm.headRule.toFixed(2)})`);
  check(Object.values(rhythm.rule.belowC).every((v) => Math.abs(v - 11) < 0.8) && Object.values(rhythm.rule.above).every((v) => Math.abs(v - 8) < 0.6), 'hResume: section rules 8 pt under the text and 11 pt (from the rule centre) over the next capitals, as in the PDF: ' + fmt(rhythm.rule.belowC));
});

G('samples', async () => {
  // Validation of every generated file. In the browser (js/validate.js) always; with the reference validators when
  // configured (each optional, like PDFA_CHECK):
  //   JSONRESUME_VALIDATOR=<node_modules/resume-schema>   official JSON Resume validator (z-schema), schema v1.0.0
  //   HROPEN_SCHEMAS=<dir with Common/ and Recruiting/>    official HR Open 4.3 JSON schemas, via python3 -I tests/validators/hropen-check.py (needs jsonschema)
  //   EUROPASS_XSD=<dir with europass-candidate.xsd>       xmllint (libxml2) against the unofficial J0ker98 XSD
  //   VNU_JAR=<path to vnu.jar>                            W3C Nu HTML Checker (Java) for hresume.html
  // Where a reference validator runs, the in-browser verdict must agree with it.
  console.log('\n== validation');
  {
    const { spawnSync } = await import('node:child_process');
    const IDS = ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'];
    const FILES = await page.evaluate(() => Object.fromEntries(Object.values(window.PCV.formats).map((f) => [f.id, f.filename])));
    const cases = [];
    for (const s of ['en', 'ar', 'ja']) for (const id of IDS) cases.push({ id, name: `${s}/${FILES[id]}`, valid: true });
    cases.push({ id: 'europass', name: 'torture-europass.xml', valid: true }, { id: 'hropen', name: 'torture-hropen.json', valid: true });
    // Deliberately broken files, derived from the English sample: every validator must reject them.
    mkdirSync(join(out, 'invalid'), { recursive: true });
    const en = (id) => readFileSync(join(out, 'en', FILES[id]), 'utf8');
    const edit = (id, f) => { const j = JSON.parse(en(id)); f(j); return JSON.stringify(j, null, 2); };
    const broken = [
      ['jsonresume', 'resume.json', edit('jsonresume', (j) => { j.basics.name = 42; j.unknownTopLevel = true; }), 'a number as name and an unknown top-level key'],
      ['hropen', 'hr-open-candidate.json', edit('hropen', (j) => { j.profiles[0].employment = 'none'; j.person.communication.email[0].address = 5; }), 'employment not an array, e-mail not a string'],
      ['europass', 'europass-cv.xml', en('europass').replace('<hr:FamilyName', '<hr:Nickname>x</hr:Nickname><hr:FamilyName'), 'an element the XSD does not allow'],
      ['europass', 'europass-not-well-formed.xml', en('europass').replace('</CandidatePerson>', ''), 'not well-formed XML'],
      ['jsonld', 'schema-org-person.jsonld', edit('jsonld', (j) => { j.favouriteColour = 'teal'; j.knowsAbout[0]['@type'] = 'Skil'; j.worksFor[0].worksFor.birthDate = '1990'; }), 'an unknown property, an unknown type, a property outside its domain'],
      ['jsonld', 'jsonld-syntax.jsonld', edit('jsonld', (j) => { j['@context'] = [j['@context'][0], { name: { '@id': 'not an IRI' } }]; }), 'an invalid JSON-LD context'],
      ['hresume', 'hresume.html', en('hresume').replace('class="h-resume hresume ', 'class="'), 'no h-resume root (neither h-resume nor classic hresume)'],
      ['hresume', 'hresume-html-error.html', en('hresume').replace('<body>', '<body>\n<p id="a" id="b"><div></div>'), 'HTML errors (duplicate attribute, stray end tag)'],
    ];
    for (const [id, name, text, why] of broken) { writeFileSync(join(out, 'invalid', name), text); cases.push({ id, name: 'invalid/' + name, valid: false, why }); }
    for (const c of cases) c.text = readFileSync(join(out, c.name), 'utf8');
    const results = await page.evaluate((cases) => Promise.all(cases.map((c) => window.PCV.validate(c.id, c.text))), cases.map(({ id, text }) => ({ id, text })));
    const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
    const external = {
      jsonresume: process.env.JSONRESUME_VALIDATOR && ['resume-schema (official)', (f) => run(process.execPath, ['-e',
        `require(${JSON.stringify(resolve(process.env.JSONRESUME_VALIDATOR))}).validate(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')), (e, r) => { if (e) { console.log(JSON.stringify(e).slice(0, 400)); process.exit(1); } process.exit(r.valid ? 0 : 1); })`, f])],
      hropen: process.env.HROPEN_SCHEMAS && ['python-jsonschema + official HR Open 4.3 schemas', (f) => run('python3', ['-I', join(root, 'tests/validators/hropen-check.py'), process.env.HROPEN_SCHEMAS, f])],
      europass: process.env.EUROPASS_XSD && ['xmllint + J0ker98 XSD', (f) => run('xmllint', ['--noout', '--nonet', '--schema', join(process.env.EUROPASS_XSD, 'europass-candidate.xsd'), f])],
      hresume: process.env.VNU_JAR && ['W3C Nu HTML Checker', (f) => run('java', ['-jar', process.env.VNU_JAR, '--errors-only', f])],
    };
    // vnu only judges HTML syntax: a well-formed page without microformats is valid HTML.
    const vnuJudges = (c) => c.valid || /HTML errors/.test(c.why);
    // Known limitation the app warns about: JSON Resume v1.0.0 wants full dates (YYYY-MM-DD) on certificates, and the
    // samples have year-month ones. The validator must report exactly those, nothing else.
    const knownLimit = (c, r) => c.valid && c.id === 'jsonresume' && !r.ok && r.errors.every((e) => /^\/certificates\/\d+\/date: /.test(e));
    cases.forEach((c, i) => {
      const r = results[i];
      if (knownLimit(c, r)) Object.assign(c, { valid: false, why: 'only its partial certificate dates, which the app warns about' });
      check(r.ok === c.valid, `${c.name}: ${c.valid ? 'valid' : 'reported invalid'} in the browser (${r.validator})${c.valid ? '' : ' — ' + c.why}` + (r.ok === c.valid ? (r.ok ? '' : `: ${r.errors[0]}`) : `\n      ${r.errors.slice(0, 8).join('\n      ') || '(no errors reported)'}`));
      const ext = external[c.id];
      if (ext && (c.id !== 'hresume' || vnuJudges(c))) {
        const x = ext[1](join(out, c.name));
        const ok = x.status === 0;
        check(ok === r.ok && ok === c.valid, `${c.name}: ${ext[0]} says ${ok ? 'valid' : 'invalid'}, in-browser says ${r.ok ? 'valid' : 'invalid'}` + (ok === r.ok && ok === c.valid ? '' : '\n      ' + (x.stdout + x.stderr).replace(/Picked up [^\n]*\n/g, '').trim().slice(0, 1200)));
      }
    });
    const used = Object.entries(external).filter(([, v]) => v).map(([k, v]) => `${k}: ${v[0]}`);
    console.log('  reference validators: ' + (used.length ? used.join('; ') : 'none configured (set JSONRESUME_VALIDATOR, HROPEN_SCHEMAS, EUROPASS_XSD, VNU_JAR)'));
  }
});

G('ui', async () => {
  // the files this group imports, made here (as the samples group makes them: the app's own exports)
  const uiIn = join(out, 'ui-in'); mkdirSync(uiIn, { recursive: true });
  for (const [name, b64] of await page.evaluate(async () => {
    const { PCV } = window, U = PCV.util, en = PCV.model.sample('en'), ja = PCV.model.sample('ja');
    const b = (bytes) => { let s = ''; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); };
    return [['en-resume.json', b(U.enc(PCV.formats.jsonresume.export(en)))], ['en-europass-cv.xml', b(U.enc(PCV.formats.europass.export(en)))], ['ja-resume.pdf', b((await PCV.pdf.build(ja)).bytes)]];
  })) writeFileSync(join(uiIn, name), Buffer.from(b64, 'base64'));
  // UI interactions
  console.log('\n== UI');
  page.on('dialog', (d) => d.accept());
  const editing = () => page.locator('#editing-title').textContent(); // (its prefix and the title are flex items: innerText would put a line break between them)
  /** Answers the app's question dialog (dialog.ask) with the button labelled `label`. */
  const answer = async (label) => {
    await page.locator('dialog.ask[open]').waitFor({ timeout: 10000 });
    await page.click(`dialog.ask[open] button:text-is("${label}")`);
    await page.waitForTimeout(150);
  };
  const asking = async () => (await page.locator('dialog.ask[open]').count()) > 0;
  const cvsNow = () => page.evaluate(() => ({ active: window.PCV.app.activeCv, list: window.PCV.app.doc.meta.polyglotcv.cvs.map((c) => c.id + ':' + c.title), master: JSON.stringify(window.PCV.cvs.materialize(window.PCV.app.doc, null)) }));
  const menuItem = (menu, label) => page.click(`${menu} [role^=menuitem]:has-text("${label}")`);
  await page.evaluate(() => { localStorage.clear(); window.PCV.app.doc = window.PCV.model.sample('en'); });
  check(await editing() === 'Editing: Master CV', 'the bar says what is being edited: ' + await editing());
  check(await page.locator('#new, #sample, [data-side]').count() === 0, 'no New / Samples / settings and JSON tabs in the old places');
  // the form, rendered from the field registry
  {
    const groups = await page.locator('#editor > details.group').evaluateAll((els) => els.map((e) => e.dataset.group));
    const order = await page.evaluate(() => window.PCV.app.doc.meta.polyglotcv.order.filter((k) => k !== 'summary').map((k) => 'section:' + k));
    check(JSON.stringify(groups) === JSON.stringify(['you', 'contact', 'where', 'personal', 'summary', ...order]), 'form groups in print order: ' + groups.join(', '));
    check(await page.locator('#f-basics-nameReading').count() === 0, 'master view without CVs: no ◇ reading field');
    // family name: a radio list of the name's splits (a Japanese master meanwhile: the Preview typesets this name with the
    // fonts of the test set, not a Chinese font chosen for Han text in an English document)
    const enName = await page.evaluate(() => { const a = window.PCV.app; a.doc.meta.polyglotcv.locale = 'ja-JP'; a.refresh(); return a.doc.basics.name; });
    await page.fill('#f-basics-name', '佐藤 花子');
    await page.check('#editor .splits label:has-text("Family: 佐藤 · Given: 花子") input');
    const parts = await page.evaluate(() => { const b = window.PCV.cvs.materialize(window.PCV.app.doc, null).basics; return [b.familyName, b.givenName]; });
    check(parts.join('|') === '佐藤|花子', 'choosing “Family: 佐藤 · Given: 花子” stores those parts: ' + parts.join(' / '));
    await page.fill('#f-basics-name', '佐藤 花');
    const custom = page.locator('#editor .splits input[value=custom]');
    check(await custom.count() === 1 && await custom.isChecked() && /佐藤/.test(await page.locator('#editor .splits label:has(input[value=custom])').innerText()),
      'a split that no longer fits the name is shown as custom, with its parts');
    await page.click('#editor .splits button:text-is("Clear choice")');
    check(await page.evaluate(() => { const b = window.PCV.app.doc.basics; const ns = window.PCV.app.doc.meta.polyglotcv.nameSplit; return !b.givenName && !b.familyName && !(ns && ns.name); }), 'Clear choice removes the parts');
    await page.evaluate((n) => { const a = window.PCV.app; a.doc.basics.name = n; a.doc.meta.polyglotcv.locale = 'en-GB'; a.refresh(); }, enName);
    // phone: country prefix in an empty field, national numbers rewritten on leaving it
    await page.evaluate(() => { const a = window.PCV.app; a.doc.basics.phone = ''; a.refresh(); });
    check(await page.inputValue('#f-basics-phone') === '+44 ' && await page.evaluate(() => window.PCV.app.doc.basics.phone === ''), 'empty phone + country GB shows “+44 ” (nothing stored)');
    await page.fill('#f-basics-phone', '07700 900123');
    await page.locator('#f-basics-phone').blur();
    check(await page.inputValue('#f-basics-phone') === '+44 7700 900123' && await page.evaluate(() => window.PCV.app.doc.basics.phone) === '+44 7700 900123', 'a national number is rewritten in international form on blur: ' + await page.inputValue('#f-basics-phone'));
    // address: "Printed as" shows a city typed twice once
    await page.fill('#f-basics-location-address', '12 Example Wharf\nBristol');
    await page.fill('#f-basics-location-city', 'Bristol');
    const printed = await page.locator('#editor .printed-as').innerText();
    check((printed.match(/Bristol/g) || []).length === 1, 'Printed as shows the city once: ' + printed);
    await page.fill('#f-basics-location-address', '12 Example Wharf');
    // focus survives a structural re-render
    const w0 = await page.evaluate(() => window.PCV.app.doc.work[0].id);
    await page.locator(`#editor [data-path="work[${w0}]"] > summary`).click();
    await page.locator(`#editor [data-path="work[${w0}]"] button:text-is("+ Add highlight")`).click();
    const nh = await page.evaluate(() => { const w = window.PCV.app.doc.work[0]; return { id: w._ids.highlights.at(-1), n: w.highlights.length, ids: w._ids.highlights.length }; });
    check(await page.evaluate(() => document.activeElement.id) === `f-work-${w0}-highlights-${nh.id}` && nh.n === nh.ids, 'Add highlight focuses the new highlight (ids in step)');
    await page.keyboard.type('Bridge No. 7');
    check(await page.evaluate(() => window.PCV.app.doc.work[0].highlights.at(-1)) === 'Bridge No. 7', 'typing goes into the new highlight');
    await page.click(`#w-f-work-${w0}-highlights-${nh.id} button[aria-label^=Remove]`);
    const after = await page.evaluate(() => { const w = window.PCV.app.doc.work[0]; return { n: w.highlights.length, ids: w._ids.highlights }; });
    check(after.n === nh.n - 1 && after.ids.length === after.n && !after.ids.includes(nh.id), 'removing a highlight removes its id with it');
    await page.focus('#f-basics-summary');
    await page.evaluate(() => { const t = document.querySelector('#f-basics-summary'); t.setSelectionRange(5, 5); window.PCV.app.refresh(); });
    check(await page.evaluate(() => document.activeElement.id === 'f-basics-summary' && document.activeElement.selectionStart === 5), 'focus and caret stay in the field after a re-render');
  }
  // field guidance and format warnings where their data came from
  {
    const tip = page.locator('#w-f-basics-phone button.tip'), hid = await tip.getAttribute('aria-controls');
    await tip.focus(); await page.keyboard.press('Enter');
    const kb = await page.evaluate((hid) => { const x = document.getElementById(hid); return { open: !!x && !x.hidden && x.offsetHeight > 0, exp: document.querySelector('#w-f-basics-phone button.tip').getAttribute('aria-expanded'), desc: (document.querySelector('#f-basics-phone').getAttribute('aria-describedby') || '').split(' ').includes(hid) }; }, hid);
    await page.keyboard.press('Escape');
    const shut = await page.evaluate((hid) => document.getElementById(hid).hidden && document.querySelector('#w-f-basics-phone button.tip').getAttribute('aria-expanded') === 'false', hid);
    check(kb.open && kb.exp === 'true' && kb.desc && shut, 'a field’s hint: Enter on its (i) opens it, Escape closes it; the field is described by it (aria-describedby): ' + JSON.stringify(kb));
    check(await page.getAttribute('#f-basics-phone', 'placeholder') === '+44 20 7946 0000' && /^\d{4}(-\d{2})?$/.test(await page.locator('#editor input[id$="-startDate"]').first().getAttribute('placeholder')), 'placeholders show the expected form (phone, dates)');
    await page.evaluate(() => { const a = window.PCV.app; a.doc.basics.pronouns = ''; a.doc.projects = [{ name: 'Bridge sketchbook' }]; a.refresh(); }); // a project: HR Open warns, about no single field
    check(await page.locator('#n-f-basics-pronouns .field-note').count() === 0, 'no pronouns, no note');
    await page.evaluate(() => document.querySelectorAll('#toasts > *').forEach((t) => { t.dataset.before = '1'; })); // (only toasts typing brings count)
    await page.focus('#f-basics-pronouns');
    await page.keyboard.type('they/them');
    await page.waitForFunction(() => document.querySelector('#n-f-basics-pronouns .field-note'), null, { timeout: 3000 }).catch(() => {});
    const inl = await page.evaluate(() => { const n = document.querySelector('#n-f-basics-pronouns .field-note'); return { text: n && n.textContent, icon: !!(n && n.querySelector('.note-icon') && n.querySelector('.note-icon').textContent.trim()), focus: document.activeElement.id, caret: document.activeElement.selectionStart, toasts: document.querySelectorAll('#toasts > :not([data-before])').length, alert: !!document.querySelector('#editor [role=alert]'), desc: (document.querySelector('#f-basics-pronouns').getAttribute('aria-describedby') || '').includes(n && n.id) }; });
    check(/Europass/.test(inl.text || '') && /pronouns/.test(inl.text || '') && inl.icon && inl.desc && inl.focus === 'f-basics-pronouns' && inl.caret === 9 && inl.toasts === 0 && !inl.alert,
      'pronouns set: the Europass warning shows under the pronouns field (icon + text), focus and caret stay, no toast or alert: ' + JSON.stringify(inl));
    await page.evaluate(() => { document.querySelector('#warnings details').open = true; document.querySelector('#g-you').open = false; document.activeElement.blur(); });
    const list = await page.evaluate(() => [...document.querySelectorAll('#warnings li')].map((li) => ({ text: li.textContent, go: li.querySelector('button.go-field') && li.querySelector('button.go-field').dataset.path })));
    const unbound = list.find((x) => /HR Open 4\.3 has no property/.test(x.text));
    check(!!unbound && !unbound.go && !/HR Open 4\.3 has no property/.test(await page.locator('#editor').innerText()), 'a warning without a single field is only in the general list');
    check(list.some((x) => /pronouns/.test(x.text) && x.go === 'basics.pronouns'), 'the general list links the pronouns warning to its field');
    await page.click('#warnings button.go-field[data-path="basics.pronouns"]');
    check(await page.evaluate(() => document.activeElement.id === 'f-basics-pronouns' && document.querySelector('#g-you').open), 'its link opens the collapsed group and focuses the field');
    // a phone field that is not exactly one phone number: no tap-to-call link, and a note on the field says so
    const phoneNote = await page.evaluate(async () => {
      const a = window.PCV.app, old = a.doc.basics.phone;
      a.doc.basics.phone = 'Tel 5550101 / Fax 5550102'; a.refresh();
      await new Promise((r) => setTimeout(r, 300));
      const mine = () => [...document.querySelectorAll('[data-path="basics.phone"] .field-note')].map((n) => n.textContent).filter((t) => /tap-to-call/.test(t));
      const text = mine().join(' | ');
      a.doc.basics.phone = old; a.refresh();
      await new Promise((r) => setTimeout(r, 300));
      return { text, after: mine().length > 0 };
    });
    check(/one phone number/.test(phoneNote.text) && /tap-to-call/.test(phoneNote.text) && !phoneNote.after, 'a phone field holding labels and two numbers: a note under it says only one number becomes a tap-to-call link; gone once it is one number: ' + phoneNote.text);
    // warnings follow the active CV and its layout
    const fed = await page.evaluate(() => {
      const { PCV } = window, a = PCV.app, id = PCV.cvs.createCV(a.doc, { layout: 'us-federal', locale: 'en-US' });
      const w = a.doc.work.find((x) => x.name);
      delete w.hoursPerWeek; a.switchTo(id);
      return { id, w: w.id };
    });
    const fedNote = () => page.evaluate((w) => { const n = document.querySelector(`#n-f-work-${w}-hoursPerWeek .field-note`); return n ? n.textContent : ''; }, fed.w);
    check(/hours per week/.test(await fedNote()), 'switching to a US federal CV shows its missing hours per week under that job’s field: ' + await fedNote());
    await page.evaluate(() => window.PCV.app.switchTo(null));
    check(!(await fedNote()) && await page.locator('#editor .field-note', { hasText: 'hours per week' }).count() === 0, 'back in the master (default layout): that warning is gone');
    await page.evaluate((id) => { const a = window.PCV.app; window.PCV.cvs.deleteCV(a.doc, id); a.switchTo(null); }, fed.id);
  }
  // PDF warnings: on the entry/field they come from, and only while they describe the active CV as it is now
  {
    const listText = () => page.evaluate(() => (document.querySelector('#warnings') || {}).textContent || '');
    // 履歴書: too many history rows → the first overflowing entry; a too long 志望の動機 → its field
    const jp = await page.evaluate(async () => {
      const { PCV } = window, a = PCV.app;
      a.doc = { basics: { name: '山田 花子' }, work: Array.from({ length: 20 }, (_, i) => ({ name: 'Example Co ' + (10 + i), startDate: String(2000 + i) + '-04', endDate: String(2000 + i) + '-12' })), meta: { polyglotcv: { locale: 'ja-JP' } } };
      const id = PCV.cvs.createCV(a.doc, { layout: 'jp-rirekisho', locale: 'ja-JP' });
      a.doc.meta.polyglotcv.cvs.find((c) => c.id === id).application = { motivation: '志望動機の文章です。'.repeat(150) };
      a.switchTo(id);
      const res = await a.makePDF({ compress: 'fast' });
      return { first: a.doc.work[10].id, warnings: res.warnings };
    });
    await page.waitForTimeout(200);
    const jpNotes = await page.evaluate((w) => ({ entry: (document.querySelector(`#n-e-${w} .field-note`) || {}).textContent || '', other: [...document.querySelectorAll('#editor details.item .field-notes > .field-note')].length, mot: (document.querySelector('#n-f-basics-application-motivation .field-note') || {}).textContent || '' }), jp.first);
    check(/履歴書/.test(jpNotes.entry) && /学歴・職歴/.test(jpNotes.entry) && jpNotes.other === 1, '履歴書: rows that do not fit are noted on the first overflowing entry: ' + JSON.stringify(jpNotes) + ' ' + JSON.stringify(jp.warnings));
    check(/志望の動機/.test(jpNotes.mot), '履歴書: a 志望の動機 that does not fit is noted on its field: ' + jpNotes.mot);
    // a fixed problem disappears: no stale PDF copy of a warning the content no longer causes
    const fed = await page.evaluate(async () => {
      const { PCV } = window, a = PCV.app;
      a.doc = PCV.model.sample('en');
      const id = PCV.cvs.createCV(a.doc, { layout: 'us-federal', locale: 'en-US' });
      a.doc.work.forEach((x) => { x.hoursPerWeek = 40; });
      const w = a.doc.work.find((x) => x.name); delete w.hoursPerWeek;
      a.switchTo(id);
      await a.makePDF({ compress: 'fast' });
      return w.id;
    });
    await page.waitForTimeout(200);
    const before = (await listText()).match(/hours per week/g) || [];
    await page.evaluate((w) => { const d = document.querySelector(`#e-${w}`); d.open = true; }, fed);
    await page.fill(`#f-work-${fed}-hoursPerWeek`, '40');
    await page.waitForTimeout(400);
    check(before.length === 1 && !/hours per week/.test(await listText()) && await page.locator('#editor .field-note', { hasText: 'hours per week' }).count() === 0, `fixing the hours removes the warning everywhere (before: ${before.length} in the list)`);
    // a photo that could not be loaded: the note goes when the photo is removed
    await page.evaluate(async () => { const a = window.PCV.app; a.switchTo(null); a.doc.basics.image = 'data:image/png;base64,AAAA'; a.refresh(); await a.makePDF({ compress: 'fast' }); });
    await page.waitForTimeout(200);
    const photoBefore = await page.locator('#n-f-basics-image .field-note').count();
    await page.click('#w-f-basics-image button:text-is("Remove")');
    await page.waitForTimeout(400);
    check(photoBefore === 1 && await page.locator('#n-f-basics-image .field-note').count() === 0 && !/photo could not be loaded/.test(await listText()), `removing a photo that could not be loaded removes its note (before: ${photoBefore})`);
    // exporting a PDF in another layout adds nothing to the active CV's warnings
    await page.evaluate(async () => { const a = window.PCV.app; delete a.doc.work.find((x) => x.name).hoursPerWeek; a.refresh(); await a.makePDF({ compress: 'fast', layout: 'us-federal' }); });
    await page.waitForTimeout(200);
    check(!/US federal resume/.test(await listText()), 'a PDF exported in another layout does not add that layout’s warnings to the active CV');
    await page.evaluate(() => { window.PCV.app.doc = window.PCV.model.sample('en'); });
  }
  // tailoring, review and translation in the form (a CV view)
  {
    const cvPdf = async (name) => {
      const bytes = await page.evaluate(async () => Array.from((await window.PCV.app.makePDF({ compress: 'fast' })).bytes));
      writeFileSync(join(out, name), Buffer.from(bytes));
      return readings(join(out, name));
    };
    const count = () => page.evaluate(() => { const b = document.querySelector('#switcher-count'); return b.hidden ? 0 : parseInt(b.textContent, 10); });
    const t9 = await page.evaluate(() => {
      const { PCV } = window, a = PCV.app;
      a.doc = PCV.model.sample('en');
      const id = PCV.cvs.createCV(a.doc, { layout: 'default', locale: a.doc.meta.polyglotcv.locale, applyingTo: 'Tailor Co' });
      a.switchTo(id);
      const w = a.doc.work[0];
      return { id, summary: a.doc.basics.summary, w: w.id, h: w._ids.highlights[0], bullet: w.highlights[0] };
    });
    const head = (t) => squash(t).slice(0, 30);
    const tailorShown = () => page.locator('#w-f-basics-summary .cv-reveal').evaluate((e) => getComputedStyle(e).opacity === '1');
    const hiddenAtRest = !(await tailorShown());
    await page.focus('#f-basics-summary');
    const shownOnFocus = await tailorShown();
    await page.keyboard.press('Tab');
    const next = await page.evaluate(() => document.activeElement.className + ' | ' + document.activeElement.textContent);
    check(hiddenAtRest && shownOnFocus && /tailor/.test(next) && /only this CV/.test(next), 'Tailor is shown while its field has focus, right after it in tab order, with its effect: ' + next);
    await page.keyboard.press('Enter');
    check(await page.evaluate(() => document.activeElement.id) === 'f-basics-summary' && /Edited for this CV/.test(await page.locator('#w-f-basics-summary').innerText()), 'Tailor for this CV: the field is marked “Edited for this CV” (text) and keeps focus');
    await page.fill('#f-basics-summary', 'Tailored for Tailor Co only.');
    await page.waitForTimeout(300);
    const cvText = await cvPdf('tailored.pdf');
    check(cvText.has(squash('Tailored for Tailor Co only.')) && cvText.lacks(head(t9.summary)) && cvText.has(head(t9.bullet)), `typing in a tailored summary changes the CV’s PDF text (${cvText.ids.join(', ')})`);
    await page.evaluate(() => window.PCV.app.switchTo(null));
    const masterPage = squash(await page.locator('#page').innerText());
    check(masterPage.includes(head(t9.summary)) && !masterPage.includes(squash('Tailored for Tailor Co')), 'the master preview is unchanged');
    await page.fill('#f-basics-summary', 'Master summary, edited later.');
    await page.waitForTimeout(400);
    check(await count() === 1, 'editing the master summary afterwards: the switcher shows 1 to review: ' + await count());
    await page.evaluate((id) => window.PCV.app.switchTo(id), t9.id);
    const panel = await page.locator('#w-f-basics-summary .stale').innerText().catch(() => '');
    check(squash(panel).includes(head(t9.summary)) && /Master summary, edited later\./.test(panel) && /Tailored for Tailor Co only\./.test(panel) && /Keep mine/.test(panel) && /Take master/.test(panel),
      'the CV shows master then / master now / yours with Keep mine and Take master');
    await page.click('#w-f-basics-summary .stale button.keep-mine');
    await page.waitForTimeout(400);
    check(await count() === 0 && await page.locator('#w-f-basics-summary .stale').count() === 0, 'Keep mine clears the badge');
    // unticking a highlight: gone from this CV's PDF only
    await page.click(`#sum-${t9.w}`);
    await page.uncheck(`#f-show-f-work-${t9.w}-highlights-${t9.h}`);
    await page.waitForTimeout(300);
    const cvText2 = await cvPdf('tailored-2.pdf');
    const inMaster = await page.evaluate((b) => window.PCV.cvs.materialize(window.PCV.app.doc, null).work[0].highlights.includes(b), t9.bullet);
    check(cvText2.lacks(head(t9.bullet)) && inMaster, 'unticking a highlight removes it from the CV’s PDF text only');
    // a new master job: "New — show here?" in the CV
    await page.evaluate(() => window.PCV.app.switchTo(null));
    await page.click('#add-work');
    await page.keyboard.type('Lighthouse keeper');
    await page.waitForTimeout(300);
    const nid = await page.evaluate(() => window.PCV.app.doc.work.at(-1).id);
    await page.evaluate((id) => window.PCV.app.switchTo(id), t9.id);
    await page.waitForTimeout(200);
    const sum = await page.locator(`#sum-${nid}`).innerText().catch(() => '');
    check(/Lighthouse keeper/.test(sum) && /New — show here\?/.test(sum) && await count() === 1, 'a new master job shows “New — show here?” in the CV (1 to review): ' + sum.replace(/\s+/g, ' '));
    await page.click(`#sum-${nid} button.yes`);
    await page.waitForTimeout(400);
    check(await count() === 0 && !/New — show here/.test(await page.locator(`#sum-${nid}`).innerText()) && await page.evaluate(() => document.activeElement.id) === `sum-${nid}`, 'Yes settles it (focus stays on the entry)');
    // a ja CV of an en master: the summary shows the master text greyed, with Translate
    const ja = await page.evaluate(() => { const { PCV } = window, a = PCV.app, id = PCV.cvs.createCV(a.doc, { layout: 'default', locale: 'ja' }); a.switchTo(id); return id; });
    await page.focus('#f-basics-summary');
    const jaSum = await page.evaluate(() => { const f = document.querySelector('#f-basics-summary'); return { ro: f.readOnly, value: f.value, text: document.querySelector('#w-f-basics-summary').innerText }; });
    check(jaSum.ro && jaSum.value === 'Master summary, edited later.' && /Not in Japanese yet/.test(jaSum.text) && await page.locator('#w-f-basics-summary button.translate').isVisible(), 'a ja CV of an en master shows the summary with Translate (master text, read only)');
    check(/every Japanese CV/.test(await page.locator('#w-f-basics-summary button.translate').innerText()), 'Translate says its effect (every Japanese CV)');
    await page.click('#w-f-basics-summary button.translate');
    await page.fill('#f-basics-summary', '日本語の要約。');
    await page.waitForTimeout(300);
    const tr = await page.evaluate((id) => ({ cv: window.PCV.cvs.materialize(window.PCV.app.doc, id).basics.summary, master: window.PCV.app.doc.basics.summary }), ja);
    check(tr.cv === '日本語の要約。' && tr.master === 'Master summary, edited later.', 'Translate: the text typed is the ja CV’s, the master keeps its own');
    // removing a bullet in a CV view: from the master (all CVs), asked first
    const seen = [], rec = (dl) => seen.push(dl.message());
    page.on('dialog', rec);
    const rm = await page.evaluate(() => { const w = window.PCV.app.doc.work[0]; document.querySelector('#e-' + w.id).open = true; return { w: w.id, h: w._ids.highlights.at(-1), n: w.highlights.length }; });
    const x = page.locator(`#w-f-work-${rm.w}-highlights-${rm.h} button.danger`);
    const xl = await x.getAttribute('aria-label');
    await x.click();
    await page.waitForTimeout(200);
    page.off('dialog', rec);
    const n2 = await page.evaluate(() => window.PCV.app.doc.work[0].highlights.length);
    check(/Remove from the master \(all CVs\)/.test(xl) && seen.length === 1 && /every CV/.test(seen[0]) && /Show in this CV/.test(seen[0]) && n2 === rm.n - 1, 'a bullet’s ✕ in a CV view is labelled “Remove from the master (all CVs)” and asks first: ' + seen.join(' | '));
    await page.evaluate(() => { window.PCV.app.doc = window.PCV.model.sample('en'); });
  }
  await page.fill('#f-basics-name', 'Ngũgĩ wa Thiong’o');
  await page.waitForTimeout(300);
  check((await page.locator('#page h1').innerText()) === 'Ngũgĩ wa Thiong’o', 'editing the name updates the preview');
  // the CV switcher: master, CVs, "New CV for an application…"
  await page.click('#switcher-btn');
  const sw0 = await page.locator('#switcher-menu [role^=menuitem]').allInnerTexts();
  check(sw0.length === 2 && /^Master CV/.test(sw0[0]) && sw0[1] === 'New CV for an application…', 'switcher lists the master and “New CV for an application…”: ' + sw0.join(' | '));
  await menuItem('#switcher-menu', 'New CV for an application…');
  const asked = await page.locator('#new-cv input, #new-cv select').evaluateAll((els) => els.map((e) => e.id));
  check(asked.join() === 'new-cv-layout,new-cv-locale,new-cv-applying,new-cv-title', 'New CV asks layout → language → Applying to → title: ' + asked.join(', '));
  await page.selectOption('#new-cv-layout', 'default');
  await page.fill('#new-cv-locale', 'fr');
  await page.fill('#new-cv-applying', 'Acme');
  await page.click('#new-cv button[value=create]');
  await page.locator('#new-cv').waitFor({ state: 'detached' });
  const cv1 = await page.evaluate(() => { const a = window.PCV.app, c = a.doc.meta.polyglotcv.cvs.find((x) => x.id === a.activeCv); return c && { id: c.id, title: c.title, layout: c.settings.layout, locale: c.settings.locale, applyingTo: c.applyingTo }; });
  check(!!cv1 && cv1.applyingTo === 'Acme' && cv1.locale === 'fr' && cv1.layout === 'default' && await editing() === 'Editing: ' + cv1.title && /Acme/.test(cv1.title), 'creating a CV switches to it: ' + await editing());
  check((await page.locator('#switcher-btn').innerText()).includes(cv1 && cv1.title), 'the switcher button shows the CV being viewed');
  await page.waitForFunction(() => document.querySelector('#page [data-section="work"] h2').textContent === 'Expérience professionnelle', null, { timeout: 3000 }).catch(() => {});
  check(await page.locator('#page [data-section="work"] h2').textContent() === 'Expérience professionnelle', 'a CV in French localizes the headings');
  check(/mars 2020/.test(await page.locator('#page').innerText()), 'dates follow the CV’s locale (mars 2020)');
  check((await page.locator('#page h1').innerText()) === 'Ngũgĩ wa Thiong’o', 'the CV prints the master’s text');
  // Export: a panel (non-modal dialog) with every package of the CV being viewed: Documents (PDF, Word, Markdown) with the
  // machine-readable data switch, Everything (ZIP), Data files (the five formats, closed at first); each with Download
  await page.click('#export-btn');
  check(await page.locator('#export-panel').isVisible() && await page.getAttribute('#export-btn', 'aria-expanded') === 'true' && await page.getAttribute('#export-btn', 'aria-haspopup') === 'dialog'
    && await page.getAttribute('#export-panel', 'role') === 'dialog' && /Export/.test(await page.locator('#export-panel').getAttribute('aria-labelledby').then((id) => page.locator('#' + id).innerText())), 'Export opens a labelled dialog (aria-expanded true)');
  const pkgNames = async (sel) => (await page.locator(sel + ' .pkg .pkg-name').allInnerTexts()).map((t) => t.replace(/\s*\.\w+$/, ''));
  check((await pkgNames('.export-docs')).join('|') === 'PDF|Word|Markdown' && (await pkgNames('.export-all')).join('|') === 'All files', 'Export panel: Documents PDF · Word · Markdown, Everything: All files (.zip)');
  check(await page.evaluate(() => document.activeElement.id === 'export-pdf'), 'the panel opens with Download PDF focused');
  check(await page.locator('#export-data').isHidden() && await page.getAttribute('#export-data-btn', 'aria-expanded') === 'false', 'Data files are closed at first');
  await page.click('#export-data-btn');
  const dataItems = await pkgNames('#export-data');
  const dataLabels = await page.evaluate(() => ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'].map((id) => (id === 'hresume' ? 'Web page (hResume)' : window.PCV.formats[id].label)));
  check(dataItems.join('|') === dataLabels.join('|') && await page.getAttribute('#export-data-btn', 'aria-expanded') === 'true', 'Data files ▸ ' + dataItems.join(', '));
  const rowsDl = await page.evaluate(() => [...document.querySelectorAll('#export-panel .pkg')].map((r) => [r.dataset.pkg, !!r.querySelector('.pkg-download'), (r.querySelector('.pkg-download') || {}).getAttribute && r.querySelector('.pkg-download').getAttribute('aria-label'), r.querySelectorAll('.pkg-share').length]));
  check(rowsDl.length === 9 && rowsDl.every((r) => r[1] && /^Download /.test(r[2])), 'every package has a Download button: ' + rowsDl.map((r) => r[2]).join(', '));
  check(rowsDl.every((r) => r[3] === 0), 'where nothing can be shared (no Web Share), no package offers Share');
  const sw = page.locator('#export-embed');
  check(await sw.getAttribute('role') === 'switch' && await sw.isChecked() && /Include machine-readable data/.test(await page.locator('label[for="export-embed"]').innerText()), 'the data switch: “Include machine-readable data”, a labelled switch, on by default');
  await page.click('#export-data-btn'); // (closed again for the next tests)
  await page.keyboard.press('Escape');
  check(await page.locator('#export-panel').isHidden() && await page.evaluate(() => document.activeElement.id === 'export-btn'), 'Escape closes the export panel and returns focus to Export');
  const hidden = await page.evaluate(() => {
    const { PCV } = window, d = PCV.app.doc, w = d.work[1];
    PCV.cvs.setShown(d, PCV.app.activeCv, w.id, false);
    PCV.cvs.setText(d, 'basics.summary', 'fr', 'Résumé en français.');
    PCV.app.refresh();
    return { name: w.name, total: d.work.length };
  });
  // (only the export counts: in a browser with a built-in PDF viewer, the Preview's own iframe could count as a download)
  const dl = page.waitForEvent('download', { predicate: (x) => x.suggestedFilename() !== 'download', timeout: SLOW });
  await page.click('#export-btn');
  await page.click('#export-pdf', { timeout: SLOW });
  const d = await dl;
  check(await page.locator('#export-panel').isHidden(), 'the export panel closes after Download');
  check(/\.pdf$/.test(d.suggestedFilename()) && !/-default/.test(d.suggestedFilename()), 'Export → PDF downloads ' + d.suggestedFilename());
  await d.saveAs(join(out, 'exported.pdf')); pdfaFiles.push(join(out, 'exported.pdf'));
  {
    const emb = await page.evaluate(async (bytes) => {
      const files = await window.PCV.pdf.extract(new Uint8Array(bytes));
      const f = files.find((x) => x.name === 'resume.json');
      return f && window.PCV.util.dec(f.data);
    }, Array.from(readFileSync(join(out, 'exported.pdf'))));
    const j = JSON.parse(emb || '{}'), keys = new Set();
    (function walk(o) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { keys.add(k); walk(v); } })(j);
    const s = (j.meta && j.meta.polyglotcv) || {};
    check(!!emb && !('cvs' in s) && !('i18n' in s) && !keys.has('id') && !keys.has('_ids'), 'the exported PDF’s resume.json holds no other CVs, no translations, no internal ids');
    check(!!emb && j.work.length === hidden.total - 1 && !j.work.some((w) => w.name === hidden.name), 'the exported PDF’s resume.json leaves out the entry hidden in this CV');
    check(!!emb && j.basics.summary === 'Résumé en français.' && s.locale === 'fr', 'the exported CV is in its own language');
  }
  {
    const dz = page.waitForEvent('download', { timeout: SLOW });
    await page.click('#export-btn');
    await page.click('#export-zip', { timeout: SLOW });
    const z = await dz; await z.saveAs(join(out, 'exported.zip'));
    const { spawnSync } = await import('node:child_process');
    const t = spawnSync('unzip', ['-t', join(out, 'exported.zip')], { encoding: 'utf8' });
    const l = spawnSync('unzip', ['-v', join(out, 'exported.zip')], { encoding: 'utf8' });
    check(t.status === 0 && /No errors/.test(t.stdout), 'Export → ZIP is valid for Info-ZIP unzip');
    check(/Defl:/.test(l.stdout) && /Polyglot CV \d/.test(l.stdout), 'ZIP entries are Deflate-compressed and the archive comment names the app version');
    check(/\.pdf\n/.test(l.stdout) && /\.docx\n/.test(l.stdout) && /\.md\n/.test(l.stdout) && ['resume.json', 'europass-cv.xml', 'hr-open-candidate.json', 'schema-org-person.jsonld', 'hresume.html'].every((n) => l.stdout.includes(n)), 'Everything (.zip) holds the PDF, the Word document, the Markdown file and the five data files');
  }
  {
    const dw = page.waitForEvent('download', { timeout: SLOW });
    await page.click('#export-btn');
    await page.click('#export-docx', { timeout: SLOW });
    const w = await dw; await w.saveAs(join(out, 'exported.docx')); docxFiles.push(join(out, 'exported.docx'));
    const emb = await page.evaluate(async (bytes) => {
      const r = await window.PCV.app.importFile('x.docx', new Uint8Array(bytes));
      return { summary: r.model.basics.summary, locale: r.model.meta.polyglotcv.locale, source: r.source };
    }, Array.from(readFileSync(join(out, 'exported.docx'))));
    check(/\.docx$/.test(w.suggestedFilename()) && emb.summary === 'Résumé en français.' && emb.locale === 'fr', `Export → Word (.docx) downloads ${w.suggestedFilename()}: the CV being viewed, read back from its Custom XML parts (${emb.source})`);
  }
  { // Markdown: the CV's text, then its data; read back losslessly
    const dm = page.waitForEvent('download', { timeout: SLOW });
    await page.click('#export-btn');
    await page.click('#export-md', { timeout: SLOW });
    const md = await dm; await md.saveAs(join(out, 'exported.md'));
    const text = readFileSync(join(out, 'exported.md'), 'utf8');
    const back = await page.evaluate(async (t) => { const r = await window.PCV.app.importText(t, 'x.md'); return { summary: r.model.basics.summary, locale: r.model.meta.polyglotcv.locale, source: r.source, notices: r.notices }; }, text);
    check(/\.md$/.test(md.suggestedFilename()) && /^# Ngũgĩ wa Thiong’o\n/.test(text) && /\n\[polyglot-cv:resume\.json\]: urn:polyglot-cv:resume\.json "JSON Resume [^"\n]*; application\/json; deflate\+base64,[A-Za-z0-9+/]+={0,2}"\n/.test(text) && !/```|<!--/.test(text) && back.summary === 'Résumé en français.' && back.locale === 'fr' && /Markdown/.test(back.source),
      `Export → Markdown downloads ${md.suggestedFilename()}: the CV first, its data at the end in link reference definitions, read back (${back.source}; ${back.notices.join(' ')})`);
  }
  const dataIds = ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'];
  for (let i = 0; i < 5; i++) { // Data files: each format on its own
    const dl2 = page.waitForEvent('download', { timeout: SLOW });
    await page.click('#export-btn');
    if (await page.locator('#export-data').isHidden()) await page.click('#export-data-btn');
    await page.click('#export-' + dataIds[i], { timeout: SLOW });
    const f = await dl2;
    check(f.suggestedFilename().endsWith(await page.evaluate((id) => window.PCV.formats[id].filename, dataIds[i])), 'Export → Data files → ' + dataItems[i] + ' downloads ' + f.suggestedFilename());
  }
  // keyboard: ArrowDown on Export opens the panel; arrows move through its controls; Space switches; Escape closes
  await page.focus('#export-btn'); await page.keyboard.press('ArrowDown');
  check(await page.evaluate(() => document.activeElement.id === 'export-pdf'), 'the export panel opens with the keyboard (focus on Download PDF)');
  await page.keyboard.press('ArrowDown');
  const second = await page.evaluate(() => document.activeElement.id);
  await page.keyboard.press('End');
  const last = await page.evaluate(() => document.activeElement.id);
  await page.keyboard.press('Home');
  const firstK = await page.evaluate(() => document.activeElement.getAttribute('aria-label'));
  check(second === 'export-docx' && /^export-/.test(last) && firstK === 'Close', `arrow keys, Home and End move through the panel (${second}, ${last}, ${firstK})`);
  await page.focus('#export-embed'); await page.keyboard.press('Space');
  const offState = await page.evaluate(() => ({ el: document.querySelector('#export-embed').checked, doc: window.PCV.app.doc.meta.polyglotcv.embedData, stored: JSON.parse(localStorage.getItem(window.PCV.cvs.STORAGE_KEY)).meta.polyglotcv.embedData, detail: document.querySelector('#export-d-pdf').textContent, focus: document.activeElement.id }));
  check(!offState.el && offState.doc === false && offState.stored === false && /no data inside/.test(offState.detail) && offState.focus === 'export-embed', 'Space on the switch turns the data off: kept with the document (saved in this browser), the rows say so, focus stays: ' + JSON.stringify(offState));
  await page.keyboard.press('Escape');
  check(await page.locator('#export-panel').isHidden(), 'Escape closes the export panel (keyboard)');
  { // without the data: PDF without attachments, DOCX without Custom XML parts, Markdown without its data; the ZIP keeps the data files
    const get = async (id) => { const w = page.waitForEvent('download', { timeout: SLOW }); await page.click('#export-btn'); await page.click('#export-' + id, { timeout: SLOW }); const f = await w; const p = join(out, 'nodata-' + f.suggestedFilename()); await f.saveAs(p); return p; };
    const pPdf = await get('pdf'), pDocx = await get('docx'), pMd = await get('md'), pZip = await get('zip');
    docxFiles.push(pDocx);
    const r = await page.evaluate(async ([a, b, c, z]) => {
      const { PCV } = window, U = PCV.util;
      const pdfFiles = await PCV.pdf.extract(new Uint8Array(a)), parts = (await U.unzip(new Uint8Array(b))).map((f) => f.name);
      const zip = await U.unzip(new Uint8Array(z)), inner = zip.find((f) => /\.pdf$/.test(f.name));
      const err = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
      return { pdf: pdfFiles.length, docx: parts.filter((n) => /^customXml\//.test(n)).length, md: (await PCV.markdown.extract(c)).length, mdFence: /```|<!--|polyglot-cv:/.test(c),
        zipNames: zip.map((f) => f.name), zipPdf: (await PCV.pdf.extract(inner.data)).length,
        errPdf: await err(() => PCV.app.importFile('x.pdf', new Uint8Array(a))), errDocx: await err(() => PCV.app.importFile('x.docx', new Uint8Array(b))), errMd: await err(() => PCV.app.importText(c, 'x.md')) };
    }, [Array.from(readFileSync(pPdf)), Array.from(readFileSync(pDocx)), readFileSync(pMd, 'utf8'), Array.from(readFileSync(pZip))]);
    check(r.pdf === 0 && r.docx === 0 && r.md === 0 && !r.mdFence, `with the switch off, Download PDF / Word / Markdown carry no data (PDF attachments ${r.pdf}, Custom XML parts ${r.docx}, Markdown data definitions ${r.md})`);
    check(r.zipPdf === 0 && ['resume.json', 'europass-cv.xml', 'hr-open-candidate.json', 'schema-org-person.jsonld', 'hresume.html'].every((n) => r.zipNames.includes(n)), 'with the switch off, the ZIP still holds the five data files on their own (its PDF has none inside): ' + r.zipNames.join(', '));
    check([r.errPdf, r.errDocx, r.errMd].every((e) => /carries no embedded resume data/.test(e)), 'importing a PDF, Word document or Markdown file made without the data says it carries none: ' + [r.errPdf, r.errDocx, r.errMd].join(' | '));
    await page.click('[data-tab="preview"]');
    await page.waitForFunction(() => /no data files embedded/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 60000 }).catch(() => {});
    check(/no data files embedded/.test(await page.locator('#pdf-status').innerText()), 'the Preview follows the choice: ' + await page.locator('#pdf-status').innerText());
  }
  // (read back as the app does when it starts; a reload is tested in a page of its own below)
  check(await page.evaluate(() => window.PCV.cvs.load().meta.polyglotcv.embedData === false), 'the choice is kept in this browser: the stored document says embedData false');
  await page.click('#export-btn');
  check(!await page.locator('#export-embed').isChecked(), 'the switch shows the choice when the panel opens again');
  await page.click('#export-embed');
  check(await page.evaluate(() => window.PCV.app.embed && !('embedData' in window.PCV.app.doc.meta.polyglotcv)), 'switching it on again removes the choice from the document (the default)');
  await page.keyboard.press('Escape');
  check((await page.locator('.tabs [role=tab]').allInnerTexts()).join('|') === 'Preview|Formats' && await page.locator('#print').count() === 0, 'preview tabs: Preview · Formats (no Print: the PDF covers it)');
  await page.click('[data-tab="preview"]');
  await page.waitForFunction(() => /5 data files embedded/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 30000 }).catch(() => {});
  check(/5 data files embedded/.test(await page.locator('#pdf-status').innerText()), 'Preview tab shows the PDF: ' + await page.locator('#pdf-status').innerText());
  check(await inked(page) && await page.locator('#pdf-view iframe').count() === 0, 'desktop: the Preview draws the PDF’s pages on canvases (PDF.js)');
  { // a rebuild keeps the place: scrolled to page 2, an edit leaves the view on page 2, with no blank page meanwhile
    const pages = await page.locator('#pdf-view .pdf-page').count();
    await page.evaluate(() => { const v = document.querySelector('#pdf-view'), p2 = v.querySelectorAll('.pdf-page')[1]; v.scrollTop = p2.offsetTop - 8; });
    await page.waitForTimeout(300); await inked(page);
    const at = () => page.evaluate(() => { const v = document.querySelector('#pdf-view'), r = v.getBoundingClientRect(), mid = r.top + r.height / 2; const i = [...v.querySelectorAll('.pdf-page')].findIndex((p) => { const b = p.getBoundingClientRect(); return b.top <= mid && b.bottom >= mid; }); return { top: v.scrollTop, page: i + 1 }; });
    const a0 = await at();
    await page.evaluate(() => { // any moment where a page in view has no drawing counts as a flash
      window.__blank = 0; const v = document.querySelector('#pdf-view');
      window.__mo = new MutationObserver(() => { const r = v.getBoundingClientRect(); v.querySelectorAll('.pdf-page').forEach((p) => { const b = p.getBoundingClientRect(); if (b.bottom > r.top && b.top < r.bottom && !p.querySelector('canvas')) window.__blank++; }); });
      window.__mo.observe(v, { childList: true, subtree: true });
    });
    const n0 = await built(page);
    const email0 = await page.inputValue('#f-basics-email');
    await page.fill('#f-basics-email', 'edited.' + email0);
    await page.waitForFunction((b) => window.PCV.app.previewPDF.n > b, n0, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const a1 = await at(), blank = await page.evaluate(() => { window.__mo.disconnect(); return window.__blank; });
    await page.fill('#f-basics-email', email0);
    check(pages >= 2 && a0.page === 2 && a1.page === 2 && Math.abs(a1.top - a0.top) <= 2 && blank === 0 && await built(page) > n0 && await inked(page), `a rebuild keeps the place: still on page 2 (scroll ${a0.top} → ${a1.top}), no blank page meanwhile (${blank})`);
  }
  { // the "This CV" panel: its settings drive the Preview
    check(await page.locator('#g-thiscv').count() === 1 && await page.locator('#g-thiscv > summary').innerText().then((t) => /This CV/.test(t)), 'a CV view has the "This CV" panel');
    check(await page.locator('#editor #g-thiscv').evaluate((el) => el === el.parentElement.lastElementChild || el.nextElementSibling.tagName === 'DATALIST'), 'the panel closes the form (spec item 8)');
    await page.click('#open-settings');
    check(await page.locator('#g-thiscv').evaluate((el) => el.open) && await page.evaluate(() => document.activeElement.id) === 'f-settings-layout', 'the "This CV" button opens the panel and focuses its first setting');
    const pdfNow = async (name, prev) => {
      await page.waitForFunction((b) => window.PCV.app.previewPDF.n !== b && /page/.test(document.querySelector('#pdf-status').textContent), prev, { timeout: 30000 }).catch(() => {});
      const bytes = await page.evaluate(() => Array.from(window.PCV.app.previewPDF.bytes));
      writeFileSync(join(out, name), Buffer.from(bytes));
      return readings(join(out, name));
    };
    const before = await built(page);
    await page.selectOption('#f-settings-layout', 'jp-rirekisho');
    check(await page.locator('#f-settings-calendar').count() === 1 && await page.locator('#f-settings-documentDate').count() === 1, 'choosing the 履歴書 layout shows its options (date, calendar)');
    check(await page.locator('#f-settings-paper').count() === 0 && await page.locator('#f-settings-jpOrder').count() === 0 && await page.locator('#f-settings-blind').count() === 0, 'paper (Default layout only) and the other forms’ options are absent for the 履歴書');
    check((await pdfNow('preview-rirekisho.pdf', before)).has(/履歴書/) && await page.evaluate(() => window.PCV.app.model.meta.polyglotcv.layout) === 'jp-rirekisho', 'the Preview follows the CV’s layout: 履歴書');
    await page.selectOption('#f-settings-layout', 'default');
    check(await page.locator('#f-settings-paper').count() === 1 && await page.locator('#f-settings-calendar').count() === 0, 'the Default layout shows paper and none of the 履歴書 options');
    const order = await page.evaluate(() => [...document.querySelectorAll('#g-thiscv [data-key]')].map((e) => e.dataset.key).join(' '));
    check(order === 'settings.layout settings.locale settings.paper settings.accent settings.primaryName settings.addressDetail settings.direction settings.headings', 'panel contents in the spec order: ' + order);
    // the address: full, then city and country only
    let h0 = await built(page);
    await page.evaluate(() => { const d = window.PCV.app.doc; d.basics.location = { address: '12 Example Wharf', city: 'Bristol', postalCode: 'BS1 1AA', countryCode: 'GB' }; window.PCV.app.refresh(); });
    const full = await pdfNow('addr-full.pdf', h0);
    check(full.has(/ExampleWharf/) && full.has(/Bristol/), 'full address: the street is printed');
    h0 = await built(page);
    await page.selectOption('#f-settings-addressDetail', 'cityCountry');
    const cc = await pdfNow('addr-city.pdf', h0);
    check(cc.lacks(/ExampleWharf/) && cc.lacks(/BS11AA/) && cc.has(/Bristol/), 'city and country: no street or postal code in the CV’s PDF');
    check(/Bristol/.test(await page.locator('.printed-as').innerText()) && !/Example Wharf/.test(await page.locator('.printed-as').innerText()), '"Printed as" follows the address detail');
    check(JSON.stringify(await page.evaluate(() => window.PCV.app.master.basics.location)) === JSON.stringify({ address: '12 Example Wharf', city: 'Bristol', postalCode: 'BS1 1AA', countryCode: 'GB' }), 'the master keeps the full address');
    await page.selectOption('#f-settings-addressDetail', 'full');
    // language: a code, its name, a refusal for what is not a code
    await page.fill('#f-settings-locale', 'portuguese'); await page.keyboard.press('Tab');
    check(/not a language code/.test(await page.locator('#f-settings-locale-err').innerText()) && await page.evaluate(() => window.PCV.app.model.meta.polyglotcv.locale) === 'fr', 'an unknown language code is refused, not guessed');
    await page.fill('#f-settings-locale', 'pt-br'); await page.keyboard.press('Tab');
    check(await page.evaluate(() => window.PCV.app.model.meta.polyglotcv.locale) === 'pt-BR' && /Portuguese/.test(await page.locator('#f-settings-locale-name').innerText()), 'a language code is canonicalised and shown with its name: ' + await page.locator('#f-settings-locale-name').innerText());
    await page.fill('#f-settings-locale', 'fr'); await page.keyboard.press('Tab');
    // advanced fold: direction and labels
    check(await page.locator('#g-thiscv-more').evaluate((el) => !el.open), 'direction and labels sit in a closed Advanced fold');
    await page.click('#g-thiscv-more > summary');
    await page.selectOption('#f-settings-direction', 'rtl');
    check(await page.evaluate(() => window.PCV.app.model.meta.polyglotcv.direction) === 'rtl', 'text direction is a CV setting');
    await page.selectOption('#f-settings-direction', 'auto');
    await page.fill('#f-settings-headings-present', 'jusqu’à ce jour');
    check(await page.evaluate(() => window.PCV.app.model.meta.polyglotcv.headings.present) === 'jusqu’à ce jour', 'labels are editable per CV');
    await page.fill('#f-settings-headings-present', '');
    // section order: Education above Experience in this CV only
    {
      const masterOrder = await page.evaluate(() => JSON.stringify(window.PCV.app.doc.meta.polyglotcv.order));
      await page.evaluate(() => { const d = window.PCV.app.doc; if (!(d.education || []).length) d.education = [{ institution: 'Example University', area: 'Civil Engineering', studyType: 'BSc', startDate: '2010', endDate: '2014' }]; window.PCV.app.refresh(); });
      if (!await page.locator('#g-section-education').evaluate((el) => el.open)) await page.click('#g-section-education > summary');
      check(await page.locator('#f-sec-up-education').evaluate((el) => el.offsetHeight >= 44 && el.offsetWidth >= 44), 'the move buttons are 44 px');
      const h1 = await built(page);
      await page.locator('#f-sec-up-education').click();
      check(await page.evaluate(() => document.activeElement.id) === 'f-sec-up-education' || await page.evaluate(() => document.activeElement.id) === 'f-sec-down-education', 'focus stays on the moved section’s button: ' + await page.evaluate(() => document.activeElement.id));
      const ord = await page.evaluate(() => { const a = window.PCV.app; const o = a.model.meta.polyglotcv.order; return [o.indexOf('education') < o.indexOf('work'), JSON.stringify(a.doc.meta.polyglotcv.order)]; });
      check(ord[0] && ord[1] === masterOrder, 'moving Education above Experience changes this CV’s order and not the master’s');
      const marks = await page.evaluate(() => { const m = window.PCV.app.model; return [m.education[0].institution, m.work[0].position]; });
      const E = marks[0].replace(/\s+/g, ''), X = marks[1].replace(/\s+/g, '');
      let t = [], prevN = h1;
      const inOrder = (rs) => rs.length > 0 && rs.every((x) => x.indexOf(E) >= 0 && x.indexOf(E) < x.indexOf(X));
      for (let k = 0; k < 4 && !inOrder(t); k++) { t = await pdfNow('order.pdf', prevN); prevN = await built(page); } // earlier rebuilds may still be landing
      check(inOrder(t), 'the PDF prints Education before Experience (every extractor): ' + marks.join(' / '));
      await page.locator('#f-sec-down-education').click();
      check(await page.evaluate(() => { const o = window.PCV.app.model.meta.polyglotcv.order; return o.indexOf('education') > o.indexOf('work'); }), 'Move down puts it back');
    }
    await page.evaluate(() => { const d = window.PCV.app.doc; delete d.basics.location; window.PCV.app.refresh(); });
    // primary name: the CV's own choice, and a split chosen here is this CV's own
    await page.evaluate(() => { const d = window.PCV.app.doc; d.basics.name = 'Ngũgĩ wa Thiong’o'; d.basics.altName = 'Ngugi Wa Thiongo'; window.PCV.app.refresh(); });
    await page.selectOption('#f-settings-primaryName', 'altName');
    await page.waitForFunction(() => document.querySelector('#page h1').textContent === 'Ngugi Wa Thiongo', null, { timeout: 3000 }).catch(() => {});
    check(await page.locator('#page h1').innerText() === 'Ngugi Wa Thiongo', 'the primary name “name in another script” is printed as the name');
    await page.locator('#f-thiscv-splits input[type=radio]').nth(2).check();
    const own = await page.evaluate(() => { const a = window.PCV.app, c = a.doc.meta.polyglotcv.cvs.find((x) => x.id === a.activeCv); return { cv: c.nameSplit, master: a.doc.meta.polyglotcv.nameSplit || null, parts: [a.model.basics.givenName, a.model.basics.familyName] }; });
    check(own.cv.altName && own.cv.altName.family && !own.master && own.parts[0] && own.parts[1], 'choosing a split in the panel gives this CV its own split (the master has none): ' + JSON.stringify(own));
    await page.locator('#f-thiscv-split-inherit').check();
    check(await page.evaluate(() => { const a = window.PCV.app; return !('altName' in a.doc.meta.polyglotcv.cvs.find((x) => x.id === a.activeCv).nameSplit); }), '“Same as the master’s choice” removes the CV’s own split');
    { // a stored split that no longer fits the name is shown, with its parts, and can be replaced
      await page.evaluate(() => { const a = window.PCV.app, c = a.doc.meta.polyglotcv.cvs.find((x) => x.id === a.activeCv); c.nameSplit = { altName: { family: 'Old', given: 'Name', side: 'end', at: 3 } }; a.refresh(); });
      const t = await page.locator('#f-thiscv-splits').innerText();
      check(await page.locator('#f-thiscv-split-custom').isChecked() && /Family: Old · Given: Name/.test(t) && /no longer matches/.test(t) && await page.locator('#f-thiscv-split-inherit').isChecked() === false, 'a stale split is shown as custom with its stored parts: ' + t.replace(/\s+/g, ' '));
      await page.locator('#f-thiscv-splits input[type=radio]').nth(2).check();
      check(await page.locator('#f-thiscv-split-custom').count() === 0, 're-picking replaces the stale split');
      await page.locator('#f-thiscv-split-inherit').check();
    }
    await page.selectOption('#f-settings-primaryName', 'name');
    // include switches share cv.include with the Sensitive group
    await page.evaluate(() => { const d = window.PCV.app.doc; d.basics.application = Object.assign(d.basics.application || {}, { veteranNumber: '12-345678' }); window.PCV.app.refresh(); });
    await page.selectOption('#f-settings-layout', 'kr-standard');
    await page.click('#g-sensitive > summary').catch(() => {});
    if (!await page.locator('#g-sensitive').evaluate((el) => el.open)) await page.click('#g-sensitive > summary');
    const sw = '#f-thiscv-include-veteranNumber', sw2 = '#f-include-veteranNumber';
    check(await page.locator(sw).count() === 1 && await page.locator(sw2).count() === 1 && !await page.locator(sw).isChecked() && !await page.locator(sw2).isChecked(), 'include switches for sensitive data: in the panel and in Sensitive, off by default');
    await page.locator(sw).check();
    check(await page.locator(sw2).isChecked() && await page.evaluate(() => { const a = window.PCV.app; return a.doc.meta.polyglotcv.cvs.find((x) => x.id === a.activeCv).include.veteranNumber === true && a.model.basics.application.veteranNumber === '12-345678'; }), 'the panel switch turns the Sensitive switch on and the CV prints it');
    await page.locator(sw2).uncheck();
    check(!await page.locator(sw).isChecked() && await page.evaluate(() => !('veteranNumber' in (window.PCV.app.model.basics.application || {}))), 'the Sensitive switch turns the panel switch off and the CV stops printing it');
    await page.selectOption('#f-settings-layout', 'default');
    await page.evaluate(() => { const d = window.PCV.app.doc; delete d.basics.application.veteranNumber; delete d.basics.altName; window.PCV.app.refresh(); });
  }
  // a 履歴書 CV: its PDF export uses that layout
  await page.click('#switcher-btn');
  await menuItem('#switcher-menu', 'New CV for an application…');
  await page.selectOption('#new-cv-layout', 'jp-rirekisho');
  await page.fill('#new-cv-locale', 'ja-JP');
  await page.fill('#new-cv-applying', 'Beta');
  await page.click('#new-cv button[value=create]');
  {
    const dl3 = page.waitForEvent('download', { timeout: SLOW });
    await page.click('#export-btn');
    await page.click('#export-pdf', { timeout: SLOW });
    const f3 = await dl3;
    check(/-jp-rirekisho\.pdf$/.test(f3.suggestedFilename()), 'Export → PDF of a 履歴書 CV downloads ' + f3.suggestedFilename());
    await f3.saveAs(join(out, 'exported-rirekisho.pdf')); pdfaFiles.push(join(out, 'exported-rirekisho.pdf'));
    check((await readings(join(out, 'exported-rirekisho.pdf'))).has(/履歴書/), 'the exported 履歴書 PDF uses that layout (every extractor)');
  }
  check(await page.locator('#f-basics-nameReading').count() === 1, 'a 履歴書 CV shows the ◇ reading field');
  await page.click('#switcher-btn');
  const sw1 = await page.locator('#switcher-menu [role^=menuitem]').allInnerTexts();
  const titles = (await cvsNow()).list.map((x) => x.slice(x.indexOf(':') + 1));
  check(/^Master CV/.test(sw1[0]) && titles.every((t, i) => sw1[i + 1].startsWith(t)) && sw1.includes('New CV for an application…'), 'switcher lists the master and both CVs: ' + sw1.join(' | '));
  // Duplicate / Rename / Delete (the CV being viewed)
  {
    const n0 = (await cvsNow()).list.length, title = await editing();
    await menuItem('#switcher-menu', 'Duplicate');
    const a = await cvsNow();
    // (the copy's title is written in the CV's language: “(copy)”, “（コピー）” …)
    const copied = 'Editing: ' + await page.evaluate((t) => { const d = window.PCV.app.doc, c = d.meta.polyglotcv.cvs.find((x) => x.title === t); return c ? window.PCV.ui.tIn(c.settings.locale, 'cv.copyTitle', { title: t }) : ''; }, title.replace(/^Editing: /, ''));
    check(a.list.length === n0 + 1 && await editing() === copied && copied.startsWith(title) && copied !== title, 'Duplicate makes a copy, titled in the CV’s language, and switches to it: ' + await editing());
    await page.click('#switcher-btn'); await menuItem('#switcher-menu', 'Rename…');
    await page.fill('#rename-cv-title', 'Gamma KK · 履歴書');
    await page.click('#rename-cv button[value=ok]');
    await page.locator('#rename-cv').waitFor({ state: 'detached' });
    check(await editing() === 'Editing: Gamma KK · 履歴書' && (await cvsNow()).list.some((x) => x.endsWith(':Gamma KK · 履歴書')), 'Rename renames the CV');
    const before = await cvsNow();
    await page.click('#switcher-btn'); await menuItem('#switcher-menu', 'Delete…');
    check(await asking() && /Delete/.test(await page.locator('dialog.ask[open]').innerText()), 'Delete asks for confirmation');
    await answer('Cancel');
    check((await cvsNow()).list.length === n0 + 1, 'cancelled: nothing deleted');
    await page.click('#switcher-btn'); await menuItem('#switcher-menu', 'Delete…');
    await answer('Delete');
    const after = await cvsNow();
    check(after.list.length === n0 && after.active === null && after.master === before.master && await editing() === 'Editing: Master CV', 'Delete removes the CV, shows the master and leaves it untouched');
    check(await page.locator('#open-settings').isHidden() && await page.locator('#g-thiscv').count() === 0, 'the master has no "This CV" panel');
    check(await page.locator('#f-meta-locale').count() === 1, 'the master view has a language control');
    const ml = await page.evaluate(() => window.PCV.app.doc.meta.polyglotcv.locale);
    await page.fill('#f-meta-locale', 'klingonish'); await page.keyboard.press('Tab');
    check(/not a language code/.test(await page.locator('#f-meta-locale-err').innerText()) && await page.evaluate(() => window.PCV.app.doc.meta.polyglotcv.locale) === ml, 'the master’s language: an unknown code is refused');
    await page.fill('#f-meta-locale', 'en-gb'); await page.keyboard.press('Tab');
    check(await page.evaluate(() => window.PCV.app.doc.meta.polyglotcv.locale) === 'en-GB' && /English/.test(await page.locator('#f-meta-locale-name').innerText()), 'the master’s language is set: a canonical code with its name');
    await page.fill('#f-meta-locale', ml); await page.keyboard.press('Tab');
  }
  // ⋯: Import, Back up everything, Samples, Edit source (JSON), Language (of the interface), About & agents
  await page.click('#more-btn');
  const more = await page.locator('#more-menu [role=menuitem] b').allInnerTexts();
  check(more.join('|') === 'Import…|Back up everything|Samples…|Edit source (JSON)|Language|About & agents', '⋯ menu: ' + more.join(' · '));
  const saved = await cvsNow();
  {
    const db = page.waitForEvent('download', { timeout: SLOW });
    await menuItem('#more-menu', 'Back up everything');
    const b = await db;
    await b.saveAs(join(out, 'backup.json'));
    const j = JSON.parse(readFileSync(join(out, 'backup.json'), 'utf8'));
    check(/^polyglot-cv-backup-\d{4}-\d{2}-\d{2}\.json$/.test(b.suggestedFilename()) && j.meta.polyglotcv.cvs.length === saved.list.length && !!j.meta.polyglotcv.i18n, 'Back up everything downloads the master with every CV and translation: ' + b.suggestedFilename());
  }
  // Samples: into a non-empty app only after "Replace everything"
  await page.click('#more-btn'); await menuItem('#more-menu', 'Samples…');
  await answer('Deutsch — German (Lebenslauf)');
  check(await asking() && /Replace everything/.test(await page.locator('dialog.ask[open]').innerText()), 'a sample asks “Replace everything?” when the app is not empty');
  await answer('Cancel');
  check(JSON.stringify(await cvsNow()) === JSON.stringify(saved), 'cancelled: nothing replaced');
  await page.click('#more-btn'); await menuItem('#more-menu', 'Samples…');
  await answer('Deutsch — German (Lebenslauf)');
  await answer('Replace everything');
  const de = await page.evaluate(() => ({ name: window.PCV.app.doc.basics.name, cvs: window.PCV.app.doc.meta.polyglotcv.cvs.length }));
  check(de.name === await page.evaluate(() => window.PCV.model.sample('de').basics.name) && de.cvs === 1, 'after Replace everything the sample is loaded (its layout as a CV)');
  // Back up → Import → Replace everything restores everything
  await page.setInputFiles('#import-input', join(out, 'backup.json'));
  await page.locator('dialog.ask[open]').waitFor({ timeout: 10000 });
  check(await asking() && /Replace everything/.test(await page.locator('dialog.ask[open]').innerText()), 'importing a backup asks “Replace everything?”');
  await answer('Replace everything');
  const restored = await cvsNow();
  check(JSON.stringify(restored.list) === JSON.stringify(saved.list) && restored.master === saved.master, `the backup restores the master and all ${saved.list.length} CVs`);
  // a single JSON file: three choices
  await page.setInputFiles('#import-input', join(uiIn, 'en-resume.json'));
  await page.locator('dialog.ask[open]').waitFor({ timeout: 10000 });
  const choices = await page.locator('dialog.ask[open] .ask-actions button').allInnerTexts();
  check(['Use as master (keep my CVs)', 'Add as a new CV', 'Replace everything'].every((c) => choices.includes(c)), 'importing one CV file offers: ' + choices.join(' / '));
  check(/Use as master: the file’s content replaces your master CV’s entries/.test(await page.locator('dialog.ask[open]').innerText()), 'the import dialog says what “Use as master” replaces (and what stays)');
  await answer('Add as a new CV');
  {
    const r = await cvsNow();
    check(r.list.length === saved.list.length + 1 && r.active && r.list.at(-1).startsWith(r.active + ':') && r.master === saved.master, '“Add as a new CV” adds one, shows it and leaves the master as it was');
    check((await page.locator('#page h1').innerText()) === 'Minh Khai Nguyễn', 'the new CV prints the imported file');
  }
  // Samples into an empty app: no question
  await page.evaluate(() => { window.PCV.app.doc = window.PCV.model.empty(); });
  await page.click('#more-btn'); await menuItem('#more-menu', 'Samples…');
  await answer('English (Vietnamese name, UK)');
  check(!(await asking()) && await page.evaluate(() => window.PCV.app.doc.basics.name) === 'Minh Khai Nguyễn', 'a sample loads into an empty app without asking');
  // A plain JSON Resume made elsewhere (no ids, no meta.polyglotcv) becomes a valid master (Review Focus 3)
  {
    const plain = { basics: { name: 'Plain Person', email: 'plain@example.org', location: { city: 'Leeds', countryCode: 'GB' } }, work: [{ name: 'Example Ltd', position: 'Clerk', startDate: '2020-01', highlights: ['Filed things', 'Answered letters'] }], skills: [{ name: 'Filing', keywords: ['paper'] }], languages: [{ language: 'English', fluency: 'Native speaker' }] };
    writeFileSync(join(out, 'plain.json'), JSON.stringify(plain));
    // a non-English master (de-DE) with CVs: a file that names no language must not make it English
    await page.evaluate(() => { const { PCV } = window; PCV.app.doc = PCV.model.sample('de'); PCV.cvs.createCV(PCV.app.doc, { layout: 'default', locale: 'de' }); PCV.app.refresh(); });
    await page.setInputFiles('#import-input', join(out, 'plain.json'));
    await answer('Use as master (keep my CVs)');
    const r = await page.evaluate(async () => {
      const { PCV } = window, d = PCV.app.doc, m = PCV.cvs.materialize(d, null);
      const v = await PCV.validate('jsonresume', PCV.formats.jsonresume.export(m));
      return { ids: d.work.every((w) => w.id) && d.skills.every((s) => s.id) && d.languages.every((l) => l.id) && d.work[0]._ids.highlights.length === 2, cvs: d.meta.polyglotcv.cvs.length, locale: d.meta.polyglotcv.locale, m, ok: v.ok, errors: v.errors };
    });
    const has = (a, b) => (b === null || typeof b !== 'object' ? a === b : !!a && Object.entries(b).every(([k, v]) => has(a[k], v)));
    check(r.ids && r.ok && has(r.m, plain) && r.cvs === 2, 'a plain JSON Resume becomes a valid master: every field kept, ids added, CVs kept' + (r.ok ? '' : ': ' + r.errors.join('; ')));
    check(r.locale === 'de-DE', 'Use as master keeps the master’s language when the file names none: ' + r.locale);
    await page.setInputFiles('#import-input', join(out, 'plain.json'));
    await answer('Add as a new CV');
    const added = await page.evaluate(() => { const a = window.PCV.app, c = a.doc.meta.polyglotcv.cvs.find((x) => x.id === a.activeCv); return { n: a.doc.meta.polyglotcv.cvs.length, locale: c && c.settings.locale, master: a.doc.meta.polyglotcv.locale }; });
    check(added.n === 3 && added.locale === 'de-DE' && added.master === 'de-DE', 'Add as a new CV takes the master’s language when the file names none: ' + added.locale);
  }
  // Edit source (JSON): the whole master file; nothing applies until Apply (final review I1)
  await page.click('#more-btn'); await menuItem('#more-menu', 'Edit source (JSON)');
  {
    const src = await page.locator('#json-edit').inputValue();
    check(src.includes('"basics"') && src.includes('"cvs"') && /"backup": 2/.test(src), 'Edit source (JSON) shows the master backup JSON, CVs included');
    await page.fill('#json-edit', '[]');
    await page.waitForTimeout(400);
    await page.click('#json-dialog button[value=apply]');
    check(await page.locator('#json-dialog').count() === 1 && /object/i.test(await page.locator('#json-status').innerText()) && await page.evaluate(() => window.PCV.app.doc.meta.polyglotcv.cvs.length === 3 && !!window.PCV.app.doc.basics.name),
      'Edit source: typing [] changes nothing, and Apply refuses it with an inline error');
    const j = JSON.parse(src); j.basics.label = 'Edited in source';
    await page.fill('#json-edit', JSON.stringify(j, null, 2));
    await page.waitForTimeout(400);
    check(await page.evaluate(() => window.PCV.app.doc.basics.label !== 'Edited in source'), 'Edit source: nothing applies while typing');
    await page.click('#json-dialog button[value=apply]');
    // the dialog node is removed in its async 'close' event, so wait for that instead of reading the DOM right after the click
    await page.waitForSelector('#json-dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
    check(await page.locator('#json-dialog').count() === 0 && await page.evaluate(() => window.PCV.app.doc.basics.label === 'Edited in source' && window.PCV.app.doc.meta.polyglotcv.cvs.length === 3), 'Edit source: Apply applies the edit to the master');
  }
  // exports from the master view follow the CV privacy rules: no sensitive disclosures, no unprinted ◇ data (final review C1)
  {
    const r = await page.evaluate(async () => {
      const a = window.PCV.app, keep = JSON.parse(JSON.stringify(a.doc)), act = a.activeCv;
      try {
        a.doc = window.PCV.model.sample('ko'); a.switchTo(null);
        a.doc.basics.application = Object.assign(a.doc.basics.application || {}, { veteranNumber: '12-345678', disability: { type: 'DISTYPE', degree: 'DISDEG', number: 'DISNUM' }, lowIncome: 'singleParent' });
        a.doc.basics.gender = 'GENDERX';
        a.refresh();
        const { bytes } = await a.makePDF({ compress: 'fast' });
        const files = await window.PCV.pdf.extract(bytes);
        const text = files.map((f) => new TextDecoder().decode(f.data)).join('\n');
        const secret = ['12-345678', 'DISTYPE', 'DISNUM', 'singleParent', 'GENDERX'];
        return { n: files.length, json: files.some((f) => f.name === 'resume.json'), leak: secret.filter((x) => text.includes(x)), backup: secret.every((x) => window.PCV.cvs.backup(a.doc).includes(x)) };
      } finally { a.doc = keep; a.switchTo(act); }
    });
    check(r.n === 5 && r.json && !r.leak.length && r.backup, 'master-view PDF: no sensitive or unprinted data in any embedded file (the backup keeps it)' + (r.leak.length ? ': ' + r.leak.join(', ') : ''));
  }
  await page.click('#more-btn'); await menuItem('#more-menu', 'About & agents');
  check(/llms\.txt/.test(await page.locator('dialog.ask[open]').innerHTML()), 'About & agents points agents to llms.txt');
  await answer('Close');
  await page.click('[data-tab="formats"]');
  await page.selectOption('#format-select', 'europass');
  check((await page.locator('#format-code').innerText()).includes('<Candidate'), 'Formats tab shows Europass XML');
  await page.waitForFunction(() => /^(ok|bad)$/.test(document.querySelector('#format-valid').dataset.state), null, { timeout: 10000 }).catch(() => {});
  check(/^✓ Valid — unofficial XSD \(J0ker98\)/.test(await page.locator('#format-valid').innerText()), 'Formats tab shows the validation result: ' + await page.locator('#format-valid').innerText());
  { // the web page is a format like the others; the PDF follows every edit even while Formats is open
    const opts = await page.locator('#format-select option').allInnerTexts();
    check(opts.some((o) => /^Web page \(hResume\)/.test(o)), 'Formats lists “Web page (hResume)”: ' + opts.join(' | '));
    await page.selectOption('#format-select', 'hresume');
    check(await page.locator('#page .pcv-resume').isVisible() && await page.locator('#format-code').isHidden(), 'Formats → Web page shows the page itself');
    await page.waitForFunction(() => /^(ok|bad)$/.test(document.querySelector('#format-valid').dataset.state), null, { timeout: 10000 }).catch(() => {});
    check(/^✓ Valid/.test(await page.locator('#format-valid').innerText()), 'Formats → Web page keeps its validation: ' + await page.locator('#format-valid').innerText());
    const n0 = await built(page);
    await page.fill('#f-basics-summary', 'Edited while the Formats tab is open.');
    const rebuilt = await page.waitForFunction((b) => window.PCV.app.previewPDF.n > b, n0, { timeout: 15000 }).then(() => true, () => false);
    check(rebuilt, 'an edit rebuilds the preview PDF while the Formats tab is open (PDF warnings stay current)');
    await page.waitForTimeout(1500);
    const n1 = await built(page);
    await page.evaluate(() => window.PCV.app.refresh());
    await page.waitForTimeout(1500);
    check(await built(page) === n1, 'unchanged content is not typeset again');
    await page.selectOption('#format-select', 'europass');
  }
  await page.setInputFiles('#import-input', join(uiIn, 'ja-resume.pdf'));
  await answer('Replace everything');
  await page.waitForFunction(() => document.querySelector('#page h1') && document.querySelector('#page h1').textContent === '佐藤 花子', null, { timeout: 10000 }).catch(() => {});
  check((await page.locator('#page h1').innerText()) === '佐藤 花子', 'Import of an exported PDF through the file picker restores the resume');
  await page.setInputFiles('#import-input', join(uiIn, 'en-europass-cv.xml'));
  await answer('Use as master (keep my CVs)');
  await page.waitForTimeout(500);
  check((await page.locator('#page h1').innerText()).includes('Minh Khai'), 'Import of Europass XML through the file picker');

  // UI screenshots
  await page.click('[data-tab="preview"]');
  await page.evaluate(() => { window.PCV.app.doc = window.PCV.model.sample('en'); });
  await page.waitForTimeout(500); await inked(page);
  await page.screenshot({ path: join(out, 'ui.png') });
  await page.click('[data-tab="formats"]');
  await page.selectOption('#format-select', 'hresume');
  await page.locator('#page .pcv-resume').screenshot({ path: join(out, 'page-en.png') });
  await page.evaluate(() => { window.PCV.app.doc = window.PCV.model.sample('ar'); });
  await page.locator('#page .pcv-resume').screenshot({ path: join(out, 'page-ar.png') });
});

G('phones', async () => {
  // Phones: one-row header, no horizontal overflow, sticky Edit | Preview bar at the bottom, the PDF drawn by PDF.js
  {
    const { devices } = createRequire(import.meta.url)('playwright');
    for (const dev of ['Pixel 7', 'iPhone 13']) {
      const ctx = await browser.newContext({ ...devices[dev] });
      await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
      const mp = await ctx.newPage();
      await mp.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html'))); await mp.waitForFunction(() => window.PCV && window.PCV.app);
      const fits = () => mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      const header = () => mp.evaluate(() => {
        const h = document.querySelector('header.bar'), mids = [...h.children].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; });
        return { w: innerWidth, h: Math.round(h.getBoundingClientRect().height), oneRow: Math.max(...mids) - Math.min(...mids) <= 4, fits: document.documentElement.scrollWidth <= innerWidth + 1 };
      });
      const h1 = await header();
      await mp.evaluate(() => { const { PCV } = window; PCV.app.switchTo(PCV.cvs.createCV(PCV.app.doc, { applyingTo: 'A very long company name that goes on and on GmbH & Co. KG' })); });
      const h2 = await header();
      check([h1, h2].every((x) => x.oneRow && x.fits && x.h < 64), `${dev}: the header is one row at ${h1.w} px (${h1.h} px high; ${h2.h} px with a long CV title)`);
      await mp.locator('#w-f-basics-email button.tip').tap();
      const tapped = await mp.evaluate(() => { const b = document.querySelector('#w-f-basics-email button.tip'), x = document.getElementById(b.getAttribute('aria-controls')), r = b.getBoundingClientRect(); return { open: b.getAttribute('aria-expanded') === 'true' && !x.hidden, w: r.width, h: r.height }; });
      check(tapped.open && tapped.w >= 44 && tapped.h >= 44, `${dev}: a tap opens a field’s hint (target ${tapped.w}×${tapped.h} px)`);
      const bottom = () => mp.evaluate(() => { const b = document.querySelector('.pane-switch'), r = b.getBoundingClientRect(); return Math.abs(r.bottom - innerHeight) <= 1 && r.height >= 44; });
      const editFits = await fits(), barAtBottom = await bottom();
      await mp.evaluate(() => window.scrollTo(0, 2000));
      const barStays = await bottom();
      await mp.click('.pane-switch [data-pane=preview]');
      const drawn = await inked(mp);
      const previewFits = await fits(), editorHidden = await mp.locator('#editor').isHidden();
      check(barAtBottom && barStays, `${dev}: the Edit | Preview bar sticks to the bottom`);
      const noOpen = await mp.locator('#pdf-open, #pdf-share, #pdf-actions, iframe').count() === 0;
      const fitsH = await mp.evaluate(() => { const v = document.querySelector('#pdf-view').getBoundingClientRect(), b = document.querySelector('.pane-switch').getBoundingClientRect(); return v.bottom <= b.top + 1 && v.height >= 300 && document.documentElement.scrollHeight <= innerHeight + 1; });
      check(fitsH, `${dev}: the viewer fills the screen down to the Edit | Preview bar (no page scroll)`);
      check(editFits && previewFits && editorHidden && drawn && noOpen, `${dev}: fits the screen; Edit/Preview switch; the Preview shows the PDF’s pages (canvas, no Open button)`);
      const sharp = await mp.evaluate(() => [...document.querySelectorAll('#pdf-view canvas')].filter((c) => c.width).every((c) => c.width >= c.getBoundingClientRect().width * devicePixelRatio * 0.95));
      check(sharp, `${dev}: pages are drawn at the device pixel ratio`);
      if (dev === 'Pixel 7') {
        await mp.screenshot({ path: join(out, 'ui-phone.png') });
        // pinch-zoom: the pages scale (CSS transform), not the whole app, and the point between the fingers stays put
        const box = await mp.locator('#pdf-view').boundingBox();
        const cx = box.x + box.width / 2, cy = box.y + Math.min(200, box.height / 2);
        const at = () => mp.evaluate(([x, y]) => { const v = document.querySelector('#pdf-view'), p = v.querySelector('.pdf-pages'), r = p.getBoundingClientRect(), z = r.width / p.offsetWidth; return { z, ux: (x - r.left) / z, uy: (y - r.top) / z, vv: visualViewport.scale, sl: v.scrollLeft }; }, [cx, cy]);
        const a0 = await at();
        const cdp = await ctx.newCDPSession(mp);
        await cdp.send('Input.synthesizePinchGesture', { x: cx, y: cy, scaleFactor: 2, gestureSourceType: 'touch', relativeSpeed: 300 });
        await mp.waitForTimeout(800);
        const a1 = await at();
        check(a1.z > 1.5 && a1.vv === 1 && a1.sl > 0 && Math.abs(a1.ux - a0.ux) < 25 && Math.abs(a1.uy - a0.uy) < 25, `${dev}: pinch zooms the pages (×${a1.z.toFixed(2)}), not the app, and keeps the point under the fingers (moved ${Math.round(a1.ux - a0.ux)}, ${Math.round(a1.uy - a0.uy)} px)`);
        const resharp = await mp.waitForFunction(() => [...document.querySelectorAll('#pdf-view canvas')].filter((c) => { const r = c.getBoundingClientRect(); return c.width && r.bottom > 0 && r.top < innerHeight; }).every((c) => c.width >= c.getBoundingClientRect().width * devicePixelRatio * 0.95), null, { timeout: 10000 }).then(() => true, () => false);
        check(resharp, `${dev}: after zooming, visible pages are redrawn sharp`);
        // a national layout previews as itself
        const n0 = await built(mp);
        await mp.evaluate(() => { const { PCV } = window, a = PCV.app; a.doc = PCV.model.sample('ja'); a.switchTo(PCV.cvs.createCV(a.doc, { layout: 'jp-rirekisho', locale: 'ja' })); });
        await mp.waitForFunction((b) => window.PCV.app.previewPDF.n > b && window.PCV.app.model.meta.polyglotcv.layout === 'jp-rirekisho', n0, { timeout: 60000 }).catch(() => {});
        const jp = await mp.evaluate(() => window.PCV.app.model.meta.polyglotcv.layout);
        await mp.waitForTimeout(300);
        check(jp === 'jp-rirekisho' && await inked(mp) && await mp.locator('#pdf-open').count() === 0, `${dev}: a 履歴書 CV previews as its PDF (canvas, no Open button)`);
        await mp.screenshot({ path: join(out, 'ui-phone-rirekisho.png') });
      }
      await ctx.close();
    }
  }
});

G('share', async () => {
  // Share (Web Share, where the device can share a package's file type): the export-quality file of the CV being viewed;
  // "Share text" for the text packages where only text can be shared; nothing where nothing can. And canvases even where
  // the browser has its own PDF viewer (it would jump back to page 1 on every rebuild).
  {
    /** A page whose navigator.canShare accepts files of these MIME types (and text when `text`); share() records what it gets. */
    const sharePage = async (types, text, prep) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addInitScript(([types, text]) => {
        try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ }
        Object.defineProperty(navigator, 'pdfViewerEnabled', { get: () => true });
        navigator.canShare = (d) => !!(d && (d.files ? d.files.every((f) => types.includes(f.type)) : text && typeof d.text === 'string'));
        navigator.share = async (d) => { if (window.__denyOnce) { window.__denyOnce = false; throw new DOMException('no user activation (test)', 'NotAllowedError'); } window.__shared = { title: d.title, text: d.text, files: d.files && await Promise.all(d.files.map(async (f) => ({ name: f.name, type: f.type, bytes: Array.from(new Uint8Array(await f.arrayBuffer())) }))) }; };
      }, [types, text]);
      const sp = await ctx.newPage();
      await sp.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html'))); await sp.waitForFunction(() => window.PCV && window.PCV.app);
      await sp.evaluate(() => window.PCV.markdown.ready);
      if (prep) await sp.evaluate(prep);
      await sp.click('#export-btn'); await sp.click('#export-data-btn');
      const shares = await sp.evaluate(() => [...document.querySelectorAll('#export-panel .pkg')].map((r) => [r.dataset.pkg, (r.querySelector('.pkg-share') || { textContent: '' }).textContent]).filter((x) => x[1]));
      return { ctx, sp, shares };
    };
    { // only PDF files
      const { ctx, sp, shares } = await sharePage(['application/pdf'], false);
      check(await inked(sp) && await sp.locator('#pdf-view iframe').count() === 0, 'with a built-in PDF viewer too, the Preview is drawn by PDF.js (keeps its place across rebuilds)');
      check(JSON.stringify(shares) === JSON.stringify([['pdf', 'Share']]), 'where only PDF files can be shared, only the PDF has Share: ' + JSON.stringify(shares));
      await sp.click('#export-share-pdf', { timeout: SLOW });
      const shared = await sp.waitForFunction(() => window.__shared, null, { timeout: SLOW }).then((h) => h.jsonValue(), () => null);
      const f = shared && shared.files && shared.files[0];
      if (f) writeFileSync(join(out, 'shared.pdf'), Buffer.from(f.bytes));
      const att = f && await sp.evaluate(async (b) => (await window.PCV.pdf.extract(new Uint8Array(b))).map((x) => x.name).join(), f.bytes);
      const exp = f && await sp.evaluate(async () => (await window.PCV.app.makePDF({ compress: 'max' })).bytes.length);
      check(!!f && shared.files.length === 1 && f.type === 'application/pdf' && /\.pdf$/.test(f.name) && /^%PDF/.test(Buffer.from(f.bytes.slice(0, 4)).toString()) && /resume\.json/.test(att) && Math.abs(f.bytes.length - exp) < 64,
        'Share PDF shares the exported PDF of the CV (max compression, data files embedded): ' + (f ? `${f.name}, ${f.bytes.length} B, ${att}` : 'nothing shared'));
      await ctx.close();
    }
    { // PDF, Word and ZIP files and text (as Android allows): the others share their text
      const { ctx, sp, shares } = await sharePage(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'], true);
      const want = [['pdf', 'Share'], ['docx', 'Share'], ['md', 'Share text'], ['zip', 'Share'], ['jsonresume', 'Share text'], ['europass', 'Share text'], ['hropen', 'Share text'], ['jsonld', 'Share text'], ['hresume', 'Share text']];
      check(JSON.stringify(shares) === JSON.stringify(want), 'Share appears exactly where the file type can be shared, “Share text” for text packages elsewhere: ' + shares.map((x) => x.join(': ')).join(', '));
      check(await sp.getAttribute('#export-share-md', 'aria-label') === 'Share Markdown as text', 'its accessible name says it shares text: ' + await sp.getAttribute('#export-share-md', 'aria-label'));
      await sp.click('#export-share-md', { timeout: SLOW });
      const shared = await sp.waitForFunction(() => window.__shared, null, { timeout: SLOW }).then((h) => h.jsonValue(), () => null);
      const mdOf = (t) => sp.evaluate(async (t) => { const { PCV } = window, back = await PCV.markdown.extract(t), file = PCV.app.makeMD().text, img = PCV.app.model.basics.image || '\u0000';
        return { size: PCV.util.enc(t).length, file: PCV.util.enc(file).length, files: back.length, hasImg: back.some((f) => f.data.includes(img)), fileImg: (await PCV.markdown.extract(file)).find((f) => f.name === 'resume.json').data.includes(img) }; }, t);
      const m1 = await mdOf(shared ? shared.text : '');
      check(!!shared && !shared.files && /^# /.test(shared.text) && /\n\[polyglot-cv:resume\.json\]: /.test(shared.text) && m1.files === 5 && m1.size <= 65536 && !await sp.locator('#toasts .toast', { hasText: 'leaves out your photo' }).count(),
        `Share Markdown as text shares the Markdown file’s text (${m1.size} B, its data compressed)`);
      await sp.evaluate(() => { window.__shared = null; });
      await sp.click('#export-btn'); await sp.click('#export-share-docx', { timeout: SLOW });
      const sd = await sp.waitForFunction(() => window.__shared, null, { timeout: SLOW }).then((h) => h.jsonValue(), () => null);
      check(!!sd && sd.files && sd.files[0].type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && /\.docx$/.test(sd.files[0].name), 'Share Word shares the .docx file: ' + (sd && sd.files ? sd.files[0].name : 'nothing'));
      // a share the browser refuses (the making outlasted the tap): one more tap, worded for the package
      await sp.evaluate(() => { window.__shared = null; window.__denyOnce = true; });
      await sp.click('#export-btn'); await sp.click('#export-share-zip', { timeout: SLOW });
      await sp.locator('#share-ready').waitFor({ timeout: SLOW });
      const ready = [await sp.locator('#share-ready h2').innerText(), await sp.locator('#share-ready .btn.primary').innerText()];
      await sp.click('#share-ready .btn.primary');
      const sz = await sp.waitForFunction(() => window.__shared, null, { timeout: SLOW }).then((h) => h.jsonValue(), () => null);
      check(ready.join('|') === 'Your file is ready|Share ZIP' && !!sz && /\.zip$/.test(sz.files[0].name), 'a refused share asks once more, worded for the package: ' + ready.join(' · '));
      // text over 64 KB (a 100 KB photo, which does not compress) is not offered as text: too big for messaging apps; the
      // Markdown file, over 64 KB only because of the photo, is shared as text without the photo in its data, and says so
      await sp.evaluate(() => window.PCV.app.editMaster((m) => { const r = new Uint8Array(75000); crypto.getRandomValues(r.subarray(0, 65536)); crypto.getRandomValues(r.subarray(65536)); let b = ''; r.forEach((x) => { b += String.fromCharCode(x); }); m.basics.image = 'data:image/jpeg;base64,' + btoa(b); return m; }));
      const panel = async () => { await sp.click('#export-btn'); if (await sp.locator('#export-data').isHidden()) await sp.click('#export-data-btn');
        return sp.evaluate(() => [...document.querySelectorAll('#export-panel .pkg')].map((r) => [r.dataset.pkg, (r.querySelector('.pkg-share') || { textContent: '' }).textContent])); };
      const big = await panel(), shareOf = (id) => (big.find((x) => x[0] === id) || [])[1];
      check(shareOf('md') === 'Share text' && shareOf('jsonresume') === '' && shareOf('pdf') === 'Share' && shareOf('zip') === 'Share', 'text over 64 KB gets no “Share text” (JSON Resume; the Markdown file’s text without the photo fits); file Share stays: ' + big.map((x) => x.join(': ')).join(', '));
      await sp.evaluate(() => { window.__shared = null; });
      await sp.click('#export-share-md', { timeout: SLOW });
      const lean = await sp.waitForFunction(() => window.__shared, null, { timeout: SLOW }).then((h) => h.jsonValue(), () => null);
      const m2 = await mdOf(lean ? lean.text : ''), told = await sp.locator('#toasts .toast', { hasText: 'leaves out your photo' }).count();
      check(!!lean && m2.files === 5 && !m2.hasImg && m2.size <= 65536 && m2.file > 65536 && m2.fileImg && told === 1,
        `over 64 KB with the photo (${m2.file} B), the Markdown file is shared as text without the photo in its data (${m2.size} B; the downloaded file keeps it), and a notice says so (${told})`);
      // over 64 KB without the photo too (text that does not compress): no “Share text”
      await sp.keyboard.press('Escape');
      await sp.evaluate(() => window.PCV.app.editMaster((m) => { const r = new Uint8Array(60000); crypto.getRandomValues(r); m.basics.summary = Array.from(r, (x) => 'abcdefghijklmnopqrstuvwxyz '[x % 27]).join(''); return m; }));
      const huge = await panel();
      check((huge.find((x) => x[0] === 'md') || [])[1] === '', 'a Markdown file over 64 KB even without its photo gets no “Share text”');
      await ctx.close();
    }
    const plain = await browser.newContext();
    await plain.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
    const pp = await plain.newPage();
    await pp.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html'))); await pp.waitForFunction(() => window.PCV && window.PCV.app);
    await pp.click('#export-btn');
    check(await pp.locator('#export-panel .pkg-share').count() === 0, 'where nothing can be shared, there is no Share');
    await plain.close();
    // the data choice survives a reload (kept with the document in this browser). Served over http: Chromium keeps
    // localStorage for file:// pages unreliably across navigations (writes lost now and then, whatever the wait).
    {
      const http = await import('node:http'), { statSync } = await import('node:fs');
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
      const base = process.env.PCV_PAGE ? dirname(process.env.PCV_PAGE) : root, page0 = process.env.PCV_PAGE ? basename(process.env.PCV_PAGE) : 'index.html';
      const srv = http.createServer((q, r) => { const f = join(base, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(base) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); });
      await new Promise((res) => srv.listen(0, '127.0.0.1', res));
      const hc = await browser.newContext();
      await hc.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
      const hp = await hc.newPage();
      await hp.goto(`http://127.0.0.1:${srv.address().port}/${page0}`); await hp.waitForFunction(() => window.PCV && window.PCV.app);
      await hp.click('#export-btn'); await hp.locator('#export-embed').uncheck(); await hp.keyboard.press('Escape');
      await hp.reload(); await hp.waitForFunction(() => window.PCV && window.PCV.app);
      await hp.click('#export-btn');
      check(!await hp.locator('#export-embed').isChecked() && await hp.evaluate(() => window.PCV.app.embed === false), 'the data choice is remembered after a reload');
      await hc.close(); srv.close();
    }
  }
});
G('data-switch', async () => {
  // The data switch: off is as visible as on (3:1 against its group in light and dark, WCAG 1.4.11), and in forced colours
  // (Windows High Contrast) on and off still differ; the Data files row is as wide as the rows it opens
  {
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const opts of [{ colorScheme: 'light' }, { colorScheme: 'dark' }, { colorScheme: 'light', forcedColors: 'active' }]) {
      const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 } }, opts));
      await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
      const xp = await ctx.newPage();
      await xp.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html'))); await xp.waitForFunction(() => window.PCV && window.PCV.app);
      await xp.click('#export-btn');
      const state = () => xp.evaluate(() => { const i = document.querySelector('#export-embed'), cs = getComputedStyle(i), k = getComputedStyle(i, '::before');
        return { track: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor, knob: k.backgroundColor, at: k.insetInlineStart || k.left, group: getComputedStyle(document.querySelector('.export-docs')).backgroundColor }; });
      const on = await state();
      await xp.locator('#export-embed').uncheck();
      const off = await state();
      const name = opts.forcedColors ? 'forced colours' : opts.colorScheme;
      if (!opts.forcedColors) {
        const r1 = ratio(off.track, off.group), r2 = ratio(off.knob, off.track), r3 = ratio(on.track, on.group);
        check(r1 >= 3 && r2 >= 3 && r3 >= 3, `${name}: the data switch reads on and off: off track ${r1.toFixed(2)}:1 against its group, knob ${r2.toFixed(2)}:1, on track ${r3.toFixed(2)}:1 (≥ 3)`);
      } else check(on.at !== off.at && (on.track !== off.track || on.knob !== off.knob) && !/^0px/.test(off.border), `forced colours: on and off differ (knob ${on.at} → ${off.at}, track ${on.track} → ${off.track}, border ${off.border})`);
      if (opts.colorScheme === 'light' && !opts.forcedColors) {
        await xp.click('#export-data-btn');
        const w = await xp.evaluate(() => { const b = document.querySelector('#export-data-btn').getBoundingClientRect(), r = document.querySelector('#export-data .pkg').getBoundingClientRect(); return [b.left, b.right, r.left, r.right].map(Math.round); });
        check(Math.abs(w[0] - w[2]) <= 1 && Math.abs(w[1] - w[3]) <= 1, 'the Data files row is as wide as the rows it opens: ' + w.join(', '));
      }
      await ctx.close();
    }
  }
});
G('lone', async () => {
  // The single file inlines everything: a lone copy, offline, still draws the Preview (PDF.js inlined)
  if (process.env.PCV_PAGE) {
    const lone = join(out, 'lone'); rmSync(lone, { recursive: true, force: true }); mkdirSync(lone, { recursive: true });
    copyFileSync(process.env.PCV_PAGE, join(lone, 'polyglot-cv.html'));
    const ctx = await browser.newContext({ offline: true });
    const asked = [];
    await ctx.route((u) => u.protocol !== 'file:' && u.protocol !== 'blob:' && u.protocol !== 'data:', (r) => { asked.push(r.request().url()); return r.abort(); });
    await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
    const lp = await ctx.newPage(); const files = [];
    lp.on('request', (r) => { if (r.url().startsWith('file:') && !r.url().endsWith('polyglot-cv.html')) files.push(r.url()); });
    await lp.goto('file://' + join(lone, 'polyglot-cv.html')); await lp.waitForFunction(() => window.PCV && window.PCV.app);
    check(await inked(lp) && !files.length && !asked.some((u) => /pdfjs/.test(u)), 'a lone copy of the single file, offline, draws the Preview (PDF.js inlined)' + (files.length ? ': ' + files.join(' ') : ''));
    await ctx.close();
  }
});

G('storage', async () => {
  // Storage: a pending save is written when the page is hidden or left; two tabs never overwrite each other silently;
  // from file://, an empty storage says how to get a saved CV back (Chromium now and then opens a local file with an
  // empty, throwaway storage area: a reload brings the saved CV back), and a quiet hint offers a backup.
  // Saving across loads is tested over http: Chromium keeps file:// storage unreliably across navigations.
  {
    const http = await import('node:http'), { statSync } = await import('node:fs');
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
    const base = process.env.PCV_PAGE ? dirname(process.env.PCV_PAGE) : root, page0 = process.env.PCV_PAGE ? basename(process.env.PCV_PAGE) : 'index.html';
    const srv = http.createServer((q, r) => { const f = join(base, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(base) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); });
    await new Promise((res) => srv.listen(0, '127.0.0.1', res));
    const HTTP = `http://127.0.0.1:${srv.address().port}/${page0}`, FILE = 'file://' + (process.env.PCV_PAGE || join(root, 'index.html'));
    const welcomed = () => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } };
    const open = async (ctx, url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('storage pageerror: ' + e.message)); await serveFonts(p); await p.goto(url); await p.waitForFunction(() => window.PCV && window.PCV.app); return p; };
    const storedName = (p) => p.evaluate(() => { const r = localStorage.getItem(window.PCV.cvs.STORAGE_KEY); return r ? JSON.parse(r).basics.name : null; });
    const hide = (p) => p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    /** Writes a newer stored document from page p itself (a page gets no storage event for its own writes: as if another
     *  tab's event were missed). by: the tab named in the stamp; rev: the revision (default: the stored one + 5). */
    const writeElsewhere = (p, name, by = 'elsewhere', rev = null) => p.evaluate(({ name, by, rev }) => {
      const K = window.PCV.cvs.STORAGE_KEY, x = JSON.parse(localStorage.getItem(K));
      x.basics.name = name; x.meta.polyglotcv.stored = { rev: rev == null ? ((x.meta.polyglotcv.stored || {}).rev || 0) + 5 : rev, by, at: new Date().toISOString() };
      localStorage.setItem(K, JSON.stringify(x));
    }, { name, by, rev });
    const visible = (p) => p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    /** Closes p as a person would (beforeunload runs); the type of the dialog it raised, or null. */
    const closeAsked = async (p) => { let t = null; p.on('dialog', (d) => { t = d.type(); d.accept().catch(() => {}); }); await p.close({ runBeforeUnload: true }); await new Promise((r) => setTimeout(r, 500)); return t; };
    const tap = (p, sel) => p.click(sel, { timeout: 5000 }).catch((e) => console.log('  (could not click ' + sel + ')'));
    const shot = async (p, name, sel) => { try { await (sel ? p.locator(sel) : p).screenshot({ path: join(process.env.STORAGE_SHOTS || out, name) }); } catch (e) { console.log('  (screenshot failed: ' + e.message + ')'); } };

    // 1. flush: an edit is saved at once when the page is left or hidden, not 400 ms later
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(welcomed);
      const p = await open(ctx, HTTP);
      await p.fill('#f-basics-name', 'Left At Once');
      await p.goto('about:blank');
      const q = await open(ctx, HTTP);
      check(await q.evaluate(() => window.PCV.app.master.basics.name) === 'Left At Once', 'an edit made just before leaving the page is saved (pagehide)');
      await q.fill('#f-basics-name', 'Hidden At Once');
      await hide(q);
      check(await storedName(q) === 'Hidden At Once', 'an edit is saved as soon as the page is hidden (visibilitychange)');
      await ctx.close();
    }

    // 2. two tabs
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(welcomed);
      const a = await open(ctx, HTTP), b = await open(ctx, HTTP);
      await b.evaluate(() => { window.PCV.app.doc.basics.name = 'Saved In B'; window.PCV.app.refresh(); });
      const took = await a.waitForFunction(() => window.PCV.app.master.basics.name === 'Saved In B', null, { timeout: 5000 }).then(() => true, () => false);
      check(took && !await a.locator('#storage-conflict').count(), 'a tab without unsaved edits shows what another tab saved, without asking');
      check(await a.inputValue('#f-basics-name') === 'Saved In B', 'and its form shows it');
      // a tab with unsaved edits is asked, and saves nothing meanwhile
      await a.fill('#f-basics-name', 'Typed In A');
      await b.evaluate(() => { window.PCV.app.doc.basics.name = 'Newer In B'; window.PCV.app.refresh(); });
      const asked = await a.waitForSelector('#storage-conflict', { timeout: 5000 }).then(() => true, () => false);
      await a.waitForTimeout(700); // past the save delay
      check(asked && await storedName(a) === 'Newer In B', 'a tab with unsaved edits does not overwrite what another tab saved; it shows a notice');
      const notice = asked ? await a.evaluate(() => { const n = document.querySelector('#storage-conflict'); return { text: n.textContent, buttons: [...n.querySelectorAll('button')].map((x) => [x.textContent, Math.round(x.getBoundingClientRect().height)]), dialog: !!document.querySelector('dialog[open]'), alert: !!n.querySelector('[role=alert]') }; }) : null;
      check(notice && notice.buttons.map((x) => x[0]).join('|') === 'Load the other tab’s version|Keep this tab’s version' && !notice.dialog && notice.alert, 'the notice is not modal, is announced and offers both choices: ' + JSON.stringify(notice));
      check(notice && notice.buttons.every((x) => x[1] >= 44), 'its buttons are at least 44 px high: ' + JSON.stringify(notice && notice.buttons));
      await a.waitForFunction(() => window.PCV.app.master.basics.name === 'Typed In A').catch(() => {});
      { const n0 = await a.evaluate(() => window.PCV.app.previewPDF.n); await a.waitForFunction((n) => window.PCV.app.previewPDF.n > n, n0, { timeout: 15000 }).catch(() => {}); await a.waitForTimeout(800); }
      await shot(a, 'storage-conflict.png');
      await a.fill('#f-basics-summary', 'More typing in A'); await a.waitForTimeout(700);
      check(await storedName(a) === 'Newer In B', 'edits made while the notice is open are not saved over the other tab’s');
      await tap(a, '#storage-conflict button:has-text("Keep this tab’s version")');
      check(await storedName(a) === 'Typed In A' && !await a.locator('#storage-conflict').count(), '“Keep mine” saves this tab’s version and closes the notice');
      const bTook = await b.waitForFunction(() => window.PCV.app.master.basics.name === 'Typed In A', null, { timeout: 5000 }).then(() => true, () => false);
      check(bTook, 'the other tab (no unsaved edits) then shows the kept version');
      await a.fill('#f-basics-name', 'Discard Me');
      await b.evaluate(() => { window.PCV.app.doc.basics.name = 'Keep B'; window.PCV.app.refresh(); });
      await a.waitForSelector('#storage-conflict', { timeout: 5000 }).catch(() => {});
      await tap(a, '#storage-conflict button:has-text("Load the other tab")');
      check(await a.evaluate(() => window.PCV.app.master.basics.name) === 'Keep B' && await a.inputValue('#f-basics-name') === 'Keep B' && await storedName(a) === 'Keep B' && !await a.locator('#storage-conflict').count(), '“Load the other tab’s version” shows it and closes the notice');
      // even without a storage event (missed, or not delivered yet), a save never overwrites a newer stored document
      await a.evaluate(() => { const K = window.PCV.cvs.STORAGE_KEY, x = JSON.parse(localStorage.getItem(K)); x.basics.name = 'Written Elsewhere'; x.meta.polyglotcv.stored = { rev: x.meta.polyglotcv.stored.rev + 5, by: 'elsewhere', at: new Date().toISOString() }; localStorage.setItem(K, JSON.stringify(x)); });
      await a.fill('#f-basics-name', 'Stale Save'); await hide(a);
      check(await storedName(a) === 'Written Elsewhere' && await a.locator('#storage-conflict').count() === 1, 'a save checks the stored revision first: no stale overwrite, the notice instead');
      await ctx.close();
    }

    // 2b. missed storage events, stale "Keep mine", leaving during a conflict, the save race, undo, unreadable data
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); await ctx.addInitScript(welcomed);
      const a = await open(ctx, HTTP);
      await a.evaluate(() => { window.PCV.app.doc.basics.name = 'Start'; window.PCV.app.refresh(); });
      await writeElsewhere(a, 'Seen On Visible'); await visible(a);
      check(await a.evaluate(() => window.PCV.app.master.basics.name) === 'Seen On Visible' && !await a.locator('#storage-conflict').count(), 'a tab shown again reads storage: a newer save is shown at once (no edits here)');
      await writeElsewhere(a, 'Seen On Focus'); await a.evaluate(() => window.dispatchEvent(new Event('focus')));
      check(await a.evaluate(() => window.PCV.app.master.basics.name) === 'Seen On Focus', 'so does a tab that gets the focus');
      const live = await a.evaluate(() => { const n = document.querySelector('#saved'); return [n.getAttribute('role'), n.textContent]; });
      check(live[0] === 'status' && /another tab/.test(live[1]), 'the status line (a live region) says it was updated from another tab: ' + live.join(' · '));
      // unsaved edits + a newer save found on focus: asked, with the other save's time
      await a.fill('#f-basics-name', 'Mine Unsaved');
      await writeElsewhere(a, 'Theirs One'); await a.evaluate(() => window.dispatchEvent(new Event('focus')));
      const txt = await a.locator('#storage-conflict').textContent().catch(() => '');
      check(/saved at \d/.test(txt), 'with unsaved edits the notice appears, and says when the other tab saved: ' + txt);
      // "Keep mine" re-reads storage: a save newer than the one offered asks again instead of overwriting. The pending save
      // of the edit above is flushed first (hidden, then shown): on a slow machine its 400 ms timer would otherwise fire
      // after "Theirs Two" is written, offer Theirs Two in the notice, and "Keep mine" would rightly write over it.
      await hide(a); await visible(a);
      await writeElsewhere(a, 'Theirs Two');
      await tap(a, '#storage-conflict button:has-text("Keep this tab’s version")');
      const again = await a.locator('#storage-conflict').textContent().catch(() => '');
      check(await storedName(a) === 'Theirs Two' && /again/.test(again), '“Keep mine” never overwrites a save newer than the one it was offered against; the notice asks again: ' + again);
      // leaving during a conflict: asked first, and nothing is written over the newer save
      check(await closeAsked(a) === 'beforeunload', 'leaving a tab with unsaved edits during a conflict asks first (beforeunload)');
      const b = await open(ctx, HTTP);
      check(await b.evaluate(() => window.PCV.app.master.basics.name) === 'Theirs Two', 'and leaving writes nothing over the newer save (pagehide)');
      // the save race: another tab wrote the same revision this tab just wrote (both saved at once): asked, not replaced
      await b.evaluate(() => { window.PCV.app.doc.basics.name = 'B Just Saved'; window.PCV.app.refresh(); });
      const c = await open(ctx, HTTP);
      const rev = await b.evaluate(() => JSON.parse(localStorage.getItem(window.PCV.cvs.STORAGE_KEY)).meta.polyglotcv.stored.rev);
      await writeElsewhere(c, 'Racer Same Rev', 'racer', rev);
      const raced = await b.waitForSelector('#storage-conflict', { timeout: 5000 }).then(() => true, () => false);
      check(raced && await b.evaluate(() => window.PCV.app.master.basics.name) === 'B Just Saved', 'a save of the same revision by another tab (a race) is not adopted silently over this tab’s save: the notice asks');
      // "Load the other tab's version" can be undone
      await tap(b, '#storage-conflict button:has-text("Load the other tab")');
      check(await b.evaluate(() => window.PCV.app.master.basics.name) === 'Racer Same Rev' && await b.locator('#storage-undo').count() === 1, 'after loading the other tab’s version an Undo is offered');
      await tap(b, '#storage-undo button:has-text("Undo")');
      check(await b.evaluate(() => window.PCV.app.master.basics.name) === 'B Just Saved' && await storedName(b) === 'B Just Saved' && !await b.locator('#storage-undo').count(), 'Undo brings this tab’s version back and saves it');
      await ctx.close();
      // the Undo goes with any later change to the document: it never brings an older version back over it
      {
        const uc = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await uc.addInitScript(welcomed);
        const p = await open(uc, HTTP);
        await p.evaluate(() => { window.PCV.app.doc.basics.name = 'Base'; window.PCV.app.refresh(); });
        let k = 0;
        const setupUndo = async () => {
          k++; await p.fill('#f-basics-name', 'Mine ' + k);
          await writeElsewhere(p, 'Theirs ' + k); await p.evaluate(() => window.dispatchEvent(new Event('focus')));
          await tap(p, '#storage-conflict button:has-text("Load the other tab")');
          return await p.locator('#storage-undo').count() === 1;
        };
        const cvCount = () => p.evaluate(() => JSON.parse(localStorage.getItem('polyglotcv:v2')).meta.polyglotcv.cvs.length);
        const paths = [
          ['a new CV', async () => { await tap(p, '#switcher-btn'); await tap(p, '#switcher-menu button:has-text("New CV for an application")'); await tap(p, '#new-cv button:has-text("Create CV")'); }, async (n) => await cvCount() === n + 1],
          ['duplicating a CV', async () => { await tap(p, '#switcher-btn'); await tap(p, '#switcher-menu button:has-text("Duplicate")'); }, async (n) => await cvCount() === n + 1],
          ['deleting a CV', async () => { await tap(p, '#switcher-btn'); await tap(p, '#switcher-menu button:has-text("Delete")'); await tap(p, 'dialog[open] button:has-text("Delete")'); }, async (n) => await cvCount() === n - 1],
          ['import / restore (replace everything)', async () => p.evaluate(() => { const d = window.PCV.model.sample('de'); d.basics.name = 'Imported'; window.PCV.app.doc = d; }), async () => await storedName(p) === 'Imported'],
          ['use as master', async () => p.evaluate(() => { const d = window.PCV.model.sample('en'); d.basics.name = 'As Master'; window.PCV.app.model = d; }), async () => await storedName(p) === 'As Master'],
          ['editing the master (agents)', async () => p.evaluate(() => window.PCV.app.editMaster((m) => Object.assign(m, { basics: Object.assign(m.basics, { name: 'Edited Master' }) }))), async () => await storedName(p) === 'Edited Master'],
          ['the data choice', async () => p.evaluate(() => { window.PCV.app.embed = !window.PCV.app.embed; }), async () => true],
        ];
        // a third save arrives while the Undo is offered (this tab has nothing unsaved): it is shown, and the Undo goes
        paths.push(['a third tab’s save', async () => { await writeElsewhere(p, 'Third Tab'); await p.evaluate(() => window.dispatchEvent(new Event('focus'))); },
          async () => await storedName(p) === 'Third Tab' && await p.evaluate(() => window.PCV.app.master.basics.name) === 'Third Tab']);
        for (const [what, act, kept] of paths) {
          const ready = await setupUndo(), n = await cvCount();
          await act();
          // (dialogs resolve in a later task: poll until the change is saved, up to 5 s)
          let ok = false;
          for (let t = 0; t < 50 && !(ok = await kept(n)); t++) await p.waitForTimeout(100);
          const gone = !await p.locator('#storage-undo').count();
          check(ready && gone && ok, `the Undo of “Load the other tab’s version” goes after ${what}, which stays saved`);
        }
        await uc.close();
      }
      // unreadable stored data is kept aside before the first save replaces it
      const u = await browser.newContext(); await u.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('polyglotcv:v2', '{broken'); } } catch (e) { /* */ } });
      const up = await open(u, HTTP);
      await up.evaluate(() => { window.PCV.app.doc.basics.name = 'After Broken'; window.PCV.app.refresh(); });
      check(await up.evaluate(() => localStorage.getItem('polyglotcv:v2:unreadable')) === '{broken' && await storedName(up) === 'After Broken', 'unreadable stored data is copied to polyglotcv:v2:unreadable before it is replaced');
      await u.close();
    }

    // 3. file://: empty storage
    {
      // a first visit (or an empty storage area): the welcome says how to get a saved CV back
      for (const [url, fileish] of [[FILE, true], [HTTP, false]]) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const p = await open(ctx, url);
        const w = await p.evaluate(() => { const n = document.querySelector('#welcome-reload'); return { open: document.querySelector('#welcome').open, shown: !!n && !n.hidden && !!n.getClientRects().length, text: n ? n.textContent : '', btn: n && n.querySelector('button') ? Math.round(n.querySelector('button').getBoundingClientRect().height) : 0 }; });
        if (fileish) {
          check(w.open && w.shown && /reload/i.test(w.text) && /local file/i.test(w.text) && w.btn >= 44, 'file://, nothing stored: the welcome says to reload if a CV was saved, with a Reload button (≥ 44 px): ' + JSON.stringify(w));
          await shot(p, 'storage-welcome.png');
          const nav = p.waitForEvent('framenavigated', { timeout: 5000 }).then(() => true, () => false);
          await tap(p, '#welcome-reload button');
          check(await nav, 'its Reload button reloads the page');
        } else check(w.open && !w.shown, 'http: the welcome says nothing about local files');
        check(!await p.locator('#storage-blank').count(), (fileish ? 'file://' : 'http') + ': a first visit is not taken for a lost CV');
        await ctx.close();
      }
      // a saved CV: no notice; a quiet backup hint on file:// only
      for (const [url, fileish] of [[FILE, true], [HTTP, false]]) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); await ctx.addInitScript(welcomed);
        const p = await open(ctx, url);
        const hint = await p.evaluate(() => { const n = document.querySelector('#backup-hint'); return !!n && !n.hidden && !!n.getClientRects().length; });
        if (fileish) {
          check(hint, 'file://: a quiet hint offers a backup');
          const dl = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
          await tap(p, '#backup-hint button');
          const d = await dl;
          check(d && /^polyglot-cv-backup-.*\.json$/.test(d.suggestedFilename()), 'its button saves “Back up everything”: ' + (d && d.suggestedFilename()));
          await shot(p, 'storage-backup-hint.png', '.editing-bar');
        } else check(!hint, 'http: no backup hint');
        await ctx.close();
      }
      // a load that got an empty storage area though this tab had a saved CV (sessionStorage remembers it): say so plainly
      for (const scheme of ['light', 'dark']) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme, acceptDownloads: true });
        await ctx.addInitScript(() => { try { sessionStorage.setItem('polyglotcv:had', '1'); } catch (e) { /* */ } });
        const p = await open(ctx, FILE);
        const r = await p.evaluate(() => { const n = document.querySelector('#storage-blank'), b = n && n.querySelector('button'), cs = n && getComputedStyle(n);
          return n && { text: n.textContent, alert: !!n.querySelector('[role=alert]'), welcome: document.querySelector('#welcome').open, btn: b ? [b.textContent, Math.round(b.getBoundingClientRect().height)] : null, fg: cs.color, bg: cs.backgroundColor }; });
        const lum = (c) => { const [x, y, z] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
        const ratio = r ? (Math.max(lum(r.fg), lum(r.bg)) + 0.05) / (Math.min(lum(r.fg), lum(r.bg)) + 0.05) : 0;
        check(r && /didn’t load/.test(r.text) && /reload/i.test(r.text) && r.alert && !r.welcome && r.btn && r.btn[1] >= 44, `file://, ${scheme}: a load with empty storage in a tab that had a saved CV says to reload before editing (no welcome over it): ` + JSON.stringify(r));
        check(ratio >= 4.5, `${scheme}: the notice’s text has ${ratio.toFixed(2)}:1 contrast (≥ 4.5)`);
        await shot(p, `storage-blank-${scheme}.png`);
        if (scheme === 'light') {
          await p.fill('#f-basics-name', 'Typed In Blank'); await hide(p);
          const st = await p.evaluate(() => [document.querySelector('#saved').textContent, localStorage.getItem('polyglotcv:v2')]);
          check(!/Saved in this browser/.test(st[0]) && /not (saved|kept)/i.test(st[0]) && /reload/i.test(st[0]) && st[1] === null, 'in such a load, edits are not saved and the status says so (never “Saved in this browser”): ' + st[0]);
          await tap(p, '#storage-blank button:has-text("Reload")');
          const q = await p.evaluate(() => { const d = document.querySelector('dialog[open]'); return d && { text: d.textContent, buttons: [...d.querySelectorAll('button')].map((x) => x.textContent) }; });
          check(q && /los(t|es)/.test(q.text) && q.buttons.some((x) => /Back up everything/.test(x)), 'Reload with edits asks first, says they will be lost and offers Back up everything: ' + JSON.stringify(q));
          await shot(p, 'storage-blank-reload-ask.png');
          const dl = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
          await tap(p, 'dialog[open] button:has-text("Back up everything")');
          check(!!await dl && await p.evaluate(() => window.PCV.app.master.basics.name) === 'Typed In Blank', '“Back up everything first” saves a backup and stays');
          check(await closeAsked(p) === 'beforeunload', 'leaving such a load with edits asks first (beforeunload)');
        }
        await ctx.close();
      }
      // the marker can be stale (site data cleared, tab kept): "Start fresh here", or a second empty load in a row
      {
        // (first load of the tab only: window.name survives reloads; sessionStorage itself is now and then lost on file://)
        const once = () => { try { if (location.protocol === 'file:' && window.name !== 'had-set') { window.name = 'had-set'; sessionStorage.setItem('polyglotcv:had', '1'); } } catch (e) { /* */ } };
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(once); await ctx.addInitScript(welcomed);
        const p = await open(ctx, FILE);
        await tap(p, '#storage-blank button:has-text("Start fresh here")');
        await p.waitForSelector('dialog[open]', { timeout: 5000 }).catch(() => {});
        const q = await p.evaluate(() => { const d = document.querySelector('dialog[open]'); return d ? d.textContent : ''; });
        check(/didn’t load/.test(q) && /may not be kept/.test(q) && /reload/i.test(q), '“Start fresh here” asks first: a saved CV that didn’t load, edits may not be kept, a reload is the right choice then: ' + q);
        await shot(p, 'storage-blank-fresh-ask.png');
        await tap(p, 'dialog[open] button:has-text("Start fresh here")');
        // (the dialog closes, and the choice takes effect, in a later task: wait for it before typing)
        await p.waitForFunction(() => !document.querySelector('#storage-blank') && !document.querySelector('dialog[open]'), null, { timeout: 5000 }).catch(() => {});
        await p.fill('#f-basics-name', 'Fresh Start'); await hide(p);
        const r = await p.evaluate(() => [!!document.querySelector('#storage-blank'), document.querySelector('#saved').textContent, sessionStorage.getItem('polyglotcv:blank')]);
        check(!r[0] && r[1] === 'Saved in this browser' && await storedName(p) === 'Fresh Start', '… then the notice goes and edits are saved: ' + JSON.stringify(r));
        await ctx.close();
        // a second empty load in a row is not taken as empty storage: only "Start fresh here" leaves this state
        const c2 = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await c2.addInitScript(once);
        const p2 = await open(c2, FILE);
        const first = await p2.locator('#storage-blank').count();
        await p2.evaluate(() => sessionStorage.setItem('probe', '1')); await p2.waitForTimeout(1500);
        await p2.reload(); await p2.waitForFunction(() => window.PCV && window.PCV.app);
        const kept = await p2.evaluate(() => sessionStorage.getItem('probe') === '1');
        if (kept) { // (file:// sessionStorage is itself now and then lost on reload: then there is nothing to check)
          await p2.fill('#f-basics-name', 'Second Empty'); await hide(p2);
          const second = await p2.evaluate(() => [!!document.querySelector('#storage-blank'), document.querySelector('#saved').textContent, localStorage.getItem('polyglotcv:v2')]);
          check(first === 1 && second[0] && /will be lost/.test(second[1]) && second[2] === null, 'a second empty load in a row still shows the notice and saves nothing: ' + JSON.stringify(second));
        } else console.log('  (sessionStorage lost on this reload: second-load check skipped)');
        await c2.close();
      }
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctx.addInitScript(() => { try { sessionStorage.setItem('polyglotcv:had', '1'); } catch (e) { /* */ } });
        const p = await open(ctx, HTTP);
        check(!await p.locator('#storage-blank').count(), 'http: no such notice');
        await ctx.close();
      }
      // another open tab has the saved CV (it answers over BroadcastChannel): a new tab that got empty storage says so
      {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(welcomed);
        const k = await open(ctx, FILE);
        await k.evaluate(() => { window.PCV.app.doc.basics.name = 'Kept Elsewhere'; window.PCV.app.refresh(); });
        const p = await ctx.newPage();
        await p.addInitScript(() => { try { localStorage.removeItem('polyglotcv:welcomed'); } catch (e) { /* */ } }); // the welcome opens
        await p.addInitScript(() => { // this tab's storage looks empty, as in a blank load
          const get = Storage.prototype.getItem;
          Storage.prototype.getItem = function (key) { return this === window.localStorage && key === 'polyglotcv:v2' ? null : get.call(this, key); };
        });
        await p.goto(FILE); await p.waitForFunction(() => window.PCV && window.PCV.app);
        const seen = await p.waitForSelector('#storage-blank', { timeout: 5000 }).then(() => true, () => false);
        check(seen, 'file://: a tab with empty storage learns from another open tab that a CV is saved, and says to reload');
        const f = await p.evaluate(() => [document.querySelector('#welcome').open, document.activeElement && (document.activeElement.tagName === 'BUTTON' ? document.activeElement.textContent : document.activeElement.tagName)]);
        check(!f[0] && f[1] === 'Reload page', 'it closes the welcome and moves the focus to Reload page: ' + JSON.stringify(f));
        const fresh = await open(ctx, FILE);
        await fresh.waitForTimeout(1000);
        // (Chromium may give this load an empty area too, for real: then the notice is right)
        const [has, noticed] = [await fresh.evaluate(() => !!localStorage.getItem('polyglotcv:v2')), await fresh.locator('#storage-blank').count() > 0];
        check(has !== noticed, `a tab that reads the saved CV shows no notice (stored CV seen: ${has}, notice: ${noticed})`);
        await ctx.close();
      }
    }
    srv.close();
  }
});

G('layout-link', async () => {
  // ?layout=<id> (the website's form pages link to the app with it): read once and removed from the address; nothing
  // stored → the app starts in that layout (its sample; the welcome's Start makes a blank CV in it); a stored CV is never
  // changed by the link: a notice offers the layout (switch this CV / new CV / dismiss); unknown ids are ignored.
  // Over http (stored CVs across loads), with another tab open, offline from the service worker's cache, and from file://.
  const http = await import('node:http'), { statSync } = await import('node:fs');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
  const base = process.env.PCV_PAGE ? dirname(process.env.PCV_PAGE) : root, page0 = process.env.PCV_PAGE ? basename(process.env.PCV_PAGE) : 'index.html';
  const srv = http.createServer((q, r) => { const f = join(base, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(base) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const HTTP = `http://127.0.0.1:${srv.address().port}/${page0}`, FILE = 'file://' + (process.env.PCV_PAGE || join(root, 'index.html'));
  const welcomed = () => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } };
  const open = async (ctx, url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push('layout-link pageerror: ' + e.message)); await serveFonts(p); await p.goto(url); await p.waitForFunction(() => window.PCV && window.PCV.app); return p; };
  const state = (p) => p.evaluate(() => { const a = window.PCV.app, cv = (a.doc.meta.polyglotcv.cvs || []).find((c) => c.id === a.activeCv);
    return { search: location.search, hash: location.hash, name: a.master.basics.name, cvs: (a.doc.meta.polyglotcv.cvs || []).map((c) => c.settings.layout), layout: cv ? cv.settings.layout : 'master', locale: a.doc.meta.polyglotcv.locale, notice: !!document.querySelector('#layout-offer'), stored: localStorage.getItem('polyglotcv:v2') }; });
  try {
    // 1. nothing stored: each form starts in its layout, with its sample; the parameter leaves the address
    for (const [id, name] of [['jp-rirekisho', '佐藤 花子'], ['jp-shokumu', '佐藤 花子'], ['de-lebenslauf', null], ['kr-standard', null], ['us-federal', null], ['default', null]]) {
      const ctx = await browser.newContext(); await ctx.addInitScript(welcomed);
      const p = await open(ctx, HTTP + '?layout=' + id + '#top');
      const s = await state(p);
      const want = await p.evaluate((id) => { const m = window.PCV.model.sampleFor(id); return { name: m.basics.name, layout: id === 'default' ? 'master' : id }; }, id);
      check(s.search === '' && s.hash === '#top' && s.layout === want.layout && s.name === want.name && (!name || s.name === name) && !s.notice,
        `?layout=${id}, nothing stored: opens in ${want.layout === 'master' ? 'the default layout (master CV)' : id} with its sample (${s.name}); the parameter is removed, the rest of the address kept (${s.search}${s.hash})`);
      if (id === 'jp-rirekisho') {
        await p.reload(); await p.waitForFunction(() => window.PCV && window.PCV.app);
        check((await state(p)).layout === 'master', 'a reload does not apply it again (nothing was saved, no parameter)');
      }
      await ctx.close();
    }
    // 2. first visit (welcome): Start makes a blank CV in that layout and the form's language
    {
      const ctx = await browser.newContext();
      const p = await open(ctx, HTTP + '?layout=jp-shokumu');
      const shown = await p.locator('#welcome').isVisible();
      while (await p.locator('#welcome-next').isVisible()) await p.click('#welcome-next');
      await p.click('#welcome [data-final][value="blank"]');
      // (the dialog's close event comes a task later)
      await p.waitForFunction(() => !document.querySelector('#welcome').open && window.PCV.app.activeCv && localStorage.getItem('polyglotcv:v2'), null, { timeout: 10000 }).catch(() => {});
      const s = await state(p);
      check(shown && s.layout === 'jp-shokumu' && s.cvs.length === 1 && s.name === '' && s.locale === 'ja-JP' && !!s.stored, `first visit with ?layout=jp-shokumu: the welcome's Start makes a blank CV in that layout (${s.layout}, ${s.locale}, ${s.cvs.length} CV, saved: ${!!s.stored}; welcome shown: ${shown})`);
      await ctx.close();
    }
    // 3. a stored CV: never changed by the link; the notice offers the layout
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(welcomed);
      let p = await open(ctx, HTTP);
      await p.fill('#f-basics-name', 'Stored Person');
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(600);
      await p.goto('about:blank');
      const before = await (await open(ctx, HTTP)).evaluate(() => localStorage.getItem('polyglotcv:v2'));
      p = await open(ctx, HTTP + '?layout=de-lebenslauf&x=1');
      await p.waitForTimeout(700);
      let s = await state(p);
      check(s.notice && s.search === '?x=1' && s.name === 'Stored Person' && s.layout === 'master' && s.cvs.length === 0 && s.stored === before,
        `stored CV + ?layout=de-lebenslauf: a notice offers it; nothing changes (master CV kept, nothing saved over it), the parameter is removed (${s.search})`);
      const txt = await p.locator('#layout-offer').innerText();
      check(/Lebenslauf/.test(txt) && await p.locator('#layout-offer [data-act="new"]').count() === 1 && await p.locator('#layout-offer [data-act="switch"]').count() === 0, 'master CV open: the notice offers a new CV in that layout, or Dismiss');
      await p.click('#layout-offer [data-act="dismiss"]');
      s = await state(p);
      check(!s.notice && s.cvs.length === 0 && s.name === 'Stored Person', 'Dismiss: the notice goes, nothing changes');
      p = await open(ctx, HTTP + '?layout=kr-standard');
      await p.click('#layout-offer [data-act="new"]');
      s = await state(p);
      check(!s.notice && s.layout === 'kr-standard' && s.cvs.length === 1 && s.name === 'Stored Person', 'New CV: a CV in that layout is made from the master and shown');
      p = await open(ctx, HTTP + '?layout=us-federal');
      s = await state(p);
      check(s.notice && s.layout === 'kr-standard' && JSON.stringify(s.cvs) === '["kr-standard"]', 'a CV open: the notice names it and changes nothing yet');
      await p.click('#layout-offer [data-act="switch"]');
      s = await state(p);
      check(!s.notice && s.layout === 'us-federal' && JSON.stringify(s.cvs) === '["us-federal"]' && s.name === 'Stored Person', 'Switch: that CV (only) now uses the layout');
      p = await open(ctx, HTTP + '?layout=us-federal');
      check(!(await state(p)).notice, 'a link to the layout already shown: no notice');
      p = await open(ctx, HTTP + '?layout=nope');
      s = await state(p);
      check(!s.notice && s.search === '' && s.layout === 'us-federal', 'an unknown layout id is ignored (and removed from the address)');
      await ctx.close();
    }
    // 4. unknown id, nothing stored: the usual first sample
    {
      const ctx = await browser.newContext(); await ctx.addInitScript(welcomed);
      const p = await open(ctx, HTTP + '?layout=constructor');
      const s = await state(p);
      check(s.search === '' && s.layout === 'master' && s.name === await p.evaluate(() => window.PCV.model.sample('en').basics.name), '?layout=constructor (not a layout): ignored');
      await ctx.close();
    }
    // 5. another tab open: the link's notice in the new tab; its choice reaches the other tab like any save (no conflict)
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(welcomed);
      const a = await open(ctx, HTTP);
      await a.fill('#f-basics-name', 'Two Tabs'); await a.waitForTimeout(700);
      const b = await open(ctx, HTTP + '?layout=kr-standard');
      let sb = await state(b);
      const sa0 = await state(a);
      check(sb.notice && sb.name === 'Two Tabs' && sb.cvs.length === 0 && sa0.cvs.length === 0 && !sa0.notice, 'another tab open: the new tab shows the notice; neither tab changes anything');
      await b.click('#layout-offer [data-act="new"]');
      const took = await a.waitForFunction(() => (window.PCV.app.doc.meta.polyglotcv.cvs || []).length === 1, null, { timeout: 5000 }).then(() => true, () => false);
      const sa = await state(a);
      check(took && JSON.stringify(sa.cvs) === '["kr-standard"]' && sa.name === 'Two Tabs' && sa.layout === 'master' && !await a.locator('#storage-conflict').count(),
        'New CV in the link tab: the other tab (nothing unsaved) shows it without a conflict, and keeps its own view');
      await ctx.close();
    }
    // 6. offline, from the app cached by the service worker: same behaviour
    {
      const types2 = { ...types, '.png': 'image/png' };
      const sw = http.createServer((q, r) => { let x = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (x.endsWith('/')) x += page0; const f = join(base, x); if (!f.startsWith(base) || !existsSync(f) || !statSync(f).isFile()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types2[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); });
      await new Promise((res) => sw.listen(0, '127.0.0.1', res));
      const ROOT = `http://127.0.0.1:${sw.address().port}/`;
      try {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(welcomed);
        let p = await open(ctx, ROOT);
        await p.evaluate(() => navigator.serviceWorker.ready);
        await p.reload(); await p.waitForFunction(() => window.PCV && window.PCV.app);
        const controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
        await ctx.setOffline(true);
        await p.goto(ROOT + '?layout=de-lebenslauf'); await p.waitForFunction(() => window.PCV && window.PCV.app, null, { timeout: 15000 });
        let s = await state(p);
        check(controlled && s.layout === 'de-lebenslauf' && s.search === '' && !s.notice, `offline (cached app), nothing stored: ?layout=de-lebenslauf opens in that layout and leaves the address`);
        await p.fill('#f-basics-name', 'Offline Person'); await p.waitForTimeout(700);
        p = await open(ctx, ROOT + '?layout=us-federal');
        s = await state(p);
        check(s.notice && s.layout === 'de-lebenslauf' && s.name === 'Offline Person' && s.search === '', 'offline, a CV stored: the notice offers the layout; nothing changes');
        await ctx.close();
      } finally { sw.close(); }
    }
    // 7. from file://
    {
      const ctx = await browser.newContext(); await ctx.addInitScript(welcomed);
      const p = await open(ctx, FILE + '?layout=kr-standard');
      const s = await state(p);
      check(s.layout === 'kr-standard' && s.search === '', `from file://: ?layout=kr-standard opens in that layout and leaves the address (${s.search || 'removed'})`);
      await ctx.close();
    }
  } finally { srv.close(); }
});

G('pwa', async () => {
  // Installable app (manifest, service worker, offline) — served over HTTP, as deployed
  {
    const http = await import('node:http');
    const pageDir = process.env.PCV_PAGE ? dirname(process.env.PCV_PAGE) : root;
    const indexFile = process.env.PCV_PAGE ? basename(process.env.PCV_PAGE) : 'index.html';
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown' };
    const server = http.createServer((req, res) => {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (path.endsWith('/')) path += indexFile;
      const file = join(pageDir, path);
      if (!file.startsWith(pageDir) || !existsSync(file)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
    const wp = await ctx.newPage();
    await wp.goto(base); await wp.waitForFunction(() => window.PCV && window.PCV.app);
    await wp.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await ctx.newCDPSession(wp);
    const man = await cdp.send('Page.getAppManifest'), inst = await cdp.send('Page.getInstallabilityErrors');
    check(man.errors.length === 0 && inst.installabilityErrors.length === 0, 'installable: manifest and service worker accepted (' + JSON.stringify(inst.installabilityErrors) + ')');
    await wp.reload(); await wp.waitForFunction(() => window.PCV && window.PCV.app);
    await ctx.setOffline(true);
    await wp.reload(); const offline = await wp.waitForFunction(() => window.PCV && window.PCV.app, null, { timeout: 15000 }).then(() => true, () => false);
    check(offline, 'works offline after the first visit');
    await ctx.close(); server.close();
  }
});

G('a11y', async () => {
  // Dark mode, accessibility, RTL (Task 12)
  {
    const { devices } = createRequire(import.meta.url)('playwright');
    const URL_ = 'file://' + (process.env.PCV_PAGE || join(root, 'index.html'));
    const welcomed = () => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } };
    const lum = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const dctx = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } });
    await dctx.addInitScript(welcomed);
    const dp = await dctx.newPage();
    await dp.goto(URL_); await dp.waitForFunction(() => window.PCV && window.PCV.app);
    const dark = await dp.evaluate(() => {
      const css = (el, p) => getComputedStyle(el)[p];
      const mk = (cls, tag = 'div', parent = document.querySelector('#editor')) => { const e = document.createElement(tag); e.className = cls; e.textContent = 'x'; parent.append(e); return e; };
      const panelBg = css(document.querySelector('header.bar'), 'backgroundColor');
      const probes = {};
      for (const [k, cls] of [['note', 'field-note'], ['stale', 'stale'], ['marker', 'marker'], ['badge', 'cv-badge'], ['review', 'marker review']]) {
        const e = mk(cls); let bg = css(e, 'backgroundColor'); if (bg === 'rgba(0, 0, 0, 0)') bg = panelBg;
        probes[k] = { fg: css(e, 'color'), bg }; e.remove();
      }
      { const t = document.createElement('div'); t.className = 'toast error'; t.textContent = 'x'; document.querySelector('#toasts').append(t); probes.toastError = { fg: css(t, 'color'), bg: css(t, 'backgroundColor') }; t.remove(); }
      const logo = document.querySelector('.logo'), prim = document.querySelector('#export-btn');
      return { body: css(document.body, 'backgroundColor'), panelBg, accent: css(logo, 'color'), prim: { fg: css(prim, 'color'), bg: css(prim, 'backgroundColor') },
        muted: css(document.querySelector('.saved'), 'color'), input: (() => { const i = document.querySelector('#editor input[type=text], #editor input:not([type])'); return i ? css(i, 'backgroundColor') : null; })(), probes };
    });
    check(lum(dark.body) < 0.2 && lum(dark.panelBg) < 0.2, `dark mode: the page and panels are dark (${dark.body}, ${dark.panelBg})`);
    check(dark.input && lum(dark.input) < 0.2, 'dark mode: inputs are dark: ' + dark.input);
    check(contrast(dark.accent, dark.panelBg) >= 4.5, `dark mode: accent text on the panel has contrast ${contrast(dark.accent, dark.panelBg).toFixed(1)} (>= 4.5)`);
    check(contrast(dark.prim.fg, dark.prim.bg) >= 4.5 && contrast(dark.muted, dark.panelBg) >= 4.5, `dark mode: the primary button (${contrast(dark.prim.fg, dark.prim.bg).toFixed(1)}) and muted text (${contrast(dark.muted, dark.panelBg).toFixed(1)}) read`);
    const probeBad = Object.entries(dark.probes).filter(([, v]) => contrast(v.fg, v.bg) < 4.5).map(([k, v]) => `${k} ${contrast(v.fg, v.bg).toFixed(1)}`);
    check(!probeBad.length, 'dark mode: inline notes, stale prompt and markers keep 4.5:1 contrast: ' + (probeBad.join(', ') || 'all ok'));
    await dp.evaluate(() => { const { PCV } = window, a = PCV.app; a.switchTo(PCV.cvs.createCV(a.doc, { applyingTo: 'Dark Co' })); });
    await dp.waitForSelector('#pdf-view .pdf-page canvas', { timeout: 60000 }).catch(() => {});
    const sheet = await dp.evaluate(() => { const p = document.querySelector('#pdf-view .pdf-page'); return p ? getComputedStyle(p).backgroundColor : null; });
    check(sheet === 'rgb(255, 255, 255)', 'dark mode: the preview sheets stay white: ' + sheet);
    const live = await dp.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((e) => e.textContent).filter((t) => /^Editing: /.test(t)));
    check(live.length === 1 && /Dark Co/.test(live[0]), 'switching CV updates the live region: ' + JSON.stringify(live));
    // Arabic: the name-split choices in the interface's direction (no dir=auto: a message can start with Latin letters), the names in <bdi>
    await dp.evaluate(() => { window.PCV.app.switchTo(null); window.PCV.app.model = window.PCV.model.sample('ar'); });
    const rtl = await dp.evaluate(() => { const o = [...document.querySelectorAll('#editor .split-opt')]; return { n: o.length, ok: o.every((l) => !l.hasAttribute('dir')) && o.filter((l) => l.querySelector('bdi[translate="no"]')).length === o.length - 1, name: !!document.querySelector('#editor fieldset.splits') }; });
    check(rtl.n > 0 && rtl.ok, `Arabic sample: ${rtl.n} name-split options, in the interface's direction, the names isolated (<bdi>)`);
    // the PDF preview has a text alternative
    await dp.evaluate(() => window.PCV.app.switchTo(window.PCV.app.doc.meta.polyglotcv.cvs[0].id));
    const alt = await dp.evaluate(() => { const v = document.querySelector('#pdf-view'); return { label: v.getAttribute('aria-label'), link: !!document.querySelector('#read-as-text') }; });
    check(/page/.test(alt.label || '') && alt.label.length > 'PDF'.length + 8 && alt.link, 'the Preview is labelled with the CV title and page count: ' + alt.label);
    await dp.click('#read-as-text');
    const web = await dp.evaluate(() => ({ tab: document.querySelector('[data-tab=formats]').getAttribute('aria-selected'), fmt: document.querySelector('#format-select').value }));
    check(web.tab === 'true' && web.fmt === 'hresume', 'Read as text opens Formats → Web page (hResume)');
    // printing: Ctrl+P opens the CV's PDF; the print stylesheet only carries a note
    await dp.click('[data-tab=preview]');
    await dp.evaluate(() => { window.__opened = []; window.open = () => ({ set location(v) { window.__opened.push(String(v)); }, close() {} }); });
    await dp.keyboard.press('Control+P');
    await dp.waitForFunction(() => window.__opened.length, null, { timeout: 60000 }).catch(() => {});
    const printed = await dp.evaluate(async () => { const u = window.__opened[0]; if (!u || !/^blob:/.test(u)) return u || null; return new TextDecoder().decode((await (await fetch(u)).arrayBuffer()).slice(0, 5)); });
    check(printed === '%PDF-', 'Ctrl+P opens the CV’s PDF instead of printing the app: ' + printed);
    await dp.emulateMedia({ media: 'print' });
    const pr = await dp.evaluate(() => ({ editor: document.querySelector('#editor').getClientRects().length, bar: document.querySelector('header.bar').getClientRects().length, note: getComputedStyle(document.body, '::before').content }));
    check(!pr.editor && !pr.bar && /Export/.test(pr.note), 'print stylesheet: no app chrome, a note pointing to Export → PDF: ' + pr.note);
    await dp.emulateMedia({ media: null });
    await dctx.close();

    // Tailor / Translate are in the accessibility tree at rest, appear without moving anything
    const rp = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await rp.addInitScript(welcomed);
    await rp.goto(URL_); await rp.waitForFunction(() => window.PCV && window.PCV.app);
    await rp.evaluate(() => { const { PCV } = window, a = PCV.app; a.doc = PCV.model.sample('en'); a.switchTo(PCV.cvs.createCV(a.doc, { applyingTo: 'Reveal Co' })); });
    const geo = () => rp.evaluate(() => { const w = document.querySelector('#w-f-basics-summary'), n = w.nextElementSibling || w.parentElement; return { h: Math.round(w.getBoundingClientRect().height), next: Math.round(n.getBoundingClientRect()[w.nextElementSibling ? 'top' : 'bottom'] - w.getBoundingClientRect().top) }; });
    const inTree = await rp.locator('#w-f-basics-summary').getByRole('button', { name: /Tailor/ }).count();
    const g0 = await geo();
    await rp.focus('#f-basics-summary');
    const g1 = await geo();
    const tb = await rp.locator('#w-f-basics-summary button.tailor').boundingBox();
    check(inTree === 1, 'Tailor is in the accessibility tree while its field is not focused');
    check(g0.h === g1.h && g0.next === g1.next && tb && tb.width > 40 && tb.height >= 40, `Tailor appears on focus without moving anything (${JSON.stringify(g0)} → ${JSON.stringify(g1)}; target ${tb && Math.round(tb.width)}×${tb && Math.round(tb.height)})`);
    await rp.close();

    // overlap: while a field or bullet is focused or hovered, no control next to it is covered
    const covered = (pg) => pg.evaluate(() => {
      const bad = [];
      for (const e of document.querySelectorAll('#editor button, #editor input, #editor select, #editor textarea, #editor summary')) {
        if (e.closest('.cv-reveal') || e.type === 'hidden' || e.type === 'file') continue;
        const r = e.getBoundingClientRect();
        if (r.width < 3 || r.height < 3 || r.bottom < 0 || r.top > innerHeight) continue;
        const x = r.left + r.width / 2, y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1), t = document.elementFromPoint(x, y);
        if (t && !t.closest('header.bar, .editing-bar, .pane-switch, .menu-list') && !(e.contains(t) || t.contains(e) || (e.labels && [...e.labels].some((l) => l.contains(t))))) bad.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}${e.getAttribute('aria-label') ? ' “' + e.getAttribute('aria-label').slice(0, 30) + '”' : ''} under ${t.tagName.toLowerCase()}.${String(t.className).split(' ')[0]} ${t.getAttribute('aria-label') || t.textContent.slice(0, 20)}; ${e.id}`);
      }
      return [...new Set(bad)];
    });
    for (const [name, opts, hover] of [['Pixel 7', devices['Pixel 7'], false], ['desktop', { viewport: { width: 1280, height: 900 } }, true]]) {
      const ctx = await browser.newContext(opts); await ctx.addInitScript(welcomed);
      const op = await ctx.newPage(); await op.goto(URL_); await op.waitForFunction(() => window.PCV && window.PCV.app);
      await op.evaluate(() => { const { PCV } = window, a = PCV.app; a.doc = PCV.model.sample('en'); a.switchTo(PCV.cvs.createCV(a.doc, { applyingTo: 'Overlap Co' })); document.querySelectorAll('#editor details').forEach((d) => { d.open = true; }); });
      const targets = ['#f-basics-summary', ...(await op.$$eval('#editor .field:has(button.tip) :is(input[type=text],textarea)', (l) => l.slice(0, 8).map((e) => '#' + CSS.escape(e.id)))), ...(await op.$$eval('#editor li.bullet input[type=text]', (l) => l.slice(0, 4).map((e) => '#' + CSS.escape(e.id))))];
      const bad = [];
      for (const t of targets) {
        await op.locator(t).focus(); bad.push(...(await covered(op)).map((x) => `focus ${t}: ${x}`));
        if (hover) { await op.locator(t).hover(); bad.push(...(await covered(op)).map((x) => `hover ${t}: ${x}`)); }
      }
      check(targets.length > 6 && !bad.length, `${name}: while a field or bullet is focused${hover ? ' or hovered' : ''}, nothing next to it is covered (${targets.length} checked)` + (bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''));
      if (name === 'desktop') {
        const menus = [];
        for (const id of ['export-btn', 'more-btn', 'switcher-btn']) {
          const g = () => op.getAttribute('#' + id, 'aria-expanded'), pop = await op.getAttribute('#' + id, 'aria-haspopup'), a = await g();
          await op.click('#' + id); const b = await g(); await op.click('#' + id); const c = await g();
          menus.push(pop === (id === 'export-btn' ? 'dialog' : 'menu') && a === 'false' && b === 'true' && c === 'false');
        }
        check(menus.every(Boolean), 'menu buttons (Export: dialog; ⋯, CV switcher: menu) have aria-haspopup and a toggling aria-expanded');
      }
      await ctx.close();
    }

    // phones: every interactive control is at least 44 × 44 px
    const wtext = readFileSync(join(root, 'index.html'), 'utf8').match(/<dialog id="welcome"[\s\S]*?<\/dialog>/)[0];
    check(/Tailor/.test(wtext) && /focus/.test(wtext), 'the welcome mentions that Tailor appears when a field is focused');
    for (const dev of ['Pixel 7']) {
      const ctx = await browser.newContext({ ...devices[dev] });
      await ctx.addInitScript(welcomed);
      const mp = await ctx.newPage();
      await mp.goto(URL_); await mp.waitForFunction(() => window.PCV && window.PCV.app);
      const scan = () => mp.evaluate(() => {
        document.querySelectorAll('#editor details').forEach((d) => { d.open = true; });
        const sel = 'button, input, select, textarea, summary, a[href], [role=tab]';
        const small = [];
        for (const e of document.querySelectorAll(['#editor', 'header.bar', '.editing-bar', '.pane-switch'].map((r) => r + ' *').join(','))) {
          if (!e.matches(sel) || e.type === 'hidden' || e.type === 'file') continue;
          let r = e.getBoundingClientRect();
          if (e.matches('input[type=checkbox], input[type=radio]')) { const l = e.closest('label'); if (l) { const lr = l.getBoundingClientRect(); r = { width: Math.max(r.width, lr.width), height: Math.max(r.height, lr.height) }; } }
          if (r.width < 3 || r.height < 3 || getComputedStyle(e).visibility === 'hidden' || e.closest('.sr-only, [hidden]')) continue;
          if (r.width < 43.5 || r.height < 43.5) small.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ')[0]} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        return [...new Set(small)];
      });
      await mp.evaluate(() => { const { PCV } = window, a = PCV.app; a.doc = PCV.model.sample('en'); });
      const smallMaster = await scan();
      check(!smallMaster.length, `${dev}: master form, header: every control is at least 44×44 px` + (smallMaster.length ? ': ' + smallMaster.slice(0, 12).join('; ') : ''));
      await mp.evaluate(() => { const { PCV } = window, a = PCV.app; a.switchTo(PCV.cvs.createCV(a.doc, { applyingTo: 'Touch Co' })); });
      const smallCv = await scan();
      check(!smallCv.length, `${dev}: a CV’s form and This CV panel: every control is at least 44×44 px` + (smallCv.length ? ': ' + smallCv.slice(0, 12).join('; ') : ''));
      // the Export panel: a sheet within the screen, no page shift, every control 44 px
      const y0 = await mp.evaluate(() => document.querySelector('#editor').getBoundingClientRect().top);
      await mp.click('#export-btn'); await mp.click('#export-data-btn');
      const ep = await mp.evaluate(() => {
        const p = document.querySelector('#export-panel').getBoundingClientRect(), small = [];
        for (const e of document.querySelectorAll('#export-panel button, #export-panel input')) {
          let r = e.getBoundingClientRect();
          if (e.matches('input')) { const lr = e.closest('label').getBoundingClientRect(); r = { width: lr.width, height: lr.height }; }
          if (r.width < 43.5 || r.height < 43.5) small.push(`${e.id || e.className} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        return { left: p.left, right: innerWidth - p.right, bottom: p.bottom <= innerHeight, small, y: document.querySelector('#editor').getBoundingClientRect().top };
      });
      check(ep.left >= 0 && ep.right >= 0 && ep.bottom && !ep.small.length && ep.y === y0, `${dev}: the Export panel fits the screen, moves nothing, every control is at least 44×44 px` + (ep.small.length ? ': ' + ep.small.join('; ') : ''));
      await ctx.close();
    }
  }
});

G('form-layout', async () => {
  // Form layout, every sample in the master and a CV view, desktop and phone: no stray text ("null" and the like), each
  // hint (i) on its label's last line, the controls of the fields side by side in a grid ending on one line
  {
    const { devices } = createRequire(import.meta.url)('playwright');
    const URL_ = 'file://' + (process.env.PCV_PAGE || join(root, 'index.html'));
    for (const [dev, opts] of [['desktop', { viewport: { width: 1440, height: 1000 } }], ['Pixel 7', devices['Pixel 7']]]) {
      const ctx = await browser.newContext(opts);
      await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
      const lp = await ctx.newPage();
      lp.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      await lp.goto(URL_); await lp.waitForFunction(() => window.PCV && window.PCV.app);
      const bad = { text: [], tip: [], row: [] };
      let tips = 0, rows = 0;
      for (const sample of ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all']) for (const view of ['master', 'cv']) {
        const r = await lp.evaluate(({ sample, view }) => {
          const { PCV } = window, a = PCV.app, C = PCV.cvs;
          a.doc = PCV.model.sample(sample);
          if (view === 'cv') { // another language (Translate), a stale tailored field, a new master entry
            const d = a.doc, id = C.createCV(d, { layout: 'default', locale: sample === 'all' ? 'fr' : 'de', applyingTo: 'Layout Co' });
            if (d.basics.summary) { C.setOverride(d, id, 'basics.summary', 'Mine.'); d.basics.summary += ' Changed.'; }
            C.addEntry(d, 'languages', { language: 'Esperanto' });
            a.switchTo(id);
          } else a.switchTo(null);
          const ed = document.querySelector('#editor');
          ed.querySelectorAll('details').forEach((x) => { x.open = true; });
          const out = { text: [], tip: [], row: [], tips: 0, rows: 0 }, where = (n) => (n.closest('[id]') || {}).id;
          const tw = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
          for (let n; (n = tw.nextNode());) if (/^\s*(null|undefined|\[object Object\])\s*$/.test(n.data)) out.text.push(`${sample}/${view}: "${n.data.trim()}" in #${where(n.parentElement)}`);
          for (const b of ed.querySelectorAll('button.tip')) {
            const row = b.closest('.label-row'), lab = row && [...row.children].find((c) => !c.classList.contains('tip-wrap'));
            if (!lab || !b.getClientRects().length) continue;
            const rg = document.createRange(); rg.selectNodeContents(lab);
            const lines = [...rg.getClientRects()].filter((x) => x.width > 0), last = lines[lines.length - 1], s = b.firstElementChild.getBoundingClientRect(), mid = (s.top + s.bottom) / 2;
            out.tips++;
            if (!last || mid < last.top - 1 || mid > last.bottom + 1) out.tip.push(`${sample}/${view}: ${b.getAttribute('aria-label').slice(0, 40)}`);
          }
          const single = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]), select';
          for (const g of ed.querySelectorAll('.grid, .cefr')) {
            if (!g.getClientRects().length) continue;
            const byTop = new Map();
            for (const k of g.children) {
              const c = k.matches('.cefr>label') ? k.querySelector('select') : k.matches('.field') ? k.querySelector(':scope > .field-body > :is(' + single + '), :scope > :is(' + single + ')') : null;
              if (!c || !c.getClientRects().length) continue;
              const t = Math.round(k.getBoundingClientRect().top);
              (byTop.get(t) || byTop.set(t, []).get(t)).push(c);
            }
            for (const cs of byTop.values()) {
              if (cs.length < 2) continue;
              out.rows++;
              const b = cs.map((c) => c.getBoundingClientRect().bottom);
              if (Math.max(...b) - Math.min(...b) > 2) out.row.push(`${sample}/${view}: ${cs.map((c) => c.id).join(' ')} (${b.map(Math.round).join(', ')})`);
            }
          }
          return out;
        }, { sample, view });
        for (const k of ['text', 'tip', 'row']) bad[k].push(...r[k]);
        tips += r.tips; rows += r.rows;
      }
      check(!bad.text.length, `${dev}: no "null", "undefined" or "[object Object]" text in the form (every sample, master and CV view)` + (bad.text.length ? ': ' + bad.text.slice(0, 6).join('; ') : ''));
      check(tips > 200 && !bad.tip.length, `${dev}: every hint (i) is on its label’s last line (${tips} checked)` + (bad.tip.length ? ': ' + bad.tip.slice(0, 6).join('; ') : ''));
      check(rows > (dev === 'desktop' ? 50 : 10) && !bad.row.length, `${dev}: controls side by side in a grid end on one line, ±2 px (${rows} rows)` + (bad.row.length ? ': ' + bad.row.slice(0, 6).join('; ') : ''));
      await ctx.close();
    }
  }
});

/** The tour of every screen of the app in one interface language (the group i18n; the real languages’ groups (I18N_GROUPS) show the same states): `look` records, per
 *  state, text outside the catalog (pseudo-locales), anything sticking out sideways and, with opts.layout, every text
 *  cut, clipped, ellipsized or overlapping (layoutScan); opts.shots: a screenshot of every state (i18n-shots/<lang>/). */
function i18nKit(opts = {}) {
  const { devices } = createRequire(import.meta.url)('playwright');
  const URL_ = 'file://' + (process.env.PCV_PAGE || join(root, 'index.html'));
  const shots = join(out, 'i18n-shots'); mkdirSync(shots, { recursive: true });
  const cur = { lang: '', dev: '', n: 0 };
  const welcomed = () => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } };
  /** Visible text and labels outside the catalog: [where, text]. A text node or attribute with Latin letters must carry
   *  the pseudo-locale's brackets (a whole message, parameters inside); fragments of one message around a link or a name
   *  have no Latin letters left (accented). The person's own text, names (translate="no"), names from Intl
   *  (data-l10n="intl") and the CV itself (the preview, the web page, the formats' code) are not the interface's. */
  const scan = () => window.__i18nScan();
  const install = () => {
    window.__i18nScan = () => {
      // (a message's values: in a right-to-left interface each in a <bdi data-param>, inside the message's brackets)
      const SKIP = '[translate="no"], [data-l10n="intl"], bdi[data-param], #page, #pdf-view, #format-code, .pcv-resume, datalist, script, style, noscript, [hidden], dialog:not([open])';
      const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('details:not([open]) > :not(summary)'); };
      // a text must be pseudo-marked entirely: with every ⟦…⟧ message taken out (and the parts of one message cut by a
      // link or a name: before an unmatched ⟧, after an unmatched ⟦), no Latin letter may be left
      const latin = (t) => {
        let r = t, was;
        do { was = r; r = r.replace(/⟦[^⟦⟧]*⟧/g, ''); } while (r !== was);
        return /[A-Za-z]/.test(r.replace(/⟦[^⟧]*$/, '').replace(/^[^⟦]*⟧/, ''));
      };
      const bad = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode());) {
        const el = n.parentElement;
        if (!el || !latin(n.nodeValue) || el.closest(SKIP) || el.closest('select') || !shown(el)) continue;
        bad.push(['text', n.nodeValue.trim().slice(0, 80), el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.className ? '.' + String(el.className).split(' ')[0] : '')]);
      }
      for (const sel of document.querySelectorAll('select')) { // the chosen option is what a closed select shows
        const o = sel.selectedOptions[0];
        if (o && latin(o.textContent) && !sel.closest(SKIP) && !o.closest(SKIP) && shown(sel)) bad.push(['option', o.textContent.slice(0, 80), '#' + sel.id]);
      }
      for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
        if (el.closest(SKIP) || !shown(el)) continue;
        for (const a of ['aria-label', 'title', 'placeholder']) { const v = el.getAttribute(a); if (v && latin(v)) bad.push([a, v.slice(0, 80), el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')]); }
      }
      const vw = document.documentElement.clientWidth, wide = [];
      for (const el of document.querySelectorAll('button, label, h1, h2, h3, p, summary, select, input, textarea, .menu-list, .export-panel, dialog[open], .notice, .toast, .field, li')) {
        if (!shown(el) || el.closest('#pdf-view, #page, .pcv-resume, #format-code')) continue;
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 || r.left < -1) wide.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} ${Math.round(r.left)}…${Math.round(r.right)} “${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40)}”`);
      }
      return { bad, wide, scroll: document.documentElement.scrollWidth, vw };
    };
  };
  const report = { bad: new Map(), wide: new Map(), layout: new Map(), rtl: new Map(), states: 0 };
  const look = async (p, what, scanOpts = {}) => {
    if (!/toast/i.test(what)) await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); // (a toast belongs to its own state)
    const r = await p.evaluate(scan);
    report.states++;
    for (const b of r.bad) report.bad.set(b.join(' | '), what);
    for (const x of r.wide) report.wide.set(x, what);
    if (r.scroll > r.vw + 1) report.wide.set(`page ${r.scroll} px wide`, what);
    if (opts.layout) { for (const x of await p.evaluate(layoutScan, { english: true, ...scanOpts })) if (!report.layout.has(x)) report.layout.set(x, what); }
    else if (cur.lang === 'ar-XB') for (const x of await p.evaluate(layoutScan, { only: 'rtl' })) if (!report.rtl.has(x)) report.rtl.set(x, what); // (right to left: values isolated, messages rtl, code ltr …)
    if (opts.shots) {
      const dir = join(shots, cur.lang); mkdirSync(dir, { recursive: true });
      await p.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); }))); // (every image painted)
      await p.screenshot({ path: join(dir, `${cur.dev}-${String(++cur.n).padStart(2, '0')}-${what.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase()}.png`) });
    }
  };
  const open = async (ctx, query = '', base = URL_) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await p.goto(base + query); await p.waitForFunction(() => window.PCV && window.PCV.app);
    await p.evaluate(install);
    return p;
  };
  const closeDialogs = (p) => p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  /** Every screen of the app in one pseudo-locale on one device: [what, async action] in order. */
  async function tour(lang, dev) {
    Object.assign(cur, { lang, dev, n: 0 });
    const ctx = await browser.newContext(Object.assign(dev === 'mobile' ? { ...devices['Pixel 5'], viewport: { width: 360, height: 740 } } : { viewport: { width: 1280, height: 900 } }, { permissions: ['clipboard-read', 'clipboard-write'] }));
    await serveFonts(ctx);
    await ctx.addInitScript(welcomed);
    const p = await open(ctx, '?ui-lang=' + lang);
    const L = await p.evaluate(() => [window.PCV.ui.lang, document.documentElement.lang, document.documentElement.dir]);
    check(L[0] === lang && L[1] === lang && L[2] === (lang === 'ar-XB' ? 'rtl' : 'ltr'), `${lang} ${dev}: ?ui-lang= sets the interface language, <html lang> and dir: ${L.join(' ')}`);
    const edit = async () => { if (dev === 'mobile') await p.click('.pane-switch [data-pane="edit"]'); };
    const prev = async () => { if (dev === 'mobile') await p.click('.pane-switch [data-pane="preview"]'); };
    const expand = () => p.evaluate(() => { document.querySelectorAll('#editor details').forEach((d) => { d.open = true; }); document.querySelectorAll('#editor button.tip[aria-expanded="false"]').forEach((b) => b.click()); });
    // the master with every field
    await p.evaluate(() => { window.PCV.app.doc = window.PCV.cvs.migrate(window.PCV.model.sample('all')); window.PCV.app.switchTo(null); });
    await expand(); await look(p, 'master, every group open');
    await p.screenshot({ path: join(shots, `${lang}-${dev}-master.png`), fullPage: false });
    // a CV in another language, with a tailored field the master changed since, a translation to do and new entries
    await p.evaluate(() => {
      const { PCV } = window, a = PCV.app, C = PCV.cvs, d = a.doc;
      const id = C.createCV(d, { layout: 'de-lebenslauf', locale: 'fr', applyingTo: 'Example Co' });
      C.setOverride(d, id, 'basics.label', 'Tailored headline');
      d.basics.label = 'Changed in the master';
      C.addEntry(d, 'work', { position: 'New role', name: 'Example Ltd' });
      a.switchTo(id); a.refresh();
    });
    await expand(); await look(p, 'a CV: tailored, stale, translation, new entries');
    const titles = await p.evaluate(() => { const { PCV } = window, d = PCV.app.doc, C = PCV.cvs; const a = C.createCV(d, { layout: 'us-federal', locale: 'en-US' }), b = C.duplicateCV(d, a); return d.meta.polyglotcv.cvs.filter((c) => [a, b].includes(c.id)).map((c) => c.title); });
    check(titles.length === 2 && titles.every((x) => !/[⟦⟧\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(x)) && titles[0] === 'US federal resume (en-US)' && titles[1] === 'US federal resume (en-US) (copy)',
      `${lang} ${dev}: default CV titles (stored data) are in the CV’s language, not the interface’s, without bidi controls: ${titles.join(' | ')}`);
    await p.screenshot({ path: join(shots, `${lang}-${dev}-cv.png`), fullPage: false });
    // menus, the Export panel, the Formats tab with the notes
    for (const [what, sel] of [['CV switcher menu', '#switcher-btn'], ['⋯ menu', '#more-btn']]) {
      await p.click(sel); await look(p, what);
      if (what === '⋯ menu') await p.screenshot({ path: join(shots, `${lang}-${dev}-menu.png`) });
      await p.keyboard.press('Escape');
    }
    await p.click('#export-btn'); await p.click('#export-data-btn'); await look(p, 'Export panel');
    await p.screenshot({ path: join(shots, `${lang}-${dev}-export.png`) });
    await p.keyboard.press('Escape');
    await prev();
    await p.click('#tab-btn-formats'); await p.waitForFunction(() => document.querySelector('#format-valid').dataset.state !== 'pending', null, { timeout: 30000 }).catch(() => {});
    await p.evaluate(() => { const d = document.querySelector('#warnings details'); if (d) d.open = true; });
    await look(p, 'Formats tab and notes');
    await p.click('#format-copy'); await p.waitForSelector('.toast', { timeout: 5000 }).catch(() => {}); await look(p, 'Copy toast');
    await p.click('#tab-btn-preview');
    await p.waitForFunction(() => /\d/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 90000 }).catch(() => {});
    await look(p, 'Preview');
    await p.screenshot({ path: join(shots, `${lang}-${dev}-preview.png`) });
    // zoomed in (Ctrl + wheel, as a pinch): every part of the pages can be scrolled to (the rtl scan), in both directions
    const zoom = await p.evaluate(async () => {
      const v = document.querySelector('#pdf-view'), r = v.getBoundingClientRect();
      for (let i = 0; i < 3; i++) v.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, ctrlKey: true, clientX: r.left + r.width / 2, clientY: r.top + 40, bubbles: true, cancelable: true }));
      await new Promise((ok) => setTimeout(ok, 100));
      const before = v.scrollLeft; v.scrollLeft = -1e6; const a = v.scrollLeft; v.scrollLeft = 1e6; const b = v.scrollLeft; v.scrollLeft = before;
      return { range: Math.abs(b - a), sw: v.scrollWidth, cw: v.clientWidth, w: Math.round(v.firstElementChild.getBoundingClientRect().width) };
    });
    check(zoom.w > zoom.cw * 1.5 && zoom.range >= zoom.w - zoom.cw - 40, `${lang} ${dev}: a zoomed preview can be panned across the whole page (${JSON.stringify(zoom)})`);
    await look(p, 'Preview zoomed in');
    await p.evaluate(() => { const v = document.querySelector('#pdf-view'); for (let i = 0; i < 3; i++) v.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, ctrlKey: true, bubbles: true, cancelable: true })); });
    await edit();
    // dialogs: from the menus, each opened, read and closed
    const dialogs = [['New CV', '#switcher-btn', 'New CV'], ['Rename', '#switcher-btn', 'rename'], ['Delete', '#switcher-btn', 'delete'], ['Samples', '#more-btn', 'samples'],
      ['Source', '#more-btn', 'source'], ['Language', '#more-btn', 'language'], ['About', '#more-btn', 'about']];
    for (const [what, btn, which] of dialogs) {
      await p.click(btn);
      await p.evaluate((which) => {
        const items = [...document.querySelectorAll('[role=menuitem]')].filter((x) => x.offsetParent);
        const pick = { 'New CV': 0, rename: 2, delete: 3, samples: 2, source: 3, language: 4, about: 5 }[which];
        (which === 'New CV' ? items[0] : items[pick]).click();
      }, which);
      await p.waitForSelector('dialog[open]');
      await look(p, what + ' dialog');
      if (what === 'Source') { await p.fill('#json-edit', '[1, 2]'); await p.waitForTimeout(400); await look(p, 'Source dialog: not applied'); await p.click('#json-dialog button[value="apply"]'); await look(p, 'Source dialog: refused'); }
      if (what === 'Language') await p.screenshot({ path: join(shots, `${lang}-${dev}-language.png`) });
      await closeDialogs(p);
    }
    // a backup's toast, the import question, the "replace everything" question
    await p.click('#more-btn'); await p.evaluate(() => [...document.querySelectorAll('#more-menu [role=menuitem]')][1].click());
    await p.waitForSelector('.toast'); await look(p, 'toast');
    await p.setInputFiles('#import-input', { name: 'resume.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ basics: { name: 'Imported Person' } })) });
    await p.waitForSelector('dialog[open]'); await look(p, 'import question'); await closeDialogs(p);
    await p.click('#more-btn'); await p.evaluate(() => [...document.querySelectorAll('#more-menu [role=menuitem]')][2].click());
    await p.waitForSelector('dialog[open]'); await p.click('dialog[open] button[value="en"]');
    await p.waitForSelector('dialog[open]'); await look(p, 'replace everything question'); await closeDialogs(p);
    // another tab saved while this one has edits: the conflict notice
    await p.evaluate(() => { const a = window.PCV.app; a.doc.basics.summary = 'Edited here'; });
    await p.fill('#f-basics-label', 'Edited here').catch(() => {});
    await p.evaluate(() => { const C = window.PCV.cvs, d = JSON.parse(JSON.stringify(window.PCV.app.doc)); d.basics.name = 'Other tab'; C.save(d, undefined, { rev: 999, by: 'other', at: Date.now() }); window.dispatchEvent(new StorageEvent('storage', { key: C.STORAGE_KEY, storageArea: localStorage })); });
    await p.waitForSelector('#storage-conflict', { timeout: 5000 }).catch(() => {});
    await p.evaluate(() => { const n = document.querySelector('#storage-conflict'); if (n) n.scrollIntoView({ block: 'start' }); window.scrollTo(0, 0); });
    await look(p, 'conflict notice');
    await p.screenshot({ path: join(shots, `${lang}-${dev}-notice.png`) });
    await p.click('#storage-conflict .notice-actions button >> nth=0').catch(() => {});
    await p.waitForSelector('#storage-undo', { timeout: 5000 }).catch(() => {});
    await look(p, 'undo notice after loading the other tab’s version');
    // a field's Tailor and Translate (shown while it is focused) in a CV in another language
    await p.evaluate(() => { const a = window.PCV.app; const c = a.doc.meta.polyglotcv.cvs.find((x) => x.settings.locale === 'fr'); if (c) a.switchTo(c.id); });
    await p.focus('#editor .untranslated input, #editor .untranslated textarea').catch(() => {});
    await look(p, 'Tailor and Translate shown on a field');
    await ctx.close();
    // a link for a layout while CVs are stored; the welcome; a local file's empty storage
    {
      const c2 = await browser.newContext(dev === 'mobile' ? { ...devices['Pixel 5'], viewport: { width: 360, height: 740 } } : { viewport: { width: 1280, height: 900 } });
      await serveFonts(c2);
      const w = await open(c2, '?ui-lang=' + lang);
      await w.waitForSelector('#welcome[open]'); await look(w, 'welcome');
      for (let i = 0; i < 2; i++) { await w.click('#welcome-next'); await look(w, 'welcome step ' + (i + 2)); }
      await w.click('#welcome dialog button[value="sample"], #welcome button[value="sample"]');
      await w.evaluate(() => window.PCV.app.switchTo(null));
      await w.waitForTimeout(600);
      const l2 = await open(c2, '?ui-lang=' + lang + '&layout=de-lebenslauf');
      await l2.waitForSelector('#layout-offer'); await look(l2, 'layout link notice');
      await c2.close();
      const c3 = await browser.newContext({ viewport: dev === 'mobile' ? { width: 360, height: 740 } : { width: 1280, height: 900 } });
      await c3.addInitScript(() => { try { sessionStorage.setItem('polyglotcv:had', '1'); localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
      const b3 = await open(c3, '?ui-lang=' + lang);
      await b3.waitForSelector('#storage-blank', { timeout: 5000 }).catch(() => {});
      await look(b3, 'empty storage notice (file://)');
      await b3.click('#storage-blank button[data-i18n="storage.fresh"]').catch(() => {});
      await b3.waitForSelector('#fresh-ask[open]', { timeout: 5000 }).catch(() => {});
      await look(b3, 'start fresh question');
      await c3.close();
    }
  }
  return { devices, URL_, shots, welcomed, install, report, look, open, closeDialogs, tour, cur };
}
G('i18n', async () => {
  // The interface language (js/ui.js, js/i18n/): the pseudo-locales on every screen, dialog, menu and notice (en-XA:
  // every message accented, longer and bracketed ⟦…⟧, so text that bypasses the catalog shows; ar-XB: right to left,
  // mirrored), no sideways overflow on a 360 px phone; switching the language at once and keeping the choice.
  const { devices, URL_, shots, welcomed, install, report, look, open, closeDialogs, tour } = i18nKit();
  for (const lang of ['en-XA', 'ar-XB']) for (const dev of ['desktop', 'mobile']) {
    report.bad.clear(); report.wide.clear(); report.rtl.clear(); report.states = 0;
    try { await tour(lang, dev); } catch (e) { check(false, `${lang} ${dev}: the tour of every screen ran: ${e.stack || e}`); }
    const bad = [...report.bad].map(([k, v]) => `${v}: ${k}`), wide = [...report.wide].map(([k, v]) => `${v}: ${k}`), rtl = [...report.rtl].map(([k, v]) => `${v}: ${k}`);
    if (rtl.length) writeFileSync(join(out, `rtl-${lang}-${dev}.txt`), rtl.join('\n') + '\n'); // (the whole list)
    if (lang === 'ar-XB') check(!rtl.length, `${lang} ${dev}: right to left on every screen — values isolated, messages right to left, code and addresses left to right, nothing glued, aligned away or out of reach` + (rtl.length ? ` — ${rtl.length} (all in rtl-${lang}-${dev}.txt): ` + rtl.slice(0, 12).join(' ‖ ') : ''));
    check(report.states >= 27 && !bad.length, `${lang} ${dev}: every visible text, label and placeholder of ${report.states} screens comes from the catalog` + (bad.length ? ` — ${bad.length} not: ` + bad.slice(0, 12).join(' ‖ ') : ''));
    check(!wide.length, `${lang} ${dev}: nothing sticks out sideways (${dev === 'mobile' ? '360' : '1280'} px)` + (wide.length ? ` — ${wide.length}: ` + wide.slice(0, 10).join(' ‖ ') : ''));
  }
  // ar-XB: the layout is mirrored
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(welcomed);
    const p = await open(ctx, '?ui-lang=ar-XB');
    const m = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const label = document.querySelector('#editor .field label'), field = label.closest('.field');
      return { brand: r('.brand').left, exp: r('#export-btn').left, side: r('section.side').left, prev: r('section.preview').left,
        label: field.getBoundingClientRect().right - label.getBoundingClientRect().right, dir: getComputedStyle(document.body).direction };
    });
    check(m.dir === 'rtl' && m.brand > m.exp && m.side > m.prev && m.label < 40, `ar-XB: mirrored — the brand right of Export, the form right of the preview, labels from the right (${JSON.stringify(m)})`);
    // the rtl scan finds each kind of fault the RTL audit found (planted, then taken out again): a value not isolated, a
    // message under dir="auto", code in plaintext, an extension glued to its name, a name aligned away from the start,
    // a hint in a synthetic italic, a zoomed box that cannot be scrolled to its far edge
    await p.evaluate(() => {
      const ps = '\u202e', pd = '\u202c', box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:0;inline-size:400px;background:#fff;z-index:999';
      box.innerHTML = `<p id="pl-value">⟦${ps}Ĉáļļ${pd} +44 20 7946 0958⟧</p><p><span id="pl-auto" dir="auto">⟦${ps}Éûŕöþáşş${pd}⟧</span></p>`
        + '<pre id="pl-code" style="unicode-bidi:plaintext">"x"</pre><p><span>CV<span id="pl-glue" style="margin-inline-start:6px;direction:ltr;unicode-bidi:isolate">.pdf</span></span></p>'
        + '<div id="pl-align" dir="auto" style="display:block">Ada Lovelace</div>'
        + `<small id="pl-italic" style="font-style:italic">⟦${ps}ĥíñţ${pd}⟧</small>`
        + '<div id="pl-zoom" style="overflow:auto;inline-size:100px;block-size:40px"><div style="inline-size:100px;block-size:10px;transform:scale(3);transform-origin:0 0"></div></div>'
        + '<p id="pl-order">اتصل على +44 20 7946 0958</p>';
      box.id = 'pl-box'; document.body.append(box);
    });
    const planted = (await p.evaluate(layoutScan, { only: 'rtl' })).filter((x) => /pl-|“\.pdf”|“Ada Lovelace”|“"x"”|div “”/.test(x));
    await p.evaluate(() => document.querySelector('#pl-box').remove());
    const kinds = ['not isolated', 'laid out left to right', 'code, data', 'margin on the wrong side', 'aligned to the left', 'synthetic italic', 'cannot be scrolled to', 'out of order'];
    const miss = kinds.filter((k) => !planted.some((x) => x.includes(k)));
    check(!miss.length, `the rtl scan finds every kind of fault planted in an ar-XB page (${planted.length} found)` + (miss.length ? ` — missed: ${miss.join(', ')}; found: ${planted.join(' ‖ ')}` : ''));
    await ctx.close();
  }
  // a hint that differs by form: the photo's in a 履歴書 CV, a US federal one and the master
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(welcomed);
    const p = await open(ctx, '?ui-lang=ja');
    const r = await p.evaluate(() => {
      const { PCV } = window, a = PCV.app, C = PCV.cvs, box = () => (document.querySelector('#h-f-basics-image') || {}).textContent || '';
      a.doc = C.migrate(PCV.model.sample('all')); a.switchTo(null); a.refresh(); const master = box();
      const jp = C.createCV(a.doc, { layout: 'jp-rirekisho', locale: 'ja-JP' }); a.switchTo(jp); a.refresh(); const rk = box();
      const us = C.createCV(a.doc, { layout: 'us-federal', locale: 'en-US' }); a.switchTo(us); a.refresh(); const uf = box();
      return [master, rk, uf].map((x, i) => x.includes(PCV.ui.t(['field.basics.image.hint', 'field.basics.image.hint.jp-rirekisho', 'field.basics.image.hint.us-federal'][i])));
    });
    check(r.every(Boolean), `ja: the photo's hint follows the CV's layout (master: general; 履歴書: a photo is expected; US federal: none printed): ${r}`);
    await ctx.close();
  }
  // Switching the language: at once (no reload), kept in this browser, automatic again on request; detected from the
  // browser's languages (the German catalog, js/i18n/ui-de.js).
  {
    // (over http: Chromium's file:// storage now and then gives a load an empty area of its own, see AGENTS.md)
    const http = await import('node:http');
    const pageDir = process.env.PCV_PAGE ? dirname(process.env.PCV_PAGE) : root, indexFile = process.env.PCV_PAGE ? basename(process.env.PCV_PAGE) : 'index.html';
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf' };
    const server = http.createServer((req, res) => {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (path.endsWith('/')) path += indexFile;
      const file = join(pageDir, path);
      if (!file.startsWith(pageDir) || !existsSync(file)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const HTTP = `http://127.0.0.1:${server.address().port}/`;
    const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await serveFonts(ctx);
    await ctx.addInitScript(welcomed);
    const p = await open(ctx, '', HTTP);
    const st = () => p.evaluate(() => ({ lang: window.PCV.ui.lang, source: window.PCV.ui.source, html: document.documentElement.lang, btn: document.querySelector('#export-btn').textContent.trim(), stored: localStorage.getItem('polyglotcv:ui-lang'), mark: window.__mark || 0, title: document.querySelector('#switcher-title').textContent }));
    let s = await st();
    check(s.lang === 'en' && s.source === 'browser', `an English browser gets the English interface (${s.lang}, ${s.source})`);
    await p.evaluate(() => { window.__mark = 1; });
    await p.click('#more-btn'); await p.click('#more-language');
    await p.waitForSelector('#ui-language[open]');
    const opts = await p.evaluate(() => [...document.querySelectorAll('#ui-language .ask-actions button')].map((b) => [b.value, b.textContent, b.lang || '']));
    check(opts.some(([v, t, l]) => v === 'de' && t === 'Deutsch' && l === 'de') && opts.some(([v, t]) => v === 'en' && t === 'English') && opts[0][0] === 'auto' && !opts.some(([v]) => /-X[AB]$/.test(v)),
      'the Language menu offers Automatic and each language by its own name (no pseudo-locales): ' + opts.map((o) => o[1]).join(', '));
    await p.click('#ui-language button[value="de"]');
    await p.waitForFunction(() => document.documentElement.lang === 'de', null, { timeout: 5000 }).catch(() => {});
    s = await st();
    check(s.lang === 'de' && s.html === 'de' && s.btn.startsWith('Exportieren') && s.title === 'Master-Lebenslauf' && s.mark === 1 && s.stored === 'de', `choosing Deutsch applies at once, without a reload, and is kept (${JSON.stringify(s)})`);
    await p.reload(); await p.waitForFunction(() => window.PCV && window.PCV.app);
    s = await st();
    check(s.lang === 'de' && s.source === 'stored' && s.btn.startsWith('Exportieren'), `after a reload the interface is still German (${s.source})`);
    await p.click('#more-btn'); await p.click('#more-language'); await p.waitForSelector('#ui-language[open]');
    await p.click('#ui-language button[value="auto"]');
    await p.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 5000 }).catch(() => {});
    s = await st();
    check(s.lang === 'en' && s.stored === null && s.btn.startsWith('Export'), `Automatic forgets the choice and follows the browser again (${s.lang})`);
    await ctx.close();
    const de = await browser.newContext({ locale: 'de-AT', viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await serveFonts(de);
    await de.addInitScript(welcomed);
    const q = await open(de, '', HTTP);
    const d2 = await q.evaluate(() => [window.PCV.ui.lang, window.PCV.ui.source, document.documentElement.lang]);
    check(d2[0] === 'de' && d2[1] === 'browser' && d2[2] === 'de', 'a browser set to de-AT gets the German interface, detected: ' + d2.join(' '));
    const q2 = await open(de, '?ui-lang=en', HTTP);
    const d3 = await q2.evaluate(() => [window.PCV.ui.lang, window.PCV.ui.source, localStorage.getItem('polyglotcv:ui-lang')]);
    check(d3[0] === 'en' && d3[1] === 'url' && d3[2] === null, '?ui-lang=en shows English for that load only, nothing stored: ' + d3.join(' '));
    await de.close(); server.close();
  }
  // the screenshots for review
  for (const f of ['en-XA-desktop-cv', 'en-XA-mobile-master', 'ar-XB-desktop-cv', 'ar-XB-mobile-master']) check(existsSync(join(shots, f + '.png')), `screenshot ${f}.png written (${shots})`);
});

// The real interface languages (js/i18n/ui-<lang>.js), a few to a group: every screen, dialog, menu, notice and toast
// at 1280 and 360 px, then the site's static pages in these languages: no interface text may be cut, clipped,
// ellipsized, spill out of its box or sit on another control, and nothing may scroll the page sideways (owner's rule: a
// translation never breaks the interface; shorten the wording or fix the layout, never hide text). Cheaply: one page per
// width, loaded three times (the welcome; the app; a local file's empty storage), and every state shown in each language
// in turn by switching the interface's language in the page (PCV.ui.setLang: the static text, then everything drawn by
// script, as the Language menu does). Screenshots of every state, for native review, only with PCV_I18N_SHOTS set (not
// in CI): <outDir>/i18n-shots/<lang>/. PCV_I18N_LANGS=fr,de runs just these, in the group i18n-langs.
const I18N_GROUPS = process.env.PCV_I18N_LANGS ? { 'i18n-langs': process.env.PCV_I18N_LANGS.split(',') } : { 'i18n-ja-de-ko': ['ja', 'de', 'ko'], 'i18n-latin': ['fr', 'es', 'it', 'pt', 'nl'], 'i18n-zh-ar': ['zh', 'zh-Hant', 'ar'] };
for (const [GROUP, LANGS] of Object.entries(I18N_GROUPS)) G(GROUP, async () => {
  const K = i18nKit({ layout: true, shots: !!process.env.PCV_I18N_SHOTS });
  // (the interface language, <html lang> (Simplified Chinese is tagged zh-Hans, Traditional zh-Hant) and the page's direction)
  const want = (l) => `${l} ${l === 'zh' ? 'zh-Hans' : l} ${l === 'ar' ? 'rtl' : 'ltr'}`;
  const vp = (dev) => (dev === 'mobile' ? { ...K.devices['Pixel 5'], viewport: { width: 360, height: 740 } } : { viewport: { width: 1280, height: 900 } });
  for (const dev of ['desktop', 'mobile']) {
    const found = new Map(LANGS.map((l) => [l, new Map()])), states = new Map(LANGS.map((l) => [l, 0])), shotN = new Map(LANGS.map((l) => [l, 0]));
    let p = null, edit = async () => {};
    /** the states `fn` shows, in each language in turn (the failures and counts kept per language) */
    const each = async (p, fn) => {
      for (const lang of LANGS) {
        await p.evaluate((l) => { window.PCV.ui.setLang(l, { force: true }); document.querySelectorAll('.toast').forEach((x) => x.remove()); }, lang);
        const L = await p.evaluate(() => [window.PCV.ui.lang, document.documentElement.lang, document.documentElement.dir]);
        if (L.join(' ') !== want(lang)) check(false, `${lang} ${dev}: the interface language, <html lang> and dir follow: ${L.join(' ')} (want ${want(lang)})`);
        Object.assign(K.cur, { lang, dev, n: shotN.get(lang) }); K.report.states = 0; K.report.layout.clear();
        try { await fn(p, lang); } catch (e) {
          check(false, `${lang} ${dev}: the tour ran: ${e.stack || e}`);
          await K.closeDialogs(p).catch(() => {}); await p.keyboard.press('Escape').catch(() => {}); await edit().catch(() => {}); // (the next language starts clean)
        }
        for (const [k, v] of K.report.layout) if (!found.get(lang).has(k)) found.get(lang).set(k, v);
        states.set(lang, states.get(lang) + K.report.states); shotN.set(lang, K.cur.n);
      }
    };
    const ctx = await browser.newContext(Object.assign(vp(dev), { permissions: ['clipboard-read', 'clipboard-write'] }));
    await serveFonts(ctx);
    p = await K.open(ctx, '?ui-lang=' + LANGS[0]);
    edit = async () => { if (dev === 'mobile') await p.click('.pane-switch [data-pane="edit"]'); };
    const prev = async () => { if (dev === 'mobile') await p.click('.pane-switch [data-pane="preview"]'); };
    // (states over the form as the last full scan saw it, in this language: the form is left out of their scan)
    const over = (what) => K.look(p, what, { skip: '#editor' });
    const expand = () => p.evaluate(() => { document.querySelectorAll('#editor details').forEach((d) => { d.open = true; }); document.querySelectorAll('#editor button.tip[aria-expanded="false"]').forEach((b) => b.click()); });
    // 1. the welcome (a first visit), its three steps
    await p.waitForSelector('#welcome[open]');
    await each(p, async () => {
      await K.look(p, 'welcome');
      for (let i = 0; i < 2; i++) { await p.click('#welcome-next'); await over('welcome step ' + (i + 2)); }
      for (let i = 0; i < 2; i++) await p.click('#welcome-back');
    });
    await p.click('#welcome-next'); await p.click('#welcome-next'); await p.click('#welcome button[value="sample"]');
    // 2. the app: the master with every field, a CV in another language (tailored, stale, a translation to do, new
    //    entries), the menus, the Export panel, the Formats tab, the Preview, the dialogs, toasts and questions
    // (each language starts from the same document: what the conflict below loads is not left to the next one)
    const setup = () => p.evaluate(() => {
      const { PCV } = window, a = PCV.app, C = PCV.cvs;
      a.doc = C.migrate(PCV.model.sample('all')); const d = a.doc;
      const id = C.createCV(d, { layout: 'de-lebenslauf', locale: 'fr', applyingTo: 'Example Co' });
      C.setOverride(d, id, 'basics.label', 'Tailored headline');
      d.basics.label = 'Changed in the master';
      C.addEntry(d, 'work', { position: 'New role', name: 'Example Ltd' });
      a.switchTo(null); a.refresh(); return id;
    });
    let cvId = null;
    await each(p, async (p, lang) => {
      cvId = await setup();
      // the default titles of new CVs (data the person keeps) are in the CV's language, whatever the interface's
      const titles = await p.evaluate(() => { const { PCV } = window, d = JSON.parse(JSON.stringify(PCV.app.doc)), C = PCV.cvs; const a = C.createCV(d, { layout: 'us-federal', locale: 'en-US' }), b = C.duplicateCV(d, a); return d.meta.polyglotcv.cvs.filter((c) => [a, b].includes(c.id)).map((c) => c.title); });
      if (!(titles.length === 2 && titles.every((x) => !/[⟦⟧\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(x)) && titles[0] === 'US federal resume (en-US)' && titles[1] === 'US federal resume (en-US) (copy)'))
        check(false, `${lang} ${dev}: default CV titles (stored data) are in the CV’s language, not the interface’s, without bidi controls: ${titles.join(' | ')}`);
      await p.evaluate(() => window.PCV.app.switchTo(null)); await expand(); await K.look(p, 'master, every group open');
      if (dev === 'desktop' && await p.evaluate(() => document.documentElement.dir === 'rtl')) {
        // right to left: the layout is mirrored (the brand right of Export, the form right of the preview, labels from
        // the right); code, data and addresses stay left to right (the rtl part of every state's scan)
        const m = await p.evaluate(() => {
          const r = (s) => document.querySelector(s).getBoundingClientRect(), label = document.querySelector('#editor .field label'), field = label.closest('.field');
          return { brand: r('.brand').left, exp: r('#export-btn').left, side: r('section.side').left, prev: r('section.preview').left, label: field.getBoundingClientRect().right - label.getBoundingClientRect().right,
            email: getComputedStyle(document.querySelector('#f-basics-email')).direction, phone: getComputedStyle(document.querySelector('#f-basics-phone')).direction };
        });
        if (!(m.brand > m.exp && m.side > m.prev && m.label < 40 && m.email === 'ltr' && m.phone === 'ltr')) check(false, `${lang}: mirrored — the brand right of Export, the form right of the preview, labels from the right; email and phone left to right (${JSON.stringify(m)})`);
      }
      await p.evaluate((id) => window.PCV.app.switchTo(id), cvId); await expand(); await K.look(p, 'a CV: tailored, stale, translation, new entries');
      await p.focus('#editor .untranslated input, #editor .untranslated textarea').catch(() => {});
      await K.look(p, 'Tailor and Translate shown on a field');
      for (const [what, sel] of [['CV switcher menu', '#switcher-btn'], ['⋯ menu', '#more-btn']]) { await p.click(sel); await over(what); await p.keyboard.press('Escape'); }
      await p.click('#export-btn'); await p.click('#export-data-btn'); await over('Export panel'); await p.keyboard.press('Escape');
      await prev();
      await p.click('#tab-btn-formats'); await p.waitForFunction(() => document.querySelector('#format-valid').dataset.state !== 'pending', null, { timeout: 30000 }).catch(() => {});
      await p.evaluate(() => { const d = document.querySelector('#warnings details'); if (d) d.open = true; });
      await over('Formats tab and notes');
      await p.click('#format-copy'); await p.waitForSelector('.toast', { timeout: 5000 }).catch(() => {}); await over('Copy toast');
      await p.click('#tab-btn-preview');
      await p.waitForFunction(() => /\d/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 90000 }).catch(() => {});
      await over('Preview');
      if (await p.evaluate(() => document.documentElement.dir === 'rtl')) {
        // right to left: a zoomed page can be panned to both edges (the rtl scan of the state checks every part is in reach)
        const zoom = await p.evaluate(async () => {
          const v = document.querySelector('#pdf-view'), r = v.getBoundingClientRect();
          for (let i = 0; i < 3; i++) v.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, ctrlKey: true, clientX: r.left + r.width / 2, clientY: r.top + 110, bubbles: true, cancelable: true })); // (around the page's first line: a zoom into its top margin shows a blank sheet)
          await new Promise((ok) => setTimeout(ok, 100));
          const before = v.scrollLeft; v.scrollLeft = -1e6; const a = v.scrollLeft; v.scrollLeft = 1e6; const b = v.scrollLeft; v.scrollLeft = before;
          return { range: Math.abs(b - a), cw: v.clientWidth, w: Math.round(v.firstElementChild.getBoundingClientRect().width) };
        });
        if (!(zoom.w > zoom.cw * 1.5 && zoom.range >= zoom.w - zoom.cw - 40)) check(false, `${lang} ${dev}: a zoomed preview can be panned across the whole page (${JSON.stringify(zoom)})`);
        await p.waitForTimeout(400); await over('Preview zoomed in'); // (the pages redrawn sharp at the zoom)
        await p.evaluate(() => { const v = document.querySelector('#pdf-view'); for (let i = 0; i < 3; i++) v.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, ctrlKey: true, bubbles: true, cancelable: true })); });
      }
      await edit();
      for (const [what, btn, pick] of [['New CV', '#switcher-btn', 0], ['Rename', '#switcher-btn', 2], ['Delete', '#switcher-btn', 3], ['Samples', '#more-btn', 2], ['Source', '#more-btn', 3], ['Language', '#more-btn', 4], ['About', '#more-btn', 5]]) {
        await p.click(btn);
        await p.evaluate((k) => [...document.querySelectorAll('[role=menuitem]')].filter((x) => x.offsetParent)[k].click(), pick);
        await p.waitForSelector('dialog[open]'); await over(what + ' dialog');
        if (what === 'Source') {
          // not applied: Apply pressed on JSON that is not an object (source.notObject, the same words the live check shows)
          await p.fill('#json-edit', '[1, 2]'); await p.click('#json-dialog button[value="apply"]');
          await p.waitForFunction(() => document.querySelector('#json-status').classList.contains('bad'), null, { timeout: 5000 }); await over('Source dialog: not applied');
          // refused: a resume that would remove the open CV, and its confirm() answered No (Playwright dismisses it)
          await p.fill('#json-edit', JSON.stringify({ basics: { name: 'Other' } })); await p.click('#json-dialog button[value="apply"]');
          await p.waitForFunction(() => document.querySelector('#json-status').textContent === window.PCV.ui.plain(window.PCV.ui.t('source.kept')), null, { timeout: 5000 });
          if (await p.evaluate(() => window.PCV.app.doc.basics.name === 'Other')) check(false, `${K.cur.lang} ${dev}: the refused Source edit was not applied`);
          await over('Source dialog: refused');
        }
        await K.closeDialogs(p);
      }
      await p.click('#more-btn'); await p.evaluate(() => [...document.querySelectorAll('#more-menu [role=menuitem]')][1].click());
      await p.waitForSelector('.toast'); await over('toast');
      await p.setInputFiles('#import-input', { name: 'resume.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ basics: { name: 'Imported Person' } })) });
      await p.waitForSelector('dialog[open]'); await over('import question'); await K.closeDialogs(p);
      await p.click('#more-btn'); await p.evaluate(() => [...document.querySelectorAll('#more-menu [role=menuitem]')][2].click());
      await p.waitForSelector('dialog[open]'); await p.click('dialog[open] button[value="en"]');
      await p.waitForSelector('dialog[open]'); await over('replace everything question'); await K.closeDialogs(p);
      // another tab saved while this one has edits: the conflict notice, then Undo after loading the other tab's version
      await p.evaluate(() => { const C = window.PCV.cvs, d = JSON.parse(JSON.stringify(window.PCV.app.doc)); d.basics.name = 'Other tab'; window.PCV.app.doc.basics.summary = 'Edited here ' + Math.random(); C.save(d, undefined, { rev: 999 + Math.random(), by: 'other', at: Date.now() }); window.dispatchEvent(new StorageEvent('storage', { key: C.STORAGE_KEY, storageArea: localStorage })); });
      await p.fill('#f-basics-label', 'Edited here').catch(() => {});
      await p.waitForSelector('#storage-conflict', { timeout: 5000 }).catch(() => {});
      await p.evaluate(() => { const n = document.querySelector('#storage-conflict'); if (n) n.scrollIntoView({ block: 'start' }); window.scrollTo(0, 0); });
      await over('conflict notice');
      await p.click('#storage-conflict .notice-actions button >> nth=0').catch(() => {});
      await p.waitForSelector('#storage-undo', { timeout: 5000 }).catch(() => {});
      await over('undo notice after loading the other tab’s version');
      await p.evaluate(() => document.querySelectorAll('#notices .notice').forEach((n) => n.remove()));
    });
    // the two loads below come in other languages of the group (?ui-lang= on load, not only setLang)
    const loaded = async (lang) => {
      await p.waitForFunction(() => window.PCV && window.PCV.app); await p.evaluate(K.install);
      const L = await p.evaluate(() => [window.PCV.ui.lang, document.documentElement.lang, document.documentElement.dir]);
      check(L.join(' ') === want(lang), `${lang} ${dev}: ?ui-lang= sets the interface language, <html lang> and dir on load: ${L.join(' ')} (want ${want(lang)})`);
    };
    // 3. a link for a layout while CVs are stored (the open CV is in another layout: the notice offers both actions)
    await p.evaluate((id) => window.PCV.app.switchTo(id), cvId);
    const l3 = LANGS[1 % LANGS.length];
    await p.goto(K.URL_ + '?ui-lang=' + l3 + '&layout=jp-rirekisho'); await loaded(l3);
    await p.waitForSelector('#layout-offer', { timeout: 10000 });
    await each(p, async () => {
      if (!await p.evaluate(() => !!document.querySelector('#layout-offer [data-act="switch"]') && !!document.querySelector('#layout-offer [data-act="new"]'))) check(false, `${K.cur.lang} ${dev}: the layout link notice is shown, with its actions`);
      await K.look(p, 'layout link notice');
    });
    // 4. a local file's empty storage (this tab saved before; the storage area is empty): the notice and its question
    await p.evaluate(() => { localStorage.clear(); localStorage.setItem('polyglotcv:welcomed', '1'); sessionStorage.setItem('polyglotcv:had', '1'); });
    const l4 = LANGS[2 % LANGS.length];
    await p.goto(K.URL_ + '?ui-lang=' + l4); await loaded(l4);
    await p.waitForSelector('#storage-blank', { timeout: 10000 });
    await each(p, async () => {
      await K.look(p, 'empty storage notice (file://)');
      await p.click('#storage-blank button[data-i18n="storage.fresh"]');
      await p.waitForSelector('#fresh-ask[open]', { timeout: 5000 });
      await over('start fresh question'); await K.closeDialogs(p);
    });
    // (named with a failure: the faces the page has and how wide a sample is in each, to tell font differences between
    // systems from layout bugs)
    const fonts = await p.evaluate(() => { const c = document.createElement('canvas').getContext('2d'), w = (f) => { c.font = f; return Math.round(c.measureText('Master-Lebenslauf ⋯ ▾').width * 10) / 10; };
      return `faces: ${[...document.fonts].filter((f) => /PCV Sans/.test(f.family)).map((f) => `${f.family} ${f.weight} ${f.status}`).join(', ')}; “Master-Lebenslauf ⋯ ▾” at 600 16px: PCV Sans ${w('600 16px "PCV Sans"')}, sans-serif ${w('600 16px sans-serif')}, system-ui ${w('600 16px system-ui')}`; }).catch((e) => String(e));
    await ctx.close();
    for (const lang of LANGS) {
      const lay = [...found.get(lang)].map(([k, v]) => `${v}: ${k}`);
      check(states.get(lang) >= 29 && !lay.length, `${lang} ${dev}: every text of ${states.get(lang)} screens fits its box, nothing overlaps, no sideways scroll (${dev === 'mobile' ? '360' : '1280'} px)` + (lay.length ? ` — ${lay.length}: ` + lay.slice(0, 25).join(' ‖ ') + ` [${fonts}]` : ''));
    }
  }
  // the site's static pages in these languages (as tools/build-site.mjs writes them; images from assets/proof), one page per width
  const site = await import('../tools/site-pages.mjs');
  const pages = site.staticPaths().filter(([l]) => LANGS.includes(l));
  // (privacy, ats-friendly-resume and proof in each; and the form pages written in the language: ja 2, de 1, ko 1)
  const MIN_PAGES = { ja: 5, de: 4, ko: 4 }, count = (l) => pages.filter(([x]) => x === l).length;
  check(LANGS.every((l) => count(l) >= (MIN_PAGES[l] || 3)), `the site has its pages in ${LANGS.map((l) => `${l} ${count(l)}`).join(', ')}`);
  for (const dev of ['desktop', 'mobile']) {
    const ctx = await browser.newContext(vp(dev));
    await ctx.route((u) => u.hostname === 'site.test', (r) => {
      const path = new URL(r.request().url()).pathname, hit = pages.find(([, , u]) => u === path);
      if (hit) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: site.staticPage(site.strings(hit[0]), hit[1], {}) });
      const f = path.startsWith('/proof/') ? join(root, site.PROOF_DIR, path.slice(7)) : path.startsWith('/icons/') ? join(root, path.slice(1)) : null;
      return f && existsSync(f) ? r.fulfill({ body: readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await ctx.route((u) => u.hostname !== 'site.test', (r) => r.abort());
    const p = await ctx.newPage(), bad = [];
    for (const [lang, pg, u] of pages) {
      await p.goto('http://site.test' + u); await p.evaluate(() => document.fonts.ready);
      // (every image loaded and decoded first: lazy ones were left blank in full-page screenshots)
      const blank = await p.evaluate(async () => { const im = [...document.images]; im.forEach((i) => { i.loading = 'eager'; }); await Promise.all(im.map((i) => i.decode().catch(() => {}))); return im.filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')); });
      for (const b of blank) bad.push(`${u}: image not loaded: ${b}`);
      for (const x of await p.evaluate(layoutScan, {})) bad.push(`${u}: ${x}`);
      if (process.env.PCV_I18N_SHOTS) { const dir = join(K.shots, lang); mkdirSync(dir, { recursive: true }); await p.screenshot({ path: join(dir, `${dev}-site-${pg}.png`), fullPage: true }); }
    }
    check(!bad.length, `${dev}: the site's ${pages.length} pages in ${LANGS.join(', ')}: every text fits, nothing overlaps, no sideways scroll` + (bad.length ? ` — ${bad.length}: ` + bad.slice(0, 20).join(' ‖ ') : ''));
    await ctx.close();
  }
});

// Reference validators, over the files the groups run by this process made (each group adds its own to the lists).
// PDF/A-3a + PDF/UA-1: PDFA_CHECK=/path/to/checker, called with the PDF paths, all in one call (veraPDF starts a JVM: a
// call per file costs seconds each), exit 0 = every file compliant with both, e.g. tests/validators/pdfa-check.sh. When
// that call fails, each file is checked on its own, to name the ones that fail.
// DOCX: DOCX_CHECK=/path/to/checker (called with every .docx, exit 0 = all valid ISO/IEC 29500 Transitional), e.g.
// tests/validators/docx-check.sh (the Open XML SDK validator).
const referenceValidators = () => {
  const pdfs = [...new Set(pdfaFiles)].filter(existsSync), docs = [...new Set(docxFiles)].filter(existsSync);
  if (process.env.PDFA_CHECK && pdfs.length) {
    const all = spawnL(process.env.PDFA_CHECK, pdfs, { encoding: 'utf8', maxBuffer: 1 << 26 });
    for (const f of pdfs) {
      const r = all.status === 0 ? all : spawnL(process.env.PDFA_CHECK, [f], { encoding: 'utf8' });
      check(r.status === 0, `PDF/A-3a + PDF/UA-1 valid: ${f.slice(out.length + 1)}` + (r.status ? '\n' + r.stdout.trim() : ''));
    }
  }
  if (process.env.DOCX_CHECK && docs.length) {
    const r = spawnL(process.env.DOCX_CHECK, docs, { encoding: 'utf8', timeout: 900000 });
    for (const l of (r.stdout || '').split('\n').filter((x) => /^(valid|INVALID|UNREADABLE)/.test(x))) check(/^valid/.test(l), 'DOCX ' + l.replace(out + '/', ''));
    check(r.status === 0, `DOCX: every Word document is valid ISO/IEC 29500 Transitional (Open XML SDK; ${docs.length} files)` + (r.status ? '\n' + (r.stdout + r.stderr).trim().slice(0, 3000) : ''));
  }
  pdfaFiles.length = 0; docxFiles.length = 0;
  // (read by the --jobs parent, which adds them up: the whole suite must hand files to both validators)
  console.log(`  [reference validators: ${process.env.PDFA_CHECK ? pdfs.length : 0} PDF, ${process.env.DOCX_CHECK ? docs.length : 0} DOCX]`);
  return { pdf: process.env.PDFA_CHECK ? pdfs.length : 0, docx: process.env.DOCX_CHECK ? docs.length : 0 };
};
/** With the whole suite run, each configured reference validator must have had files (none would mean a broken list). */
// The full suite hands the reference validators this many distinct files at least (64 PDFs, 39 DOCX when written): a group
// that stops recording its files fails the run. Raise these when tests add files.
const MIN_VALIDATED = { pdf: 64, docx: 39 };
const validatedEnough = (n, fail) => {
  if (selected.length !== names.length) return;
  if (process.env.PDFA_CHECK) fail(n.pdf >= MIN_VALIDATED.pdf, `the PDF/A + PDF/UA checker validated ${n.pdf} PDFs (at least ${MIN_VALIDATED.pdf} expected)`);
  if (process.env.DOCX_CHECK) fail(n.docx >= MIN_VALIDATED.docx, `the DOCX checker validated ${n.docx} Word documents (at least ${MIN_VALIDATED.docx} expected)`);
};

// Seconds each group (and each task of CI's pool) takes on the CI runner, 3 at a time (measured; only used to start long
// ones first and to balance --shard).
const EST = { 'ui': 192, 'docx-read': 160, 'markdown': 105, 'docx-1': 80, 'pdf-extract': 75, 'share': 69, 'docx-3': 66, 'import-misc': 62, 'storage': 60,
  'layouts': 50, 'docx-4': 48, 'samples': 47, 'docx-2': 39, 'pdf-text': 39, 'tel': 37, 'a11y': 29, 'samples-ui': 30,
  'phones': 13, 'layout-link': 15, 'i18n': 60, 'i18n-ja-de-ko': 80, 'i18n-latin': 120, 'i18n-zh-ar': 70, 'optical': 12, 'form-layout': 11, 'data-switch': 11, 'pwa': 7, 'lone': 5 }; // (docx-read and the groups that read with every extractor: estimated from a local run, ×1.5)
const TASK_EST = { parity: 275, site: 95, unit: 16, catalogs: 4 }; // (wave 4, local: parity 183–207 s, i18n-zh-ar 52 s alone (zh, zh-Hant, ar); ×1.33 for the runner; site: 64–91 s on the runner with wave 3, since its checks run side by side)
// A --jobs task running longer than this is stopped and fails: 3× the longest seen on the CI runner (ui, 339 s).
const TASK_TIMEOUT = +process.env.E2E_TASK_TIMEOUT || 3 * 340;
// The groups whose behaviour depends on how the app is built (index.html + js/ + css/ files, or the single file with
// everything inlined), run against the source build too (the rest runs once, on the single file, and the exports of
// both builds are compared byte for byte by tests/parity.mjs):
//   storage  the page from file:// and over http, from the build's own directory: saving, two tabs, reloads;
//   pwa      the web app manifest and the service worker (which pre-caches the build's own files), offline;
//   phones   the Preview's PDF.js (script files in the source, inlined and run from a blob: URL in the single file) and
//            the stylesheets (linked files or inlined) on phone screens;
//   a11y     the stylesheets as applied: dark mode, contrast, focus, right-to-left, forced colours.
//   layout-link  ?layout= links: over http, offline from the service worker's cache (which pre-caches the build's files),
//            and from file://.
const BUILD = ['storage', 'pwa', 'phones', 'a11y', 'layout-link'];
const names = [...GROUPS.keys()];
const est = (n) => EST[n] || TASK_EST[n] || 30;
/** The i-th (1-based) of n disjoint parts of the groups, balanced by EST (longest first, each to the lightest part). */
const shard = (i, n) => {
  const parts = Array.from({ length: n }, () => ({ t: 0, g: [] }));
  for (const g of [...names].sort((a, b) => est(b) - est(a) || a.localeCompare(b))) { const p = parts.reduce((a, b) => (b.t < a.t ? b : a)); p.t += est(g); p.g.push(g); }
  return parts[i - 1].g;
};
if (flags.list) { for (const n of names) console.log(`${n}\t~${est(n)} s${BUILD.includes(n) ? '\t(build)' : ''}`); process.exit(0); }
if (flags['self-check']) { // the parts of every --shard split are disjoint and together are every group, once
  let bad = 0;
  for (let n = 1; n <= names.length; n++) {
    const all = Array.from({ length: n }, (_, i) => shard(i + 1, n)).flat();
    if (all.length !== names.length || new Set(all).size !== names.length || names.some((g) => !all.includes(g))) { bad++; console.log(`  ✗ --shard i/${n} does not cover every group exactly once`); }
  }
  const unknown = Object.keys(EST).concat(BUILD).filter((g) => !GROUPS.has(g));
  if (unknown.length) { bad++; console.log('  ✗ unknown groups in EST/BUILD: ' + unknown.join(' ')); }
  console.log(bad ? 'self-check FAILED' : `  ✓ ${names.length} groups; every --shard split (1…${names.length}) covers each exactly once`);
  process.exit(bad ? 1 : 0);
}
let selected = names;
if (flags.group) selected = String(flags.group).split(',');
else if (flags.shard) { const [i, n] = String(flags.shard).split('/').map(Number); if (!(i >= 1 && i <= n)) { console.error('--shard i/n with 1 ≤ i ≤ n'); process.exit(2); } selected = shard(i, n); }
else if (flags.subset === 'build') selected = BUILD;
else if (flags.subset) { console.error('unknown --subset ' + flags.subset); process.exit(2); }
const unknown = selected.filter((g) => !GROUPS.has(g));
if (unknown.length) { console.error('unknown group(s): ' + unknown.join(', ') + ' (see --list)'); process.exit(2); }
const jobs = Math.max(1, +flags.jobs || 1);

if (jobs > 1 && (selected.length > 1 || flags.source || flags.task)) {
  // Worker processes, one task at a time each, the longest first; a task's output is printed when it ends.
  const self = new URL(import.meta.url).pathname, env = (o) => Object.assign({}, process.env, o);
  const tasks = selected.map((g) => ({ label: g, est: est(g), cmd: process.execPath, args: [self, out, ...(fontDir ? [fontDir] : []), '--group', g], env: process.env }));
  if (flags.source) {
    const srcEnv = env({}); delete srcEnv.PCV_PAGE;
    for (const g of BUILD) tasks.push({ label: 'source:' + g, est: est(g), cmd: process.execPath, args: [self, resolve(String(flags.source)), ...(fontDir ? [fontDir] : []), '--group', g], env: srcEnv });
  }
  for (const t of [].concat(flags.task || [])) {
    const i = t.indexOf('='), label = i > 0 ? t.slice(0, i) : t;
    tasks.push({ label, est: est(label), cmd: 'bash', args: ['-c', t.slice(i + 1)], env: process.env });
  }
  if (new Set(tasks.map((t) => t.label)).size !== tasks.length) { console.error('two tasks with one label'); process.exit(2); }
  const queue = [...tasks].sort((a, b) => b.est - a.est), done = new Map(), t0 = Date.now(), counted = { pdf: 0, docx: 0 };
  const runOne = (task) => new Promise((res) => {
    // (its own process group, so a task that runs too long is stopped with its browser and tools)
    const t = Date.now(), child = spawn(task.cmd, task.args, { stdio: ['ignore', 'pipe', 'pipe'], env: task.env, detached: true });
    let buf = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { child.kill('SIGKILL'); } }, TASK_TIMEOUT * 1000);
    child.stdout.on('data', (d) => { buf += d; }); child.stderr.on('data', (d) => { buf += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) { code = code || 124; buf += `\n  ✗ ${task.label} stopped after ${TASK_TIMEOUT} s (TASK_TIMEOUT): it hangs or is far slower than measured\n`; }
      const secs = Math.round((Date.now() - t) / 1000), failed = +((/\n(\d+) FAILED\s*$/.exec(buf) || [])[1] || 0);
      process.stdout.write(`\n=== ${task.label}\n` + buf + `\n[${task.label}: ${code === 0 ? 'passed' : `FAILED (exit ${code}${failed ? `, ${failed} checks` : ''})`}, ${secs} s]\n`);
      for (const m of buf.matchAll(/\[reference validators: (\d+) PDF, (\d+) DOCX\]/g)) { counted.pdf += +m[1]; counted.docx += +m[2]; }
      done.set(task.label, { code, secs }); res();
    });
  });
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while (queue.length) await runOne(queue.shift()); }));
  const bad = tasks.map((t) => t.label).filter((l) => !done.has(l) || done.get(l).code !== 0);
  console.log(`\n== reference validators, all tasks: ${counted.pdf} PDF, ${counted.docx} DOCX`);
  validatedEnough(counted, (ok, msg) => { console.log(`  ${ok ? '✓' : '✗'} ${msg}`); if (!ok) bad.push('reference validators'); });
  console.log(`\n== ${tasks.length} tasks in ${jobs} processes: ${Math.round((Date.now() - t0) / 1000)} s`);
  for (const [l, r] of [...done].sort((a, b) => b[1].secs - a[1].secs)) console.log(`  ${r.code === 0 ? '✓' : '✗'} ${l} ${r.secs} s`);
  console.log(bad.length ? `\n${bad.length} FAILED: ${bad.join(', ')}` : '\nALL PASSED');
  process.exit(bad.length ? 1 : 0);
}

browser = await chromium.launch();
for (const g of selected) {
  const t = Date.now();
  console.log(`\n=== group ${g}`);
  try {
    page = await appPage();
    for (const fn of GROUPS.get(g)) await fn();
  } catch (e) { check(false, `group ${g} ran to its end: ${e.stack || e}`); }
  if (page) await page.context().close().catch(() => {});
  page = null;
  console.log(`  (group ${g}: ${Math.round((Date.now() - t) / 1000)} s)`);
}
validatedEnough(referenceValidators(), check);
check(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
