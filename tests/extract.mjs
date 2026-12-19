/* Every text extractor the tests read PDFs and Word documents with, in one place (used by tests/e2e.mjs), and the one
 * table of what a reader is not held to (EXEMPT).
 *
 * PDF readers: pdftotext in its default mode (it guesses the reading order from where text sits on the page: what many
 * résumé parsers start from) and with -raw (content-stream order), each with the pdftotext on the PATH and with
 * PDFTOTEXT_ALT (another poppler major version: CI runs the runner's 26.x and Ubuntu 24.04's 24.02,
 * tests/validators/poppler-alt.sh); pdfminer.six (PDFMINER_PYTHON, default python3). PDF.js (getTextContent in
 * content-stream order) and the structure tree's order are read in the page by the caller and added to these.
 * Word readers: python-docx (body in document order, and Document.paragraphs), docx2txt (tests/validators/docx-text.py),
 * mammoth's raw text, pandoc -t plain, LibreOffice's text export (the caller's soffice wrapper).
 *
 * In CI (GITHUB_ACTIONS) a reader that is missing fails the run; elsewhere it is skipped with a notice (tools()).
 * The readers of one file run side by side (child processes in parallel). */
import { execFile } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { createRequire } from 'node:module';

const exec = (cmd, args, o = {}) => new Promise((res) => execFile(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 180000, ...o }, (err, stdout, stderr) => res(err ? { ok: false, out: '', err: String(stderr || err.message).slice(0, 300) } : { ok: true, out: stdout })));
const MINER = 'import sys\nfrom pdfminer.high_level import extract_text\nsys.stdout.write(extract_text(sys.argv[1]))';
const MINER_RANGE = 'import sys\nfrom pdfminer.high_level import extract_text\nsys.stdout.write(extract_text(sys.argv[1], page_numbers=range(int(sys.argv[2]) - 1, int(sys.argv[3]))))';

/** What a reader is not held to, one row per exemption: { id, readers (RegExp on the reader's id), docs (the documents
 *  it applies to: "sample-layout"), checks: { check → RegExp on the problem's text }, reason }. A check: 'values'
 *  (checkText), 'order' (checkEntries), 'clean' (checkClean). A problem is spared only when a row matches its reader,
 *  document, check and text; every other reading of every sample in every layout is held to every check. The rows are
 *  exact: a row that spares nothing in a run, or that names a document on which its check passes, fails the run
 *  (Exemptions.done), unless the row lists the document in mayPass (a reading that passes there for some of the row's
 *  readers, or with some versions of the tools, and fails for others; a row whose documents are all in mayPass may
 *  also go unused in a run). Listed in README.md (Tests) too; the ATS page (site-strings/en.json) says the same. */
const docs = (layouts, samples) => layouts.flatMap((l) => samples.map((s) => `${s}-${l}`));
const LTR = ['en', 'ja', 'ko', 'de', 'us', 'all'], ALL_SAMPLES = ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all'], FORMS = ['jp-rirekisho', 'jp-shokumu', 'kr-standard'];
const RTL_LAYOUTS = ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard'];
const DEFAULT_MODE = /^pdftotext(?! .*-raw$)/;
export const EXEMPT = [
  { id: 'raw-rtl', readers: /^pdftotext.* -raw$/, docs: docs(RTL_LAYOUTS, ['ar']), checks: { values: /./, order: /./ },
    reason: 'right-to-left text is drawn in visual order (as PDF readers expect) and -raw keeps the content stream order: right-to-left words come out backwards' },
  { id: 'raw-rtl-labels', readers: /^pdftotext.* -raw$/, docs: ['ar-default'], checks: { clean: /letter-spaced label/ },
    reason: 'the same: the letter-spaced Arabic section headings come out backwards' },
  { id: 'pdfminer-rtl', readers: /^pdfminer/, docs: docs(RTL_LAYOUTS, ['ar']), checks: { values: /./, order: /./ },
    reason: 'pdfminer.six does no bidi reordering: right-to-left text comes out in visual order, backwards' },
  { id: 'pdfminer-rtl-labels', readers: /^pdfminer/, docs: ['ar-default'], checks: { clean: /letter-spaced label/ },
    reason: 'the same: the letter-spaced Arabic section headings come out backwards' },
  { id: 'pdfminer-columns', readers: /^pdfminer/, docs: docs(['de-lebenslauf', 'jp-rirekisho'], LTR), checks: { values: /./ },
    reason: "pdfminer.six's layout analysis groups the cells of a form's column into one text box (the Lebenslauf's date and label column, the 履歴書's year and month columns): a column is read apart from its rows" },
  { id: 'pdfminer-columns-order', readers: /^pdfminer/, docs: [...docs(['de-lebenslauf'], ['ja', 'ko', 'us']), ...docs(['jp-rirekisho'], LTR), ...docs(['jp-shokumu'], ['de', 'ko'])], checks: { order: /./ },
    reason: "the same column grouping puts some entries' dates or titles after the next entry (the Lebenslauf, the 履歴書, the 職務経歴書's 期間 column)" },
  { id: 'kr-head', readers: /^(pdftotext(?! .*-raw$).*|pdfminer.*)$/, docs: ['ko-kr-standard', 'us-kr-standard', 'all-kr-standard'], checks: { values: /^the name is not at the start/ }, mayPass: ['all-kr-standard'],
    reason: "the Korean form opens with its 구분 / 지원직무 row (the kind of application and the position applied for) above the name: tools that read by position read that row first, a long position past the test's 40 characters. Stored order (-raw), PDF.js and the tags read the name first" },
  { id: 'shokumu-rtl', readers: DEFAULT_MODE, docs: ['ar-jp-shokumu'], checks: { values: /date missing/, order: /./ },
    reason: "an Arabic CV on the 職務経歴書: pdftotext's default mode reads its right-aligned text and the 期間 column side by side and moves the range's wave dash" },
  { id: 'labels-rtl', readers: /^(pdftotext.* -raw|pdfminer.*)$/, docs: ['jp-rirekisho-rtl-case', 'us-federal-rtl-case'], checks: { labels: /missing: “[\u0600-\u06ff]/ },
    reason: 'the Arabic name and employer printed on a form come out backwards in the readers that keep visual order (-raw, pdfminer.six)' },
  { id: 'nofonts-rtl', readers: /./, docs: ['nofonts-ar-default'], checks: { values: /./ },
    reason: "LibreOffice's own PDF of the Arabic Word document with substitute fonts (its embedded fonts left out on purpose) and the runner's fonts (DejaVu Sans for Arabic): every reader loses or reorders words there (PDF.js finds a control character); the same document with its fonts, and the app's PDF, read whole" },
  { id: 'nofonts-desktop-rtl', readers: /^(pdftotext.* -raw|pdfminer.*|PDF\.js)$/, docs: ['desktop-ar-default'], checks: { values: /./ },
    reason: "the same with a desktop's fonts (Noto Naskh Arabic): pdftotext's default mode reads it whole; -raw and pdfminer.six keep visual order (right-to-left words backwards, as raw-rtl and pdfminer-rtl); PDF.js finds U+0010 (LibreOffice's PDF maps no character to one glyph of «عمّان», the shadda form; pdfminer.six reads (cid:16)) and loses words of its Arabic lines, as it does in LibreOffice's PDF with the embedded fonts" },
  { id: 'nofonts-pdfminer-columns', readers: /^pdfminer/, docs: ['nofonts-ko-kr-standard', 'nofonts-de-de-lebenslauf', 'desktop-ko-kr-standard', 'desktop-de-de-lebenslauf', 'desktop-ja-jp-rirekisho'], checks: { values: /./ }, mayPass: ['desktop-ko-kr-standard', 'desktop-ja-jp-rirekisho'],
    reason: "pdfminer.six reads the columns of the form's table in LibreOffice's rendering apart from its rows, as in ours (with a desktop's fonts: the Korean form and the 履歴書 with LibreOffice 26.2, not 24.2)" },
  { id: 'nofonts-kr-grid', readers: DEFAULT_MODE, docs: ['nofonts-ko-kr-standard', 'desktop-ko-kr-standard'], checks: { values: /missing|header value after the first entry|interleaved|the name is not at the start/ }, mayPass: ['nofonts-ko-kr-standard'],
    reason: "pdftotext's default mode reads LibreOffice's PDF of the Korean form's Word document by position, and what it makes of the form's tables depends on the substitute font. With the runner's fonts, LibreOffice 26.2 sets WenQuanYi Zen Hei on 17.8 pt lines (Word's 27 % extra height for a font that declares a CJK code page, which LibreOffice copies since 25.8; 24.2 keeps the document's 14.7 pt minimum): past 1.5 times the font size (15.75 pt), the farthest apart pdftotext keeps two lines in one block, so a two-line cell's lines are read across the row (\"주식회사\" … \"가나다페이\"). No minimum line height can prevent it (with that extra height WenQuanYi Zen Hei asks for 1.70 em, Noto Sans CJK KR for 1.84 em), and a fixed or reduced one could clip text. With a desktop's fonts (NanumGothic, LibreOffice 24.2 and 26.2), and with the embedded fonts (not tested), the details table (기본 사항) is read a column at a time: a row's tall 주요업무실적 cell, at the right and ending above the next row, neither overlaps the next row's 근무처 and 근무기간 cells across nor along the page, so pdftotext's block order leaves them unordered and reads those first (\"work 2 and work 1 are interleaved\"); the 직위 cell's line also joins the 주요업무실적 line on its baseline (less than 1.5 times the font size apart). Tried and not kept: proportional line spacing (0.85 of single) in the cells keeps a cell's lines in one block with WenQuanYi in 26.2 but not the column order, and with the embedded fonts sets rows tighter than the PDF (all-kr-standard 5 → 4 pages); centring the 직위 cell changes nothing. The app's PDF gives these readers one reading line per row; a Word document has none (no hidden text). -raw, PDF.js and every Word reader read the rows in order" },
  { id: 'nofonts-letterspaced', readers: /^(pdftotext(?! .*-raw$).*|pdfminer.*|PDF\.js)$/, docs: ['nofonts-all-default', 'desktop-all-default'], checks: { values: /without real spaces between its words: “Urban Data Analyst”/ },
    reason: "LibreOffice sets the letter-spaced headline's letters apart with substitute fonts, and these readers lose its word spaces (-raw keeps them)" },
  { id: 'docx-pandoc-grid', readers: /^pandoc -t plain$/, docs: docs(FORMS, ALL_SAMPLES), checks: { values: /./ },
    reason: 'pandoc -t plain draws a table as a grid, cells side by side, so a cell\'s text is cut across lines between its neighbours\' (the Word documents of the 履歴書, the 職務経歴書 and the Korean form are tables)' },
  { id: 'docx-pandoc-grid-order', readers: /^pandoc -t plain$/, docs: docs(['jp-rirekisho', 'jp-shokumu'], ALL_SAMPLES), checks: { order: /./ },
    reason: 'the same grid puts the 履歴書\'s and the 職務経歴書\'s entries out of order (the Korean form\'s rows stay in order there)' },
  { id: 'docx-paragraphs-tables', readers: /^python-docx \(Document\.paragraphs\)$/, docs: docs(FORMS, ALL_SAMPLES), checks: { values: /./, order: /./ },
    reason: 'Document.paragraphs leaves table text out by design (the forms\' Word documents are tables); python-docx in document order reads it' },
  { id: 'lo-dates-rtl', readers: /^(pdftotext.* -raw|pdfminer.*)$/, docs: ['dates-ar-default'], checks: { dates: /./ },
    reason: "Arabic in LibreOffice's PDF read in visual order (-raw, pdfminer.six): an entry's dates come apart from their line" },
  { id: 'lo-dates-rtl-24', readers: /^(pdftotext 24\.\d+ -raw|pdfminer.*)$/, docs: ['dates-ar-us-federal'], checks: { dates: /./ },
    reason: 'the same, for the federal resume (pdftotext 26 -raw keeps those lines whole)' },
  { id: 'lo-dates-rtl-pdfjs', readers: /^PDF\.js$/, docs: ['dates-ar-default'], checks: { dates: /./ },
    reason: "LibreOffice draws Arabic words as runs on slightly different baselines; PDF.js's lines (grouped by baseline) split them" },
];

/** The group of tests/e2e.mjs that holds a row's documents (and checks that the row is used): layouts (form labels),
 *  docx-read (Word readers, LibreOffice's renderings), pdf-extract (the rest). */
export const groupOf = (e) => (e.checks.labels ? 'layouts' : /^(docx-|nofonts-|lo-)/.test(e.id) ? 'docx-read' : 'pdf-extract');
export const rowsOf = (group) => EXEMPT.filter((e) => groupOf(e) === group).map((e) => e.id);

/** Tracks a run's exemptions. spare(id, check, doc, problems) → the problems not exempt (rows are marked used); a row
 *  that names this document and check but spares none of its problems is stale (the check passes). done(ids) →
 *  [ok, message]: no row stale, every row of `ids` used (but on documents it may pass on, or not read in this run). d: { layout,
 *  sample } */
export class Exemptions {
  constructor() { this.used = new Map(); this.stale = []; this.seen = new Set(); }
  rows(id, check, d) { return EXEMPT.filter((x) => x.readers.test(id) && x.checks[check] && x.docs.includes(`${d.sample}-${d.layout}`)); }
  spare(id, check, d, problems) {
    const rows = this.rows(id, check, d), left = [];
    this.seen.add(`${d.sample}-${d.layout}`);
    if (!rows.length) return problems;
    const hit = new Set();
    for (const p of problems) { const r = rows.find((x) => x.checks[check].test(p)); if (r) hit.add(r); else left.push(p); }
    for (const r of rows) {
      if (hit.has(r)) this.used.set(r.id, (this.used.get(r.id) || 0) + 1);
      else if (!(r.mayPass || []).includes(`${d.sample}-${d.layout}`)) this.stale.push(`${r.id}: ${id} passes ${check} on ${d.sample}-${d.layout} (the exemption names that document: narrow it)`);
    }
    return left;
  }
  /** → [[ok, message]] for the rows with these ids */
  done(ids) {
    const out = [[!this.stale.length, 'every exemption is needed where it applies (tests/extract.mjs EXEMPT)' + (this.stale.length ? ' — stale: ' + [...new Set(this.stale)].slice(0, 8).join(' | ') : '')]];
    for (const id of ids) {
      // (a row that may pass on every document of it read in this run is needed with another tool version; a document not
      // read in this run, as the desktop- renderings without NOFONTS_DESKTOP, cannot use it)
      const row = EXEMPT.find((e) => e.id === id), read = row ? row.docs.filter((d) => this.seen.has(d)) : [];
      const may = row && read.every((d) => (row.mayPass || []).includes(d));
      out.push([this.used.has(id) || may, `exemption ${id} spares a real problem in this run (${this.used.get(id) || 0} readings)` + (this.used.has(id) ? '' : may ? (read.length ? ' (none here: it may pass, see its reason)' : ' (none of its documents read in this run)') : ': unused, remove it')]);
    }
    return out;
  }
}

/** The readers available here. → { pdftotexts: [[bin, label]], py, miner, mammoth, pandoc, python, missing: [names] }.
 *  report(ok, message): a failed check in CI, a notice elsewhere. */
export function tools(report) {
  const CI = !!process.env.GITHUB_ACTIONS;
  const has = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return !r.error && r.status === 0 ? (r.stderr || r.stdout || '').split('\n')[0] : null; };
  const t = { missing: [] };
  const need = (ok, name) => { if (!ok) { t.missing.push(name); if (CI) report(false, `CI: ${name} is installed (every extractor reads every file)`); else console.log(`  (${name} not available: its readings are skipped here; CI requires it)`); } return ok; };
  t.pdftotexts = [['pdftotext', 'pdftotext'], ...(process.env.PDFTOTEXT_ALT ? [[process.env.PDFTOTEXT_ALT, 'pdftotext (PDFTOTEXT_ALT)']] : [])]
    .filter(([bin, label]) => { const v = has(bin, ['-v']); if (v) t[label] = v; return need(!!v, label + (bin === 'pdftotext' ? '' : ` (${bin})`)); });
  // a reader's id names its version ("pdftotext 26.01"), so that an exemption can name the build it applies to
  t.ids = Object.fromEntries(t.pdftotexts.map(([, label]) => [label, 'pdftotext ' + ((/version (\d+\.\d+)/.exec(t[label] || '') || [])[1] || '?')]));
  if (new Set(Object.values(t.ids)).size < t.pdftotexts.length) report(false, `the two pdftotext builds are different versions (${Object.values(t.ids).join(', ')})`);
  if (!process.env.PDFTOTEXT_ALT) need(false, 'a second pdftotext build (PDFTOTEXT_ALT)');
  t.py = process.env.PDFMINER_PYTHON || 'python3';
  t.miner = need(spawnSync(t.py, ['-I', '-c', 'import pdfminer'], { encoding: 'utf8' }).status === 0, `pdfminer.six (${t.py})`);
  t.python = need(spawnSync('python3', ['-I', '-c', 'import docx, docx2txt'], { encoding: 'utf8' }).status === 0, 'python-docx and docx2txt');
  t.pandoc = need(!!has('pandoc', ['--version']), 'pandoc');
  try { t.mammoth = createRequire(import.meta.url)('mammoth'); } catch (e) { t.mammoth = null; }
  need(!!t.mammoth, 'mammoth');
  return t;
}

/** Every PDF reader on `file`, side by side. o: { page (a Playwright page with the app: adds PDF.js, getTextContent in
 *  content-stream order, right-to-left lines in reading order), first, last (a page range, 1-based) }. → [{ id, text }]
 *  (a reader that fails gives { id, error }). */
export async function readPdf(file, t, o = {}) {
  const jobs = [], range = o.first ? ['-f', String(o.first), '-l', String(o.last || o.first)] : [];
  for (const [bin, label] of t.pdftotexts) for (const raw of [false, true]) jobs.push([t.ids[label] + (raw ? ' -raw' : ''), exec(bin, [...(raw ? ['-raw'] : []), ...range, '-enc', 'UTF-8', file, '-'])]);
  if (t.miner) jobs.push(['pdfminer.six', o.first ? exec(t.py, ['-I', '-c', MINER_RANGE, file, String(o.first), String(o.last || o.first)]) : exec(t.py, ['-I', '-c', MINER, file])]);
  if (o.page) {
    const { streamText, rtlLogical } = await import('./pdf-text.mjs');
    jobs.push(['PDF.js', o.page.evaluate(async ({ bytes, stt, rl, first, last }) => {
      const fn = (src) => new Function('return (' + src + ')')(), L = await window.PCV.preview.load();
      let data = new Uint8Array(bytes);
      if (first) { // (the page range: a copy of the PDF with those pages only)
        const src = await window.PDFLib.PDFDocument.load(data, { updateMetadata: false }), dst = await window.PDFLib.PDFDocument.create();
        (await dst.copyPages(src, Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i))).forEach((pg) => dst.addPage(pg));
        data = await dst.save();
      }
      void L; return { ok: true, out: await fn(stt)(Array.from(data), fn(rl)) };
    }, { bytes: Array.from(readFileSync(file)), stt: streamText.toString(), rl: rtlLogical.toString(), first: o.first || 0, last: o.last || o.first || 0 }).catch((e) => ({ ok: false, err: String(e.message).slice(0, 300) }))]);
  }
  return Promise.all(jobs.map(async ([id, p]) => { const r = await p; return r.ok ? { id, text: r.out } : { id, error: r.err }; }));
}

/** Every Word reader on `file`, side by side. lo(file, to, outDir): the caller's LibreOffice converter (or null). → [{ id,
 *  text }] / { id, error }. */
export async function readDocx(file, t, root, lo) {
  const jobs = [];
  if (t.python) jobs.push(exec('python3', ['-I', join(root, 'tests/validators/docx-text.py'), file]).then((r) => {
    if (!r.ok) return [{ id: 'python-docx', error: r.err }];
    const j = JSON.parse(r.out);
    return [{ id: 'python-docx (document order)', text: j['python-docx'] }, { id: 'python-docx (Document.paragraphs)', text: j['python-docx paragraphs'] }, { id: 'docx2txt', text: j.docx2txt }];
  }));
  if (t.mammoth) jobs.push(t.mammoth.extractRawText({ buffer: readFileSync(file) }).then((r) => [{ id: 'mammoth raw text', text: r.value }]));
  if (t.pandoc) jobs.push(exec('pandoc', ['-t', 'plain', '--wrap=none', file]).then((r) => [r.ok ? { id: 'pandoc -t plain', text: r.out } : { id: 'pandoc -t plain', error: r.err }]));
  if (lo) jobs.push(Promise.resolve().then(() => {
    const dir = dirname(file), txt = join(dir, basename(file).replace(/\.docx$/, '.txt'));
    rmSync(txt, { force: true }); lo(file, 'txt:Text (encoded):UTF8', dir);
    return [existsSync(txt) ? { id: 'LibreOffice text export', text: readFileSync(txt, 'utf8').replace(/^\ufeff/, '') } : { id: 'LibreOffice text export', error: 'no text file' }];
  }));
  return (await Promise.all(jobs)).flat();
}
