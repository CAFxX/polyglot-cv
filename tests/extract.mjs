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

/** What a reader is not held to: { readers (RegExp on the reader's id), layouts (ids; omitted: every layout), rtl (only
 *  right-to-left documents), tables (only Word documents with tables), checks: ['values' (checkText), 'order'
 *  (checkEntries), 'labels' (letter-spaced labels verbatim)], reason }. Every other reading of every sample in every
 *  layout is held to every check. Listed in README.md (Tests) too; the site's claims are made with these in mind. */
export const EXEMPT = [
  { readers: /^pdftotext.* -raw$/, rtl: true, checks: ['values', 'order', 'labels'],
    reason: 'right-to-left text is drawn in visual order (as PDF readers expect) and -raw keeps the content stream order: right-to-left words come out backwards' },
  { readers: /^pdfminer/, rtl: true, checks: ['values', 'order', 'labels'],
    reason: 'pdfminer.six does no bidi reordering: right-to-left text comes out in visual order, backwards' },
  { readers: /^pdftotext(?! .*-raw$)/, rtl: true, checks: ['labels'],
    reason: 'letter-spaced right-to-left labels come out in visual order' },
  { readers: /^pdfminer/, layouts: ['de-lebenslauf', 'jp-rirekisho', 'jp-shokumu', 'kr-standard'], checks: ['values', 'order'],
    reason: "pdfminer.six's layout analysis groups the cells of a form's column into one text box (the Lebenslauf's date and label column, the 履歴書's year and month columns, the 職務経歴書's 期間 column, the Korean form's grid): a column is read apart from its rows" },
  { readers: /^pdftotext(?! .*-raw$)/, layouts: ['kr-standard'], checks: ['values', 'order'],
    reason: "the Korean form keeps the government form's grid, and pdftotext's default mode reads its career table column by column (all companies, then all duties, positions, periods); it also drops a hyphen that ends a line in a narrow cell (IT-/Projektleiter) and the spaces of a name written apart there (홍 길 동). In stored order (-raw), PDF.js, the tags and the Word document it reads row by row" },
  { readers: /^pdftotext(?! .*-raw$)/, layouts: ['jp-shokumu'], rtl: true, checks: ['values', 'order'],
    reason: "an Arabic CV on the 職務経歴書: pdftotext's default mode reads its right-aligned text and the 期間 column side by side and moves the range's wave dash" },
  { readers: /^(pandoc -t plain|python-docx \(Document\.paragraphs\))$/, tables: true, checks: ['values', 'order'],
    reason: 'pandoc -t plain draws a table as a grid, cells side by side; Document.paragraphs leaves out table text by design (these Word documents have tables: the national forms, and the default design with a photo)' },
];
/** The exemption of reader `id` from `check` for a document, or null. d: { layout, rtl, tables } */
export function exempt(id, check, d) {
  const e = EXEMPT.find((x) => x.readers.test(id) && x.checks.includes(check) && (!x.layouts || x.layouts.includes(d.layout)) && (!x.rtl || d.rtl) && (!x.tables || d.tables));
  return e ? e.reason : null;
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
  if (!process.env.PDFTOTEXT_ALT) need(false, 'a second pdftotext build (PDFTOTEXT_ALT)');
  t.py = process.env.PDFMINER_PYTHON || 'python3';
  t.miner = need(spawnSync(t.py, ['-I', '-c', 'import pdfminer'], { encoding: 'utf8' }).status === 0, `pdfminer.six (${t.py})`);
  t.python = need(spawnSync('python3', ['-I', '-c', 'import docx, docx2txt'], { encoding: 'utf8' }).status === 0, 'python-docx and docx2txt');
  t.pandoc = need(!!has('pandoc', ['--version']), 'pandoc');
  try { t.mammoth = createRequire(import.meta.url)('mammoth'); } catch (e) { t.mammoth = null; }
  need(!!t.mammoth, 'mammoth');
  return t;
}

/** Every PDF reader on `file`, side by side. → [{ id, text }] (a reader that fails gives { id, error }). */
export async function readPdf(file, t) {
  const jobs = [];
  for (const [bin, label] of t.pdftotexts) for (const raw of [false, true]) jobs.push([label + (raw ? ' -raw' : ''), exec(bin, [...(raw ? ['-raw'] : []), '-enc', 'UTF-8', file, '-'])]);
  if (t.miner) jobs.push(['pdfminer.six', exec(t.py, ['-I', '-c', MINER, file])]);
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
