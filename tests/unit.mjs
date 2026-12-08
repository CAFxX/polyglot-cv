// Unit tests for the pure data-layer modules, run in headless Chromium against the real app (file://).
// Usage: node tests/unit.mjs
// Each test body is serialised and runs in the page, with window.PCV available plus assert(cond, msg) and
// eq(a, b, msg) (deep equality via JSON). Tests do not build PDFs, so no fonts are needed.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const tests = [];
const test = (name, fn) => tests.push({ name, fn: fn.toString() });

test('model sample loads', () => eq(PCV.model.sample('en').basics.name.length > 0, true));

/* ---------- Task 2: document model (js/cvs.js) ---------- */
// Shared in-page helpers are defined inside each test (test bodies are serialised one by one).
test('ids are stable', () => {
  const C = PCV.cvs;
  eq(C.SCHEMA_VERSION, 2);
  const doc = C.migrate(PCV.model.sample('en'));
  const snap = () => JSON.stringify(doc);
  const before = snap();
  C.ensureIds(doc);
  eq(snap(), before, 'second ensureIds changes nothing');
  const all = [];
  PCV.model.ARRAYS.forEach((k) => doc[k].forEach((e) => { assert(typeof e.id === 'string' && e.id, k + ' entry has an id'); all.push(e.id); }));
  doc.basics.profiles.forEach((p) => { assert(p.id, 'profile has an id'); all.push(p.id); });
  const w = doc.work[0];
  eq(w._ids.highlights.length, w.highlights.length, 'one id per highlight');
  doc.skills.forEach((s) => eq(s._ids.keywords.length, s.keywords.length, 'one id per keyword'));
  doc.education.forEach((e) => { if (e.courses) eq(e._ids.courses.length, e.courses.length, 'one id per course'); });
  doc.projects.forEach((p) => { if (p.roles) eq(p._ids.roles.length, p.roles.length, 'one id per role'); });
  PCV.model.ARRAYS.forEach((k) => doc[k].forEach((e) => Object.values(e._ids || {}).forEach((l) => all.push(...l))));
  eq(new Set(all).size, all.length, 'ids are unique');
  const old = w._ids.highlights.slice();
  w.highlights.push('A new highlight');
  C.ensureIds(doc);
  eq(w._ids.highlights.slice(0, old.length), old, 'old ids kept');
  eq(w._ids.highlights.length, old.length + 1, 'one id added');
  assert(!old.includes(w._ids.highlights[old.length]), 'new id is new');
  // duplicate ids (e.g. a copied entry) are made unique, the first keeps its id
  doc.work.push(Object.assign({}, doc.work[0], { _ids: { highlights: w._ids.highlights.slice() } }));
  C.ensureIds(doc);
  eq(doc.work[0].id, w.id);
  assert(doc.work[3].id !== w.id, 'copied entry gets its own id');
  assert(doc.work[3]._ids.highlights.every((id) => !w._ids.highlights.includes(id)), 'copied items get their own ids');
});

test('migration keeps everything', async () => {
  const C = PCV.cvs;
  const strings = (v, out = []) => { if (typeof v === 'string') { if (v.trim()) out.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out)); return out; };
  const legacy = PCV.model.sample('ja');
  eq(legacy.meta.polyglotcv.layout, 'jp-rirekisho');
  const doc = C.migrate(PCV.util.deepCopy(legacy));
  const cvs = doc.meta.polyglotcv.cvs;
  eq(cvs.length, 1, 'one CV');
  eq(cvs[0].settings.layout, 'jp-rirekisho');
  eq(cvs[0].settings.locale, 'ja-JP');
  eq(doc.meta.polyglotcv.locale, 'ja-JP', 'master keeps the locale');
  assert(!doc.meta.polyglotcv.layout || doc.meta.polyglotcv.layout === 'default', 'master settings reset');
  const cvOut = JSON.stringify(C.materialize(doc, cvs[0].id));
  const masterOut = JSON.stringify(C.materialize(doc, null));
  // ◇ fields the 履歴書 doesn't print (work[].employmentType) are left out of the CV; the master still has them.
  const UNUSED = ['正社員'];
  for (const s of strings(legacy)) {
    const j = JSON.stringify(s).slice(1, -1);
    if (UNUSED.includes(s)) { assert(!cvOut.includes(j), 'unused ◇ value left out of the CV: ' + s); assert(masterOut.includes(j), 'master keeps ' + s); }
    else assert(cvOut.includes(j), 'CV keeps ' + s);
    assert(JSON.stringify(doc).includes(j), 'doc keeps ' + s);
  }
  eq(cvs[0].title, '履歴書 (Japan) (ja-JP)', 'default title');
  // every export validates
  const r = await PCV.validate('jsonresume', PCV.formats.jsonresume.export(C.materialize(doc, cvs[0].id)));
  assert(r.ok, 'CV export validates: ' + (r.errors || []).join('; '));
  // default settings → no CV
  eq(C.migrate(PCV.model.sample('en')).meta.polyglotcv.cvs.length, 0, 'en sample: no CV');
  // sensitive data the old file printed stays printed in its CV
  const us = C.migrate(PCV.model.sample('us'));
  const ucv = us.meta.polyglotcv.cvs[0];
  eq(ucv.include.veteransPreference, true);
  eq(ucv.settings.paper, 'Letter');
  assert(JSON.stringify(C.materialize(us, ucv.id)).includes('5-point (TP)'), 'veterans preference kept');
});

test('migration moves application text into the CV it creates', () => {
  const C = PCV.cvs;
  const ja = PCV.model.sample('ja');
  const doc = C.migrate(PCV.util.deepCopy(ja));
  const cv = doc.meta.polyglotcv.cvs[0];
  eq(cv.application, ja.basics.application, 'CV holds the application text');
  assert(!('application' in doc.basics), 'master no longer holds it');
  eq(C.materialize(doc, cv.id).basics.application, ja.basics.application);
  // master-scope keys (citizenship, sensitive disclosures) stay in the master
  const us = PCV.model.sample('us');
  const ud = C.migrate(PCV.util.deepCopy(us));
  eq(ud.meta.polyglotcv.cvs[0].application, { position: us.basics.application.position, announcementNumber: us.basics.application.announcementNumber });
  eq(ud.basics.application, { citizenship: us.basics.application.citizenship, veteransPreference: us.basics.application.veteransPreference });
  // no CV created → the master keeps it untouched
  const en = PCV.model.sample('en');
  en.basics.application = { position: 'Bridge engineer', motivation: 'Why I apply.', citizenship: 'British' };
  const ed = C.migrate(PCV.util.deepCopy(en));
  eq(ed.meta.polyglotcv.cvs.length, 0);
  eq(ed.basics.application, en.basics.application);
});

test('import of a plain JSON Resume keeps every field (Review Focus 3)', async () => {
  const C = PCV.cvs;
  const plain = { basics: { name: 'Ada Example', email: 'ada@example.org', customThing: 'kept', location: { city: 'Somewhere' } },
    work: [{ name: 'Example Co', position: 'Engineer', highlights: ['One', 'Two'], extra: { deep: 'value' } }],
    skills: [{ name: 'Things', keywords: ['a', 'b'] }], meta: { canonical: 'https://example.org/ada.json' } };
  const doc = C.migrate(JSON.parse(JSON.stringify(plain)));
  eq(doc.meta.polyglotcv.cvs.length, 0);
  assert(doc.work[0].id && doc.work[0]._ids.highlights.length === 2, 'ids given');
  const out = C.materialize(doc, null);
  eq(out.basics.customThing, 'kept'); eq(out.work[0].extra, { deep: 'value' }); eq(out.work[0].highlights, ['One', 'Two']);
  eq(out.meta.canonical, 'https://example.org/ada.json');
  assert(!JSON.stringify(out).includes('"_ids"') && !('id' in out.work[0]), 'no ids in the output');
  const r = await PCV.validate('jsonresume', PCV.formats.jsonresume.export(out));
  assert(r.ok, 'master export validates: ' + (r.errors || []).join('; '));
});

test('materialize strips private data', () => {
  const C = PCV.cvs;
  const keys = (v, out = new Set()) => { if (Array.isArray(v)) v.forEach((x) => keys(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keys(x, out); } return out; };
  const doc = C.migrate(PCV.model.sample('ko'));
  doc.basics.application = doc.basics.application || {}; // the ko sample's application text moved into its migrated CV
  doc.basics.application.disability = { type: 'DISTYPE', degree: 'DISDEG', number: 'DISNUM' };
  doc.meta.polyglotcv.i18n = { en: { 'basics.summary': 'Backend developer' } };
  const id = C.createCV(doc, { layout: 'kr-standard', locale: 'ko-KR', applyingTo: 'Acme' });
  const cv = doc.meta.polyglotcv.cvs.find((c) => c.id === id);
  eq(cv.title, 'Acme · 이력서 (Korea, standard)');
  eq(Object.keys(cv), ['id', 'title', 'applyingTo', 'createdFrom', 'settings', 'primaryName', 'nameSplit', 'include', 'show', 'order', 'overrides', 'application']);
  eq(cv.include.disability, false, 'sensitive data off by default');
  const hiddenWork = doc.work[1];
  cv.show[hiddenWork.id] = false;
  cv.show[doc.work[0]._ids.highlights[0]] = false; // hide one bullet
  const out = C.materialize(doc, id);
  const text = JSON.stringify(out), k = keys(out);
  eq(out.work.length, doc.work.length - 1, 'hidden entry left out');
  assert(!text.includes(hiddenWork.name), 'hidden entry name absent');
  assert(!text.includes(doc.work[0].highlights[0]) && text.includes(doc.work[0].highlights[1]), 'hidden bullet left out, other kept');
  assert(!k.has('disability') && !text.includes('DISTYPE'), 'no disability');
  for (const x of ['cvs', 'i18n', 'id', '_ids', 'backup']) assert(!k.has(x), 'no ' + x + ' key');
  eq(out.meta.polyglotcv.layout, 'kr-standard', 'CV settings in meta.polyglotcv');
  // included → printed; master unchanged
  cv.include.disability = true;
  assert(JSON.stringify(C.materialize(doc, id)).includes('DISTYPE'), 'included disability present');
  eq(doc.work.length, 2, 'master untouched');
  // ◇ fields the CV's layout doesn't print are left out: a default-layout CV has no Korean-form data
  const d2 = C.createCV(doc, { layout: 'default', locale: 'ko-KR', applyingTo: '' });
  eq(doc.meta.polyglotcv.cvs.find((c) => c.id === d2).title, 'Default (ko-KR)'.replace('Default', PCV.layouts.default.label));
  doc.meta.polyglotcv.cvs.find((c) => c.id === d2).include.disability = true;
  const o2 = C.materialize(doc, d2);
  assert(!JSON.stringify(o2).includes('DISTYPE') && !(o2.education || []).some((e) => 'level' in e), 'unused ◇ data left out');
  // order: listed ids first, the rest after in master order; unknown ids ignored
  cv.order.work = ['nope', doc.work[1].id, doc.work[0].id];
  cv.show[hiddenWork.id] = true;
  eq(C.materialize(doc, id).work.map((w) => w.name), [doc.work[1].name, doc.work[0].name]);
  // the master view keeps everything
  assert(JSON.stringify(C.materialize(doc, null)).includes('DISTYPE'), 'master keeps sensitive data');
});

test('materialize leaves out a photo the CV does not print', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  doc.basics.image = 'data:image/png;base64,PHOTO';
  const cvOf = (layout) => { const id = C.createCV(doc, { layout, locale: 'en' }); return [id, doc.meta.polyglotcv.cvs.find((c) => c.id === id)]; };
  const [a] = cvOf('default');
  eq(C.materialize(doc, a).basics.image, doc.basics.image, 'printed → kept');
  const [b, cb] = cvOf('default'); cb.settings.showPhoto = false;
  assert(!('image' in C.materialize(doc, b).basics), 'showPhoto false → left out');
  for (const layout of ['kr-standard', 'us-federal', 'jp-shokumu']) assert(!('image' in C.materialize(doc, cvOf(layout)[0]).basics), layout + ' never prints a photo');
  for (const layout of ['de-lebenslauf', 'jp-rirekisho']) eq(C.materialize(doc, cvOf(layout)[0]).basics.image, doc.basics.image, layout + ' prints it');
  eq(C.materialize(doc, null).basics.image, doc.basics.image, 'master keeps it');
});

test('materialize honours blind hiring (kr-standard)', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('ko'));
  const cv = doc.meta.polyglotcv.cvs[0];
  eq(cv.settings.layout, 'kr-standard');
  const school = doc.education.find((e) => e.level === 'bachelor'), training = doc.education.find((e) => e.level === 'nonFormal');
  assert(JSON.stringify(C.materialize(doc, cv.id)).includes(school.institution), 'not blind: 학력사항 exported');
  cv.settings.blind = true;
  const out = C.materialize(doc, cv.id), text = JSON.stringify(out);
  assert(!text.includes(school.institution) && !text.includes(school.area), 'blind: no 학력사항');
  eq(out.education.length, 1, 'training kept');
  assert(!('institution' in out.education[0]), 'blind: no training provider'); // (the same body may still appear as a certificate issuer, which the form prints) eq(out.education[0].area, training.area); eq(out.education[0].credits, training.credits);
  // blind is a kr-standard option: other layouts print education as usual
  const d = C.duplicateCV(doc, cv.id), dc = doc.meta.polyglotcv.cvs.find((c) => c.id === d);
  dc.settings.layout = 'default';
  assert(JSON.stringify(C.materialize(doc, d)).includes(school.institution), 'default layout ignores blind');
  eq(doc.education.length, 2, 'master untouched');
});

test('model exposes the JSON Resume validity rules', () => {
  const M = PCV.model;
  eq([M.isFullDate('2016-05-01'), M.isFullDate('2016-05'), M.isFullDate('2016')], [true, false, false]);
  eq([M.needsScheme('url', 'example.com/x'), M.needsScheme('website', 'a.example'), M.needsScheme('url', 'https://a.example'), M.needsScheme('name', 'a.example'), M.needsScheme('url', 'not a url')], [true, true, false, false, false]);
});

test('CV records: duplicate, rename, delete', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const a = C.createCV(doc, { layout: 'de-lebenslauf', locale: 'de-DE', applyingTo: 'Beispiel GmbH' });
  const cv = () => doc.meta.polyglotcv.cvs;
  eq(cv()[0].settings.locale, 'de-DE'); eq(cv()[0].createdFrom, 'master');
  cv()[0].show.x = false;
  const b = C.duplicateCV(doc, a);
  assert(b && b !== a, 'new id');
  eq(cv().map((c) => c.id), [a, b]);
  eq(cv()[1].show, { x: false }, 'copied tailoring');
  eq(cv()[1].createdFrom, a);
  cv()[1].show.x = true;
  eq(cv()[0].show.x, false, 'deep copy');
  C.renameCV(doc, b, 'Second try');
  eq(cv()[1].title, 'Second try');
  C.deleteCV(doc, a);
  eq(cv().map((c) => c.id), [b]);
  eq(doc.work.length, 3, 'master untouched');
  let threw = false; try { C.materialize(doc, 'cv-unknown'); } catch (e) { threw = true; }
  assert(threw, 'unknown CV is an error, never the master');
});

test('backup round-trips', async () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('ja'));
  C.createCV(doc, { layout: 'jp-shokumu', locale: 'ja-JP', applyingTo: '株式会社エー' });
  doc.meta.polyglotcv.i18n = { en: { 'basics.summary': 'Seven years of demand forecasting.' } };
  const json = C.backup(doc);
  assert(C.isBackup(json) && C.isBackup(JSON.parse(json)), 'is a backup');
  assert(!C.isBackup(JSON.stringify(PCV.model.sample('en'))) && !C.isBackup('not json'), 'plain resume is not a backup');
  eq(JSON.parse(json).meta.polyglotcv.backup, 2);
  assert(json.includes('\n  '), 'pretty');
  eq(C.migrate(JSON.parse(json)), doc);
  assert(!('backup' in doc.meta.polyglotcv), 'backup() leaves the doc alone');
  const r = await PCV.validate('jsonresume', json);
  assert(r.ok, 'backup is valid JSON Resume: ' + (r.errors || []).join('; '));
});

test('backup is exactly lossless (scheme-less url, partial date)', async () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  doc.basics.url = 'minhkhai.example';
  doc.work[0].url = 'example.com/bridges';
  doc.basics.profiles[0].url = 'https://social.example/@minhkhai';
  doc.certificates.push({ name: 'Partial', date: '2019-07', issuer: 'Example' });
  C.ensureIds(doc);
  const json = C.backup(doc);
  const parsed = JSON.parse(json);
  eq(parsed.basics.url, 'https://minhkhai.example', 'valid absolute URI in the file');
  eq(parsed.certificates[1].partialDate, '2019-07');
  eq(C.migrate(JSON.parse(json)), doc, 'reads back exactly');
  eq(C.migrate(json), doc, 'also from the string');
  const r = await PCV.validate('jsonresume', json);
  assert(r.ok, 'backup validates: ' + (r.errors || []).join('; '));
});

test('load reads polyglotcv:v2 and ignores v1', () => {
  const C = PCV.cvs;
  eq(C.STORAGE_KEY, 'polyglotcv:v2');
  const mem = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = v; } });
  const store = { 'polyglotcv:v1': JSON.stringify(PCV.model.sample('de')) };
  const fresh = C.load(mem(store));
  eq(fresh.basics.name, PCV.model.sample('en').basics.name, 'v1 ignored: en sample');
  eq(fresh.meta.polyglotcv.cvs.length, 0);
  const doc = C.migrate(PCV.model.sample('ko'));
  C.save(doc, mem(store));
  eq(C.load(mem(store)), doc, 'v2 read back');
  eq(C.load(mem({ 'polyglotcv:v2': '{broken' })).basics.name, PCV.model.sample('en').basics.name, 'broken data → sample');
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => {
  try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* first-visit welcome would cover the UI */ }
});
await page.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html')));
await page.waitForFunction(() => window.PCV && window.PCV.app);

let failures = 0;
for (const t of tests) {
  const err = await page.evaluate(async ({ fn }) => {
    const { PCV } = window;
    const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
    const eq = (a, b, m) => {
      const x = JSON.stringify(a), y = JSON.stringify(b);
      if (x !== y) throw new Error((m ? m + ': ' : '') + 'expected ' + y + ', got ' + x);
    };
    try { await new Function('PCV', 'assert', 'eq', 'return (' + fn + ')()')(PCV, assert, eq); return null; }
    catch (e) { return String((e && e.message) || e); }
  }, { fn: t.fn });
  if (err) { failures++; console.log('  ✗ ' + t.name + ': ' + err); } else console.log('  ✓ ' + t.name);
}
await browser.close();
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log('\nALL PASSED');
