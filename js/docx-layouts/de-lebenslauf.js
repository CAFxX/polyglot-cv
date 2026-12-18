/* Tabellarischer Lebenslauf (Germany) as a Word document (mirrors js/layouts/de-lebenslauf.js): A4, the 40 mm date
 * column as a hanging indent (date, tab, then the entry), newest first; the photo floats at the top right; the optional
 * "Ort, Datum" and signature lines are a borderless table with rules. */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(d) {
    const { m, b, s, INK, MUTED, RULE, mm, st, M, U, hex } = d;
    const T_ = PCV.layouts['de-lebenslauf'].T_;
    d.dir = 'ltr';
    const DE = d.formLang();
    const PW = 595.28, PH = 841.89, X0 = mm(25), X1 = mm(20), W = PW - X0 - X1, DC = mm(40);
    const accent = hex(s.accent);
    const BODY = st('serif', 10, INK), BOLD = st('serifSemi', 10.2, INK), SUB = st('serif', 9.6, MUTED), DATE = st('sans', 9, MUTED), HEAD = st('sansSemi', 11, accent);
    const out = d.body;
    d.sect = { size: [PW, PH], margin: { top: mm(20), right: X1, bottom: mm(22), left: X0 }, footerDist: mm(8),
      footer: { parts: ['PAGE', ' / ', 'NUMPAGES'], style: st('sans', 7.5, MUTED), align: 'end' } };
    const lead = (sp) => sp.size * 1.38;
    const PARA = 4; // a paragraph break in free text (the PDF layout's PARA)
    const P = U.parseDate;
    const mmjjjj = (x) => { const p = P(x); return !p ? String(x || '') : p.m ? `${String(p.m).padStart(2, '0')}/${p.y}` : String(p.y); };
    const range = (a, e) => (!a && !e ? '' : a && !e ? `${T_.since} ${mmjjjj(a)}` : !a ? mmjjjj(e) : mmjjjj(a) === mmjjjj(e) ? mmjjjj(a) : `${mmjjjj(a)} – ${mmjjjj(e)}`);
    const dmy = (x) => { const p = P(x); return !p ? String(x || '') : [p.d && String(p.d).padStart(2, '0'), p.m && String(p.m).padStart(2, '0'), p.y].filter(Boolean).join('.'); };
    const cmp = (a, c) => { const p = P(a), q = P(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0) || (p.d || 0) - (q.d || 0); };
    const newest = (list, k1, k2) => (list || []).slice().sort((a, c) => cmp(c[k2] || '9999', a[k2] || '9999') || cmp(c[k1], a[k1]));
    const numId = d.bulletList({ char: '–', color: accent, face: 'serif', size: 10, indent: DC + 11, hanging: 11 });
    /** Content lines: { text, style, heading } → paragraphs in the content column; the first carries the date (or label)
     *  in the date column before a tab. */
    const entry = (left, rows, o = {}) => {
      rows = rows.filter((r) => r && (r.text || r.bullet));
      if (!rows.length) rows = [{ text: '', style: BODY }];
      const paras = [];
      rows.forEach((r, i) => {
        const afterText = r.bullet && i && rows[i - 1].para; // a list after a text: parted as paragraphs are (PARA)
        const lines = r.bullet ? [r.text] : String(r.text).replace(/\r\n?/g, '\n').split('\n');
        while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
        lines.forEach((t, j) => {
          // a blank line: an empty paragraph PARA high (as the PDF; extractors still see the break); several count as one
          if (j && !t.trim()) { if (lines[j - 1].trim()) paras.push(d.blank(PARA)); return; }
          const first = !i && !j, spans = [Object.assign({ text: t }, r.style)];
          if (r.bullet) { paras.push(d.p(spans, Object.assign({ list: { numId }, ind: { start: DC + 11, hanging: 11 }, line: lead(r.style) }, afterText && r === rows.find((x) => x.bullet) ? { before: PARA } : {}))); return; }
          // the date column keeps its place (left-to-right paragraph) where it holds something
          paras.push(d.p(first ? [Object.assign({ text: left || '', lang: o.label ? DE : undefined }, DATE), { tab: true }, ...spans] : spans,
            Object.assign({ ind: first ? { start: DC, hanging: DC } : { start: DC }, tabs: first ? [{ type: 'start', pos: DC }] : null, line: lead(r.style), keepNext: first && rows.length + lines.length > 2, heading: first && r.heading ? 3 : 0 }, first ? { bidi: false } : {}, r.heading && j === lines.length - 1 && i < rows.length - 1 ? { after: 2 } : {}))); // (2 pt under a title: the PDF's TITLE_PAD)
        });
      });
      return paras;
    };
    const heading = (t) => d.p([Object.assign({ text: t, lang: DE }, HEAD)], { heading: 2, before: 16, after: 5, exact: 14.3, keepNext: true, border: { bottom: { width: 0.5, color: RULE, space: 3 } } });
    const section = (key, entries) => {
      entries = entries.filter((e) => e && e.length);
      if (!entries.length || (s.hidden || []).includes(key)) return;
      out.push(heading(T_[key]));
      entries.forEach((e, i) => { if (i) e[0] = d.before(e[0], 7); out.push(...e); });
    };
    const R = (text, style = BODY, heading) => ({ text, style, heading });
    const Text = (text) => ({ text, style: BODY, para: true }); // a text of the entry (a list after it keeps a paragraph's distance)
    const bullets = (items) => (items || []).map((t) => ({ text: t, style: BODY, bullet: true }));

    /* Title and photo */
    let photo = null;
    if (b.image && s.showPhoto !== false) {
      try { photo = await d.image(b.image); } catch (e) { d.warnings.push({ message: 'The photo could not be loaded (it must be a data URL or a CORS-enabled image URL).', path: 'basics.image' }); }
    }
    const top = out.length; // (with a photo, the title and the personal data go beside it: see below)
    out.push(d.p([Object.assign({ text: T_.title, lang: DE }, st('serifLight', 24, INK))], { heading: 1, line: 33, after: 7 }));

    /* Persönliche Daten (label column, then the value) */
    const loc = b.location || {};
    const addr = [...U.lines(loc.address), [loc.postalCode, loc.city].filter((v) => v && !String(loc.address || '').includes(v)).join(' '), loc.countryCode && loc.countryCode !== 'DE' ? U.displayName('region', loc.countryCode, 'de') : ''].filter(Boolean).join('\n');
    const nat = (b.nationalities || []).map((c) => (/^[A-Za-z]{2}$/.test(c) ? U.displayName('region', c.toUpperCase(), 'de') || c : c)).join(', ');
    const pe = (label, text, style = BODY) => (text ? entry(label, [R(text, style)], { label: true }) : null);
    section('personal', [pe(T_.name, M.displayName(b), BOLD), pe(T_.address, addr), pe(T_.phone, b.phone && '‎' + b.phone, U.telStyle(BODY, b.phone)), pe(T_.email, b.email), pe(T_.web, b.url && d.bare(b.url)),
      pe(T_.born, b.birthDate && dmy(b.birthDate)), pe(T_.nationality, nat)]);
    if (photo) { // a borderless table: the title and the personal data, then the photo (an inline picture)
      const r = photo.h / photo.w, h = Math.min(mm(35) * r, mm(45)), w = h / r;
      const text = out.splice(top);
      out.push(d.table({ cols: [W - mm(41), mm(41)], rows: [{ cells: [{ content: text }, { content: d.p([], { align: 'end', bidi: false }).replace('</w:p>', d.picture(photo, w, h, { alt: d.photoAlt }) + '</w:p>') }] }] }));
    }
    if (b.summary) section('summary', [d.lines(b.summary, BODY, { line: lead(BODY), blank: PARA })]);

    section('work', newest(m.work, 'startDate', 'endDate').map((w) => entry(range(w.startDate, w.endDate), [
      R(w.position || w.name || '', BOLD, true), R([w.position ? w.name : '', w.department, w.location].filter(Boolean).join(', '), SUB), Text(w.summary), ...bullets(w.highlights)])));
    section('education', newest(m.education, 'startDate', 'endDate').map((e) => {
      const st2 = e.status === 'expected' ? ` (${T_.expected})` : e.status === 'withdrawn' || e.status === 'coursework' ? ` (${T_.withdrawn})` : e.status === 'enrolled' ? ` (${T_.enrolled})` : '';
      const t = ([e.studyType, e.area].filter(Boolean).join(' ') || e.institution || (e.summary ? '' : (e.courses || []).length ? T_.courses : '')) + st2;
      return entry(range(e.startDate, e.endDate), [R(t, BOLD, true), R([t.startsWith(e.institution || '\u0000') ? '' : e.institution, e.location].filter(Boolean).join(', '), SUB),
        R([e.score && `${T_.grade}: ${e.score}`, (e.courses || []).join(', ')].filter(Boolean).join(' · ')), R(e.summary)]);
    }));
    section('certificates', newest(m.certificates, 'date', 'date').map((c) => entry(c.date ? mmjjjj(c.date) : '', [R(c.name || ''), R([c.issuer, c.number].filter(Boolean).join(', '), SUB)])));
    const langs = (m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      const lvl = l.native ? T_.native : dims.length ? `${[...new Set(dims)].join('/')} (${T_.cefr})` : l.fluency;
      return [l.language || l.code, lvl].filter(Boolean).join(' – ');
    });
    section('skills', [langs.length ? entry(T_.languages, [R(langs.join('\n'))], { label: true }) : null,
      ...U.skillRuns(m.skills).flatMap((r) => (r.plain ? [entry('', [R(r.items.map((k) => k.name).join(' · '))])]
        : r.items.map((k) => entry(k.name || '', [R([k.level, (k.keywords || []).join(', ')].filter(Boolean).join(' – ') || ' ')]))))]);
    section('projects', newest(m.projects, 'startDate', 'endDate').map((p) => entry(range(p.startDate, p.endDate), [R(p.name || '', BOLD, true), R([(p.roles || []).join(', '), p.entity].filter(Boolean).join(', '), SUB), Text(p.description), ...bullets(p.highlights)])));
    section('volunteer', newest(m.volunteer, 'startDate', 'endDate').map((v) => entry(range(v.startDate, v.endDate), [R(v.position || v.organization || '', BOLD, true), R(v.position ? v.organization : '', SUB), Text(v.summary), ...bullets(v.highlights)])));
    section('awards', newest(m.awards, 'date', 'date').map((a) => entry(a.date ? mmjjjj(a.date) : '', [R(a.title || ''), R(a.awarder, SUB)])));
    section('publications', newest(m.publications, 'releaseDate', 'releaseDate').map((p) => entry(p.releaseDate ? mmjjjj(p.releaseDate) : '', [R(p.name || ''), R([p.publisher, p.url && d.bare(p.url)].filter(Boolean).join(', '), SUB)])));
    section('interests', [(m.interests || []).length ? d.lines(m.interests.map((i) => [i.name, (i.keywords || []).join(', ')].filter(Boolean).join(': ')).join(' · '), BODY, { line: lead(BODY) }) : null]);
    section('references', (m.references || []).map((r) => [...d.lines(r.name, BOLD, { line: lead(BOLD), keepNext: true }), ...d.lines(r.reference, BODY, { line: lead(BODY), blank: PARA })]));

    /* Ort, Datum, Unterschrift (optional) */
    if (s.signature !== false) {
      const now = new Date(), dd = P(s.documentDate) && P(s.documentDate).d ? s.documentDate : `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      const place = [s.signaturePlace, dmy(dd)].filter(Boolean).join(', ');
      const rule = { width: 0.5, color: MUTED };
      const cell = (spans, o = {}) => ({ content: d.p(spans, { exact: 14, bidi: false }), borders: o.rule ? { bottom: rule } : null, valign: 'bottom' });
      out.push(d.p([], { exact: 28 })); // the gap above
      out.push(d.table({ cols: [mm(70), W - mm(140), mm(70)], rows: [
        { cells: [cell([Object.assign({ text: place }, BODY)], { rule: true }), cell([]), cell([], { rule: true })], height: 20 },
        { cells: [cell([Object.assign({ text: T_.placeDate, lang: DE }, DATE)]), cell([]), cell([Object.assign({ text: `${T_.signature} (${M.displayName(b)})`, lang: DE }, DATE)])] },
      ] }));
    }
    out.push(d.note(st('sans', 6.8, MUTED), { before: 14 }));
  }
  PCV.docxLayouts = PCV.docxLayouts || {};
  PCV.docxLayouts['de-lebenslauf'] = { id: 'de-lebenslauf', render };
})();
