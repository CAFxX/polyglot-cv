/* 이력서 (Korea): the Ministry of Employment and Labor's standard resume (표준이력서 / 기초심사자료 표준양식) as boxed HWP-style
 * tables, career and qualifications before education: 인적사항 → 주요 경력사항 → 자격증 및 특기사항 → 학력사항 (교육사항 in
 * blind mode) → 자기소개 등 활동사항 → 확인 문구, date and signature line.
 * The Fair Hiring Procedure Act (채용절차법 Art. 4-3) bars asking for physical traits, home region, marital status and family
 * data; the standard form also drops the photo, birth date and gender. This layout therefore never prints basics.image,
 * birthDate, gender or nationalities. meta.polyglotcv.blind = true also leaves out school names (블라인드 채용). */
(function () {
  'use strict';
  const PCV = window.PCV;
  const T_ = {
    title: '이력서', personal: '인적사항', position: '지원분야', name: '성명', altName: '영문 성명', address: '주소', contact: '연락처', mobile: '휴대전화', email: '전자우편',
    career: '주요 경력사항', employer: '근무처', period: '근무기간', months: '근무월수', jobTitle: '직위', results: '주요 업무실적',
    certs: '자격증 및 특기사항', certName: '자격종목', issuer: '발급기관', certNo: '자격증번호', certDate: '취득일자', special: '특기사항',
    edu: '학력사항', eduPeriod: '기간', school: '학교명', major: '전공', status: '졸업구분', training: '교육사항', course: '교육과정명', degree: '학위·이수', content: '주요내용',
    about: '자기소개 등 활동사항', confirm: '위 사항은 사실과 다름이 없음을 확인합니다.', y: '년', m: '월', d: '일', applicant: '지원자', sign: '(서명)', present: '현재', monthUnit: '개월',
    completed: '졸업', expected: '졸업예정', withdrawn: '중퇴', enrolled: '재학', languages: '외국어', skills: '보유 기술', native: '모국어', projects: '프로젝트', volunteer: '봉사 활동', none: '해당 없음',
  };
  const texts = () => Object.values(T_);

  async function render(ctx) {
    const { T, m, b, s, warnings, INK, MUTED, mm, st, M, U } = ctx;
    const PW = 595.28, PH = 841.89, x0 = mm(20), x1 = PW - mm(20), W = x1 - x0;
    const BODY = st('sans', 9.5, INK), LABEL = st('sansSemi', 9.5, INK), HEAD = st('sansSemi', 11.5, INK);
    const SHADE = [0.92, 0.93, 0.94], LINE = { width: 0.6, color: [0.3, 0.3, 0.32] }, PAD = 5;
    const blind = !!s.blind;
    const f = ctx.flow({ size: [PW, PH], top: mm(20), bottom: mm(22) });
    const parse = U.parseDate;
    const cmp = (a, c) => { const p = parse(a), q = parse(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0) || (p.d || 0) - (q.d || 0); };
    const ym = (d) => { const p = parse(d); return p ? (p.m ? `${p.y}.${String(p.m).padStart(2, '0')}` : String(p.y)) : String(d || ''); };
    const ymd = (d) => { const p = parse(d); return p && p.d ? `${ym(d)}.${String(p.d).padStart(2, '0')}` : ym(d); };
    const range = (a, e, ongoing = true) => (a || e ? `${a ? ym(a) : ''} ~ ${e ? ym(e) : ongoing ? T_.present : ''}`.trim() : '');
    const today = (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; })();
    const docP = parse(s.documentDate) && parse(s.documentDate).d ? parse(s.documentDate) : today;
    /** Months worked, counting the first and last month (2019.03 ~ 2023.02 = 48). Only when both months are known. */
    const months = (a, e) => { const p = parse(a), q = e ? parse(e) : docP; if (!p || !q || !p.m || !q.m) return ''; const n = (q.y - p.y) * 12 + q.m - p.m + 1; return n > 0 ? n + T_.monthUnit : ''; };

    /* Boxed table rows: cols = widths (pt); cells = [{ text, label, align }]. Every cell wraps; a row is as tall as its tallest cell. */
    const cellLines = (c, w) => (c.text ? ctx.textBox(null, String(c.text), { x0: 0, x1: w - 2 * PAD, top: 0 }, { style: c.label ? LABEL : BODY, lead: 1.45, draw: false }).lines : []);
    const row = (cols, cells, o = {}) => {
      const lines = cells.map((c, i) => cellLines(c, cols[i]));
      const h = Math.max(o.min || 20, ...lines.map((ls) => ls.reduce((a, l) => a + l.height, 0) + 2 * PAD - 1));
      return { h, keepNext: o.keepNext, draw: (pg, top, first) => {
        let x = x0;
        cells.forEach((c, i) => {
          const w = cols[i];
          ctx.rect(pg, x, top - h, w, h, Object.assign({ fill: c.label ? SHADE : undefined, stroke: LINE.color, width: LINE.width }));
          const lh = lines[i].reduce((a, l) => a + l.height, 0);
          const al = c.align || (c.label ? 'center' : ctx.textDir(c.text) === 'rtl' ? 'end' : 'start');
          ctx.drawLines(pg, lines[i], top - (c.label || c.middle ? (h - lh) / 2 : PAD - 0.5), { x0: x + PAD, x1: x + w - PAD }, al);
          x += w;
        });
        void first;
      } };
    };
    const header = (cols, labels) => row(cols, labels.map((t) => ({ text: t, label: true })), { keepNext: true, min: 20 });
    const title = (t) => ({ h: 22, keepNext: true, draw: (pg, top) => ctx.textBox(pg, '■ ' + t, { x0, x1, top: top - 2 }, { style: HEAD, lead: 1.3 }) });
    const section = (t, rows) => { if (!rows.length) return; f.gap(14); f.rows([title(t), ...rows]); };
    const lines = (...v) => v.flat().filter(Boolean).join('\n');

    /* Title */
    f.newPage();
    f.rows([{ h: 44, draw: (pg, top) => ctx.textBox(pg, [Object.assign({ text: T_.title }, st('sansSemi', 20, INK), { tracking: 14 })], { x0, x1, top }, { align: 'center', lead: 1.3 }) }]);

    /* 인적사항 (no photo, birth date, gender) */
    const app = b.application || {}, loc = b.location || {};
    const L1 = mm(30), half = (W - L1) / 2, L2 = mm(22);
    const addr = [U.lines(loc.address).join(' '), loc.postalCode && !String(loc.address || '').includes(loc.postalCode) ? `(${loc.postalCode})` : ''].filter(Boolean).join(' ') || M.locationText(loc, 'ko-KR', { withAddress: false });
    const personal = [];
    if (app.position) personal.push(row([L1, W - L1], [{ text: T_.position, label: true }, { text: app.position }]));
    personal.push(b.altName ? row([L1, half - L2, L2, half], [{ text: T_.name, label: true }, { text: M.displayName(b) }, { text: T_.altName, label: true }, { text: b.altName }])
      : row([L1, W - L1], [{ text: T_.name, label: true }, { text: M.displayName(b) }]));
    personal.push(row([L1, W - L1], [{ text: T_.address, label: true }, { text: addr }]));
    personal.push(row([L1, L2, half - L2, L2, half - L2], [{ text: T_.contact, label: true }, { text: T_.mobile, label: true }, { text: b.phone ? '‎' + b.phone : '' }, { text: T_.email, label: true }, { text: b.email ? '‎' + b.email : '' }]));
    section(T_.personal, personal);
    if (blind && /\.(ac\.[a-z]{2}|edu)(\.[a-z]{2})?$/i.test(b.email || '')) warnings.push('이력서 (blind): your e-mail address may reveal your school; consider another address.');

    /* 주요 경력사항, newest first */
    const wc = [mm(32), mm(33), mm(17), mm(26)]; wc.push(W - wc.reduce((a, c) => a + c, 0));
    const work = (m.work || []).slice().sort((a, c) => cmp(c.startDate, a.startDate));
    section(T_.career, work.length ? [header(wc, [T_.employer, T_.period, T_.months, T_.jobTitle, T_.results]), ...work.map((w) => row(wc, [
      { text: lines(w.name, w.department) }, { text: range(w.startDate, w.endDate), align: 'center' }, { text: months(w.startDate, w.endDate), align: 'center' }, { text: w.position },
      { text: lines(w.summary, (w.highlights || []).map((h) => '- ' + h)) }]))] : [row([W], [{ text: T_.none }])]);

    /* 자격증 및 특기사항 */
    const cc = [mm(56), mm(40), mm(38)]; cc.push(W - cc.reduce((a, c) => a + c, 0));
    const certs = (m.certificates || []).slice().sort((a, c) => cmp(c.date, a.date));
    const langs = (m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      return [l.language || l.code, l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join(' ');
    });
    const skills = (m.skills || []).map((k) => [k.name, (k.keywords || []).length ? `(${k.keywords.join(', ')})` : ''].filter(Boolean).join(' '));
    const special = lines(langs.length && `${T_.languages}: ${langs.join(', ')}`, skills.length && `${T_.skills}: ${skills.join(', ')}`);
    const certRows = certs.length ? [header(cc, [T_.certName, T_.issuer, T_.certNo, T_.certDate]), ...certs.map((c) => row(cc, [{ text: c.name }, { text: c.issuer }, { text: c.number, align: 'center' }, { text: c.date ? ymd(c.date) : '', align: 'center' }]))] : [];
    if (special) certRows.push(row([mm(30), W - mm(30)], [{ text: T_.special, label: true }, { text: special }]));
    section(T_.certs, certRows);

    /* 학력사항 (교육사항 without school names in blind mode), newest first */
    const edu = (m.education || []).slice().sort((a, c) => cmp(c.endDate || c.startDate, a.endDate || a.startDate));
    const statusOf = (e) => { let st2 = e.status; if (!st2 && e.endDate) st2 = cmp(e.endDate, `${docP.y}-${String(docP.m).padStart(2, '0')}-${String(docP.d).padStart(2, '0')}`) > 0 ? 'expected' : 'completed'; return st2 ? T_[st2] : ''; };
    if (blind) {
      const ec = [mm(34), mm(58), mm(28)]; ec.push(W - ec.reduce((a, c) => a + c, 0));
      section(T_.training, edu.length ? [header(ec, [T_.eduPeriod, T_.course, T_.degree, T_.content]), ...edu.map((e) => row(ec, [{ text: range(e.startDate, e.endDate, false), align: 'center' }, { text: e.area }, { text: [e.studyType, statusOf(e)].filter(Boolean).join(' '), align: 'center' }, { text: lines(e.summary, (e.courses || []).join(', ')) }]))] : []);
    } else {
      const ec = [mm(34), mm(56), mm(52)]; ec.push(W - ec.reduce((a, c) => a + c, 0));
      section(T_.edu, edu.length ? [header(ec, [T_.eduPeriod, T_.school, T_.major, T_.status]), ...edu.map((e) => row(ec, [{ text: range(e.startDate, e.endDate, false), align: 'center' }, { text: e.institution }, { text: [e.area, e.studyType].filter(Boolean).join(' ') }, { text: statusOf(e), align: 'center' }]))] : []);
    }

    /* 자기소개 등 활동사항 */
    const acts = [
      app.selfPR || b.summary,
      ...(m.projects || []).map((p) => `- ${T_.projects}: ${[p.name, range(p.startDate, p.endDate) && `(${range(p.startDate, p.endDate)})`].filter(Boolean).join(' ')}${p.description ? ' — ' + p.description : ''}`),
      ...(m.volunteer || []).map((v) => `- ${T_.volunteer}: ${[v.position, v.organization].filter(Boolean).join(', ')}${range(v.startDate, v.endDate) ? ` (${range(v.startDate, v.endDate)})` : ''}`),
    ].filter(Boolean);
    if (acts.length) {
      const all = ctx.textBox(null, acts.join('\n'), { x0: 0, x1: W - 2 * PAD - 4, top: 0 }, { style: BODY, lead: 1.5, draw: false }).lines;
      const bx = { x0: x0 + PAD + 2, x1: x1 - PAD - 2 };
      const rows = [{ h: PAD, draw: (pg, top, first) => { ctx.line(pg, x0, top, x1, top, LINE); ctx.line(pg, x0, top, x0, top - PAD, LINE); ctx.line(pg, x1, top, x1, top - PAD, LINE); void first; } },
        ...all.map((l, i) => ({ h: l.height + (i === all.length - 1 ? PAD : 0), draw: (pg, top, first) => {
          const h = l.height + (i === all.length - 1 ? PAD : 0);
          ctx.line(pg, x0, top, x0, top - h, LINE); ctx.line(pg, x1, top, x1, top - h, LINE);
          if (first) ctx.line(pg, x0, top, x1, top, LINE);
          if (i === all.length - 1) ctx.line(pg, x0, top - h, x1, top - h, LINE);
          ctx.drawLines(pg, [l], top, bx, ctx.alignFor(l));
        } }))];
      rows[0].keepNext = true; if (rows[1]) rows[1].keepNext = true;
      section(T_.about, rows);
    }

    /* 확인 문구, date, signature */
    f.gap(22);
    const dateText = `${docP.y}${T_.y} ${String(docP.m).padStart(2, '0')}${T_.m} ${String(docP.d).padStart(2, '0')}${T_.d}`;
    f.rows([
      { h: 22, keepNext: true, draw: (pg, top) => ctx.textBox(pg, T_.confirm, { x0, x1, top }, { style: st('sans', 10.5, INK), align: 'center', lead: 1.4 }) },
      { h: 26, keepNext: true, draw: (pg, top) => ctx.textBox(pg, dateText, { x0, x1, top: top - 6 }, { style: st('sans', 10.5, INK), align: 'center', lead: 1.4 }) },
      { h: 30, draw: (pg, top) => ctx.textBox(pg, [Object.assign({ text: `${T_.applicant} : ` }, st('sans', 10.5, INK)), Object.assign({ text: M.displayName(b) }, st('sansSemi', 10.5, INK)), Object.assign({ text: `   ${T_.sign}` }, st('sans', 10.5, MUTED))], { x0, x1, top: top - 10 }, { align: 'end', lead: 1.4 }) },
    ]);
    f.note({ x0, x1 }, st('sans', 6.8, MUTED), mm(14));
    const n = ctx.pages.length;
    if (n > 1) ctx.pages.forEach((pg, i) => ctx.textBox(pg, `- ${i + 1} / ${n} -`, { x0, x1, top: mm(11) }, { style: st('sans', 7.5, MUTED), align: 'center' }));
  }

  PCV.layouts = PCV.layouts || {};
  PCV.layouts['kr-standard'] = { id: 'kr-standard', label: '이력서 (Korea, standard)', description: 'Korean standard resume (표준이력서): never prints photo, birth date or gender.', fontLocale: () => 'ko-KR', texts, render };
})();
