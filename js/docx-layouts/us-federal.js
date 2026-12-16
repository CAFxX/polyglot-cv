/* Federal resume (USA) as a Word document (mirrors js/layouts/us-federal.js): US Letter, 0.6 in margins, one plain column,
 * 10 pt text; a job's title and dates (and its organisation and hours) share a line, the second part on a right tab;
 * accomplishments are a real bullet list. The footer holds "Page n of N" (fields) only. */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(d) {
    const { m, b, s, INK, MUTED, st, M, U } = d;
    const T_ = PCV.layouts['us-federal'].T_;
    d.dir = 'ltr'; // the form's page is left-to-right; right-to-left paragraphs keep their own direction
    const EN = d.formLang();
    const PW = 612, PH = 792, MX = 43.2, W = PW - 2 * MX;
    const BODY = st('sans', 10, INK), BOLD = st('sansSemi', 10, INK), META = st('sans', 10, INK), HEAD = st('sansSemi', 12, INK), NAME = st('sansSemi', 14, INK);
    const out = d.body;
    d.sect = { size: [PW, PH], margin: { top: 43.2, right: MX, bottom: 54, left: MX }, footerDist: 22,
      footer: { parts: [`${T_.page} `, 'PAGE', ` ${T_.of} `, 'NUMPAGES'], style: Object.assign(st('sans', 8, MUTED), { lang: EN }), align: 'end' } };
    const line = (size, lead = 1.3) => size * lead;
    const PARA = 4; // a paragraph break in free text (the PDF layout's PARA)
    const textRows = (text, style, o = {}) => (text ? d.lines(text, style, Object.assign({ line: line(style.size, o.lead), blank: PARA }, o)) : []);
    const mmyyyy = (dd) => { const p = U.parseDate(dd); return !p ? String(dd || '') : p.m ? `${String(p.m).padStart(2, '0')}/${p.y}` : String(p.y); };
    const range = (a, e) => (a || e ? `${a ? mmyyyy(a) : ''} – ${e ? mmyyyy(e) : T_.present}` : '');
    /** Text at the start, then (on a right tab) text at the end: the order a reader and a parser take them in. */
    const split = (left, right, lstyle, rstyle = META, o = {}) => d.p([...(left ? [Object.assign({ text: left }, lstyle)] : []), ...(right ? [{ tab: true }, Object.assign({ text: right, lang: o.rlang }, rstyle)] : [])],
      Object.assign({ tabs: [{ type: 'end', pos: W }], keepNext: true, line: line(10) }, o.p));
    const numId = d.bulletList({ char: '•', face: 'sans', size: 10, indent: 12, hanging: 10 });
    /** Text, then a list: parted as paragraphs are (PARA). */
    const thenList = (text, list) => { if (text.length && list.length) list[0] = d.before(list[0], PARA); return [...text, ...list]; };
    /** An entry's text and accomplishments, 2 pt under its head (as the PDF). */
    const body = (...ps) => { if (ps.length) ps[0] = d.before(ps[0], 2); return ps; };
    const bullets = (items) => (items || []).map((it) => d.p([Object.assign({ text: it }, BODY)], { list: { numId }, ind: { start: 12, hanging: 10 }, line: line(10) }));
    const heading = (t) => d.p([Object.assign({ text: t, lang: EN }, HEAD)], { heading: 2, before: 13, after: 4.5, exact: 14.4, keepNext: true, border: { bottom: { width: 0.6, color: INK, space: 2 } } });
    const section = (key, entries) => {
      entries = entries.filter((e) => e.length);
      if (!entries.length || (s.hidden || []).includes(key)) return;
      out.push(heading(T_[key]));
      entries.forEach((e, i) => { if (i) e[0] = d.before(e[0], 7); out.push(...e); }); // 7 pt between entries
    };

    /* Name and contact block */
    const loc = b.location || {};
    const addr = [U.lines(loc.address).join(', '), [loc.city, loc.region, loc.postalCode].filter((v) => v && !String(loc.address || '').includes(v)).join(', '), loc.countryCode && loc.countryCode !== 'US' ? U.displayName('region', loc.countryCode, 'en') : ''].filter(Boolean).join(', ');
    const contact = [addr, b.phone, b.email, b.url && d.bare(b.url)].filter(Boolean);
    const app = b.application || {};
    const status = [app.citizenship && `${T_.citizenship}: ${app.citizenship}`, app.veteransPreference && `${T_.veterans}: ${app.veteransPreference}`, app.federalStatus && `${T_.federalStatus}: ${app.federalStatus}`].filter(Boolean);
    const job = [app.position && `${T_.position}: ${app.position}`, app.announcementNumber && `${T_.announcement}: ${app.announcementNumber}`].filter(Boolean);
    if (M.displayName(b)) out.push(d.p([Object.assign({ text: M.displayName(b) }, NAME)], { heading: 1, line: line(14, 1.25) }));
    out.push(...textRows(contact.join('  |  '), U.telStyle(BODY, b.phone)), ...textRows(status.join('  |  '), BODY), ...textRows(job.join('  |  '), BODY));

    const cmp = (a, c) => { const p = U.parseDate(a), q = U.parseDate(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0); };
    const newest = (list, k1, k2) => (list || []).slice().sort((a, c) => cmp(c[k2] || '9999', a[k2] || '9999') || cmp(c[k1], a[k1]));
    if (b.summary) section('summary', [textRows(b.summary, BODY)]);
    section('work', newest(m.work, 'startDate', 'endDate').map((w) => {
      const title = [w.position || w.name, w.payGrade].filter(Boolean).join(', ');
      const org = [w.position ? w.name : '', w.department, w.location].filter(Boolean).join(' — ');
      const hours = w.hoursPerWeek != null && w.hoursPerWeek !== '' ? `${w.hoursPerWeek} ${T_.hours}` : '';
      const sup = w.supervisor || {};
      const meta = [w.employmentType, w.salary && `${T_.salary}: ${w.salary}`,
        (sup.name || sup.phone) && `${T_.supervisor}: ${[sup.name, sup.phone].filter(Boolean).join(', ')}${sup.mayContact != null && sup.mayContact !== '' ? `; ${T_.mayContact}: ${sup.mayContact === true || sup.mayContact === 'yes' ? T_.yes : T_.no}` : ''}`].filter(Boolean).join('  |  ');
      return [split(title, range(w.startDate, w.endDate), BOLD, META, { p: { heading: 3 } }), ...(org || hours ? [split(org, hours, BODY, META, { rlang: EN })] : []), ...textRows(meta, U.telStyle(BODY, sup.phone), { keepNext: true }), ...body(...thenList(textRows(w.summary, BODY), bullets(w.highlights)))];
    }));
    section('education', newest(m.education, 'startDate', 'endDate').map((e) => {
      const first = U.paragraphs(e.summary)[0] || '';
      const deg = [e.studyType, e.area].filter(Boolean).join(', ') || e.institution || (first.length <= 90 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]|\d{1,2}[.)])\s/.test(first) ? first : '') || ((e.courses || []).length ? T_.courses : '');
      const where = [deg === e.institution ? '' : e.institution, e.location].filter(Boolean).join(' — ');
      const date = e.endDate ? (e.status === 'expected' ? `${T_.expected} ` : '') + mmyyyy(e.endDate) : '';
      const extra = [e.score && `${T_.gpa}: ${e.score}`, e.credits && `${T_.credits}: ${e.credits}`, (e.status === 'withdrawn' || e.status === 'coursework') && e.startDate ? range(e.startDate, e.endDate) : ''].filter(Boolean).join('  |  ');
      return [split(deg, date, BOLD, META, { p: { heading: 3 } }), ...textRows(where, BODY), ...textRows(extra, BODY), ...((e.courses || []).length ? textRows(e.courses.join(', '), BODY) : [])];
    }));
    section('certificates', newest(m.certificates, 'date', 'date').map((c) => [split(c.name || '', c.date ? mmyyyy(c.date) : '', BOLD, META, { p: { heading: 3 } }), ...textRows([c.issuer, c.number && `${T_.number} ${c.number}`].filter(Boolean).join('  |  '), BODY)]));
    section('languages', [(m.languages || []).length ? textRows(m.languages.map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      return [l.language || l.code, l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join(' — ');
    }).join('\n'), BODY) : []]);
    section('skills', [(m.skills || []).length ? textRows(U.skillRuns(m.skills).flatMap((r) => (r.plain ? [r.items.map((k) => k.name).join(' · ')]
      : r.items.map((k) => [k.name, k.level].filter(Boolean).join(' (') + (k.level ? ')' : '') + ((k.keywords || []).length ? ': ' + k.keywords.join(', ') : '')))).join('\n'), BODY) : []]);
    section('awards', newest(m.awards, 'date', 'date').map((a) => [split([a.title, a.awarder].filter(Boolean).join(' — '), a.date ? mmyyyy(a.date) : '', BOLD, META, { p: { heading: 3 } }), ...body(...textRows(a.summary, BODY))]));
    section('volunteer', newest(m.volunteer, 'startDate', 'endDate').map((v) => [split([v.position, v.organization].filter(Boolean).join(' — '), range(v.startDate, v.endDate), BOLD, META, { p: { heading: 3 } }), ...(v.hoursPerWeek ? textRows(`${v.hoursPerWeek} ${T_.hours}`, Object.assign({ lang: EN }, BODY)) : []), ...body(...thenList(textRows(v.summary, BODY), bullets(v.highlights)))]));
    section('publications', (m.publications || []).map((p) => textRows([p.name, p.publisher, p.releaseDate && mmyyyy(p.releaseDate), p.url && d.bare(p.url)].filter(Boolean).join('. '), BODY)));
    section('projects', newest(m.projects, 'startDate', 'endDate').map((p) => [split(p.name || '', range(p.startDate, p.endDate), BOLD, META, { p: { heading: 3 } }), ...body(...thenList(textRows(p.description, BODY), bullets(p.highlights)))]));
    section('references', (m.references || []).map((r) => { const name = textRows(r.name, BOLD, { heading: 3, keepNext: true }), text = textRows(r.reference, BODY); return [...name, ...(name.length ? body(...text) : text)]; }));
    out.push(d.note(st('sans', 6.8, MUTED), { before: 16 }));
  }
  PCV.docxLayouts = PCV.docxLayouts || {};
  PCV.docxLayouts['us-federal'] = { id: 'us-federal', face: 'sans', render };
})();
