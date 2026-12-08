/* 職務経歴書 (Japan). There is no official form; this follows the conventional order of Hello Work's examples and agency
 * templates: title, 現在 date and name, ■職務要約, ■職務経歴 (one boxed table per employer: 期間 | 業務内容),
 * ■活かせる経験・知識・技術, ■語学, ■資格・免許, ■自己PR, 以上. Reverse-chronological by default
 * (meta.polyglotcv.jpOrder = "chronological" for oldest first). Dates use the same calendar setting as the 履歴書. */
(function () {
  'use strict';
  const PCV = window.PCV;
  const T_ = {
    title: '職務経歴書', asOf: '現在', name: '氏名', summary: '■職務要約', work: '■職務経歴', period: '期間', duties: '業務内容', results: '【実績】',
    type: '雇用形態：', skills: '■活かせる経験・知識・技術', languages: '■語学', certs: '■資格・免許', pr: '■自己PR', projects: '■主なプロジェクト',
    present: '現在', end: '以上', native: '母語', tilde: '～', page: 'ページ',
  };
  const texts = () => Object.values(T_).concat(PCV.layouts['jp-rirekisho'].texts());

  async function render(ctx) {
    const { T, m, b, s, INK, MUTED, mm, st, M } = ctx;
    const JP = PCV.layouts['jp-rirekisho'].jp;
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const PW = 595.28, PH = 841.89, MX = mm(20), x0 = MX, x1 = PW - MX, W = x1 - x0;
    const BODY = st('serif', 10, INK), BOLD = st('serifSemi', 10, INK), HEAD = st('serifSemi', 11.5, INK), SMALL = st('serif', 8.5, MUTED);
    const SHADE = [0.93, 0.94, 0.95], RULE_C = [0.45, 0.47, 0.5];
    const f = ctx.flow({ size: [PW, PH], top: mm(20), bottom: mm(22) });
    const lay = (text, style, width, lead = 1.6) => ctx.textBox(null, text, { x0: 0, x1: width, top: 0 }, { style, lead, draw: false }).lines;
    const range = (a, e) => (a || e ? `${a ? JP.dateText(a, cal, false) : ''}${T_.tilde}${e ? JP.dateText(e, cal, false) : T_.present}` : '');
    const auto = (l) => ctx.alignFor(l);
    const textRows = (text, style, box, lead) => lay(text, style, box.x1 - box.x0, lead).map((l) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, box, auto(l)) }));
    const heading = (t) => ({ h: 24, keepNext: true, draw: (pg, top) => {
      ctx.textBox(pg, t, { x0, x1, top: top - 4 }, { style: HEAD, lead: 1.3 });
      ctx.line(pg, x0, top - 21, x1, top - 21, { width: 0.6, color: RULE_C });
    } });
    const gap = (h) => ({ h, draw() {} });
    const section = (t, rows) => { if (!rows.length) return; f.gap(12); f.rows([heading(t), ...rows]); };
    const bullets = (items, box) => (items || []).flatMap((it) => lay('・' + it, BODY, box.x1 - box.x0 - 0).map((l, i) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, i ? { x0: box.x0 + 10, x1: box.x1 } : box, auto(l)) })));

    /* Title, date, name */
    f.newPage();
    f.rows([{ h: 34, draw: (pg, top) => ctx.textBox(pg, [Object.assign({ text: T_.title }, st('serifSemi', 17, INK), { tracking: 6 })], { x0, x1, top }, { align: 'center', lead: 1.3 }) }]);
    const date = JP.docDate(s);
    f.rows([
      { h: 15, draw: (pg, top) => ctx.textBox(pg, JP.dateText(date, cal) + T_.asOf, { x0, x1, top }, { style: BODY, align: 'end', lead: 1.4 }) },
      { h: 15, draw: (pg, top) => ctx.textBox(pg, [Object.assign({ text: T_.name + '　' }, BODY), Object.assign({ text: M.displayName(b) }, BODY)], { x0, x1, top }, { align: 'end', lead: 1.4 }) },
    ]);

    /* ■職務要約 */
    if (b.summary) section(T_.summary, textRows(b.summary, BODY, { x0: x0 + 4, x1: x1 - 4 }));

    /* ■職務経歴: one boxed table per employer */
    const reverse = s.jpOrder !== 'chronological';
    const work = (m.work || []).slice().sort((a, c) => (reverse ? -1 : 1) * (JP.cmp(a.startDate, c.startDate) || JP.cmp(a.endDate || '9999', c.endDate || '9999')));
    const PC = mm(38); // 期間 column
    const entries = work.map((w) => {
      const title = w.name || w.position || '';
      const head = { h: 20, keepNext: true, draw: (pg, top) => {
        ctx.rect(pg, x0, top - 20, W, 20, { fill: SHADE, stroke: RULE_C, width: 0.6 });
        const r = range(w.startDate, w.endDate);
        ctx.textBox(pg, [Object.assign({ text: title }, BOLD), ...(r ? [Object.assign({ text: `（${r}）` }, BODY)] : [])], { x0: x0 + 6, x1: x1 - 6 - (w.employmentType ? 110 : 0), top: top - 1, bottom: top - 19 }, { valign: 'middle', maxLines: 1, fit: true, minScale: 0.75 });
        if (w.employmentType) ctx.textBox(pg, T_.type + w.employmentType, { x0: x1 - 116, x1: x1 - 6, top: top - 1, bottom: top - 19 }, { style: BODY, valign: 'middle', align: 'end', maxLines: 1, fit: true });
      } };
      const sub = { h: 16, keepNext: true, draw: (pg, top) => {
        ctx.rect(pg, x0, top - 16, W, 16, { stroke: RULE_C, width: 0.6 });
        ctx.line(pg, x0 + PC, top, x0 + PC, top - 16, { width: 0.6, color: RULE_C });
        ctx.textBox(pg, T_.period, { x0, x1: x0 + PC, top, bottom: top - 16 }, { style: BODY, align: 'center', valign: 'middle' });
        ctx.textBox(pg, T_.duties, { x0: x0 + PC, x1, top, bottom: top - 16 }, { style: BODY, align: 'center', valign: 'middle' });
      } };
      const box = { x0: x0 + PC + 8, x1: x1 - 8 };
      const lines = [];
      const role = [w.department, w.name ? w.position : ''].filter(Boolean).join('　');
      if (role) lines.push(...textRows(role, BOLD, box));
      if (w.summary) lines.push(...textRows(w.summary, BODY, box));
      if ((w.highlights || []).length) { lines.push(...textRows(T_.results, BOLD, box)); lines.push(...bullets(w.highlights, box)); }
      if (w.location) lines.push(...textRows(w.location, SMALL, box));
      if (!lines.length) lines.push(gap(14));
      const per = lay(range(w.startDate, w.endDate).replace(T_.tilde, T_.tilde + '\n'), BODY, PC - 12, 1.5);
      // body rows carry the table's side rules; the period is drawn beside the first rows
      const perH = per.reduce((a, l) => a + l.height, 0) + 2, linesH = lines.reduce((a, r) => a + r.h, 0);
      const body = [gap(5), ...lines, gap(Math.max(6, perH - 5 - linesH + 4))].map((r, i, all) => ({ h: r.h, keepNext: i < 2, draw: (pg, top, first) => {
        ctx.line(pg, x0, top, x0, top - r.h, { width: 0.6, color: RULE_C }); ctx.line(pg, x1, top, x1, top - r.h, { width: 0.6, color: RULE_C });
        ctx.line(pg, x0 + PC, top, x0 + PC, top - r.h, { width: 0.6, color: RULE_C });
        if (first && i) ctx.line(pg, x0, top, x1, top, { width: 0.6, color: RULE_C }); // table continued from the previous page
        if (i === 0) ctx.drawLines(pg, per, top - 1, { x0: x0 + 6, x1: x0 + PC - 6 }, 'start');
        r.draw(pg, top);
        if (i === all.length - 1) ctx.line(pg, x0, top - r.h, x1, top - r.h, { width: 0.6, color: RULE_C });
      } }));
      return [head, sub, ...body];
    });
    if (entries.length) {
      f.gap(12);
      // keep the section heading with the first employer; each employer starts a new page only if it does not fit
      entries.forEach((e, i) => { if (i) f.gap(10); f.rows(i ? e : [heading(T_.work), ...e]); });
    }

    /* ■活かせる経験・知識・技術, ■語学, ■資格・免許, ■自己PR */
    const ib = { x0: x0 + 4, x1: x1 - 4 };
    section(T_.skills, (m.skills || []).flatMap((k) => textRows('・' + [k.name, k.level && `（${k.level}）`].filter(Boolean).join('') + ((k.keywords || []).length ? '：' + k.keywords.join('、') : ''), BODY, ib)));
    section(T_.languages, (m.languages || []).flatMap((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      const lvl = [l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join('　');
      return textRows('・' + (l.language || l.code || '') + (lvl ? '：' + lvl : ''), BODY, ib);
    }));
    section(T_.certs, (m.certificates || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).flatMap((c) => textRows([c.date ? JP.dateText(c.date, cal, false) : '', c.name].filter(Boolean).join('　'), BODY, ib)));
    section(T_.projects, (m.projects || []).flatMap((p) => [...textRows('・' + [p.name, range(p.startDate, p.endDate) && `（${range(p.startDate, p.endDate)}）`].filter(Boolean).join(''), BODY, ib), ...(p.description ? textRows(p.description, BODY, { x0: ib.x0 + 10, x1: ib.x1 }) : [])]));
    const app = b.application || {};
    if (app.selfPR) section(T_.pr, textRows(app.selfPR, BODY, ib));
    f.gap(8);
    f.rows([{ h: 16, draw: (pg, top) => ctx.textBox(pg, T_.end, { x0, x1, top }, { style: BODY, align: 'end' }) }]);

    f.note({ x0, x1 }, st('serif', 6.8, MUTED), mm(14));
    const n = ctx.pages.length;
    if (n > 1) ctx.pages.forEach((pg, i) => ctx.textBox(pg, `${i + 1} / ${n}`, { x0, x1, top: mm(11) }, { style: st('serif', 7.5, MUTED), align: 'center' }));
  }

  PCV.layouts = PCV.layouts || {};
  PCV.layouts['jp-shokumu'] = { id: 'jp-shokumu', label: '職務経歴書 (Japan)', description: 'Japanese career history (職務経歴書), A4.', fontLocale: () => 'ja-JP', cjkSerif: true, // customarily printed in Mincho
    texts, render };
})();
