/* hResume — microformats2 h-resume (https://microformats.org/wiki/h-resume) with classic hResume class names
 * alongside, so both generations of parsers understand it. The same markup drives the on-screen preview.
 * Standalone exports also carry JSON-LD (schema.org) and the canonical JSON Resume in <script> blocks. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model;
  const e = U.esc;

  /** Plain text → HTML paragraphs; lines starting with "-", "•" or "*" become list items. */
  function rich(s) {
    return U.paragraphs(s).map((p) => {
      const ls = p.split('\n');
      if (ls.every((l) => /^\s*[-•*]\s+/.test(l))) return '<ul>' + ls.map((l) => `<li>${e(l.replace(/^\s*[-•*]\s+/, ''))}</li>`).join('') + '</ul>';
      return `<p>${ls.map(e).join('<br>')}</p>`;
    }).join('');
  }
  const bare = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/^mailto:/, '').replace(/\/$/, '');
  const safeHref = (u) => (/^(https?:|mailto:|tel:)/i.test(u || '') ? u : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(u || '') ? 'https://' + u : '');
  const link = (u, cls, text) => { const h = safeHref(u); return h ? `<a class="${cls}" href="${e(h)}">${e(text || bare(u))}</a>` : `<span class="${cls}">${e(text || u)}</span>`; };
  const time = (d, cls, locale) => (d ? `<time class="${cls}" datetime="${e(U.normDate(d))}">${e(U.fmtDate(d, locale))}</time>` : '');

  function dates(start, end, locale, L) {
    const s = time(start, 'dt-start dtstart', locale);
    const en = end ? time(end, 'dt-end dtend', locale) : start ? `<span class="pcv-present">${e(L.present)}</span>` : '';
    return s || en ? `<span class="pcv-dates">${[s, en].filter(Boolean).join(' – ')}</span>` : '';
  }

  function entry(kind, it, locale, L) {
    let title, org, orgUrl, loc = '', body = '', start, end, extra = '';
    const mfClass = { work: 'p-experience h-event experience vevent', volunteer: 'p-experience h-event experience vevent', education: 'p-education h-event education vevent' }[kind] || 'h-event vevent';
    if (kind === 'work' || kind === 'volunteer') {
      org = kind === 'work' ? it.name : it.organization;
      title = it.position || org || ''; if (!it.position) org = '';
      orgUrl = it.url; loc = it.location || ''; start = it.startDate; end = it.endDate;
      body = rich(it.summary || it.description) + (it.highlights && it.highlights.length ? '<ul>' + it.highlights.map((h) => `<li>${e(h)}</li>`).join('') + '</ul>' : '');
      if (it.occupationCode) extra = `<data class="p-category category" value="${e(it.occupationCode)}"></data>`;
    } else if (kind === 'education') {
      title = [it.studyType, it.area].filter(Boolean).join(U.listSep(locale)) || it.institution || '';
      org = title === it.institution ? '' : it.institution; orgUrl = it.url; start = it.startDate; end = it.endDate;
      const bits = [];
      if (it.score) bits.push(`<p class="pcv-meta">${e(L.grade)}: ${e(it.score)}</p>`);
      if (it.courses && it.courses.length) bits.push(`<p class="pcv-meta">${e(L.courses)}: ${it.courses.map(e).join(e(U.listSep(locale)))}</p>`);
      body = rich(it.summary) + bits.join('');
    } else if (kind === 'projects') {
      title = it.name || ''; org = [(it.roles || []).join(U.listSep(locale)), it.entity].filter(Boolean).join(' · '); start = it.startDate; end = it.endDate;
      body = rich(it.description) + (it.highlights && it.highlights.length ? '<ul>' + it.highlights.map((h) => `<li>${e(h)}</li>`).join('') + '</ul>' : '') +
        (it.keywords && it.keywords.length ? `<p class="pcv-meta">${it.keywords.map(e).join(' · ')}</p>` : '') + (it.url ? `<p class="pcv-meta">${link(it.url, 'u-url url')}</p>` : '');
    }
    const head = `<div class="pcv-head"><h3 class="p-name summary">${e(title)}</h3>${dates(start, end, locale, L)}</div>`;
    const sub = [org ? `<span class="p-location h-card vcard">${orgUrl ? `<a class="p-name p-org fn org u-url url" href="${e(safeHref(orgUrl))}">${e(org)}</a>` : `<span class="p-name p-org fn org">${e(org)}</span>`}</span>` : '', loc ? `<span class="pcv-loc">${e(loc)}</span>` : '']
      .filter(Boolean).join('<span class="pcv-sep"> · </span>');
    return `<article class="${mfClass} pcv-entry">${head}${sub ? `<p class="pcv-sub">${sub}</p>` : ''}${body ? `<div class="p-description description">${body}</div>` : ''}${extra}</article>`;
  }

  function simple(kind, it, locale, L) {
    let title = '', sub = '', date = '', body = '';
    if (kind === 'certificates') { title = it.name; sub = it.issuer; date = it.date; body = it.url ? `<p class="pcv-meta">${link(it.url, 'u-url url')}</p>` : ''; }
    if (kind === 'awards') { title = it.title; sub = it.awarder; date = it.date; body = rich(it.summary); }
    if (kind === 'publications') { title = it.name; sub = it.publisher; date = it.releaseDate; body = rich(it.summary) + (it.url ? `<p class="pcv-meta">${link(it.url, 'u-url url')}</p>` : ''); }
    return `<article class="pcv-entry pcv-${kind}"><div class="pcv-head"><h3>${e(title || '')}</h3>${date ? `<span class="pcv-dates">${time(date, 'dt-published', locale)}</span>` : ''}</div>${sub ? `<p class="pcv-sub">${e(sub)}</p>` : ''}${body}</article>`;
  }

  function cefrLine(c, L) {
    if (!c) return '';
    const ks = ['listening', 'reading', 'spokenInteraction', 'spokenProduction', 'writing'].filter((k) => c[k]);
    if (!ks.length) return '';
    return `<dl class="pcv-cefr">${ks.map((k) => `<div><dt>${e(L[k])}</dt><dd>${e(c[k])}</dd></div>`).join('')}</dl>`;
  }

  /** Skills / interests as the PDF and Markdown print them (U.skillRuns): consecutive names alone are ONE line, "A · B · C"
   *  (each name still its own mf2 property, so parsers and re-import see them one by one); a name with a level or
   *  keywords keeps its own row. Keywords are individual spans for the same reason. */
  function skillList(arr, cls, sep = ' · ') {
    const runs = U.skillRuns(arr);
    const name = (k) => `<span class="${cls}">${e(k.name)}</span>`;
    const kws = (k) => (k.keywords && k.keywords.length ? ` <span class="pcv-kws">${k.keywords.map((w) => `<span class="pcv-kw">${e(w)}</span>`).join(' · ')}</span>` : '');
    return runs.length ? `<ul class="pcv-rows">${runs.map((r) => (r.plain
      ? `<li class="pcv-run">${r.items.map(name).join(sep)}</li>`
      : r.items.map((k) => `<li>${name(k)}${k.level ? ` <span class="pcv-level">${e(k.level)}</span>` : ''}${kws(k)}</li>`).join('\n'))).join('\n')}</ul>` : '';
  }

  function section(key, m, L, locale, s = {}) {
    const sep = s.layout === 'jp-shokumu' ? '、' : ' · '; // as that layout's PDF/DOCX/Markdown print a plain skill run
    const b = m.basics || {};
    const h = (L[key] || key);
    const wrap = (inner, cls = '') => (inner ? `<section class="pcv-section ${cls}" data-section="${key}"><h2>${e(h)}</h2>\n${inner}</section>` : '');
    const arr = m[key] || [];
    switch (key) {
      case 'summary': return wrap(b.summary ? `<div class="p-summary summary">${rich(b.summary)}</div>` : '');
      case 'work': case 'volunteer': case 'education': case 'projects': return wrap(arr.map((it) => entry(key, it, locale, L)).join('\n'));
      case 'certificates': case 'awards': case 'publications': return wrap(arr.map((it) => simple(key, it, locale, L)).join('\n'));
      case 'skills': return wrap(skillList(arr, 'p-skill skill', sep));
      case 'languages': return wrap(arr.length ? `<ul class="pcv-rows">${arr.map((l) => `<li class="pcv-lang"${l.code ? ` lang="${e(l.code)}"` : ''}><span class="pcv-langname">${e(l.language || '')}</span>${l.native ? ` <span class="pcv-level">${e(L.native)}</span>` : l.fluency ? ` <span class="pcv-level">${e(l.fluency)}</span>` : ''}${cefrLine(l.cefr, L)}</li>`).join('\n')}</ul>` : '');
      case 'interests': return wrap(skillList(arr, 'pcv-interest', sep));
      case 'references': return wrap(arr.map((r) => `<blockquote class="pcv-ref">${rich(r.reference)}<footer>— ${e(r.name || '')}</footer></blockquote>`).join(''));
      default: return '';
    }
  }

  function render(model) {
    const m = model, b = m.basics || {}, s = M.settings(m), L = PCV.i18n.labels(m);
    const locale = s.locale || 'en', dir = M.direction(m); // 'en' formats names and lists only: no language is stated when none is set
    const loc = b.location || {};
    const country = loc.countryCode ? U.displayName('region', loc.countryCode, locale) : '';
    const adrParts = [];
    const SEP = e(U.listSep(locale));
    if (loc.address) adrParts.push(`<span class="p-street-address street-address">${U.lines(loc.address).map(e).join(SEP)}</span>`);
    if (loc.postalCode) adrParts.push(`<span class="p-postal-code postal-code">${e(loc.postalCode)}</span>`);
    if (loc.city) adrParts.push(`<span class="p-locality locality">${e(loc.city)}</span>`);
    if (loc.region) adrParts.push(`<span class="p-region region">${e(loc.region)}</span>`);
    if (country) adrParts.push(`<span class="p-country-name country-name">${e(country)}</span>${loc.countryCode ? `<data class="p-country-code" value="${e(loc.countryCode)}"></data>` : ''}`);
    const contactSep = SEP;
    const contact = [
      b.email && `<li><a dir="ltr" class="u-email email" href="mailto:${e(b.email)}">${e(b.email)}</a></li>`,
      b.phone && (U.telHref(b.phone) ? `<li><a dir="ltr" class="p-tel tel" href="${e(U.telHref(b.phone))}">${e(b.phone)}</a></li>` : `<li><span dir="ltr" class="p-tel tel">${e(b.phone)}</span></li>`),
      adrParts.length && `<li><span class="p-adr h-adr adr">${adrParts.join(contactSep)}</span></li>`,
      b.url && `<li dir="ltr">${link(b.url, 'u-url url')}</li>`,
      ...(b.profiles || []).filter((p) => p.url || p.username).map((p) => `<li>${p.url ? `<a class="u-url url" rel="me" href="${e(safeHref(p.url))}">` : '<span>'}${e([p.network, p.username].filter(Boolean).join(': ') || bare(p.url))}${p.url ? '</a>' : '</span>'}</li>`),
    ].filter(Boolean).join('');
    const photo = b.image && s.showPhoto !== false ? `<img class="u-photo photo pcv-photo" src="${e(b.image)}" alt="">` : '';
    const header = `<header class="p-contact h-card contact vcard pcv-header">${photo}<div class="pcv-ident">
      <h1 class="p-name fn">${e(M.displayName(b))}</h1>
      ${b.givenName ? `<data class="p-given-name given-name" value="${e(b.givenName)}"></data>` : ''}${b.familyName ? `<data class="p-family-name family-name" value="${e(b.familyName)}"></data>` : ''}
      ${b.altName ? `<p class="pcv-alt">${e(b.altName)}</p>` : ''}
      ${b.label || b.pronouns ? `<p class="pcv-label">${b.label ? `<span class="p-job-title title">${e(b.label)}</span>` : ''}${b.pronouns ? ` <span class="pcv-pronouns">(${e(b.pronouns)})</span>` : ''}</p>` : ''}
      ${contact ? `<ul class="pcv-contact">${contact}</ul>` : ''}</div></header>`;
    const body = s.order.filter((k) => !(s.hidden || []).includes(k)).map((k) => section(k, m, L, locale, s)).join('\n');
    return `<article class="h-resume hresume pcv-resume"${s.locale ? ` lang="${e(s.locale)}"` : ''} dir="${dir}" style="--accent:${e(s.accent || '#1f5f6b')}">
<data class="p-name" value="${e(M.displayName(b) + (b.label ? ' — ' + b.label : ''))}"></data>
${header}${body}</article>`;
  }

  function standalone(model) {
    const s = M.settings(model);
    const jr = JSON.stringify(M.forExport(model), null, 2).replace(/</g, '\\u003c');
    const ld = PCV.formats.jsonld.export(model).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html${s.locale ? ` lang="${e(s.locale)}"` : ''} dir="${M.direction(model)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(M.displayName(model.basics))}${model.basics.label ? ' — ' + e(model.basics.label) : ''}</title>
<meta name="description" content="${e((model.basics.summary || '').slice(0, 300))}">
<meta name="generator" content="${e(PCV.GENERATOR)}">
<style>${PCV.RESUME_CSS}
body{margin:0;background:#eceae6}.pcv-resume{margin:2rem auto;box-shadow:0 1px 4px rgba(0,0,0,.12)}
@media print{body{background:none}.pcv-resume{margin:0;box-shadow:none}}</style>
<script type="application/ld+json">
${ld}
</script>
<script type="application/json" id="json-resume">
${jr}
</script>
</head>
<body>
${render(model)}
</body>
</html>
`;
  }

  /* ---------- Import ---------- */
  function importHTML(text) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const js = doc.querySelector('script#json-resume, script[type="application/json"][data-json-resume]');
    if (js) { try { return M.normalize(JSON.parse(js.textContent)); } catch (err) { /* fall through to microformats */ } }
    const root = doc.querySelector('.h-resume, .hresume');
    if (!root) {
      const ld = doc.querySelector('script[type="application/ld+json"]');
      if (ld) return PCV.formats.jsonld.import(ld.textContent);
      throw new Error('No h-resume / hResume markup found');
    }
    const m = M.empty();
    const $ = (el, sel) => el.querySelector(sel);
    const tx = (el, sel) => { const n = sel ? $(el, sel) : el; return n ? (n.getAttribute('value') || n.getAttribute('datetime') || n.textContent).trim() : ''; };
    const href = (el, sel) => { const n = $(el, sel); return n ? n.getAttribute('href') || '' : ''; };
    // Properties of a nested microformat must not leak into its parent: scope queries.
    const own = (el, sel) => Array.from(el.querySelectorAll(sel)).filter((n) => n.parentElement.closest('.h-event,.vevent,.h-card,.vcard,.h-resume,.hresume') === el || n.parentElement.closest('.h-event,.vevent,.h-card,.vcard,.h-resume,.hresume') === null);
    const card = $(root, '.p-contact, .contact') || $(root, '.h-card, .vcard');
    if (card) {
      const b = m.basics;
      b.name = tx(card, '.p-name, .fn');
      b.givenName = tx(card, '.p-given-name, .given-name');
      b.familyName = tx(card, '.p-family-name, .family-name');
      b.label = tx(card, '.p-job-title, .title');
      b.altName = tx(card, '.pcv-alt');
      b.email = (href(card, '.u-email, .email') || tx(card, '.u-email, .email')).replace(/^mailto:/, '');
      b.phone = tx(card, '.p-tel, .tel');
      const adr = $(card, '.p-adr, .adr');
      if (adr) {
        b.location = { address: tx(adr, '.p-street-address, .street-address'), postalCode: tx(adr, '.p-postal-code, .postal-code'), city: tx(adr, '.p-locality, .locality'), region: tx(adr, '.p-region, .region'), countryCode: tx(adr, '.p-country-code') };
      }
      const urls = Array.from(card.querySelectorAll('a.u-url, a.url')).map((a) => a.getAttribute('href'));
      const rels = Array.from(card.querySelectorAll('a[rel~="me"]')).map((a) => ({ url: a.getAttribute('href'), label: a.textContent.trim() }));
      b.url = urls.find((u) => !rels.some((r) => r.url === u)) || '';
      b.profiles = rels.map((r) => { const [network, ...rest] = r.label.split(': '); return rest.length ? { network, username: rest.join(': '), url: r.url } : { url: r.url }; });
      const photo = $(card, '.u-photo, .photo'); if (photo) b.image = photo.getAttribute('src') || '';
    }
    const sum = $(root, '.p-summary, .summary'); if (sum && !sum.closest('.h-event,.vevent')) m.basics.summary = textBlocks(sum);
    const sec = (el) => { const s = el.closest('[data-section]'); return s ? s.getAttribute('data-section') : null; };
    root.querySelectorAll('.p-experience, .experience').forEach((ev) => {
      const orgEl = $(ev, '.p-org, .org');
      const item = { position: tx(ev, '.p-name, .summary'), startDate: tx(ev, '.dt-start, .dtstart'), endDate: tx(ev, '.dt-end, .dtend'), location: tx(ev, '.pcv-loc') };
      const desc = $(ev, '.p-description, .description');
      if (desc) { const { text, items } = splitDesc(desc); item.summary = text; item.highlights = items; }
      if (sec(ev) === 'volunteer') { item.organization = orgEl ? orgEl.textContent.trim() : ''; item.url = orgEl && orgEl.getAttribute('href') || ''; m.volunteer.push(item); }
      else { item.name = orgEl ? orgEl.textContent.trim() : ''; item.url = orgEl && orgEl.getAttribute('href') || ''; item.occupationCode = tx(ev, '.p-category'); m.work.push(item); }
    });
    root.querySelectorAll('.p-education, .education').forEach((ev) => {
      const orgEl = $(ev, '.p-org, .org, .p-location .p-name');
      m.education.push({ institution: orgEl ? orgEl.textContent.trim() : '', studyType: tx(ev, 'h3.p-name, h3.summary') || '', startDate: tx(ev, '.dt-start, .dtstart'), endDate: tx(ev, '.dt-end, .dtend'), url: orgEl && orgEl.getAttribute('href') || '' });
    });
    const kwsOf = (li) => { const k = li && $(li, '.pcv-kws'); if (!k) return []; const parts = k.querySelectorAll('.pcv-kw'); return (parts.length ? Array.from(parts).map((n) => n.textContent) : k.textContent.split(' · ')).map((x) => x.trim()).filter(Boolean); };
    root.querySelectorAll('.p-skill, .skill').forEach((sk) => {
      const li = sk.closest('li');
      m.skills.push({ name: sk.textContent.trim(), level: li ? tx(li, '.pcv-level') : '', keywords: kwsOf(li) });
    });
    root.querySelectorAll('.pcv-interest').forEach((n) => m.interests.push({ name: n.textContent.trim(), keywords: kwsOf(n.closest('li')) }));
    root.querySelectorAll('.pcv-lang').forEach((li) => m.languages.push({ language: tx(li, '.pcv-langname'), code: li.getAttribute('lang') || '', fluency: tx(li, '.pcv-level') }));
    const lang = root.getAttribute('lang') || doc.documentElement.getAttribute('lang');
    return M.imported(m, lang);
  }
  function textBlocks(el) {
    const ps = el.querySelectorAll('p, li');
    return ps.length ? Array.from(ps).map((p) => (p.tagName === 'LI' ? '- ' : '') + p.textContent.trim()).join('\n\n').replace(/\n\n- /g, '\n- ') : el.textContent.trim();
  }
  function splitDesc(el) {
    const items = Array.from(el.querySelectorAll(':scope > ul > li')).map((li) => li.textContent.trim());
    const text = Array.from(el.querySelectorAll(':scope > p')).map((p) => p.textContent.trim()).join('\n\n');
    return { text, items };
  }

  PCV.render = { rich, render };
  PCV.formats.hresume = {
    id: 'hresume', label: 'hResume (HTML + microformats)', filename: 'hresume.html', mime: 'text/html',
    export: standalone,
    detect: (text) => /class\s*=\s*["'][^"']*\b(h-resume|hresume)\b/.test(text) || /<script[^>]+id=["']json-resume/.test(text),
    import: importHTML,
  };
})();
