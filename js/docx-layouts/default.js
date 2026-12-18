/* Default layout as a Word document (mirrors js/layouts/default.js): the same page, margins, faces, sizes and colours;
 * a section's heading is a Heading 2 paragraph in the heading column, its content indented to the content column (no
 * table, no frame: every text extractor reads it in order); an entry's dates follow its title on its line (as a
 * skill's level does), in the flow: never apart at the far edge, where readers that guess the order from the page misplace
 * them.
 * Mirrors for right-to-left text (bidi paragraphs: indents and tabs start at the right). */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(d) {
    const { m, b, s, L, locale, dir, INK, MUTED, RULE, hex, href, bare, trackable, st, P, U, M, PCV: { codes } } = d;
    const [PW, PH] = d.PAPER[s.paper] || d.PAPER.A4;
    const MX = 54, MT = 52, MB = 58, GUT = 92, GAP = 16, CI = GUT + GAP; // CI: where the content column starts
    const FULL = PW - 2 * MX, CW = FULL - CI;
    const accent = hex(s.accent);
    const BODY = st('serif', 9.4, INK), SUB = st('serifItalic', 9.4, MUTED), META = st('sans', 8.2, MUTED), TITLE = st('serifSemi', 10.2, INK);
    const lead = (size, k = 1.38) => size * k;
    const PARA_GAP = 3.7, ENTRY_GAP = 7.7, HEAD_GAP = 2.2; // the PDF layout's gaps between line boxes (8, 12 and 6.5 pt from descenders to capitals)
    const out = d.body;
    // (the name's line is taller in a word processor than the PDF's 1.15 lead: its natural height, so the page starts 4.5 pt higher)
    d.sect = { size: [PW, PH], margin: { top: MT - 4.5, right: MX, bottom: MB, left: MX }, footerDist: 30,
      footer: { parts: [`${L.page} `, 'PAGE', ' / ', 'NUMPAGES'], style: Object.assign(st('sans', 7, MUTED), { lang: d.labelLang('page') }), align: 'end', rule: { width: 0.4, color: RULE, space: 4 } } };

    /* Header: name, other name, headline, contact; the photo floats at the end of the margin beside them */
    let photo = null;
    if (b.image && s.showPhoto !== false) {
      try { photo = await d.image(b.image); } catch (e) { d.warnings.push({ message: 'The photo could not be loaded (it must be a data URL or a CORS-enabled image URL).', path: 'basics.image' }); }
    }
    const PHOTO_W = 66, headW = FULL - (photo ? PHOTO_W + 16 : 0);
    let ph = 0, pw = 0;
    if (photo) { const ratio = photo.h / photo.w; ph = Math.min(PHOTO_W * ratio, 88); pw = ph / ratio; }
    const head = (spans, o) => d.p(spans, Object.assign({ bidi: dir === 'rtl' }, o));
    const nameText = M.displayName(b);
    const headParas = [];
    if (nameText) headParas.push(head(P(nameText, st('serifLight', 25, INK)), { heading: 1, line: lead(25, 1.15) }));
    if (b.altName) headParas.push(head(P(b.altName, st('serif', 11, MUTED)), { line: lead(11) }));
    if (b.label || b.pronouns) {
      const spans = [];
      if (b.label) spans.push(Object.assign({ text: b.label }, st('sansSemi', 9, accent, trackable(b.label) ? { tracking: 1.1, upper: true } : {})));
      if (b.pronouns) spans.push(Object.assign({ text: (b.label ? '   ' : '') + '(' + b.pronouns + ')' }, st('sans', 8.6, MUTED)));
      headParas.push(head(spans, { before: 2, line: lead(9) }));
    }
    const contact = [], LRM = '‎';
    if (b.email) contact.push({ text: LRM + b.email + LRM, link: 'mailto:' + b.email });
    if (b.phone) contact.push({ text: LRM + b.phone + LRM, link: U.telHref(b.phone) });
    const loc = M.locationText(b.location, locale);
    if (loc) contact.push({ text: loc });
    if (b.url) contact.push({ text: LRM + bare(b.url) + LRM, link: href(b.url) });
    (b.profiles || []).forEach((p) => { const t = [p.network, p.username].filter(Boolean).join(': ') || bare(p.url); if (t) contact.push({ text: t, link: href(p.url) }); });
    if (contact.length) {
      const spans = [];
      contact.forEach((c, i) => { if (i) spans.push(Object.assign({ text: '  ·  ' }, st('sans', 8.4, RULE.map((v) => v * 0.8)))); spans.push(Object.assign({ text: c.text, link: c.link || undefined }, st('sans', 8.4, MUTED))); });
      headParas.push(head(spans, { before: 4, line: lead(8.4, 1.5) }));
    }
    if (photo) { // the photo beside the header: a borderless table (an inline picture, no floating object)
      const text = { content: headParas.length ? headParas : null }, pic = { content: d.p([], { align: dir === 'rtl' ? 'start' : 'end', bidi: false }).replace('</w:p>', d.picture(photo, pw, ph, { alt: d.photoAlt }) + '</w:p>') };
      // (right-to-left: the first cell, the text, on the right: bidiVisual, which Word and LibreOffice both follow)
      out.push(d.table({ cols: [headW, PHOTO_W + 16], bidi: dir === 'rtl', rows: [{ cells: [text, pic] }] }));
    } else out.push(...headParas);
    // the rule under the header: the first section's top border
    let ruleBefore = 9, rule = { width: 0.8, color: accent, space: 11 };

    /* Sections */
    const rich = (text, style) => {
      const o = [];
      U.paragraphs(text).forEach((p) => {
        const ls = p.split('\n').map((l) => l.replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 '));
        if (/^\s*([-–—_*=~·•])(\s*\1){2,}\s*$/.test(p)) o.push({ sep: true });
        else if (ls.every((l) => /^\s*[-•*]\s+/.test(l))) ls.forEach((l) => o.push({ bullet: true, spans: P(l.replace(/^\s*[-•*]\s+/, ''), style) }));
        else o.push({ spans: P(ls.join(' '), style) });
      });
      return o;
    };
    const numId = d.bulletList({ char: '–', color: accent, face: 'serif', size: 9.4, indent: CI + 10, hanging: 10 });
    const range = (a, e) => U.fmtRange(a, e, locale, L);
    const SEP = U.listSep(locale);
    const subline = (...parts) => { const p = parts.filter(Boolean); return p.length ? P(p.join('  ·  '), SUB) : null; };
    const list = (items) => (items || []).map((h) => ({ bullet: true, spans: P(h, BODY) }));
    const inline = (names) => names.filter(Boolean).flatMap((n, i) => [...(i ? [Object.assign({ text: '  ·  ' }, st('serif', 9.4, accent))] : []), Object.assign({ text: n }, st('serif', 9.4, INK))]);

    /** Whether the dates fit after the title on its last line (as the PDF sets it), with room to spare for a word
     *  processor's own metrics and line breaking: when they do not, they start the next line (a line break), so they
     *  are never cut between two lines. */
    const afterTitle = (title, dates, width) => {
      const lines = d.breakLines(title.map((x) => x.text).join(''), title[0], width);
      return d.measure([Object.assign({}, title[0], { text: lines[lines.length - 1] || '' })]) + d.measure([dates]) <= width * 0.92 - 6;
    };

    const order = s.order.filter((k) => !(s.hidden || []).includes(k));
    for (const key of order) {
      const items = key === 'summary' ? (b.summary ? [b.summary] : []) : m[key] || [];
      if (!items.length) continue;
      const heading = L[key] || key;
      const hs = Object.assign({ text: heading, lang: d.labelLang(key) }, st('sansSemi', 7.6, accent, trackable(heading) ? { tracking: 1.15, upper: true } : {}));
      const entries = [];
      const entry = (e) => entries.push(e);
      switch (key) {
        case 'summary': entry({ body: rich(b.summary, BODY) }); break;
        case 'work': case 'volunteer': items.forEach((w) => {
          const org = key === 'work' ? w.name : w.organization;
          entry({ title: P(w.position || org || '', TITLE), dates: range(w.startDate, w.endDate), sub: subline(w.position ? org : '', w.location), body: [...rich(w.summary || w.description, BODY), ...list(w.highlights)] });
        }); break;
        case 'education': items.forEach((e) => {
          let title = [e.studyType, e.area].filter(Boolean).join(SEP) || e.institution || '', summary = e.summary || '';
          const first = U.paragraphs(summary)[0] || '';
          if (!title && first && first.length <= 90 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]|\d{1,2}[.)])\s/.test(first)) { title = first; summary = U.paragraphs(summary).slice(1).join('\n\n'); }
          const coursesOnly = !title && (e.courses || []).length;
          if (coursesOnly) title = L.courses;
          const metaB = [e.score && `${L.grade}: ${e.score}`, (e.courses || []).length && (coursesOnly ? e.courses.join(SEP) : `${L.courses}: ${e.courses.join(SEP)}`)].filter(Boolean).map((t) => ({ spans: P(t, coursesOnly ? BODY : META) }));
          entry({ title: P(title, TITLE), dates: range(e.startDate, e.endDate), sub: subline(title === e.institution ? '' : e.institution), body: [...rich(summary, BODY), ...metaB] });
        }); break;
        case 'projects': items.forEach((p) => entry({ title: P(p.name || '', TITLE), dates: range(p.startDate, p.endDate), sub: subline((p.roles || []).join(SEP), p.entity), body: [...rich(p.description, BODY), ...list(p.highlights), ...((p.keywords || []).length ? [{ spans: P(p.keywords.join('  ·  '), META) }] : []), ...(p.url ? [{ spans: [Object.assign({ text: bare(p.url), link: href(p.url) }, META)] }] : [])] })); break;
        case 'certificates': items.forEach((c) => entry({ title: P(c.name || '', TITLE), dates: c.date ? U.fmtDate(c.date, locale) : '', sub: subline(c.issuer), body: c.url ? [{ spans: [Object.assign({ text: bare(c.url), link: href(c.url) }, META)] }] : [] })); break;
        case 'awards': items.forEach((a) => entry({ title: P(a.title || '', TITLE), dates: a.date ? U.fmtDate(a.date, locale) : '', sub: subline(a.awarder), body: rich(a.summary, BODY) })); break;
        case 'publications': items.forEach((p) => entry({ title: P(p.name || '', TITLE), dates: p.releaseDate ? U.fmtDate(p.releaseDate, locale) : '', sub: subline(p.publisher), body: [...rich(p.summary, BODY), ...(p.url ? [{ spans: [Object.assign({ text: bare(p.url), link: href(p.url) }, META)] }] : [])] })); break;
        case 'skills': case 'interests': U.skillRuns(items).forEach((run) => {
          if (run.plain) { entry({ body: [{ spans: inline(run.items.map((k) => k.name)) }] }); return; }
          run.items.forEach((k) => entry({ plainHead: true, title: [Object.assign({ text: k.name || '' }, st('serifSemi', 9.6, INK)), ...(k.level ? [Object.assign({ text: '   ' + k.level }, META)] : [])], body: (k.keywords || []).length ? [{ spans: P(k.keywords.join('  ·  '), st('serif', 9.2, MUTED)) }] : [] }));
        }); break;
        case 'languages': items.forEach((l) => {
          const lvl = l.native ? L.native : l.fluency;
          const dims = codes.CEFR_DIMS.filter(([k2]) => l.cefr && l.cefr[k2]).map(([k2]) => `${L[k2]} ${l.cefr[k2]}`);
          entry({ plainHead: true, title: [Object.assign({ text: l.language || l.code || '' }, st('serifSemi', 9.6, INK)), ...(lvl ? [Object.assign({ text: '   ' + lvl }, META)] : [])], body: dims.length ? [{ spans: P(dims.join('  ·  '), st('sans', 7.9, MUTED)) }] : [] });
        }); break;
        case 'references': items.forEach((r) => entry({ body: [...rich(r.reference, st('serifItalic', 9.4, INK)), { spans: P('— ' + (r.name || ''), META) }] })); break;
        default: break;
      }
      // The heading: a Heading 2 paragraph of its own, at the heading column's place (its rule spans the page) (the PDF sets it beside the first line; a
      // paragraph of its own is what navigation panes, converters and résumé parsers recognise as a section title). Its rule
      // sits where the PDF's does: about 8 pt under the descenders of the text above and 11 pt over the capitals below
      // (the heading's here), its line no taller than the font's own, so the heading stays close to the content it names. (A frame beside
      // the first line, as the PDF sets it, is lost in LibreOffice's text export and drawn after the page's text in its
      // PDFs; Google Docs has no frames.)
      out.push(d.p([hs], { heading: 2, keepNext: true, line: lead(7.6, 1.3), bidi: dir === 'rtl', before: ruleBefore, border: { top: rule } }));
      ruleBefore = 6.5; rule = { width: 0.4, color: RULE, space: 8 };
      entries.forEach((e, ei) => {
        const paras = [];
        const dateSpans = !e.dates ? [] : !(e.title || []).some((x) => x.text) ? [Object.assign({ text: e.dates }, META)]
          : afterTitle(e.title.filter((x) => x.text), Object.assign({ text: '   ' + e.dates }, META), CW) ? [Object.assign({ text: '   ' + e.dates }, META)] : [{ br: true }, Object.assign({ text: e.dates }, META)];
        if ((e.title && e.title.some((x) => x.text)) || e.dates) {
          const titleSpans = (e.title || []).filter((x) => x.text);
          const size = Math.max(...titleSpans.map((x) => x.size), 9);
          paras.push({ spans: [...titleSpans, ...dateSpans], o: { heading: e.plainHead ? 0 : 3, ind: { start: CI }, keepNext: true, keepLines: true, line: lead(size) } });
        }
        if (e.sub) paras.push({ spans: e.sub, o: { ind: { start: CI }, keepNext: !!e.body.length, line: lead(9.4) } });
        let bodyFirst = true, prev = null;
        (e.body || []).forEach((bl) => {
          if (bl.sep) { if (paras.length) paras[paras.length - 1].o.after = (paras[paras.length - 1].o.after || 0) + 7; return; }
          // (as the PDF: HEAD_GAP under the entry's head; PARA_GAP between paragraphs, and around a list as a whole, not between its items)
          const before = bodyFirst && paras.length ? HEAD_GAP : prev && !(bl.bullet && prev.bullet) ? PARA_GAP : 0;
          bodyFirst = false; prev = bl;
          const size = Math.max(...bl.spans.map((x) => x.size || 9.4));
          if (bl.bullet) paras.push({ spans: bl.spans, o: { list: { numId }, ind: { start: CI + 10, hanging: 10 }, before, line: lead(size) } });
          else paras.push({ spans: bl.spans, o: { ind: { start: CI }, before, line: lead(size) } });
        });
        if (!paras.length) return;
        const last = paras[paras.length - 1], next = entries[ei + 1];
        // (between entries: as the PDF, from the descenders to the capitals; a word processor sets an entry title's line
        // about 1 pt lower in its box than the PDF, and leaves less under a small sans line: measured in LibreOffice)
        const fix = next ? (next.title && !next.plainHead && next.title.some((x) => x.text) ? -0.75 : 0) + (Math.max(...last.spans.map((x) => x.size || 0)) < 9 ? 0.5 : 0) : 0;
        last.o.after = (last.o.after || 0) + (next ? ENTRY_GAP + fix : 2);
        paras.forEach((x) => out.push(d.p(x.spans, Object.assign({ bidi: dir === 'rtl' }, x.o))));
      });
    }
    /* The machine-readable note, after the last section */
    out.push(d.note(st('sans', 6.8, MUTED), { before: 14 }));
  }
  PCV.docxLayouts = PCV.docxLayouts || {};
  PCV.docxLayouts.default = { id: 'default', render };
})();
