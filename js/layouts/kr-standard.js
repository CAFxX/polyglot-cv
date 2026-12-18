/* 이력서 (Korea): the Ministry of Employment and Labor's standard forms under the Fair Hiring Procedure Act (채용절차법 Art. 5,
 * 기초심사자료 표준양식, hwpx of 2025-06-19), drawn from the form's own table structure (HWP units, 1/100 pt; outer sides open,
 * 0.3 mm rules between blocks, 0.12 mm inside, label column shaded #F2F2F2, Dotum-style sans):
 *  1. 응시원서[이력서 포함]: 구분 (신입/경력) · 지원직무 · 접수번호 (left blank: the employer fills it) / 지원자 성명 (한글, 영문) /
 *     주소 (현거주지) / 연락처 (전화, 휴대전화, 전자우편) / 주요 경력사항 (회사명 · 담당 업무(직무내용) · 직급 · 근무기간(연, 월)) /
 *     자격증 (자격명 · 자격증번호 · 발급기관 · 취득일자) / 학력사항 (학력 ■ 고등학교 … 대학원(박사) · 전공 · 졸업 여부 재학/수료/졸업:
 *     the form has no school names and no dates) / 직업훈련 및 기타 교육 / 취업지원 대상자 여부 (보훈번호) / 장애인 여부.
 *  2. 기본 사항 (details, printed when there is something to detail): 1. 주요 경력사항 (근무처(부서) · 근무기간 · 직위(급) ·
 *     주요업무실적, newest first, months worked), 2. 자격증 보유 현황, 3. 직업훈련 및 기타 교육, 4. 취업지원대상자 여부, 5. 장애인 여부.
 *  3. 필요시 추가사항 (only what you filled in): 1. 연구실적 (publications), 3. 수상 실적 (awards), 4. 기타 실적, 능력 등 (languages,
 *     skills, projects, volunteering), 5. 저소득층 여부. (2. 특허․기술개발 실적 and 연구용역 have no source in the model.)
 *  4. 자기소개서: the five standard questions; answers from basics.application (motivation, expertise, resourcefulness, challenge,
 *     collaboration). Printed when at least one answer is given.
 * The form has no declaration, date or signature line, so none is printed. Never printed (채용절차법 Art. 4-3 and the form):
 * photo, birth date, gender, nationalities, marital status, family, physical traits, home region; school names (the form
 * has none). meta.polyglotcv.blind = true (공공기관 블라인드 채용) also leaves out 학력사항 and the training providers. */
(function () {
  'use strict';
  const PCV = window.PCV;
  const T_ = {
    title: '응시원서[이력서 포함]', kind: '구분', newcomer: '신입', experienced: '경력', job: '지원직무', receipt: '접수번호',
    name: '지원자 성명', ko: '(한글)', en: '(영문)', address: '주소\n(현거주지)', contact: '연락처', phoneLabel: '전화번호', tel: '(전화)', mobile: '(휴대전화)', email: '전자우편',
    career: '주요\n경력사항', company: '회사명', duty: '담당\n업무(직무내용)', rank: '직급', period: '근무기간(연, 월)',
    cert: '자격증', certName: '자격명', certNo: '자격증번호', issuer: '발급기관', certDate: '취득일자',
    edu: '학력사항', eduLevel: '학력(■표시)', major: '전공', eduStatus: '졸업 여부(■표시)', box: '□', boxOn: '■',
    levels: { secondary: '고등학교', shortCycle: '전문대학', bachelor: '대학교', master: '대학원(석사)', doctorate: '대학원(박사)' },
    statuses: { enrolled: '재학', coursework: '수료', completed: '졸업' },
    training: '직업훈련\n및\n기타 교육', trainName: '훈련/교육명', trainContent: '훈련/교육내용', trainHours: '교육시간(학점)',
    veteran: '취업지원\n대상자 여부', veteranNo: '보훈번호', disability: '장애인 여부', disType: '장애종별', disDegree: '장애 정도', disNo: '장애인 등록번호',
    basic: '□ 기본 사항', s1: ' 1. 주요 경력사항', workplace: '근 무 처\n(부서)', workPeriod: '근무기간', position: '직위\n(급)', results: '주요업무실적',
    s2: ' 2. 자격증 보유 현황', certKind: '자격종목', passDate: '합격년월일', s3: ' 3. 직업훈련 및 기타 교육', s4: ' 4. 취업지원대상자 여부', s5: ' 5. 장애인 여부',
    extra: '□ 필요시 추가사항', e1: ' 1. 연구실적', papers: ' ▪ 논문지 발표/학술대회 발표/저서발간 등 실적', paperTitle: '제  목', authors: '연구자/저자',
    venue: '발표논문지(논문지 종류)\n/ 발표대회 / 출판사', published: '발행(발표)\n연월일', remarks: '비고', e11: ' 1-1. 연구실적별 주요내용',
    e3: ' 3. 수상 실적', awardWhat: '내   용', awardDate: '수상년월일', awarder: '수여기관', e4: ' 4. 기타 실적, 능력 등', e5: ' 5. 저소득층 여부',
    lowKind: '구분', lowBasic: '｢국민기초생활보장법｣ 상 수급자', lowSingle: '｢한부모가족지원법｣ 상 보호대상자', lowApplies: '해당여부', mark: '○', bullet: '○ ',
    languages: '외국어', skills: '보유 기술', projects: '프로젝트', volunteer: '봉사 활동', native: '모국어',
    essayTitle: '자기소개서', essayNote: '※ 직무수행과 관련 없는 본인의 용모‧키‧체중 등 신체적 조건과 출신지역‧혼인여부‧재산, 본인의 직계존비속 및 형제자매의 학력‧직업‧재산 정보 기재 금지',
    questions: [
      '1. 우리 회사를 지원한 동기와 포부에 대해 기술하여 주십시오.',
      '2. 지원한 직무와 관련하여 본인이 갖고 있는 전문지식/경험(전공, 교육훈련, 프로젝트, 논문, 공모전 등)을 작성하고, 이를 바탕으로 본인이 지원직무에 적합한 사유를 구체적으로 서술해 주시기 바랍니다.',
      '3. 제한된 자원을 활용하여 과제나 업무를 효율적으로 수행한 경험을 구체적으로 작성해 주십시오.\n  (해당 업무 또는 과제 목표, 자원관리 방식, 목표 달성 여부와 구성원 동기부여 방법 등을 포함하여 작성)',
      '4. 도전적인 목표를 세우고 성취하기 위해 끈질기게 노력한 경험에 대해 서술해 주시기 바랍니다.\n  (목표와 목표 수립과정/ 수행 과정에서 부딪힌 어려움/ 목표 달성을 위한 구체적인 노력/ 노력의 결과와 느낀 점이 잘 드러나도록 서술)',
      '5. 직장, 학교 등의 조직에서 성공적으로 협업한 사례를 구체적으로 작성해 주십시오.\n  (본인의 역할, 견해 차이 등 갈등 극복을 위한 의사소통 과정, 성과 등을 중심으로 작성)',
    ],
    y: '년', m: '월', present: '현재', monthUnit: '개월', tilde: '~',
  };
  const ANSWERS = ['motivation', 'expertise', 'resourcefulness', 'challenge', 'collaboration'];
  const flat = (o) => (typeof o === 'string' ? [o] : Object.values(o).flatMap(flat));
  const texts = () => flat(T_);

  async function render(ctx) {
    const { T, m, b, s, INK, MUTED, mm, st, M, U, tag } = ctx;
    // Structure: H1 응시원서[이력서 포함] (and 자기소개서), H2 □ parts, H3 numbered items; every ruled block a Table whose
    // columns are every cell edge of its rows (ColSpan), the shaded label column a TH over all rows (RowSpan), header rows
    // TH (Scope Column), label cells in a row TH (Scope Row); a block continued on the next page repeats its header and
    // label as artifacts; questions of the 자기소개서 are H3 with the answer a P. The name block is drawn before the
    // 구분 / 지원직무 row above it (a parser reads the name first). The form's own words are Korean (Lang ko when the CV's
    // language differs).
    const KO = { lang: tag.form() };
    const PW = 595.28, PH = 841.89, K = 0.01; // HWP units → pt
    const TW = 42353 * K, X0 = (PW - TW) / 2, X1 = X0 + TW; // the form's table width (149.4 mm), centred
    const VAL = st('sans', 10.5, INK), LBL = st('sansSemi', 10.5, INK), SMALL = st('sans', 9, INK), NOTE = st('sans', 9, MUTED);
    const SHADE = [0.949, 0.949, 0.949], THICK = 0.85, THIN = 0.34, PX = 3.4, PY = 2.4;
    const blind = !!s.blind;
    const app = b.application || {}, loc = b.location || {};
    const f = ctx.flow({ size: [PW, PH], top: mm(30), bottom: mm(25) });
    const parse = U.parseDate;
    const cmp = (a, c) => { const p = parse(a), q = parse(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0) || (p.d || 0) - (q.d || 0); };
    const today = (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; })();
    const docP = parse(s.documentDate) && parse(s.documentDate).d ? parse(s.documentDate) : today;
    const docIso = `${docP.y}-${String(docP.m).padStart(2, '0')}-${String(docP.d).padStart(2, '0')}`;
    /** "2021.3." / "2016.8.19." (the form's own example: 20XX.X.X.) */
    const dot = (d) => { const p = parse(d); return p ? `${p.y}.${p.m ? p.m + '.' : ''}${p.m && p.d ? p.d + '.' : ''}` : String(d || ''); };
    /** "2021년 3월" (the form's 년 월 ~ 년 월) */
    const ym = (d) => { const p = parse(d); return p ? `${p.y}${T_.y}${p.m ? ' ' + p.m + T_.m : ''}` : String(d || ''); };
    const span = (fmt, a, e, ongoing = true) => (a || e ? `${a ? fmt(a) : ''} ${T_.tilde} ${e ? fmt(e) : ongoing ? T_.present : ''}`.trim() : '');
    /** Months worked, counting the first and last month (2017.1. ~ 2021.2. = 50개월); to the document date when ongoing. */
    const months = (a, e) => { const p = parse(a), q = e ? parse(e) : docP; if (!p || !q || !p.m || !q.m) return ''; const n = (q.y - p.y) * 12 + q.m - p.m + 1; return n > 0 ? n + T_.monthUnit : ''; };
    const lines = (...v) => v.flat().filter(Boolean).join('\n');
    const sum = (a) => a.reduce((t, r) => t + r.h, 0);

    /* ---------- Boxed rows in the HWP style ---------- */
    const layOne = (text, style, w) => ctx.textBox(null, text, { x0: 0, x1: w, top: 0 }, { style, lead: 1.4, draw: false }).lines;
    /** form: the text is one of the form's own labels (a label or header cell, a block's label), never the person's. */
    const lay = (text, style, w, k = 1, form = false) => {
      if (!text) return [];
      const s = k === 1 ? style : Object.assign({}, style, { size: style.size * k });
      // A word the form sets wide (근 무 처, 제  목, 내   용): one word, its letters spaced as far apart as those spaces
      // would put them, but by letter-spacing (tracking), so that extracted text reads 근무처, not 근 무 처. Only the
      // form's labels: the person's own text (a name written "홍 길 동") keeps its spaces.
      const paras = String(text).split('\n'), wide = /^\p{L}(?: +\p{L})+$/u;
      if (!form || !paras.some((p) => wide.test(p))) return layOne(String(text), s, w);
      return paras.flatMap((p) => {
        if (!wide.test(p)) return layOne(p, s, w);
        const width = (t) => (layOne(t, s, 1e4)[0] || { width: 0 }).width;
        const spans = [...p.matchAll(/(\p{L})( *)/gu)].map(([, ch, gap]) => Object.assign({ text: ch, nobreak: true }, s, gap ? { tracking: width(ch + gap + ch) - width(ch + ch) } : {}));
        return ctx.textBox(null, spans, { x0: 0, x1: w, top: 0 }, { lead: 1.4, draw: false }).lines;
      });
    };
    /** Lines of a table cell, as readable as the cell allows: lines break where Unicode allows (UAX #14: between words,
     *  after a hyphen as in "IT-" / "Projektleiter", between Korean syllables as the form does); a word of a spaced script
     *  still wider than its cell (an English or German title in the narrow 직급 column) is set a little smaller, down to
     *  75 %, then hyphenated (a visible hyphen, where the hyphenation patterns of the CV's language allow). Text in scripts
     *  written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Myanmar, Tibetan, Korean) is left as it is.
     *  → lines, with .hyphenated when a word was hyphenated (that cell's text is then read from a reading line, see row). */
    const UNSPACED = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
    const VOWEL = /[aeiouyäöüàâéèêëîïôûùáíóúåæø]/i;
    /** A word too wide for `w`, broken into lines that fit: first after its own hyphens ("IT-" / "Projektleiter"), then a
     *  piece still too wide at the last place the hyphenation patterns of the CV's language allow that fits with a
     *  hyphen (js/hyphenate.js: "Pro-jekt-lei-ter", "ad-min-is-tra-tor"); for a language without patterns, or where no
     *  allowed place fits, between a vowel and the consonant that starts the next syllable (V-CV) near the end of what
     *  fits, else where it fits. → the word with a hyphen at each break it adds. */
    const hyphenate = (word, style, w) => {
      const width = (t) => (layOne(t, style, 1e4)[0] || { width: 0 }).width, out = [];
      const segs = String(word).split(/(?<=-)(?=\p{L})/u);
      let line = '';
      const push = () => { if (line) out.push(line); line = ''; };
      for (const seg of segs) {
        if (width(line + seg) <= w) { line += seg; continue; }
        push();
        let rest = Array.from(seg);
        while (width(rest.join('')) > w && rest.length > 1) {
          const core = rest.join('').replace(/-$/, ''), pts = PCV.hyphenation ? PCV.hyphenation.points(core, ctx.hyphenTag) : null;
          let cut = 0;
          if (pts) for (const p of pts) if (width(rest.slice(0, p).join('') + '-') <= w) cut = p;
          if (!cut) { // (no patterns, or no allowed place fits)
            let j = 1; while (j < rest.length - 1 && width(rest.slice(0, j + 1).join('') + '-') <= w) j++;
            cut = j;
            for (let k = j; k > Math.max(1, j - 3); k--) if (VOWEL.test(rest[k - 1]) && !VOWEL.test(rest[k]) && k + 1 < rest.length && VOWEL.test(rest[k + 1])) { cut = k; break; }
          }
          out.push(rest.slice(0, cut).join('') + '-'); rest = rest.slice(cut);
        }
        line = rest.join('');
      }
      push();
      return out.join('');
    };
    const cellLay = (text, style, w, form) => {
      let k = 1, ls = lay(text, style, w, 1, form);
      if (!text || UNSPACED.test(text) || !ls.some((l) => l.cut)) return ls;
      while (ls.some((l) => l.cut) && k > 0.76) { k -= 0.05; ls = lay(text, style, w, k, form); }
      if (!ls.some((l) => l.cut)) return ls;
      const fit = String(text).replace(/\S+/g, (wd) => (width1(wd, style) > w ? hyphenate(wd, style, w) : wd));
      return Object.assign(lay(fit, style, w, 1, form), { hyphenated: true });
    };
    const width1 = (t, style) => (layOne(t, style, 1e4)[0] || { width: 0 }).width;
    /** cells: [{ w (HWP units), text, label (bold, shaded, centred), head (centred), align, small, tel (a phone number in the
     *  text: a tel: link) }]; min height in HWP units. o.reading: the row is drawn for the eye only (artifact outlines),
     *  and read from one invisible line: each cell's text, whole, in order (company, duty, position, period), as that
     *  cell's content in the structure. The career and certificate tables, whose cells extractors that guess the order from the
     *  page read column by column, and any row in which a word had to be hyphenated, are drawn so. */
    const row = (cells, min = 2040, o = {}) => {
      const ls = cells.map((c) => { const sty = c.label ? LBL : c.small ? SMALL : VAL; return cellLay(c.text, c.tel ? U.telStyle(sty, c.tel) : sty, c.w * K - 2 * PX, c.label || c.head); });
      return { cells, ls, reading: !!(o.reading || ls.some((l) => l.hyphenated)), h: Math.max(min * K, ...ls.map((l) => sum(l.map((x) => ({ h: x.height }))) + 2 * PY)) };
    };
    const head = (cols, labels, min = 2040) => Object.assign(row(cols.map((w, i) => ({ w, text: labels[i], head: true })), min), { header: true });
    /** A row's text for readers: one invisible line (text render mode 3, the embedded fonts) along the row's top, each
     *  cell's text whole (line breaks and hyphens of the visible cell gone), separated by a space, as that cell's content
     *  (TD / TH with its MCIDs); set small enough to fit the row, never wrapped. Readers and the structure get each cell
     *  once, in order; the eye gets the cells drawn as artifacts. */
    const readingLine = (pg, cells, x0, x1, top) => {
      const parts = cells.map(([, , c]) => String(c.text || '').replace(/\s+/g, ' ').trim()); // (an empty cell: nothing)
      const style = (size) => Object.assign({}, VAL, { size, invisible: true });
      const lineOf = (t, size) => T.layout([Object.assign({ text: t }, style(size))], 1e5, { dir: 'ltr', protrude: false }).lines[0];
      // cells parted by a gap of a third of an em (extractors put a space there, as between words)
      const natural = parts.reduce((a, t) => a + (t ? (lineOf(t, VAL.size) || { width: 0 }).width + VAL.size / 3 : 0), 0);
      const size = Math.min(VAL.size, VAL.size * (x1 - x0) / Math.max(natural, 1));
      let x = x0;
      cells.forEach(([type, attrs], i) => {
        const l = parts[i] ? lineOf(parts[i], size) : null;
        if (!l) { tag.el(type, attrs, () => {}); return; }
        tag.el(type, attrs, () => T.drawLine(pg, l, top, { x0: x, x1: x + l.width }, 'start', 'ltr'));
        x += l.width + size / 3;
      });
    };
    /** o: { spans (ColSpan per cell), repeat (a header drawn again: artifact, no cells), first (cells drawn before the
     *  row's own: the block's label) } */
    const drawRow = (pg, r, x, top, o = {}) => {
      const cellsRead = [];
      const cells = () => {
        if (o.first) o.first();
        let xx = x;
        r.cells.forEach((c, i) => {
          const w = c.w * K, ls = r.ls[i], lh = ls.reduce((t, l) => t + l.height, 0);
          if (c.label) ctx.rect(pg, xx, top - r.h, w, r.h, { fill: SHADE, stroke: false });
          const al = c.align || (c.label || c.head ? 'center' : ctx.textDir(c.text) === 'rtl' ? 'end' : 'start');
          const span = o.spans && o.spans[i] > 1 ? { ColSpan: o.spans[i] } : {};
          const th = c.label || c.head, attrs = th ? Object.assign({ A: Object.assign({ O: 'Table', Scope: r.header ? 'Column' : 'Row' }, span) }, KO) : Object.keys(span).length ? { A: Object.assign({ O: 'Table' }, span) } : null;
          const drawCell = () => ctx.drawLines(pg, ls, top - (c.top ? PY : (r.h - lh) / 2), { x0: xx + PX, x1: xx + w - PX }, al);
          if (r.reading && !o.repeat) { tag.artifact(drawCell); cellsRead.push([th ? 'TH' : 'TD', attrs, c]); }
          else if (o.repeat || o.plain) drawCell(); else tag.el(th ? 'TH' : 'TD', attrs, drawCell);
          if (i) ctx.line(pg, xx, top, xx, top - r.h, { width: THIN });
          xx += w;
        });
        if (cellsRead.length) readingLine(pg, cellsRead, x + PX, xx - PX, top - PY);
      };
      if (o.repeat) tag.pagination(cells); else if (o.plain) tag.el(o.plain, KO, cells); else tag.el('TR', null, cells);
    };
    /** A block: optional shaded label column spanning its rows, header rows (repeated after a page break) and body rows.
     *  o.box: closed outer sides (the detail tables); o.double: double rule under the header (기본 사항 tables). */
    const block = (label, labelW, heads, body, o = {}) => {
      const all = heads.concat(body);
      all.forEach((r, k) => (r.k = k));
      return { label, labelW: label ? labelW : 0, heads, body, o, node: o.plain ? null : tag.node('Table'), spans: tag.spans(all.map((r) => r.cells.map((c) => c.w))), drawn: 0 };
    };
    const drawBlock = (pg, top, bl, rows, h) => tag.into(bl.node, () => {
      const lw = bl.labelW * K, xs = X0 + lw, again = bl.drawn++ > 0; // again: continued on another page
      let label = null;
      if (bl.label) {
        ctx.rect(pg, X0, top - h, lw, h, { fill: SHADE, stroke: false });
        const ls = lay(bl.label, LBL, lw - 2 * PX, 1, true), lh = ls.reduce((t, l) => t + l.height, 0);
        const drawLabel = () => ctx.drawLines(pg, ls, top - (h - lh) / 2, { x0: X0 + PX, x1: X0 + lw - PX }, 'center');
        // the label spans every row of the block (drawn once per page; on a continuation page it is an artifact)
        if (again) tag.pagination(drawLabel); else label = () => tag.el('TH', Object.assign({ A: { O: 'Table', Scope: 'Row', RowSpan: bl.heads.length + bl.body.length } }, KO), drawLabel);
        ctx.line(pg, xs, top, xs, top - h, { width: THIN });
      }
      let y = top;
      rows.forEach((r, i) => {
        drawRow(pg, r, xs, y, { spans: bl.spans[r.k], repeat: again && r.header, first: i === 0 ? label : null, plain: bl.o.plain });
        y -= r.h;
        if (i < rows.length - 1) {
          if (bl.o.double && i === bl.heads.length - 1) { ctx.line(pg, xs, y + 0.8, X1, y + 0.8, { width: THIN }); ctx.line(pg, xs, y - 0.8, X1, y - 0.8, { width: THIN }); }
          else ctx.line(pg, xs, y, X1, y, { width: THIN });
        }
      });
      ctx.line(pg, X0, top, X1, top, { width: THICK }); ctx.line(pg, X0, top - h, X1, top - h, { width: THICK });
      if (bl.o.box) { ctx.line(pg, X0, top, X0, top - h, { width: THICK }); ctx.line(pg, X1, top, X1, top - h, { width: THICK }); }
    });
    /** Place a block in the flow: whole on this page, else on the next; a block taller than a page breaks between rows
     *  and repeats its header rows. */
    const place = (bl) => {
      if (!f.page) f.newPage();
      const full = f.top - f.bottom, hh = sum(bl.heads), all = hh + sum(bl.body);
      if (all > f.y - f.bottom + 0.01 && !f.atTop() && (all <= full || hh + (bl.body[0] ? bl.body[0].h : 0) > f.y - f.bottom)) f.newPage();
      const rest = bl.body.slice();
      do {
        const take = [];
        let h = hh;
        while (rest.length && (h + rest[0].h <= f.y - f.bottom + 0.01 || !take.length)) { h += rest[0].h; take.push(rest.shift()); }
        drawBlock(f.page, f.y, bl, bl.heads.concat(take), h);
        f.y -= h;
        if (rest.length) f.newPage();
      } while (rest.length);
    };
    const text = (t, style, o = {}) => {
      const ls = lay(t, style, TW - (o.indent || 0));
      if (o.keepNext && f.page && !f.atTop() && f.y - f.bottom < ls.reduce((a, l) => a + l.height, 0) + 70) f.newPage(); // a heading stays with what follows
      f.rows(tag.rows(tag.node(o.type || 'P', o.attrs), ls.map((l, i) => ({ h: l.height + (i === ls.length - 1 ? o.after || 0 : 0), keepNext: o.keepNext, draw: (pg, top) => ctx.drawLines(pg, [l], top, { x0: X0 + (o.indent || 0), x1: X1 }, o.align || ctx.alignFor(l)) }))), { keep: false });
    };
    const H = (type, after = 3) => ({ keepNext: true, after, type, attrs: KO });
    const gap = (u) => f.gap(u * K);
    const padRows = (rows, n, make) => { while (rows.length < n) rows.push(make()); return rows; };

    /* ---------- data ---------- */
    const work = (m.work || []).slice().sort((a, c) => cmp(c.startDate, a.startDate) || cmp(c.endDate || '9999', a.endDate || '9999')); // newest first, as the form asks
    const certs = (m.certificates || []).slice().sort((a, c) => cmp(c.date, a.date));
    const edu = m.education || [];
    const training = edu.filter((e) => e.level === 'nonFormal');
    const degrees = edu.filter((e) => T_.levels[e.level]);
    const phone = b.phone ? String(b.phone) : '';
    const isMobile = /^(\+?82[\s.-]*|0)1[016789]\b/.test(phone.replace(/[()]/g, '').trim());
    const statusOf = (e) => {
      let k = e.status;
      if (!k) k = e.endDate ? (cmp(e.endDate, docIso) > 0 ? 'enrolled' : 'completed') : e.startDate ? 'enrolled' : '';
      return k === 'expected' ? 'enrolled' : k; // 졸업예정 is still 재학
    };
    const disability = U.isObj(app.disability) ? app.disability : {};
    const hasDisability = ['type', 'degree', 'number'].some((k) => disability[k]);

    /* ===== 1. 응시원서[이력서 포함] ===== */
    f.newPage();
    f.rows([{ h: 2873 * K + 474 * K, draw: (pg, top) => tag.el('H1', KO, () => ctx.textBox(pg, T_.title, { x0: X0, x1: X1, top, bottom: top - 2873 * K }, { style: st('sans', 14, INK), align: 'center', valign: 'middle' })) }]);
    const kindText = `${T_.newcomer}(${app.applicantType === 'new' ? T_.mark : ' '}), ${T_.experienced}(${app.applicantType === 'experienced' ? T_.mark : ' '})`;
    // the 구분 / 지원직무 row keeps its place at the top of the form but is drawn after the name and address below it
    const kind = block(null, 0, [], [row([{ w: 6018, text: T_.kind, label: true }, { w: 8759, text: kindText, align: 'center' }, { w: 7530, text: T_.job, head: true }, { w: 6964, text: app.position, align: 'center' }, { w: 6399, text: T_.receipt, head: true }, { w: 6683, text: '' }], 2373)]);
    const kindPage = f.page, kindTop = f.y, kindH = sum(kind.body);
    f.y -= kindH;
    gap(807);
    const addr = [loc.postalCode ? `(${loc.postalCode})` : '', U.lines(loc.address).join('\n') || M.locationText(loc, 'ko-KR', { withAddress: false })].filter(Boolean).join(' ');
    place(block(null, 0, [], [
      row([{ w: 6018, text: T_.name, label: true }, { w: 13204, text: `${T_.ko} ${M.displayName(b)}` }, { w: 23131, text: `${T_.en} ${b.altName || ''}` }]),
      row([{ w: 6018, text: T_.address, label: true }, { w: 36335, text: addr }], 3123),
    ]));
    drawBlock(kindPage, kindTop, kind, kind.body, kindH);
    place(block(T_.contact, 6018, [], [
      row([{ w: 9591, text: T_.phoneLabel, head: true }, { w: 10990, text: `${T_.tel} ${isMobile ? '' : '‎' + phone}`, tel: isMobile ? '' : phone }, { w: 15754, text: `${T_.mobile} ${isMobile ? '‎' + phone : ''}`, tel: isMobile ? phone : '' }]),
      row([{ w: 9591, text: T_.email, head: true }, { w: 26744, text: b.email ? '‎' + b.email : '' }]),
    ]));
    gap(807);
    const wc = [10145, 9013, 4378, 12799];
    place(block(T_.career, 6018, [head(wc, [T_.company, T_.duty, T_.rank, T_.period], 1757)], padRows(work.map((w) => row([
      { w: wc[0], text: w.name }, { w: wc[1], text: w.summary || w.department }, { w: wc[2], text: w.position, align: 'center' }, { w: wc[3], text: span(ym, w.startDate, w.endDate), align: 'center', small: true }], 1907, { reading: true })), 2, () => row([{ w: wc[0] }, { w: wc[1] }, { w: wc[2] }, { w: wc[3], text: `${T_.y}   ${T_.m} ${T_.tilde}    ${T_.y}   ${T_.m}`, align: 'center', small: true }], 1907))));
    const cc = [10145, 9013, 8730, 8447];
    place(block(T_.cert, 6018, [head(cc, [T_.certName, T_.certNo, T_.issuer, T_.certDate])], padRows(certs.map((c) => row([
      { w: cc[0], text: c.name }, { w: cc[1], text: c.number, align: 'center' }, { w: cc[2], text: c.issuer, align: 'center' }, { w: cc[3], text: dot(c.date), align: 'center' }], 2040, { reading: true })), 2, () => row(cc.map((w) => ({ w }))))));
    if (!blind) {
      const ec = [10145, 9013, 17177];
      place(block(T_.edu, 6018, [head(ec, [T_.eduLevel, T_.major, T_.eduStatus], 2323)], Object.entries(T_.levels).map(([k, name]) => {
        const at = degrees.filter((e) => e.level === k), sts = new Set(at.map(statusOf));
        const status = Object.entries(T_.statuses).map(([sk, sn]) => `${sts.has(sk) ? T_.boxOn : T_.box} ${sn}`).join(' / ');
        return row([{ w: ec[0], text: `${at.length ? T_.boxOn : T_.box} ${name}` }, { w: ec[1], text: lines(at.map((e) => e.area)), align: 'center' }, { w: ec[2], text: status, align: 'center' }], 2323);
      })));
    }
    const tc = [10145, 18026, 8164];
    const trainName = (e) => [e.studyType, e.area].filter(Boolean).join(' ') || (blind ? '' : e.institution);
    const trainContent = (e) => lines(blind ? '' : (trainName(e) !== e.institution ? e.institution : ''), e.summary, (e.courses || []).join(', '));
    place(block(T_.training, 6018, [head(tc, [T_.trainName, T_.trainContent, T_.trainHours])], padRows(training.map((e) => row([
      { w: tc[0], text: trainName(e) }, { w: tc[1], text: trainContent(e) }, { w: tc[2], text: e.credits, align: 'center' }])), 2, () => row(tc.map((w) => ({ w }))))));
    gap(807);
    place(block(null, 0, [], [row([{ w: 6018, text: T_.veteran, label: true }, { w: 10145, text: T_.veteranNo, head: true }, { w: 26190, text: app.veteranNumber }], 3406)]));
    const dc = [10145, 13095, 13095];
    place(block(T_.disability, 6018, [head(dc, [T_.disType, T_.disDegree, T_.disNo])], [row([{ w: dc[0], text: disability.type, align: 'center' }, { w: dc[1], text: disability.degree, align: 'center' }, { w: dc[2], text: disability.number, align: 'center' }], 1890)]));

    /* ===== 2. 기본 사항 (details) ===== */
    const H1 = st('sansSemi', 12, INK), H2 = st('sansSemi', 11, INK), H3 = st('sans', 10.5, INK);
    const num = (i, t) => (t ? ` ${i + 1}. ${t}` : ` ${i + 1}.`);
    const basics = [];
    if (work.length) basics.push(() => { text(T_.s1, H2, H('H3', 3)); const c = [9955, 7730, 6612, 17780];
      place(block(null, 0, [head(c, [T_.workplace, T_.workPeriod, T_.position, T_.results], 3605)], work.map((w, i) => row([
        { w: c[0], text: lines(num(i, w.name || ''), w.department && `   (${w.department})`), top: true }, { w: c[1], text: lines(span(dot, w.startDate, w.endDate), months(w.startDate, w.endDate) && `(${months(w.startDate, w.endDate)})`), align: 'center', top: true },
        { w: c[2], text: w.position, align: 'center', top: true }, { w: c[3], text: lines(w.summary, (w.highlights || []).map((h) => '- ' + h)), top: true }], 3322)), { box: true, double: true })); });
    if (certs.length) basics.push(() => { text(T_.s2, H2, H('H3', 3)); const c = [11101, 10539, 10539, 10036];
      place(block(null, 0, [head(c, [T_.certKind, T_.certNo, T_.issuer, T_.passDate], 2231)], certs.map((x, i) => row([{ w: c[0], text: num(i, x.name) }, { w: c[1], text: x.number, align: 'center' }, { w: c[2], text: x.issuer, align: 'center' }, { w: c[3], text: dot(x.date), align: 'center' }], 1898)), { box: true, double: true })); });
    if (training.length) basics.push(() => { text(T_.s3, H2, H('H3', 3)); const c = [9296, 18026, 8730];
      place(block(T_.training, 6301, [head(c, [T_.trainName, T_.trainContent, T_.trainHours])], training.map((e) => row([{ w: c[0], text: trainName(e) }, { w: c[1], text: trainContent(e) }, { w: c[2], text: e.credits, align: 'center' }])), { box: true })); });
    if (app.veteranNumber) basics.push(() => { text(T_.s4, H2, H('H3', 3)); place(block(null, 0, [], [row([{ w: 11216, text: T_.veteranNo, head: true }, { w: 31113, text: app.veteranNumber }], 2181)], { box: true })); });
    if (hasDisability) basics.push(() => { text(T_.s5, H2, H('H3', 3)); const c = [13665, 11924, 16538];
      place(block(null, 0, [head(c, [T_.disType, T_.disDegree, T_.disNo], 2231)], [row([{ w: c[0], text: disability.type, align: 'center' }, { w: c[1], text: disability.degree, align: 'center' }, { w: c[2], text: disability.number, align: 'center' }], 2231)], { box: true })); });
    if (basics.length) {
      f.newPage(); // the form starts its details on a new page
      text(T_.basic, H1, H('H2', 6));
      basics.forEach((fn, i) => { if (i) f.gap(12); fn(); });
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
      text(T_.e1, H2, H('H3', 2)); text(T_.papers, H3, { keepNext: true, after: 3, attrs: KO });
      const c = [9228, 6009, 15763, 6505, 4717];
      place(block(null, 0, [head(c, [T_.paperTitle, T_.authors, T_.venue, T_.published, T_.remarks], 3268)], pubs.map((p, i) => row([{ w: c[0], text: num(i, p.name) }, { w: c[1] }, { w: c[2], text: p.publisher, align: 'center' }, { w: c[3], text: dot(p.releaseDate), align: 'center' }, { w: c[4] }], 2464)), { box: true }));
      const sums = pubs.filter((p) => p.summary);
      if (sums.length) { f.gap(10); text(T_.e11, H2, H('H3', 3)); place(block(null, 0, [], sums.map((p) => row([{ w: 42251, text: `${T_.bullet}${p.name || ''}\n${p.summary}`, top: true }], 2040)), { box: true })); }
    });
    if (awards.length) extras.push(() => { text(T_.e3, H2, H('H3', 3)); const c = [22544, 8981, 10729];
      place(block(null, 0, [head(c, [T_.awardWhat, T_.awardDate, T_.awarder], 1948)], awards.map((a, i) => row([{ w: c[0], text: lines(num(i, a.title), a.summary) }, { w: c[1], text: dot(a.date), align: 'center' }, { w: c[2], text: a.awarder, align: 'center' }], 1948)), { box: true })); });
    if (others.length) extras.push(() => { text(T_.e4, H2, H('H3', 3)); place(block(null, 0, [], others.map((o) => row([{ w: 42251, text: o, top: true }], 1600)), { box: true })); });
    if (low) extras.push(() => { text(T_.e5, H2, H('H3', 3)); const c = [7000, 16622, 18603];
      place(block(null, 0, [head(c, [T_.lowKind, T_.lowBasic, T_.lowSingle], 1948)], [row([{ w: c[0], text: T_.lowApplies, head: true }, { w: c[1], text: low === 'basicLivelihood' ? T_.mark : '', align: 'center' }, { w: c[2], text: low === 'singleParent' ? T_.mark : '', align: 'center' }], 1898)], { box: true })); });
    if (extras.length) {
      if (basics.length) f.gap(18); else f.newPage();
      text(T_.extra, H1, H('H2', 6));
      extras.forEach((fn, i) => { if (i) f.gap(12); fn(); });
    }

    /* ===== 4. 자기소개서 ===== */
    const answers = ANSWERS.map((k) => app[k] || '');
    if (answers.some(Boolean)) {
      f.newPage();
      f.rows([{ h: 3169 * K + 474 * K, draw: (pg, top) => tag.el('H1', KO, () => ctx.textBox(pg, T_.essayTitle, { x0: X0, x1: X1, top, bottom: top - 3169 * K }, { style: st('sansSemi', 14, INK), align: 'center', valign: 'middle' })) }]);
      text(T_.essayNote, NOTE, { after: 6, attrs: KO });
      T_.questions.forEach((q, i) => {
        const qRow = row([{ w: 42353, text: q, align: 'start' }], 1615);
        const ans = lay(answers[i], VAL, TW - 2 * PX);
        const body = ans.length ? ans.map((l, j) => ({ ls: [[l]], h: l.height + (j === 0 ? PY : 0), first: j === 0 })) : [row([{ w: 42353 }], 6709)];
        if (ans.length) body[body.length - 1].h += Math.max(PY, 6709 * K - sum(body)); // the answer box is at least as tall as the form's
        // answer lines are rows of their own so a long answer can run over a page; the frame is drawn per row
        if (!f.atTop() && f.y - f.bottom < qRow.h + (body[0].h > 60 ? 60 : body[0].h) + PY * 2) f.newPage(); // keep the question with its answer
        place(block(null, 0, [qRow], [], { box: true, plain: 'H3' }));
        f.rows(tag.rows(tag.node('P'), body.map((r, j) => ({ h: r.h, draw: (pg, top, first) => {
          ctx.line(pg, X0, top, X0, top - r.h, { width: THICK }); ctx.line(pg, X1, top, X1, top - r.h, { width: THICK });
          if (first && j) ctx.line(pg, X0, top, X1, top, { width: THICK });
          if (r.ls[0].length) ctx.drawLines(pg, r.ls[0], top - (r.first ? PY : 0), { x0: X0 + PX, x1: X1 - PX }, ctx.alignFor(r.ls[0][0]));
          if (j === body.length - 1) ctx.line(pg, X0, top - r.h, X1, top - r.h, { width: THICK });
        } }))), { keep: false });
        f.gap(6);
      });
    }

    f.note({ x0: X0, x1: X1 }, st('sans', 6.8, MUTED), mm(14));
    const n = ctx.pages.length;
    if (n > 1) tag.pagination(() => ctx.pages.forEach((pg, i) => ctx.textBox(pg, `- ${i + 1} / ${n} -`, { x0: X0, x1: X1, top: mm(11) }, { style: st('sans', 7.5, MUTED), align: 'center' })));
  }

  PCV.layouts = PCV.layouts || {};
  /** What the form cannot show of this resume, each on the field it comes from (see PCV.model.entryPath). */
  function warnings(m) {
    const w = [], blind = !!PCV.model.settings(m).blind, b = m.basics || {};
    if (!blind) (m.education || []).forEach((e, i) => {
      if (e && e.level !== 'nonFormal' && !T_.levels[e.level]) w.push({ message: `이력서: “${e.institution || e.studyType || e.area || ((e.courses || []).length ? 'Courses: ' + e.courses.join(', ') : '') || 'this entry'}” has no level (고등학교 … 대학원, or training), so the 학력사항 grid leaves it out. Set its Level.`, path: PCV.model.entryPath('education', e, i) + '.level' });
    });
    if (blind && /\.(ac\.[a-z]{2}|edu)(\.[a-z]{2})?$/i.test(b.email || '')) w.push({ message: '이력서 (blind): your e-mail address may reveal your school; consider another address.', path: 'basics.email' });
    return w;
  }

  PCV.layouts['kr-standard'] = { id: 'kr-standard', label: '이력서 (Korea, standard)', description: 'Korean standard application form (표준 응시원서[이력서 포함], 2025) and 자기소개서: never prints photo, birth date or gender.', lang: 'ko', fontLocale: () => 'ko-KR', hyphenate: true, texts, warnings, render, T_, ANSWERS }; // (for js/docx-layouts)
})();
