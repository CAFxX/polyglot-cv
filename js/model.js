/* Canonical data model = JSON Resume v1.0.0 (https://jsonresume.org/schema) plus a few optional,
 * clearly-named extension properties. JSON Resume forbids extra keys at the root but allows them inside basics, inside
 * every item and inside meta, so all extensions live there. Every one is optional, free text unless stated, never
 * derived from another field (no name splitting, no generated readings, no inferred gender, no reformatted addresses).
 *
 *  basics.givenName / basics.familyName  Optional structured name parts. NEVER derived by splitting `name`;
 *                                         only used by formats that want them (Europass, HR Open, vCard).
 *  basics.altName                         Name in another script / transliteration, as the person writes it.
 *  basics.nameReading                     Reading of the name as the person writes it (furigana for the 履歴書).
 *  basics.pronouns                        Free text.
 *  basics.gender                          Free text, no list, no default. Printed only by the Japanese 履歴書, whose
 *                                         性別 field is itself optional; never by the other layouts.
 *  basics.birthDate, basics.nationalities  Optional; many countries discourage them on CVs — leave blank.
 *  basics.location.address               Free-form, multi-line; no field is required, no format assumed.
 *  basics.location.addressReading        Reading of the address (ふりがな).
 *  basics.contactAddress                  { postalCode, address, addressReading, phone, email }: a second address
 *                                         (the 履歴書's 連絡先), only when it differs from the main one.
 *  basics.application                     Per-application data: { position, announcementNumber, motivation, requests,
 *                                         selfPR, citizenship, veteransPreference, federalStatus }, and for the Korean
 *                                         standard form: applicantType ("new" | "experienced": 구분 신입/경력),
 *                                         veteranNumber (보훈번호), disability { type, degree, number } (장애종별, 장애 정도,
 *                                         장애인 등록번호), lowIncome ("basicLivelihood" | "singleParent": 저소득층 여부),
 *                                         expertise, resourcefulness, challenge, collaboration (answers to 자기소개서
 *                                         questions 2–5; question 1 is `motivation`). All printed only as entered.
 *  work[].occupationCode                  Optional ISCO-08 code or ESCO occupation URI.
 *  work[].department, .employmentType     Free text (e.g. "Full-time", "正社員").
 *  work[].hoursPerWeek                    Number (US federal resumes require it).
 *  work[].payGrade, .salary               Free text, e.g. "GS-2210-12", "$98,000 per year".
 *  work[].supervisor                      { name, phone, mayContact: "yes" | "no" }.
 *  work[].startNote, .endNote             Text of the 入社 / 退社 rows in the 履歴書 (e.g. "入職", "一身上の都合により退社").
 *                                         Without them the rows say 入社 / 退社; a reason is never made up. The 職務経歴書
 *                                         prints endNote as its 退職理由.
 *  work[].category                        Free text: the kind of work (e.g. "営業", "経理事務"); the 職務経歴書's キャリア式
 *                                         groups jobs by it. (JSON Resume's own work[].description is its 事業内容.)
 *  education[].status                     "completed" | "expected" | "withdrawn" | "enrolled" | "coursework" (coursework
 *                                         finished without the degree: 수료, 単位取得満期退学).
 *  education[].level                      "secondary" | "shortCycle" | "bachelor" | "master" | "doctorate" (ISCED 2011
 *                                         levels 3, 5, 6, 7, 8) or "nonFormal" (vocational training, courses): the Korean
 *                                         form's 학력사항 rows (고등학교 … 대학원(박사)) and 직업훈련 및 기타 교육.
 *  education[].location, .credits         Free text (e.g. "Adelphi, MD", "120 semester hours").
 *  certificates[].number                  Licence or certificate number.
 *  certificates[].partialDate             In exported files only: a date known only to the year or month (JSON Resume
 *                                         1.0.0 requires certificates[].date to be a full date); read back on import.
 *  languages[].code                       BCP 47 / ISO 639 language code.
 *  languages[].native                     true for a mother tongue (people may have several).
 *  languages[].cefr                       { listening, reading, spokenInteraction, spokenProduction, writing } A1…C2.
 *  meta.polyglotcv                        Presentation settings: locale, direction, paper, accent, headings, order, hidden,
 *                                         showPhoto, layout (PDF layout id), documentDate (ISO date printed as the
 *                                         form's date; default today), calendar ("gregorian" | "japanese" era years),
 *                                         jpOrder ("chronological" 編年体式, the default | "reverse" 逆編年体式 | "career"
 *                                         キャリア式; 職務経歴書), blind (Korean public-sector blind hiring: no 학력사항, no
 *                                         training providers), signature (false hides the German Ort/Datum/Unterschrift
 *                                         line), signaturePlace.
 */
(function () {
  'use strict';
  const PCV = window.PCV;
  const U = PCV.util;

  const SECTION_ORDER = ['summary', 'work', 'education', 'projects', 'skills', 'languages', 'certificates', 'awards',
    'publications', 'volunteer', 'interests', 'references'];
  const ARRAYS = ['work', 'volunteer', 'education', 'awards', 'certificates', 'publications', 'skills', 'languages',
    'interests', 'references', 'projects'];

  function defaults() {
    return { locale: 'en', direction: 'auto', paper: 'A4', accent: '#1f5f6b', headings: {}, order: SECTION_ORDER.slice(), hidden: [] };
  }
  function empty() {
    const m = { basics: { name: '', label: '', email: '', phone: '', url: '', summary: '', location: {}, profiles: [] } };
    ARRAYS.forEach((k) => (m[k] = []));
    m.meta = { version: 'v1.0.0', polyglotcv: defaults() };
    return m;
  }

  /** Bring any JSON Resume-ish object into the shape the editor expects (without dropping unknown keys). */
  function normalize(input) {
    const m = U.deepCopy(input || {});
    m.basics = U.isObj(m.basics) ? m.basics : {};
    m.basics.location = U.isObj(m.basics.location) ? m.basics.location : {};
    m.basics.profiles = Array.isArray(m.basics.profiles) ? m.basics.profiles : [];
    if (typeof m.basics.nationalities === 'string') m.basics.nationalities = U.lines(m.basics.nationalities.replace(/,/g, '\n'));
    ARRAYS.forEach((k) => { if (!Array.isArray(m[k])) m[k] = []; });
    m.certificates.forEach((c) => { if (U.isObj(c) && c.partialDate) { if (!c.date) c.date = c.partialDate; delete c.partialDate; } });
    const listy = { work: ['highlights'], volunteer: ['highlights'], education: ['courses'], skills: ['keywords'], interests: ['keywords'], projects: ['highlights', 'keywords', 'roles'] };
    for (const [sec, fields] of Object.entries(listy)) {
      m[sec].forEach((it) => fields.forEach((f) => { if (typeof it[f] === 'string') it[f] = U.lines(it[f]); }));
    }
    m.meta = U.isObj(m.meta) ? m.meta : {};
    const s = Object.assign(defaults(), U.isObj(m.meta.polyglotcv) ? m.meta.polyglotcv : {});
    // keep any newly introduced section in the order list
    SECTION_ORDER.forEach((k) => { if (!s.order.includes(k)) s.order.push(k); });
    s.order = s.order.filter((k) => SECTION_ORDER.includes(k));
    m.meta.polyglotcv = s;
    return m;
  }

  /* JSON Resume 1.0.0 validity rules, shared with the backup (js/cvs.js): certificates[].date must be a full date
   * (YYYY-MM-DD), and every url/website an absolute URI (a scheme-less web address gets https://). */
  const isFullDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const needsScheme = (key, v) => /^(url|website)$/.test(key) && typeof v === 'string' && !/^[a-z][\w+.-]*:/i.test(v) && /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v);

  /** Export-ready JSON Resume: drop empties, stamp metadata. */
  function forExport(model) {
    const m = U.clean(U.deepCopy(model));
    m.$schema = 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json';
    m.meta = Object.assign({ version: 'v1.0.0' }, m.meta, { lastModified: new Date().toISOString().replace(/\.\d+Z$/, '') });
    m.meta.polyglotcv = Object.assign({}, m.meta.polyglotcv, { generator: PCV.GENERATOR }); // which app version wrote the file
    // JSON Resume 1.0.0 validates certificates[].date as a full date (YYYY-MM-DD) and every *url as an absolute URI.
    // Keep the file valid without losing anything: a partial date travels in certificates[].partialDate (read back
    // by normalize), and scheme-less web addresses get https://.
    (m.certificates || []).forEach((c) => { if (c.date && !isFullDate(c.date)) { c.partialDate = c.date; delete c.date; } });
    const absolute = (o) => { if (!U.isObj(o)) return; for (const [k, v] of Object.entries(o)) { if (needsScheme(k, v)) o[k] = 'https://' + v; else if (Array.isArray(v)) v.forEach(absolute); else absolute(v); } };
    absolute(m);
    const ordered = { $schema: m.$schema };
    for (const k of ['basics', ...ARRAYS, 'meta']) if (m[k] != null) ordered[k] = m[k];
    for (const k of Object.keys(m)) if (!(k in ordered)) ordered[k] = m[k];
    return ordered;
  }

  /** An imported model: normalised, with the language the file states, or none (`locale` left out) when it states none —
   * a language is never guessed; the doc operations (js/cvs.js) then keep the master's. */
  function imported(m, lang) {
    const out = normalize(m);
    if (typeof lang === 'string' && lang.trim()) out.meta.polyglotcv.locale = lang.trim(); else delete out.meta.polyglotcv.locale;
    return out;
  }

  const settings = (m) => (m.meta && m.meta.polyglotcv) || defaults();
  const direction = (m) => U.dirOf(settings(m).locale, settings(m).direction);

  /** Display name: as written. Structured parts are only a fallback when `name` is empty. */
  /** Path of entry `index` of a section (or "basics.profiles") for a warning about one field of it: by the entry's id when
   * the model carries ids (PCV.cvs.materialize with { ids: true }) — "work[w-abc]", as PCV.cvs.readPath reads it — by its
   * position otherwise ("work[0]"). Warnings (formats' warnings(model), layouts, PDF build) are { message, path? }: path
   * names the field the data came from ("basics.pronouns", entryPath('work', w, i) + '.hoursPerWeek'); a warning about no
   * single field has none. */
  const entryPath = (sec, entry, index) => `${sec}[${entry && entry.id != null ? entry.id : index}]`;

  function displayName(b) {
    if (!b) return '';
    if (b.name) return b.name;
    return [b.givenName, b.familyName].filter(Boolean).join(' ');
  }

  /** Human-readable location — uses free-form address as entered; never reorders it into one country's format. */
  function locationText(loc, locale, { withAddress = true } = {}) {
    if (!loc) return '';
    const country = loc.countryCode ? U.displayName('region', loc.countryCode, locale) : '';
    if (withAddress && loc.address) {
      const parts = U.lines(loc.address);
      const tail = [loc.postalCode, loc.city, loc.region, country].filter((v) => v && !parts.some((p) => p.includes(v)));
      return parts.concat(tail).join(U.listSep(locale));
    }
    return [loc.city, loc.region, country].filter(Boolean).join(U.listSep(locale));
  }

  // Every sample is fictitious: people, organisations, qualifications and addresses are invented; web and e-mail
  // addresses use reserved names (RFC 2606 / RFC 6761: example.com/.org/.net and the .example TLD). Phone numbers come
  // only from ranges regulators reserve for fiction, and are left out where the country has none:
  //   UK  07700 900000–900999 (mobile) — Ofcom, "Telephone numbers for use in TV and radio drama programmes"
  //       https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama
  //   DE  (0)30 23125 000–999 (Berlin) — Bundesnetzagentur, "Rufnummern für Medienproduktionen (Drama Numbers)"
  //       https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Nummerierung/DramaNumbers/artikel.html
  //   US  NPA 555-0100–0199 — NANPA, "555 Line Numbers" https://nanpa.com/numbering/555-line-numbers
  const SAMPLES = {
    en: {
      basics: {
        // written given name first, as she does in the UK, so Europass (given + family parts) shows it as written
        name: 'Minh Khai Nguyễn', givenName: 'Minh Khai', familyName: 'Nguyễn',
        label: 'Structural Engineer', email: 'minhkhai@example.org', phone: '+44 7700 900123', url: 'https://minhkhai.example',
        summary: 'Chartered structural engineer with twelve years of experience designing bridges and public buildings across three continents. I specialise in timber–concrete composite systems and in retrofitting ageing infrastructure for a changing climate.\n\nComfortable leading multidisciplinary teams, mentoring juniors, and explaining engineering trade-offs to non-specialists.',
        location: { address: '12 Example Wharf', city: 'Bristol', countryCode: 'GB' },
        profiles: [{ network: 'Fediverse', username: '@minhkhai@social.example', url: 'https://social.example/@minhkhai' }, { network: 'Research profile', username: 'minhkhai', url: 'https://research.example.org/minhkhai' }],
      },
      work: [
        { name: 'Example Bridgeworks Ltd', position: 'Lead Structural Engineer', location: 'Bristol, United Kingdom', url: 'https://example.com', startDate: '2020-03', summary: 'Lead engineer for movable and fixed bridges along the Bristol harbourside. Named Young Engineer of the Year 2023 by the Example Society of Civil Engineers.', highlights: ['Led design of a 140 m bascule bridge delivered 4 months ahead of schedule', 'Introduced parametric design workflow, reducing iteration time by 60%', 'Mentor to six graduate engineers'], occupationCode: '2142' },
        { position: 'Career break — family care', startDate: '2018-09', endDate: '2020-02', summary: 'Full-time carer for a family member. Completed a part-time course in timber engineering.' },
        { name: 'Công ty Tư vấn Xây dựng Ví Dụ', position: 'Structural Engineer', location: 'Ho Chi Minh City, Viet Nam', startDate: '2012-07', endDate: '2018-08', highlights: ['Designed foundations for 20+ mid-rise residential buildings on soft clay', 'Delivered seismic assessments for 12 schools'] },
      ],
      education: [
        { institution: 'Example University of Technology', location: 'Delft, Netherlands', area: 'Structural Engineering', studyType: 'MSc', startDate: '2010', endDate: '2012', score: 'Cum laude', courses: ['Bridge Design', 'Timber Structures'] },
        { institution: 'Ví Dụ Polytechnic University', location: 'Ho Chi Minh City, Viet Nam', area: 'Civil Engineering', studyType: 'BEng', startDate: '2005', endDate: '2010' },
      ],
      skills: [
        { name: 'Structural analysis', level: 'Expert', keywords: ['FEM', 'SCIA Engineer', 'Eurocodes'] },
        { name: 'Computational design', keywords: ['Grasshopper', 'Python'] },
      ],
      languages: [
        { language: 'Vietnamese', code: 'vi', fluency: 'Native speaker', native: true },
        { language: 'English', code: 'en', fluency: 'Proficient', cefr: { listening: 'C2', reading: 'C2', spokenInteraction: 'C1', spokenProduction: 'C1', writing: 'C1' } },
        { language: 'Dutch', code: 'nl', fluency: 'Independent', cefr: { listening: 'B2', reading: 'B2', spokenInteraction: 'B1', spokenProduction: 'B1', writing: 'B1' } },
      ],
      certificates: [{ name: 'Chartered Bridge Engineer', issuer: 'Example Institution of Bridge Engineers', date: '2016-05-12' }],
      publications: [{ name: 'Timber–concrete composite decks for short-span bridges', publisher: 'Example Journal of Bridge Structures', releaseDate: '2022', url: 'https://journal.example.org/2022/timber-concrete-decks' }],
      volunteer: [{ organization: 'Open bridge-inspection dataset', position: 'Maintainer', startDate: '2021', url: 'https://example.org/bridges', summary: 'Volunteer-maintained dataset of 3,000 annotated inspection photos.' }],
      references: [{ name: 'Ingrid Bakker, Technical Director, Example Bridgeworks', reference: 'Khai combines rigorous analysis with a rare talent for explaining it to clients.' }],
      meta: { polyglotcv: { locale: 'en-GB' } },
    },
    ar: {
      basics: {
        name: 'ليلى حداد', givenName: 'ليلى', familyName: 'حداد', altName: 'Layla Haddad', label: 'مهندسة برمجيات', email: 'layla@example.org', // no phone: Jordan has no published fictitious range
        summary: 'مهندسة برمجيات بخبرة ثماني سنوات في تطوير تطبيقات الويب متعددة اللغات وأنظمة الدفع الإلكتروني.',
        location: { city: 'عمّان', countryCode: 'JO' }, profiles: [],
      },
      work: [{ name: 'شركة المثال للتقنية', position: 'مهندسة برمجيات أولى', startDate: '2019-01', highlights: ['قيادة فريق من خمسة مطورين', 'دعم اللغة العربية والكتابة من اليمين إلى اليسار في المنتج'] }],
      education: [{ institution: 'جامعة المثال', area: 'علم الحاسوب', studyType: 'بكالوريوس', startDate: '2011', endDate: '2015' }],
      skills: [{ name: 'تطوير الويب', keywords: ['TypeScript', 'React', 'Node.js'] }],
      languages: [{ language: 'العربية', code: 'ar', native: true }, { language: 'الإنجليزية', code: 'en', cefr: { listening: 'C1', reading: 'C1', spokenInteraction: 'B2', spokenProduction: 'B2', writing: 'C1' } }],
      meta: { polyglotcv: { locale: 'ar-JO' } },
    },
    ja: {
      basics: {
        name: '佐藤 花子', nameReading: 'さとう はなこ', altName: 'Hanako Sato', givenName: '花子', familyName: '佐藤', label: 'データサイエンティスト', email: 'hanako@example.com', // no phone: Japan has no published fictitious range
        summary: '製造業向けの需要予測と品質管理モデルの開発に七年間従事。統計モデリングと機械学習の両方に精通しています。',
        location: { address: '東京都架空区見本町1-2-3', addressReading: 'とうきょうと かくうく みほんちょう', postalCode: '000-0000', countryCode: 'JP' }, profiles: [],
        application: {
          motivation: '貴社の製造業向けデータ活用事業に強い関心を持ち、志望いたしました。需要予測と品質管理の分野で培った統計モデリングの経験を活かし、現場の課題解決に貢献したいと考えております。',
          selfPR: '数値で語ることを大切にしています。前職では品質データの可視化を通じて不良率を半減させました。',
          requests: '貴社の規定に従います。',
        },
      },
      work: [
        { name: '株式会社サンプル', department: 'データ分析部', position: '主任データサイエンティスト', employmentType: '正社員', startDate: '2018-04', highlights: ['需要予測モデルの精度を15%改善', '社内勉強会を主催'] },
        { name: '株式会社テスト工業', department: '品質保証部', position: '品質管理エンジニア', employmentType: '正社員', startDate: '2014-04', endDate: '2016-03', endNote: '一身上の都合により退社', summary: '製造ラインの品質データ分析を担当。' },
      ],
      education: [
        { institution: '架空区立見本高等学校', startDate: '2007-04', endDate: '2010-03' },
        { institution: '見本大学', area: '工学部 情報学科', startDate: '2010-04', endDate: '2014-03' },
        { institution: '見本大学大学院', area: '情報学研究科', studyType: '修士課程', startDate: '2016-04', endDate: '2018-03' },
      ],
      skills: [{ name: '機械学習', keywords: ['Python', 'PyTorch', 'ベイズ統計'] }],
      languages: [{ language: '日本語', code: 'ja', native: true }, { language: '英語', code: 'en', cefr: { listening: 'B2', reading: 'C1', spokenInteraction: 'B2', spokenProduction: 'B1', writing: 'B2' } }],
      certificates: [{ name: '見本情報処理技術者試験 合格', issuer: '見本情報処理推進協会', date: '2013-10-25' }, { name: '見本英語コミュニケーションテスト 865点 取得', date: '2019-06-14' }],
      meta: { polyglotcv: { locale: 'ja-JP', layout: 'jp-rirekisho' } },
    },
    ko: {
      basics: {
        name: '남궁하린', givenName: '하린', familyName: '남궁', altName: 'Namgung Harin', label: '백엔드 개발자', email: 'harin.namgung@example.com', // no phone: Korea has no published fictitious range
        summary: '결제 시스템과 대용량 트래픽 처리 경험을 갖춘 8년 차 백엔드 개발자입니다. 안정성과 관측 가능성을 중시하며, 팀의 코드 리뷰 문화를 이끌어 왔습니다.',
        location: { address: '서울특별시 가상구 예시로 123', postalCode: '00000', countryCode: 'KR' }, profiles: [],
        application: {
          position: '백엔드 개발 (결제 플랫폼)', applicantType: 'experienced',
          motivation: '안정적인 결제 경험이 곧 신뢰라고 믿습니다. 대용량 결제 승인 시스템을 운영한 경험을 살려 귀사 결제 플랫폼의 가용성과 확장성을 높이는 데 기여하고 싶습니다.',
          expertise: '결제 승인 API를 설계하고 운영하며 초당 처리량을 3배로 높였습니다. 장애 대응 프로세스를 수립해 평균 복구 시간을 단축했고, 이 경험은 지원 직무의 핵심 요건과 맞닿아 있습니다.',
        },
      },
      work: [
        { name: '주식회사 가나다페이', department: '결제플랫폼팀', position: '선임 개발자', startDate: '2021-03', summary: '결제 승인 API 설계 및 운영', highlights: ['초당 처리량 3배 향상', '장애 대응 프로세스 수립', '오픈소스 Kotlin 결제 SDK 메인테이너 (2022.5~)'] },
        { name: '라마바소프트', position: '개발자', startDate: '2017-01', endDate: '2021-02', highlights: ['사내 배포 자동화 도구 개발'] },
      ],
      education: [
        { institution: '가나다대학교', area: '컴퓨터공학', studyType: '학사', level: 'bachelor', startDate: '2011-03', endDate: '2017-02', status: 'completed' },
        { institution: '가나다데이터교육원', area: '빅데이터 분석 실무 과정', level: 'nonFormal', startDate: '2019-03', endDate: '2019-05', credits: '120시간', summary: 'Spark 기반 대용량 데이터 처리' },
      ],
      certificates: [{ name: '가나다 정보처리 기사', issuer: '가나다자격평가원', number: '16201012345A', date: '2016-08-19' }, { name: '가나다 데이터베이스 실무자', issuer: '가나다데이터교육원', number: 'DB-034512', date: '2018-04-27' }],
      skills: [{ name: '백엔드', keywords: ['Java', 'Kotlin', 'Spring', 'PostgreSQL'] }],
      languages: [{ language: '한국어', code: 'ko', native: true }, { language: '영어', code: 'en', cefr: { listening: 'B2', reading: 'C1', spokenInteraction: 'B2', spokenProduction: 'B2', writing: 'B2' } }],
      meta: { polyglotcv: { locale: 'ko-KR', layout: 'kr-standard' } },
    },
    de: {
      basics: {
        name: 'Jonas Weber', givenName: 'Jonas', familyName: 'Weber', label: 'Wirtschaftsinformatiker', email: 'jonas.weber@example.com', phone: '+49 30 23125 456', nationalities: ['DE'],
        location: { address: 'Fiktivweg 7', postalCode: '00000', city: 'Berlin', countryCode: 'DE' }, profiles: [],
      },
      work: [
        { name: 'Beispiel Logistik GmbH', position: 'IT-Projektleiter', location: 'Berlin', startDate: '2021-04', highlights: ['Einführung eines Lagerverwaltungssystems an sechs Standorten', 'Leitung eines Teams von acht Personen'] },
        { position: 'Elternzeit', startDate: '2020-06', endDate: '2021-03' },
        { name: 'Beispieldaten AG', position: 'Junior Consultant SAP', location: 'Düsseldorf', startDate: '2017-10', endDate: '2020-05', highlights: ['Beratung von Mittelstandskunden bei der Migration auf S/4HANA'] },
      ],
      education: [
        { institution: 'Beispiel-Universität Köln', area: 'Wirtschaftsinformatik', studyType: 'B.Sc.', startDate: '2013-10', endDate: '2017-09', score: '1,7' },
        { institution: 'Beispiel-Gymnasium, Köln', studyType: 'Abitur', endDate: '2013-06', score: '2,1' },
      ],
      certificates: [{ name: 'Zertifikat Projektmanagement (Grundstufe)', issuer: 'Beispiel-Akademie für Projektmanagement', date: '2019-02-15' }],
      skills: [{ name: 'EDV', keywords: ['SAP S/4HANA', 'SQL', 'Python'] }, { name: 'Führerschein', keywords: ['Klasse B'] }],
      languages: [{ language: 'Deutsch', code: 'de', native: true }, { language: 'Englisch', code: 'en', cefr: { listening: 'C1', reading: 'C1', spokenInteraction: 'C1', spokenProduction: 'C1', writing: 'B2' } }],
      volunteer: [{ organization: 'Lebensmittelhilfe Beispielstadt e. V.', position: 'Ehrenamtlicher Fahrer', startDate: '2015' }],
      meta: { polyglotcv: { locale: 'de-DE', layout: 'de-lebenslauf', signaturePlace: 'Berlin' } },
    },
    us: {
      basics: {
        name: 'María José Rodríguez', givenName: 'María José', familyName: 'Rodríguez', label: 'IT Specialist', email: 'mj.rodriguez@example.com', phone: '+1 202 555 0143',
        summary: 'IT specialist with 12 years of experience in information security, cloud migration and help-desk operations for federal and state agencies.',
        location: { address: '1200 Example Ave NW, Apt 5', city: 'Washington', region: 'DC', postalCode: '00000', countryCode: 'US' }, profiles: [],
        application: { position: 'IT Specialist (INFOSEC), GS-2210-13', announcementNumber: 'ABC-26-12345-MP', citizenship: 'U.S. Citizen', veteransPreference: '5-point (TP)' },
      },
      work: [
        { name: 'U.S. Department of Example', department: 'Office of the CIO', position: 'IT Specialist (INFOSEC)', payGrade: 'GS-2210-12', location: 'Washington, DC', startDate: '2020-06', hoursPerWeek: 40, salary: '$117,962 per year', supervisor: { name: 'Alex Chen', phone: '(202) 555-0100', mayContact: 'yes' },
          summary: "Lead security engineer for the agency's cloud authorization program.", highlights: ['Led FedRAMP Moderate authorization for 14 cloud services, cutting the average time to an ATO from 11 to 6 months.', "Wrote the agency's continuous-monitoring playbook, adopted by 3 bureaus.", 'Received a Special Act Award (09/2023) for the cloud authorization program.'] },
        { name: 'Example County Department of Information Technology', position: 'Systems Administrator', location: 'Annapolis, MD', startDate: '2016-02', endDate: '2020-05', hoursPerWeek: 40, highlights: ['Migrated 220 servers to a hybrid cloud with no unplanned downtime.', 'Automated patching, raising compliance from 71% to 98%.'] },
        { name: 'Example Learning Center', position: 'Computer Lab Assistant', employmentType: 'Part-time', location: 'Silver Spring, MD', startDate: '2012-09', endDate: '2016-01', hoursPerWeek: 20, supervisor: { name: 'Dana Lee', mayContact: 'no' }, highlights: ['Supported 300 students a week on Windows and macOS.'] },
      ],
      education: [{ institution: 'Example State University', location: 'Adelphi, MD', studyType: 'Bachelor of Science', area: 'Cybersecurity Management and Policy', endDate: '2015-12', score: '3.8/4.0', credits: '120 semester hours' }],
      certificates: [{ name: 'Certified Example Security Professional (CESP)', issuer: 'Example Security Certification Council', number: '123456', date: '2019-03-22' }, { name: 'Example Cloud Solutions Architect – Associate', issuer: 'Example Cloud Institute', date: '2022-08-30' }],
      skills: [{ name: 'Security', keywords: ['NIST SP 800-53', 'FedRAMP', 'Splunk', 'Zero Trust'] }, { name: 'Cloud', keywords: ['AWS', 'Azure', 'Terraform'] }],
      languages: [{ language: 'English', code: 'en', native: true }, { language: 'Spanish', code: 'es', native: true }],
      meta: { polyglotcv: { locale: 'en-US', paper: 'Letter', layout: 'us-federal' } },
    },
    // Every field the app has (but a photo), to look around with. Some of it no format can hold as such, so this sample
    // shows those warnings on purpose; London numbers come from Ofcom's drama range 020 7946 0000–0999.
    all: {
      basics: {
        name: 'Robin Ashford', givenName: 'Robin', familyName: 'Ashford', altName: 'Ρόμπιν Άσφορντ', nameReading: 'ロビン アシュフォード', pronouns: 'they/them',
        label: 'Urban Data Analyst', email: 'robin.ashford@example.com', phone: '+44 20 7946 0123', url: 'https://robin.example.com',
        summary: 'Data analyst for city transport and housing, eight years in local government and a planning consultancy.\n\n- Open data and reproducible analysis\n- Plain-language reports for councillors and residents',
        location: { address: 'Flat 2, 10 Example Street', postalCode: 'ZZ1 0AA', city: 'London', region: 'Greater London', countryCode: 'GB', addressReading: 'イグザンプル ストリート' },
        contactAddress: { postalCode: 'ZZ2 0BB', address: '4 Sample Mews, London', addressReading: 'サンプル ミューズ', phone: '+44 20 7946 0456', email: 'robin.post@example.com' },
        profiles: [{ network: 'Code hosting', username: 'robin-ashford', url: 'https://code.example.com/robin-ashford' }],
        birthDate: '1990-03-14', nationalities: ['GB', 'IE'], gender: 'Non-binary',
        application: {
          position: 'Senior Data Analyst', announcementNumber: 'EX-2026-0042', applicantType: 'experienced', citizenship: 'British and Irish citizen',
          federalStatus: 'Not a current federal employee', veteransPreference: 'None',
          motivation: 'I want to make transport data useful to the people who use the buses.', selfPR: 'I turn messy data into decisions people can check.',
          requests: 'Hybrid working, two days in the office.', expertise: 'Built the council’s open bus-reliability dashboard.',
          resourcefulness: 'Replaced a paid reporting tool with a small open-source pipeline.', challenge: 'Cut the time to publish monthly figures from ten days to two.',
          collaboration: 'Ran a joint data group with three neighbouring councils.',
        },
      },
      work: [
        { name: 'Example City Council', department: 'Transport Planning', position: 'Data Analyst', employmentType: 'Full-time', category: 'Data analysis', location: 'London, United Kingdom', url: 'https://council.example.org', startDate: '2021-05', startNote: 'Joined', description: 'Local authority, 4,000 staff', summary: 'Analysis of bus, cycling and road-safety data for the transport committee.', highlights: ['Published the open bus-reliability dashboard', 'Trained 30 colleagues in reproducible analysis'], hoursPerWeek: 37, payGrade: 'Grade 8', salary: '£48,000 per year', supervisor: { name: 'Jordan Example', phone: '+44 20 7946 0789', mayContact: 'yes' }, occupationCode: '2511' },
        { name: 'Sample Planning Partners', position: 'Junior Analyst', employmentType: 'Full-time', location: 'Manchester, United Kingdom', startDate: '2018-09', endDate: '2021-04', endNote: 'Left to join the council', highlights: ['Housing-need models for six local plans'], hoursPerWeek: 40 },
      ],
      education: [
        { institution: 'University of Example', location: 'Leeds, United Kingdom', url: 'https://university.example.org', area: 'Geography', studyType: 'BSc', level: 'bachelor', status: 'completed', startDate: '2009-09', endDate: '2012-06', score: 'First-class honours', credits: '360 credits', courses: ['Spatial statistics', 'Urban geography'], summary: 'Dissertation on bus routes and school attendance.' },
        { institution: 'Example Data Academy', area: 'Data engineering bootcamp', level: 'nonFormal', status: 'completed', startDate: '2019-01', endDate: '2019-03', credits: '120 hours' },
      ],
      skills: [{ name: 'Data analysis', level: 'Advanced', keywords: ['R', 'Python', 'SQL', 'QGIS'] }],
      languages: [
        { language: 'English', code: 'en', native: true },
        { language: 'Irish', code: 'ga', fluency: 'Intermediate', cefr: { listening: 'B1', reading: 'B2', spokenInteraction: 'B1', spokenProduction: 'B1', writing: 'A2' } },
      ],
      certificates: [{ name: 'Certified Example Data Professional', issuer: 'Example Data Institute', number: 'EDP-004211', date: '2022-11-04', url: 'https://certs.example.org/edp-004211' }],
      projects: [{ name: 'Open bus-reliability dashboard', entity: 'Example City Council', roles: ['Lead developer'], url: 'https://buses.example.org', startDate: '2022-01', endDate: '2022-09', description: 'Monthly reliability figures for every route, published as open data.', highlights: ['Used by 12,000 residents a month'], keywords: ['R', 'Shiny'] }],
      awards: [{ title: 'Open Data Award', awarder: 'Example Open Data Society', date: '2023-06', summary: 'For the bus-reliability dashboard.' }],
      publications: [{ name: 'Measuring bus reliability with open data', publisher: 'Example Journal of Transport Analysis', releaseDate: '2023-02', url: 'https://journal.example.org/2023/bus-reliability', summary: 'A method any council can reuse.' }],
      volunteer: [{ organization: 'Example Coding Club', position: 'Volunteer mentor', url: 'https://club.example.org', startDate: '2019', summary: 'Weekly data sessions for teenagers.', highlights: ['Mentored 40 students'] }],
      interests: [{ name: 'Cycling', keywords: ['route mapping'] }, { name: 'Choir singing' }],
      references: [{ name: 'Jordan Example, Head of Transport Planning, Example City Council', reference: 'Robin makes complicated data clear and trustworthy.' }],
      meta: { polyglotcv: { locale: 'en-GB' } },
    },
  };

  /** The phone fields whose value is not exactly one phone number (PCV.util.telHref is null): printed as written, but
   *  without the tap-to-call link the documents give a phone number. Only the fields the CV's layout prints: basics.phone
   *  (every document), basics.contactAddress.phone (履歴書), work[].supervisor.phone (federal resume). → [{ message, path }] */
  function phoneWarnings(m) {
    const U = PCV.util, b = (m && m.basics) || {}, layout = settings(m).layout || 'default', out = [];
    const MSG = 'Put one phone number here (with an extension if needed) to make it a tap-to-call link in the PDF, Word, Markdown and web page; as it is, it is printed as written, without a link.';
    const check = (v, path) => { if (v != null && String(v).trim() && !U.telHref(v)) out.push({ message: MSG, path }); };
    check(b.phone, 'basics.phone');
    if (layout === 'jp-rirekisho') check((b.contactAddress || {}).phone, 'basics.contactAddress.phone');
    if (layout === 'us-federal') (m.work || []).forEach((w, i) => check(((w && w.supervisor) || {}).phone, entryPath('work', w, i) + '.supervisor.phone'));
    return out;
  }
  /** The sample that shows each layout (the Japanese sample also shows the 職務経歴書): for the app opened ready for a
   * form (js/app.js, ?layout=) and the site's link-preview images (tools/og-image.mjs). */
  const LAYOUT_SAMPLES = { default: 'en', 'jp-rirekisho': 'ja', 'jp-shokumu': 'ja', 'de-lebenslauf': 'de', 'kr-standard': 'ko', 'us-federal': 'us' };
  /** That sample, set to print in `layout` (null for a layout without one). */
  function sampleFor(layout) {
    if (!Object.prototype.hasOwnProperty.call(LAYOUT_SAMPLES, layout)) return null;
    const m = normalize(SAMPLES[LAYOUT_SAMPLES[layout]]);
    if (layout !== 'default') m.meta.polyglotcv.layout = layout;
    return m;
  }
  PCV.model = { SECTION_ORDER, ARRAYS, LAYOUT_SAMPLES, defaults, entryPath, phoneWarnings, empty, normalize, imported, forExport, isFullDate, needsScheme, settings, direction, displayName, locationText, sample: (k) => normalize(SAMPLES[k || 'en']), sampleFor };
})();
