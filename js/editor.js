/* Spec-driven form editor. Nothing is required, nothing is auto-split or auto-formatted beyond trimming. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util;

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  }

  const DATE_HINT = 'YYYY, YYYY-MM or YYYY-MM-DD — only as precise as you know';
  const f = (key, label, type = 'text', extra = {}) => Object.assign({ key, label, type }, extra);
  const BASICS = [
    f('name', 'Full name', 'text', { hint: 'Exactly as you write it — any script, any order, one or many words.', wide: true }),
    f('altName', 'Name in another script / transliteration', 'text', { wide: true }),
    f('givenName', 'Given name(s) — optional', 'text', { hint: 'Only used where a standard needs separate parts (Europass, HR Open). Never guessed from your full name.' }),
    f('familyName', 'Family name(s) — optional'),
    f('nameParts', 'Which part of your name is the family name?', 'nameparts', { wide: true }),
    f('label', 'Headline / professional title', 'text', { wide: true }),
    f('pronouns', 'Pronouns — optional'),
    f('email', 'Email', 'email'),
    f('phone', 'Phone', 'tel', { hint: 'Any format. Without a +country code, your country (Location) or language region is used for Europass and HR Open.' }),
    f('url', 'Website', 'url'),
    f('image', 'Photo — optional', 'photo', { hint: 'Not expected — or discouraged — in many countries. Leave empty if unsure.', wide: true }),
    f('summary', 'Profile / summary', 'textarea', { wide: true, hint: 'Blank line = new paragraph. Lines starting with “- ” become a list.' }),
  ];
  const LOCATION = [
    f('address', 'Address — free-form', 'textarea', { wide: true, rows: 2, hint: 'Write it the way it is written where you live. Every address field is optional.' }),
    f('postalCode', 'Postal code'), f('city', 'City / locality'), f('region', 'Region / state / province'), f('countryCode', 'Country', 'country'),
  ];
  const PERSONAL = [
    f('birthDate', 'Date of birth — optional', 'text', { hint: 'Omit unless customary where you apply.' }),
    f('nationalities', 'Nationalities / citizenships — optional', 'tags', { hint: 'Comma-separated; ISO codes (e.g. IT, NG) are understood by Europass & HR Open.' }),
  ];
  /* Optional groups used only by national PDF layouts (a CV's layout). Keys may be paths ("a.b"). */
  const APPLICATION = [
    f('application.position', 'Position applied for', 'text', { hint: 'Printed by the Korean (지원분야) and US federal layouts.' }),
    f('application.announcementNumber', 'Job announcement / reference number'),
    /* Korean standard form (응시원서·자기소개서); 자기소개서 question 1 is the motivation field (Japanese group). */
    f('application.applicantType', 'Korean form: 구분 (new / experienced)', 'select', { layouts: ['kr-standard'], options: [['', '—'], ['new', '신입 (new graduate / no experience)'], ['experienced', '경력 (experienced)']] }),
    f('application.veteranNumber', 'Korean form: 보훈번호 (employment-support number) — optional', 'text', { layouts: ['kr-standard'], hint: 'Only if you are a 취업지원대상자. Otherwise leave empty.' }),
    f('application.disability.type', 'Korean form: 장애종별 (type of disability) — optional', 'text', { layouts: ['kr-standard'], hint: 'Only if you want the legal preference; printed exactly as entered, never otherwise.' }),
    f('application.disability.degree', 'Korean form: 장애 정도 — optional', 'text', { layouts: ['kr-standard'] }),
    f('application.disability.number', 'Korean form: 장애인 등록번호 — optional', 'text', { layouts: ['kr-standard'] }),
    f('application.lowIncome', 'Korean form: 저소득층 여부 — optional', 'select', { layouts: ['kr-standard'], options: [['', '—'], ['basicLivelihood', '｢국민기초생활보장법｣ 상 수급자'], ['singleParent', '｢한부모가족지원법｣ 상 보호대상자']] }),
    f('application.expertise', '자기소개서 2: 직무 관련 전문지식/경험과 적합 사유', 'textarea', { wide: true, layouts: ['kr-standard'] }),
    f('application.resourcefulness', '자기소개서 3: 제한된 자원으로 효율적으로 수행한 경험', 'textarea', { wide: true, layouts: ['kr-standard'] }),
    f('application.challenge', '자기소개서 4: 도전적인 목표를 세우고 성취한 경험', 'textarea', { wide: true, layouts: ['kr-standard'] }),
    f('application.collaboration', '자기소개서 5: 조직에서 성공적으로 협업한 사례', 'textarea', { wide: true, layouts: ['kr-standard'] }),
  ];
  const JAPAN = [
    f('nameReading', 'Reading of your name (ふりがな)', 'text', { wide: true, hint: 'As you write it, e.g. in hiragana. Never generated.' }),
    f('gender', '性別 (gender) — optional, free text', 'text', { hint: 'Only the 履歴書 prints it; its 性別 field is optional and may stay blank. Other layouts never print it.' }),
    f('location.addressReading', 'Reading of your address (ふりがな)', 'text', { wide: true }),
    f('contactAddress.postalCode', '連絡先 — postal code', 'text', { hint: 'Second address (連絡先): only if you want contact somewhere other than your address.' }),
    f('contactAddress.phone', '連絡先 — phone', 'tel'),
    f('contactAddress.address', '連絡先 — address', 'textarea', { wide: true, rows: 2 }),
    f('contactAddress.addressReading', '連絡先 — reading (ふりがな)', 'text', { wide: true }),
    f('contactAddress.email', '連絡先 — email', 'email'),
    f('application.motivation', '志望の動機、特技、アピールポイントなど (motivation)', 'textarea', { wide: true, hint: 'Written for this application. Not copied from your summary.' }),
    f('application.selfPR', '自己PR (self-promotion)', 'textarea', { wide: true }),
    f('application.requests', '本人希望記入欄 (requests: salary, job type, hours, place…)', 'textarea', { wide: true, rows: 2, hint: 'Leave empty if you have none; nothing is filled in for you.' }),
  ];
  const US = [
    f('application.citizenship', 'Citizenship statement', 'text', { hint: 'e.g. “U.S. Citizen”. Printed as written.' }),
    f('application.veteransPreference', 'Veterans’ preference', 'text', { hint: 'e.g. “10-point (CPS)”. Proof (DD-214, SF-15) is uploaded separately.' }),
    f('application.federalStatus', 'Federal status — optional', 'text', { wide: true, hint: 'e.g. “Current federal employee, GS-2210-12 since 06/2020”.' }),
  ];
  const EXTRA = {
    work: [f('department', 'Department'), f('employmentType', 'Employment type — free text', 'text', { hint: 'e.g. Full-time, Part-time, 正社員, Contract' }),
      f('hoursPerWeek', 'Hours per week', 'number', { hint: 'Required by US federal resumes.' }), f('payGrade', 'Series / grade (US federal)', 'text', { hint: 'e.g. GS-2210-12' }),
      f('salary', 'Salary — optional', 'text'), f('supervisor.name', 'Supervisor — optional'), f('supervisor.phone', 'Supervisor phone', 'tel'),
      f('supervisor.mayContact', 'May the supervisor be contacted?', 'select', { options: [['', '—'], ['yes', 'Yes'], ['no', 'No']] }),
      f('description', '職務経歴書: 事業内容 (what the organisation does, size)', 'text', { wide: true, layouts: ['jp-shokumu'], hint: 'e.g. 産業用食品の卸売（従業員300人）. JSON Resume’s work description.' }),
      f('category', '職務経歴書 キャリア式: kind of work', 'text', { layouts: ['jp-shokumu'], hint: 'Jobs with the same text are grouped, in the order you list them (e.g. 営業, 経理事務).' }),
      f('startNote', '履歴書: joining row text', 'text', { hint: 'Default 入社 (e.g. 入職, 入庁)' }), f('endNote', '履歴書: leaving row text', 'text', { hint: 'Default “<organisation> 退社”, e.g. 一身上の都合により退社. No reason is ever added for you.' })],
    education: [f('status', 'Status', 'select', { options: [['', '—'], ['completed', 'Completed'], ['expected', 'Expected (not finished yet)'], ['withdrawn', 'Left without completing'], ['enrolled', 'Currently enrolled'], ['coursework', 'Coursework completed, no degree (수료, 単位取得満期退学)']] }),
      f('level', 'Level (Korean form)', 'select', { layouts: ['kr-standard'], options: [['', '—'], ['secondary', 'Upper secondary (고등학교)'], ['shortCycle', 'Short-cycle tertiary (전문대학)'], ['bachelor', 'Bachelor (대학교)'], ['master', 'Master (대학원 석사)'], ['doctorate', 'Doctorate (대학원 박사)'], ['nonFormal', 'Training / course (직업훈련 및 기타 교육)']] }),
      f('location', 'Location (city, state / country)'), f('credits', 'Credits — optional', 'text', { hint: 'e.g. 120 semester hours' })],
    certificates: [f('number', 'Licence / certificate number')],
  };
  /* Which PDF layouts print each layout-specific field. Fields the selected layout does not use are disabled in the
   * form (their data is kept and still exported to JSON Resume). */
  const JPR = 'jp-rirekisho', JPS = 'jp-shokumu', KR = 'kr-standard', USF = 'us-federal', DE = 'de-lebenslauf';
  const USED_BY = {
    'application.position': [JPS, KR, USF], 'application.announcementNumber': [USF],
    nameReading: [JPR], gender: [JPR], 'location.addressReading': [JPR], 'application.motivation': [JPR, KR], 'application.requests': [JPR],
    'application.selfPR': [JPR, JPS],
    'application.citizenship': [USF], 'application.veteransPreference': [USF], 'application.federalStatus': [USF],
    department: [DE, JPR, JPS, KR, USF], employmentType: [JPS, USF], hoursPerWeek: [USF], payGrade: [USF], salary: [USF],
    'supervisor.name': [USF], 'supervisor.phone': [USF], 'supervisor.mayContact': [USF], startNote: [JPR], endNote: [JPR, JPS],
    status: [DE, JPR, KR, USF], credits: [KR, USF], number: [DE, KR, USF],
  };
  const tagUse = (list, extra = {}) => list.forEach((fd) => { const u = extra[fd.key] || USED_BY[fd.key] || (/^contactAddress\./.test(fd.key) ? [JPR] : null); if (u) fd.layouts = u; });
  tagUse(APPLICATION); tagUse(JAPAN); tagUse(US); tagUse(EXTRA.work); tagUse(EXTRA.education, { location: [DE, USF] }); tagUse(EXTRA.certificates);
  let currentLayouts = ['default']; // layouts of the CV being viewed (all CVs' in the master view): their ◇ fields are enabled

  const SECTIONS = {
    profiles: { title: 'Online profiles', item: (it) => it.network || it.url || 'Profile', fields: [f('network', 'Network'), f('username', 'Username'), f('url', 'URL', 'url', { wide: true })] },
    work: {
      title: 'Experience', add: 'Add experience', item: (it) => [it.position, it.name].filter(Boolean).join(' · ') || 'Experience',
      hint: 'Include whatever counts for you: employment, self-employment, freelancing, caregiving, career breaks. Employer and dates are optional; entries may overlap; order is yours.',
      fields: [f('position', 'Role / position'), f('name', 'Organization — optional'), f('location', 'Location'), f('url', 'Organization website', 'url'),
        f('startDate', 'Start', 'date'), f('endDate', 'End', 'date', { hint: 'Empty = ongoing' }), f('summary', 'Description', 'textarea', { wide: true }),
        f('highlights', 'Highlights — one per line', 'lines', { wide: true }), f('occupationCode', 'Occupation code — optional (ISCO-08 or ESCO URI)', 'text', { wide: true })],
    },
    education: {
      title: 'Education', add: 'Add education', item: (it) => [it.studyType, it.area, it.institution].filter(Boolean).join(' · ') || 'Education',
      hint: 'Formal or informal, finished or not. No degree or institution is required.',
      fields: [f('institution', 'Institution / provider'), f('studyType', 'Qualification — optional'), f('area', 'Field of study'), f('score', 'Grade / result'),
        f('startDate', 'Start', 'date'), f('endDate', 'End', 'date'), f('url', 'Website', 'url', { wide: true }), f('courses', 'Courses — one per line', 'lines', { wide: true }), f('summary', 'Notes', 'textarea', { wide: true })],
    },
    projects: {
      title: 'Projects', add: 'Add project', item: (it) => it.name || 'Project',
      fields: [f('name', 'Name'), f('entity', 'Organization / context'), f('roles', 'Roles', 'tags'), f('url', 'URL', 'url'), f('startDate', 'Start', 'date'), f('endDate', 'End', 'date'),
        f('description', 'Description', 'textarea', { wide: true }), f('highlights', 'Highlights — one per line', 'lines', { wide: true }), f('keywords', 'Keywords', 'tags', { wide: true })],
    },
    skills: { title: 'Skills', add: 'Add skill', item: (it) => it.name || 'Skill', fields: [f('name', 'Skill / area'), f('level', 'Level — optional, free text'), f('keywords', 'Keywords', 'tags', { wide: true })] },
    languages: {
      title: 'Languages', add: 'Add language', item: (it) => it.language || it.code || 'Language',
      hint: 'You may have several native languages. CEFR levels are optional.',
      fields: [f('language', 'Language (as you name it)'), f('code', 'Language code (BCP 47, e.g. pt-BR, yue, ase)'), f('native', 'Native / mother tongue', 'check'), f('fluency', 'Fluency — free text'), f('cefr', 'CEFR self-assessment', 'cefr', { wide: true })],
    },
    certificates: { title: 'Certifications', add: 'Add certification', item: (it) => it.name || 'Certification', fields: [f('name', 'Name'), f('issuer', 'Issuer'), f('date', 'Date', 'date'), f('url', 'URL', 'url')] },
    awards: { title: 'Awards', add: 'Add award', item: (it) => it.title || 'Award', fields: [f('title', 'Title'), f('awarder', 'Awarded by'), f('date', 'Date', 'date'), f('summary', 'Summary', 'textarea', { wide: true })] },
    publications: { title: 'Publications', add: 'Add publication', item: (it) => it.name || 'Publication', fields: [f('name', 'Title', 'text', { wide: true }), f('publisher', 'Publisher / venue'), f('releaseDate', 'Date', 'date'), f('url', 'URL / DOI', 'url', { wide: true }), f('summary', 'Summary', 'textarea', { wide: true })] },
    volunteer: { title: 'Volunteering', add: 'Add volunteering', item: (it) => [it.position, it.organization].filter(Boolean).join(' · ') || 'Volunteering', fields: [f('position', 'Role'), f('organization', 'Organization'), f('url', 'Website', 'url'), f('startDate', 'Start', 'date'), f('endDate', 'End', 'date'), f('summary', 'Description', 'textarea', { wide: true }), f('highlights', 'Highlights — one per line', 'lines', { wide: true })] },
    interests: { title: 'Interests', add: 'Add interest', item: (it) => it.name || 'Interest', fields: [f('name', 'Interest'), f('keywords', 'Keywords', 'tags')] },
    references: { title: 'References', add: 'Add reference', item: (it) => it.name || 'Reference', fields: [f('name', 'Name'), f('reference', 'Reference text', 'textarea', { wide: true })] },
  };

  let REGIONS = null;
  function regions() {
    if (REGIONS) return REGIONS;
    const dn = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    const out = [];
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const c = String.fromCharCode(a, b);
      if (/^(Q[M-Z]|X[A-JL-Z]|ZZ|AA|EU|EZ|UN|UK)$/.test(c)) continue;
      let n; try { n = dn.of(c); } catch (e) { n = null; }
      if (n && n !== c) out.push([c, n]);
    }
    REGIONS = out.sort((x, y) => x[1].localeCompare(y[1]));
    return REGIONS;
  }

  /** Build an input bound to obj[field.key]; onChange(structural?) */
  function input(obj, fd, onChange, idBase) {
    const id = idBase + '-' + fd.key.replace(/\./g, '-');
    const path = fd.key.split('.');
    const val = U.getPath(obj, path);
    const set = (v) => { U.setPath(obj, path, v); onChange(false); };
    let el;
    switch (fd.type) {
      case 'textarea':
        el = h('textarea', { id, rows: fd.rows || 4, oninput: (e) => set(e.target.value) }); el.value = val || ''; break;
      case 'lines':
        el = h('textarea', { id, rows: 3, oninput: (e) => set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }); el.value = (val || []).join('\n'); break;
      case 'tags':
        el = h('input', { id, type: 'text', oninput: (e) => set(e.target.value.split(/[,،、，;]/).map((s) => s.trim()).filter(Boolean)) }); el.value = (val || []).join(', '); break;
      case 'check':
        el = h('input', { id, type: 'checkbox', onchange: (e) => set(e.target.checked) }); el.checked = !!val; break;
      case 'select':
        el = h('select', { id, onchange: (e) => set(e.target.value) }, fd.options.map(([v, lab]) => h('option', { value: v }, lab))); el.value = val == null ? '' : String(val); break;
      case 'number':
        el = h('input', { id, type: 'number', min: 0, step: 'any', oninput: (e) => set(e.target.value === '' ? '' : Number(e.target.value)) }); el.value = val == null ? '' : val; break;
      case 'country':
        el = h('select', { id, onchange: (e) => set(e.target.value) }, h('option', { value: '' }, '—'), regions().map(([c, n]) => h('option', { value: c }, `${n} (${c})`)));
        el.value = (val || '').toUpperCase(); break;
      case 'date':
        el = h('input', { id, type: 'text', inputmode: 'numeric', placeholder: 'YYYY-MM', title: DATE_HINT, oninput: (e) => set(e.target.value.trim()), onblur: (e) => { const n = U.normDate(e.target.value); if (n !== e.target.value) { e.target.value = n; set(n); } } });
        el.value = val || ''; break;
      case 'cefr': {
        const c = (obj.cefr = obj.cefr || {});
        const dims = [['listening', 'Listening'], ['reading', 'Reading'], ['spokenInteraction', 'Spoken interaction'], ['spokenProduction', 'Spoken production'], ['writing', 'Writing']];
        el = h('div', { class: 'cefr' }, dims.map(([k, lab]) => {
          const s = h('select', { 'aria-label': lab, onchange: (e) => { c[k] = e.target.value; onChange(false); } }, h('option', { value: '' }, '—'), PCV.codes.CEFR.map((l) => h('option', { value: l }, l)));
          s.value = c[k] || '';
          return h('label', null, h('span', null, lab), s);
        }));
        break;
      }
      case 'photo': {
        const prev = h('img', { class: 'photo-prev', alt: '' });
        const url = h('input', { id, type: 'url', placeholder: 'https://… or upload', oninput: (e) => { set(e.target.value.trim()); prev.src = e.target.value; } });
        url.value = val && !val.startsWith('data:') ? val : '';
        if (val) prev.src = val;
        const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
          const fl = e.target.files[0]; if (!fl) return;
          const data = await downscale(fl); set(data); prev.src = data; url.value = '';
        } });
        el = h('div', { class: 'photo' }, prev, url, h('button', { type: 'button', class: 'btn small', onclick: () => file.click() }, 'Upload'), h('button', { type: 'button', class: 'btn small ghost', onclick: () => { set(''); prev.removeAttribute('src'); url.value = ''; } }, 'Remove'), file);
        break;
      }
      case 'nameparts': {
        // Explicit, user-chosen split for formats that store two name parts (Europass, HR Open). Never guessed.
        const box = h('div', { class: 'nameparts', id, role: 'group' });
        const wrap = h('div', { class: 'field wide' }, h('label', { for: id }, fd.label), box,
          h('small', null, 'Europass and HR Open store a given and a family name separately. Tap the word(s) of your family name; your name is still shown exactly as written above.'));
        const draw = () => {
          const name = String(obj.name || '').trim();
          wrap.hidden = !name; box.innerHTML = '';
          if (!name) return;
          let toks = name.split(/\s+/), joiner = ' ';
          if (toks.length === 1 && /^[\p{sc=Han}\p{sc=Hangul}\p{sc=Hiragana}\p{sc=Katakana}]{2,8}$/u.test(name)) { toks = [...name]; joiner = ''; }
          const fam = String(obj.familyName || '').trim(), given = String(obj.givenName || '').trim();
          const famToks = joiner ? fam.split(/\s+/) : [...fam];
          const sel = toks.map((t) => !!fam && famToks.includes(t));
          const apply = (i) => {
            sel[i] = !sel[i];
            const pick = (want) => toks.filter((t, j) => sel[j] === want).join(joiner);
            obj.familyName = pick(true); obj.givenName = pick(false);
            onChange(true);
          };
          const mono = !fam && given === name;
          box.append(
            ...(toks.length > 1 ? toks.map((t, i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(sel[i]), onclick: () => apply(i) }, t)) : []),
            h('button', { type: 'button', class: 'chip ghost', 'aria-pressed': String(mono), onclick: () => { obj.givenName = name; obj.familyName = ''; onChange(true); } }, toks.length > 1 ? 'No family name' : 'Single name — no family name'),
            ...((fam || given) ? [h('button', { type: 'button', class: 'chip ghost', onclick: () => { obj.givenName = ''; obj.familyName = ''; onChange(true); } }, 'Clear')] : []));
        };
        draw();
        // follow the full-name field as it is typed
        setTimeout(() => { const n = document.getElementById(idBase + '-name'); if (n) n.addEventListener('input', draw); });
        return wrap;
      }
      default:
        el = h('input', { id, type: fd.type === 'url' ? 'text' : fd.type, inputmode: fd.type === 'url' ? 'url' : null, autocomplete: 'off', oninput: (e) => set(e.target.value) });
        el.value = val || '';
    }
    if (fd.type === 'check') return h('div', { class: 'field check' + (fd.wide ? ' wide' : '') }, h('label', { for: id }, el, ' ', fd.label));
    const unused = fd.layouts && !fd.layouts.some((l) => currentLayouts.includes(l));
    if (unused) [el, ...el.querySelectorAll('input,select,textarea,button')].forEach((x) => { if ('disabled' in x) x.disabled = true; });
    const note = unused ? h('small', { class: 'unused' }, 'Used by the ' + fd.layouts.map((x) => (PCV.layouts && PCV.layouts[x] ? PCV.layouts[x].label : x)).join(', ') + ' layout' + (fd.layouts.length > 1 ? 's' : '') + ' (make a CV with that layout to fill it in).') : null;
    return h('div', { class: 'field' + (fd.wide ? ' wide' : '') + (unused ? ' disabled' : '') }, h('label', { for: id }, fd.label), el, fd.hint && !unused ? h('small', null, fd.hint) : null, note);
  }

  async function downscale(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const max = 600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.88);
    } finally { URL.revokeObjectURL(url); }
  }

  function fieldset(title, obj, fields, onChange, idBase, open = true) {
    return h('details', { class: 'group', open }, h('summary', null, title), h('div', { class: 'grid' }, fields.map((fd) => input(obj, fd, onChange, idBase))));
  }

  function arrayEditor(key, arr, spec, onChange) {
    const list = h('div', { class: 'items' });
    const redraw = () => { onChange(true); };
    arr.forEach((it, i) => {
      const head = h('span', { class: 'item-title' }, spec.item(it));
      const sync = (structural) => { head.textContent = spec.item(it); onChange(structural); };
      const ctl = h('span', { class: 'item-ctl' },
        h('button', { type: 'button', class: 'icon', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: (e) => { e.preventDefault(); [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; redraw(); } }, '↑'),
        h('button', { type: 'button', class: 'icon', title: 'Move down', 'aria-label': 'Move down', disabled: i === arr.length - 1, onclick: (e) => { e.preventDefault(); [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; redraw(); } }, '↓'),
        h('button', { type: 'button', class: 'icon danger', title: 'Remove', 'aria-label': 'Remove', onclick: (e) => { e.preventDefault(); if (confirm('Remove this entry?')) { arr.splice(i, 1); redraw(); } } }, '✕'));
      const extra = EXTRA[key] ? h('details', { class: 'more' }, h('summary', null, 'More — optional, for national forms (JP, KR, US, DE)'),
        h('div', { class: 'grid' }, EXTRA[key].map((fd) => input(it, fd, sync, `${key}-${i}`)))) : null;
      list.append(h('details', { class: 'item', open: !!it.__open }, h('summary', null, head, ctl),
        h('div', { class: 'grid' }, spec.fields.map((fd) => input(it, fd, sync, `${key}-${i}`))), extra));
    });
    const add = h('button', { type: 'button', class: 'btn small', onclick: () => { arr.push({ __open: true }); redraw(); } }, '+ ' + (spec.add || 'Add'));
    return h('div', null, spec.hint ? h('p', { class: 'hint' }, spec.hint) : null, list, add);
  }

  /** layouts: the layouts whose ◇ fields are enabled (default: the model's own layout). */
  function render(root, model, onChange, layouts) {
    currentLayouts = layouts && layouts.length ? layouts : [(model.meta && model.meta.polyglotcv && model.meta.polyglotcv.layout) || 'default'];
    const scroll = root.scrollTop;
    // Remember which groups are open: adding or moving an item re-renders the whole form.
    const wasOpen = new Map([...root.querySelectorAll(':scope > details.group')].map((d) => [d.querySelector('summary').firstChild.textContent, d.open]));
    root.innerHTML = '';
    const b = model.basics;
    b.location = b.location || {};
    root.append(
      fieldset('Personal details', b, BASICS, onChange, 'b'),
      fieldset('Location', b.location, LOCATION, onChange, 'loc', false),
      fieldset('Other personal data', b, PERSONAL, onChange, 'per', false),
      h('details', { class: 'group' }, h('summary', null, SECTIONS.profiles.title), arrayEditor('profiles', b.profiles, SECTIONS.profiles, onChange)),
      fieldset('This application — optional', b, APPLICATION, onChange, 'app', false),
      fieldset('For Japanese forms (履歴書・職務経歴書) — optional', b, JAPAN, onChange, 'jp', false),
      fieldset('For US federal applications — optional', b, US, onChange, 'us', false),
    );
    const s = model.meta.polyglotcv;
    for (const key of s.order) {
      if (key === 'summary' || !SECTIONS[key]) continue;
      const count = (model[key] || []).length;
      root.append(h('details', { class: 'group', open: count > 0 && ['work', 'education'].includes(key) },
        h('summary', null, SECTIONS[key].title, count ? h('span', { class: 'count' }, count) : null),
        arrayEditor(key, model[key], SECTIONS[key], onChange)));
    }
    // drop transient UI flags
    PCV.model.ARRAYS.forEach((k) => (model[k] || []).forEach((it) => delete it.__open));
    (b.profiles || []).forEach((it) => delete it.__open);
    root.querySelectorAll(':scope > details.group').forEach((d) => { const k = d.querySelector('summary').firstChild.textContent; if (wasOpen.has(k)) d.open = wasOpen.get(k); });
    root.scrollTop = scroll;
  }

  PCV.editor = { render, h, SECTIONS, EXTRA, regions };
})();
