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
import { localizeHtml, isTinKey } from '../tools/site-pages.mjs';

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
  const regMissing = PCV.fields.messageKeys().filter((k) => !(k in en));
  check(!regMissing.length, 'every word the field registry reads (labels, hints, per-layout hints, placeholders, options) is in the catalog' + (regMissing.length ? ': ' + regMissing.join(', ') : ''));
  const img = PCV.fields.get('basics.image');
  check(PCV.fields.hintFor(img, 'jp-rirekisho') === en['field.basics.image.hint.jp-rirekisho'].msg && PCV.fields.hintFor(img, 'default') === en['field.basics.image.hint'].msg && PCV.fields.hintFor(img, null) === en['field.basics.image.hint'].msg,
    'a field with per-layout hints shows its layout\'s hint in a CV of that layout, the general one elsewhere (the photo: 履歴書 vs default)');
  const sections = ['profiles', ...PCV.fields.sectionOrder];
  const secMissing = sections.flatMap((s) => ['title', 'add', 'entry'].map((x) => `section.${s}.${x}`)).filter((k) => !(k in en));
  check(!secMissing.length, 'every section of the form has its title, “Add” button and entry name' + (secMissing.length ? ': ' + secMissing.join(', ') : ''));
  const layMissing = layouts.flatMap((id) => [`layout.${id}.label`, `layout.${id}.description`]).filter((k) => !(k in en));
  check(!layMissing.length, 'every layout has its name and description' + (layMissing.length ? ': ' + layMissing.join(', ') : ''));
}

/* ---------- messages a page needs in another language than its interface's (the deployed entry pages carry these) ---------- */
{
  const keys = new Set();
  const app = read('js/app.js'), sug = app.slice(app.indexOf('function suggestLanguage'), app.indexOf('suggestLanguage();')); // (its say() writes in the suggested language)
  for (const [f, text] of [['js/app.js', app], ['js/cvs.js', read('js/cvs.js')], ['js/editor.js', read('js/editor.js')], ['suggestLanguage', sug]]) for (const line of text.split('\n')) {
    if (!/\btIn\(/.test(line) && !(f === 'suggestLanguage' && /\bsay\(/.test(line))) continue;
    for (const m of line.matchAll(/'([a-z][A-Za-z]*\.[A-Za-z0-9_.-]+)'/g)) if (!/^layout\.$/.test(m[1])) keys.add(m[1]);
    if (/'layout\.' \+/.test(line)) keys.add('layout.default.label');
  }
  const out = [...keys].filter((k) => !isTinKey(k));
  check(keys.size >= 6 && !out.length, `every message written in a CV's or a suggestion's language (PCV.ui.tIn) is among the ones every entry page carries (TIN_KEYS: ${keys.size} found)` + (out.length ? ': missing ' + out.join(', ') : ''));
}

/* ---------- decisions of the translations (wave 1) ---------- */
{
  const ko = ui.messages.ko || {}, msg = (c, k) => (typeof c[k] === 'string' ? c[k] : c[k] && c[k].msg) || '';
  const latinMd = Object.keys(ko).filter((k) => /Markdown/.test(msg(ko, k)));
  check(!ui.messages.ko || !latinMd.length, 'ko: Markdown is 마크다운 in every Korean message (only “.md” stays)' + (latinMd.length ? ': ' + latinMd.join(', ') : ''));
  const sp = Object.keys(ui.messages.ja || {}).filter((k) => /[？！] (?=\S)/.test(msg(ui.messages.ja, k)));
  check(!sp.length, 'ja: no half-width space after a full-width ？ or ！' + (sp.length ? ': ' + sp.join(', ') : ''));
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

/* ---------- static lint: no interface text as a literal in DOM code ----------
 * A small JavaScript scanner (strings, template literals, comments, regular expressions, brackets): every string literal
 * with letters is checked against where it stands: an argument of h(…) after the attributes, an attribute value of h(…)
 * that people read (title, placeholder, alt, aria-*), toast/confirm/alert/prompt, an assignment to textContent, innerText,
 * innerHTML, title, placeholder, ariaLabel, or setAttribute of one of those, or joined with + to a t(…) message. */
function lintSource(src, file) {
  const out = [], n = src.length;
  // tokens: { k: 'str'|'tpl'|'punct'|'id', v, i }
  const toks = [];
  let i = 0, lastSig = null;
  const regexOk = () => !lastSig || (lastSig.k === 'punct' && !/[)\]}]/.test(lastSig.v)) || (lastSig.k === 'id' && /^(return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/.test(lastSig.v));
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); i = i < 0 ? n : i + 2; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, v = '';
      while (j < n && src[j] !== c) { if (src[j] === '\\') { v += src[j + 1]; j += 2; continue; } v += src[j++]; }
      lastSig = { k: 'str', v, i }; toks.push(lastSig); i = j + 1; continue;
    }
    if (c === '`') {
      let j = i + 1, v = '', depth = 0;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (!depth && src[j] === '`') break;
        if (src[j] === '$' && src[j + 1] === '{') { depth++; v += '\u0000'; j += 2; continue; }
        if (depth && src[j] === '{') depth++;
        if (depth && src[j] === '}') { depth--; j++; continue; }
        if (!depth) v += src[j];
        j++;
      }
      lastSig = { k: 'tpl', v, i }; toks.push(lastSig); i = j + 1; continue;
    }
    if (c === '/' && regexOk()) {
      let j = i + 1, cls = false;
      while (j < n && (cls || src[j] !== '/')) { if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '\n') break; j++; }
      j++; while (/[a-z]/.test(src[j] || '')) j++;
      lastSig = { k: 're', v: '', i }; toks.push(lastSig); i = j; continue;
    }
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < n && /[\w$]/.test(src[j])) j++; lastSig = { k: 'id', v: src.slice(i, j), i }; toks.push(lastSig); i = j; continue; }
    if (/[0-9]/.test(c)) { let j = i; while (j < n && /[\w.]/.test(src[j])) j++; lastSig = { k: 'num', v: '', i }; toks.push(lastSig); i = j; continue; }
    lastSig = { k: 'punct', v: c, i }; toks.push(lastSig); i++;
  }
  const line = (pos) => src.slice(0, pos).split('\n').length;
  const ATTR = /^(title|placeholder|alt|aria-label|aria-description|aria-roledescription|aria-valuetext|label)$/;
  const PROP = /^(textContent|innerText|innerHTML|title|placeholder|ariaLabel|alt)$/;
  // the enclosing call (name, argument index) and, inside an object literal argument, the key
  for (let x = 0; x < toks.length; x++) {
    const tk = toks[x];
    if ((tk.k !== 'str' && tk.k !== 'tpl') || !/[A-Za-z]{2}/.test(tk.v.replace(/\u0000/g, ' '))) continue;
    const prev = toks[x - 1] || {}, prev2 = toks[x - 2] || {}, next = toks[x + 1] || {};
    let why = null;
    // (an operand of a comparison or a property key is not text: x === 'a', { 'a': … })
    const cmp = (a, b) => (a.v === '=' && (b.v === '=' || b.v === '!')) || (a.v === '=' && b.v === '>') ;
    if (cmp(prev, prev2) || (next.v === '=' && (toks[x + 2] || {}).v === '=') || (next.v === '!' && (toks[x + 2] || {}).v === '=') || next.v === ':') continue;
    // assignment: el.textContent = '…'
    if (prev.v === '=' && prev2.k === 'id' && PROP.test(prev2.v) && (toks[x - 3] || {}).v === '.') why = prev2.v + ' =';
    // a name the interface shows, kept in a constant: const NAME = '…' (a validator's, a layout's …: from the catalog)
    if (!why && prev.v === '=' && prev2.k === 'id' && /^[A-Z_]*(NAME|LABEL|TITLE)$/.test(prev2.v)) why = prev2.v + ' = (a name shown in the interface)';
    // joined to a message: t(…) + '…' or '…' + t(…)
    if (!why && prev.v === '+' && prev2.v === ')') {
      let d = 0, y = x - 2;
      for (; y >= 0; y--) { if (toks[y].v === ')') d++; else if (toks[y].v === '(') { d--; if (!d) break; } }
      if (y > 0 && toks[y - 1].k === 'id' && /^(t|text|errorText)$/.test(toks[y - 1].v)) why = 'joined to a message';
    }
    if (!why && next.v === '+' && (toks[x + 2] || {}).k === 'id' && /^t$/.test(toks[x + 2].v) && (toks[x + 3] || {}).v === '(') why = 'joined to a message';
    if (!why) {
      // walk back to the enclosing bracket
      let d = 0, arg = 0, key = null, y = x - 1;
      if (prev.v === ':' && (prev2.k === 'str' || prev2.k === 'id')) key = prev2.v;
      for (; y >= 0; y--) {
        const v = toks[y].v;
        if (toks[y].k !== 'punct') continue;
        if (v === ')' || v === ']' || v === '}') d++;
        else if (v === '(' || v === '[' || v === '{') { if (d) d--; else break; }
        else if (v === ',' && !d) arg++;
      }
      const open = toks[y], callee = toks[y - 1];
      if (open && open.v === '(' && callee && callee.k === 'id') {
        if (callee.v === 'h' && arg >= 2) why = 'text of h()';
        else if (/^(toast|confirm|alert|prompt)$/.test(callee.v) && arg === 0) why = callee.v + '()';
        else if (callee.v === 'setAttribute' && arg === 1 && toks[y + 1] && ATTR.test(toks[y + 1].v)) why = `setAttribute('${toks[y + 1].v}')`;
        else if ((callee.v === 'result' && arg === 0) || (callee.v === 'jsonSchema' && arg === 1)) why = `${callee.v}(): a validator's name (shown in the Formats tab)`;
        else if (/^(append|prepend|replaceChildren|before|after|replaceWith)$/.test(callee.v) && (toks[y - 2] || {}).v === '.') why = callee.v + '()';
      } else if (open && open.v === '{' && key && ATTR.test(key)) {
        // an attribute object of h(tag, {…})
        let d2 = 0, z = y - 1;
        const before = toks[y - 1] || {};
        if (before.v === ',') { for (z = y - 2; z >= 0; z--) { const v = toks[z].v; if (v === ')' || v === ']' || v === '}') d2++; else if (v === '(' || v === '[' || v === '{') { if (d2) d2--; else break; } } }
        if (toks[z] && toks[z].v === '(' && (toks[z - 1] || {}).v === 'h') why = `h() attribute ${key}`;
      }
    }
    if (why) out.push({ file, line: line(tk.i), text: tk.v.replace(/\u0000/g, '${…}').slice(0, 70), why });
  }
  return out;
}

{
  // Literals that are not the interface's words: proper names and file names, and code that only looks like DOM code
  const ALLOW = [['js/app.js', 'llms.txt'], ['js/docx.js', 'after']];
  const files = readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js') && !['agent-docs.js', 'fonts.js', 'font-table.js', 'ui.js'].includes(f)).map((f) => 'js/' + f);
  const hits = files.flatMap((f) => lintSource(read(f), f)).filter((x) => !ALLOW.some(([f, t]) => f === x.file && t === x.text));
  check(!hits.length, `no interface text as a literal in DOM code (${files.length} files: h() text and attributes, toast/confirm, textContent/title/placeholder/aria-* assignments, setAttribute, append, joined to a message)` + (hits.length ? ': ' + hits.map((x) => `${x.file}:${x.line} [${x.why}] “${x.text}”`).join(' ‖ ') : ''));
  // the lint itself finds what it is meant to
  const planted = ["el.textContent = 'Hello there';", "h('button', { title: 'Close it' }, 'Click me');", "h('span', null, t('a.b') + ' (opens a tip)');", 'toast(`Copied ${n} files`);', "b.setAttribute('aria-label', 'Remove item');", "x.append('Raw text');",
    "const NAME = 'unofficial XSD (J0ker98)';", "return result('JSON schema (official)', true, []);", 'jsonSchema(v, `JSON Resume schema v${x} (official)`, t);'];
  const found = planted.map((l) => lintSource(l, 'planted').length);
  check(found.every((k) => k > 0) && lintSource("if (a === 'hresume') h('b', null, t('k'));", 'x').length === 0, 'the lint finds planted literals and spares comparisons: ' + found.join(','));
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
  check(t.t('a.d', { x: 'constructor' }) === 'Only English no' && t.t('a.d', { x: '__proto__' }) === 'Only English no' && t.t('a.d', Object.create({ x: 'yes' })) === 'Only English no', 'select: only the message’s own choices (constructor, __proto__, inherited parameters → “other”)');
  check(t.t('a.c', {}) === '# files' && !/NaN/.test(t.t('a.c', { count: 'many' }) + t.t('a.f', {})), 'plural without a number: the “other” form, never “NaN”: ' + [t.t('a.c', {}), t.t('a.c', { count: 'many' }), t.t('a.f', {})].join(' | '));
  t.messages.xx['a.d'] = { msg: 'Nur {x, select, yes {ja} other {nein}' }; // (broken: an unclosed brace)
  t.setLang('xx');
  check(t.t('a.d', { x: 'yes' }) === 'Only English yes', 'a translation that does not render falls back to the English message (not its raw syntax): ' + t.t('a.d', { x: 'yes' }));
  delete t.messages.xx['a.d'];
  check(t.lang === 'xx' && t.t('a.b', { name: 'Ada' }) === 'Hallo Ada' && t.t('a.c', { count: 3 }) === '3 Dateien', 'a language’s own messages: ' + t.t('a.c', { count: 3 }));
  check(t.t('a.d', { x: 'yes' }) === 'Only English yes', 'a message the language lacks falls back to English');
  t.messages['xx-yy'] = {};
  t.setLang('xx-YY');
  check(t.lang === 'xx-yy' && t.t('a.b', { name: 'Ada' }) === 'Hallo Ada', 'fallback chain: the language (xx-YY) → its base language (xx) → English');
  t.setLang('he');
  check(t.lang === 'xx-yy', 'a language without a catalog is not set (no partial switch)');
  t.messages.ar = {}; // (an Arabic catalog without this test's messages)
  t.setLang('ar');
  const cats = [0, 1, 2, 5].map((n) => t.t('a.g', { count: n }).replace(/[\u2068\u2069]/g, '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)));
  check(t.dir === 'rtl' && cats.join('|') === 'none|one|2 other|5 other', `plural categories of the message’s own language (an English message in an Arabic interface: one/other, never “two”): ${cats.join(' | ')}`);
  t.setLang('en-XA');
  const ps = t.t('a.b', { name: 'Ada' });
  check(/^⟦[^A-Za-z]* Ada⟧$/.test(ps) && ps.length > 'Hello Ada'.length * 1.2, 'en-XA: accented, longer, bracketed, parameters as they are: ' + ps);
  check(t.t('a.x.missing') === '⚠a.x.missing', 'en-XA: a missing key is marked');
  t.setLang('ar-XB');
  const ar = t.t('a.b', { name: 'Ada' });
  check(t.dir === 'rtl' && /^⟦\u202e[^A-Za-z]*\u202c \u2068Ada\u2069⟧$/.test(ar.replace(/\u202c\s*\u202e/g, '')) || /^⟦\u202e.*\u202c\u2068Ada\u2069⟧$/.test(ar), 'ar-XB: right to left, its own words in an override, parameters as they are, isolated (FSI … PDI): ' + JSON.stringify(ar));
  const n = t.note('a.f', { n: 2, m: 3 }, { path: 'basics.phone' });
  check(n.message === '2 and 3' && n.path === 'basics.phone' && t.text(n).startsWith('⟦'), 'a note’s message is English (agents, files); text() shows it in the interface’s language');
  const e = t.error('a.b', { name: 'Ada' });
  check(Object.prototype.toString.call(e) === '[object Error]' && e.message === 'Hello Ada' && t.errorText(e).startsWith('⟦'), 'an error’s message is English; errorText() shows it in the interface’s language');
  // where the language comes from
  const from = (o) => { const x = load([], o).PCV.ui; return [x.lang, x.source]; };
  check(String(from({ languages: ['sv-SE', 'en-GB'] })) === 'en,browser', 'the first supported browser language (sv → none yet, en-GB → en)');
  check(String(from({ languages: ['sv-SE'] })) === 'en,default', 'no supported browser language: English');
  check(String(from({ search: '?ui-lang=en-XA', stored: 'en' })) === 'en-XA,url', '?ui-lang= first (also the pseudo-locales)');
  check(String(from({ stored: 'en', languages: ['de'] })) === 'en,stored', 'then the stored choice');
  check(String(from({ stored: 'en-XA' })) === 'en,browser', 'a pseudo-locale is never taken from storage');
  const dev = load([], {}).PCV.ui, devOn = load([], { search: '?ui-dev=1' }).PCV.ui;
  check(!dev.languages().some((l) => /-X[AB]$/.test(l.tag)) && devOn.languages().some((l) => l.tag === 'ar-XB' && l.dir === 'rtl'), 'the pseudo-locales are offered only with ?ui-dev=1');
  check(dev.languages()[0].tag === 'en' && dev.languages()[0].name === 'English', 'languages are named in their own language');
}
/* ---------- right to left (RTL-AUDIT, wave 3): values isolated, never in left-to-right text or stored text ---------- */
{
  const x = load([]).PCV.ui, FSI = '\u2068', PDI = '\u2069', BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
  x.messages.en['r.a'] = { msg: 'Call {phone} or open {file} ({n} pages, {d, date}, {count, plural, one {# file} other {# files}})', note: 'test' };
  x.messages.ar = { 'r.a': { msg: 'اتصل {phone} أو افتح {file} ({n} صفحات، {d, date}، {count, plural, one {# ملف} other {# ملفات}})' } };
  const p = { phone: '+44 20 7946 0958', file: 'resume.pdf', n: 3, d: new Date(2026, 0, 2), count: 5 };
  const runs = (v) => [...v.matchAll(/\u2068([^\u2068\u2069]*)\u2069/g)].map((m) => m[1]);
  for (const lang of ['ar-XB', 'ar']) {
    x.setLang(lang);
    const v = x.t('r.a', p), r = runs(v);
    // (each value isolated: the phone number and the file name as they are, the numbers and the date in the language's digits)
    check(x.dir === 'rtl' && r.length === 5 && r[0] === p.phone && r[1] === p.file && !/[^\u2068\u2069]\+44|0958[^\u2069]/.test(v),
      `${lang}: every value in a message is isolated (FSI … PDI), so a phone number or a file name keeps its order in right-to-left text: ${JSON.stringify(v)}`);
    // (outside the isolates: only the message's own words; nothing of a value left un-isolated)
    const rest = v.replace(/\u2068[^\u2068\u2069]*\u2069/g, '');
    check(!rest.includes('+44') && !rest.includes('resume.pdf'), `${lang}: no value outside its isolate: ${JSON.stringify(rest)}`);
    const n = x.note('r.a', p);
    check(!BIDI.test(n.message) && !BIDI.test(x.en('r.a', p)) && !BIDI.test(x.tIn('ar', 'r.a', p)) && BIDI.test(x.text(n)), `${lang}: a note's English message, en() and stored text (tIn) carry no isolates; text() on screen does`);
    check(x.dirOfNote(n) === 'rtl' && x.dirOfNote({ message: 'raw text' }) === 'auto' && x.dirOfNote('raw') === 'auto', `${lang}: a catalog warning is shown in the interface's direction (rtl, not dir=auto, even when it starts with Latin letters); other text in its own`);
    const k = x.parts('r.a', Object.assign({}, p, { file: { nodeType: 1, tag: 'node' } }));
    check(k.some((y) => y && y.tag === 'node') && !k.some((y) => typeof y === 'string' && /\u2068\u0000/.test(y)), `${lang}: parts() keeps a node parameter as the caller's node (no isolate around its marker)`);
  }
  // a value that is text in the interface's language (PCV.ui.label: a layout's name, another message) is isolated right
  // to left when it has right-to-left letters, so a translated name that starts with Latin or CJK keeps the interface's
  // order (“Lebenslauf (ألمانيا)”, not “(ألمانيا) Lebenslauf”); one all in Latin letters keeps the first-strong isolate
  {
    x.messages.en['r.b'] = { msg: 'Layout: {layout}; format: {format}', note: 'test' };
    x.messages.ar['r.b'] = { msg: 'القالب: {layout}؛ الصيغة: {format}' };
    const q = { layout: x.label('Lebenslauf (ألمانيا)'), format: x.label('Europass CV (XML)') };
    x.setLang('ar');
    const v = x.t('r.b', q);
    check(v.includes('\u2067Lebenslauf (ألمانيا)\u2069') && v.includes('\u2068Europass CV (XML)\u2069') && String(q.layout) === 'Lebenslauf (ألمانيا)',
      `ar: a label with right-to-left letters is isolated right to left (RLI … PDI), one without in its own direction (FSI … PDI): ${JSON.stringify(v)}`);
    x.setLang('en');
    check(x.t('r.b', q) === 'Layout: Lebenslauf (ألمانيا); format: Europass CV (XML)' && x.plain('\u2067a\u2069\u2068b\u2069') === 'ab', 'en: a label is its text, without isolates; plain() drops both kinds of isolate');
  }
  // stored text in a CV's language (tIn): the catalog of the same language and script, never another script's by way of
  // the base language: a Traditional Chinese CV (zh-TW, zh-HK, zh-MO, zh-Hant) gets the Traditional catalog (zh-Hant),
  // a Simplified one (zh-CN, zh-SG, zh-Hans) the Simplified (zh), whatever the interface's language; a language without a
  // catalog gets the interface's (AGENTS.md)
  {
    const y = load([]).PCV.ui, master = (l) => y.tIn(l, 'cv.master'), msg = (l) => y.messages[l]['cv.master'].msg, bad = [];
    if (msg('zh') === msg('zh-Hant')) bad.push('zh and zh-Hant give the same cv.master');
    for (const ui of ['zh', 'zh-Hant', 'ja', 'ar', 'en']) {
      y.setLang(ui);
      for (const cv of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-HK']) if (master(cv) !== msg('zh-Hant')) bad.push(`${cv} with ${ui}: ${master(cv)}`);
      for (const cv of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans']) if (master(cv) !== msg('zh')) bad.push(`${cv} with ${ui}: ${master(cv)}`);
    }
    y.setLang('ja');
    if (master('de-AT') !== msg('de') || master('he') !== msg('ja')) bad.push(`de-AT ${master('de-AT')}, he ${master('he')}`);
    check(!bad.length, 'tIn: a Traditional Chinese CV gets the Traditional catalog (zh-Hant), a Simplified one the Simplified (zh), with any interface; de-AT → de, a language without a catalog → the interface\'s' + (bad.length ? ': ' + bad.join(' | ') : ''));
  }
  // left to right: byte for byte as before, no isolates (English, the pseudo-locale en-XA, every left-to-right catalog)
  const leaks = [];
  for (const lang of ['en', 'en-XA', ...Object.keys(x.messages).filter((l) => !['en', 'ar', 'xx'].includes(l) && x.dirOf(l) === 'ltr')]) {
    x.setLang(lang);
    for (const kk of keys.concat(['r.a'])) {
      const sg = x.signature(en[kk] ? en[kk].msg : x.messages.en[kk].msg), q = {};
      for (const [a, ty] of Object.entries(sg)) q[a] = ty === 'plural' || ty === 'number' ? 2 : ty === 'date' || ty === 'time' ? new Date(2026, 0, 2) : ty === 'select' ? 'other' : 'v';
      if (BIDI.test(x.t(kk, q))) leaks.push(`${lang} ${kk}`);
    }
  }
  check(!leaks.length, 'left-to-right interfaces get no bidi isolates (English, en-XA and the left-to-right catalogs)' + (leaks.length ? ': ' + leaks.slice(0, 8).join(', ') : ''));
  // the catalogs: no bidi control characters in any message (values are isolated by the formatter, in the DOM by <bdi>);
  // an arrow that points the way of reading: → in a left-to-right catalog is ← in a right-to-left one
  const ctl = [], arrows = [];
  for (const [lang, cat] of Object.entries(load([]).PCV.ui.messages)) for (const [kk, e] of Object.entries(cat)) {
    const m = typeof e === 'string' ? e : e && e.msg;
    if (BIDI.test(m || '')) ctl.push(`${lang} ${kk}`);
    if (x.dirOf(lang) === 'rtl' && /[→⇒⟶]/.test(m || '')) arrows.push(`${lang} ${kk}`);
  }
  // right to left: Latin text written into a message (not a value) that the bidi algorithm lays out out of order. A value
  // (an isolate) is neutral here. Two shapes: a Latin term that starts with digits (“10-point (CPS)” → “10-(CPS) point”);
  // Latin letters, a separator, then digits that belong to the right-to-left words after them (“{kb} KB · 5 ملفات”: the 5
  // joins the Latin run). Such data goes into the message as a value (PCV.ui.label, a parameter), so it is isolated.
  const scrambled = [], truncated = []; // (truncated: more than 256 plural/select combinations, the rest not read)
  const variants = (ns) => ns.reduce((acc, n) => {
    const opts = typeof n === 'string' ? [n] : n.pound ? ['\u2068v\u2069'] : n.options ? Object.values(n.options).flatMap(variants) : ['\u2068v\u2069'];
    return acc.flatMap((a) => opts.map((o) => a + o)).slice(0, 256);
  }, ['']);
  for (const [lang, cat] of Object.entries(load([]).PCV.ui.messages)) {
    if (x.dirOf(lang) !== 'rtl') continue;
    for (const [kk, e] of Object.entries(cat)) {
      let vs; try { vs = variants(x.parse(typeof e === 'string' ? e : e.msg)); } catch (err) { scrambled.push(`${lang} ${kk}: does not parse`); continue; }
      if (vs.length >= 256) truncated.push(`${lang} ${kk}`);
      const lit = vs.map((v) => v.replace(/\u2068[^\u2069]*\u2069/g, '\u2068\u2069'));
      const hit = lit.find((v) => /(?:^|[^\p{L}\p{N}])\d[\d.,]*[-\u2010\u2011\u2013]\p{Script=Latin}/u.test(v) || /\p{Script=Latin}[^\p{L}\p{N}\u2068\u2069]*[·•|،,;؛][^\p{L}\p{N}\u2068\u2069]*\d/u.test(v));
      if (hit) scrambled.push(`${lang} ${kk}: ${hit.slice(0, 50)}`);
    }
  }
  check(!truncated.length, 'every combination of an rtl message\'s plural and select options is read (at most 256)' + (truncated.length ? ': ' + truncated.join(', ') : ''));
  check(!scrambled.length, 'right-to-left catalogs write no Latin text the bidi algorithm reorders (a term led by digits; Latin, a separator, then digits): data goes in as a value' + (scrambled.length ? ': ' + scrambled.slice(0, 10).join(' ‖ ') : ''));
  check(!ctl.length, 'no catalog message carries bidi control characters (LRM, RLM, embeddings, isolates)' + (ctl.length ? ': ' + ctl.slice(0, 10).join(', ') : ''));
  check(!arrows.length, 'right-to-left catalogs write a step arrow as ← (→ points backwards in right-to-left text)' + (arrows.length ? ': ' + arrows.slice(0, 10).join(', ') : ''));
  // Arabic writes Western digits in the interface (numbers, dates, times, plural #; Intl with -u-nu-latn): every message
  // of the real Arabic catalog, rendered with numbers and dates, has no Arabic-Indic digit
  {
    const y = load([]).PCV.ui; y.setLang('ar');
    const eastern = [];
    for (const kk of keys) {
      const sg = y.signature(en[kk].msg), q = {};
      for (const [a, ty] of Object.entries(sg)) q[a] = ty === 'plural' || ty === 'number' ? 1234 : ty === 'date' || ty === 'time' ? new Date(2026, 10, 23, 18, 5) : ty === 'select' ? 'other' : 'v';
      if (/[\u0660-\u0669\u06f0-\u06f9]/.test(y.t(kk, q))) eastern.push(kk);
    }
    const n = y.number(1234.5);
    check(y.lang === 'ar' && !eastern.length && n.replace(/[\u2068\u2069]/g, '') === '1,234.5' && /^ar-u-nu-latn$/.test(y.intl), `ar: Western digits in every message and in ui.number (${n}; Intl ${y.intl})` + (eastern.length ? ': ' + eastern.slice(0, 8).join(', ') : ''));
    check(['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-SG'].every((l) => y.match(l) === 'zh') && ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-hant', 'zh-Hant-TW', 'zh-Hant-HK'].every((l) => y.match(l) === 'zh-Hant') && y.match('ar-EG') === 'ar' && y.match('pt-PT') === 'pt',
      'a browser language matches a catalog of the same language and script: zh, zh-CN, zh-SG, zh-Hans → zh (Simplified); zh-TW, zh-HK, zh-MO, zh-Hant → zh-Hant (Traditional)');
    { const b = load([], { languages: ['zh-TW', 'en'] }).PCV.ui, h = load([], { languages: ['zh-HK'] }).PCV.ui, c = load([], { languages: ['zh-CN'] }).PCV.ui;
      check(b.lang === 'zh-Hant' && b.source === 'browser' && h.lang === 'zh-Hant' && c.lang === 'zh', `a zh-TW or zh-HK browser gets the Traditional Chinese interface, zh-CN the Simplified (${b.lang}, ${h.lang}, ${c.lang})`); }
    { // (owner's ruling, SCRIPT_SUBSTITUTE in js/ui.js: while zh-Hant's catalog is only partly here, the interface shows zh
      // and says so; stored text still comes from zh-Hant's own messages; a de-AT interface never shows another script)
      const z = load([]).PCV.ui, M = z.messages, master = M['zh-Hant']['cv.master'];
      delete M['zh-Hant']; z.partial('zh-Hant', { 'cv.master': master });
      z.setLang('zh-Hant');
      const ok1 = z.lang === 'zh-Hant' && z.shown === 'zh' && z.t('more.backup') === M.zh['more.backup'].msg && z.t('cv.master') === M.zh['cv.master'].msg && z.tIn('zh-TW', 'cv.master') === master.msg;
      const w = load([]).PCV.ui; delete w.messages['zh-Hant']['more.backup']; w.setLang('zh-Hant');
      const ok2 = w.shown === 'zh-Hant' && w.t('more.backup') === w.messages.zh['more.backup'].msg && w.t('cv.master') === w.messages['zh-Hant']['cv.master'].msg;
      check(ok1 && ok2, `zh-Hant without its full catalog shows Simplified Chinese, as one deliberate rule (shown ${z.shown}; stored text Traditional); a message missing from it comes from zh, the rest stays Traditional`); }
    { const names = Object.fromEntries(y.languages().map((l) => [l.tag, l.name]));
      check(names.zh === '简体中文' && names['zh-Hant'] === '繁體中文', `the Language menu tells the two Chinese apart: ${names.zh}, ${names['zh-Hant']}`); }
    check(y.tagOf('zh') === 'zh-Hans' && y.tagOf('zh-Hant') === 'zh-Hant' && y.tagOf('ar') === 'ar' && y.tagOf('de') === 'de', 'the page’s language tag: zh-Hans for the Simplified Chinese catalog (zh), the catalog’s name otherwise (zh-Hant)');
  }
  // the code, the zoomed preview and the Export panel's extensions (css/app.css): code reads left to right line by
  // line (never unicode-bidi:plaintext, which turns a line that starts with an Arabic value around); the PDF view
  // scrolls left to right (a zoomed page can be panned to both edges); an extension's gap follows the panel's direction
  const css = read('css/app.css').replace(/\/\*[\s\S]*?\*\//g, ''), rule = (sel) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].split(',').some((x) => x.trim() === sel)).map((m) => m[2]).join(';');
  const code = ['#format-code', '#json-edit'].map((sel) => [sel, rule(sel)]);
  check(code.every(([, r]) => /direction:ltr/.test(r)) && /#format-code\{[^}]*direction:ltr;unicode-bidi:isolate/.test(css) && /#json-edit\{width[^}]*direction:ltr;unicode-bidi:isolate/.test(css) && !/#format-code\{[^}]*plaintext/.test(css),
    'css: the formats’ code and the Source dialog are left to right, isolated, never plaintext');
  check(/direction:ltr/.test(rule('.pdf-view')) && !/direction/.test(rule('.pkg-ext')), 'css: the preview scrolls left to right in every interface; the Export panel’s extension keeps the panel’s direction (its <bdi dir=ltr> holds the text)');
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
