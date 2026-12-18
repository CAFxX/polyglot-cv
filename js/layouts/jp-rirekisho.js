/* 履歴書 (Japan): the Ministry of Health, Labour and Welfare's model form (厚生労働省履歴書様式例, 2021), A4 × 2 pages.
 * The grid follows the official A4 PDF (measured in mm from each page's top-left corner): 15 + 7 rows of 学歴・職歴,
 * 6 rows of 免許・資格, 志望の動機 and 本人希望記入欄. 性別 is optional free text (blank cell when not given), as the form says.
 * Nothing the form leaves out is printed (nationality, pronouns, family, marital status …). Rows that do not fit the form
 * continue on an extra sheet, with a warning: nothing is dropped and the grid is never squeezed.
 * Years are Western by default; meta.polyglotcv.calendar = "japanese" uses era years (令和8) through Intl. */
(function () {
  'use strict';
  const PCV = window.PCV;

  /* ---------- Japanese dates (shared with jp-shokumu) ---------- */
  /** { y, m, d } of a partial ISO date; null if it is not a date. */
  const parse = (s) => PCV.util.parseDate(s);
  /** Year as printed in the 年 column: "2018" or, with the Japanese calendar, "平成30" / "令和元". For month or year precision,
   *  the era is that of the period's last day, so 2019-04 is 平成31 and 2019-05 is 令和元 (the usual convention). */
  function yearText(p, calendar) {
    if (!p) return '';
    if (calendar !== 'japanese') return String(p.y);
    const d = p.d || (p.m ? new Date(Date.UTC(p.y, p.m, 0)).getUTCDate() : 31);
    const date = new Date(Date.UTC(p.y, (p.m || 12) - 1, d, 12));
    try {
      const parts = new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long', year: 'numeric', timeZone: 'UTC' }).formatToParts(date);
      const era = (parts.find((x) => x.type === 'era') || {}).value || '', yr = (parts.find((x) => x.type === 'year') || {}).value || '';
      return era ? era + (yr === '1' ? '元' : yr) : String(p.y);
    } catch (e) { return String(p.y); }
  }
  /** "2018年4月", "令和元年5月", "2018年4月1日" */
  function dateText(s, calendar, withDay) {
    const p = parse(s);
    if (!p) return String(s || '');
    return yearText(p, calendar) + '年' + (p.m ? p.m + '月' : '') + (p.m && p.d && withDay !== false ? p.d + '日' : '');
  }
  const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
  const docDate = (s) => (parse(s.documentDate) && parse(s.documentDate).d ? s.documentDate : today());
  /** Completed years on `on` (both partial ISO dates), or '' when the precision does not decide it. */
  function age(birth, on) {
    const b = parse(birth), o = parse(on);
    if (!b || !o || !b.m || !o.m) return '';
    let a = o.y - b.y;
    if (o.m < b.m) a--;
    else if (o.m === b.m) { if (!b.d || !o.d) return ''; if (o.d < b.d) a--; }
    return a >= 0 && a < 150 ? String(a) : '';
  }
  const cmp = (a, b) => { const x = parse(a), y = parse(b); if (!x || !y) return x ? -1 : y ? 1 : 0; return x.y - y.y || (x.m || 0) - (y.m || 0) || (x.d || 0) - (y.d || 0); };
  const JP = { parse, yearText, dateText, today, docDate, age, cmp };

  /* ---------- Form texts (printed as on the official form, whatever the resume language) ---------- */
  const T_ = {
    title: '履歴書', asOf: ['年', '月', '日現在'], photo: ['写真をはる位置', '写真をはる必要が', 'ある場合', '1.', '縦', '横', '2.本人単身胸から上', '3.裏面のりづけ'], // sizes left blank, as on the MHLW form
    reading: 'ふりがな', name: '氏名', born: ['年', '月', '日生', '（満', '歳）'], gender: '※性別', address: '現住所', postal: '〒', phone: '電話',
    contact: '連絡先', contactNote: '（現住所以外に連絡を希望する場合のみ記入）', year: '年', month: '月', history: ['学', '歴・', '職', '歴（各別にまとめて書く）'],
    licences: ['免', '許・', '資', '格'], footnote: '※「性別」欄：記載は任意です。未記載とすることも可能です。', motivation: '志望の動機、特技、好きな学科、アピールポイントなど',
    requests: '本人希望記入欄', requestsNote: '（特に給料・職種・勤務時間・勤務地・その他についての希望などがあれば記入）',
    edu: '学歴', work: '職歴', end: '以上', current: '現在に至る', none: 'なし', enter: '入学', graduate: '卒業', complete: '修了', expected: '見込み',
    courses: '履修科目：', withdrawn: '中途退学', enrolled: '在学中', coursework: '単位取得満期退学', join: '入社', leave: '退社', more: '（続き）', eras: '令和平成昭和大正明治元',
  };
  const texts = () => Object.values(T_).flat();

  async function render(ctx) {
    const { T, m, b, s, warnings, INK, MUTED, mm, st, loadImage, doc, tag } = ctx;
    // Structure: H1 履歴書, P date; the personal boxes a Table of two columns (TH label, Scope Row | TD value); 学歴・職歴 and
    // 免許・資格 Tables (TH 年 | 月 | heading, Scope Column; a TR per row; a header repeated on page 2 or an extra sheet is an
    // artifact); 志望の動機 and 本人希望記入欄 an H2 with their text; the photo a Figure, the photo box's instructions (no
    // photo) artifacts. Drawn in reading order: every label before its value, a date's numbers with their 年 月 日.
    // The form's own words are Japanese (Lang ja when the CV's language differs).
    const JA = { lang: tag.form() }, ROW = Object.assign({ A: { O: 'Table', Scope: 'Row' } }, JA), COL = Object.assign({ A: { O: 'Table', Scope: 'Column' } }, JA);
    /** A row of the personal table: label cell(s), then the value cell (o.span: one cell over both columns). */
    const kv = (label, value, o = {}) => tag.el('TR', null, () => {
      if (o.span) { tag.el('TD', { A: { O: 'Table', ColSpan: 2 } }, value); return; }
      tag.el('TH', ROW, label); tag.el('TD', null, value || (() => {}));
    });
    const PW = 595.28, PH = 841.89; // the form is A4 whatever the paper setting
    const X = (v) => mm(v), Y = (v) => PH - mm(v); // mm from the page's top-left corner → PDF points
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const FRAME = 0.96, HAIR = 0.5, DOTS = [0.5, 0.75], GREY = [0.55, 0.55, 0.55]; // ふりがな and 年|月 rules are dotted (MHLW 様式例)
    const LBL = st('serif', 11, INK), LBL10 = st('serif', 10, INK), SMALL = st('serif', 9, INK), TINY = st('serif', 7, INK), VAL = st('serif', 10.5, INK);
    const C = [18.78, 38.26, 47.51, 190.84]; // 年 | 月 | content columns (both pages)

    /** Single line (a string, or spans) with its baseline at `base` mm; align relative to x: 'start' (left edge), 'end'
     *  (right edge), 'center'. */
    const put = (pg, text, x, base, style, align = 'start', tracking) => {
      if (text == null || text === '') return;
      const sp = Array.isArray(text) ? text : [Object.assign({ text: String(text) }, style, tracking ? { tracking } : {})];
      const l = T.layout(sp, 2000, { dir: 'ltr', lead: 1.2 }).lines[0];
      if (!l) return;
      const top = Y(base) + (l.height - l.size) / 2 + l.size * 0.8;
      const x0 = align === 'end' ? X(x) - l.width : align === 'center' ? X(x) - l.width / 2 : X(x);
      T.drawLine(pg, l, top, { x0, x1: x0 + l.width }, 'start', 'ltr');
    };
    /** Free text in a box given in mm. */
    const box = (pg, text, x0, x1, top, bottom, style, o = {}) => (text ? ctx.textBox(pg, text, { x0: X(x0), x1: X(x1), top: Y(top), bottom: bottom == null ? undefined : Y(bottom) }, Object.assign({ style, fit: true }, o)) : null);
    const hline = (pg, x0, x1, y, w = FRAME) => ctx.line(pg, X(x0), Y(y), X(x1), Y(y), { width: w, dash: w === HAIR ? DOTS : undefined });
    const vline = (pg, x, y0, y1, w = FRAME) => ctx.line(pg, X(x), Y(y0), X(x), Y(y1), { width: w, dash: w === HAIR ? DOTS : undefined });
    const frame = (pg, x0, x1, y0, y1, w = FRAME) => ctx.rect(pg, X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1), { width: w });

    const date = docDate(s);
    const p1 = ctx.addPage([PW, PH]);

    /* ---- Page 1: title, date, photo ---- */
    tag.el('H1', JA, () => put(p1, T_.title, 19.8, 34.5, st('serif', 20, INK), 'start', 13.4));
    const dp = parse(date);
    tag.el('P', JA, () => {
      put(p1, yearText(dp, cal), 107.6, 34.6, LBL, 'end'); put(p1, T_.asOf[0], 108.3, 34.6, LBL);
      put(p1, dp.m, 119.3, 34.6, LBL, 'end'); put(p1, T_.asOf[1], 120.0, 34.6, LBL);
      put(p1, dp.d, 130.5, 34.6, LBL, 'end'); put(p1, T_.asOf[2], 131.2, 34.6, LBL);
    });

    let photo = null;
    if (b.image && s.showPhoto !== false) {
      try { const im = await loadImage(b.image); photo = im.type === 'png' ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes); }
      catch (e) { warnings.push({ message: 'The photo could not be loaded (it must be a data URL or a CORS-enabled image URL).', path: 'basics.image' }); }
    }
    const PH0 = [149.83, 180.0, 27.8, 66.47]; // photo box x0, x1, y0, y1
    const photoBox = () => { // after the name: the photo (a Figure), or the empty box with its instructions (artifacts)
      if (photo) { // fitted inside the box (never cropped), centred
        const bw = X(PH0[1]) - X(PH0[0]), bh = Y(PH0[2]) - Y(PH0[3]), k = Math.min(bw / photo.width, bh / photo.height);
        const w = photo.width * k, h = photo.height * k;
        ctx.figure(p1, photo, { x: X(PH0[0]) + (bw - w) / 2, y: Y(PH0[3]) + (bh - h) / 2, width: w, height: h }, ctx.photoAlt);
      } else tag.artifact(() => {
        ctx.rect(p1, X(PH0[0]), Y(PH0[3]), X(PH0[1]) - X(PH0[0]), Y(PH0[2]) - Y(PH0[3]), { stroke: GREY, width: 0.75, dash: [2, 1.5] });
        const ph = T_.photo;
        put(p1, ph[0], 164.9, 35.5, TINY, 'center');
        put(p1, ph[1], 153.1, 42.8, TINY); put(p1, ph[2], 152.6, 46.6, TINY);
        put(p1, ph[3], 152.6, 50.4, TINY); put(p1, ph[4], 156.4, 50.4, TINY); put(p1, ph[5], 156.4, 54.2, TINY);
        put(p1, ph[6], 152.6, 57.3, TINY); put(p1, ph[7], 152.6, 61.1, TINY);
      });
    };

    /* ---- Name, birth date, gender ---- */
    const personal = tag.open('Table');
    frame(p1, 18.78, 134.13, 39.05, 71.85);
    hline(p1, 18.78, 134.13, 44.58, HAIR);
    kv(() => put(p1, T_.reading, 20.3, 43.2, LBL10), b.nameReading && (() => box(p1, b.nameReading, 38, 133, 39.6, 44.4, st('serif', 10, INK), { valign: 'middle', maxLines: 1, minScale: 0.6 })));
    // 氏　名: one word set wide (its first letter carries the gap, so extracted text reads 氏名 without a space)
    const wide = (t, from, to, style) => { const w = T.layout([Object.assign({ text: t[0] }, style)], 2000, {}).lines[0].width; return [Object.assign({ text: t[0] }, style, { tracking: X(to) - X(from) - w }), Object.assign({ text: t.slice(1) }, style)]; };
    kv(() => put(p1, wide(T_.name, 20.3, 33.3, LBL), 20.3, 48.6, LBL), M_name(ctx) && (() => box(p1, M_name(ctx), 38, 132, 45.5, 71.0, st('serif', 24, INK), { valign: 'middle', minScale: 0.5 })));
    frame(p1, 18.78, 134.13, 71.85, 80.95); frame(p1, 134.13, 190.84, 71.85, 80.95);
    const BL = 77.6, bp = parse(b.birthDate);
    kv(null, () => { // the numbers with their 年 月 日: "1992年6月15日生（満34歳）"
      if (bp) {
        // one line, each piece at its place on the form: the gap after a piece is spacing on its last letter (as 氏名's),
        // so extractors that guess the order from the page read "平成4年6月15日生（満34歳）" whole, not in pieces
        const w = (t) => T.layout([Object.assign({ text: String(t) }, LBL)], 2000, {}).lines[0].width;
        const pieces = [[yearText(bp, cal), 55.3, 'end'], [T_.born[0], 55.9], [bp.m, 71.3, 'end'], [T_.born[1], 71.9], [bp.d, 86.5, 'end'], [T_.born[2], 87.1], [T_.born[3], 104.1], [age(b.birthDate, date), 117.5, 'end'], [T_.born[4], 118.1]]
          .filter(([t]) => t != null && t !== '').map(([t, x, al]) => ({ t: String(t), x0: al === 'end' ? X(x) - w(t) : X(x) }));
        const spans = pieces.flatMap((pc, i) => {
          const next = pieces[i + 1], gap = next ? next.x0 - (pc.x0 + w(pc.t)) : 0, ch = Array.from(pc.t);
          return gap > 0.01 ? [...(ch.length > 1 ? [Object.assign({ text: ch.slice(0, -1).join('') }, LBL)] : []), Object.assign({ text: ch[ch.length - 1] }, LBL, { tracking: gap })] : [Object.assign({ text: pc.t }, LBL)];
        });
        put(p1, spans, pieces[0].x0 / (72 / 25.4), BL, LBL);
      } else {
        if (b.birthDate) box(p1, b.birthDate, 21, 54.5, 72.4, 80.4, VAL, { valign: 'middle', maxLines: 1 }); // free text such as "1990年代"
        put(p1, T_.born[0], 55.9, BL, LBL); put(p1, T_.born[1], 71.9, BL, LBL); put(p1, T_.born[2], 87.1, BL, LBL); put(p1, T_.born[3], 104.1, BL, LBL); put(p1, T_.born[4], 118.1, BL, LBL);
      }
    }, { span: true });
    kv(() => put(p1, T_.gender, 134.6, 75.6, LBL), b.gender && (() => box(p1, b.gender, 147, 189.8, 72.3, 80.6, VAL, { valign: 'middle', align: 'center', minScale: 0.6 })));

    /* ---- Address and contact boxes ---- */
    const loc = b.location || {}, alt = b.contactAddress || {};
    const addrBox = (top, label, data, note) => {
      const o = top - 80.95; // offset from the 現住所 box
      frame(p1, 18.78, 155.55, top, top + 22.68); frame(p1, 155.55, 190.84, top, top + 22.68);
      hline(p1, 18.78, 155.55, 86.47 + o, HAIR);
      kv(() => put(p1, T_.reading, 20.3, 85.0 + o, LBL10), data.addressReading && (() => box(p1, data.addressReading, 38, 154, 81.4 + o, 86.3 + o, st('serif', 9, INK), { valign: 'middle', maxLines: 1, minScale: 0.6 })));
      kv(() => { put(p1, label, 20.3, 90.3 + o, LBL); put(p1, T_.postal, 37.3, 90.3 + o, LBL); if (note) put(p1, note, 155.0, 90.0 + o, SMALL, 'end'); },
        (data.postalCode || data.address) && (() => { put(p1, data.postalCode, 41.8, 90.3 + o, LBL); box(p1, data.address, 22, 154, 91.8 + o, 103.3 + o, st('serif', 12, INK), { minScale: 0.6, lead: 1.25 }); }));
      kv(() => put(p1, T_.phone, 158.2, 85.1 + o, LBL), (data.phone || data.email) && (() => {
        box(p1, data.phone, 157, 190, 86.8 + o, 92.6 + o, PCV.util.telStyle(VAL, data.phone), { valign: 'middle', maxLines: 1, minScale: 0.6 });
        box(p1, data.email, 157, 190, 93.0 + o, 103.2 + o, st('serif', 8.5, INK), { minScale: 0.7, lead: 1.2 });
      }));
    };
    addrBox(80.95, T_.address, { addressReading: loc.addressReading, postalCode: loc.postalCode, address: addressText(loc), phone: b.phone, email: b.email });
    addrBox(103.63, T_.contact, { addressReading: alt.addressReading, postalCode: alt.postalCode, address: alt.address, phone: alt.phone, email: alt.email }, T_.contactNote);
    tag.close(personal);
    photoBox();

    /* ---- 学歴・職歴 rows ---- */
    const rows = historyRows(m, cal, date);
    const lic = (m.certificates || []).slice().sort((a, c) => cmp(a.date, c.date)).map((c) => {
      const p = parse(c.date);
      return { y: yearText(p, cal), m: p && p.m ? String(p.m) : '', text: c.name || '', src: ctx.M.entryPath('certificates', c, m.certificates.indexOf(c)) };
    });
    // A row whose text is too wide is shrunk a little, then continues on the next row (without a date).
    const CW = X(189.3) - X(49.4);
    const fitRows = (list) => list.flatMap((r) => {
      if (!r.text || r.align === 'center' || r.align === 'end') return [r];
      let size = 10.5, lines = T.layout(ctx.P(r.text, st('serif', size, INK)), CW, { dir: 'ltr' }).lines;
      if (lines.length > 1) { size = 9.5; lines = T.layout(ctx.P(r.text, st('serif', size, INK)), CW, { dir: 'ltr' }).lines; }
      return lines.map((l, i) => Object.assign({}, i ? { y: '', m: '', src: r.src } : r, { line: l, size }));
    });
    const hist = fitRows(rows), lics = fitRows(lic);
    const drawRow = (pg, r, top, h) => tag.el('TR', null, () => { // top / h in mm
      const mid = top + h / 2 + 1.35;
      tag.el('TD', null, () => put(pg, r.y, (C[0] + C[1]) / 2, mid, VAL, 'center'));
      tag.el('TD', null, () => put(pg, r.m, (C[1] + C[2]) / 2, mid, VAL, 'center'));
      const b2 = { x0: X(49.4), x1: X(189.3) };
      tag.el('TD', null, () => {
        if (r.line) ctx.drawLines(pg, [r.line], Y(top) - (mm(h) - r.line.height) / 2, b2, r.line && ctx.textDir(r.text) === 'rtl' ? 'end' : 'start');
        else if (r.text) tag.el('P', r.align ? JA : null, () => ctx.textBox(pg, r.align === 'center' ? [Object.assign({ text: r.text }, VAL, { tracking: 10.5 })] : r.text, Object.assign(b2, { top: Y(top), bottom: Y(top + h) }), { style: VAL, valign: 'middle', align: r.align || 'auto', maxLines: 1, fit: true })); // 学　歴 / 職　歴 spaced, as in Hello Work's example
      });
    });
    /** The header row of a table (TH 年 | 月 | heading); repeated (page 2, an extra sheet): an artifact. */
    const headRow = (pg, head, hm, repeat) => {
      const th = repeat ? (fn) => fn() : (fn) => tag.el('TH', COL, fn);
      const draw = () => {
        th(() => put(pg, T_.year, (C[0] + C[1]) / 2, hm, LBL, 'center')); th(() => put(pg, T_.month, (C[1] + C[2]) / 2, hm, LBL, 'center'));
        const hl = T.layout(head, 2000, { dir: 'ltr', lead: 1.2 }).lines[0];
        th(() => ctx.drawLines(pg, [hl], Y(hm) + (hl.height - hl.size) / 2 + hl.size * 0.8, { x0: X(C[2]), x1: X(C[3]) }, 'center'));
      };
      if (repeat) tag.pagination(draw); else tag.el('TR', null, draw);
    };
    /** Table with header row `head` (spans) from y0 to y1 (header bottom hb), n rows; returns the rows drawn. */
    const table = (pg, head, y0, hb, y1, n, list, node, repeat) => tag.into(node, () => {
      const rh = (y1 - hb) / n;
      frame(pg, C[0], C[3], y0, y1);
      hline(pg, C[0], C[3], hb);
      for (let i = 1; i < n; i++) hline(pg, C[0], C[3], hb + rh * i);
      vline(pg, C[1], y0, y1, HAIR); vline(pg, C[2], y0, y1);
      headRow(pg, head, (y0 + hb) / 2 + 1.4, repeat);
      const used = list.splice(0, n);
      used.forEach((r, i) => drawRow(pg, r, hb + rh * i, rh));
      return used;
    });
    const tracked = (parts) => parts.map((t, i) => Object.assign({ text: t }, LBL, i % 2 === 0 && i < parts.length - 1 ? { tracking: 10 } : {}));
    const histTable = tag.node('Table'), licTable = tag.node('Table');
    table(p1, tracked(T_.history), 130.12, 137.74, 273.96, 15, hist, histTable);
    tag.el('P', JA, () => put(p1, T_.footnote, 19.3, 279.6, st('serif', 8, INK)));

    /* ---- Page 2 ---- */
    const p2 = ctx.addPage([PW, PH]);
    table(p2, tracked(T_.history), 27.8, 35.46, 99.1, 7, hist, histTable, true);
    table(p2, tracked(T_.licences), 99.1, 106.72, 161.1, 6, lics, licTable);
    frame(p2, C[0], C[3], 99.1, 161.1); // the two tables share one frame
    // 志望の動機… (open box)
    frame(p2, C[0], C[3], 164.91, 226.1); hline(p2, C[0], C[3], 172.1);
    tag.el('H2', JA, () => put(p2, T_.motivation, 23.1, 169.8, LBL10));
    const app = b.application || {};
    const motText = [app.motivation, app.selfPR].filter(Boolean).join('\n\n');
    const motP = tag.node('P'), reqP = tag.node('P');
    const mot = tag.into(motP, () => box(p2, motText, 21.5, 188.5, 174.0, 225.2, VAL, { lead: 1.55, minScale: 0.8 }));
    // 本人希望記入欄 (header + 4 ruled lines)
    frame(p2, C[0], C[3], 229.91, 273.96); hline(p2, C[0], C[3], 237.56);
    for (let i = 1; i < 4; i++) hline(p2, C[0], C[3], 237.56 + 9.1 * i);
    const rq = T.layout([Object.assign({ text: T_.requests }, LBL10), Object.assign({ text: T_.requestsNote }, SMALL)], 2000, { dir: 'ltr', lead: 1.2 }).lines[0];
    tag.el('H2', JA, () => ctx.drawLines(p2, [rq], Y(234.9) + (rq.height - rq.size) / 2 + rq.size * 0.8, { x0: X(21.4), x1: X(190) }));
    let reqRest = [];
    if (app.requests) {
      let k = 1, lines = [];
      const lay = () => ctx.textBox(p2, app.requests, { x0: X(21.5), x1: X(188.5), top: 0 }, { style: st('serif', 10.5 * k, INK), draw: false }).lines;
      lines = lay(); while (lines.length > 4 && k > 0.8) { k -= 0.05; lines = lay(); }
      tag.into(reqP, () => lines.slice(0, 4).forEach((l, i) => ctx.drawLines(p2, [l], Y(237.56 + 9.1 * i) - (mm(9.1) - l.height) / 2, { x0: X(21.5), x1: X(188.5) }, ctx.textDir(app.requests) === 'rtl' ? 'end' : 'start')));
      reqRest = lines.slice(4);
    }

    /* ---- Anything that did not fit continues on an extra sheet (never dropped, never squeezed) ---- */
    const motRest = mot ? mot.rest : [];
    if (hist.length || lics.length || motRest.length || reqRest.length) {
      // one warning per box, on the entry or field where the overflow starts
      const extra = 'did not fit the official form and continue on an extra sheet. Consider shortening them.';
      const rowsNote = (list, what) => {
        if (!list.length) return;
        const at = list.find((r) => r.src);
        warnings.push(Object.assign({ message: `履歴書: ${list.length} ${what} row(s)${at ? (at.text ? `, from “${at.text}” on,` : ', from this entry on,') : ''} ${extra}` }, at ? { path: at.src } : {}));
      };
      rowsNote(hist, '学歴・職歴'); rowsNote(lics, '免許・資格');
      if (motRest.length) warnings.push({ message: `履歴書: the end of 志望の動機 ${extra.replace('continue', 'continues')}`, path: 'basics.application.' + (app.selfPR ? 'selfPR' : 'motivation') });
      if (reqRest.length) warnings.push({ message: `履歴書: the end of 本人希望記入欄 ${extra.replace('continue', 'continues')}`, path: 'basics.application.requests' });
      const f = ctx.flow({ size: [PW, PH], top: mm(27.8), bottom: mm(24) });
      const RH = 9.08, HH = 7.62;
      // (each continues its table or text: the repeated header or label is an artifact)
      const tableRows = (head, list, node) => tag.rows(node, [
        { h: mm(HH), keepNext: true, draw: (pg, top) => {
          const t = (PH - top) / (72 / 25.4);
          frame(pg, C[0], C[3], t, t + HH); vline(pg, C[1], t, t + HH, HAIR); vline(pg, C[2], t, t + HH);
          headRow(pg, head, t + HH / 2 + 1.4, true);
        } },
        ...list.map((r) => ({ h: mm(RH), draw: (pg, top) => {
          const t = (PH - top) / (72 / 25.4);
          frame(pg, C[0], C[3], t, t + RH); vline(pg, C[1], t, t + RH, HAIR); vline(pg, C[2], t, t + RH);
          drawRow(pg, r, t, RH);
        } })),
      ]);
      const textRows = (label, lines, node) => [
        { h: mm(HH), keepNext: true, draw: (pg, top) => { const t = (PH - top) / (72 / 25.4); frame(pg, C[0], C[3], t, t + HH); tag.pagination(() => put(pg, label, 23.1, t + HH / 2 + 1.3, LBL10)); } },
        ...tag.rows(node, lines.map((l, i) => ({ h: l.height + (i === lines.length - 1 ? mm(2) : 0), draw: (pg, top) => {
          const t = (PH - top) / (72 / 25.4), h = (l.height + (i === lines.length - 1 ? mm(2) : 0)) / (72 / 25.4);
          vline(pg, C[0], t, t + h); vline(pg, C[3], t, t + h); if (i === lines.length - 1) hline(pg, C[0], C[3], t + h);
          ctx.drawLines(pg, [l], top, { x0: X(21.5), x1: X(188.5) }, ctx.alignFor(l));
        } }))),
      ];
      const sec = [];
      if (hist.length) sec.push(tableRows([Object.assign({ text: T_.history.join('').replace('（各別にまとめて書く）', '') + T_.more }, LBL)], hist, histTable));
      if (lics.length) sec.push(tableRows([Object.assign({ text: T_.licences.join('') + T_.more }, LBL)], lics, licTable));
      if (motRest.length) sec.push(textRows(T_.motivation + T_.more, motRest, motP));
      if (reqRest.length) sec.push(textRows(T_.requests + T_.more, reqRest, reqP));
      sec.forEach((rowsOf) => { f.gap(mm(3.8)); f.rows(rowsOf); });
      f.note({ x0: X(C[0]), x1: X(C[3]) }, st('serif', 6.8, MUTED), mm(297 - 283));
    } else {
      const n = ctx.noteLayout(X(C[3]) - X(C[0]), st('serif', 6.8, MUTED));
      if (n) ctx.drawNote(p2, n, Y(277.5), { x0: X(C[0]), x1: X(C[3]) });
    }
  }

  const M_name = (ctx) => ctx.M.displayName(ctx.b);
  /** The free-form address as written (lines joined), plus city/region only when they are not already in it. */
  function addressText(loc) {
    const lines = PCV.util.lines(loc.address);
    const tail = [loc.region, loc.city].filter((v) => v && !lines.some((l) => l.includes(v)));
    return tail.concat(lines).join('\n') || '';
  }

  /** Rows of the 学歴・職歴 table, oldest first: 学歴 heading, one row per event, 職歴 heading, 現在に至る, 以上. */
  /** The rows of 学歴・職歴; each row of an entry names it (src: its path, see PCV.model.entryPath). */
  function historyRows(m, cal, date) {
    let src;
    const rows = [], row = (d, text, align) => { const p = parse(d); rows.push({ y: p ? yearText(p, cal) : '', m: p && p.m ? String(p.m) : '', text, align, src }); };
    const at = (sec, e) => PCV.model.entryPath(sec, e, m[sec].indexOf(e));
    const join = (...p) => p.filter(Boolean).join('　');
    const edu = (m.education || []).slice().sort((a, b) => cmp(a.startDate || a.endDate, b.startDate || b.endDate));
    row('', T_.edu, 'center');
    edu.forEach((e) => {
      src = at('education', e);
      // no school and no degree: a short first paragraph of the entry, or its courses after 履修科目; never a blank row
      const first = PCV.util.paragraphs(e.summary)[0] || '';
      const name = [e.institution, e.area, e.studyType].filter(Boolean).join(' ') || (first.length <= 60 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]\s|・|\d{1,2}[.)．）]\s?)/.test(first) ? first : '')
        || ((e.courses || []).length ? T_.courses + e.courses.join('、') : '');
      if (!name && !e.startDate && !e.endDate) return;
      const grad = /大学院|修士|博士|専門職学位|master|doctor|ph\.?d|m\.?sc|mba/i.test([e.institution, e.studyType].join(' '));
      let status = e.status;
      if (!status && e.endDate && cmp(e.endDate, date) > 0) status = 'expected'; // a future end date cannot be completed yet
      if (e.startDate) row(e.startDate, join(name, T_.enter));
      if (status === 'enrolled') row('', T_.enrolled);
      else if (e.endDate) row(e.endDate, join(name, status === 'withdrawn' ? T_.withdrawn : status === 'coursework' ? T_.coursework : (grad ? T_.complete : T_.graduate) + (status === 'expected' ? T_.expected : '')));
      else if (!e.startDate) row('', name);
    });
    src = undefined;
    row('', T_.work, 'center');
    const work = (m.work || []).slice().sort((a, b) => cmp(a.startDate, b.startDate));
    if (!work.length) row('', T_.none);
    work.forEach((w) => {
      src = at('work', w);
      if (!w.name) { row(w.startDate, w.position || w.summary || ''); return; }
      row(w.startDate, join(w.name, w.startNote || T_.join));
      const role = [w.department, w.position].filter(Boolean).join(' ');
      if (role) row('', role);
      if (w.endDate) row(w.endDate, w.endNote || join(w.name, T_.leave));
      else if (w.startDate) row('', T_.current);
    });
    src = undefined;
    row('', T_.end, 'end');
    return rows;
  }

  PCV.layouts = PCV.layouts || {};
  PCV.layouts['jp-rirekisho'] = { id: 'jp-rirekisho', label: '履歴書 (Japan)', description: 'MHLW 2021 model form (厚生労働省履歴書様式例), A4, 2 pages.', lang: 'ja', fontLocale: () => 'ja-JP', cjkSerif: true, // customarily printed in Mincho
    texts, render, jp: JP, T_, historyRows, addressText }; // (the form's words and rows, for js/docx-layouts)
})();
