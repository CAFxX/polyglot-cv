/* 職務経歴書 (Japan) as a Word document (mirrors js/layouts/jp-shokumu.js): A4 with the wide left margin, Mincho
 * (Noto Serif JP) with Source Serif for Latin; ■ items with a rule; per employer a Word table: the company in a shaded
 * row over both columns, then 期間 | 業務内容 (header row) and the period beside the duties; ・ items are real lists. */
(function () {
  'use strict';
  const PCV = window.PCV;
  async function render(d) {
    const { m, b, s, INK, MUTED, mm, st, M } = d;
    const T_ = PCV.layouts['jp-shokumu'].T_, JP = PCV.layouts['jp-rirekisho'].jp;
    d.dir = 'ltr';
    const JA = d.formLang();
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const order = s.jpOrder === 'reverse' || s.jpOrder === 'career' ? s.jpOrder : 'chronological';
    const PW = 595.28, PH = 841.89, X0 = mm(25), X1 = mm(20), W = PW - X0 - X1;
    const BODY = st('serif', 10.5, INK), BOLD = st('serifSemi', 10.5, INK), HEAD = st('serifSemi', 12, INK), SMALL = st('serif', 9, MUTED);
    const SHADE = [0.93, 0.94, 0.95], RULE_C = [0.45, 0.47, 0.5];
    const date = JP.docDate(s);
    const out = d.body;
    d.sect = { size: [PW, PH], margin: { top: mm(20), right: X1, bottom: mm(22), left: X0 }, footerDist: mm(8),
      footer: { parts: ['PAGE', ' / ', 'NUMPAGES'], style: st('serif', 7.5, MUTED), align: 'center' } };
    const LEAD = 1.6, line = (sp, k = LEAD) => sp.size * k;
    const range = (a, e) => (a || e ? `${a ? JP.dateText(a, cal, false) : ''}${T_.tilde}${e ? JP.dateText(e, cal, false) : T_.present}` : '');
    const length = (a, e) => {
      const p = JP.parse(a), q = JP.parse(e || date);
      if (!p || !q || !p.m || !q.m) return '';
      const n = (q.y - p.y) * 12 + q.m - p.m + 1;
      if (n <= 0) return '';
      return (n >= 12 ? Math.floor(n / 12) + T_.years : '') + (n % 12) + T_.months;
    };
    const IB = { start: 4, end: 4 }; // the inner box of a ■ item
    const textRows = (text, style, o = {}) => (text ? d.lines(text, style, Object.assign({ line: line(style), ind: IB }, o)) : []);
    const heading = (t) => d.p([Object.assign({ text: t, lang: JA }, HEAD)], { heading: 2, before: 15, after: 3, exact: 15.6, keepNext: true, border: { bottom: { width: 0.6, color: RULE_C, space: 3 } } });
    const section = (t, paras) => { if (!paras.length) return; out.push(heading(t), ...paras); };
    const numId = d.bulletList({ char: '・', face: 'serif', size: 10.5, indent: 4 + 10.5, hanging: 10.5 });
    const item = (text, o = {}) => d.p([Object.assign({ text }, BODY)], Object.assign({ list: { numId: o.numId || numId }, ind: { start: (o.indent || 4) + 10.5, hanging: 10.5, end: o.end == null ? 4 : o.end }, line: line(BODY) }, o.p));

    /* 標題 (top centre), 日付, 氏名 and contact (right) */
    out.push(d.p([Object.assign({ text: T_.title, lang: JA }, st('serifSemi', 18, INK), { tracking: 6 })], { heading: 1, align: 'center', exact: 34 }));
    const right = (text) => d.p([Object.assign({ text }, BODY)], { align: 'end', exact: 15, bidi: false });
    out.push(right(JP.dateText(date, cal)), right(M.displayName(b)));
    if ([b.phone, b.email].some(Boolean)) out.push(right([b.phone, b.email].filter(Boolean).join('　')));

    const app = b.application || {};
    if (app.position) section(T_.position, textRows(app.position, BODY));
    if (b.summary) section(T_.summary, textRows(b.summary, BODY));

    /* ■略歴 (キャリア式 only): every job on one line, oldest first */
    const byDate = (dir) => (a, c) => dir * (JP.cmp(a.startDate, c.startDate) || JP.cmp(a.endDate || '9999', c.endDate || '9999'));
    const work = (m.work || []).slice();
    if (order === 'career') {
      const PCW = mm(52);
      section(T_.brief, work.slice().sort(byDate(1)).map((w) => d.p([Object.assign({ text: range(w.startDate, w.endDate) }, BODY), { tab: true }, Object.assign({ text: [w.name, w.department, w.position].filter(Boolean).join('　') }, BODY)],
        { ind: { start: 4 + PCW, hanging: PCW, end: 4 }, tabs: [{ type: 'start', pos: 4 + PCW }], line: line(BODY), bidi: false })));
    }

    /* ■職務経歴: one table per employer: company row, 期間 | 業務内容, period | duties */
    const PC = mm(38);
    const rule = { width: 0.6, color: RULE_C };
    const box = { top: rule, bottom: rule, start: rule, end: rule };
    const entry = (w, hl) => {
      const title = w.name || w.position || '';
      const body = [];
      const bp = (text, style, o) => d.lines(text, style, Object.assign({ line: line(style), ind: { start: 8, end: 8 } }, o));
      if (w.description) body.push(...bp(T_.business + w.description, BODY));
      const role = [w.department, w.name ? w.position : ''].filter(Boolean).join('　');
      if (role) body.push(...bp(role, BOLD));
      if (w.summary) body.push(...bp(w.summary, BODY));
      if ((w.highlights || []).length) { body.push(...bp(T_.results, Object.assign({ lang: JA }, BOLD))); body.push(...w.highlights.map((h) => item(h, { indent: 8, end: 8 }))); }
      if (w.endDate && w.endNote) body.push(...bp(T_.leaving + w.endNote, BODY));
      if (w.location) body.push(...bp(w.location, SMALL));
      if (body.length) { body[0] = d.before(body[0], 5); body[body.length - 1] = d.after(body[body.length - 1], 4); }
      const len = length(w.startDate, w.endDate);
      const per = (range(w.startDate, w.endDate).replace(T_.tilde, T_.tilde + '\n') + (len ? `\n（${len}）` : '')).split('\n').filter(Boolean)
        .map((t, i) => d.p([Object.assign({ text: t }, BODY)], { line: BODY.size * 1.5, ind: { start: 6, end: 6 }, before: i ? 0 : 1, bidi: false }));
      const head = d.p([Object.assign({ text: title }, BOLD), ...(w.employmentType ? [Object.assign({ text: `（${w.employmentType}）` }, BODY)] : [])], { heading: hl, exact: 14, ind: { start: 6, end: 6 }, keepNext: true });
      const th = (t) => ({ content: d.p([Object.assign({ text: t, lang: JA }, BODY)], { align: 'center', exact: 14, keepNext: true, bidi: false }), borders: box, valign: 'center' });
      return d.table({ cols: [PC, W - PC], rows: [
        { cells: [{ content: head, span: 2, shade: SHADE, borders: box, valign: 'center' }], height: 20, exact: true },
        { cells: [th(T_.period), th(T_.duties)], height: 16, exact: true, header: true },
        { cells: [{ content: per, borders: box }, { content: body.length ? body : d.p([], { exact: 14 }), borders: box }], cantSplit: false },
      ] });
    };
    const groups = [];
    if (order === 'career') {
      for (const w of work) { const k = w.category || ''; let g = groups.find((x) => x.key === k); if (!g) groups.push(g = { key: k, items: [] }); g.items.push(w); }
      const i = groups.findIndex((g) => !g.key); if (i >= 0 && groups.length > 1) { const [g] = groups.splice(i, 1); g.key = T_.other; groups.push(g); }
    } else groups.push({ key: '', items: work.sort(byDate(order === 'reverse' ? -1 : 1)) });
    let firstEntry = true;
    groups.forEach((g) => g.items.forEach((w, j) => {
      if (firstEntry) out.push(heading(T_.work));
      if (g.key && j === 0) out.push(d.p([Object.assign({ text: `【${g.key}】` }, BOLD)], { heading: 3, before: firstEntry ? 3 : 14, exact: 15.6, ind: { start: 2 }, keepNext: true }));
      else if (!firstEntry) out.push(d.p([], { exact: 10 })); // the gap between two tables (Word joins adjacent tables)
      else out.push(d.p([], { exact: 3 }));
      firstEntry = false;
      out.push(entry(w, g.key ? 4 : 3));
    }));

    /* ■活かせる能力, ■語学力, ■資格・免許, ■プロジェクト経験, ■受賞, ■自己PR */
    const skillRuns = (items) => (items || []).filter((k) => k && k.name).reduce((o, k) => { const p = !k.level && !(k.keywords || []).length; if (!o.length || o[o.length - 1].plain !== p) o.push({ plain: p, items: [] }); o[o.length - 1].items.push(k); return o; }, []);
    section(T_.skills, skillRuns(m.skills).flatMap((r) => (r.plain ? [item(r.items.map((k) => k.name).join('、'))]
      : r.items.map((k) => item([k.name, k.level && `（${k.level}）`].filter(Boolean).join('') + ((k.keywords || []).length ? '：' + k.keywords.join('、') : ''))))));
    section(T_.languages, (m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      const lvl = [l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join('　');
      return item((l.language || l.code || '') + (lvl ? '：' + lvl : ''));
    }));
    section(T_.certs, (m.certificates || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).flatMap((c) => textRows([c.date ? JP.dateText(c.date, cal, false) : '', c.name].filter(Boolean).join('　'), BODY)));
    section(T_.projects, (m.projects || []).flatMap((p) => [item([p.name, range(p.startDate, p.endDate) && `（${range(p.startDate, p.endDate)}）`].filter(Boolean).join('')), ...(p.description ? textRows(p.description, BODY, { ind: { start: 4 + 10.5, end: 4 } }) : [])]));
    section(T_.awards, (m.awards || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).flatMap((a) => textRows([a.date ? JP.dateText(a.date, cal, false) : '', [a.title, a.awarder && `（${a.awarder}）`].filter(Boolean).join('')].filter(Boolean).join('　'), BODY)));
    if (app.selfPR) section(T_.pr, textRows(app.selfPR, BODY));
    out.push(d.p([Object.assign({ text: T_.end, lang: JA }, BODY)], { align: 'end', before: 8, exact: 16, bidi: false }));
    out.push(d.note(st('serif', 6.8, MUTED), { before: 14 }));
  }
  PCV.docxLayouts = PCV.docxLayouts || {};
  PCV.docxLayouts['jp-shokumu'] = { id: 'jp-shokumu', render };
})();
