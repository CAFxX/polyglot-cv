/* 職務経歴書 (Japan). There is no official form ("自由様式"). This follows Hello Work's pamphlet 「職務経歴書の書き方」
 * (ハローワーク, 2020): A4 portrait, horizontal writing; 標題, 日付, 氏名 and 職務経歴 are required, 3–6 further items are chosen
 * from its list (応募職種, 職歴概要, 活かせる能力, 語学力, 資格・免許, プロジェクト経験, 受賞, 自己PR …); body text 10.5–12 pt; a wide
 * left margin for filing. Per employer: 期間 with its length (○年○ヶ月), 勤務先 (full official name), 雇用形態 in brackets,
 * 事業内容 (work[].description), 所属・役職, 業務内容, 【実績】, 退職理由 (work[].endNote).
 * The 職務経歴 style is meta.polyglotcv.jpOrder: "chronological" (編年体式, the pamphlet's default), "reverse" (逆編年体式) or
 * "career" (キャリア式: grouped by work[].category in the order you list them, preceded by a chronological ■略歴).
 * Dates use the same calendar setting as the 履歴書. Never printed: photo, birth date, age, gender. */
(function () {
  'use strict';
  const PCV = window.PCV;
  const T_ = {
    title: '職務経歴書', position: '■応募職種', summary: '■職務要約', brief: '■略歴', work: '■職務経歴', period: '期間', duties: '業務内容', results: '【実績】',
    business: '事業内容：', leaving: '退職理由：', skills: '■活かせる能力', languages: '■語学力', certs: '■資格・免許', projects: '■プロジェクト経験',
    awards: '■受賞', pr: '■自己PR', present: '現在', end: '以上', native: '母語', tilde: '～', years: '年', months: 'ヶ月', other: 'その他',
  };
  const texts = () => Object.values(T_).concat(PCV.layouts['jp-rirekisho'].texts());

  async function render(ctx) {
    const { m, b, s, INK, MUTED, mm, st, M } = ctx;
    const JP = PCV.layouts['jp-rirekisho'].jp;
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const order = s.jpOrder === 'reverse' || s.jpOrder === 'career' ? s.jpOrder : 'chronological';
    const PW = 595.28, PH = 841.89, x0 = mm(25), x1 = PW - mm(20), W = x1 - x0; // wider left margin for filing
    const BODY = st('serif', 10.5, INK), BOLD = st('serifSemi', 10.5, INK), HEAD = st('serifSemi', 12, INK), SMALL = st('serif', 9, MUTED);
    const SHADE = [0.93, 0.94, 0.95], RULE_C = [0.45, 0.47, 0.5];
    const date = JP.docDate(s);
    const f = ctx.flow({ size: [PW, PH], top: mm(20), bottom: mm(22) });
    const lay = (text, style, width, lead = 1.6) => ctx.textBox(null, text, { x0: 0, x1: width, top: 0 }, { style, lead, draw: false }).lines;
    const range = (a, e) => (a || e ? `${a ? JP.dateText(a, cal, false) : ''}${T_.tilde}${e ? JP.dateText(e, cal, false) : T_.present}` : '');
    /** Length of a period as the pamphlet writes it ("2年0ヶ月"), counting both the first and the last month; '' unless both months are known. */
    const length = (a, e) => {
      const p = JP.parse(a), q = JP.parse(e || date);
      if (!p || !q || !p.m || !q.m) return '';
      const n = (q.y - p.y) * 12 + q.m - p.m + 1;
      if (n <= 0) return '';
      return (n >= 12 ? Math.floor(n / 12) + T_.years : '') + (n % 12) + T_.months;
    };
    const auto = (l) => ctx.alignFor(l);
    const textRows = (text, style, box, lead) => lay(text, style, box.x1 - box.x0, lead).map((l) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, box, auto(l)) }));
    const heading = (t) => ({ h: 24, keepNext: true, draw: (pg, top) => {
      ctx.textBox(pg, t, { x0, x1, top: top - 3 }, { style: HEAD, lead: 1.3 });
      ctx.line(pg, x0, top - 21, x1, top - 21, { width: 0.6, color: RULE_C });
    } });
    const gap = (h) => ({ h, draw() {} });
    const section = (t, rows) => { if (!rows.length) return; f.gap(12); f.rows([heading(t), ...rows]); };
    const bullets = (items, box) => (items || []).flatMap((it) => lay('・' + it, BODY, box.x1 - box.x0).map((l, i) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, i ? { x0: box.x0 + 10.5, x1: box.x1 } : box, auto(l)) })));

    /* 標題 (top centre), 日付, 氏名 and contact (right) */
    f.newPage();
    f.rows([{ h: 34, draw: (pg, top) => ctx.textBox(pg, [Object.assign({ text: T_.title }, st('serifSemi', 18, INK), { tracking: 6 })], { x0, x1, top }, { align: 'center', lead: 1.3 }) }]);
    const right = (text, style) => ({ h: 15, draw: (pg, top) => ctx.textBox(pg, text, { x0, x1, top }, { style, align: 'end', lead: 1.4 }) });
    f.rows([right(JP.dateText(date, cal), BODY), right(M.displayName(b), BODY), ...([b.phone, b.email].some(Boolean) ? [right([b.phone, b.email].filter(Boolean).map((t) => '‎' + t).join('　'), BODY)] : [])]);

    const ib = { x0: x0 + 4, x1: x1 - 4 };
    const app = b.application || {};
    /* ■応募職種, ■職務要約 */
    if (app.position) section(T_.position, textRows(app.position, BODY, ib));
    if (b.summary) section(T_.summary, textRows(b.summary, BODY, ib));

    /* ■略歴 (キャリア式 only): every job on one line, oldest first */
    const byDate = (dir) => (a, c) => dir * (JP.cmp(a.startDate, c.startDate) || JP.cmp(a.endDate || '9999', c.endDate || '9999'));
    const work = (m.work || []).slice();
    if (order === 'career') {
      const PCW = mm(52);
      section(T_.brief, work.slice().sort(byDate(1)).flatMap((w) => {
        const left = lay(range(w.startDate, w.endDate), BODY, PCW), body = lay([w.name, w.department, w.position].filter(Boolean).join('　'), BODY, W - PCW - 8);
        const n = Math.max(left.length, body.length);
        return Array.from({ length: n }, (_, i) => {
          const l = left[i], r = body[i], h = Math.max(l ? l.height : 0, r ? r.height : 0);
          return { h, draw: (pg, top) => { if (l) ctx.drawLines(pg, [l], top, { x0: ib.x0, x1: ib.x0 + PCW }, 'start'); if (r) ctx.drawLines(pg, [r], top, { x0: ib.x0 + PCW, x1: ib.x1 }, auto(r)); } };
        });
      }));
    }

    /* ■職務経歴: one boxed table per employer (期間 | 業務内容) */
    const PC = mm(38); // 期間 column
    const entry = (w) => {
      const title = w.name || w.position || '';
      const head = { h: 20, keepNext: true, draw: (pg, top) => {
        ctx.rect(pg, x0, top - 20, W, 20, { fill: SHADE, stroke: RULE_C, width: 0.6 });
        ctx.textBox(pg, [Object.assign({ text: title }, BOLD), ...(w.employmentType ? [Object.assign({ text: `（${w.employmentType}）` }, BODY)] : [])], { x0: x0 + 6, x1: x1 - 6, top: top - 1, bottom: top - 19 }, { valign: 'middle', maxLines: 1, fit: true, minScale: 0.75 });
      } };
      const sub = { h: 16, keepNext: true, draw: (pg, top) => {
        ctx.rect(pg, x0, top - 16, W, 16, { stroke: RULE_C, width: 0.6 });
        ctx.line(pg, x0 + PC, top, x0 + PC, top - 16, { width: 0.6, color: RULE_C });
        ctx.textBox(pg, T_.period, { x0, x1: x0 + PC, top, bottom: top - 16 }, { style: BODY, align: 'center', valign: 'middle' });
        ctx.textBox(pg, T_.duties, { x0: x0 + PC, x1, top, bottom: top - 16 }, { style: BODY, align: 'center', valign: 'middle' });
      } };
      const box = { x0: x0 + PC + 8, x1: x1 - 8 };
      const lines = [];
      if (w.description) lines.push(...textRows(T_.business + w.description, BODY, box));
      const role = [w.department, w.name ? w.position : ''].filter(Boolean).join('　');
      if (role) lines.push(...textRows(role, BOLD, box));
      if (w.summary) lines.push(...textRows(w.summary, BODY, box));
      if ((w.highlights || []).length) { lines.push(...textRows(T_.results, BOLD, box)); lines.push(...bullets(w.highlights, box)); }
      if (w.endDate && w.endNote) lines.push(...textRows(T_.leaving + w.endNote, BODY, box));
      if (w.location) lines.push(...textRows(w.location, SMALL, box));
      if (!lines.length) lines.push(gap(14));
      const len = length(w.startDate, w.endDate);
      const per = lay(range(w.startDate, w.endDate).replace(T_.tilde, T_.tilde + '\n') + (len ? `\n（${len}）` : ''), BODY, PC - 12, 1.5);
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
    };
    const groupTitle = (t) => ({ h: 20, keepNext: true, draw: (pg, top) => ctx.textBox(pg, `【${t}】`, { x0: x0 + 2, x1, top: top - 3 }, { style: BOLD, lead: 1.3 }) });
    // キャリア式: groups (work[].category) in the order you list them, entries in your order within a group
    const groups = [];
    if (order === 'career') {
      for (const w of work) { const k = w.category || ''; let g = groups.find((x) => x.key === k); if (!g) groups.push(g = { key: k, items: [] }); g.items.push(w); }
      const i = groups.findIndex((g) => !g.key); if (i >= 0 && groups.length > 1) { const [g] = groups.splice(i, 1); g.key = T_.other; groups.push(g); }
    } else groups.push({ key: '', items: work.sort(byDate(order === 'reverse' ? -1 : 1)) });
    let firstEntry = true;
    groups.forEach((g) => g.items.forEach((w, j) => {
      const rows = entry(w);
      if (j === 0 && g.key) rows.unshift(groupTitle(g.key));
      if (firstEntry) { f.gap(12); rows.unshift(heading(T_.work)); } else f.gap(j === 0 && g.key ? 14 : 10);
      firstEntry = false;
      f.rows(rows); // keep the section heading with the first employer; an employer starts a new page only if it does not fit
    }));

    /* ■活かせる能力, ■語学力, ■資格・免許, ■プロジェクト経験, ■受賞, ■自己PR */
    /** Consecutive skills split into runs: names alone (no level, no keywords) and the others; order kept. */
    const skillRuns = (items) => (items || []).filter((k) => k && k.name).reduce((out, k) => { const p = !k.level && !(k.keywords || []).length; if (!out.length || out[out.length - 1].plain !== p) out.push({ plain: p, items: [] }); out[out.length - 1].items.push(k); return out; }, []);
    section(T_.skills, skillRuns(m.skills).flatMap((r) => (r.plain ? textRows('・' + r.items.map((k) => k.name).join('、'), BODY, ib) // names alone: one wrapping row
      : r.items.flatMap((k) => textRows('・' + [k.name, k.level && `（${k.level}）`].filter(Boolean).join('') + ((k.keywords || []).length ? '：' + k.keywords.join('、') : ''), BODY, ib)))));
    section(T_.languages, (m.languages || []).flatMap((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      const lvl = [l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join('　');
      return textRows('・' + (l.language || l.code || '') + (lvl ? '：' + lvl : ''), BODY, ib);
    }));
    section(T_.certs, (m.certificates || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).flatMap((c) => textRows([c.date ? JP.dateText(c.date, cal, false) : '', c.name].filter(Boolean).join('　'), BODY, ib)));
    section(T_.projects, (m.projects || []).flatMap((p) => [...textRows('・' + [p.name, range(p.startDate, p.endDate) && `（${range(p.startDate, p.endDate)}）`].filter(Boolean).join(''), BODY, ib), ...(p.description ? textRows(p.description, BODY, { x0: ib.x0 + 10.5, x1: ib.x1 }) : [])]));
    section(T_.awards, (m.awards || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).flatMap((a) => textRows([a.date ? JP.dateText(a.date, cal, false) : '', [a.title, a.awarder && `（${a.awarder}）`].filter(Boolean).join('')].filter(Boolean).join('　'), BODY, ib)));
    if (app.selfPR) section(T_.pr, textRows(app.selfPR, BODY, ib));
    f.gap(8);
    f.rows([{ h: 16, draw: (pg, top) => ctx.textBox(pg, T_.end, { x0, x1, top }, { style: BODY, align: 'end' }) }]);

    f.note({ x0, x1 }, st('serif', 6.8, MUTED), mm(14));
    const n = ctx.pages.length;
    if (n > 1) ctx.pages.forEach((pg, i) => ctx.textBox(pg, `${i + 1} / ${n}`, { x0, x1, top: mm(11) }, { style: st('serif', 7.5, MUTED), align: 'center' }));
  }

  PCV.layouts = PCV.layouts || {};
  PCV.layouts['jp-shokumu'] = { id: 'jp-shokumu', label: '職務経歴書 (Japan)', description: 'Japanese career history (職務経歴書), A4, after Hello Work’s guide: 編年体式, 逆編年体式 or キャリア式.', fontLocale: () => 'ja-JP', cjkSerif: true, // customarily printed in Mincho
    texts, render };
})();
