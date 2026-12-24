// Markdown for agents on Cloudflare: the zone's Transform Rules serve each page's Markdown version (written by
// tools/build-site.mjs) at the page's own URL when the request asks for it with `Accept: text/markdown`, and mark those
// URLs `Vary: Accept`. Configuration: tools/cf-rules.json. Wrangler cannot deploy zone rules, so the deploy job runs
// this script after `wrangler deploy`.
//
//   node tools/cf-rules.mjs plan [siteDir]     print the rules; with a token, also the merged phases and Cloudflare's
//                                              server-side validation (dry_run=true), changing nothing
//   node tools/cf-rules.mjs apply [siteDir]    write the rules (validated with dry_run=true first)
//   node tools/cf-rules.mjs remove             rollback: delete only this repository's rules (others stay)
//   node tools/cf-rules.mjs verify [origin]    check the live site: HTML by default, Markdown for Accept: text/markdown,
//                                              Vary: Accept on both, separate ETags and revalidation per variant
//   node tools/cf-rules.mjs pages siteDir      print the pages list for tools/cf-rules.json from a built site's sitemap
//
// Environment: CLOUDFLARE_API_TOKEN (Zone → Transform Rules: Edit and Account → Account Rulesets: Read, per Cloudflare's
// docs; Zone → Zone: Read to look the zone up by name, or
// set CLOUDFLARE_ZONE_ID instead). With siteDir, the configured pages are checked against the built site first.
//
// Other sites share the zone, so the script never touches their rules: it reads each phase's entry point ruleset,
// keeps every rule that is not ours (ours: `ref` starting with refPrefix), puts ours where they were (or last) and
// writes the whole list back. PUT replaces the list, so an unreadable phase fails the run instead of being guessed.
//
// Where the rules sit in Cloudflare's order (developers.cloudflare.com, rules/transform and workers/static-assets):
// - URL rewrite rules (phase http_request_transform) run before Snippets, Workers and the cache, so the Worker's
//   static assets see /index.md and serve that file: its own Content-Type (from site/_headers), its own ETag (a hash of
//   the file) and its own cache entry. HTML and Markdown never share a cache entry anywhere on Cloudflare.
// - Response header transform rules (http_response_headers_transform) run last, after caching decisions, so `Vary`
//   reaches browsers and other caches (and 304 responses) without changing how Cloudflare caches. The match uses
//   raw.http.request.uri.path (the path before the rewrite), so it covers both variants of a page and nothing else.
// - Free plan: 10 active Transform Rules, shared with the zone's other sites; this adds two, whatever the number of
//   pages: one URL rewrite rule (a dynamic rewrite: `concat(http.request.uri.path, "index.md")`, the page's own path +
//   index.md; concat() is available on every plan, developers.cloudflare.com ruleset-engine/rules-language/functions)
//   matched by an exact set of paths (`in {…}`, the HTML pages of the sitemap, every one ending in "/"), and one
//   response header rule. No regular expressions (not on Free): `contains` and `in {…}` only.
import { readFileSync, existsSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API = 'https://api.cloudflare.com/client/v4';
export const PHASES = { rewrite: 'http_request_transform', headers: 'http_response_headers_transform' };

export function loadConfig(file = join(dirname(fileURLToPath(import.meta.url)), 'cf-rules.json')) {
  const c = JSON.parse(readFileSync(file, 'utf8'));
  const host = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, path = /^\/[A-Za-z0-9._~/-]*$/;
  if (!host.test(c.host) || !host.test(c.zone) || !(c.host === c.zone || c.host.endsWith('.' + c.zone))) throw new Error('cf-rules.json: host must be in zone');
  if (!/^[a-z0-9-]+-$/.test(c.refPrefix || '')) throw new Error('cf-rules.json: refPrefix must look like "name-"');
  if (!Array.isArray(c.pages) || !c.pages.length) throw new Error('cf-rules.json: no pages');
  // each page's Markdown is <path>index.md (the dynamic rewrite), so every page is a directory path
  for (const p of c.pages) if (typeof p !== 'string' || !path.test(p) || !p.endsWith('/') || p.includes('//')) throw new Error(`cf-rules.json: bad page ${p} (want a path ending in "/")`);
  if (new Set(c.pages).size !== c.pages.length) throw new Error('cf-rules.json: a page is listed twice');
  return c;
}
/** The Markdown version of a page: written by tools/build-site.mjs, served for it by the rewrite. */
export const mdOf = (p) => p + 'index.md';

const str = (s) => JSON.stringify(s); // values are checked by loadConfig: no quotes or backslashes

/** The rules this repository owns, per phase (stable `ref`s, so rule ids survive updates): one of each. */
export function buildRules(c) {
  const set = `{${c.pages.map(str).join(' ')}}`;
  const accept = 'any(lower(http.request.headers["accept"][*])[*] contains "text/markdown")';
  const rewrite = [{
    ref: `${c.refPrefix}rewrite`,
    description: `${c.refPrefix.slice(0, -1)}: ${c.host}<page> -> <page>index.md for Accept: text/markdown, on the ${c.pages.length} pages listed (Markdown for agents; managed by tools/cf-rules.mjs in the polyglot-cv repository)`,
    expression: `(http.host eq ${str(c.host)} and http.request.uri.path in ${set} and http.request.method in {"GET" "HEAD"} and ${accept})`,
    action: 'rewrite',
    action_parameters: { uri: { path: { expression: 'concat(http.request.uri.path, "index.md")' } } },
    enabled: true,
  }];
  const headers = [{
    ref: `${c.refPrefix}vary-accept`,
    description: `${c.refPrefix.slice(0, -1)}: Vary: Accept on the pages of ${c.host} that also answer in Markdown (managed by tools/cf-rules.mjs in the polyglot-cv repository)`,
    expression: `(http.host eq ${str(c.host)} and raw.http.request.uri.path in ${set})`,
    action: 'rewrite',
    // add, not set: a Vary the response already has (Accept-Encoding) stays
    action_parameters: { headers: { Vary: { operation: 'add', value: 'Accept' } } },
    enabled: true,
  }];
  return { [PHASES.rewrite]: rewrite, [PHASES.headers]: headers };
}

export const isOurs = (rule, prefix) => typeof rule.ref === 'string' && rule.ref.startsWith(prefix);

/** Rule fields the API sets itself; everything else of a foreign rule is sent back as it came. */
const READ_ONLY = ['version', 'last_updated'];
const writable = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !READ_ONLY.includes(k)));

/** existing: the phase's rules as read (or [] when the phase has no entry point). Ours replace ours in place. */
export function mergeRules(existing, ours, prefix) {
  const out = [];
  let placed = false;
  for (const r of existing) {
    if (!isOurs(r, prefix)) { out.push(writable(r)); continue; }
    if (!placed) {
      // keep the ids of rules that already exist, so they are updated rather than recreated
      const ids = new Map(existing.filter((x) => isOurs(x, prefix)).map((x) => [x.ref, x.id]));
      out.push(...ours.map((o) => (ids.get(o.ref) ? { id: ids.get(o.ref), ...o } : o)));
      placed = true;
    }
  }
  if (!placed) out.push(...ours);
  const refs = out.map((r) => r.ref).filter(Boolean);
  if (new Set(refs).size !== refs.length) throw new Error('duplicate rule refs after the merge: ' + refs.join(', '));
  return out;
}

/** The HTML pages of a built site's sitemap (the list tools/cf-rules.json must hold, in the sitemap's order). */
export function sitemapPages(c, siteDir) {
  const xml = readFileSync(join(siteDir, 'sitemap.xml'), 'utf8');
  const paths = [...xml.matchAll(/<loc>https:\/\/([^/<]+)(\/[^<]*)<\/loc>/g)].map((m) => {
    if (m[1] !== c.host) throw new Error(`sitemap URL on ${m[1]}, rules are for ${c.host}`);
    return m[2];
  });
  return paths.filter((p) => /(?:\/|\.html?)$/.test(p));
}
/** Checks the configured pages against a built site: exactly the HTML pages of its sitemap, each with its Markdown file. */
export function checkSite(c, siteDir) {
  const html = sitemapPages(c, siteDir);
  const missing = html.filter((p) => !c.pages.includes(p));
  if (missing.length) throw new Error('sitemap pages missing from the pages of tools/cf-rules.json: ' + missing.join(' ') + ` (the list for it: node tools/cf-rules.mjs pages ${siteDir})`);
  for (const p of c.pages) {
    if (!html.includes(p)) throw new Error(`tools/cf-rules.json page ${p} is not an HTML page of the sitemap`);
    if (!existsSync(join(siteDir, mdOf(p)))) throw new Error(`the site has no ${mdOf(p)} for ${p}`);
  }
  return html;
}

/** A small Cloudflare API client; fetchImpl is injectable for tests. */
export function client(token, fetchImpl = fetch) {
  return async function api(method, path, body) {
    const res = await fetchImpl(API + path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch (e) { /* not JSON */ }
    return { status: res.status, ok: res.ok && !!json && json.success !== false, json };
  };
}
// What the token most likely lacks, by the call that failed (Cloudflare's docs for Transform Rules via the API:
// Transform Rules: Edit and Account Rulesets: Read; the zone lookup by name: Zone: Read).
const PERMS = {
  zone: 'Zone → Zone: Read (or set the CLOUDFLARE_ZONE_ID secret instead)',
  rules: 'Zone → Transform Rules: Edit and Account → Account Rulesets: Read',
};
const why = (r, need) => `HTTP ${r.status}: ${r.json && r.json.errors && r.json.errors.length ? r.json.errors.map((e) => `[${e.code}] ${e.message}`).join('; ') : 'no error details'}` +
  (need && (r.status === 401 || r.status === 403 || (r.json && (r.json.errors || []).some((e) => [9109, 10000].includes(e.code)))) ? ` — the API token most likely lacks ${PERMS[need]}` : '');

export async function zoneId(api, c, env = process.env) {
  if (env.CLOUDFLARE_ZONE_ID) return env.CLOUDFLARE_ZONE_ID;
  const r = await api('GET', `/zones?name=${encodeURIComponent(c.zone)}`);
  const z = r.ok && r.json.result && r.json.result.find((x) => x.name === c.zone);
  if (!z) throw new Error(`cannot look up the zone ${c.zone} (${why(r, 'zone')}${r.ok ? ` — the token sees no zone named ${c.zone}; it needs ${PERMS.zone}` : ''})`);
  return z.id;
}

const entry = (zone, phase) => `/zones/${zone}/rulesets/phases/${phase}/entrypoint`;
/** Reads every phase before anything is written, so a permission problem changes nothing (null: no entry point). */
async function readPhases(api, zone, phases) {
  const current = {};
  for (const phase of phases) {
    const r = await api('GET', entry(zone, phase));
    if (r.status === 404) current[phase] = null;
    else if (r.ok && r.json.result) current[phase] = r.json.result.rules || [];
    else throw new Error(`cannot read the ${phase} rules (${why(r, 'rules')})`);
  }
  return current;
}
/** Cloudflare validates the whole list (expressions, fields, plan limits) without publishing it. A dry run answers
 *  200 with `result: null` (or 204); anything else would mean the request was not treated as a dry run. */
async function dryRun(api, zone, phase, rules) {
  const r = await api('PUT', entry(zone, phase) + '?dry_run=true', { rules });
  if (r.status === 204) return;
  if (!r.ok) throw new Error(`Cloudflare rejected the ${phase} rules (dry run, nothing changed): ${why(r, 'rules')}`);
  if (!r.json || r.json.result !== null) throw new Error(`the ${phase} dry run answered with a ruleset instead of result: null — Cloudflare may not have treated it as a dry run; check the zone's rules`);
}
/** Writes one phase and checks that every other rule survived and ours are exactly as wanted. */
async function write(api, zone, phase, rules, foreign, ours, log) {
  const put = await api('PUT', entry(zone, phase), { rules });
  if (!put.ok) throw new Error(`writing the ${phase} rules failed: ${why(put, 'rules')}`);
  const back = (put.json.result && put.json.result.rules) || [];
  const lost = foreign.filter((f) => !back.some((b) => (f.id && b.id === f.id) || (f.ref && b.ref === f.ref)));
  const mine = back.filter((b) => isOurs(b, ours.prefix)).map((b) => b.ref + ' ' + b.expression).sort();
  const want = ours.rules.map((o) => o.ref + ' ' + o.expression).sort();
  if (lost.length || JSON.stringify(mine) !== JSON.stringify(want)) throw new Error(`${phase}: after writing, ${lost.length} other rule(s) missing; ours ${JSON.stringify(mine)}, wanted ${JSON.stringify(want)}`);
  log(`${phase}: written (ruleset ${put.json.result.id} version ${put.json.result.version}, ${back.length} rules)`);
}

/** Phases in the order they are written. Vary first: if writing stops halfway, a page may lack its Markdown
 *  (harmless) but is never served as Markdown without Vary: Accept. remove goes the other way round. */
export const WRITE_ORDER = [PHASES.headers, PHASES.rewrite];

/** Reads, merges and (unless dryRun) writes both phases. Returns what it did, per phase. */
export async function apply(api, c, { dryRun: plan = false, log = console.log, env = process.env } = {}) {
  const zone = await zoneId(api, c, env), ours = buildRules(c), report = {};
  const current = await readPhases(api, zone, WRITE_ORDER);
  for (const phase of WRITE_ORDER) {
    const existing = current[phase] || [];
    const rules = mergeRules(existing, ours[phase], c.refPrefix);
    const foreign = existing.filter((r) => !isOurs(r, c.refPrefix));
    log(`${phase}: ${current[phase] ? existing.length + ' rules' : 'no entry point yet'}, ${foreign.length} of them not ours (kept); ${plan ? 'would write' : 'writing'} ${rules.length}`);
    await dryRun(api, zone, phase, rules);
    report[phase] = { existing: existing.length, foreign, rules };
  }
  if (plan) return report;
  for (const phase of WRITE_ORDER) await write(api, zone, phase, report[phase].rules, report[phase].foreign, { prefix: c.refPrefix, rules: ours[phase] }, log);
  return report;
}

/** Rollback: removes only our rules (rewrite first, then Vary); every other rule stays. */
export async function remove(api, c, { log = console.log, env = process.env } = {}) {
  const zone = await zoneId(api, c, env), order = [...WRITE_ORDER].reverse(), plan = {};
  const current = await readPhases(api, zone, order);
  for (const phase of order) {
    const existing = current[phase] || [];
    if (!existing.some((r) => isOurs(r, c.refPrefix))) { log(`${phase}: none of ours, nothing to do`); continue; }
    const rules = existing.filter((r) => !isOurs(r, c.refPrefix)).map(writable);
    log(`${phase}: removing ${existing.length - rules.length} of ours, keeping ${rules.length}`);
    await dryRun(api, zone, phase, rules);
    plan[phase] = { rules, foreign: existing.filter((r) => !isOurs(r, c.refPrefix)) };
  }
  for (const phase of order) if (plan[phase]) await write(api, zone, phase, plan[phase].rules, plan[phase].foreign, { prefix: c.refPrefix, rules: [] }, log);
  return plan;
}

/** Live checks of the negotiated pages (fetchImpl injectable for tests). Throws with every failure listed. */
export async function verify(origin, c, { fetchImpl = fetch, tries = 12, wait = 10000, log = console.log } = {}) {
  let last;
  for (let i = 1; i <= tries; i++) {
    const fails = [];
    // (a few pages at once; each page's lines and problems reported in the pages' order)
    const results = new Array(c.pages.length), queue = c.pages.map((p, k) => k);
    await Promise.all(Array.from({ length: Math.min(8, c.pages.length) }, async () => {
      while (queue.length) {
        const k = queue.shift(), lines = [];
        let f; try { f = await verifyPage(origin, c.pages[k], mdOf(c.pages[k]), fetchImpl, (l) => lines.push(l)); } catch (e) { f = [e.message]; }
        results[k] = { lines, fails: f };
      }
    }));
    for (const r of results) { r.lines.forEach((l) => log(l)); fails.push(...r.fails); }
    if (!fails.length) return;
    last = fails;
    if (i < tries) { log(`not yet (${fails.length} problem(s), try ${i}/${tries}): ${fails[0]}`); await new Promise((r) => setTimeout(r, wait)); }
  }
  throw new Error('live check failed:\n  ' + last.join('\n  '));
}

const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';
async function verifyPage(origin, p, md, fetchImpl, log) {
  const fails = [], u = origin + p;
  const get = async (accept, extra = {}, url = u) => {
    const r = await fetchImpl(url, { headers: { accept, 'cache-control': 'no-cache', ...extra }, redirect: 'manual' });
    return { status: r.status, type: r.headers.get('content-type') || '', vary: (r.headers.get('vary') || '').toLowerCase().split(/\s*,\s*/),
      etag: r.headers.get('etag'), cc: r.headers.get('cache-control') || '', body: r.status === 200 ? await r.text() : '' };
  };
  const expect = (ok, msg) => { if (!ok) fails.push(`${p}: ${msg}`); };
  const html = await get(BROWSER), mdr = await get('text/markdown'), any = await get('*/*'), file = await get('text/markdown', {}, origin + md);
  expect(html.status === 200 && /^text\/html/.test(html.type), `browser Accept → ${html.status} ${html.type} (want 200 text/html)`);
  expect(any.status === 200 && /^text\/html/.test(any.type), `Accept: */* → ${any.status} ${any.type} (want text/html: the service worker precaches with it)`);
  expect(mdr.status === 200 && /^text\/markdown/.test(mdr.type), `Accept: text/markdown → ${mdr.status} ${mdr.type} (want 200 text/markdown)`);
  expect(mdr.body.startsWith('# ') && mdr.body === file.body, `Accept: text/markdown body is not ${md}`);
  expect(html.vary.includes('accept') && any.vary.includes('accept'), `HTML response without Vary: Accept (${html.vary.join(', ')})`);
  expect(mdr.vary.includes('accept'), `Markdown response without Vary: Accept (${mdr.vary.join(', ')})`);
  expect(!/immutable/.test(html.cc + mdr.cc), `negotiated responses must not be immutable (${html.cc} / ${mdr.cc})`);
  // separate validators: a cached copy of one variant never revalidates as the other. A variant may have no ETag at all
  // (Cloudflare sends none for this site's HTML, before and after the rules): it then always comes back whole, which is safe.
  expect(html.etag || mdr.etag, 'neither variant has an ETag: Markdown revalidation would be lost');
  expect(!(html.etag && mdr.etag && html.etag === mdr.etag), `ETags must differ per variant (${html.etag} / ${mdr.etag})`);
  for (const [own, accept, want, other, otherAccept, otherWant] of [[html, BROWSER, /^text\/html/, mdr, 'text/markdown', /^text\/markdown/], [mdr, 'text/markdown', /^text\/markdown/, html, BROWSER, /^text\/html/]]) {
    if (!own.etag || own.etag === other.etag) continue;
    const name = want.source.includes('html') ? 'HTML' : 'Markdown', r304 = await get(accept, { 'if-none-match': own.etag }), cross = await get(otherAccept, { 'if-none-match': own.etag });
    expect(r304.status === 304 && r304.vary.includes('accept'), `${name} revalidation → ${r304.status} (want 304 with Vary: Accept)`);
    expect(cross.status === 200 && otherWant.test(cross.type), `the ${name} ETag revalidated the other variant → ${cross.status} ${cross.type} (want 200)`);
  }
  if (!fails.length) log(`ok   ${p}: HTML (ETag ${html.etag || 'none'}) and Markdown (ETag ${mdr.etag || 'none'}), both Vary: Accept, 304s per variant, none across`);
  return fails;
}

/* CLI */
/** In GitHub Actions: an annotation and a job summary line, so a failed (non-blocking) rules step is never silent. */
function report(ok, cmd, msg) {
  if (!process.env.GITHUB_ACTIONS) return;
  const line = (t) => t.replace(/\r?\n/g, ' ');
  if (!ok) console.log(`::error title=Zone rules (${cmd}) failed — the site is deployed, Markdown negotiation is not::${line(msg)}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, ok ? `- ✅ zone rules \`${cmd}\`: ${line(msg)}\n` : `- ❌ **zone rules \`${cmd}\` failed** (the site itself is deployed): ${line(msg)}\n`); } catch (e) { /* no summary */ }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    const c = loadConfig();
    const token = process.env.CLOUDFLARE_API_TOKEN;
    let done;
    if (cmd === 'pages') { // the pages list for tools/cf-rules.json, from a built site's sitemap
      if (!arg) throw new Error('usage: node tools/cf-rules.mjs pages <siteDir>');
      console.log(JSON.stringify(sitemapPages(c, arg), null, 2)); process.exit(0);
    }
    if (cmd === 'verify') { await verify((arg || `https://${c.host}`).replace(/\/$/, ''), c); done = 'live site negotiates HTML/Markdown with Vary: Accept'; }
    else if (cmd === 'plan' || cmd === 'apply' || cmd === 'remove') {
      if (arg && cmd !== 'remove') console.log(`site ${arg}: HTML pages ${checkSite(c, arg).join(' ')} all have their Markdown`);
      if (!token) {
        if (cmd !== 'plan') throw new Error('CLOUDFLARE_API_TOKEN is not set');
        console.log('no CLOUDFLARE_API_TOKEN: the rules this repository owns (merged into the zone\'s phases on apply):');
        console.log(JSON.stringify(buildRules(c), null, 2));
        done = 'printed (no token)';
      } else if (cmd === 'remove') { await remove(client(token), c); done = 'our rules removed; other rules kept'; }
      else {
        const rep = await apply(client(token), c, { dryRun: cmd === 'plan' });
        if (cmd === 'plan') console.log(JSON.stringify(rep, null, 2));
        done = cmd === 'plan' ? 'Cloudflare accepted the rules (dry run); nothing changed' : 'rules applied';
      }
    } else { console.error('usage: node tools/cf-rules.mjs plan|apply [siteDir] | remove | verify [origin] | pages <siteDir>'); process.exit(2); }
    console.log(done); report(true, cmd, done);
  } catch (e) { console.error('FAIL ' + e.message); report(false, cmd, e.message); process.exit(1); }
}
