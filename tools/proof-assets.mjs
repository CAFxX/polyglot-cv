// The evidence on the /proof/ page ("See what résumé software reads"): real exports of the app, and what common text
// extractors read from them. Writes assets/proof/ (committed; tools/build-site.mjs copies it to /proof/):
//   <id>.webp            page 1 as a person sees it (pdftoppm, then WebP)
//   <id>.txt             the text of that page as pdftotext reads it (see EXTRACT below); docx-<id>.txt: docx2txt's text
//   template.pdf, default.pdf   the two PDFs of the main comparison, so anyone can run the extractors themselves
//   manifest.json        which tools and versions made the text, and the pages' image sizes
// The samples are the app's own fictitious ones (js/model.js). "template" is NOT made by the app: it is a two-column
// design CV that this script builds itself for the comparison (TEMPLATE_HTML below, printed to PDF by Chromium), with
// traits common to design templates: a sidebar, icons for labels, skill bars, letter-spaced headings, the name and the
// dates in positioned text boxes. It copies no real product or template, and holds the same fictitious data.
//
// Usage: node tools/proof-assets.mjs           regenerate everything (needs Playwright's Chromium, poppler's pdftotext
//                                              and pdftoppm, Python 3 with Pillow and docx2txt; network for any font
//                                              the national samples need, fetched with curl, cached in .cache/og-fonts)
//        node tools/proof-assets.mjs --check   regenerate the text only and compare it with the committed text: fails
//                                              when the page would no longer show what the app produces (CI, test job).
//                                              The template is not the app's: its text is read from the committed
//                                              template.pdf (Chromium prints it with slightly different glyph positions
//                                              on different machines, which changes how pdftotext spaces some words)
// pdftotext's output differs between poppler versions: the one named in manifest.json is used (the PDFTOTEXT or
// PDFTOTEXT_ALT environment variable, or pdftotext on the PATH, whichever reports that version).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { root } from './site-pages.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

export const PROOF_DIR = join(root, 'assets', 'proof');
/** What the page shows: id → how it is made. `pdf`: [sample, layout] built by the app; `template`: built here. */
export const ITEMS = [
  { id: 'default', sample: 'en', layout: 'default', width: 640, pdf: true, raw: true },
  { id: 'template', template: true, width: 640, pdf: true, raw: true },
  { id: 'jp-rirekisho', sample: 'ja', layout: 'jp-rirekisho', width: 420 },
  { id: 'de-lebenslauf', sample: 'de', layout: 'de-lebenslauf', width: 420 },
  { id: 'us-federal', sample: 'us', layout: 'us-federal', width: 420 },
  { id: 'docx-default', sample: 'en', layout: 'default', docx: true },
];
/** The extractors: pdftotext's default mode (it guesses the reading order from where the text is on the page; no layout
 *  kept, tags ignored), and for the main comparison also -raw (the order of the content stream, as many PDF libraries
 *  read by default); docx2txt for the Word document. `raw` items also get <id>.raw.txt. */
export const EXTRACT = { pdf: ['-f', '1', '-l', '1', '-enc', 'UTF-8', '-nopgbrk'], pdftotextVersion: '24.02.0' };
/** Forms that print the date they were written on (rirekisho, Lebenslauf) print this one, so the text never drifts. */
export const DOCUMENT_DATE = '2026-12-18';

const run = (cmd, a, opts) => { const r = spawnSync(cmd, a, { maxBuffer: 64 << 20, ...opts }); if (r.error || r.status) throw new Error(`${cmd} ${a.join(' ')} failed: ${r.error || r.stderr}`); return r.stdout; };
const version = (bin) => { const r = spawnSync(bin, ['-v'], { encoding: 'utf8' }); return r.error ? null : (/pdftotext version (\S+)/.exec(r.stderr + r.stdout) || [])[1] || null; };
/** The pdftotext of the recorded version. */
export function pdftotext(want = EXTRACT.pdftotextVersion) {
  const tried = [];
  for (const bin of [process.env.PDFTOTEXT, process.env.PDFTOTEXT_ALT, 'pdftotext'].filter(Boolean)) {
    const v = version(bin); tried.push(`${bin}: ${v}`);
    if (v === want) return bin;
  }
  throw new Error(`no pdftotext ${want} (tried ${tried.join(', ')}); set PDFTOTEXT to one`);
}
const tidy = (t) => t.replace(/\r/g, '').replace(/\f/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() + '\n';
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The comparison template: a generic two-column design CV of the model (see the header). */
function templateHtml(m, fonts) {
  const b = m.basics || {}, face = (w, key) => `@font-face{font-family:"Tpl Sans";font-weight:${w};src:url(data:font/ttf;base64,${fonts[key]}) format("truetype")}`;
  const ym = (d) => { if (!d) return 'Present'; const [y, mo] = d.split('-'); return mo ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mo - 1] + ' ' + y : y; };
  const icon = (d) => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICON = { mail: 'M1 3h14v10H1zM1 3l7 6 7-6', phone: 'M4 1h3l1 4-2 1a8 8 0 0 0 4 4l1-2 4 1v3a2 2 0 0 1-2 2A13 13 0 0 1 2 3a2 2 0 0 1 2-2z', web: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zM1 8h14M8 1c3 3 3 11 0 14M8 1c-3 3-3 11 0 14', pin: 'M8 15s5-5 5-9A5 5 0 0 0 3 6c0 4 5 9 5 9z' };
  const level = { Expert: 92, Proficient: 80, Independent: 60, 'Native speaker': 100 };
  const loc = b.location || {};
  const work = (m.work || []).map((w) => `<div class="entry"><div class="when">${esc(ym(w.startDate))} –<br>${esc(ym(w.endDate))}</div><h3>${esc(w.position)}</h3><div class="org">${esc([w.name, w.location].filter(Boolean).join(' | '))}</div>${w.summary ? `<p>${esc(w.summary)}</p>` : ''}${(w.highlights || []).length ? `<ul>${w.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}</div>`).join('');
  const edu = (m.education || []).map((e) => `<div class="entry"><div class="when">${esc(ym(e.startDate))} –<br>${esc(ym(e.endDate))}</div><h3>${esc([e.studyType, e.area].filter(Boolean).join(', '))}</h3><div class="org">${esc(e.institution)}</div></div>`).join('');
  const skills = (m.skills || []).flatMap((k) => [k.name, ...(k.keywords || [])]).map((n, i) => `<div class="skill"><span>${esc(n)}</span><div class="bar"><i style="width:${[90, 75, 85, 70, 80, 65][i % 6]}%"></i></div></div>`).join('');
  const langs = (m.languages || []).map((l) => `<div class="skill"><span>${esc(l.language)}</span><div class="bar"><i style="width:${level[l.fluency] || 50}%"></i></div></div>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><style>
${face(400, 'sans-regular')}${face(600, 'sans-semibold')}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Tpl Sans";font-size:9.5pt;line-height:1.35;color:#2b2f36;width:210mm}
.page{display:grid;grid-template-columns:68mm 1fr;min-height:297mm;position:relative}
aside{background:#34495e;color:#eef2f5;padding:66mm 7mm 10mm}
.photo{position:absolute;left:17mm;top:12mm;width:34mm;height:34mm;border-radius:50%;background:#b8c4ce;border:2mm solid #eef2f5}
aside h2,main h2{font-size:10pt;font-weight:600;letter-spacing:.32em;text-transform:uppercase;margin:7mm 0 3mm;padding-bottom:1.5mm;border-bottom:.4mm solid currentColor}
aside h2:first-child{margin-top:0}
.contact div{display:flex;gap:2.5mm;align-items:flex-start;margin-bottom:2mm;word-break:break-all}
.ic{width:3.6mm;height:3.6mm;flex:none;fill:none;stroke:#eef2f5;stroke-width:1.4;margin-top:.5mm}
.skill{margin-bottom:2.4mm}.bar{height:1.6mm;background:#5d7389;border-radius:1mm;margin-top:.8mm}.bar i{display:block;height:100%;background:#eef2f5;border-radius:1mm}
.cert{margin-bottom:2mm}
main{padding:64mm 10mm 10mm 9mm}
.head{position:absolute;left:68mm;right:0;top:0;height:52mm;background:#f1f3f5;padding:15mm 10mm 0 9mm}
.head h1{font-size:27pt;font-weight:600;line-height:1.05;letter-spacing:.04em;color:#34495e}
.head .label{font-size:11pt;letter-spacing:.28em;text-transform:uppercase;margin-top:2.5mm;color:#5d7389}
main h2{color:#34495e}
main h2:first-child{margin-top:0}
.entry{position:relative;padding-left:24mm;margin-bottom:4mm}
.when{position:absolute;left:0;top:0;width:21mm;font-size:8.5pt;color:#5d7389}
h3{font-size:10pt;font-weight:600}
.org{font-size:9pt;color:#5d7389;margin-bottom:1mm}
ul{padding-left:4mm}li{margin-bottom:.6mm}
</style></head><body><div class="page">
<aside>
<h2>Contact</h2><div class="contact">
${b.phone ? `<div>${icon(ICON.phone)}<span>${esc(b.phone)}</span></div>` : ''}${b.email ? `<div>${icon(ICON.mail)}<span>${esc(b.email)}</span></div>` : ''}${b.url ? `<div>${icon(ICON.web)}<span>${esc(b.url.replace(/^https?:\/\//, ''))}</span></div>` : ''}${loc.city ? `<div>${icon(ICON.pin)}<span>${esc(loc.city)}</span></div>` : ''}
</div>
<h2>Skills</h2>${skills}
<h2>Languages</h2>${langs}
<h2>Certificates</h2>${(m.certificates || []).map((c) => `<div class="cert">${esc(c.name)}</div>`).join('')}
</aside>
<main>
<h2>Profile</h2><p>${esc(b.summary || '')}</p>
<h2>Experience</h2>${work}
<h2>Education</h2>${edu}
</main>
<div class="photo"></div>
<div class="head"><h1>${esc(b.name)}</h1><div class="label">${esc(b.label || '')}</div></div>
</div></body></html>`;
}

/** Builds every item; returns { files: { name → Buffer|string }, texts: { id → text }, versions }. */
export async function build({ images = true, committedTemplate = false } = {}) {
  const ptt = pdftotext();
  const docx2txtVersion = run('python3', ['-I', '-c', 'import importlib.metadata as m; print(m.version("docx2txt"))'], { encoding: 'utf8' }).trim();
  let chromiumVersion, sample;
  const tmp = mkdtempSync(join(tmpdir(), 'pcv-proof-'));
  const cache = join(root, '.cache', 'og-fonts'); mkdirSync(cache, { recursive: true });
  const browser = await chromium.launch();
  const files = {}, texts = {}, sizes = {}; chromiumVersion = browser.version();
  try {
    const ctx = await browser.newContext();
    await ctx.route((u) => /^https?:/.test(u.href), async (route) => { // fonts from the CDN mirrors, through curl (proxy-aware)
      const url = route.request().url(), f = join(cache, createHash('sha1').update(url).digest('hex'));
      if (!existsSync(f) && spawnSync('curl', ['-fsSL', '--retry', '2', '-o', f, url]).status) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
      return route.fulfill({ body: readFileSync(f), headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } });
    });
    await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
    const app = await ctx.newPage();
    await app.goto('file://' + join(root, 'index.html'));
    await app.waitForFunction(() => window.PCV && window.PCV.app);
    sample = await app.evaluate(() => window.PCV.model.sample('en'));
    const fonts = JSON.parse(readFileSync(join(root, 'js', 'fonts.js'), 'utf8').match(/PCV\.FONTS = (\{.*\});/s)[1]);
    for (const it of ITEMS) {
      const ext = it.docx ? 'docx' : 'pdf', file = join(tmp, `${it.id}.${ext}`);
      if (it.template && committedTemplate) {
        // Chromium's glyph positions vary a little between machines, enough to change how pdftotext spaces letter-spaced
        // text: the check reads the committed template PDF (the one the page offers), not a new print of it
        writeFileSync(file, readFileSync(join(PROOF_DIR, 'template.pdf')));
      } else if (it.template) {
        const m = await app.evaluate(() => window.PCV.model.sample('en'));
        const p = await browser.newPage();
        await p.setContent(templateHtml(m, fonts)); await p.evaluate(() => document.fonts.ready);
        writeFileSync(file, await p.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }));
        await p.close();
      } else {
        const b64 = await app.evaluate(async ([k, layout, docx, date]) => {
          const m = PCV.model.sample(k); m.meta.polyglotcv.documentDate = date;
          const r = await (docx ? PCV.docx : PCV.pdf).build(m, { layout });
          let bin = ''; for (const x of r.bytes) bin += String.fromCharCode(x); return btoa(bin);
        }, [it.sample, it.layout, !!it.docx, DOCUMENT_DATE]);
        writeFileSync(file, Buffer.from(b64, 'base64'));
      }
      if (it.docx) {
        texts[it.id] = tidy(run('python3', ['-I', '-c', 'import sys, docx2txt; sys.stdout.write(docx2txt.process(sys.argv[1]))', file], { encoding: 'utf8' }));
        continue;
      }
      texts[it.id] = tidy(run(ptt, [...EXTRACT.pdf, file, '-'], { encoding: 'utf8' }));
      if (it.raw) texts[it.id + '.raw'] = tidy(run(ptt, ['-raw', ...EXTRACT.pdf, file, '-'], { encoding: 'utf8' }));
      if (it.pdf) files[`${it.id}.pdf`] = readFileSync(file);
      if (images) {
        // page 1 at twice the shown width (sharp on high-density screens), as WebP
        run('pdftoppm', ['-f', '1', '-l', '1', '-scale-to-x', String(it.width * 2), '-scale-to-y', '-1', '-png', '-singlefile', file, join(tmp, it.id)]);
        const out = join(tmp, it.id + '.webp');
        const wh = run('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nim = Image.open(sys.argv[1]).convert("RGB")\nim.save(sys.argv[2], "WEBP", quality=62, method=6)\nprint(im.width, im.height)', join(tmp, it.id + '.png'), out], { encoding: 'utf8' }).trim().split(' ').map(Number);
        files[`${it.id}.webp`] = readFileSync(out);
        sizes[it.id] = { width: it.width, height: Math.round(wh[1] * it.width / wh[0]) };
      }
    }
    await ctx.close();
  } finally {
    await browser.close(); rmSync(tmp, { recursive: true, force: true });
  }
  for (const [id, t] of Object.entries(texts)) files[`${id}.txt`] = t;
  const versions = { // short names, filled into the page's text ({pdftotext}, {docx2txt}, {chromium})
    pdftotext: `pdftotext ${EXTRACT.pdftotextVersion} (poppler)`,
    docx2txt: `docx2txt ${docx2txtVersion} (Python)`,
    chromium: `Chromium ${chromiumVersion} (Playwright's page.pdf())`,
  };
  const commands = { pdftotext: ['pdftotext', ...EXTRACT.pdf, 'file.pdf', '-'].join(' '), docx2txt: 'python3 -c "import docx2txt; print(docx2txt.process(\'file.docx\'))"' };
  return { files, texts, sizes, versions, commands, sample };
}

export const manifest = () => JSON.parse(readFileSync(join(PROOF_DIR, 'manifest.json'), 'utf8'));

/** Regenerates the text and compares it with the committed files → [[ok, message]]. */
export async function check() {
  const out = [], { texts, sample } = await build({ images: false, committedTemplate: true });
  const values = [sample.basics.name, sample.basics.email, ...sample.work.map((w) => w.position), ...sample.education.map((e) => e.institution)];
  const flat = (t) => t.replace(/\s+/g, ' ');
  out.push([values.every((v) => flat(texts.template).includes(v)), 'the committed template.pdf holds the current English sample (name, email, every job title and school)']);
  for (const it of ITEMS) for (const id of it.raw ? [it.id, it.id + '.raw'] : [it.id]) {
    const f = join(PROOF_DIR, `${id}.txt`), have = existsSync(f) ? readFileSync(f, 'utf8') : null, now = texts[id];
    out.push([have === now, `assets/proof/${id}.txt is what ${it.docx ? 'docx2txt' : id.endsWith('.raw') ? 'pdftotext -raw' : 'pdftotext'} reads from ${it.template ? 'the comparison template' : `the app's ${it.sample}/${it.layout} ${it.docx ? 'DOCX' : 'PDF'}`} today` + (have === now ? '' : have == null ? ' (missing)' : ' — it changed: run node tools/proof-assets.mjs and commit assets/proof/' + diffHint(have, now))]);
  }
  // the PDFs the page offers for download read exactly as the page shows them (a stale download cannot contradict it)
  const ptt = pdftotext();
  for (const it of ITEMS.filter((x) => x.pdf)) {
    const f = join(PROOF_DIR, `${it.id}.pdf`);
    for (const [id, mode] of [[it.id, []], ...(it.raw ? [[it.id + '.raw', ['-raw']]] : [])]) {
      const have = existsSync(join(PROOF_DIR, `${id}.txt`)) ? readFileSync(join(PROOF_DIR, `${id}.txt`), 'utf8') : null;
      const got = existsSync(f) ? tidy(run(ptt, [...mode, ...EXTRACT.pdf, f, '-'], { encoding: 'utf8' })) : null;
      out.push([got != null && got === have, `the downloadable assets/proof/${it.id}.pdf gives exactly assets/proof/${id}.txt` + (got == null ? ' (missing)' : got === have ? '' : ': run node tools/proof-assets.mjs and commit assets/proof/' + diffHint(have || '', got))]);
    }
  }
  const m = manifest();
  for (const it of ITEMS.filter((x) => !x.docx)) out.push([!!m.images[it.id] && existsSync(join(PROOF_DIR, `${it.id}.webp`)), `assets/proof/${it.id}.webp exists and has its size in manifest.json`]);
  return out;
}
function diffHint(a, b) {
  const x = a.split('\n'), y = b.split('\n'); let i = 0; while (i < x.length && x[i] === y[i]) i++;
  return `\n      line ${i + 1}: committed ${JSON.stringify(x[i])}\n      line ${i + 1}: now       ${JSON.stringify(y[i])}`;
}

if (process.argv[1] && process.argv[1].endsWith('proof-assets.mjs')) {
  if (process.argv.includes('--check')) {
    let failed = 0;
    for (const [ok, msg] of await check()) { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); }
    console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
    process.exit(failed ? 1 : 0);
  }
  const { files, sizes, versions, commands } = await build();
  mkdirSync(PROOF_DIR, { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(join(PROOF_DIR, name), data);
  writeFileSync(join(PROOF_DIR, 'manifest.json'), JSON.stringify({ $comment: 'Written by tools/proof-assets.mjs; the /proof/ page reads it.', tools: versions, commands, images: sizes }, null, 2) + '\n');
  for (const [name, data] of Object.entries(files)) console.log(`${name}: ${(data.length / 1024).toFixed(1)} KB`);
}
