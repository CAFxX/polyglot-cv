/* App shell: state, persistence, import/export, preview tabs, settings. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model, { h } = PCV.editor;
  const STORE = 'polyglotcv:v1';
  const FORMAT_IDS = ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'];
  const $ = (s) => document.querySelector(s);

  let model;
  try { model = M.normalize(JSON.parse(localStorage.getItem(STORE)) || M.sample('en')); } catch (e) { model = M.sample('en'); }

  /* ---------- fonts for on-screen preview (same faces as the PDF) ---------- */
  (function loadFaces() {
    const faces = [['PCV Serif', 'serif-light', '300', 'normal'], ['PCV Serif', 'serif-regular', '400', 'normal'], ['PCV Serif', 'serif-italic', '400', 'italic'], ['PCV Serif', 'serif-semibold', '600', 'normal'], ['PCV Sans', 'sans-regular', '400', 'normal'], ['PCV Sans', 'sans-semibold', '600', 'normal']];
    for (const [fam, key, weight, style] of faces) {
      try { const ff = new FontFace(fam, U.b64ToBytes(PCV.FONTS[key]), { weight, style }); document.fonts.add(ff); ff.load(); } catch (e) { /* system fallback */ }
    }
    const st = document.createElement('style'); st.textContent = PCV.RESUME_CSS; document.head.append(st);
  })();

  /* ---------- toast & warnings ---------- */
  function toast(msg, kind = 'info') {
    const t = h('div', { class: 'toast ' + kind, role: kind === 'error' ? 'alert' : 'status' }, msg);
    $('#toasts').append(t); setTimeout(() => t.remove(), kind === 'error' ? 9000 : 4000);
  }
  let pdfWarnings = [];
  const validity = {}; // format id → { snap, r }: latest validation result (js/validate.js), shown while the resume is unchanged
  function allWarnings() {
    const out = [];
    FORMAT_IDS.forEach((id) => { const f = PCV.formats[id]; if (f.warnings) f.warnings(model).forEach((w) => out.push([f.label, w])); });
    pdfWarnings.forEach((w) => out.push(['PDF', w]));
    const snap = JSON.stringify(model);
    FORMAT_IDS.forEach((id) => { const v = validity[id]; if (v && !v.r.ok && v.snap === snap) out.push([PCV.formats[id].label, `not valid (${v.r.validator}): ${v.r.errors.slice(0, 3).join('; ')}${v.r.errors.length > 3 ? '; …' : ''}`]); });
    return out;
  }
  function renderWarnings() {
    const w = allWarnings();
    const el = $('#warnings');
    el.hidden = !w.length;
    el.innerHTML = '';
    if (w.length) el.append(h('details', null, h('summary', null, `${w.length} note${w.length > 1 ? 's' : ''} about format limits`), h('ul', null, w.map(([f, m]) => h('li', null, h('b', null, f + ': '), m)))));
  }

  /* ---------- validation of generated files (js/validate.js): on every export and in the Formats tab ---------- */
  const validatable = (ids) => ids.filter((id) => PCV.validate && PCV.validate.formats.includes(id));
  const exportsOf = (ids) => Object.fromEntries(validatable(ids).map((id) => [id, PCV.formats[id].export(model)]));
  /** texts: { formatId: generated text }. Records the results (→ warnings) and, unless quiet, toasts failures. */
  async function checkFiles(texts, quiet) {
    const snap = JSON.stringify(model);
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
  let saveT, previewT, pdfT, pdfDirty = true;
  function changed(structural) {
    if (structural) renderEditor();
    clearTimeout(saveT); saveT = setTimeout(save, 400);
    clearTimeout(previewT); previewT = setTimeout(renderPreview, 120);
    pdfDirty = true;
    if (activeTab === 'pdf') { clearTimeout(pdfT); pdfT = setTimeout(renderPDF, 900); }
    if (activeTab === 'formats') { clearTimeout(pdfT); pdfT = setTimeout(renderFormat, 300); }
    if (activeSide === 'json') renderJSONEditor();
  }
  /** The whole resume was replaced (import, sample, New, agent tools): refresh every view, including the open tab. */
  function refreshAll() {
    pdfDirty = true; renderEditor(); renderPreview(); save();
    if (activeSide === 'settings') renderSettings();
    if (activeSide === 'json') renderJSONEditor();
    clearTimeout(pdfT);
    if (activeTab === 'pdf') renderPDF();
    if (activeTab === 'formats') renderFormat();
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(model)); $('#saved').textContent = 'Saved in this browser'; }
    catch (e) { $('#saved').textContent = 'Not saved locally (storage full — a large photo?)'; }
  }

  /* ---------- side panels ---------- */
  let activeSide = 'edit';
  function renderEditor() { PCV.editor.render($('#editor'), model, changed); }
  function renderJSONEditor() {
    const ta = $('#json-edit');
    if (document.activeElement !== ta) ta.value = JSON.stringify(M.forExport(model), null, 2);
  }
  $('#json-edit').addEventListener('input', (e) => {
    try { model = M.normalize(JSON.parse(e.target.value)); $('#json-status').textContent = 'Valid JSON'; $('#json-status').className = 'ok'; changed(false); }
    catch (err) { $('#json-status').textContent = err.message; $('#json-status').className = 'bad'; }
  });
  document.querySelectorAll('[data-side]').forEach((btn) => btn.addEventListener('click', () => {
    activeSide = btn.dataset.side;
    document.querySelectorAll('[data-side]').forEach((b) => b.setAttribute('aria-selected', b === btn));
    document.querySelectorAll('.side-panel').forEach((p) => (p.hidden = p.id !== 'side-' + activeSide));
    if (activeSide === 'json') renderJSONEditor();
    if (activeSide === 'edit') renderEditor();
    if (activeSide === 'settings') renderSettings();
  }));

  /* ---------- settings ---------- */
  const LOCALES = ['en', 'en-GB', 'en-US', 'en-IN', 'en-NG', 'ar', 'ar-EG', 'bn', 'de', 'el', 'es', 'es-MX', 'fa', 'fr', 'he', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'pt-BR', 'ru', 'sv', 'sw', 'ta', 'th', 'tr', 'uk', 'ur', 'vi', 'yo', 'zh-Hans', 'zh-Hant'];
  function renderSettings() {
    const s = model.meta.polyglotcv, root = $('#settings'), L = PCV.i18n.labels(model), base = PCV.i18n.baseLabels(s.locale);
    root.innerHTML = '';
    const set = (k, v, structural) => { s[k] = v; changed(k === 'layout'); if (structural) renderSettings(); }; // layout: the form enables other fields
    const loc = h('input', { id: 'set-locale', list: 'locales', value: s.locale || '', placeholder: 'BCP 47, e.g. pt-BR', onchange: (e) => {
      const v = e.target.value.trim();
      try { const canon = Intl.getCanonicalLocales(v)[0]; set('locale', canon, true); } catch (err) { toast('Not a valid BCP 47 language tag: ' + v, 'error'); e.target.value = s.locale; }
    } });
    const dn = (t) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(t); } catch (e) { return t; } };
    root.append(
      h('div', { class: 'grid' },
        h('div', { class: 'field' }, h('label', { for: 'set-locale' }, 'Resume language & region'), loc,
          h('datalist', { id: 'locales' }, LOCALES.map((l) => h('option', { value: l }, dn(l)))),
          h('small', null, `${dn(s.locale || 'en')} — dates, numbers, country and language names follow this locale. ${PCV.i18n.hasBuiltIn(s.locale) ? 'Built-in headings available.' : 'No built-in headings for this language yet: type your own below.'}`)),
        h('div', { class: 'field' }, h('label', { for: 'set-dir' }, 'Text direction'), (() => { const el = h('select', { id: 'set-dir', onchange: (e) => set('direction', e.target.value) }, h('option', { value: 'auto' }, `Automatic (${U.dirOf(s.locale, 'auto').toUpperCase()})`), h('option', { value: 'ltr' }, 'Left to right'), h('option', { value: 'rtl' }, 'Right to left')); el.value = s.direction || 'auto'; return el; })()),
        h('div', { class: 'field' }, h('label', { for: 'set-paper' }, 'Paper'), (() => { const el = h('select', { id: 'set-paper', onchange: (e) => set('paper', e.target.value) }, h('option', { value: 'A4' }, 'A4 (210 × 297 mm)'), h('option', { value: 'Letter' }, 'US Letter (8.5 × 11 in)')); el.value = s.paper || 'A4'; return el; })()),
        h('div', { class: 'field' }, h('label', { for: 'set-accent' }, 'Accent colour'), h('input', { id: 'set-accent', type: 'color', value: s.accent || '#1f5f6b', oninput: (e) => set('accent', e.target.value) })),
        h('div', { class: 'field check' }, h('label', null, (() => { const c = h('input', { type: 'checkbox', onchange: (e) => set('showPhoto', e.target.checked) }); c.checked = s.showPhoto !== false; return c; })(), ' Show photo (if one is set)')),
        ...layoutSettings(s, set),
      ),
      h('h3', null, 'Sections & headings'),
      h('p', { class: 'hint' }, 'Reorder, hide, or rename any heading. Empty = built-in heading for the resume language.'),
      h('ol', { class: 'order' }, s.order.map((k, i) => h('li', null,
        (() => { const c = h('input', { type: 'checkbox', title: 'Show this section', 'aria-label': 'Show ' + k, onchange: (e) => { s.hidden = (s.hidden || []).filter((x) => x !== k); if (!e.target.checked) s.hidden.push(k); changed(false); } }); c.checked = !(s.hidden || []).includes(k); return c; })(),
        h('input', { type: 'text', value: (s.headings || {})[k] || '', placeholder: base[k], 'aria-label': 'Heading for ' + k, oninput: (e) => { s.headings = s.headings || {}; if (e.target.value.trim()) s.headings[k] = e.target.value; else delete s.headings[k]; changed(false); } }),
        h('button', { type: 'button', class: 'icon', disabled: i === 0, 'aria-label': 'Move up', onclick: () => { [s.order[i - 1], s.order[i]] = [s.order[i], s.order[i - 1]]; changed(false); renderSettings(); } }, '↑'),
        h('button', { type: 'button', class: 'icon', disabled: i === s.order.length - 1, 'aria-label': 'Move down', onclick: () => { [s.order[i + 1], s.order[i]] = [s.order[i], s.order[i + 1]]; changed(false); renderSettings(); } }, '↓')))),
      h('details', null, h('summary', null, 'Other labels (present, native, CEFR, page…)'), h('div', { class: 'grid' },
        ['present', 'native', 'listening', 'reading', 'spokenInteraction', 'spokenProduction', 'writing', 'courses', 'grade', 'page', 'embedded'].map((k) => h('div', { class: 'field' + (k === 'embedded' ? ' wide' : '') }, h('label', null, k), h('input', { type: 'text', value: (s.headings || {})[k] || '', placeholder: base[k], oninput: (e) => { s.headings = s.headings || {}; if (e.target.value.trim()) s.headings[k] = e.target.value; else delete s.headings[k]; changed(false); } }))))),
    );
    void L;
  }

  /** "PDF layout" select (meta.polyglotcv.layout) and the settings of the selected national form. */
  function layoutSettings(s, set) {
    const id = PCV.layouts[s.layout] ? s.layout : 'default', lay = PCV.layouts[id];
    const sel = h('select', { id: 'set-layout', onchange: (e) => set('layout', e.target.value, true) }, Object.values(PCV.layouts).map((l) => h('option', { value: l.id }, l.label)));
    sel.value = id;
    const out = [h('div', { class: 'field wide' }, h('label', { for: 'set-layout' }, 'PDF layout'), sel, h('small', null, lay.description || 'One column in the resume’s language; mirrored for right-to-left scripts.'))];
    // Layout-specific settings are always listed; those the selected layout doesn't use are disabled, with a note.
    const NAME = Object.fromEntries(Object.values(PCV.layouts).map((l) => [l.id, l.label]));
    const usedBy = (ids) => ids.includes(id);
    const note = (ids) => (usedBy(ids) ? null : h('small', { class: 'unused' }, 'Used by: ' + ids.map((x) => NAME[x] || x).join(', ')));
    const wrap = (ids, el, hint) => { const f = h('div', { class: 'field' + (usedBy(ids) ? '' : ' disabled') }, ...el, hint && usedBy(ids) ? h('small', null, hint) : null, note(ids)); if (!usedBy(ids)) f.querySelectorAll('input,select').forEach((x) => { x.disabled = true; }); return f; };
    const text = (ids, k, label, placeholder, hint) => wrap(ids, [h('label', { for: 'set-' + k }, label), h('input', { id: 'set-' + k, type: 'text', value: s[k] || '', placeholder, oninput: (e) => set(k, e.target.value.trim()) })], hint);
    const choice = (ids, k, label, opts) => { const el = h('select', { id: 'set-' + k, onchange: (e) => set(k, e.target.value) }, opts.map(([v, t]) => h('option', { value: v }, t))); el.value = s[k] || opts[0][0]; return wrap(ids, [h('label', { for: 'set-' + k }, label), el]); };
    const check = (ids, k, label, def) => { const c = h('input', { id: 'set-' + k, type: 'checkbox', onchange: (e) => set(k, e.target.checked) }); c.checked = s[k] == null ? def : !!s[k]; const f = wrap(ids, [h('label', null, c, ' ' + label)]); f.classList.add('check'); return f; };
    const JP = ['jp-rirekisho', 'jp-shokumu'];
    out.push(
      h('h3', { class: 'wide' }, 'Form-specific settings'),
      text(['jp-rirekisho', 'jp-shokumu', 'kr-standard', 'de-lebenslauf'], 'documentDate', 'Date on the document', 'YYYY-MM-DD (empty = today)', 'The date printed on the 履歴書 (年月日現在), the 職務経歴書 and the German signature line; on the Korean form, the date up to which ongoing jobs are counted.'),
      choice(JP, 'calendar', 'Years', [['gregorian', 'Western (2026年)'], ['japanese', 'Japanese era (令和8年)']]),
      choice(['jp-shokumu'], 'jpOrder', 'Format of 職務経歴', [['chronological', 'Oldest first (編年体式)'], ['reverse', 'Newest first (逆編年体式)'], ['career', 'By kind of work (キャリア式)']]),
      check(['kr-standard'], 'blind', 'Blind hiring (블라인드 채용): leave out the education section (학력사항)', false),
      check(['de-lebenslauf'], 'signature', 'Ort, Datum and signature line', true),
      text(['de-lebenslauf'], 'signaturePlace', 'Place (Ort)', 'e.g. Köln', 'Typed by you; never taken from your address.'),
    );
    return out;
  }

  /* ---------- preview tabs ---------- */
  let activeTab = 'page';
  /* The preview uses the same per-script fonts as the PDF: fetched (and cached) in the background while typing. */
  const previewFonts = new Set();
  let prefetchT = null;
  function prefetchFonts() {
    clearTimeout(prefetchT);
    prefetchT = setTimeout(async () => {
      try {
        const { fonts } = await PCV.pdf.prefetch(model);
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
    prefetchFonts();
    $('#page').innerHTML = PCV.render.render(model);
    const art = $('#page .pcv-resume'); if (art) art.dataset.paper = model.meta.polyglotcv.paper;
    fitPage();
    document.documentElement.style.setProperty('--paper-w', model.meta.polyglotcv.paper === 'Letter' ? '8.5in' : '210mm');
    renderWarnings();
  }
  let pdfUrl = null, pdfBusy = false, pdfBytes = null;
  /* Browsers that cannot show a PDF inside the page (Android, some in-app browsers) get Open / Share buttons. */
  const inlinePDF = navigator.pdfViewerEnabled !== false && !/Android/i.test(navigator.userAgent) && !matchMedia('(pointer: coarse)').matches;
  $('#pdf-actions').hidden = inlinePDF; $('#pdf-frame').hidden = !inlinePDF;
  if (!inlinePDF && navigator.canShare) {
    $('#pdf-share').hidden = false;
    $('#pdf-share').addEventListener('click', async () => {
      if (!pdfBytes) return;
      const file = new File([pdfBytes], fileBase() + '.pdf', { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: M.displayName(model.basics) || 'Resume' }); } catch (e) { /* cancelled */ } }
      else U.download(file.name, pdfBytes, 'application/pdf');
    });
  }
  async function makePDF(opts) {
    const res = await PCV.pdf.build(model, opts);
    pdfWarnings = res.warnings; renderWarnings();
    return res;
  }
  async function renderPDF() {
    if (pdfBusy) { pdfT = setTimeout(renderPDF, 500); return; }
    if (!pdfDirty && pdfUrl) return;
    pdfBusy = true; $('#pdf-status').textContent = 'Typesetting…';
    try {
      const { bytes, pages } = await makePDF({ compress: 'fast' });
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      pdfUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      pdfBytes = bytes;
      if (inlinePDF) $('#pdf-frame').src = pdfUrl + '#view=FitH';
      $('#pdf-open').href = pdfUrl;
      $('#pdf-status').textContent = `${pages} page${pages > 1 ? 's' : ''} · ${(bytes.length / 1024).toFixed(0)} KB · 5 data files embedded`;
      pdfDirty = false;
    } catch (e) { console.error(e); $('#pdf-status').textContent = 'PDF error: ' + e.message; }
    finally { pdfBusy = false; }
  }
  let activeFormat = 'jsonresume';
  function renderFormat() {
    const f = PCV.formats[activeFormat];
    let text;
    try { text = f.export(model); } catch (e) { text = 'Export error: ' + e.message; console.error(e); }
    $('#format-code').textContent = text;
    const ws = f.warnings ? f.warnings(model) : [];
    $('#format-notes').innerHTML = '';
    $('#format-notes').append(...ws.map((w) => h('li', null, w)));
    showValidity(activeFormat, text);
  }
  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b === btn));
    document.querySelectorAll('.tab-panel').forEach((p) => (p.hidden = p.id !== 'tab-' + activeTab));
    if (activeTab === 'pdf') renderPDF();
    if (activeTab === 'formats') renderFormat();
  }));
  const fmtSel = $('#format-select');
  FORMAT_IDS.forEach((id) => fmtSel.append(h('option', { value: id }, PCV.formats[id].label + ' — ' + PCV.formats[id].filename)));
  fmtSel.addEventListener('change', (e) => { activeFormat = e.target.value; renderFormat(); });
  $('#format-copy').addEventListener('click', async () => { await navigator.clipboard.writeText($('#format-code').textContent); toast('Copied'); });
  $('#format-download').addEventListener('click', () => downloadFormat(activeFormat));

  /* ---------- export ---------- */
  /** ASCII file name (browsers silently replace non-ASCII download names with "download"). File *contents* keep
   *  every character; names in non-Latin scripts fall back to "resume". */
  function fileBase() {
    const MAP = { 'đ': 'd', 'Đ': 'D', 'ø': 'o', 'Ø': 'O', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ß': 'ss', 'ł': 'l', 'Ł': 'L', 'þ': 'th', 'Þ': 'Th', 'ð': 'd', 'ı': 'i', 'ħ': 'h' };
    const n = (M.displayName(model.basics) || '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x00-\x7f]/g, (c) => MAP[c] || ' ');
    const out = n.replace(/[^A-Za-z0-9 ._'-]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 60);
    return /[A-Za-z]/.test(out) ? out : 'resume';
  }
  async function exportPDF(layout) {
    toast('Typesetting PDF…');
    const id = layout || (PCV.layouts[model.meta.polyglotcv.layout] ? model.meta.polyglotcv.layout : 'default');
    try { const { bytes } = await makePDF({ compress: 'max', layout: id }); U.download(fileBase() + (id === 'default' ? '' : '-' + id) + '.pdf', bytes, 'application/pdf'); await checkFiles(exportsOf(FORMAT_IDS)); }
    catch (e) { console.error(e); toast('PDF failed: ' + e.message, 'error'); }
  }
  async function exportZip() {
    toast('Preparing all formats…');
    try {
      const files = FORMAT_IDS.map((id) => ({ name: PCV.formats[id].filename, data: PCV.formats[id].export(model) }));
      const texts = Object.fromEntries(FORMAT_IDS.map((id, i) => [id, files[i].data]));
      const { bytes } = await makePDF({ compress: 'max' });
      files.unshift({ name: fileBase() + '.pdf', data: bytes });
      await window.zopfli.ready;
      U.download(fileBase() + '-resume.zip', U.zip(files, { deflate: (d) => window.zopfli.deflateRawSync(d), comment: `${PCV.GENERATOR} — ${files.length} files` }), 'application/zip');
      await checkFiles(texts);
    } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'error'); }
  }
  const downloadFormat = (id) => { const f = PCV.formats[id], text = f.export(model); U.download(fileBase() + '-' + f.filename, text, f.mime + ';charset=utf-8'); return checkFiles({ [id]: text }); };
  const exportMenu = $('#export-menu');
  const item = (title, detail, run) => h('button', { type: 'button', role: 'menuitem', tabindex: '-1', onclick: () => { closeMenus(true); run(); } }, h('b', null, title), h('span', null, detail));
  exportMenu.append(
    h('div', { class: 'menu-group', role: 'presentation' }, 'Document'),
    ...Object.values(PCV.layouts).map((l) => item('PDF — ' + l.label, l.id === 'default' ? 'Typeset, PDF/A-3, with every format below embedded' : (l.description || '') + ' PDF/A-3, formats embedded.', () => exportPDF(l.id))),
    item('Everything (.zip)', 'The PDF in the selected layout plus every format below', exportZip),
    h('hr', { role: 'separator' }),
    h('div', { class: 'menu-group', role: 'presentation' }, 'Single format'),
    ...FORMAT_IDS.map((id) => item(PCV.formats[id].label, PCV.formats[id].filename, () => downloadFormat(id))),
  );
  $('#print').addEventListener('click', () => { document.querySelector('[data-tab="page"]').click(); setTimeout(() => window.print(), 50); });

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
      if (PCV.formats.linkedin && PCV.formats.linkedin.detectFiles(files)) return { model: PCV.formats.linkedin.importFiles(files), source: 'LinkedIn data export' };
      return importFrom(files, 'ZIP');
    }
    return importText(U.dec(bytes).replace(/^﻿/, ''), name);
  }
  async function importFrom(files, container) {
    const rank = (f) => { const base = f.name.split('/').pop(); const i = PREFER.indexOf(base); return i < 0 ? (/\.pdf$/i.test(base) ? 50 : 99) : i; };
    const sorted = files.slice().sort((a, b) => rank(a) - rank(b));
    for (const f of sorted) {
      try { const r = await importFile(f.name, f.data); return { model: r.model, source: `${r.source} (from ${container}: ${f.name})` }; }
      catch (e) { /* try the next file */ }
    }
    throw new Error(`No importable resume found in this ${container}.`);
  }
  function importText(text, name) {
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    const order = json ? ['jsonld', 'hropen', 'jsonresume'] : /^\s*(<\?xml|<(\w+:)?Candidate)/.test(text) ? ['europass', 'hresume'] : ['hresume', 'europass'];
    for (const id of order) {
      const f = PCV.formats[id];
      if (f.detect(text, json)) return { model: f.import(text, json), source: f.label };
    }
    if (json) return { model: PCV.formats.jsonresume.import(text, json), source: 'JSON (treated as JSON Resume)' };
    throw new Error(`Unrecognised file${name ? ' “' + name + '”' : ''}. Supported: JSON Resume, Europass XML, HR Open JSON, JSON-LD, hResume HTML, PDF/ZIP exported by this app.`);
  }
  async function doImport(file) {
    try {
      const r = await importFile(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!confirm(`Replace the current resume with “${M.displayName(r.model.basics) || file.name}” imported from ${r.source}?`)) return;
      model = r.model; pdfDirty = true;
      refreshAll();
      toast('Imported from ' + r.source + (/JSON Resume|PDF|ZIP/.test(r.source) ? '' : ' — check the result: other formats carry less detail than JSON Resume.'));
    } catch (e) { console.error(e); toast(e.message, 'error'); }
  }
  $('#import-input').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) doImport(f); e.target.value = ''; });
  window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  window.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) doImport(f); });

  /* ---------- new / samples ---------- */
  $('#new').addEventListener('click', () => { if (confirm('Start a blank resume? The current one will be replaced (export it first if you need it).')) { model = M.empty(); refreshAll(); } });
  $('#sample').addEventListener('change', (e) => {
    const k = e.target.value; e.target.value = '';
    if (k && confirm('Load the sample resume? The current one will be replaced.')) { model = M.sample(k); refreshAll(); }
  });

  /* ---------- menus (button + role=menu list; click, Escape, arrow keys, outside click) ---------- */
  function closeMenus(refocus) {
    document.querySelectorAll('.menu > button[aria-expanded="true"]').forEach((b) => { b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus(); });
  }
  document.querySelectorAll('.menu').forEach((menu) => {
    const btn = menu.querySelector(':scope > button'), list = menu.querySelector('.menu-list');
    const items = () => [...list.querySelectorAll('[role=menuitem]')];
    const open = (focusIdx) => { closeMenus(false); btn.setAttribute('aria-expanded', 'true'); if (focusIdx != null) items().at(focusIdx).focus(); };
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
  document.addEventListener('click', () => closeMenus(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(true); });

  /* ---------- installed app: offline cache, files opened with the app, files shared to it ---------- */
  if (/^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline mode unavailable:', e.message)));
  }
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => { for (const h of params.files || []) { await doImport(await h.getFile()); break; } });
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

  /* ---------- small screens: one pane at a time, page preview scaled to the width ---------- */
  document.querySelectorAll('.pane-switch [data-pane]').forEach((b) => b.addEventListener('click', () => {
    document.body.dataset.pane = b.dataset.pane;
    document.querySelectorAll('.pane-switch [data-pane]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    if (b.dataset.pane === 'preview') { fitPage(); if (activeTab === 'pdf') renderPDF(); }
    window.scrollTo(0, 0);
  }));
  function fitPage() {
    const wrap = $('#page'), art = wrap && wrap.querySelector('.pcv-resume');
    if (!art) return;
    art.style.zoom = '';
    const avail = wrap.clientWidth - 16, w = art.offsetWidth;
    if (w > avail && avail > 0) art.style.zoom = String(Math.max(0.3, avail / w));
  }
  window.addEventListener('resize', fitPage);

  /* ---------- first visit: a short welcome ---------- */
  (function welcome() {
    const KEY = 'polyglotcv:welcomed', dlg = $('#welcome');
    let seen = false; try { seen = !!localStorage.getItem(KEY); } catch (e) { /* no storage: show once per load */ }
    if (seen || !dlg || !dlg.showModal) return;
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
      if (dlg.returnValue === 'blank') { model = M.empty(); refreshAll(); }
      // "sample" keeps the sample that a first visit starts with
    });
    dlg.showModal(); show();
  })();

  renderEditor(); renderPreview();
  PCV.app = { get model() { return model; }, set model(m) { model = M.normalize(m); refreshAll(); }, importFile, importText, makePDF, download: async (fmt) => (fmt === 'pdf' ? exportPDF() : fmt === 'zip' ? exportZip() : PCV.formats[fmt] && !PCV.formats[fmt].importOnly ? downloadFormat(fmt) : Promise.reject(new Error('Unknown format: ' + fmt))) };
})();
