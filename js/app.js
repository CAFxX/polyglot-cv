/* App shell around the document (js/cvs.js): state { doc, activeCv }, header (CV switcher, ⋯, Export), import and
 * backup, preview tabs (Preview: the PDF, shown by js/preview.js; Formats). Everything shown or exported is current() =
 * the active CV (the master when none) materialised to plain JSON Resume; the form (js/editor.js) shows the active CV
 * and edits the master. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model, C = PCV.cvs, { h } = PCV.editor, ui = PCV.ui, t = ui.t;
  const ACTIVE = C.STORAGE_KEY + ':active'; // the CV last viewed in this browser
  const FORMAT_IDS = ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'];
  const SAMPLES = () => ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all'].map((id) => [id, t('samples.' + id)]);
  const LOCALES = ['en', 'en-GB', 'en-US', 'en-IN', 'en-NG', 'ar', 'ar-EG', 'bn', 'de', 'el', 'es', 'es-MX', 'fa', 'fr', 'he', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'pt-BR', 'ru', 'sv', 'sw', 'ta', 'th', 'tr', 'uk', 'ur', 'vi', 'yo', 'zh-Hans', 'zh-Hant'];
  const $ = (s) => document.querySelector(s);

  /* ---------- state ---------- */
  const FILE = location.protocol === 'file:'; // opened from a local file (the downloaded single file)
  const TAB = Math.random().toString(36).slice(2, 10); // this tab, in the stored document's save stamp
  const tryStore = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } }; // (storage may be off)
  const rawStored = tryStore(() => localStorage.getItem(C.STORAGE_KEY), null), fromRaw = { getItem: () => rawStored };
  let doc = C.load(fromRaw), activeCv = null, cur = null;
  /* What this tab last read from storage or wrote there: the save stamp (C.stampOf) and the document as JSON. Another
   * tab's save shows as a different stamp; edits here not saved yet as a document that differs from `base`. */
  let stamp = C.stampOf(fromRaw), base = JSON.stringify(doc);
  const hadStored = !!rawStored;
  const cvs = () => doc.meta.polyglotcv.cvs || [];
  const activeRecord = () => cvs().find((c) => c.id === activeCv) || null;
  try { const a = localStorage.getItem(ACTIVE); if (a && cvs().some((c) => c.id === a)) activeCv = a; } catch (e) { /* no storage */ }
  /** The CV being viewed (the master when none), as plain JSON Resume: what the preview shows and every export holds. */
  const current = () => cur || (cur = C.materialize(doc, activeCv));
  const layoutName = (id) => (PCV.layouts[id] ? PCV.layouts[id].label : id); // (English, as agents read it)
  /** Names in the UI language: a layout and its description, a data format (proper names stay as they are). */
  /** A layout's name in the interface's language (what the person reads; layoutName is the English one). */
  const layoutLabel = (id) => (ui.has('layout.' + id + '.label') ? t('layout.' + id + '.label') : layoutName(id));
  const layoutDescription = (id) => (ui.has('layout.' + id + '.description') ? t('layout.' + id + '.description') : (PCV.layouts[id] && PCV.layouts[id].description) || '');
  const formatLabel = (id) => (id === 'hresume' ? t('format.hresume') : PCV.formats[id].label);
  /** The status above the Preview (a message key: shown again when the UI language changes). */
  let statusMsg = null;
  const setStatus = (key, params) => { statusMsg = key ? [key, params] : null; $('#pdf-status').replaceChildren(...ui.dom(key ? t(key, params) : '')); };
  /** Open notices that draw their text again when the UI language changes. */
  const redraw = {};
  /** Nothing to lose: no CVs and an empty master. */
  function isEmpty() {
    if (cvs().length) return false;
    const m = C.materialize(doc, null, { raw: true });
    return U.isBlank(m.basics) && M.ARRAYS.every((k) => U.isBlank(m[k]));
  }

  /* ---------- fonts for on-screen preview (same faces as the PDF) ---------- */
  (function loadFaces() {
    const faces = [['PCV Serif', 'serif-light', '300', 'normal'], ['PCV Serif', 'serif-regular', '400', 'normal'], ['PCV Serif', 'serif-italic', '400', 'italic'], ['PCV Serif', 'serif-semibold', '600', 'normal'], ['PCV Sans', 'sans-regular', '400', 'normal'], ['PCV Sans', 'sans-semibold', '600', 'normal']];
    for (const [fam, key, weight, style] of faces) {
      try { const ff = new FontFace(fam, U.b64ToBytes(PCV.FONTS[key]), { weight, style }); document.fonts.add(ff); ff.load(); } catch (e) { /* system fallback */ }
    }
    const st = document.createElement('style'); st.textContent = PCV.RESUME_CSS; document.head.append(st);
  })();
  /** Suggestions for language fields: codes with their names in the UI language (made again when it changes). */
  function localeList() {
    const dn = (x) => { try { return new Intl.DisplayNames([ui.intl, 'en'], { type: 'language' }).of(x); } catch (e) { return x; } };
    const old = document.getElementById('locales');
    if (old) old.remove();
    document.body.append(h('datalist', { id: 'locales' }, LOCALES.map((l) => h('option', { value: l }, dn(l)))));
  }
  localeList();
  ui.setLang(ui.lang); // the page's language, direction and static text (before anything is shown)

  /* ---------- toast & warnings ---------- */
  /** A message with the person's own text in it (a CV's title) marked as theirs: not translated, never hyphenated, its
   *  own direction (ui.parts keeps the span where the translation puts it). */
  const withOwn = (key, p, own) => ui.parts(key, Object.assign({}, p, Object.fromEntries(Object.entries(own).map(([k, v]) => [k, h('span', { translate: 'no', dir: 'auto' }, v)]))));
  function toast(msg, kind = 'info') {
    const el = h('div', { class: 'toast ' + kind, role: kind === 'error' ? 'alert' : 'status' }, msg);
    $('#toasts').append(el); setTimeout(() => el.remove(), kind === 'error' ? 9000 : 4000);
  }
  let pdfWarnings = { snap: null, list: [] }; // what typesetting found in the latest PDF of the active CV in its layout, for that content
  const validity = {}; // format id → { snap, r }: latest validation result (js/validate.js), shown while the resume is unchanged
  const note = (source, w) => (typeof w === 'string' ? { source, message: w } : Object.assign({ source }, w));
  /** Every warning about the active CV: { source, message, path? } — path = the field the data came from (a model path
   * with ids, so the form can show the warning there). Formats and the layout's own checks see the CV materialised with
   * ids; the PDF adds what only typesetting finds (page counts, fonts). */
  function allWarnings() {
    const out = [], model = current(), withIds = C.materialize(doc, activeCv, { ids: true });
    FORMAT_IDS.forEach((id) => { const f = PCV.formats[id]; if (f.warnings) f.warnings(withIds).forEach((w) => out.push(note(f.label, w))); });
    const lay = PCV.layouts[M.settings(withIds).layout || 'default'];
    if (lay && lay.warnings) lay.warnings(withIds).forEach((w) => out.push(note(layoutLabel(lay.id), w)));
    M.phoneWarnings(withIds).forEach((w) => out.push(note(t('warnings.source.phone'), w)));
    const snap = JSON.stringify(model);
    if (pdfWarnings.snap === snap) pdfWarnings.list.forEach((w) => out.push(note(t('warnings.source.pdf'), w))); // stale once the content changes
    FORMAT_IDS.forEach((id) => { const v = validity[id]; if (v && !v.r.ok && v.snap === snap) out.push(note(formatLabel(id), ui.note('warnings.invalid', { validator: v.r.validator, errors: v.r.errors.slice(0, 3).join('; '), more: v.r.errors.length > 3 ? 'yes' : 'no' }, { uiParams: { validator: validatorName(v.r), errors: v.r.errors.slice(0, 3).join('; '), more: v.r.errors.length > 3 ? 'yes' : 'no' } }))); });
    return out;
  }
  let warningsOpen = false;
  /** Warnings bound to a field show under it in the form; the list above the preview has them all, each bound one with a
   * link to its field (when the form shows it). */
  function renderWarnings() {
    const w = allWarnings();
    PCV.editor.showWarnings(w.filter((x) => x.path));
    const el = $('#warnings');
    el.hidden = !w.length;
    el.innerHTML = '';
    if (!w.length) return;
    const go = (path) => { showPane('edit'); PCV.editor.reveal(path); };
    el.append(h('details', { open: warningsOpen, ontoggle: (e) => { warningsOpen = e.target.open; } },
      h('summary', null, t('warnings.summary', { count: w.length })),
      h('ul', null, w.map((x) => h('li', null, h('b', null, t('warnings.item', { source: ui.label(x.source) })), h('span', { dir: ui.dirOfNote(x) }, ui.text(x)),
        x.path && PCV.editor.hasField(x.path) ? [' ', h('button', { type: 'button', class: 'link go-field', 'data-path': x.path, onclick: () => go(x.path) }, t('warnings.goToField'))] : null)))));
  }

  /* ---------- validation of generated files (js/validate.js): on every export and in the Formats tab ---------- */
  const validatable = (ids) => ids.filter((id) => PCV.validate && PCV.validate.formats.includes(id));
  const exportsOf = (ids) => Object.fromEntries(validatable(ids).map((id) => [id, PCV.formats[id].export(current())]));
  /** texts: { formatId: generated text }. Records the results (→ warnings) and, unless quiet, toasts failures. */
  async function checkFiles(texts, quiet) {
    const snap = JSON.stringify(current());
    const res = await Promise.all(Object.entries(texts).filter(([id]) => validatable([id]).length).map(async ([id, text]) => {
      let r;
      try { r = await PCV.validate(id, text); } catch (e) { console.error(e); r = { ok: false, validator: 'validator', errors: [ui.en('validate.selfFailed', { error: e.message })] }; }
      validity[id] = { snap, r };
      return [id, r];
    }));
    renderWarnings();
    const bad = res.filter(([, r]) => !r.ok);
    if (bad.length && !quiet) toast(t('validate.exportedInvalid', { list: bad.map(([id, r]) => t('validate.invalidItem', { format: formatLabel(id), error: r.errors[0], more: r.errors.length - 1 })).join(' · ') }), 'error');
    return res;
  }
  let validToken = 0;
  async function showValidity(id, text) {
    const el = $('#format-valid'), my = ++validToken;
    if (!el) return;
    el.textContent = t('formats.validating'); el.title = ''; el.dataset.state = 'pending';
    const [hit] = await checkFiles({ [id]: text }, true);
    if (my !== validToken) return;
    if (!hit) { el.textContent = ''; el.dataset.state = 'none'; return; }
    const r = hit[1];
    el.dataset.state = r.ok ? 'ok' : 'bad';
    el.replaceChildren(...ui.dom(r.ok ? t('formats.valid', { validator: validatorName(r) }) : t('formats.invalid', { validator: validatorName(r) })));
    el.title = r.ok ? '' : r.errors.join('\n');
    if (!r.ok) $('#format-notes').append(...r.errors.map((e) => h('li', { class: 'invalid' }, e)));
  }

  /* ---------- change handling ---------- */
  let saveT, previewT, pdfT, formatT, pdfIdle = null;
  /** The doc was edited in place (form): new entries get ids, views follow. The PDF is typeset again after every edit
   * (debounced), whichever tab is open: what only typesetting finds (page counts, overflow) stays among the warnings. */
  function changed(structural) {
    cur = null; C.ensureIds(doc);
    if (structural) renderEditor();
    clearTimeout(saveT); saveT = setTimeout(save, 400);
    dropUndo();
    clearTimeout(previewT); previewT = setTimeout(() => { renderPreview(); renderBar(); }, 120);
    schedulePDF(900);
    if (activeTab === 'formats') { clearTimeout(formatT); formatT = setTimeout(renderFormat, 300); }
  }
  /** Every replacement of the document goes through here: the Undo of "Load the other tab's version" goes with it. */
  function setDoc(d) { doc = d; cur = null; dropUndo(); }
  /** The doc was replaced or the active CV changed: refresh every view, including the open tab. */
  function refreshAll() { dropUndo(); refreshViews(); save(); }
  function refreshViews() {
    cur = null;
    renderBar(); renderEditor(); renderPreview();
    schedulePDF(50);
    clearTimeout(formatT);
    if (activeTab === 'formats') renderFormat();
  }

  /* ---------- saving: in this browser (localStorage), never over another tab's newer save ---------- */
  const HAD = 'polyglotcv:had'; // sessionStorage: this tab has read or written a saved document (see the file:// notices)
  /** The other tab's save stamp that the open conflict notice offers a choice against (null: no notice). */
  let conflict = null;
  /** A load known to have an empty, throwaway storage area (file://, below): nothing is saved, and the status says so. */
  let blankLoad = false;
  let leaving = false; // the person chose to reload and lose their edits: no "Leave site?" question
  let unreadable = !!rawStored && !C.readable(rawStored); // kept aside (…:unreadable) before the first save replaces it
  /** Edits in this tab that are not saved yet (json: the document as JSON, when the caller has it). */
  const dirty = (json) => saveT != null || (json || JSON.stringify(doc)) !== base;
  let savedKey = null; // the save status on screen (a message key: shown again when the UI language changes)
  const setSaved = (k) => { savedKey = k; const n = $('#saved'), v = k ? t(k) : ''; if (n.textContent !== v) n.textContent = v; }; // (a live region)
  const NOT_KEPT = 'save.notKept';
  /** Saves the document, unless another tab saved since this one last read or wrote (its stamp differs): then the
   *  other tab's version is shown when this tab has nothing unsaved, else the person chooses (showConflict).
   *  `keep` ("Keep mine"): the other save the notice offered; this tab's version is written over that one only, never
   *  over a save newer than it (then the notice asks again). */
  function save(keep) {
    clearTimeout(saveT); saveT = null;
    if (blankLoad) { setSaved(NOT_KEPT); return; }
    try {
      const json = JSON.stringify(doc), now = C.stampOf();
      if (now && !C.sameStamp(now, stamp) && !(keep && C.sameStamp(now, keep))) {
        if (keep) showConflict(now, true);
        else if (json === base && !conflict) adoptStored();
        else showConflict(now, !!conflict && !C.sameStamp(now, conflict)); // a newer save over an open notice: "again"
        return;
      }
      if (keep || !now || json !== base) {
        if (unreadable) { tryStore(() => localStorage.setItem(C.STORAGE_KEY + ':unreadable', rawStored)); unreadable = false; }
        stamp = C.save(doc, undefined, { rev: (now ? now.rev : 0) + 1, by: TAB }); base = json;
        dropUndo(); // the Undo of "Load the other tab's version" never goes back over a later change
        tryStore(() => sessionStorage.setItem(HAD, '1'));
      }
      localStorage.setItem(ACTIVE, activeCv || '');
      if (conflict) hideConflict();
      setSaved('save.saved');
    } catch (e) { setSaved('save.full'); }
  }
  /** Reads the stored stamp again: another tab's newer save is shown when this tab has nothing unsaved, else the
   *  notice asks. Runs on storage events and whenever the tab comes back (focus, shown, restored from the cache), since
   *  storage events can be missed. */
  function recheck() {
    if (blankLoad) return;
    const now = tryStore(() => C.stampOf(), null);
    if (!now || C.sameStamp(now, stamp) || (conflict && C.sameStamp(now, conflict))) return;
    // the same revision as this tab's own save, by another tab: both saved at once and this tab's save was replaced
    const race = stamp && stamp.by === TAB && now.rev === stamp.rev;
    if (race || conflict || dirty()) showConflict(now, !!conflict); else adoptStored(); // (an open notice: it changed again)
  }
  /** Shows the stored document (another tab's save) in place of this tab's. */
  function adoptStored() {
    clearTimeout(saveT); saveT = null;
    const raw = localStorage.getItem(C.STORAGE_KEY), one = { getItem: () => raw };
    if (!raw) return;
    setDoc(C.load(one)); stamp = C.stampOf(one); base = JSON.stringify(doc);
    if (!cvs().some((c) => c.id === activeCv)) activeCv = null;
    hideConflict();
    refreshViews();
    setSaved('save.fromOtherTab');
  }
  const timeOf = (at) => { const d = new Date(at); return isNaN(d) ? null : d; };
  /** A non-modal notice: another tab saved (`now`: its stamp) while this one has unsaved edits. Nothing is saved here
   *  until the person chooses (edits go on meanwhile). `again`: it saved again since the notice was shown. */
  function showConflict(now, again) {
    conflict = now;
    dropUndo();
    setSaved('save.conflict');
    const when = timeOf(now.at);
    const text = [h('b', null, t(again ? 'storage.conflictAgain' : 'storage.conflict')), h('span', null, t('storage.conflictDetail', when ? { hasTime: 'yes', time: when } : { hasTime: 'no' }))];
    redraw.conflict = () => showConflict(now, again);
    const old = $('#storage-conflict');
    if (old) {
      old.querySelector('p').replaceChildren(...text);
      const [a, b] = old.querySelectorAll('.notice-actions button');
      a.textContent = t('storage.loadTheirs'); b.textContent = t('storage.keepMine');
      return;
    }
    $('#notices').append(h('div', { class: 'notice', id: 'storage-conflict' },
      h('p', { role: 'alert' }, text),
      h('div', { class: 'notice-actions' },
        h('button', { type: 'button', class: 'btn', onclick: loadTheirs }, t('storage.loadTheirs')),
        h('button', { type: 'button', class: 'btn', onclick: () => save(conflict) }, t('storage.keepMine')))));
  }
  function hideConflict() {
    conflict = null; redraw.conflict = null;
    const n = $('#storage-conflict');
    if (n) { const back = n.contains(document.activeElement); n.remove(); if (back) $('#switcher-btn').focus({ preventScroll: true }); }
  }
  /** "Load the other tab's version": this tab's version is kept for one Undo, until the document changes again (an
   *  edit, or any change that is saved or refreshes every view). */
  function loadTheirs() {
    const mine = doc, mineCv = activeCv;
    adoptStored();
    dropUndo();
    const undo = h('button', { type: 'button', class: 'btn', onclick: () => { setDoc(mine); activeCv = mineCv; refreshAll(); } }, t('storage.undo'));
    $('#notices').append(h('div', { class: 'notice', id: 'storage-undo' },
      h('p', { role: 'status', 'data-i18n': 'storage.undoText' }, t('storage.undoText')),
      h('div', { class: 'notice-actions' }, undo, h('button', { type: 'button', class: 'btn ghost', 'data-i18n': 'notice.dismiss', onclick: () => dropUndo(true) }, t('notice.dismiss')))));
    undo.setAttribute('data-i18n', 'storage.undo');
    undo.focus({ preventScroll: true });
  }
  function dropUndo(refocus) {
    const n = $('#storage-undo');
    if (n) { n.remove(); if (refocus) $('#switcher-btn').focus({ preventScroll: true }); }
  }
  window.addEventListener('storage', (e) => {
    if (e.storageArea === localStorage && (e.key === null || e.key === C.STORAGE_KEY)) recheck();
  });
  window.addEventListener('focus', recheck);
  window.addEventListener('pageshow', (e) => { if (e.persisted) recheck(); });
  // a pending save is written at once when the page is hidden (another tab, another app, closing on phones) or left;
  // during a conflict or in an empty-storage load nothing is written, so leaving with edits asks first
  const flush = () => { if (saveT != null) save(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else recheck(); });
  window.addEventListener('beforeunload', (e) => {
    if (leaving || !(conflict || blankLoad) || !dirty()) return;
    e.preventDefault(); e.returnValue = '';
  });
  /** Shows the master (null) or a CV. */
  function switchTo(cvId) {
    activeCv = cvId != null && cvs().some((c) => c.id === cvId) ? cvId : null;
    refreshAll();
  }
  /** Replace everything: the doc becomes `json` (a backup, a resume, a sample), showing the CV it brings if `showCv`. */
  function replaceAll(json, showCv) {
    setDoc(C.migrate(json));
    switchTo(showCv && cvs().length ? cvs()[0].id : null);
  }

  /* ---------- questions (modal dialogs) ---------- */
  /** Asks in a dialog.ask; resolves to { value, form } for the button pressed, or null (Cancel, Escape).
   * buttons: [[value, label, class]]; body: extra elements (fields, read from `form`); validate(form, value) → false keeps
   * the dialog open. */
  function ask({ id, title, text, body, buttons = [], cancel = t('dialog.cancel'), list, wide, validate }) {
    return new Promise((resolve) => {
      const tid = (id || 'ask') + '-heading';
      const form = h('form', { method: 'dialog' }, h('h2', { id: tid }, title), text ? h('p', null, text) : null, body || null,
        h('div', { class: 'ask-actions' + (list ? ' list' : '') },
          buttons.map(([value, label, cls, attrs]) => h('button', Object.assign({ type: 'submit', value, class: 'btn ' + (cls || '') }, attrs), label)),
          cancel ? h('button', { type: 'submit', value: '', class: 'btn ghost', formnovalidate: true }, cancel) : null));
      const dlg = h('dialog', { class: 'ask' + (wide ? ' wide' : ''), id, 'aria-labelledby': tid }, form);
      if (validate) form.addEventListener('submit', (e) => { if (e.submitter && e.submitter.value && !validate(form, e.submitter.value)) e.preventDefault(); });
      dlg.addEventListener('close', () => { const v = dlg.returnValue; dlg.remove(); resolve(v ? { value: v, form } : null); });
      document.body.append(dlg);
      dlg.showModal();
    });
  }
  const field = (label, el, hint) => h('div', { class: 'field' }, h('label', { for: el.id }, label), el, hint ? h('small', null, hint) : null);
  const canonLocale = PCV.editor.localeTag; // a language code we know a name for, else null

  /* ---------- the bar ("Editing: …") and the CV switcher ---------- */
  /** The master's name in the CV switcher is the interface's text, never cut short: only when the bar has no room for it
   *  (a long name with a to-review count on a narrow phone) the decorative ¶ gives its room. A CV's own title may be
   *  ellipsized, as before. */
  function fitBar() {
    const bar = $('header.bar'), tt = $('#switcher-title');
    if (!bar || !tt) return;
    bar.classList.remove('tight', 'tighter');
    if (activeRecord()) return;
    // (with room to spare: text metrics differ a little between systems, so it must fit with 8 px more)
    const short = () => { tt.style.paddingInlineEnd = '8px'; const s = tt.scrollWidth > tt.clientWidth + 1; tt.style.paddingInlineEnd = ''; return s; };
    if (short()) bar.classList.add('tight');
    if (short()) bar.classList.add('tighter');
  }
  window.addEventListener('resize', () => fitBar());
  if (document.fonts) { if (document.fonts.ready) document.fonts.ready.then(() => fitBar()); if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => fitBar()); }
  /** A validator's name in the interface's language (its English name, r.validator, is for agents and files). */
  const validatorName = (r) => (r.label && ui.has(r.label.key) ? t(r.label.key, r.label.params) : r.validator);
  function renderBar() {
    const cv = activeRecord(), title = cv ? cv.title : t('cv.master');
    const bar = $('#editing-title'), text = t('bar.editing', { title });
    // live region: announced when the CV changes. Only the title may be cut short (ellipsis), never “Editing:”.
    if (ui.plain(bar.textContent) !== ui.plain(text)) bar.replaceChildren(...ui.parts('bar.editing', { title: h('span', { class: 'editing-name', translate: cv ? 'no' : null }, title) }).map((x) => (typeof x === 'string' ? h('span', null, x) : x)));
    $('#open-settings').hidden = !cv;
    labelPreview(title);
    $('#switcher-title').textContent = title;
    if (cv) $('#switcher-title').setAttribute('translate', 'no'); else $('#switcher-title').removeAttribute('translate'); // (the person's title)
    $('#switcher-btn').title = t('switcher.buttonTitle', { title });
    const counts = new Map(cvs().map((c) => [c.id, C.reviewCount(doc, c.id)]));
    const total = [...counts.values()].reduce((a, b) => a + b, 0), badge = $('#switcher-count');
    badge.hidden = !total;
    badge.replaceChildren(ui.number(total), h('span', { class: 'sr-only' }, ' ' + t('switcher.toReviewSr', { count: total })));
    fitBar(); requestAnimationFrame(() => fitBar()); // (and once laid out)
    const radio = (id, name, detail) => h('button', { type: 'button', role: 'menuitemradio', tabindex: '-1', 'aria-checked': String(id === activeCv), onclick: () => { closeMenus(true); switchTo(id); } },
      h('b', id ? { translate: 'no' } : null, name), h('span', null, detail));
    const act = (label, run, cls) => h('button', { type: 'button', role: 'menuitem', tabindex: '-1', class: cls, onclick: () => { closeMenus(true); run(); } }, label);
    $('#switcher-menu').replaceChildren(
      radio(null, t('cv.master'), t('switcher.masterDetail')),
      ...cvs().map((c) => { const n = counts.get(c.id); return radio(c.id, c.title, n ? t('switcher.toReview', { count: n }) : t('switcher.cvDetail', { layout: ui.label(layoutLabel(c.settings.layout)), locale: c.settings.locale })); }),
      h('hr', { role: 'separator' }),
      act(t('switcher.newCv'), newCV),
      ...(cv ? [h('hr', { role: 'separator' }), h('div', { class: 'menu-group', role: 'presentation' }, t('switcher.thisCv')),
        act(t('switcher.duplicate'), () => switchTo(C.duplicateCV(doc, cv.id))), act(t('switcher.rename'), () => renameCV(cv)), act(t('switcher.delete'), () => deleteCV(cv), 'danger')] : []));
    if (panel && !panel.hidden) renderExport(); // (the CV's title and layout)
  }

  /* ---------- CVs: new, rename, delete ---------- */
  async function newCV() {
    const lay = h('select', { id: 'new-cv-layout' }, Object.values(PCV.layouts).map((l) => h('option', { value: l.id }, layoutLabel(l.id))));
    const loc = h('input', { id: 'new-cv-locale', list: 'locales', value: doc.meta.polyglotcv.locale || 'en', autocomplete: 'off', spellcheck: 'false', required: true });
    const to = h('input', { id: 'new-cv-applying', autocomplete: 'off', placeholder: t('newCv.applyingPlaceholder') });
    const ti = h('input', { id: 'new-cv-title', autocomplete: 'off', translate: 'no' }); // (its placeholder: the default title, in the CV's language)
    const hint = h('small', null);
    const sync = () => {
      ti.placeholder = C.defaultTitle(lay.value, loc.value.trim(), to.value.trim());
      hint.textContent = layoutDescription(lay.value);
    };
    [lay, loc, to].forEach((x) => x.addEventListener('input', sync)); sync();
    const r = await ask({ id: 'new-cv', title: t('newCv.title'), text: t('newCv.text'),
      body: h('div', { class: 'fields' }, field(t('newCv.layout'), lay), hint, field(t('newCv.language'), loc, t('newCv.languageHint')), field(t('newCv.applying'), to, t('newCv.applyingHint')), field(t('newCv.cvTitle'), ti, t('newCv.cvTitleHint'))),
      buttons: [['create', t('newCv.create'), 'primary']],
      validate: () => { const ok = !!canonLocale(loc.value); loc.setCustomValidity(ok ? '' : t('newCv.invalidLanguage')); if (!ok) loc.reportValidity(); return ok; } });
    if (!r) return;
    const id = C.createCV(doc, { layout: lay.value, locale: canonLocale(loc.value), applyingTo: to.value, title: ti.value });
    switchTo(id);
    toast(t('toast.created', { title: activeRecord().title }));
  }
  async function renameCV(cv) {
    const ti = h('input', { id: 'rename-cv-title', value: cv.title, autocomplete: 'off' });
    const r = await ask({ id: 'rename-cv', title: t('rename.title'), body: field(t('newCv.cvTitle'), ti), buttons: [['ok', t('rename.ok'), 'primary']] });
    if (r && C.renameCV(doc, cv.id, ti.value)) refreshAll();
  }
  async function deleteCV(cv) {
    const r = await ask({ title: withOwn('delete.title', {}, { title: cv.title }), text: t('delete.text'),
      buttons: [['delete', t('delete.ok'), 'danger']] });
    if (r && C.deleteCV(doc, cv.id)) { switchTo(null); toast(withOwn('toast.deleted', {}, { title: cv.title })); }
  }

  /* ---------- side: the form (the master or the active CV; typing edits the master) and the CV's settings ---------- */
  function renderEditor() { PCV.editor.render($('#editor'), { doc, cvId: activeCv, lang: ui.intl }, changed); }
  /** The "This CV" button of the bar: opens the panel at the end of the form and moves to its first setting. */
  $('#open-settings').addEventListener('click', () => { showPane('edit'); PCV.editor.reveal('settings.layout'); });

  /* ---------- preview tabs ---------- */
  let activeTab = 'preview';
  /* The preview uses the same per-script fonts as the PDF: fetched (and cached) in the background while typing. */
  const previewFonts = new Set();
  let prefetchT = null;
  function prefetchFonts() {
    clearTimeout(prefetchT);
    prefetchT = setTimeout(async () => {
      try {
        const { fonts } = await PCV.pdf.prefetch(current());
        let added = false;
        for (const f of fonts) {
          if (previewFonts.has(f.key)) continue;
          previewFonts.add(f.key); added = true;
          const fam = 'PCV Fallback ' + f.key;
          for (const [bytes, weight] of [[f.regular, '100 500'], [f.bold || f.regular, '600 900']]) {
            try { const ff = new FontFace(fam, bytes, { weight }); document.fonts.add(ff); await ff.load(); } catch (e) { /* system fonts will do */ }
          }
        }
        if (added) document.documentElement.style.setProperty('--pcv-fallback', [...previewFonts].map((k) => `"PCV Fallback ${k}"`).join(','));
      } catch (e) { /* offline: retried on the next edit and when the PDF is built */ }
    }, 1200);
  }
  function renderPreview() {
    const model = current();
    prefetchFonts();
    $('#page').innerHTML = PCV.render.render(model);
    const art = $('#page .pcv-resume'); if (art) art.dataset.paper = model.meta.polyglotcv.paper;
    fitPage();
    document.documentElement.style.setProperty('--paper-w', model.meta.polyglotcv.paper === 'Letter' ? '8.5in' : '210mm');
    renderWarnings();
  }
  /** Builds the PDF of the active CV (opts.layout: in another layout). Built from the CV with its ids, so what typesetting
   * finds names the entries of the form; the embedded files come from the plain CV. Only a PDF in the CV's own layout
   * adds to its warnings, and only while the content is unchanged. */
  async function makePDF(opts = {}) {
    const model = current(), snap = JSON.stringify(model);
    const res = await PCV.pdf.build(C.materialize(doc, activeCv, { ids: true }), Object.assign({ data: model, attachments: embedOn() }, opts));
    if (!opts.layout || opts.layout === (M.settings(model).layout || 'default')) { pdfWarnings = { snap, list: res.typesetWarnings }; renderWarnings(); }
    return res;
  }
  /* The preview PDF: rebuilt (fast compression) when the content changed; shown when the Preview is on screen. */
  let pdfBusy = false;
  const pdf = { key: null, bytes: null, n: 0, shown: 0, pages: 0 }; // n: PDFs built so far; shown: the one on screen
  /** The Preview's text alternative for screen readers: the CV's title and the page count (the pages are canvases). */
  function labelPreview(title) {
    const tt = title || (activeRecord() ? activeRecord().title : t('cv.master'));
    $('#pdf-view').setAttribute('aria-label', t('preview.label', { title: tt, pages: pdf.pages || 0 }));
  }
  /** Is the Preview on screen (its tab chosen and, on a phone, the Preview pane shown)? */
  const previewVisible = () => activeTab === 'preview' && $('#pdf-view').getClientRects().length > 0;
  /** Typesets the preview PDF after `ms`; while the Preview is hidden (Formats tab, Edit pane on a phone) later and only
   * when the browser is idle, so typing stays smooth — still after every edit, which keeps PDF warnings current. */
  function schedulePDF(ms) {
    clearTimeout(pdfT);
    if (pdfIdle && window.cancelIdleCallback) cancelIdleCallback(pdfIdle);
    pdfIdle = null;
    if (previewVisible()) { pdfT = setTimeout(renderPDF, ms); return; }
    pdfT = setTimeout(() => {
      if (window.requestIdleCallback) pdfIdle = requestIdleCallback(() => { pdfIdle = null; renderPDF(); }, { timeout: 2000 });
      else renderPDF();
    }, Math.max(ms, 2500));
  }
  async function renderPDF() {
    if (pdfBusy) { schedulePDF(500); return; }
    const key = JSON.stringify(C.materialize(doc, activeCv, { ids: true })) + embedOn(); // everything the PDF is made from
    if (key === pdf.key) { showPDF(); return; }
    pdfBusy = true; setStatus('preview.typesetting');
    try {
      const { bytes, pages } = await makePDF({ compress: 'fast' });
      Object.assign(pdf, { key, bytes, n: pdf.n + 1, pages });
      labelPreview();
      setStatus('preview.status', { pages, size: ((kb) => () => ui.label(t('preview.size', { kb })))((bytes.length / 1024).toFixed(0)), embed: embedOn() ? 'yes' : 'no' });
      showPDF();
    } catch (e) { console.error(e); pdf.key = null; setStatus('preview.error', { error: ui.errorText(e) }); }
    finally { pdfBusy = false; }
  }
  /** Puts the latest PDF on screen, if the Preview is visible (else when it becomes visible). */
  function showPDF() {
    const view = $('#pdf-view');
    if (!pdf.bytes || pdf.shown === pdf.n || !previewVisible()) return;
    pdf.shown = pdf.n;
    PCV.preview.show(view, pdf.bytes).catch((e) => { console.error(e); pdf.shown = 0; setStatus('preview.showFailed', { error: e.message }); });
  }
  let activeFormat = 'jsonresume';
  function renderFormat() {
    const f = PCV.formats[activeFormat], model = current();
    let text;
    try { text = f.export(model); } catch (e) { text = t('formats.exportError', { error: e.message }); console.error(e); }
    $('#format-code').textContent = text;
    const web = activeFormat === 'hresume'; // the web page is shown as a page
    $('#format-code').hidden = web; $('#page').hidden = !web;
    if (web) fitPage();
    const ws = f.warnings ? f.warnings(model) : [];
    $('#format-notes').innerHTML = '';
    $('#format-notes').append(...ws.map((w) => h('li', { dir: ui.dirOfNote(w) }, ui.text(w)))); // (a catalog message in the interface's direction, even when it starts with a name in Latin letters)
    showValidity(activeFormat, text);
  }
  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b === btn));
    document.querySelectorAll('.tab-panel').forEach((p) => (p.hidden = p.id !== 'tab-' + activeTab));
    if (activeTab === 'preview') schedulePDF(0); // typesets now if a hidden rebuild is still waiting, else just shows
    if (activeTab === 'formats') renderFormat();
  }));
  const fmtSel = $('#format-select');
  // the pages are pictures: a text version of the same CV is one step away
  $('#read-as-text').addEventListener('click', () => {
    activeFormat = 'hresume'; fmtSel.value = 'hresume';
    document.querySelector('[data-tab="formats"]').click();
    $('#format-select').focus();
  });
  function formatOptions() {
    fmtSel.replaceChildren(...FORMAT_IDS.map((id) => h('option', { value: id }, t('formats.option', { format: formatLabel(id), file: PCV.formats[id].filename }))));
    fmtSel.value = activeFormat;
  }
  formatOptions();
  fmtSel.addEventListener('change', (e) => { activeFormat = e.target.value; renderFormat(); });
  $('#format-copy').addEventListener('click', async () => { await navigator.clipboard.writeText($('#format-code').textContent); toast(t('toast.copied')); });
  $('#format-download').addEventListener('click', () => downloadFormat(activeFormat));

  /* ---------- export: always the CV being viewed ---------- */
  /** ASCII file name (browsers silently replace non-ASCII download names with "download"). File *contents* keep
   *  every character; names in non-Latin scripts fall back to "resume". */
  function fileBase() {
    const MAP = { 'đ': 'd', 'Đ': 'D', 'ø': 'o', 'Ø': 'O', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ß': 'ss', 'ł': 'l', 'Ł': 'L', 'þ': 'th', 'Þ': 'Th', 'ð': 'd', 'ı': 'i', 'ħ': 'h' };
    const n = (M.displayName(current().basics) || '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x00-\x7f]/g, (c) => MAP[c] || ' ');
    const out = n.replace(/[^A-Za-z0-9 ._'-]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 60);
    return /[A-Za-z]/.test(out) ? out : 'resume';
  }
  /* The machine-readable data inside the PDF, the Word document and the Markdown file (the five data files, the end note
   * naming their standards) is the person's choice, kept with the document (meta.polyglotcv.embedData: false = leave it
   * out; never in a CV's exports) and the same for every CV. The ZIP's own data files do not depend on it. */
  const embedOn = () => doc.meta.polyglotcv.embedData !== false;
  function setEmbed(on) {
    if (on) delete doc.meta.polyglotcv.embedData; else doc.meta.polyglotcv.embedData = false;
    save(); pdf.key = null; schedulePDF(300); renderExport();
  }
  const layoutOf = (engine) => { const id = current().meta.polyglotcv.layout; return engine[id] ? id : 'default'; };
  const suffix = (id) => (id === 'default' ? '' : '-' + id);
  /** The exported PDF of the CV being viewed (in its layout, maximum compression) and its file name. */
  async function exportedPDF(embed = embedOn()) {
    const id = layoutOf(PCV.layouts);
    const { bytes } = await makePDF({ compress: 'max', layout: id, attachments: embed });
    return { bytes, name: fileBase() + suffix(id) + '.pdf' };
  }
  /** The Word document of the CV being viewed (in its layout, the same content and embedded files as the PDF) and its
   *  file name. */
  async function exportedDOCX(embed = embedOn()) {
    const id = layoutOf(PCV.docxLayouts);
    const { bytes } = await PCV.docx.build(C.materialize(doc, activeCv, { ids: true }), { data: current(), layout: id, compress: 'max', attachments: embed });
    return { bytes, name: fileBase() + suffix(id) + '.docx' };
  }
  /** The Markdown file of the CV being viewed (its layout's content and order; the data files at the end unless left out). */
  function exportedMD(embed = embedOn()) {
    const { text, layout } = PCV.markdown.build(current(), { embed });
    return { text, name: fileBase() + suffix(layout) + '.md' };
  }
  /** Everything as one ZIP: the PDF, the Word document and the Markdown file (with or without their embedded data, as
   *  chosen), plus each data file on its own (always). */
  async function exportedZip(embed = embedOn()) {
    const files = FORMAT_IDS.map((id) => ({ name: PCV.formats[id].filename, data: PCV.formats[id].export(current()) }));
    const texts = Object.fromEntries(FORMAT_IDS.map((id, i) => [id, files[i].data]));
    await PCV.markdown.ready;
    const pdfFile = await exportedPDF(embed), word = await exportedDOCX(embed), md = exportedMD(embed);
    files.unshift({ name: pdfFile.name, data: pdfFile.bytes }, { name: word.name, data: word.bytes }, { name: md.name, data: md.text });
    await window.zopfli.ready;
    const blob = U.zip(files, { deflate: (d) => window.zopfli.deflateRawSync(d), comment: `${PCV.GENERATOR} — ${files.length} files` });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), name: fileBase() + '-resume.zip', texts };
  }

  /** Every package the Export panel offers: id, name, what it is, MIME type, extension; make(embed) → { data, name, texts? }
   *  (data: bytes or text). `embeds`: carries the machine-readable data unless left out. */
  const PACKAGES = [
    { id: 'pdf', get name() { return t('export.pdf.name'); }, get noun() { return t('export.pdf.noun'); }, mime: 'application/pdf', ext: '.pdf', embeds: true, get busy() { return t('export.pdf.busy'); }, make: async (e) => { const r = await exportedPDF(e); return { data: r.bytes, name: r.name }; } },
    { id: 'docx', get name() { return t('export.docx.name'); }, get noun() { return t('export.docx.noun'); }, mime: PCV.docx.mime, ext: '.docx', embeds: true, get busy() { return t('export.docx.busy'); }, make: async (e) => { const r = await exportedDOCX(e); return { data: r.bytes, name: r.name }; } },
    { id: 'md', get name() { return t('export.md.name'); }, get noun() { return t('export.md.noun'); }, mime: PCV.markdown.mime, ext: '.md', embeds: true, text: true, make: async (e) => { await PCV.markdown.ready; const r = exportedMD(e); return { data: r.text, name: r.name }; } },
    { id: 'zip', get name() { return t('export.zip.name'); }, get noun() { return t('export.zip.noun'); }, mime: 'application/zip', ext: '.zip', get busy() { return t('export.zip.busy'); }, make: async (e) => { const r = await exportedZip(e); return { data: r.bytes, name: r.name, texts: r.texts }; } },
    ...FORMAT_IDS.map((id) => ({ id, get name() { return formatLabel(id); }, get noun() { return id === 'hresume' ? t('export.hresume.noun') : t('export.data.noun', { format: formatLabel(id) }); }, mime: PCV.formats[id].mime, ext: '.' + PCV.formats[id].filename.split('.').pop(), text: true, data: true,
      make: async () => { const text = PCV.formats[id].export(current()); return { data: text, name: fileBase() + '-' + PCV.formats[id].filename, texts: { [id]: text } }; } })),
  ];
  const pkg = (id) => PACKAGES.find((p) => p.id === id);
  const mimeOf = (p) => (p.text ? p.mime + ';charset=utf-8' : p.mime);
  /** Text larger than this is not offered for sharing as text: an Android share intent carries at most about 1 MB, and
   *  messaging apps cut long texts (WhatsApp at 65,536 characters; a photo makes resume.json and the Markdown file 100 KB
   *  and more). */
  const SHARE_TEXT_MAX = 64 * 1024;
  /** The text of a text package as it would be shared, made now (no file name, no validation). The Markdown file's text
   *  leaves the photo out of its data when only that brings it within SHARE_TEXT_MAX (noPhoto: true). → { text, noPhoto } */
  let mdMemo = { model: null, embed: null, z: null, r: null }; // (the Markdown text for the panel's rows, made once per state)
  const shareTextOf = (p) => {
    if (p.id !== 'md') return { text: PCV.formats[p.id].export(current()), noPhoto: false };
    // (made again once the data can be compressed: sizes, and so the text share and the photo's place, change with it)
    if (mdMemo.model !== current() || mdMemo.embed !== embedOn() || mdMemo.z !== PCV.markdown.compressing()) {
      const m = current(), embed = embedOn(), full = PCV.markdown.build(m, { embed }).text;
      const lean = embed && m.basics && m.basics.image && U.enc(full).length > SHARE_TEXT_MAX ? PCV.markdown.build(m, { embed, photo: false }).text : null;
      mdMemo = { model: m, embed, z: PCV.markdown.compressing(), r: lean ? { text: lean, noPhoto: true } : { text: full, noPhoto: false } };
    }
    return mdMemo.r;
  };
  /** How a package can be shared on this device: 'file' (Web Share with files of its type), 'text' (its text, where
   *  only text can be shared: phones that refuse .md or .json files; up to SHARE_TEXT_MAX bytes), or null. */
  function shareMode(p) {
    if (!navigator.share) return null;
    try { if (navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], 'resume' + p.ext, { type: p.mime })] })) return 'file'; } catch (e) { /* no file sharing */ }
    try { if (p.text && (!navigator.canShare || navigator.canShare({ text: 'resume', title: 'resume' })) && U.enc(shareTextOf(p).text).length <= SHARE_TEXT_MAX) return 'text'; } catch (e) { /* no sharing */ }
    return null;
  }
  /** Downloads (how: 'download') or shares (how: 'share') a package of the CV being viewed; embed: whether the PDF, Word
   *  and Markdown files carry the machine-readable data (default: the person's choice). */
  async function deliver(id, how = 'download', embed = embedOn(), rethrow = false) {
    const p = pkg(id);
    if (!p) throw new Error('Unknown format: ' + id);
    if (p.busy) toast(p.busy);
    let file;
    try { file = await p.make(embed); }
    catch (e) { toast(t('export.failed', { name: p.name, error: ui.errorText(e) }), 'error'); if (rethrow) throw e; console.error(e); return; }
    if (how === 'share') await shareFile(p, file);
    else U.download(file.name, file.data, mimeOf(p));
    await checkFiles(file.texts || exportsOf(FORMAT_IDS), how === 'share');
  }
  async function shareFile(p, file) {
    const title = M.displayName(current().basics) || t('share.untitled');
    const mode = shareMode(p), lean = mode === 'text' && p.id === 'md' && shareTextOf(p).noPhoto;
    const data = mode === 'file' ? { files: [new File([file.data], file.name, { type: p.mime })], title } : { text: lean ? shareTextOf(p).text : file.data, title };
    if (lean) toast(t('share.noPhoto'));
    const share = async () => { try { await navigator.share(data); return true; } catch (e) { if (e.name === 'NotAllowedError') return false; if (e.name !== 'AbortError') toast(t('share.failed', { error: e.message }), 'error'); return true; } };
    // Making the file can outlast the tap that allows sharing: then one more tap shares the ready file.
    if (!await share() && await ask({ id: 'share-ready', title: t('share.ready', { noun: p.noun }), text: file.name, buttons: [['share', t('share.button', { noun: p.noun }), 'primary']] })) await share();
  }
  const downloadFormat = (id) => deliver(id, 'download');

  /* ---------- the Export panel: every package with Download (and Share where the device can share it), and the choice
   * of machine-readable data. A non-modal dialog under the Export button (a sheet on phones); Tab, arrow keys, Escape. */
  const panel = $('#export-panel'), exportBtn = $('#export-btn');
  let dataOpen = false;
  function renderExport() {
    if (!panel) return;
    const keep = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const embed = embedOn(), layout = ui.label(layoutLabel(layoutOf(PCV.layouts)));
    const cv = activeRecord(), title = cv ? cv.title : t('cv.master');
    const inside = embed ? 'yes' : 'no';
    const detail = { pdf: t('export.detail.layout', { layout, inside }), docx: t('export.detail.layout', { layout, inside }), md: t('export.detail.md', { inside }),
      zip: t('export.detail.zip', { inside }) };
    const row = (p) => {
      const mode = shareMode(p), did = 'export-d-' + p.id;
      return h('li', { class: 'pkg', 'data-pkg': p.id },
        h('div', { class: 'pkg-text' }, h('span', { class: 'pkg-name' }, p.data && p.id !== 'hresume' ? h('span', { translate: 'no' }, p.name) : p.name, h('span', { class: 'pkg-ext', translate: 'no' }, h('bdi', { dir: 'ltr' }, p.ext))), detail[p.id] ? h('span', { class: 'pkg-detail', id: did }, detail[p.id]) : h('span', { class: 'pkg-detail', id: did, translate: 'no' }, PCV.formats[p.id].filename)),
        h('div', { class: 'pkg-actions' },
          mode ? h('button', { type: 'button', class: 'btn ghost pkg-share', 'data-key': 'share-' + p.id, id: 'export-share-' + p.id, 'aria-label': t(mode === 'file' ? 'export.shareLabel' : 'export.shareTextLabel', { name: p.name }), 'aria-describedby': did, onclick: () => { closeExport(true); deliver(p.id, 'share'); } }, t(mode === 'file' ? 'export.share' : 'export.shareText')) : null,
          h('button', { type: 'button', class: 'btn pkg-download', 'data-key': 'download-' + p.id, id: 'export-' + p.id, 'aria-label': t('export.downloadLabel', { name: p.name }), 'aria-describedby': did, onclick: () => { closeExport(true); deliver(p.id, 'download'); } }, t('export.download'))));
    };
    const docs = PACKAGES.filter((p) => p.embeds), data = PACKAGES.filter((p) => p.data);
    const toggle = h('input', { type: 'checkbox', role: 'switch', id: 'export-embed', 'data-key': 'embed', checked: embed, 'aria-describedby': 'export-embed-note', onchange: (e) => setEmbed(e.target.checked) });
    panel.replaceChildren(
      h('div', { class: 'export-head' }, h('h2', { id: 'export-title' }, t('export.title'), ' ', h('span', { class: 'export-cv', translate: cv ? 'no' : null }, t('export.cvTitle', { title }))),
        h('button', { type: 'button', class: 'icon export-close', 'data-key': 'close', 'aria-label': t('dialog.close'), onclick: () => closeExport(true) }, '✕')),
      h('section', { class: 'export-docs', 'aria-labelledby': 'export-docs-h' },
        h('h3', { id: 'export-docs-h', class: 'export-group' }, t('export.documents')),
        h('ul', { class: 'pkgs' }, docs.map(row)),
        h('label', { class: 'embed', for: 'export-embed' }, toggle, h('span', { class: 'embed-text' }, h('b', null, t('export.embed')),
          h('span', { id: 'export-embed-note' }, t('export.embedNote'))))),
      h('section', { class: 'export-all', 'aria-labelledby': 'export-all-h' },
        h('h3', { id: 'export-all-h', class: 'export-group' }, t('export.everything')),
        h('ul', { class: 'pkgs' }, row(pkg('zip')))),
      h('section', { class: 'export-data' },
        h('h3', { class: 'export-group' }, h('button', { type: 'button', class: 'export-more', id: 'export-data-btn', 'data-key': 'data', 'aria-expanded': String(dataOpen), 'aria-controls': 'export-data',
          onclick: () => { dataOpen = !dataOpen; renderExport(); } }, h('span', { class: 'caret', 'aria-hidden': 'true' }), ...((c) => (/^[\u3000-\u303f\uff00-\uffef]/.test(c) // (a full-width count joins the words: no flex gap before its own bracket)
            ? [h('span', null, t('export.dataFiles'), h('span', { class: 'export-count' }, c))] : [t('export.dataFiles'), h('span', { class: 'export-count' }, ' ' + c)]))(t('export.count', { count: data.length })))),
        h('ul', { class: 'pkgs', id: 'export-data', hidden: !dataOpen }, data.map(row))));
    const back = keep && panel.querySelector(`[data-key="${keep}"]`);
    if (back) back.focus();
  }
  const exportOpen = () => !panel.hidden;
  function openExport() {
    closeMenus(false);
    renderExport();
    panel.hidden = false; exportBtn.setAttribute('aria-expanded', 'true');
    (panel.querySelector('.pkg-download') || panel).focus();
  }
  function closeExport(refocus) {
    if (!panel || panel.hidden) return;
    panel.hidden = true; exportBtn.setAttribute('aria-expanded', 'false');
    if (refocus) exportBtn.focus();
  }
  exportBtn.addEventListener('click', (e) => { e.stopPropagation(); if (exportOpen()) closeExport(false); else openExport(); });
  exportBtn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); openExport(); } });
  panel.addEventListener('click', (e) => e.stopPropagation());
  panel.addEventListener('keydown', (e) => {
    const all = [...panel.querySelectorAll('button, input')].filter((x) => !x.closest('[hidden]'));
    const i = all.indexOf(document.activeElement);
    const go = (j) => { e.preventDefault(); all[(j + all.length) % all.length].focus(); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeExport(true); }
    else if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(-1);
  });
  // a non-modal dialog: leaving it (Tab past its end, a click elsewhere) closes it
  panel.addEventListener('focusout', (e) => { if (e.relatedTarget && !panel.contains(e.relatedTarget) && e.relatedTarget !== exportBtn) closeExport(false); });

  const item = (title, detail, run, id, attrs) => h('button', Object.assign({ type: 'button', role: 'menuitem', tabindex: '-1', id, onclick: () => { closeMenus(true); run(); } }, attrs), h('b', null, title), h('span', null, detail));

  /* ---------- ⋯: import, backup, samples, source, language, about ---------- */
  function moreMenu() {
    const cur = ui.languages().find((l) => l.tag === ui.lang);
    $('#more-menu').replaceChildren(
      item(t('more.import'), t('more.importDetail'), () => $('#import-input').click()),
      item(t('more.backup'), t('more.backupDetail'), backupAll),
      item(t('more.samples'), t('more.samplesDetail'), samples),
      item(t('more.source'), t('more.sourceDetail'), editSource),
      item(t('more.language'), cur ? cur.name : ui.lang, chooseLanguage, 'more-language', { 'data-lang-detail': '' }),
      item(t('more.about'), t('more.aboutDetail'), about),
    );
    const d = $('#more-language span'); if (d) { d.lang = ui.tagOf(ui.lang); d.dir = ui.dir; d.setAttribute('translate', 'no'); }
  }
  moreMenu();
  function backupAll() {
    U.download(`polyglot-cv-backup-${new Date().toISOString().slice(0, 10)}.json`, C.backup(doc), 'application/json;charset=utf-8');
    toast(t('toast.backedUp', { count: cvs().length }));
  }
  /** "Replace everything?" — true when the app is empty or the person agrees. */
  async function replaceOk(what) {
    if (isEmpty()) return true;
    const n = cvs().length;
    return !!(await ask({ title: t('replace.title'), text: t('replace.text', { what: ui.label(what), count: n }),
      buttons: [['replace', t('replace.ok'), 'danger']] }));
  }
  async function samples() {
    const r = await ask({ title: t('samples.title'), text: t('samples.text'), buttons: SAMPLES(), list: true });
    if (!r || !(await replaceOk(t('replace.what.sample')))) return;
    replaceAll(M.sample(r.value), true);
  }
  /** The whole doc as JSON. Nothing applies while typing: Apply applies a JSON object that is a resume or a doc (asking
   * first when that would remove CVs); Cancel leaves everything as it was. */
  function editSource() {
    const ta = h('textarea', { id: 'json-edit', spellcheck: 'false', translate: 'no', 'aria-label': t('source.label') });
    ta.value = C.backup(doc);
    const st = h('span', { id: 'json-status', role: 'status' });
    const say = (text, ok) => { st.replaceChildren(...ui.dom(text)); st.className = ok ? 'ok' : 'bad'; };
    /** The doc the text describes, or a reason it cannot be applied. */
    const parse = () => {
      let j;
      try { j = JSON.parse(ta.value); } catch (e) { return { error: e.message }; }
      if (!U.isObj(j)) return { error: t('source.notObject', { kind: Array.isArray(j) ? 'list' : j === null ? 'null' : typeof j }) };
      if (!U.isObj(j.basics) && !(U.isObj(j.meta) && U.isObj(j.meta.polyglotcv))) return { error: t('source.notResume') };
      return { next: C.migrate(j) };
    };
    let tm;
    ta.addEventListener('input', () => {
      clearTimeout(tm);
      tm = setTimeout(() => { const r = parse(); if (r.error) say(r.error, false); else say(t('source.valid'), true); }, 250);
    });
    ask({ id: 'json-dialog', title: t('source.title'), wide: true,
      body: [h('p', { class: 'hint' }, t('source.hint'), ' ', st), ta],
      buttons: [['apply', t('source.apply'), 'primary']],
      validate: () => {
        clearTimeout(tm);
        const r = parse();
        if (r.error) { say(r.error, false); ta.focus(); return false; }
        const keep = new Set((r.next.meta.polyglotcv.cvs || []).map((c) => c.id)), gone = cvs().filter((c) => !keep.has(c.id));
        if (gone.length && !confirm(t('source.removesCvs', { count: gone.length, titles: ui.list(gone.map((c) => t('export.cvTitle', { title: c.title }))) }))) {
          say(t('source.kept'), false); return false;
        }
        setDoc(r.next);
        if (!cvs().some((c) => c.id === activeCv)) activeCv = null;
        refreshAll();
        return true;
      } });
  }
  function about() {
    const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    // (relative: the site's own pages; a localized entry page /<lang>/app/ has <base href="/">)
    const root = '';
    ask({ title: t('about.title'), cancel: t('dialog.close'), body: [
      h('p', null, t('about.what')),
      h('p', null, t('about.privacy'),
        // the privacy page exists on the website (tools/build-site.mjs), not next to a file opened from disk
        /^https?:$/.test(location.protocol) ? [' ', a(root + 'privacy/', t('about.privacyLink'))] : null),
      // so do the pages on what résumé software reads from a CV
      /^https?:$/.test(location.protocol) ? h('p', null, ui.parts('about.parsers', { ats: a(root + 'ats-friendly-resume/', t('about.atsLink')), proof: a(root + 'proof/', t('about.proofLink')) })) : null,
      h('p', null, ui.parts('about.agents', { llms: h('a', { href: root + 'llms.txt', target: '_blank', rel: 'noopener', translate: 'no' }, 'llms.txt'), guide: a(root + 'agents/guide.md', t('about.agentGuide')), webmcp: a(root + 'agents/webmcp.md', t('about.webmcp')), skill: a(root + 'skills/polyglot-cv/SKILL.md', t('about.skill')) })),
      h('p', { class: 'hint', translate: 'no' }, PCV.GENERATOR),
    ] });
  }

  /* ---------- import ---------- */
  const PREFER = ['resume.json', 'attachment.xml', 'europass-cv.xml', 'hr-open-candidate.json', 'schema-org-person.jsonld', 'resume.jsonld', 'hresume.html', 'resume.html', 'Europass-XML-Attachment.xml', 'Europass-CV-XML-Attachment.xml', 'CV.xml'];
  async function importFile(name, bytes) {
    const head = U.dec(bytes.subarray(0, 8));
    if (head.startsWith('%PDF')) {
      const files = await PCV.pdf.extract(bytes);
      if (!files.length) throw ui.error('import.pdfNoData');
      return importFrom(files, 'PDF');
    }
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const files = await U.unzip(bytes);
      if (PCV.docx.isDocx(files)) { // a Word document: the files it carries as Custom XML parts (ours: lossless)
        const parts = PCV.docx.extractParts(files);
        if (!parts.length) throw ui.error('import.docxNoData');
        return importFrom(parts.map((f) => ({ name: f.name, data: U.enc(f.data) })), 'DOCX');
      }
      if (PCV.formats.linkedin && PCV.formats.linkedin.detectFiles(files)) return { model: PCV.formats.linkedin.importFiles(files), source: 'LinkedIn data export', sourceText: t('import.source.linkedin'), notices: PCV.formats.linkedin.notices(files) };
      return importFrom(files, 'ZIP');
    }
    return importText(U.dec(bytes).replace(/^﻿/, ''), name);
  }
  async function importFrom(files, container) {
    const rank = (f) => { const base = f.name.split('/').pop(); const i = PREFER.indexOf(base); return i < 0 ? (/\.pdf$/i.test(base) ? 50 : /\.docx$/i.test(base) ? 51 : /\.(md|markdown)$/i.test(base) ? 52 : 99) : i; };
    const sorted = files.slice().sort((a, b) => rank(a) - rank(b));
    for (const f of sorted) {
      try { const r = await importFile(f.name, f.data); return Object.assign({}, r, { source: `${r.source} (from ${container}: ${f.name})`, sourceText: t('import.source.inside', { source: ui.label(r.sourceText || r.source), container, file: f.name }) }); }
      catch (e) { /* try the next file */ }
    }
    throw ui.error('import.nothingIn', { container });
  }
  /** { model, source } — `backup: true` (model = the backup's JSON) for a backup made by "Back up everything". */
  function importText(text, name) {
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    if (json && C.isBackup(json)) return { model: json, source: 'Polyglot CV backup', sourceText: t('import.source.backup'), backup: true };
    if (!json && PCV.markdown.detect(text, name)) return importMarkdown(text);
    const order = json ? ['jsonld', 'hropen', 'jsonresume'] : /^\s*(<\?xml|<(\w+:)?Candidate)/.test(text) ? ['europass', 'hresume'] : ['hresume', 'europass'];
    for (const id of order) {
      const f = PCV.formats[id];
      if (f.detect(text, json)) return { model: f.import(text, json), source: f.label };
    }
    if (json) return { model: PCV.formats.jsonresume.import(text, json), source: 'JSON (treated as JSON Resume)', sourceText: t('import.source.json') };
    throw ui.error('import.unrecognised', { name: name || '', named: name ? 'yes' : 'no' });
  }
  /** A Markdown file: the data files it carries in link reference definitions (fenced code blocks before; ours: lossless from resume.json). Its text is not
   *  read: a CV cannot be told apart from any other text there. */
  async function importMarkdown(text) {
    const files = await PCV.markdown.extract(text);
    if (!files.length) throw ui.error('import.mdNoData');
    const r = await importFrom(files.map((f) => ({ name: f.name, data: U.enc(f.data) })), 'Markdown');
    return Object.assign(r, { notices: (r.notices || []).concat(ui.note('import.mdNotice')) });
  }
  async function doImport(file) {
    let r;
    try { r = await importFile(file.name, new Uint8Array(await file.arrayBuffer())); } catch (e) { console.error(e); toast(ui.errorText(e), 'error'); return; }
    try {
      if (r.backup) {
        if (!(await replaceOk(t('replace.what.backup', { file: file.name })))) return;
        replaceAll(r.model);
        toast(t('import.restored', { count: cvs().length }));
        return;
      }
      const name = M.displayName(M.normalize(r.model).basics) || file.name, source = r.sourceText || r.source;
      let how = 'replace';
      if (!isEmpty()) {
        const a = await ask({ title: t('import.title', { name }), text: t('import.question', { source: ui.label(source) }), list: true,
          body: h('ul', { class: 'hint import-choices' },
            h('li', null, t('import.masterHint')),
            h('li', null, t('import.cvHint')),
            h('li', null, t('import.replaceHint'))),
          buttons: [['master', t('import.master')], ['cv', t('import.cv')], ['replace', t('replace.ok'), 'danger']] });
        if (!a) return;
        how = a.value;
      }
      if (how === 'master') { const x = C.useAsMaster(doc, r.model); setDoc(x.doc); switchTo(x.cvId || activeCv); }
      else if (how === 'cv') switchTo(C.addAsCV(doc, r.model, { title: ui.tIn(doc.meta.polyglotcv.locale, 'import.cvTitle', { name }) })); // (stored: in the document's language)
      else replaceAll(r.model, true);
      toast([t('import.done', { source: ui.label(source), lossy: /JSON Resume|PDF|DOCX|ZIP|Markdown/.test(r.source) ? 'no' : 'yes' }), ...(r.notices || []).map(ui.text)].join(' '));
    } catch (e) { console.error(e); toast(ui.errorText(e), 'error'); }
  }
  $('#import-input').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) doImport(f); e.target.value = ''; });
  window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  window.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) doImport(f); });

  /* ---------- menus (button + role=menu list; click, Escape, arrow keys, outside click; one submenu level) ---------- */
  function closeMenus(refocus) {
    document.querySelectorAll('.menu > button[aria-expanded="true"]').forEach((b) => { b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus(); });
  }
  document.querySelectorAll('.menu').forEach((menu) => {
    const btn = menu.querySelector(':scope > button'), list = menu.querySelector('.menu-list');
    const items = () => [...list.querySelectorAll('[role^=menuitem]')].filter((x) => !x.closest('[hidden]'));
    const open = (focusIdx) => { closeMenus(false); closeExport(false); btn.setAttribute('aria-expanded', 'true'); if (focusIdx != null) items().at(focusIdx).focus(); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (btn.getAttribute('aria-expanded') === 'true') closeMenus(false); else open(); });
    btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(e.key === 'ArrowDown' ? 0 : -1); } });
    list.addEventListener('click', (e) => e.stopPropagation());
    list.addEventListener('keydown', (e) => {
      const all = items(), i = all.indexOf(document.activeElement);
      const go = (j) => { e.preventDefault(); all[(j + all.length) % all.length].focus(); };
      if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i - 1);
      else if (e.key === 'Home') go(0); else if (e.key === 'End') go(-1);
      else if (e.key === 'Escape') { e.preventDefault(); closeMenus(true); }
      else if (e.key === 'Tab') closeMenus(false);
    });
  });
  document.addEventListener('click', () => { closeMenus(false); closeExport(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { if (exportOpen()) closeExport(true); else closeMenus(true); } });

  /* ---------- ?layout=<id>: opened ready for one form (the website's form pages link here) ----------
   * Read once, then removed from the address (a reload or a bookmark never repeats it). Nothing stored: the app starts
   * with that layout's sample (PCV.model.sampleFor), and the welcome's "Start" makes a blank CV in that layout. A
   * stored CV is never changed by a link: a notice offers the layout (switch the open CV to it, or a new CV in it).
   * Unknown ids are ignored. */
  let startLayout = null; // the layout this load started with (nothing stored)
  (function layoutParam() {
    let q = null;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    if (!q.has('layout')) return;
    const id = q.get('layout');
    q.delete('layout');
    const rest = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch (e) { /* (some browsers refuse it from file://) */ }
    const sample = PCV.layouts[id] ? M.sampleFor(id) : null;
    if (!sample) return;
    if (!hadStored) {
      setDoc(C.migrate(sample)); base = JSON.stringify(doc); // like the first visit's sample: saved once edited
      activeCv = cvs().length ? cvs()[0].id : null;
      startLayout = id;
      return;
    }
    offerLayout(id);
  })();
  /** A notice: the link asked for layout `id`; the stored CVs stay as they are unless the person picks an action. */
  function offerLayout(id) {
    const cv = activeRecord(), label = layoutLabel(id);
    if (cv ? cv.settings.layout === id : id === 'default') return; // already shown in it
    // (a layout's name in the interface's direction, never split inside a CJK word: “履歴書 (Japan)”)
    const named = (x) => h('bdi', { class: 'layout-name', dir: ui.dir }, x), name = () => named(label);
    const done = () => { const n = $('#layout-offer'); if (n) { const back = n.contains(document.activeElement); n.remove(); if (back) $('#switcher-btn').focus({ preventScroll: true }); } };
    const newCv = () => { done(); const nid = C.createCV(doc, { layout: id }); switchTo(nid); toast(t('toast.created', { title: activeRecord().title })); };
    const switchCv = () => {
      done();
      const rec = cvs().find((c) => c.id === cv.id);
      if (!rec) return;
      rec.settings.layout = id;
      switchTo(rec.id);
      toast(withOwn('layoutOffer.switched', { layout: name() }, { title: rec.title }));
    };
    const text = cv ? withOwn('layoutOffer.viewingCv', { layout: named(layoutLabel(cv.settings.layout || 'default')) }, { title: cv.title }) : t('layoutOffer.viewingMaster');
    const old = $('#layout-offer');
    const n = h('div', { class: 'notice', id: 'layout-offer' },
      h('p', { role: 'status' }, h('b', null, ui.parts('layoutOffer.title', { layout: name() })), ' ', h('span', null, text)),
      h('div', { class: 'notice-actions' },
        cv ? h('button', { type: 'button', class: 'btn primary', 'data-act': 'switch', 'data-wrap': 'ok', onclick: switchCv }, withOwn('layoutOffer.switch', { layout: name() }, { title: cv.title })) : null,
        h('button', { type: 'button', class: 'btn' + (cv ? '' : ' primary'), 'data-act': 'new', onclick: newCv }, h('span', null, ui.parts('layoutOffer.new', { layout: name() }))),
        h('button', { type: 'button', class: 'btn ghost', 'data-act': 'dismiss', onclick: done }, t('notice.dismiss'))));
    if (old) old.replaceWith(n); else $('#notices').append(n);
    redraw.layoutOffer = () => { if ($('#layout-offer')) offerLayout(id); };
  }

  /* ---------- installed app: offline cache, files opened with the app, files shared to it ---------- */
  if (/^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline mode unavailable:', e.message)));
  }
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => { for (const f of params.files || []) { await doImport(await f.getFile()); break; } });
  }
  if (new URLSearchParams(location.search).has('shared') && window.caches) {
    history.replaceState(null, '', location.pathname);
    caches.open('polyglot-cv-share-inbox').then(async (c) => {
      const r = await c.match('shared-file'); if (!r) return;
      await c.delete('shared-file');
      const name = decodeURIComponent(r.headers.get('x-filename') || 'shared');
      await doImport(new File([await r.blob()], name, { type: r.headers.get('content-type') || '' }));
    }).catch(() => {});
  }

  /* ---------- small screens: one pane at a time (bottom Edit | Preview bar), page preview scaled to the width ---------- */
  function showPane(pane) {
    if ((document.body.dataset.pane || 'edit') === pane) return;
    document.body.dataset.pane = pane;
    document.querySelectorAll('.pane-switch [data-pane]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.pane === pane)));
    if (pane === 'preview') { fitPage(); schedulePDF(0); }
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.pane-switch [data-pane]').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.pane)));
  function fitPage() {
    const wrap = $('#page'), art = wrap && wrap.querySelector('.pcv-resume');
    if (!art) return;
    art.style.zoom = '';
    const avail = wrap.clientWidth - 16, w = art.offsetWidth;
    if (w > avail && avail > 0) art.style.zoom = String(Math.max(0.3, avail / w));
  }
  window.addEventListener('resize', fitPage);

  /* ---------- printing: Ctrl/Cmd+P opens the CV's PDF (the print stylesheet only points here) ---------- */
  document.addEventListener('keydown', async (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'p' || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    const win = window.open('', '_blank'); // opened now, while the key press still counts as a user action
    toast(t('print.busy'));
    try {
      const { bytes } = await exportedPDF();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (win) win.location = url; else U.download(fileBase() + '.pdf', bytes, 'application/pdf');
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) { console.error(err); if (win) win.close(); toast(t('export.failed', { name: ui.label(t('export.pdf.name')), error: ui.errorText(err) }), 'error'); }
  });

  /* ---------- opened from a local file (file://) ---------- */
  /* Chromium-based browsers now and then open a local file with an empty storage area of its own (the page's origin is
   * opaque): the app then starts from the sample, and whatever is saved goes into that throwaway area; a reload reads
   * the saved document again. Nothing an app does makes that storage reliable, so from file:// the app says so: the
   * welcome (shown when storage is empty) says to reload if a CV was saved, a load known to be such an empty one says it
   * plainly, and a quiet hint offers a backup. A load is known to be empty when this tab read or wrote a saved
   * document before (sessionStorage keeps that across these loads) or another open tab answers that it has one
   * (BroadcastChannel); in tests both caught every such load. */
  function blankNotice() {
    if (blankLoad) return;
    blankLoad = true;
    setSaved(NOT_KEPT);
    const reload = h('button', { type: 'button', class: 'btn primary', 'data-i18n': 'storage.reload', onclick: reloadBlank }, t('storage.reload'));
    $('#notices').append(h('div', { class: 'notice', id: 'storage-blank' },
      h('p', { role: 'alert' }, h('b', { 'data-i18n': 'storage.blankTitle' }, t('storage.blankTitle')), ' ', h('span', { 'data-i18n': 'storage.blankText' }, t('storage.blankText'))),
      h('div', { class: 'notice-actions' }, reload, h('button', { type: 'button', class: 'btn', 'data-i18n': 'storage.fresh', onclick: startFresh }, t('storage.fresh')))));
    const w = $('#welcome');
    if (w && w.open) { w.close(); reload.focus(); }
  }
  /** "Start fresh here": the storage is taken as really empty (site data cleared, or no CV was ever saved): the notice
   *  goes and this tab saves again. */
  async function startFresh() {
    const a = await ask({ id: 'fresh-ask', title: t('storage.freshTitle'), text: t('storage.freshText'),
      buttons: [['fresh', t('storage.fresh'), 'primary']] });
    if (!a) return;
    tryStore(() => sessionStorage.removeItem(HAD));
    blankLoad = false;
    const n = $('#storage-blank');
    if (n) n.remove();
    save();
    $('#switcher-btn').focus({ preventScroll: true });
  }
  /** Reload from an empty-storage load: edits made in it are lost, so with edits it asks first. */
  async function reloadBlank() {
    if (dirty()) {
      const a = await ask({ id: 'reload-ask', title: t('storage.reloadTitle'), text: t('storage.reloadText'),
        buttons: [['backup', t('storage.backupFirst'), 'primary'], ['reload', t('storage.reloadLose'), 'danger']] });
      if (!a) return;
      if (a.value === 'backup') { backupAll(); return; }
    }
    leaving = true;
    location.reload();
  }
  if (FILE) {
    // (a stale marker, e.g. site data cleared while the tab stayed open, is left only through "Start fresh here")
    if (hadStored) tryStore(() => sessionStorage.setItem(HAD, '1'));
    else if (tryStore(() => sessionStorage.getItem(HAD), null) === '1') blankNotice();
    const bc = tryStore(() => new BroadcastChannel('polyglotcv-storage'), null);
    if (bc) {
      const storedNow = () => tryStore(() => C.hasStored(), false);
      bc.onmessage = (e) => {
        const m = e.data || {};
        if (m.type === 'ask' && !blankLoad && storedNow()) bc.postMessage({ type: 'have' }); // "I see a saved CV"
        else if (m.type === 'have' && !hadStored && !storedNow()) blankNotice();
      };
      if (!hadStored && !blankLoad) bc.postMessage({ type: 'ask' });
    }
    const hint = $('#backup-hint');
    if (hint) { hint.hidden = false; hint.querySelector('button').addEventListener('click', backupAll); }
  }

  /* ---------- first visit: a short welcome ---------- */
  (function welcome() {
    const KEY = 'polyglotcv:welcomed', dlg = $('#welcome');
    let seen = false; try { seen = !!localStorage.getItem(KEY); } catch (e) { /* no storage: show once per load */ }
    if (seen || blankLoad || !dlg || !dlg.showModal) return;
    const again = $('#welcome-reload'); // from a local file, nothing stored: perhaps an empty storage area (above)
    if (again && FILE && !hadStored) { again.hidden = false; again.querySelector('button').addEventListener('click', () => location.reload()); }
    const steps = [...dlg.querySelectorAll('[data-step]')], dots = [...dlg.querySelectorAll('.dots span')];
    let i = 0;
    const show = () => {
      steps.forEach((s, k) => { s.hidden = k !== i; }); dots.forEach((d, k) => d.classList.toggle('on', k === i));
      $('#welcome-back').hidden = i === 0; $('#welcome-next').hidden = i === steps.length - 1;
      dlg.querySelectorAll('[data-final]').forEach((b) => { b.hidden = i !== steps.length - 1; });
      (i === steps.length - 1 ? dlg.querySelector('[data-final][value="blank"]') : $('#welcome-next')).focus();
    };
    $('#welcome-next').addEventListener('click', () => { i = Math.min(i + 1, steps.length - 1); show(); });
    $('#welcome-back').addEventListener('click', () => { i = Math.max(i - 1, 0); show(); });
    dlg.addEventListener('close', () => {
      try { localStorage.setItem(KEY, '1'); } catch (e) { /* ignore */ }
      if (dlg.returnValue === 'blank' && startLayout && startLayout !== 'default') { // opened for a form: a blank CV in its layout
        const blank = M.empty();
        blank.meta.polyglotcv.locale = M.sampleFor(startLayout).meta.polyglotcv.locale; // the form's language
        const d = C.migrate(blank), id = C.createCV(d, { layout: startLayout });
        setDoc(d); switchTo(id);
      } else if (dlg.returnValue === 'blank') replaceAll(M.empty());
      // "sample" keeps the sample that a first visit starts with
    });
    dlg.showModal(); show();
  })();

  /* ---------- an entry page of the website (<html data-ui-entries="en=/;de=/de/app/">) shows its own language: the
   * browser's language, when another entry page has it, is only suggested, in that language, with a link to it and
   * Dismiss (kept: polyglotcv:ui-suggest = the language dismissed). Not when the person chose a language. ---------- */
  function suggestLanguage() {
    const spec = document.documentElement.getAttribute('data-ui-entries');
    if (!spec || ui.source !== 'page') return;
    const entries = Object.fromEntries(spec.split(';').map((x) => x.split('=')).filter((x) => x.length === 2));
    const tags = Object.keys(entries);
    let want = null;
    for (const l of navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) {
      // (as the interface's own choice, ui.match: the same language and script, or its SCRIPT_FALLBACK — a Traditional
      // Chinese browser is offered the Simplified pages)
      const m = ui.match(l, false);
      want = tags.find((e) => e.toLowerCase() === String(l).toLowerCase()) || (m && tags.find((e) => !ui.isPseudo(e) && e.toLowerCase() === m.toLowerCase())) || null;
      if (want) break;
    }
    if (!want || want === ui.lang || tryStore(() => localStorage.getItem('polyglotcv:ui-suggest'), null) === want) return;
    const name = ui.ownName(want), say = (k, p) => ui.tIn(want, k, p, true);
    const done = () => { tryStore(() => localStorage.setItem('polyglotcv:ui-suggest', want)); const n = $('#lang-suggest'); if (n) n.remove(); };
    $('#notices').append(h('div', { class: 'notice', id: 'lang-suggest', lang: ui.tagOf(want), dir: ui.dirOf(want) },
      h('p', { role: 'status' }, say('lang.suggest', { name })),
      h('div', { class: 'notice-actions' },
        h('a', { class: 'btn primary', href: entries[want], hreflang: ui.tagOf(want) }, say('lang.suggestOpen', { name })),
        h('button', { type: 'button', class: 'btn ghost', onclick: done }, say('notice.dismiss')))));
  }
  suggestLanguage();

  /* ---------- the interface language (js/ui.js): ⋯ → Language; applied at once, kept in this browser ---------- */
  async function chooseLanguage() {
    const langs = ui.languages(), stored = ui.stored;
    const mark = (on) => (on ? { 'aria-current': 'true' } : {});
    const r = await ask({ id: 'ui-language', title: t('lang.title'), text: t('lang.text'), list: true,
      buttons: [['auto', t('lang.auto'), stored ? '' : 'current', mark(!stored && !ui.isPseudo(ui.lang))],
        ...langs.map((l) => [l.tag, h('bdi', { dir: l.dir }, l.name), l.tag === ui.lang && (stored || ui.isPseudo(l.tag)) ? 'current' : '', Object.assign({ lang: ui.tagOf(l.tag), translate: 'no' }, mark(l.tag === ui.lang && (stored || ui.isPseudo(l.tag))))])] });
    if (!r) return;
    if (r.value === 'auto') ui.setLang(null, { store: true, force: true });
    else ui.setLang(r.value, { store: !ui.isPseudo(r.value), force: true });
    const m = $('#more-btn'); if (m) m.focus({ preventScroll: true });
  }
  /** Everything drawn by script is drawn again in the new language (the static text: PCV.ui.apply). */
  ui.onChange(() => {
    $('#toasts').replaceChildren(); // (a toast says something about the moment before: not drawn again)
    localeList(); moreMenu(); formatOptions();
    if (savedKey) setSaved(savedKey);
    if (statusMsg) setStatus(statusMsg[0], statusMsg[1]);
    Object.values(redraw).forEach((fn) => { if (fn) fn(); });
    refreshViews();
    if (panel && !panel.hidden) renderExport();
  });
  renderBar(); renderEditor(); renderPreview(); renderPDF();
  PCV.app = {
    /** The CV being viewed, as plain JSON Resume (a copy). */
    get model() { return C.materialize(doc, activeCv); },
    /** Replaces the master ("Use as master (keep my CVs)"); a CV the model's settings describe is added and shown. */
    set model(m) { const x = C.useAsMaster(doc, m); setDoc(x.doc); switchTo(x.cvId || activeCv); },
    /** The whole master CV as plain JSON Resume (a copy), sensitive and ◇ data included: never export it (the master
     * view's exports are `model`). */
    get master() { return C.materialize(doc, null, { raw: true }); },
    /** The master's content becomes `model`'s, in place (PCV.cvs.setMasterContent): its settings, the CVs, translations
     * and the open CV stay; no CV is made. For agents. */
    setMaster(model, opts) { C.setMasterContent(doc, model, opts); refreshAll(); },
    /** Edits the master as stored with fn(copy) → new master (PCV.cvs.editMaster); all or nothing; the open CV stays. */
    editMaster(fn) { C.editMaster(doc, fn); refreshAll(); },
    /** The document itself (master + CVs); after changing it in place call refresh(). Setting it replaces everything. */
    get doc() { return doc; },
    set doc(d) { replaceAll(d); },
    get activeCv() { return activeCv; },
    switchTo, refresh: () => { C.ensureIds(doc); refreshAll(); },
    importFile, importText, makePDF,
    /** The Word document of the CV being viewed (opts: { layout, compress }): { bytes, warnings }. */
    makeDOCX: (opts = {}) => PCV.docx.build(C.materialize(doc, activeCv, { ids: true }), Object.assign({ data: current(), attachments: embedOn() }, opts)),
    /** The latest preview PDF of the CV being viewed: { n: how many were built so far, bytes }. */
    get previewPDF() { return { n: pdf.n, bytes: pdf.bytes }; },
    /** The Markdown file of the CV being viewed (opts: { layout, embed }): { text, layout }. */
    makeMD: (opts = {}) => PCV.markdown.build(current(), Object.assign({ embed: embedOn() }, opts)),
    /** Saves a file of the CV being viewed: 'pdf', 'docx', 'md', 'zip' or a data format id; opts.embed: whether the PDF,
     *  Word and Markdown files carry the machine-readable data (default: the person's choice, `embed`). */
    download: async (fmt, opts = {}) => {
      if (!pkg(fmt)) throw new Error('Unknown format: ' + fmt);
      if (opts.embed !== undefined && typeof opts.embed !== 'boolean') throw new Error('embed must be true or false');
      return deliver(fmt, 'download', typeof opts.embed === 'boolean' ? opts.embed : embedOn(), true); // (a failed export is an error)
    },
    /** The person's choice: do the PDF, Word and Markdown files carry the machine-readable data? */
    get embed() { return embedOn(); },
    set embed(on) { setEmbed(!!on); },
  };
})();
