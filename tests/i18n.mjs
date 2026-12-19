// The interface's catalogs and formatter (js/ui.js, js/i18n/ui-*.js), without a browser:
//   - every English message has a translator's note and parses; every other catalog has exactly the English keys, with
//     the same parameters (names, types, select choices) and no plural without "other";
//   - every key is used (in the code, index.html or the field registry) and every key the code names exists;
//   - index.html's static text is the catalog's (what the app writes there at run time, and the build writes into the
//     localized entry pages); the layouts' English names and descriptions are the catalog's;
//   - the formatter: placeholders, plurals by Intl.PluralRules, select, numbers, dates, the fallback chain, the
//     pseudo-locales, and that it never throws.
// The pseudo-locales on every screen of the app (no hard-coded text, no overflow, right to left): tests/e2e.mjs, group i18n.
// Usage: node tests/i18n.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { localizeHtml } from '../tools/site-pages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`); };

/** A page-like context with js/ui.js, every catalog and (optionally) more scripts. */
function load(extra = [], { search = '', languages = ['en-US'], stored = null } = {}) {
  const store = new Map(stored ? [['polyglotcv:ui-lang', stored]] : []);
  const window = { location: { search }, navigator: { languages, language: languages[0] },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } };
  window.window = window;
  const ctx = vm.createContext({ window, Intl, console: { warn() {}, error: console.error, log: console.log }, URLSearchParams, location: window.location, navigator: window.navigator, localStorage: window.localStorage });
  vm.runInContext(read('js/ui.js'), ctx);
  const catalogs = readdirSync(join(root, 'js', 'i18n')).filter((f) => /^ui-[\w-]+\.js$/.test(f)).sort();
  for (const f of catalogs) vm.runInContext(read('js/i18n/' + f), ctx);
  for (const f of extra) vm.runInContext(read(f), ctx);
  return { PCV: window.PCV, catalogs, store };
}

const { PCV, catalogs } = load(['js/fields.js']);
const ui = PCV.ui, en = ui.messages.en, keys = Object.keys(en);
console.log(`${keys.length} English messages; catalogs: ${catalogs.join(', ')}`);

/* ---------- the English catalog ---------- */
{
  const noNote = keys.filter((k) => !en[k] || typeof en[k].note !== 'string' || en[k].note.trim().length < 10);
  check(!noNote.length, 'every English message has a translator’s note' + (noNote.length ? ': ' + noNote.slice(0, 10).join(', ') : ''));
  const empty = keys.filter((k) => typeof en[k].msg !== 'string' || !en[k].msg.length);
  check(!empty.length, 'every English message has text' + (empty.length ? ': ' + empty.join(', ') : ''));
  const bad = [];
  for (const k of keys) { try { ui.parse(en[k].msg); } catch (e) { bad.push(`${k}: ${e.message}`); } }
  check(!bad.length, 'every English message parses (placeholders, plural and select)' + (bad.length ? ': ' + bad.join('; ') : ''));
  const keyForm = keys.filter((k) => !/^[a-z][A-Za-z]*(\.[A-Za-z0-9_-]+)+$/.test(k));
  check(!keyForm.length, 'keys are dotted names: namespace.name…' + (keyForm.length ? ': ' + keyForm.join(', ') : ''));
}

/* ---------- every other catalog against the English one ---------- */
const sig = (m) => { const s = ui.signature(m); return JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]])); };
const selects = (m) => { const out = []; const walk = (ns) => ns.forEach((n) => { if (n && n.options) { if (n.type === 'select') out.push(n.arg + ':' + Object.keys(n.options).sort().join('|')); Object.values(n.options).forEach(walk); } }); walk(ui.parse(m)); return out.sort().join(' '); };
for (const lang of Object.keys(ui.messages).filter((l) => l !== 'en')) {
  const cat = ui.messages[lang], ks = Object.keys(cat);
  const missing = keys.filter((k) => !(k in cat)), extra = ks.filter((k) => !(k in en));
  check(!missing.length && !extra.length, `${lang}: exactly the English keys` + (missing.length ? ` — missing ${missing.length}: ${missing.slice(0, 8).join(', ')}` : '') + (extra.length ? ` — not in English: ${extra.slice(0, 8).join(', ')}` : ''));
  const diff = [];
  for (const k of ks.filter((x) => x in en)) {
    const m = typeof cat[k] === 'string' ? cat[k] : cat[k] && cat[k].msg;
    try { if (sig(m) !== sig(en[k].msg) || selects(m) !== selects(en[k].msg)) diff.push(k); } catch (e) { diff.push(`${k} (${e.message})`); }
  }
  check(!diff.length, `${lang}: every message has the English one’s parameters, plural/select arguments and select choices` + (diff.length ? ': ' + diff.slice(0, 10).join(', ') : ''));
}

/* ---------- used keys, and keys the code names ---------- */
{
  const files = [];
  const walk = (d) => { for (const f of readdirSync(join(root, d), { withFileTypes: true })) { const p = d + '/' + f.name; if (f.isDirectory()) { if (!['vendor', 'i18n'].includes(f.name)) walk(p); } else if (/\.js$/.test(f.name)) files.push(p); } };
  walk('js');
  // (js/ui.js is the formatter itself; js/agent-docs.js is generated documentation for agents)
  const src = files.filter((f) => !['js/ui.js', 'js/agent-docs.js'].includes(f)).map((f) => [f, read(f)]).concat([['index.html', read('index.html')]]);
  const NS = new Set(keys.map((k) => k.split('.')[0]));
  const literal = new Set(), unknown = [];
  for (const [f, text] of src) {
    for (const m of text.matchAll(/(['"`])([a-z][A-Za-z]*(?:\.[A-Za-z0-9_-]+)+)\1/g)) {
      const k = m[2];
      if (!NS.has(k.split('.')[0])) continue;
      literal.add(k);
      if (!(k in en) && !/\.(md|xml|json|jsonld|js|html?|txt|pdf|docx|zip|png|css)$/.test(k)) unknown.push(`${f}: ${k}`); // (not file names)
    }
    for (const m of text.matchAll(/data-i18n="([^"]+)"/g)) { literal.add(m[1]); if (!(m[1] in en)) unknown.push(`${f}: ${m[1]}`); }
    for (const m of text.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of m[1].split(';')) { const k = pair.split(':')[1]; if (k) { literal.add(k.trim()); if (!(k.trim() in en)) unknown.push(`${f}: ${k}`); } }
  }
  // (code names some calls' keys only in part: `section.${name}.title`, 'layout.' + id + '.label' …; those keys come
  // from the data that drives them)
  check(!unknown.length, 'every message key named in the code and in index.html is in the catalog' + (unknown.length ? ': ' + unknown.join(', ') : ''));
  const used = new Set(literal);
  PCV.fields.messageKeys().forEach((k) => used.add(k));
  const layouts = readdirSync(join(root, 'js', 'layouts')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3));
  layouts.forEach((id) => { used.add(`layout.${id}.label`); used.add(`layout.${id}.description`); });
  const editor = read('js/editor.js'), app = read('js/app.js');
  for (const m of editor.matchAll(/\b\w+: section\('(\w+)', [^\n]*?(, true)?\),$/gm)) ['title', 'add', 'entry'].concat(m[2] ? ['hint'] : []).forEach((x) => used.add(`section.${m[1]}.${x}`));
  ['you', 'contact', 'where', 'personal', 'sensitive', 'summary', 'thiscv'].forEach((g) => used.add('group.' + g));
  const arr = (text, re) => { const m = re.exec(text); if (!m) throw new Error('not found: ' + re); return [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]); };
  arr(app, /const SAMPLES = \(\) => \[([^\]]+)\]/).forEach((id) => used.add('samples.' + id));
  arr(editor, /const dims = \[([^\]]+)\]/).forEach((k) => used.add('cefr.' + k));
  arr(editor, /const LABEL_NAMES = \[([^\]]+)\]/).forEach((k) => used.add('labels.' + k));
  const unused = keys.filter((k) => !used.has(k));
  check(!unused.length, `every catalog key is used (${used.size} keys reached)` + (unused.length ? ` — unused ${unused.length}: ${unused.slice(0, 15).join(', ')}` : ''));
  const sections = ['profiles', ...PCV.fields.sectionOrder];
  const secMissing = sections.flatMap((s) => ['title', 'add', 'entry'].map((x) => `section.${s}.${x}`)).filter((k) => !(k in en));
  check(!secMissing.length, 'every section of the form has its title, “Add” button and entry name' + (secMissing.length ? ': ' + secMissing.join(', ') : ''));
  const layMissing = layouts.flatMap((id) => [`layout.${id}.label`, `layout.${id}.description`]).filter((k) => !(k in en));
  check(!layMissing.length, 'every layout has its name and description' + (layMissing.length ? ': ' + layMissing.join(', ') : ''));
}

/* ---------- English text outside the catalog that must match it ---------- */
{
  const html = read('index.html');
  check(localizeHtml(html, 'en') === html, 'index.html’s static text and labels are the English catalog’s (data-i18n, data-i18n-attr)');
  const n = (html.match(/data-i18n(-attr)?="/g) || []).length;
  check(n >= 35, `index.html marks its static text for the catalog (${n} elements)`);
  const bad = [];
  for (const f of readdirSync(join(root, 'js', 'layouts')).filter((x) => x.endsWith('.js'))) {
    const id = f.slice(0, -3), text = read('js/layouts/' + f);
    const reg = new RegExp(`PCV\\.layouts(?:\\.${id.replace(/-/g, '_')}|\\['${id}'\\]) = \\{ id: '${id}', label: '([^']+)'(?:, description: '([^']+)')?`).exec(text);
    if (!reg) { bad.push(id + ' (registration not found)'); continue; }
    if (en[`layout.${id}.label`].msg !== reg[1]) bad.push(`${id}: label`);
    if (reg[2] && en[`layout.${id}.description`].msg !== reg[2]) bad.push(`${id}: description`);
  }
  check(!bad.length, 'the layouts’ English names and descriptions (what agents read) are the catalog’s' + (bad.length ? ': ' + bad.join(', ') : ''));
  const css = read('css/app.css');
  const physical = [...css.matchAll(/(?:^|[;{\s])((?:margin|padding|border)-(?:left|right)(?:-[a-z]+)?|left|right|float|clear)\s*:\s*[^;}]+/g)].map((m) => m[0].trim()).filter((x) => !/^(?:float|clear)\s*:\s*none/.test(x));
  const fourValue = [...css.matchAll(/[{;]\s*(margin|padding|inset)\s*:\s*([^;}]+)/g)].filter((m) => { const v = m[2].trim().split(/\s+/); return v.length === 4 && v[1] !== v[3]; }).map((m) => m[0]);
  const textAlign = [...css.matchAll(/text-align\s*:\s*(left|right)/g)].map((m) => m[0]);
  const all = physical.concat(fourValue, textAlign);
  check(!all.length, 'css/app.css uses logical properties only (no left/right margins, paddings, borders, positions, floats or alignment)' + (all.length ? ': ' + all.join(' ‖ ') : ''));
  check(![...css.matchAll(/content\s*:\s*"([^"]*)"/g)].some((m) => /[A-Za-z]{2}/.test(m[1].replace(/\\[0-9A-Fa-f]+\s?/g, ''))), 'css/app.css writes no words of its own (content: attr(…) from the catalog)');
}

/* ---------- the formatter ---------- */
{
  const t = load([], { languages: ['en-US'] }).PCV.ui;
  t.messages.xx = { 'a.b': { msg: 'Hallo {name}' }, 'a.c': { msg: '{count, plural, one {# Datei} other {# Dateien}}' } };
  t.messages.en['a.b'] = { msg: 'Hello {name}', note: 'test' };
  t.messages.en['a.c'] = { msg: '{count, plural, one {# file} other {# files}}', note: 'test' };
  t.messages.en['a.d'] = { msg: 'Only English {x, select, yes {yes} other {no}}', note: 'test' };
  t.messages.en['a.e'] = { msg: 'At {when, time} on {day, date}', note: 'test' };
  t.messages.en['a.f'] = { msg: '{n, number} and {m}', note: 'test' };
  t.messages.en['a.g'] = { msg: '{count, plural, =0 {none} one {one} two {two} few {few} many {many} other {# other}}', note: 'test' };
  check(t.t('a.b', { name: 'Ada' }) === 'Hello Ada', 'placeholders: ' + t.t('a.b', { name: 'Ada' }));
  check(t.t('a.c', { count: 1 }) === '1 file' && t.t('a.c', { count: 2 }) === '2 files' && t.t('a.c', { count: 1234 }) === '1,234 files', 'plurals (Intl.PluralRules), # formatted: ' + [1, 2, 1234].map((n) => t.t('a.c', { count: n })).join(' | '));
  check(t.t('a.d', { x: 'yes' }) === 'Only English yes' && t.t('a.d', { x: 'maybe' }) === 'Only English no', 'select, with “other” as the fallback');
  check(/^At \d\d:\d\d(\s?[AP]M)? on \w{3} \d{1,2}, \d{4}$/.test(t.t('a.e', { when: new Date(2026, 3, 1, 14, 5), day: '2026-04-01T12:00:00Z' })), 'dates and times by Intl: ' + t.t('a.e', { when: new Date(2026, 3, 1, 14, 5), day: '2026-04-01T12:00:00Z' }));
  check(t.t('a.f', { n: 1234.5, m: 1000 }) === '1,234.5 and 1,000', 'numbers by Intl: ' + t.t('a.f', { n: 1234.5, m: 1000 }));
  check(t.t('a.b', null) === 'Hello {name}' && t.t('a.c', {}) !== '' && t.t('a.x.missing') === 'a.x.missing' && t.t(undefined) === 'undefined', 'never throws: a missing parameter stays visible, a missing key comes back as the key');
  t.setLang('xx');
  check(t.lang === 'xx' && t.t('a.b', { name: 'Ada' }) === 'Hallo Ada' && t.t('a.c', { count: 3 }) === '3 Dateien', 'a language’s own messages: ' + t.t('a.c', { count: 3 }));
  check(t.t('a.d', { x: 'yes' }) === 'Only English yes', 'a message the language lacks falls back to English');
  t.messages['xx-yy'] = {};
  t.setLang('xx-YY');
  check(t.lang === 'xx-yy' && t.t('a.b', { name: 'Ada' }) === 'Hallo Ada', 'fallback chain: the language (xx-YY) → its base language (xx) → English');
  t.setLang('ar');
  check(t.lang === 'xx-yy', 'a language without a catalog is not set (no partial switch)');
  t.messages.ar = {};
  t.setLang('ar');
  const cats = [0, 1, 2, 5].map((n) => t.t('a.g', { count: n }).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)));
  check(t.dir === 'rtl' && cats.join('|') === 'none|one|2 other|5 other', `plural categories of the message’s own language (an English message in an Arabic interface: one/other, never “two”): ${cats.join(' | ')}`);
  t.setLang('en-XA');
  const ps = t.t('a.b', { name: 'Ada' });
  check(/^⟦[^A-Za-z]* Ada⟧$/.test(ps) && ps.length > 'Hello Ada'.length * 1.2, 'en-XA: accented, longer, bracketed, parameters as they are: ' + ps);
  check(t.t('a.x.missing') === '⚠a.x.missing', 'en-XA: a missing key is marked');
  t.setLang('ar-XB');
  const ar = t.t('a.b', { name: 'Ada' });
  check(t.dir === 'rtl' && /^⟦\u202e[^A-Za-z]*\u202c Ada⟧$/.test(ar.replace(/\u202c\s*\u202e/g, '')) || /^⟦\u202e.*\u202cAda⟧$/.test(ar), 'ar-XB: right to left, its own words in an override, parameters as they are: ' + JSON.stringify(ar));
  const n = t.note('a.f', { n: 2, m: 3 }, { path: 'basics.phone' });
  check(n.message === '2 and 3' && n.path === 'basics.phone' && t.text(n).startsWith('⟦'), 'a note’s message is English (agents, files); text() shows it in the interface’s language');
  const e = t.error('a.b', { name: 'Ada' });
  check(Object.prototype.toString.call(e) === '[object Error]' && e.message === 'Hello Ada' && t.errorText(e).startsWith('⟦'), 'an error’s message is English; errorText() shows it in the interface’s language');
  // where the language comes from
  const from = (o) => { const x = load([], o).PCV.ui; return [x.lang, x.source]; };
  check(String(from({ languages: ['fr-FR', 'en-GB'] })) === 'en,browser', 'the first supported browser language (fr → none yet, en-GB → en)');
  check(String(from({ languages: ['fr-FR'] })) === 'en,default', 'no supported browser language: English');
  check(String(from({ search: '?ui-lang=en-XA', stored: 'en' })) === 'en-XA,url', '?ui-lang= first (also the pseudo-locales)');
  check(String(from({ stored: 'en', languages: ['de'] })) === 'en,stored', 'then the stored choice');
  check(String(from({ stored: 'en-XA' })) === 'en,browser', 'a pseudo-locale is never taken from storage');
  const dev = load([], {}).PCV.ui, devOn = load([], { search: '?ui-dev=1' }).PCV.ui;
  check(!dev.languages().some((l) => /-X[AB]$/.test(l.tag)) && devOn.languages().some((l) => l.tag === 'ar-XB' && l.dir === 'rtl'), 'the pseudo-locales are offered only with ?ui-dev=1');
  check(dev.languages()[0].tag === 'en' && dev.languages()[0].name === 'English', 'languages are named in their own language');
}
{
  // every English message renders in both pseudo-locales without a Latin letter of its own
  const x = load([]).PCV.ui;
  const sample = { count: 2, n: 2, pages: 2, rows: 2 };
  const leaks = [];
  for (const lang of ['en-XA', 'ar-XB']) {
    x.setLang(lang);
    for (const k of keys) {
      const sig2 = x.signature(en[k].msg), p = {};
      for (const [a, ty] of Object.entries(sig2)) p[a] = ty === 'plural' || ty === 'number' ? 2 : ty === 'date' || ty === 'time' ? new Date(2026, 0, 2) : ty === 'select' ? 'other' : '';
      const v = x.t(k, Object.assign({}, sample, p));
      if (!v.startsWith('⟦') || !v.endsWith('⟧') || /[A-Za-z]/.test(v)) leaks.push(`${lang} ${k}: ${v.slice(0, 60)}`);
    }
  }
  check(!leaks.length, `every message renders in en-XA and ar-XB, bracketed, with no Latin letter left (${keys.length * 2})` + (leaks.length ? ': ' + leaks.slice(0, 8).join(' ‖ ') : ''));
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
