/* Default layout: one-column resume with a heading gutter (mirrors for right-to-left scripts).
 * Rendered by the PDF engine (js/pdf.js), which provides fonts, shaping, metadata, PDF/A and attachments. */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(ctx) {
    const { PDFLib, doc, T, m, b, s, L, locale, dir, warnings, PAPER, INK, MUTED, RULE, hex, href, bare, trackable, loadImage, nf, st, P, U, M, tag } = ctx;
    const RULE_GAP = 8, RULE_AFTER = 11, HEAD_RULE_GAP = 11, HEAD_RULE_AFTER = 14;
    /** Line-box top → cap top of a laid-out line (drawLine puts the baseline 0.8 em below the leading's top half; capitals
     *  are about 0.7 em tall). */
    const CAP = (l) => (l.height - l.size) / 2 + l.size * 0.1;
    const HEADING_CAP = 7.6 * 0.25 + 7.6 * 0.1; // line-box top → cap top of the gutter heading (7.6 pt, lead 1.5)
    /* Vertical rhythm, optically: a gap is laid from the ink above (T.inkBottom, its descenders) to the capitals below, so
     * it looks the same whatever the sizes of the lines around it (a small meta line, a URL, a list item, a title). The
     * gaps below are given as between line boxes of body text (9.4 pt, lead 1.38): PAD is what those boxes add around the
     * ink (1.6 pt under the descenders, 2.7 pt over the capitals). */
    const PAD = 4.3;
    // From the descenders above to the capitals below (the hResume's rhythm too, js/resume-css.js): 8 pt between paragraphs
    // of a text (and around a list, a meta line, a URL, an attribution), 12 pt between entries of every kind, 6.5 pt from
    // an entry's head to its text; section rules 8 pt under the text, 11 pt over the next capitals (RULE_GAP, RULE_AFTER).
    const PARA_GAP = 8 - PAD, ENTRY_GAP = 12 - PAD, HEAD_GAP = 6.5 - PAD;
    const [PW, PH] = PAPER[s.paper] || PAPER.A4;
    const MX = 54, MT = 52, MB = 58, GUT = 92, GAP = 16;
    const KEEP = PH * 0.2; // room left at the foot of a page that may stay empty to keep a block whole
    const accent = hex(s.accent);
    const full = { x0: MX, x1: PW - MX };
    const gutter = dir === 'rtl' ? { x0: PW - MX - GUT, x1: PW - MX } : { x0: MX, x1: MX + GUT };
    const content = dir === 'rtl' ? { x0: MX, x1: PW - MX - GUT - GAP } : { x0: MX + GUT + GAP, x1: PW - MX };
    const CW = content.x1 - content.x0;

    let page = null, y = 0;
    const pages = ctx.pages;
    const newPage = () => { page = ctx.addPage([PW, PH]); y = PH - MT; T.inkBottom = Infinity; };
    const ensure = (h) => { if (!page || y - h < MB) newPage(); };
    const drawLines = (lines, box, align = 'start', keep = false) => {
      if (keep) ensure(lines.reduce((s, l) => s + l.height, 0));
      for (const l of lines) { ensure(l.height); T.drawLine(page, l, y, box, align, dir); y -= l.height; }
    };
    const BODY = st('serif', 9.4, INK), SUB = st('serifItalic', 9.4, MUTED), META = st('sans', 8.2, MUTED);

    newPage();

    /* Header */
    let photo = null;
    if (b.image && s.showPhoto !== false) {
      try { const im = await loadImage(b.image); photo = im.type === 'png' ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes); }
      catch (e) { warnings.push({ message: 'The photo could not be loaded (it must be a data URL or a CORS-enabled image URL).', path: 'basics.image' }); }
    }
    const PHOTO_W = 66;
    const headBox = photo ? (dir === 'rtl' ? { x0: full.x0 + PHOTO_W + 16, x1: full.x1 } : { x0: full.x0, x1: full.x1 - PHOTO_W - 16 }) : full;
    const headTop = y;
    const nameText = M.displayName(b);
    // Structure: H1 name, P (other name, headline, contact), Figure (photo); a Sect per section (H2 heading, a Div per
    // entry: H3 title, P dates, P organisation, P / L body); the end note a P; rules and running footers are artifacts.
    if (nameText) tag.el('H1', null, () => drawLines(T.layout(P(nameText, st('serifLight', 25, INK)), headBox.x1 - headBox.x0, { lead: 1.15, dir }).lines, headBox));
    if (b.altName) tag.el('P', null, () => drawLines(T.layout(P(b.altName, st('serif', 11, MUTED)), headBox.x1 - headBox.x0, { dir }).lines, headBox));
    if (b.label || b.pronouns) {
      y -= 2;
      const spans = [];
      if (b.label) spans.push({ text: b.label, ...st('sansSemi', 9, accent, trackable(b.label) ? { tracking: 1.1, upper: true } : {}) });
      if (b.pronouns) spans.push({ text: (b.label ? '   ' : '') + '(' + b.pronouns + ')', ...st('sans', 8.6, MUTED) });
      tag.el('P', null, () => drawLines(T.layout(spans, headBox.x1 - headBox.x0, { dir }).lines, headBox));
    }
    const contact = [];
    const LRM = '\u200E'; // keep phone numbers, emails and URLs left-to-right inside RTL text
    if (b.email) contact.push({ text: LRM + b.email + LRM, link: 'mailto:' + b.email });
    if (b.phone) contact.push({ text: LRM + b.phone + LRM, link: U.telHref(b.phone) });
    const loc = M.locationText(b.location, locale);
    if (loc) contact.push({ text: loc });
    if (b.url) contact.push({ text: LRM + bare(b.url) + LRM, link: href(b.url) });
    (b.profiles || []).forEach((p) => { const t = [p.network, p.username].filter(Boolean).join(': ') || bare(p.url); if (t) contact.push({ text: t, link: href(p.url) }); });
    if (contact.length) {
      y -= 4;
      const spans = [];
      contact.forEach((c, i) => { if (i) spans.push({ text: '  ·  ', ...st('sans', 8.4, RULE.map((v) => v * 0.8)) }); spans.push({ text: c.text.replace(/ /g, '\u00a0'), link: c.link || undefined, ...st('sans', 8.4, MUTED) }); });
      tag.el('P', null, () => drawLines(T.layout(spans, headBox.x1 - headBox.x0, { dir, lead: 1.5 }).lines, headBox));
    }
    if (photo) {
      const ratio = photo.height / photo.width, h = Math.min(PHOTO_W * ratio, 88);
      const w = h / ratio;
      ctx.figure(page, photo, { x: dir === 'rtl' ? full.x0 : full.x1 - w, y: headTop - h, width: w, height: h }, ctx.photoAlt);
      y = Math.min(y, headTop - h);
      T.inkBottom = Math.min(T.inkBottom, headTop - h);
    }
    // Separators sit at fixed distances from the ink above (lowest descender) and below (cap height of the
    // next heading), so the spacing is the same whatever the content.
    const ruleY = T.inkBottom - HEAD_RULE_GAP;
    page.drawLine({ start: { x: full.x0, y: ruleY }, end: { x: full.x1, y: ruleY }, thickness: 0.8, color: PDFLib.rgb(...accent) });
    y = ruleY - HEAD_RULE_AFTER + HEADING_CAP;

    /* Sections */
    const rich = (text, style) => {
      const out = [];
      U.paragraphs(text).forEach((p) => {
        const ls = p.split('\n').map((l) => l.replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 ')); // runs of spaces print as one
        if (/^\s*([-–—_*=~·•])(\s*\1){2,}\s*$/.test(p)) out.push({ sep: true }); // a "---" line between paragraphs: a break
        else if (ls.every((l) => /^\s*[-•*]\s+/.test(l))) ls.forEach((l) => out.push({ bullet: true, spans: P(l.replace(/^\s*[-•*]\s+/, ''), style) }));
        else out.push({ spans: P(ls.join(' '), style) });
      });
      return out;
    };
    const BULLET_IND = 10;
    const DATE_GAP = T.layout(P('0   0', META), 1e4, { dir }).lines[0].width - T.layout(P('00', META), 1e4, { dir }).lines[0].width; // between a title and its dates on one line: three spaces, as before a skill's level (and in the Word document)
    const SEP_GAP = 7;
    const layoutBody = (blocks) => blocks.map((bl) => (bl.sep ? { sep: true, lay: { lines: [] } } : { bullet: bl.bullet, lay: T.layout(bl.spans, CW - (bl.bullet ? BULLET_IND : 0), { dir }) }));
    const drawBody = (body) => {
      let list = null, gap = 0, prev = null; // consecutive bullets: one list (L > LI > Lbl + LBody)
      body.forEach((bl, bi) => {
        if (bl.sep) { gap += SEP_GAP; return; }
        // paragraphs, and a list as a whole, are parted by PARA_GAP (and a "---" line by SEP_GAP more); list items are not
        if (prev && !(bl.bullet && prev.bullet)) gap += PARA_GAP;
        if (gap && bl.lay.lines.length) inkGap(gap, bl.lay.lines[0]);
        gap = 0; prev = bl;
        const n = bl.lay.lines.length;
        if (!bl.bullet) list = null;
        else if (!list) list = tag.node('L', { A: { O: 'List', ListNumbering: 'None' } });
        const item = bl.bullet ? tag.node('LI') : null, lbl = tag.node('Lbl'), lbody = tag.node('LBody'), para = tag.node(bl.tag || 'P');
        const within = (fn) => (item ? tag.into(list, () => tag.into(item, () => tag.into(lbody, fn))) : tag.into(para, fn));
        bl.lay.lines.forEach((l, li) => {
          // no single line of a paragraph alone at the foot of a page (orphan) or at the head of the next (widow):
          // a paragraph of 2 or 3 lines stays whole; a longer one breaks with at least 2 lines on each side
          const need = (k) => bl.lay.lines.slice(li, li + k).reduce((a2, x) => a2 + x.height, 0);
          if (n >= 2 && y - l.height >= MB && ((li === 0 && bi > 0 && y - need(n <= 3 ? n : 2) < MB) || (li === n - 2 && n >= 4 && y - need(2) < MB))) newPage();
          ensure(l.height);
          if (bl.bullet) {
            const box = dir === 'rtl' ? { x0: content.x0, x1: content.x1 - BULLET_IND } : { x0: content.x0 + BULLET_IND, x1: content.x1 };
            if (li === 0) { // the label first, then its text (the order a reader and a parser take them in)
              const ml = T.layout(P('–', st('serif', l.size, accent)), BULLET_IND, { dir, protrude: false }).lines[0]; // a list label, not text: no protrusion
              tag.into(list, () => tag.into(item, () => tag.into(lbl, () => T.drawLine(page, Object.assign({}, ml, { height: l.height, size: l.size }), y, dir === 'rtl' ? { x0: content.x1 - BULLET_IND + 2, x1: content.x1 } : { x0: content.x0, x1: content.x0 + BULLET_IND }, 'start', dir))));
            }
            within(() => T.drawLine(page, l, y, box, 'start', dir));
          } else within(() => T.drawLine(page, l, y, content, 'start', dir));
          y -= l.height;
        });
      });
    };
    /** y for a line that starts `gap` (a gap between body line boxes, see PAD) below the ink above, by its capitals; with
     *  no ink above on this page, `gap` below y. */
    const inkGap = (gap, line) => { y = T.inkBottom < Infinity ? T.inkBottom - gap - PAD + CAP(line) : y - gap; };
    let pendingHeading = null; // gutter heading drawn alongside the first entry of its section
    /** Draws the pending heading; → the lowest ink it drew (kept out of T.inkBottom while its entry is drawn, so the
     *  entry's own gaps go from its own text). */
    const drawHeading = (top) => {
      if (!pendingHeading) return Infinity;
      let yy = top;
      const h = pendingHeading, ink = T.inkBottom;
      T.inkBottom = Infinity;
      tag.el('H2', { lang: h.lang }, () => h.lines.forEach((l) => { T.drawLine(page, l, yy, gutter, 'start', dir); yy -= l.height; }));
      pendingHeading = null;
      const drawn = T.inkBottom;
      T.inkBottom = ink;
      return drawn;
    };
    /** Generic entry: title (+dates at end), subtitle, body blocks. Laid out first (so sections can be measured), drawn later. */
    const bodyHeight = (bl) => bl.reduce((h, b2, bi) => h + (b2.sep ? SEP_GAP : (bi && !(b2.bullet && bl[bi - 1].bullet) ? PARA_GAP : 0) + b2.lay.lines.reduce((a2, l) => a2 + l.height, 0)), 0);
    const prepare = ({ title, dates, sub, body, head = 'H3' }) => {
      const gapAfter = ENTRY_GAP;
      // the dates follow the title on its last line (DATE_GAP after it), or start a line of their own under it when they
      // do not fit there: in the column's flow, never apart at the far edge (an extractor that guesses the reading order
      // from where text sits reads a lone block at the edge out of place: after the entry's text, or at the page's end)
      const dl = dates ? T.layout(P(dates, META), CW, { dir }).lines[0] : null;
      const tl = title && title.length ? T.layout(title, CW, { dir }).lines : [];
      const tlast = tl[tl.length - 1], dIn = !!(dl && tlast && tlast.width + DATE_GAP + dl.width <= CW);
      const sl = sub && sub.length ? T.layout(sub, CW, { dir }).lines : [];
      const bl = layoutBody(body || []);
      const headH = tl.reduce((a2, l) => a2 + l.height, 0) + sl.reduce((a2, l) => a2 + l.height, 0) + (dl && !dIn ? dl.height : 0);
      const firstBody = bl.length ? bl[0].lay.lines.slice(0, bl[0].lay.lines.length <= 3 ? 3 : 2).reduce((a2, l) => a2 + l.height, 0) : 0; // (see drawBody)
      const bodyFirst = (bl.find((x) => x.lay.lines.length) || { lay: { lines: [] } }).lay.lines[0];
      const first = tl[0] || dl || sl[0] || bodyFirst; // the entry's first line (its capitals line up with the heading's)
      return { dl, dIn, tlast, tl, sl, bl, headH, firstBody, gapAfter, head, first, bodyFirst, height: headH + (bl.length ? (headH ? HEAD_GAP : 0) + bodyHeight(bl) : 0) };
    };
    let prevGap = null; // the gap after the entry drawn last in this section
    const drawEntry = ({ dl, dIn, tlast, tl, sl, bl, headH, firstBody, gapAfter, height, head, first, bodyFirst }) => {
      const headingH = pendingHeading ? pendingHeading.height : 0;
      // (the first entry of a section: y is the heading's line top, set from the rule above)
      if (!pendingHeading && prevGap != null && first) inkGap(prevGap, first);
      // An entry keeps its head with the first lines of its body. It moves whole to the next page only when it would
      // fit there and little room is left here; a longer one flows on (no page is left mostly empty).
      if (y - Math.max(height, headingH) < MB && Math.max(height, headingH) <= PH - MT - MB && y - MB < KEEP) newPage();
      else ensure(Math.max(headH + firstBody, headingH));
      const headTop = y, top = pendingHeading && first ? y - HEADING_CAP + CAP(first) : y, topPage = page; // heading and entry: capitals level
      y = top;
      const headInk = drawHeading(headTop);
      // the title first, then its dates (drawn at the end of its first line), so the text reads title, dates, organisation, body
      const draw = () => {
        if (tl.length) {
          let lastTop = y;
          tag.el(head, null, () => tl.forEach((l) => { lastTop = y; T.drawLine(page, l, y, content, 'start', dir); y -= l.height; }));
          if (dIn) {
            const w = tlast.width + DATE_GAP, box = dir === 'rtl' ? { x0: content.x0, x1: content.x1 - w } : { x0: content.x0 + w, x1: content.x1 };
            tag.el('P', null, () => T.drawLine(page, Object.assign({}, dl, { height: tlast.height, size: tlast.size }), lastTop, box, 'start', dir));
          } else if (dl) { tag.el('P', null, () => T.drawLine(page, dl, y, content, 'start', dir)); y -= dl.height; }
        } else if (dl) { tag.el('P', null, () => T.drawLine(page, dl, y, content, 'start', dir)); y -= dl.height; }
        if (sl.length) tag.el('P', null, () => sl.forEach((l) => { T.drawLine(page, l, y, content, 'start', dir); y -= l.height; }));
        if (bl.length) { if (tl.length || dl || sl.length) inkGap(HEAD_GAP, bodyFirst || first); drawBody(bl); }
      };
      if (tl.length || dl || sl.length) tag.el('Div', null, draw); else draw();
      if (page === topPage) { y = Math.min(y, headTop - headingH); T.inkBottom = Math.min(T.inkBottom, headInk); } // (a page break moved y to the new page)
      prevGap = gapAfter;
      y -= gapAfter; // (the next entry goes by the ink: see inkGap)
    };
    let entries = [];
    const entry = (spec) => entries.push(prepare(spec));
    const range = (a, e) => U.fmtRange(a, e, locale, L);
    const SEP = U.listSep(locale);
    const TITLE = st('serifSemi', 10.2, INK);
    const subline = (...parts) => { const p = parts.filter(Boolean); return p.length ? P(p.join('  ·  '), SUB) : null; };
    const list = (items) => (items || []).map((h) => ({ bullet: true, spans: P(h, BODY) }));
    /** Names in one wrapping line, separated by middle dots (a dot stays at the end of its line, never starts one);
     * a name breaks only where it is too long for a line. */
    const inline = (names) => {
      const NAME = st('serif', 9.4, INK), DOT = st('serif', 9.4, accent);
      return names.filter(Boolean).flatMap((n, i) => [...(i ? [{ text: '  ·  ', nobreak: true, ...DOT }] : []), { text: n, nobreak: n.length <= 40, ...NAME }]);
    };

    const order = s.order.filter((k) => !(s.hidden || []).includes(k));
    let firstSection = true;
    for (const key of order) {
      const items = key === 'summary' ? (b.summary ? [b.summary] : []) : m[key] || [];
      if (!items.length) continue;
      const heading = L[key] || key;
      const headLay = T.layout(P(heading, st('sansSemi', 7.6, accent, trackable(heading) ? { tracking: 1.15, upper: true } : {})), GUT, { dir, lead: 1.5 });
      headLay.lang = tag.label(key);
      entries = [];
      switch (key) {
        case 'summary': entry({ body: rich(b.summary, BODY) }); break;
        case 'work': case 'volunteer': items.forEach((w) => {
          const org = key === 'work' ? w.name : w.organization;
          entry({ title: P(w.position || org || '', TITLE), dates: range(w.startDate, w.endDate), sub: subline(w.position ? org : '', w.location), body: [...rich(w.summary || w.description, BODY), ...list(w.highlights)] });
        }); break;
        case 'education': items.forEach((e) => {
          let title = [e.studyType, e.area].filter(Boolean).join(SEP) || e.institution || '', summary = e.summary || '';
          // no degree and no school (LinkedIn leaves them blank at times): a short first paragraph becomes the heading
          const first = U.paragraphs(summary)[0] || '';
          if (!title && first && first.length <= 90 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]|\d{1,2}[.)])\s/.test(first)) { title = first; summary = U.paragraphs(summary).slice(1).join('\n\n'); }
          const coursesOnly = !title && (e.courses || []).length; // courses without a school: headed by the word "Courses"
          if (coursesOnly) title = L.courses;
          const metaB = [e.score && `${L.grade}: ${e.score}`, (e.courses || []).length && (coursesOnly ? e.courses.join(SEP) : `${L.courses}: ${e.courses.join(SEP)}`)].filter(Boolean).map((t) => ({ spans: P(t, coursesOnly ? BODY : META) }));
          entry({ title: P(title, TITLE), dates: range(e.startDate, e.endDate), sub: subline(title === e.institution ? '' : e.institution), body: [...rich(summary, BODY), ...metaB] });
        }); break;
        case 'projects': items.forEach((p) => entry({ title: P(p.name || '', TITLE), dates: range(p.startDate, p.endDate), sub: subline((p.roles || []).join(SEP), p.entity), body: [...rich(p.description, BODY), ...list(p.highlights), ...((p.keywords || []).length ? [{ spans: P(p.keywords.join('  ·  '), META) }] : []), ...(p.url ? [{ spans: [{ text: bare(p.url), link: href(p.url), ...META }] }] : [])] })); break;
        case 'certificates': items.forEach((c) => entry({ title: P(c.name || '', TITLE), dates: c.date ? U.fmtDate(c.date, locale) : '', sub: subline(c.issuer), body: c.url ? [{ spans: [{ text: bare(c.url), link: href(c.url), ...META }] }] : [] })); break;
        case 'awards': items.forEach((a) => entry({ title: P(a.title || '', TITLE), dates: a.date ? U.fmtDate(a.date, locale) : '', sub: subline(a.awarder), body: rich(a.summary, BODY) })); break;
        case 'publications': items.forEach((p) => entry({ title: P(p.name || '', TITLE), dates: p.releaseDate ? U.fmtDate(p.releaseDate, locale) : '', sub: subline(p.publisher), body: [...rich(p.summary, BODY), ...(p.url ? [{ spans: [{ text: bare(p.url), link: href(p.url), ...META }] }] : [])] })); break;
        case 'skills': case 'interests': U.skillRuns(items).forEach((run) => {
          // names alone print inline, wrapping between names; a skill with a level or keywords keeps its own entry
          if (run.plain) { entry({ body: [{ spans: inline(run.items.map((k) => k.name)) }] }); return; }
          run.items.forEach((k) => entry({ head: 'P', title: [{ text: k.name || '', ...st('serifSemi', 9.6, INK) }, ...(k.level ? [{ text: '   ' + k.level, ...META }] : [])], body: (k.keywords || []).length ? [{ spans: P(k.keywords.join('  ·  '), st('serif', 9.2, MUTED)) }] : [] }));
        }); break;
        case 'languages': items.forEach((l) => {
          const lvl = l.native ? L.native : l.fluency;
          const dims = PCV.codes.CEFR_DIMS.filter(([k2]) => l.cefr && l.cefr[k2]).map(([k2]) => `${L[k2]} ${l.cefr[k2]}`);
          entry({ head: 'P', title: [{ text: l.language || l.code || '', ...st('serifSemi', 9.6, INK) }, ...(lvl ? [{ text: '   ' + lvl, ...META }] : [])], body: dims.length ? [{ spans: P(dims.join('  ·  '), st('sans', 7.9, MUTED)) }] : [] });
        }); break;
        case 'references': items.forEach((r) => entry({ body: [...rich(r.reference, st('serifItalic', 9.4, INK)), { spans: P('— ' + (r.name || ''), META) }] })); break;
        default: break;
      }
      /* A section moves to the next page whole only when it fits there and little room is left here; otherwise it
       * flows on between entries (an entry keeps its head with the first lines of its body; the heading stays with
       * the first entry). */
      const pageTop = PH - MT, atTop = y >= pageTop - 0.01;
      const startY = firstSection || atTop ? y : T.inkBottom - RULE_GAP - RULE_AFTER + HEADING_CAP;
      const sectionH = Math.max(headLay.height, entries.reduce((h2, e) => h2 + e.height + e.gapAfter, 0) - (entries.length ? entries[entries.length - 1].gapAfter : 0));
      const firstH = Math.max(headLay.height, entries.length ? entries[0].headH + entries[0].firstBody : 0);
      const room = startY - MB, e0 = entries[0], keepWhole = (h2) => room < h2 && h2 <= pageTop - MB && room < KEEP;
      // (the first entry moving whole would leave the rule and the heading behind: the section moves with it)
      if (keepWhole(sectionH) || (e0 && keepWhole(Math.max(e0.height, headLay.height))) || room < firstH) newPage();
      else if (startY !== y) {
        const ry = T.inkBottom - RULE_GAP;
        page.drawLine({ start: { x: full.x0, y: ry }, end: { x: full.x1, y: ry }, thickness: 0.4, color: PDFLib.rgb(...RULE) });
        y = startY;
      }
      T.inkBottom = Infinity;
      firstSection = false;
      pendingHeading = headLay;
      prevGap = null;
      tag.el('Sect', null, () => entries.forEach(drawEntry));
      pendingHeading = null;
      y -= 2;
    }

    /* Machine-readable note: bottom of the last page, just above the footer rule (new page only if no room). */
    const note = ctx.noteLayout(full.x1 - full.x0, st('sans', 6.8, MUTED));
    if (note) {
      if (T.inkBottom - 8 - note.height < MB - 6) newPage();
      ctx.drawNote(page, note, MB - 6 + note.height, full);
    }

    /* Footers (running artifacts: the name and page number repeat what the document says once) */
    tag.pagination(() => pages.forEach((pg, i) => {
      const fy = MB - 26;
      pg.drawLine({ start: { x: full.x0, y: fy + 12 }, end: { x: full.x1, y: fy + 12 }, thickness: 0.4, color: PDFLib.rgb(...RULE) });
      const left = T.layout(P(nameText + (b.label ? ' — ' + b.label : ''), st('sans', 7, MUTED)), (full.x1 - full.x0) * 0.7, { dir }).lines[0];
      const right = T.layout(P(`${L.page} ${nf(i + 1)} / ${nf(pages.length)}`, st('sans', 7, MUTED)), (full.x1 - full.x0) * 0.3, { dir }).lines[0];
      if (left) T.drawLine(pg, left, fy + 8, full, 'start', dir);
      if (right) T.drawLine(pg, right, fy + 8, full, 'end', dir);
    }));

  }
  PCV.layouts = PCV.layouts || {};
  PCV.layouts.default = { id: 'default', label: 'Default', render };
})();
