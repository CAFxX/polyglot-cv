/* The form, rendered from the field registry (js/fields.js) in the order the CV prints, for the master or one derived CV:
 *   PCV.editor.render(root, { doc, cvId, lang }, onChange)
 * doc: the document (js/cvs.js); cvId: the CV being viewed (null = the master); lang: the UI language (names of languages
 * and countries in suggestions). onChange(structural) after every edit; structural = the form must be drawn again
 * (the caller calls render again). Typing edits the master; a CV's own switches (section shown / heading, photo shown,
 * sensitive data included) and its order (↑/↓ on sections, entries and bullets: a CV view lists them in its own order)
 * edit that CV.
 * In a CV view (cvField): each master field has "Tailor for this CV" (an override, marked "Edited for this CV", with "Use
 * master version"; when the master changed since: master then / now / yours with Keep mine / Take master); application
 * text (scope 'application') is the CV's own, badged "This CV only" (the master view shows only text left over there);
 * in a CV whose language is not the master's, translatable fields edit that language's text (untranslated: the master
 * text greyed, read only, with Translate; stale translations like stale overrides). Entries and list items have "Show in
 * this CV"; master entries and items new to the CV ask "New — show here?" (Yes / No). Groups and entries say what is
 * to review, in text.
 *
 * Fields: a ◇ field (one with `layouts`) is shown when the layouts in view print it (a CV's layout; in the master view
 * every CV's layout and the default) or when it holds something. Each field sits in a wrapper
 *   <div class="field" id="w-<id>" data-key="<registry key>" data-path="<cvs path>"> label, control, hint, used-by note,
 *   <div class="field-notes" id="n-<id>"> (a slot for notes about the field: guidance and warnings)
 * with control id "f-" + the key's path ("f-basics-location-city"); entries and list items use their ids
 * ("f-work-<entry id>-position", "f-work-<entry id>-highlights-<item id>"), so a field keeps its id when entries move.
 * Focus, caret, scroll and which groups and entries are open survive a re-render. Nothing is required, nothing is split
 * or reformatted beyond trimming, except a phone number typed in national form for a known country (rewritten in
 * international form on leaving the field). */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, F = PCV.fields, C = PCV.cvs, N = PCV.names, ui = PCV.ui, t = ui.t;

  /** Appends `kids` to `el` (arrays flattened): nodes as they are, strings and numbers as text. null, undefined, true
   * and false add nothing (never the text "null"); any other value is a bug, reported and skipped. Use it instead of the
   * DOM's own append / replaceChildren, which write null as the text "null". → el */
  function add(el, ...kids) {
    for (const c of kids.flat(Infinity)) {
      if (c == null || typeof c === 'boolean') continue;
      if (c.nodeType) el.append(c);
      else if (typeof c === 'string' && /[\u2067\u2068]/.test(c) && !/^(OPTION|TEXTAREA|TITLE|STYLE|SCRIPT)$/.test(el.tagName)) el.append(...ui.dom(c)); // (a message's values isolated in a right-to-left interface: <bdi>)
      else if (typeof c === 'string' || typeof c === 'number') el.append(document.createTextNode(String(c)));
      else console.error('PCV.editor: not a node or text, skipped:', c);
    }
    return el;
  }
  /** A new element: `attrs` (null / false: left out; on*: listeners; true: present) and its kids (see add). */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    return add(el, kids);
  }

  const GROUP_TITLES = { get you() { return t('group.you'); }, get contact() { return t('group.contact'); }, get where() { return t('group.where'); }, get personal() { return t('group.personal'); },
    get sensitive() { return t('group.sensitive'); }, get summary() { return t('group.summary'); } };
  /** A section (and the online profiles): its title, its "+ Add" button, an entry's name in the list (the person's text,
   *  else the kind of entry), its hint. Words in the UI language (section.<name>.*). */
  const section = (name, item, hint) => ({ get title() { return t(`section.${name}.title`); }, get add() { return t(`section.${name}.add`); },
    item: (it) => item(it) || t(`section.${name}.entry`), get hint() { return hint ? t(`section.${name}.hint`) : undefined; } });
  const SECTIONS = {
    profiles: section('profiles', (it) => it.network || it.url),
    work: section('work', (it) => [it.position, it.name].filter(Boolean).join(' · '), true),
    education: section('education', (it) => [it.studyType, it.area, it.institution].filter(Boolean).join(' · '), true),
    skills: section('skills', (it) => it.name),
    languages: section('languages', (it) => it.language || it.code, true),
    certificates: section('certificates', (it) => it.name),
    projects: section('projects', (it) => it.name),
    awards: section('awards', (it) => it.title),
    publications: section('publications', (it) => it.name),
    volunteer: section('volunteer', (it) => [it.position, it.organization].filter(Boolean).join(' · ')),
    interests: section('interests', (it) => it.name),
    references: section('references', (it) => it.name),
  };
  /** The name of one item of a list field ("highlight 2"), for buttons. */
  const itemName = (name, n) => t('items.name', { kind: ['highlights', 'courses'].includes(name) ? name : 'other', n });

  /* ---------- names of countries and languages in the UI language ---------- */
  const regionCache = new Map();
  function regions(lang) {
    const key = lang || 'en';
    if (regionCache.has(key)) return regionCache.get(key);
    let dn;
    try { dn = new Intl.DisplayNames([key, 'en'], { type: 'region', fallback: 'none' }); } catch (e) { dn = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }); }
    const out = [];
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const c = String.fromCharCode(a, b);
      if (/^(Q[M-Z]|X[A-JL-Z]|ZZ|AA|EU|EZ|UN|UK)$/.test(c)) continue;
      let n; try { n = dn.of(c); } catch (e) { n = null; }
      if (n && n !== c) out.push([c, n]);
    }
    out.sort((x, y) => x[1].localeCompare(y[1], key));
    regionCache.set(key, out);
    return out;
  }
  const languageCache = new Map();
  /** [[name, code]] of the suggested languages, named in `lang`; one code per name. */
  function languages(lang) {
    const key = lang || 'en';
    if (languageCache.has(key)) return languageCache.get(key);
    let dn;
    try { dn = new Intl.DisplayNames([key, 'en'], { type: 'language', fallback: 'none' }); } catch (e) { dn = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }); }
    const byName = new Map();
    for (const code of PCV.codes.LANGUAGES) {
      let n; try { n = dn.of(code); } catch (e) { n = null; }
      if (n && n !== code && !byName.has(n)) byName.set(n, code);
    }
    const out = [...byName].sort((x, y) => x[0].localeCompare(y[0], key));
    languageCache.set(key, out);
    return out;
  }

  /* ---------- state kept across renders ---------- */
  const openGroups = new Map(); // "<view>:<group>" → open, as the person left it
  const openItems = new Map(); // entry id → open
  const openHints = new Set(); // ids of the hints the person opened
  let focusNext = null; // id of the control to focus after the next render (a new entry or item)
  let lastView = null; // { root, doc, cv } of the latest render
  let ctx = null; // the render in progress: { doc, cv, lang, layouts, locale, onChange, live }

  const layoutLabel = (id) => (ui.has('layout.' + id + '.label') ? t('layout.' + id + '.label') : PCV.layouts && PCV.layouts[id] ? PCV.layouts[id].label : id);
  const cvsOf = (doc) => (doc.meta && doc.meta.polyglotcv && Array.isArray(doc.meta.polyglotcv.cvs) ? doc.meta.polyglotcv.cvs : []);
  const idOf = (key) => 'f-' + key.replace(/\./g, '-');
  const prints = (fd) => !fd.layouts || fd.layouts.some((l) => ctx.layouts.includes(l));
  const blank = (v) => U.isBlank(v);
  /** Report an edit; text fields also refresh the live parts of the form (name choices, "Printed as"). */
  const changed = (structural) => { ctx.onChange(!!structural); if (!structural) ctx.live.forEach((f) => f()); };

  /** A value in the doc: get/set at `path` (array of keys) of `obj`. */
  const bind = (obj, path) => ({
    get: () => U.getPath(obj, path),
    set: (v) => { U.setPath(obj, path, v); changed(false); },
  });

  /** "Used by" note of a ◇ field: in the master view the CVs that print it, in a CV view whether this CV does. */
  function usedNote(fd) {
    if (!fd.layouts) return null;
    const labels = ui.label(ui.list(fd.layouts.map(layoutLabel)));
    if (ctx.cv && fd.key === 'basics.image') return prints(fd) ? null : h('small', { class: 'used-by' }, t('used.noPhoto', { layouts: labels }));
    if (ctx.cv) return prints(fd) ? null : h('small', { class: 'used-by' }, t('used.notThisCv', { layouts: labels }));
    const using = cvsOf(ctx.doc).filter((c) => fd.layouts.includes(c.settings && c.settings.layout)).map((c) => c.title);
    if (using.length) return h('small', { class: 'used-by' }, t('used.by'), ' ', using.map((x, i) => [i ? ' · ' : '', h('bdi', { translate: 'no' }, x)]));
    return prints(fd) ? null : h('small', { class: 'used-by' }, t('used.byNone', { layouts: labels }));
  }

  /** Adds or removes `id` in the aria-describedby of `el`. */
  function describe(el, id, on) {
    if (!el) return;
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id);
    if (on) ids.push(id);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
  }
  /** A field's hint behind a toggletip: a small (i) button next to the label (44 px target; Enter, Space, a click or a tap
   * opens and closes it, Escape closes it) and the hint text under the field, hidden until opened. The control is
   * described by the hint either way. → { btn, box } */
  function tip(text, hid, about) {
    const box = h('small', { class: 'hint-text', id: hid, hidden: !openHints.has(hid) }, text);
    const set = (open) => {
      box.hidden = !open; btn.setAttribute('aria-expanded', String(open));
      if (open) openHints.add(hid); else openHints.delete(hid);
    };
    const btn = h('button', { type: 'button', class: 'tip', 'aria-expanded': String(!box.hidden), 'aria-controls': hid, 'aria-label': t('form.tipLabel', { about }),
      onclick: () => set(box.hidden), onkeydown: (e) => { if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); set(false); } } },
    h('span', { 'aria-hidden': 'true', translate: 'no' }, 'i'));
    return { btn, box };
  }
  /** A label row: the label's text flows as inline text, then the hint's button right after its last word (kept with it
   * by a no-break space in a nowrap span, so the button never wraps alone onto a line), then badges. */
  const tipTail = (tp) => h('span', { class: 'tip-wrap' }, '\u00a0', tp.btn);
  const labelRow = (label, tp) => h('div', { class: 'label-row' }, label, tp ? tipTail(tp) : null);
  /** `kids` with the hint's button `t.btn` next to the label: the first kid `isLabel` accepts (default: the first <label>). */
  function withTip(kids, tp, isLabel) {
    const list = [kids].flat(Infinity).filter((k) => k != null && typeof k !== 'boolean');
    if (!tp) return list;
    const i = list.findIndex((k) => k.nodeType === 1 && (isLabel ? isLabel(k) : k.tagName === 'LABEL'));
    if (i >= 0) list[i] = labelRow(list[i], tp); else list.unshift(h('div', { class: 'label-row' }, tipTail(tp)));
    return list;
  }

  /** A field's wrapper; `cvx` (from cvField) adds its CV state: `label` next to the label, `below` under the control.
   *   <div class="field"> [label row: label (i) badges] <div class="field-body"> control, Tailor / Translate, below,
   *   hint, used-by note, notes </div></div>
   * In a .grid each field spans two rows of the grid (a subgrid): the label rows of the fields side by side share a
   * height and their controls start on the same line, however the labels wrap. A check field has no label row: its
   * checkbox and label are in the body, on the controls' line. */
  function wrapper(fd, id, path, kids, cls, cvx) {
    const hint = hintOf(fd);
    const tp = hint ? tip(hint, 'h-' + id, fd.label) : null;
    const list = withTip(kids, tp);
    const isHead = (k) => k.nodeType === 1 && (k.classList.contains('label-row') || k.tagName === 'LABEL');
    const i = list.findIndex(isHead);
    if (i >= 0 && !list[i].classList.contains('label-row') && (cls === 'check' || (cvx && cvx.label.length))) list[i] = labelRow(list[i]);
    if (cvx && cvx.label.length) { if (i >= 0) add(list[i], cvx.label.map((b) => [' ', b])); else list.unshift(h('div', { class: 'label-row' }, cvx.label)); }
    const head = cls !== 'check' && list.length && isHead(list[0]) ? list.shift() : null;
    // Tailor / Translate: right after the control in tab order, on their own line under it (with the "Not in … yet" note
    // when there is one), in space that is always reserved: nothing moves, nothing is covered, the label keeps its width
    const reveal = cvx && cvx.reveal.length ? h('div', { class: 'cv-reveal' }, cvx.reveal) : null;
    const below = cvx ? cvx.below.slice() : [];
    const line = reveal && below[0] && below[0].classList.contains('tailor-row') && !below[0].querySelector('button')
      ? h('div', { class: 'cv-line' }, below.shift(), reveal) : reveal;
    const w = h('div', { class: 'field rows2' + (fd.wide ? ' wide' : '') + (cls ? ' ' + cls : '') + (cvx && cvx.cls ? ' ' + cvx.cls : ''), id: 'w-' + id, 'data-key': fd.key, 'data-path': path },
      head, h('div', { class: 'field-body' }, list, line, below, tp ? tp.box : null, fd.scope === 'application' && !ctx.cv ? null : usedNote(fd), h('div', { class: 'field-notes', id: 'n-' + id })));
    if (tp) describe(w.querySelector('#' + CSS.escape(id)), tp.box.id, true);
    return w;
  }
  /** The title of a field with parts (contact address, disability, supervisor), with its hint. */
  /** A field's hint in the CV shown: its layout's own where the registry has one (layoutHints), else the general hint. */
  const hintOf = (fd) => PCV.fields.hintFor(fd, ctx && ctx.cv && ctx.cv.settings && ctx.cv.settings.layout);
  function partsTitle(fd, idBase) {
    const hint = hintOf(fd), tp = hint ? tip(hint, 'h-' + idBase, fd.label) : null;
    return [withTip(h('p', { class: 'parts-title' }, fd.label), tp, () => true), tp ? tp.box : null];
  }

  /* ---------- a field in a CV view: tailoring, translation, application text, review ---------- */
  const TAILOR_TYPES = new Set(['text', 'textarea', 'date', 'url', 'email', 'tel', 'number', 'select', 'country']);
  const translating = new Set(); // "<cv id>:<path>" of untranslated fields the person chose to translate
  const badge = (text) => h('span', { class: 'cv-badge' }, text);
  /** A small text button with a 44 px target. */
  const linkBtn = (cls, text, label, fn) => h('button', { type: 'button', class: 'linkbtn ' + cls, 'aria-label': label, onclick: (ev) => { ev.preventDefault(); fn(); } }, text);
  /** A control shown only while its field is focused or hovered (Tailor, Translate), with its effect in one line. Pressing
   * it keeps the focus in the field (mousedown), so the field stays "active" until the click lands. */
  const revealBtn = (cls, text, effect, label, fn) => {
    const b = h('button', { type: 'button', class: 'linkbtn reveal ' + cls, 'aria-label': t('form.revealLabel', { text, effect, about: label }), onmousedown: (ev) => ev.preventDefault(),
      onclick: (ev) => { ev.preventDefault(); fn(); } }, h('span', null, text), h('small', { class: 'effect' }, effect));
    return b;
  };
  const show = (v) => (blank(v) ? t('form.empty') : String(v));
  function langName(tag) {
    try { return new Intl.DisplayNames([ctx.lang, 'en'], { type: 'language' }).of(tag) || tag; } catch (e) { return tag; }
  }
  /** "To review" panel: what changed in the master (then / now) and this CV's text, with Keep mine / Take master. */
  function stalePanel(sid, what, about, then, now, mine, keep, take) {
    return h('div', { class: 'stale', id: sid, role: 'group', 'aria-label': t('review.label', { about }) },
      h('p', null, h('span', { class: 'note-icon', 'aria-hidden': 'true' }, '↻'), ' ', h('b', null, t('review.title')), ' ', h('span', null, what)),
      h('dl', null, [[t('review.then'), then], [t('review.now'), now], [t('review.yours'), mine]].map(([k, v]) => [h('dt', null, k), h('dd', { dir: 'auto', translate: blank(v) ? null : 'no' }, show(v))])),
      h('div', { class: 'tailor-row' },
        h('button', { type: 'button', class: 'btn small keep-mine', 'aria-label': t('review.keepLabel', { about }), onclick: keep }, t('review.keep')),
        h('button', { type: 'button', class: 'btn small take-master', 'aria-label': t('review.takeLabel', { about }), onclick: take }, t('review.take'))));
  }
  /** A question about master entries or items new to this CV: "New — show here?" Yes / No (settles them). */
  function pendingPrompt(ids, about, focusAfter) {
    const decide = (yes) => { ids.forEach((x) => C.setShown(ctx.doc, ctx.cv.id, x, yes)); focusNext = focusAfter; changed(true); };
    return h('span', { class: 'pending', role: 'group', 'aria-label': t('pending.label', { about }) },
      h('span', null, t('pending.question')), linkBtn('yes', t('pending.yes'), t('pending.yesLabel', { about }), () => decide(true)), linkBtn('no', t('pending.no'), t('pending.noLabel', { about }), () => decide(false)));
  }
  /** How a field shows in the view: in the master view its master value; in a CV view application text is the CV's own,
   * a tailored field its override (stale: master then / now / yours), a translatable field of a CV in another language its
   * translation (untranslated: the master text greyed, with Translate), anything else the master value with "Tailor for this
   * CV". → { b (the binding to use), ro, ph, label: [next to the label], reveal: [right after the control, shown while the
   * field is focused or hovered], below: [under the control], cls, describe: [ids] }.
   * `mb` is the master binding; `about` names the field for buttons; `compact` = a list item. */
  function cvField(fd, mb, id, path, about, compact) {
    const cv = ctx.cv, doc = ctx.doc, out = { b: mb, label: [], reveal: [], below: [], cls: '', describe: [] };
    about = about || fd.label;
    if (fd.scope === 'application') {
      if (!cv) { out.below.push(h('small', { class: 'used-by' }, t('cvField.appInMaster'))); return out; }
      const k = fd.key.slice('basics.application.'.length);
      out.b = { get: () => (U.isObj(cv.application) ? cv.application[k] : undefined),
        set: (v) => { if (!U.isObj(cv.application)) cv.application = {}; if (blank(v)) delete cv.application[k]; else cv.application[k] = v; changed(false); } };
      out.label.push(badge(t('cvField.thisCvOnly')));
      out.cls = 'cv-only';
      return out;
    }
    if (!cv) return out;
    const tid = 't-' + id, sid = 's-' + id, lang = cv.settings.locale, key = cv.id + ':' + path;
    const staleText = () => { // a translation made from a master text that has changed since
      const st = ctx.staleText.get(path);
      if (!st) return;
      out.below.push(stalePanel(sid + '-text', t('review.translation', { language: langName(lang) }), about, st.from, st.now, st.text,
        () => { C.setText(doc, path, lang, C.getText(doc, path, lang).text); focusNext = id; changed(true); },
        () => { C.setText(doc, path, lang, ''); translating.delete(key); focusNext = id; changed(true); }));
      out.describe.push(sid + '-text');
    };
    if (U.isObj(cv.overrides) && U.isObj(cv.overrides[path])) { // tailored
      out.b = { get: () => (cv.overrides[path] || {}).value, set: (v) => { C.setOverride(doc, cv.id, path, v); changed(false); } };
      out.cls = 'tailored';
      out.below.push(h('div', { class: 'tailor-row', id: tid }, badge(t('cvField.tailored')),
        linkBtn('use-master', t('cvField.useMaster'), t('cvField.useMasterLabel', { about }), () => { C.clearOverride(doc, cv.id, path); focusNext = id; changed(true); })));
      out.describe.push(tid);
      const st = ctx.stale.get(path);
      if (st) {
        out.below.push(stalePanel(sid, t('review.tailored'), about, st.masterAt, st.masterNow, st.value,
          () => { C.resolveStale(doc, cv.id, path, 'keep'); focusNext = id; changed(true); },
          () => { C.resolveStale(doc, cv.id, path, 'master'); focusNext = id; changed(true); }));
        out.describe.push(sid);
      }
      staleText();
      return out;
    }
    if ((fd.scope && fd.scope !== 'master') || !TAILOR_TYPES.has(fd.type) || fd.sensitive || fd.key === 'basics.name' || !C.tailorable(doc, path)) return out;
    const tailor = revealBtn('tailor', t('cvField.tailor'), t('cvField.tailorEffect'), about, () => {
      const v = C.readPath(doc, path, cv.settings.locale);
      C.setOverride(doc, cv.id, path, v == null ? '' : v); focusNext = id; changed(true);
    });
    out.reveal.push(tailor);
    if (!ctx.textLang || !C.translatable(path)) return out;
    const tx = C.getText(doc, path, lang);
    if (!tx.translated && !blank(tx.text) && !translating.has(key)) { // untranslated: the master text, greyed, with Translate
      out.b = { get: () => tx.text, set: () => {} };
      out.ro = true; out.cls = 'untranslated';
      out.below.push(h('div', { class: 'tailor-row', id: tid }, h('span', null, t('cvField.notTranslated', { language: langName(lang) }))));
      out.reveal.unshift(revealBtn('translate', t('cvField.translate'), t('cvField.translateEffect', { language: langName(lang) }), about, () => { translating.add(key); focusNext = id; changed(true); }));
      out.describe.push(tid);
      return out;
    }
    if (!tx.translated) { // translating: the master text as a guide; printed until there is text
      out.ph = tx.text || null;
      if (!blank(tx.text)) { out.below.push(h('div', { class: 'tailor-row', id: tid }, h('span', null, t('cvField.notTranslated', { language: langName(lang) })))); out.describe.push(tid); }
    }
    out.b = { get: () => { const x = C.getText(doc, path, lang); return x.translated ? x.text : ''; }, set: (v) => { C.setText(doc, path, lang, v, { keepFrom: true }); changed(false); } };
    out.cls = 'translation';
    out.label.unshift(badge(langName(lang)));
    out.label[0].setAttribute('data-l10n', 'intl'); // (the language's name, from Intl)
    staleText();
    return out;
  }
  /** Applies a cvField state to its control. */
  function dress(el, cvx) {
    if (!el || !cvx) return el;
    if (cvx.ro) { el.readOnly = true; el.setAttribute('aria-readonly', 'true'); }
    if (cvx.ph) { el.placeholder = cvx.ph; el.setAttribute('translate', 'no'); } // (the master's text as a guide: the person's words)
    cvx.describe.forEach((x) => describe(el, x, true));
    return el;
  }

  /* ---------- controls ---------- */
  function textControl(fd, b, id, extra) {
    const val = b.get();
    let el;
    switch (fd.type) {
      case 'textarea':
        el = h('textarea', { id, rows: fd.rows || 4, dir: 'auto', placeholder: fd.placeholder, oninput: (e) => b.set(e.target.value) }); el.value = val || ''; break;
      case 'lines': // a list of strings without ids (none in basics today), one per line
        el = h('textarea', { id, rows: 3, dir: 'auto', placeholder: fd.placeholder, oninput: (e) => b.set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }); el.value = (val || []).join('\n'); break;
      case 'tags':
        el = h('input', { id, type: 'text', dir: 'auto', placeholder: fd.placeholder, oninput: (e) => b.set(e.target.value.split(/[,،、，;]/).map((s) => s.trim()).filter(Boolean)) }); el.value = (val || []).join(', '); break;
      case 'select':
        el = h('select', { id, onchange: (e) => b.set(e.target.value) }, fd.options.map(([v, lab]) => h('option', { value: v }, lab))); el.value = val == null ? '' : String(val); break;
      case 'number':
        el = h('input', { id, type: 'number', dir: 'ltr', min: 0, step: 'any', placeholder: fd.placeholder, oninput: (e) => b.set(e.target.value === '' ? '' : Number(e.target.value)) }); el.value = val == null ? '' : val; break;
      case 'country':
        el = h('select', { id, 'data-l10n': 'intl', onchange: (e) => b.set(e.target.value) }, h('option', { value: '' }, t('field.none')), regions(ctx.lang).map(([c, n]) => h('option', { value: c }, `${n} (${c})`)));
        el.value = (val || '').toUpperCase(); break;
      case 'date':
        el = h('input', { id, type: 'text', dir: 'ltr', inputmode: 'numeric', placeholder: fd.placeholder, oninput: (e) => b.set(e.target.value.trim()),
          onblur: (e) => { const n = U.normDate(e.target.value); if (n !== e.target.value) { e.target.value = n; b.set(n); } } });
        el.value = val || ''; break;
      case 'tel':
        el = phoneControl(b, id, extra && extra.prefill, fd.placeholder); break;
      default:
        el = h('input', { id, type: fd.type === 'url' ? 'text' : fd.type === 'email' ? 'email' : 'text', inputmode: fd.type === 'url' ? 'url' : null, dir: fd.type === 'url' || fd.type === 'email' ? 'ltr' : fd.type === 'text' ? 'auto' : null, // (addresses and dates left to right in every interface)
          autocomplete: 'off', placeholder: fd.placeholder, oninput: (e) => b.set(e.target.value) });
        el.value = val || '';
    }
    return el;
  }

  function checkField(fd, b, id, path, label, onToggle) {
    const el = h('input', { id, type: 'checkbox', onchange: (e) => { if (onToggle) onToggle(e.target.checked); else b.set(e.target.checked); } });
    el.checked = !!b.get();
    return wrapper(fd, id, path, h('label', { for: id }, el, ' ', label || fd.label), 'check');
  }

  /** The person's country for phone numbers: location, else the region the master's or CV's language names (never guessed
   * from a bare language). */
  function phoneCountry() {
    const cc = U.getPath(ctx.doc, ['basics', 'location', 'countryCode']);
    if (/^[A-Za-z]{2}$/.test(cc || '')) return cc.toUpperCase();
    try { return new Intl.Locale(ctx.locale).region || null; } catch (e) { return null; }
  }
  function callingCode(country) {
    try { return country && window.libphonenumber ? '+' + window.libphonenumber.getCountryCallingCode(country) : null; } catch (e) { return null; }
  }
  /** A phone field: an empty one shows the country's prefix (nothing is stored until a number follows); a number typed
   * in national form is rewritten in international form on leaving the field. */
  function phoneControl(b, id, prefill, placeholder) {
    const country = phoneCountry(), cc = prefill ? callingCode(country) : null;
    const el = h('input', { id, type: 'tel', autocomplete: 'off', dir: 'ltr', placeholder,
      oninput: (e) => { const v = e.target.value; b.set(cc && v.trim() === cc ? '' : v); },
      onblur: (e) => {
        const v = e.target.value.trim();
        if (!v || v === cc) { if (cc) e.target.value = cc + ' '; return; }
        // a number in national form, or typed after the prefilled +cc (e.g. "+44 07700 900123": its trunk 0 goes)
        const afterPrefix = !!cc && v.startsWith(cc) && /^0/.test(v.slice(cc.length).trim());
        if (!afterPrefix && (/^(\+|00)/.test(v) || !country)) return;
        const r = PCV.codes.splitPhone(v, { country });
        if (r && r.international && r.international !== v) { e.target.value = r.international; b.set(r.international); }
      } });
    const val = b.get();
    el.value = val || (cc ? cc + ' ' : '');
    return el;
  }

  function cefrControl(obj, id) {
    const dims = ['listening', 'reading', 'spokenInteraction', 'spokenProduction', 'writing'].map((k) => [k, t('cefr.' + k)]);
    return h('div', { class: 'cefr', id, role: 'group' }, dims.map(([k, lab]) => {
      const s = h('select', { id: id + '-' + k, 'aria-label': lab, onchange: (e) => { obj.cefr = U.isObj(obj.cefr) ? obj.cefr : {}; obj.cefr[k] = e.target.value; changed(false); } },
        h('option', { value: '' }, t('field.none')), PCV.codes.CEFR.map((l) => h('option', { value: l, translate: 'no' }, l)));
      s.value = (obj.cefr && obj.cefr[k]) || '';
      return h('label', null, h('span', null, lab), s);
    }));
  }

  function photoControl(b, id, placeholder) {
    const val = b.get();
    const prev = h('img', { class: 'photo-prev', alt: '' });
    const url = h('input', { id, type: 'url', dir: 'ltr', placeholder, oninput: (e) => { b.set(e.target.value.trim()); prev.src = e.target.value; } });
    url.value = val && !val.startsWith('data:') ? val : '';
    if (val) prev.src = val;
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
      const fl = e.target.files[0]; if (!fl) return;
      const data = await downscale(fl); b.set(data); prev.src = data; url.value = '';
    } });
    return h('div', { class: 'photo' }, prev, url, h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, t('photo.upload')),
      h('button', { type: 'button', class: 'btn small ghost', onclick: () => { b.set(''); prev.removeAttribute('src'); url.value = ''; } }, t('photo.remove')), file);
  }

  async function downscale(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const max = 600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.88);
    } finally { URL.revokeObjectURL(url); }
  }

  /** One field of basics (or a part of one): its wrapper with label and control. */
  function plainField(fd, b, id, path, extra) {
    if (fd.type === 'check') return checkField(fd, b, id, path);
    if (fd.type === 'photo') return wrapper(fd, id, path, [h('label', { for: id }, fd.label), photoControl(b, id, fd.placeholder)]);
    const cvx = cvField(fd, b, id, path);
    return wrapper(fd, id, path, [h('label', { for: id }, fd.label), dress(textControl(fd, cvx.b, id, extra), cvx)], null, cvx);
  }
  /** A field with parts (contact address, disability, supervisor): one field per part, at key.part. */
  function partFields(fd, obj, basePath, idBase, dataBase) {
    return fd.parts.map((p) => plainField(Object.assign({ scope: fd.scope, sensitive: fd.sensitive }, p, { key: fd.key + '.' + p.key }), bind(obj, basePath.concat(p.key)), idBase + '-' + p.key, dataBase + '.' + p.key,
      { prefill: false }));
  }

  /* ---------- name and its family-name choice ---------- */
  /** The choice in effect for the name: { kind: 'split', split } | { kind: 'none' } | { kind: 'custom', given, family } |
   * { kind: 'unset', stale } — what materialize exports, shown as it is (a stored split made for an earlier spelling
   * falls back to the stored parts, so those are shown). */
  function nameChoice(name) {
    const b = ctx.doc.basics || {}, own = ctx.cv && U.isObj(ctx.cv.nameSplit) ? ctx.cv.nameSplit.name : undefined;
    const ms = U.getPath(ctx.doc, ['meta', 'polyglotcv', 'nameSplit', 'name']);
    const stored = own != null ? own : ms;
    if (stored === 'none') return { kind: 'none' };
    if (stored && typeof stored === 'object' && N.apply(name, stored)) return { kind: 'split', split: stored };
    const m = N.match(name, b.givenName, b.familyName);
    if (m === 'none') return { kind: 'none' };
    if (m === 'custom') return { kind: 'custom', given: String(b.givenName || '').trim(), family: String(b.familyName || '').trim() };
    if (m) return { kind: 'split', split: m };
    return { kind: 'unset', stale: stored != null && stored !== 'custom' };
  }
  /** Stores a choice ('none' or a split of the name) where the view reads it: the CV when it has its own, else the
   * master, whose given/family name follow it. null clears it. */
  function setNameChoice(name, choice) {
    const cv = ctx.cv, doc = ctx.doc;
    if (cv && U.isObj(cv.nameSplit) && cv.nameSplit.name != null) {
      if (choice == null) delete cv.nameSplit.name; else cv.nameSplit.name = choice;
    } else {
      const s = doc.meta.polyglotcv;
      if (choice == null) { if (U.isObj(s.nameSplit)) { delete s.nameSplit.name; if (!Object.keys(s.nameSplit).length) delete s.nameSplit; } }
      else s.nameSplit = Object.assign(U.isObj(s.nameSplit) ? s.nameSplit : {}, { name: choice });
      const parts = choice == null ? null : N.apply(name, choice);
      delete doc.basics.givenName; delete doc.basics.familyName;
      if (parts) { doc.basics.givenName = parts.givenName; if (parts.familyName) doc.basics.familyName = parts.familyName; }
    }
    ctx.onChange(false);
  }
  const familyGiven = (family, given) => ui.parts('name.familyGiven', { family: h('bdi', { translate: 'no' }, family || '—'), given: h('bdi', { translate: 'no' }, given || '—') });

  function splitsField(fd) {
    const box = h('div', { class: 'field wide', id: 'w-f-basics-nameParts', 'data-key': fd.key, 'data-path': 'basics.nameParts' });
    const my = ctx;
    const draw = (refocus) => {
      const prev = ctx; ctx = my;
      try {
        const name = String(U.getPath(my.doc, ['basics', 'name']) || '').trim();
        box.hidden = !name;
        box.replaceChildren();
        if (!name) return;
        const splits = N.splits(name, my.locale), choice = nameChoice(name);
        const pick = (v) => {
          if (v === 'none') setNameChoice(name, 'none');
          else if (/^\d+$/.test(v)) setNameChoice(name, splits[Number(v)]);
          draw(true);
        };
        const opt = (value, checked, kids) => h('label', { class: 'split-opt' }, // (the interface's direction: the names in it are <bdi>)
          h('input', { type: 'radio', name: 'split-name', value, checked, onchange: (e) => { if (e.target.checked) pick(value); } }), h('span', null, kids));
        const same = (s) => choice.kind === 'split' && s.side === choice.split.side && s.family === choice.split.family && s.given === choice.split.given;
        const opts = splits.map((s, i) => opt(String(i), same(s), familyGiven(s.family, s.given)));
        if (choice.kind === 'custom') opts.unshift(opt('custom', true, [t('name.customStored'), ' ', familyGiven(choice.family, choice.given)]));
        opts.push(opt('none', choice.kind === 'none', t(splits.length ? 'name.noFamily' : 'name.single')));
        const lead = t('name.result'); // (no space after a full-width colon: it has its own, “将存为：”)
        const result = choice.kind === 'split' ? [lead, /[\u3000-\u303f\uff00-\uffef]$/.test(lead) ? '' : ' ', familyGiven(choice.split.family, choice.split.given)]
          : choice.kind === 'none' ? ui.parts('name.resultNone', { name: h('bdi', { translate: 'no' }, name) })
            : choice.kind === 'custom' ? [t('name.customStale')]
              : [choice.stale ? t('name.stale') + ' ' : '', t('name.notChosen')];
        const hasStored = choice.kind !== 'unset' || choice.stale;
        const tp = hintOf(fd) ? tip(hintOf(fd), 'h-f-basics-nameParts', fd.label) : null;
        const fs = h('fieldset', { class: 'splits' }, h('legend', null, withTip(h('span', null, t('name.legend')), tp, () => true)), opts,
          h('p', { class: 'name-result', 'aria-live': 'polite' }, result),
          hasStored ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { setNameChoice(name, null); draw(false); box.querySelector('input') && box.querySelector('input').focus(); } }, t('name.clear')) : null);
        if (tp) describe(fs, tp.box.id, true);
        add(box, fs, tp ? tp.box : null, h('div', { class: 'field-notes', id: 'n-f-basics-nameParts' }));
        if (refocus) { const c = box.querySelector('input:checked'); if (c) c.focus(); }
      } finally { ctx = prev; }
    };
    draw(false);
    my.redrawName = () => draw(false);
    return box;
  }

  /* ---------- the "This CV" panel (derived CVs) and the master's language ---------- */
  /** The canonical BCP 47 tag of what was typed, or null when it is not a language we know a name for (never guessed). */
  function localeTag(v) {
    try {
      const tag = Intl.getCanonicalLocales(String(v).trim())[0];
      return tag && new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(tag) ? tag : null;
    } catch (e) { return null; }
  }
  /** The name of a language tag in the UI language. */
  function localeName(tag) {
    try { return new Intl.DisplayNames([ctx.lang, 'en'], { type: 'language', fallback: 'none' }).of(tag) || ''; } catch (e) { return ''; }
  }
  /** A language field: a BCP 47 code typed or picked from the suggestions (their names shown), with the language's name
   * under it. A value that is not a known code is refused with a message and not stored. */
  function localePicker(fd, id, path, get, set) {
    const info = h('small', { class: 'locale-name', id: id + '-name', 'aria-live': 'polite' });
    const err = h('small', { class: 'field-error', id: id + '-err', 'aria-live': 'assertive' });
    const name = (tag) => { const n = localeName(tag); return n ? t('locale.nameCode', { name: n, code: tag }) : tag; };
    const show = (tag) => {
      const intl = !!tag && PCV.i18n.hasBuiltIn(tag); // (just the language's name, from Intl in the UI language)
      info.replaceChildren(...ui.dom(tag ? (intl ? name(tag) : t('locale.noHeadings', { name: name(tag) })) : ''));
      if (intl) info.setAttribute('data-l10n', 'intl'); else info.removeAttribute('data-l10n');
    };
    const el = h('input', { id, type: 'text', list: 'locales', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', placeholder: fd.placeholder,
      oninput: () => { err.textContent = ''; el.removeAttribute('aria-invalid'); },
      onchange: (e) => {
        const tag = localeTag(e.target.value);
        if (!tag) { err.replaceChildren(...ui.dom(t('locale.invalid', { value: e.target.value.trim() }))); el.setAttribute('aria-invalid', 'true'); return; }
        e.target.value = tag; show(tag);
        if (tag !== get()) set(tag);
      } });
    el.value = get() || ''; show(get());
    const w = wrapper(fd, id, path, [h('label', { for: id }, fd.label), el, info, err]);
    describe(el, info.id, true); describe(el, err.id, true);
    return w;
  }
  /** The master's own language (its text is written in it); in the master view, above the groups. */
  function masterLanguage() {
    const fd = { key: 'meta.polyglotcv.locale', label: t('masterLang.label'), scope: 'master', placeholder: t('masterLang.placeholder'), hint: t('masterLang.hint') };
    const ms = ctx.doc.meta.polyglotcv;
    return h('div', { class: 'master-lang' }, localePicker(fd, 'f-meta-locale', fd.key, () => ms.locale || '', (v) => { ms.locale = v; changed(true); }),
      ms.locale ? null : h('p', { class: 'hint', id: 'f-meta-locale-unset' }, t('masterLang.unset')));
  }

  /** Sets this CV's include switch for sensitive data and keeps every switch for it (here and in Sensitive) in step. */
  function setInclude(k, v) {
    ctx.cv.include[k] = v;
    if (lastView) lastView.root.querySelectorAll(`input[data-include="${k}"]`).forEach((c) => { c.checked = v; });
    changed(false);
  }
  const includeSwitch = (fd, k, id, label) => {
    const w = checkField(fd, { get: () => ctx.cv.include[k] === true }, id, 'include.' + k, label, (v) => setInclude(k, v));
    w.querySelector('input[type=checkbox]').setAttribute('data-include', k);
    return w;
  };

  /** Primary name of this CV (the name or the name in another script) and the family-name choice for it: choosing a split
   * here gives this CV its own choice; "the master's choice" removes it. */
  function primaryNameField(fd) {
    const cv = ctx.cv, b = ctx.doc.basics || {}, id = idOf(fd.key);
    const name = String(b.name || '').trim(), alt = typeof b.altName === 'string' ? b.altName.trim() : '';
    const which = cv.primaryName === 'altName' && alt ? 'altName' : 'name', text = which === 'altName' ? alt : name;
    const sel = h('select', { id, onchange: (e) => { cv.primaryName = e.target.value; changed(true); } },
      h('option', { value: 'name' }, t('primaryName.name', { name, has: name ? 'yes' : 'no' })),
      h('option', { value: 'altName', disabled: !alt }, t('primaryName.alt', { name: alt, has: alt ? 'yes' : 'no' })));
    sel.value = which;
    sel.querySelectorAll('option').forEach((o) => { o.setAttribute('dir', 'auto'); });
    const kids = [h('label', { for: id }, fd.label), sel];
    const own = U.isObj(cv.nameSplit) ? cv.nameSplit[which] : undefined, splits = text ? N.splits(text, ctx.cv.settings.locale) : [];
    if (text) {
      const pick = (v) => {
        cv.nameSplit = U.isObj(cv.nameSplit) ? cv.nameSplit : {};
        if (v === 'inherit') delete cv.nameSplit[which]; else cv.nameSplit[which] = v === 'none' ? 'none' : splits[Number(v)];
        changed(true);
      };
      const opt = (value, checked, kids2) => h('label', { class: 'split-opt' },
        h('input', { type: 'radio', name: 'thiscv-split', id: 'f-thiscv-split-' + value, value, checked, onchange: (e) => { if (e.target.checked && value !== 'custom') pick(value); } }), h('span', null, kids2));
      const same = (x) => U.isObj(own) && x.side === own.side && x.family === own.family && x.given === own.given;
      const opts = [opt('inherit', own == null, t('primaryName.inherit'))];
      const stale = U.isObj(own) && !splits.some(same); // a split made for an earlier spelling: shown as stored, never exported unseen
      if (own === 'custom') opts.push(opt('custom', true, t('primaryName.custom')));
      else if (stale) opts.push(opt('custom', true, ui.parts('primaryName.customStale', { split: h('span', null, familyGiven(own.family, own.given)) })));
      splits.forEach((x, i) => opts.push(opt(String(i), same(x), familyGiven(x.family, x.given))));
      opts.push(opt('none', own === 'none', t('name.noFamily')));
      kids.push(h('fieldset', { class: 'splits', id: 'f-thiscv-splits' }, h('legend', null, t('primaryName.legend')), opts,
        h('small', null, t('primaryName.own'))));
    } else kids.push(h('small', null, t('primaryName.noName')));
    if (cv.primaryName === 'altName' && !alt) kids.push(h('small', { class: 'unused' }, t('primaryName.noAlt')));
    return wrapper(fd, id, fd.key, kids, 'wide');
  }

  const LABEL_NAMES = ['present', 'native', 'listening', 'reading', 'spokenInteraction', 'spokenProduction', 'writing', 'courses', 'grade', 'page', 'embedded'];
  /** The CV's labels other than section headings (those are edited in each section): empty = the built-in one. */
  function labelsField(fd) {
    const s = ctx.cv.settings, base = PCV.i18n.baseLabels(s.locale), idBase = idOf(fd.key);
    const inputs = LABEL_NAMES.map((k) => {
      const name = t('labels.' + k);
      const id = idBase + '-' + k;
      // (the built-in label is the placeholder, in the CV's language: a long one gets the whole row, the end note a
      // text area as tall as its sentence, so the placeholder is never cut)
      const long = String(base[k] || '').length > 22, note = k === 'embedded';
      const attrs = { id, dir: 'auto', translate: 'no', placeholder: base[k], oninput: (e) => {
        if (note && /\n/.test(e.target.value)) e.target.value = e.target.value.replace(/\s*\n\s*/g, ' '); // (one line of text)
        s.headings = U.isObj(s.headings) ? s.headings : {};
        if (e.target.value.trim()) s.headings[k] = e.target.value; else delete s.headings[k];
        changed(false);
      } };
      const ctl = note ? h('textarea', Object.assign(attrs, { rows: String(Math.max(2, Math.ceil(String(base[k] || '').length / 34))) }), (s.headings || {})[k] || '')
        : h('input', Object.assign(attrs, { type: 'text', value: (s.headings || {})[k] || '' }));
      return h('div', { class: 'field' + (note || long ? ' wide' : '') }, h('label', { for: id }, name), ctl);
    });
    return h('div', { class: 'parts wide', 'data-key': fd.key }, partsTitle(fd, idBase), h('div', { class: 'grid' }, inputs));
  }

  /** The "This CV" group: this CV's layout, language and options; hidden options are those its layout does not use. */
  function thisCvGroup() {
    const cv = ctx.cv, s = cv.settings, lay = PCV.layouts[s.layout] ? s.layout : 'default';
    const defs = { layout: 'default', calendar: 'gregorian', jpOrder: 'chronological', paper: 'A4', direction: 'auto', addressDetail: 'full', accent: PCV.model.defaults().accent, signature: true, blind: false };
    const bind2 = (k, structural) => ({ get: () => (s[k] == null ? defs[k] : s[k]), set: (v) => { s[k] = v; changed(!!structural); } });
    const shown = F.forGroup('thiscv', { layout: lay });
    const mk = (fd) => {
      const k = fd.key.split('.')[1], id = idOf(fd.key);
      if (fd.key.startsWith('include.')) return includeSwitch(fd, fd.key.slice(8), 'f-thiscv-include-' + fd.key.slice(8), fd.label);
      if (fd.key === 'settings.locale') return localePicker(fd, id, fd.key, () => s.locale || '', (v) => { s.locale = v; changed(true); });
      if (fd.key === 'settings.primaryName') return primaryNameField(fd);
      if (fd.key === 'settings.headings') return labelsField(fd);
      if (fd.key === 'settings.layout') {
        const el = h('select', { id, onchange: (e) => { s.layout = e.target.value; changed(true); } }, Object.values(PCV.layouts).map((l) => h('option', { value: l.id }, layoutLabel(l.id))));
        el.value = lay;
        const d = h('small', { id: id + '-desc', class: 'layout-desc' }, t('layout.' + lay + '.description'));
        const w = wrapper(Object.assign({}, fd, { wide: true }), id, fd.key, [h('label', { for: id }, fd.label), el, d]);
        describe(el, d.id, true);
        return w;
      }
      if (fd.type === 'check') return checkField(fd, bind2(k), id, fd.key);
      if (fd.type === 'color') return wrapper(fd, id, fd.key, [h('label', { for: id }, fd.label), h('input', { id, type: 'color', value: bind2(k).get(), oninput: (e) => bind2(k).set(e.target.value) })]);
      const f2 = k === 'direction' ? Object.assign({}, fd, { options: [['auto', t('thisCv.directionAuto', { dir: U.dirOf(s.locale, 'auto') })], ...fd.options.slice(1)] }) : fd;
      const b = k === 'documentDate' || k === 'signaturePlace' ? { get: () => s[k], set: (v) => { s[k] = v.trim(); changed(false); } } : bind2(k);
      return wrapper(fd, id, fd.key, [h('label', { for: id }, fd.label), textControl(f2, b, id)]);
    };
    const main = shown.filter((f) => !f.advanced).map(mk), adv = shown.filter((f) => f.advanced).map(mk);
    const mkey = viewKey() + ':thiscv-more';
    const more = h('details', { class: 'more', id: 'g-thiscv-more', open: !!openGroups.get(mkey), ontoggle: (e) => openGroups.set(mkey, e.target.open) }, h('summary', null, t('thisCv.advanced')), h('div', { class: 'grid' }, adv));
    const body = h('div', { class: 'grid thiscv' }, main, more);
    return group('thiscv', t('group.thiscv'), body, false,
      h('span', { class: 'marker' }, h('bdi', { dir: ui.dir }, t('switcher.cvDetail', { layout: ui.label(layoutLabel(lay)), locale: s.locale }))));
  }

  /* ---------- groups ---------- */
  /** The values that decide which ◇ fields show: the master's, with a CV's own application text in its view. */
  function viewValues() {
    if (!ctx.cv) return ctx.doc;
    const app = Object.assign({}, U.isObj(ctx.doc.basics.application) ? ctx.doc.basics.application : {});
    C.APPLICATION_KEYS.forEach((k) => delete app[k]);
    return Object.assign({}, ctx.doc, { basics: Object.assign({}, ctx.doc.basics, { application: Object.assign(app, ctx.cv.application) }) });
  }
  /** How many things to review (stale overrides and translations) have a path `inside` accepts. */
  const reviewIn = (inside) => (ctx.cv ? [...ctx.stale.keys(), ...ctx.staleText.keys()].filter(inside).length : 0);
  const reviewMarker = (n) => (n ? h('span', { class: 'marker review' }, t('switcher.toReview', { count: n })) : null);
  const viewKey = () => (ctx.cv ? ctx.cv.id : 'master');
  function group(g, title, body, defOpen, extra) {
    const key = viewKey() + ':' + g;
    const open = openGroups.has(key) ? openGroups.get(key) : !!defOpen;
    const d = h('details', { class: 'group', 'data-group': g, id: 'g-' + g.replace(':', '-'), open },
      h('summary', { onclick: () => setTimeout(() => openGroups.set(key, d.open)) }, title, extra), body);
    return d;
  }

  /** A basics group: its fields from the registry, with the extras of some keys. */
  function basicsGroup(g) {
    // the photo slot always shows (with a note where the layout never prints a photo), the other ◇ fields by the rule
    const shown = F.forGroup(g, { layout: ctx.layouts, values: viewValues() });
    // application text: a CV's own; in the master view only text left over there (no CV prints it)
    // a field with something to review always shows (else its count could never be settled)
    const fields = F.list.filter((f) => f.group === g && (shown.includes(f) || f.key === 'basics.image' || reviewIn((p) => p === f.key || p.startsWith(f.key + '.')) > 0)
      && (ctx.cv || f.scope !== 'application' || !blank(U.getPath(ctx.doc, f.key.split('.')))));
    if (!fields.length) return null;
    const out = [];
    for (const fd of fields) {
      const path = fd.key.split('.'), id = idOf(fd.key);
      if (fd.type === 'nameparts') { out.push(splitsField(fd)); continue; }
      if (fd.key === 'settings.showPhoto') {
        const s = ctx.cv ? ctx.cv.settings : ctx.doc.meta.polyglotcv;
        out.push(checkField(fd, { get: () => s.showPhoto !== false, set: () => {} }, id, fd.key, null, (v) => { s.showPhoto = v; changed(false); }));
        continue;
      }
      if (fd.type === 'list') { out.push(listField(fd)); continue; }
      if (fd.parts) {
        out.push(h('div', { class: 'parts wide', 'data-key': fd.key }, partsTitle(fd, id), usedNote(fd),
          h('div', { class: 'grid' }, partFields(fd, ctx.doc, path, id, fd.key))));
      } else {
        const b = bind(ctx.doc, path);
        const el = plainField(fd, b, id, fd.key, { prefill: fd.key === 'basics.phone' });
        if (fd.key === 'basics.name') el.querySelector('input').addEventListener('input', () => ctx && ctx.redrawName && ctx.redrawName());
        out.push(el);
      }
      if (g === 'sensitive' && ctx.cv) { // this CV's switch: printed only when on
        const k = path[path.length - 1], sw = F.get('include.' + k);
        out.push(includeSwitch(sw || fd, k, 'f-include-' + k, t('thisCv.include')));
      }
    }
    let defOpen = !['personal', 'sensitive'].includes(g);
    if (g === 'personal') defOpen = fields.some((f) => (f.layouts ? prints(f) : !blank(U.getPath(ctx.doc, f.key.split('.')))));
    const review = reviewIn((p) => fields.some((f) => p === f.key || p.startsWith(f.key + '.')));
    const body = h('div', { class: 'grid' }, out);
    if (g === 'where') add(body, printedAs());
    return group(g, GROUP_TITLES[g], body, defOpen || review > 0, reviewMarker(review));
  }

  /** "Printed as:" — the address as the CV prints it (a part already written in the address is not repeated). */
  function printedAs() {
    const out = h('bdi', { translate: 'no' }); // (the person's address)
    const p = h('p', { class: 'printed-as wide', 'aria-live': 'polite' }, t('where.printedAs'), ' ', out);
    const my = ctx;
    const upd = () => {
      const loc = U.getPath(my.doc, ['basics', 'location']) || {};
      const full = !(my.cv && my.cv.settings.addressDetail === 'cityCountry');
      const text = PCV.model.locationText(full ? loc : Object.assign({}, loc, { region: undefined }), my.locale, { withAddress: full });
      out.textContent = text || '—';
    };
    upd();
    ctx.live.push(upd);
    return p;
  }

  /* ---------- entries (sections and online profiles) ---------- */
  /** Fields of one entry of `sec`. */
  function entryFields(sec, e, fields) {
    const dataBase = (sec === 'profiles' ? 'basics.profiles' : sec) + `[${e.id}]`, idBase = `f-${sec}-${e.id}`;
    const out = [];
    for (const fd of fields) {
      const name = fd.key.split('.').slice(1).join('.') || fd.key, id = idBase + '-' + name.replace(/\./g, '-'), path = dataBase + '.' + name;
      if (sec === 'languages') {
        if (name === 'code') continue; // part of the language field
        if ((name === 'fluency' || name === 'cefr') && e.native === true) continue; // native: no level
        if (name === 'language') { out.push(languageField(fd, e, id, path)); continue; }
        if (name === 'native') { out.push(checkField(fd, bind(e, ['native']), id, path, null, (v) => { e.native = v; changed(true); })); continue; }
      }
      if (fd.type === 'lines') { out.push(itemsField(fd, sec, e, name, id, path)); continue; }
      if (fd.type === 'tags' && ['keywords', 'roles'].includes(name)) {
        const b = { get: () => e[name], set: (v) => { C.setItems(ctx.doc, sec, e.id, name, v); changed(false); } };
        out.push(plainField(fd, b, id, path));
        if (ctx.cv) out.push(itemShows(sec, e, name, id));
        continue;
      }
      if (fd.type === 'cefr') { out.push(wrapper(fd, id, path, [h('label', { for: id }, fd.label), cefrControl(e, id)])); continue; }
      if (fd.parts) {
        out.push(h('div', { class: 'parts wide', 'data-key': fd.key }, fd.parts.some((p) => p.label === fd.label) ? null : partsTitle(fd, id),
          h('div', { class: 'grid' }, partFields(fd, e, [name], id, path)), usedNote(fd)));
        continue;
      }
      out.push(plainField(fd, bind(e, name.split('.')), id, path, { prefill: false }));
    }
    return out;
  }

  /** The language of a languages entry: typed freely, or picked from suggestions (then its code is stored too). */
  function languageField(fd, e, id, path) {
    const list = languages(ctx.lang), codes = new Map(list);
    const el = h('input', { id, type: 'text', dir: 'auto', list: 'pcv-languages', autocomplete: 'off', placeholder: fd.placeholder, oninput: (ev) => {
      const v = ev.target.value, code = codes.get(v.trim());
      e.language = v;
      // a suggestion picked: its code; the field emptied: no code; edited text keeps the code it had (none is guessed)
      if (code) e.code = code; else if (!v.trim()) delete e.code;
      note.replaceChildren(...ui.dom(codeText()));
      changed(false);
    } });
    el.value = e.language || '';
    const codeText = () => (e.code ? t('languages.code', { code: e.code }) : t('languages.noCode'));
    const note = h('small', { class: 'lang-code', 'aria-live': 'polite' }, codeText());
    return wrapper(Object.assign({}, fd, { label: t('languages.short') }), id, path, [h('label', { for: id }, t('languages.label')), el, note]);
  }

  /** A list of strings (highlights, courses) edited item by item: each keeps its id when moved or edited. In a CV view each
   * item has "Show in this CV", can be tailored or translated (cvField) and, when new in the master, asks "New — show here?". */
  function itemsField(fd, sec, e, name, id, path) {
    const cv = ctx.cv, okey = `${sec}[${e.id}].${name}`; // okey: this list's key in a CV's order
    let texts = Array.isArray(e[name]) ? e[name] : [], ids = (e._ids && e._ids[name]) || [];
    if (cv && ids.length === texts.length) { // a CV view lists the items in this CV's order
      const textOf = new Map(ids.map((x, k) => [x, texts[k]]));
      ids = C.orderIn(ctx.doc, cv.id, okey, ids); texts = ids.map((x) => textOf.get(x));
    }
    const kind = ['highlights', 'courses'].includes(name) ? name : 'other', noun = t('items.kind', { kind }), label = fd.short || fd.label;
    const hint = hintOf(fd) ? tip(hintOf(fd), 'h-' + id, label) : null;
    const add = (at) => {
      const nid = C.addItem(ctx.doc, sec, e.id, name, '', cv ? undefined : at);
      if (!nid) return;
      if (cv) { // added in this CV's view: shown here, not "new", and placed in this CV's order
        C.setShown(ctx.doc, cv.id, nid, true);
        if (at != null) C.moveInCV(ctx.doc, cv.id, okey, ids.concat(nid), nid, at);
      }
      focusNext = `${id}-${nid}`; changed(true);
    };
    const itemFd = Object.assign({}, fd, { type: 'text' });
    const rows = texts.map((txt, i) => {
      const iid = ids[i], cid = `${id}-${iid}`, n = texts.length, ipath = `${path}[${iid}]`, about = itemName(name, i + 1);
      const mb = { get: () => txt, set: (v) => { C.setItemText(ctx.doc, sec, e.id, name, iid, v); changed(false); } };
      const cvx = cvField(itemFd, mb, cid, ipath, about, true), own = cvx.b === mb; // own: the master item itself
      const inp = h('input', { id: cid, type: 'text', dir: 'auto', 'aria-label': t('items.input', { label, n: i + 1 }), 'data-path': ipath, placeholder: fd.placeholder,
        'aria-describedby': hint ? hint.box.id : null,
        oninput: (ev) => cvx.b.set(ev.target.value),
        onkeydown: (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); add(i + 1); }
          else if (own && ev.key === 'Backspace' && !ev.target.value && n > 1) {
            ev.preventDefault(); const next = `${id}-${ids[i ? i - 1 : 1]}`; // before removeItem: it splices this same list
            C.removeItem(ctx.doc, sec, e.id, name, iid); focusNext = next; changed(true);
          }
        } });
      inp.value = cvx.b.get() || '';
      dress(inp, cvx);
      // ↑/↓: this CV's order in a CV view, the master's in the master view; the focus stays on the moved item's button
      const mv = (d, sym, lab, dis) => h('button', { type: 'button', class: 'icon', id: `${cid}-${d < 0 ? 'up' : 'down'}`, title: lab, 'aria-label': t('items.action', { action: lab, item: about }), disabled: dis,
        onclick: () => {
          const to = i + d;
          if (cv) C.moveInCV(ctx.doc, cv.id, okey, ids, iid, to); else C.moveItem(ctx.doc, sec, e.id, name, iid, to);
          const again = to + d >= 0 && to + d < n; // keep the focus on a button that stays enabled
          focusNext = `${cid}-${(again ? d > 0 : d < 0) ? 'down' : 'up'}`; changed(true);
        } }, sym);
      const hiddenHere = cv && cv.show && cv.show[iid] === false;
      let showBox = null;
      if (cv) {
        const sbid = 'f-show-' + cid;
        const cb = h('input', { type: 'checkbox', id: sbid, 'aria-label': t('items.action', { action: ui.label(t('show.inCv')), item: about }),
          onchange: (ev) => { C.setShown(ctx.doc, cv.id, iid, ev.target.checked); focusNext = sbid; changed(true); } });
        cb.checked = !hiddenHere;
        showBox = h('label', { class: 'show-item', title: t('show.inCv') }, cb);
      }
      const extra = [...cvx.below, ctx.cv && ctx.pending.has(iid) ? pendingPrompt([iid], t('items.input', { label, n: i + 1 }), cid) : null].filter(Boolean);
      return h('li', { class: 'bullet' + (cvx.cls ? ' ' + cvx.cls : '') + (hiddenHere ? ' hidden-here' : ''), id: 'w-' + cid, 'data-path': ipath }, showBox, inp,
        cvx.reveal.length ? h('span', { class: 'cv-reveal' }, cvx.reveal) : null, cvx.label, mv(-1, '↑', t('move.up'), i === 0), mv(1, '↓', t('move.down'), i === n - 1),
        h('button', { type: 'button', class: 'icon danger', title: cv ? t('remove.fromMaster') : t('remove.title'),
          'aria-label': cv ? t('items.action', { action: ui.label(t('remove.fromMaster')), item: about }) : t('remove.item', { item: about }), onclick: () => {
          // in a CV view the bullet goes from the master and so from every CV (with any CV's tailored text of it)
          if (cv && !confirm(t('remove.itemConfirm', { kind }))) return;
          const next = n > 1 ? `${id}-${ids[i ? i - 1 : 1]}` : `${id}-add`; // before removeItem: it splices this same list
          C.removeItem(ctx.doc, sec, e.id, name, iid); focusNext = next; changed(true);
        } }, '✕'),
        hiddenHere ? h('span', { class: 'marker' }, t('show.hidden')) : null,
        extra.length ? h('div', { class: 'bullet-cv' }, extra) : null,
        h('div', { class: 'field-notes', id: 'n-' + cid }));
    });
    return h('div', { class: 'field wide items-field', id: 'w-' + id, 'data-key': fd.key, 'data-path': path },
      withTip(h('span', { class: 'label', id: id + '-label' }, label), hint, () => true), hint ? hint.box : null, h('ul', { class: 'bullets', 'aria-labelledby': id + '-label' }, rows),
      h('button', { type: 'button', class: 'btn small', id: id + '-add', onclick: () => add() }, '+ ' + t('items.add', { kind })),
      usedNote(fd), h('div', { class: 'field-notes', id: 'n-' + id }));
  }

  /** In a CV view, a list edited as one text (keywords, roles): which of its items this CV shows. */
  function itemShows(sec, e, name, id) {
    const cv = ctx.cv, texts = Array.isArray(e[name]) ? e[name] : [], ids = (e._ids && e._ids[name]) || [];
    if (!cv || !texts.length) return null;
    const pend = ids.filter((x) => ctx.pending.has(x)), lid = `${id}-shown`;
    return h('div', { class: 'field wide item-shows', role: 'group', 'aria-labelledby': lid },
      h('span', { class: 'label', id: lid }, t('show.shown')),
      h('div', { class: 'show-list' }, texts.map((x, i) => {
        const sbid = `f-show-${id}-${ids[i]}`;
        const cb = h('input', { type: 'checkbox', id: sbid, onchange: (ev) => { C.setShown(ctx.doc, cv.id, ids[i], ev.target.checked); focusNext = sbid; changed(true); } });
        cb.checked = !(cv.show && cv.show[ids[i]] === false);
        return h('label', { class: 'show-opt', for: sbid }, cb, h('bdi', { translate: 'no' }, x || '—'), ctx.pending.has(ids[i]) ? h('span', { class: 'marker' }, t('show.new')) : null);
      })),
      pend.length ? pendingPrompt(pend, t('show.newItems'), ids.length ? `f-show-${id}-${pend[0]}` : null) : null);
  }

  function entryEditor(sec, list, e, i, fields) {
    const spec = SECTIONS[sec], dataPath = (sec === 'profiles' ? 'basics.profiles' : sec) + `[${e.id}]`;
    const hiddenHere = ctx.cv && ctx.cv.show && ctx.cv.show[e.id] === false;
    const head = h('span', { class: 'item-title', dir: 'auto' }, spec.item(e));
    const named = () => { if (spec.item(e) !== t(`section.${sec}.entry`)) head.setAttribute('translate', 'no'); else head.removeAttribute('translate'); };
    named();
    const btn = (sym, lab, dis, fn, cls, bid) => h('button', { type: 'button', id: bid || null, class: 'icon' + (cls ? ' ' + cls : ''), title: lab, 'aria-label': lab, disabled: dis,
      onclick: (ev) => { ev.preventDefault(); fn(); } }, sym);
    // ↑/↓: this CV's order in a CV view (`list` is in that order), the master's in the master view; the focus stays on
    // the moved entry (on the button that is still enabled)
    const move = (d) => {
      const to = i + d;
      if (ctx.cv) C.moveInCV(ctx.doc, ctx.cv.id, sec, list.map((x) => x.id), e.id, to); else C.moveEntry(ctx.doc, sec, e.id, to);
      const again = to + d >= 0 && to + d < list.length;
      focusNext = `mv-${(again ? d > 0 : d < 0) ? 'down' : 'up'}-${e.id}`;
      changed(true);
    };
    const ctl = h('span', { class: 'item-ctl' },
      btn('↑', t('move.up'), i === 0, () => move(-1), '', 'mv-up-' + e.id),
      btn('↓', t('move.down'), i === list.length - 1, () => move(1), '', 'mv-down-' + e.id),
      btn('✕', t('remove.title'), false, () => { if (confirm(t(ctx.cv ? 'remove.entryConfirmCv' : 'remove.entryConfirm'))) { C.removeEntry(ctx.doc, sec, e.id); openItems.delete(e.id); changed(true); } }, 'danger'));
    const d = h('details', { class: 'item', id: 'e-' + e.id, 'data-path': dataPath, open: !!openItems.get(e.id) });
    const my = ctx;
    my.live.push(() => { head.textContent = spec.item(e); named(); });
    const basic = fields.filter((f) => !f.advanced), adv = fields.filter((f) => f.advanced);
    const sid = 'sum-' + e.id;
    let cvBits = [], showRow = null;
    if (ctx.cv) { // this CV: shown or not, new in the master, things to review inside
      const review = reviewIn((p) => p.startsWith(dataPath + '.'));
      cvBits = [ctx.pending.has(e.id) ? pendingPrompt([e.id], spec.item(e), sid) : null, review ? h('span', { class: 'marker review' }, t('review.marker')) : null];
      const cb = h('input', { type: 'checkbox', id: 'f-show-' + e.id, onchange: (ev) => { C.setShown(ctx.doc, ctx.cv.id, e.id, ev.target.checked); focusNext = 'f-show-' + e.id; changed(true); } });
      cb.checked = !hiddenHere;
      showRow = h('div', { class: 'field check cv-show' }, h('label', { for: cb.id }, cb, ' ', t('show.inCv')));
    }
    add(d, h('summary', { id: sid, onclick: () => setTimeout(() => openItems.set(e.id, d.open)) }, head, hiddenHere ? h('span', { class: 'marker' }, t('show.hidden')) : null, cvBits, ctl),
      h('div', { class: 'field-notes', id: 'n-e-' + e.id }),
      showRow,
      h('div', { class: 'grid' }, entryFields(sec, e, basic)),
      adv.length ? h('details', { class: 'more' }, h('summary', null, t('form.more')), h('div', { class: 'grid' }, entryFields(sec, e, adv))) : null);
    return d;
  }

  function entriesList(sec, fields) {
    const list = sec === 'profiles' ? (ctx.doc.basics.profiles = Array.isArray(ctx.doc.basics.profiles) ? ctx.doc.basics.profiles : [])
      : (ctx.doc[sec] = Array.isArray(ctx.doc[sec]) ? ctx.doc[sec] : []);
    const spec = SECTIONS[sec];
    // a CV view lists the entries in this CV's order (PCV.cvs.orderIn), the master view in the master's
    const shown = ctx.cv ? (() => { const objs = list.filter(U.isObj), byId = new Map(objs.map((x) => [x.id, x])); return C.orderIn(ctx.doc, ctx.cv.id, sec, objs.map((x) => x.id)).map((x) => byId.get(x)); })() : list;
    const add = h('button', { type: 'button', class: 'btn small', id: `add-${sec}`, onclick: () => {
      const nid = C.addEntry(ctx.doc, sec, {});
      if (ctx.cv) C.setShown(ctx.doc, ctx.cv.id, nid, true); // added in this CV's view: shown here, not "new"
      openItems.set(nid, true);
      const first = fields.find((f) => f.type !== 'check');
      if (first) focusNext = `f-${sec}-${nid}-${first.key.split('.').slice(1).join('-')}`;
      changed(true);
    } }, '+ ' + spec.add);
    return [spec.hint ? h('p', { class: 'hint' }, spec.hint) : null,
      h('div', { class: 'items' }, shown.map((e, i) => (U.isObj(e) ? entryEditor(sec, shown, e, i, fields) : null))), add];
  }

  /** The online profiles list (group contact). */
  function listField(fd) {
    const parts = fd.parts.map((p) => Object.assign({ key: 'profiles.' + p.key }, p));
    return h('div', { class: 'wide profiles', 'data-key': fd.key }, partsTitle(fd, idOf(fd.key)), entriesList('profiles', parts));
  }

  /** A section: its entries; in a CV view, the section's switch and heading for that CV. */
  /** Move up / down of a section: writes this CV's section order (the master's in the master view). */
  function sectionMove(sec) {
    const s = ctx.cv ? ctx.cv.settings : ctx.doc.meta.polyglotcv, i = ctx.secs.indexOf(sec), title = SECTIONS[sec].title;
    const move = (d) => {
      const other = ctx.secs[i + d], full = (Array.isArray(s.order) ? s.order : []).slice();
      F.sectionOrder.forEach((k) => { if (!full.includes(k)) full.push(k); });
      const a = full.indexOf(sec), b = full.indexOf(other);
      [full[a], full[b]] = [full[b], full[a]];
      s.order = full;
      const next = ctx.secs[i + d + d] ? d : -d; // keep the focus on a button that stays enabled
      focusNext = `f-sec-${next < 0 ? 'up' : 'down'}-${sec}`;
      changed(true);
    };
    const btn = (d, id, text, label) => h('button', { type: 'button', class: 'btn small', id, 'aria-label': label, disabled: !ctx.secs[i + d], onclick: () => move(d) }, h('span', { 'aria-hidden': 'true' }, text), ' ', t(text === '↑' ? 'move.up' : 'move.down'));
    return h('div', { class: 'section-move', role: 'group', 'aria-label': t('sectionMove.label', { title, where: ctx.cv ? 'cv' : 'master' }) },
      btn(-1, 'f-sec-up-' + sec, '↑', t('sectionMove.up', { title })), btn(1, 'f-sec-down-' + sec, '↓', t('sectionMove.down', { title })));
  }

  function sectionGroup(sec) {
    const g = 'section:' + sec, shown = F.forGroup(g, { layout: ctx.layouts, values: ctx.doc });
    // a field with something to review in any entry always shows (else its count could never be settled)
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const inReview = (f) => { const re = new RegExp('^' + esc(sec) + '\\[[^\\]]+\\]\\.' + esc(f.key.split('.').slice(1).join('.')) + '(?:[.[]|$)'); return reviewIn((p) => re.test(p)) > 0; };
    const fields = F.list.filter((f) => f.group === g && (shown.includes(f) || inReview(f)));
    const list = Array.isArray(ctx.doc[sec]) ? ctx.doc[sec] : [];
    const body = h('div');
    const pre = (sec === 'profiles' ? 'basics.profiles' : sec) + '[';
    const review = ctx.cv ? reviewIn((p) => p.startsWith(pre)) + list.filter((e) => U.isObj(e) && (ctx.pending.has(e.id)
      || Object.values(U.isObj(e._ids) ? e._ids : {}).some((l) => Array.isArray(l) && l.some((x) => ctx.pending.has(x))))).length : 0;
    let extra = [list.length ? h('span', { class: 'count' }, list.length) : null, reviewMarker(review)];
    if (ctx.cv) {
      const s = ctx.cv.settings, hidden = (s.hidden || []).includes(sec);
      const base = PCV.i18n.baseLabels(s.locale)[sec] || SECTIONS[sec].title;
      const show = h('input', { id: 'f-cv-show-' + sec, type: 'checkbox', onchange: (ev) => {
        s.hidden = (s.hidden || []).filter((x) => x !== sec);
        if (!ev.target.checked) s.hidden.push(sec);
        changed(true);
      } });
      show.checked = !hidden;
      const name = h('input', { id: 'f-cv-heading-' + sec, type: 'text', dir: 'auto', translate: 'no', placeholder: base, oninput: (ev) => {
        s.headings = U.isObj(s.headings) ? s.headings : {};
        if (ev.target.value.trim()) s.headings[sec] = ev.target.value; else delete s.headings[sec];
        changed(false);
      } });
      name.value = (s.headings && s.headings[sec]) || '';
      add(body, h('div', { class: 'section-ctl' },
        h('div', { class: 'field check' }, h('label', { for: show.id }, show, ' ', t('sectionCv.show'))),
        h('div', { class: 'field' }, h('label', { for: name.id }, t('sectionCv.heading')), name, h('small', { class: 'hint-text' }, t('sectionCv.headingHint')))));
      if (hidden) extra.push(h('span', { class: 'marker' }, t('show.hidden')));
    }
    add(body, sectionMove(sec), entriesList(sec, fields));
    return group(g, SECTIONS[sec].title, body, (list.length > 0 && ['work', 'education'].includes(sec)) || review > 0, extra);
  }

  /* ---------- warnings on the fields their data came from ---------- */
  let warned = []; // the bound warnings to show: { message, path, source? }
  let noted = new Set(); // the notes on screen (only new ones are announced)
  /** The rendered field (or entry, or list item) at a model path: { el, slot, control }, or null when it is not in the form. */
  function fieldAt(root, path) {
    const el = root && root.querySelector(`[data-path="${String(path).replace(/["\\]/g, '\\$&')}"]`);
    const slot = el && [...el.children, ...[...el.children].filter((c) => c.classList.contains('field-body')).flatMap((b) => [...b.children])].find((c) => c.classList.contains('field-notes'));
    if (!slot) return null;
    const own = el.id && el.id.startsWith('w-') ? root.querySelector('#' + CSS.escape(el.id.slice(2))) : null;
    const control = own || (el.tagName === 'DETAILS' ? el.querySelector(':scope > summary') : el.querySelector('input, select, textarea'));
    return { el, slot, control };
  }
  /** Draws the notes into `root`: a marked note (icon + text) under each field a warning is bound to, which also describes
   * the field's control. With `announce`, new notes are read out once by a polite live region while the person is in the
   * form; focus never moves. */
  function applyNotes(root, announce) {
    root.querySelectorAll('.field-note').forEach((n) => {
      const c = n.dataset.for && root.querySelector('#' + CSS.escape(n.dataset.for));
      describe(c, n.id, false);
      n.remove();
    });
    const now = new Set(), fresh = [];
    for (const w of warned) {
      const f = fieldAt(root, w.path);
      if (!f) continue;
      const text = (w.source ? t('warnings.item', { source: w.source }) : '') + ui.text(w), nid = f.slot.id + '-' + f.slot.children.length;
      // (the interface's direction for a catalog message or the source's prefix, even when the text starts with Latin
      // letters; a message from elsewhere in its own direction, isolated after the prefix)
      const cat = ui.dirOfNote(w) !== 'auto';
      add(f.slot, h('p', { class: 'field-note', id: nid, 'data-for': f.control && f.control.id ? f.control.id : null },
        h('span', { class: 'note-icon', 'aria-hidden': 'true' }, '⚠'), h('span', { class: 'sr-only' }, t('notes.note'), ' '),
        h('span', { dir: w.source || cat ? ui.dir : 'auto' }, w.source && !cat ? [t('warnings.item', { source: w.source }), h('bdi', null, ui.text(w))] : text)));
      if (f.control && f.control.id) describe(f.control, nid, true);
      const key = w.path + '\n' + text;
      now.add(key);
      if (!noted.has(key)) fresh.push(text);
    }
    noted = now;
    if (announce && fresh.length && root.contains(document.activeElement)) {
      let live = document.getElementById('pcv-notes-live');
      if (!live) add(document.body, live = h('div', { id: 'pcv-notes-live', class: 'sr-only', 'aria-live': 'polite' }));
      live.replaceChildren(...ui.dom(fresh.length === 1 ? t('notes.one', { text: fresh[0] }) : t('notes.many', { count: fresh.length, text: fresh[0] })));
    }
  }
  /** Shows warnings on the fields they are bound to: `list` of { message, path?, source? }; path = a model path with ids
   * ("basics.pronouns", "work[w-abc].highlights[h-xyz]"). Warnings without a path, or whose field is not in the form, are
   * left to the general list. Kept across re-renders until the next call. */
  function showWarnings(list) {
    warned = (list || []).filter((w) => w && typeof w.path === 'string' && w.path && (w.message || w.key));
    if (lastView) applyNotes(lastView.root, true);
  }
  /** Whether the field at `path` is in the form on screen (collapsed groups and entries count). */
  const hasField = (path) => !!(lastView && fieldAt(lastView.root, path));
  /** Opens the groups and the entry around the field at `path`, scrolls to it and focuses it. False when it is not in the form. */
  function reveal(path) {
    const f = lastView && fieldAt(lastView.root, path);
    if (!f) return false;
    const view = lastView.cv ? lastView.cv.id : 'master';
    for (let d = f.el; d && d !== lastView.root; d = d.parentElement) {
      if (d.tagName !== 'DETAILS') continue;
      d.open = true;
      if (d.dataset.group) openGroups.set(view + ':' + d.dataset.group, true);
      if (d.classList.contains('item') && d.id.startsWith('e-')) openItems.set(d.id.slice(2), true);
    }
    f.el.scrollIntoView({ block: 'center' });
    if (f.control) f.control.focus({ preventScroll: true });
    return true;
  }

  /* ---------- render ---------- */
  /** Draws the form for the master (cvId null) or one CV of `doc` into `root`. */
  function render(root, { doc, cvId, lang } = {}, onChange) {
    const cv = cvId == null ? null : cvsOf(doc).find((c) => c.id === cvId) || null;
    const ms = doc.meta.polyglotcv;
    const layouts = cv ? [cv.settings.layout || 'default'] : [...new Set(['default', ...cvsOf(doc).map((c) => c.settings && c.settings.layout).filter(Boolean)])];
    // what survives a re-render of the same view: focus and caret (by control id), scroll
    const same = lastView && lastView.root === root && lastView.doc === doc && lastView.cv === cv;
    lastView = { root, doc, cv };
    const act = document.activeElement;
    let keep = null;
    if (focusNext) keep = { id: focusNext };
    else if (same && act && act !== root && root.contains(act) && act.id) {
      keep = { id: act.id };
      try { keep.s = act.selectionStart; keep.e = act.selectionEnd; } catch (e) { /* no caret */ }
    }
    focusNext = null;
    const sc = root.parentElement, top = sc ? sc.scrollTop : 0, top2 = root.scrollTop;
    const prev = ctx;
    ctx = { doc, cv, lang: lang || 'en', layouts, locale: (cv ? cv.settings.locale : ms.locale) || 'en', onChange: onChange || (() => {}), live: [],
      textLang: cv ? C.cvLanguage(doc, cv.id) : null, stale: new Map(), staleText: new Map(), pending: new Set() };
    if (cv) { // what this CV has to review
      C.staleOverrides(doc, cv.id).forEach((x) => ctx.stale.set(x.path, x));
      if (ctx.textLang) C.staleTranslations(doc, cv.settings.locale).forEach((x) => ctx.staleText.set(x.path, x));
      C.pendingNew(doc, cv.id).forEach((x) => ctx.pending.add(x));
    }
    try {
      doc.basics = U.isObj(doc.basics) ? doc.basics : {};
      const order = (cv ? cv.settings.order : ms.order) || [];
      const secs = order.filter((k) => F.sectionOrder.includes(k)).concat(F.sectionOrder.filter((k) => !order.includes(k)));
      ctx.secs = secs;
      // the controls' handlers use ctx: the context of the latest render (the form on screen)
      root.replaceChildren();
      add(root,
        cv ? null : masterLanguage(),
        ['you', 'contact', 'where', 'personal', 'sensitive', 'summary'].map(basicsGroup),
        secs.map(sectionGroup),
        cv ? thisCvGroup() : null,
        h('datalist', { id: 'pcv-languages' }, languages(ctx.lang).map(([n, c]) => h('option', { value: n }, c))));
    } catch (e) { ctx = prev; throw e; }
    applyNotes(root, false);
    if (sc) sc.scrollTop = same ? top : 0;
    root.scrollTop = same ? top2 : 0;
    if (keep) {
      const el = root.querySelector('#' + CSS.escape(keep.id));
      if (el) {
        el.focus({ preventScroll: true });
        if (keep.s != null) try { el.setSelectionRange(keep.s, keep.e); } catch (e) { /* not a text field */ }
      }
    }
  }

  PCV.editor = { render, showWarnings, hasField, reveal, h, add, SECTIONS, regions, languages, localeTag };
})();
