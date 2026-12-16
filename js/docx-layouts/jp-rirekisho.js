/* 履歴書 (Japan) as a Word document (mirrors js/layouts/jp-rirekisho.js): the MHLW model form's grid as Word tables on
 * the same A4 coordinates (mm from the page's top-left corner): the personal boxes with the photo box, 15 + 7 rows of
 * 学歴・職歴, 6 rows of 免許・資格, 志望の動機 and 本人希望記入欄 (ruled rows), the same rules (frames 0.96 pt, dotted
 * ふりがな and 年|月 rules, the dashed photo box). Rows that do not fit continue on an extra sheet, as in the PDF.
 * Every row of a table has a minimum height, never a fixed one: text Word wraps wider than the PDF makes the row taller
 * instead of being cut off. */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(d) {
    const { m, b, s, INK, MUTED, mm, st } = d;
    const R = PCV.layouts['jp-rirekisho'], T_ = R.T_, JP = R.jp;
    d.dir = 'ltr';
    const JA = d.formLang();
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const PW = 595.28, PH = 841.89, L0 = 18.78, R0 = 190.84; // the grid's left and right edges (mm)
    const FRAME = 0.96, HAIR = 0.5, GREY = [0.55, 0.55, 0.55];
    const LBL = st('serif', 11, INK), LBL10 = st('serif', 10, INK), SMALL = st('serif', 9, INK), VAL = st('serif', 10.5, INK);
    const out = d.body;
    d.sect = { size: [PW, PH], margin: { top: mm(27.8), right: mm(210 - R0), bottom: mm(10), left: mm(L0) }, footerDist: mm(5) };
    const X = (v) => mm(v - L0); // tab positions: mm from the page's left edge → pt from the margin
    const frame = { width: FRAME }, hair = { width: HAIR, val: 'dotted' }, none = 'none';
    const B = (top, bottom, start, end) => ({ top, bottom, start, end });
    const sp = (text, style, extra) => Object.assign({ text: text == null ? '' : String(text) }, style, extra || {});
    const ja = (text, style, extra) => sp(text, style, Object.assign({ lang: JA }, extra));
    const para = (spans, o = {}) => d.p(spans, Object.assign({ bidi: false, exact: o.exact || undefined }, o));
    /** Largest scale (down to minScale) at which `text` fits `width` pt on `maxLines` lines. */
    const fit = (text, style, width, maxLines = 1, minScale = 0.6) => {
      for (let k = 1; k >= minScale - 1e-6; k -= 0.05) if (d.breakLines(text, Object.assign({}, style, { size: style.size * k }), width * 0.97).length <= maxLines) return Object.assign({}, style, { size: style.size * k });
      return Object.assign({}, style, { size: style.size * minScale });
    };
    const date = JP.docDate(s), dp = JP.parse(date);

    /* ---- Page 1: title and date, the personal boxes and the photo box (one table on the form's columns) ---- */
    // columns (mm): label | value | gap | photo (two columns: the address boxes end at 155.55) | gap
    const COLS = [L0, 38.26, 134.13, 149.83, 155.55, 180.0, R0];
    const cols = COLS.slice(1).map((x, i) => mm(x - COLS[i]));
    let photo = null;
    if (b.image && s.showPhoto !== false) {
      try { photo = await d.image(b.image); } catch (e) { d.warnings.push({ message: 'The photo could not be loaded (it must be a data URL or a CORS-enabled image URL).', path: 'basics.image' }); }
    }
    // title and 年月日現在 (numbers right-aligned before their 年 月 日, as on the form)
    // (a number on a right tab, its unit on a left tab just after it: a right tab aligns everything up to the next tab)
    const T = (n, u) => [{ type: 'end', pos: X(n) }, { type: 'start', pos: X(u) }];
    const head = para([ja(T_.title, st('serif', 20, INK), { tracking: 13.4 }), { tab: true }, sp(JP.yearText(dp, cal), LBL), { tab: true }, ja(T_.asOf[0], LBL), { tab: true }, sp(dp.m, LBL), { tab: true }, ja(T_.asOf[1], LBL), { tab: true }, sp(dp.d, LBL), { tab: true }, ja(T_.asOf[2], LBL)],
      { heading: 1, line: 24, ind: { start: mm(1.02) }, tabs: [...T(107.6, 108.3), ...T(119.3, 120.0), ...T(130.5, 131.2)] });
    const PHOTO_H = 66.47 - 27.8;
    const photoCell = (() => {
      if (photo) {
        const bw = mm(149.83 - 180.0) * -1, bh = mm(PHOTO_H), k = Math.min(bw / photo.w, bh / photo.h);
        return { content: `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${d.picture(photo, photo.w * k, photo.h * k, { alt: d.photoAlt })}</w:p>`, valign: 'center' };
      }
      // the empty dashed box. (The form's instructions inside it are decoration, artifacts in the PDF; here they would come
      // before the name in document order, which is reading order, so they are left out.)
      return { content: null, borders: dashBox(true, false) };
    })();
    /** The empty photo box's dashed frame, on each of the rows its merged cell covers (engines draw a merged cell's
     *  borders from the cells it is made of). */
    function dashBox(first, last) { if (photo) return null; const x = { width: 0.75, color: GREY, val: 'dashed' }; return B(first ? x : none, last ? x : none, x, x); }
    const blank = (o) => Object.assign({ content: null }, o);
    const name = M_name(d);
    const nameStyle = name ? fit(name, st('serif', 24, INK), mm(132 - 38), 2, 0.5) : null;
    const reading = b.nameReading ? fit(b.nameReading, st('serif', 10, INK), mm(133 - 38), 1, 0.6) : null;
    // birth date: "1992年6月15日生（満34歳）", the numbers right-aligned before their units
    const bp = JP.parse(b.birthDate);
    const birthTabs = [...T(55.3, 55.9), ...T(71.3, 71.9), ...T(86.5, 87.1), { type: 'start', pos: X(104.1) }, ...T(117.5, 118.1)];
    const birth = bp ? [{ tab: true }, sp(JP.yearText(bp, cal), LBL), { tab: true }, ja(T_.born[0], LBL), { tab: true }, sp(bp.m, LBL), { tab: true }, ja(T_.born[1], LBL), { tab: true }, sp(bp.d, LBL), { tab: true }, ja(T_.born[2], LBL), { tab: true }, ja(T_.born[3], LBL), { tab: true }, sp(JP.age(b.birthDate, date), LBL), { tab: true }, ja(T_.born[4], LBL)]
      : [...(b.birthDate ? [sp(b.birthDate, VAL)] : []), { tab: true }, { tab: true }, ja(T_.born[0], LBL), { tab: true }, { tab: true }, ja(T_.born[1], LBL), { tab: true }, { tab: true }, ja(T_.born[2], LBL), { tab: true }, ja(T_.born[3], LBL), { tab: true }, { tab: true }, ja(T_.born[4], LBL)];
    const addrRows = (label, data, note, last) => {
      const phone = [para([ja(T_.phone, LBL)], { exact: 15, ind: { start: mm(158.2 - 155.55) } }),
        data.phone ? para([sp(data.phone, PCV.util.telStyle(fit(data.phone, VAL, mm(33), 1, 0.6), data.phone))], { exact: 16, ind: { start: mm(157 - 155.55) } }) : para([], { exact: 16 }),
        ...(data.email ? d.lines(data.email, fit(data.email, st('serif', 8.5, INK), mm(33), 2, 0.7), { bidi: false, exact: 10.2, ind: { start: mm(157 - 155.55) } }) : [])];
      const rd = data.addressReading ? fit(data.addressReading, st('serif', 9, INK), mm(154 - 38), 1, 0.6) : null;
      const addr = data.address ? fit(data.address.split('\n').sort((a, c) => c.length - a.length)[0], st('serif', 12, INK), mm(154 - 22), 1, 0.6) : null;
      const bottom = last ? frame : frame;
      return [
        { cells: [{ content: para([ja(T_.reading, LBL10)], { exact: 13, ind: { start: mm(1.52) } }), borders: B(frame, hair, frame, none), valign: 'center' },
          { content: rd ? para([sp(data.addressReading, rd)], { exact: 13 }) : null, span: 3, borders: B(frame, hair, none, frame), valign: 'center' },
          { content: phone, span: 2, vMerge: 'restart', borders: B(frame, bottom, frame, frame) }], height: mm(86.47 - 80.95) },
        { cells: [{ content: [para([ja(label, LBL), { tab: true }, ja(T_.postal, LBL), sp(data.postalCode ? ' ' + data.postalCode : '', LBL), ...(note ? [{ tab: true }, ja(note, SMALL)] : [])],
          { exact: 16, ind: { start: mm(1.52) }, tabs: [{ type: 'start', pos: X(37.3) }, ...(note ? [{ type: 'end', pos: X(155.0) }] : [])] }),
          ...(data.address ? d.lines(data.address, addr, { bidi: d.textDir(data.address) === 'rtl', line: addr.size * 1.25, ind: { start: mm(22 - L0), end: mm(1.5) } }) : [])], span: 4, borders: B(hair, bottom, frame, frame) },
          { content: null, span: 2, vMerge: 'continue', borders: B(frame, bottom, frame, frame) }], height: mm(103.63 - 86.47) },
      ];
    };
    const loc = b.location || {}, alt = b.contactAddress || {};
    out.push(d.table({ cols, rows: [
      { cells: [{ content: head, span: 3, valign: 'top' }, Object.assign({ span: 2, vMerge: 'restart' }, photoCell), blank()], height: mm(39.05 - 27.8), exact: true },
      { cells: [{ content: para([ja(T_.reading, LBL10)], { exact: 13, ind: { start: mm(1.52) } }), borders: B(frame, hair, frame, none), valign: 'center' },
        { content: reading ? para([sp(b.nameReading, reading)], { exact: 13 }) : null, borders: B(frame, hair, none, frame), valign: 'center' }, blank(), { span: 2, vMerge: 'continue', content: null, borders: dashBox(false, false) }, blank()], height: mm(44.58 - 39.05), exact: true },
      { cells: [{ content: para([ja(T_.name[0], LBL, { tracking: mm(33.3 - 20.3) - d.measure([ja(T_.name[0], LBL)]) }), ja(T_.name.slice(1), LBL)], { exact: 15, ind: { start: mm(1.52) } }), vMerge: 'restart', borders: B(hair, frame, frame, none) },
        { content: name ? d.lines(name, nameStyle, { bidi: d.textDir(name) === 'rtl', line: nameStyle.size * 1.2 }) : null, vMerge: 'restart', borders: B(hair, frame, none, frame), valign: 'center' }, blank(), { span: 2, vMerge: 'continue', content: null, borders: dashBox(false, true) }, blank()], height: mm(66.47 - 44.58), exact: true },
      { cells: [{ vMerge: 'continue', content: null, borders: B(hair, frame, frame, none) }, { vMerge: 'continue', content: null, borders: B(hair, frame, none, frame) }, blank({ span: 4 })], height: mm(71.85 - 66.47), exact: true },
      { cells: [{ content: para(birth, { exact: 16, tabs: birthTabs }), span: 2, borders: B(frame, frame, frame, frame), valign: 'center' },
        { content: para([ja(T_.gender, LBL), ...(b.gender ? [{ tab: true }, sp(b.gender, fit(b.gender, VAL, mm(189.8 - 147), 1, 0.6))] : [])], { exact: 16, ind: { start: mm(0.47) }, tabs: [{ type: 'center', pos: mm((147 + 189.8) / 2 - 134.13) }] }), span: 4, borders: B(frame, frame, frame, frame), valign: 'center' }], height: mm(80.95 - 71.85) },
      ...addrRows(T_.address, { addressReading: loc.addressReading, postalCode: loc.postalCode, address: R.addressText(loc), phone: b.phone, email: b.email }),
      ...addrRows(T_.contact, { addressReading: alt.addressReading, postalCode: alt.postalCode, address: alt.address, phone: alt.phone, email: alt.email }, T_.contactNote, true),
    ] }));

    /* ---- 学歴・職歴 and 免許・資格 rows ---- */
    const rows = R.historyRows(m, cal, date);
    const lic = (m.certificates || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).map((c) => {
      const p = JP.parse(c.date);
      return { y: JP.yearText(p, cal), m: p && p.m ? String(p.m) : '', text: c.name || '', src: PCV.model.entryPath('certificates', c, m.certificates.indexOf(c)) };
    });
    // A row whose text is too wide is set a little smaller, then continues on the next row (without a date), as in the PDF
    const CW = mm(189.3 - 49.4);
    const fitRows = (list) => list.flatMap((r) => {
      if (!r.text || r.align === 'center' || r.align === 'end') return [r];
      let size = 10.5, lines = d.breakLines(r.text, st('serif', size, INK), CW);
      if (lines.length > 1) { size = 9.5; lines = d.breakLines(r.text, st('serif', size, INK), CW); }
      return lines.map((l, i) => Object.assign({}, i ? { y: '', m: '', src: r.src } : r, { line: l, size }));
    });
    const hist = fitRows(rows), lics = fitRows(lic);
    const C = [L0, 38.26, 47.51, R0], ccols = C.slice(1).map((x, i) => mm(x - C[i]));
    const row = (r, h) => {
      const content = r.align === 'center' ? para([ja(r.text, VAL, { tracking: 10.5 })], { align: 'center', exact: 14 })
        : r.align === 'end' ? para([ja(r.text, VAL)], { align: 'end', exact: 14, ind: { end: mm(R0 - 189.3) } })
          : r.text ? d.p([sp(r.line || r.text, st('serif', r.size || 10.5, INK))], { exact: 14, ind: { start: mm(49.4 - 47.51), end: mm(R0 - 189.3) }, align: d.textDir(r.text) === 'rtl' ? 'end' : 'start', bidi: false }) : null;
      return { cells: [{ content: r.y ? para([sp(r.y, VAL)], { align: 'center', exact: 14 }) : null, borders: B(frame, frame, frame, hair), valign: 'center' },
        { content: r.m ? para([sp(r.m, VAL)], { align: 'center', exact: 14 }) : null, borders: B(frame, frame, hair, frame), valign: 'center' },
        { content, borders: B(frame, frame, frame, frame), valign: 'center' }], height: mm(h) };
    };
    const headRow = (title, h) => ({ cells: [{ content: para([ja(T_.year, LBL)], { align: 'center', exact: 14 }), borders: B(frame, frame, frame, hair), valign: 'center' },
      { content: para([ja(T_.month, LBL)], { align: 'center', exact: 14 }), borders: B(frame, frame, hair, frame), valign: 'center' },
      { content: para(title, { align: 'center', exact: 14 }), borders: B(frame, frame, frame, frame), valign: 'center' }], height: mm(h), header: true });
    const tracked = (parts) => parts.map((t, i) => ja(t, LBL, i % 2 === 0 && i < parts.length - 1 ? { tracking: 10 } : {}));
    const gap = (mmH, o = {}) => para([], Object.assign({ exact: mm(mmH) }, o)); // (also keeps two tables apart: Word joins adjacent ones)
    out.push(gap(130.12 - 126.31));
    out.push(d.table({ cols: ccols, rows: [headRow(tracked(T_.history), 137.74 - 130.12), ...hist.splice(0, 15).map((r) => row(r, (273.96 - 137.74) / 15))] }));
    out.push(para([ja(T_.footnote, st('serif', 8, INK))], { exact: mm(279.6 - 273.96) + 2, ind: { start: mm(19.3 - L0) } }));

    /* ---- Page 2: 学歴・職歴 (continued) and 免許・資格 share one frame; 志望の動機; 本人希望記入欄 ---- */
    out.push(gap(0.3, { pageBreakBefore: true }));
    out.push(d.table({ cols: ccols, rows: [headRow(tracked(T_.history), 35.46 - 27.8), ...hist.splice(0, 7).map((r) => row(r, (99.1 - 35.46) / 7)),
      headRow(tracked(T_.licences), 106.72 - 99.1), ...lics.splice(0, 6).map((r) => row(r, (161.1 - 106.72) / 6))].map((r, i) => (i ? Object.assign(r, { header: false }) : r)) }));
    const app = b.application || {};
    const motText = [app.motivation, app.selfPR].filter(Boolean).join('\n\n');
    const box = (title, content, hHead, hBody, o = {}) => d.table({ cols: [mm(R0 - L0)], rows: [
      { cells: [{ content: para(title, { exact: 14, ind: { start: mm(o.labelAt || 4.32) }, heading: 2 }), borders: B(frame, frame, frame, frame), valign: 'center' }], height: mm(hHead) },
      ...content.map((c, i) => ({ cells: [{ content: c.content, borders: B(i ? (o.ruled ? frame : none) : frame, i === content.length - 1 || o.ruled ? frame : none, frame, frame), valign: c.valign || 'top' }], height: c.h ? mm(c.h) : undefined, cantSplit: c.split ? false : undefined }))] });
    // 志望の動機: what fits the box (set down to 80 %, as the PDF does); the rest continues on an extra sheet
    const BOXW = mm(188.5 - 21.5);
    const fitText = (text, base, lead, maxH, maxLines) => {
      for (let k = 1; k >= 0.8 - 1e-6; k -= 0.05) {
        const style = Object.assign({}, base, { size: base.size * k }), n = text.split('\n').reduce((a, p) => a + Math.max(1, d.breakLines(p, style, BOXW * 0.97).length), 0);
        if ((maxLines ? n <= maxLines : n * style.size * lead <= maxH)) return { style, all: true };
      }
      return { style: Object.assign({}, base, { size: base.size * 0.8 }), all: false };
    };
    /** Splits text after the lines that fit (n lines at `style`): → [in the box, the rest] */
    const splitAt = (text, style, n) => {
      const lines = []; let pos = 0;
      text.split('\n').forEach((p, pi, all) => { const ls = p.trim() ? d.breakLines(p, style, BOXW * 0.97) : ['']; ls.forEach((l) => { const at = text.indexOf(l, pos); pos = at >= 0 ? at + l.length : pos; lines.push(pos); }); if (pi < all.length - 1) pos = Math.max(pos, text.indexOf('\n', pos) + 1); });
      if (lines.length <= n) return [text, ''];
      return [text.slice(0, lines[n - 1]).trim(), text.slice(lines[n - 1]).trim()];
    };
    let motRest = '', reqRest = '';
    let motParas = [];
    if (motText) {
      const f = fitText(motText, VAL, 1.55, mm(225.2 - 174.0));
      let inBox = motText;
      if (!f.all) { const n = Math.floor(mm(225.2 - 174.0) / (f.style.size * 1.55)); [inBox, motRest] = splitAt(motText, f.style, n); }
      motParas = d.lines(inBox, f.style, { line: f.style.size * 1.55, ind: { start: mm(21.5 - L0), end: mm(R0 - 188.5) }, before: 0 });
      motParas[0] = d.before(motParas[0], mm(1.9));
    }
    out.push(gap(164.91 - 161.1));
    out.push(box([ja(T_.motivation, LBL10)], [{ content: motParas.length ? motParas : null, h: 226.1 - 172.1 }], 172.1 - 164.91));
    // 本人希望記入欄: four ruled rows, a line of text on each
    let reqLines = [];
    if (app.requests) {
      const f = fitText(app.requests, VAL, 1.38, 0, 4);
      const style = f.style;
      const all = app.requests.split('\n').flatMap((p) => (p.trim() ? d.breakLines(p, style, BOXW * 0.97) : ['']));
      reqLines = all.slice(0, 4).map((l) => d.p([sp(l, style)], { exact: 14, ind: { start: mm(21.5 - L0), end: mm(R0 - 188.5) }, bidi: false, align: d.textDir(app.requests) === 'rtl' ? 'end' : 'start' }));
      if (all.length > 4) reqRest = splitAt(app.requests, style, 4)[1];
    }
    out.push(gap(229.91 - 226.1));
    out.push(box([ja(T_.requests, LBL10), ja(T_.requestsNote, SMALL)], [0, 1, 2, 3].map((i) => ({ content: reqLines[i] || null, h: 9.1, valign: 'center' })), 237.56 - 229.91, 0, { ruled: true, labelAt: 2.62 }));

    /* ---- Anything that did not fit continues on an extra sheet (never dropped, never squeezed) ---- */
    if (hist.length || lics.length || motRest || reqRest) {
      const extra = 'did not fit the official form and continue on an extra sheet. Consider shortening them.';
      const rowsNote = (list, what) => {
        if (!list.length) return;
        const at = list.find((r) => r.src);
        d.warnings.push(Object.assign({ message: `履歴書: ${list.length} ${what} row(s)${at ? (at.text ? `, from “${at.text}” on,` : ', from this entry on,') : ''} ${extra}` }, at ? { path: at.src } : {}));
      };
      rowsNote(hist, '学歴・職歴'); rowsNote(lics, '免許・資格');
      if (motRest) d.warnings.push({ message: `履歴書: the end of 志望の動機 ${extra.replace('continue', 'continues')}`, path: 'basics.application.' + (app.selfPR ? 'selfPR' : 'motivation') });
      if (reqRest) d.warnings.push({ message: `履歴書: the end of 本人希望記入欄 ${extra.replace('continue', 'continues')}`, path: 'basics.application.requests' });
      let first = true;
      const next = () => { out.push(gap(first ? 0.3 : 3.8, first ? { pageBreakBefore: true } : {})); first = false; };
      if (hist.length) { next(); out.push(d.table({ cols: ccols, rows: [headRow([ja(T_.history.join('').replace('（各別にまとめて書く）', '') + T_.more, LBL)], 7.62), ...hist.map((r) => row(r, 9.08))] })); }
      if (lics.length) { next(); out.push(d.table({ cols: ccols, rows: [headRow([ja(T_.licences.join('') + T_.more, LBL)], 7.62), ...lics.map((r) => row(r, 9.08))] })); }
      const textBox = (label, text, lead) => { next(); out.push(box([ja(label + T_.more, LBL10)], [{ content: d.lines(text, VAL, { line: VAL.size * lead, ind: { start: mm(21.5 - L0), end: mm(R0 - 188.5) } }), split: true }], 7.62)); }; // (a long text may run over a page)
      if (motRest) textBox(T_.motivation, motRest, 1.38);
      if (reqRest) textBox(T_.requests, reqRest, 1.38);
    }
    out.push(d.note(st('serif', 6.8, MUTED), { before: 6 }));
  }
  const M_name = (d) => d.M.displayName(d.b);
  PCV.docxLayouts = PCV.docxLayouts || {};
  PCV.docxLayouts['jp-rirekisho'] = { id: 'jp-rirekisho', render };
})();
