/* Field registry: every field of the form, in the order a CV prints, with where it lives and who prints it. Data plus a few
 * small pure functions (no DOM). Classic script; no dependencies. The form renderer, tailoring and js/cvs.js are built on it.
 *
 * A field: { key, group, label, type, scope, layouts?, translatable?, sensitive?, advanced?, collapsed?, placeholder?, hint?,
 *            wide?, rows?, options?, parts? }
 *   key         path from the document root of the JSON Resume ("basics.nameReading", "basics.location.city",
 *               "work.department"), "basics.application.X" for application data, "settings.X" for a CV's settings and
 *               "include.X" for its sensitive-data switches. Fields with `parts` (an address, a supervisor, a disability
 *               entry, the profiles list) are one key whose parts ({ key, label, type, ... }) are sub-paths of it.
 *   group       'you' | 'contact' | 'where' | 'personal' | 'sensitive' | 'summary' | 'section:<name>' | 'thiscv' (= GROUPS)
 *   scope       'master' (the person's data), 'application' (text written for one application; lives in the derived CV),
 *               'cv' (a derived CV's own settings)
 *   layouts     ◇: the layouts that print the field. Absent = every layout. Used by PCV.cvs to leave a field out of a CV
 *               whose layout does not print it, and by forGroup to hide it while it is empty.
 *   translatable  may carry text in several languages (people, organisations, dates, codes and URLs never do).
 *   sensitive   only printed by a CV whose include switch is on.
 *   advanced    shown under "more" in its group.
 *   placeholder the expected form, with a fictitious example (in an empty text control).
 *   hint        what the field is for, where it prints, what is optional (behind an (i) button next to the label).
 * Every field and every part has a placeholder, a hint or both (GUIDE below). */
(function () {
  'use strict';
  const PCV = (window.PCV = window.PCV || {});

  const JPR = 'jp-rirekisho', JPS = 'jp-shokumu', KR = 'kr-standard', USF = 'us-federal', DE = 'de-lebenslauf';
  /** Group ids in print order; every section of the form follows (see SECTION_ORDER). */
  const SECTION_ORDER = ['work', 'education', 'skills', 'languages', 'certificates', 'projects', 'awards', 'publications', 'volunteer',
    'interests', 'references'];
  const GROUPS = ['you', 'contact', 'where', 'personal', 'sensitive', 'summary'].concat(SECTION_ORDER.map((s) => 'section:' + s), ['thiscv']);

  const list = [];
  const add = (group, scope, key, label, type, extra) => list.push(Object.assign({ key, group, label, type: type || 'text', scope }, extra));
  const yn = [['', '—'], ['yes', 'Yes'], ['no', 'No']];

  /* 1. You */
  const you = (k, l, t, e) => add('you', 'master', 'basics.' + k, l, t, e);
  you('name', 'Name, as you write it', 'text', { wide: true, hint: 'Exactly as you write it — any script, any order, one or many words.' });
  you('nameParts', 'Which part of your name is the family name?', 'nameparts', { wide: true });
  you('nameReading', 'Reading of your name (ふりがな)', 'text', { wide: true, layouts: [JPR], hint: 'As you write it, e.g. in hiragana. Never generated.' });
  you('altName', 'Name in another script / transliteration', 'text', { wide: true, hint: 'Printed as 성명(영문) on the Korean form; usable as the primary name of a CV.' });
  you('pronouns', 'Pronouns — optional');
  you('label', 'Headline / professional title', 'text', { wide: true, translatable: true });
  /* Application text: written for one application, so it lives in the derived CV (scope 'application'); badged "This CV only". */
  const app = (g, k, l, t, e) => add(g, 'application', 'basics.application.' + k, l, t, e);
  app('you', 'position', 'Position applied for', 'text', { layouts: [JPS, KR, USF], hint: 'Printed by the Korean (지원분야) and US federal layouts, and the 職務経歴書.' });
  app('you', 'announcementNumber', 'Job announcement / reference number', 'text', { layouts: [USF] });
  app('you', 'applicantType', 'Korean form: 구분 (new / experienced)', 'select', { layouts: [KR], options: [['', '—'], ['new', '신입 (new graduate / no experience)'], ['experienced', '경력 (experienced)']] });
  you('image', 'Photo — optional', 'photo', { wide: true, layouts: ['default', DE, JPR], hint: 'Not expected — or discouraged — in many countries. Leave empty if unsure.' });
  add('you', 'cv', 'settings.showPhoto', 'Show photo (if one is set)', 'check', { layouts: ['default', DE, JPR] });
  /* 2. Contact */
  const contact = (k, l, t, e) => add('contact', 'master', 'basics.' + k, l, t, e);
  contact('email', 'Email', 'email');
  contact('phone', 'Phone', 'tel');
  contact('url', 'Website', 'url');
  add('contact', 'master', 'basics.profiles', 'Online profiles', 'list', { wide: true, parts: [
    { key: 'network', label: 'Network', type: 'text' }, { key: 'username', label: 'Username', type: 'text' }, { key: 'url', label: 'URL', type: 'url', wide: true }] });
  /* 3. Where you live */
  const where = (k, l, t, e) => add('where', 'master', 'basics.location.' + k, l, t, e);
  where('countryCode', 'Country', 'country');
  where('address', 'Address — free-form', 'textarea', { wide: true, rows: 2, hint: 'Write it the way it is written where you live. Every address field is optional.' });
  where('postalCode', 'Postal code'); where('city', 'City / locality'); where('region', 'Region / state / province');
  where('addressReading', 'Reading of your address (ふりがな)', 'text', { wide: true, layouts: [JPR] });
  add('where', 'master', 'basics.contactAddress', '連絡先 — another contact address', 'parts', { wide: true, layouts: [JPR],
    hint: 'Second address (連絡先): only if you want contact somewhere other than your address.', parts: [
      { key: 'postalCode', label: '連絡先 — postal code', type: 'text' }, { key: 'phone', label: '連絡先 — phone', type: 'tel' },
      { key: 'address', label: '連絡先 — address', type: 'textarea', wide: true, rows: 2 },
      { key: 'addressReading', label: '連絡先 — reading (ふりがな)', type: 'text', wide: true }, { key: 'email', label: '連絡先 — email', type: 'email' }] });
  /* 4. Personal details */
  const personal = (k, l, t, e) => add('personal', 'master', 'basics.' + k, l, t, Object.assign({ collapsed: true }, e));
  personal('birthDate', 'Date of birth — optional', 'text');
  personal('nationalities', 'Nationalities / citizenships — optional', 'tags', { hint: 'Comma-separated; ISO codes (e.g. IT, NG) are understood by Europass & HR Open.' });
  personal('gender', '性別 (gender) — optional, free text', 'text', { layouts: [JPR], hint: 'Only the 履歴書 prints it; its 性別 field is optional and may stay blank. Other layouts never print it.' });
  personal('application.citizenship', 'Citizenship statement', 'text', { layouts: [USF], hint: 'e.g. “U.S. Citizen”. Printed as written.' });
  personal('application.federalStatus', 'Federal status — optional', 'text', { wide: true, layouts: [USF], hint: 'e.g. “Current federal employee, GS-2210-12 since 06/2020”.' });
  /* 5. Sensitive disclosures: master data, printed only by a CV whose include switch is on */
  const sens = (k, l, t, e) => add('sensitive', 'master', 'basics.application.' + k, l, t, Object.assign({ sensitive: true, collapsed: true }, e));
  sens('veteransPreference', 'Veterans’ preference', 'text', { layouts: [USF], hint: 'e.g. “10-point (CPS)”. Proof (DD-214, SF-15) is uploaded separately.' });
  sens('veteranNumber', 'Korean form: 보훈번호 (employment-support number) — optional', 'text', { layouts: [KR], hint: 'Only if you are a 취업지원대상자. Otherwise leave empty.' });
  sens('disability', 'Korean form: 장애 (disability) — optional', 'parts', { layouts: [KR], hint: 'Only if you want the legal preference; printed exactly as entered, never otherwise.', parts: [
    { key: 'type', label: 'Korean form: 장애종별 (type of disability) — optional', type: 'text' },
    { key: 'degree', label: 'Korean form: 장애 정도 — optional', type: 'text' }, { key: 'number', label: 'Korean form: 장애인 등록번호 — optional', type: 'text' }] });
  sens('lowIncome', 'Korean form: 저소득층 여부 — optional', 'select', { layouts: [KR], options: [['', '—'], ['basicLivelihood', '｢국민기초생활보장법｣ 상 수급자'], ['singleParent', '｢한부모가족지원법｣ 상 보호대상자']] });
  /* 6. Summary */
  add('summary', 'master', 'basics.summary', 'Profile / summary', 'textarea', { wide: true, translatable: true, hint: 'Blank line = new paragraph. Lines starting with “- ” become a list.' });
  app('summary', 'motivation', '志望の動機、特技、アピールポイントなど (motivation)', 'textarea', { wide: true, layouts: [JPR, KR], hint: 'Written for this application. Not copied from your summary.' });
  app('summary', 'selfPR', '自己PR (self-promotion)', 'textarea', { wide: true, layouts: [JPR, JPS] });
  app('summary', 'requests', '本人希望記入欄 (requests: salary, job type, hours, place…)', 'textarea', { wide: true, rows: 2, layouts: [JPR], hint: 'Leave empty if you have none; nothing is filled in for you.' });
  app('summary', 'expertise', '자기소개서 2: 직무 관련 전문지식/경험과 적합 사유', 'textarea', { wide: true, layouts: [KR] });
  app('summary', 'resourcefulness', '자기소개서 3: 제한된 자원으로 효율적으로 수행한 경험', 'textarea', { wide: true, layouts: [KR] });
  app('summary', 'challenge', '자기소개서 4: 도전적인 목표를 세우고 성취한 경험', 'textarea', { wide: true, layouts: [KR] });
  app('summary', 'collaboration', '자기소개서 5: 조직에서 성공적으로 협업한 사례', 'textarea', { wide: true, layouts: [KR] });

  /* 7. Sections */
  const sec = (s, k, l, t, e) => add('section:' + s, 'master', s + '.' + k, l, t, e);
  sec('work', 'position', 'Role / position', 'text', { translatable: true });
  sec('work', 'name', 'Organization — optional');
  sec('work', 'department', 'Department', 'text', { layouts: [DE, JPR, JPS, KR, USF] });
  sec('work', 'startDate', 'Start', 'date');
  sec('work', 'startNote', '履歴書: joining row text', 'text', { layouts: [JPR], hint: 'Default 入社 (e.g. 入職, 入庁)' });
  sec('work', 'endDate', 'End', 'date');
  sec('work', 'endNote', '履歴書: leaving row text', 'text', { layouts: [JPR, JPS], hint: 'Default “<organisation> 退社”, e.g. 一身上の都合により退社. No reason is ever added for you.' });
  sec('work', 'location', 'Location');
  sec('work', 'url', 'Organization website', 'url');
  sec('work', 'description', '事業内容 (what the organisation does, size)', 'text', { wide: true, translatable: true,
    hint: 'e.g. 産業用食品の卸売（従業員300人）. Printed by the default layout and the 職務経歴書.' });
  sec('work', 'summary', 'What you did', 'textarea', { wide: true, translatable: true });
  sec('work', 'highlights', 'Highlights — one per line', 'lines', { wide: true, translatable: true });
  sec('work', 'employmentType', 'Employment type — free text', 'text', { layouts: [JPS, USF], hint: 'e.g. Full-time, Part-time, 正社員, Contract' });
  sec('work', 'hoursPerWeek', 'Hours per week', 'number', { layouts: [USF], hint: 'Required by US federal resumes.' });
  sec('work', 'payGrade', 'Series / grade (US federal)', 'text', { layouts: [USF], hint: 'e.g. GS-2210-12' });
  sec('work', 'salary', 'Salary — optional', 'text', { layouts: [USF] });
  sec('work', 'supervisor', 'Supervisor — optional', 'parts', { layouts: [USF], parts: [
    { key: 'name', label: 'Supervisor — optional', type: 'text' }, { key: 'phone', label: 'Supervisor phone', type: 'tel' },
    { key: 'mayContact', label: 'May the supervisor be contacted?', type: 'select', options: yn }] });
  sec('work', 'category', '職務経歴書 キャリア式: kind of work', 'text', { layouts: [JPS], advanced: true, hint: 'Jobs with the same text are grouped, in the order you list them (e.g. 営業, 経理事務).' });
  sec('work', 'occupationCode', 'Occupation code — optional (ISCO-08 or ESCO URI)', 'text', { wide: true, advanced: true });

  sec('education', 'institution', 'Institution / provider');
  sec('education', 'level', 'Level (Korean form)', 'select', { layouts: [KR], options: [['', '—'], ['secondary', 'Upper secondary (고등학교)'], ['shortCycle', 'Short-cycle tertiary (전문대학)'], ['bachelor', 'Bachelor (대학교)'], ['master', 'Master (대학원 석사)'], ['doctorate', 'Doctorate (대학원 박사)'], ['nonFormal', 'Training / course (직업훈련 및 기타 교육)']] });
  sec('education', 'studyType', 'Qualification — optional', 'text', { translatable: true });
  sec('education', 'area', 'Field of study', 'text', { translatable: true });
  sec('education', 'startDate', 'Start', 'date');
  sec('education', 'endDate', 'End', 'date');
  sec('education', 'status', 'Status', 'select', { options: [['', '—'], ['completed', 'Completed'], ['expected', 'Expected (not finished yet)'], ['withdrawn', 'Left without completing'], ['enrolled', 'Currently enrolled'], ['coursework', 'Coursework completed, no degree (수료, 単位取得満期退学)']] });
  sec('education', 'location', 'Location (city, state / country)');
  sec('education', 'credits', 'Credits — optional', 'text', { layouts: [KR, USF], hint: 'e.g. 120 semester hours' });
  sec('education', 'score', 'Grade / result');
  sec('education', 'courses', 'Courses — one per line', 'lines', { wide: true });
  sec('education', 'summary', 'Notes', 'textarea', { wide: true, translatable: true });
  sec('education', 'url', 'Website', 'url', { wide: true });

  sec('skills', 'name', 'Skill / area'); sec('skills', 'level', 'Level — optional, free text'); sec('skills', 'keywords', 'Keywords', 'tags', { wide: true });

  sec('languages', 'language', 'Language (as you name it)'); sec('languages', 'code', 'Language code (BCP 47, e.g. pt-BR, yue, ase)');
  sec('languages', 'native', 'Native / mother tongue', 'check'); sec('languages', 'fluency', 'Fluency — free text');
  sec('languages', 'cefr', 'CEFR self-assessment', 'cefr', { wide: true });

  sec('certificates', 'name', 'Name'); sec('certificates', 'issuer', 'Issuer');
  sec('certificates', 'number', 'Licence / certificate number', 'text', { layouts: [DE, KR, USF] });
  sec('certificates', 'date', 'Date', 'date'); sec('certificates', 'url', 'URL', 'url');

  sec('projects', 'name', 'Name'); sec('projects', 'entity', 'Organization / context'); sec('projects', 'roles', 'Roles', 'tags');
  sec('projects', 'url', 'URL', 'url'); sec('projects', 'startDate', 'Start', 'date'); sec('projects', 'endDate', 'End', 'date');
  sec('projects', 'description', 'Description', 'textarea', { wide: true, translatable: true });
  sec('projects', 'highlights', 'Highlights — one per line', 'lines', { wide: true, translatable: true });
  sec('projects', 'keywords', 'Keywords', 'tags', { wide: true });

  sec('awards', 'title', 'Title'); sec('awards', 'awarder', 'Awarded by'); sec('awards', 'date', 'Date', 'date');
  sec('awards', 'summary', 'Summary', 'textarea', { wide: true, translatable: true });

  sec('publications', 'name', 'Title', 'text', { wide: true }); sec('publications', 'publisher', 'Publisher / venue');
  sec('publications', 'releaseDate', 'Date', 'date'); sec('publications', 'url', 'URL / DOI', 'url', { wide: true });
  sec('publications', 'summary', 'Summary', 'textarea', { wide: true, translatable: true });

  sec('volunteer', 'position', 'Role', 'text', { translatable: true }); sec('volunteer', 'organization', 'Organization');
  sec('volunteer', 'url', 'Website', 'url'); sec('volunteer', 'startDate', 'Start', 'date'); sec('volunteer', 'endDate', 'End', 'date');
  sec('volunteer', 'summary', 'Description', 'textarea', { wide: true, translatable: true });
  sec('volunteer', 'highlights', 'Highlights — one per line', 'lines', { wide: true, translatable: true });

  sec('interests', 'name', 'Interest'); sec('interests', 'keywords', 'Keywords', 'tags');
  sec('references', 'name', 'Name'); sec('references', 'reference', 'Reference text', 'textarea', { wide: true });

  /* This CV's own settings (derived CVs only) and its include switches for sensitive data. */
  const cv = (k, l, t, e) => add('thiscv', 'cv', 'settings.' + k, l, t, e);
  cv('layout', 'Layout', 'select'); cv('locale', 'Language', 'text');
  cv('documentDate', 'Date on the document', 'text', { layouts: [JPR, JPS, KR, DE] });
  cv('calendar', 'Years', 'select', { layouts: [JPR, JPS], options: [['gregorian', 'Western (2026年)'], ['japanese', 'Japanese era (令和8年)']] });
  cv('jpOrder', 'Format of 職務経歴', 'select', { layouts: [JPS], options: [['chronological', 'Oldest first (編年体式)'], ['reverse', 'Newest first (逆編年体式)'], ['career', 'By kind of work (キャリア式)']] });
  cv('blind', 'Blind hiring (블라인드 채용)', 'check', { layouts: [KR] });
  cv('signature', 'Ort, Datum and signature line', 'check', { layouts: [DE] });
  cv('signaturePlace', 'Place (Ort)', 'text', { layouts: [DE], hint: 'Typed by you; never taken from your address.' });
  cv('paper', 'Paper', 'select', { layouts: ['default'], options: [['A4', 'A4 (210 × 297 mm)'], ['Letter', 'US Letter (8.5 × 11 in)']] });
  cv('accent', 'Accent colour', 'color');
  cv('primaryName', 'Primary name', 'select', { options: [['name', 'Name'], ['altName', 'Name in another script']] });
  cv('addressDetail', 'Address detail', 'select', { options: [['full', 'Full address'], ['cityCountry', 'City and country']] });
  ['veteransPreference', 'veteranNumber', 'disability', 'lowIncome'].forEach((k) => {
    const src = list.find((f) => f.key === 'basics.application.' + k);
    add('thiscv', 'cv', 'include.' + k, 'Include: ' + src.label, 'check', { layouts: src.layouts, sensitive: true });
  });
  cv('direction', 'Text direction', 'select', { advanced: true, options: [['auto', 'Automatic'], ['ltr', 'Left to right'], ['rtl', 'Right to left']] });
  cv('headings', 'Labels', 'labels', { advanced: true });

  /* ---------- guidance: what to type and in which form (UI copy, English; one table so it can be translated) ----------
   * key (or key.part) → { placeholder?, hint? }. A placeholder shows the expected form with a fictitious example (reserved
   * phone numbers and example.com only); a hint says what the field is for, where it prints and what is optional. Merged
   * into the fields below; a hint here replaces one given above. */
  const PHONE = '+44 20 7946 0000', EMAIL = 'name@example.com', WEB = 'https://www.example.com';
  const DATE_HINT = 'Year and month (2021-04) or just the year (2021); a full date (2021-04-15) also works. Only as precise as you know.';
  const END_HINT = 'Same forms as the start (2023-09 or 2023). Empty = ongoing, printed as “present”.';
  const LIST_HINT = 'Separate them with commas.';
  const INCLUDE_HINT = 'Printed in this CV only while this is on; off by default. The data stays in your master CV either way.';
  const GUIDE = {
    'basics.nameParts': { hint: 'Your name is always shown exactly as written. This choice only tells formats that store two parts (Europass, HR Open) which part is the family name — nothing is guessed. Keep titles (Dr, Prof.) in the headline, not in the name.' },
    'basics.nameReading': { placeholder: 'やまだ はなこ', hint: 'The reading of your name in hiragana, in the same order as you write the name, with a space where the name has one. Printed above the name on the 履歴書. Never generated.' },
    'basics.altName': { hint: 'Your name in another script — usually Latin letters — spelled and ordered exactly as in your passport. Printed as 성명(영문) on the Korean form; usable as the primary name of a CV.' },
    'basics.pronouns': { placeholder: 'e.g. they/them', hint: 'Optional. Written as you want them shown, next to your name where the layout has room.' },
    'basics.label': { placeholder: 'e.g. Civil Engineer', hint: 'One line under your name: your role or profession. Titles such as Dr belong here.' },
    'basics.application.position': { placeholder: 'e.g. Senior Data Analyst' },
    'basics.application.announcementNumber': { placeholder: 'e.g. EX-1234-25', hint: 'The vacancy announcement number, exactly as USAJOBS shows it.' },
    'basics.application.applicantType': { hint: 'The 구분 box of the Korean standard form: 신입 if you have no work experience yet, 경력 if you have.' },
    'basics.image': { placeholder: 'https://www.example.com/photo.jpg' },
    'settings.showPhoto': { hint: 'Off: this CV prints no photo even if one is set. The photo itself is kept.' },
    'basics.email': { placeholder: EMAIL, hint: 'The address employers should write to.' },
    'basics.phone': { placeholder: PHONE, hint: 'Best with +country code. A number written without one is completed from your country (Where you live) or the CV’s language region, and rewritten in international form when you leave the field.' },
    'basics.url': { placeholder: WEB, hint: 'Your own website or portfolio, starting with https://.' },
    'basics.profiles': { hint: 'Accounts on networks such as LinkedIn or GitHub: one entry per network.' },
    'basics.profiles.network': { placeholder: 'e.g. LinkedIn' },
    'basics.profiles.username': { placeholder: 'e.g. your-name' },
    'basics.profiles.url': { placeholder: 'https://example.com/your-name' },
    'basics.location.countryCode': { hint: 'Decides how your address is printed and the country code added to a phone number written without one.' },
    'basics.location.address': { placeholder: 'e.g. 12 Example Street, Flat 3' },
    'basics.location.postalCode': { hint: 'Optional. As written in your country (e.g. 10115, 100-0001); printed where your country puts it.' },
    'basics.location.city': { placeholder: 'e.g. Bristol' },
    'basics.location.region': { placeholder: 'e.g. Ontario', hint: 'Optional: state, province or prefecture, where addresses use one.' },
    'basics.location.addressReading': { placeholder: 'とうきょうと みなとく', hint: 'The reading of your address in hiragana, printed above it on the 履歴書. Never generated.' },
    'basics.contactAddress.postalCode': { hint: 'As written in that country (e.g. 100-0001).' },
    'basics.contactAddress.phone': { placeholder: PHONE },
    'basics.contactAddress.address': { hint: 'Free-form, as written where it is.' },
    'basics.contactAddress.addressReading': { placeholder: 'とうきょうと みなとく', hint: 'Its reading in hiragana. Never generated.' },
    'basics.contactAddress.email': { placeholder: EMAIL },
    'basics.birthDate': { placeholder: '1990-01-31', hint: 'Optional: YYYY-MM-DD. Omit it unless it is customary where you apply.' },
    'basics.nationalities': { placeholder: 'IT, NG' },
    'basics.application.citizenship': { placeholder: 'e.g. U.S. Citizen' },
    'basics.application.disability.type': { hint: 'As on your registration (장애인 등록); printed exactly as entered.' },
    'basics.application.disability.degree': { hint: 'e.g. 심한 장애 or 심하지 않은 장애, as on your registration.' },
    'basics.application.disability.number': { placeholder: 'as printed on your 장애인등록증', hint: 'Only if the employer asks for it: copy the registration number exactly as printed on your 장애인등록증, in the form it is printed; nothing is reformatted. Do not enter your 주민등록번호 (resident registration number) unless the employer’s form explicitly asks for it.' },
    'basics.application.veteranNumber': { placeholder: '00-000000', hint: 'Only if you are a 취업지원대상자; otherwise leave it empty. Copy it as printed on your 국가유공자증 / 보훈등록증 (digits and hyphens, nothing is reformatted). 참전유공자 numbers are longer than 00-000000.' },
    'basics.application.lowIncome': { hint: 'Only if you want the legal preference; printed exactly as chosen.' },
    'basics.application.selfPR': { hint: 'Written for this application: your strengths, with examples. Printed in the 自己PR box.' },
    'basics.application.expertise': { hint: 'Your answer to question 2 of the Korean standard self-introduction (자기소개서), written for this application.' },
    'basics.application.resourcefulness': { hint: 'Your answer to question 3 of the 자기소개서, written for this application.' },
    'basics.application.challenge': { hint: 'Your answer to question 4 of the 자기소개서, written for this application.' },
    'basics.application.collaboration': { hint: 'Your answer to question 5 of the 자기소개서, written for this application.' },

    'work.position': { placeholder: 'e.g. Site Engineer', hint: 'Your role or job title.' },
    'work.name': { placeholder: 'e.g. Example Ltd', hint: 'Employer, client or context. Optional, e.g. for a career break.' },
    'work.department': { placeholder: 'e.g. Structural Design' },
    'work.startDate': { placeholder: '2021-04', hint: DATE_HINT },
    'work.endDate': { placeholder: '2023-09', hint: END_HINT },
    'work.location': { placeholder: 'e.g. Bristol, UK' },
    'work.url': { placeholder: WEB },
    'work.summary': { hint: 'A short paragraph about the role. A blank line starts a new paragraph.' },
    'work.highlights': { placeholder: 'e.g. Cut review time by a third', hint: 'One achievement per line; Enter adds the next.' },
    'work.employmentType': { placeholder: 'e.g. Full-time' },
    'work.hoursPerWeek': { placeholder: '40' },
    'work.payGrade': { placeholder: 'e.g. GS-2210-12' },
    'work.salary': { placeholder: 'e.g. $85,000 per year', hint: 'Optional; printed by the US federal layout as written.' },
    'work.supervisor': { hint: 'USAJOBS asks for a supervisor for each job, and whether they may be contacted.' },
    'work.supervisor.name': { hint: 'Your supervisor in this job.' },
    'work.supervisor.phone': { placeholder: PHONE },
    'work.supervisor.mayContact': { hint: 'Printed as “May contact: Yes / No”.' },
    'work.occupationCode': { placeholder: 'e.g. 2142', hint: 'An ISCO-08 code (2142 = civil engineers) or an ESCO occupation URI. Used by Europass and HR Open.' },

    'education.institution': { placeholder: 'e.g. Example University', hint: 'School, university or training provider. Optional.' },
    'education.level': { hint: 'The 학력사항 row of the Korean form. Entries without a level are left out of that grid.' },
    'education.studyType': { placeholder: 'e.g. BSc, Apprenticeship' },
    'education.area': { placeholder: 'e.g. Civil Engineering' },
    'education.startDate': { placeholder: '2017-09', hint: DATE_HINT },
    'education.endDate': { placeholder: '2021-06', hint: 'The end, or the expected end (Status says which). Same forms as the start.' },
    'education.status': { hint: 'Whether you finished; printed next to the end date (e.g. “expected”).' },
    'education.location': { placeholder: 'e.g. Bristol, UK' },
    'education.credits': { placeholder: 'e.g. 120 semester hours' },
    'education.score': { placeholder: 'e.g. First-class honours' },
    'education.courses': { placeholder: 'e.g. Structural Analysis', hint: 'One course per line; Enter adds the next.' },
    'education.summary': { hint: 'Anything else worth saying: thesis, exchange, distinctions.' },
    'education.url': { placeholder: WEB },

    'skills.name': { placeholder: 'e.g. Data analysis' },
    'skills.level': { placeholder: 'e.g. Advanced' },
    'skills.keywords': { placeholder: 'e.g. SQL, Python', hint: LIST_HINT },

    'languages.language': { placeholder: 'e.g. Portuguese', hint: 'Pick a suggestion to store its code too (Europass needs it), or type the language as you name it.' },
    'languages.code': { placeholder: 'pt-BR', hint: 'A BCP 47 language code; filled in when you pick a suggestion.' },
    'languages.native': { hint: 'Tick it for every language you grew up with; you may have several.' },
    'languages.fluency': { placeholder: 'e.g. Professional working proficiency' },
    'languages.cefr': { hint: 'Optional: A1 (beginner) to C2 (mastery) for each skill, as in the Europass self-assessment grid.' },

    'certificates.name': { placeholder: 'e.g. Chartered Engineer' },
    'certificates.issuer': { placeholder: 'e.g. Example Institution' },
    'certificates.number': { placeholder: 'e.g. EX-123456', hint: 'Printed only by layouts that ask for it.' },
    'certificates.date': { placeholder: '2022-03', hint: DATE_HINT },
    'certificates.url': { placeholder: WEB },

    'projects.name': { placeholder: 'e.g. Bridge monitoring app' },
    'projects.entity': { placeholder: 'e.g. Example Ltd' },
    'projects.roles': { placeholder: 'e.g. Lead developer, Designer', hint: LIST_HINT },
    'projects.url': { placeholder: WEB },
    'projects.startDate': { placeholder: '2022-01', hint: DATE_HINT },
    'projects.endDate': { placeholder: '2022-06', hint: END_HINT },
    'projects.description': { hint: 'What the project was and what you did.' },
    'projects.highlights': { placeholder: 'e.g. Used by 40 engineers', hint: 'One achievement per line; Enter adds the next.' },
    'projects.keywords': { placeholder: 'e.g. IoT, Python', hint: LIST_HINT },

    'awards.title': { placeholder: 'e.g. Engineer of the Year' },
    'awards.awarder': { placeholder: 'e.g. Example Society' },
    'awards.date': { placeholder: '2022-11', hint: DATE_HINT },
    'awards.summary': { hint: 'What it was for.' },

    'publications.name': { hint: 'The title of the work, as published.' },
    'publications.publisher': { placeholder: 'e.g. Example Journal of Engineering' },
    'publications.releaseDate': { placeholder: '2023-05', hint: DATE_HINT },
    'publications.url': { placeholder: 'https://example.com/paper', hint: 'A link, or a DOI written as a link (https://doi.org/…).' },
    'publications.summary': { hint: 'A sentence about it, if useful.' },

    'volunteer.position': { placeholder: 'e.g. Volunteer tutor' },
    'volunteer.organization': { placeholder: 'e.g. Example Food Bank' },
    'volunteer.url': { placeholder: WEB },
    'volunteer.startDate': { placeholder: '2019-03', hint: DATE_HINT },
    'volunteer.endDate': { placeholder: '2020-12', hint: END_HINT },
    'volunteer.summary': { hint: 'What you did there.' },
    'volunteer.highlights': { placeholder: 'e.g. Tutored 12 pupils a week', hint: 'One achievement per line; Enter adds the next.' },

    'interests.name': { placeholder: 'e.g. Hiking' },
    'interests.keywords': { placeholder: 'e.g. Alps, long-distance trails', hint: LIST_HINT },
    'references.name': { hint: 'Only with their permission. Many CVs just say “available on request”.' },
    'references.reference': { hint: 'Their words about you, or how to reach them.' },

    'settings.layout': { hint: 'The page design. National forms (履歴書, 職務経歴書, 이력서, Lebenslauf, US federal) follow their official layouts.' },
    'settings.locale': { placeholder: 'de-CH', hint: 'The language of this CV’s headings and dates, as a language code (e.g. en-GB, ja, de-CH).' },
    'settings.documentDate': { placeholder: '2026-04-01', hint: 'YYYY-MM-DD; empty = today.' },
    'settings.calendar': { hint: 'How years are printed on the Japanese forms.' },
    'settings.jpOrder': { hint: 'The order of the 職務経歴 section.' },
    'settings.blind': { hint: 'Leaves out the education section (학력사항) and the names of training providers, as blind hiring (블라인드 채용) requires.' },
    'settings.signature': { hint: 'Ends the CV with “Ort, Datum” and a line to sign, as German CVs often do.' },
    'settings.signaturePlace': { placeholder: 'e.g. Berlin' },
    'settings.paper': { hint: 'A4 almost everywhere; US Letter in the USA and Canada.' },
    'settings.accent': { hint: 'The colour of headings and rules in the Default and Lebenslauf layouts and the web page.' },
    'settings.primaryName': { hint: 'Which of your names this CV prints as your name, e.g. the name in Latin script for an English CV.' },
    'settings.addressDetail': { hint: 'Your full address, or only city and country (common for CVs sent widely).' },
    'include.veteransPreference': { hint: INCLUDE_HINT },
    'include.veteranNumber': { hint: INCLUDE_HINT },
    'include.disability': { hint: INCLUDE_HINT },
    'include.lowIncome': { hint: INCLUDE_HINT },
    'settings.direction': { hint: 'Automatic follows the CV’s language (right to left for Arabic, Hebrew, Persian, Urdu).' },
    'settings.headings': { hint: 'Your own section headings for this CV; empty = the built-in ones for its language.' },
  };
  list.forEach((f) => {
    Object.assign(f, GUIDE[f.key]);
    (f.parts || []).forEach((p) => Object.assign(p, GUIDE[f.key + '.' + p.key]));
  });

  /* ---------- queries ---------- */
  const ORDER = new Map(GROUPS.map((g, i) => [g, i]));
  list.sort((a, b) => ORDER.get(a.group) - ORDER.get(b.group)); // stable: declared order inside a group
  const byKey = new Map(list.map((f) => [f.key, f]));
  const partKeys = new Map(); // "basics.contactAddress.phone" -> its field
  list.forEach((f) => (f.parts || []).forEach((p) => partKeys.set(f.key + '.' + p.key, f)));
  const field = (key) => byKey.get(key) || partKeys.get(key) || null;

  /** The layouts that print `key` (a field or a part of one), or null when every layout does. */
  function usedBy(key) {
    const f = field(key);
    return f && f.layouts ? f.layouts.slice() : null;
  }
  /** True when `key` may carry text in several languages. */
  const translatable = (key) => !!(byKey.get(key) && byKey.get(key).translatable);
  /** Translatable keys of "basics" or a section name: { text: [names], items: [names of translatable lists] }. */
  function translatableOf(scope) {
    const out = { text: [], items: [] };
    list.forEach((f) => {
      const [s, ...rest] = f.key.split('.');
      if (s !== scope || rest.length !== 1 || !f.translatable) return;
      (f.type === 'lines' ? out.items : out.text).push(rest[0]);
    });
    return out;
  }

  const isBlank = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.some((x) => !isBlank(x)))
    || (typeof v === 'object' && !Array.isArray(v) && !Object.values(v).some((x) => !isBlank(x)));
  const at = (o, path) => path.reduce((x, k) => (x != null && typeof x === 'object' ? x[k] : undefined), o);
  /** Whether `values` holds something for the field. `values` is a document (or any object shaped like one) or a flat map
   * { key: value } (the key as in the registry, or without its "basics." prefix). In a section, one entry with a value counts. */
  function filled(f, values) {
    if (!values || typeof values !== 'object') return false;
    if (f.key in values) return !isBlank(values[f.key]);
    const path = f.key.split('.');
    const direct = at(values, path);
    if (direct !== undefined) return !isBlank(direct);
    if (path[0] === 'basics') {
      const short = path.slice(1).join('.');
      if (short in values) return !isBlank(values[short]);
      return !isBlank(at(values, path.slice(1)));
    }
    if (Array.isArray(values[path[0]])) return values[path[0]].some((e) => e && !isBlank(at(e, path.slice(1))));
    return false;
  }
  /** The fields of `group` to show: a ◇ field (one with `layouts`) is hidden only while it is empty and not printed by
   * `layout`: a layout id, or an array of ids (the master view: every layout of every CV). No `layout` = nothing is hidden. */
  function forGroup(group, opts) {
    const o = opts || {}, lay = o.layout == null ? null : [].concat(o.layout);
    return list.filter((f) => f.group === group && (!f.layouts || !lay || f.layouts.some((l) => lay.includes(l)) || (f.scope !== 'cv' && filled(f, o.values))));
  }

  PCV.fields = { list, groups: GROUPS.slice(), sectionOrder: SECTION_ORDER.slice(), get: field, usedBy, translatable, translatableOf, forGroup };
})();
