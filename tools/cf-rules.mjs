// Markdown for agents on Cloudflare: the zone's Transform Rules serve each page's Markdown version (written by
// tools/build-site.mjs) at the page's own URL when the request asks for it with `Accept: text/markdown`, and mark those
// URLs `Vary: Accept`. Configuration: tools/cf-rules.json. Wrangler cannot deploy zone rules, so the deploy job runs
// this script after `wrangler deploy`.
//
//   node tools/cf-rules.mjs plan [siteDir]     print the rules; with a token, also the merged phases and Cloudflare's
//                                              server-side validation (dry_run=true), changing nothing
//   node tools/cf-rules.mjs apply [siteDir]    write the rules (validated with dry_run=true first)
//   node tools/cf-rules.mjs verify [origin]    check the live site: HTML by default, Markdown for Accept: text/markdown,
//                                              Vary: Accept on both, separate ETags and revalidation per variant
//
// Environment: CLOUDFLARE_API_TOKEN (Zone → Transform Rules: Edit; Zone → Zone: Read to look the zone up by name, or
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
// - Free plan: 10 active Transform Rules; this adds one URL rewrite rule per page and one response header rule.
//   No regular expressions (not on Free): `contains` and `in {…}` only.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API = 'https://api.cloudflare.com/client/v4';
export const PHASES = { rewrite: 'http_request_transform', headers: 'http_response_headers_transform' };

export function loadConfig(file = join(dirname(fileURLToPath(import.meta.url)), 'cf-rules.json')) {
  const c = JSON.parse(readFileSync(file, 'utf8'));
  const host = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, path = /^\/[A-Za-z0-9._~/-]*$/;
  if (!host.test(c.host) || !host.test(c.zone) || !(c.host === c.zone || c.host.endsWith('.' + c.zone))) throw new Error('cf-rules.json: host must be in zone');
  if (!/^[a-z0-9-]+-$/.test(c.refPrefix || '')) throw new Error('cf-rules.json: refPrefix must look like "name-"');
  const pages = Object.entries(c.pages || {});
  if (!pages.length) throw new Error('cf-rules.json: no pages');
  for (const [p, md] of pages) if (!path.test(p) || !path.test(md) || !md.endsWith('.md') || p === md) throw new Error(`cf-rules.json: bad page ${p} → ${md}`);
  return c;
}

const str = (s) => JSON.stringify(s); // values are checked by loadConfig: no quotes or backslashes
const slug = (p) => p === '/' ? 'root' : p.replace(/^\/|\/$/g, '').replace(/[^A-Za-z0-9]+/g, '-');

/** The rules this repository owns, per phase (stable `ref`s, so rule ids survive updates). */
export function buildRules(c) {
  const pages = Object.entries(c.pages);
  const accept = 'any(lower(http.request.headers["accept"][*])[*] contains "text/markdown")';
  const rewrite = pages.map(([p, md]) => ({
    ref: `${c.refPrefix}rewrite-${slug(p)}`,
    description: `${c.refPrefix.slice(0, -1)}: ${c.host}${p} -> ${md} for Accept: text/markdown (Markdown for agents; managed by tools/cf-rules.mjs in the polyglot-cv repository)`,
    expression: `(http.host eq ${str(c.host)} and http.request.uri.path eq ${str(p)} and http.request.method in {"GET" "HEAD"} and ${accept})`,
    action: 'rewrite',
    action_parameters: { uri: { path: { value: md } } },
    enabled: true,
  }));
  const headers = [{
    ref: `${c.refPrefix}vary-accept`,
    description: `${c.refPrefix.slice(0, -1)}: Vary: Accept on the pages of ${c.host} that also answer in Markdown (managed by tools/cf-rules.mjs in the polyglot-cv repository)`,
    expression: `(http.host eq ${str(c.host)} and raw.http.request.uri.path in {${pages.map(([p]) => str(p)).join(' ')}})`,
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

/** Checks the configured pages against a built site: every HTML page in the sitemap has its Markdown file. */
export function checkSite(c, siteDir) {
  const xml = readFileSync(join(siteDir, 'sitemap.xml'), 'utf8');
  const paths = [...xml.matchAll(/<loc>https:\/\/([^/<]+)(\/[^<]*)<\/loc>/g)].map((m) => {
    if (m[1] !== c.host) throw new Error(`sitemap URL on ${m[1]}, rules are for ${c.host}`);
    return m[2];
  });
  const html = paths.filter((p) => /(?:\/|\.html?)$/.test(p));
  const missing = html.filter((p) => !c.pages[p]);
  if (missing.length) throw new Error('sitemap pages without a Markdown rule in tools/cf-rules.json: ' + missing.join(' '));
  for (const [p, md] of Object.entries(c.pages)) {
    if (!html.includes(p)) throw new Error(`tools/cf-rules.json page ${p} is not an HTML page of the sitemap`);
    if (!existsSync(join(siteDir, md))) throw new Error(`the site has no ${md} for ${p}`);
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
const why = (r) => `HTTP ${r.status}: ${r.json && r.json.errors ? r.json.errors.map((e) => `[${e.code}] ${e.message}`).join('; ') : 'no JSON body'}`;

export async function zoneId(api, c, env = process.env) {
  if (env.CLOUDFLARE_ZONE_ID) return env.CLOUDFLARE_ZONE_ID;
  const r = await api('GET', `/zones?name=${encodeURIComponent(c.zone)}`);
  const z = r.ok && r.json.result && r.json.result.find((x) => x.name === c.zone);
  if (!z) throw new Error(`cannot look up the zone ${c.zone} (${why(r)}): give the token Zone → Zone: Read, or set the CLOUDFLARE_ZONE_ID secret`);
  return z.id;
}

/** Reads, merges and (unless dryRun) writes both phases. Returns what it did, per phase. */
export async function apply(api, c, { dryRun = false, log = console.log, env = process.env } = {}) {
  const zone = await zoneId(api, c, env), ours = buildRules(c), report = {};
  // read both phases before writing either, so a permission problem changes nothing
  const current = {};
  for (const phase of Object.keys(ours)) {
    const r = await api('GET', `/zones/${zone}/rulesets/phases/${phase}/entrypoint`);
    if (r.status === 404) current[phase] = null;
    else if (r.ok && r.json.result) current[phase] = r.json.result.rules || [];
    else throw new Error(`cannot read the ${phase} rules (${why(r)}): the token needs Zone → Transform Rules: Edit`);
  }
  // validate both phases before writing either: Cloudflare checks the whole list (expressions, fields, plan limits)
  for (const phase of Object.keys(ours)) {
    const existing = current[phase] || [];
    const rules = mergeRules(existing, ours[phase], c.refPrefix);
    const foreign = existing.filter((r) => !isOurs(r, c.refPrefix));
    log(`${phase}: ${current[phase] ? existing.length + ' rules' : 'no entry point yet'}, ${foreign.length} of them not ours (kept); ${dryRun ? 'would write' : 'writing'} ${rules.length}`);
    const check = await api('PUT', `/zones/${zone}/rulesets/phases/${phase}/entrypoint?dry_run=true`, { rules });
    if (!check.ok) throw new Error(`Cloudflare rejected the ${phase} rules (dry run, nothing changed): ${why(check)}`);
    report[phase] = { existing: existing.length, foreign, rules };
  }
  if (dryRun) return report;
  for (const [phase, { foreign, rules }] of Object.entries(report)) {
    const put = await api('PUT', `/zones/${zone}/rulesets/phases/${phase}/entrypoint`, { rules });
    if (!put.ok) throw new Error(`writing the ${phase} rules failed: ${why(put)}`);
    const back = (put.json.result && put.json.result.rules) || [];
    const lost = foreign.filter((f) => !back.some((b) => (f.id && b.id === f.id) || (f.ref && b.ref === f.ref)));
    const mine = ours[phase].filter((o) => !back.some((b) => b.ref === o.ref && b.expression === o.expression));
    if (lost.length || mine.length) throw new Error(`${phase}: after writing, ${lost.length} other rule(s) and ${mine.length} of ours are missing`);
    log(`${phase}: written (ruleset ${put.json.result.id} version ${put.json.result.version})`);
  }
  return report;
}

/** Live checks of the negotiated pages (fetchImpl injectable for tests). Throws with every failure listed. */
export async function verify(origin, c, { fetchImpl = fetch, tries = 12, wait = 10000, log = console.log } = {}) {
  let last;
  for (let i = 1; i <= tries; i++) {
    const fails = [];
    try { for (const [p, md] of Object.entries(c.pages)) fails.push(...await verifyPage(origin, p, md, fetchImpl, log)); }
    catch (e) { fails.push(e.message); }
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
  // separate validators: a cached copy of one variant never revalidates as the other
  expect(html.etag && mdr.etag && html.etag !== mdr.etag, `ETags must differ per variant (${html.etag} / ${mdr.etag})`);
  if (html.etag && mdr.etag && html.etag !== mdr.etag) {
    const md304 = await get('text/markdown', { 'if-none-match': mdr.etag }), html304 = await get(BROWSER, { 'if-none-match': html.etag });
    const cross = await get('text/markdown', { 'if-none-match': html.etag });
    expect(md304.status === 304 && md304.vary.includes('accept'), `Markdown revalidation → ${md304.status} (want 304 with Vary: Accept)`);
    expect(html304.status === 304 && html304.vary.includes('accept'), `HTML revalidation → ${html304.status} (want 304 with Vary: Accept)`);
    expect(cross.status === 200 && /^text\/markdown/.test(cross.type), `the HTML ETag revalidated a Markdown request → ${cross.status} (want 200 Markdown)`);
  }
  if (!fails.length) log(`ok   ${p}: HTML (${html.etag}) and Markdown (${mdr.etag}), both Vary: Accept, 304s per variant`);
  return fails;
}

/* CLI */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, arg] = process.argv.slice(2);
  const c = loadConfig();
  try {
    if (cmd === 'verify') await verify((arg || `https://${c.host}`).replace(/\/$/, ''), c);
    else if (cmd === 'plan' || cmd === 'apply') {
      if (arg) console.log(`site ${arg}: HTML pages ${checkSite(c, arg).join(' ')} all have their Markdown`);
      const token = process.env.CLOUDFLARE_API_TOKEN;
      if (!token) {
        if (cmd === 'apply') throw new Error('CLOUDFLARE_API_TOKEN is not set');
        console.log('no CLOUDFLARE_API_TOKEN: the rules this repository owns (merged into the zone\'s phases on apply):');
        console.log(JSON.stringify(buildRules(c), null, 2));
      } else {
        const report = await apply(client(token), c, { dryRun: cmd === 'plan' });
        if (cmd === 'plan') console.log(JSON.stringify(report, null, 2));
        console.log(cmd === 'plan' ? 'plan: Cloudflare accepted the rules (dry run); nothing changed' : 'rules applied');
      }
    } else { console.error('usage: node tools/cf-rules.mjs plan|apply [siteDir] | verify [origin]'); process.exit(2); }
  } catch (e) { console.error('FAIL ' + e.message); process.exit(1); }
}
