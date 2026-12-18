/* Tabellarischer Lebenslauf (Germany). No official form; follows the Bundesagentur für Arbeit's guidance and common practice:
 * A4, a 40 mm date column (MM/JJJJ – MM/JJJJ, "seit MM/JJJJ" for ongoing), newest first, optional photo top right, and an
 * optional closing line "Ort, Datum" with a signature line (meta.polyglotcv.signature, signaturePlace). The place is never
 * taken from the address. Birth date and nationality are printed only if you entered them (both voluntary). */
(function () {
  'use strict';
  const PCV = window.PCV;
  const T_ = {
    title: 'Lebenslauf', personal: 'Persönliche Daten', name: 'Name', address: 'Anschrift', phone: 'Telefon', email: 'E-Mail', web: 'Website', born: 'Geburtsdatum',
    nationality: 'Staatsangehörigkeit', summary: 'Profil', work: 'Berufserfahrung', education: 'Ausbildung', certificates: 'Weiterbildungen und Zertifikate',
    skills: 'Kenntnisse', languages: 'Sprachen', native: 'Muttersprache', projects: 'Projekte', volunteer: 'Ehrenamt', awards: 'Auszeichnungen',
    publications: 'Veröffentlichungen', interests: 'Interessen', references: 'Referenzen', since: 'seit', grade: 'Note', courses: 'Kurse', expected: 'voraussichtlich',
    withdrawn: 'ohne Abschluss', enrolled: 'laufend', placeDate: 'Ort, Datum', signature: 'Unterschrift', cefr: 'GER',
  };
  const texts = () => Object.values(T_);

  async function render(ctx) {
    const { T, doc, m, b, s, warnings, INK, MUTED, RULE, mm, st, M, U, hex, loadImage, tag } = ctx;
    // Structure: H1 "Lebenslauf", Figure (photo); Persönliche Daten a Table (TH label, TD value per row); every other
    // section a Sect (H2) with a Div per entry (P date, H3 title, P details, L of bullets); page numbers are artifacts.
    // The layout's own words are German (Lang de when the CV's language differs).
    const DE = { lang: tag.form() };
    const PW = 595.28, PH = 841.89, x0 = mm(25), x1 = PW - mm(20), DC = mm(40);
    const accent = hex(s.accent);
    const BODY = st('serif', 10, INK), BOLD = st('serifSemi', 10.2, INK), SUB = st('serif', 9.6, MUTED), DATE = st('sans', 9, MUTED), HEAD = st('sansSemi', 11, accent);
    const dateBox = { x0, x1: x0 + DC - 6 }, cbox = { x0: x0 + DC, x1 }; // content column starts at 40 mm
    const CW = cbox.x1 - cbox.x0;
    const f = ctx.flow({ size: [PW, PH], top: mm(20), bottom: mm(22) });
    const PARA = 4; // a blank line in free text: a paragraph break of this many points (a whole empty line would part paragraphs more than entries)
    const lay = (text, style, w = CW, lead = 1.38) => ctx.textBox(null, text, { x0: 0, x1: w, top: 0 }, { style, lead, draw: false, blank: PARA }).lines;
    const auto = (l) => ctx.alignFor(l);
    const rowsOf = (text, style, box = cbox, lead, type = 'P') => (text ? tag.rows(tag.node(type), lay(text, style, box.x1 - box.x0, lead).map((l) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, box, auto(l)) }))) : []);
    const P = U.parseDate;
    const mmjjjj = (d) => { const p = P(d); return !p ? String(d || '') : p.m ? `${String(p.m).padStart(2, '0')}/${p.y}` : String(p.y); };
    const range = (a, e) => (!a && !e ? '' : a && !e ? `${T_.since} ${mmjjjj(a)}` : !a ? mmjjjj(e) : mmjjjj(a) === mmjjjj(e) ? mmjjjj(a) : `${mmjjjj(a)} – ${mmjjjj(e)}`);
    const dmy = (d) => { const p = P(d); return !p ? String(d || '') : [p.d && String(p.d).padStart(2, '0'), p.m && String(p.m).padStart(2, '0'), p.y].filter(Boolean).join('.'); };
    const cmp = (a, c) => { const p = P(a), q = P(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0) || (p.d || 0) - (q.d || 0); };
    const newest = (list, k1, k2) => (list || []).slice().sort((a, c) => cmp(c[k2] || '9999', a[k2] || '9999') || cmp(c[k1], a[k1]));
    const bullets = (items) => tag.rows(tag.node('L', { A: { O: 'List', ListNumbering: 'None' } }), (items || []).flatMap((it) => {
      const li = tag.node('LI'), lbody = tag.node('LBody');
      return lay(it, BODY, CW - 11).map((l, i) => ({ h: l.height, draw: (pg, top) => tag.into(li, () => {
        const r = l.dir === 'rtl'; // right-to-left items: dash on the right
        if (!i) tag.el('Lbl', null, () => ctx.textBox(pg, '–', r ? { x0: cbox.x1 - 9, x1: cbox.x1, top } : { x0: cbox.x0, x1: cbox.x0 + 10, top }, { style: st('serif', 10, accent) }));
        tag.into(lbody, () => ctx.drawLines(pg, [l], top, r ? { x0: cbox.x0, x1: cbox.x1 - 11 } : { x0: cbox.x0 + 11, x1: cbox.x1 }, auto(l)));
      }) }));
    }));
    /** An entry's title, and TITLE_PAD under it (dropped when nothing follows): with no room between them, a tall font's
     *  boxes (CJK fonts reach 1.16 em above and 0.29 em below the baseline) overlap the line below, and an extractor that
     *  guesses the reading order from the page (pdftotext) no longer sees that line under the title: it reads it after
     *  the next entries. */
    const TITLE_PAD = 2;
    const titleRows = (t) => { const r = rowsOf(t, BOLD, cbox, undefined, 'H3'); return r.length ? [...r, { h: TITLE_PAD, pad: true, keepNext: true, draw() {} }] : r; };
    /** Text, then a list: parted as paragraphs are (PARA). */
    const thenList = (text, list) => [...text, ...(text.length && list.length ? [{ h: PARA, keepNext: true, draw() {} }] : []), ...list];
    /** One table row: date (or label) in the left column beside the first rows of the content. As a table row (o.row:
     *  TR with a TH for the label, TD for the content) or an entry (Div: P date, then the content). */
    const entry = (left, rows, o = {}) => {
      if (rows.length && rows[rows.length - 1].pad) rows = rows.slice(0, -1);
      if (!rows.length) rows = [{ h: 14, draw() {} }];
      const dl = left ? lay(left, DATE, DC - 8, 1.38) : [];
      const dh = dl.reduce((a, l) => a + l.height, 0), first = rows[0];
      const box = o.row ? tag.node('TR') : tag.node('Div'), cell = o.row ? tag.node('TD') : null;
      const content = (r) => (cell ? Object.assign({}, r, { draw: (pg, top, atTop) => tag.into(cell, () => r.draw(pg, top, atTop)) }) : r);
      const lead = { h: first.h, keepNext: rows.length > 1, draw: (pg, top, atTop) => {
        tag.el(o.row ? 'TH' : 'P', o.row ? Object.assign({ A: { O: 'Table', Scope: 'Row' } }, DE) : null, () => ctx.drawLines(pg, dl, top - (first.h - (dl[0] ? dl[0].height : 0)) / 2 + 0.6, dateBox, 'start'));
        content(first).draw(pg, top, atTop);
      } };
      const out = [lead, ...rows.slice(1).map(content)];
      const rest = dh - out.reduce((a, r) => a + r.h, 0);
      if (rest > 0) out.push({ h: rest, draw() {} });
      if (out.length > 1) out[1].keepNext = out.length > 2;
      return tag.rows(box, out);
    };
    /** Consecutive skills split into runs: names alone (no level, no keywords) and the others; order kept. */
    let ruleEnd = x1; // shortened beside the photo
    const heading = (t) => ({ h: 26, keepNext: true, draw: (pg, top) => {
      tag.el('H2', DE, () => ctx.textBox(pg, t, { x0, x1, top: top - 4 }, { style: HEAD, lead: 1.3 }));
      ctx.line(pg, x0, top - 21, pg === ctx.pages[0] ? ruleEnd : x1, top - 21, { width: 0.5, color: RULE });
    } });
    const section = (key, entries, o = {}) => {
      entries = entries.filter((e) => e && e.length);
      if (!entries.length || (s.hidden || []).includes(key)) return;
      const body = [];
      entries.forEach((e, i) => { if (i) body.push({ h: 7, draw() {} }); body.push(...e); });
      f.gap(12); f.rows(tag.rows(tag.node('Sect'), [heading(T_[key]), ...(o.table ? tag.rows(tag.node('Table'), body) : body)]));
    };

    /* Title and photo */
    f.newPage();
    let photo = null;
    if (b.image && s.showPhoto !== false) {
      try { const im = await loadImage(b.image); photo = im.type === 'png' ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes); }
      catch (e) { warnings.push({ message: 'The photo could not be loaded (it must be a data URL or a CORS-enabled image URL).', path: 'basics.image' }); }
    }
    const top0 = f.y;
    f.rows([{ h: 40, draw: (pg, top) => tag.el('H1', DE, () => ctx.textBox(pg, T_.title, { x0, x1, top }, { style: st('serifLight', 24, INK), lead: 1.2 })) }]);

    /* Persönliche Daten */
    const loc = b.location || {};
    const addr = [...U.lines(loc.address), [loc.postalCode, loc.city].filter((v) => v && !String(loc.address || '').includes(v)).join(' '), loc.countryCode && loc.countryCode !== 'DE' ? U.displayName('region', loc.countryCode, 'de') : ''].filter(Boolean).join('\n');
    const nat = (b.nationalities || []).map((c) => (/^[A-Za-z]{2}$/.test(c) ? U.displayName('region', c.toUpperCase(), 'de') || c : c)).join(', ');
    const photoW = photo ? mm(35) : 0;
    const pbox = { x0: cbox.x0, x1: cbox.x1 - (photo ? photoW + mm(6) : 0) };
    if (photo) ruleEnd = pbox.x1;
    const pe = (label, text, style = BODY) => (text ? entry(label, rowsOf(text, style, pbox), { row: true }) : null);
    section('personal', [pe(T_.name, M.displayName(b), BOLD), pe(T_.address, addr), pe(T_.phone, b.phone && '‎' + b.phone, U.telStyle(BODY, b.phone)), pe(T_.email, b.email), pe(T_.web, b.url && ctx.bare(b.url)),
      pe(T_.born, b.birthDate && dmy(b.birthDate)), pe(T_.nationality, nat)], { table: true });
    if (photo) {
      const pg = ctx.pages[0], r = photo.height / photo.width, w = photoW, h = Math.min(w * r, mm(45));
      ctx.figure(pg, photo, { x: x1 - h / r, y: top0 - h, width: h / r, height: h }, ctx.photoAlt);
    }
    ruleEnd = x1;
    if (b.summary) section('summary', [rowsOf(b.summary, BODY)]);

    section('work', newest(m.work, 'startDate', 'endDate').map((w) => entry(range(w.startDate, w.endDate), [
      ...titleRows(w.position || w.name || ''), ...rowsOf([w.position ? w.name : '', w.department, w.location].filter(Boolean).join(', '), SUB),
      ...thenList(rowsOf(w.summary, BODY), bullets(w.highlights))])));
    section('education', newest(m.education, 'startDate', 'endDate').map((e) => {
      const st2 = e.status === 'expected' ? ` (${T_.expected})` : e.status === 'withdrawn' || e.status === 'coursework' ? ` (${T_.withdrawn})` : e.status === 'enrolled' ? ` (${T_.enrolled})` : '';
      const title = ([e.studyType, e.area].filter(Boolean).join(' ') || e.institution || (e.summary ? '' : (e.courses || []).length ? T_.courses : '')) + st2; // courses alone: "Kurse"
      return entry(range(e.startDate, e.endDate), [...titleRows(title), ...rowsOf([title.startsWith(e.institution || '\u0000') ? '' : e.institution, e.location].filter(Boolean).join(', '), SUB),
        ...rowsOf([e.score && `${T_.grade}: ${e.score}`, (e.courses || []).join(', ')].filter(Boolean).join(' · '), BODY), ...rowsOf(e.summary, BODY)]);
    }));
    section('certificates', newest(m.certificates, 'date', 'date').map((c) => entry(c.date ? mmjjjj(c.date) : '', [...rowsOf(c.name || '', BODY), ...rowsOf([c.issuer, c.number].filter(Boolean).join(', '), SUB)])));
    const langs = (m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      const lvl = l.native ? T_.native : dims.length ? `${[...new Set(dims)].join('/')} (${T_.cefr})` : l.fluency;
      return [l.language || l.code, lvl].filter(Boolean).join(' – ');
    });
    section('skills', [langs.length ? entry(T_.languages, rowsOf(langs.join('\n'), BODY)) : null,
      ...U.skillRuns(m.skills).flatMap((r) => (r.plain ? [entry('', rowsOf(r.items.map((k) => k.name).join(' · '), BODY))] // names alone: one wrapping row
        : r.items.map((k) => entry(k.name || '', rowsOf([k.level, (k.keywords || []).join(', ')].filter(Boolean).join(' – ') || ' ', BODY)))))]);
    section('projects', newest(m.projects, 'startDate', 'endDate').map((p) => entry(range(p.startDate, p.endDate), [...titleRows(p.name || ''), ...rowsOf([(p.roles || []).join(', '), p.entity].filter(Boolean).join(', '), SUB), ...thenList(rowsOf(p.description, BODY), bullets(p.highlights))])));
    section('volunteer', newest(m.volunteer, 'startDate', 'endDate').map((v) => entry(range(v.startDate, v.endDate), [...titleRows(v.position || v.organization || ''), ...rowsOf(v.position ? v.organization : '', SUB), ...thenList(rowsOf(v.summary, BODY), bullets(v.highlights))])));
    section('awards', newest(m.awards, 'date', 'date').map((a) => entry(a.date ? mmjjjj(a.date) : '', [...rowsOf(a.title || '', BODY), ...rowsOf(a.awarder, SUB)])));
    section('publications', newest(m.publications, 'releaseDate', 'releaseDate').map((p) => entry(p.releaseDate ? mmjjjj(p.releaseDate) : '', [...rowsOf(p.name || '', BODY), ...rowsOf([p.publisher, p.url && ctx.bare(p.url)].filter(Boolean).join(', '), SUB)])));
    section('interests', [(m.interests || []).length ? rowsOf(m.interests.map((i) => [i.name, (i.keywords || []).join(', ')].filter(Boolean).join(': ')).join(' · '), BODY) : null]);
    section('references', (m.references || []).map((r) => [...rowsOf(r.name, BOLD, { x0, x1 }), ...rowsOf(r.reference, BODY, { x0, x1 })]));

    /* Ort, Datum, Unterschrift (optional) */
    if (s.signature !== false) {
      const now = new Date(), dd = P(s.documentDate) && P(s.documentDate).d ? s.documentDate : `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      const place = [s.signaturePlace, dmy(dd)].filter(Boolean).join(', ');
      f.gap(28);
      f.rows([{ h: 52, draw: (pg, top) => tag.el('Div', null, () => {
        tag.el('P', null, () => ctx.textBox(pg, place, { x0, x1: x0 + mm(70), top: top - 6 }, { style: BODY }));
        ctx.line(pg, x0, top - 22, x0 + mm(70), top - 22, { width: 0.5, color: MUTED });
        tag.el('P', DE, () => ctx.textBox(pg, T_.placeDate, { x0, x1: x0 + mm(70), top: top - 24 }, { style: DATE }));
        ctx.line(pg, x1 - mm(70), top - 22, x1, top - 22, { width: 0.5, color: MUTED });
        tag.el('P', DE, () => ctx.textBox(pg, `${T_.signature} (${M.displayName(b)})`, { x0: x1 - mm(70), x1, top: top - 24 }, { style: DATE }));
      }) }]);
    }
    f.note({ x0, x1 }, st('sans', 6.8, MUTED), mm(14));
    const n = ctx.pages.length;
    if (n > 1) tag.pagination(() => ctx.pages.forEach((pg, i) => ctx.textBox(pg, `${i + 1} / ${n}`, { x0, x1, top: mm(11) }, { style: st('sans', 7.5, MUTED), align: 'end' })));
    if (n > 2) warnings.push(`Lebenslauf: ${n} pages. The Bundesagentur für Arbeit recommends at most two.`);
  }

  PCV.layouts = PCV.layouts || {};
  PCV.layouts['de-lebenslauf'] = { id: 'de-lebenslauf', label: 'Lebenslauf (Germany)', description: 'Tabellarischer Lebenslauf, A4, optional photo and signature line.', lang: 'de', texts, render, T_ }; // (T_: the form's words, for js/docx-layouts)
})();
