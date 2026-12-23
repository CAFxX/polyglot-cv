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
  const masterOut = JSON.stringify(C.materialize(doc, null, { raw: true }));
  // ◇ fields the 履歴書 doesn't print (work[].employmentType) are left out of the CV; the master (raw view) still has them.
  const UNUSED = ['正社員'];
  for (const s of strings(legacy)) {
    const j = JSON.stringify(s).slice(1, -1);
    if (UNUSED.includes(s)) { assert(!cvOut.includes(j), 'unused ◇ value left out of the CV: ' + s); assert(masterOut.includes(j), 'master keeps ' + s); }
    else assert(cvOut.includes(j), 'CV keeps ' + s);
    assert(JSON.stringify(doc).includes(j), 'doc keeps ' + s);
  }
  eq(cvs[0].title, '履歴書（日本）（ja-JP）', 'default title (in the CV’s language: js/i18n/ui-ja.js)');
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
  eq(cv.title, 'Acme · 이력서 (한국, 표준)', 'the default title is in the CV’s language (js/i18n/ui-ko.js)');
  eq(Object.keys(cv), ['id', 'title', 'applyingTo', 'createdFrom', 'settings', 'primaryName', 'nameSplit', 'include', 'show', 'order', 'overrides', 'application', 'reviewed']);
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
  eq(doc.meta.polyglotcv.cvs.find((c) => c.id === d2).title, '기본 (ko-KR)', 'in the CV’s language');
  doc.meta.polyglotcv.cvs.find((c) => c.id === d2).include.disability = true;
  const o2 = C.materialize(doc, d2);
  assert(!JSON.stringify(o2).includes('DISTYPE') && !(o2.education || []).some((e) => 'level' in e), 'unused ◇ data left out');
  // order: listed ids first, the rest after in master order; unknown ids ignored
  cv.order.work = ['nope', doc.work[1].id, doc.work[0].id];
  cv.show[hiddenWork.id] = true;
  eq(C.materialize(doc, id).work.map((w) => w.name), [doc.work[1].name, doc.work[0].name]);
  // the master keeps everything (raw view); a master export leaves sensitive data out like a CV (final review C1)
  assert(JSON.stringify(C.materialize(doc, null, { raw: true })).includes('DISTYPE'), 'master keeps sensitive data');
  assert(!JSON.stringify(C.materialize(doc, null)).includes('DISTYPE'), 'master export leaves sensitive data out');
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
  // (the same body may still appear as a certificate issuer, which the form prints)
  assert(!('institution' in out.education[0]), 'blind: no training provider');
  eq(out.education[0].area, training.area, 'blind: training keeps its area');
  eq(out.education[0].credits, training.credits, 'blind: training keeps its credits');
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

test('the stored document carries a save stamp (revision, tab, time) that load leaves out', () => {
  const C = PCV.cvs;
  const mem = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = v; } });
  const store = {};
  eq(C.stampOf(mem(store)), null, 'nothing stored: no stamp');
  eq(C.hasStored(mem(store)), false, 'nothing stored');
  const doc = C.migrate(PCV.model.sample('de'));
  const before = JSON.stringify(doc);
  C.save(doc, mem(store));
  eq(C.stampOf(mem(store)), { rev: 0, by: '', at: '' }, 'saved without a stamp (as before): revision 0');
  eq(C.hasStored(mem(store)), true, 'stored');
  const st = C.save(doc, mem(store), { rev: 7, by: 'tab-a' });
  eq(st.rev, 7); eq(st.by, 'tab-a');
  assert(/^\d{4}-\d{2}-\d{2}T/.test(st.at), 'the time of the save: ' + st.at);
  eq(C.stampOf(mem(store)), st, 'read back');
  eq(JSON.stringify(doc), before, 'the document in memory is not changed by saving');
  eq(JSON.parse(store['polyglotcv:v2']).meta.polyglotcv.stored, st, 'kept inside the stored document (one write, so it cannot get out of step)');
  const back = C.load(mem(store));
  eq(back, doc, 'load gives the document without the stamp');
  assert(!('stored' in back.meta.polyglotcv), 'no stamp in the loaded document');
  assert(!/"stored"/.test(C.backup(back)), 'so backups never carry it');
  eq(C.stampOf(mem({ 'polyglotcv:v2': '{broken' })), { rev: 0, by: '', at: '' }, 'unreadable data: revision 0');
  // the same stamp: the same revision written by the same tab
  assert(C.sameStamp({ rev: 3, by: 'a', at: 'x' }, { rev: 3, by: 'a', at: 'y' }), 'same revision and tab');
  assert(!C.sameStamp({ rev: 3, by: 'a' }, { rev: 3, by: 'b' }), 'two tabs that both wrote revision 3 differ');
  assert(!C.sameStamp({ rev: 3, by: 'a' }, { rev: 4, by: 'a' }), 'a later revision differs');
  assert(C.sameStamp(null, null) && !C.sameStamp(null, { rev: 0, by: '' }), 'nothing stored vs. something stored');
  // a document that carries a stamp (an imported raw dump, a crafted file) loses it in migrate, so it never reaches backups
  const dumped = JSON.parse(store['polyglotcv:v2']);
  assert(!('stored' in C.migrate(dumped).meta.polyglotcv), 'migrate drops meta.polyglotcv.stored');
  assert(!/"stored"/.test(C.backup(C.migrate(store['polyglotcv:v2']))), 'a backup of it has none');
  // the stamp is read again whenever the stored text changes (it is cached per stored text)
  store['polyglotcv:v2'] = store['polyglotcv:v2'].replace('"rev":7', '"rev":8');
  eq(C.stampOf(mem(store)).rev, 8, 'a changed stored text gives its own stamp');
  eq(C.readable('{broken'), false); eq(C.readable(store['polyglotcv:v2']), true); eq(C.readable(null), true, 'nothing stored is not unreadable');
});

/* ---------- Task 3: overrides, staleness, selection, new items ---------- */
test('overrides apply in materialize and go stale when the master changes (Review Focus 1)', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const id = C.createCV(doc, { layout: 'default', locale: 'en', applyingTo: 'Acme' });
  const cv = () => doc.meta.polyglotcv.cvs.find((c) => c.id === id);
  const w = doc.work[0], hid = w._ids.highlights[1], item = `work[${w.id}].highlights[${hid}]`;
  const summary0 = doc.basics.summary, bullet0 = w.highlights[1];
  // paths address entries and list items by id
  eq(C.readPath(doc, 'basics.summary'), summary0);
  eq(C.readPath(doc, `work[${w.id}].position`), w.position);
  eq(C.readPath(doc, item), bullet0);
  eq(C.readPath(doc, 'work[w-nope].position'), undefined, 'unknown entry');
  eq(C.readPath(doc, `work[${w.id}].highlights[h-nope]`), undefined, 'unknown item');
  // tailoring changes the CV only
  assert(C.setOverride(doc, id, 'basics.summary', 'Tailored summary.'), 'override set');
  assert(C.setOverride(doc, id, item, 'Tailored bullet'), 'item override set');
  assert(C.setOverride(doc, id, `work[${w.id}].position`, 'Lead engineer'), 'entry field override set');
  assert(!C.setOverride(doc, id, 'work[w-nope].position', 'x'), 'unknown path refused');
  assert(!C.setOverride(doc, 'cv-nope', 'basics.summary', 'x'), 'unknown CV refused');
  for (const p of [`work[${w.id}]`, `work[${w.id}].highlights`, 'work', 'basics', 'basics.profiles', 'basics.location', 'meta', 'meta.polyglotcv',
    'meta.polyglotcv.layout', `work[${w.id}].id`, `work[${w.id}]._ids`, `work[${w.id}]._ids.highlights`])
    assert(!C.setOverride(doc, id, p, 'x'), 'structural or internal path refused: ' + p);
  // such overrides stored by other means (an imported file) are ignored by materialize, never an error
  const bad = JSON.parse(JSON.stringify(doc)), badCv = bad.meta.polyglotcv.cvs.find((c) => c.id === id);
  ['meta', 'basics', 'work', `work[${w.id}].id`].forEach((p) => { badCv.overrides[p] = { value: 'x', masterAt: null }; });
  let badOut;
  try { badOut = C.materialize(bad, id); } catch (e) { assert(false, 'materialize threw on a stored structural override: ' + e.message); }
  eq(badOut.work.length, doc.work.length, 'structural overrides ignored');
  eq(C.staleOverrides(bad, id), [], 'and never listed as stale');
  eq(cv().overrides['basics.summary'], { value: 'Tailored summary.', masterAt: summary0 });
  const out = C.materialize(doc, id);
  eq(out.basics.summary, 'Tailored summary.');
  eq(out.work[0].highlights[1], 'Tailored bullet');
  eq(out.work[0].position, 'Lead engineer');
  const master = C.materialize(doc, null);
  eq([master.basics.summary, master.work[0].highlights[1], master.work[0].position], [summary0, bullet0, w.position], 'master unchanged');
  eq(doc.basics.summary, summary0, 'doc master unchanged');
  eq(C.staleOverrides(doc, id), []);
  eq(C.reviewCount(doc, id), 0);
  // the master is edited after tailoring → stale, counted for review, the CV still prints its own text
  doc.basics.summary = 'Changed in the master.';
  eq(C.staleOverrides(doc, id), [{ path: 'basics.summary', masterAt: summary0, masterNow: 'Changed in the master.', value: 'Tailored summary.' }]);
  eq(C.reviewCount(doc, id), 1);
  eq(C.materialize(doc, id).basics.summary, 'Tailored summary.');
  // typing into the tailored field keeps the master value it was made against (still stale)
  C.setOverride(doc, id, 'basics.summary', 'Tailored summary, edited.');
  eq(C.staleOverrides(doc, id).map((s) => [s.path, s.masterAt, s.value]), [['basics.summary', summary0, 'Tailored summary, edited.']]);
  // Keep mine: no longer stale, override kept
  assert(C.resolveStale(doc, id, 'basics.summary', 'keep'));
  eq(C.staleOverrides(doc, id), []);
  eq(C.reviewCount(doc, id), 0);
  eq(cv().overrides['basics.summary'], { value: 'Tailored summary, edited.', masterAt: 'Changed in the master.' });
  eq(C.materialize(doc, id).basics.summary, 'Tailored summary, edited.');
  // a bullet changed in the master goes stale too; Take master removes the override
  doc.work[0].highlights[1] = 'Master bullet, rewritten';
  eq(C.staleOverrides(doc, id).map((s) => s.path), [item]);
  assert(C.resolveStale(doc, id, item, 'master'));
  assert(!(item in cv().overrides), 'override removed');
  eq(C.materialize(doc, id).work[0].highlights[1], 'Master bullet, rewritten');
  eq(C.reviewCount(doc, id), 0);
  // an emptied master field is stale against the value the override was made against
  doc.basics.summary = '';
  eq(C.staleOverrides(doc, id).map((s) => [s.masterAt, s.masterNow]), [['Changed in the master.', '']]);
  // overriding a field the master leaves empty; clearOverride gives the master version back
  delete doc.work[0].summary;
  assert(C.setOverride(doc, id, `work[${w.id}].summary`, 'Only in this CV'));
  eq(C.materialize(doc, id).work[0].summary, 'Only in this CV');
  eq(C.staleOverrides(doc, id).length, 1, 'still empty in the master: not stale');
  assert(C.clearOverride(doc, id, `work[${w.id}].summary`));
  assert(!('summary' in C.materialize(doc, id).work[0]), 'master version (none) back');
  assert(!C.clearOverride(doc, id, `work[${w.id}].summary`), 'nothing to clear');
  // backup keeps the tailoring
  eq(C.migrate(C.backup(doc)).meta.polyglotcv.cvs, doc.meta.polyglotcv.cvs);
});

test('show and order per CV', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const id = C.createCV(doc, { layout: 'default', locale: 'en' });
  const [a, b, c] = doc.work, hs = a._ids.highlights;
  assert(C.setOrder(doc, id, 'work', [c.id, a.id]));
  eq(C.materialize(doc, id).work.map((x) => x.position), [c.position, a.position, b.position]);
  assert(C.setOrder(doc, id, `work[${a.id}].highlights`, [hs[2], hs[0]]));
  eq(C.materialize(doc, id).work[1].highlights, [a.highlights[2], a.highlights[0], a.highlights[1]]);
  assert(C.setShown(doc, id, b.id, false));
  assert(C.setShown(doc, id, hs[0], false));
  const out = C.materialize(doc, id);
  eq(out.work.map((x) => x.position), [c.position, a.position]);
  eq(out.work[1].highlights, [a.highlights[2], a.highlights[1]]);
  assert(C.setShown(doc, id, b.id, true));
  C.setOrder(doc, id, 'work', null);
  eq(C.materialize(doc, id).work.map((x) => x.position), [a.position, b.position, c.position], 'master order again');
  eq(C.materialize(doc, null).work[0].highlights, a.highlights, 'master unchanged');
  assert(!C.setShown(doc, 'cv-nope', a.id, false) && !C.setOrder(doc, 'cv-nope', 'work', []), 'unknown CV');
});

test('new master entries and bullets wait for a decision', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const id = C.createCV(doc, { layout: 'default', locale: 'en' });
  eq(C.pendingNew(doc, id), [], 'nothing new at creation');
  doc.work.push({ name: 'New Co', position: 'Engineer', highlights: ['First', 'Second'] });
  doc.work[0].highlights.push('A new bullet');
  C.ensureIds(doc);
  const job = doc.work[3].id, bullet = doc.work[0]._ids.highlights[doc.work[0].highlights.length - 1];
  eq(C.pendingNew(doc, id), [bullet, job], 'the new bullet and the new entry (not its bullets)');
  eq(C.reviewCount(doc, id), 2);
  // shown (flagged in the form via pendingNew) until decided
  const out = C.materialize(doc, id);
  assert(out.work.some((w) => w.name === 'New Co') && out.work[0].highlights.includes('A new bullet'), 'shown by default');
  assert(!JSON.stringify(out).includes('pending'), 'no flag in the exported resume');
  // a CV made after the entry existed has nothing to review; a duplicate inherits the review state
  const later = C.createCV(doc, { layout: 'default', locale: 'en' });
  eq(C.pendingNew(doc, later), []);
  const dup = C.duplicateCV(doc, id);
  eq(C.pendingNew(doc, dup), [bullet, job]);
  // deciding removes them; No hides
  C.setShown(doc, id, job, false);
  eq(C.pendingNew(doc, id), [bullet]);
  assert(!C.materialize(doc, id).work.some((w) => w.name === 'New Co'), 'No → hidden');
  C.setShown(doc, id, bullet, true);
  eq(C.pendingNew(doc, id), []);
  eq(C.reviewCount(doc, id), 0);
  // Yes on a new entry also settles its bullets; bullets added afterwards are new again
  C.setShown(doc, dup, job, true);
  eq(C.pendingNew(doc, dup), [bullet]);
  doc.work[3].highlights.push('Third');
  C.ensureIds(doc);
  eq(C.pendingNew(doc, dup), [bullet, doc.work[3]._ids.highlights[2]]);
  eq(C.pendingNew(doc, id), [], 'new bullets of a hidden entry are not asked about');
  // sections the CV hides are not asked about
  const cvRec = doc.meta.polyglotcv.cvs.find((c) => c.id === later);
  cvRec.settings.hidden = ['projects'];
  doc.projects.push({ name: 'New project' });
  doc.skills.push({ name: 'New skill' });
  C.ensureIds(doc);
  eq(C.pendingNew(doc, later), [doc.work[3]._ids.highlights[2], doc.skills[doc.skills.length - 1].id], 'new skill asked, new project not');
  // a CV stored without a review marker has nothing pending after reading
  const raw = JSON.parse(JSON.stringify(doc));
  delete raw.meta.polyglotcv.cvs.find((c) => c.id === later).reviewed;
  const read = C.migrate(raw);
  eq(C.pendingNew(read, later), []);
});

test('entries deleted from the master while a CV tailors them (Review Focus 2)', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const id = C.createCV(doc, { layout: 'default', locale: 'en' });
  const [a, , b] = doc.work;
  C.setOverride(doc, id, `work[${b.id}].position`, 'Gone position');
  C.setOverride(doc, id, `work[${b.id}].highlights[${b._ids.highlights[0]}]`, 'Gone bullet');
  C.setOverride(doc, id, `work[${a.id}].highlights[${a._ids.highlights[0]}]`, 'Removed bullet override');
  C.setOrder(doc, id, 'work', [b.id, a.id]);
  C.setOrder(doc, id, `work[${b.id}].highlights`, b._ids.highlights.slice().reverse());
  C.setOrder(doc, id, `work[${a.id}].highlights`, [a._ids.highlights[0], a._ids.highlights[2]]);
  C.setShown(doc, id, b.id, true);
  doc.basics.summary = 'Edited too'; // unrelated: no override → nothing to review
  // delete the entry and one bullet (with its id) from the master
  doc.work.splice(2, 1);
  a.highlights.splice(0, 1); a._ids.highlights.splice(0, 1);
  let out;
  try { out = C.materialize(doc, id); } catch (e) { assert(false, 'materialize threw: ' + e.message); }
  eq(out.work.map((w) => w.position), doc.work.map((w) => w.position), 'remaining entries, master order');
  eq(out.work[0].highlights, [a.highlights[1], a.highlights[0]], 'dangling order ids ignored');
  const text = JSON.stringify(out);
  assert(!text.includes('Gone') && !text.includes('Removed bullet override'), 'dangling overrides ignored');
  eq(C.staleOverrides(doc, id), [], 'dangling overrides are not stale');
  eq(C.pendingNew(doc, id), []);
  eq(C.reviewCount(doc, id), 0);
  eq(C.readPath(doc, `work[${b.id}].position`), undefined);
});

/* ---------- Task 4: translations ---------- */
test('master text in several languages: setText, getText, materialize', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  eq(doc.meta.polyglotcv.locale, 'en-GB', 'master primary language: en');
  const ja = C.createCV(doc, { layout: 'default', locale: 'ja-JP' });
  const en = C.createCV(doc, { layout: 'default', locale: 'en-US' });
  const w = doc.work[0], hid = w._ids.highlights[1], item = `work[${w.id}].highlights[${hid}]`;
  const summary0 = doc.basics.summary;
  // setText stores the text under the language subtag; getText falls back to the master text
  assert(C.setText(doc, 'basics.summary', 'ja', '橋梁設計の構造技術者。'), 'set ja summary');
  eq(doc.meta.polyglotcv.i18n, { 'ja-jpan': { 'basics.summary': { text: '橋梁設計の構造技術者。', from: summary0 } } }, 'remembers the master text it was made from');
  eq(C.getText(doc, 'basics.summary', 'ja'), { text: '橋梁設計の構造技術者。', translated: true, stale: false });
  eq(C.getText(doc, 'basics.summary', 'ja-JP'), { text: '橋梁設計の構造技術者。', translated: true, stale: false }, 'locale → language + script');
  eq(C.getText(doc, 'basics.summary', 'de'), { text: summary0, translated: false, stale: false }, 'no German: master text');
  eq(C.getText(doc, 'basics.summary', 'en'), { text: summary0, translated: true, stale: false }, 'primary language: the master text');
  assert(C.setText(doc, item, 'ja-JP', 'パラメトリック設計を導入'), 'set ja bullet');
  assert(C.setText(doc, `work[${w.id}].position`, 'ja', '主任構造技術者'), 'set ja position');
  eq(Object.keys(doc.meta.polyglotcv.i18n), ['ja-jpan'], 'stored by language + script');
  // the ja CV materialises the Japanese text; the master and an en CV the English text
  const out = C.materialize(doc, ja);
  eq([out.basics.summary, out.work[0].highlights[1], out.work[0].position], ['橋梁設計の構造技術者。', 'パラメトリック設計を導入', '主任構造技術者']);
  eq(out.work[0].highlights[0], w.highlights[0], 'untranslated bullet: master text');
  eq(out.basics.name, doc.basics.name);
  for (const m of [C.materialize(doc, null), C.materialize(doc, en)])
    eq([m.basics.summary, m.work[0].highlights[1], m.work[0].position], [summary0, w.highlights[1], w.position], 'English text');
  eq(doc.basics.summary, summary0, 'doc master unchanged');
  // translated bullets follow the CV's show/order
  C.setOrder(doc, ja, `work[${w.id}].highlights`, [hid]);
  C.setShown(doc, ja, w._ids.highlights[0], false);
  eq(C.materialize(doc, ja).work[0].highlights, ['パラメトリック設計を導入', w.highlights[2]]);
  // exported (materialised) JSON never carries i18n
  for (const m of [C.materialize(doc, null), C.materialize(doc, ja), C.materialize(doc, en)])
    assert(!JSON.stringify(m).includes('"i18n"'), 'no i18n in the export');
  for (const m of [C.materialize(doc, null), C.materialize(doc, en)])
    assert(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(JSON.stringify(m)), 'no Japanese text in an English export');
  // names, organisations, dates, codes, URLs and unknown paths are not translatable
  const before = JSON.stringify(doc.meta.polyglotcv.i18n);
  for (const p of ['basics.name', 'basics.email', 'basics.url', `work[${w.id}].name`, `work[${w.id}].startDate`, `work[${w.id}].url`,
    `work[${w.id}].occupationCode`, `education[${doc.education[0].id}].institution`, 'work[w-nope].summary', `work[${w.id}].highlights[h-nope]`,
    `work[${w.id}].highlights`, `work[${w.id}]`, 'basics', 'meta.polyglotcv.locale', `skills[${doc.skills[0].id}].name`])
    assert(!C.setText(doc, p, 'ja', 'x'), 'refused: ' + p);
  eq(JSON.stringify(doc.meta.polyglotcv.i18n), before, 'nothing stored');
  // a stored translation of a non-translatable field (e.g. from an imported file) is ignored
  doc.meta.polyglotcv.i18n['ja-jpan']['basics.name'] = '偽名';
  eq(C.materialize(doc, ja).basics.name, doc.basics.name, 'names are never translated');
  eq(C.getText(doc, 'basics.name', 'ja'), { text: doc.basics.name, translated: false, stale: false });
  delete doc.meta.polyglotcv.i18n['ja-jpan']['basics.name'];
  // a translation of a field the master leaves empty
  delete doc.work[0].summary;
  assert(C.setText(doc, `work[${w.id}].summary`, 'ja', '港湾の橋梁'));
  eq(C.materialize(doc, ja).work[0].summary, '港湾の橋梁');
  assert(!('summary' in C.materialize(doc, null).work[0]), 'master still has none');
  // empty text removes the translation
  assert(C.setText(doc, `work[${w.id}].summary`, 'ja', ''));
  eq(C.getText(doc, `work[${w.id}].summary`, 'ja'), { text: '', translated: false, stale: false });
  assert(!(`work[${w.id}].summary` in doc.meta.polyglotcv.i18n['ja-jpan']), 'entry removed');
  // the primary language edits the master itself
  assert(C.setText(doc, 'basics.label', 'en', 'Bridge engineer'));
  eq(doc.basics.label, 'Bridge engineer');
  eq(Object.keys(doc.meta.polyglotcv.i18n), ['ja-jpan'], 'no i18n for the primary language');
  // overrides apply on top of the CV's language text
  C.setOverride(doc, ja, 'basics.summary', 'この応募向けの要約');
  eq(C.materialize(doc, ja).basics.summary, 'この応募向けの要約');
  eq(doc.meta.polyglotcv.cvs.find((c) => c.id === ja).overrides['basics.summary'].masterAt, '橋梁設計の構造技術者。', 'made against the ja text');
  // staleness compares the CV's language text: an English edit does not touch the ja CV, a ja edit does
  doc.basics.summary = 'Edited in English.';
  eq(C.staleOverrides(doc, ja), []);
  C.setText(doc, 'basics.summary', 'ja', '改訂した要約。');
  eq(C.staleOverrides(doc, ja), [{ path: 'basics.summary', masterAt: '橋梁設計の構造技術者。', masterNow: '改訂した要約。', value: 'この応募向けの要約' }]);
  assert(C.resolveStale(doc, ja, 'basics.summary', 'keep'));
  eq(doc.meta.polyglotcv.cvs.find((c) => c.id === ja).overrides['basics.summary'].masterAt, '改訂した要約。');
  // an en CV's override is made against (and compared with) the English text
  C.setOverride(doc, en, 'basics.summary', 'Tailored');
  eq(doc.meta.polyglotcv.cvs.find((c) => c.id === en).overrides['basics.summary'].masterAt, 'Edited in English.');
  C.setText(doc, 'basics.summary', 'ja', 'もう一度。');
  eq(C.staleOverrides(doc, en), [], 'a ja edit does not touch the en CV');
  eq(C.readPath(doc, 'basics.summary', 'ja-JP'), 'もう一度。');
  eq(C.readPath(doc, 'basics.summary'), 'Edited in English.');
});

test('a CV in a language with no translations yet (Review Focus 5)', async () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const ja = C.createCV(doc, { layout: 'default', locale: 'ja' });
  const en = C.createCV(doc, { layout: 'default', locale: 'en-GB' });
  const body = (m) => { const x = Object.assign({}, m); delete x.meta; return x; };
  const out = C.materialize(doc, ja);
  eq(body(out), body(C.materialize(doc, en)), 'master text, no blank fields');
  eq(out.basics.summary, doc.basics.summary);
  // every non-empty translatable path is listed (walked independently here)
  const want = [];
  for (const k of ['label', 'summary']) if (doc.basics[k]) want.push('basics.' + k);
  PCV.model.ARRAYS.forEach((sec) => (doc[sec] || []).forEach((e) => {
    for (const f of ['summary', 'description', 'position', 'area', 'studyType']) if (typeof e[f] === 'string' && e[f].trim()) want.push(`${sec}[${e.id}].${f}`);
    (e.highlights || []).forEach((h, i) => { if (h.trim()) want.push(`${sec}[${e.id}].highlights[${e._ids.highlights[i]}]`); });
  }));
  assert(want.length > 15, 'the sample has plenty: ' + want.length);
  const list = C.untranslated(doc, 'ja');
  eq(list.slice().sort(), want.slice().sort());
  eq(new Set(list).size, list.length, 'no duplicates');
  eq(list.slice(0, 2), ['basics.label', 'basics.summary'], 'in master order');
  eq(C.untranslated(doc, 'ja-JP'), list, 'by language subtag');
  assert(!list.some((p) => /\.(name|institution|startDate|endDate|url|location|organization)$/.test(p)), 'names, dates, URLs never listed');
  eq(C.untranslated(doc, 'en'), [], 'primary language: nothing to translate');
  eq(C.untranslated(doc, 'en-US'), []);
  // translating removes a path; emptying the master text removes it too
  C.setText(doc, 'basics.summary', 'ja', '要約');
  assert(!C.untranslated(doc, 'ja').includes('basics.summary'), 'translated: no longer listed');
  doc.basics.label = '';
  assert(!C.untranslated(doc, 'ja').includes('basics.label'), 'empty master text: nothing to translate');
  eq(C.untranslated(doc, 'ja').length, want.length - 2);
  // backup keeps every translation; the materialised export has none
  C.setText(doc, `education[${doc.education[0].id}].area`, 'ja', '構造工学');
  const back = C.migrate(JSON.parse(C.backup(doc)));
  eq(back, doc, 'backup round-trips with i18n');
  eq(back.meta.polyglotcv.i18n['ja-jpan']['basics.summary'].text, '要約');
  eq(C.materialize(back, ja).education[0].area, '構造工学');
  const exported = PCV.formats.jsonresume.export(C.materialize(back, ja));
  assert(!exported.includes('i18n') && exported.includes('構造工学'), 'CV export has the ja text, no i18n');
  assert(!PCV.formats.jsonresume.export(C.materialize(back, null)).includes('i18n'), 'master export has no i18n');
  const r = await PCV.validate('jsonresume', exported);
  assert(r.ok, 'export validates: ' + (r.errors || []).join('; '));
});

test('translations go stale when the master text changes', () => {
  const C = PCV.cvs;
  const doc = C.migrate(PCV.model.sample('en'));
  const ja = C.createCV(doc, { layout: 'default', locale: 'ja-JP' });
  const de = C.createCV(doc, { layout: 'default', locale: 'de-DE' });
  const en = C.createCV(doc, { layout: 'default', locale: 'en-GB' });
  const w = doc.work[0], item = `work[${w.id}].highlights[${w._ids.highlights[0]}]`;
  const summary0 = doc.basics.summary, bullet0 = w.highlights[0];
  C.setText(doc, 'basics.summary', 'ja', '要約');
  C.setText(doc, item, 'ja', '箇条書き');
  C.setText(doc, 'basics.summary', 'de', 'Zusammenfassung');
  eq(C.staleTranslations(doc, 'ja'), []);
  eq(C.reviewCount(doc, ja), 0);
  // the master text changes → the translations made from the old text are stale, listed and counted
  doc.basics.summary = 'Rewritten summary.';
  w.highlights[0] = 'Rewritten bullet';
  eq(C.staleTranslations(doc, 'ja'), [
    { path: 'basics.summary', from: summary0, now: 'Rewritten summary.', text: '要約' },
    { path: item, from: bullet0, now: 'Rewritten bullet', text: '箇条書き' }]);
  eq(C.staleTranslations(doc, 'ja-JP').length, 2, 'by language subtag');
  eq(C.getText(doc, 'basics.summary', 'ja'), { text: '要約', translated: true, stale: true });
  eq(C.staleTranslations(doc, 'de').map((s) => s.path), ['basics.summary']);
  eq(C.staleTranslations(doc, 'en'), [], 'primary language: never stale');
  eq([C.reviewCount(doc, ja), C.reviewCount(doc, de), C.reviewCount(doc, en)], [2, 1, 0], 'counted for CVs in that language only');
  eq(C.materialize(doc, ja).basics.summary, '要約', 'the CV still prints its translation');
  // translating again clears it; so does a master text changed back
  C.setText(doc, 'basics.summary', 'ja', '新しい要約');
  eq(C.staleTranslations(doc, 'ja').map((s) => s.path), [item]);
  eq(C.getText(doc, 'basics.summary', 'ja').stale, false);
  w.highlights[0] = bullet0;
  eq(C.staleTranslations(doc, 'ja'), []);
  eq(C.reviewCount(doc, ja), 0);
  // stale overrides and stale translations add up
  C.setOverride(doc, ja, 'basics.summary', 'この応募向け');
  C.setText(doc, 'basics.summary', 'ja', '改訂');
  doc.basics.summary = 'Again.';
  eq(C.staleOverrides(doc, ja).length, 1);
  eq(C.reviewCount(doc, ja), 2, 'stale override + stale translation');
  // a plain-string entry (no record of its master text) is accepted and never reported
  doc.meta.polyglotcv.i18n['ja-jpan'][`work[${w.id}].position`] = '主任';
  eq(C.getText(doc, `work[${w.id}].position`, 'ja'), { text: '主任', translated: true, stale: false });
  eq(C.materialize(doc, ja).work[0].position, '主任');
  assert(!C.staleTranslations(doc, 'ja').some((s) => s.path.endsWith('.position')), 'plain string not reported');
  // translations of entries gone from the master are not reported
  doc.work.splice(0, 1);
  eq(C.staleTranslations(doc, 'ja').map((s) => s.path), ['basics.summary']);
  // backup keeps the records; the export carries only the text
  const back = C.migrate(JSON.parse(C.backup(doc)));
  eq(back, doc, 'backup round-trips');
  eq(C.staleTranslations(back, 'ja'), C.staleTranslations(doc, 'ja'));
  const out = JSON.stringify(C.materialize(back, ja));
  assert(!out.includes('"from"') && !out.includes('"i18n"') && !out.includes('Again.'), 'no translation records in the export');
});

test('translations are keyed by language and script', () => {
  const C = PCV.cvs;
  const keys = (d) => Object.keys(d.meta.polyglotcv.i18n || {});
  // Chinese: Simplified and Traditional are different texts
  const doc = C.migrate(PCV.model.sample('en'));
  doc.meta.polyglotcv.locale = 'zh-Hans';
  doc.basics.summary = '结构工程师。';
  const hans = C.createCV(doc, { layout: 'default', locale: 'zh-CN' });
  const hant = C.createCV(doc, { layout: 'default', locale: 'zh-Hant' });
  const tw = C.createCV(doc, { layout: 'default', locale: 'zh-TW' });
  for (const t of ['zh', 'zh-CN', 'zh-Hans', 'zh-SG']) eq(C.untranslated(doc, t), [], t + ' is the master script');
  assert(C.untranslated(doc, 'zh-Hant').includes('basics.summary'), 'zh-Hant CV of a zh-Hans master is untranslated');
  eq(C.untranslated(doc, 'zh-TW'), C.untranslated(doc, 'zh-Hant'));
  eq(C.materialize(doc, hant).basics.summary, '结构工程师。', 'falls back to the master text until translated');
  assert(C.setText(doc, 'basics.summary', 'zh-TW', '結構工程師。'));
  eq(keys(doc), ['zh-hant']);
  eq([C.materialize(doc, hant).basics.summary, C.materialize(doc, tw).basics.summary], ['結構工程師。', '結構工程師。'], 'its own text');
  eq(C.materialize(doc, hans).basics.summary, '结构工程师。', 'the Simplified CV prints the master text');
  eq(C.getText(doc, 'basics.summary', 'zh-Hant'), { text: '結構工程師。', translated: true, stale: false });
  eq(C.getText(doc, 'basics.summary', 'zh-CN'), { text: '结构工程师。', translated: true, stale: false });
  assert(!C.untranslated(doc, 'zh-HK').includes('basics.summary'), 'zh-HK is Traditional too');
  C.setText(doc, 'basics.summary', 'zh-SG', '结构工程师，十二年经验。');
  eq(doc.basics.summary, '结构工程师，十二年经验。', 'a Simplified tag edits the master');
  eq(keys(doc), ['zh-hant']);
  eq(C.staleTranslations(doc, 'zh-Hant').map((s) => s.path), ['basics.summary'], 'and the Traditional text is now stale');
  eq(C.reviewCount(doc, tw), 1);
  eq(C.reviewCount(doc, hans), 0);
  // English: a regional CV of an English master needs no translation
  const en = C.migrate(PCV.model.sample('en'));
  en.meta.polyglotcv.locale = 'en';
  const gb = C.createCV(en, { layout: 'default', locale: 'en-GB' });
  for (const t of ['en', 'en-GB', 'en-US', 'en-Latn-IN']) eq(C.untranslated(en, t), [], t);
  assert(C.setText(en, 'basics.label', 'en-GB', 'Bridge engineer'));
  eq(en.basics.label, 'Bridge engineer', 'en-GB edits the master');
  eq(keys(en), []);
  eq(C.materialize(en, gb).basics.summary, en.basics.summary);
  // Serbian: Cyrillic is the likely script; Latin is another text
  en.meta.polyglotcv.locale = 'sr';
  eq(C.untranslated(en, 'sr-RS'), []);
  eq(C.untranslated(en, 'sr-Cyrl'), []);
  assert(C.untranslated(en, 'sr-Latn').length > 0, 'sr-Latn needs a translation');
  // a map stored under a bare language tag (hand-written file) is read, and written to, as that language + script
  const d3 = C.migrate(PCV.model.sample('en'));
  d3.meta.polyglotcv.i18n = { ja: { 'basics.summary': '要約' } };
  const ja = C.createCV(d3, { layout: 'default', locale: 'ja-JP' });
  eq(C.materialize(d3, ja).basics.summary, '要約');
  assert(!C.untranslated(d3, 'ja').includes('basics.summary'));
  C.setText(d3, 'basics.label', 'ja-JP', '構造技術者');
  eq(keys(d3), ['ja'], 'no second map for the same language');
  eq(C.materialize(d3, ja).basics.label, '構造技術者');
  eq(C.migrate(JSON.parse(C.backup(d3))), d3, 'backup round-trips');
  // anything that is not a tag Intl understands falls back to the bare lowercased language
  const bad = C.createCV(d3, { layout: 'default', locale: 'ja_JP' });
  eq(C.materialize(d3, bad).basics.summary, '要約', 'ja_JP read as ja');
});

/* ---------- Task 5: name splits and primary name (js/names.js) ---------- */
test('name splits: grapheme boundaries when the name has no spaces', () => {
  const N = PCV.names;
  const seg = (s) => { const at = new Set([0]); let n = 0; for (const g of new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(s)) at.add(n += g.segment.length); return at; };
  const s = N.splits('佐藤花子', 'ja');
  assert(s.some((o) => o.family === '佐藤' && o.given === '花子' && o.side === 'start' && o.at === 2), 'Family: 佐藤 · Given: 花子');
  assert(s.some((o) => o.family === '花子' && o.given === '佐藤' && o.side === 'end'), 'family at the end offered too');
  eq(s.length, 6, 'two options per boundary, three boundaries');
  // a Han character with an ideographic variation selector is one grapheme: never split inside it
  const ivs = '葛\u{E0100}城花子';
  const v = N.splits(ivs, 'ja');
  eq(v.length, 6, 'four graphemes, three boundaries');
  const b = seg(ivs);
  v.forEach((o) => {
    assert(b.has(o.at), 'boundary on a grapheme boundary: ' + o.at);
    assert(!/^[\u{E0100}-\u{E01EF}\uDC00-\uDFFF]/u.test(o.family) && !/^[\u{E0100}-\u{E01EF}\uDC00-\uDFFF]/u.test(o.given), 'no part starts inside a grapheme');
    eq(o.side === 'start' ? o.family + o.given : o.given + o.family, ivs, 'parts are the name, in order');
  });
  // no option with an empty part: a one-grapheme name, an empty name
  eq(N.splits('花', 'ja'), []);
  eq(N.splits('', 'en'), []);
  eq(N.splits('   ', 'en'), []);
  assert(N.splits('Madonna', 'en').every((o) => o.family && o.given), 'mononym: options, none empty');
});

test('name splits: spaces and name separators', () => {
  const N = PCV.names;
  const n = N.splits('Ngũgĩ wa Thiong’o', 'en');
  assert(n.some((o) => o.family === 'wa Thiong’o' && o.given === 'Ngũgĩ' && o.side === 'end'), 'family wa Thiong’o');
  assert(n.some((o) => o.family === 'Thiong’o' && o.given === 'Ngũgĩ wa' && o.side === 'end'), 'family Thiong’o');
  eq(n.length, 4, 'only the space boundaries');
  eq(N.splits('マリー・キュリー', 'ja').map(({ family, given, side }) => ({ family, given, side })),
    [{ family: 'マリー', given: 'キュリー', side: 'start' }, { family: 'キュリー', given: 'マリー', side: 'end' }], 'only the ・ boundary');
  eq(N.splits('佐藤 花子', 'ja').map((o) => o.family), ['佐藤', '花子'], 'a space: only that boundary');
  eq(N.splits('  Ana   Silva ', 'pt').map((o) => [o.family, o.given]), [['Ana', 'Silva'], ['Silva', 'Ana']], 'outer and repeated spaces');
  eq(N.splits('Li·Wei', 'en').length, 2);
  eq(N.splits('Li‧Wei', 'en').length, 2);
});

test('name splits keep combining marks with their letters (Review Focus 4)', () => {
  const N = PCV.names;
  const mark = /^\p{M}/u;
  const a = N.splits('مُحَمَّد بن سلمان', 'ar');
  eq(a.length, 4);
  assert(a.some((o) => o.family === 'بن سلمان' && o.given === 'مُحَمَّد'), 'family بن سلمان');
  a.forEach((o) => assert(!mark.test(o.family) && !mark.test(o.given), 'no part starts with a mark: ' + JSON.stringify(o)));
  // no spaces: grapheme boundaries, marks stay on their letters
  const m = N.splits('مُحَمَّد', 'ar');
  eq(m.length, 6, 'four letters with their marks: three boundaries');
  m.forEach((o) => assert(!mark.test(o.family) && !mark.test(o.given), 'no part starts with a mark: ' + JSON.stringify(o)));
  // decomposed Latin and Devanagari too
  N.splits('Ngũgĩ', 'en').concat(N.splits('अनिता', 'hi')).forEach((o) => assert(!mark.test(o.family) && !mark.test(o.given), 'no mark first: ' + JSON.stringify(o)));
});

test('name apply and match', () => {
  const N = PCV.names;
  const name = '佐藤花子';
  const opt = N.splits(name, 'ja').find((o) => o.family === '佐藤' && o.side === 'start');
  eq(N.apply(name, opt), { givenName: '花子', familyName: '佐藤' });
  eq(N.apply(name, 'none'), { givenName: '佐藤花子', familyName: '' }, 'no family name: the whole name is the given name');
  eq(N.apply(' Madonna ', 'none'), { givenName: 'Madonna', familyName: '' });
  eq(N.apply('鈴木花子', opt), null, 'a split of another name is not applied');
  eq(N.apply('佐藤 花子', opt), { givenName: '花子', familyName: '佐藤' }, 'still the same parts after adding a space');
  eq(N.apply(name, 'custom'), null);
  eq(N.apply(name, undefined), null);
  eq(N.match(name, '花子', '佐藤'), opt);
  eq(N.match(name, '佐藤', '花子').side, 'end');
  eq(N.match(name, '佐藤花子', ''), 'none');
  eq(N.match(name, '', ''), null, 'no parts stored');
  eq(N.match(name, undefined, undefined), null);
  eq(N.match(name, '藤', '佐花'), 'custom', 'not one run at the start or end');
  eq(N.match('Ngũgĩ wa Thiong’o', 'wa', 'Ngũgĩ Thiong’o'), 'custom', 'family not a run');
  eq(N.match('Ngũgĩ wa Thiong’o', 'Ngũgĩ', 'wa Thiong’o').family, 'wa Thiong’o');
  eq(N.match('Hanako Sato', 'Hanako', 'Satō'), 'custom', 'parts that are not in the name');
  for (const nm of ['佐藤花子', 'Ngũgĩ wa Thiong’o', 'マリー・キュリー', 'مُحَمَّد بن سلمان']) {
    for (const o of N.splits(nm)) { const p = N.apply(nm, o); eq(N.apply(nm, N.match(nm, p.givenName, p.familyName)), p, 'match inverts apply: ' + nm); }
  }
});

test('materialize: primary name and name split per CV', () => {
  const C = PCV.cvs, N = PCV.names;
  const doc = C.migrate(PCV.model.sample('ja')); // name 佐藤 花子, altName Hanako Sato, givenName 花子, familyName 佐藤
  const before = JSON.stringify(doc);
  const id = C.createCV(doc, { layout: 'jp-rirekisho', locale: 'en' });
  const cv = doc.meta.polyglotcv.cvs.find((c) => c.id === id);
  eq([cv.primaryName, cv.nameSplit], ['name', {}], 'defaults');
  const parts = (b) => [b.name, b.givenName, b.familyName, b.altName];
  // no split chosen: the stored parts as they are
  eq(parts(C.materialize(doc, id).basics), ['佐藤 花子', '花子', '佐藤', 'Hanako Sato']);
  // the name in the other script, with its split
  cv.primaryName = 'altName';
  cv.nameSplit.altName = N.splits('Hanako Sato', 'en').find((o) => o.family === 'Sato');
  let b = C.materialize(doc, id).basics;
  eq(parts(b), ['Hanako Sato', 'Hanako', 'Sato', '佐藤 花子'], 'altName printed as the name; the name becomes the other-script name');
  assert(!('nameReading' in b), 'the reading of the other name is not printed as the reading of this one');
  // no split for it: no parts (the stored ones belong to the other name)
  delete cv.nameSplit.altName;
  b = C.materialize(doc, id).basics;
  eq([b.name, 'givenName' in b, 'familyName' in b], ['Hanako Sato', false, false], 'parts never guessed');
  cv.nameSplit.altName = 'none';
  eq(parts(C.materialize(doc, id).basics), ['Hanako Sato', 'Hanako Sato', '', '佐藤 花子'], 'no family name');
  // a split of the name
  cv.primaryName = 'name';
  cv.nameSplit.name = N.splits('佐藤 花子', 'ja').find((o) => o.side === 'end');
  eq(parts(C.materialize(doc, id).basics), ['佐藤 花子', '佐藤', '花子', 'Hanako Sato'], 'family at the end, as chosen');
  eq(C.materialize(doc, id).basics.nameReading, doc.basics.nameReading, 'reading kept with its own name');
  cv.nameSplit.name = 'custom';
  eq(parts(C.materialize(doc, id).basics), ['佐藤 花子', '花子', '佐藤', 'Hanako Sato'], 'custom: stored parts');
  // a split made for an earlier spelling of the name is not applied
  cv.nameSplit.name = N.splits('佐藤 花子', 'ja').find((o) => o.side === 'end');
  const d2 = PCV.util.deepCopy(doc);
  d2.basics.name = '鈴木 花子';
  eq(parts(C.materialize(d2, id).basics), ['鈴木 花子', '花子', '佐藤', 'Hanako Sato'], 'stale split: stored parts kept');
  // no altName: the name is printed
  delete d2.basics.altName;
  d2.meta.polyglotcv.cvs.find((c) => c.id === id).primaryName = 'altName';
  eq(C.materialize(d2, id).basics.name, '鈴木 花子');
  // the master view: its own nameSplit; a CV without its own split uses it
  delete cv.nameSplit.name;
  doc.meta.polyglotcv.nameSplit = { name: 'none' };
  const mb = C.materialize(doc, null);
  eq(parts(mb.basics), ['佐藤 花子', '佐藤 花子', '', 'Hanako Sato'], 'master split applied');
  assert(!('nameSplit' in mb.meta.polyglotcv), 'nameSplit is not exported');
  eq(parts(C.materialize(doc, id).basics), ['佐藤 花子', '佐藤 花子', '', 'Hanako Sato'], 'CV without its own split: the master choice');
  assert(!JSON.stringify(C.materialize(doc, id)).includes('nameSplit'), 'nor in a CV export');
  delete doc.meta.polyglotcv.nameSplit;
  eq(parts(C.materialize(doc, null).basics), ['佐藤 花子', '花子', '佐藤', 'Hanako Sato'], 'master without a split: stored parts');
  // materialize never changes the doc
  cv.primaryName = 'altName';
  C.materialize(doc, id);
  const now = PCV.util.deepCopy(doc);
  now.meta.polyglotcv.cvs = now.meta.polyglotcv.cvs.filter((c) => c.id !== id);
  eq(JSON.stringify(now), before);
  eq(C.migrate(JSON.parse(C.backup(doc))), doc, 'backup keeps primaryName and nameSplit');
});

/* ---------- Task 6: field registry (js/fields.js) ---------- */
test('registry: every field of the old editor lists appears exactly once, in print order', () => {
  const F = PCV.fields, keys = F.list.map((f) => f.key);
  eq(new Set(keys).size, keys.length, 'keys are unique');
  // the old editor lists (BASICS, LOCATION, PERSONAL, APPLICATION, JAPAN, US, EXTRA, SECTIONS), as full paths; the free given/family
  // name boxes are replaced by the family-name choice (spec), contactAddress/disability/supervisor are one key with parts
  const old = ['name', 'altName', 'nameParts', 'label', 'pronouns', 'email', 'phone', 'url', 'image', 'summary', 'profiles',
    'location.address', 'location.postalCode', 'location.city', 'location.region', 'location.countryCode', 'birthDate', 'nationalities',
    'application.position', 'application.announcementNumber', 'application.applicantType', 'application.veteranNumber', 'application.disability',
    'application.lowIncome', 'application.expertise', 'application.resourcefulness', 'application.challenge', 'application.collaboration',
    'nameReading', 'gender', 'location.addressReading', 'contactAddress', 'application.motivation', 'application.selfPR', 'application.requests',
    'application.citizenship', 'application.veteransPreference', 'application.federalStatus'].map((k) => 'basics.' + k);
  const sec = { work: ['position', 'name', 'location', 'url', 'startDate', 'endDate', 'summary', 'highlights', 'occupationCode', 'department',
      'employmentType', 'hoursPerWeek', 'payGrade', 'salary', 'supervisor', 'description', 'category', 'startNote', 'endNote'],
    education: ['institution', 'studyType', 'area', 'score', 'startDate', 'endDate', 'url', 'courses', 'summary', 'status', 'level', 'location', 'credits'],
    projects: ['name', 'entity', 'roles', 'url', 'startDate', 'endDate', 'description', 'highlights', 'keywords'], skills: ['name', 'level', 'keywords'],
    languages: ['language', 'code', 'native', 'fluency', 'cefr'], certificates: ['name', 'issuer', 'date', 'url', 'number'],
    awards: ['title', 'awarder', 'date', 'summary'], publications: ['name', 'publisher', 'releaseDate', 'url', 'summary'],
    volunteer: ['position', 'organization', 'url', 'startDate', 'endDate', 'summary', 'highlights'], interests: ['name', 'keywords'],
    references: ['name', 'reference'] };
  Object.entries(sec).forEach(([s, ks]) => ks.forEach((k) => old.push(s + '.' + k)));
  old.forEach((k) => eq(keys.filter((x) => x === k).length, 1, k));
  const GR = ['you', 'contact', 'where', 'personal', 'sensitive', 'summary'].concat(PCV.model.ARRAYS.length ? F.sectionOrder.map((s) => 'section:' + s) : [], ['thiscv']);
  eq(F.groups, GR, 'group order');
  let last = -1;
  F.list.forEach((f) => { const i = F.groups.indexOf(f.group); assert(i >= 0, f.key + ' group'); assert(i >= last, f.key + ' out of order'); last = i; });
  eq(F.sectionOrder.slice().sort(), PCV.model.ARRAYS.slice().sort(), 'every section has a group');
});
test('registry: ◇ rule (forGroup)', () => {
  const F = PCV.fields, ks = (g, o) => F.forGroup(g, o).map((f) => f.key);
  assert(!ks('you', { layout: 'default', values: {} }).includes('basics.nameReading'), 'hidden while empty and unused');
  assert(ks('you', { layout: 'default', values: { nameReading: 'x' } }).includes('basics.nameReading'), 'shown once filled (flat key)');
  assert(ks('you', { layout: 'default', values: { basics: { nameReading: 'x' } } }).includes('basics.nameReading'), 'shown once filled (document)');
  assert(ks('you', { layout: 'jp-rirekisho', values: {} }).includes('basics.nameReading'), 'shown when the layout prints it');
  assert(ks('you', { layout: ['default', 'jp-rirekisho'] }).includes('basics.nameReading'), 'union of layouts (master view)');
  assert(!ks('you', { layout: ['default', 'de-lebenslauf'] }).includes('basics.nameReading'), 'union without the printing layout');
  assert(ks('personal', { layout: 'jp-rirekisho' }).includes('basics.gender'), 'gender for 履歴書');
  assert(!ks('personal', { layout: 'default' }).includes('basics.gender'), 'no gender for default');
  assert(ks('section:education', { layout: 'default' }).includes('education.status'), 'education status always shown');
  assert(ks('section:education', { layout: 'default' }).includes('education.location'), 'education location always shown');
  assert(!ks('section:education', { layout: 'default', values: {} }).includes('education.level'), 'level hidden');
  assert(ks('section:education', { layout: 'default', values: { education: [{}, { level: 'master' }] } }).includes('education.level'), 'one entry with a value shows it');
  assert(ks('you', { layout: 'default' }).includes('basics.altName'), 'name in another script always shown');
  eq(F.forGroup('you', {}).length, F.list.filter((f) => f.group === 'you').length, 'no layout: nothing hidden');
});
test('registry: placement and layout-only settings', () => {
  const F = PCV.fields, ks = (g, o) => F.forGroup(g, o).map((f) => f.key);
  const you = ks('you', {}), i = (k) => you.indexOf(k);
  assert(i('basics.label') >= 0 && i('basics.application.position') === i('basics.label') + 1, 'position right after headline');
  assert(i('settings.showPhoto') === i('basics.image') + 1, 'photo toggle right after photo');
  eq(F.get('settings.showPhoto').scope, 'cv');
  const sum = ks('summary', {});
  eq(sum[0], 'basics.summary'); assert(sum.includes('basics.application.motivation') && sum.includes('basics.application.expertise'), 'prose application fields');
  assert(!F.list.some((f) => f.group === 'thiscv' && f.scope === 'application'), 'no application text in This CV');
  eq(F.get('settings.addressDetail').options.map((o) => o[0]), ['full', 'cityCountry']);
  const doc = PCV.cvs.migrate(PCV.model.sample('en'));
  const s = Object.assign({ calendar: 'gregorian', jpOrder: 'chronological', blind: false, signature: true }, { 'include.veteranNumber': false });
  const out = ks('thiscv', { layout: 'default', values: { settings: s, include: { veteranNumber: false }, calendar: 'gregorian', jpOrder: 'chronological', blind: false, signature: true } });
  ['settings.calendar', 'settings.jpOrder', 'settings.blind', 'settings.signature', 'include.veteranNumber'].forEach((k) => assert(!out.includes(k), k + ' hidden on default'));
  assert(ks('thiscv', { layout: 'jp-rirekisho' }).includes('settings.calendar'), 'shown for its layout');
});
test('materialize: address detail city + country leaves out street, postal code, region', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en'));
  doc.basics.location = { address: '12 Example Wharf', postalCode: 'BS1 1AA', city: 'Bristol', region: 'Somerset', countryCode: 'GB' };
  const id = C.createCV(doc, { layout: 'default', locale: 'en' }), cv = doc.meta.polyglotcv.cvs.find((c) => c.id === id);
  eq(C.materialize(doc, id).basics.location, doc.basics.location, 'full address: everything');
  cv.settings.addressDetail = 'cityCountry';
  eq(C.materialize(doc, id).basics.location, { city: 'Bristol', countryCode: 'GB' }, 'city and country only');
  eq(C.materialize(doc, null).basics.location, doc.basics.location, 'the master is untouched');
  eq(doc.basics.location.address, '12 Example Wharf', 'the doc keeps the street');
});
test('registry: usedBy, translatable, sensitive', () => {
  const F = PCV.fields;
  eq(F.usedBy('basics.image'), ['default', 'de-lebenslauf', 'jp-rirekisho']);
  eq(F.usedBy('basics.contactAddress.phone'), ['jp-rirekisho'], 'a part answers like its field');
  eq(F.usedBy('education.status'), null); eq(F.usedBy('education.location'), null); eq(F.usedBy('work.description'), null);
  eq(F.usedBy('work.supervisor'), ['us-federal']); eq(F.usedBy('basics.name'), null); eq(F.usedBy('nope.x'), null);
  eq(F.list.filter((f) => f.translatable).map((f) => f.key).sort(), ['basics.label', 'basics.summary', 'education.area', 'education.studyType',
    'education.summary', 'awards.summary', 'projects.description', 'projects.highlights', 'publications.summary', 'volunteer.position',
    'volunteer.summary', 'volunteer.highlights', 'work.description', 'work.highlights', 'work.position', 'work.summary'].sort());
  eq(F.list.filter((f) => f.sensitive && f.group === 'sensitive').map((f) => f.key).sort(),
    ['basics.application.disability', 'basics.application.lowIncome', 'basics.application.veteranNumber', 'basics.application.veteransPreference']);
  F.list.filter((f) => f.group === 'sensitive').forEach((f) => assert(f.sensitive === true, f.key));
  F.list.forEach((f) => { assert(['master', 'application', 'cv'].includes(f.scope), f.key + ' scope'); assert(f.label && f.type, f.key); });
  eq(F.list.filter((f) => f.scope === 'application').every((f) => f.key.startsWith('basics.application.')), true);
  // cvs.js takes both from the registry (no temporary copies)
  const src = PCV.cvs.migrate(PCV.model.sample('ja'));
  const un = PCV.cvs.untranslated(src, 'en');
  assert(un.length > 3, 'something to translate');
  eq(un.every((p) => /^(basics\.(label|summary)|[a-z]+\[[^\]]+\]\.(position|area|studyType|summary|description|highlights\[.+\]))$/.test(p)), true);
});

/* ---------- Task 7: importing into an existing doc (js/cvs.js) ---------- */
test('use as master keeps CVs, translations and the ids of unchanged entries', () => {
  const C = PCV.cvs, M = PCV.model;
  const doc = C.migrate(M.sample('en'));
  const cvId = C.createCV(doc, { layout: 'default', locale: 'fr', applyingTo: 'Acme' });
  C.setShown(doc, cvId, doc.work[1].id, false);
  assert(C.setText(doc, 'basics.summary', 'fr', 'Bonjour'), 'translation stored');
  const ids = doc.work.map((w) => w.id), snap = JSON.stringify(doc);
  const file = JSON.parse(PCV.formats.jsonresume.export(C.materialize(doc, null))); // as exported: no ids, https:// added
  file.work[2].position = 'Changed';
  file.basics.label = 'New label';
  delete file.meta.polyglotcv.locale; // a file that names no language keeps the master's
  const r = C.useAsMaster(doc, file);
  eq(JSON.stringify(doc), snap, 'doc itself unchanged');
  eq(r.cvId, null, 'the file brings no CV of its own');
  const next = r.doc;
  eq(next.meta.polyglotcv.cvs.map((c) => c.id), [cvId], 'CVs kept');
  eq(next.meta.polyglotcv.locale, doc.meta.polyglotcv.locale);
  eq(next.work.map((w) => w.id), ids, 'unchanged and edited entries keep their ids');
  eq(next.work[0]._ids, doc.work[0]._ids, 'item ids kept too');
  eq(next.basics.label, 'New label');
  eq(next.work[2].position, 'Changed');
  const cv = C.materialize(next, cvId);
  eq(cv.work.length, file.work.length - 1, 'the hidden entry stays hidden');
  eq(cv.basics.summary, 'Bonjour', 'translations kept');
  eq(C.pendingNew(next, cvId), [], 'nothing comes back as new');
  // a file with its own presentation settings brings one CV: added once, found again the second time
  const r1 = C.useAsMaster(next, M.sample('ja'));
  const added = r1.doc.meta.polyglotcv.cvs.find((c) => c.id === r1.cvId);
  assert(added && added.settings.layout === 'jp-rirekisho', 'the file’s CV is added');
  eq(r1.doc.meta.polyglotcv.cvs.length, 2);
  const r2 = C.useAsMaster(r1.doc, C.materialize(r1.doc, r1.cvId));
  eq(r2.cvId, r1.cvId, 'same setup: the existing CV');
  eq(r2.doc.meta.polyglotcv.cvs.length, 2, 'no duplicate');
});

test('use as master: an edited entry keeps its id, so its tailoring and translations are reported stale, not lost', () => {
  const C = PCV.cvs, M = PCV.model;
  const doc = C.migrate(M.sample('en'));
  const cvId = C.createCV(doc, { layout: 'default', locale: 'fr' });
  const [w0, w1] = doc.work, h0 = w0._ids.highlights[0];
  assert(C.setOverride(doc, cvId, `work[${w0.id}].summary`, 'Mine'), 'override');
  assert(C.setOverride(doc, cvId, `work[${w0.id}].highlights[${h0}]`, 'My bullet'), 'item override');
  assert(C.setShown(doc, cvId, w1.id, false), 'hidden');
  assert(C.setText(doc, `work[${w0.id}].position`, 'fr', 'Ingénieure'), 'translation');
  const file = JSON.parse(PCV.formats.jsonresume.export(C.materialize(doc, null)));
  file.work[0].summary += ' Edited.';
  file.work[0].highlights[0] += '!';
  file.work[0].position += ' (lead)';
  file.work[1].summary = (file.work[1].summary || '') + ' x';
  file.work[2].name = 'Renamed Ltd'; // identity changed too: paired by position
  const next = C.useAsMaster(doc, file).doc;
  eq(next.work.map((w) => w.id), doc.work.map((w) => w.id), 'every edited entry keeps its id');
  eq(next.work[0]._ids.highlights, w0._ids.highlights, 'an edited bullet keeps its id');
  eq(C.staleOverrides(next, cvId).map((x) => x.path).sort(), [`work[${w0.id}].highlights[${h0}]`, `work[${w0.id}].summary`].sort(), 'overrides stale, not gone');
  const m = C.materialize(next, cvId);
  eq(m.work[0].summary, 'Mine', 'the override still applies');
  assert(!m.work.some((w) => w.name === w1.name), 'the hidden entry stays hidden');
  eq(C.pendingNew(next, cvId), [], 'nothing comes back as "new"');
  eq(C.staleTranslations(next, 'fr').map((x) => x.path || x), [`work[${w0.id}].position`], 'the translation is reported stale');
  assert(C.reviewCount(next, cvId) >= 3, 'all of it counts as to review');
  // entries the old master did not have stay new; one the file lacks is simply gone
  const f2 = JSON.parse(PCV.formats.jsonresume.export(C.materialize(doc, null)));
  f2.work.push({ name: 'Brand New', position: 'X' });
  const n2 = C.useAsMaster(doc, f2).doc;
  assert(!doc.work.some((w) => w.id === n2.work[3].id), 'an extra entry is new');
});

test('add as a new CV: equal entries reused, new ones added to the master, the rest hidden in that CV', () => {
  const C = PCV.cvs, M = PCV.model;
  const doc = C.migrate(M.sample('en'));
  const other = C.createCV(doc, { layout: 'default' });
  const ids = doc.work.map((w) => w.id), master = JSON.stringify(C.materialize(doc, null).basics);
  const file = JSON.parse(PCV.formats.jsonresume.export(C.materialize(doc, null)));
  file.basics.label = 'Imported label';
  delete file.basics.pronouns;
  file.work.splice(1, 1);
  file.work.unshift({ name: 'New Co', position: 'Lead', startDate: '2024-01', highlights: ['Led'] });
  file.volunteer = [];
  file.meta.polyglotcv.layout = 'us-federal';
  file.basics.application = { position: 'Analyst', citizenship: 'Example citizenship' };
  const id = C.addAsCV(doc, file, { title: 'Imported' });
  const cv = doc.meta.polyglotcv.cvs.find((c) => c.id === id);
  eq([cv.title, cv.settings.layout, cv.createdFrom, cv.application.position], ['Imported', 'us-federal', 'import', 'Analyst']);
  eq(doc.work.length, ids.length + 1, 'the new job is added to the master');
  eq(doc.work.slice(0, ids.length).map((w) => w.id), ids, 'existing entries and their ids kept');
  eq(JSON.stringify(C.materialize(doc, null).basics), master, 'master basics unchanged');
  const m = C.materialize(doc, id);
  eq(m.work.map((w) => w.name), file.work.map((w) => w.name), 'the CV shows the file’s entries, in its order');
  eq(m.volunteer, [], 'entries the file lacks are hidden');
  eq(m.basics.label, 'Imported label');
  assert(!m.basics.pronouns, 'a field the file lacks is left out');
  eq(m.basics.application.citizenship, 'Example citizenship', 'master-scope data kept for this CV');
  eq(C.pendingNew(doc, id), [], 'nothing new in the imported CV');
  eq(C.pendingNew(doc, other), [doc.work[ids.length].id], 'other CVs are asked about the new job');
});

/* ---------- Task 8: list helpers (js/cvs.js) and the form renderer (js/editor.js) ---------- */
test('list helpers: entries keep their ids; items keep _ids in step', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en'));
  const ids = doc.work.map((w) => w.id);
  const nid = C.addEntry(doc, 'work', { position: 'New' }, 1);
  assert(typeof nid === 'string' && !ids.includes(nid), 'new entry id');
  eq(doc.work.map((w) => w.id), [ids[0], nid, ...ids.slice(1)], 'inserted at 1');
  assert(C.moveEntry(doc, 'work', nid, 0), 'moved');
  eq(doc.work.map((w) => w.id), [nid, ...ids], 'moved to the top');
  assert(C.removeEntry(doc, 'work', nid), 'removed');
  eq(doc.work.map((w) => w.id), ids, 'back as it was');
  eq(C.removeEntry(doc, 'work', 'nope'), false, 'unknown id');
  const pid = C.addEntry(doc, 'profiles', { network: 'X' });
  eq(doc.basics.profiles.at(-1).id, pid, 'profiles live in basics');
  const w = doc.work[0], h0 = w._ids.highlights.slice(), t0 = w.highlights.slice();
  const hid = C.addItem(doc, 'work', w.id, 'highlights', 'Second', 1);
  eq(w.highlights, [t0[0], 'Second', ...t0.slice(1)], 'text inserted');
  eq(w._ids.highlights, [h0[0], hid, ...h0.slice(1)], 'id inserted beside it');
  C.moveItem(doc, 'work', w.id, 'highlights', hid, w.highlights.length - 1);
  eq(w.highlights.at(-1), 'Second'); eq(w._ids.highlights.at(-1), hid, 'id moved with its text');
  C.setItemText(doc, 'work', w.id, 'highlights', hid, 'Changed');
  eq(w.highlights.at(-1), 'Changed'); eq(w._ids.highlights.at(-1), hid, 'id kept on edit');
  C.removeItem(doc, 'work', w.id, 'highlights', hid);
  eq([w.highlights, w._ids.highlights], [t0, h0], 'removed with its id');
  const e = doc.education.find((x) => !x.courses);
  const cid = C.addItem(doc, 'education', e.id, 'courses', 'Statics');
  eq([e.courses, e._ids.courses], [['Statics'], [cid]], 'first item of a new list');
  const s = doc.skills[0], k0 = s._ids.keywords.slice();
  C.setItems(doc, 'skills', s.id, 'keywords', [s.keywords[2], 'New one', s.keywords[0]]);
  eq(s._ids.keywords[0], k0[2], 'unchanged text keeps its id (moved)');
  eq(s._ids.keywords[2], k0[0], 'unchanged text keeps its id');
  eq(s._ids.keywords[1], k0[1], 'an edited item keeps the id of the one it replaces');
  eq(s._ids.keywords.length, 3);
  C.setItems(doc, 'skills', s.id, 'keywords', []);
  eq([s.keywords, s._ids && s._ids.keywords], [[], []], 'emptied');
  const all = []; PCV.model.ARRAYS.forEach((k) => doc[k].forEach((x) => { all.push(x.id); Object.values(x._ids || {}).forEach((l) => all.push(...l)); }));
  eq(new Set(all).size, all.length, 'ids stay unique');
});

test('form: groups in print order, sections in the CV’s order, ◇ fields by layout', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const groups = () => [...root.querySelectorAll(':scope > details.group')].map((d) => d.dataset.group);
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  const core = ['you', 'contact', 'where', 'personal', 'summary'];
  eq(groups(), core.concat(doc.meta.polyglotcv.order.filter((k) => k !== 'summary').map((k) => 'section:' + k)), 'master view');
  assert(!root.querySelector('#f-basics-nameReading'), 'no reading without a 履歴書 CV');
  assert(root.querySelector('#f-basics-name') && root.querySelector('#f-basics-phone'), 'field ids from registry keys');
  const id = C.createCV(doc, { layout: 'jp-rirekisho', locale: 'ja' });
  const cv = doc.meta.polyglotcv.cvs[0];
  cv.settings.order = ['summary', 'skills', 'work', 'education', 'projects', 'languages', 'certificates', 'awards', 'publications', 'volunteer', 'interests', 'references'];
  PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, () => {});
  eq(groups().slice(core.length, core.length + 2), ['section:skills', 'section:work'], 'sections in the CV’s order');
  assert(root.querySelector('#f-basics-nameReading'), 'reading in a 履歴書 CV');
  assert(root.querySelector('[data-group="personal"]').open, 'personal details open: the 履歴書 prints gender');
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  assert(root.querySelector('#f-basics-nameReading'), 'master view: every CV’s layouts');
  assert(/履歴書/.test(root.querySelector('#f-basics-nameReading').closest('.field').textContent), 'tagged with who uses it');
});

test('form: section show/rename and sensitive include switches in a CV', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'kr-standard', locale: 'ko' }), cv = doc.meta.polyglotcv.cvs[0];
  let calls = 0;
  PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, () => { calls++; });
  const sens = root.querySelector('[data-group="sensitive"]');
  assert(sens && !sens.open, 'sensitive group collapsed');
  const inc = root.querySelector('#f-include-veteranNumber');
  assert(inc && inc.type === 'checkbox' && !inc.checked, 'include switch, off');
  inc.checked = true; inc.dispatchEvent(new Event('change'));
  eq(cv.include.veteranNumber, true, 'include switch writes the CV');
  const show = root.querySelector('#f-cv-show-work'), name = root.querySelector('#f-cv-heading-work');
  assert(show && show.checked && name, 'section header: show and rename');
  show.checked = false; show.dispatchEvent(new Event('change'));
  eq(cv.settings.hidden, ['work'], 'hidden in this CV');
  name.value = '경력'; name.dispatchEvent(new Event('input'));
  eq(cv.settings.headings.work, '경력', 'renamed in this CV');
  assert(calls > 0, 'changes reported');
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  assert(!root.querySelector('#f-include-veteranNumber') && !root.querySelector('#f-cv-show-work'), 'master view: no CV switches');
});

test('form: family-name radios; a stale stored split shows as custom', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.empty()), root = document.createElement('div');
  doc.basics.name = '佐藤 花子';
  const draw = () => PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  draw();
  const radios = () => [...root.querySelectorAll('input[type=radio][name="split-name"]')];
  const label = (r) => r.closest('label').textContent.replace(/\s+/g, ' ').trim();
  eq(radios().map(label), ['Family: 佐藤 · Given: 花子', 'Family: 花子 · Given: 佐藤', 'No family name'], 'every split + none');
  assert(root.querySelector('.splits bdi') && !root.querySelector('.splits label[dir], .name-result[dir]'), 'bidi-safe: the names in <bdi>, the labels in the interface\'s direction');
  const r = radios()[0]; r.checked = true; r.dispatchEvent(new Event('change'));
  const m = C.materialize(doc, null).basics;
  eq([m.familyName, m.givenName], ['佐藤', '花子'], 'stores those parts');
  draw();
  assert(radios()[0].checked, 'shown as chosen');
  doc.basics.name = '佐藤 花'; // the name changed: the stored split no longer fits
  draw();
  const custom = radios().find((x) => x.value === 'custom');
  assert(custom && custom.checked, 'custom split shown and selected');
  assert(/佐藤/.test(label(custom)) && /花子/.test(label(custom)), 'its stored parts are visible: ' + label(custom));
  const none = radios().find((x) => x.value === 'none'); none.checked = true; none.dispatchEvent(new Event('change'));
  const m2 = C.materialize(doc, null).basics;
  eq([m2.givenName, m2.familyName || ''], ['佐藤 花', ''], 're-picked: no family name');
});

test('form: languages store a code only for a chosen suggestion', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.empty()), root = document.createElement('div');
  C.addEntry(doc, 'languages', {});
  const l = doc.languages[0];
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  const inp = root.querySelector('#f-languages-' + l.id + '-language');
  assert(inp && inp.getAttribute('list'), 'language field with suggestions');
  assert(!root.querySelector('#f-languages-' + l.id + '-code'), 'no separate code box');
  const opts = [...root.querySelectorAll('#' + inp.getAttribute('list') + ' option')].map((o) => o.value);
  assert(opts.includes('Japanese') && opts.includes('Portuguese'), 'names in the UI locale');
  inp.value = 'Kansai-ben'; inp.dispatchEvent(new Event('input'));
  eq([l.language, l.code], ['Kansai-ben', undefined], 'free text → no code');
  inp.value = 'Japanese'; inp.dispatchEvent(new Event('input'));
  eq([l.language, l.code], ['Japanese', 'ja'], 'suggestion → name + code');
  inp.value = 'Japanese (Kansai)'; inp.dispatchEvent(new Event('input'));
  eq([l.language, l.code], ['Japanese (Kansai)', 'ja'], 'edited after: the code is kept (final review N3)');
});

test('form: removing the first of three highlights focuses the next one', async () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.empty()), root = document.createElement('div');
  document.body.append(root);
  try {
    const wid = C.addEntry(doc, 'work', { position: 'X', highlights: ['a', 'b', 'c'] });
    C.ensureIds(doc);
    const w = doc.work[0], [h0, h1] = w._ids.highlights;
    const draw = () => PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, (s) => { if (s) draw(); });
    draw();
    root.querySelector(`#e-${wid} > summary`).click(); // opened by the person: stays open across re-renders
    await new Promise((r) => setTimeout(r, 20));
    root.querySelector(`#w-f-work-${wid}-highlights-${h0} button[aria-label^=Remove]`).click();
    eq(w.highlights, ['b', 'c'], 'first removed');
    eq(document.activeElement && document.activeElement.id, `f-work-${wid}-highlights-${h1}`, 'focus on the item that followed it');
  } finally { root.remove(); }
});
test('HR Open: a multi-line address with a region exports valid and round-trips', async () => {
  const m = PCV.model.sample('en');
  m.basics.location = { address: '12 Example Wharf\nFlat 3\nHarbourside', city: 'Bristol', region: 'England', postalCode: 'BS1 0AA', countryCode: 'GB' };
  const text = PCV.formats.hropen.export(m);
  const r = await PCV.validate('hropen', text);
  assert(r.ok, 'valid: ' + (r.errors || []).join('; '));
  const back = PCV.formats.hropen.import(text, JSON.parse(text));
  eq(back.basics.location.address, m.basics.location.address, 'address lines back');
  eq(back.basics.location.region, 'England', 'region back');
});

test('form: country first; photo note when the layout never prints one; leftover application text in the master', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  eq(root.querySelector('[data-group="where"] .field').dataset.key, 'basics.location.countryCode', 'country first in Where you live');
  doc.basics.application = { motivation: 'Left over' };
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  const mot = root.querySelector('#f-basics-application-motivation');
  assert(mot && mot.value === 'Left over', 'leftover application text shown in the master view');
  delete doc.basics.application;
  doc.basics.image = 'https://example.com/photo.jpg';
  const id = C.createCV(doc, { layout: 'kr-standard', locale: 'ko' });
  PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, () => {});
  const w = root.querySelector('#w-f-basics-image');
  assert(w && /never prints a photo/.test(w.textContent), 'photo note: ' + (w && w.textContent));
  assert(!root.querySelector('#f-settings-showPhoto'), 'no show/hide toggle where no photo is printed');
  delete doc.basics.image;
  PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, () => {});
  assert(/never prints a photo/.test(root.querySelector('#w-f-basics-image').textContent), 'empty photo slot still shown, with the note');
  const id2 = C.createCV(doc, { layout: 'de-lebenslauf', locale: 'de' });
  PCV.editor.render(root, { doc, cvId: id2, lang: 'en' }, () => {});
  assert(!/never prints/.test(root.querySelector('#w-f-basics-image').textContent) && root.querySelector('#f-settings-showPhoto'), 'a layout that prints photos: toggle, no note');
});

/* ---------- Task 8b: field guidance and inline warnings ---------- */
test('guidance: every field (and every part of one) has a placeholder or a hint', () => {
  const F = PCV.fields, bad = [];
  const all = F.list.flatMap((f) => [f, ...(f.parts || []).map((p) => Object.assign({}, p, { key: f.key + '.' + p.key }))]);
  all.forEach((f) => {
    const ok = (s) => typeof s === 'string' && s.trim().length > 0;
    if (!ok(f.placeholder) && !ok(f.hint)) bad.push(f.key);
  });
  eq(bad, [], 'fields without guidance');
});

test('guidance: dates, phones, emails, URLs, codes and numbers show their form in a placeholder', () => {
  const F = PCV.fields, bad = [];
  const all = F.list.flatMap((f) => [f, ...(f.parts || []).map((p) => Object.assign({}, p, { key: f.key + '.' + p.key }))]);
  const forms = [
    [(f) => f.type === 'date' || /(^|\.)(birthDate|documentDate)$/.test(f.key), /^\d{4}(-\d{2}){0,2}( or \d{4}(-\d{2}){0,2})*$/],
    [(f) => f.type === 'tel', /^\+44 20 7946 0\d{3}$/],
    [(f) => f.type === 'email', /^[a-z.]+@example\.(com|org|net)$/],
    [(f) => f.type === 'url', /^https:\/\/([\w-]+\.)*example\.(com|org|net)(\/\S*)?$/],
    [(f) => f.type === 'number', /^\d+$/],
    [(f) => /(^|\.)(code|locale)$/.test(f.key), /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*(, [a-z]{2,3}(-[A-Za-z0-9]{2,8})*)*$/],
    [(f) => f.key === 'basics.nationalities', /^[A-Z]{2}(, [A-Z]{2})+$/],
  ];
  all.forEach((f) => forms.forEach(([is, re]) => { if (is(f) && !re.test(f.placeholder || '')) bad.push(f.key + ' → ' + JSON.stringify(f.placeholder)); }));
  eq(bad, [], 'placeholders not showing the form');
});

test('guidance: readings, other-script names and Korean numbers say their form', () => {
  const F = PCV.fields, ph = (k) => (F.get(k).parts ? null : F.get(k).placeholder) || '';
  const part = (k, p) => F.get(k).parts.find((x) => x.key === p);
  ['basics.nameReading', 'basics.location.addressReading'].forEach((k) => assert(/^[ぁ-ゖー ]+$/.test(ph(k).replace(/^e\.g\. /, '')), k + ': a hiragana placeholder: ' + ph(k)));
  assert(/^[ぁ-ゖー ]+$/.test((part('basics.contactAddress', 'addressReading').placeholder || '').replace(/^e\.g\. /, '')), 'contact address reading placeholder');
  assert(/passport/i.test(F.get('basics.altName').hint) && /order/i.test(F.get('basics.altName').hint), 'name in another script: spelling and order as in the passport');
  const vn = F.get('basics.application.veteranNumber');
  eq(vn.placeholder, '00-000000', '보훈번호: two digits, hyphen, six digits');
  assert(/국가유공자증/.test(vn.hint) && /보훈등록증/.test(vn.hint) && /참전유공자/.test(vn.hint) && /longer/i.test(vn.hint), '보훈번호: as printed on the certificate; 참전유공자 numbers are longer');
  const dn = part('basics.application.disability', 'number');
  assert(dn.placeholder && !/\d/.test(dn.placeholder) && /장애인등록증/.test(dn.placeholder), '장애인 등록번호: placeholder without a digit pattern, as printed on the card');
  assert(/장애인등록증/.test(dn.hint) && !/주민등록번호/.test(dn.hint.replace(/(do not|don’t|never|not)[^.]*주민등록번호[^.]*/i, '')), '장애인 등록번호: the hint does not invite entering a 주민등록번호');
});

test('guidance: placeholders use reserved, fictitious examples only', () => {
  const F = PCV.fields, bad = [];
  const all = F.list.flatMap((f) => [f, ...(f.parts || [])]);
  all.forEach((f) => {
    const p = f.placeholder || '';
    (p.match(/[\w.+-]+@[\w.-]+/g) || []).forEach((m) => { if (!/@example\.(com|org|net)$/.test(m)) bad.push(p); });
    (p.match(/https?:\/\/[^\s/]+/g) || []).forEach((m) => { if (!/(^|[/.])example\.(com|org|net)$/.test(m)) bad.push(p); });
    (p.match(/\+?\d[\d ()-]{6,}\d/g) || []).forEach((m) => {
      const digits = m.replace(/\D/g, '');
      if (/^\d{4}(-\d{2}){0,2}$/.test(m.trim())) return; // a date
      if (/^[0 -]+$/.test(m)) return; // all zeros: obviously no real number
      if (!/^4420794 ?60\d{3}$/.test(digits.replace(/ /g, '')) && !/555-?01\d\d/.test(m)) bad.push(p);
    });
  });
  eq(bad, [], 'placeholders with real-looking personal values');
});

test('warnings: { message, path } with paths that PCV.cvs.readPath resolves to the field', () => {
  const C = PCV.cvs, F = PCV.fields, doc = C.migrate(PCV.model.sample('en'));
  doc.basics.pronouns = 'she/her';
  doc.basics.nationalities = ['IT', 'Italian'];
  doc.work[0].startDate = 'spring 2019';
  doc.certificates = [{ name: 'Example Cert', date: '2021' }];
  doc.awards = [{ title: 'An award' }];
  doc.projects = [{ name: 'A project' }];
  doc.education.forEach((e) => { delete e.level; });
  doc.work.forEach((w) => { delete w.hoursPerWeek; });
  C.ensureIds(doc);
  const usf = C.createCV(doc, { layout: 'us-federal', locale: 'en-US' });
  const kr = C.createCV(doc, { layout: 'kr-standard', locale: 'ko' });
  const regKey = (p) => p.replace(/\[[^\]]*\]/g, '').replace(/\.(highlights|courses|keywords|roles)$/, '.$1');
  const entryOf = (p) => { const i = p.lastIndexOf(']'); return i < 0 ? null : p.slice(0, i + 1); };
  const all = [];
  const check = (list, from) => list.forEach((w) => {
    assert(w && typeof w === 'object' && typeof w.message === 'string' && w.message, from + ': warning is { message }: ' + JSON.stringify(w));
    all.push(w);
    if (w.path == null) return;
    assert(F.get(regKey(w.path)), from + ': path names a registry field: ' + w.path);
    const ent = entryOf(w.path);
    if (ent) assert(C.readPath(doc, ent) !== undefined, from + ': entry of the path resolves: ' + w.path);
    else assert(C.readPath(doc, w.path) !== undefined, from + ': path resolves: ' + w.path);
  });
  for (const cvId of [null, usf, kr]) {
    const m = C.materialize(doc, cvId, { ids: true });
    ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume'].forEach((id) => { const f = PCV.formats[id]; if (f.warnings) check(f.warnings(m), id); });
    const lay = PCV.layouts[PCV.model.settings(m).layout || 'default'];
    if (lay.warnings) check(lay.warnings(m), lay.id);
  }
  const at = (re) => all.filter((w) => re.test(w.message)).map((w) => w.path);
  eq(at(/pronouns/)[0], 'basics.pronouns', 'Europass pronouns → the pronouns field');
  eq(at(/Italian/)[0], 'basics.nationalities', 'nationality → nationalities');
  eq(at(/spring 2019/)[0], `work[${doc.work[0].id}].startDate`, 'a bad date → that entry’s date');
  eq(C.readPath(doc, at(/spring 2019/)[0]), 'spring 2019', 'readPath reads the value the warning is about');
  eq(at(/certificates\[\]\.partialDate|full date/)[0], `certificates[${doc.certificates[0].id}].date`, 'JSON Resume partial certificate date');
  eq(at(/hours per week/).sort(), doc.work.filter((w) => w.name).map((w) => `work[${w.id}].hoursPerWeek`).sort(), 'US federal: one warning per job (with an employer) without hours, on that job');
  assert(at(/no level/).length === doc.education.length && at(/no level/).every((p) => /^education\[[^\]]+\]\.level$/.test(p)), 'Korean form: one warning per unlevelled education entry, on its level: ' + at(/no level/));
  assert(at(/awards/).every((p) => p == null) && at(/x-projects|projects/).every((p) => p == null), 'warnings about a whole format limit have no field');
  // a model without ids (agents, PDF build) still gets the same warnings
  const plain = PCV.formats.europass.warnings(C.materialize(doc, null));
  assert(plain.some((w) => /pronouns/.test(w.message)), 'plain model: same messages');
});

test('materialize with { ids: true } keeps ids, otherwise identical', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en'));
  const a = C.materialize(doc, null), b = C.materialize(doc, null, { ids: true });
  eq(b.work[0].id, doc.work[0].id);
  eq(b.work[0]._ids.highlights, doc.work[0]._ids.highlights);
  b.work.concat(b.education, b.skills, b.basics.profiles).forEach((e) => { delete e.id; delete e._ids; });
  ['projects', 'volunteer', 'awards', 'certificates', 'publications', 'languages', 'interests', 'references'].forEach((k) => (b[k] || []).forEach((e) => { delete e.id; delete e._ids; }));
  eq(b, a);
});

test('form: hint toggletips and placeholders from the registry', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  document.body.append(root);
  try {
    PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
    const phone = root.querySelector('#f-basics-phone');
    eq(phone.getAttribute('placeholder'), PCV.fields.get('basics.phone').placeholder, 'placeholder from the registry');
    const tip = root.querySelector('#w-f-basics-phone button.tip');
    assert(tip, 'a hint button next to the label');
    const hint = root.querySelector('#' + tip.getAttribute('aria-controls'));
    assert(hint && hint.textContent === PCV.fields.get('basics.phone').hint, 'the button controls the hint');
    eq(tip.getAttribute('aria-expanded'), 'false');
    assert(hint.hidden, 'hint closed at first');
    assert((phone.getAttribute('aria-describedby') || '').split(' ').includes(hint.id), 'the control is described by its hint');
    tip.click();
    eq(tip.getAttribute('aria-expanded'), 'true'); assert(!hint.hidden, 'hint open');
    tip.click();
    eq(tip.getAttribute('aria-expanded'), 'false'); assert(hint.hidden, 'hint closed again');
    assert(!root.querySelector('[title]:not(button)'), 'no hover-only titles on fields');
    const w0 = doc.work[0].id;
    const sd = root.querySelector(`#f-work-${w0}-startDate`);
    eq(sd.getAttribute('placeholder'), PCV.fields.get('work.startDate').placeholder, 'date placeholder from the registry');
  } finally { root.remove(); }
});

test('form: showWarnings puts each bound warning under its field (icon + text); unbound ones nowhere', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  document.body.append(root);
  try {
    PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
    const w0 = doc.work[0], h0 = w0._ids.highlights[0];
    PCV.editor.showWarnings([
      { source: 'Europass', message: 'Europass cannot hold pronouns.', path: 'basics.pronouns' },
      { source: 'PDF', message: 'A note about a highlight.', path: `work[${w0.id}].highlights[${h0}]` },
      { source: 'HR Open', message: 'A whole-format note.' },
    ]);
    const note = root.querySelector('#n-f-basics-pronouns .field-note');
    assert(note && /Europass cannot hold pronouns/.test(note.textContent), 'note under the pronouns field');
    assert(note.querySelector('.note-icon') && note.querySelector('.note-icon').textContent.trim(), 'an icon, not colour alone');
    assert(note.getAttribute('role') !== 'alert' && !note.closest('[role=alert]'), 'no alert role');
    assert(root.querySelector('#f-basics-pronouns').getAttribute('aria-describedby').split(' ').includes(note.id), 'the field is described by its note');
    assert(/A note about a highlight/.test(root.querySelector(`#n-f-work-${w0.id}-highlights-${h0}`).textContent), 'a list item gets its own note');
    assert(!/whole-format/.test(root.textContent), 'a warning without a field is not in the form');
    PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
    assert(root.querySelector('#n-f-basics-pronouns .field-note'), 'notes survive a re-render');
    assert(PCV.editor.hasField('basics.pronouns') && !PCV.editor.hasField('basics.nameReading'), 'hasField: rendered fields only');
    PCV.editor.showWarnings([]);
    assert(!root.querySelector('.field-note') && !/field-note/.test(root.querySelector('#f-basics-pronouns').getAttribute('aria-describedby') || ''), 'cleared');
  } finally { root.remove(); }
});

/* ---------- Task 9: tailoring, review and translation in the form ---------- */
test('cvs: setText keepFrom, cvLanguage, translatable, tailorable', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en'));
  const id = C.createCV(doc, { layout: 'default', locale: 'ja' }), same = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale });
  eq(C.cvLanguage(doc, id), 'ja-jpan', 'a ja CV of an en master');
  eq(C.cvLanguage(doc, same), null, 'a CV in the master’s language');
  eq(C.cvLanguage(doc, null), null, 'the master');
  assert(C.translatable('basics.summary') && !C.translatable('basics.email'), 'translatable paths');
  const w = doc.work[0];
  assert(C.tailorable(doc, 'basics.summary') && C.tailorable(doc, `work[${w.id}].highlights[${w._ids.highlights[0]}]`), 'fields and list items can be tailored');
  assert(!C.tailorable(doc, `work[${w.id}].highlights`) && !C.tailorable(doc, `work[${w.id}]`) && !C.tailorable(doc, `work[${w.id}].supervisor.name`), 'whole lists, entries and missing parents cannot');
  C.setText(doc, 'basics.summary', 'ja', '要約');
  doc.basics.summary = 'Changed master summary.';
  eq(C.staleTranslations(doc, 'ja').length, 1, 'stale after a master change');
  C.setText(doc, 'basics.summary', 'ja', '要約を直した', { keepFrom: true });
  eq(C.staleTranslations(doc, 'ja').length, 1, 'editing with keepFrom keeps it stale');
  eq(C.getText(doc, 'basics.summary', 'ja').text, '要約を直した', 'text edited');
  C.setText(doc, 'basics.summary', 'ja', '要約を直した');
  eq(C.staleTranslations(doc, 'ja').length, 0, 'without keepFrom it is made from the master text now');
});

test('dom helper: null, undefined and booleans are never written as text', () => {
  const { h, add } = PCV.editor;
  const el = h('div', null, null, 'a', undefined, false, true, [null, ['b', undefined]], 0, h('span', null, null, 'c', false));
  eq(el.textContent, 'ab0c', 'only strings, numbers and nodes');
  eq(el.childNodes.length, 4, 'nothing else was appended');
  add(el, null, undefined, false, [null], 'd');
  eq(el.textContent, 'ab0cd', 'add() skips them too');
  const errs = []; const ce = console.error; console.error = (...a) => errs.push(a);
  try { add(el, { not: 'a node' }); } finally { console.error = ce; }
  eq(el.textContent, 'ab0cd', 'an object is not written as [object Object]');
  eq(errs.length, 1, 'and is reported');
});

test('form: no stray "null" / "undefined" text in any sample, master or CV view', () => {
  const C = PCV.cvs, bad = [];
  for (const k of ['en', 'ar', 'ja', 'ko', 'de', 'us', 'all']) {
    const doc = C.migrate(PCV.model.sample(k)), root = document.createElement('div');
    const id = C.createCV(doc, { layout: 'default', locale: 'fr' });
    for (const cvId of [null, id]) {
      PCV.editor.render(root, { doc, cvId, lang: 'en' }, () => {});
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = tw.nextNode());) if (/^\s*(null|undefined|true|false|NaN|\[object Object\])\s*$/.test(n.data)) bad.push(`${k} ${cvId ? 'cv' : 'master'}: "${n.data}" in #${(n.parentElement.closest('[id]') || {}).id}`);
    }
  }
  eq(bad, [], 'stray text');
});

test('form: Tailor for this CV, Edited for this CV, Use master version', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale }), cv = doc.meta.polyglotcv.cvs[0];
  const draw = () => PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, (s) => { if (s) draw(); });
  draw();
  const master = doc.basics.summary, w = () => root.querySelector('#w-f-basics-summary');
  const typed = (sel, v) => { const el = root.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input')); };
  typed('#f-basics-email', 'typed@example.org');
  eq(doc.basics.email, 'typed@example.org', 'typing in a CV view edits the master by default');
  const tb = w().querySelector('button.tailor');
  assert(tb && /^Tailor/.test(tb.textContent) && /only this CV/.test(tb.querySelector('.effect').textContent), 'a Tailor button, with its effect: ' + (tb && tb.textContent));
  const ctl = root.querySelector('#f-basics-summary');
  assert(tb.closest('.cv-reveal') && (ctl.compareDocumentPosition(tb) & Node.DOCUMENT_POSITION_FOLLOWING)
    && ![...w().querySelectorAll('button, input, textarea, select')].some((x) => x !== tb && (ctl.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) && (x.compareDocumentPosition(tb) & Node.DOCUMENT_POSITION_FOLLOWING)),
    'revealed with the field, right after the control in tab order');
  tb.click();
  assert(cv.overrides['basics.summary'] && cv.overrides['basics.summary'].value === master, 'tailoring starts from the master text');
  assert(/Edited for this CV/.test(w().textContent) && w().querySelector('button.use-master'), 'marked by text, with Use master version');
  typed('#f-basics-summary', 'Only for this CV.');
  eq(doc.basics.summary, master, 'the master is unchanged');
  eq(C.materialize(doc, id).basics.summary, 'Only for this CV.', 'the CV prints its own text');
  w().querySelector('button.use-master').click();
  assert(!('basics.summary' in cv.overrides) && root.querySelector('#f-basics-summary').value === master && w().querySelector('button.tailor'), 'Use master version removes the override');
  // a highlight
  const wk = doc.work[0], hid = wk._ids.highlights[0], li = () => root.querySelector(`#w-f-work-${wk.id}-highlights-${hid}`);
  li().querySelector('button.tailor').click();
  typed(`#f-work-${wk.id}-highlights-${hid}`, 'Tailored bullet');
  eq(C.materialize(doc, id).work[0].highlights[0], 'Tailored bullet', 'a bullet tailored for this CV');
  assert(wk.highlights[0] !== 'Tailored bullet' && /Edited for this CV/.test(li().textContent), 'master bullet kept; marked');
});

test('form: a stale override shows master then / now / yours with Keep mine and Take master', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale }), cv = doc.meta.polyglotcv.cvs[0];
  const draw = () => PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, (s) => { if (s) draw(); });
  const then = doc.basics.summary;
  C.setOverride(doc, id, 'basics.summary', 'Mine.');
  doc.basics.summary = 'Master now.';
  draw();
  const p = root.querySelector('#w-f-basics-summary .stale');
  assert(p && p.textContent.includes(then) && p.textContent.includes('Master now.') && p.textContent.includes('Mine.'), 'then / now / yours: ' + (p && p.textContent));
  assert(root.querySelector('#g-summary').open, 'its group is open');
  p.querySelector('button.keep-mine').click();
  eq(C.reviewCount(doc, id), 0, 'Keep mine settles it');
  assert(!root.querySelector('#w-f-basics-summary .stale') && cv.overrides['basics.summary'].value === 'Mine.', 'panel gone, override kept');
  doc.basics.summary = 'Master again.';
  draw();
  root.querySelector('#w-f-basics-summary .stale button.take-master').click();
  assert(!('basics.summary' in cv.overrides) && root.querySelector('#f-basics-summary').value === 'Master again.', 'Take master drops the override');
  // stale inside an entry: the entry says so in its summary line
  const wk = doc.work[0];
  C.setOverride(doc, id, `work[${wk.id}].position`, 'My title');
  wk.position = 'New master title';
  draw();
  assert(/To review/.test(root.querySelector(`#e-${wk.id} > summary`).textContent), 'entry marked To review');
});

test('form: Show in this CV per entry and per bullet; new master entries ask “New — show here?”', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale }), cv = doc.meta.polyglotcv.cvs[0];
  const draw = () => PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, (s) => { if (s) draw(); });
  draw();
  const wk = doc.work[0], hid = wk._ids.highlights[1], text = wk.highlights[1];
  const box = root.querySelector(`#f-show-f-work-${wk.id}-highlights-${hid}`);
  assert(box && box.type === 'checkbox' && box.checked, 'a Show in this CV checkbox per bullet');
  box.checked = false; box.dispatchEvent(new Event('change'));
  assert(cv.show[hid] === false && !C.materialize(doc, id).work[0].highlights.includes(text) && C.materialize(doc, null).work[0].highlights.includes(text), 'unticked: only this CV leaves it out');
  const eb = root.querySelector(`#f-show-${wk.id}`);
  assert(eb && eb.checked && /Show in this CV/.test(eb.closest('label').textContent), 'a Show in this CV checkbox per entry');
  eb.checked = false; eb.dispatchEvent(new Event('change'));
  assert(cv.show[wk.id] === false && /Hidden in this CV/.test(root.querySelector(`#e-${wk.id} > summary`).textContent), 'entry hidden, marked by text');
  // a new master entry
  const nid = C.addEntry(doc, 'work', { position: 'Brand new job' });
  draw();
  const s = root.querySelector(`#e-${nid} > summary`);
  assert(/New — show here\?/.test(s.textContent), 'New — show here?');
  assert(root.querySelector('[data-group="section:work"]').open, 'its section is open');
  eq(C.reviewCount(doc, id), 1, 'counted for review');
  [...s.querySelectorAll('button')].find((b) => b.textContent === 'No').click();
  assert(cv.show[nid] === false && C.pendingNew(doc, id).length === 0 && !/New — show here/.test(root.querySelector(`#e-${nid} > summary`).textContent), 'No hides it and settles it');
  // added from this CV's view: not new to this CV
  root.querySelector('#add-work').click();
  eq(C.pendingNew(doc, id), [], 'an entry added in this CV’s view is not asked about');
  const w2 = doc.work[1];
  root.querySelector(`#e-${w2.id}`).open = true;
  root.querySelector(`#f-work-${w2.id}-highlights-add`).click();
  eq(C.pendingNew(doc, id), [], 'nor a bullet added there');
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  assert(!root.querySelector('[id^="f-show-"]') && !root.querySelector('button.tailor'), 'master view: no CV controls');
});

test('form: application text in a CV view is the CV’s own (“This CV only”)', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'jp-rirekisho', locale: 'ja' }), cv = doc.meta.polyglotcv.cvs[0];
  PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, () => {});
  const el = root.querySelector('#f-basics-application-motivation');
  assert(el && /This CV only/.test(el.closest('.field').textContent), 'badged This CV only');
  assert(!el.closest('.field').querySelector('button.tailor'), 'no Tailor button: it is already this CV’s');
  el.value = '御社を志望します。'; el.dispatchEvent(new Event('input'));
  eq(cv.application.motivation, '御社を志望します。', 'written to the CV');
  assert(!(doc.basics.application && doc.basics.application.motivation), 'never to the master');
  eq(C.materialize(doc, id).basics.application.motivation, '御社を志望します。', 'printed by the CV');
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  assert(!root.querySelector('#f-basics-application-motivation'), 'master view: no empty application fields');
});

test('form: a CV in another language shows master text greyed with Translate; stale translations like stale overrides', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'default', locale: 'ja' });
  const draw = () => PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, (s) => { if (s) draw(); });
  draw();
  const master = doc.basics.summary, w = () => root.querySelector('#w-f-basics-summary'), f = () => root.querySelector('#f-basics-summary');
  assert(f().readOnly && f().value === master && /Not in Japanese yet/.test(w().textContent), 'master text, read only, said in text');
  const tr = w().querySelector('button.translate');
  assert(tr && tr.firstChild.textContent === 'Translate' && /every Japanese CV/.test(tr.querySelector('.effect').textContent), 'a Translate button, with its effect');
  assert(root.querySelector('#f-basics-email') && !root.querySelector('#f-basics-email').readOnly, 'not translatable: edited as usual');
  tr.click();
  assert(!f().readOnly, 'editable after Translate');
  f().value = '橋梁の構造技術者。'; f().dispatchEvent(new Event('input'));
  eq(C.materialize(doc, id).basics.summary, '橋梁の構造技術者。', 'the ja CV prints the translation');
  eq(doc.basics.summary, master, 'the master text is unchanged');
  draw();
  assert(!f().readOnly && f().value === '橋梁の構造技術者。' && !w().querySelector('button.translate'), 'translated: edited in place');
  doc.basics.summary = 'A changed master summary.';
  draw();
  const p = w().querySelector('.stale');
  assert(p && p.textContent.includes(master) && p.textContent.includes('A changed master summary.') && p.textContent.includes('橋梁の構造技術者。'), 'stale translation: then / now / yours');
  f().value = '直した。'; f().dispatchEvent(new Event('input'));
  eq(C.staleTranslations(doc, 'ja').length, 1, 'editing it does not settle it silently');
  w().querySelector('.stale button.keep-mine').click();
  eq(C.reviewCount(doc, id), 0, 'Keep mine settles it');
  doc.basics.summary = 'Changed again.';
  draw();
  w().querySelector('.stale button.take-master').click();
  assert(f().readOnly && f().value === 'Changed again.' && w().querySelector('button.translate'), 'Take master: untranslated again (prints the master text)');
});

test('form fix 1: a stale override on a ◇ field the layout does not print still shows, so the count can reach 0', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  doc.basics.nameReading = 'グエン';
  const wk = doc.work[0];
  wk.department = 'Bridges';
  const id = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale });
  const draw = () => PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, (s) => { if (s) draw(); });
  C.setOverride(doc, id, 'basics.nameReading', 'ぐえん');
  C.setOverride(doc, id, `work[${wk.id}].department`, 'Bridge team');
  delete doc.basics.nameReading;
  doc.work.forEach((x) => delete x.department);
  eq(C.reviewCount(doc, id), 2, 'two to review');
  draw();
  const p1 = root.querySelector('#w-f-basics-nameReading .stale'), p2 = root.querySelector(`#w-f-work-${wk.id}-department .stale`);
  assert(p1 && p2, 'both fields are shown with their panels');
  p1.querySelector('button.take-master').click();
  root.querySelector(`#w-f-work-${wk.id}-department .stale button.keep-mine`).click();
  eq(C.reviewCount(doc, id), 0, 'the count reaches 0 from the form');
  draw();
  assert(!root.querySelector('#f-basics-nameReading'), 'settled and empty: hidden again');
});

test('form fix 3: removing a bullet in a CV view says it goes from every CV and asks first', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  const id = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale });
  const draw = () => PCV.editor.render(root, { doc, cvId: id, lang: 'en' }, (s) => { if (s) draw(); });
  draw();
  const wk = doc.work[0], hid = wk._ids.highlights[0], n = wk.highlights.length;
  const x = () => root.querySelector(`#w-f-work-${wk.id}-highlights-${hid} button.danger`);
  assert(/Remove from the master \(all CVs\)/.test(x().getAttribute('aria-label')) && x().title === 'Remove from the master (all CVs)', 'labelled');
  const orig = window.confirm;
  let asked = '';
  try {
    window.confirm = (q) => { asked = q; return false; };
    x().click();
    assert(wk.highlights.length === n && /every CV/.test(asked) && /Show in this CV/.test(asked), 'asked, cancelled: kept — ' + asked);
    window.confirm = () => true;
    x().click();
    assert(wk.highlights.length === n - 1 && !wk._ids.highlights.includes(hid), 'confirmed: removed from the master');
  } finally { window.confirm = orig; }
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  const m = root.querySelector(`#w-f-work-${wk.id}-highlights-${wk._ids.highlights[0]} button.danger`);
  assert(!/all CVs/.test(m.getAttribute('aria-label')), 'master view: plain Remove');
});

/* ---------- final review fixes ---------- */
test('final C1: a master export leaves out sensitive disclosures and ◇ data the master’s layout does not print', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('us'));
  const cv = doc.meta.polyglotcv.cvs[0];
  doc.basics.gender = 'female'; doc.basics.nameReading = 'reading';
  Object.assign(doc.basics.application, { veteranNumber: '12-345678', disability: { type: 'x', degree: 'y', number: '1' }, lowIncome: 'singleParent', motivation: 'Left in the master' });
  const before = JSON.stringify(doc);
  const raw = C.materialize(doc, null, { raw: true });
  eq(raw.basics.application.veteransPreference, '5-point (TP)', 'raw view: everything');
  eq(raw.basics.gender, 'female', 'raw view: gender');
  for (const m of [C.materialize(doc, null), C.materialize(doc, null, { ids: true })]) {
    const app = m.basics.application || {};
    ['veteransPreference', 'citizenship', 'veteranNumber', 'disability', 'lowIncome', 'motivation'].forEach((k) => assert(!(k in app), 'master export has no ' + k));
    assert(!('gender' in m.basics) && !('nameReading' in m.basics), 'master export (Default layout): no gender, no reading');
    assert(m.basics.name && m.work.length, 'master content still there');
  }
  eq(JSON.stringify(doc), before, 'doc untouched');
  const c = C.materialize(doc, cv.id);
  eq(c.basics.application.veteransPreference, '5-point (TP)', 'the US federal CV with its switch on still prints it');
  eq(c.basics.application.citizenship, 'U.S. Citizen', 'and the citizenship its layout prints');
  assert(C.backup(doc).includes('12-345678') && C.backup(doc).includes('female'), 'the backup stays lossless');
  // the app's master view exports the stripped model
  const app = PCV.app, keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  try {
    app.doc = doc; app.switchTo(null);
    const jr = PCV.formats.jsonresume.export(app.model);
    assert(!/veteransPreference|U\.S\. Citizen|12-345678|female/.test(jr), 'master-view JSON Resume export leaks nothing');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('final I1: Edit source applies only on Apply, refuses non-objects, asks before removing CVs; Cancel reverts', async () => {
  const app = PCV.app, keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // waits for a dialog that should close (up to 3 s: CI runs several suites at once), instead of a fixed pause
  const closed = async () => { for (let t = 0; t < 60 && document.querySelector('#json-dialog'); t++) await wait(50); };
  const open = () => { [...document.querySelectorAll('#more-menu [role^=menuitem]')].find((b) => /Edit source/.test(b.textContent)).click(); return document.querySelector('#json-edit'); };
  const type = (ta, v) => { ta.value = v; ta.dispatchEvent(new Event('input', { bubbles: true })); };
  const btn = (v) => document.querySelector(`#json-dialog button[value="${v}"]`);
  const orig = window.confirm;
  try {
    app.doc = PCV.model.sample('ja'); // one CV
    const snap = JSON.stringify(app.doc);
    let ta = open();
    for (const v of ['1', '[]', 'null']) { type(ta, v); await wait(400); eq(JSON.stringify(app.doc), snap, 'typing ' + v + ' changes nothing'); }
    btn('').click(); await closed();
    assert(!document.querySelector('#json-dialog'), 'Cancel closes');
    eq(JSON.stringify(app.doc), snap, 'Cancel: everything intact');
    ta = open();
    type(ta, '[]'); btn('apply').click(); await wait(50);
    assert(document.querySelector('#json-dialog'), 'Apply on [] refused: the dialog stays');
    assert(/object/i.test(document.querySelector('#json-status').textContent), 'inline error: ' + document.querySelector('#json-status').textContent);
    eq(JSON.stringify(app.doc), snap, 'Apply on []: nothing changed');
    type(ta, '{ bad json'); btn('apply').click(); await wait(50);
    assert(document.querySelector('#json-dialog') && JSON.stringify(app.doc) === snap, 'invalid JSON refused');
    const j = JSON.parse(PCV.cvs.backup(app.doc)); j.meta.polyglotcv.cvs = []; j.basics.label = 'No CVs';
    let asked = '';
    window.confirm = (q) => { asked = q; return false; };
    type(ta, JSON.stringify(j)); btn('apply').click(); await wait(50);
    assert(/1 CV/.test(asked) && document.querySelector('#json-dialog') && JSON.stringify(app.doc) === snap, 'asked before removing a CV; declined: nothing applied — ' + asked);
    window.confirm = () => true;
    btn('apply').click(); await closed();
    assert(!document.querySelector('#json-dialog') && app.doc.basics.label === 'No CVs' && app.doc.meta.polyglotcv.cvs.length === 0, 'confirmed: applied');
    ta = open(); const k = JSON.parse(ta.value); k.basics.label = 'Edited';
    asked = ''; window.confirm = (q) => { asked = q; return true; };
    type(ta, JSON.stringify(k)); await wait(400);
    eq(app.doc.basics.label, 'No CVs', 'not applied while typing');
    btn('apply').click(); await closed();
    assert(app.doc.basics.label === 'Edited' && !asked, 'Apply with no CV removed: applied without asking');
  } finally { window.confirm = orig; document.querySelectorAll('#json-dialog').forEach((d) => d.close()); app.doc = keep; app.switchTo(act); }
});

test('final I2: agent set_model / apply_patch / import_resume edit the master in place', async () => {
  const C = PCV.cvs, app = PCV.app, T = Object.fromEntries(PCV.agent.tools().map((t) => [t.name, t])), call = (n, a) => T[n].execute(a, {});
  const keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  try {
    const d = C.migrate(PCV.model.sample('en'));
    const ms = d.meta.polyglotcv;
    ms.order = ms.order.slice().reverse(); ms.accent = '#123456';
    d.basics.url = 'minhkhai.example';
    const cvId = C.createCV(d, { layout: 'de-lebenslauf', locale: 'de' });
    const w0 = d.work[0].id, h1 = d.work[0]._ids.highlights[1], t1 = d.work[0].highlights[1];
    C.setOverride(d, cvId, `work[${w0}].summary`, 'Tailored');
    C.setOverride(d, cvId, `work[${w0}].highlights[${h1}]`, 'Tailored bullet');
    C.setText(d, 'basics.summary', 'de', 'Deutsch');
    app.doc = d; app.switchTo(null);
    const keepMeta = () => { const s = PCV.util.deepCopy(app.doc.meta.polyglotcv); return JSON.stringify([s.order, s.accent, s.locale, s.i18n, s.cvs.length, s.layout]); };
    const meta0 = keepMeta();
    const same = (what) => {
      eq(keepMeta(), meta0, what + ': master settings, order, translations and CVs kept');
      eq(app.doc.meta.polyglotcv.cvs.length, 1, what + ': no new CV');
    };
    await call('apply_patch', { patch: [{ op: 'replace', path: '/basics/label', value: 'Patched' }] });
    same('apply_patch'); eq(app.activeCv, null, 'apply_patch: no switch');
    eq(app.doc.basics.label, 'Patched'); eq(app.doc.basics.url, 'minhkhai.example', 'apply_patch: no https:// added');
    await call('apply_patch', { patch: [{ op: 'add', path: '/work/0', value: { name: 'New Co', position: 'Lead' } }, { op: 'add', path: '/work/1/highlights/0', value: 'First!' }] });
    same('apply_patch add');
    eq(app.doc.work[1].id, w0, 'the existing entry keeps its id');
    eq(app.doc.work[1]._ids.highlights[app.doc.work[1].highlights.indexOf(t1)], h1, 'its items keep their ids by text');
    const cvm = C.materialize(app.doc, cvId);
    assert(cvm.work.some((w) => w.summary === 'Tailored' && w.highlights.includes('Tailored bullet')), 'the CV’s tailoring still applies');
    app.switchTo(cvId);
    await call('apply_patch', { patch: [{ op: 'replace', path: '/basics/label', value: 'In a CV' }] });
    eq(app.activeCv, cvId, 'apply_patch in a CV view: the CV stays open'); same('apply_patch in a CV');
    const model = PCV.model.sample('ja'); model.basics.label = 'Set';
    delete model.meta.polyglotcv.locale; // a stated language is taken (see “residual minor: set_model honours…”)
    await call('set_model', { model });
    same('set_model'); eq(app.activeCv, cvId, 'set_model: no switch');
    eq(app.doc.basics.label, 'Set'); assert(!app.doc.meta.polyglotcv.layout || app.doc.meta.polyglotcv.layout === 'default', 'set_model: the master takes no layout');
    const ja = PCV.model.sample('ja');
    assert(app.doc.basics.application && app.doc.basics.application.motivation === ja.basics.application.motivation, 'set_model: application text stays in the master');
    const de = PCV.model.sample('de'); de.basics.label = 'Imported';
    await call('import_resume', { text: JSON.stringify(de), filename: 'de.json' });
    eq(app.doc.meta.polyglotcv.cvs.length, 1, 'import_resume: no new CV'); eq(app.activeCv, cvId, 'import_resume: no switch');
    eq(app.doc.basics.label, 'Imported');
    eq(app.doc.meta.polyglotcv.locale, 'de-DE', 'import_resume: the file’s language, as Use as master');
    const s = app.doc.meta.polyglotcv;
    eq([s.order, s.accent], [JSON.parse(meta0)[0], '#123456'], 'import_resume: the master’s other settings kept');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('residual R1: get_model → set_model keeps the master’s private data; get_model { master: true } round-trips', async () => {
  const C = PCV.cvs, app = PCV.app, T = Object.fromEntries(PCV.agent.tools().map((t) => [t.name, t])), call = (n, a) => T[n].execute(a, {});
  const keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  try {
    const d = C.migrate(PCV.model.sample('ja'));
    d.basics.application = { veteransPreference: '10-point (CPS)', disability: { type: 'x', grade: '1' }, citizenship: 'U.S. Citizen', motivation: '志望動機', selfPR: '自己PR' };
    d.basics.gender = '女';
    d.work[0].payGrade = 'GS-2210-12';
    d.work[0].department = '開発部';
    d.basics.url = 'hanako.example';
    const cvId = C.createCV(d, { layout: 'jp-rirekisho', locale: 'ja' });
    const cvIds = d.meta.polyglotcv.cvs.map((c) => c.id);
    app.doc = d; app.switchTo(null);
    const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
    const stored = () => C.masterAsStored(app.doc);
    const before = canon(stored());
    const view = await call('get_model');
    assert(!(view.basics.application || {}).veteransPreference && !view.basics.nameReading && !view.basics.gender, 'the plain view is privacy-stripped (sanity)');
    await call('set_model', { model: view });
    const b = app.doc.basics, a = b.application || {};
    eq([a.veteransPreference, a.disability, a.citizenship, b.gender, b.nameReading, b.location.addressReading, a.motivation, a.selfPR],
      ['10-point (CPS)', { type: 'x', grade: '1' }, 'U.S. Citizen', '女', d.basics.nameReading, d.basics.location.addressReading, '志望動機', '自己PR'],
      'set_model of the stripped view keeps sensitive disclosures, citizenship, gender, readings and application text');
    eq([app.doc.work[0].payGrade, app.doc.work[0].department], ['GS-2210-12', '開発部'], 'and the entries’ ◇ fields');
    eq(app.doc.meta.polyglotcv.cvs.map((c) => c.id), cvIds, 'the CVs are kept');
    // the raw master: what is stored, round-trips exactly
    app.doc = C.migrate(d); app.switchTo(null);
    const raw = await call('get_model', { master: true });
    eq(canon(raw), before, 'get_model { master: true } is the master as stored (no ids)');
    assert(raw.basics.application.veteransPreference === '10-point (CPS)' && raw.basics.url === 'hanako.example' && !('cvs' in raw.meta.polyglotcv), 'with private data, addresses as typed, no CVs');
    assert(!JSON.stringify(raw).includes('"_ids"'), 'no ids by default');
    const rawIds = await call('get_model', { master: true, ids: true });
    eq(rawIds.work.map((w) => w.id), app.doc.work.map((w) => w.id), 'ids: true keeps the ids');
    const ids0 = JSON.stringify(app.doc.work.map((w) => [w.id, w._ids]));
    await call('set_model', { model: raw });
    eq(canon(stored()), before, 'get_model { master: true } → set_model round-trips exactly');
    eq(canon(await call('get_model', { master: true })), canon(raw), 'and reads back the same');
    eq(JSON.stringify(app.doc.work.map((w) => [w.id, w._ids])), ids0, 'entries and items keep their ids');
    app.switchTo(cvId);
    eq(canon(await call('get_model', { master: true })), before, 'master: true with a CV open is still the master');
    app.switchTo(null);
    // deleting stays possible: explicitly empty, or apply_patch remove
    const m2 = PCV.util.deepCopy(raw); m2.basics.application.citizenship = ''; delete m2.basics.gender;
    m2.basics.gender = '';
    await call('set_model', { model: m2 });
    eq([app.doc.basics.application.citizenship, app.doc.basics.gender], ['', ''], 'explicitly empty values replace the stored ones');
    await call('apply_patch', { patch: [{ op: 'remove', path: '/basics/application/veteransPreference' }] });
    assert(!('veteransPreference' in app.doc.basics.application), 'apply_patch remove deletes a sensitive disclosure');
    assert(/master: ?true/.test(T.get_model.description) && /sensitive/i.test(T.get_model.description), 'get_model documents master: true and that it may hold sensitive data');
    assert(/get_model[^.]*master: ?true/.test(T.set_model.description) && /get_model[^.]*master: ?true/.test(T.apply_patch.description), 'set_model and apply_patch name get_model { master: true } as their base');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('residual R1b: set_model of the plain view keeps whatever that view stripped (photo hidden, city-and-country address)', async () => {
  const C = PCV.cvs, app = PCV.app, T = Object.fromEntries(PCV.agent.tools().map((t) => [t.name, t])), call = (n, a) => T[n].execute(a, {});
  const keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  try {
    const d = C.migrate(PCV.model.sample('en'));
    d.basics.image = 'data:image/png;base64,AAAA';
    Object.assign(d.basics.location, { address: '1 Example Street', postalCode: 'BS1 1AA', region: 'Bristol', addressReading: 'reading' });
    Object.assign(d.meta.polyglotcv, { showPhoto: false, addressDetail: 'cityCountry' });
    app.doc = d; app.switchTo(null);
    const view = await call('get_model');
    assert(!view.basics.image && !view.basics.location.address && !view.basics.location.postalCode, 'the plain view strips them (sanity)');
    view.basics.label = 'Changed';
    await call('set_model', { model: view });
    const b = app.doc.basics;
    eq([b.label, b.image, b.location.address, b.location.postalCode, b.location.region, b.location.addressReading],
      ['Changed', 'data:image/png;base64,AAAA', '1 Example Street', 'BS1 1AA', 'Bristol', 'reading'], 'photo and full address survive get_model → set_model');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('residual minor: set_model refuses an invalid stated language clearly', async () => {
  const C = PCV.cvs, app = PCV.app, T = Object.fromEntries(PCV.agent.tools().map((t) => [t.name, t])), call = (n, a) => T[n].execute(a, {});
  const keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  try {
    app.doc = C.migrate(PCV.model.sample('en')); app.switchTo(null);
    const snap = JSON.stringify(app.doc);
    const m = PCV.model.sample('en'); m.meta.polyglotcv.locale = 'not a tag!'; m.basics.label = 'Nope';
    let msg = null, name = null; try { await call('set_model', { model: m }); } catch (e) { msg = e.message; name = e.name; }
    assert(msg && name !== 'RangeError' && /meta\.polyglotcv\.locale/.test(msg) && /BCP 47/.test(msg), 'clear error: ' + name + ' ' + msg);
    eq(JSON.stringify(app.doc), snap, 'nothing changed');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('residual minor: set_model honours the language the model states', async () => {
  const C = PCV.cvs, app = PCV.app, T = Object.fromEntries(PCV.agent.tools().map((t) => [t.name, t])), call = (n, a) => T[n].execute(a, {});
  const keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  try {
    app.doc = C.migrate(PCV.model.sample('en')); app.switchTo(null);
    const ms = app.doc.meta.polyglotcv; ms.accent = '#123456';
    const m = PCV.model.sample('en'); m.meta.polyglotcv.locale = 'ko-KR'; m.meta.polyglotcv.accent = '#ffffff';
    await call('set_model', { model: m });
    eq([app.doc.meta.polyglotcv.locale, app.doc.meta.polyglotcv.accent], ['ko-KR', '#123456'], 'the stated language is taken, other settings are not');
    const n = PCV.model.sample('en'); delete n.meta;
    await call('set_model', { model: n });
    eq(app.doc.meta.polyglotcv.locale, 'ko-KR', 'no language stated: the master’s is kept');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('residual R2: with a CV open, apply_patch refuses array indices unless master: true', async () => {
  const C = PCV.cvs, app = PCV.app, T = Object.fromEntries(PCV.agent.tools().map((t) => [t.name, t])), call = (n, a) => T[n].execute(a, {});
  const keep = PCV.util.deepCopy(app.doc), act = app.activeCv;
  const err = async (a) => { try { await call('apply_patch', a); return null; } catch (e) { return e.message; } };
  try {
    const d = C.migrate(PCV.model.sample('en'));
    const cvId = C.createCV(d, { layout: 'default', locale: 'en' });
    C.setShown(d, cvId, d.work[0].id, false);
    app.doc = d; app.switchTo(cvId);
    const names = d.work.map((w) => w.position);
    assert(names.every(Boolean) && (await call('get_model')).work[0].position === names[1], 'the CV’s view starts at the second job (sanity)');
    const snap = JSON.stringify(app.doc);
    const e1 = await err({ patch: [{ op: 'replace', path: '/work/0/position', value: 'X' }] });
    assert(/master: ?true/.test(e1 || '') && /get_model/.test(e1 || ''), 'refused, saying how: ' + e1);
    eq(JSON.stringify(app.doc), snap, 'nothing changed');
    const e2 = await err({ patch: [{ op: 'add', path: '/work/1/highlights/0', value: 'x' }] });
    const e3 = await err({ patch: [{ op: 'move', from: '/skills/0', path: '/skills/-' }] });
    const e4 = await err({ patch: [{ op: 'remove', path: '/basics/profiles/0' }] });
    assert(e2 && e3 && e4, 'list items, a move from an index and profiles are refused too');
    await call('apply_patch', { patch: [{ op: 'replace', path: '/basics/label', value: 'No index' }, { op: 'add', path: '/skills/-', value: { name: 'Diving' } }] });
    eq([app.doc.basics.label, app.doc.skills[app.doc.skills.length - 1].name], ['No index', 'Diving'], 'paths without an index (and appends) need no master: true');
    await call('apply_patch', { patch: [{ op: 'replace', path: '/work/0/position', value: 'X' }], master: true });
    eq(app.doc.work.map((w) => w.position), ['X', ...names.slice(1)], 'master: true: master entry 0 is edited');
    eq(app.activeCv, cvId, 'the CV stays open');
    app.switchTo(null);
    await call('apply_patch', { patch: [{ op: 'replace', path: '/work/1/position', value: 'Y' }] });
    eq(app.doc.work[1].position, 'Y', 'with the master open, indices need no master: true');
    assert(/master: ?true/.test(JSON.stringify(T.apply_patch.inputSchema)), 'apply_patch declares master');
  } finally { app.doc = keep; app.switchTo(act); }
});

test('residual minor: no master language → Europass says und, hResume states none', async () => {
  const C = PCV.cvs, F = PCV.formats;
  const d = C.migrate(PCV.model.sample('en'));
  d.meta.polyglotcv.locale = ''; // the master language is not set
  const m = C.materialize(d, null);
  assert(!m.meta.polyglotcv.locale, 'no language (sanity)');
  const xml = F.europass.export(m);
  assert(/languageCode="und"/.test(xml) && !/languageCode="en"/.test(xml), 'Europass: languageCode (required by its XSD) is und');
  assert(!F.europass.import(xml).meta.polyglotcv.locale || F.europass.import(xml).meta.polyglotcv.locale !== 'und', 'und is not read back as a language');
  assert((F.europass.warnings(m) || []).some((w) => /und|language/i.test(typeof w === 'string' ? w : w.message)), 'Europass warns that no language is set');
  const html = F.hresume.export(m);
  assert(!/\slang="en"/.test(html.replace(/<li class="pcv-lang"[^>]*>/g, '')) && !/<html lang=/.test(html) && !/<article[^>]*\slang=/.test(html), 'hResume: no lang stated');
  d.meta.polyglotcv.locale = 'fr';
  const f = C.materialize(d, null);
  assert(/languageCode="fr"/.test(F.europass.export(f)) && /<html lang="fr"/.test(F.hresume.export(f)), 'a set language is stated');
});

test('final I3: ↑/↓ in a CV view change that CV’s order only; the form shows it; focus stays on the button', async () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  document.body.append(root);
  try {
    const id = C.createCV(doc, { layout: 'default', locale: doc.meta.polyglotcv.locale });
    const draw = (cvId) => PCV.editor.render(root, { doc, cvId, lang: 'en' }, (s) => { if (s) draw(cvId); });
    draw(id);
    const master = doc.work.map((w) => w.id), w0 = master[0];
    root.querySelector(`#e-${w0} button[aria-label="Move down"]`).click();
    eq(doc.work.map((w) => w.id), master, 'master order unchanged');
    eq(C.materialize(doc, id, { ids: true }).work.map((w) => w.id), [master[1], master[0], ...master.slice(2)], 'the CV prints its own order');
    eq(C.materialize(doc, null, { ids: true }).work.map((w) => w.id), master, 'the master prints its order');
    eq([...root.querySelectorAll('details.item[id^="e-w-"]')].map((d) => d.id.slice(2)).slice(0, 2), [master[1], master[0]], 'the form lists the CV’s order');
    const f = document.activeElement;
    assert(f && f.closest(`#e-${w0}`) && /Move/.test(f.getAttribute('aria-label')), 'focus stays on the moved entry’s button: ' + (f && f.outerHTML.slice(0, 80)));
    // bullets
    const wk = doc.work.find((w) => w.highlights && w.highlights.length > 1), hs = wk._ids.highlights.slice(), texts = wk.highlights.slice();
    root.querySelector(`#sum-${wk.id}`).click(); await new Promise((r) => setTimeout(r, 20)); // open the entry, as a person would
    root.querySelector(`#w-f-work-${wk.id}-highlights-${hs[0]} button[aria-label^="Move down"]`).click();
    eq(wk._ids.highlights, hs, 'master bullet order unchanged');
    const cw = C.materialize(doc, id).work[C.materialize(doc, id, { ids: true }).work.findIndex((w) => w.id === wk.id)];
    eq(cw.highlights.slice(0, 2), [texts[1], texts[0]], 'the CV prints its bullet order');
    const rows = [...root.querySelectorAll(`#w-f-work-${wk.id}-highlights li.bullet`)].map((li) => li.id);
    eq(rows.slice(0, 2), [`w-f-work-${wk.id}-highlights-${hs[1]}`, `w-f-work-${wk.id}-highlights-${hs[0]}`], 'the form lists the CV’s bullet order');
    const g = document.activeElement;
    assert(g && g.closest(`#w-f-work-${wk.id}-highlights-${hs[0]}`) && /Move/.test(g.getAttribute('aria-label') || ''), 'focus stays on the moved bullet’s button: ' + (g && g.outerHTML.slice(0, 120)));
    // master view: moves the master
    draw(null);
    root.querySelector(`#e-${master[0]} button[aria-label="Move down"]`).click();
    eq(doc.work.map((w) => w.id).slice(0, 2), [master[1], master[0]], 'master view moves the master');
    assert(document.activeElement && document.activeElement.closest(`#e-${master[0]}`), 'master view: focus kept too');
  } finally { root.remove(); }
});

test('final N2: a file that states no language keeps the master language unset (never en)', () => {
  const C = PCV.cvs;
  const plain = { basics: { name: 'No Language' }, work: [{ name: 'X', position: 'Y' }] };
  const doc = C.migrate(PCV.util.deepCopy(plain));
  assert(!doc.meta.polyglotcv.locale, 'master language not set: ' + doc.meta.polyglotcv.locale);
  const m = C.materialize(doc, null);
  assert(!m.meta.polyglotcv.locale, 'the export states no language either');
  eq(C.migrate({ basics: { name: 'A' }, meta: { polyglotcv: { locale: 'fr' } } }).meta.polyglotcv.locale, 'fr', 'a stated language is kept');
  const root = document.createElement('div');
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  assert(/not set/i.test(root.querySelector('.master-lang').textContent), 'the master view says the language is not set');
  const x = C.useAsMaster(doc, PCV.util.deepCopy(plain));
  assert(!x.doc.meta.polyglotcv.locale, 'Use as master into a doc with no language: still none');
});

test('final N3: editing a language name keeps its code; emptying the field removes it', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  doc.languages = [{ language: '日本語', code: 'ja', fluency: 'Native' }]; C.ensureIds(doc);
  const draw = () => PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, (s) => { if (s) draw(); });
  draw();
  const inp = root.querySelector(`#f-languages-${doc.languages[0].id}-language`);
  assert(inp, 'language input');
  const type = (v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
  type('日本語 (business)');
  eq(doc.languages[0].code, 'ja', 'typo fixed: code kept');
  type('Japanese');
  eq(doc.languages[0].code, 'ja', 'a suggestion picked: its code');
  type('');
  assert(!('code' in doc.languages[0]), 'emptied: code removed');
});

test('final N4: a national number typed after the prefilled +cc is normalised on blur', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en')), root = document.createElement('div');
  doc.basics.phone = ''; doc.basics.location = Object.assign({}, doc.basics.location, { countryCode: 'GB' });
  PCV.editor.render(root, { doc, cvId: null, lang: 'en' }, () => {});
  const inp = root.querySelector('input[type=tel]');
  eq(inp.value, '+44 ', 'prefilled');
  inp.value = '+44 07700 900123'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('blur'));
  eq(doc.basics.phone, '+44 7700 900123', 'trunk 0 dropped');
  eq(inp.value, '+44 7700 900123');
  inp.value = '+33 6 12 34 56 78'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('blur'));
  eq(doc.basics.phone, '+33 6 12 34 56 78', 'another country’s number is left as typed');
});

/* ---------- Microtypography (js/microtype.js, js/pdf.js): margin protrusion on ragged-right text; kerning, ligatures ---------- */
test('microtype: protrusion tables are microtype.cfg defaults, by script', () => {
  const p = PCV.micro.protrusion;
  eq([p('.', 'l'), p('.', 'r'), p(',', 'r'), p(':', 'r'), p(';', 'r'), p('-', 'l'), p('-', 'r')], [0, 0.7, 0.5, 0.5, 0.3, 0.5, 0.5], 'punctuation (default)');
  eq([p('–', 'r'), p('—', 'r'), p('“', 'l'), p('”', 'r'), p('‘', 'l'), p('’', 'r'), p('„', 'l'), p('«', 'l'), p('‹', 'l')], [0.2, 0.15, 0.3, 0.3, 0.3, 0.4, 0.4, 0.2, 0.4], 'dashes and quotes (T1/TU)');
  eq([p('T', 'l'), p('T', 'r'), p('A', 'l'), p('F', 'l'), p('F', 'r'), p('y', 'l'), p('y', 'r'), p('1', 'l'), p('e', 'r')], [0.05, 0.05, 0.05, 0, 0.05, 0, 0.05, 0.05, 0], 'Latin letters and figures');
  eq([p('Á', 'l'), p('Ŷ', 'r')], [0.05, 0.05], 'accented letters inherit from their base letter (Á from A, Ŷ from Y)');
  eq([p('А', 'l'), p('Г', 'r'), p('ж', 'l')], [0.05, 0.05, 0], 'Cyrillic (T2A-default)');
  eq([p('.', 'r', true), p('-', 'l', true), p('T', 'l', true), p('“', 'l', true)], [0.5, 0.3, 0, 0.4], 'italic: punctuation only (OT1-it)');
  eq([p('،', 'r'), p('۔', 'r'), p('؟', 'r')], [0.5, 0.7, 0.1], 'Arabic comma, full stop and question mark as their Latin counterparts');
  eq([p('。', 'r'), p('、', 'r'), p('あ', 'l'), p('．', 'r'), p('א', 'l')], [0, 0, 0, 0, 0], 'no protrusion for CJK punctuation, kana, Hebrew letters');
});

test('microtype: right-to-left lines mirror protrusion (logical end at the visual left)', () => {
  const e = PCV.micro.edges([{ text: 'שלום.', level: 1 }]);
  eq([e.left.ch, e.left.side, e.right.ch, e.right.side], ['.', 'r', 'ש', 'l'], 'RTL run: the full stop hangs into the left margin with its line-end amount');
  const m = PCV.micro.edges([{ text: 'abc,', level: 2 }, { text: '.טקסט', level: 1 }]);
  eq([m.left.ch, m.left.side, m.right.ch, m.right.side], ['a', 'l', '.', 'l'], 'mixed line: each edge takes the side of its own run');
  const l = PCV.micro.edges([{ text: 'Text.', level: 0 }]);
  eq([l.left.ch, l.left.side, l.right.ch, l.right.side], ['T', 'l', '.', 'r'], 'LTR');
});

test('microtype: typesetter — kerning and ligatures on; protrusion hangs punctuation into the margin', async () => {
  const T = await PCV.pdf._typesetter('en');
  const sh = (t) => T.shape(T.faces.serif, t, false);
  const av = sh('AV');
  assert(av.positions[0].xAdvance < av.glyphs[0].advanceWidth, 'kerning (GPOS kern) applied to AV');
  eq(sh('office').glyphs.length, 4, 'the ffi ligature is used (o + ffi + c + e)');
  const st = { face: 'serif', size: 10, color: [0, 0, 0] };
  const W = T.runWidth(T.faces.serif, 'Designed the bridge.', 10, 0) + 3;
  const lay = T.layout([Object.assign({ text: 'Designed the bridge. Then built it with care, on time.' }, st)], W, {});
  const first = lay.lines[0], lastRun = first.runs[first.runs.length - 1];
  const dot = T.runWidth(T.faces.serif, '.', 10, 0);
  assert(/\.$/.test(lastRun.text), 'first line ends with a full stop: ' + lastRun.text);
  assert(Math.abs(first.protR - 0.7 * dot) < 1e-9, `full stop protrudes by 700/1000 of its width (${first.protR} vs ${0.7 * dot})`);
  // drawn flush right, the line ends past the right margin by exactly the protrusion
  const xs = []; const orig = T.drawRun; T.drawRun = (pg, r, x) => { if (!r.trail) xs.push([x, r.width]); }; // (not the invisible space a line broke at)
  T.drawLine(null, first, 700, { x0: 100, x1: 100 + W }, 'end', 'ltr');
  T.drawRun = orig;
  const endX = xs[xs.length - 1][0] + xs[xs.length - 1][1];
  assert(Math.abs(endX - (100 + W + first.protR)) < 1e-9, `ends at the margin + protrusion (${endX})`);
  // a word with a hyphen moves whole to the next line where it fits there (pdftotext's default mode drops a hyphen that
  // ends a line: "timberconcrete"); it breaks after its hyphen only when it is wider than the line
  const whole = T.layout([Object.assign({ text: 'reinforced timber-concrete composite floors' }, st)], T.runWidth(T.faces.serif, 'reinforced timber-', 10, 0) + 1, {});
  assert(whole.lines[0].runs.map((r) => r.text).join('').trim() === 'reinforced', `a hyphenated word that fits a line is not broken at its hyphen (${whole.lines[0].runs.map((r) => r.text).join('')})`);
  const hy = T.layout([Object.assign({ text: 'timber-concrete composite floors' }, st)], T.runWidth(T.faces.serif, 'timber-', 10, 0) + 1, {});
  assert(/-$/.test(hy.lines[0].runs[hy.lines[0].runs.length - 1].text) && Math.abs(hy.lines[0].protR - 0.5 * T.runWidth(T.faces.serif, '-', 10, 0)) < 1e-9, 'a line ending with a hyphen protrudes by 500/1000');
  const tl = T.layout([Object.assign({ text: '“Towers”' }, st)], 300, {}).lines[0];
  assert(Math.abs(tl.protL - 0.3 * T.runWidth(T.faces.serif, '“', 10, 0)) < 1e-9, 'an opening quote at the line start hangs into the left margin');
  const it = T.layout([{ text: 'Tea.', face: 'serifItalic', size: 10, color: [0, 0, 0] }], 300, {}).lines[0];
  assert(it.protL === 0 && Math.abs(it.protR - 0.5 * T.runWidth(T.faces.serifItalic, '.', 10, 0)) < 1e-9, 'italic: letters do not protrude, the full stop by 500/1000');
  const off = T.layout([Object.assign({ text: 'End.' }, st)], 300, { protrude: false }).lines[0];
  eq([off.protL, off.protR], [0, 0], 'protrude: false');
  const jaDoc = (await PCV.pdf._typesetter('ja-JP')).layout([Object.assign({ text: '1990.4.' }, st)], 300, {}).lines[0];
  eq([jaDoc.protL, jaDoc.protR], [0, 0], 'a Japanese document: its Latin fragments (dates in 履歴書 cells) do not protrude either');
  // CJK: no protrusion, breaks unchanged
  const ja = [Object.assign({ text: '構造設計の経験は十二年です。橋梁と公共建築を担当しました。Bridge.' }, st)];
  const jl = T.layout(ja, 60, {}).lines;
  assert(jl.every((l) => !l.protL && !l.protR), 'CJK paragraph: no protrusion');
  eq(jl.map((l) => l.runs.map((r) => r.text).join('')), T.layout(ja, 60, { protrude: false }).lines.map((l) => l.runs.map((r) => r.text).join('')), 'CJK: same breaks as without microtype');
});

test('microtype: typesetter — ragged text: protrusion only, text unchanged, never more lines', async () => {
  const T = await PCV.pdf._typesetter('en');
  const st = { face: 'serif', size: 9.4, color: [0, 0, 0] };
  const text = 'Chartered structural engineer with twelve years of experience designing bridges and public buildings across three continents. I specialise in timber–concrete composite systems and in retrofitting ageing infrastructure for a changing climate. Comfortable leading multidisciplinary teams, mentoring juniors, and explaining engineering trade-offs to non‑specialists “without jargon”: 20 years, 3 continents.';
  /** Draw lines for real on a page; record each run's x through drawRun. → { xs: [[x, width] per run, per line], ops } */
  const draw = (lines, box, align, dir = 'ltr') => {
    const pg = T.doc.addPage([600, 800]), xs = [], orig = T.drawRun;
    T.drawRun = function (p, r, x, y) { xs[xs.length - 1].push([x, r.width]); return orig.call(this, p, r, x, y); };
    lines.forEach((l, i) => { xs.push([]); T.drawLine(pg, l, 700 - 14 * i, box, align, dir); });
    T.drawRun = orig;
    return { xs, ops: pg.getContentStream().operators.map((o) => o.name) };
  };
  for (const W of [379, 300, 241, 180]) {
    const lay = T.layout([Object.assign({ text }, st)], W, {}), plain = T.layout([Object.assign({ text }, st)], W, { protrude: false });
    // the lines, in order, are the text itself: only the spaces where lines break are left out
    let pos = 0;
    for (const l of lay.lines) { const t = l.runs.map((r) => r.text).join(''); assert(text.startsWith(t, pos), 'line text is the source text: ' + t); pos += t.length; if (text[pos] === ' ') pos++; }
    eq(pos, text.length, 'the text is unchanged (quotes, dashes, NBSP, narrow NBSP)');
    assert(lay.lines.length <= plain.lines.length, `no more lines than without protrusion (${lay.lines.length} vs ${plain.lines.length})`);
    lay.lines.forEach((l, i) => assert(l.width <= W + l.protL + l.protR + 1e-6, `line ${i}: only protruding characters pass the measure`));
    // drawn: each line starts protL left of the margin and its runs follow one another at their natural widths; no Tz
    const { xs, ops } = draw(lay.lines, { x0: 100, x1: 100 + W }, 'start');
    xs.forEach((runs, i) => {
      assert(Math.abs(runs[0][0] - (100 - lay.lines[i].protL)) < 1e-9, `line ${i}: starts at the margin − protrusion`);
      runs.slice(1).forEach(([x], k) => assert(Math.abs(x - (runs[k][0] + runs[k][1])) < 1e-9, `line ${i}: runs are set at their natural widths`));
      assert(Math.abs(lay.lines[i].width - lay.lines[i].runs.reduce((a, r) => a + r.width, 0)) < 1e-9, `line ${i}: width is the sum of its runs`);
    });
    assert(ops.includes('TJ') && !ops.includes('Tz') && !ops.includes('Tw'), 'no font expansion (Tz) or word spacing (Tw) is written');
  }
  // only protrusion lets a line fit: a measure just below the natural width of a line ending with a full stop
  const p1 = 'Designed the bridge.', nat = T.runWidth(T.faces.serif, p1, 9.4, 0), dotP = 0.7 * T.runWidth(T.faces.serif, '.', 9.4, 0);
  const tight = nat - dotP / 2, two = [Object.assign({ text: p1 + ' Then built it.' }, st)];
  eq(T.layout(two, tight, {}).lines[0].runs.map((r) => r.text).join(''), p1, 'with protrusion the line keeps its last word (the full stop hangs)');
  assert(T.layout(two, tight, { protrude: false }).lines[0].runs.map((r) => r.text).join('') !== p1, 'without protrusion the same measure pushes “bridge.” to the next line');
  // optical centring: the line is centred on what does not hang out
  const c = T.layout([Object.assign({ text: '“AVA.”' }, st)], 300, {}).lines[0];
  const cx = draw([c], { x0: 100, x1: 400 }, 'center').xs[0][0][0];
  assert(c.protL > 0 && c.protR > 0 && Math.abs(cx - (250 - c.width / 2 + (c.protR - c.protL) / 2)) < 1e-9, `centred optically (x ${cx})`);
  // Arabic: a line ending with the Arabic comma, drawn left-aligned on a right-to-left page, hangs it into the left margin
  const ar = T.layout([Object.assign({ text: 'مرحبا،' }, st)], 200, { dir: 'rtl' }).lines[0];
  assert(Math.abs(ar.protL - 0.5 * T.runWidth(T.faces.serif, '،', 9.4, 0)) < 1e-9 && ar.protR === 0, `Arabic comma at the logical end: protL ${ar.protL}, protR ${ar.protR}`);
  const ax = draw([ar], { x0: 100, x1: 300 }, 'end', 'rtl').xs[0][0][0];
  assert(Math.abs(ax - (100 - ar.protL)) < 1e-9, `the comma hangs past the left margin (x ${ax})`);
  const ar2 = draw([ar], { x0: 100, x1: 300 }, 'start', 'rtl').xs[0][0];
  assert(Math.abs(ar2[0] + ar2[1] - 300) < 1e-9, 'right-aligned: the line starts flush at the right margin (no protrusion for م)');
});

/* ---------- LinkedIn data export: what the export flattens or encodes (synthetic, fictitious data) ---------- */
// LinkedIn exports a description as one line: line breaks become runs of spaces and a list becomes inline " • ".
// Names, places and addresses are invented; web addresses use example.com; the phone is Ofcom's drama range.
test('LinkedIn: inline bullets, flattened paragraphs and list shapes become summary + highlights', () => {
  const csv = (rows) => rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n';
  const file = (name, rows) => ({ name, data: new TextEncoder().encode(csv(rows)) });
  const pos = (d, loc = '') => ['Example Co', 'Engineer', d, loc, 'Jan 2020', ''];
  const m = PCV.formats.linkedin.importFiles([
    file('Profile.csv', [['First Name', 'Last Name', 'Headline', 'Summary'], ['Robin', 'Sample', 'Engineer', 'First paragraph. Still the first.  Second paragraph.']]),
    file('Positions.csv', [['Company Name', 'Title', 'Description', 'Location', 'Started On', 'Finished On'],
      pos('Leads the platform group.  • Cost: saved $1M/year. • Mentoring: grew the team from 3 to 12.'),
      pos('Duties • first duty • second duty'),
      pos('Built things - and broke some. Fixed them – mostly.'),
      pos('- Built X\n- Ran Y'),
      pos('Intro line\n1) First step\n2) Second step'),
      pos('Steps: 1. First thing 2. Second thing 3. Third thing'),
      pos('Para one.\n\n• a\n• b\n\nClosing words.'),
      pos('Scaled version 2. Then 3 teams joined.'),
      pos('Goals: - fewer outages - faster deploys - happier people'),
      pos('Typewriter spacing.  Two spaces.  After every sentence.'),
      pos('Promoted Sr. - Lead in 2020. Then Lead - Manager.'),
      pos('Key: -5 to -10 degrees; - not a list - really'),
      pos('We had 1. a plan and 2. a budget.'),
      pos('Version 1. was slow. 2. was fast.'),
      pos('Name  Surname wrote this. Then more.'),
      pos('Mr.  Smith said hi. Ok.  Next one, and  this.'),
      pos('Done. - first. - second.'),
    ]),
  ]);
  const w = m.work;
  eq(m.basics.summary, 'First paragraph. Still the first.\n\nSecond paragraph.', 'profile summary paragraphs');
  eq([w[0].summary, w[0].highlights], ['Leads the platform group.', ['Cost: saved $1M/year.', 'Mentoring: grew the team from 3 to 12.']], 'inline • bullets');
  eq([w[1].summary, w[1].highlights], ['Duties', ['first duty', 'second duty']], 'bullets after a lead without a full stop');
  eq([w[2].summary, w[2].highlights || []], ['Built things - and broke some. Fixed them – mostly.', []], 'dashes in prose are not a list');
  eq([w[3].summary || '', w[3].highlights], ['', ['Built X', 'Ran Y']], 'real line breaks with - markers');
  eq([w[4].summary, w[4].highlights], ['Intro line', ['First step', 'Second step']], 'numbered lines');
  eq([w[5].summary, w[5].highlights], ['Steps:', ['First thing', 'Second thing', 'Third thing']], 'inline numbered list 1. 2. 3. after a colon');
  eq([w[6].summary, w[6].highlights || []], ['Para one.\n\n• a\n• b\n\nClosing words.', []], 'text after the list keeps its order (bullets stay in the text)');
  eq([w[7].summary, w[7].highlights || []], ['Scaled version 2. Then 3 teams joined.', []], 'a number after a full stop is not a list');
  eq([w[8].summary, w[8].highlights], ['Goals:', ['fewer outages', 'faster deploys', 'happier people']], 'inline - list after a colon');
  eq(w[9].summary, 'Typewriter spacing.  Two spaces.  After every sentence.', 'two spaces after every sentence (typewriter habit) are left alone');
  const prose = (i, t, msg) => eq([w[i].summary, w[i].highlights || []], [t, []], msg);
  prose(10, 'Promoted Sr. - Lead in 2020. Then Lead - Manager.', 'after a sentence end every dash must follow one');
  prose(11, 'Key: -5 to -10 degrees; - not a list - really', 'minus signs and a dash after a semicolon are prose');
  prose(12, 'We had 1. a plan and 2. a budget.', 'numbers inside a sentence are not a list');
  prose(13, 'Version 1. was slow. 2. was fast.', 'a 1. inside a sentence starts no list');
  prose(14, 'Name  Surname wrote this. Then more.', 'two spaces inside a sentence are not a paragraph break');
  prose(15, 'Mr.  Smith said hi. Ok.\n\nNext one, and  this.', 'no break after an abbreviation, a comma or before a lowercase word');
  eq([w[16].summary, w[16].highlights], ['Done.', ['first.', 'second.']], 'dashes each after a sentence end are a list');
});

test('LinkedIn: causes, repeated location parts, phone, geo location, references with paragraphs', () => {
  const csv = (rows) => rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n';
  const file = (name, rows) => ({ name, data: new TextEncoder().encode(csv(rows)) });
  const m = PCV.formats.linkedin.importFiles([
    file('Profile.csv', [['First Name', 'Last Name', 'Address', 'Geo Location', 'Zip Code', 'Websites', 'Twitter Handles'], ['Robin', 'Sample', '', 'Osaka, Osaka, Japan', '', '[PERSONAL:https://robin.example.com,COMPANY:https://corp.example.com]', '[robin.example]']]),
    file('PhoneNumbers.csv', [['Extension', 'Number', 'Type'], ['', ' +44', 'Mobile'], ['', ' +44 7700 900123', 'Work']]),
    file('Positions.csv', [['Company Name', 'Title', 'Description', 'Location', 'Started On', 'Finished On'], ['Example Co', 'Engineer', '', 'Osaka, Osaka, Japan', 'Jan 2020', ''], ['Example Co', 'Engineer', '', 'Springfield, Example County, Springfield', '2019', '']]),
    file('Volunteering.csv', [['Company Name', 'Role', 'Cause', 'Started On', 'Finished On', 'Description'],
      ['Example Museum', 'Guide', 'artsAndCulture', '', '', 'Tours.  • Weekend tours • School visits'], ['Example Shelter', 'Helper', 'animalRights', '', '', ''], ['Example Lab', '', 'someNewCause', '', '', '']]),
    file('Recommendations_Received.csv', [['First Name', 'Last Name', 'Company', 'Job Title', 'Text', 'Creation Date', 'Status'],
      ['Alex', 'Example', 'Example Co', 'Manager', 'Great colleague. Always kind.  Would hire again.    ---    Ottimo collega.    Lo riassumerei.', '', 'VISIBLE']]),
  ]);
  eq(m.basics.phone, '+44 7700 900123', 'the complete phone number, not a bare country code');
  eq(m.basics.location, { city: 'Osaka', countryCode: 'JP' }, 'geo location → city and country (repeated region dropped)');
  eq(m.basics.url, 'https://robin.example.com');
  eq(m.work.map((w) => w.location), ['Osaka, Japan', 'Springfield, Example County, Springfield'], 'adjacent repeated parts dropped; non-adjacent kept');
  eq(m.volunteer.map((v) => v.highlights), [['Weekend tours', 'School visits', 'Arts and Culture'], ['Animal Welfare'], ['Some new cause']], 'causes as readable labels, after the description bullets');
  eq(m.volunteer[0].summary, 'Tours.');
  eq(m.references[0].reference, 'Great colleague. Always kind.\n\nWould hire again.\n\n---\n\nOttimo collega.\n\nLo riassumerei.', 'reference paragraphs kept');
});

test('LinkedIn: courses, honors, test scores, patents, organizations; private files ignored', () => {
  const csv = (rows) => rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n';
  const file = (name, rows) => ({ name, data: new TextEncoder().encode(csv(rows)) });
  const files0 = [
    file('Profile.csv', [['First Name', 'Last Name'], ['Robin', 'Sample']]),
    file('Courses.csv', [['Name', 'Number'], ['Intro to Examples', 'EX101'], ['Advanced Samples', '']]),
    file('Honors.csv', [['Title', 'Description', 'Issued On'], ['Best Example Award', 'For examples.', 'Mar 2021']]),
    file('Test Scores.csv', [['Name', 'Score', 'Date', 'Description'], ['Example Language Test', '990', 'Jun 2018', '']]),
    file('Patents.csv', [['Title', 'Description', 'Url', 'Issued On', 'Application Number', 'Patent Number', 'Patent Office'], ['Example widget', 'A widget.', 'https://patents.example.com/1', 'Feb 2, 2022', '', 'EX-123', 'Example Patent Office']]),
    file('Organizations.csv', [['Name', 'Description', 'Position', 'Started On', 'Finished On'], ['Example Society', 'Member of the board.', 'Board member', 'Jan 2015', 'Dec 2018']]),
    file('Education.csv', [['School Name', 'Degree Name'], ['Example University', 'BSc'], ['Example College', '']]),
    file('Connections.csv', [['First Name', 'Last Name', 'URL'], ['Quinn', 'Unrelated', 'https://www.linkedin.com/in/x']]),
    file('messages.csv', [['FROM', 'CONTENT'], ['Quinn Unrelated', 'secret']]),
  ];
  const m = PCV.formats.linkedin.importFiles(files0);
  eq(m.education.slice(2), [{ courses: ['Intro to Examples (EX101)', 'Advanced Samples'] }], 'courses kept in their own entry (no school is invented)');
  eq(m.awards.map((a) => [a.title, a.date, a.summary || '']), [['Best Example Award', '2021-03', 'For examples.'], ['Example Language Test', '2018-06', '990']], 'honors and test scores');
  eq(m.publications, [{ name: 'Example widget', publisher: 'Example Patent Office, EX-123', releaseDate: '2022-02-02', summary: 'A widget.', url: 'https://patents.example.com/1' }], 'patent as a publication');
  eq(m.volunteer, [], 'memberships are not passed off as volunteering');
  eq(PCV.formats.linkedin.notices(files0).map(String), ['Organizations were not imported: JSON Resume has no section for memberships.'], 'the import says so (in English for agents; the interface shows it in its language)');
  eq(PCV.formats.linkedin.notices(files0.filter((f) => f.name !== 'Organizations.csv')), []);
  const one = PCV.formats.linkedin.importFiles([file('Education.csv', [['School Name', 'Degree Name'], ['Example University', 'BSc']]), file('Courses.csv', [['Name', 'Number'], ['Intro to Examples', '']])]);
  eq(one.education, [{ institution: 'Example University', studyType: 'BSc', courses: ['Intro to Examples'] }], 'with one school the courses belong to it');
  assert(!JSON.stringify(m).includes('Unrelated') && !JSON.stringify(m).includes('secret'), 'connections and messages are not imported');
});

test('LinkedIn: education without school or degree keeps what is there (nothing invented)', () => {
  const csv = (rows) => rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n') + '\n';
  const file = (name, rows) => ({ name, data: new TextEncoder().encode(csv(rows)) });
  const m = PCV.formats.linkedin.importFiles([file('Education.csv', [['School Name', 'Start Date', 'End Date', 'Notes', 'Degree Name', 'Activities'], ['', '2009', '2010', 'Exchange student', '', 'Chess club'], ['', '2004', '2009', '', 'BSc', '']])]);
  eq(m.education, [{ startDate: '2009', endDate: '2010', summary: 'Exchange student\n\nChess club' }, { studyType: 'BSc', startDate: '2004', endDate: '2009' }]);
});

/* ---------- Tagged PDF (PDF/UA-1, PDF/A-3a): the structure tree built while drawing (js/pdf.js, Tagger) ---------- */
test('tagged PDF: headings never skip a level, empty elements are dropped (blank table cells stay), loose text gets a P', () => {
  const tg = new PCV.pdf._Tagger(), pg = {};
  tg.el('Sect', null, () => { tg.el('H2', null, () => tg.content(pg)); tg.el('H4', null, () => tg.content(pg)); tg.el('P', null, () => {}); tg.line(() => tg.content(pg)); });
  tg.el('H3', null, () => tg.content(pg)); tg.el('H1', null, () => tg.content(pg)); tg.el('H3', null, () => tg.content(pg));
  tg.el('Table', null, () => tg.el('TR', null, () => { tg.el('TH', null, () => tg.content(pg)); tg.el('TD', null, () => {}); }));
  tg.el('L', null, () => tg.el('LI', null, () => { tg.el('Lbl', null, () => tg.content(pg)); tg.line(() => tg.content(pg)); }));
  const later = tg.node('P', { lang: 'en' });
  tg.el('Div', null, () => tg.into(later, () => tg.content(pg)));
  tg.normalize();
  eq(tg.outline(), ['Document', ['Sect', ['H1', 0], ['H2', 1], ['P', 2]], ['H3', 3], ['H1', 4], ['H2', 5],
    ['Table', ['TR', ['TH', 6], ['TD']]], ['L', ['LI', ['Lbl', 7], ['LBody', 8]]], ['Div', ['P', 9]]]);
  eq(later.attrs.lang, 'en');
});

test('tagged PDF: table columns are every cell edge of every row (regular rows for PDF/UA)', () => {
  eq(PCV.pdf._tableSpans([[10, 20, 30], [30, 30], [60]]), [[1, 1, 1], [2, 1], [3]]);
  eq(PCV.pdf._tableSpans([[6018, 13204, 23131], [6018, 36335]]), [[1, 1, 1], [1, 2]]);
  eq(PCV.pdf._tableSpans([[5, 10], [10, 5]]), [[1, 2], [2, 1]]);
});

test('tagged PDF: no-break spaces are plain spaces in the text (words stay together on the page)', () => {
  eq(PCV.pdf._plainSpace([0xa0]), [0x20]);
  eq(PCV.pdf._plainSpace([0x202f]), [0x20]);
  eq(PCV.pdf._plainSpace([]), [0x20], 'a glyph for no character (an Arabic dot) reads as no text, never as a control character');
  eq(PCV.pdf._plainSpace([0x66, 0x69]), [0x66, 0x69], 'a ligature keeps its characters');
});

test('tagged PDF: text is marked content of its element, decoration an artifact, a link nests in a Link element', async () => {
  const T = await PCV.pdf._typesetter('en', { tagged: true }), tg = T.tagger, doc = T.doc, { PDFName } = window.PDFLib;
  const pg = tg.page(doc.addPage([600, 800]));
  const st = { face: 'serif', size: 10, color: [0, 0, 0] };
  const line = T.layout([Object.assign({ text: 'Office work: ' }, st), Object.assign({ text: 'example.org', link: 'https://example.org/' }, st)], 400, {}).lines[0];
  tg.el('Sect', null, () => {
    tg.el('H1', null, () => T.drawLine(pg, T.layout([Object.assign({ text: 'Name' }, st)], 400, {}).lines[0], 760, { x0: 50, x1: 450 }, 'start', 'ltr'));
    T.drawLine(pg, line, 740, { x0: 50, x1: 450 }, 'start', 'ltr');
  });
  pg.drawLine({ start: { x: 50, y: 700 }, end: { x: 450, y: 700 }, thickness: 1 });
  tg.artifact(() => T.drawLine(pg, T.layout([Object.assign({ text: 'Page 1' }, st)], 400, {}).lines[0], 40, { x0: 50, x1: 450 }, 'start', 'ltr'), { type: 'Pagination' });
  tg.finalize(doc, [pg]);
  eq(tg.outline(), ['Document', ['Sect', ['H1', 0], ['P', 1, ['Link', 2, 'OBJR']]]]);
  const ops = pg.getContentStream().operators.map((o) => o.name + (o.args && o.args[0] && o.args[0].asString ? o.args[0].asString() : ''));
  eq(ops.filter((o) => /^(BDC|BMC|EMC)/.test(o)), ['BDC/H1', 'EMC', 'BDC/P', 'EMC', 'BDC/Link', 'EMC', 'BMC/Artifact', 'EMC', 'BDC/Artifact', 'EMC']);
  const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'));
  assert(root && doc.catalog.lookup(PDFName.of('MarkInfo')).get(PDFName.of('Marked')).asBoolean(), 'StructTreeRoot and MarkInfo /Marked true');
  const nums = root.lookup(PDFName.of('ParentTree')).lookup(PDFName.of('Nums'));
  eq(nums.size(), 4, 'parent tree: the page (3 MCIDs) and the link annotation');
  eq(pg.node.get(PDFName.of('StructParents')).asNumber(), 0);
  eq(String(pg.node.get(PDFName.of('Tabs'))), '/S', 'tab order follows the structure');
  const annot = doc.context.lookup(pg.node.Annots().get(0));
  eq(annot.get(PDFName.of('StructParent')).asNumber(), 1);
  eq(annot.get(PDFName.of('Contents')).decodeText(), 'example.org', 'the link annotation says where it goes');
});

test('tagged PDF: letter-spaced text carries its spacing in the glyph advances (no Tc gaps between letters for extractors)', async () => {
  const T = await PCV.pdf._typesetter('en'), doc = T.doc, pg = doc.addPage([600, 800]);
  const st = { face: 'sansSemi', size: 7.6, color: [0, 0, 0], tracking: 1.15, upper: true };
  const l = T.layout([Object.assign({ text: 'Experience' }, st)], 400, {}).lines[0];
  const xs = []; const orig = T.drawRun; T.drawRun = function (p, r, x, y) { if (!r.trail) xs.push([x, r.width]); return orig.call(this, p, r, x, y); };
  T.drawLine(pg, l, 700, { x0: 50, x1: 450 }, 'start', 'ltr');
  T.drawRun = orig;
  const ops = pg.getContentStream().operators.map((o) => o.name);
  assert(!ops.includes('Tc'), 'no character spacing operator: ' + ops.join(' '));
  const font = T.tracked(T.faces.sansSemi, 7.6, 1.15);
  assert(font !== T.faces.sansSemi && font.__track === Math.round(1.15 * 1000 / 7.6), 'a font instance with the spacing in its advances (' + font.__track + ' units)');
  eq(xs.length, 1, 'one run');
  assert(Math.abs(l.width - T.layout([Object.assign({ text: 'Experience' }, st, { tracking: 0 })], 400, {}).lines[0].width - 1.15 * 10) < 1e-6, 'the line keeps its letter-spaced width');
});

test('PDF text: a word space leaves a gap wider than 0.2 em (poppler 25+ writes a space only then), and nothing after the next letter moves', async () => {
  const T = await PCV.pdf._typesetter('en'), pg = T.doc.addPage([600, 800]);
  const l = T.layout([{ text: 'Alex Chen', face: 'sans', size: 10, color: [0, 0, 0] }], 400, {}).lines[0];
  T.drawLine(pg, l, 700, { x0: 50, x1: 450 }, 'start', 'ltr');
  const tj = pg.getContentStream().operators.find((o) => o.name === 'TJ').args[0].asArray().map((x) => (x.asNumber ? x.asNumber() : 'g'));
  const nums = tj.filter((x) => x !== 'g');
  assert(nums.some((n) => n < 0) && nums.some((n) => n > 0), 'the space is widened (negative adjustment) and the next letter gives it back: ' + JSON.stringify(tj));
  assert(Math.abs(nums.filter((n) => Math.abs(n + 0.5) < 0.01 || Math.abs(n - 0.5) < 0.01).reduce((a, n) => a + n, 0)) < 1e-9, 'what is added is given back (0.0005 em)');
});

test('tagged PDF: a run whose glyph has no outline in a colour or bitmap font stays text (it would vanish as outlines)', async () => {
  const T = await PCV.pdf._typesetter('en');
  const run = (tables, cps, commands) => ({ font: { embedder: { font: { directory: { tables } } } }, shaped: { glyphs: [{ id: 7, codePoints: cps, path: { commands } }] } });
  eq(T.outlinable(run({ glyf: {} }, [0x41], [])), true, 'a plain font: a glyph without outline has no ink');
  eq(T.outlinable(run({ COLR: {} }, [0x1f600], [])), false, 'COLR: no outline, but ink');
  eq(T.outlinable(run({ sbix: {} }, [0x1f600], [{ command: 'moveTo', args: [0, 0] }])), true, 'an outline is there');
  eq(T.outlinable(run({ CBDT: {} }, [0x20], [])), true, 'a space');
});

test('tagged PDF: artifact text (a running element, a form\'s printed instructions) is drawn as outlines, no text', async () => {
  const T = await PCV.pdf._typesetter('en', { tagged: true }), tg = T.tagger, pg = tg.page(T.doc.addPage([600, 800]));
  const st = { face: 'sans', size: 7, color: [0.4, 0.4, 0.4] }, line = (t) => T.layout([Object.assign({ text: t }, st)], 400, {}).lines[0];
  const ops = () => pg.getContentStream().operators.map((o) => o.name + (o.args && o.args[0] && o.args[0].asString ? o.args[0].asString() : ''));
  tg.artifact(() => T.drawLine(pg, line('Page 1 / 2'), 40, { x0: 50, x1: 450 }, 'start', 'ltr'), { type: 'Pagination' });
  const run = ops();
  eq(run[0], 'BDC/Artifact', 'one artifact');
  eq(run[run.length - 1], 'EMC');
  assert(!run.some((o) => /^(BT|Tj|TJ|Tf)/.test(o)), 'no text operators: ' + run.join(' '));
  eq(run.filter((o) => o === 'f').length, 7, 'one filled outline per glyph with ink (P a g e 1 / 2; the spaces have none)');
  assert(run.includes('cm') && run.includes('c') && run.includes('m'), 'each glyph moved into place, its outline with curves');
  tg.artifact(() => T.drawLine(pg, line('Photo here'), 60, { x0: 50, x1: 450 }, 'start', 'ltr'), { type: 'Layout' });
  const lay = ops().slice(run.length);
  assert(!lay.some((o) => /^(BT|Tj|TJ|Tf)/.test(o)) && lay.includes('f'), 'a layout artifact (a form\'s printed instructions) is outlines too: ' + lay.join(' '));
});

/* ---------- DOCX (js/docx.js) ---------- */
test('docx: font obfuscation is ECMA-376 §17.8.1 (XOR of the first 32 bytes with the reversed GUID) and its own inverse', () => {
  const key = '{00112233-4455-6677-8899-AABBCCDDEEFF}', bytes = new Uint8Array(40).map((_, i) => i);
  const o = PCV.docx._obfuscate(bytes, key);
  eq(o[0], 0 ^ 0xff, 'byte 0 XOR the last GUID byte'); eq(o[15], 15 ^ 0x00, 'byte 15 XOR the first'); eq(o[16], 16 ^ 0xff, 'the key repeats for bytes 16–31');
  eq(o[32], 32, 'bytes from 32 on are untouched');
  eq(Array.from(PCV.docx._obfuscate(o, key)), Array.from(bytes), 'applying it twice gives the font back');
});
test('docx: a non-XML file in a Custom XML part: CDATA with every "]]>" split, read back exactly', () => {
  const text = 'a]]>b]]]]>c<&>"\'\u00e9', f = { name: 'x.json', mime: 'application/json', description: 'JSON Resume 1.0.0', relationship: 'Source', data: text };
  const part = PCV.docx._customXmlPart(f);
  eq(part.ns, 'urn:polyglotcv:file');
  const files = [{ name: 'customXml/item1.xml', data: new TextEncoder().encode(part.xml) }];
  eq(PCV.docx.extractParts(files).map((x) => [x.name, x.data]), [['x.json', text]]);
  const ep = PCV.docx._customXmlPart({ name: 'attachment.xml', mime: 'application/xml', data: '<?xml version="1.0"?><Candidate xmlns="http://www.europass.eu/1.0"/>' });
  eq([ep.ns, ep.xml.startsWith('<?xml')], ['http://www.europass.eu/1.0', true], 'an XML file is the part itself');
});
test('docx: subset fonts keep glyph ids, the document\'s characters (cmap), their outlines and what GSUB makes of them', () => {
  const bytes = PCV.util.b64ToBytes(PCV.FONTS['serif-regular']), full = window.fontkit.create(bytes);
  const sub = window.fontkit.create(PCV.docx._subset(bytes, new Set([...'fi Ab8'].map((c) => c.codePointAt(0)))));
  eq(sub.numGlyphs, full.numGlyphs, 'glyph ids unchanged');
  for (const ch of 'fiAb8 ') eq(sub.glyphForCodePoint(ch.codePointAt(0)).id, full.glyphForCodePoint(ch.codePointAt(0)).id, 'cmap of ' + ch);
  assert(!sub.hasGlyphForCodePoint('Z'.codePointAt(0)), 'characters not in the document are not mapped (they fall back)');
  const lig = full.layout('fi').glyphs[0];
  assert(sub.getGlyph(lig.id).path.commands.length > 0, 'the fi ligature (GSUB) keeps its outline');
  assert(sub.getGlyph(full.glyphForCodePoint(56).id).path.commands.length > 0, 'a composite glyph (8) keeps its components');
  assert(sub.getGlyph(full.glyphForCodePoint(90).id).path.commands.length === 0, 'an unused glyph is empty');
});

test('characters XML cannot hold (\v, \f, other C0 controls, lone surrogates) are dropped from every export, the PDF attachments and the DOCX parts', async () => {
  const m = PCV.model.sample('en');
  m.basics.summary = 'Line\vbreak and\fform feed\u0001 and \ud800 lone';
  m.work[0].highlights = ['Pasted\u000bbullet'];
  const bad = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  for (const id of ['jsonresume', 'europass', 'hropen', 'jsonld', 'hresume']) {
    const t = PCV.formats[id].export(m);
    assert(!bad.test(t) && !/\\u000[bc]/i.test(t), id + ' holds no such character');
  }
  PCV.pdf.attachmentsFor(m).forEach((f) => assert(!bad.test(f.data), 'PDF attachment ' + f.name));
  eq(PCV.util.clean({ s: 'a\vb\fc' }).s, 'abc', 'clean() drops them');
  const docx = await PCV.docx.build(m, { layout: 'default' });
  const files = await PCV.util.unzip(docx.bytes);
  const xml = files.filter((f) => /\.xml$|\.rels$/.test(f.name));
  for (const f of xml) PCV.util.parseXML(PCV.util.dec(f.data)); // throws on malformed XML
  eq(files.filter((f) => /^customXml\/item\d+\.xml$/.test(f.name)).length, 5, 'five Custom XML parts, all parsed');
  const back = await PCV.docx.extract(docx.bytes);
  assert(back.find((f) => f.name === 'resume.json').data.includes('Linebreak andform feed and  lone'), 'the text without them');
});

test('docx: Latin line breaking outside Chinese, Japanese and Korean text (no East Asian kinsoku around "·" separators)', async () => {
  const parts = async (m, layout) => { const f = await PCV.util.unzip((await PCV.docx.build(m, { layout })).bytes), t = (n) => PCV.util.dec(f.find((x) => x.name === n).data); return { styles: t('word/styles.xml'), doc: t('word/document.xml'), settings: t('word/settings.xml') }; };
  const paras = (doc) => doc.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g) || [];
  const text = (p) => (p.match(/<w:t[^>]*>[^<]*/g) || []).map((t) => t.replace(/<w:t[^>]*>/, '')).join('');
  const kinsokuOff = (pPr) => /<w:kinsoku w:val="(0|false|off)"\/>/.test(pPr);
  // Word's East Asian line breaking (on by default; the document's East Asian language is Chinese) forbids a break on
  // either side of U+00B7: a "  ·  "-separated list could break only inside its multi-word items
  const en = PCV.model.sample('en');
  en.basics.summary = 'Engineer.\n\n日本語の要約もあります。';
  // a "·" list with one Japanese item: mostly Latin, so Latin breaking (a break after every separator)
  en.skills = [{ name: 'Structural Analysis' }, { name: 'Timber Engineering' }, { name: '溶接' }, { name: 'Bridge Inspection' }];
  const e = await parts(en, 'default'), def = /<w:pPrDefault>([\s\S]*?)<\/w:pPrDefault>/.exec(e.styles)[1];
  assert(kinsokuOff(def), 'English: East Asian line breaking is off by default: ' + def);
  const dotted = paras(e.doc).filter((p) => text(p).includes('  ·  ') && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text(p)));
  assert(dotted.length >= 2 && dotted.every((p) => !/<w:kinsoku\/>/.test(p)), `English: ${dotted.length} "·" lists without kinsoku`);
  const cjk = paras(e.doc).filter((p) => /日本語/.test(text(p)));
  assert(cjk.length === 1 && /<w:kinsoku\/>/.test(cjk[0]), 'English: a paragraph of Japanese text keeps East Asian line breaking');
  const mixed = paras(e.doc).filter((p) => /溶接/.test(text(p)));
  assert(mixed.length === 1 && text(mixed[0]).includes('  ·  ') && !/<w:kinsoku/.test(mixed[0]), 'English: a mostly Latin "·" list with a Japanese item keeps Latin breaking');
  assert(!/strictFirstAndLastChars/.test(e.settings), 'English: no strict East Asian line-break rules');
  // a form of Japan or Korea keeps East Asian line breaking whatever the CV's language (its own words are Japanese or
  // Korean): kinsoku on by default, as before, no paragraph overrides, strict first and last characters as in a CJK CV
  for (const layout of ['jp-rirekisho', 'jp-shokumu', 'kr-standard']) {
    const j = await parts(PCV.model.sample('en'), layout);
    assert(/<w:pPrDefault><w:pPr><w:widowControl\/><w:kinsoku\/>/.test(j.styles) && !/<w:kinsoku/.test(j.doc) && /<w:strictFirstAndLastChars\/>/.test(j.settings), `en ${layout}: East Asian line breaking stays on, no paragraph overrides`);
  }
  for (const [s, layout] of [['ja', 'jp-rirekisho'], ['ja', 'jp-shokumu'], ['ko', 'kr-standard']]) {
    const j = await parts(PCV.model.sample(s), layout);
    assert(!kinsokuOff(/<w:pPrDefault>([\s\S]*?)<\/w:pPrDefault>/.exec(j.styles)[1]) && !/<w:kinsoku/.test(j.doc) && /<w:strictFirstAndLastChars\/>/.test(j.settings), `${s} ${layout}: East Asian line breaking stays on`);
  }
});

test('docx: every bullet of a list has the same marker colour, and page-number fields the footer\'s look in every engine', async () => {
  const f = await PCV.util.unzip((await PCV.docx.build(PCV.model.sample('en'), { layout: 'default' })).bytes), t = (n) => PCV.util.dec(f.find((x) => x.name === n).data);
  const num = t('word/numbering.xml'), doc = t('word/document.xml'), styles = t('word/styles.xml'), ftr = t('word/footer1.xml');
  const colours = [...num.matchAll(/<w:lvl [\s\S]*?<\/w:lvl>/g)].map((x) => (/<w:color w:val="([0-9A-F]{6})"/.exec(x[0]) || [])[1]);
  assert(colours.length >= 1 && new Set(colours).size === 1 && colours[0], 'one marker colour: ' + colours.join(' '));
  const items = (doc.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g) || []).filter((p) => /<w:numPr>/.test(p));
  assert(items.length > 2 && items.every((p) => !/<w:pPr>[\s\S]*<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<w:color /.test(p.slice(0, p.indexOf('</w:pPr>')))), `${items.length} list items: no paragraph-mark colour that could reach the marker`);
  // Google Docs draws field results (PAGE, NUMPAGES) in the paragraph style's look, not their runs': the Footer style
  // carries the footer's font, size and colour, as the runs and the paragraph mark do
  const run = /<w:fldSimple [^>]*>[\s\S]*?<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(ftr)[1];
  const sz = /<w:sz w:val="(\d+)"/.exec(run)[1], color = /<w:color w:val="([0-9A-F]{6})"/.exec(run)[1], font = /w:ascii="([^"]+)"/.exec(run)[1];
  // the field result is a run with the footer's run properties, the same as the text around it ("Page", "/")
  const fields = [...ftr.matchAll(/<w:fldSimple [^>]*>([\s\S]*?)<\/w:fldSimple>/g)].map((x) => x[1]);
  const outside = ftr.replace(/<w:fldSimple [\s\S]*?<\/w:fldSimple>/g, ''), pageRun = /<w:r><w:rPr>([\s\S]*?)<\/w:rPr><w:t[^>]*>[^<]*\S/.exec(outside.slice(outside.indexOf('</w:pPr>')))[1];
  assert(fields.length === 2 && fields.every((x) => new RegExp(`^<w:r><w:rPr>${pageRun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</w:rPr><w:t[^>]*>1</w:t></w:r>$`).test(x)), 'PAGE and NUMPAGES results: one run each, with the rPr of "Page": ' + fields.join(' | '));
  const fstyle = /<w:style w:type="paragraph" w:styleId="Footer">([\s\S]*?)<\/w:style>/.exec(styles)[1];
  assert(fstyle.includes(`<w:sz w:val="${sz}"/>`) && fstyle.includes(`<w:color w:val="${color}"/>`) && fstyle.includes(`w:ascii="${font}"`), 'Footer style: ' + fstyle);
  // the Normal style says single spacing and no space after itself, as the document defaults do (for an engine that reads
  // styles but not the defaults)
  const normal = /<w:style w:type="paragraph" w:default="1" w:styleId="Normal">([\s\S]*?)<\/w:style>/.exec(styles)[1];
  assert(/<w:spacing w:after="0" w:line="240" w:lineRule="auto"\/>/.test(normal), 'Normal style: single spacing: ' + normal);
  const mark = /<w:pPr>[\s\S]*?<w:rPr>([\s\S]*?)<\/w:rPr>[\s\S]*?<\/w:pPr>/.exec(ftr)[1];
  assert(mark.includes(`<w:color w:val="${color}"/>`) && mark.includes(`<w:sz w:val="${sz}"/>`), 'footer paragraph mark: ' + mark);
});

test('docx default layout: a section rule sits where the PDF\'s does: about 8 pt under the text above, 11 pt over the heading\'s capitals', async () => {
  const f = await PCV.util.unzip((await PCV.docx.build(PCV.model.sample('en'), { layout: 'default' })).bytes);
  const doc = PCV.util.dec(f.find((x) => x.name === 'word/document.xml').data);
  const paras = doc.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g) || [];
  const pt = (p, a) => +((new RegExp(`<w:spacing [^>]*w:${a}="(\\d+)"`).exec(p.slice(0, p.indexOf('</w:pPr>'))) || [])[1] || 0) / 20;
  const heads = paras.map((p, i) => [p, i]).filter(([p]) => /<w:pStyle w:val="Heading2"\/>/.test(p)).slice(1);
  assert(heads.length >= 4, heads.length + ' section headings after the first');
  for (const [p, i] of heads) {
    // above the rule: the heading's space before and the previous paragraph's space after (the line above ends at its
    // descender); below: the border's distance and the top of the heading's capitals in its line (~3 pt for 7.6 pt Source Sans)
    const above = pt(p, 'before') + pt(paras[i - 1], 'after'), below = +/<w:top [^>]*w:space="(\d+)"/.exec(p)[1] + 3;
    const line = pt(p, 'line');
    assert(Math.abs(below - above - 3) <= 1.5 && above >= 7 && below <= 12 && line <= 7.6 * 1.3 + 0.05, `rule: ${above} pt above, ${below} pt below; heading line ${line} pt`);
  }
});

/* ---------- Markdown (js/markdown.js) ---------- */
test('markdown: escaping keeps every Markdown-significant character literal, and only where it would mean something', () => {
  const md = PCV.markdown, one = (t, o) => { const d = md.build({ basics: { name: t }, meta: { polyglotcv: { locale: 'en' } } }, { embed: false }).text; return d.split('\n')[0]; };
  eq(one('Plain name'), '# Plain name');
  eq(one('*a* _b_ `c` ~d~ $e$'), '# \\*a\\* \\_b\\_ \\`c\\` \\~d\\~ \\$e\\$', 'pairs are escaped');
  eq(one('C++, R&D, 50 % – $90,000 snake_case'), '# C++, R&D, 50 % – $90,000 snake_case', 'a lone pair character stays as it is');
  eq(one('<b> [x](y) a | b &amp; #tag C# x #'), '# \\<b> \\[x\\](y) a | b \\&amp; \\#tag C# x \\#', 'HTML, links, references, tags and closing #');
  eq(one('Acme [UK] (Ltd)'), '# Acme [UK] (Ltd)', 'brackets that cannot make a link');
  eq(md.esc('[ ] task'), '\ufdd5 \ufdd6 task'); eq(md.build({ basics: { name: 'x', summary: '[ ] task [x] done' }, meta: { polyglotcv: { locale: 'en' } } }, { embed: false }).text.split('\n')[4], '\\[ \\] task \\[x\\] done', 'a task box at the start of a line');
  eq(one('see [//] and [a]: b'), '# see \\[//\\] and \\[a\\]: b', 'a reference to the generator line, a definition');
  eq(one('==m== %%c%% :smile:'), '# \\=\\=m\\=\\= \\%\\%c\\%\\% \\:smile:', 'Obsidian highlights and comments, emoji shortcodes');
  eq(md.esc('- item'), '\\- item'); eq(md.esc('+ item'), '\\+ item'); eq(md.esc('> q'), '\\> q'); eq(md.esc('1. one'), '1\\. one'); eq(md.esc('2) two'), '2\\) two');
  eq(md.esc('+44 20'), '+44 20', 'not a list marker'); eq(md.esc('2021.'), '2021\\.'); eq(md.esc('==='), '\\=\\==', 'no setext underline, no highlight'); eq(md.esc('    code'), 'code', 'leading spaces dropped');
  eq(md.esc('a\\b \\* end\\'), 'a\\b \\\\﷐ end\\\\', 'a backslash before punctuation or at the end is escaped');
  eq(md.esc('line\nbreak\ttab'), 'line break tab');
  eq(md.esc('a﷐b'), 'ab', 'noncharacters are dropped');
});
test('markdown: a fenced code block is longer than any backtick run inside, and extract() reads every block back exactly (files from earlier versions)', async () => {
  const md = PCV.markdown;
  for (const t of ['plain', 'a ` b', '```', 'x\n````\ny', '`'.repeat(9) + '\n```json resume.json\n``````````']) {
    const f = md.fence(t, 'json resume.json'), fence = f.split('\n')[0].match(/^`+/)[0];
    assert(fence.length >= 3 && !(t.match(/`+/g) || []).some((r) => r.length >= fence.length), 'fence longer than every run: ' + JSON.stringify(t));
    eq((await md.extract('# CV\n\n' + f + '\n'))[0], { name: 'resume.json', data: t });
  }
  eq((await md.extract('```json resume.json\n{}\n```\n'.replace(/\n/g, '\r\n')))[0].data, '{}', 'CRLF files read too');
  eq((await md.extract('```json resume.json\n{} never closed\n')), [], 'an unclosed block is not data');
  eq((await md.extract('```json\n{}\n```\n')), [], 'a block that names no file is not data');
});
test('markdown: the data are hidden in link reference definitions, one line per file, read back exactly; the person\'s text cannot use their labels', async () => {
  const md = PCV.markdown, m = PCV.model.sample('en');
  m.basics.name = '[polyglot-cv:resume.json] [Polyglot-CV: about] [ polyglot-cv:generator ]';
  m.basics.summary = 'evil --> end <!-- start "quoted" \\ back\\slash\n\n[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "x; application/json; base64,e30="\n```json x.json\n😀 日本語 ‮';
  m.work[0].highlights = ['[polyglot-cv:resume.json]: urn:x "y"', '[polyglot-cv:about]', '-->'];
  const r = md.build(m), tail = r.text.slice(r.text.indexOf('\n* * *\n'));
  const att = PCV.pdf.attachmentsFor(m), back = (await md.extract(r.text)), T = (x) => JSON.stringify(x).replace(/pcv-[a-z0-9]+/g, '').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '');
  eq(T(back), T(att.map((f) => ({ name: f.name, data: f.data }))), 'the five files exactly (the person\'s look-alike lines are not read)');
  const defs = tail.split('\n').filter((l) => l.startsWith('[polyglot-cv:'));
  eq(defs.map((l) => l.slice(0, l.indexOf(']:') + 1)), ['[polyglot-cv:about]', ...att.map((f) => `[polyglot-cv:${f.name}]`), '[polyglot-cv:generator]'], 'about, one per file, the generator');
  assert(tail.endsWith('\n\n' + defs.join('\n') + '\n'), 'the definitions are one block at the very end');
  att.forEach((f, i) => assert(defs[i + 1].startsWith(`[polyglot-cv:${f.name}]: urn:polyglot-cv:${f.name} "${f.description}; ${f.mime}; deflate+base64,`) && /deflate\+base64,[A-Za-z0-9+/]*={0,2}"$/.test(defs[i + 1]), 'name, description, media type, raw DEFLATE in Base64: ' + f.name));
  assert(defs.slice(1, 6).join('').length < att.reduce((n, f) => n + PCV.util.enc(f.data).length, 0) / 2, 'compressed: less than half the files\' size');
  // the person's text: every "[" before polyglot-cv: is escaped, so no label of ours is defined or referenced there
  const cv = r.text.slice(0, r.text.indexOf('\n* * *\n'));
  assert(!/(^|[^\\])\[\s*polyglot-cv:/im.test(cv), 'escaped in the CV: ' + cv.split('\n').filter((l) => /polyglot-cv:/i.test(l)).join(' | '));
  eq((await md.extract(md.build(PCV.model.sample('en'), { embed: false }).text)), [], 'without the data, nothing');
  eq((await md.extract('[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "a; application/json; base64,/w=="\n')), [], 'not UTF-8: not data');
  eq((await md.extract('[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "a; application/json; base64,e30="\r\n'))[0], { name: 'resume.json', data: '{}' }, 'CRLF files read too');
  // tolerant reading: indented, the title in '…' or (…), on the next line, the Base64 spread over lines; uncompressed
  const z = defs[1].slice(defs[1].indexOf('deflate+base64,') + 15, -1), want = back[0].data;
  for (const [text, what] of [
    [`   [polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "a; application/json; deflate+base64,${z}"`, 'indented'],
    [`[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json 'a; application/json; deflate+base64,${z}'`, 'single quotes'],
    [`[polyglot-cv:resume.json]: <urn:polyglot-cv:resume.json> (Europass CV \\(XML\\); application/json; deflate+base64,${z})`, 'parentheses, escaped ones inside'],
    [`[polyglot-cv:resume.json]:\n  urn:polyglot-cv:resume.json\n  "a; application/json;\n deflate+base64,${z.replace(/(.{76})/g, '$1\n')}"`, 'over several lines'],
    [`[polyglot-cv:resume.json]: urn:x "a; application/json; base64,${btoa(String.fromCharCode(...PCV.util.enc(want)))}"`, 'uncompressed'],
  ]) eq((await md.extract('# CV\n\n' + text + '\n')).map((f) => f.name + ':' + (f.data === want)), ['resume.json:true'], what);
  eq((await md.extract(`[polyglot-cv:resume.json]: urn:x "a; application/json;\n\n deflate+base64,${z}"`)), [], 'a blank line ends a definition');
  assert(md.compressing() && !/base64,/.test(defs[0] + defs[6]), 'the about and generator lines hold no "base64," a loose reader could take for data');
  const DS = window.DecompressionStream; let noDS = '';
  try { delete window.DecompressionStream; window.DecompressionStream = undefined; await md.extract(r.text); } catch (e) { noDS = e.message; } finally { window.DecompressionStream = DS; }
  assert(/cannot read the compressed data/.test(noDS), 'without DecompressionStream, the error says the browser cannot read the compressed data: ' + noDS);
});
test('markdown: the data at the end are the five files the PDF attaches; without them, nothing but the CV', async () => {
  const md = PCV.markdown, m = PCV.model.sample('all'), T = (x) => JSON.stringify(x).replace(/pcv-[a-z0-9]+/g, '').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '');
  const withData = md.build(m), without = md.build(m, { embed: false });
  eq(T((await md.extract(withData.text))), T(PCV.pdf.attachmentsFor(m).map((f) => ({ name: f.name, data: f.data }))));
  eq(withData.files, ['resume.json', 'attachment.xml', 'hr-open-candidate.json', 'schema-org-person.jsonld', 'hresume.html']);
  assert(withData.text.startsWith(without.text.trimEnd() + '\n\n* * *\n\n'), 'the same CV, then a thematic break');
  const note = String(PCV.i18n.labels(m).embedded);
  assert(withData.text.slice(without.text.length).startsWith(`\n* * *\n\n${note}: JSON Resume · Europass · HR Open · schema.org · hResume\n\n[polyglot-cv:about]: `), 'the end note, then the definitions');
  assert(!/polyglot-cv:|\* \* \*/.test(without.text) && (await md.extract(without.text)).length === 0 && without.files.length === 0, 'no data, no end note, no generator line');
  assert(/\n\[polyglot-cv:generator\]: urn:polyglot-cv:generator "Polyglot CV [^"]+"\n$/.test(withData.text), 'the generator as a link reference definition at the very end');
  assert(!/\r/.test(withData.text) && withData.text.endsWith('\n'), 'LF line ends, a final newline');
});
test('markdown: every layout renders the same sections as its PDF, in its order, and the national forms in their own words', () => {
  const md = PCV.markdown, heads = (t) => t.split('\n* * *\n')[0].split('\n').filter((l) => /^#{1,4} /.test(l));
  eq(md.layouts.slice().sort(), Object.keys(PCV.layouts).sort(), 'one Markdown rendering per PDF layout');
  const en = PCV.model.sample('en'), L = PCV.i18n.labels(en), s = PCV.model.settings(en);
  const h2 = heads(md.build(en).text).filter((l) => /^## /.test(l)).map((l) => l.slice(3));
  eq(h2, s.order.filter((k) => !(s.hidden || []).includes(k) && (k === 'summary' ? en.basics.summary : (en[k] || []).length)).map((k) => L[k]), 'default: the CV’s section order');
  const ja = PCV.model.sample('ja'), jh = heads(md.build(ja, { layout: 'jp-rirekisho' }).text);
  eq(jh.slice(0, 3), ['# 履歴書', '## 学歴・職歴', '## 免許・資格']);
  assert(/\| 年 \| 月 \| 学歴・職歴 \|/.test(md.build(ja, { layout: 'jp-rirekisho' }).text), '履歴書: the year | month | text table');
  eq(heads(md.build(PCV.model.sample('de'), { layout: 'de-lebenslauf' }).text)[0], '# Lebenslauf');
  eq(heads(md.build(PCV.model.sample('ko'), { layout: 'kr-standard' }).text)[0], '# 응시원서[이력서 포함]', '이력서: the form’s title (brackets that make no link stay as they are)');
});
test('markdown: no line of the person’s text starts a block — thematic breaks, setext underlines, lists, quotes, fences, HTML', () => {
  const md = PCV.markdown, BLOCK = ['---', '-- --', '----', '- - -', '-', '***', '* * *', '___', '_ _ _', '===', '=', '+', '*', '~~~', '```', '> q', '# h', '1. x', '1) x', '<div>x</div>', '- [ ] x'];
  const mb = PCV.model.sample('en'); mb.work[0].highlights = BLOCK; mb.basics.summary = BLOCK.join('\n'); mb.meta.polyglotcv.layout = 'us-federal';
  const lines = md.build(mb, { embed: false }).text.split('\n');
  const ok = (l) => /^\\/.test(l) || /^1\\[.)]/.test(l);
  for (const t of BLOCK) {
    const item = lines.find((l) => l.startsWith('- ') && l.slice(2).replace(/\\/g, '') === t), para = lines.find((l) => l.replace(/\\/g, '') === t && !l.startsWith('- '));
    assert(item && ok(item.slice(2)), 'list item escaped at its start: ' + JSON.stringify(t) + ' → ' + JSON.stringify(item));
    assert(para && ok(para), 'paragraph escaped at its start: ' + JSON.stringify(t) + ' → ' + JSON.stringify(para));
  }
  const m = PCV.model.sample('en'); m.work[0].highlights = ['---', '-- --', '=']; m.meta.polyglotcv.layout = 'us-federal'; m.basics.summary = 'a\n---\n==\n=';
  const text = md.build(m, { embed: false }).text;
  assert(text.includes('\n- \\---\n') && text.includes('\n- \\-- --\n') && text.includes('\n- \\=\n'), 'list items: ' + text.split('\n').filter((l) => /^- \\/.test(l)).join(' | '));
  assert(/\n\n\\---\n\n/.test(text) && /\n\n\\=\n\n/.test(text), 'paragraphs');
});
test('markdown: "[ // ]" (any spacing) cannot become a link to the generator line', () => {
  const t = PCV.markdown.build({ basics: { name: 'a [ // ] b [//  ] c', summary: 'x' }, meta: { polyglotcv: { locale: 'en' } } }, { embed: false }).text.split('\n')[0];
  eq(t, '# a \\[ // \\] b \\[//  \\] c');
});
test('markdown: a web address in the text is an autolink, written without escapes', () => {
  const md = PCV.markdown;
  eq(md.esc('see https://example.com/a_b_c_ (https://x.example/p?q=*1*).'), 'see <https://example.com/a_b_c_> (<https://x.example/p?q=*1*>).');
  eq(md.esc('https://en.wikipedia.org/wiki/Foo_(bar) and (see https://x.example/a) or https://x.example/b. or (https://x.example/c),'),
    '<https://en.wikipedia.org/wiki/Foo_(bar)> and (see <https://x.example/a>) or <https://x.example/b>. or (<https://x.example/c>),', 'GFM’s rule for a trailing ")" and punctuation');
  eq(md.esc('https://x.example/(a)(b)).'), '<https://x.example/(a)(b)>).');
  eq(md.esc('a_b https://e.example/_x_ c_d'), 'a\ufdd1b <https://e.example/_x_> c\ufdd1d', 'underscores outside it still count as pairs');
});
test('markdown: detect() knows a data definition or block line without a heading or a file name', () => {
  const md = PCV.markdown;
  assert(md.detect('Some text\n\n```json resume.json\n{}\n```\n', ''), 'a data block line (earlier versions)');
  assert(md.detect('Some text\n\n[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "JSON Resume 1.0.0; application/json; base64,e30="\n', ''), 'a data definition line');
  assert(!md.detect('<!DOCTYPE html><html>\n[polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "a; application/json; base64,e30="\n', ''), 'not an HTML file');
  assert(md.detect('x', 'cv.markdown') && md.detect('x', 'CV.MD'), 'the file name');
});
test('markdown: the photo travels in resume.json only; the other files leave it out and their descriptions say so', async () => {
  const md = PCV.markdown, m = PCV.model.sample('en'), img = 'data:image/png;base64,' + 'QUJD'.repeat(5000);
  m.basics.image = img;
  const r = md.build(m), files = (await md.extract(r.text)), count = files.filter((f) => f.data.includes(img)).length;
  eq(count, 1, 'the photo once');
  assert(files.find((f) => f.name === 'resume.json').data.includes(img), 'in resume.json');
  assert(files.filter((f) => f.name !== 'resume.json').every((f) => !f.data.includes('QUJDQUJD')), 'not in the others');
  const heads = r.text.split('\n').filter((l) => /^\[polyglot-cv:\S+\.\w+\]/.test(l)).map((l) => l.slice(0, l.indexOf('deflate+base64,')));
  assert(/; the only file with the photo; application\/json; $/.test(heads[0]) && heads.slice(1).every((l) => /; the photo is in resume\.json only; /.test(l)), 'the descriptions say so: ' + heads.join(' | '));
  assert(!/photo/.test(r.text.split('\n* * *\n')[1].split('[polyglot-cv:')[0]), 'the end note says nothing of it (as in the PDF)');
  const attPdf = PCV.pdf.attachmentsFor(m);
  assert(attPdf.filter((f) => f.data.includes('QUJDQUJD')).length >= 3, 'the PDF/DOCX attachments are unchanged');
  const lean = md.build(m, { photo: false });
  assert(lean.text.split('\n* * *\n')[0] === r.text.split('\n* * *\n')[0] && (await md.extract(lean.text)).every((f) => !f.data.includes('QUJDQUJD')) && !/the photo is|with the photo/.test(lean.text) && (await md.extract(lean.text)).length === 5, 'photo: false: the same CV and five files, none with the photo');
  m.basics.image = '';
  assert(!/the photo is|with the photo/.test(md.build(m).text), 'no photo, no remark');
});
test('embedData: the export choice is kept with the document (backups too) and never in a CV export', () => {
  const C = PCV.cvs, doc = C.migrate(PCV.model.sample('en'));
  doc.meta.polyglotcv.embedData = false;
  const id = C.createCV(doc, { layout: 'default', locale: 'en' });
  assert(!('embedData' in C.materialize(doc, null).meta.polyglotcv) && !('embedData' in C.materialize(doc, id).meta.polyglotcv), 'not in the master’s or a CV’s export');
  eq(C.migrate(JSON.parse(C.backup(doc))).meta.polyglotcv.embedData, false, 'a backup keeps it');
  C.setMasterContent(doc, PCV.model.sample('de'), { settings: PCV.model.sample('de').meta.polyglotcv });
  eq(doc.meta.polyglotcv.embedData, false, 'replacing the master’s content keeps it');
});

test('hResume skills and interests group like the PDF/Markdown: plain runs inline, rows for level/keywords, order kept', () => {
  const F = PCV.formats, U = PCV.util;
  const m = PCV.model.empty();
  m.skills = [{ name: 'Alpha' }, { name: 'Beta · Gamma' }, { name: 'Delta', level: 'Expert', keywords: ['k1', 'k · 2'] }, { name: 'Epsilon', keywords: ['x'] }, { name: 'Zeta' }];
  m.interests = [{ name: 'Chess' }, { name: 'Go' }, { name: 'Sailing', keywords: ['dinghy'] }];
  eq(U.skillRuns(m.skills).map((r) => [r.plain, r.items.length]), [[true, 2], [false, 2], [true, 1]], 'shared grouping helper');
  const html = F.hresume.export(m).replace(/<script[\s\S]*?<\/script>/g, '');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const sk = doc.querySelector('[data-section="skills"]');
  const lis = Array.from(sk.querySelectorAll('li'));
  eq(lis.map((li) => li.textContent.replace(/\s+/g, ' ').trim()), ['Alpha · Beta · Gamma', 'Delta Expert k1 · k · 2', 'Epsilon x', 'Zeta'], 'plain text reads like the PDF');
  eq(lis[0].querySelectorAll('.p-skill').length, 2, 'each plain skill is its own p-skill');
  eq(sk.querySelectorAll('.p-skill').length, 5, 'every skill marked up individually');
  const iv = doc.querySelector('[data-section="interests"]');
  eq(Array.from(iv.querySelectorAll('li')).map((li) => li.textContent.replace(/\s+/g, ' ').trim()), ['Chess · Go', 'Sailing dinghy']);
  // lossless re-import from the microformats alone
  const back = F.hresume.import(html);
  eq(back.skills, m.skills.map((k) => ({ name: k.name, level: k.level || '', keywords: k.keywords || [] })), 'skills round-trip');
  eq(back.interests.map((i) => ({ name: i.name, keywords: i.keywords || [] })), m.interests.map((i) => ({ name: i.name, keywords: i.keywords || [] })), 'interests round-trip');
});

test('hResume: Japanese shokumu layout joins plain skills with 、 (lossless re-import); rows and sections never glue in textContent', () => {
  const F = PCV.formats;
  const m = PCV.model.empty();
  m.meta.polyglotcv.layout = 'jp-shokumu';
  m.skills = [{ name: 'Alpha' }, { name: 'Be · ta' }, { name: 'Delta', level: 'Expert', keywords: ['k1'] }, { name: 'Zeta' }];
  m.languages = [{ language: 'English', fluency: 'C1' }, { language: 'French', fluency: 'B1' }];
  m.work = [{ name: 'Org', position: 'Dev', startDate: '2020-01' }, { name: 'Org2', position: 'Lead', startDate: '2021-01' }];
  const html = F.hresume.export(m).replace(/<script[\s\S]*?<\/script>/g, '');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const lis = Array.from(doc.querySelector('[data-section="skills"]').querySelectorAll('li')).map((li) => li.textContent.replace(/\s+/g, ' ').trim());
  eq(lis, ['Alpha、Be · ta', 'Delta Expert k1', 'Zeta']);
  eq(F.hresume.import(html).skills.map((k) => k.name), ['Alpha', 'Be · ta', 'Delta', 'Zeta'], 'round-trip with 、');
  m.meta.polyglotcv.layout = 'default';
  const d2 = new DOMParser().parseFromString(F.hresume.export(m), 'text/html');
  eq(d2.querySelector('[data-section="skills"] li').textContent.trim(), 'Alpha · Be · ta', 'other layouts keep the middle dot');
  // adjacent rows / sections are separated by whitespace in the source
  const tc = doc.querySelector('.h-resume').textContent;
  assert(!/Expertk1|k1Zeta|ExpertZeta/.test(tc) && /Zeta\s/.test(tc) === true, 'skill rows not glued');
  assert(!/English\s*C1French|C1French/.test(tc), 'language rows not glued: ' + tc.slice(0, 0));
  assert(Array.from(doc.querySelectorAll('section')).every((sec) => !sec.nextSibling || /^\s/.test(sec.nextSibling.textContent || ' ')), 'sections separated');
});

test('telHref: a phone field → a tel: URI only when its whole value is exactly one plausible phone number', () => {
  const t = PCV.util.telHref;
  // international: "+" and digits, visual separators dropped, a "(0)" trunk prefix left out
  eq(t('+39 06 1234 5678'), 'tel:+390612345678');
  eq(t('+1 (555) 010-0199'), 'tel:+15550100199');
  eq(t('+44 (0)20 7946 0958'), 'tel:+442079460958', '(0) after a country code is not dialled');
  eq(t('+49 (0)30 123456'), 'tel:+4930123456');
  eq(t('+49 30/123 456-78'), 'tel:+493012345678');
  eq(t('+33.1.23.45.67.89'), 'tel:+33123456789');
  eq(t('(+82) 10-1234-5678'), 'tel:+821012345678');
  eq(t('+1 555‑010–0199'), 'tel:+15550100199', 'no-break space, non-breaking hyphen, en dash');
  // "/" is a separator inside a number (German "030 / 123456")
  eq(t('030 / 123456'), 'tel:030123456');
  eq(t('089 / 12 34 56'), 'tel:089123456');
  eq(t('+49 30 / 123456'), 'tel:+4930123456');
  eq(t('0151/2345678'), 'tel:01512345678');
  // national: digits only (no country code is guessed)
  eq(t('030 1234567'), 'tel:0301234567');
  eq(t('(020) 7946 0958'), 'tel:02079460958');
  eq(t('090-1234-5678'), 'tel:09012345678');
  eq(t('0039 06 1234 5678'), 'tel:00390612345678', 'an international prefix is kept as written');
  // extensions, their mark a whole word
  eq(t('+1 555 010 0199 ext. 42'), 'tel:+15550100199;ext=42');
  eq(t('+1 555 010 0199 extension 42'), 'tel:+15550100199;ext=42');
  eq(t('+1 555 010 0199 x42'), 'tel:+15550100199;ext=42');
  eq(t('+1 555 010 0199 x 42'), 'tel:+15550100199;ext=42');
  eq(t('+1 555 010 0199x42'), 'tel:+15550100199;ext=42');
  eq(t('+1 555 010 0199, ext 42'), 'tel:+15550100199;ext=42');
  eq(t('+1 555 010 0199 #42'), 'tel:+15550100199;ext=42');
  eq(t('+1-555-010-0199;ext=1'), 'tel:+15550100199;ext=1', 'RFC 3966 written out');
  eq(t('+1 555 010 0199 ext: 12'), 'tel:+15550100199;ext=12');
  eq(t('03-1234-5678 内線 123'), 'tel:0312345678;ext=123');
  eq(t('03-1234-5678 内線123'), 'tel:0312345678;ext=123');
  eq(t('+81 3-1234-5678（内線123）'), 'tel:+81312345678;ext=123');
  eq(t('02-123-4567 내선 89'), 'tel:021234567;ext=89');
  eq(t('+49 30 123456 Durchwahl 12'), 'tel:+4930123456;ext=12');
  eq(t('+49 30 123456 Nebenstelle 12'), 'tel:+4930123456;ext=12');
  // bidi marks, full-width and other digits
  eq(t('‎+972 3-123-4567‎'), 'tel:+97231234567');
  eq(t('‪+966 11 123 4567‬'), 'tel:+966111234567');
  eq(t('‏؜+20 2 1234 5678'), 'tel:+20212345678');
  eq(t('＋８１ ９０−１２３４−５６７８'), 'tel:+819012345678', 'full-width');
  eq(t('٠٩٠١٢٣٤٥٦٧٨'), 'tel:09012345678', 'Arabic-Indic digits');
  eq(t('+۹۸ ۲۱ ۱۲۳۴ ۵۶۷۸'), 'tel:+982112345678', 'Extended Arabic-Indic digits');
  eq(t('+९१ ९८७६५ ४३२१०'), 'tel:+919876543210', 'Devanagari digits');
  eq(t(4930123456), 'tel:4930123456', 'a number value');
  // shapes that are one number
  eq(t('12 34 56 78'), 'tel:12345678', 'pairs (Denmark): one number');
  eq(t('06 12 34 56 78'), 'tel:0612345678', 'pairs (France)');
  eq(t('030 1234-56'), 'tel:030123456', 'a hyphen inside a number (German direct dial) is a separator');
  eq(t('+1 555 010 0199 -ext 12'), null, 'no whole-word mark: no extension, no link');
  // anything but exactly one number: no link (a wrong link that looks right is worse than none)
  [undefined, null, '', '   ', 'n/a', 'on request', 'auf Anfrage', '—', '+', '12', '+1', '12345', 'call me', 'ext. 12',
    'Tel. +39 06 1234 5678', 'Mobil: 0151 2345678', '電話 090-1234-5678', 'FAX: 03-1234-5679', 'Tel 5550101 Fax 5550102',
    '+44 7700 900123 (mobile)', '+1 555 010 0199 WhatsApp', '+1 555 010 0199 box 12', '1-800-FLOWERS',
    '+39 06 1234 5678 / +39 333 123 4567', '+39 06 1234 5678, +39 333 123 4567', '+44 20 7946 0958 or +44 7700 900123',
    '555-0101 555-0102', '090-1234-5678 03-1234-5678', '030 123456 / 030 654321', '+1 555 010 1234 / 5', '+49 30 123456 / 78',
    '0039 02 1234 5678 9012', '02 1234 5678 0412 345 678', '+1 555 0100 1234 5678 90',
    '2020-2023', '2020 – 2023', '2020-2023 / 2024', '2023-01-15', '01.02.2023', '31/12/2023', '12/31/2023', '1999', '2020/21',
    // two numbers by shape, year-like groups, a date among the groups, single digits, a dashed tail after a whole number
    '555 0101 555 0102', '030 1234 567 030 1234 568', '2023 2024 2025', '2023 2024', '12.12.2012 345', '1-2-3-4-5-6',
    '+49 30 123456 - 78', '+49 30 123456 – 78', '+49 30 123456–78', '+49 30 123456 — 78', '+1 555 010 0199 extra 12', '+1 555 010 0199 -ext 12x']
    .forEach((x) => eq(t(x), null, JSON.stringify(x)));
  eq(PCV.util.telLinks('+44 20 7946 0958', 'Fax 5550102', '', null), [{ text: '+44 20 7946 0958', link: 'tel:+442079460958' }], 'telLinks: one per field that is one number');
});

test('phoneWarnings: a phone field that is not one number gets a note on the field (only the fields the layout prints)', () => {
  const M = PCV.model, m = M.sample('all');
  eq(M.phoneWarnings(m), [], 'the sample: none');
  m.basics.phone = 'Tel 5550101 / Fax 5550102';
  m.basics.contactAddress.phone = '2020-2023';
  const sup = m.work.find((w) => w.supervisor);
  sup.supervisor.phone = '+44 20 7946 0789 or +44 7700 900456';
  const at = (layout) => { m.meta.polyglotcv.layout = layout; return M.phoneWarnings(m).map((w) => w.path); };
  eq(at('default'), ['basics.phone']);
  eq(at('jp-rirekisho'), ['basics.phone', 'basics.contactAddress.phone']);
  eq(at('us-federal'), ['basics.phone', M.entryPath('work', sup, m.work.indexOf(sup)) + '.supervisor.phone']);
  assert(/one phone number/.test(M.phoneWarnings(m)[0].message), M.phoneWarnings(m)[0].message);
});

test('hyphenation: words break where their language\'s patterns allow (loaded on first use, from the app\'s own files)', async () => {
  const H = PCV.hyphenation, show = (w, t) => { const p = H.points(w, t); return Array.from(w).map((c, i) => (p.includes(i) ? '-' : '') + c).join(''); };
  eq(await H.load('de-DE'), 'de'); eq(await H.load('en-US'), 'en-us'); eq(await H.load('en-GB'), 'en-gb'); eq(await H.load('ko'), null);
  eq(show('Projektleiter', 'de'), 'Pro-jekt-lei-ter'); eq(show('Lebensmittelhilfe', 'de'), 'Le-bens-mit-tel-hil-fe');
  eq(show('Administrator', 'en-us'), 'Ad-min-is-tra-tor'); eq(show('associate', 'en-us'), 'as-so-ciate', 'an exception word');
  eq(H.points('Projektleiter', 'ko'), null, 'no patterns: null (the caller falls back to its own rule)');
});
test('linkSpans: a style carrying links cuts its text where each link text stands whole', () => {
  const U = PCV.util;
  const st = { face: 'sans', size: 9 };
  const sty = U.telStyle(st, '+1 555 0100');
  eq(sty.links, [{ text: '+1 555 0100', link: 'tel:+15550100' }]);
  eq(st.links, undefined, 'the style itself is not changed');
  eq(U.telStyle(st, 'n/a', '').links, [], 'no dialable number: no links');
  eq(U.linkSpans(Object.assign({ text: 'Street 1  |  +1 555 0100  |  a@b.example' }, sty)).map((s) => [s.text, s.link || null, s.face, 'links' in s]),
    [['Street 1  |  ', null, 'sans', false], ['+1 555 0100', 'tel:+15550100', 'sans', false], ['  |  a@b.example', null, 'sans', false]]);
  eq(U.linkSpans(Object.assign({ text: '‎+1 555 0100' }, sty)).map((s) => [s.text, s.link || null]), [['‎', null], ['+1 555 0100', 'tel:+15550100']]);
  eq(U.linkSpans(Object.assign({ text: '0+1 555 01001' }, sty)).map((s) => s.text), ['0+1 555 01001'], 'not inside a longer number');
  eq(U.linkSpans(Object.assign({ text: '+1 555 0100 | +1 555 0100' }, sty)).map((s) => s.link || null), [null], 'the number twice in the line: which one is the field’s is not known, no link');
  eq(U.linkSpans(Object.assign({ text: 'x' }, st)), [Object.assign({ text: 'x' }, st)], 'no links: the span as it is');
  const two = U.telStyle(st, '+1 555 0100', '+44 20 7946 0958');
  eq(U.linkSpans(Object.assign({ text: '+44 20 7946 0958 · +1 555 0100' }, two)).map((s) => s.link || null), ['tel:+442079460958', null, 'tel:+15550100'], 'in the order they stand');
});

test('Markdown and hResume link the phone number as a tel: URI; the text stays as written', () => {
  const m = PCV.model.sample('en');
  m.basics.phone = '+1 (555) 010-0199 ext. 7';
  for (const layout of ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard']) {
    const md = PCV.markdown.build(m, { layout, embed: false }).text;
    assert(md.includes('[+1 (555) 010-0199 ext. 7](tel:+15550100199;ext=7)'), layout + ': ' + md.split('\n').filter((l) => /555/.test(l)).join(' / '));
  }
  m.basics.phone = 'on request';
  const md = PCV.markdown.build(m, { layout: 'default', embed: false }).text;
  assert(md.includes('on request') && !/\(tel:/.test(md), 'no dialable number: plain text');
  const sup = PCV.model.sample('en');
  sup.work[0].supervisor = { name: 'Pat Example', phone: '+1 555 010 0123' };
  assert(PCV.markdown.build(sup, { layout: 'us-federal', embed: false }).text.includes('Pat Example, [+1 555 010 0123](tel:+15550100123)'), 'a supervisor’s phone too');
  const alt = PCV.model.sample('ja');
  alt.basics.contactAddress = Object.assign({}, alt.basics.contactAddress, { phone: '03-1234-5678' });
  assert(PCV.markdown.build(alt, { layout: 'jp-rirekisho', embed: false }).text.includes('[03-1234-5678](tel:0312345678)'), 'the 連絡先 phone too');
  // only the phone field is linked: the same digits in free text, dates and web addresses stay as they are
  const free = PCV.model.sample('en');
  free.basics.phone = '+44 20 7946 2020';
  free.basics.summary = 'Worked 2020-2023; see https://x.example/2020-2023 and call 2020-2023.';
  free.work[0].highlights = ['2020-2023'];
  free.basics.url = 'https://x.example/2020-2023';
  for (const layout of ['default', 'us-federal', 'de-lebenslauf', 'jp-shokumu', 'jp-rirekisho', 'kr-standard']) {
    const md = PCV.markdown.build(free, { layout, embed: false }).text;
    eq(md.split('(tel:').length - 1, 1, layout + ': one tel: link, the phone field’s (tel:+442079462020): ' + md.split('\n').filter((l) => /tel:/.test(l)).join(' / '));
    assert(!/x\.example\/\[|example\/2020-2023\]/.test(md) && (!md.includes('x.example') || md.includes('<https://x.example/2020-2023>')), layout + ': web addresses untouched');
  }
  const two = PCV.model.sample('en');
  two.basics.phone = '+44 20 7946 0958 / +44 7700 900123';
  const twoMd = PCV.markdown.build(two, { layout: 'default', embed: false }).text;
  assert(twoMd.includes('+44 20 7946 0958 / +44 7700 900123') && !twoMd.includes('(tel:'), 'two numbers: printed as written, no link');
  two.basics.phone = '2020-2023';
  assert(!PCV.markdown.build(two, { layout: 'default', embed: false }).text.includes('(tel:'), 'a date in the phone field: no link');
  // hResume
  const h = PCV.model.sample('en');
  h.basics.phone = '＋１ ５５５ ０１０ ０１９９';
  const doc = new DOMParser().parseFromString(PCV.formats.hresume.export(h), 'text/html');
  const a = doc.querySelector('.p-tel');
  eq([a.localName, a.getAttribute('href'), a.textContent], ['a', 'tel:+15550100199', '＋１ ５５５ ０１０ ０１９９']);
  eq(PCV.formats.hresume.import(doc.documentElement.outerHTML).basics.phone, h.basics.phone, 'round trip');
  h.basics.phone = 'on request';
  const d2 = new DOMParser().parseFromString(PCV.formats.hresume.export(h), 'text/html');
  eq([d2.querySelector('.p-tel').localName, d2.querySelector('.p-tel').textContent], ['span', 'on request'], 'no dialable number: no link');
  eq(PCV.formats.hresume.import(d2.documentElement.outerHTML).basics.phone, 'on request');
  // tel: links come from phone fields only: a tel: address in a web address field links nowhere
  const u = PCV.model.sample('en');
  u.basics.url = 'tel:+15550100199'; u.basics.profiles = [{ network: 'Phone', url: 'tel:+15550100199' }]; u.basics.phone = '';
  for (const layout of ['default', 'us-federal', 'de-lebenslauf']) assert(!PCV.markdown.build(u, { layout, embed: false }).text.includes('(tel:') && !PCV.markdown.build(u, { layout, embed: false }).text.includes('<tel:'), layout + ': no tel: link from a URL field');
  assert(!/href="tel:/.test(PCV.formats.hresume.export(u)), 'hResume: no tel: link from a URL field');
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => {
  try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* first-visit welcome would cover the UI */ }
});
await page.goto('file://' + (process.env.PCV_PAGE || join(root, 'index.html')));
await page.waitForFunction(() => window.PCV && window.PCV.app);
await page.evaluate(() => window.PCV.markdown.ready); // (the Markdown file's data are compressed from then on)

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
