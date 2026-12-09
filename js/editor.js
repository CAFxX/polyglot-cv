/* The form, rendered from the field registry (js/fields.js) in the order the CV prints, for the master or one derived CV:
 *   PCV.editor.render(root, { doc, cvId, lang }, onChange)
 * doc: the document (js/cvs.js); cvId: the CV being viewed (null = the master); lang: the UI language (names of languages
 * and countries in suggestions). onChange(structural) after every edit; structural = the form must be drawn again
 * (the caller calls render again). Typing edits the master; a CV's own switches (section shown / heading, photo shown,
 * sensitive data included) edit that CV.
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
  const PCV = window.PCV, U = PCV.util, F = PCV.fields, C = PCV.cvs, N = PCV.names;

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  }

  const GROUP_TITLES = { you: 'You', contact: 'Contact', where: 'Where you live', personal: 'Personal details', sensitive: 'Sensitive disclosures', summary: 'Summary' };
  const SECTIONS = {
    profiles: { title: 'Online profiles', add: 'Add profile', item: (it) => it.network || it.url || 'Profile' },
    work: { title: 'Experience', add: 'Add experience', item: (it) => [it.position, it.name].filter(Boolean).join(' · ') || 'Experience',
      hint: 'Include whatever counts for you: employment, self-employment, freelancing, caregiving, career breaks. Employer and dates are optional; entries may overlap; order is yours.' },
    education: { title: 'Education', add: 'Add education', item: (it) => [it.studyType, it.area, it.institution].filter(Boolean).join(' · ') || 'Education',
      hint: 'Formal or informal, finished or not. No degree or institution is required.' },
    skills: { title: 'Skills', add: 'Add skill', item: (it) => it.name || 'Skill' },
    languages: { title: 'Languages', add: 'Add language', item: (it) => it.language || it.code || 'Language', hint: 'You may have several native languages. CEFR levels are optional.' },
    certificates: { title: 'Certifications', add: 'Add certification', item: (it) => it.name || 'Certification' },
    projects: { title: 'Projects', add: 'Add project', item: (it) => it.name || 'Project' },
    awards: { title: 'Awards', add: 'Add award', item: (it) => it.title || 'Award' },
    publications: { title: 'Publications', add: 'Add publication', item: (it) => it.name || 'Publication' },
    volunteer: { title: 'Volunteering', add: 'Add volunteering', item: (it) => [it.position, it.organization].filter(Boolean).join(' · ') || 'Volunteering' },
    interests: { title: 'Interests', add: 'Add interest', item: (it) => it.name || 'Interest' },
    references: { title: 'References', add: 'Add reference', item: (it) => it.name || 'Reference' },
  };
  const ITEM_NAMES = { highlights: 'highlight', courses: 'course' };
  const DATE_HINT = 'YYYY, YYYY-MM or YYYY-MM-DD — only as precise as you know';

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
  let focusNext = null; // id of the control to focus after the next render (a new entry or item)
  let lastView = null; // { root, doc, cv } of the latest render
  let ctx = null; // the render in progress: { doc, cv, lang, layouts, locale, onChange, live }

  const layoutLabel = (id) => (PCV.layouts && PCV.layouts[id] ? PCV.layouts[id].label : id);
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
    const labels = fd.layouts.map(layoutLabel).join(', ');
    if (ctx.cv && fd.key === 'basics.image') return prints(fd) ? null : h('small', { class: 'used-by' }, `◇ This CV’s layout never prints a photo (photos are printed by: ${labels}).`);
    if (ctx.cv) return prints(fd) ? null : h('small', { class: 'used-by' }, `◇ Not printed by this CV’s layout (used by: ${labels}). Kept for your other CVs.`);
    const using = cvsOf(ctx.doc).filter((c) => fd.layouts.includes(c.settings && c.settings.layout)).map((c) => c.title);
    if (using.length) return h('small', { class: 'used-by' }, '◇ Used by: ', using.map((t, i) => [i ? ' · ' : '', h('bdi', null, t)]));
    return prints(fd) ? null : h('small', { class: 'used-by' }, `◇ Not printed by any of your CVs (used by: ${labels}).`);
  }

  function wrapper(fd, id, path, kids, cls) {
    return h('div', { class: 'field' + (fd.wide ? ' wide' : '') + (cls ? ' ' + cls : ''), id: 'w-' + id, 'data-key': fd.key, 'data-path': path },
      kids, fd.hint ? h('small', { class: 'hint-text' }, fd.hint) : null, usedNote(fd), h('div', { class: 'field-notes', id: 'n-' + id }));
  }

  /* ---------- controls ---------- */
  function textControl(fd, b, id, extra) {
    const val = b.get();
    let el;
    switch (fd.type) {
      case 'textarea':
        el = h('textarea', { id, rows: fd.rows || 4, dir: 'auto', oninput: (e) => b.set(e.target.value) }); el.value = val || ''; break;
      case 'lines': // a list of strings without ids (none in basics today), one per line
        el = h('textarea', { id, rows: 3, dir: 'auto', oninput: (e) => b.set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }); el.value = (val || []).join('\n'); break;
      case 'tags':
        el = h('input', { id, type: 'text', dir: 'auto', oninput: (e) => b.set(e.target.value.split(/[,،、，;]/).map((s) => s.trim()).filter(Boolean)) }); el.value = (val || []).join(', '); break;
      case 'select':
        el = h('select', { id, onchange: (e) => b.set(e.target.value) }, fd.options.map(([v, lab]) => h('option', { value: v }, lab))); el.value = val == null ? '' : String(val); break;
      case 'number':
        el = h('input', { id, type: 'number', min: 0, step: 'any', oninput: (e) => b.set(e.target.value === '' ? '' : Number(e.target.value)) }); el.value = val == null ? '' : val; break;
      case 'country':
        el = h('select', { id, onchange: (e) => b.set(e.target.value) }, h('option', { value: '' }, '—'), regions(ctx.lang).map(([c, n]) => h('option', { value: c }, `${n} (${c})`)));
        el.value = (val || '').toUpperCase(); break;
      case 'date':
        el = h('input', { id, type: 'text', inputmode: 'numeric', placeholder: 'YYYY-MM', title: DATE_HINT, oninput: (e) => b.set(e.target.value.trim()),
          onblur: (e) => { const n = U.normDate(e.target.value); if (n !== e.target.value) { e.target.value = n; b.set(n); } } });
        el.value = val || ''; break;
      case 'tel':
        el = phoneControl(b, id, extra && extra.prefill); break;
      default:
        el = h('input', { id, type: fd.type === 'url' ? 'text' : fd.type === 'email' ? 'email' : 'text', inputmode: fd.type === 'url' ? 'url' : null, dir: fd.type === 'text' ? 'auto' : null,
          autocomplete: 'off', oninput: (e) => b.set(e.target.value) });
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
  function phoneControl(b, id, prefill) {
    const country = phoneCountry(), cc = prefill ? callingCode(country) : null;
    const el = h('input', { id, type: 'tel', autocomplete: 'off', dir: 'ltr',
      oninput: (e) => { const v = e.target.value; b.set(cc && v.trim() === cc ? '' : v); },
      onblur: (e) => {
        const v = e.target.value.trim();
        if (!v || v === cc) { if (cc) e.target.value = cc + ' '; return; }
        if (/^(\+|00)/.test(v) || !country) return;
        const r = PCV.codes.splitPhone(v, { country });
        if (r && r.international && r.international !== v) { e.target.value = r.international; b.set(r.international); }
      } });
    const val = b.get();
    el.value = val || (cc ? cc + ' ' : '');
    return el;
  }

  function cefrControl(obj, id) {
    const dims = [['listening', 'Listening'], ['reading', 'Reading'], ['spokenInteraction', 'Spoken interaction'], ['spokenProduction', 'Spoken production'], ['writing', 'Writing']];
    return h('div', { class: 'cefr', id, role: 'group' }, dims.map(([k, lab]) => {
      const s = h('select', { id: id + '-' + k, 'aria-label': lab, onchange: (e) => { obj.cefr = U.isObj(obj.cefr) ? obj.cefr : {}; obj.cefr[k] = e.target.value; changed(false); } },
        h('option', { value: '' }, '—'), PCV.codes.CEFR.map((l) => h('option', { value: l }, l)));
      s.value = (obj.cefr && obj.cefr[k]) || '';
      return h('label', null, h('span', null, lab), s);
    }));
  }

  function photoControl(b, id) {
    const val = b.get();
    const prev = h('img', { class: 'photo-prev', alt: '' });
    const url = h('input', { id, type: 'url', placeholder: 'https://… or upload', oninput: (e) => { b.set(e.target.value.trim()); prev.src = e.target.value; } });
    url.value = val && !val.startsWith('data:') ? val : '';
    if (val) prev.src = val;
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
      const fl = e.target.files[0]; if (!fl) return;
      const data = await downscale(fl); b.set(data); prev.src = data; url.value = '';
    } });
    return h('div', { class: 'photo' }, prev, url, h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, 'Upload'),
      h('button', { type: 'button', class: 'btn small ghost', onclick: () => { b.set(''); prev.removeAttribute('src'); url.value = ''; } }, 'Remove'), file);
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
    if (fd.type === 'photo') return wrapper(fd, id, path, [h('label', { for: id }, fd.label), photoControl(b, id)]);
    return wrapper(fd, id, path, [h('label', { for: id }, fd.label), textControl(fd, b, id, extra)]);
  }
  /** A field with parts (contact address, disability, supervisor): one field per part, at key.part. */
  function partFields(fd, obj, basePath, idBase, dataBase) {
    return fd.parts.map((p) => plainField(Object.assign({}, p, { key: fd.key + '.' + p.key }), bind(obj, basePath.concat(p.key)), idBase + '-' + p.key, dataBase + '.' + p.key,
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
  const familyGiven = (family, given) => ['Family: ', h('bdi', null, family || '—'), ' · Given: ', h('bdi', null, given || '—')];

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
        const opt = (value, checked, kids) => h('label', { class: 'split-opt', dir: 'auto' },
          h('input', { type: 'radio', name: 'split-name', value, checked, onchange: (e) => { if (e.target.checked) pick(value); } }), h('span', null, kids));
        const same = (s) => choice.kind === 'split' && s.side === choice.split.side && s.family === choice.split.family && s.given === choice.split.given;
        const opts = splits.map((s, i) => opt(String(i), same(s), familyGiven(s.family, s.given)));
        if (choice.kind === 'custom') opts.unshift(opt('custom', true, ['Custom split, kept as stored — ', familyGiven(choice.family, choice.given)]));
        opts.push(opt('none', choice.kind === 'none', splits.length ? 'No family name' : 'Single name — no family name'));
        const result = choice.kind === 'split' ? ['Formats that store two parts (Europass, HR Open) get: ', familyGiven(choice.split.family, choice.split.given)]
          : choice.kind === 'none' ? ['Formats that store two parts (Europass, HR Open) get: given name ', h('bdi', null, name), ', no family name.']
            : choice.kind === 'custom' ? ['This custom split no longer matches your name as written. Choose one above to replace it, or keep it.']
              : [choice.stale ? 'Your earlier choice no longer fits your name: choose again. ' : '', 'Not chosen: nothing is guessed.'];
        const hasStored = choice.kind !== 'unset' || choice.stale;
        box.append(h('fieldset', { class: 'splits' }, h('legend', null, 'Which part is your family name (surname as on your ID)?'), opts,
          h('p', { class: 'name-result', dir: 'auto', 'aria-live': 'polite' }, result),
          hasStored ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => { setNameChoice(name, null); draw(false); box.querySelector('input') && box.querySelector('input').focus(); } }, 'Clear choice') : null),
        h('small', { class: 'hint-text' }, 'Your name is always shown exactly as written. Keep titles (Dr, Prof.) in the headline, not in the name.'),
        h('div', { class: 'field-notes', id: 'n-f-basics-nameParts' }));
        if (refocus) { const c = box.querySelector('input:checked'); if (c) c.focus(); }
      } finally { ctx = prev; }
    };
    draw(false);
    my.redrawName = () => draw(false);
    return box;
  }

  /* ---------- groups ---------- */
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
    const shown = F.forGroup(g, { layout: ctx.layouts, values: ctx.doc });
    const fields = F.list.filter((f) => f.group === g && (shown.includes(f) || f.key === 'basics.image'));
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
        out.push(h('div', { class: 'parts wide', 'data-key': fd.key }, h('p', { class: 'parts-title' }, fd.label), fd.hint ? h('small', { class: 'hint-text' }, fd.hint) : null, usedNote(fd),
          h('div', { class: 'grid' }, partFields(fd, ctx.doc, path, id, fd.key))));
      } else {
        const b = bind(ctx.doc, path);
        const el = plainField(fd, b, id, fd.key, { prefill: fd.key === 'basics.phone' });
        if (fd.key === 'basics.name') el.querySelector('input').addEventListener('input', () => ctx && ctx.redrawName && ctx.redrawName());
        out.push(el);
      }
      if (g === 'sensitive' && ctx.cv) { // this CV's switch: printed only when on
        const k = path[path.length - 1], sw = F.get('include.' + k);
        const inc = ctx.cv.include;
        out.push(checkField(sw || fd, { get: () => inc[k] === true }, 'f-include-' + k, 'include.' + k, 'Include in this CV',
          (v) => { inc[k] = v; changed(false); }));
      }
    }
    let defOpen = !['personal', 'sensitive'].includes(g);
    if (g === 'personal') defOpen = fields.some((f) => (f.layouts ? prints(f) : !blank(U.getPath(ctx.doc, f.key.split('.')))));
    const body = h('div', { class: 'grid' }, out);
    if (g === 'where') body.append(printedAs());
    return group(g, GROUP_TITLES[g], body, defOpen);
  }

  /** "Printed as:" — the address as the CV prints it (a part already written in the address is not repeated). */
  function printedAs() {
    const out = h('bdi');
    const p = h('p', { class: 'printed-as wide', 'aria-live': 'polite' }, 'Printed as: ', out);
    const my = ctx;
    const upd = () => {
      const loc = U.getPath(my.doc, ['basics', 'location']) || {};
      const full = !(my.cv && my.cv.settings.addressDetail === 'cityCountry');
      const t = PCV.model.locationText(loc, my.locale, { withAddress: full });
      out.textContent = t || '—';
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
        continue;
      }
      if (fd.type === 'cefr') { out.push(wrapper(fd, id, path, [h('label', { for: id }, fd.label), cefrControl(e, id)])); continue; }
      if (fd.parts) {
        out.push(h('div', { class: 'parts wide', 'data-key': fd.key }, fd.parts.some((p) => p.label === fd.label) ? null : h('p', { class: 'parts-title' }, fd.label), usedNote(fd),
          h('div', { class: 'grid' }, partFields(fd, e, [name], id, path))));
        continue;
      }
      out.push(plainField(fd, bind(e, name.split('.')), id, path, { prefill: false }));
    }
    return out;
  }

  /** The language of a languages entry: typed freely, or picked from suggestions (then its code is stored too). */
  function languageField(fd, e, id, path) {
    const list = languages(ctx.lang), codes = new Map(list);
    const el = h('input', { id, type: 'text', dir: 'auto', list: 'pcv-languages', autocomplete: 'off', oninput: (ev) => {
      const v = ev.target.value, code = codes.get(v.trim());
      e.language = v;
      if (code) e.code = code; else delete e.code; // free text: no code is guessed
      note.textContent = codeText();
      changed(false);
    } });
    el.value = e.language || '';
    const codeText = () => (e.code ? 'Language code: ' + e.code : 'No language code: pick a suggestion to add one (formats such as Europass use it).');
    const note = h('small', { class: 'lang-code', 'aria-live': 'polite' }, codeText());
    return wrapper(Object.assign({}, fd, { label: 'Language' }), id, path, [h('label', { for: id }, 'Language — pick a suggestion or type it as you name it'), el, note]);
  }

  /** A list of strings (highlights, courses) edited item by item: each keeps its id when moved or edited. */
  function itemsField(fd, sec, e, name, id, path) {
    const texts = Array.isArray(e[name]) ? e[name] : [], ids = (e._ids && e._ids[name]) || [];
    const noun = ITEM_NAMES[name] || 'item', label = fd.label.replace(/ — one per line$/, '');
    const add = (at) => { const nid = C.addItem(ctx.doc, sec, e.id, name, '', at); if (nid) { focusNext = `${id}-${nid}`; changed(true); } };
    const rows = texts.map((t, i) => {
      const iid = ids[i], cid = `${id}-${iid}`, n = texts.length;
      const inp = h('input', { id: cid, type: 'text', dir: 'auto', 'aria-label': `${label} ${i + 1}`, 'data-path': `${path}[${iid}]`,
        oninput: (ev) => { C.setItemText(ctx.doc, sec, e.id, name, iid, ev.target.value); changed(false); },
        onkeydown: (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); add(i + 1); }
          else if (ev.key === 'Backspace' && !ev.target.value && n > 1) {
            ev.preventDefault(); const next = `${id}-${ids[i ? i - 1 : 1]}`; // before removeItem: it splices this same list
            C.removeItem(ctx.doc, sec, e.id, name, iid); focusNext = next; changed(true);
          }
        } });
      inp.value = t || '';
      const mv = (to, sym, lab, dis) => h('button', { type: 'button', class: 'icon', title: lab, 'aria-label': `${lab}: ${noun} ${i + 1}`, disabled: dis,
        onclick: () => { C.moveItem(ctx.doc, sec, e.id, name, iid, to); focusNext = cid; changed(true); } }, sym);
      return h('li', { class: 'bullet', id: 'w-' + cid, 'data-path': `${path}[${iid}]` }, inp,
        mv(i - 1, '↑', 'Move up', i === 0), mv(i + 1, '↓', 'Move down', i === n - 1),
        h('button', { type: 'button', class: 'icon danger', title: 'Remove', 'aria-label': `Remove ${noun} ${i + 1}`, onclick: () => {
          const next = n > 1 ? `${id}-${ids[i ? i - 1 : 1]}` : `${id}-add`; // before removeItem: it splices this same list
          C.removeItem(ctx.doc, sec, e.id, name, iid); focusNext = next; changed(true);
        } }, '✕'),
        h('div', { class: 'field-notes', id: 'n-' + cid }));
    });
    return h('div', { class: 'field wide items-field', id: 'w-' + id, 'data-key': fd.key, 'data-path': path },
      h('span', { class: 'label', id: id + '-label' }, label), h('ul', { class: 'bullets', 'aria-labelledby': id + '-label' }, rows),
      h('button', { type: 'button', class: 'btn small', id: id + '-add', onclick: () => add() }, '+ Add ' + noun),
      fd.hint ? h('small', { class: 'hint-text' }, fd.hint) : null, usedNote(fd), h('div', { class: 'field-notes', id: 'n-' + id }));
  }

  function entryEditor(sec, list, e, i, fields) {
    const spec = SECTIONS[sec], dataPath = (sec === 'profiles' ? 'basics.profiles' : sec) + `[${e.id}]`;
    const hiddenHere = ctx.cv && ctx.cv.show && ctx.cv.show[e.id] === false;
    const head = h('span', { class: 'item-title', dir: 'auto' }, spec.item(e));
    const btn = (sym, lab, dis, fn, cls) => h('button', { type: 'button', class: 'icon' + (cls ? ' ' + cls : ''), title: lab, 'aria-label': lab, disabled: dis,
      onclick: (ev) => { ev.preventDefault(); fn(); } }, sym);
    const ctl = h('span', { class: 'item-ctl' },
      btn('↑', 'Move up', i === 0, () => { C.moveEntry(ctx.doc, sec, e.id, i - 1); changed(true); }),
      btn('↓', 'Move down', i === list.length - 1, () => { C.moveEntry(ctx.doc, sec, e.id, i + 1); changed(true); }),
      btn('✕', 'Remove', false, () => { if (confirm('Remove this entry?')) { C.removeEntry(ctx.doc, sec, e.id); openItems.delete(e.id); changed(true); } }, 'danger'));
    const d = h('details', { class: 'item', id: 'e-' + e.id, 'data-path': dataPath, open: !!openItems.get(e.id) });
    const my = ctx;
    my.live.push(() => { head.textContent = spec.item(e); });
    const basic = fields.filter((f) => !f.advanced), adv = fields.filter((f) => f.advanced);
    d.append(h('summary', { onclick: () => setTimeout(() => openItems.set(e.id, d.open)) }, head, hiddenHere ? h('span', { class: 'marker' }, 'Hidden in this CV') : null, ctl),
      h('div', { class: 'grid' }, entryFields(sec, e, basic)),
      adv.length ? h('details', { class: 'more' }, h('summary', null, 'More — optional'), h('div', { class: 'grid' }, entryFields(sec, e, adv))) : null);
    return d;
  }

  function entriesList(sec, fields) {
    const list = sec === 'profiles' ? (ctx.doc.basics.profiles = Array.isArray(ctx.doc.basics.profiles) ? ctx.doc.basics.profiles : [])
      : (ctx.doc[sec] = Array.isArray(ctx.doc[sec]) ? ctx.doc[sec] : []);
    const spec = SECTIONS[sec];
    const add = h('button', { type: 'button', class: 'btn small', id: `add-${sec}`, onclick: () => {
      const nid = C.addEntry(ctx.doc, sec, {});
      openItems.set(nid, true);
      const first = fields.find((f) => f.type !== 'check');
      if (first) focusNext = `f-${sec}-${nid}-${first.key.split('.').slice(1).join('-')}`;
      changed(true);
    } }, '+ ' + spec.add);
    return [spec.hint ? h('p', { class: 'hint' }, spec.hint) : null,
      h('div', { class: 'items' }, list.map((e, i) => (U.isObj(e) ? entryEditor(sec, list, e, i, fields) : null))), add];
  }

  /** The online profiles list (group contact). */
  function listField(fd) {
    const parts = fd.parts.map((p) => Object.assign({ key: 'profiles.' + p.key }, p));
    return h('div', { class: 'wide profiles', 'data-key': fd.key }, h('p', { class: 'parts-title' }, fd.label), entriesList('profiles', parts));
  }

  /** A section: its entries; in a CV view, the section's switch and heading for that CV. */
  function sectionGroup(sec) {
    const g = 'section:' + sec, fields = F.forGroup(g, { layout: ctx.layouts, values: ctx.doc });
    const list = Array.isArray(ctx.doc[sec]) ? ctx.doc[sec] : [];
    const body = h('div');
    let extra = [list.length ? h('span', { class: 'count' }, list.length) : null];
    if (ctx.cv) {
      const s = ctx.cv.settings, hidden = (s.hidden || []).includes(sec);
      const base = PCV.i18n.baseLabels(s.locale)[sec] || SECTIONS[sec].title;
      const show = h('input', { id: 'f-cv-show-' + sec, type: 'checkbox', onchange: (ev) => {
        s.hidden = (s.hidden || []).filter((x) => x !== sec);
        if (!ev.target.checked) s.hidden.push(sec);
        changed(true);
      } });
      show.checked = !hidden;
      const name = h('input', { id: 'f-cv-heading-' + sec, type: 'text', dir: 'auto', placeholder: base, oninput: (ev) => {
        s.headings = U.isObj(s.headings) ? s.headings : {};
        if (ev.target.value.trim()) s.headings[sec] = ev.target.value; else delete s.headings[sec];
        changed(false);
      } });
      name.value = (s.headings && s.headings[sec]) || '';
      body.append(h('div', { class: 'section-ctl' },
        h('div', { class: 'field check' }, h('label', { for: show.id }, show, ' Show this section in this CV')),
        h('div', { class: 'field' }, h('label', { for: name.id }, 'Heading in this CV'), name, h('small', { class: 'hint-text' }, 'Empty = the built-in heading for the CV’s language.'))));
      if (hidden) extra.push(h('span', { class: 'marker' }, 'Hidden in this CV'));
    }
    body.append(...entriesList(sec, fields).filter(Boolean));
    return group(g, SECTIONS[sec].title, body, list.length > 0 && ['work', 'education'].includes(sec), extra);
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
    ctx = { doc, cv, lang: lang || 'en', layouts, locale: (cv ? cv.settings.locale : ms.locale) || 'en', onChange: onChange || (() => {}), live: [] };
    try {
      doc.basics = U.isObj(doc.basics) ? doc.basics : {};
      const order = (cv ? cv.settings.order : ms.order) || [];
      const secs = order.filter((k) => F.sectionOrder.includes(k)).concat(F.sectionOrder.filter((k) => !order.includes(k)));
      // the controls' handlers use ctx: the context of the latest render (the form on screen)
      root.replaceChildren(
        ...['you', 'contact', 'where', 'personal', 'sensitive', 'summary'].map(basicsGroup).filter(Boolean),
        ...secs.map(sectionGroup),
        h('datalist', { id: 'pcv-languages' }, languages(ctx.lang).map(([n, c]) => h('option', { value: n }, c))));
    } catch (e) { ctx = prev; throw e; }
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

  PCV.editor = { render, h, SECTIONS, regions, languages };
})();
