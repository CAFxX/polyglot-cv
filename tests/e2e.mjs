// End-to-end checks in headless Chromium: render, export every format, round-trip import, PDF build + extract.
// Usage: node tests/e2e.mjs <outDir> [fontDir]
//   fontDir: a node_modules/@expo-google-fonts directory; CDN font requests are served from it (offline tests).
//   Without it, fonts come from the real mirrors (as for users), which also checks their SRI hashes.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname, basename, extname } from 'node:path';

const out = resolve(process.argv[2] || 'test-out');
const fontDir = process.argv[3] && resolve(process.argv[3]);
mkdirSync(out, { recursive: true });
const root = resolve(new URL('..', import.meta.url).pathname);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
// Fonts: every mirror the app may try. npm-package mirrors are served from the local fontDir (same bytes, so the
// SRI hashes match); GitHub mirrors answer 404, which also exercises the fallback order.
if (fontDir) {
  await page.route((u) => /^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|raw\.githubusercontent\.com)\//.test(u.href), async (route) => {
    const m = /@expo-google-fonts\/([^@/]+)@[^/]+\/(.+)$/.exec(route.request().url());
    const p = m && join(fontDir, m[1], m[2]);
    if (p && existsSync(p)) return route.fulfill({ body: readFileSync(p), contentType: 'font/ttf', headers: { 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: 404, body: 'not available offline', headers: { 'access-control-allow-origin': '*' } });
  });
}
// Minimal WebMCP host (Chromium has none without a flag/origin trial): records registerTool() calls.
await page.addInitScript(() => {
  const tools = new Map();
  Object.defineProperty(document, 'modelContext', { value: { registerTool: async (t) => { tools.set(t.name, t); }, waitForToolsUntil() {} } });
  window.__webmcpTools = tools;
  try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* first-visit welcome would cover the UI */ }
});
await page.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html')));
await page.waitForFunction(() => window.PCV && window.PCV.app);

let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg); };

for (const sample of ['en', 'ar', 'ja', 'ko', 'de', 'us']) {
  console.log(`\n== sample ${sample}`);
  const res = await page.evaluate(async (sample) => {
    const { PCV } = window; const M = PCV.model;
    const m = M.sample(sample);
    PCV.app.model = m;
    const strip = (o) => { const c = JSON.parse(JSON.stringify(PCV.model.forExport(o))); delete c.meta.lastModified; return c; };
    const exports = {}, rt = {};
    for (const id of ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume']) {
      const f = PCV.formats[id];
      exports[id] = f.export(m);
      const back = PCV.app.importText(exports[id], f.filename);
      rt[id] = { source: back.source, model: strip(back.model) };
    }
    const pdf = await PCV.pdf.build(m);
    const files = await PCV.pdf.extract(pdf.bytes);
    const fromPdf = await PCV.app.importFile('x.pdf', pdf.bytes);
    const zip = PCV.util.zip(files.map((f) => ({ name: f.name, data: f.data })));
    const fromZip = await PCV.app.importFile('x.zip', new Uint8Array(await zip.arrayBuffer()));
    return {
      exports, rt, orig: strip(m), pdf: Array.from(pdf.bytes), warnings: pdf.warnings, pages: pdf.pages,
      attached: files.map((f) => f.name), fromPdf: strip(fromPdf.model), pdfSource: fromPdf.source, fromZip: strip(fromZip.model),
    };
  }, sample);
  const dir = join(out, sample); mkdirSync(dir, { recursive: true });
  const PCV_FILENAMES = await page.evaluate(() => Object.fromEntries(Object.values(window.PCV.formats).map((f) => [f.id, f.filename])));
  for (const [id, text] of Object.entries(res.exports)) writeFileSync(join(dir, PCV_FILENAMES[id]), text);
  writeFileSync(join(dir, 'resume.pdf'), Buffer.from(res.pdf));
  check(res.attached.join() === 'resume.json,attachment.xml,hr-open-candidate.json,schema-org-person.jsonld,hresume.html', `PDF embeds 5 files under standard / self-describing names: ${res.attached.join(', ')}`);
  check(JSON.stringify(res.fromPdf) === JSON.stringify(res.orig), `PDF → import is lossless (via ${res.pdfSource})`);
  check(JSON.stringify(res.fromZip) === JSON.stringify(res.orig), 'ZIP → import is lossless');
  check(JSON.stringify(res.rt.jsonresume.model) === JSON.stringify(res.orig), 'JSON Resume round-trip is lossless');
  check(JSON.stringify(res.rt.hresume.model) === JSON.stringify(res.orig), 'hResume HTML round-trip is lossless (embedded JSON)');
  for (const id of ['europass', 'hropen', 'jsonld']) {
    const a = res.orig, b = res.rt[id].model;
    const same = (p) => JSON.stringify(p(a)) === JSON.stringify(p(b));
    check(res.rt[id].source.length > 0 && same((x) => id === 'europass' && (x.basics.givenName || x.basics.familyName) ? [x.basics.givenName, x.basics.familyName] : x.basics.name) && same((x) => x.basics.email || '') && same((x) => x.work.map((w) => [w.position, w.name || '', w.startDate, w.endDate || ''])) && same((x) => x.education.map((e) => [e.institution, e.startDate])),
      `${id}: name/email/work/education survive round-trip (detected as ${res.rt[id].source})`);
    check(same((x) => x.languages.map((l) => [l.native || false, JSON.stringify(l.cefr || {})])), `${id}: languages (native + CEFR) survive`);
    // A number in national form (07700 900123) is kept as written, or comes back in international form
    // (+44 7700 900123 from Europass): then the national significant number must survive with a calling code.
    const digits = (x) => (x.basics.phone || '').replace(/\D/g, '');
    const national = !/^\s*(\+|00)/.test(a.basics.phone || '');
    const phoneOk = same(digits) || (national && !!digits(a) && /^\+/.test(b.basics.phone || '') && digits(b).endsWith(digits(a).replace(/^0/, '')));
    check(phoneOk, `${id}: phone survives (${a.basics.phone || '—'} → ${b.basics.phone || '—'})`);
    const counts = (x) => ['projects', 'awards', 'interests', 'references', 'certificates', 'publications', 'volunteer', 'skills'].map((k) => k + ':' + (x[k] || []).length).join(' ');
    check(same(counts), `${id}: every section survives (${counts(b)})`);
    check(same((x) => [(x.awards || []).map((a) => a.title), (x.projects || []).map((p) => p.name), (x.interests || []).map((i) => i.name), (x.references || []).map((r) => r.name)]), `${id}: awards/projects/interests/references content survives`);
  }
  console.log('  pages:', res.pages, 'warnings:', res.warnings);
}
// torture test: mononym, nothing but a name, missing dates/employers, many scripts, long tokens
console.log('\n== torture');
const torture = await page.evaluate(async () => {
  const { PCV } = window;
  const empty = await PCV.pdf.build(PCV.model.empty());
  const m = PCV.model.normalize({
    basics: { name: 'Aroha', label: 'सॉफ़्टवेयर इंजीनियर · מהנדסת תוכנה', summary: 'ภาษาไทยไม่มีการเว้นวรรคระหว่างคำซึ่งต้องตัดบรรทัดอย่างถูกต้องตามพจนานุกรม และ한국어도 지원합니다. Ελληνικά επίσης. 🙂\n\nhttps://example.org/a/very/long/path/that/does/not/contain/any/spaces/at/all/and/must/still/wrap/somewhere/safely/index.html', location: { countryCode: 'NZ' } },
    work: [{ position: 'Kaitiaki (guardian) of a community garden' }, { position: 'ⴰⵙⵍⵎⴰⴷ ⵏ ⵜⵎⴰⵣⵉⵖⵜ', name: 'Tifinagh: no bold weight exists, so bold is synthetic' }, { name: 'דוגמה בע״מ', position: 'מפתחת', startDate: '2015' }, { position: 'Freelance', startDate: '2001-02-03', endDate: '2001-02-03' }],
    education: [{ area: 'Self-taught' }],
    languages: [{ language: 'te reo Māori', code: 'mi', native: true }, { language: 'English', code: 'en', native: true }, { language: 'NZ Sign Language', code: 'nzs' }],
    meta: { polyglotcv: { locale: 'mi-NZ' } },
  });
  const pdf = await PCV.pdf.build(m);
  const outs = {}; for (const id of ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume']) outs[id] = PCV.formats[id].export(m);
  return { emptyPages: empty.pages, pdf: Array.from(pdf.bytes), warnings: pdf.warnings, europass: outs.europass, hropen: outs.hropen };
});
writeFileSync(join(out, 'torture.pdf'), Buffer.from(torture.pdf));
writeFileSync(join(out, 'torture-europass.xml'), torture.europass);
writeFileSync(join(out, 'torture-hropen.json'), torture.hropen);
check(torture.emptyPages === 1, 'an empty resume still produces a valid PDF');
check(torture.warnings.length === 0, 'all scripts found fonts: ' + JSON.stringify(torture.warnings));

// National PDF layouts: build each one for suitable samples, extract its text, check the form's key labels and that
// nothing the form leaves out (or the law bars) is printed.
console.log('\n== PDF layouts');
const { spawnSync: spawnL } = await import('node:child_process');
mkdirSync(join(out, 'layouts'), { recursive: true });
const layoutPdfs = [];
const pdfText = (f) => spawnL('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8' }).stdout || '';
const squash = (t) => t.replace(/\s+/g, '');
const LAYOUT_CASES = [
  // [file, layout, sample, patch (applied in the page), labels that must be extracted, strings that must NOT appear, expected pages]
  ['default-ja', 'default', 'ja', null, ['佐藤 花子', '職務経歴'], [], null],
  ['jp-rirekisho-ja', 'jp-rirekisho', 'ja', null, ['履歴書', '日現在', 'ふりがな', 'さとうはなこ', '氏名', '※性別', '現住所', '連絡先', '学歴・職歴（各別にまとめて書く）', '学歴', '職歴', '入学', '卒業', '修了', '入社', '一身上の都合により退社', '現在に至る', '以上', '免許・資格', '志望の動機、特技、好きな学科、アピールポイントなど', '本人希望記入欄', '※「性別」欄：記載は任意です。'], ['Hanako', 'pronouns'], 2],
  ['jp-rirekisho-era', 'jp-rirekisho', 'ja', { meta: { polyglotcv: { calendar: 'japanese', documentDate: '2026-12-08' } }, basics: { gender: '女性', birthDate: '1992-06-15' } }, ['令和8年12月8日現在', '平成4年6月15日生', '（満34歳）', '女性', '平成19', '令和元'], [], 2],
  ['jp-rirekisho-overflow', 'jp-rirekisho', 'ja', { overflow: 12 }, ['学歴・職歴（続き）', '株式会社第12', '以上'], [], 3],
  ['jp-rirekisho-rtl', 'jp-rirekisho', 'ar', null, ['履歴書', 'ليلى حداد', 'شركة المثال للتقنية'], [], 2],
  ['jp-shokumu-ja', 'jp-shokumu', 'ja', null, ['職務経歴書', '佐藤 花子', '■職務要約', '■職務経歴', '期間', '業務内容', '株式会社テスト工業（正社員）', '（2年0ヶ月）', '【実績】', '退職理由：一身上の都合により退社', '■活かせる能力', '■語学力', '■資格・免許', '■自己PR', '以上', '株式会社サンプル'], ['■略歴', 'さとう', '性別'], 1],
  ['jp-shokumu-career', 'jp-shokumu', 'ja', { meta: { polyglotcv: { jpOrder: 'career', calendar: 'japanese', documentDate: '2026-12-08' } }, basics: { application: { position: 'データサイエンティスト' } }, work: [{ name: '株式会社サンプル', category: 'データ分析', startDate: '2018-04', description: '製造業向けソフトウェアの開発（従業員120人）' }, { name: '株式会社テスト工業', category: '品質管理', startDate: '2014-04', endDate: '2016-03' }] }, ['■応募職種', '■略歴', '平成26年4月～平成28年3月', '【データ分析】', '【品質管理】', '事業内容：製造業向けソフトウェアの開発（従業員120人）', '（8年9ヶ月）'], [], null],
  ['kr-standard-ko', 'kr-standard', 'ko', { basics: { birthDate: '1993-02-01', gender: '여성', nationalities: ['KR'] } }, ['응시원서[이력서 포함]', '구분', '신입( ), 경력(○)', '지원직무', '접수번호', '지원자 성명', '(한글) 남궁하린', '(영문) Namgung Harin', '(현거주지)', '연락처', '(휴대전화)', '전자우편', '경력사항', '회사명', '업무(직무내용)', '직급', '근무기간(연, 월)', '자격명', '자격증번호', '발급기관', '취득일자', '학력사항', '학력(■표시)', '졸업 여부(■표시)', '■ 대학교', '컴퓨터공학', '■ 졸업', '훈련/교육명', '훈련/교육내용', '교육시간(학점)', '120시간', '보훈번호', '장애종별', '장애인 등록번호', '□ 기본 사항', '1. 주요 경력사항', '주요업무실적', '(50개월)', '2. 자격증 보유 현황', '자격종목', '합격년월일', '2016.8.19.', '3. 직업훈련 및 기타 교육', '□ 필요시 추가사항', '4. 기타 실적, 능력 등', '자기소개서', '1. 우리 회사를 지원한 동기와 포부에 대해 기술하여 주십시오.', '안정적인 결제 경험이 곧 신뢰라고 믿습니다.'], ['1993', '여성', '생년월일', '성별', '사진', '가나다대학교', '위 사항은', '(서명)', '4. 취업지원대상자 여부', '5. 저소득층 여부'], 3],
  ['kr-standard-blind', 'kr-standard', 'ko', { meta: { polyglotcv: { blind: true } } }, ['응시원서[이력서 포함]', '훈련/교육명', '빅데이터 분석 실무', 'Spark 기반 대용량 데이터 처리'], ['학력사항', '가나다대학교', '컴퓨터공학'], 3],
  ['kr-standard-extras', 'kr-standard', 'ko', { basics: { application: { applicantType: 'new', veteranNumber: '12-345678', disability: { type: '지체', degree: '심하지 않은 장애', number: '1234-56' }, lowIncome: 'singleParent', collaboration: '팀 간 장애 대응 훈련을 함께 설계했습니다.' } }, publications: [{ name: '결제 시스템의 장애 격리', publisher: '가나다정보학회', releaseDate: '2023-06-15', summary: '서킷 브레이커 설계 사례' }], awards: [{ title: '사내 해커톤 대상', awarder: '주식회사 가나다페이', date: '2022-11' }] }, ['신입(○), 경력( )', '4. 취업지원대상자 여부', '12-345678', '5. 장애인 여부', '심하지 않은 장애', '1. 연구실적', '가나다정보학회', '2023.6.15.', '1-1. 연구실적별 주요내용', '3. 수상 실적', '사내 해커톤 대상', '5. 저소득층 여부', '｢한부모가족지원법｣ 상 보호대상자', '팀 간 장애 대응 훈련을 함께 설계했습니다.'], [], null],
  ['us-federal-us', 'us-federal', 'us', { basics: { birthDate: '1985-04-02', gender: 'Female', pronouns: 'she/her', nationalities: ['US'] } }, ['María José Rodríguez', 'Work Experience', '06/2020 – Present', '40 hours per week', 'GS-2210-12', 'Supervisor: Alex Chen', 'may contact: Yes', 'Education', 'Credits: 120 semester hours', 'Certifications and Licenses', 'Citizenship: U.S. Citizen', 'Page 1 of'], ['1985', 'Female', 'she/her'], null],
  ['us-federal-long', 'us-federal', 'us', { long: true }, ['Work Experience'], [], null],
  ['us-federal-rtl', 'us-federal', 'ar', null, ['ليلى حداد', 'Work Experience'], [], 1],
  ['de-lebenslauf-de', 'de-lebenslauf', 'de', { photo: true }, ['Lebenslauf', 'Persönliche Daten', 'Anschrift', 'Berufserfahrung', 'seit 04/2021', '10/2017 – 05/2020', 'Ausbildung', 'Note: 1,7', 'Sprachen', 'Muttersprache', 'Ort, Datum', 'Berlin,', 'Unterschrift'], [], null],
  ['de-lebenslauf-nosig', 'de-lebenslauf', 'de', { meta: { polyglotcv: { signature: false } } }, ['Lebenslauf'], ['Ort, Datum', 'Unterschrift'], null],
];
for (const [file, layout, sample, patch, want, unwanted, pages] of LAYOUT_CASES) {
  const r = await page.evaluate(async ({ layout, sample, patch }) => {
    const { PCV } = window;
    const m = PCV.model.sample(sample);
    const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (v && typeof v === 'object' && !Array.isArray(v)) merge(a[k] = a[k] || {}, v); else a[k] = v; } };
    if (patch) {
      const { overflow, long, photo, ...rest } = patch;
      merge(m, rest);
      if (overflow) for (let i = 1; i <= overflow; i++) m.work.push({ name: `株式会社第${i}`, startDate: `19${50 + i}-04`, endDate: `19${50 + i}-09` });
      if (long) for (let i = 0; i < 4; i++) m.work.push(...m.work.slice(0, 3).map((w) => Object.assign({}, w, { highlights: (w.highlights || []).concat(w.highlights || []) })));
      if (photo) { // a small PNG drawn in the page
        const c = document.createElement('canvas'); c.width = 70; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#8aa'; g.fillRect(0, 0, 70, 90); g.fillStyle = '#355'; g.beginPath(); g.arc(35, 34, 18, 0, 7); g.fill(); g.fillRect(10, 58, 50, 32);
        m.basics.image = c.toDataURL('image/png');
      }
    }
    const pdf = await PCV.pdf.build(m, { layout });
    return { bytes: Array.from(pdf.bytes), warnings: pdf.warnings, pages: pdf.pages };
  }, { layout, sample, patch });
  const f = join(out, 'layouts', file + '.pdf');
  writeFileSync(f, Buffer.from(r.bytes));
  layoutPdfs.push(f);
  const text = squash(pdfText(f));
  const missing = want.filter((w) => !text.includes(squash(w)));
  check(!missing.length, `${file}: text extracts with the form's labels` + (missing.length ? ` — missing: ${missing.join(' | ')}` : ''));
  const leaked = unwanted.filter((w) => text.includes(squash(w)));
  check(!leaked.length, `${file}: prints nothing the layout must leave out` + (leaked.length ? ` — found: ${leaked.join(' | ')}` : ''));
  if (pages) check(r.pages === pages, `${file}: ${r.pages} page(s), expected ${pages}`);
  const expectWarn = /overflow|long|us-federal-rtl/.test(file); // the Arabic sample has no hours per week
  const fontWarn = r.warnings.filter((w) => /font|glyph/i.test(w));
  check(!fontWarn.length && (expectWarn ? r.warnings.length > 0 : r.warnings.length === 0), `${file}: ${expectWarn ? 'warns' : 'no warnings'}` + (r.warnings.length ? ': ' + r.warnings.join(' | ') : ''));
  if (file === 'us-federal-long') check(r.pages > 2 && r.warnings.some((w) => /2 pages/.test(w)), `us-federal-long: ${r.pages} pages → two-page-limit warning`);
  if (file === 'us-federal-us') check(r.pages <= 2, `us-federal-us: fits the two-page limit (${r.pages})`);
  // the embedded-standards note sits on the last page
  const last = squash(spawnL('pdftotext', ['-f', String(r.pages), '-l', String(r.pages), '-enc', 'UTF-8', f, '-'], { encoding: 'utf8' }).stdout || '');
  check(/JSONResume.*Europass.*HROpen.*schema\.org.*hResume/.test(last), `${file}: embedded-standards note on the last page`);
}

// LinkedIn "Get a copy of your data" export (synthetic, with the real headers)
// (The Twitter handle contains a dot, which X does not allow, so the https://x.com/… URL the importer builds
// cannot point at a real account.)
const li = await page.evaluate(async () => {
  const { PCV } = window;
  const files = [
    ['Profile.csv', 'First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers\nAmaka,Okafor,,,Mar 4,Data engineer,"Builds pipelines, ""at scale"".",Software,,"Lagos, Nigeria",[amaka.example],"[PERSONAL:https://amaka.example.org,PORTFOLIO:https://x.example.org/a,b]",\n'],
    ['Positions.csv', 'Company Name,Title,Description,Location,Started On,Finished On\nExample &amp; Co,Engineer,"- Built X\n- Ran Y",Lagos,Feb 2021,\nOld Example Corp,Intern,Did things,,2019,Dec 2020\n'],
    ['Education.csv', 'School Name,Start Date,End Date,Notes,Degree Name,Activities\nLagoon Example University,2015,2019,,BSc,Chess club\n'],
    ['Languages.csv', 'Name,Proficiency\nIgbo,Native or bilingual proficiency\nFrench,Limited working proficiency\n'],
    ['Certifications.csv', 'Name,Url,Authority,Started On,Finished On,License Number\nCloud Cert,https://c.example,CloudOrg,Jan 2022,,ABC-1\n'],
    ['Email Addresses.csv', 'Email Address,Confirmed,Primary,Updated On\nold@example.org,Yes,No,1/1/20\namaka@example.org,Yes,Yes,1/1/24\n'],
    ['Publications.csv', 'Name,Published On,Description,Publisher,Url\nA paper,"Mar 5, 2023",,Journal,\n'],
  ].map(([name, t]) => ({ name, data: new TextEncoder().encode(t) }));
  const zip = new Uint8Array(await PCV.util.zip(files).arrayBuffer());
  const r = await PCV.app.importFile('Basic_LinkedInDataExport_01-01-2026.zip', zip);
  const m = r.model;
  return { source: r.source, name: m.basics.name, given: m.basics.givenName, email: m.basics.email, url: m.basics.url, summary: m.basics.summary, work: m.work.map((w) => [w.name, w.startDate, w.endDate || '', (w.highlights || []).length]), edu: m.education[0].endDate, native: m.languages.filter((l) => l.native).map((l) => l.language), cert: m.certificates[0].issuer + '|' + m.certificates[0].date, pub: m.publications[0].releaseDate, profiles: m.basics.profiles.length };
});
console.log('\n== LinkedIn import', JSON.stringify(li));
check(li.source === 'LinkedIn data export' && li.name === 'Amaka Okafor' && li.given === 'Amaka' && li.email === 'amaka@example.org' && li.url === 'https://amaka.example.org' && li.summary === 'Builds pipelines, "at scale".', 'LinkedIn export: profile, primary email, website, quoted CSV');
check(JSON.stringify(li.work) === JSON.stringify([['Example & Co', '2021-02', '', 2], ['Old Example Corp', '2019', '2020-12', 0]]) && li.edu === '2019' && li.native.join() === 'Igbo' && li.cert === 'CloudOrg|2022-01' && li.pub === '2023-03-05' && li.profiles === 2, 'LinkedIn export: positions, dates, languages, certifications (mapped by header), publications');

// WebMCP tools for agents
const mcp = await page.evaluate(async () => {
  const T = window.__webmcpTools, call = (n, a = {}) => T.get(n).execute(a, {});
  const before = window.PCV.app.model;
  const names = [...T.keys()];
  const guide = (await call('get_instructions')).markdown;
  const schema = await call('get_schema');
  await call('set_model', { model: window.PCV.model.sample('en') });
  await call('apply_patch', { patch: [{ op: 'replace', path: '/basics/label', value: 'Bridge Engineer' }, { op: 'add', path: '/skills/-', value: { name: 'Diving' } }] });
  let bad = null; try { await call('apply_patch', { patch: [{ op: 'test', path: '/basics/label', value: 'nope' }] }); } catch (e) { bad = e.message; }
  const m = await call('get_model');
  const jr = await call('export_format', { format: 'jsonresume' });
  const pdf = await call('export_format', { format: 'pdf', layout: 'de-lebenslauf' });
  const formats = await call('list_formats');
  window.PCV.app.model = before;
  return { names, guide: guide.includes('Never split or reorder a name'), schema: !!(schema.allOf && schema.$schema), label: m.basics.label, skills: m.skills.length, bad, jrValid: jr.validation && jr.validation.ok, pdf: pdf.base64.slice(0, 8), layouts: formats.layouts.length, annotated: [...T.values()].filter((t) => t.annotations && t.annotations.consequentialHint).length };
});
console.log('\n== WebMCP tools', JSON.stringify(mcp));
check(mcp.names.length === 11 && mcp.guide && mcp.schema && mcp.layouts === 6, 'WebMCP: 11 tools registered; guide, schema and layouts served');
check(mcp.label === 'Bridge Engineer' && mcp.skills === 3 && /Test failed/.test(mcp.bad || ''), 'WebMCP: set_model + apply_patch (RFC 6902, all-or-nothing)');
check(mcp.jrValid === true && mcp.pdf === 'JVBERi0x' && mcp.annotated >= 5, 'WebMCP: export_format returns validated files and PDFs; mutating tools are marked consequential');

// microformats-only import (no embedded JSON)
const mf = await page.evaluate(() => {
  const { PCV } = window;
  const html = PCV.formats.hresume.export(PCV.model.sample('en')).replace(/<script[\s\S]*?<\/script>/g, '');
  const m = PCV.app.importText(html, 'mf.html').model;
  return { name: m.basics.name, work: m.work.length, edu: m.education.length, skills: m.skills.length, email: m.basics.email, city: m.basics.location.city };
});
console.log('\n== microformats-only import', mf);
check(mf.name === 'Nguyễn Minh Khai' && mf.work === 3 && mf.edu === 2 && mf.email && mf.city === 'Bristol', 'h-resume microformats parsed without embedded JSON');

// Validation of every generated file. In the browser (js/validate.js) always; with the reference validators when
// configured (each optional, like PDFA_CHECK):
//   JSONRESUME_VALIDATOR=<node_modules/resume-schema>   official JSON Resume validator (z-schema), schema v1.0.0
//   HROPEN_SCHEMAS=<dir with Common/ and Recruiting/>    official HR Open 4.3 JSON schemas, via python3 -I tests/validators/hropen-check.py (needs jsonschema)
//   EUROPASS_XSD=<dir with europass-candidate.xsd>       xmllint (libxml2) against the unofficial J0ker98 XSD
//   VNU_JAR=<path to vnu.jar>                            W3C Nu HTML Checker (Java) for hresume.html
// Where a reference validator runs, the in-browser verdict must agree with it.
console.log('\n== validation');
{
  const { spawnSync } = await import('node:child_process');
  const IDS = ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'];
  const FILES = await page.evaluate(() => Object.fromEntries(Object.values(window.PCV.formats).map((f) => [f.id, f.filename])));
  const cases = [];
  for (const s of ['en', 'ar', 'ja']) for (const id of IDS) cases.push({ id, name: `${s}/${FILES[id]}`, valid: true });
  cases.push({ id: 'europass', name: 'torture-europass.xml', valid: true }, { id: 'hropen', name: 'torture-hropen.json', valid: true });
  // Deliberately broken files, derived from the English sample: every validator must reject them.
  mkdirSync(join(out, 'invalid'), { recursive: true });
  const en = (id) => readFileSync(join(out, 'en', FILES[id]), 'utf8');
  const edit = (id, f) => { const j = JSON.parse(en(id)); f(j); return JSON.stringify(j, null, 2); };
  const broken = [
    ['jsonresume', 'resume.json', edit('jsonresume', (j) => { j.basics.name = 42; j.unknownTopLevel = true; }), 'a number as name and an unknown top-level key'],
    ['hropen', 'hr-open-candidate.json', edit('hropen', (j) => { j.profiles[0].employment = 'none'; j.person.communication.email[0].address = 5; }), 'employment not an array, e-mail not a string'],
    ['europass', 'europass-cv.xml', en('europass').replace('<hr:FamilyName', '<hr:Nickname>x</hr:Nickname><hr:FamilyName'), 'an element the XSD does not allow'],
    ['europass', 'europass-not-well-formed.xml', en('europass').replace('</CandidatePerson>', ''), 'not well-formed XML'],
    ['jsonld', 'schema-org-person.jsonld', edit('jsonld', (j) => { j.favouriteColour = 'teal'; j.knowsAbout[0]['@type'] = 'Skil'; j.worksFor[0].worksFor.birthDate = '1990'; }), 'an unknown property, an unknown type, a property outside its domain'],
    ['jsonld', 'jsonld-syntax.jsonld', edit('jsonld', (j) => { j['@context'] = [j['@context'][0], { name: { '@id': 'not an IRI' } }]; }), 'an invalid JSON-LD context'],
    ['hresume', 'hresume.html', en('hresume').replace('class="h-resume hresume ', 'class="'), 'no h-resume root (neither h-resume nor classic hresume)'],
    ['hresume', 'hresume-html-error.html', en('hresume').replace('<body>', '<body>\n<p id="a" id="b"><div></div>'), 'HTML errors (duplicate attribute, stray end tag)'],
  ];
  for (const [id, name, text, why] of broken) { writeFileSync(join(out, 'invalid', name), text); cases.push({ id, name: 'invalid/' + name, valid: false, why }); }
  for (const c of cases) c.text = readFileSync(join(out, c.name), 'utf8');
  const results = await page.evaluate((cases) => Promise.all(cases.map((c) => window.PCV.validate(c.id, c.text))), cases.map(({ id, text }) => ({ id, text })));
  const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  const external = {
    jsonresume: process.env.JSONRESUME_VALIDATOR && ['resume-schema (official)', (f) => run(process.execPath, ['-e',
      `require(${JSON.stringify(resolve(process.env.JSONRESUME_VALIDATOR))}).validate(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')), (e, r) => { if (e) { console.log(JSON.stringify(e).slice(0, 400)); process.exit(1); } process.exit(r.valid ? 0 : 1); })`, f])],
    hropen: process.env.HROPEN_SCHEMAS && ['python-jsonschema + official HR Open 4.3 schemas', (f) => run('python3', ['-I', join(root, 'tests/validators/hropen-check.py'), process.env.HROPEN_SCHEMAS, f])],
    europass: process.env.EUROPASS_XSD && ['xmllint + J0ker98 XSD', (f) => run('xmllint', ['--noout', '--nonet', '--schema', join(process.env.EUROPASS_XSD, 'europass-candidate.xsd'), f])],
    hresume: process.env.VNU_JAR && ['W3C Nu HTML Checker', (f) => run('java', ['-jar', process.env.VNU_JAR, '--errors-only', f])],
  };
  // vnu only judges HTML syntax: a well-formed page without microformats is valid HTML.
  const vnuJudges = (c) => c.valid || /HTML errors/.test(c.why);
  // Known limitation the app warns about: JSON Resume v1.0.0 wants full dates (YYYY-MM-DD) on certificates, and the
  // samples have year-month ones. The validator must report exactly those, nothing else.
  const knownLimit = (c, r) => c.valid && c.id === 'jsonresume' && !r.ok && r.errors.every((e) => /^\/certificates\/\d+\/date: /.test(e));
  cases.forEach((c, i) => {
    const r = results[i];
    if (knownLimit(c, r)) Object.assign(c, { valid: false, why: 'only its partial certificate dates, which the app warns about' });
    check(r.ok === c.valid, `${c.name}: ${c.valid ? 'valid' : 'reported invalid'} in the browser (${r.validator})${c.valid ? '' : ' — ' + c.why}` + (r.ok === c.valid ? (r.ok ? '' : `: ${r.errors[0]}`) : `\n      ${r.errors.slice(0, 8).join('\n      ') || '(no errors reported)'}`));
    const ext = external[c.id];
    if (ext && (c.id !== 'hresume' || vnuJudges(c))) {
      const x = ext[1](join(out, c.name));
      const ok = x.status === 0;
      check(ok === r.ok && ok === c.valid, `${c.name}: ${ext[0]} says ${ok ? 'valid' : 'invalid'}, in-browser says ${r.ok ? 'valid' : 'invalid'}` + (ok === r.ok && ok === c.valid ? '' : '\n      ' + (x.stdout + x.stderr).replace(/Picked up [^\n]*\n/g, '').trim().slice(0, 1200)));
    }
  });
  const used = Object.entries(external).filter(([, v]) => v).map(([k, v]) => `${k}: ${v[0]}`);
  console.log('  reference validators: ' + (used.length ? used.join('; ') : 'none configured (set JSONRESUME_VALIDATOR, HROPEN_SCHEMAS, EUROPASS_XSD, VNU_JAR)'));
}

// UI interactions
console.log('\n== UI');
page.on('dialog', (d) => d.accept());
await page.evaluate(() => { localStorage.clear(); window.PCV.app.model = window.PCV.model.sample('en'); });
await page.click('[data-side="settings"]');
await page.fill('#set-locale', 'fr');
await page.press('#set-locale', 'Enter');
await page.locator('#set-locale').evaluate((el) => el.dispatchEvent(new Event('change')));
await page.waitForFunction(() => document.querySelector('#page [data-section="work"] h2').textContent === 'Expérience professionnelle', null, { timeout: 3000 }).catch(() => {});
check(await page.locator('#page [data-section="work"] h2').textContent() === 'Expérience professionnelle', 'changing locale to fr localizes headings');
check(/mars 2020/.test(await page.locator('#page').innerText()), 'dates follow the locale (mars 2020)');
await page.click('[data-side="edit"]');
await page.fill('#b-name', 'Ngũgĩ wa Thiong’o');
await page.waitForTimeout(300);
check((await page.locator('#page h1').innerText()) === 'Ngũgĩ wa Thiong’o', 'editing the name updates the preview');
// (before the PDF tab: headless Chromium has no PDF viewer, so the preview iframe itself counts as a download)
const dl = page.waitForEvent('download', { predicate: (x) => x.suggestedFilename() !== 'download', timeout: 30000 });
await page.click('.menu > button');
await page.click('#export-menu [role=menuitem] >> nth=0');
const d = await dl;
check(/\.pdf$/.test(d.suggestedFilename()), 'Export → PDF downloads ' + d.suggestedFilename());
await d.saveAs(join(out, 'exported.pdf'));
{
  const dz = page.waitForEvent('download', { timeout: 60000 });
  await page.click('.menu > button');
  await page.click('#export-menu [role=menuitem] >> text=Everything (.zip)');
  const z = await dz; await z.saveAs(join(out, 'exported.zip'));
  const { spawnSync } = await import('node:child_process');
  const t = spawnSync('unzip', ['-t', join(out, 'exported.zip')], { encoding: 'utf8' });
  const l = spawnSync('unzip', ['-v', join(out, 'exported.zip')], { encoding: 'utf8' });
  check(t.status === 0 && /No errors/.test(t.stdout), 'Export → ZIP is valid for Info-ZIP unzip');
  check(/Defl:/.test(l.stdout) && /Polyglot CV \d/.test(l.stdout), 'ZIP entries are Deflate-compressed and the archive comment names the app version');
}
check(await page.locator('#export-menu').isHidden(), 'export menu closes after choosing an item');
const menuItems = await page.locator('#export-menu [role=menuitem]').count();
const nLayouts = await page.evaluate(() => Object.keys(window.PCV.layouts).length);
const menuTitles = await page.locator('#export-menu [role=menuitem] b').allInnerTexts();
check(nLayouts === 6 && menuItems === nLayouts + 6, `export menu lists one PDF per layout (${nLayouts}), ZIP and 5 single formats (${menuItems} items)`);
check(menuTitles.slice(0, nLayouts).every((t) => t.startsWith('PDF — ')) && menuTitles.includes('PDF — 履歴書 (Japan)') && /zip/i.test(menuTitles[nLayouts]), 'Document group: ' + menuTitles.slice(0, nLayouts + 1).join(', '));
{
  const dl3 = page.waitForEvent('download', { timeout: 30000 });
  await page.click('.menu > button');
  await page.click(`#export-menu [role=menuitem] >> text=PDF — 履歴書 (Japan)`);
  const f3 = await dl3;
  check(/-jp-rirekisho\.pdf$/.test(f3.suggestedFilename()), 'Export → PDF — 履歴書 downloads ' + f3.suggestedFilename());
  await f3.saveAs(join(out, 'exported-rirekisho.pdf'));
  check(/履歴書/.test(squash(pdfText(join(out, 'exported-rirekisho.pdf')))), 'the exported 履歴書 PDF uses that layout');
}
for (let i = nLayouts + 1; i < menuItems; i++) { // single formats
  const dl2 = page.waitForEvent('download', { timeout: 10000 });
  await page.click('.menu > button');
  await page.click(`#export-menu [role=menuitem] >> nth=${i}`);
  const f = await dl2;
  check(f.suggestedFilename().length > 5, 'Export → single format downloads ' + f.suggestedFilename());
}
await page.keyboard.press('Escape');
await page.focus('.menu > button'); await page.keyboard.press('ArrowDown');
check(await page.evaluate(() => document.activeElement.getAttribute('role') === 'menuitem'), 'export menu opens with the keyboard');
await page.keyboard.press('Escape');
check(await page.locator('#export-menu').isHidden(), 'Escape closes the export menu');
await page.click('[data-tab="pdf"]');
await page.waitForFunction(() => /page/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 30000 });
check(/5 data files embedded/.test(await page.locator('#pdf-status').innerText()), 'PDF tab renders: ' + await page.locator('#pdf-status').innerText());
{ // the "PDF layout" setting drives the PDF tab
  await page.click('[data-side="settings"]');
  const before = await page.locator('#pdf-open').getAttribute('href');
  await page.selectOption('#set-layout', 'jp-rirekisho');
  check(await page.locator('#set-calendar').count() === 1 && await page.locator('#set-documentDate').count() === 1, 'choosing the 履歴書 layout shows its settings (date, calendar)');
  await page.waitForFunction((b) => document.querySelector('#pdf-open').getAttribute('href') !== b && /page/.test(document.querySelector('#pdf-status').textContent), before, { timeout: 30000 }).catch(() => {});
  const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector('#pdf-open').href)).arrayBuffer())));
  writeFileSync(join(out, 'preview-rirekisho.pdf'), Buffer.from(bytes));
  check(/履歴書/.test(squash(pdfText(join(out, 'preview-rirekisho.pdf')))) && await page.evaluate(() => window.PCV.app.model.meta.polyglotcv.layout) === 'jp-rirekisho', 'PDF tab preview follows the selected layout (meta.polyglotcv.layout)');
  await page.selectOption('#set-layout', 'default');
  check(await page.locator('#set-calendar').isDisabled() && await page.locator('#set-documentDate').isDisabled() && /Used by/.test(await page.locator('#settings').textContent()), 'form-specific settings are disabled (with a note) for the default layout');
  await page.selectOption('#set-layout', 'jp-rirekisho');
  check(await page.locator('#set-calendar').isEnabled() && await page.locator('#set-jpOrder').isDisabled() && await page.locator('#set-blind').isDisabled(), 'the 履歴書 enables its own settings only');
  await page.selectOption('#set-layout', 'default');
}
await page.click('[data-tab="formats"]');
await page.selectOption('#format-select', 'europass');
check((await page.locator('#format-code').innerText()).includes('<Candidate'), 'Formats tab shows Europass XML');
await page.waitForFunction(() => /^(ok|bad)$/.test(document.querySelector('#format-valid').dataset.state), null, { timeout: 10000 }).catch(() => {});
check(/^✓ Valid — unofficial XSD \(J0ker98\)/.test(await page.locator('#format-valid').innerText()), 'Formats tab shows the validation result: ' + await page.locator('#format-valid').innerText());
await page.setInputFiles('#import-input', join(out, 'ja', 'resume.pdf'));
await page.waitForFunction(() => document.querySelector('#page h1') && document.querySelector('#page h1').textContent === '佐藤 花子', null, { timeout: 10000 }).catch(() => {});
check((await page.locator('#page h1').innerText()) === '佐藤 花子', 'Import of an exported PDF through the file picker restores the resume');
await page.setInputFiles('#import-input', join(out, 'en', 'europass-cv.xml'));
await page.waitForTimeout(500);
check((await page.locator('#page h1').innerText()).includes('Minh Khai'), 'Import of Europass XML through the file picker');
await page.click('[data-side="json"]');
check((await page.locator('#json-edit').inputValue()).includes('"basics"'), 'JSON tab shows canonical JSON');

// UI screenshots
await page.click('[data-tab="page"]');
await page.click('[data-side="edit"]');
await page.evaluate(() => { window.PCV.app.model = window.PCV.model.sample('en'); });
await page.screenshot({ path: join(out, 'ui.png') });
await page.locator('#page .pcv-resume').screenshot({ path: join(out, 'page-en.png') });
await page.evaluate(() => { window.PCV.app.model = window.PCV.model.sample('ar'); });
await page.locator('#page .pcv-resume').screenshot({ path: join(out, 'page-ar.png') });

// Phones: no horizontal overflow, Edit/Preview switch, PDF actions instead of an inline viewer
{
  const { devices } = createRequire(import.meta.url)('playwright');
  for (const dev of ['Pixel 7', 'iPhone 13']) {
    const ctx = await browser.newContext({ ...devices[dev] });
    await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
    const mp = await ctx.newPage();
    await mp.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html'))); await mp.waitForFunction(() => window.PCV && window.PCV.app);
    const fits = () => mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const editFits = await fits();
    await mp.click('.pane-switch [data-pane=preview]');
    const previewFits = await fits(), pageShown = await mp.locator('#page .pcv-resume').isVisible(), editorHidden = await mp.locator('#editor').isHidden();
    await mp.click('[data-tab=pdf]');
    await mp.waitForFunction(() => /page/.test(document.querySelector('#pdf-status').textContent), null, { timeout: 60000 }).catch(() => {});
    const pdfOpen = await mp.locator('#pdf-open').isVisible() && /^blob:/.test(await mp.locator('#pdf-open').getAttribute('href') || '');
    check(editFits && previewFits && pageShown && editorHidden && pdfOpen, `${dev}: fits the screen; Edit/Preview switch; PDF offered via Open (no inline viewer on phones)`);
    await ctx.close();
  }
}

// Installable app (manifest, service worker, offline) — served over HTTP, as deployed
{
  const http = await import('node:http');
  const pageDir = process.env.PCV_PAGE ? dirname(process.env.PCV_PAGE) : root;
  const indexFile = process.env.PCV_PAGE ? basename(process.env.PCV_PAGE) : 'index.html';
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown' };
  const server = http.createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (path.endsWith('/')) path += indexFile;
    const file = join(pageDir, path);
    if (!file.startsWith(pageDir) || !existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
  const wp = await ctx.newPage();
  await wp.goto(base); await wp.waitForFunction(() => window.PCV && window.PCV.app);
  await wp.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await ctx.newCDPSession(wp);
  const man = await cdp.send('Page.getAppManifest'), inst = await cdp.send('Page.getInstallabilityErrors');
  check(man.errors.length === 0 && inst.installabilityErrors.length === 0, 'installable: manifest and service worker accepted (' + JSON.stringify(inst.installabilityErrors) + ')');
  await wp.reload(); await wp.waitForFunction(() => window.PCV && window.PCV.app);
  await ctx.setOffline(true);
  await wp.reload(); const offline = await wp.waitForFunction(() => window.PCV && window.PCV.app, null, { timeout: 15000 }).then(() => true, () => false);
  check(offline, 'works offline after the first visit');
  await ctx.close(); server.close();
}

// Optional PDF/A validation: PDFA_CHECK=/path/to/checker (called as `checker file.pdf`, exit 0 = compliant), e.g. a veraPDF wrapper.
if (process.env.PDFA_CHECK) {
  const { spawnSync } = await import('node:child_process');
  for (const f of ['en/resume.pdf', 'ar/resume.pdf', 'ja/resume.pdf', 'ko/resume.pdf', 'de/resume.pdf', 'us/resume.pdf', 'torture.pdf', 'exported.pdf', 'exported-rirekisho.pdf'].map((n) => join(out, n)).concat(layoutPdfs).filter(existsSync)) {
    const r = spawnSync(process.env.PDFA_CHECK, [f], { encoding: 'utf8' });
    check(r.status === 0, `PDF/A-3u valid: ${f.slice(out.length + 1)}` + (r.status ? '\n' + r.stdout.trim() : ''));
  }
}

check(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
