/* Field registry: every field of the form, in the order a CV prints, with where it lives and who prints it. Data plus a few
 * small pure functions (no DOM). Classic script; no dependencies. The form renderer, tailoring and js/cvs.js are built on it.
 *
 * A field: { key, group, label, type, scope, layouts?, translatable?, sensitive?, advanced?, collapsed?, placeholder?, hint?,
 *            wide?, rows?, options?, parts? }
 *   key         path from the document root of the JSON Resume ("basics.nameReading", "basics.location.city",
 *               "work.department"), "basics.application.X" for application data, "settings.X" for a CV's settings and
 *               "include.X" for its sensitive-data switches. Fields with `parts` (an address, a supervisor, a disability
 *               entry, the profiles list) are one key whose parts ({ key, label, type, ... }) are sub-paths of it.
 *   group       'you' | 'contact' | 'where' | 'personal' | 'sensitive' | 'summary' | 'section:<name>' | 'thiscv' (= GROUPS)
 *   scope       'master' (the person's data), 'application' (text written for one application; lives in the derived CV),
 *               'cv' (a derived CV's own settings)
 *   layouts     ◇: the layouts that print the field. Absent = every layout. Used by PCV.cvs to leave a field out of a CV
 *               whose layout does not print it, and by forGroup to hide it while it is empty.
 *   translatable  may carry text in several languages (people, organisations, dates, codes and URLs never do).
 *   sensitive   only printed by a CV whose include switch is on.
 *   advanced    shown under "more" in its group.
 *   label, placeholder, hint, options' labels   the words, in the UI language (getters reading js/i18n/ui-<lang>.js, below):
 *   placeholder the expected form, with a fictitious example (in an empty text control).
 *   hint        what the field is for, where it prints, what is optional (behind an (i) button next to the label).
 *   layoutHints the layouts with a hint of their own for the field (field.<key>.hint.<layout>), shown in a CV of that
 *               layout instead of the general hint (hintFor), where advice differs by form (a 履歴書 expects a photo).
 * Every field and every part has a placeholder, a hint or both. */
(function () {
  'use strict';
  const PCV = (window.PCV = window.PCV || {});

  const JPR = 'jp-rirekisho', JPS = 'jp-shokumu', KR = 'kr-standard', USF = 'us-federal', DE = 'de-lebenslauf';
  /** Group ids in print order; every section of the form follows (see SECTION_ORDER). */
  const SECTION_ORDER = ['work', 'education', 'skills', 'languages', 'certificates', 'projects', 'awards', 'publications', 'volunteer',
    'interests', 'references'];
  const GROUPS = ['you', 'contact', 'where', 'personal', 'sensitive', 'summary'].concat(SECTION_ORDER.map((s) => 'section:' + s), ['thiscv']);

  const list = [];
  const add = (group, scope, key, type, extra) => list.push(Object.assign({ key, group, type: type || 'text', scope }, extra));
  const yn = ['', 'yes', 'no'];

  /* 1. You */
  const you = (k, t, e) => add('you', 'master', 'basics.' + k, t, e);
  you('name', 'text', { wide: true });
  you('nameParts', 'nameparts', { wide: true });
  you('nameReading', 'text', { wide: true, layouts: [JPR] });
  you('altName', 'text', { wide: true });
  you('pronouns');
  you('label', 'text', { wide: true, translatable: true });
  /* Application text: written for one application, so it lives in the derived CV (scope 'application'); badged "This CV only". */
  const app = (g, k, t, e) => add(g, 'application', 'basics.application.' + k, t, e);
  app('you', 'position', 'text', { layouts: [JPS, KR, USF] });
  app('you', 'announcementNumber', 'text', { layouts: [USF] });
  app('you', 'applicantType', 'select', { layouts: [KR], options: ['', 'new', 'experienced'] });
  you('image', 'photo', { wide: true, layouts: ['default', DE, JPR], layoutHints: [JPR, JPS, DE, KR, USF] });
  add('you', 'cv', 'settings.showPhoto', 'check', { layouts: ['default', DE, JPR] });
  /* 2. Contact */
  const contact = (k, t, e) => add('contact', 'master', 'basics.' + k, t, e);
  contact('email', 'email');
  contact('phone', 'tel');
  contact('url', 'url');
  add('contact', 'master', 'basics.profiles', 'list', { wide: true, parts: [
    { key: 'network', type: 'text' }, { key: 'username', type: 'text' }, { key: 'url', type: 'url', wide: true }] });
  /* 3. Where you live */
  const where = (k, t, e) => add('where', 'master', 'basics.location.' + k, t, e);
  where('countryCode', 'country', { wide: true });
  where('address', 'textarea', { wide: true, rows: 2 });
  where('postalCode'); where('city'); where('region');
  where('addressReading', 'text', { wide: true, layouts: [JPR] });
  add('where', 'master', 'basics.contactAddress', 'parts', { wide: true, layouts: [JPR], parts: [
      { key: 'postalCode', type: 'text' }, { key: 'phone', type: 'tel' },
      { key: 'address', type: 'textarea', wide: true, rows: 2 },
      { key: 'addressReading', type: 'text', wide: true }, { key: 'email', type: 'email' }] });
  /* 4. Personal details */
  const personal = (k, t, e) => add('personal', 'master', 'basics.' + k, t, Object.assign({ collapsed: true }, e));
  personal('birthDate', 'text');
  personal('nationalities', 'tags');
  personal('gender', 'text', { layouts: [JPR] });
  personal('application.citizenship', 'text', { layouts: [USF] });
  personal('application.federalStatus', 'text', { wide: true, layouts: [USF] });
  /* 5. Sensitive disclosures: master data, printed only by a CV whose include switch is on */
  const sens = (k, t, e) => add('sensitive', 'master', 'basics.application.' + k, t, Object.assign({ sensitive: true, collapsed: true }, e));
  sens('veteransPreference', 'text', { layouts: [USF] });
  sens('veteranNumber', 'text', { layouts: [KR] });
  sens('disability', 'parts', { layouts: [KR], parts: [
    { key: 'type', type: 'text' },
    { key: 'degree', type: 'text' }, { key: 'number', type: 'text' }] });
  sens('lowIncome', 'select', { layouts: [KR], options: ['', 'basicLivelihood', 'singleParent'] });
  /* 6. Summary */
  add('summary', 'master', 'basics.summary', 'textarea', { wide: true, translatable: true });
  app('summary', 'motivation', 'textarea', { wide: true, layouts: [JPR, KR] });
  app('summary', 'selfPR', 'textarea', { wide: true, layouts: [JPR, JPS] });
  app('summary', 'requests', 'textarea', { wide: true, rows: 2, layouts: [JPR] });
  app('summary', 'expertise', 'textarea', { wide: true, layouts: [KR] });
  app('summary', 'resourcefulness', 'textarea', { wide: true, layouts: [KR] });
  app('summary', 'challenge', 'textarea', { wide: true, layouts: [KR] });
  app('summary', 'collaboration', 'textarea', { wide: true, layouts: [KR] });

  /* 7. Sections */
  const sec = (s, k, t, e) => add('section:' + s, 'master', s + '.' + k, t, e);
  sec('work', 'position', 'text', { translatable: true });
  sec('work', 'name');
  sec('work', 'department', 'text', { layouts: [DE, JPR, JPS, KR, USF] });
  sec('work', 'startDate', 'date');
  sec('work', 'startNote', 'text', { layouts: [JPR] });
  sec('work', 'endDate', 'date');
  sec('work', 'endNote', 'text', { layouts: [JPR, JPS] });
  sec('work', 'location');
  sec('work', 'url', 'url');
  sec('work', 'description', 'text', { wide: true, translatable: true });
  sec('work', 'summary', 'textarea', { wide: true, translatable: true });
  sec('work', 'highlights', 'lines', { wide: true, translatable: true });
  sec('work', 'employmentType', 'text', { layouts: [JPS, USF] });
  sec('work', 'hoursPerWeek', 'number', { layouts: [USF] });
  sec('work', 'payGrade', 'text', { layouts: [USF] });
  sec('work', 'salary', 'text', { layouts: [USF] });
  sec('work', 'supervisor', 'parts', { layouts: [USF], parts: [
    { key: 'name', type: 'text' }, { key: 'phone', type: 'tel' },
    { key: 'mayContact', type: 'select', options: yn }] });
  sec('work', 'category', 'text', { layouts: [JPS], advanced: true });
  sec('work', 'occupationCode', 'text', { wide: true, advanced: true });

  sec('education', 'institution');
  sec('education', 'level', 'select', { layouts: [KR], wide: true, options: ['', 'secondary', 'shortCycle', 'bachelor', 'master', 'doctorate', 'nonFormal'] });
  sec('education', 'studyType', 'text', { translatable: true });
  sec('education', 'area', 'text', { translatable: true });
  sec('education', 'startDate', 'date');
  sec('education', 'endDate', 'date');
  sec('education', 'status', 'select', { options: ['', 'completed', 'expected', 'withdrawn', 'enrolled', 'coursework'] });
  sec('education', 'location');
  sec('education', 'credits', 'text', { layouts: [KR, USF] });
  sec('education', 'score');
  sec('education', 'courses', 'lines', { wide: true });
  sec('education', 'summary', 'textarea', { wide: true, translatable: true });
  sec('education', 'url', 'url', { wide: true });

  sec('skills', 'name'); sec('skills', 'level'); sec('skills', 'keywords', 'tags', { wide: true });

  sec('languages', 'language'); sec('languages', 'code');
  sec('languages', 'native', 'check'); sec('languages', 'fluency');
  sec('languages', 'cefr', 'cefr', { wide: true });

  sec('certificates', 'name'); sec('certificates', 'issuer');
  sec('certificates', 'number', 'text', { layouts: [DE, KR, USF] });
  sec('certificates', 'date', 'date'); sec('certificates', 'url', 'url');

  sec('projects', 'name'); sec('projects', 'entity'); sec('projects', 'roles', 'tags');
  sec('projects', 'url', 'url'); sec('projects', 'startDate', 'date'); sec('projects', 'endDate', 'date');
  sec('projects', 'description', 'textarea', { wide: true, translatable: true });
  sec('projects', 'highlights', 'lines', { wide: true, translatable: true });
  sec('projects', 'keywords', 'tags', { wide: true });

  sec('awards', 'title'); sec('awards', 'awarder'); sec('awards', 'date', 'date');
  sec('awards', 'summary', 'textarea', { wide: true, translatable: true });

  sec('publications', 'name', 'text', { wide: true }); sec('publications', 'publisher');
  sec('publications', 'releaseDate', 'date'); sec('publications', 'url', 'url', { wide: true });
  sec('publications', 'summary', 'textarea', { wide: true, translatable: true });

  sec('volunteer', 'position', 'text', { translatable: true }); sec('volunteer', 'organization');
  sec('volunteer', 'url', 'url'); sec('volunteer', 'startDate', 'date'); sec('volunteer', 'endDate', 'date');
  sec('volunteer', 'summary', 'textarea', { wide: true, translatable: true });
  sec('volunteer', 'highlights', 'lines', { wide: true, translatable: true });

  sec('interests', 'name'); sec('interests', 'keywords', 'tags');
  sec('references', 'name'); sec('references', 'reference', 'textarea', { wide: true });

  /* This CV's own settings (derived CVs only) and its include switches for sensitive data. */
  const cv = (k, t, e) => add('thiscv', 'cv', 'settings.' + k, t, e);
  cv('layout', 'select'); cv('locale', 'text');
  cv('documentDate', 'text', { layouts: [JPR, JPS, KR, DE] });
  cv('calendar', 'select', { layouts: [JPR, JPS], options: ['gregorian', 'japanese'] });
  cv('jpOrder', 'select', { layouts: [JPS], options: ['chronological', 'reverse', 'career'] });
  cv('blind', 'check', { layouts: [KR] });
  cv('signature', 'check', { layouts: [DE] });
  cv('signaturePlace', 'text', { layouts: [DE] });
  cv('paper', 'select', { layouts: ['default'], options: ['A4', 'Letter'] });
  cv('accent', 'color');
  cv('primaryName', 'select', { options: ['name', 'altName'] });
  cv('addressDetail', 'select', { options: ['full', 'cityCountry'] });
  ['veteransPreference', 'veteranNumber', 'disability', 'lowIncome'].forEach((k) => {
    const src = list.find((f) => f.key === 'basics.application.' + k);
    add('thiscv', 'cv', 'include.' + k, 'check', { layouts: src.layouts, sensitive: true });
  });
  cv('direction', 'select', { advanced: true, options: ['auto', 'ltr', 'rtl'] });
  cv('headings', 'labels', { advanced: true });

  /* ---------- the words: labels, hints, placeholders and options come from the UI catalog (js/i18n/ui-en.js) ----------
   * field.<key>.label, field.<key>.hint, field.<key>.placeholder, field.<key>.opt.<value> (and the same for a part:
   * field.<key>.<part>.…); a lines field's label without "one per line" is field.<key>.short. Some fields share one hint or
   * placeholder (SHARED). A placeholder shows the expected form with a fictitious example (reserved phone numbers and
   * example.* domains only); a hint says what the field is for, where it prints and what is optional. Every field and
   * every part has a placeholder, a hint or both (tests/unit.mjs). Read in the UI language whenever they are used. */
  const SHARED = {
    hint: {
      date: ['work.startDate', 'education.startDate', 'certificates.date', 'projects.startDate', 'awards.date', 'publications.releaseDate', 'volunteer.startDate'],
      end: ['work.endDate', 'projects.endDate', 'volunteer.endDate'],
      list: ['skills.keywords', 'projects.roles', 'projects.keywords', 'interests.keywords'],
      bullets: ['work.highlights', 'projects.highlights', 'volunteer.highlights'],
      include: ['include.veteransPreference', 'include.veteranNumber', 'include.disability', 'include.lowIncome'],
    },
    placeholder: {
      phone: ['basics.phone', 'basics.contactAddress.phone', 'work.supervisor.phone'],
      email: ['basics.email', 'basics.contactAddress.email'],
      web: ['work.url', 'education.url', 'certificates.url', 'projects.url', 'volunteer.url', 'basics.url'],
    },
  };
  const sharedOf = (kind, key) => Object.keys(SHARED[kind]).find((n) => SHARED[kind][n].includes(key));
  /** Values of hints and placeholders that are data, not words (the same in every language, e.g. a code a form expects):
   *  parameters, so a right-to-left interface isolates them (in Arabic, “10-point (CPS)” written into the text would be
   *  laid out out of order). */
  const PARAMS = { 'field.basics.application.veteransPreference.hint': { example: '10-point (CPS)' } };
  const ui = () => PCV.ui;
  const T = (k, p) => (ui() ? ui().t(k, p) : k);
  const HAS = (k) => !!(ui() && ui().has(k));
  /** The words of a field or part `obj` whose full key is `key`, as getters (enumerable: copies take their values). */
  function words(obj, key) {
    const values = obj.options;
    const get = (name, fn) => Object.defineProperty(obj, name, { get: fn, enumerable: true, configurable: true });
    get('label', () => (key.startsWith('include.') ? T('field.include.label', { label: T('field.basics.application.' + key.slice(8) + '.label') }) : T('field.' + key + '.label')));
    for (const kind of ['hint', 'placeholder']) {
      get(kind, () => { const sh = sharedOf(kind, key); const k = sh ? `field.${kind}.${sh}` : `field.${key}.${kind}`; return HAS(k) ? T(k, PARAMS[k]) : undefined; });
    }
    if (obj.type === 'lines') get('short', () => T('field.' + key + '.short'));
    if (Array.isArray(values)) get('options', () => values.map((v) => [v, v === '' ? T('field.none') : T(`field.${key}.opt.${v}`)]));
  }
  list.forEach((f) => { words(f, f.key); (f.parts || []).forEach((p) => words(p, f.key + '.' + p.key)); });
  /** Every catalog key the registry reads (for the catalog tests): labels, hints, placeholders, options, short labels. */
  function messageKeys() {
    const out = new Set(['field.none', 'field.include.label']);
    const one = (obj, key) => {
      if (!key.startsWith('include.')) out.add('field.' + key + '.label');
      for (const kind of ['hint', 'placeholder']) { const sh = sharedOf(kind, key); const k = sh ? `field.${kind}.${sh}` : `field.${key}.${kind}`; if (HAS(k)) out.add(k); }
      if (obj.type === 'lines') out.add('field.' + key + '.short');
      (obj.layoutHints || []).forEach((l) => out.add(`field.${key}.hint.${l}`));
      (Object.getOwnPropertyDescriptor(obj, 'options') ? obj.options : []).forEach(([v]) => { if (v !== '') out.add(`field.${key}.opt.${v}`); });
    };
    list.forEach((f) => { one(f, f.key); (f.parts || []).forEach((p) => one(p, f.key + '.' + p.key)); });
    return [...out];
  }

  /* ---------- queries ---------- */
  const ORDER = new Map(GROUPS.map((g, i) => [g, i]));
  list.sort((a, b) => ORDER.get(a.group) - ORDER.get(b.group)); // stable: declared order inside a group
  const byKey = new Map(list.map((f) => [f.key, f]));
  const partKeys = new Map(); // "basics.contactAddress.phone" -> its field
  list.forEach((f) => (f.parts || []).forEach((p) => partKeys.set(f.key + '.' + p.key, f)));
  const field = (key) => byKey.get(key) || partKeys.get(key) || null;

  /** The hint of the field `fd` in a CV of `layout`: the layout's own (layoutHints) or the field's general hint. */
  const hintFor = (fd, layout) => (fd && layout && (fd.layoutHints || []).includes(layout) ? T(`field.${fd.key}.hint.${layout}`) : fd && fd.hint);
  /** The layouts that print `key` (a field or a part of one), or null when every layout does. */
  function usedBy(key) {
    const f = field(key);
    return f && f.layouts ? f.layouts.slice() : null;
  }
  /** True when `key` may carry text in several languages. */
  const translatable = (key) => !!(byKey.get(key) && byKey.get(key).translatable);
  /** Translatable keys of "basics" or a section name: { text: [names], items: [names of translatable lists] }. */
  function translatableOf(scope) {
    const out = { text: [], items: [] };
    list.forEach((f) => {
      const [s, ...rest] = f.key.split('.');
      if (s !== scope || rest.length !== 1 || !f.translatable) return;
      (f.type === 'lines' ? out.items : out.text).push(rest[0]);
    });
    return out;
  }

  const isBlank = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.some((x) => !isBlank(x)))
    || (typeof v === 'object' && !Array.isArray(v) && !Object.values(v).some((x) => !isBlank(x)));
  const at = (o, path) => path.reduce((x, k) => (x != null && typeof x === 'object' ? x[k] : undefined), o);
  /** Whether `values` holds something for the field. `values` is a document (or any object shaped like one) or a flat map
   * { key: value } (the key as in the registry, or without its "basics." prefix). In a section, one entry with a value counts. */
  function filled(f, values) {
    if (!values || typeof values !== 'object') return false;
    if (f.key in values) return !isBlank(values[f.key]);
    const path = f.key.split('.');
    const direct = at(values, path);
    if (direct !== undefined) return !isBlank(direct);
    if (path[0] === 'basics') {
      const short = path.slice(1).join('.');
      if (short in values) return !isBlank(values[short]);
      return !isBlank(at(values, path.slice(1)));
    }
    if (Array.isArray(values[path[0]])) return values[path[0]].some((e) => e && !isBlank(at(e, path.slice(1))));
    return false;
  }
  /** The fields of `group` to show: a ◇ field (one with `layouts`) is hidden only while it is empty and not printed by
   * `layout`: a layout id, or an array of ids (the master view: every layout of every CV). No `layout` = nothing is hidden. */
  function forGroup(group, opts) {
    const o = opts || {}, lay = o.layout == null ? null : [].concat(o.layout);
    return list.filter((f) => f.group === group && (!f.layouts || !lay || f.layouts.some((l) => lay.includes(l)) || (f.scope !== 'cv' && filled(f, o.values))));
  }

  PCV.fields = { list, groups: GROUPS.slice(), sectionOrder: SECTION_ORDER.slice(), get: field, usedBy, translatable, translatableOf, forGroup, messageKeys, hintFor, SHARED };
})();
