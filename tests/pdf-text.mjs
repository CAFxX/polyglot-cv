/* What a résumé parser gets out of our PDFs, checked against the model (used by tests/e2e.mjs).
 *
 * expectations(model, layoutId) runs IN THE PAGE (it formats dates with the app's own helpers): the values each layout
 * prints, as { head: [name, contact…], sections: [{ key, entries: [{ values: [...], dates: [...] }] }] }.
 * checkText(text, exp) runs in Node on extracted text (pdftotext -raw: content-stream order, no tags, as a plain ATS
 * parser reads; or the structure tree's order) → a list of problems:
 *  - every value appears, complete (whitespace and case aside); values in a spaced script also with real spaces
 *    between their words (a line break counts as one; a word is never cut, but at a hyphen or slash it was written with);
 *  - dates appear as the layout writes them (unbroken);
 *  - the name comes first, then the contact details, before every entry;
 *  - the values of one entry are together: no entry's values are interleaved with another entry's of its section;
 *  - no ligature or presentation-form code points, no private-use or replacement characters. */

export function expectations(m, layoutId) {
  const { PCV } = window, U = PCV.util, M = PCV.model;
  const s = M.settings(m), b = m.basics || {}, app = b.application || {}, L = PCV.i18n.labels(m), locale = s.locale || 'en';
  const hidden = new Set(s.hidden || []);
  const paras = (t) => U.paragraphs(t || '').flatMap((p) => p.split('\n')).map((l) => l.replace(/^\s*[-•*]\s+/, '').trim()).filter(Boolean);
  const v = (...a) => a.flat().filter((x) => x != null && String(x).trim() !== '').map(String);
  const sec = (key, items, fn) => (hidden.has(key) || !(items || []).length ? null : { key, entries: items.map(fn) });
  const name = M.displayName(b);
  const P = U.parseDate, pad = (n) => String(n).padStart(2, '0');
  let out;
  if (layoutId === 'default') {
    const range = (a, e) => U.fmtRange(a, e, locale, L), date = (d) => (d ? U.fmtDate(d, locale) : '');
    // letter-spaced (in capitals): the headline and every section heading must still read as whole words
    const order = (s.order || []).filter((k) => !hidden.has(k) && (k === 'summary' ? b.summary : (m[k] || []).length));
    const caps = (t) => (/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Zs}\p{S}]*$/u.test(t) ? t.toLocaleUpperCase(locale) : t); // as printed
    out = { labels: v(b.label, order.map((k) => L[k] || k)).map(caps), head: v(name, b.label, b.email, b.phone), sections: [
      b.summary && !hidden.has('summary') ? { key: 'summary', entries: [{ values: paras(b.summary) }] } : null,
      sec('work', m.work, (w) => ({ head: v(w.position, w.name), body: v(paras(w.summary || w.description), w.highlights), values: v(w.position, w.name, w.location, paras(w.summary || w.description), w.highlights), dates: v(range(w.startDate, w.endDate)) })),
      sec('volunteer', m.volunteer, (w) => ({ head: v(w.position, w.organization), body: v(paras(w.summary), w.highlights), values: v(w.position, w.organization, w.location, paras(w.summary), w.highlights), dates: v(range(w.startDate, w.endDate)) })),
      sec('education', m.education, (e) => ({ head: v(e.studyType, e.area, e.institution), body: v(paras(e.summary)), values: v(e.studyType, e.area, e.institution, e.score, e.courses, paras(e.summary)), dates: v(range(e.startDate, e.endDate)) })),
      sec('projects', m.projects, (p) => ({ head: v(p.name), body: v(paras(p.description), p.highlights), values: v(p.name, p.roles, p.entity, paras(p.description), p.highlights, p.keywords), dates: v(range(p.startDate, p.endDate)) })),
      sec('skills', m.skills, (k) => ({ values: v(k.name, k.level, k.keywords) })),
      sec('languages', m.languages, (l) => ({ values: v(l.language || l.code, l.native ? L.native : l.fluency) })),
      sec('certificates', m.certificates, (c) => ({ head: v(c.name, c.issuer), values: v(c.name, c.issuer), dates: v(date(c.date)) })),
      sec('awards', m.awards, (a) => ({ head: v(a.title, a.awarder), body: v(paras(a.summary)), values: v(a.title, a.awarder, paras(a.summary)), dates: v(date(a.date)) })),
      sec('publications', m.publications, (p) => ({ head: v(p.name, p.publisher), values: v(p.name, p.publisher, paras(p.summary)), dates: v(date(p.releaseDate)) })),
      sec('interests', m.interests, (i) => ({ values: v(i.name, i.keywords) })),
      sec('references', m.references, (r) => ({ values: v(paras(r.reference), r.name) })),
    ] };
  } else if (layoutId === 'us-federal') {
    const mm = (d) => { const p = P(d); return !p ? String(d || '') : p.m ? `${pad(p.m)}/${p.y}` : String(p.y); };
    const range = (a, e) => (a || e ? `${a ? mm(a) : ''} – ${e ? mm(e) : 'Present'}` : '');
    out = { head: v(name, b.phone, b.email), sections: [
      b.summary ? { key: 'summary', entries: [{ values: paras(b.summary) }] } : null,
      sec('work', m.work, (w) => ({ head: v(w.position, w.payGrade, w.name, w.hoursPerWeek != null && w.hoursPerWeek !== '' ? `${w.hoursPerWeek} hours per week` : ''), body: v(paras(w.summary), w.highlights), values: v(w.position, w.payGrade, w.name, w.department, w.location, w.employmentType, w.hoursPerWeek != null && w.hoursPerWeek !== '' ? `${w.hoursPerWeek} hours per week` : '', w.salary, (w.supervisor || {}).name, paras(w.summary), w.highlights), dates: v(range(w.startDate, w.endDate)) })),
      sec('education', m.education, (e) => ({ head: v(e.studyType, e.area, e.institution), values: v(e.studyType, e.area, e.institution, e.location, e.score, e.credits, e.courses), dates: v(e.endDate && mm(e.endDate)) })),
      sec('certificates', m.certificates, (c) => ({ head: v(c.name, c.issuer), values: v(c.name, c.issuer, c.number), dates: v(c.date && mm(c.date)) })),
      sec('languages', m.languages, (l) => ({ values: v(l.language || l.code) })),
      sec('skills', m.skills, (k) => ({ values: v(k.name, k.level, k.keywords) })),
      sec('awards', m.awards, (a) => ({ head: v(a.title, a.awarder), body: v(paras(a.summary)), values: v(a.title, a.awarder, paras(a.summary)), dates: v(a.date && mm(a.date)) })),
      sec('volunteer', m.volunteer, (w) => ({ head: v(w.position, w.organization), body: v(paras(w.summary), w.highlights), values: v(w.position, w.organization, paras(w.summary), w.highlights), dates: v(range(w.startDate, w.endDate)) })),
      sec('publications', m.publications, (p) => ({ values: v(p.name, p.publisher) })),
      sec('projects', m.projects, (p) => ({ head: v(p.name), body: v(paras(p.description), p.highlights), values: v(p.name, paras(p.description), p.highlights), dates: v(range(p.startDate, p.endDate)) })),
      sec('references', m.references, (r) => ({ values: v(r.name, paras(r.reference)) })),
    ] };
  } else if (layoutId === 'de-lebenslauf') {
    const mm = (d) => { const p = P(d); return !p ? String(d || '') : p.m ? `${pad(p.m)}/${p.y}` : String(p.y); };
    const range = (a, e) => (!a && !e ? '' : a && !e ? `seit ${mm(a)}` : !a ? mm(e) : mm(a) === mm(e) ? mm(a) : `${mm(a)} – ${mm(e)}`);
    out = { head: v(name, b.phone, b.email), sections: [
      b.summary ? { key: 'summary', entries: [{ values: paras(b.summary) }] } : null,
      sec('work', m.work, (w) => ({ head: v(w.position, w.name), body: v(paras(w.summary), w.highlights), values: v(w.position, w.name, w.department, w.location, paras(w.summary), w.highlights), dates: v(range(w.startDate, w.endDate)) })),
      sec('education', m.education, (e) => ({ head: v(e.studyType, e.area, e.institution), body: v(paras(e.summary)), values: v(e.studyType, e.area, e.institution, e.location, e.score, e.courses, paras(e.summary)), dates: v(range(e.startDate, e.endDate)) })),
      sec('certificates', m.certificates, (c) => ({ head: v(c.name, c.issuer), values: v(c.name, c.issuer, c.number), dates: v(c.date && mm(c.date)) })),
      sec('skills', m.skills, (k) => ({ values: v(k.name, k.level, k.keywords) })),
      sec('languages', m.languages, (l) => ({ values: v(l.language || l.code) })),
      sec('projects', m.projects, (p) => ({ head: v(p.name), body: v(paras(p.description), p.highlights), values: v(p.name, p.roles, p.entity, paras(p.description), p.highlights), dates: v(range(p.startDate, p.endDate)) })),
      sec('volunteer', m.volunteer, (w) => ({ head: v(w.position, w.organization), body: v(paras(w.summary), w.highlights), values: v(w.position, w.organization, paras(w.summary), w.highlights), dates: v(range(w.startDate, w.endDate)) })),
      sec('awards', m.awards, (a) => ({ head: v(a.title, a.awarder), values: v(a.title, a.awarder), dates: v(a.date && mm(a.date)) })),
      sec('publications', m.publications, (p) => ({ values: v(p.name, p.publisher) })),
      sec('interests', m.interests, (i) => ({ values: v(i.name, i.keywords) })),
      sec('references', m.references, (r) => ({ values: v(r.name, paras(r.reference)) })),
    ] };
  } else if (layoutId === 'jp-shokumu') {
    const JP = PCV.layouts['jp-rirekisho'].jp, cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const range = (a, e) => (a || e ? `${a ? JP.dateText(a, cal, false) : ''}～${e ? JP.dateText(e, cal, false) : '現在'}` : '');
    out = { labels: ['職務経歴書'], head: v(name, b.phone, b.email), sections: [
      app.position ? { key: 'position', entries: [{ values: v(app.position) }] } : null,
      b.summary ? { key: 'summary', entries: [{ values: paras(b.summary) }] } : null,
      sec('work', m.work, (w) => ({ head: v(w.name), body: v(paras(w.summary), w.highlights), values: v(w.name, w.employmentType, w.description, w.department, w.position, paras(w.summary), w.highlights, w.endDate && w.endNote, w.location), dates: v(range(w.startDate, w.endDate)) })),
      sec('skills', m.skills, (k) => ({ values: v(k.name, k.level, k.keywords) })),
      sec('languages', m.languages, (l) => ({ values: v(l.language || l.code) })),
      sec('certificates', m.certificates, (c) => ({ head: v(c.name), values: v(c.name), dates: v(c.date && JP.dateText(c.date, cal, false)) })),
      sec('projects', m.projects, (p) => ({ values: v(p.name, paras(p.description)) })),
      sec('awards', m.awards, (a) => ({ values: v(a.title, a.awarder) })),
      app.selfPR ? { key: 'selfPR', entries: [{ values: paras(app.selfPR) }] } : null,
    ] };
  } else if (layoutId === 'jp-rirekisho') {
    const JP = PCV.layouts['jp-rirekisho'].jp, cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const ym = (d) => { const p = P(d); return p ? JP.yearText(p, cal) + (p.m ? ' ' + p.m : '') : ''; }; // the 年 and 月 cells of a row
    // letter-spaced words of the form (氏名 is one word: its letters stand apart, the text has no space)
    out = { labels: ['履歴書', '氏名'], head: v(b.nameReading, name), sections: [
      { key: 'contact', entries: [{ values: v(b.location && b.location.address, b.phone, b.email) }] },
      sec('education', m.education, (e) => ({ head: v([e.institution, e.area, e.studyType].filter(Boolean).join(' ')), values: v([e.institution, e.area, e.studyType].filter(Boolean).join(' ')), dates: v(ym(e.startDate)) })),
      sec('work', m.work, (w) => ({ head: v(w.name), values: v(w.name, [w.department, w.position].filter(Boolean).join(' ')), dates: v(ym(w.startDate)) })),
      sec('certificates', m.certificates, (c) => ({ head: v(c.name), values: v(c.name), dates: v(ym(c.date)) })),
      app.motivation || app.selfPR ? { key: 'motivation', entries: [{ values: paras([app.motivation, app.selfPR].filter(Boolean).join('\n\n')) }] } : null,
      app.requests ? { key: 'requests', entries: [{ values: paras(app.requests) }] } : null,
    ] };
  } else if (layoutId === 'kr-standard') {
    const ym = (d) => { const p = P(d); return p ? `${p.y}년${p.m ? ' ' + p.m + '월' : ''}` : ''; };
    const span = (a, e) => (a || e ? `${a ? ym(a) : ''} ~ ${e ? ym(e) : '현재'}`.trim() : '');
    const dot = (d) => { const p = P(d); return p ? `${p.y}.${p.m ? p.m + '.' : ''}${p.m && p.d ? p.d + '.' : ''}` : ''; };
    // letter-spaced words of the form's detail tables (근무처, 제목, 내용: one word each)
    const labels = [(m.work || []).length && '근무처', (m.publications || []).length && '제목', (m.awards || []).length && '내용'].filter(Boolean);
    out = { labels, head: v(name, b.altName, b.phone, b.email), sections: [
      sec('work', m.work, (w) => ({ head: v(w.name, w.position), values: v(w.name, w.summary || w.department, w.position), dates: v(span(w.startDate, w.endDate)) })),
      sec('certificates', m.certificates, (c) => ({ head: v(c.name), values: v(c.name, c.number, c.issuer), dates: v(dot(c.date)) })),
    ] };
  } else throw new Error('no expectations for layout ' + layoutId);
  out.sections = out.sections.filter(Boolean).map((x) => Object.assign(x, { entries: x.entries.filter((e) => (e.values || []).length || (e.dates || []).length) }));
  return out;
}

const SPACED = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Zs}\p{S}]+$/u;
const squash = (t) => String(t).normalize('NFC').replace(/[\s\u200b-\u200f\u2060\u061c\u202a-\u202e\u2066-\u2069]+/gu, '').toLowerCase();
/** Text as a reader takes it: a line break right after a hyphen or slash in a word joins (the word was written with
 *  it), other line breaks are spaces. */
const spaced = (t) => String(t).normalize('NFC').replace(/(?<=[\p{L}\p{N}][-‐–—/])\n/gu, '').replace(/\u2060/g, '').replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').toLowerCase();

/** o.rtl: a right-to-left document. Its dates are checked word by word: text is drawn in visual order, and extractors
 *  rebuild the order of numbers and dashes inside right-to-left text each their own way (each word, each number intact). */
export function checkText(text, exp, o = {}) {
  const problems = [], sq = squash(text), sp = spaced(text);
  const bad = text.match(/[\uFB00-\uFB4F\uE000-\uF8FF\uFFFD\uFE70-\uFEFF\u0000-\u0008\u000B\u000E-\u001F]/gu);
  if (bad) problems.push('ligature, presentation-form, private-use, control or replacement characters: ' + [...new Set(bad)].map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).join(' '));
  const all = (needle) => { const out = []; for (let i = sq.indexOf(needle); i >= 0; i = sq.indexOf(needle, i + 1)) out.push(i); return out; };
  // labels set letter-spaced (headings, the headline, a form's title): verbatim, no space between their letters
  const flat = String(text).replace(/\u2060/g, '').replace(/[ \t]+/g, ' ');
  for (const l of exp.labels || []) if (!flat.includes(String(l))) problems.push(`letter-spaced label not read as whole words: “${l}”`);
  const present = (val, what) => {
    const n = squash(val);
    if (!n) return null;
    const at = all(n);
    if (!at.length) { problems.push(`${what} missing: “${val}”`); return null; }
    if (SPACED.test(val) && /\s/.test(val.trim()) && !sp.includes(spaced(val.trim()))) problems.push(`${what} without real spaces between its words: “${val}”`);
    return at;
  };
  const head = exp.head.map((h) => ({ h, at: present(h, 'header value') }));
  const entries = [];
  for (const sec of exp.sections) {
    sec.entries.forEach((e, i) => {
      const dates = o.rtl ? (e.dates || []).flatMap((d) => d.split(/\s+/)).filter((d) => !/^[–-]$/.test(d)) : e.dates || [];
      const vals = e.values.map((x) => ({ x, at: present(x, `${sec.key} ${i + 1}`) })).concat(dates.map((x) => ({ x, at: present(x, `${sec.key} ${i + 1} date`) })));
      const found = vals.filter((x) => x.at);
      if (!found.length) return;
      // anchor: the value found least often (then the longest); every other value at its occurrence nearest the anchor
      const anchor = found.slice().sort((a, b) => a.at.length - b.at.length || squash(b.x).length - squash(a.x).length)[0];
      const pos = anchor.at[0];
      const spans = found.map((f) => { const p = f.at.reduce((best, q) => (Math.abs(q - pos) < Math.abs(best - pos) ? q : best), f.at[0]); return [p, p + squash(f.x).length]; });
      entries.push({ sec: sec.key, i, from: Math.min(...spans.map((s) => s[0])), to: Math.max(...spans.map((s) => s[1])), anchor: pos });
    });
  }
  // name first, contact before every entry
  const first = entries.length ? Math.min(...entries.map((e) => e.from)) : Infinity;
  const nameAt = head[0] && head[0].at ? head[0].at[0] : null;
  if (nameAt != null) {
    const before = squash(text).slice(0, nameAt);
    if (before.length > 40) problems.push(`the name is not at the start (${before.length} characters before it: “${before.slice(0, 40)}…”)`);
  }
  head.forEach(({ h, at }) => { if (at && at[0] > first) problems.push(`header value after the first entry: “${h}”`); });
  // entries of one section are not interleaved
  const bySec = {};
  entries.forEach((e) => (bySec[e.sec] = bySec[e.sec] || []).push(e));
  for (const list of Object.values(bySec)) {
    for (const a of list) for (const b of list) {
      if (a === b) continue;
      if (b.anchor > a.from && b.anchor < a.to) problems.push(`${a.sec} ${a.i + 1} and ${b.sec} ${b.i + 1} are interleaved`);
    }
  }
  return [...new Set(problems)];
}

/** Entries read in order, each in one piece, for any extractor's text — also one that guesses the reading order from
 *  where text sits on the page, as pdftotext does by default and many résumé parsers start from. For each entry of a
 *  section with a `head` (title, organisation, hours … as printed: the expectations above) and dates, and its `body` (text
 *  and bullets): the entries come one after another — nothing of an entry's head, dates or body after the start of the
 *  next entry — and its head and dates come before its body, so the dates are read with the title they belong to (on its
 *  line, or next to it), not after the text or at the end of the section. Each value is taken at its occurrence nearest the
 *  entry's anchor (its rarest, then longest, value); an entry with a value not found is a problem (its order
 *  cannot be checked). o.rtl: dates checked word by word (see checkText). → problems, with .checked: the number of
 *  entries whose order was checked, of .expected (those with a value to look for) */
export function checkEntries(text, exp, o = {}) {
  const problems = [], sq = squash(text);
  let checked = 0, expected = 0;
  const all = (needle) => { const out = []; for (let i = sq.indexOf(needle); i >= 0; i = sq.indexOf(needle, i + 1)) out.push(i); return out; };
  const short = (t) => (String(t).length > 40 ? String(t).slice(0, 40) + '…' : String(t));
  for (const sec of exp.sections) {
    const entries = [];
    sec.entries.forEach((e, i) => {
      if (!e.head) return;
      // (right-to-left: also apart at a range's dash or wave dash, which an extractor may move to the other end of its line)
      const dates = o.rtl ? (e.dates || []).flatMap((d) => d.split(/\s+|[–～~-]/)).filter(Boolean) : e.dates || [];
      const vals = [...e.head.map((x) => ({ x, what: 'head' })), ...dates.map((x) => ({ x, what: 'dates' })), ...(e.body || []).map((x) => ({ x, what: 'body' }))]
        .map((v) => Object.assign(v, { n: squash(v.x) })).filter((v) => v.n).map((v) => Object.assign(v, { at: all(v.n) }));
      if (!vals.length) return;
      expected++;
      const lost = vals.filter((v) => !v.at.length);
      if (lost.length) { problems.push(`${sec.key} ${i + 1}: not found, so its order cannot be checked: ${lost.map((v) => `“${short(v.x)}”`).join(' ')}`); return; }
      checked++;
      entries.push({ i, vals, anchor: vals.slice().sort((a, b) => a.at.length - b.at.length || b.n.length - a.n.length)[0].at[0] });
    });
    // values found once first; then each other value at its occurrence nearest its entry's anchor that is not inside a
    // value already placed (a school's name inside the next school's longer name)
    const taken = [];
    for (const e of entries) for (const v of e.vals) if (v.at.length === 1) { v.from = v.at[0]; taken.push([v.from, v.from + v.n.length]); }
    for (const e of entries) for (const v of e.vals) if (v.at.length > 1) {
      const free = v.at.filter((q) => !taken.some(([a, b]) => q < b && q + v.n.length > a));
      v.from = (free.length ? free : v.at).reduce((best, q) => (Math.abs(q - e.anchor) < Math.abs(best - e.anchor) ? q : best));
    }
    entries.forEach((e) => (e.from = Math.min(...e.vals.map((v) => v.from))));
    entries.sort((a, b) => a.from - b.from);
    const name = (e) => `${sec.key} ${e.i + 1}`, what = { head: 'title or organisation', dates: 'dates', body: 'text' };
    entries.forEach((e, k) => {
      const next = entries[k + 1];
      if (next) for (const v of e.vals) if (v.from >= next.from) problems.push(`${name(e)}: its ${what[v.what]} “${short(v.x)}” after the start of ${name(next)}`);
      const body = e.vals.filter((v) => v.what === 'body'), first = body.length ? Math.min(...body.map((v) => v.from)) : Infinity;
      for (const v of e.vals) if (v.what !== 'body' && v.from > first) problems.push(`${name(e)}: its ${what[v.what]} “${short(v.x)}” after its text or bullets`);
    });
  }
  return Object.assign([...new Set(problems)], { checked, expected });
}

/** IN THE PAGE (with tagText / streamText): text items → text in reading order. Right-to-left text is drawn in visual
 *  order (as PDF readers expect); like any extractor, take its pieces in reading order (PDF.js gives each item's own text
 *  in logical order): a run without left-to-right letters backwards, and in a mixed one each stretch of right-to-left
 *  items (with the numbers and neutrals between them). */
export function rtlLogical() {
  const strongL = (t) => /\p{L}/u.test(t.replace(/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/gu, ''));
  const logical = (list) => {
    if (list.some((x) => x.dir === 'rtl') && !list.some((x) => strongL(x.str))) return list.slice().reverse().map((x) => x.str).join('');
    const o = [];
    for (let i = 0; i < list.length;) {
      if (list[i].dir !== 'rtl') { o.push(list[i].str); i++; continue; }
      let j = i; while (j < list.length && (list[j].dir === 'rtl' || !strongL(list[j].str))) j++;
      while (j > i + 1 && list[j - 1].dir !== 'rtl') j--;
      o.push(...list.slice(i, j).reverse().map((x) => x.str)); i = j;
    }
    return o.join('');
  };
  return logical;
}

/** IN THE PAGE: text of a PDF in the order of its structure tree, walked as a whole from the StructTreeRoot (pdf-lib:
 *  elements, marked-content references and their pages, across page breaks), each reference's text from PDF.js (marked
 *  content of getTextContent). A line break after each block element and between content items on different lines
 *  (PDF.js keeps no line-end space). bytes: array of numbers.
 *  → { text, refs (marked-content references in the tree), unreached (marked content no element refers to), twice
 *  (references made more than once) } */
export async function tagText(bytes, rtlLogical) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFRef } = window.PDFLib;
  const L = await window.PCV.preview.load(), logical = rtlLogical();
  const doc = await L.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
  const content = new Map(); // "page:mcid" → { text, page, y }
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const tc = await p.getTextContent({ includeMarkedContent: true });
    const stack = [], items = new Map();
    for (const it of tc.items) {
      if (it.type === 'beginMarkedContentProps' || it.type === 'beginMarkedContent') stack.push(it.id || null);
      else if (it.type === 'endMarkedContent') stack.pop();
      else if (it.str != null) { const id = stack.filter(Boolean).pop(); if (id) { if (!items.has(id)) items.set(id, []); items.get(id).push(it); } }
    }
    for (const [id, list] of items) { const mc = /_mc(\d+)$/.exec(id); if (mc) content.set(`${i}:${mc[1]}`, { text: logical(list), page: i, y: list[0].transform[5] }); }
  }
  await doc.destroy();
  const pd = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false });
  const pageOf = new Map(pd.getPages().map((pg, i) => [pg.ref.toString(), i + 1]));
  const root = pd.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict);
  const BLOCK = /^(H\d?|P|LI|TD|TH|TR|Caption|Figure|Div|Sect|Table|L|Document)$/;
  const out = [], seen = new Map();
  let prev = null;
  const mcr = (page, mcid) => {
    const key = `${page}:${mcid}`;
    seen.set(key, (seen.get(key) || 0) + 1);
    const c = content.get(key);
    if (!c) return;
    if (prev && (prev.page !== c.page || Math.abs(prev.y - c.y) > 1)) out.push('\n');
    out.push(c.text); prev = c;
  };
  const kids = (k, pg, fn) => { // K: element, MCR dict, MCID number, OBJR, or an array of those
    const v = k instanceof PDFRef ? pd.context.lookup(k) : k;
    if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) kids(v.get(i), pg, fn); return; }
    fn(v, pg);
  };
  const walk = (v, pg) => {
    if (v instanceof PDFNumber) { mcr(pg, v.asNumber()); return; }
    if (!(v instanceof PDFDict)) return;
    const type = v.get(PDFName.of('Type')), p2 = v.get(PDFName.of('Pg'));
    const page = p2 ? pageOf.get(p2.toString()) : pg;
    if (type && type.toString() === '/MCR') { mcr(page, v.lookup(PDFName.of('MCID'), PDFNumber).asNumber()); return; }
    if (type && type.toString() === '/OBJR') return;
    const role = String(v.get(PDFName.of('S')) || '').slice(1);
    const k = v.get(PDFName.of('K'));
    if (k) kids(k, page, walk);
    if (BLOCK.test(role)) { out.push('\n'); prev = null; } else if (role === 'Lbl') { out.push(' '); prev = null; }
  };
  if (root) kids(root.get(PDFName.of('K')), null, walk);
  return {
    text: out.join('').replace(/[ \t]*\n[\s]*/g, '\n').replace(/ +/g, ' '),
    refs: seen.size,
    unreached: [...content.keys()].filter((k) => !seen.has(k)),
    twice: [...seen].filter(([, n]) => n > 1).map(([k]) => k),
  };
}

/** IN THE PAGE: text of a PDF in content-stream order, without the tags (PDF.js getTextContent, as a plain parser reads
 *  it): a new line where the baseline moves, right-to-left lines in reading order. bytes: array of numbers. */
export async function streamText(bytes, rtlLogical) {
  const L = await window.PCV.preview.load(), logical = rtlLogical();
  const doc = await L.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
  const lines = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    let cur = null;
    for (const it of (await p.getTextContent()).items) {
      if (it.str == null) continue;
      if (!cur || Math.abs(it.transform[5] - cur.y) > 1) lines.push(cur = { y: it.transform[5], items: [] });
      cur.items.push(it);
    }
  }
  await doc.destroy();
  return lines.map((l) => logical(l.items)).join('\n');
}

/** IN THE PAGE: the running elements and form furniture a layout prints (page numbers, running headers and footers, a
 *  table header drawn again on a later page, a form's printed instructions), as text that no extractor may show: they
 *  are artifacts, drawn as outlines, not as text.
 *  → { never: strings that must not appear, once: strings that appear (as content) at most once, pageNumbers: the page
 *  numbers each page prints, numbers: whether any page number "x / y" or "Page x of y" must be absent }
 *  pages: the number of pages of the PDF. */
export function running(m, layoutId, pages) {
  const { PCV } = window, b = m.basics || {}, name = PCV.model.displayName(b), L = PCV.i18n.labels(m);
  const out = { never: [], once: [], pageNumbers: [], numbers: true };
  const each = (f) => { for (let i = 1; i <= pages; i++) out.pageNumbers.push(f(i, pages)); };
  if (layoutId === 'default') { // footer: "Name — Label" and "Page 1 / 2" (in the CV's language and digits: the regex covers those)
    if (name) out.never.push(name + ' —');
    if (!/^(ar|fa|ur|he)/.test(PCV.model.settings(m).locale || '')) each((i, n) => `${L.page} ${i} / ${n}`);
  }
  if (layoutId === 'us-federal') { if (name) out.never.push(name + ' —'); each((i, n) => `Page ${i} of ${n}`); } // header: "Name — Page 1 of 2"
  if (layoutId === 'de-lebenslauf') each((i, n) => `${i} / ${n}`); // header, right: "1 / 2"
  if (layoutId === 'jp-shokumu') { each((i, n) => `${i} / ${n}`); out.once.push('職務経歴書'); } // header, centre: "1 / 2"; the title once
  if (layoutId === 'kr-standard') { // footer "- 1 / 3 -"; a table's header row (or label) drawn again on a continuation page
    each((i, n) => `- ${i} / ${n} -`);
    out.once.push('근무기간(연, 월)', '주요업무실적', '자격종목');
  }
  // the rirekisho: its header row drawn again on page 2, an overflow sheet's headers, the photo box's printed instructions
  if (layoutId === 'jp-rirekisho') { out.once.push('学歴・職歴（各別にまとめて書く）', '免許・資格'); out.never.push('（続き）', '写真をはる位置', '写真をはる必要が', '本人単身胸から上', '裏面のりづけ'); }
  return out;
}

/** IN THE PAGE: the text PDF.js finds inside Artifact marked content (none: artifacts are drawn as outlines). bytes:
 *  array of numbers. */
export async function artifactText(bytes) {
  const L = await window.PCV.preview.load();
  const doc = await L.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const stack = [];
    for (const it of (await (await doc.getPage(i)).getTextContent({ includeMarkedContent: true })).items) {
      if (it.type === 'beginMarkedContent' || it.type === 'beginMarkedContentProps') stack.push(it.tag);
      else if (it.type === 'endMarkedContent') stack.pop();
      else if (it.str != null && it.str.trim() && stack.includes('Artifact')) out.push(it.str);
    }
  }
  await doc.destroy();
  return out;
}

/** Letters set apart with single spaces: three or more single letters in a row (S P A C E D), as an extractor reads
 *  letter-spaced text drawn with gaps between its letters. */
export const SPACED_LETTERS = /(?<![\p{L}\p{M}\p{N}])\p{L}\p{M}*(?:[ 　]\p{L}\p{M}*){2,}(?![\p{L}\p{M}\p{N}])/gu;

/** Any extractor's text (pdftotext with or without -raw, PDF.js, pdfminer) → problems: running elements in it (see
 *  running), letters spaced apart, letter-spaced labels not read verbatim (exp.labels; o.labels false: not checked, for
 *  right-to-left text an extractor gives in visual order). */
export function checkClean(text, exp, run, o = {}) {
  const problems = [], flat = String(text).replace(/⁠/g, '').replace(/[ \t]+/g, ' ');
  const sq = (t) => String(t).normalize('NFC').replace(/\s+/g, '');
  const count = (hay, needle) => { let n = 0; for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) n++; return n; };
  const all = sq(text);
  for (const s of run.never) if (all.includes(sq(s))) problems.push(`running element: “${s}”`);
  for (const s of run.once) if (count(all, sq(s)) > 1) problems.push(`running element (a header drawn again): “${s}” ×${count(all, sq(s))}`);
  for (const s of run.pageNumbers || []) { // whitespace as an extractor writes it, never inside a longer number or date
    const esc = s.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('\\s*');
    if (new RegExp(`(?<![\\p{N}/.:])${esc}(?![\\p{N}/.:])`, 'u').test(flat)) problems.push(`page number: “${s}”`);
  }
  if (run.numbers) {
    const pn = flat.match(/(?<![\p{N}/.:])\p{Nd}{1,3} ?\/ ?\p{Nd}{1,3}(?![\p{N}/.:])|\bPage \d+ of \d+/gu);
    if (pn) problems.push(`page numbers: ${[...new Set(pn)].slice(0, 4).map((x) => `“${x}”`).join(' ')}`);
  }
  const sp = flat.match(SPACED_LETTERS);
  if (sp) problems.push(`letters spaced apart: ${[...new Set(sp)].slice(0, 6).map((x) => `“${x}”`).join(' ')}`);
  if (o.labels !== false) for (const l of exp.labels || []) if (!flat.includes(String(l))) problems.push(`letter-spaced label not read as a whole word: “${l}”`);
  return problems;
}
