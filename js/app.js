/* App shell around the document (js/cvs.js): state { doc, activeCv }, header (CV switcher, ⋯, Export), import and
 * backup, preview tabs (Preview: the PDF, shown by js/preview.js; Formats). Everything shown or exported is current() =
 * the active CV (the master when none) materialised to plain JSON Resume; the form (js/editor.js) shows the active CV
 * and edits the master. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model, C = PCV.cvs, { h } = PCV.editor;
  const ACTIVE = C.STORAGE_KEY + ':active'; // the CV last viewed in this browser
  const FORMAT_IDS = ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'];
  const SAMPLES = [['en', 'English (Vietnamese name, UK)'], ['ar', 'العربية — Arabic (RTL)'], ['ja', '日本語 — Japanese (履歴書)'], ['ko', '한국어 — Korean (표준이력서)'], ['de', 'Deutsch — German (Lebenslauf)'], ['us', 'English — US federal resume'], ['all', 'Everything (shows format warnings)']];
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
  const layoutLabel = (id) => (PCV.layouts[id] ? PCV.layouts[id].label : id);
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
  const dn = (t) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(t); } catch (e) { return t; } };
  document.body.append(h('datalist', { id: 'locales' }, LOCALES.map((l) => h('option', { value: l }, dn(l)))));

  /* ---------- toast & warnings ---------- */
  function toast(msg, kind = 'info') {
    const t = h('div', { class: 'toast ' + kind, role: kind === 'error' ? 'alert' : 'status' }, msg);
    $('#toasts').append(t); setTimeout(() => t.remove(), kind === 'error' ? 9000 : 4000);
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
    if (lay && lay.warnings) lay.warnings(withIds).forEach((w) => out.push(note(lay.label, w)));
    M.phoneWarnings(withIds).forEach((w) => out.push(note('Phone link', w)));
    const snap = JSON.stringify(model);
    if (pdfWarnings.snap === snap) pdfWarnings.list.forEach((w) => out.push(note('PDF', w))); // stale once the content changes
    FORMAT_IDS.forEach((id) => { const v = validity[id]; if (v && !v.r.ok && v.snap === snap) out.push(note(PCV.formats[id].label, `not valid (${v.r.validator}): ${v.r.errors.slice(0, 3).join('; ')}${v.r.errors.length > 3 ? '; …' : ''}`)); });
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
      h('summary', null, `${w.length} note${w.length > 1 ? 's' : ''} about format limits`),
      h('ul', null, w.map((x) => h('li', null, h('b', null, x.source + ': '), x.message,
        x.path && PCV.editor.hasField(x.path) ? [' ', h('button', { type: 'button', class: 'link go-field', 'data-path': x.path, onclick: () => go(x.path) }, 'Go to the field')] : null)))));
  }

  /* ---------- validation of generated files (js/validate.js): on every export and in the Formats tab ---------- */
  const validatable = (ids) => ids.filter((id) => PCV.validate && PCV.validate.formats.includes(id));
  const exportsOf = (ids) => Object.fromEntries(validatable(ids).map((id) => [id, PCV.formats[id].export(current())]));
  /** texts: { formatId: generated text }. Records the results (→ warnings) and, unless quiet, toasts failures. */
  async function checkFiles(texts, quiet) {
    const snap = JSON.stringify(current());
    const res = await Promise.all(Object.entries(texts).filter(([id]) => validatable([id]).length).map(async ([id, text]) => {
      let r;
      try { r = await PCV.validate(id, text); } catch (e) { console.error(e); r = { ok: false, validator: 'validator', errors: ['the validator itself failed: ' + e.message] }; }
      validity[id] = { snap, r };
      return [id, r];
    }));
    renderWarnings();
    const bad = res.filter(([, r]) => !r.ok);
    if (bad.length && !quiet) toast(`Exported, but not valid: ${bad.map(([id, r]) => `${PCV.formats[id].label} — ${r.errors[0]}${r.errors.length > 1 ? ` (+${r.errors.length - 1} more)` : ''}`).join(' · ')}`, 'error');
    return res;
  }
  let validToken = 0;
  async function showValidity(id, text) {
    const el = $('#format-valid'), my = ++validToken;
    if (!el) return;
    el.textContent = 'Validating…'; el.title = ''; el.dataset.state = 'pending';
    const [hit] = await checkFiles({ [id]: text }, true);
    if (my !== validToken) return;
    if (!hit) { el.textContent = ''; el.dataset.state = 'none'; return; }
    const r = hit[1];
    el.dataset.state = r.ok ? 'ok' : 'bad';
    el.textContent = r.ok ? `✓ Valid — ${r.validator}` : `✗ Not valid — ${r.validator}`;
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
  const setSaved = (t) => { const n = $('#saved'); if (n.textContent !== t) n.textContent = t; }; // (a live region)
  const NOT_KEPT = 'Not saved: edits in this load are not kept — reload the page first';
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
      setSaved('Saved in this browser');
    } catch (e) { setSaved('Not saved locally (storage full — a large photo?)'); }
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
    setSaved('Updated from another tab');
  }
  const timeOf = (at) => { const d = new Date(at); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  /** A non-modal notice: another tab saved (`now`: its stamp) while this one has unsaved edits. Nothing is saved here
   *  until the person chooses (edits go on meanwhile). `again`: it saved again since the notice was shown. */
  function showConflict(now, again) {
    conflict = now;
    dropUndo();
    setSaved('Not saved: changed in another tab');
    const when = timeOf(now.at);
    const text = [h('b', null, again ? 'Your CVs were changed again in another tab' : 'Your CVs were changed in another tab'), when ? ` (saved at ${when}).` : '.',
      ' This tab saves nothing until you choose which version to keep.'];
    const old = $('#storage-conflict');
    if (old) { old.querySelector('p').replaceChildren(...text); return; }
    $('#notices').append(h('div', { class: 'notice', id: 'storage-conflict' },
      h('p', { role: 'alert' }, text),
      h('div', { class: 'notice-actions' },
        h('button', { type: 'button', class: 'btn', onclick: loadTheirs }, 'Load the other tab’s version'),
        h('button', { type: 'button', class: 'btn', onclick: () => save(conflict) }, 'Keep mine'))));
  }
  function hideConflict() {
    conflict = null;
    const n = $('#storage-conflict');
    if (n) { const back = n.contains(document.activeElement); n.remove(); if (back) $('#switcher-btn').focus({ preventScroll: true }); }
  }
  /** "Load the other tab's version": this tab's version is kept for one Undo, until the document changes again (an
   *  edit, or any change that is saved or refreshes every view). */
  function loadTheirs() {
    const mine = doc, mineCv = activeCv;
    adoptStored();
    dropUndo();
    const undo = h('button', { type: 'button', class: 'btn', onclick: () => { setDoc(mine); activeCv = mineCv; refreshAll(); } }, 'Undo');
    $('#notices').append(h('div', { class: 'notice', id: 'storage-undo' },
      h('p', { role: 'status' }, 'Loaded the other tab’s version. Undo brings yours back, until you edit again.'),
      h('div', { class: 'notice-actions' }, undo, h('button', { type: 'button', class: 'btn ghost', onclick: () => dropUndo(true) }, 'Dismiss'))));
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
  function ask({ id, title, text, body, buttons = [], cancel = 'Cancel', list, wide, validate }) {
    return new Promise((resolve) => {
      const tid = (id || 'ask') + '-heading';
      const form = h('form', { method: 'dialog' }, h('h2', { id: tid }, title), text ? h('p', null, text) : null, body || null,
        h('div', { class: 'ask-actions' + (list ? ' list' : '') },
          buttons.map(([value, label, cls]) => h('button', { type: 'submit', value, class: 'btn ' + (cls || '') }, label)),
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
  function renderBar() {
    const cv = activeRecord(), title = cv ? cv.title : 'Master CV';
    const bar = $('#editing-title'), text = 'Editing: ' + title;
    if (bar.textContent !== text) bar.textContent = text; // live region: announced when the CV changes
    $('#open-settings').hidden = !cv;
    labelPreview(title);
    $('#switcher-title').textContent = title;
    $('#switcher-btn').title = 'Viewing: ' + title + ' — switch CV';
    const counts = new Map(cvs().map((c) => [c.id, C.reviewCount(doc, c.id)]));
    const total = [...counts.values()].reduce((a, b) => a + b, 0), badge = $('#switcher-count');
    badge.hidden = !total;
    badge.replaceChildren(String(total), h('span', { class: 'sr-only' }, ' to review'));
    const radio = (id, name, detail) => h('button', { type: 'button', role: 'menuitemradio', tabindex: '-1', 'aria-checked': String(id === activeCv), onclick: () => { closeMenus(true); switchTo(id); } },
      h('b', null, name), h('span', null, detail));
    const act = (label, run, cls) => h('button', { type: 'button', role: 'menuitem', tabindex: '-1', class: cls, onclick: () => { closeMenus(true); run(); } }, label);
    $('#switcher-menu').replaceChildren(
      radio(null, 'Master CV', 'Everything about you; every CV starts from it'),
      ...cvs().map((c) => { const n = counts.get(c.id); return radio(c.id, c.title, n ? `${n} to review` : `${layoutLabel(c.settings.layout)} · ${c.settings.locale}`); }),
      h('hr', { role: 'separator' }),
      act('New CV for an application…', newCV),
      ...(cv ? [h('hr', { role: 'separator' }), h('div', { class: 'menu-group', role: 'presentation' }, 'This CV'),
        act('Duplicate', () => switchTo(C.duplicateCV(doc, cv.id))), act('Rename…', () => renameCV(cv)), act('Delete…', () => deleteCV(cv), 'danger')] : []));
    if (panel && !panel.hidden) renderExport(); // (the CV's title and layout)
  }

  /* ---------- CVs: new, rename, delete ---------- */
  async function newCV() {
    const lay = h('select', { id: 'new-cv-layout' }, Object.values(PCV.layouts).map((l) => h('option', { value: l.id }, l.label)));
    const loc = h('input', { id: 'new-cv-locale', list: 'locales', value: doc.meta.polyglotcv.locale || 'en', autocomplete: 'off', spellcheck: 'false', required: true });
    const to = h('input', { id: 'new-cv-applying', autocomplete: 'off', placeholder: 'e.g. Acme — data analyst' });
    const ti = h('input', { id: 'new-cv-title', autocomplete: 'off' });
    const hint = h('small', null);
    const sync = () => {
      ti.placeholder = C.defaultTitle(lay.value, loc.value.trim(), to.value.trim());
      hint.textContent = (PCV.layouts[lay.value] && PCV.layouts[lay.value].description) || 'One column in the CV’s language; mirrored for right-to-left scripts.';
    };
    [lay, loc, to].forEach((x) => x.addEventListener('input', sync)); sync();
    const r = await ask({ id: 'new-cv', title: 'New CV for an application', text: 'It starts from your master CV; fixes you make there reach every CV.',
      body: h('div', { class: 'fields' }, field('Layout', lay), hint, field('Language', loc, 'BCP 47, e.g. fr, pt-BR, ja — dates, numbers and headings follow it.'), field('Applying to', to, 'Company or role — optional.'), field('Title', ti, 'Optional; shown in the CV switcher.')),
      buttons: [['create', 'Create CV', 'primary']],
      validate: () => { const ok = !!canonLocale(loc.value); loc.setCustomValidity(ok ? '' : 'Not a valid BCP 47 language tag'); if (!ok) loc.reportValidity(); return ok; } });
    if (!r) return;
    const id = C.createCV(doc, { layout: lay.value, locale: canonLocale(loc.value), applyingTo: to.value, title: ti.value });
    switchTo(id);
    toast('Created “' + activeRecord().title + '”');
  }
  async function renameCV(cv) {
    const ti = h('input', { id: 'rename-cv-title', value: cv.title, autocomplete: 'off' });
    const r = await ask({ id: 'rename-cv', title: 'Rename this CV', body: field('Title', ti), buttons: [['ok', 'Rename', 'primary']] });
    if (r && C.renameCV(doc, cv.id, ti.value)) refreshAll();
  }
  async function deleteCV(cv) {
    const r = await ask({ title: `Delete “${cv.title}”?`, text: 'Only this CV goes: its layout, language, choices and edits for this application. The master CV and your other CVs stay as they are.',
      buttons: [['delete', 'Delete', 'danger']] });
    if (r && C.deleteCV(doc, cv.id)) { switchTo(null); toast('Deleted “' + cv.title + '”'); }
  }

  /* ---------- side: the form (the master or the active CV; typing edits the master) and the CV's settings ---------- */
  function renderEditor() { PCV.editor.render($('#editor'), { doc, cvId: activeCv, lang: document.documentElement.lang || 'en' }, changed); }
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
    const t = title || (activeRecord() ? activeRecord().title : 'Master CV');
    $('#pdf-view').setAttribute('aria-label', `${t}: PDF preview` + (pdf.pages ? `, ${pdf.pages} page${pdf.pages > 1 ? 's' : ''}` : ''));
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
    pdfBusy = true; $('#pdf-status').textContent = 'Typesetting…';
    try {
      const { bytes, pages } = await makePDF({ compress: 'fast' });
      Object.assign(pdf, { key, bytes, n: pdf.n + 1, pages });
      labelPreview();
      $('#pdf-status').textContent = `${pages} page${pages > 1 ? 's' : ''} · ${(bytes.length / 1024).toFixed(0)} KB · ${embedOn() ? '5 data files embedded' : 'no data files embedded'}`;
      showPDF();
    } catch (e) { console.error(e); pdf.key = null; $('#pdf-status').textContent = 'PDF error: ' + e.message; }
    finally { pdfBusy = false; }
  }
  /** Puts the latest PDF on screen, if the Preview is visible (else when it becomes visible). */
  function showPDF() {
    const view = $('#pdf-view');
    if (!pdf.bytes || pdf.shown === pdf.n || !previewVisible()) return;
    pdf.shown = pdf.n;
    PCV.preview.show(view, pdf.bytes).catch((e) => { console.error(e); pdf.shown = 0; $('#pdf-status').textContent = 'The preview could not be shown (' + e.message + '). Export → PDF still works.'; });
  }
  let activeFormat = 'jsonresume';
  function renderFormat() {
    const f = PCV.formats[activeFormat], model = current();
    let text;
    try { text = f.export(model); } catch (e) { text = 'Export error: ' + e.message; console.error(e); }
    $('#format-code').textContent = text;
    const web = activeFormat === 'hresume'; // the web page is shown as a page
    $('#format-code').hidden = web; $('#page').hidden = !web;
    if (web) fitPage();
    const ws = f.warnings ? f.warnings(model) : [];
    $('#format-notes').innerHTML = '';
    $('#format-notes').append(...ws.map((w) => h('li', null, typeof w === 'string' ? w : w.message)));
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
  FORMAT_IDS.forEach((id) => fmtSel.append(h('option', { value: id }, (id === 'hresume' ? 'Web page (hResume)' : PCV.formats[id].label) + ' — ' + PCV.formats[id].filename)));
  fmtSel.addEventListener('change', (e) => { activeFormat = e.target.value; renderFormat(); });
  $('#format-copy').addEventListener('click', async () => { await navigator.clipboard.writeText($('#format-code').textContent); toast('Copied'); });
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
    { id: 'pdf', name: 'PDF', noun: 'PDF', mime: 'application/pdf', ext: '.pdf', embeds: true, busy: 'Typesetting PDF…', make: async (e) => { const r = await exportedPDF(e); return { data: r.bytes, name: r.name }; } },
    { id: 'docx', name: 'Word', noun: 'Word document', mime: PCV.docx.mime, ext: '.docx', embeds: true, busy: 'Writing the Word document…', make: async (e) => { const r = await exportedDOCX(e); return { data: r.bytes, name: r.name }; } },
    { id: 'md', name: 'Markdown', noun: 'Markdown file', mime: PCV.markdown.mime, ext: '.md', embeds: true, text: true, make: async (e) => { await PCV.markdown.ready; const r = exportedMD(e); return { data: r.text, name: r.name }; } },
    { id: 'zip', name: 'All files', noun: 'ZIP', mime: 'application/zip', ext: '.zip', busy: 'Preparing all files…', make: async (e) => { const r = await exportedZip(e); return { data: r.bytes, name: r.name, texts: r.texts }; } },
    ...FORMAT_IDS.map((id) => ({ id, name: id === 'hresume' ? 'Web page (hResume)' : PCV.formats[id].label, noun: (id === 'hresume' ? 'web page' : PCV.formats[id].label + ' file'), mime: PCV.formats[id].mime, ext: '.' + PCV.formats[id].filename.split('.').pop(), text: true, data: true,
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
    catch (e) { toast(`${p.name} failed: ${e.message}`, 'error'); if (rethrow) throw e; console.error(e); return; }
    if (how === 'share') await shareFile(p, file);
    else U.download(file.name, file.data, mimeOf(p));
    await checkFiles(file.texts || exportsOf(FORMAT_IDS), how === 'share');
  }
  async function shareFile(p, file) {
    const title = M.displayName(current().basics) || 'Resume';
    const mode = shareMode(p), lean = mode === 'text' && p.id === 'md' && shareTextOf(p).noPhoto;
    const data = mode === 'file' ? { files: [new File([file.data], file.name, { type: p.mime })], title } : { text: lean ? shareTextOf(p).text : file.data, title };
    if (lean) toast('The shared text leaves out your photo: with it, the text is too long to share. Download the Markdown file to keep it.');
    const share = async () => { try { await navigator.share(data); return true; } catch (e) { if (e.name === 'NotAllowedError') return false; if (e.name !== 'AbortError') toast('Sharing failed: ' + e.message, 'error'); return true; } };
    // Making the file can outlast the tap that allows sharing: then one more tap shares the ready file.
    if (!await share() && await ask({ id: 'share-ready', title: `Your ${p.noun} is ready`, text: file.name, buttons: [['share', `Share ${p.noun}`, 'primary']] })) await share();
  }
  const downloadFormat = (id) => deliver(id, 'download');

  /* ---------- the Export panel: every package with Download (and Share where the device can share it), and the choice
   * of machine-readable data. A non-modal dialog under the Export button (a sheet on phones); Tab, arrow keys, Escape. */
  const panel = $('#export-panel'), exportBtn = $('#export-btn');
  let dataOpen = false;
  function renderExport() {
    if (!panel) return;
    const keep = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const embed = embedOn(), layout = layoutLabel(layoutOf(PCV.layouts));
    const cv = activeRecord(), title = cv ? cv.title : 'Master CV';
    const inside = embed ? '5 data files inside' : 'no data inside';
    const detail = { pdf: `${layout} layout, ${inside}`, docx: `${layout} layout, ${inside}`, md: `Plain text, ${inside}`,
      zip: embed ? 'PDF, Word, Markdown and the 5 data files' : 'PDF, Word and Markdown without data, and the 5 data files on their own' };
    const row = (p) => {
      const mode = shareMode(p), did = 'export-d-' + p.id;
      return h('li', { class: 'pkg', 'data-pkg': p.id },
        h('div', { class: 'pkg-text' }, h('span', { class: 'pkg-name' }, p.name, h('span', { class: 'pkg-ext' }, p.ext)), h('span', { class: 'pkg-detail', id: did }, detail[p.id] || PCV.formats[p.id].filename)),
        h('div', { class: 'pkg-actions' },
          mode ? h('button', { type: 'button', class: 'btn ghost pkg-share', 'data-key': 'share-' + p.id, id: 'export-share-' + p.id, 'aria-label': mode === 'file' ? `Share ${p.name}` : `Share ${p.name} as text`, 'aria-describedby': did, onclick: () => { closeExport(true); deliver(p.id, 'share'); } }, mode === 'file' ? 'Share' : 'Share text') : null,
          h('button', { type: 'button', class: 'btn pkg-download', 'data-key': 'download-' + p.id, id: 'export-' + p.id, 'aria-label': `Download ${p.name}`, 'aria-describedby': did, onclick: () => { closeExport(true); deliver(p.id, 'download'); } }, 'Download')));
    };
    const docs = PACKAGES.filter((p) => p.embeds), data = PACKAGES.filter((p) => p.data);
    const toggle = h('input', { type: 'checkbox', role: 'switch', id: 'export-embed', 'data-key': 'embed', checked: embed, 'aria-describedby': 'export-embed-note', onchange: (e) => setEmbed(e.target.checked) });
    panel.replaceChildren(
      h('div', { class: 'export-head' }, h('h2', { id: 'export-title' }, 'Export ', h('span', { class: 'export-cv' }, `“${title}”`)),
        h('button', { type: 'button', class: 'icon export-close', 'data-key': 'close', 'aria-label': 'Close', onclick: () => closeExport(true) }, '✕')),
      h('section', { class: 'export-docs', 'aria-labelledby': 'export-docs-h' },
        h('h3', { id: 'export-docs-h', class: 'export-group' }, 'Documents'),
        h('ul', { class: 'pkgs' }, docs.map(row)),
        h('label', { class: 'embed', for: 'export-embed' }, toggle, h('span', { class: 'embed-text' }, h('b', null, 'Include machine-readable data'),
          h('span', { id: 'export-embed-note' }, 'JSON Resume, Europass, HR Open, schema.org and hResume inside the PDF, Word and Markdown files, so they can be imported again without loss. Applies to every CV.')))),
      h('section', { class: 'export-all', 'aria-labelledby': 'export-all-h' },
        h('h3', { id: 'export-all-h', class: 'export-group' }, 'Everything'),
        h('ul', { class: 'pkgs' }, row(pkg('zip')))),
      h('section', { class: 'export-data' },
        h('h3', { class: 'export-group' }, h('button', { type: 'button', class: 'export-more', id: 'export-data-btn', 'data-key': 'data', 'aria-expanded': String(dataOpen), 'aria-controls': 'export-data',
          onclick: () => { dataOpen = !dataOpen; renderExport(); } }, h('span', { class: 'caret', 'aria-hidden': 'true' }), 'Data files', h('span', { class: 'export-count' }, ` (${data.length})`))),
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

  const item = (title, detail, run, id) => h('button', { type: 'button', role: 'menuitem', tabindex: '-1', id, onclick: () => { closeMenus(true); run(); } }, h('b', null, title), h('span', null, detail));

  /* ---------- ⋯: import, backup, samples, source, about ---------- */
  $('#more-menu').append(
    item('Import…', 'JSON Resume, Europass, HR Open, JSON-LD, hResume, a PDF, Word document or ZIP made here, a LinkedIn export, or a backup', () => $('#import-input').click()),
    item('Back up everything', 'The master CV with every CV and translation, as one JSON file', backupAll),
    item('Samples…', 'Example resumes in several languages and layouts', samples),
    item('Edit source (JSON)', 'The master file itself (all CVs included), for advanced edits', editSource),
    item('About & agents', 'What this is, privacy, and how AI agents can use it', about),
  );
  function backupAll() {
    U.download(`polyglot-cv-backup-${new Date().toISOString().slice(0, 10)}.json`, C.backup(doc), 'application/json;charset=utf-8');
    toast('Backed up the master CV and ' + cvs().length + ' CV' + (cvs().length === 1 ? '' : 's'));
  }
  /** "Replace everything?" — true when the app is empty or the person agrees. */
  async function replaceOk(what) {
    if (isEmpty()) return true;
    const n = cvs().length;
    return !!(await ask({ title: 'Replace everything?', text: `${what} replaces your master CV${n ? ` and all ${n} of your CVs` : ''}. Back up everything first (⋯ → Back up everything) if you may need them again.`,
      buttons: [['replace', 'Replace everything', 'danger']] }));
  }
  async function samples() {
    const r = await ask({ title: 'Samples', text: 'Example resumes to look around with: several languages, scripts and national layouts.', buttons: SAMPLES, list: true });
    if (!r || !(await replaceOk('The sample'))) return;
    replaceAll(M.sample(r.value), true);
  }
  /** The whole doc as JSON. Nothing applies while typing: Apply applies a JSON object that is a resume or a doc (asking
   * first when that would remove CVs); Cancel leaves everything as it was. */
  function editSource() {
    const ta = h('textarea', { id: 'json-edit', spellcheck: 'false', 'aria-label': 'Source of the master CV (JSON)' });
    ta.value = C.backup(doc);
    const st = h('span', { id: 'json-status', role: 'status' });
    const say = (text, ok) => { st.textContent = text; st.className = ok ? 'ok' : 'bad'; };
    /** The doc the text describes, or a reason it cannot be applied. */
    const parse = () => {
      let j;
      try { j = JSON.parse(ta.value); } catch (e) { return { error: e.message }; }
      if (!U.isObj(j)) return { error: 'Not applied: the source must be a JSON object (the master CV), not ' + (Array.isArray(j) ? 'a list' : j === null ? 'null' : 'a ' + typeof j) + '.' };
      if (!U.isObj(j.basics) && !(U.isObj(j.meta) && U.isObj(j.meta.polyglotcv))) return { error: 'Not applied: this object has no basics and no meta.polyglotcv, so it is not a resume.' };
      return { next: C.migrate(j) };
    };
    let t;
    ta.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => { const r = parse(); if (r.error) say(r.error, false); else say('Valid — press Apply to use it', true); }, 250);
    });
    ask({ id: 'json-dialog', title: 'Source (JSON) of the master CV', wide: true,
      body: [h('p', { class: 'hint' }, 'JSON Resume v1.0.0 plus a few optional extensions; your CVs and translations are in meta.polyglotcv. Nothing changes until you press Apply; Cancel leaves everything as it was. ', st), ta],
      buttons: [['apply', 'Apply', 'primary']],
      validate: () => {
        clearTimeout(t);
        const r = parse();
        if (r.error) { say(r.error, false); ta.focus(); return false; }
        const keep = new Set((r.next.meta.polyglotcv.cvs || []).map((c) => c.id)), gone = cvs().filter((c) => !keep.has(c.id));
        if (gone.length && !confirm(`Applying this removes ${gone.length} CV${gone.length === 1 ? '' : 's'} (${gone.map((c) => '“' + c.title + '”').join(', ')}) with ${gone.length === 1 ? 'its' : 'their'} tailoring. Remove ${gone.length === 1 ? 'it' : 'them'}?`)) {
          say('Not applied: your CVs are kept.', false); return false;
        }
        setDoc(r.next);
        if (!cvs().some((c) => c.id === activeCv)) activeCv = null;
        refreshAll();
        return true;
      } });
  }
  function about() {
    const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    ask({ title: 'About Polyglot CV', cancel: 'Close', body: [
      h('p', null, 'Write your resume once as a master CV, then make a CV for each application — in any layout and language — and export it as a PDF that embeds JSON Resume, Europass XML, HR Open, schema.org JSON-LD and hResume, or as each of those files.'),
      h('p', null, 'Everything stays in this browser: nothing is uploaded. Back up everything (⋯) to keep a copy or move to another device.',
        // the privacy page exists on the website (tools/build-site.mjs), not next to a file opened from disk
        /^https?:$/.test(location.protocol) ? [' ', a('privacy/', 'Privacy')] : null),
      // so do the pages on what résumé software reads from a CV
      /^https?:$/.test(location.protocol) ? h('p', null, 'Why résumé parsers misread CVs: ', a('ats-friendly-resume/', 'ATS-friendly résumés'), ' and ', a('proof/', 'see what résumé software reads'), '.') : null,
      h('p', null, 'For AI agents: ', a('llms.txt', 'llms.txt'), ', the ', a('agents/guide.md', 'agent guide'), ', the in-page ', a('agents/webmcp.md', 'WebMCP tools'), ' and an ', a('skills/polyglot-cv/SKILL.md', 'Agent Skill'), '.'),
      h('p', { class: 'hint' }, PCV.GENERATOR),
    ] });
  }

  /* ---------- import ---------- */
  const PREFER = ['resume.json', 'attachment.xml', 'europass-cv.xml', 'hr-open-candidate.json', 'schema-org-person.jsonld', 'resume.jsonld', 'hresume.html', 'resume.html', 'Europass-XML-Attachment.xml', 'Europass-CV-XML-Attachment.xml', 'CV.xml'];
  async function importFile(name, bytes) {
    const head = U.dec(bytes.subarray(0, 8));
    if (head.startsWith('%PDF')) {
      const files = await PCV.pdf.extract(bytes);
      if (!files.length) throw new Error('This PDF carries no embedded resume data. (Only PDFs exported by this app, or Europass PDFs, can be re-imported.)');
      return importFrom(files, 'PDF');
    }
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const files = await U.unzip(bytes);
      if (PCV.docx.isDocx(files)) { // a Word document: the files it carries as Custom XML parts (ours: lossless)
        const parts = PCV.docx.extractParts(files);
        if (!parts.length) throw new Error('This Word document carries no embedded resume data. (Only .docx files exported by this app can be re-imported; to use another document, copy its text into the form.)');
        return importFrom(parts.map((f) => ({ name: f.name, data: U.enc(f.data) })), 'DOCX');
      }
      if (PCV.formats.linkedin && PCV.formats.linkedin.detectFiles(files)) return { model: PCV.formats.linkedin.importFiles(files), source: 'LinkedIn data export', notices: PCV.formats.linkedin.notices(files) };
      return importFrom(files, 'ZIP');
    }
    return importText(U.dec(bytes).replace(/^﻿/, ''), name);
  }
  async function importFrom(files, container) {
    const rank = (f) => { const base = f.name.split('/').pop(); const i = PREFER.indexOf(base); return i < 0 ? (/\.pdf$/i.test(base) ? 50 : /\.docx$/i.test(base) ? 51 : /\.(md|markdown)$/i.test(base) ? 52 : 99) : i; };
    const sorted = files.slice().sort((a, b) => rank(a) - rank(b));
    for (const f of sorted) {
      try { const r = await importFile(f.name, f.data); return Object.assign({}, r, { source: `${r.source} (from ${container}: ${f.name})` }); }
      catch (e) { /* try the next file */ }
    }
    throw new Error(`No importable resume found in this ${container}.`);
  }
  /** { model, source } — `backup: true` (model = the backup's JSON) for a backup made by "Back up everything". */
  function importText(text, name) {
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    if (json && C.isBackup(json)) return { model: json, source: 'Polyglot CV backup', backup: true };
    if (!json && PCV.markdown.detect(text, name)) return importMarkdown(text);
    const order = json ? ['jsonld', 'hropen', 'jsonresume'] : /^\s*(<\?xml|<(\w+:)?Candidate)/.test(text) ? ['europass', 'hresume'] : ['hresume', 'europass'];
    for (const id of order) {
      const f = PCV.formats[id];
      if (f.detect(text, json)) return { model: f.import(text, json), source: f.label };
    }
    if (json) return { model: PCV.formats.jsonresume.import(text, json), source: 'JSON (treated as JSON Resume)' };
    throw new Error(`Unrecognised file${name ? ' “' + name + '”' : ''}. Supported: JSON Resume, Europass XML, HR Open JSON, JSON-LD, hResume HTML, PDF/DOCX/Markdown/ZIP exported by this app.`);
  }
  /** A Markdown file: the data files it carries in link reference definitions (fenced code blocks before; ours: lossless from resume.json). Its text is not
   *  read: a CV cannot be told apart from any other text there. */
  async function importMarkdown(text) {
    const files = await PCV.markdown.extract(text);
    if (!files.length) throw new Error('This Markdown file carries no embedded resume data. (Only Markdown files exported by this app with “Include machine-readable data” on can be imported; to use another file, copy its text into the form.)');
    const r = await importFrom(files.map((f) => ({ name: f.name, data: U.enc(f.data) })), 'Markdown');
    return Object.assign(r, { notices: (r.notices || []).concat('Read from the data at the end of the Markdown file; changes made to its text are not imported.') });
  }
  async function doImport(file) {
    let r;
    try { r = await importFile(file.name, new Uint8Array(await file.arrayBuffer())); } catch (e) { console.error(e); toast(e.message, 'error'); return; }
    try {
      if (r.backup) {
        if (!(await replaceOk(`The backup “${file.name}”`))) return;
        replaceAll(r.model);
        toast(`Restored the backup: the master CV and ${cvs().length} CV${cvs().length === 1 ? '' : 's'}`);
        return;
      }
      const name = M.displayName(M.normalize(r.model).basics) || file.name;
      let how = 'replace';
      if (!isEmpty()) {
        const a = await ask({ title: `Import “${name}”`, text: `Read from ${r.source}. What should it become?`, list: true,
          body: h('ul', { class: 'hint import-choices' },
            h('li', null, 'Use as master: the file’s content replaces your master CV’s entries — entries it lacks are removed from the master (your CVs and their tailoring stay).'),
            h('li', null, 'Add as a new CV: one more CV that prints what the file holds; your master keeps its entries.'),
            h('li', null, 'Replace everything: the file replaces your master CV and all your CVs.')),
          buttons: [['master', 'Use as master (keep my CVs)'], ['cv', 'Add as a new CV'], ['replace', 'Replace everything', 'danger']] });
        if (!a) return;
        how = a.value;
      }
      if (how === 'master') { const x = C.useAsMaster(doc, r.model); setDoc(x.doc); switchTo(x.cvId || activeCv); }
      else if (how === 'cv') switchTo(C.addAsCV(doc, r.model, { title: 'Imported · ' + name }));
      else replaceAll(r.model, true);
      toast('Imported from ' + r.source + (/JSON Resume|PDF|DOCX|ZIP|Markdown/.test(r.source) ? '' : ' — check the result: other formats carry less detail than JSON Resume.') + (r.notices || []).map((n) => ' ' + n).join(''));
    } catch (e) { console.error(e); toast(e.message, 'error'); }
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
    const done = () => { const n = $('#layout-offer'); if (n) { const back = n.contains(document.activeElement); n.remove(); if (back) $('#switcher-btn').focus({ preventScroll: true }); } };
    const newCv = () => { done(); const nid = C.createCV(doc, { layout: id }); switchTo(nid); toast('Created “' + activeRecord().title + '”'); };
    const switchCv = () => {
      done();
      const rec = cvs().find((c) => c.id === cv.id);
      if (!rec) return;
      rec.settings.layout = id;
      switchTo(rec.id);
      toast('“' + rec.title + '” now uses ' + label);
    };
    const text = cv ? ` You are viewing “${cv.title}” (${layoutLabel(cv.settings.layout || 'default')}); nothing changes unless you choose.`
      : ' You are viewing your master CV; nothing changes unless you choose.';
    $('#notices').append(h('div', { class: 'notice', id: 'layout-offer' },
      h('p', { role: 'status' }, h('b', null, `This link is for the ${label} layout.`), text),
      h('div', { class: 'notice-actions' },
        cv ? h('button', { type: 'button', class: 'btn primary', 'data-act': 'switch', onclick: switchCv }, `Switch “${cv.title}” to ${label}`) : null,
        h('button', { type: 'button', class: 'btn' + (cv ? '' : ' primary'), 'data-act': 'new', onclick: newCv }, `New CV in ${label}`),
        h('button', { type: 'button', class: 'btn ghost', 'data-act': 'dismiss', onclick: done }, 'Dismiss'))));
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
    toast('Typesetting PDF to print…');
    try {
      const { bytes } = await exportedPDF();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (win) win.location = url; else U.download(fileBase() + '.pdf', bytes, 'application/pdf');
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) { console.error(err); if (win) win.close(); toast('PDF failed: ' + err.message, 'error'); }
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
    const reload = h('button', { type: 'button', class: 'btn primary', onclick: reloadBlank }, 'Reload page');
    $('#notices').append(h('div', { class: 'notice', id: 'storage-blank' },
      h('p', { role: 'alert' }, h('b', null, 'Your saved CV didn’t load this time.'), ' Chrome, Edge and similar browsers sometimes open a local file with empty storage. Reload the page to get your CV back, before you edit.'),
      h('div', { class: 'notice-actions' }, reload, h('button', { type: 'button', class: 'btn', onclick: startFresh }, 'Start fresh here'))));
    const w = $('#welcome');
    if (w && w.open) { w.close(); reload.focus(); }
  }
  /** "Start fresh here": the storage is taken as really empty (site data cleared, or no CV was ever saved): the notice
   *  goes and this tab saves again. */
  async function startFresh() {
    const a = await ask({ id: 'fresh-ask', title: 'Start fresh in this tab?', text: 'Use this only if you cleared this browser’s data or never saved a CV here: this tab then saves your edits. If your saved CV just didn’t load, it is not loaded here and edits made here may not be kept: reload the page instead.',
      buttons: [['fresh', 'Start fresh here', 'primary']] });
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
      const a = await ask({ id: 'reload-ask', title: 'Reload and lose your edits?', text: 'Edits made in this tab will be lost: this load didn’t use your saved storage. To keep them, back up everything (or export) first, then reload and import the backup.',
        buttons: [['backup', 'Back up everything first', 'primary'], ['reload', 'Reload and lose my edits', 'danger']] });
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
