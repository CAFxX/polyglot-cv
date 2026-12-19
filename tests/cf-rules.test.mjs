// Offline tests of tools/cf-rules.mjs (the zone's Transform Rules for Markdown for agents): the generated rules and
// expressions, the merge that keeps every other site's rules, the API flow against a mocked Cloudflare API (missing
// entry point, errors, dry run), and the live check against a local server that behaves like the deployed site
// (and against broken ones it must reject). Usage: node tests/cf-rules.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, buildRules, mergeRules, apply, remove, verify, checkSite, mdOf, PHASES } from '../tools/cf-rules.mjs';
import { staticPaths, appLangs, pagePath } from '../tools/site-pages.mjs';

const cfg = loadConfig();
// The flow tests below use one page (/); the real configuration (more pages) is checked on its own first.
const c = { ...cfg, pages: ['/'] };
const quiet = () => {};

test('config: polyglotcv.atarimae.dev, every HTML page of the site (the app and every static page of every language)', () => {
  assert.equal(cfg.host, 'polyglotcv.atarimae.dev');
  assert.equal(cfg.zone, 'atarimae.dev');
  assert.deepEqual([...cfg.pages].sort(), [...appLangs().map((l) => pagePath(l, 'app')), ...staticPaths().map(([, , u]) => u)].sort());
  assert.ok(cfg.pages.includes('/ja/rirekisho/') && cfg.pages.includes('/europass-cv/') && cfg.pages.length >= 10);
  const r = buildRules(cfg);
  // the zone is on the Free plan (10 active Transform Rules, shared with the zone's other sites): two rules, however
  // many pages
  assert.equal(r[PHASES.rewrite].length, 1);
  assert.equal(r[PHASES.headers].length, 1);
  const set = '{' + cfg.pages.map((p) => JSON.stringify(p)).join(' ') + '}';
  assert.equal(r[PHASES.headers][0].expression, `(http.host eq "polyglotcv.atarimae.dev" and raw.http.request.uri.path in ${set})`);
  assert.equal(r[PHASES.rewrite][0].expression, `(http.host eq "polyglotcv.atarimae.dev" and http.request.uri.path in ${set} and http.request.method in {"GET" "HEAD"} and any(lower(http.request.headers["accept"][*])[*] contains "text/markdown"))`);
  // well within Cloudflare's 4 KB expression limit, with room for more pages
  for (const x of [...r[PHASES.rewrite], ...r[PHASES.headers]]) assert.ok(Buffer.byteLength(x.expression) < 2048);
});

test('rules: one dynamic rewrite, one Vary rule, all ours, expressions exact', () => {
  const r = buildRules(c);
  assert.deepEqual(Object.keys(r).sort(), [PHASES.rewrite, PHASES.headers].sort());
  const [rw] = r[PHASES.rewrite], [vary] = r[PHASES.headers];
  assert.equal(r[PHASES.rewrite].length, 1);
  assert.equal(rw.expression, '(http.host eq "polyglotcv.atarimae.dev" and http.request.uri.path in {"/"} and http.request.method in {"GET" "HEAD"} and any(lower(http.request.headers["accept"][*])[*] contains "text/markdown"))');
  // a dynamic rewrite: the page's own path + index.md (the file tools/build-site.mjs writes); concat() is on every plan
  assert.deepEqual(rw.action_parameters, { uri: { path: { expression: 'concat(http.request.uri.path, "index.md")' } } });
  assert.equal(mdOf('/'), '/index.md'); assert.equal(mdOf('/ja/rirekisho/'), '/ja/rirekisho/index.md');
  assert.equal(rw.action, 'rewrite');
  // the original path (raw), so both the HTML and the rewritten Markdown response get it, and nothing else
  assert.equal(vary.expression, '(http.host eq "polyglotcv.atarimae.dev" and raw.http.request.uri.path in {"/"})');
  assert.deepEqual(vary.action_parameters, { headers: { Vary: { operation: 'add', value: 'Accept' } } });
  for (const x of [rw, vary]) { assert.ok(x.ref.startsWith(c.refPrefix)); assert.ok(x.enabled); assert.ok(Buffer.byteLength(x.description) < 4096); }
  // no regular expressions (not on the Free plan)
  assert.ok(![rw, vary].some((x) => /\bmatches\b|~/.test(x.expression)));
});

test('rules: several pages are one set in each rule, never one rule per page', () => {
  const r = buildRules({ ...c, pages: ['/', '/docs/', '/de/docs/'] });
  assert.equal(r[PHASES.rewrite].length, 1);
  assert.match(r[PHASES.rewrite][0].expression, /http\.request\.uri\.path in \{"\/" "\/docs\/" "\/de\/docs\/"\} and/);
  assert.match(r[PHASES.headers][0].expression, /raw\.http\.request\.uri\.path in \{"\/" "\/docs\/" "\/de\/docs\/"\}\)$/);
});

test('config: rejects values that would break an expression or leave the zone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfr-'));
  const bad = (o) => { const f = join(dir, 'c.json'); writeFileSync(f, JSON.stringify({ ...c, ...o })); return () => loadConfig(f); };
  assert.throws(bad({ host: 'other.example.com' }), /zone/);
  assert.throws(bad({ pages: ['/" or true or "/'] }), /bad page/);
  assert.throws(bad({ pages: ['/about.html'] }), /bad page/); // its Markdown would not be <page>index.md
  assert.throws(bad({ pages: ['/docs'] }), /bad page/);
  assert.throws(bad({ pages: ['/', '/'] }), /twice/);
  assert.throws(bad({ pages: { '/': '/index.md' } }), /no pages/); // (the old per-page map)
  assert.throws(bad({ pages: [] }), /no pages/);
  assert.throws(bad({ refPrefix: '' }), /refPrefix/);
});

const foreign = [
  { id: 'a1', ref: 'a1', version: '3', last_updated: 'x', expression: 'http.host eq "blog.atarimae.dev"', action: 'rewrite', action_parameters: { uri: { path: { value: '/b' } } }, enabled: true },
  { id: 'b2', ref: 'other-site', version: '1', expression: 'true', action: 'rewrite', action_parameters: { headers: { 'X-Frame-Options': { operation: 'set', value: 'DENY' } } }, enabled: false, description: 'someone else' },
];

test('merge: the old per-page rewrite rules are replaced by the one rule, in their place; other rules stay', () => {
  const ours = buildRules(cfg)[PHASES.rewrite];
  const old = ['root', 'privacy', 'ats-friendly-resume', 'proof'].map((p, i) => ({ id: 'old' + i, ref: c.refPrefix + 'rewrite-' + p, version: '2', expression: 'old', action: 'rewrite', action_parameters: { uri: { path: { value: '/x.md' } } } }));
  const m = mergeRules([foreign[0], ...old, foreign[1]], ours, c.refPrefix);
  assert.deepEqual(m.map((r) => r.ref), ['a1', c.refPrefix + 'rewrite', 'other-site']);
  assert.equal(m[1].id, undefined); // a new rule (a new ref)
});

test('merge: keeps every other rule (order, fields), replaces ours in place, keeps our rule ids', () => {
  const ours = buildRules(c)[PHASES.rewrite];
  const old = { id: 'o1', ref: ours[0].ref, version: '7', expression: 'old', action: 'rewrite', action_parameters: {} };
  const stale = { id: 'o2', ref: c.refPrefix + 'rewrite-gone', expression: 'old', action: 'rewrite' };
  const m = mergeRules([foreign[0], old, stale, foreign[1]], ours, c.refPrefix);
  assert.deepEqual(m.map((r) => r.ref), ['a1', ours[0].ref, 'other-site']);
  assert.equal(m[1].id, 'o1'); assert.equal(m[1].expression, ours[0].expression); // updated, same id
  const { version, last_updated, ...a1 } = foreign[0];
  assert.deepEqual(m[0], a1); // sent back as read, without read-only fields
  assert.equal(m[2].enabled, false); assert.equal(m[2].description, 'someone else');
});

test('merge: an empty or missing phase gets just ours; a phase without ours gets ours last', () => {
  const ours = buildRules(c)[PHASES.headers];
  assert.deepEqual(mergeRules([], ours, c.refPrefix), ours);
  assert.deepEqual(mergeRules(foreign, ours, c.refPrefix).map((r) => r.ref), ['a1', 'other-site', ours[0].ref]);
  // a rule of someone else that merely mentions our name is not ours
  assert.equal(mergeRules([{ id: 'z', ref: 'x-' + c.refPrefix, expression: 'true', action: 'rewrite' }], ours, c.refPrefix).length, 2);
});

/** A mock of the Cloudflare API; records every call. */
function mockApi({ phases = {}, zones = [{ id: 'Z1', name: 'atarimae.dev' }], fail = {}, dryRunWrites = false } = {}) {
  const calls = [], store = JSON.parse(JSON.stringify(phases));
  const api = async (method, path, body) => {
    calls.push({ method, path, body });
    const f = fail[`${method} ${path}`];
    if (f) return { status: f, ok: false, json: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } };
    if (method === 'GET' && path.startsWith('/zones?name=')) return { status: 200, ok: true, json: { success: true, result: zones } };
    const m = /^\/zones\/(\w+)\/rulesets\/phases\/(\w+)\/entrypoint(\?dry_run=true)?$/.exec(path);
    assert.ok(m, 'unexpected API path ' + path); assert.equal(m[1], 'Z1');
    if (method === 'GET') return store[m[2]] ? { status: 200, ok: true, json: { success: true, result: { id: 'R-' + m[2], rules: store[m[2]] } } } : { status: 404, ok: false, json: { success: false, errors: [{ code: 10003, message: 'not found' }] } };
    if (method === 'PUT') {
      for (const r of body.rules) assert.ok(!('version' in r) && !('last_updated' in r), 'read-only fields sent back');
      if (m[3] && !dryRunWrites) return { status: 200, ok: true, json: { success: true, result: null } };
      store[m[2]] = body.rules.map((r, i) => ({ id: r.id || 'new' + i, version: '1', ...r }));
      return { status: 200, ok: true, json: { success: true, result: { id: 'R-' + m[2], version: '2', rules: store[m[2]] } } };
    }
    throw new Error('unexpected ' + method);
  };
  return { api, calls, store };
}

test('apply: missing entry points are created; other rules survive; dry run before every write', async () => {
  const { api, calls, store } = mockApi({ phases: { [PHASES.rewrite]: foreign } });
  await apply(api, c, { log: quiet, env: {} });
  assert.deepEqual(store[PHASES.rewrite].map((r) => r.ref), ['a1', 'other-site', c.refPrefix + 'rewrite']);
  assert.deepEqual(store[PHASES.headers].map((r) => r.ref), [c.refPrefix + 'vary-accept']);
  const puts = calls.filter((x) => x.method === 'PUT').map((x) => x.path.replace(/.*phases\//, ''));
  // Vary is written before the rewrite: a half-done run never serves Markdown without Vary: Accept
  assert.deepEqual(puts, [`${PHASES.headers}/entrypoint?dry_run=true`, `${PHASES.rewrite}/entrypoint?dry_run=true`, `${PHASES.headers}/entrypoint`, `${PHASES.rewrite}/entrypoint`]);
  // idempotent: a second run keeps the same rules and ids
  const before = JSON.stringify(store);
  await apply(api, c, { log: quiet, env: {} });
  assert.equal(JSON.stringify(store), before);
});

test('apply: dry run writes nothing', async () => {
  const { api, calls, store } = mockApi({ phases: { [PHASES.rewrite]: foreign } });
  const rep = await apply(api, c, { dryRun: true, log: quiet, env: {} });
  assert.ok(calls.filter((x) => x.method === 'PUT').every((x) => x.path.endsWith('?dry_run=true')));
  assert.equal(store[PHASES.headers], undefined);
  assert.equal(rep[PHASES.rewrite].rules.length, 3);
});

test('apply: API errors fail loudly and change nothing', async () => {
  const z = '/zones/Z1/rulesets/phases/';
  for (const fail of [{ [`GET ${z}${PHASES.headers}/entrypoint`]: 403 }, { [`PUT ${z}${PHASES.headers}/entrypoint?dry_run=true`]: 400 }]) {
    const { api, calls } = mockApi({ phases: { [PHASES.rewrite]: foreign }, fail });
    await assert.rejects(apply(api, c, { log: quiet, env: {} }), /Authentication error/);
    assert.ok(!calls.some((x) => x.method === 'PUT' && !x.path.endsWith('?dry_run=true')), 'nothing written');
  }
  const { api } = mockApi({ zones: [] });
  await assert.rejects(apply(api, c, { log: quiet, env: {} }), /CLOUDFLARE_ZONE_ID/);
  const { api: api2, calls } = mockApi({ zones: [] });
  await apply(api2, c, { log: quiet, env: { CLOUDFLARE_ZONE_ID: 'Z1' } });
  assert.ok(!calls.some((x) => x.path.startsWith('/zones?')));
});

test('apply: a 403 names the permission the token most likely lacks', async () => {
  const { api } = mockApi({ fail: { [`GET /zones/Z1/rulesets/phases/${PHASES.headers}/entrypoint`]: 403 } });
  await assert.rejects(apply(api, c, { log: quiet, env: {} }), /Transform Rules: Edit and Account → Account Rulesets: Read/);
  const { api: api2 } = mockApi({ fail: { 'GET /zones?name=atarimae.dev': 403 } });
  await assert.rejects(apply(api2, c, { log: quiet, env: {} }), /Zone → Zone: Read/);
});

test('plan: a dry run that answers with a ruleset (not result: null) fails, and nothing else is sent', async () => {
  const { api, calls } = mockApi({ phases: { [PHASES.rewrite]: foreign }, dryRunWrites: true });
  await assert.rejects(apply(api, c, { dryRun: true, log: quiet, env: {} }), /result: null/);
  assert.equal(calls.filter((x) => x.method === 'PUT').length, 1);
});

test('remove: takes out only our rules, rewrite first, and keeps every other rule', async () => {
  const { api, calls, store } = mockApi({ phases: { [PHASES.rewrite]: foreign } });
  await apply(api, c, { log: quiet, env: {} });
  calls.length = 0;
  await remove(api, c, { log: quiet, env: {} });
  assert.deepEqual(store[PHASES.rewrite].map((r) => r.ref), ['a1', 'other-site']);
  assert.equal(store[PHASES.rewrite][1].description, 'someone else');
  assert.deepEqual(store[PHASES.headers], []);
  const puts = calls.filter((x) => x.method === 'PUT' && !x.path.includes('dry_run')).map((x) => x.path.replace(/.*phases\/|\/entrypoint/g, ''));
  assert.deepEqual(puts, [PHASES.rewrite, PHASES.headers]);
  calls.length = 0;
  await remove(api, c, { log: quiet, env: {} }); // nothing of ours left: no writes
  assert.ok(!calls.some((x) => x.method === 'PUT'));
});

test('apply: a write that loses another rule fails', async () => {
  const { api } = mockApi({ phases: { [PHASES.rewrite]: foreign } });
  const lossy = async (m, p, b) => (m === 'PUT' && !p.includes('dry_run') ? api(m, p, { rules: b.rules.filter((r) => r.ref !== 'a1') }) : api(m, p, b));
  await assert.rejects(apply(lossy, c, { log: quiet, env: {} }), /1 other rule\(s\)/);
});

test('checkSite: the pages are exactly the sitemap HTML pages, each with its .md', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfs-'));
  const sm = (paths) => writeFileSync(join(dir, 'sitemap.xml'), `<urlset>${paths.map((p) => `<url><loc>https://${c.host}${p}</loc></url>`).join('')}</urlset>`);
  sm(['/', '/llms.txt', '/AGENTS.md']);
  assert.throws(() => checkSite(c, dir), /no \/index\.md/);
  writeFileSync(join(dir, 'index.md'), '# x\n');
  assert.deepEqual(checkSite(c, dir), ['/']);
  sm(['/', '/about.html']);
  assert.throws(() => checkSite(c, dir), /missing from the pages.*\/about\.html/);
  sm(['/', '/ja/x/']);
  assert.throws(() => checkSite(c, dir), /missing from the pages.*\/ja\/x\//);
  sm([]);
  assert.throws(() => checkSite(c, dir), /page \/ is not an HTML page of the sitemap/);
});

/** A local stand-in for the deployed site; opts break one behaviour at a time. */
async function site(opts = {}) {
  const bodies = { '/index.html': '<!doctype html><title>Polyglot CV</title>', '/index.md': '# Polyglot CV\n' };
  const etag = (b) => `W/"${createHash('sha1').update(b).digest('hex').slice(0, 16)}"`;
  const srv = createServer((q, r) => {
    const md = /text\/markdown/i.test(q.headers.accept || '') && !opts.noRewrite;
    let p = q.url === '/' ? (md ? '/index.md' : '/index.html') : q.url;
    if (!bodies[p]) { r.writeHead(404); return r.end(); }
    const b = bodies[p], h = { 'content-type': p.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8', etag: opts.sameEtag ? 'W/"same"' : opts.noHtmlEtag && !p.endsWith('.md') ? undefined : opts.noEtag ? undefined : etag(b), 'cache-control': 'public, max-age=0, must-revalidate' };
    if (q.url === '/' && !(opts.noVaryOnMd && md)) h.vary = 'Accept-Encoding, Accept';
    else h.vary = 'Accept-Encoding';
    if (h.etag === undefined) delete h.etag;
    const tags = opts.crossEtag ? Object.values(bodies).map(etag) : [h.etag];
    if (q.headers['if-none-match'] && tags.includes(q.headers['if-none-match'])) { r.writeHead(304, h); return r.end(); }
    r.writeHead(200, h); r.end(b);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return { origin: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}

test('verify: passes against a correctly negotiating site', async () => {
  const s = await site();
  try { await verify(s.origin, c, { tries: 1, log: quiet }); } finally { s.close(); }
});

test('verify: passes when the HTML has no ETag (as Cloudflare serves this site\'s HTML)', async () => {
  const s = await site({ noHtmlEtag: true });
  try { await verify(s.origin, c, { tries: 1, log: quiet }); } finally { s.close(); }
});

for (const [opt, why] of [['noRewrite', /want 200 text\/markdown/], ['noVaryOnMd', /Markdown response without Vary/], ['sameEtag', /ETags must differ/], ['noEtag', /neither variant has an ETag/], ['crossEtag', /revalidated the other variant/]]) {
  test('verify: fails when ' + opt, async () => {
    const s = await site({ [opt]: true });
    try { await assert.rejects(verify(s.origin, c, { tries: 1, log: quiet }), why); } finally { s.close(); }
  });
}
