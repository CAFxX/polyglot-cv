/* The app's interface language (not the CV's: a CV's language and layout are its own settings, js/i18n.js and the
 * layouts' words). Classic script, no dependencies; loaded before every other module of the app, then its catalogs
 * (js/i18n/ui-<lang>.js, each `PCV.ui.messages[lang] = { key: { msg, note? } }`; English is the source of truth).
 *
 *   PCV.ui.t(key, params)      the message in the UI language (fallback: the language's base in the same script, zh-Hant → zh, then English); never
 *                              throws; a key no catalog has comes back as the key itself (marked ⚠ in pseudo/dev).
 *   PCV.ui.lang / dir          the UI language (BCP 47) and its direction; PCV.ui.setLang(tag, { store }) applies one
 *                              without reloading (html lang/dir, the static page text, then every onChange listener).
 *   PCV.ui.parts(key, params)  the same as a list of strings and DOM nodes (parameters that are nodes: links, <b>).
 *   PCV.ui.note(key, params, extra) / PCV.ui.error(key, params)
 *                              a warning { message, key, params } or an Error whose `message` is English (what agents,
 *                              logs and files get) and whose key/params let the interface show it in its language:
 *                              PCV.ui.text(w) / PCV.ui.errorText(e).
 *   PCV.ui.apply(root)         fills [data-i18n="key"] elements' text and [data-i18n-attr="attr:key;…"] attributes.
 *
 * Message syntax (a subset of ICU MessageFormat; no literal braces in messages):
 *   {name}                         a parameter (numbers are formatted for the language; a function is called with the
 *                                  language and gives the text, e.g. a country's name in it)
 *   {n, number}                    a number;  {d, date} / {d, time}: a date / a time of day (Date, ms or ISO text)
 *   {n, plural, one {# file} other {# files}}   plural categories of Intl.PluralRules (zero one two few many other,
 *                                  and =0, =1 … for exact values); # is the number, formatted
 *   {x, select, pdf {…} other {…}} a choice by a parameter's value
 *
 * Language: ?ui-lang=<tag> in the address (this load only, not stored; also the pseudo-locales), else the person's
 * choice (localStorage polyglotcv:ui-lang, set from the Language menu), else the page's preset (<html data-ui-lang>, the
 * localized entry pages /<lang>/app/ that tools/build-site.mjs writes), else the first of navigator.languages the app has a
 * catalog for, else English. Never a redirect.
 * Pseudo-locales for testing (not offered in the Language menu unless the address has ?ui-dev=1 or one is in use):
 *   en-XA  every message accented, about 35% longer (doubled vowels) and bracketed ⟦…⟧, so untranslated text, cut-off text
 *          and concatenated fragments show at a glance;
 *   ar-XB  every message right to left (bracketed, in a right-to-left override) with the page's direction rtl, so the
 *          mirrored layout can be checked before a real right-to-left catalog exists. The override hides bidi faults
 *          from the eye, so tests/layout-scan.mjs (opts.only 'rtl', on every screen of the e2e group i18n) reads them:
 *          a value outside its isolate, a message under dir="auto" or plaintext, code not left to right …
 * Right to left: in an rtl language every value put into a message is isolated (FSI … PDI; PCV.ui.dom and the editor's
 * h() make them <bdi> elements); a value that is itself text in the interface's language (PCV.ui.label: a layout's name,
 * another message) is isolated right to left when it has right-to-left letters (RLI … PDI, <bdi dir="rtl">), as its
 * words are in the interface's order; left-to-right languages get no isolates (English unchanged). Arabic writes Western digits
 * (Intl with -u-nu-latn: numbers, dates, times, plural #); its plural forms come from Intl.PluralRules.
 * A catalog's name is its tag in the page, except where it leaves the script open: zh (Simplified Chinese) is zh-Hans in
 * <html lang> and lang attributes (tagOf), as in the site's hreflang. */
(function () {
  'use strict';
  const PCV = (window.PCV = window.PCV || {});
  const STORE = 'polyglotcv:ui-lang';
  const SOURCE = 'en';
  /** Pseudo-locales: generated from English at run time. */
  const PSEUDO = { 'en-XA': { dir: 'ltr' }, 'ar-XB': { dir: 'rtl' } };
  /** Languages written right to left (the base language of a tag). */
  const RTL = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ks', 'ku', 'ps', 'sd', 'syr', 'ug', 'ur', 'yi']);
  const messages = {}; // lang → { key: { msg, note } } (the catalogs register themselves here)
  const listeners = [];
  const asts = new Map(); // lang + '\n' + key → parsed message
  let lang = null; // resolved on first use (after the catalogs have registered)
  let source = null; // where the language came from: 'url' | 'stored' | 'page' | 'browser' | 'default'
  const warned = new Set();

  const params = () => { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } };
  const store = {
    get() { try { return localStorage.getItem(STORE); } catch (e) { return null; } },
    set(v) { try { if (v) localStorage.setItem(STORE, v); else localStorage.removeItem(STORE); } catch (e) { /* storage off */ } },
  };
  const isPseudo = (tag) => Object.prototype.hasOwnProperty.call(PSEUDO, tag);
  const baseOf = (tag) => String(tag || '').split('-')[0].toLowerCase();
  /** Developer mode: the pseudo-locales are offered in the Language menu, missing keys are marked. */
  const dev = () => params().get('ui-dev') === '1' || isPseudo(lang);

  /* ---------- languages ---------- */
  /** The catalogs' languages a person can choose (pseudo-locales too in dev mode), in a stable order: English first. */
  /* Catalogs loaded on demand (the deployed site: each entry page carries the English catalog and its own language's in
   * full, and of the others only the few messages written in a CV's or a suggestion's language, PCV.ui.partial;
   * <html data-ui-langs="en de ja ko" data-ui-load="…"> lists every language and those fetched when needed, from
   * js/i18n/ui-<lang>.js next to the page's base URL). The single file and the source load every catalog. */
  const attrList = (n) => { try { return (document.documentElement.getAttribute(n) || '').split(/\s+/).filter(Boolean); } catch (e) { return []; } };
  const LISTED = attrList('data-ui-langs'), LOADABLE = new Set(attrList('data-ui-load'));
  const partial = new Set(), loading = new Map();
  const needsLoad = (l) => LOADABLE.has(l) && (!messages[l] || partial.has(l));
  const catalogUrl = (l) => new URL('js/i18n/ui-' + l + '.js', document.baseURI).href;
  /** Loads a language's full catalog (a promise; resolves at once when it is here). */
  function load(l) {
    if (!needsLoad(l)) return Promise.resolve(true);
    if (!loading.has(l)) loading.set(l, new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = catalogUrl(l);
      sc.onload = () => { partial.delete(l); resolve(true); };
      sc.onerror = () => { loading.delete(l); resolve(false); };
      document.head.append(sc);
    }));
    return loading.get(l);
  }
  function available(withPseudo) {
    const real = [...new Set(Object.keys(messages).concat(LISTED))].sort((a, b) => (a === SOURCE ? -1 : b === SOURCE ? 1 : a.localeCompare(b)));
    return withPseudo ? real.concat(Object.keys(PSEUDO)) : real;
  }
  /** A tag's language and script ('zh-TW' → 'zh-Hant', 'zh' → 'zh-Hans', 'de-AT' → 'de-Latn'), from CLDR's likely subtags. */
  const langScript = (t) => { try { const m = new Intl.Locale(t).maximize(); return m.language + '-' + m.script; } catch (e) { return baseOf(t); } };
  /** Owner's ruling: a Traditional Chinese reader is better served by Simplified Chinese than by English. The one place
   *  the interface crosses scripts: while the zh-Hant catalog is not here in full (on an entry page of another language
   *  it arrives on demand; its request may be slow or fail), the interface shows zh, and <html lang> says so (shown());
   *  a message missing from it comes from zh before English (find()). Never for the match of a browser's language
   *  (match()) or for stored text (tIn: a Traditional CV's titles come from zh-Hant's messages, which every page carries). */
  const SCRIPT_SUBSTITUTE = { 'zh-Hant': 'zh' };
  const complete = (l) => !!messages[l] && !partial.has(l);
  /** The catalog the interface actually shows for the language `l`: l, or its SCRIPT_SUBSTITUTE while l's is incomplete. */
  const shown = (l) => { const s = SCRIPT_SUBSTITUTE[l]; return s && !complete(l) && complete(s) ? s : l; };
  /** The supported tag for `tag` (a catalog's language, or a pseudo-locale), or null: exact, then the same language and
   *  script (de-AT → de; zh-CN, zh-SG → zh, which is Simplified; zh-TW, zh-HK, zh-MO → zh-Hant, Traditional). Never a
   *  catalog in another script (a Serbian Latin browser would not get Cyrillic). */
  function match(tag, withPseudo) {
    if (!tag) return null;
    let canon;
    try { canon = Intl.getCanonicalLocales(String(tag).trim())[0]; } catch (e) { return null; }
    if (!canon) return null;
    if (isPseudo(canon)) return withPseudo ? canon : null;
    const list = available(false);
    const exact = list.find((l) => l.toLowerCase() === canon.toLowerCase());
    if (exact) return exact;
    const ls = langScript(canon);
    return list.find((l) => langScript(l) === ls) || null;
  }
  function resolve() {
    const q = params().get('ui-lang');
    const fromUrl = match(q, true);
    if (fromUrl) { source = 'url'; return fromUrl; }
    const stored = match(store.get(), false);
    if (stored) { source = 'stored'; return stored; }
    // (a pseudo-locale only on a test build's entry page: tools/build-site.mjs with PCV_TEST_APP_LANGS)
    const preset = typeof document !== 'undefined' && document.documentElement ? match(document.documentElement.getAttribute('data-ui-lang'), true) : null;
    if (preset) { source = 'page'; return preset; }
    const nav = typeof navigator !== 'undefined' ? (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) : [];
    for (const l of nav) { const m = match(l, false); if (m) { source = 'browser'; return m; } }
    source = 'default';
    return SOURCE;
  }
  const current = () => lang || (lang = resolve());
  const dirOf = (tag) => (isPseudo(tag) ? PSEUDO[tag].dir : RTL.has(baseOf(tag)) ? 'rtl' : 'ltr');
  /** The BCP 47 tag of a catalog's language in the page (<html lang>, lang attributes): the script where the catalog's
   *  name leaves it open (zh: Simplified Chinese, zh-Hans; the site's pages and hreflang use the same tags). */
  const TAGS = { zh: 'zh-Hans' };
  const tagOf = (l) => TAGS[l] || l;
  /** Own names Intl does not give in the form a menu needs: the two Chinese catalogs named by their script, so they are
   *  told apart (Intl says 中文 and 中文（繁體）). */
  const OWN_NAMES = { zh: '简体中文', 'zh-Hant': '繁體中文' };
  /** A language's name in that language ("Deutsch", "日本語"), first letter capitalised as a menu shows it. */
  function ownName(tag) {
    if (OWN_NAMES[tag]) return OWN_NAMES[tag];
    let n = tag;
    try { n = new Intl.DisplayNames([tag], { type: 'language' }).of(tag) || tag; } catch (e) { /* the tag */ }
    try { return n.charAt(0).toLocaleUpperCase(tag) + n.slice(1); } catch (e) { return n; }
  }

  /* ---------- messages: parse, format ---------- */
  /** Parses a message into nodes: strings, { arg, type?, style? }, { arg, type: 'plural'|'select', options: { sel: nodes } },
   *  { pound: true }. Throws on a malformed message (the catalog tests parse every one). */
  function parse(text) {
    let i = 0;
    const s = String(text);
    function nodes(inPlural, depth) {
      const out = [];
      let buf = '';
      const flush = () => { if (buf) { out.push(buf); buf = ''; } };
      while (i < s.length) {
        const c = s[i];
        if (c === '{') { flush(); i++; out.push(arg()); continue; }
        if (c === '}') { if (!depth) throw new Error('unbalanced } at ' + i); break; }
        if (c === '#' && inPlural) { flush(); out.push({ pound: true }); i++; continue; }
        buf += c; i++;
      }
      flush();
      return out;
    }
    const ws = () => { while (/\s/.test(s[i] || '')) i++; };
    const word = () => { ws(); const m = /^[=\w.-]+/.exec(s.slice(i)); if (!m) throw new Error('expected a name at ' + i); i += m[0].length; ws(); return m[0]; };
    function arg() {
      const name = word();
      if (s[i] === '}') { i++; return { arg: name }; }
      if (s[i] !== ',') throw new Error(`expected , or } after {${name} at ${i}`);
      i++;
      const type = word();
      if (type === 'plural' || type === 'select' || type === 'selectordinal') {
        if (s[i] !== ',') throw new Error(`expected , after ${type} at ${i}`);
        i++;
        const options = {};
        for (;;) {
          ws();
          if (s[i] === '}') { i++; break; }
          const sel = word();
          if (s[i] !== '{') throw new Error(`expected { after ${sel} at ${i}`);
          i++;
          if (sel === '__proto__' || sel === 'constructor' || sel === 'prototype') throw new Error('reserved option name ' + sel);
          options[sel] = nodes(type !== 'select', 1);
          if (s[i] !== '}') throw new Error('unclosed option ' + sel);
          i++;
        }
        if (!options.other) throw new Error(`{${name}, ${type}} needs an "other" option`);
        return { arg: name, type, options };
      }
      if (!['number', 'date', 'time'].includes(type)) throw new Error('unknown argument type ' + type);
      let style = null;
      if (s[i] === ',') { i++; style = word(); }
      if (s[i] !== '}') throw new Error(`expected } after {${name}, ${type} at ${i}`);
      i++;
      return { arg: name, type, style };
    }
    const out = nodes(false, 0);
    if (i < s.length) throw new Error('unbalanced } at ' + i);
    return out;
  }
  /** The parameters a message uses: { name: type } (type: '', 'number', 'date', 'time', 'plural', 'select'), and for
   *  plural and select their option names. For the catalog tests. */
  function signature(text) {
    const out = {};
    const walk = (ns) => ns.forEach((n) => {
      if (typeof n === 'string' || n.pound) return;
      out[n.arg] = n.type || '';
      if (n.options) Object.values(n.options).forEach(walk);
    });
    walk(parse(text));
    return out;
  }
  /** Languages written with Western digits in the interface (Intl's default for them may be another numbering system). */
  const LATN = new Set(['ar']);
  const intlLang = (l) => { const b = l === 'en-XA' ? 'en' : l === 'ar-XB' ? 'ar' : l; return LATN.has(baseOf(b)) ? b + '-u-nu-latn' : b; };
  const fmtNumber = (l, n) => { try { return new Intl.NumberFormat(intlLang(l)).format(n); } catch (e) { return String(n); } };
  const toDate = (v) => (v instanceof Date ? v : new Date(v));
  function fmtDate(l, v, type, style) {
    const d = toDate(v);
    if (isNaN(d)) return String(v);
    // (times: English as before, two-digit hours; other languages as their readers write them, 오전 6:58)
    const o = type === 'time' ? { hour: baseOf(intlLang(l)) === 'en' ? '2-digit' : 'numeric', minute: '2-digit' } : { dateStyle: style === 'long' || style === 'short' || style === 'full' ? style : 'medium' };
    try { return new Intl.DateTimeFormat(intlLang(l), o).format(d); } catch (e) { return d.toISOString(); }
  }
  function pluralCat(l, n, ordinal) {
    try { return new Intl.PluralRules(intlLang(l), ordinal ? { type: 'ordinal' } : undefined).select(n); } catch (e) { return n === 1 ? 'one' : 'other'; }
  }
  /** Text of parsed nodes: numbers and dates in `l`, plural categories of `cl` (the message's own language). */
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  /** In a right-to-left language each value put into a message is isolated (FSI … PDI: its own direction, so a phone
   *  number, a file name or an English name keeps its order and does not reorder the words around it). DOM code turns
   *  the isolates into <bdi> elements (PCV.ui.dom); in plain text (a title, an aria-label, confirm()) they stay as they
   *  are. Never in a left-to-right language (English is byte for byte as before), never in stored text (tIn) or the
   *  English messages of notes and errors (en). Not the markers of DOM nodes (parts): those nodes are the caller's. */
  const FSI = '\u2068', PDI = '\u2069', RLI = '\u2067';
  const iso = (l, v) => (v === '' || dirOf(l) !== 'rtl' || /^\u0000\d+\u0000$/.test(v) ? v : FSI + v + PDI);
  /** Text in the interface's language put into a message as a value (a layout's name, another message: PCV.ui.label):
   *  in a right-to-left interface it is isolated right to left when it has right-to-left letters (RLI … PDI), so a
   *  translated name that starts with Latin or CJK, “Lebenslauf (ألمانيا)”, keeps its words in the interface's order;
   *  a name all in Latin letters, “Europass CV (XML)”, keeps the first-strong isolate (its closing bracket stays its own). */
  const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
  const isoUi = (l, v) => (v === '' || dirOf(l) !== 'rtl' ? v : RTL_LETTER.test(v) ? RLI + v + PDI : iso(l, v));
  const LABEL = typeof Symbol === 'function' ? Symbol('PCV.ui.label') : '__pcvLabel';
  /** A value that is text in the interface's language (see isoUi): t(key, { layout: PCV.ui.label(name) }). Its text is
   *  String(value); for parameters of t / parts only (not notes, not stored text). */
  const label = (text) => { const o = { toString: () => String(text) }; o[LABEL] = String(text); return Object.freeze(o); };
  function render(ns, p, l, cl, pound) {
    let out = '';
    for (const n of ns) {
      if (typeof n === 'string') { out += n; continue; }
      if (n.pound) { out += pound == null ? '#' : iso(l, fmtNumber(l, pound)); continue; } // (# without a number: as written)
      let v = Object.prototype.hasOwnProperty.call(p, n.arg) ? p[n.arg] : undefined;
      if (typeof v === 'function') v = v(intlLang(l)); // a parameter in the message's language (e.g. a country's name)
      if (n.type === 'plural' || n.type === 'selectordinal') {
        // (no number, or not one: the "other" form, and # stays as it is written)
        const x = v == null || v === '' ? NaN : Number(v), ok = Number.isFinite(x);
        const opt = (ok && (own(n.options, '=' + x) || own(n.options, pluralCat(cl, x, n.type === 'selectordinal')))) || n.options.other;
        out += render(opt, p, l, cl, ok ? x : null);
      } else if (n.type === 'select') out += render(own(n.options, String(v)) || n.options.other, p, l, cl, pound);
      else if (n.type === 'number') out += Number.isFinite(Number(v)) && v !== '' && v != null ? iso(l, fmtNumber(l, Number(v))) : '{' + n.arg + '}';
      else if (n.type === 'date' || n.type === 'time') out += iso(l, fmtDate(l, v, n.type, n.style));
      else if (v == null) out += '{' + n.arg + '}';
      else if (typeof v === 'object' && v[LABEL] != null) out += isoUi(l, v[LABEL]);
      else out += iso(l, typeof v === 'number' ? fmtNumber(l, v) : String(v));
    }
    return out;
  }

  /* ---------- pseudo-locales ---------- */
  const ACCENT = { a: 'á', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'í', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ', n: 'ñ', o: 'ö', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
    A: 'Å', B: 'Ɓ', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ', N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž' };
  /** en-XA text: ASCII letters accented, vowels doubled (about a third longer). */
  const accent = (t) => t.replace(/[A-Za-z]/g, (c) => (/[aeiouAEIOU]/.test(c) ? ACCENT[c] + ACCENT[c.toLowerCase()] : ACCENT[c]));
  const OPEN = '⟦', CLOSE = '⟧', RLO = '\u202e', PDF_ = '\u202c';
  /** A pseudo-locale's message: its own words transformed (ar-XB: each run of them in a right-to-left override, so the
   *  person's text and names in parameters still read as they are), parameters untouched. */
  function pseudoNodes(ns, l) {
    const lit = (x) => (l === 'ar-XB' && /\S/.test(x) ? RLO + accent(x) + PDF_ : accent(x));
    return ns.map((n) => (typeof n === 'string' ? lit(n) : n.options ? Object.assign({}, n, { options: Object.fromEntries(Object.entries(n.options).map(([k, v]) => [k, pseudoNodes(v, l)])) }) : n));
  }
  const pseudoWrap = (l, text) => OPEN + text + CLOSE;

  /* ---------- lookup ---------- */
  function entry(l, key) {
    const c = messages[l];
    const e = c && Object.prototype.hasOwnProperty.call(c, key) ? c[key] : null;
    if (e == null) return null;
    return typeof e === 'string' ? e : e.msg;
  }
  /** [message, language it is in] for `key` in `l`, following the fallback chain l → its base language when that is in
   *  the same script (de-AT → de; never zh-Hant → zh by way of the base) → SCRIPT_SUBSTITUTE (zh-Hant → zh) → English. */
  function find(l, key) {
    if (isPseudo(l)) { const m = entry(SOURCE, key); return m == null ? null : [m, l]; }
    const b = baseOf(l), chain = [l, b !== l && langScript(b) === langScript(l) ? b : null, SCRIPT_SUBSTITUTE[l], SOURCE];
    for (const x of chain) { if (!x) continue; const m = entry(x, key); if (m != null) return [m, x]; }
    return null;
  }
  function astOf(l, key, msg) {
    const k = l + '\n' + key;
    if (!asts.has(k)) { let a = parse(msg); if (isPseudo(l)) a = pseudoNodes(a, l); asts.set(k, a); }
    return asts.get(k);
  }
  function format(l, key, p) {
    const hit = find(l, key);
    if (!hit) {
      if (!warned.has(key)) { warned.add(key); if (typeof console !== 'undefined') console.warn('PCV.ui: no message for ' + key); }
      return dev() || isPseudo(l) ? '⚠' + key : String(key);
    }
    let out;
    const from = isPseudo(l) ? l : hit[1]; // (a pseudo-locale's messages are English, transformed)
    try { out = render(astOf(from, key, hit[0]), p || {}, l, isPseudo(l) ? SOURCE : from, null); }
    catch (e) { // (a translation that does not render: the English message, else the key — never raw message syntax)
      try { out = from === SOURCE ? String(key) : render(astOf(SOURCE, key, entry(SOURCE, key)), p || {}, l, SOURCE, null); } catch (e2) { out = String(key); }
    }
    return isPseudo(l) ? pseudoWrap(l, out) : out;
  }
  /** The message `key` in the UI language with `params`. */
  function t(key, p) {
    try { return format(shown(current()), key, p); } catch (e) { return String(key); }
  }
  /** The message in the language `tag` (a CV's language: the person's data written in it): that language's message
   *  (or its base language's in the same script; another script: OTHER_SCRIPT); for a language the app has no catalog for, the interface's language (the person reads
   *  it), not English; never a pseudo-locale (unless pseudoOk: text shown, not stored; English then), and without
   *  bidirectional control characters (stored text). */
  /** The language of stored text for a CV in a script the app has no catalog for, whose language has one in another
   *  script (none today: Traditional Chinese, zh-TW / zh-HK / zh-Hant, has its catalog zh-Hant): null = the interface's
   *  language, as for any language without a catalog (AGENTS.md: never English the person may not read); a tag (e.g.
   *  SOURCE) would give that language instead. Never the other script's catalog by way of the base language. */
  const OTHER_SCRIPT = null;
  /** The catalog for stored text in a CV's language `c` (canonical), as tIn picks it. */
  function catalogIn(c) {
    if (messages[c]) return c;
    const m = match(c, false); // (same language and script only: de-AT → de, zh-CN → zh, zh-TW → zh-Hant)
    if (m) return m;
    if (OTHER_SCRIPT && available(false).includes(baseOf(c))) return OTHER_SCRIPT; // (a language whose catalog is in another script)
    return isPseudo(current()) ? SOURCE : current();
  }
  function tIn(tag, key, p, pseudoOk) {
    let l = SOURCE;
    try { const c = Intl.getCanonicalLocales(String(tag || ''))[0]; if (c && isPseudo(c)) l = pseudoOk ? c : SOURCE; else if (c) l = catalogIn(c); } catch (e) { /* English */ }
    if (pseudoOk && isPseudo(l)) { try { return format(l, key, p); } catch (e) { return String(key); } }
    try { return format(l, key, p).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ''); } catch (e) { return String(key); }
  }
  /** The message in English (for agents, logs and files). */
  const en = (key, p) => { try { return format(SOURCE, key, p); } catch (e) { return String(key); } };
  const has = (key) => entry(SOURCE, key) != null;
  /** The message as a list of strings and nodes: parameters that are DOM nodes (links, <b> …) stay nodes, in the place the
   *  translation puts them. */
  function parts(key, p) {
    const nodes = new Map(), q = {};
    let i = 0;
    for (const [k, v] of Object.entries(p || {})) {
      if (v && typeof v === 'object' && v.nodeType) { const m = '\u0000' + i++ + '\u0000'; nodes.set(m, v); q[k] = m; } else q[k] = v;
    }
    return t(key, q).split(/(\u0000\d+\u0000)/).filter(Boolean).map((x) => nodes.get(x) || x);
  }

  /** Text with isolated values (render) as a list of strings and <bdi data-param> elements (dir="rtl" for an RLI isolate,
   *  isoUi), for the DOM (nested isolates nest). Text without them comes back as it is: [text]. */
  function dom(text) {
    const s = String(text);
    if (s.indexOf(FSI) < 0 && s.indexOf(RLI) < 0) return s ? [s] : [];
    const top = [], open = []; // (the <bdi> elements still open, innermost last)
    let buf = '';
    const put = (x) => { if (open.length) open[open.length - 1].append(x); else top.push(x); };
    const flush = () => { if (buf) put(buf); buf = ''; };
    for (const c of s) {
      if (c === FSI || c === RLI) { flush(); const b = document.createElement('bdi'); b.setAttribute('data-param', ''); if (c === RLI) b.dir = 'rtl'; put(b); open.push(b); }
      else if (c === PDI && open.length) { flush(); open.pop(); }
      else buf += c;
    }
    flush();
    return top;
  }
  /** Text without the isolates of its values (to compare with an element's textContent built by dom()). */
  const plain = (text) => String(text).replace(/[\u2067-\u2069]/g, '');

  /** A warning or notice: English `message` (agents, files), localized on screen by text(). `extra`: e.g. { path }. */
  function note(key, p, extra) {
    const n = Object.assign({ message: en(key, p), key, params: p || undefined }, extra || {});
    Object.defineProperty(n, 'toString', { value: () => n.message }); // (in text, logs and joins: the English message)
    return n;
  }
  /** What a warning or notice says in the UI language ({ message, key? } or a string). */
  const text = (w) => (w == null ? '' : typeof w === 'string' ? w : w.key && has(w.key) ? t(w.key, w.uiParams || w.params) : String(w.message || ''));
  /** An Error with an English message that the UI shows in its language (errorText). */
  function error(key, p) { const e = new Error(en(key, p)); e.uiKey = key; e.uiParams = p; return e; }
  const errorText = (e) => (e && e.uiKey && has(e.uiKey) ? t(e.uiKey, e.uiParams) : String((e && e.message) || e));

  /* ---------- the page ---------- */
  /** Fills the static text of `root` (default: the document): [data-i18n] text, [data-i18n-attr="attr:key;…"]. */
  function apply(root) {
    const r = root || document;
    const all = (sel) => [...(r.matches && r.matches(sel) ? [r] : []), ...r.querySelectorAll(sel)];
    all('[data-i18n]').forEach((el) => { const v = t(el.getAttribute('data-i18n')); if (el.textContent !== v) el.textContent = v; });
    all('[data-i18n-attr]').forEach((el) => {
      el.getAttribute('data-i18n-attr').split(';').map((x) => x.trim()).filter(Boolean).forEach((pair) => {
        const i = pair.indexOf(':');
        if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
      });
    });
  }
  function applyRoot() {
    if (typeof document === 'undefined') return;
    const h = document.documentElement, l = shown(current()); // (the catalog shown: zh while zh-Hant's is on its way)
    h.lang = tagOf(l); h.dir = dirOf(l);
    if (document.body) apply(document);
  }
  /** Sets the UI language. store: true = the person chose it (kept in this browser); null tag + store = back to automatic. */
  function setLang(tag, opts = {}) {
    const next = tag == null ? null : match(tag, true);
    if (next && needsLoad(next)) { // (its catalog first: the switch happens once it is here, still at once for the person)
      if (opts.store) store.set(next);
      load(next).then((ok) => { if (ok) setLang(next, Object.assign({}, opts, { store: false, force: true })); });
      return current();
    }
    if (opts.store) store.set(next && !isPseudo(next) ? next : null);
    const was = current();
    lang = next || (opts.store ? resolveAgain() : was);
    if (opts.store && next) source = 'stored';
    applyRoot();
    if (lang !== was || opts.force) listeners.slice().forEach((fn) => { try { fn(lang, was); } catch (e) { console.error(e); } });
    if (needsLoad(lang)) { const l = lang; load(l).then((ok) => { if (ok && lang === l) setLang(l, { force: true }); }); }
    return lang;
  }
  function resolveAgain() { lang = null; return current(); }

  PCV.ui = {
    messages, PSEUDO: Object.keys(PSEUDO), SOURCE, STORE, load,
    /** A subset of a language's messages (tools/build-site.mjs): kept unless the full catalog is already here. */
    partial: (l, msgs) => { if (!messages[l]) { messages[l] = msgs; partial.add(l); } },
    t, tIn, en, has, parts, note, text, error, errorText, apply, setLang, dom, plain, label,
    /** The direction for a warning's or notice's text: the interface's for a catalog message, else its own ('auto'). */
    dirOfNote: (w) => (w && typeof w === 'object' && w.key && has(w.key) ? dirOf(current()) : 'auto'),
    get lang() { return current(); },
    /** The catalog the interface shows: the language, or zh while zh-Hant's catalog is not here (SCRIPT_SUBSTITUTE). */
    get shown() { return shown(current()); },
    get dir() { return dirOf(current()); },
    /** Where the language came from: 'url', 'stored', 'page', 'browser' or 'default'. */
    get source() { current(); return source; },
    /** The person's stored choice, or null (automatic). */
    get stored() { return match(store.get(), false); },
    get dev() { return dev(); },
    isPseudo, dirOf, tagOf, ownName, match,
    /** The languages to offer: [{ tag, name (its own), dir }] (pseudo-locales in dev mode). */
    languages: () => available(dev()).map((tag) => ({ tag, name: ownName(tag), dir: dirOf(tag) })),
    /** The language for Intl (names of countries and languages, numbers): the UI language, pseudo-locales as their base. */
    get intl() { return intlLang(current()); },
    /** fn(lang, previous) after every change of the UI language. */
    onChange: (fn) => { listeners.push(fn); },
    number: (n) => fmtNumber(current(), n),
    list: (items, type = 'conjunction') => { try { return new Intl.ListFormat(intlLang(current()), { type }).format(items.map(String)); } catch (e) { return items.join(', '); } },
    parse, signature, pseudo: (l, text) => pseudoWrap(l, l === 'ar-XB' ? RLO + accent(text) + PDF_ : accent(text)),
  };
  // On the deployed site, the language this page will show, when its catalog is not in the page: fetched before the
  // app's other scripts run (a parser-inserted script), so the first paint is already in that language.
  if (LOADABLE.size && typeof document !== 'undefined' && document.readyState === 'loading') {
    const l = resolve(); lang = null;
    if (needsLoad(l)) document.write('<script src=' + JSON.stringify(catalogUrl(l)) + '><\/script>');
  }
})();
