/* Federal resume (USA, USAJOBS / OPM). US Letter, one plain column (USAJOBS strips styling), 10 pt body text and 0.6 in margins,
 * never smaller. Each job gives its title (with series/grade) and, after it on its line, its MM/YYYY dates and hours per
 * week; then employer and location, optional salary and supervisor, then duties and accomplishments. The dates follow the
 * title, not set apart at the right edge (extractors that guess the reading order read such a column out of place). Never printed: photo, birth date or age, gender, pronouns,
 * nationalities (only a citizenship statement you write), and there is no SSN field. OPM limits federal resumes to two
 * pages (from 27 September 2025): a longer result gets a warning, and the text is not shrunk to fit. */
(function () {
  'use strict';
  const PCV = window.PCV;
  const T_ = {
    summary: 'Professional Summary', work: 'Work Experience', education: 'Education', certificates: 'Certifications and Licenses', languages: 'Languages',
    skills: 'Skills', awards: 'Awards', volunteer: 'Volunteer Experience', publications: 'Publications', projects: 'Projects', references: 'References',
    hours: 'hours per week', present: 'Present', salary: 'Salary', supervisor: 'Supervisor', mayContact: 'may contact', yes: 'Yes', no: 'No',
    citizenship: 'Citizenship', veterans: "Veterans' preference", announcement: 'Announcement', position: 'Position', federalStatus: 'Federal status',
    gpa: 'GPA', credits: 'Credits', courses: 'Courses', number: 'No.', expected: 'Expected', native: 'Native', page: 'Page', of: 'of',
  };
  const texts = () => Object.values(T_);

  async function render(ctx) {
    const { T, m, b, s, warnings, INK, MUTED, st, M, U, tag } = ctx;
    // Structure: H1 name, P contact lines; a Sect per section (H2), a Div per entry (H3 title, P dates and details, L of
    // accomplishments); the running "Page n of N" line is an artifact. The form's own words are English (Lang en when the
    // CV's language differs).
    const EN = { lang: tag.form() };
    const PW = 612, PH = 792, MX = 43.2, x0 = MX, x1 = PW - MX, W = x1 - x0;
    const BODY = st('sans', 10, INK), BOLD = st('sansSemi', 10, INK), META = st('sans', 10, INK), HEAD = st('sansSemi', 12, INK), NAME = st('sansSemi', 14, INK);
    const f = ctx.flow({ size: [PW, PH], top: 43.2, bottom: 54 });
    const PARA = 4; // a blank line in free text: a paragraph break of this many points (a whole empty line would part paragraphs more than entries)
    const lay = (text, style, w, lead = 1.3) => ctx.textBox(null, text, { x0: 0, x1: w, top: 0 }, { style, lead, draw: false, blank: PARA }).lines;
    const auto = (l) => ctx.alignFor(l);
    const textRows = (text, style, box = { x0, x1 }, lead, type = 'P', attrs) => (text ? tag.rows(tag.node(type, attrs), lay(text, style, box.x1 - box.x0, lead).map((l) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, box, auto(l)) }))) : []);
    const mmyyyy = (d) => { const p = U.parseDate(d); return !p ? String(d || '') : p.m ? `${String(p.m).padStart(2, '0')}/${p.y}` : String(p.y); };
    const range = (a, e) => (a || e ? `${a ? mmyyyy(a) : ''} – ${e ? mmyyyy(e) : T_.present}` : '');
    const keep = (rows) => rows.map((r) => Object.assign(r, { keepNext: true }));
    /** An entry's title (H3) and its dates (and hours: a P), the dates following the title on its last line, three spaces
     *  after it, or on the next line when they do not fit there; on the side the title starts from. In the column's flow,
     *  never apart at the right edge: an extractor that guesses the reading order from where text sits (pdftotext's
     *  default mode) reads a column of dates there out of place (after the entry's text, or at the end of the page). */
    const GAP = T.layout([Object.assign({ text: '0   0' }, META)], 1e4, {}).lines[0].width - T.layout([Object.assign({ text: '00' }, META)], 1e4, {}).lines[0].width;
    const titled = (title, dates, attrs) => {
      const tl = title ? lay(title, BOLD, W) : [], dl = dates ? lay(dates, META, W)[0] : null, last = tl[tl.length - 1];
      if (!last) return dl ? keep(textRows(dates, META, undefined, undefined, 'P', attrs)) : [];
      const align = auto(last), atEnd = align === 'end';
      const rows = keep(tag.rows(tag.node('H3'), tl.map((l) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, { x0, x1 }, auto(l)) }))));
      if (!dl) return rows;
      if (last.width + GAP + dl.width > W) return [...rows, ...keep(tag.rows(tag.node('P', attrs), [{ h: dl.height, draw: (pg, top) => ctx.drawLines(pg, [dl], top, { x0, x1 }, align) }]))];
      const r = rows[rows.length - 1], box = atEnd ? { x0, x1: x1 - last.width - GAP } : { x0: x0 + last.width + GAP, x1 };
      rows[rows.length - 1] = Object.assign({}, r, { draw: (pg, top, first) => {
        r.draw(pg, top, first);
        tag.el('P', attrs, () => ctx.drawLines(pg, [Object.assign({}, dl, { height: last.height, size: last.size })], top, box, align));
      } });
      return rows;
    };
    const space = (h) => ({ h, draw() {} });
    /** Text, then a list: parted as paragraphs are (PARA). */
    const thenList = (text, list) => [...text, ...(text.length && list.length ? [{ h: PARA, keepNext: true, draw() {} }] : []), ...list];
    /** An entry's text and accomplishments, 2 pt under its head (kept with it). */
    const body = (...rows) => (rows.length ? [{ h: 2, keepNext: true, draw() {} }, ...rows] : []);
    const bullets = (items) => {
      const list = tag.node('L', { A: { O: 'List', ListNumbering: 'None' } });
      return tag.rows(list, (items || []).flatMap((it) => {
        const ls = lay(it, BODY, W - 12), li = tag.node('LI'), lbody = tag.node('LBody');
        return ls.map((l, i) => ({ h: l.height, draw: (pg, top) => tag.into(li, () => { // right-to-left items: bullet on the right
          const r = l.dir === 'rtl';
          if (!i) tag.el('Lbl', null, () => ctx.textBox(pg, '•', r ? { x0: x1 - 10, x1: x1 - 2, top } : { x0: x0 + 2, x1: x0 + 12, top }, { style: BODY, lead: 1.3 }));
          tag.into(lbody, () => ctx.drawLines(pg, [l], top, r ? { x0, x1: x1 - 12 } : { x0: x0 + 12, x1 }, r ? 'end' : 'start'));
        }) }));
      }));
    };
    const heading = (t) => ({ h: 24, keepNext: true, draw: (pg, top) => {
      tag.el('H2', EN, () => ctx.textBox(pg, t, { x0, x1, top: top - 3 }, { style: HEAD, lead: 1.2 }));
      ctx.line(pg, x0, top - 19.5, x1, top - 19.5, { width: 0.6, color: INK });
    } });
    /** Section: heading + entries (each an array of rows); kept on one page when it fits. */
    const section = (key, entries) => {
      entries = entries.filter((e) => e.length);
      if (!entries.length || (s.hidden || []).includes(key)) return;
      const rows = [heading(T_[key])];
      entries.forEach((e, i) => { if (i) rows.push(space(7)); rows.push(...(e.length > 1 ? tag.rows(tag.node('Div'), e) : e)); });
      f.gap(10); f.rows(tag.rows(tag.node('Sect'), rows));
    };

    /** Consecutive skills split into runs: names alone (no level, no keywords) and the others; order kept. */
    /* Name and contact block */
    f.newPage();
    const loc = b.location || {};
    const addr = [U.lines(loc.address).join(', '), [loc.city, loc.region, loc.postalCode].filter((v) => v && !String(loc.address || '').includes(v)).join(', '), loc.countryCode && loc.countryCode !== 'US' ? U.displayName('region', loc.countryCode, 'en') : ''].filter(Boolean).join(', ');
    const contact = [addr, b.phone, b.email, b.url && ctx.bare(b.url)].filter(Boolean);
    const app = b.application || {};
    const status = [app.citizenship && `${T_.citizenship}: ${app.citizenship}`, app.veteransPreference && `${T_.veterans}: ${app.veteransPreference}`, app.federalStatus && `${T_.federalStatus}: ${app.federalStatus}`].filter(Boolean);
    const job = [app.position && `${T_.position}: ${app.position}`, app.announcementNumber && `${T_.announcement}: ${app.announcementNumber}`].filter(Boolean);
    f.rows([...textRows(M.displayName(b), NAME, { x0, x1 }, 1.25, 'H1'), ...textRows(contact.join('  |  '), U.telStyle(BODY, b.phone)), ...textRows(status.join('  |  '), BODY), ...textRows(job.join('  |  '), BODY)]);

    /* Work experience, newest first */
    const cmp = (a, c) => { const p = U.parseDate(a), q = U.parseDate(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0); };
    const newest = (list, k1, k2) => (list || []).slice().sort((a, c) => cmp(c[k2] || '9999', a[k2] || '9999') || cmp(c[k1], a[k1]));
    if (b.summary) section('summary', [textRows(b.summary, BODY)]);
    section('work', newest(m.work, 'startDate', 'endDate').map((w) => {
      const head = [w.position || w.name, w.payGrade].filter(Boolean).join(', ');
      const org = [w.position ? w.name : '', w.department, w.location].filter(Boolean).join(' — ');
      const hours = w.hoursPerWeek != null && w.hoursPerWeek !== '' ? `${w.hoursPerWeek} ${T_.hours}` : '';
      const sup = w.supervisor || {};
      const meta = [w.employmentType, w.salary && `${T_.salary}: ${w.salary}`,
        (sup.name || sup.phone) && `${T_.supervisor}: ${[sup.name, sup.phone].filter(Boolean).join(', ')}${sup.mayContact != null && sup.mayContact !== '' ? `; ${T_.mayContact}: ${sup.mayContact === true || sup.mayContact === 'yes' ? T_.yes : T_.no}` : ''}`].filter(Boolean).join('  |  ');
      return [...titled(head, [range(w.startDate, w.endDate), hours].filter(Boolean).join('  |  '), EN), ...keep(textRows(org, BODY)), ...keep(textRows(meta, U.telStyle(BODY, sup.phone))),
        ...(w.summary || (w.highlights || []).length ? body(...thenList(textRows(w.summary, BODY), bullets(w.highlights))) : [space(2)])]; // (a job is always a Div)
    }));

    section('education', newest(m.education, 'startDate', 'endDate').map((e) => {
      // no degree and no school (LinkedIn leaves them blank at times): a short first paragraph of the entry names it
      // (never a list item); courses alone are headed "Courses"
      const first = U.paragraphs(e.summary)[0] || '';
      const deg = [e.studyType, e.area].filter(Boolean).join(', ') || e.institution || (first.length <= 90 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]|\d{1,2}[.)])\s/.test(first) ? first : '') || ((e.courses || []).length ? T_.courses : '');
      const where = [deg === e.institution ? '' : e.institution, e.location].filter(Boolean).join(' — ');
      const date = e.endDate ? (e.status === 'expected' ? `${T_.expected} ` : '') + mmyyyy(e.endDate) : '';
      const extra = [e.score && `${T_.gpa}: ${e.score}`, e.credits && `${T_.credits}: ${e.credits}`, (e.status === 'withdrawn' || e.status === 'coursework') && e.startDate ? range(e.startDate, e.endDate) : ''].filter(Boolean).join('  |  ');
      return [...titled(deg, date), ...textRows(where, BODY), ...textRows(extra, BODY), ...(e.courses || []).length ? textRows(e.courses.join(', '), BODY) : []];
    }));
    section('certificates', newest(m.certificates, 'date', 'date').map((c) => [...titled(c.name || '', c.date ? mmyyyy(c.date) : ''), ...textRows([c.issuer, c.number && `${T_.number} ${c.number}`].filter(Boolean).join('  |  '), BODY)]));
    section('languages', [(m.languages || []).length ? textRows(m.languages.map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      return [l.language || l.code, l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join(' — ');
    }).join('\n'), BODY) : []]);
    // skills with a level or keywords one per line; consecutive names alone in one wrapping line
    section('skills', [(m.skills || []).length ? textRows(U.skillRuns(m.skills).flatMap((r) => (r.plain ? [r.items.map((k) => k.name).join(' · ')]
      : r.items.map((k) => [k.name, k.level].filter(Boolean).join(' (') + (k.level ? ')' : '') + ((k.keywords || []).length ? ': ' + k.keywords.join(', ') : '')))).join('\n'), BODY) : []]);
    section('awards', newest(m.awards, 'date', 'date').map((a) => [...titled([a.title, a.awarder].filter(Boolean).join(' — '), a.date ? mmyyyy(a.date) : ''), ...body(...textRows(a.summary, BODY))]));
    section('volunteer', newest(m.volunteer, 'startDate', 'endDate').map((v) => [...titled([v.position, v.organization].filter(Boolean).join(' — '), [range(v.startDate, v.endDate), v.hoursPerWeek ? `${v.hoursPerWeek} ${T_.hours}` : ''].filter(Boolean).join('  |  '), EN), ...body(...thenList(textRows(v.summary, BODY), bullets(v.highlights)))]));
    section('publications', (m.publications || []).map((p) => textRows([p.name, p.publisher, p.releaseDate && mmyyyy(p.releaseDate), p.url && ctx.bare(p.url)].filter(Boolean).join('. '), BODY)));
    section('projects', newest(m.projects, 'startDate', 'endDate').map((p) => [...titled(p.name || '', range(p.startDate, p.endDate)), ...body(...thenList(textRows(p.description, BODY), bullets(p.highlights)))]));
    section('references', (m.references || []).map((r) => { const name = textRows(r.name, BOLD, undefined, undefined, 'H3'), text = textRows(r.reference, BODY); return [...name, ...(name.length ? body(...text) : text)]; }));

    f.note({ x0, x1 }, st('sans', 6.8, MUTED), 40);
    const n = ctx.pages.length, name = M.displayName(b);
    tag.pagination(() => ctx.pages.forEach((pg, i) => ctx.textBox(pg, `${name ? name + ' — ' : ''}${T_.page} ${i + 1} ${T_.of} ${n}`, { x0, x1, top: 31 }, { style: st('sans', 8, MUTED), align: 'end' })));
    if (n > 2) warnings.push(`US federal resume: ${n} pages. Federal resumes are limited to 2 pages (OPM, from 27 September 2025), and USAJOBS rejects longer ones. Shorten the content; this layout does not shrink text below 10 pt.`);
  }

  /** What the form cannot show of this resume, each on the field it comes from (see PCV.model.entryPath). */
  function warnings(m) {
    const w = [];
    (m.work || []).forEach((j, i) => {
      if (j && j.name && (j.hoursPerWeek == null || j.hoursPerWeek === '')) w.push({ message: `US federal resume: give the hours per week for “${j.position || j.name}” (USAJOBS asks for them for every job).`, path: PCV.model.entryPath('work', j, i) + '.hoursPerWeek' });
    });
    return w;
  }

  PCV.layouts = PCV.layouts || {};
  PCV.layouts['us-federal'] = { id: 'us-federal', label: 'Federal resume (USA)', description: 'USAJOBS federal resume, US Letter, 2-page limit.', lang: 'en', texts, warnings, render, T_ }; // (T_: the form's words, for js/docx-layouts)
})();
