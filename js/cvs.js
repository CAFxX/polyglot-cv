/* Document model: one master CV with derived CVs. Pure data layer (no DOM). Classic script; needs core.js, model.js, names.js and fields.js.
 *
 * A *doc* is a JSON Resume (the master) whose meta.polyglotcv holds the master's settings plus:
 *   cvs[]   derived CVs: { id, title, applyingTo, createdFrom, settings, primaryName, nameSplit, include, show, order,
 *           overrides, application, reviewed } (see createCV); primaryName 'name' | 'altName', nameSplit { name?, altName? }
 *           with a split of that name (js/names.js), 'none' or 'custom'
 *   nameSplit  the master's own choice of split per name (same shape), used by the master view and by CVs without one
 *   embedData  the export choice of the whole document: false = PDF, Word and Markdown files carry no machine-readable data
 *   i18n    master text in other languages: { lang: { path: { text, from } } }; lang = a language + script key ("ja-jpan",
 *           see langOf), path as below, from = the master text the translation was made from (a plain string `text` is
 *           also accepted; it has no `from` and never goes stale). The master's own text is in its primary language (the
 *           language + script of meta.polyglotcv.locale); a CV whose settings.locale has another one prints that
 *           language's text where there is one, the master text elsewhere (untranslated lists what is still missing;
 *           staleTranslations what was translated from a master text that has changed since). Only translatable fields
 *           (PCV.fields, translatable: true).
 * Ids (internal; never exported): every entry of PCV.model.ARRAYS sections and of basics.profiles has `id`; each list of
 * strings (highlights, keywords, courses, roles) keeps its strings and gets a parallel id list in
 * `entry._ids[listName]`, one id per string, in the same order.
 * materialize(doc, cvId) turns the master or a CV into a plain JSON Resume for layouts, formats and exports.
 * Editing lists (the form): addEntry/removeEntry/moveEntry and addItem/removeItem/moveItem/setItemText/setItems change a
 * section or an entry's list of strings and keep `id` / `_ids` in step (an item keeps its id when it moves or is edited).
 * Importing a file into an existing doc: useAsMaster (the file becomes the master, the CVs stay) and addAsCV (the file
 * becomes one more CV over the master); migrate alone is "replace everything".
 *
 * Tailoring a CV (all keyed by id, so reordering the master never misdirects them; ids no longer in the master are
 * ignored everywhere, never an error):
 *   paths      "basics.summary", "work[w-abc].summary", "work[w-abc].highlights[h-xyz]": objects by key, array entries
 *              and list items by id (basics.profiles entries too).
 *   overrides  { path: { value, masterAt } } — masterAt is the master value the override was made against; the
 *              override is stale (to review) while the master value differs from it.
 *   show       { entryId|itemId: bool } — false hides; no key = shown.
 *   order      { section | "work[w-abc].highlights": [ids] } — listed ids first, the rest after in master order.
 *   reviewed   [ids] of master entries and items the CV has already seen (all of them when it was created, plus the ones
 *              decided since). Others are new ("New — show here?"): shown until decided, listed by pendingNew.
 * For the form: tailorable(doc, path) (setOverride accepts it), translatable(path), cvLanguage(doc, cvId) (the CV's
 * text language when it is not the master's).
 */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model, F = PCV.fields;

  const KR = 'kr-standard';
  const SCHEMA_VERSION = 2;
  const STORAGE_KEY = 'polyglotcv:v2';
  const LISTS = ['highlights', 'keywords', 'courses', 'roles'];
  const PREFIX = { work: 'w', volunteer: 'v', education: 'e', awards: 'a', certificates: 'c', publications: 'p', skills: 's',
    languages: 'l', interests: 'i', references: 'r', projects: 'j', profiles: 'pf', highlights: 'h', keywords: 'k', courses: 'co', roles: 'ro' };
  /** basics.application keys that belong to one application (CV scope); the others there are master data. */
  const APPLICATION_KEYS = ['position', 'announcementNumber', 'motivation', 'selfPR', 'requests', 'applicantType', 'expertise',
    'resourcefulness', 'challenge', 'collaboration'];
  /** Sensitive disclosures in basics.application: master data, printed by a CV only when its include switch is on. */
  const SENSITIVE = ['veteranNumber', 'disability', 'lowIncome', 'veteransPreference'];
  /** Every key a CV's settings may hold (copied into meta.polyglotcv when it is materialised), with its default. */
  const SETTING_DEFAULTS = () => Object.assign(M.defaults(), { layout: 'default', showPhoto: true, addressDetail: 'full', labels: {},
    documentDate: '', calendar: 'gregorian', jpOrder: 'chronological', blind: false, signature: true, signaturePlace: '' });
  const SETTING_KEYS = Object.keys(SETTING_DEFAULTS());
  /** meta.polyglotcv keys of a doc that are not settings. */
  const DOC_KEYS = ['cvs', 'i18n', 'nameSplit', 'embedData', 'backup', 'backupSchemeAdded'];

  /* ---------- ids ---------- */
  const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  function rand8() {
    const r = new Uint8Array(8);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(r); else for (let i = 0; i < 8; i++) r[i] = Math.random() * 256;
    return Array.from(r, (b) => B36[b % 36]).join('');
  }
  const entries = (doc) => [...M.ARRAYS.map((k) => [k, doc[k]]), ['profiles', doc.basics && doc.basics.profiles]]
    .filter(([, a]) => Array.isArray(a)).map(([k, a]) => [k, a.filter(U.isObj)]);

  /** Gives every entry and every list item an id; keeps existing unique ids (idempotent). Mutates and returns doc. */
  function ensureIds(doc) {
    if (!U.isObj(doc)) return doc;
    const all = entries(doc);
    const taken = new Set(), used = new Set();
    const valid = (id) => typeof id === 'string' && id !== '';
    all.forEach(([, list]) => list.forEach((e) => {
      if (valid(e.id)) taken.add(e.id);
      if (U.isObj(e._ids)) Object.values(e._ids).forEach((l) => Array.isArray(l) && l.forEach((id) => valid(id) && taken.add(id)));
    }));
    const claim = (id, kind) => {
      if (valid(id) && !used.has(id)) { used.add(id); return id; }
      let n; do n = PREFIX[kind] + '-' + rand8(); while (taken.has(n) || used.has(n));
      used.add(n); return n;
    };
    all.forEach(([sec, list]) => list.forEach((e) => {
      e.id = claim(e.id, sec);
      const ids = U.isObj(e._ids) ? e._ids : {};
      for (const name of LISTS) {
        if (!Array.isArray(e[name])) { delete ids[name]; continue; }
        const old = Array.isArray(ids[name]) ? ids[name] : [];
        ids[name] = e[name].map((_, i) => claim(old[i], name));
      }
      for (const k of Object.keys(ids)) if (!LISTS.includes(k)) delete ids[k];
      if (Object.keys(ids).length) e._ids = ids; else delete e._ids;
    }));
    return doc;
  }

  /* ---------- CV records ---------- */
  /** doc.meta.polyglotcv, made when missing. */
  const docMeta = (doc) => {
    doc.meta = U.isObj(doc.meta) ? doc.meta : {};
    return (doc.meta.polyglotcv = U.isObj(doc.meta.polyglotcv) ? doc.meta.polyglotcv : M.defaults());
  };
  const cvList = (doc) => {
    const s = docMeta(doc);
    if (!Array.isArray(s.cvs)) s.cvs = [];
    return s.cvs;
  };
  const findCV = (doc, cvId) => (cvId == null ? null : cvList(doc).find((c) => c.id === cvId) || null);
  const newCvId = (doc) => { let id; do id = 'cv-' + rand8(); while (findCV(doc, id)); return id; };
  // A CV's default title is the person's data: written in the CV's own language (never the interface's), when the
  // interface has words in it (else English), without bidirectional control characters.
  const ui = () => PCV.ui;
  const clean = (x) => String(x).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const layoutLabel = (id, lang) => (ui() && ui().has('layout.' + id + '.label') ? ui().tIn(lang, 'layout.' + id + '.label') : (PCV.layouts && PCV.layouts[id] && PCV.layouts[id].label) || id);
  const defaultTitle = (layout, locale, applyingTo) => clean(
    ui() ? ui().tIn(locale, applyingTo ? 'cv.titleApplying' : 'cv.titleDefault', { applyingTo, layout: layoutLabel(layout, locale), locale })
      : applyingTo ? `${applyingTo} · ${layoutLabel(layout)}` : `${layoutLabel(layout)} (${locale})`);
  const offSwitches = () => Object.fromEntries(SENSITIVE.map((k) => [k, false]));

  /** A CV record with every key, in the spec's order; values from `from` where present. */
  function cvRecord(from) {
    const r = {
      id: from.id, title: from.title, applyingTo: from.applyingTo || '', createdFrom: from.createdFrom || 'master',
      settings: Object.assign(SETTING_DEFAULTS(), U.isObj(from.settings) ? from.settings : {}),
      primaryName: from.primaryName || 'name', nameSplit: U.isObj(from.nameSplit) ? from.nameSplit : {},
      include: Object.assign(offSwitches(), U.isObj(from.include) ? from.include : {}),
      show: U.isObj(from.show) ? from.show : {}, order: U.isObj(from.order) ? from.order : {},
      overrides: U.isObj(from.overrides) ? from.overrides : {}, application: U.isObj(from.application) ? from.application : {},
      reviewed: Array.isArray(from.reviewed) ? from.reviewed : null, // null: filled in by the caller, which has the doc
    };
    for (const k of Object.keys(from)) if (!(k in r)) r[k] = from[k]; // fields added by later versions survive
    return r;
  }

  /** New derived CV (record shape: the design's "Derived CV"); returns its id. */
  function createCV(doc, { layout, locale, applyingTo, title } = {}) {
    const lay = layout || 'default';
    const loc = locale || (doc.meta && doc.meta.polyglotcv && doc.meta.polyglotcv.locale) || 'en';
    const to = String(applyingTo || '').trim();
    const id = newCvId(doc);
    cvList(doc).push(cvRecord({ id, title: String(title || '').trim() || defaultTitle(lay, loc, to), applyingTo: to, createdFrom: 'master',
      settings: { layout: lay, locale: loc }, reviewed: allIds(doc) }));
    return id;
  }
  function duplicateCV(doc, cvId) {
    const src = findCV(doc, cvId);
    if (!src) return null;
    const copy = U.deepCopy(src);
    copy.id = newCvId(doc); copy.title = clean(ui() ? ui().tIn(src.settings && src.settings.locale, 'cv.copyTitle', { title: src.title }) : src.title + ' (copy)'); copy.createdFrom = src.id;
    const list = cvList(doc);
    list.splice(list.indexOf(src) + 1, 0, copy);
    return copy.id;
  }
  function renameCV(doc, cvId, title) {
    const cv = findCV(doc, cvId);
    if (!cv) return false;
    cv.title = String(title || '').trim() || defaultTitle(cv.settings.layout, cv.settings.locale, cv.applyingTo);
    return true;
  }
  function deleteCV(doc, cvId) {
    const list = cvList(doc), i = list.findIndex((c) => c.id === cvId);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }

  /* ---------- tailoring: paths, overrides, show/order, new items ---------- */
  /** "work[w-abc].highlights[h-xyz]" → [{ key: 'work', id: 'w-abc' }, …]; null when malformed. */
  function parsePath(path) {
    if (typeof path !== 'string' || !path) return null;
    const segs = [];
    for (const part of path.split('.')) {
      const m = /^([^.[\]]+)(?:\[([^[\]]+)\])?$/.exec(part);
      if (!m) return null;
      segs.push({ key: m[1], id: m[2] });
    }
    return segs;
  }
  /** Where a path points in `root`: { obj, key } (obj[key] is the value), or null when an entry/item it names is gone.
   * With `create`, missing plain objects on the way are made (to write an override into a field the master leaves empty). */
  function locate(root, path, create) {
    const segs = parsePath(path);
    if (!segs) return null;
    let cur = root;
    for (let i = 0; i < segs.length; i++) {
      const { key, id } = segs[i], last = i === segs.length - 1;
      if (!U.isObj(cur)) return null;
      if (id === undefined) {
        if (last) return { obj: cur, key };
        if (cur[key] === undefined && create) cur[key] = {};
        cur = cur[key];
        continue;
      }
      const list = cur[key];
      if (!Array.isArray(list)) return null;
      const at = list.findIndex((x) => U.isObj(x) && x.id === id);
      if (at >= 0) { if (last) return { obj: list, key: at }; cur = list[at]; continue; }
      const ids = U.isObj(cur._ids) && cur._ids[key]; // a list of strings: ids in the parallel list
      const k = Array.isArray(ids) ? ids.indexOf(id) : -1;
      return last && k >= 0 && typeof list[k] === 'string' ? { obj: list, key: k } : null;
    }
    return null;
  }
  /** locate(), limited to what an override may replace: a field or one list item inside basics or an entry. Refused:
   * whole sections or basics (one segment), anything under meta, internal keys (id, _ids), a whole entry, a whole list
   * of items (their ids would no longer match), and any value that is an object or a list of objects (structure, not
   * text). */
  function fieldAt(root, path, create) {
    const segs = parsePath(path);
    if (!segs || segs.length < 2 || segs[0].key === 'meta' || segs.some((g) => g.key === 'id' || g.key === '_ids')) return null;
    const at = locate(root, path, create);
    if (!at) return null;
    const v = at.obj[at.key];
    if (U.isObj(v) || (Array.isArray(v) && (v.some(U.isObj) || LISTS.includes(at.key)))) return null;
    return at;
  }
  const copyOf = (v) => (v === undefined ? undefined : U.deepCopy(v));
  const orNull = (v) => (v === undefined ? null : v);
  const empty = (v) => v == null || v === '';
  const sameValue = (a, b) => (empty(a) && empty(b)) || same(a, b);
  /** The master value at `path` (its text in language `lang` when the master holds a translation), or undefined. */
  function readPath(doc, path, lang) {
    const at = locate(doc, path);
    if (!at) return undefined;
    const t = translation(doc, path, lang);
    return t !== undefined ? t : copyOf(at.obj[at.key]);
  }
  /** Language of the master text a CV starts from: its own language when that is not the master's; null = the master's own
   * text. */
  const textLang = (doc, cv) => {
    const l = langOf(cv && U.isObj(cv.settings) && cv.settings.locale);
    return l && l !== primaryLang(doc) ? l : null;
  };
  const masterNow = (doc, cv, path) => orNull(readPath(doc, path, textLang(doc, cv)));
  /** The language key of a CV's text when it is not the master's (its fields print translations), else null. */
  const cvLanguage = (doc, cvId) => { const cv = findCV(doc, cvId); return cv ? textLang(doc, cv) : null; };
  /** Whether `path` is a field or list item a CV can tailor (setOverride accepts it). */
  const tailorable = (doc, path) => !!fieldAt(doc, path);

  /** Tailors one field or list item for this CV. A new override remembers the master value it is made against; editing an
   * existing one keeps that value, so a master change since stays visible for review. False for an unknown CV or path. */
  function setOverride(doc, cvId, path, value) {
    const cv = findCV(doc, cvId);
    if (!cv || !fieldAt(doc, path)) return false;
    cv.overrides = U.isObj(cv.overrides) ? cv.overrides : {};
    const old = cv.overrides[path];
    cv.overrides[path] = { value: copyOf(value), masterAt: U.isObj(old) && 'masterAt' in old ? old.masterAt : masterNow(doc, cv, path) };
    return true;
  }
  /** "Use master version". */
  function clearOverride(doc, cvId, path) {
    const cv = findCV(doc, cvId);
    if (!cv || !U.isObj(cv.overrides) || !(path in cv.overrides)) return false;
    delete cv.overrides[path];
    return true;
  }
  /** Overrides whose master value changed since they were made (overrides of entries gone from the master are skipped). */
  function staleOverrides(doc, cvId) {
    const cv = findCV(doc, cvId);
    if (!cv || !U.isObj(cv.overrides)) return [];
    const out = [];
    for (const [path, o] of Object.entries(cv.overrides)) {
      if (!U.isObj(o) || !fieldAt(doc, path)) continue;
      const now = masterNow(doc, cv, path);
      if (!sameValue(o.masterAt, now)) out.push({ path, masterAt: orNull(o.masterAt), masterNow: now, value: o.value });
    }
    return out;
  }
  /** "Keep mine" (the override now counts as made against the current master value) or "Take master" (removed). */
  function resolveStale(doc, cvId, path, choice) {
    const cv = findCV(doc, cvId);
    const o = cv && U.isObj(cv.overrides) && cv.overrides[path];
    if (!U.isObj(o)) return false;
    if (choice === 'master') return clearOverride(doc, cvId, path);
    if (choice !== 'keep') return false;
    o.masterAt = masterNow(doc, cv, path);
    return true;
  }
  /** Applies a CV's overrides to a copy of the master (step 2 of materialize); dangling paths are ignored. */
  function applyOverrides(m, cv) {
    for (const [path, o] of Object.entries(cv.overrides)) {
      if (!U.isObj(o) || !('value' in o)) continue;
      const at = fieldAt(m, path, true);
      if (at) at.obj[at.key] = copyOf(o.value);
    }
  }

  /* ---------- translations ---------- */
  const langKeys = new Map();
  /** Translation key of a BCP 47 tag: its language and script, from CLDR likely subtags (Intl.Locale#maximize), lowercased
   * — "en", "en-GB" → "en-latn"; "zh", "zh-CN" → "zh-hans"; "zh-TW", "zh-Hant" → "zh-hant"; "sr" → "sr-cyrl". The bare
   * lowercased language when Intl cannot read the tag; '' for none. */
  function langOf(tag) {
    if (typeof tag !== 'string' || !tag.trim()) return '';
    const t = tag.trim();
    if (!langKeys.has(t)) {
      let key;
      try { const l = new Intl.Locale(t).maximize(); key = l.script ? `${l.language}-${l.script}` : l.language; }
      catch (e) { key = t.split(/[-_]/)[0]; }
      langKeys.set(t, key.toLowerCase());
    }
    return langKeys.get(t);
  }
  /** The master's primary language (key of meta.polyglotcv.locale). */
  const primaryLang = (doc) => langOf((doc.meta && U.isObj(doc.meta.polyglotcv) && doc.meta.polyglotcv.locale) || M.defaults().locale);
  /** "basics.summary", "work[w-abc].position", "work[w-abc].highlights[h-xyz]"… — a field that may have text per language. */
  function translatable(path) {
    const segs = parsePath(path);
    if (!segs || segs.length !== 2) return false;
    const [a, b] = segs;
    const isList = (k) => (F.get(a.key + '.' + k) || {}).type === 'lines';
    if (a.key === 'basics') return a.id === undefined && b.id === undefined && F.translatable('basics.' + b.key);
    if (!M.ARRAYS.includes(a.key) || a.id === undefined) return false;
    return F.translatable(a.key + '.' + b.key) && (b.id === undefined ? !isList(b.key) : isList(b.key));
  }
  const i18nOf = (doc) => (doc.meta && U.isObj(doc.meta.polyglotcv) && U.isObj(doc.meta.polyglotcv.i18n) ? doc.meta.polyglotcv.i18n : {});
  /** The i18n key holding language key `l`: `l` itself, else a key stored as another tag of the same language and script
   * (e.g. "ja" in a hand-written file), else `l` (new). */
  const mapKey = (doc, l) => { const t = i18nOf(doc); return l in t ? l : Object.keys(t).find((k) => langOf(k) === l) || l; };
  /** A stored translation entry as { text, from } (from: undefined for a plain string), or undefined. */
  const entryOf = (x) => (typeof x === 'string' ? { text: x, from: undefined }
    : U.isObj(x) && typeof x.text === 'string' ? { text: x.text, from: x.from } : undefined);
  /** The stored translation { text, from } of `path` in `lang` (not the primary language), or undefined. Stored text of
   * fields that are not translatable (e.g. from an imported file) is ignored. */
  function translationEntry(doc, path, lang) {
    const l = langOf(lang), map = i18nOf(doc)[mapKey(doc, l)];
    if (!l || l === primaryLang(doc) || !U.isObj(map) || !translatable(path)) return undefined;
    return entryOf(map[path]);
  }
  const translation = (doc, path, lang) => { const e = translationEntry(doc, path, lang); return e && e.text; };
  /** The master value now at `path` (null when empty or missing). */
  const masterValue = (doc, path) => { const at = locate(doc, path); return at ? orNull(copyOf(at.obj[at.key])) : null; };
  /** A translation made from a master text that has changed since (plain-string entries never are). */
  const translationStale = (doc, path, e) => !!e && e.from !== undefined && !sameValue(e.from, masterValue(doc, path));
  /** The text of `path` in `lang` (any BCP 47 tag): { text, translated, stale }. In the primary language the
   * master text (translated: true); in another language its stored text (stale: the master text changed since), else
   * the master text with translated: false. */
  function getText(doc, path, lang) {
    const v = readPath(doc, path, lang);
    const e = v !== undefined ? translationEntry(doc, path, lang) : undefined;
    return { text: typeof v === 'string' ? v : '', translated: langOf(lang) === primaryLang(doc) || !!e, stale: translationStale(doc, path, e) };
  }
  /** Translations in `lang` whose master text changed since they were made, in master order: [{ path, from, now, text }].
   * Translations of entries or items no longer in the master are not listed. */
  function staleTranslations(doc, lang) {
    const out = [];
    for (const [path] of translatablePaths(doc)) {
      const e = translationEntry(doc, path, lang);
      if (translationStale(doc, path, e)) out.push({ path, from: e.from, now: masterValue(doc, path), text: e.text });
    }
    return out;
  }
  /** Stores the text of a translatable `path` in `lang`; in the primary language it edits the master itself. Empty text
   * removes a translation (the field is untranslated again). A translation remembers the master text it is made from;
   * with { keepFrom: true } editing an existing one keeps the master text it was made from (a translation made from a
   * master text that has changed since stays to review). False when the path is not translatable or not in the master. */
  function setText(doc, path, lang, text, opts) {
    const l = langOf(lang);
    const at = l && translatable(path) ? locate(doc, path) : null;
    if (!at) return false;
    const value = text == null ? '' : String(text);
    if (l === primaryLang(doc)) { at.obj[at.key] = value; return true; }
    const s = docMeta(doc);
    s.i18n = U.isObj(s.i18n) ? s.i18n : {};
    const k = mapKey(doc, l);
    const map = (s.i18n[k] = U.isObj(s.i18n[k]) ? s.i18n[k] : {});
    const was = opts && opts.keepFrom ? entryOf(map[path]) : undefined;
    if (value) map[path] = { text: value, from: was && was.from !== undefined ? was.from : orNull(copyOf(at.obj[at.key])) }; else delete map[path];
    if (!Object.keys(map).length) delete s.i18n[k];
    if (!Object.keys(s.i18n).length) delete s.i18n;
    return true;
  }
  /** Every translatable path of the master with its master value, in master order. */
  function translatablePaths(doc) {
    const out = [], b = U.isObj(doc.basics) ? doc.basics : {};
    F.translatableOf('basics').text.forEach((k) => out.push(['basics.' + k, b[k]]));
    M.ARRAYS.forEach((sec) => (Array.isArray(doc[sec]) ? doc[sec] : []).forEach((e) => {
      if (!U.isObj(e) || !e.id) return;
      F.translatableOf(sec).text.forEach((f) => out.push([`${sec}[${e.id}].${f}`, e[f]]));
      F.translatableOf(sec).items.forEach((n) => {
        const ids = U.isObj(e._ids) && e._ids[n];
        if (Array.isArray(e[n]) && Array.isArray(ids)) e[n].forEach((t, i) => { if (ids[i]) out.push([`${sec}[${e.id}].${n}[${ids[i]}]`, t]); });
      });
    }));
    return out;
  }
  /** Translatable paths whose master text is not empty and has no text in `lang` yet; [] for the primary language. */
  function untranslated(doc, lang) {
    const l = langOf(lang);
    if (!l || l === primaryLang(doc)) return [];
    return translatablePaths(doc).filter(([p, v]) => typeof v === 'string' && v.trim() && translation(doc, p, l) === undefined).map(([p]) => p);
  }
  /** The master text in language `lang` where there is some (step 1 of materialize); translations of entries or items no
   * longer in the master are ignored. */
  function applyLanguage(m, doc, lang) {
    const map = i18nOf(doc)[mapKey(doc, lang)];
    if (!U.isObj(map)) return;
    for (const [path, x] of Object.entries(map)) {
      const e = entryOf(x);
      if (!e || !translatable(path)) continue;
      const at = fieldAt(m, path, true);
      if (at) at.obj[at.key] = e.text;
    }
  }

  /** Every entry id and list item id of the master. */
  function allIds(doc) {
    const out = [];
    entries(doc).forEach(([, list]) => list.forEach((e) => {
      if (e.id) out.push(e.id);
      if (U.isObj(e._ids)) LISTS.forEach((n) => { if (Array.isArray(e._ids[n])) out.push(...e._ids[n]); });
    }));
    return out;
  }
  /** Entry or list item to show (true) or hide (false) in this CV; also settles it as reviewed. Deciding on a new entry
   * settles its items too (they came with it). */
  function setShown(doc, cvId, id, shown) {
    const cv = findCV(doc, cvId);
    if (!cv || typeof id !== 'string' || !id) return false;
    cv.show = U.isObj(cv.show) ? cv.show : {};
    cv.show[id] = !!shown;
    const seen = new Set(Array.isArray(cv.reviewed) ? cv.reviewed : []);
    const add = [];
    if (!seen.has(id)) {
      add.push(id);
      const entry = entries(doc).flatMap(([, l]) => l).find((e) => e.id === id);
      if (entry && U.isObj(entry._ids)) LISTS.forEach((n) => (entry._ids[n] || []).forEach((x) => { if (!seen.has(x)) add.push(x); }));
    }
    cv.reviewed = [...seen, ...add];
    return true;
  }
  /** Order of a section's entries (key: section name, e.g. "work" or "profiles") or of an entry's list items (key:
   * "work[w-abc].highlights"); null or [] goes back to the master order. */
  function setOrder(doc, cvId, key, ids) {
    const cv = findCV(doc, cvId);
    if (!cv || typeof key !== 'string' || !key) return false;
    cv.order = U.isObj(cv.order) ? cv.order : {};
    const list = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x) : [];
    if (list.length) cv.order[key] = list; else delete cv.order[key];
    return true;
  }
  /** `ids` (a section's entry ids, or an entry's item ids) in the CV's order for `key` (as setOrder names it): its listed
   * ids first, the rest after in the given (master) order. */
  function orderIn(doc, cvId, key, ids) {
    const cv = findCV(doc, cvId);
    return ordered(ids.slice(), (x) => x, cv && U.isObj(cv.order) ? cv.order[key] : undefined);
  }
  /** Moves `id` to position `to` of the CV's order for `key` (this CV only; the master keeps its order). */
  function moveInCV(doc, cvId, key, ids, id, to) {
    const list = orderIn(doc, cvId, key, ids), i = list.indexOf(id);
    if (i < 0 || !findCV(doc, cvId)) return false;
    list.splice(i, 1);
    list.splice(clampAt(to, list.length), 0, id);
    return setOrder(doc, cvId, key, list);
  }
  /** Master entries and items the CV has not seen yet and has no show decision for, in master order. A new entry is
   * listed alone (its items come with it); items of hidden entries and anything in a section the CV hides are not asked. */
  function pendingNew(doc, cvId) {
    const cv = findCV(doc, cvId);
    if (!cv) return [];
    const seen = new Set(Array.isArray(cv.reviewed) ? cv.reviewed : []);
    const show = U.isObj(cv.show) ? cv.show : {};
    const hiddenSecs = (U.isObj(cv.settings) && Array.isArray(cv.settings.hidden)) ? cv.settings.hidden : [];
    const isNew = (id) => typeof id === 'string' && !seen.has(id) && !(id in show);
    const out = [];
    entries(doc).forEach(([sec, list]) => {
      if (hiddenSecs.includes(sec)) return;
      list.forEach((e) => {
        if (isNew(e.id)) { out.push(e.id); return; }
        if (show[e.id] === false || !U.isObj(e._ids)) return;
        LISTS.forEach((n) => (Array.isArray(e._ids[n]) ? e._ids[n] : []).forEach((id) => { if (isNew(id)) out.push(id); }));
      });
    });
    return out;
  }
  /** The switcher's "n to review": stale overrides + new entries/items awaiting a decision + stale translations in the
   * CV's language (when that is not the master's). */
  const reviewCount = (doc, cvId) => {
    const lang = textLang(doc, findCV(doc, cvId));
    return staleOverrides(doc, cvId).length + pendingNew(doc, cvId).length + (lang ? staleTranslations(doc, lang).length : 0);
  };

  /* ---------- materialisation ---------- */
  /** Applies `order[key] = [ids]`: listed ids first (unknown ids ignored), the rest after in master order. */
  function ordered(items, idOf, ids) {
    if (!Array.isArray(ids)) return items;
    const byId = new Map(items.map((x, i) => [idOf(x, i), x]));
    const first = [];
    for (const id of ids) if (byId.has(id) && !first.includes(byId.get(id))) first.push(byId.get(id));
    return first.concat(items.filter((x) => !first.includes(x)));
  }
  /** show/order on entries (order key: section name) and on list items (order key: "work[w-abc].highlights"). */
  function select(m, cv) {
    const shown = (id) => !(id && cv.show[id] === false);
    const pick = (sec, list) => ordered(list.filter((e) => !U.isObj(e) || shown(e.id)), (e) => e && e.id, cv.order[sec]).map((e) => {
      if (!U.isObj(e) || !U.isObj(e._ids)) return e;
      for (const name of LISTS) {
        const ids = e._ids[name];
        if (!Array.isArray(e[name]) || !Array.isArray(ids)) continue;
        const pairs = ordered(e[name].map((text, i) => ({ text, id: ids[i] })).filter((p) => shown(p.id)), (p) => p.id, cv.order[`${sec}[${e.id}].${name}`]);
        e[name] = pairs.map((p) => p.text); e._ids[name] = pairs.map((p) => p.id);
      }
      return e;
    });
    M.ARRAYS.forEach((k) => { if (Array.isArray(m[k])) m[k] = pick(k, m[k]); });
    if (Array.isArray(m.basics.profiles)) m.basics.profiles = pick('profiles', m.basics.profiles);
    // sections hidden in this CV are not printed, so their content is not exported either
    for (const k of cv.settings.hidden || []) { if (k === 'summary') delete m.basics.summary; else if (Array.isArray(m[k])) m[k] = []; }
  }
  /** Master data of basics.application (personal details, sensitive disclosures) + this CV's application text. */
  function application(m, cv) {
    const app = Object.assign({}, U.isObj(m.basics.application) ? m.basics.application : {});
    APPLICATION_KEYS.forEach((k) => delete app[k]);
    Object.assign(app, U.deepCopy(cv.application));
    SENSITIVE.forEach((k) => { if (cv.include[k] !== true) delete app[k]; });
    if (Object.keys(app).length) m.basics.application = app; else delete m.basics.application;
  }
  /** basics.name, givenName and familyName from the chosen name and its split (step 5 of materialize). The chosen name
   * is the CV's primaryName ('altName': the name in another script, printed as the name, the name becoming the
   * other-script name; its reading is left out, it reads the other name), the master's own name otherwise. Its split
   * is the CV's choice for that name, else the master's (meta.polyglotcv.nameSplit); with none, or 'custom', or a split
   * made for an earlier spelling, no split is applied: the name keeps its stored parts as they are, the name in another
   * script has none (the stored parts are the other name's). Nothing is ever derived from the name itself. */
  function nameParts(m, doc, cv) {
    const b = m.basics;
    const which = cv && cv.primaryName === 'altName' && typeof b.altName === 'string' && b.altName.trim() ? 'altName' : 'name';
    if (which === 'altName') {
      [b.name, b.altName] = [b.altName, b.name];
      ['nameReading', 'givenName', 'familyName'].forEach((k) => delete b[k]);
    }
    const own = cv && U.isObj(cv.nameSplit) ? cv.nameSplit[which] : undefined;
    const ms = doc.meta && U.isObj(doc.meta.polyglotcv) && U.isObj(doc.meta.polyglotcv.nameSplit) ? doc.meta.polyglotcv.nameSplit : {};
    const parts = PCV.names.apply(b.name, own != null ? own : ms[which]);
    if (parts) Object.assign(b, parts);
  }
  /** Settings into meta.polyglotcv; labels are stored with the headings, as the layouts read them. */
  function settingsOf(cv) {
    const s = Object.assign(SETTING_DEFAULTS(), U.deepCopy(cv.settings));
    s.headings = Object.assign({}, s.labels, s.headings);
    delete s.labels;
    return s;
  }
  const delPath = (o, path) => {
    const ks = path.split('.'), last = ks.pop();
    const p = ks.reduce((x, k) => (U.isObj(x) ? x[k] : undefined), o);
    if (U.isObj(p)) delete p[last];
  };
  /** ◇ fields the layout does not print, and what the CV's layout options leave out. */
  function stripUnused(m, s) {
    const lay = PCV.layouts && !PCV.layouts[s.layout] ? 'default' : s.layout;
    if (s.showPhoto === false) delete m.basics.image;
    if (s.addressDetail === 'cityCountry' && U.isObj(m.basics.location)) { // city and country only: no street, postal code, region
      ['address', 'addressReading', 'postalCode', 'region'].forEach((k) => delete m.basics.location[k]);
    }
    if (lay === KR && s.blind) { // blind hiring: no 학력사항, and training (nonFormal) rows without their providers
      m.education = (m.education || []).filter((e) => U.isObj(e) && e.level === 'nonFormal');
      m.education.forEach((e) => { delete e.institution; delete e.url; });
    }
    for (const fd of F.list) { // ◇ fields: left out when the layout does not print them
      const [scope, ...path] = fd.key.split('.');
      if (!fd.layouts || fd.layouts.includes(lay) || (scope !== 'basics' && !M.ARRAYS.includes(scope))) continue;
      (scope === 'basics' ? [m.basics] : (m[scope] || []).filter(U.isObj)).forEach((t) => delPath(t, path.join('.')));
    }
    if (U.isObj(m.basics.application) && !Object.keys(m.basics.application).length) delete m.basics.application;
  }
  function stripIds(m) {
    entries(m).forEach(([, list]) => list.forEach((e) => { delete e.id; delete e._ids; }));
  }

  /** Plain JSON Resume of the master (cvId null) or of one CV. Never changes the doc. With { ids: true } entries and list
   * items keep their ids (`id`, `_ids`) — the same content, for tools that point back at the master (warnings bound to a
   * field); never export that. The master is materialised with the same privacy rules as a CV (it has no include
   * switches, so its sensitive disclosures are left out, and ◇ fields its own layout does not print are stripped); with
   * { raw: true } it keeps everything, for internal callers that need the whole master (never export that either). */
  function materialize(doc, cvId, opts) {
    const cv = findCV(doc, cvId);
    if (cvId != null && !cv) throw new Error('Unknown CV: ' + cvId);
    const m = M.normalize(doc);
    const ms = m.meta.polyglotcv;
    if (cv) {
      const lang = textLang(doc, cv);
      if (lang) applyLanguage(m, doc, lang); // 1. master text in the CV's language
      const rec = cvRecord(U.deepCopy(cv));
      applyOverrides(m, rec); // 2. overrides
      select(m, rec); // 3. show / order (new entries not yet decided are shown: no show key)
      application(m, rec); // 4. application fields
      nameParts(m, doc, rec); // 5. primary name and its split
      m.meta.polyglotcv = settingsOf(rec); // 6. settings
      stripUnused(m, m.meta.polyglotcv);
    } else {
      nameParts(m, doc, null); // the master's split of its name
      DOC_KEYS.forEach((k) => delete ms[k]);
      if (!ms.locale) delete ms.locale; // no language set: the export states none
      if (!(opts && opts.raw)) {
        if (U.isObj(m.basics.application)) SENSITIVE.forEach((k) => delete m.basics.application[k]);
        stripUnused(m, Object.assign(SETTING_DEFAULTS(), U.deepCopy(ms))); // the master's layout: Default
      }
    }
    if (!(opts && opts.ids)) stripIds(m);
    return m;
  }

  /* ---------- migration, backup, storage ---------- */
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Any JSON Resume (from anywhere, an app-made export of one CV, a backup or the stored doc) → doc. Never drops data. */
  function migrate(anything) {
    let x = anything;
    if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { x = null; } }
    x = U.isObj(x) ? U.deepCopy(x) : {};
    if (U.isObj(x.meta) && U.isObj(x.meta.polyglotcv)) delete x.meta.polyglotcv.stored; // the save stamp: storage only
    const xs = U.isObj(x.meta) && U.isObj(x.meta.polyglotcv) ? x.meta.polyglotcv : {};
    const stated = typeof xs.locale === 'string' ? xs.locale.trim() : ''; // the file's language, when it names one
    (Array.isArray(x.certificates) ? x.certificates : []).forEach((c) => { if (U.isObj(c) && c.partialDate && !c.date) renameKey(c, 'partialDate', 'date'); });
    const m = M.normalize(x);
    const s = m.meta.polyglotcv;
    if (isBackup(m) || Array.isArray(s.cvs)) { // a doc: keep its CVs and translations
      if (isBackup(m) && Array.isArray(s.backupSchemeAdded)) { // undo backup()'s https:// on scheme-less web addresses
        for (const ptr of s.backupSchemeAdded) {
          const keys = String(ptr).split('/').slice(1).map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~')), last = keys.pop();
          const o = keys.reduce((x, k) => (x != null && typeof x === 'object' ? x[k] : undefined), m);
          if (o != null && typeof o === 'object' && typeof o[last] === 'string' && o[last].startsWith('https://')) o[last] = o[last].slice(8);
        }
      }
      delete s.backup; delete s.backupSchemeAdded;
      const seen = new Set();
      s.cvs = (Array.isArray(s.cvs) ? s.cvs : []).filter(U.isObj).map((c) => {
        const r = cvRecord(c);
        if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) r.id = newCvId(m);
        if (!r.title) r.title = defaultTitle(r.settings.layout, r.settings.locale, r.applyingTo);
        seen.add(r.id);
        return r;
      });
      ensureIds(m);
      s.cvs.forEach((r) => { if (!r.reviewed) r.reviewed = allIds(m); }); // no marker: nothing counts as new
      return m;
    }
    // a single resume: it becomes the master; its presentation settings, when not the defaults, become one CV. A file
    // that names no language leaves the master's language unset ('': the master view asks for it); none is guessed.
    const master = Object.assign(M.defaults(), { locale: stated });
    for (const [k, v] of Object.entries(s)) if (!SETTING_KEYS.includes(k)) master[k] = v; // unknown keys are kept
    master.cvs = [];
    m.meta.polyglotcv = master;
    ensureIds(m);
    const def = SETTING_DEFAULTS();
    const differs = SETTING_KEYS.some((k) => k !== 'locale' && s[k] != null && !same(s[k], def[k]));
    if (differs) {
      const id = createCV(m, { layout: s.layout || 'default', locale: master.locale });
      const cv = findCV(m, id);
      SETTING_KEYS.forEach((k) => { if (s[k] != null) cv.settings[k] = U.deepCopy(s[k]); });
      cv.createdFrom = 'import';
      const app = U.isObj(m.basics.application) ? m.basics.application : {};
      // application text belongs to this one application: moved from the master into the CV (master-scope keys such as
      // citizenship and the sensitive disclosures stay in the master)
      APPLICATION_KEYS.forEach((k) => { if (k in app) { cv.application[k] = app[k]; delete app[k]; } });
      if (U.isObj(m.basics.application) && !Object.keys(app).length) delete m.basics.application;
      SENSITIVE.forEach((k) => { if (!U.isBlank(app[k])) cv.include[k] = true; }); // the old file printed it
    }
    return m;
  }

  /** Renames key `from` to `to` keeping its position (so a backup reads back key for key). */
  const renameKey = (o, from, to) => { const kv = Object.entries(o); kv.forEach(([k]) => delete o[k]); kv.forEach(([k, v]) => { o[k === from ? to : k] = v; }); };
  /** The whole doc (all CVs, translations) as pretty JSON, marked as a backup. Valid JSON Resume 1.0.0 like every export,
   * and exactly lossless: migrate() undoes both fixes it needs (PCV.model.isFullDate / needsScheme, as in forExport): a date known only to the
   * year or month travels in certificates[].partialDate (renamed in place), and a scheme-less web address gets https://,
   * its JSON Pointer listed in meta.polyglotcv.backupSchemeAdded so the prefix is removed again on reading. */
  function backup(doc) {
    const copy = U.deepCopy(doc);
    (copy.certificates || []).forEach((c) => { if (U.isObj(c) && c.date && !c.partialDate && !M.isFullDate(c.date)) renameKey(c, 'date', 'partialDate'); });
    const added = [], esc = (k) => String(k).replace(/~/g, '~0').replace(/\//g, '~1');
    const absolute = (o, ptr) => {
      if (Array.isArray(o)) { o.forEach((v, i) => absolute(v, ptr + '/' + i)); return; }
      if (!U.isObj(o)) return;
      for (const [k, v] of Object.entries(o)) {
        if (M.needsScheme(k, v)) { o[k] = 'https://' + v; added.push(ptr + '/' + esc(k)); }
        else absolute(v, ptr + '/' + esc(k));
      }
    };
    M.ARRAYS.concat('basics').forEach((k) => absolute(copy[k], '/' + k));
    copy.meta = U.isObj(copy.meta) ? copy.meta : {};
    copy.meta.polyglotcv = Object.assign({}, copy.meta.polyglotcv, { backup: SCHEMA_VERSION }, added.length ? { backupSchemeAdded: added } : {});
    return JSON.stringify(copy, null, 2) + '\n';
  }
  function isBackup(json) {
    let o = json;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return false; } }
    return U.isObj(o) && U.isObj(o.meta) && U.isObj(o.meta.polyglotcv) && typeof o.meta.polyglotcv.backup === 'number';
  }

  /* ---------- editing lists: entries and list items, ids kept in step ---------- */
  const SECTIONS = M.ARRAYS.concat('profiles');
  /** The entries of a section ('profiles' = basics.profiles), made when missing. */
  const listOf = (doc, sec) => {
    if (sec !== 'profiles') return Array.isArray(doc[sec]) ? doc[sec] : (doc[sec] = []);
    doc.basics = U.isObj(doc.basics) ? doc.basics : {};
    return Array.isArray(doc.basics.profiles) ? doc.basics.profiles : (doc.basics.profiles = []);
  };
  const clampAt = (i, n) => (Number.isInteger(i) ? Math.max(0, Math.min(i, n)) : n);
  const entryOfDoc = (doc, sec, id) => listOf(doc, sec).find((e) => U.isObj(e) && e.id === id) || null;
  /** Adds `entry` to a section at `index` (default: the end); returns its new id. */
  function addEntry(doc, sec, entry, index) {
    const list = listOf(doc, sec), e = U.isObj(entry) ? entry : {};
    delete e.id;
    list.splice(clampAt(index, list.length), 0, e);
    ensureIds(doc);
    return e.id;
  }
  /** Removes the entry `id`; false when there is none. CVs that tailor it simply stop finding it (ids are never reused). */
  function removeEntry(doc, sec, id) {
    const list = listOf(doc, sec), i = list.findIndex((e) => U.isObj(e) && e.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }
  /** Moves the entry `id` to position `to` (clamped). */
  function moveEntry(doc, sec, id, to) {
    const list = listOf(doc, sec), i = list.findIndex((e) => U.isObj(e) && e.id === id);
    if (i < 0) return false;
    const [e] = list.splice(i, 1);
    list.splice(clampAt(to, list.length), 0, e);
    return true;
  }
  /** The strings of list `name` (highlights, keywords, courses, roles) of an entry and their ids, made when missing. */
  function itemsOf(doc, sec, entryId, name) {
    const e = entryOfDoc(doc, sec, entryId);
    if (!e || !LISTS.includes(name)) return null;
    if (!Array.isArray(e[name])) e[name] = [];
    if (!U.isObj(e._ids) || !Array.isArray(e._ids[name]) || e._ids[name].length !== e[name].length) ensureIds(doc);
    return { e, texts: e[name], ids: e._ids[name] };
  }
  /** Inserts `text` at `index` (default: the end) of an entry's list; returns the item's new id (null: no such entry). */
  function addItem(doc, sec, entryId, name, text, index) {
    const l = itemsOf(doc, sec, entryId, name);
    if (!l) return null;
    const i = clampAt(index, l.texts.length);
    l.texts.splice(i, 0, text == null ? '' : String(text));
    l.ids.splice(i, 0, null); // ensureIds gives the new item a new id
    ensureIds(doc);
    return l.e._ids[name][i];
  }
  function removeItem(doc, sec, entryId, name, itemId) {
    const l = itemsOf(doc, sec, entryId, name), i = l ? l.ids.indexOf(itemId) : -1;
    if (i < 0) return false;
    l.texts.splice(i, 1); l.ids.splice(i, 1);
    return true;
  }
  function moveItem(doc, sec, entryId, name, itemId, to) {
    const l = itemsOf(doc, sec, entryId, name), i = l ? l.ids.indexOf(itemId) : -1;
    if (i < 0) return false;
    const [t] = l.texts.splice(i, 1), [id] = l.ids.splice(i, 1), j = clampAt(to, l.texts.length);
    l.texts.splice(j, 0, t); l.ids.splice(j, 0, id);
    return true;
  }
  function setItemText(doc, sec, entryId, name, itemId, text) {
    const l = itemsOf(doc, sec, entryId, name), i = l ? l.ids.indexOf(itemId) : -1;
    if (i < 0) return false;
    l.texts[i] = String(text == null ? '' : text);
    return true;
  }
  /** Replaces the whole list with `texts` (a list edited as one text, e.g. comma-separated keywords). An unchanged text
   * keeps its id wherever it moved; the remaining texts take the remaining ids in order (an edited item stays itself);
   * extra texts get new ids. */
  function setItems(doc, sec, entryId, name, texts) {
    const l = itemsOf(doc, sec, entryId, name);
    if (!l) return false;
    const next = (Array.isArray(texts) ? texts : []).map(String), used = new Set(), ids = new Array(next.length).fill(null);
    next.forEach((t, j) => { const i = l.texts.findIndex((x, k) => x === t && !used.has(k)); if (i >= 0) { used.add(i); ids[j] = l.ids[i]; } });
    const rest = l.ids.filter((_, k) => !used.has(k));
    ids.forEach((id, j) => { if (id == null && rest.length) ids[j] = rest.shift(); });
    l.texts.splice(0, l.texts.length, ...next); l.ids.splice(0, l.ids.length, ...ids);
    ensureIds(doc);
    return true;
  }

  /* ---------- importing a file into an existing doc ---------- */
  /** JSON with sorted keys: equal content, equal text. */
  const canon = (v) => JSON.stringify(v, (k, x) => (U.isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
  /** An entry's content, ids aside and written as every export writes it (empty fields dropped, partial dates, https://
   * on scheme-less addresses), so an entry read back from an exported file matches the master entry it was made from. */
  function content(sec, e) {
    const c = U.deepCopy(e);
    delete c.id; delete c._ids;
    const x = M.forExport(sec === 'profiles' ? { basics: { profiles: [c] } } : { [sec]: [c] });
    return canon(sec === 'profiles' ? x.basics && x.basics.profiles && x.basics.profiles[0] : x[sec] && x[sec][0]);
  }
  /** Map: entry of `list` → an entry of `pool` with the same content (each pool entry used once). */
  function twins(sec, list, pool) {
    const free = pool.filter(U.isObj).map((e) => [content(sec, e), e]), out = new Map();
    list.filter(U.isObj).forEach((e) => {
      const k = content(sec, e), i = free.findIndex(([c]) => c === k);
      if (i >= 0) { out.set(e, free[i][1]); free.splice(i, 1); }
    });
    return out;
  }
  /** What names an entry: its organisation / institution / name / title and its start date ('' when it has none). */
  const identity = (e) => {
    const who = ['name', 'institution', 'organization', 'title', 'language', 'network'].map((k) => e[k]).find((v) => typeof v === 'string' && v.trim());
    return who ? who.trim().toLowerCase() + '|' + (e.startDate || e.date || e.releaseDate || '') : '';
  };
  /** Pairs each new entry (`list`) with the old entry (`pool`) it continues and gives it the old id, so the CVs' tailoring
   * and the translations of an edited entry are kept and reported stale ("to review") instead of being orphaned. Pairs
   * entries with the same content first, then those with the same identity (when only one of each side has it), then the
   * rest by position. List items keep their old ids the same way: same text first, then by position. Unpaired entries
   * stay new. */
  function carryIds(sec, list, pool) {
    const mine = list.filter(U.isObj), olds = pool.filter(U.isObj), pairs = twins(sec, mine, olds);
    const left = () => [mine.filter((e) => !pairs.has(e)), olds.filter((o) => ![...pairs.values()].includes(o))];
    let [a, b] = left();
    a.forEach((e) => {
      const k = identity(e);
      if (!k || a.filter((x) => identity(x) === k).length !== 1) return;
      const same = b.filter((o) => identity(o) === k);
      if (same.length === 1) pairs.set(e, same[0]);
    });
    [a, b] = left();
    a.forEach((e, i) => { if (b[i]) pairs.set(e, b[i]); });
    pairs.forEach((o, e) => { e.id = o.id; carryItems(e, o); });
  }
  /** Entry `e` continues the old entry `o`: its list items take the old items' ids, same text first, then by position. */
  function carryItems(e, o) {
    const ids = {};
    for (const name of LISTS) {
      const now = e[name], was = o[name], wasIds = U.isObj(o._ids) && o._ids[name];
      if (!Array.isArray(now) || !Array.isArray(was) || !Array.isArray(wasIds)) continue;
      const free = was.map((t, k) => ({ t, id: wasIds[k] })), out = now.map(() => undefined);
      now.forEach((t, k) => { const j = free.findIndex((x) => x.t === t); if (j >= 0) { out[k] = free[j].id; free.splice(j, 1); } });
      out.forEach((id, k) => { if (id === undefined && free.length) out[k] = free.shift().id; });
      ids[name] = out;
    }
    if (Object.keys(ids).length) e._ids = ids; else delete e._ids; // ensureIds fills the gaps
  }
  /** The file as an object, with the doc's language when it names none (a language is never guessed). */
  function withLocale(file, doc) {
    let f = file;
    if (typeof f === 'string') { try { f = JSON.parse(f); } catch (e) { f = null; } }
    f = U.isObj(f) ? U.deepCopy(f) : {};
    const s = U.isObj(f.meta) && U.isObj(f.meta.polyglotcv) ? f.meta.polyglotcv : null;
    const dl = docMeta(U.deepCopy(doc)).locale;
    if (!(s && s.locale) && dl) {
      f.meta = U.isObj(f.meta) ? f.meta : {};
      f.meta.polyglotcv = Object.assign(s || {}, { locale: dl });
    }
    return f;
  }
  const isDoc = (f) => isBackup(f) || (U.isObj(f.meta) && U.isObj(f.meta.polyglotcv) && Array.isArray(f.meta.polyglotcv.cvs));
  /** What makes two CVs print the same: settings, application text, include switches, primary name. */
  const setup = (c) => { const r = cvRecord(c); return canon([r.settings, r.application, r.include, r.primaryName]); };

  /** "Use as master (keep my CVs)": the file (a JSON Resume, an export of a CV, or a doc) becomes the master. Kept from
   * `doc`: its CVs, its translations and name splits (unless the file has its own) and the ids of the entries the file's
   * entries continue (carryIds), so the CVs' tailoring and the translations still apply — where the text changed, they are
   * reported stale for review. A CV the file brings (its presentation settings) is added unless one with the same setup
   * is already there. Returns { doc, cvId: that CV or null }; `doc` itself is not changed. */
  function useAsMaster(doc, file) {
    const f = withLocale(file, doc);
    const next = migrate(f), old = migrate(doc);
    if (!isDoc(f)) { // a plain file has no ids of its own: its entries take the ones the CVs know (see carryIds)
      SECTIONS.forEach((sec) => carryIds(sec, listOf(next, sec), listOf(old, sec)));
      ensureIds(next);
    }
    const ns = next.meta.polyglotcv, os = old.meta.polyglotcv;
    for (const k of ['i18n', 'nameSplit']) if (!(U.isObj(ns[k]) && Object.keys(ns[k]).length) && U.isObj(os[k])) ns[k] = os[k];
    const theirs = ns.cvs;
    ns.cvs = os.cvs;
    let cvId = null;
    theirs.forEach((c) => {
      const same = ns.cvs.find((k) => setup(k) === setup(c));
      if (same) { cvId = cvId || same.id; return; }
      if (findCV(next, c.id)) c.id = newCvId(next);
      ns.cvs.push(c);
      cvId = cvId || c.id;
    });
    return { doc: next, cvId };
  }

  /** The master's content (basics, sections, any other top-level key) becomes `model`'s, in place; for agents
   * (set_model, apply_patch, import_resume). Kept: the master's settings (section order, accent, language… — `settings`
   * replaces them, `locale` sets only the language), its CVs, translations and name splits, and `doc.meta` (`meta`
   * replaces its other keys). Entries keep their ids where `model` names an id the master has (their items are paired
   * again by text, as carryIds does); the others are paired like "Use as master" (carryIds), so CVs' tailoring and
   * translations follow the entries. Nothing is rewritten (no https:// added). With `keepPrivate` (set_model), the
   * fields the master's own view leaves out (keepPrivateFields: sensitive disclosures, application text, ◇ fields, a
   * hidden photo, the parts of a city-and-country address…) that `model` omits entirely are kept: a model read from the privacy-stripped view does not
   * delete them (an explicitly empty value still does). Mutates and returns `doc`. */
  function setMasterContent(doc, model, { settings, locale, meta, keepPrivate } = {}) {
    const src = U.isObj(model) ? U.deepCopy(model) : {};
    const old = U.deepCopy(doc), ms = docMeta(doc);
    if (U.isObj(settings)) {
      const own = Object.fromEntries(DOC_KEYS.filter((k) => k in ms).map((k) => [k, ms[k]]));
      const next = U.deepCopy(settings);
      DOC_KEYS.forEach((k) => delete next[k]);
      doc.meta.polyglotcv = Object.assign(next, own);
    }
    if (typeof locale === 'string' && locale.trim()) doc.meta.polyglotcv.locale = locale.trim();
    if (U.isObj(meta)) doc.meta = Object.assign(U.deepCopy(meta), { polyglotcv: doc.meta.polyglotcv });
    for (const k of Object.keys(doc)) if (k !== 'meta') delete doc[k];
    for (const [k, v] of Object.entries(src)) if (k !== 'meta') doc[k] = v;
    const n = M.normalize(doc);
    for (const k of Object.keys(doc)) delete doc[k];
    Object.assign(doc, n);
    SECTIONS.forEach((sec) => {
      const olds = listOf(old, sec).filter(U.isObj), byId = new Map(olds.map((o) => [o.id, o])), used = new Set(), rest = [];
      listOf(doc, sec).filter(U.isObj).forEach((e) => {
        const o = byId.get(e.id);
        if (o && !used.has(o)) { used.add(o); carryItems(e, o); } else { delete e.id; delete e._ids; rest.push(e); }
      });
      carryIds(sec, rest, olds.filter((o) => !used.has(o)));
    });
    if (keepPrivate) keepPrivateFields(doc, old);
    return ensureIds(doc);
  }
  /** Paths (key lists) of the fields of object `raw` that object `view` lacks, at any depth (lists are not entered). */
  function stripped(raw, view, path = [], out = []) {
    if (!U.isObj(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if (k === 'id' || k === '_ids') continue;
      if (!U.isObj(view) || !(k in view)) out.push(path.concat(k));
      else if (U.isObj(v)) stripped(v, view[k], path.concat(k), out);
    }
    return out;
  }
  /** Copies back into `to` what the master's own view (materialize without raw: privacy rules, ◇ fields its layout does
   * not print, a hidden photo, a city-and-country address, any later strip rule) leaves out of the old master `from`,
   * where `to` lacks the key entirely. The fields are found by comparing `from` as stored with that view, so a model
   * read from the view keeps them. basics as a whole; section entries matched by id. */
  function keepPrivateFields(to, from) {
    const raw = masterAsStored(from, { ids: true }), view = materialize(from, null, { ids: true });
    const copy = (t, f, path) => {
      let a = t, b = f;
      for (const k of path.slice(0, -1)) {
        if (!U.isObj(b) || !U.isObj(b[k])) return;
        if (a[k] === undefined) a[k] = {};
        if (!U.isObj(a[k])) return;
        a = a[k]; b = b[k];
      }
      const last = path[path.length - 1];
      if (U.isObj(b) && last in b && !(last in a)) a[last] = U.deepCopy(b[last]);
    };
    const prune = (t, path) => { // parents made for nothing are removed again
      for (let n = path.length - 1; n > 0; n--) {
        const o = path.slice(0, n - 1).reduce((x, k) => (U.isObj(x) ? x[k] : undefined), t), k = path[n - 1];
        if (U.isObj(o) && U.isObj(o[k]) && !Object.keys(o[k]).length) delete o[k];
      }
    };
    const restore = (t, f, v) => stripped(f, v).forEach((path) => {
      const had = path.length > 1 && t[path[0]] !== undefined;
      copy(t, f, path);
      if (!had) prune(t, path);
    });
    if (!U.isObj(to.basics)) to.basics = {};
    restore(to.basics, raw.basics, view.basics);
    SECTIONS.forEach((sec) => {
      const olds = new Map(listOf(raw, sec).filter(U.isObj).map((o) => [o.id, o]));
      const seen = new Map(listOf(view, sec).filter(U.isObj).map((o) => [o.id, o]));
      listOf(to, sec).filter(U.isObj).forEach((e) => { if (olds.has(e.id)) restore(e, olds.get(e.id), seen.get(e.id)); });
    });
  }
  /** The master as stored, for agents (get_model { master: true }) and editMaster: every field kept (sensitive disclosures,
   * application text, ◇ fields, web addresses as typed), entries in the master's own order with every entry (none
   * hidden), meta.polyglotcv = the master's settings without CVs, translations or name splits. Ids only with
   * { ids: true }. Never export it: it is private data. */
  function masterAsStored(doc, { ids } = {}) {
    const m = U.deepCopy(doc), s = docMeta(m);
    DOC_KEYS.forEach((k) => delete s[k]);
    if (!ids) stripIds(m);
    return m;
  }
  /** Edits the master as stored (ids kept, settings without CVs or translations) with fn(copy) → the new master, then
   * applies it with setMasterContent; fn may throw, and then nothing changes. Returns `doc`. */
  function editMaster(doc, fn) {
    const base = masterAsStored(doc, { ids: true }), s = base.meta.polyglotcv;
    const out = fn(base);
    if (!U.isObj(out)) throw new Error('The master must be a JSON object.');
    const om = U.isObj(out.meta) ? out.meta : {};
    return setMasterContent(doc, out, { settings: U.isObj(om.polyglotcv) ? om.polyglotcv : s, meta: om });
  }

  /** "Add as a new CV": a new CV that prints what the file holds, on top of the master. Entries with the same content as a
   * master entry are that entry; the others are added to the master (so the other CVs are asked about them); master
   * entries the file lacks are hidden in the new CV; its order is the file's. Personal fields that differ become this
   * CV's overrides (master unchanged); the file's presentation settings and application text become the CV's. Changes
   * `doc`; returns the new CV's id. */
  function addAsCV(doc, file, { title } = {}) {
    const src = migrate(withLocale(file, doc));
    const from = cvList(src)[0] || null;
    const picked = SECTIONS.map((sec) => {
      const mine = listOf(doc, sec), theirs = listOf(src, sec).filter(U.isObj), same = twins(sec, theirs, mine);
      return [sec, theirs.map((e) => {
        if (same.has(e)) return same.get(e);
        const c = U.deepCopy(e);
        delete c.id; delete c._ids;
        mine.push(c);
        return c;
      })];
    });
    ensureIds(doc);
    const loc = docMeta(src).locale;
    const id = createCV(doc, { layout: from ? from.settings.layout : 'default', locale: loc, applyingTo: from && from.applyingTo, title });
    const cv = findCV(doc, id);
    cv.createdFrom = 'import';
    const app = U.isObj(src.basics.application) ? src.basics.application : {};
    if (from) ['settings', 'application', 'include'].forEach((k) => { cv[k] = U.deepCopy(from[k]); });
    else {
      APPLICATION_KEYS.forEach((k) => { if (k in app) cv.application[k] = U.deepCopy(app[k]); });
      SENSITIVE.forEach((k) => { if (!U.isBlank(app[k])) cv.include[k] = true; });
    }
    picked.forEach(([sec, list]) => {
      listOf(doc, sec).forEach((e) => { if (U.isObj(e) && !list.includes(e)) cv.show[e.id] = false; });
      if (list.length) cv.order[sec] = list.map((e) => e.id);
    });
    // personal fields: where the file differs from the master (as printed), an override for this CV only
    const norm = (k, v) => (U.isBlank(v) ? '' : canon(M.needsScheme(k, v) ? 'https://' + v : v));
    const made = []; // parent objects made so that an override can name a field the master never had
    const parents = (path) => {
      let cur = doc;
      for (const k of path.split('.').slice(0, -1)) {
        if (cur[k] === undefined) { cur[k] = {}; made.push([cur, k]); }
        cur = cur[k];
        if (!U.isObj(cur)) return;
      }
    };
    const walk = (mine, theirs, path) => {
      for (const k of new Set(Object.keys(mine).concat(Object.keys(theirs)))) {
        if (path === 'basics' && k === 'profiles') continue;
        if (path === 'basics.application' && APPLICATION_KEYS.includes(k)) continue;
        const a = mine[k], b = theirs[k], p = path + '.' + k;
        if ((U.isObj(a) || a === undefined) && (U.isObj(b) || b === undefined) && (U.isObj(a) || U.isObj(b))) walk(a || {}, b || {}, p);
        else if (norm(k, a) !== norm(k, b)) {
          parents(p);
          setOverride(doc, id, p, b === undefined ? '' : U.deepCopy(b));
        }
      }
    };
    walk(materialize(doc, null, { raw: true }).basics, src.basics, 'basics');
    made.reverse().forEach(([o, k]) => { if (U.isObj(o[k]) && !Object.keys(o[k]).length) delete o[k]; }); // the master stays as it was
    return id;
  }

  const store = (s) => s || (typeof localStorage !== 'undefined' ? localStorage : null);
  /** The stored document's save stamp, kept in it as meta.polyglotcv.stored (storage only: load() removes it, so the
   *  document in memory, backups and exports never carry it): { rev: the revision, counted up by every save; by: the tab
   *  that wrote it; at: when }. Two tabs compare it to tell whether another tab saved since they last read or wrote. */
  const parseStored = (raw) => { try { return JSON.parse(raw); } catch (e) { return null; } };
  let memo = { raw: null, stamp: null }; // the stamp of the stored text last read or written: parsed once per text
  function stampOf(storage) {
    const raw = store(storage) && store(storage).getItem(STORAGE_KEY);
    if (!raw) return null;
    if (raw === memo.raw) return Object.assign({}, memo.stamp);
    const x = parseStored(raw), st = x && U.isObj(x.meta) && U.isObj(x.meta.polyglotcv) ? x.meta.polyglotcv.stored : null;
    const stamp = U.isObj(st) && Number.isInteger(st.rev) ? { rev: st.rev, by: String(st.by || ''), at: String(st.at || '') } : { rev: 0, by: '', at: '' };
    memo = { raw, stamp };
    return Object.assign({}, stamp);
  }
  /** Can the stored text be read as JSON? (Nothing stored counts as readable.) */
  const readable = (raw) => raw == null || parseStored(raw) !== null;
  /** Is a document stored at all? */
  const hasStored = (storage) => !!(store(storage) && store(storage).getItem(STORAGE_KEY));
  /** The same save: the same revision written by the same tab (or nothing stored for both). */
  const sameStamp = (a, b) => (!a || !b ? !a && !b : a.rev === b.rev && a.by === b.by);
  /** Stored doc (polyglotcv:v2), else the English sample. Old polyglotcv:v1 data is ignored (owner decision). */
  function load(storage) {
    try {
      const raw = store(storage) && store(storage).getItem(STORAGE_KEY);
      if (raw) return migrate(JSON.parse(raw)); // (migrate drops the save stamp)
    } catch (e) { /* unreadable: start from the sample */ }
    return migrate(M.sample('en'));
  }
  /** Writes the document; with `stamp` ({ rev, by }) it carries that stamp (and the time), which is returned. */
  function save(doc, storage, stamp) {
    if (!stamp) { store(storage).setItem(STORAGE_KEY, JSON.stringify(doc)); return null; }
    const st = { rev: stamp.rev, by: String(stamp.by || ''), at: new Date().toISOString() };
    const meta = Object.assign({}, doc.meta, { polyglotcv: Object.assign({}, doc.meta && doc.meta.polyglotcv, { stored: st }) });
    const raw = JSON.stringify(Object.assign({}, doc, { meta }));
    store(storage).setItem(STORAGE_KEY, raw);
    memo = { raw, stamp: Object.assign({}, st) };
    return st;
  }

  PCV.cvs = { SCHEMA_VERSION, STORAGE_KEY, SENSITIVE, APPLICATION_KEYS, ensureIds, migrate, createCV, duplicateCV, renameCV, deleteCV,
    readPath, setText, getText, translatable, cvLanguage, tailorable, untranslated, staleTranslations, setOverride, clearOverride, staleOverrides, resolveStale, setShown, setOrder, orderIn, moveInCV, pendingNew, reviewCount,
    materialize, backup, isBackup, useAsMaster, addAsCV, setMasterContent, editMaster, masterAsStored, defaultTitle, load, save, stampOf, hasStored, sameStamp, readable,
    addEntry, removeEntry, moveEntry, addItem, removeItem, moveItem, setItemText, setItems };
})();
