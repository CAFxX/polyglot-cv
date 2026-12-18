/* 이력서 (Korea) as a Word document (mirrors js/layouts/kr-standard.js): the Ministry of Employment and Labor's standard
 * forms as Word tables with the form's own column widths (HWP units), its rules (0.3 mm between blocks, 0.12 mm inside,
 * outer sides open; the detail tables closed, with a double rule under their header) and the shaded label column (a
 * cell merged over the block's rows). Header rows repeat on a new page (Word's own repeated header rows). */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(d) {
    const { m, b, s, INK, MUTED, mm, st, M, U } = d;
    const KR = PCV.layouts['kr-standard'], T_ = KR.T_, ANSWERS = KR.ANSWERS;
    d.dir = 'ltr';
    const KO = d.formLang();
    const PW = 595.28, PH = 841.89, K = 0.01;
    const TW = 42353 * K, X0 = (PW - TW) / 2;
    const VAL = st('sans', 10.5, INK), LBL = st('sansSemi', 10.5, INK), SMALL = st('sans', 9, INK), NOTE = st('sans', 9, MUTED);
    const SHADE = [0.949, 0.949, 0.949], THICK = { width: 0.85 }, THIN = { width: 0.34 }, PX = 3.4, PY = 2.4;
    const blind = !!s.blind;
    const app = b.application || {}, loc = b.location || {};
    const out = d.body;
    d.sect = { size: [PW, PH], margin: { top: mm(30), right: X0, bottom: mm(25), left: X0 }, footerDist: mm(8),
      footer: { parts: ['- ', 'PAGE', ' / ', 'NUMPAGES', ' -'], style: st('sans', 7.5, MUTED), align: 'center' } };
    const parse = U.parseDate;
    const cmp = (a, c) => { const p = parse(a), q = parse(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0) || (p.d || 0) - (q.d || 0); };
    const today = (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; })();
    const docP = parse(s.documentDate) && parse(s.documentDate).d ? parse(s.documentDate) : today;
    const docIso = `${docP.y}-${String(docP.m).padStart(2, '0')}-${String(docP.d).padStart(2, '0')}`;
    const dot = (x) => { const p = parse(x); return p ? `${p.y}.${p.m ? p.m + '.' : ''}${p.m && p.d ? p.d + '.' : ''}` : String(x || ''); };
    const ym = (x) => { const p = parse(x); return p ? `${p.y}${T_.y}${p.m ? ' ' + p.m + T_.m : ''}` : String(x || ''); };
    const span = (fmt, a, e, ongoing = true) => (a || e ? `${a ? fmt(a) : ''} ${T_.tilde} ${e ? fmt(e) : ongoing ? T_.present : ''}`.trim() : '');
    const months = (a, e) => { const p = parse(a), q = e ? parse(e) : docP; if (!p || !q || !p.m || !q.m) return ''; const n = (q.y - p.y) * 12 + q.m - p.m + 1; return n > 0 ? n + T_.monthUnit : ''; };
    const lines = (...v) => v.flat().filter(Boolean).join('\n');

    /* ---------- Boxed rows in the HWP style ---------- */
    const UNSPACED = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
    /** As the PDF: lines break where Unicode allows (after a hyphen too: "IT-" / "Projektleiter"); a word of a spaced
     *  script still wider than its cell is set a little smaller, down to 8 pt or 80 % of the cell's size, whichever is
     *  larger; past that the word processor breaks it. */
    const cellStyle = (text, style, w) => {
      if (!text || UNSPACED.test(text)) return style;
      const widest = Math.max(...String(text).split(/\s+|(?<=-)/).map((t) => d.measure([Object.assign({ text: t }, style)])));
      const floor = Math.max(8, style.size * 0.8) / style.size;
      let k = 1; while (widest * k > w && k - 0.05 >= floor - 1e-9) k -= 0.05;
      return k < 1 && widest * k <= w ? Object.assign({}, style, { size: style.size * k }) : style;
    };
    /** cells: [{ w (HWP units), text, label (bold, shaded, centred), head (centred), align, small, top, tel (a phone number in the
     *  text: a tel: link) }]; min height in HWP units. */
    const row = (cells, min = 2040) => ({ cells, min: min * K });
    const head = (cols, labels, min = 2040) => Object.assign(row(cols.map((w, i) => ({ w, text: labels[i], head: true })), min), { header: true });
    const cellParas = (c, w, o = {}) => {
      const style0 = cellStyle(c.text, c.label ? LBL : c.small ? SMALL : VAL, w - 2 * PX), style = c.tel ? U.telStyle(style0, c.tel) : style0;
      const al = c.align || (c.label || c.head ? 'center' : d.textDir(c.text) === 'rtl' ? 'end' : 'start');
      const lang = c.label || c.head || o.form ? KO : undefined;
      if (c.text == null || c.text === '') return null;
      const rtl = d.textDir(c.text) === 'rtl'; // a right-to-left paragraph starts at the right (its own start)
      const po = { line: style.size * 1.4, align: rtl && al === 'end' ? 'start' : al, bidi: rtl, heading: o.heading }, st2 = Object.assign({ lang }, style);
      // a word the form sets wide (근 무 처, 제  목, 내   용): one word, its letters spaced by letter-spacing (as the PDF),
      // so that extracted text reads 근무처
      const WIDE = /^\p{L}(?: +\p{L})+$/u;
      if (!(c.label || c.head) || !String(c.text).split('\n').some((l) => WIDE.test(l))) return d.lines(String(c.text), st2, po);
      return String(c.text).split('\n').map((l) => (!WIDE.test(l) ? d.p([Object.assign({ text: l }, st2)], po)
        : d.p([...l.matchAll(/(\p{L})( *)/gu)].map(([, ch, gap]) => Object.assign({ text: ch }, st2, gap ? { tracking: d.measure([Object.assign({ text: ch + gap + ch }, st2)]) - d.measure([Object.assign({ text: ch + ch }, st2)]) } : {})), po)));
    };
    /** A block: optional shaded label column over all its rows, header rows (repeated on a new page) and body rows.
     *  o.box: closed outer sides (the detail tables); o.double: a double rule under the header. */
    const block = (label, labelW, heads, body, o = {}) => {
      const all = heads.concat(body);
      const edges = [0];
      all.forEach((r) => { let x = labelW; r.cells.forEach((c) => { x += c.w; if (!edges.some((e) => Math.abs(e - x) < 50)) edges.push(x); }); });
      if (labelW && !edges.some((e) => Math.abs(e - labelW) < 50)) edges.push(labelW);
      edges.sort((a, c) => a - c);
      const col = (x) => edges.findIndex((e) => Math.abs(e - x) < 50);
      const cols = edges.slice(1).map((e, i) => (e - edges[i]) * K);
      const side = o.box ? THICK : 'none';
      const rows = all.map((r, ri) => {
        const first = ri === 0, last = ri === all.length - 1, hdr = ri < heads.length;
        const top = first ? THICK : hdr || ri !== heads.length || !o.double ? THIN : Object.assign({ val: 'double' }, THIN);
        const bottom = last ? THICK : o.double && ri === heads.length - 1 ? Object.assign({ val: 'double' }, THIN) : THIN;
        const cells = [];
        if (labelW) cells.push({ content: first ? cellParas({ text: label, label: true }, labelW * K) : null, vMerge: first ? 'restart' : 'continue', shade: SHADE, valign: 'center', span: col(labelW), borders: { top: THICK, bottom: THICK, start: side, end: THIN } });
        let x = labelW;
        r.cells.forEach((c, i) => {
          const a = col(x); x += c.w; const n = col(x) - a;
          cells.push({ content: cellParas(c, c.w * K, { heading: o.plain === 'H3' ? 3 : 0 }), span: n, shade: c.label ? SHADE : null, valign: c.top ? 'top' : 'center',
            borders: { top, bottom, start: i === 0 && !labelW ? side : THIN, end: i === r.cells.length - 1 ? side : THIN } });
        });
        return { cells, height: r.min, header: hdr && !o.plain };
      });
      return d.table({ cols, rows, cellMargin: { top: PY, bottom: PY, start: PX, end: PX } });
    };
    const text = (t, style, o = {}) => d.lines(t, Object.assign({ lang: o.lang }, style), { line: style.size * 1.4, heading: o.heading, keepNext: !!o.heading, pageBreakBefore: o.pageBreakBefore, before: o.before, after: o.after, ind: o.indent ? { start: o.indent } : null, bidi: false });
    const H = (level, after = 3) => ({ heading: level, after, lang: KO });
    const gap = (u) => d.p([], { exact: Math.max(1, u * K) }); // a space between blocks (blocks that touch are adjacent tables)
    const padRows = (rows, n, make) => { while (rows.length < n) rows.push(make()); return rows; };

    /* ---------- data ---------- */
    const work = (m.work || []).slice().sort((a, c) => cmp(c.startDate, a.startDate) || cmp(c.endDate || '9999', a.endDate || '9999'));
    const certs = (m.certificates || []).slice().sort((a, c) => cmp(c.date, a.date));
    const edu = m.education || [];
    const training = edu.filter((e) => e.level === 'nonFormal');
    const degrees = edu.filter((e) => T_.levels[e.level]);
    const phone = b.phone ? String(b.phone) : '';
    const isMobile = /^(\+?82[\s.-]*|0)1[016789]\b/.test(phone.replace(/[()]/g, '').trim());
    const statusOf = (e) => {
      let k = e.status;
      if (!k) k = e.endDate ? (cmp(e.endDate, docIso) > 0 ? 'enrolled' : 'completed') : e.startDate ? 'enrolled' : '';
      return k === 'expected' ? 'enrolled' : k;
    };
    const disability = U.isObj(app.disability) ? app.disability : {};
    const hasDisability = ['type', 'degree', 'number'].some((k) => disability[k]);

    /* ===== 1. 응시원서[이력서 포함] ===== */
    out.push(d.p([Object.assign({ text: T_.title, lang: KO }, st('sans', 14, INK))], { heading: 1, align: 'center', exact: 2873 * K, after: 474 * K, bidi: false }));
    // The 구분 / 지원직무 / 접수번호 row comes after the name and address: the PDF draws it above them but reads the name
    // first, and here document order is reading order.
    const kindText = `${T_.newcomer}(${app.applicantType === 'new' ? T_.mark : ' '}), ${T_.experienced}(${app.applicantType === 'experienced' ? T_.mark : ' '})`;
    const addr = [loc.postalCode ? `(${loc.postalCode})` : '', U.lines(loc.address).join('\n') || M.locationText(loc, 'ko-KR', { withAddress: false })].filter(Boolean).join(' ');
    out.push(block(null, 0, [], [
      row([{ w: 6018, text: T_.name, label: true }, { w: 13204, text: `${T_.ko} ${M.displayName(b)}` }, { w: 23131, text: `${T_.en} ${b.altName || ''}` }]),
      row([{ w: 6018, text: T_.address, label: true }, { w: 36335, text: addr }], 3123),
    ]));
    out.push(block(null, 0, [], [row([{ w: 6018, text: T_.kind, label: true }, { w: 8759, text: kindText, align: 'center' }, { w: 7530, text: T_.job, head: true }, { w: 6964, text: app.position, align: 'center' }, { w: 6399, text: T_.receipt, head: true }, { w: 6683, text: '' }], 2373)]));
    out.push(block(T_.contact, 6018, [], [
      row([{ w: 9591, text: T_.phoneLabel, head: true }, { w: 10990, text: `${T_.tel} ${isMobile ? '' : '‎' + phone}`, tel: isMobile ? '' : phone }, { w: 15754, text: `${T_.mobile} ${isMobile ? '‎' + phone : ''}`, tel: isMobile ? phone : '' }]),
      row([{ w: 9591, text: T_.email, head: true }, { w: 26744, text: b.email ? '‎' + b.email : '' }]),
    ]));
    out.push(gap(807));
    const wc = [10145, 9013, 4378, 12799];
    out.push(block(T_.career, 6018, [head(wc, [T_.company, T_.duty, T_.rank, T_.period], 1757)], padRows(work.map((w) => row([
      { w: wc[0], text: w.name }, { w: wc[1], text: w.summary || w.department }, { w: wc[2], text: w.position, align: 'center' }, { w: wc[3], text: span(ym, w.startDate, w.endDate), align: 'center', small: true }], 1907)), 2, () => row([{ w: wc[0] }, { w: wc[1] }, { w: wc[2] }, { w: wc[3], text: `${T_.y}   ${T_.m} ${T_.tilde}    ${T_.y}   ${T_.m}`, align: 'center', small: true, head: false }], 1907))));
    const cc = [10145, 9013, 8730, 8447];
    out.push(block(T_.cert, 6018, [head(cc, [T_.certName, T_.certNo, T_.issuer, T_.certDate])], padRows(certs.map((c) => row([
      { w: cc[0], text: c.name }, { w: cc[1], text: c.number, align: 'center' }, { w: cc[2], text: c.issuer, align: 'center' }, { w: cc[3], text: dot(c.date), align: 'center' }])), 2, () => row(cc.map((w) => ({ w }))))));
    if (!blind) {
      const ec = [10145, 9013, 17177];
        out.push(block(T_.edu, 6018, [head(ec, [T_.eduLevel, T_.major, T_.eduStatus], 2323)], Object.entries(T_.levels).map(([k, name]) => {
        const at = degrees.filter((e) => e.level === k), sts = new Set(at.map(statusOf));
        const status = Object.entries(T_.statuses).map(([sk, sn]) => `${sts.has(sk) ? T_.boxOn : T_.box} ${sn}`).join(' / ');
        return row([{ w: ec[0], text: `${at.length ? T_.boxOn : T_.box} ${name}` }, { w: ec[1], text: lines(at.map((e) => e.area)), align: 'center' }, { w: ec[2], text: status, align: 'center' }], 2323);
      })));
    }
    const tc = [10145, 18026, 8164];
    const trainName = (e) => [e.studyType, e.area].filter(Boolean).join(' ') || (blind ? '' : e.institution);
    const trainContent = (e) => lines(blind ? '' : (trainName(e) !== e.institution ? e.institution : ''), e.summary, (e.courses || []).join(', '));
    out.push(block(T_.training, 6018, [head(tc, [T_.trainName, T_.trainContent, T_.trainHours])], padRows(training.map((e) => row([
      { w: tc[0], text: trainName(e) }, { w: tc[1], text: trainContent(e) }, { w: tc[2], text: e.credits, align: 'center' }])), 2, () => row(tc.map((w) => ({ w }))))));
    out.push(gap(807));
    out.push(block(null, 0, [], [row([{ w: 6018, text: T_.veteran, label: true }, { w: 10145, text: T_.veteranNo, head: true }, { w: 26190, text: app.veteranNumber }], 3406)]));
    const dc = [10145, 13095, 13095];
    out.push(block(T_.disability, 6018, [head(dc, [T_.disType, T_.disDegree, T_.disNo])], [row([{ w: dc[0], text: disability.type, align: 'center' }, { w: dc[1], text: disability.degree, align: 'center' }, { w: dc[2], text: disability.number, align: 'center' }], 1890)]));

    /* ===== 2. 기본 사항 (details) ===== */
    const H1 = st('sansSemi', 12, INK), H2 = st('sansSemi', 11, INK), H3 = st('sans', 10.5, INK);
    const num = (i, t) => (t ? ` ${i + 1}. ${t}` : ` ${i + 1}.`);
    const basics = [];
    if (work.length) basics.push(() => { out.push(...text(T_.s1, H2, H(3, 3))); const c = [9955, 7730, 6612, 17780];
      out.push(block(null, 0, [head(c, [T_.workplace, T_.workPeriod, T_.position, T_.results], 3605)], work.map((w, i) => row([
        { w: c[0], text: lines(num(i, w.name || ''), w.department && `   (${w.department})`), top: true }, { w: c[1], text: lines(span(dot, w.startDate, w.endDate), months(w.startDate, w.endDate) && `(${months(w.startDate, w.endDate)})`), align: 'center', top: true },
        { w: c[2], text: w.position, align: 'center', top: true }, { w: c[3], text: lines(w.summary, (w.highlights || []).map((h) => '- ' + h)), top: true }], 3322)), { box: true, double: true })); });
    if (certs.length) basics.push(() => { out.push(...text(T_.s2, H2, H(3, 3))); const c = [11101, 10539, 10539, 10036];
      out.push(block(null, 0, [head(c, [T_.certKind, T_.certNo, T_.issuer, T_.passDate], 2231)], certs.map((x, i) => row([{ w: c[0], text: num(i, x.name) }, { w: c[1], text: x.number, align: 'center' }, { w: c[2], text: x.issuer, align: 'center' }, { w: c[3], text: dot(x.date), align: 'center' }], 1898)), { box: true, double: true })); });
    if (training.length) basics.push(() => { out.push(...text(T_.s3, H2, H(3, 3))); const c = [9296, 18026, 8730];
      out.push(block(T_.training, 6301, [head(c, [T_.trainName, T_.trainContent, T_.trainHours])], training.map((e) => row([{ w: c[0], text: trainName(e) }, { w: c[1], text: trainContent(e) }, { w: c[2], text: e.credits, align: 'center' }])), { box: true })); });
    if (app.veteranNumber) basics.push(() => { out.push(...text(T_.s4, H2, H(3, 3))); out.push(block(null, 0, [], [row([{ w: 11216, text: T_.veteranNo, head: true }, { w: 31113, text: app.veteranNumber }], 2181)], { box: true })); });
    if (hasDisability) basics.push(() => { out.push(...text(T_.s5, H2, H(3, 3))); const c = [13665, 11924, 16538];
      out.push(block(null, 0, [head(c, [T_.disType, T_.disDegree, T_.disNo], 2231)], [row([{ w: c[0], text: disability.type, align: 'center' }, { w: c[1], text: disability.degree, align: 'center' }, { w: c[2], text: disability.number, align: 'center' }], 2231)], { box: true })); });
    if (basics.length) {
      out.push(...text(T_.basic, H1, Object.assign(H(2, 6), { pageBreakBefore: true }))); // the form starts its details on a new page
      basics.forEach((fn, i) => { if (i) out.push(gap(1200)); fn(); });
    }

    /* ===== 3. 필요시 추가사항: only what was filled in ===== */
    const pubs = (m.publications || []).slice().sort((a, c) => cmp(c.releaseDate, a.releaseDate));
    const awards = (m.awards || []).slice().sort((a, c) => cmp(c.date, a.date));
    const langs = (m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      return [l.language || l.code, l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join(' ');
    });
    const others = [
      langs.length && `${T_.bullet}${T_.languages}: ${langs.join(', ')}`,
      (m.skills || []).length && `${T_.bullet}${T_.skills}: ${m.skills.map((k) => [k.name, (k.keywords || []).length ? `(${k.keywords.join(', ')})` : ''].filter(Boolean).join(' ')).join(', ')}`,
      ...(m.projects || []).map((p) => `${T_.bullet}${T_.projects}: ${[p.name, span(dot, p.startDate, p.endDate) && `(${span(dot, p.startDate, p.endDate)})`].filter(Boolean).join(' ')}${p.description ? ' — ' + p.description : ''}`),
      ...(m.volunteer || []).map((v) => `${T_.bullet}${T_.volunteer}: ${[v.position, v.organization].filter(Boolean).join(', ')}${span(dot, v.startDate, v.endDate) ? ` (${span(dot, v.startDate, v.endDate)})` : ''}`),
    ].filter(Boolean);
    const low = app.lowIncome === 'basicLivelihood' || app.lowIncome === 'singleParent' ? app.lowIncome : '';
    const extras = [];
    if (pubs.length) extras.push(() => {
      out.push(...text(T_.e1, H2, H(3, 2)), ...text(T_.papers, H3, { after: 3, lang: KO }));
      const c = [9228, 6009, 15763, 6505, 4717];
      out.push(block(null, 0, [head(c, [T_.paperTitle, T_.authors, T_.venue, T_.published, T_.remarks], 3268)], pubs.map((p, i) => row([{ w: c[0], text: num(i, p.name) }, { w: c[1] }, { w: c[2], text: p.publisher, align: 'center' }, { w: c[3], text: dot(p.releaseDate), align: 'center' }, { w: c[4] }], 2464)), { box: true }));
      const sums = pubs.filter((p) => p.summary);
      if (sums.length) { out.push(...text(T_.e11, H2, Object.assign(H(3, 3), { before: 10 }))); out.push(block(null, 0, [], sums.map((p) => row([{ w: 42251, text: `${T_.bullet}${p.name || ''}\n${p.summary}`, top: true }], 2040)), { box: true })); }
    });
    if (awards.length) extras.push(() => { out.push(...text(T_.e3, H2, H(3, 3))); const c = [22544, 8981, 10729];
      out.push(block(null, 0, [head(c, [T_.awardWhat, T_.awardDate, T_.awarder], 1948)], awards.map((a, i) => row([{ w: c[0], text: lines(num(i, a.title), a.summary) }, { w: c[1], text: dot(a.date), align: 'center' }, { w: c[2], text: a.awarder, align: 'center' }], 1948)), { box: true })); });
    if (others.length) extras.push(() => { out.push(...text(T_.e4, H2, H(3, 3))); out.push(block(null, 0, [], others.map((o) => row([{ w: 42251, text: o, top: true }], 1600)), { box: true })); });
    if (low) extras.push(() => { out.push(...text(T_.e5, H2, H(3, 3))); const c = [7000, 16622, 18603];
      out.push(block(null, 0, [head(c, [T_.lowKind, T_.lowBasic, T_.lowSingle], 1948)], [row([{ w: c[0], text: T_.lowApplies, head: true }, { w: c[1], text: low === 'basicLivelihood' ? T_.mark : '', align: 'center' }, { w: c[2], text: low === 'singleParent' ? T_.mark : '', align: 'center' }], 1898)], { box: true })); });
    if (extras.length) {
      out.push(...text(T_.extra, H1, Object.assign(H(2, 6), { before: basics.length ? 18 : 0, pageBreakBefore: !basics.length })));
      extras.forEach((fn, i) => { if (i) out.push(gap(1200)); fn(); });
    }

    /* ===== 4. 자기소개서 ===== */
    const answers = ANSWERS.map((k) => app[k] || '');
    if (answers.some(Boolean)) {
      out.push(d.p([Object.assign({ text: T_.essayTitle, lang: KO }, st('sansSemi', 14, INK))], { heading: 1, align: 'center', exact: 3169 * K, after: 474 * K, pageBreakBefore: true, bidi: false }));
      out.push(...text(T_.essayNote, NOTE, { after: 6, lang: KO }));
      T_.questions.forEach((q, i) => {
        if (i) out.push(gap(600));
        const qCell = { content: d.lines(q, Object.assign({ lang: KO }, VAL), { line: VAL.size * 1.4, heading: 3, keepNext: true, bidi: false }), borders: { top: THICK, bottom: THICK, start: THICK, end: THICK }, valign: 'center' };
        const aCell = { content: answers[i] ? d.lines(answers[i], VAL, { line: VAL.size * 1.4 }) : null, borders: { top: THICK, bottom: THICK, start: THICK, end: THICK } };
        out.push(d.table({ cols: [TW], rows: [{ cells: [qCell], height: 1615 * K }, { cells: [aCell], height: 6709 * K, cantSplit: false }], cellMargin: { top: PY, bottom: PY, start: PX, end: PX } }));
      });
    }
    out.push(d.note(st('sans', 6.8, MUTED), { before: 8 }));
  }
  PCV.docxLayouts = PCV.docxLayouts || {};
  PCV.docxLayouts['kr-standard'] = { id: 'kr-standard', face: 'sans', render };
})();
