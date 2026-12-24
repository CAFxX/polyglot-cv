// Checks a built site (tools/build-site.mjs) before it is deployed: served over HTTP with every other host blocked,
// the app must build PDFs in many scripts and every layout without warnings, show its Preview (PDF.js, inlined in
// the page, in a worker), and must not try to contact any third-party server (fonts come only from its own mirror).
// Also the pages' metadata, link previews, analytics, privacy page and service worker (tests/site-meta.mjs). The
// analytics beacon (expected exactly when tools/build-site.mjs has a token) is answered by a stand-in, never fetched.
// Usage: node tests/site-check.mjs [siteDir]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { availableParallelism } from 'node:os';
import { checkPages, checkBrowser } from './site-meta.mjs';
import { BEACON_SRC } from '../tools/site-pages.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const dir = resolve(process.argv[2] || 'site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown' };
const served = new Set();
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  served.add(p);
  const f = join(dir, p);
  if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
const external = [], errors = [];
await ctx.route((u) => !u.href.startsWith(origin), (r) => {
  const u = r.request().url();
  if (u === BEACON_SRC) return r.fulfill({ contentType: 'text/javascript', body: '' }); // the deployed site's analytics (checked in site-meta)
  external.push(u); return r.abort();
});
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
// Discovery files: robots.txt, sitemap.xml and the AI catalog exist, parse, and are linked.
const disc = [];
{
  const d = (ok, msg) => disc.push([ok, msg]);
  const get = async (p) => (await ctx.request.get(origin + p)).text();
  const robots = await get('/robots.txt');
  d(/^User-agent: \*$/m.test(robots) && /^Allow: \/$/m.test(robots), 'robots.txt has "User-agent: *" and "Allow: /"');
  d(/^Content-Signal: (?:(?:search|ai-input|ai-train)=(?:yes|no)(?:, |$)){1,3}$/m.test(robots.replace(/\r/g, '')) && /ai-train=(yes|no)/.test(robots), 'robots.txt has a well-formed Content-Signal line');
  const sm = /^Sitemap: (https:\/\/\S+\/sitemap\.xml)$/m.exec(robots);
  d(!!sm, 'robots.txt names the sitemap: ' + (sm && sm[1]));
  const xml = await get('/sitemap.xml');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  d(/^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"(?: xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml")?>/.test(xml) && xml.trim().endsWith('</urlset>') && locs.length >= 6 && new Set(locs).size === locs.length, `sitemap.xml is a sitemaps.org urlset with ${locs.length} distinct URLs`);
  const bad = locs.filter((l) => { try { const u = new URL(l); return u.protocol !== 'https:' || (sm && u.origin !== new URL(sm[1]).origin) || (u.pathname !== '/' && !existsSync(join(dir, u.pathname))); } catch (e) { return true; } });
  d(bad.length === 0 && locs.some((l) => l.endsWith('/llms.txt')) && locs.some((l) => l.endsWith('/AGENTS.md')), 'every sitemap URL is https, on the site origin, and a file that exists' + (bad.length ? ': ' + bad.join(' ') : ''));
  // Markdown for agents: every HTML page of the sitemap has its .md (served at the page's URL for Accept: text/markdown
  // by the zone rules of tools/cf-rules.json), served as text/markdown, without long-lived caching
  const pages = locs.map((l) => new URL(l).pathname).filter((p) => /(?:\/|\.html?)$/.test(p));
  const mdOf = (p) => (p.endsWith('/') ? p + 'index' : p.replace(/\.html?$/, '')) + '.md';
  const hdrs = readFileSync(join(dir, '_headers'), 'utf8');
  const noMd = pages.filter((p) => { const f = join(dir, mdOf(p)); return !existsSync(f) || !/^# \S/.test(readFileSync(f, 'utf8')); });
  d(pages.includes('/') && noMd.length === 0, `every HTML page of the sitemap (${pages.join(' ')}) has its Markdown version` + (noMd.length ? '; missing: ' + noMd.join(' ') : ''));
  d(pages.every((p) => hdrs.includes(`\n${mdOf(p)}\n  Content-Type: text/markdown; charset=utf-8\n`)) && !/immutable[^/]*\.md/.test(hdrs), '_headers serves each page\'s .md as text/markdown (and does not make it immutable)');
  const rules = JSON.parse(readFileSync(new URL('../tools/cf-rules.json', import.meta.url), 'utf8'));
  d(JSON.stringify(rules.pages.slice().sort()) === JSON.stringify(pages.slice().sort()) && pages.every((p) => p.endsWith('/')), 'tools/cf-rules.json negotiates exactly the sitemap\'s HTML pages (each to <page>index.md)');
  let cat = null; try { cat = JSON.parse(await get('/.well-known/ai-catalog.json')); } catch (e) { /* reported below */ }
  d(!!cat && typeof cat.specVersion === 'string' && cat.host && cat.host.identifier && cat.host.displayName && Array.isArray(cat.entries) && cat.entries.length > 0, 'ai-catalog.json parses: specVersion, host, entries');
  d(!!cat && cat.entries.every((e) => /^urn:air:/.test(e.identifier) && e.type && (e.url || e.data) && Array.isArray(e.representativeQueries) && e.representativeQueries.length), 'every ai-catalog entry has an urn identifier, type, url and representativeQueries');
  d(!!cat && cat.entries.every((e) => !e.url || new URL(e.url).origin === new URL(sm ? sm[1] : origin).origin && existsSync(join(dir, new URL(e.url).pathname))), 'ai-catalog entry URLs resolve to files in the site');
  const ard = JSON.parse(await get('/.well-known/ard.json'));
  d(!!cat && JSON.stringify(ard.entries) === JSON.stringify(cat.entries), 'ard.json (kept for compatibility) carries the same entries');
  const hdr = readFileSync(join(dir, '_headers'), 'utf8');
  d(/\/\.well-known\/ai-catalog\.json\n  Content-Type: application\/json\n  Access-Control-Allow-Origin: \*/.test(hdr), '_headers serves ai-catalog.json as application/json with CORS *');
}
await page.goto(origin + '/'); await page.waitForFunction(() => window.PCV && window.PCV.app);
// The Preview: the PDF's pages drawn on canvases (headless Chromium has no built-in PDF viewer).
const previewDrawn = await page.waitForFunction(() => [...document.querySelectorAll('#pdf-view canvas')].some((c) => {
  if (!c.width) return false;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let ink = 0; for (let i = 0; i < d.length; i += 28) if (d[i] < 160) ink++;
  return ink > 200;
}), null, { timeout: 60000, polling: 250 }).then(() => true, () => false);
const previewWorker = await page.evaluate(() => !!(window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions.workerSrc && !window.pdfjsWorker));

// The builds, each a case of its own, spread over a few pages at once (a renderer process each, as the Zopfli-compressed
// Word documents take a CPU each for seconds); the results in the cases' order.
const cases = [['en', 'default'], ['ar', 'default'], ['ja', 'jp-rirekisho'], ['ja', 'jp-shokumu'], ['ko', 'kr-standard'], ['us', 'us-federal'], ['de', 'de-lebenslauf']];
const builds = [...cases.map(([k, layout]) => ({ kind: 'pdf', k, layout })), { kind: 'many' }, ...cases.map(([k, layout]) => ({ kind: 'docx', k, layout }))];
const build = (p, b) => p.evaluate(async ({ kind, k, layout }) => {
  const { PCV } = window;
  if (kind === 'many') {
    const many = PCV.model.sample('en');
    many.basics.summary = 'हिन्दी · ไทย · עברית · العربية · 한국어 · 中文 · 日本語 · ⴰⵎⴰⵣⵉⵖ · ქართული · ᎣᏏᏲ · 🙂 ∑ ♫';
    const r = await PCV.pdf.build(many, { layout: 'default' }); return ['many scripts', r.pages, r.warnings.map((w) => w.message)];
  }
  if (kind === 'pdf') { const r = await PCV.pdf.build(PCV.model.sample(k), { layout }); return [k + '/' + layout, r.pages, r.warnings.map((w) => w.message)]; }
  // the Word document in every layout, with the same fonts (embedded from the same origin)
  const w = await PCV.docx.build(PCV.model.sample(k), { layout, compress: 'max' });
  return [`${k}/${layout}: Word document, ${Math.round(w.bytes.length / 1024)} KB, built`, w.bytes.length > 1000 ? 1 : 0, w.warnings.map((x) => x.message)];
}, b);
const result = { out: new Array(builds.length) };
{
  const pages = [page];
  for (let n = Math.min(4, availableParallelism()); pages.length < n;) {
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(origin + '/'); await p.waitForFunction(() => window.PCV && window.PCV.app);
    pages.push(p);
  }
  const queue = builds.map((b, i) => i).sort((a, b) => (builds[b].kind === 'docx') - (builds[a].kind === 'docx')); // (the Word documents, the longest, first)
  await Promise.all(pages.map(async (p) => { while (queue.length) { const i = queue.shift(); result.out[i] = await build(p, builds[i]); } }));
  for (const p of pages.slice(1)) await p.close();
  result.sameOriginOnly = await page.evaluate(() => window.PCV.pdf.sameOriginOnly);
}
const linked = await page.evaluate(() => { const l = document.querySelector('head link[rel="ai-catalog"]'); return l && l.getAttribute('href'); });
disc.push([linked === '/.well-known/ai-catalog.json', 'index.html links <link rel="ai-catalog"> to /.well-known/ai-catalog.json']);
const alt = await page.evaluate(() => { const l = document.querySelector('head link[rel="alternate"][type="text/markdown"]'); return l && l.getAttribute('href'); });
disc.push([alt === '/index.md', 'index.html links its Markdown version: <link rel="alternate" type="text/markdown" href="/index.md">']);
disc.push(...checkPages(dir), ...await checkBrowser(dir, { browser, lanes: 3 }));
await browser.close(); server.close();

let failed = !result.sameOriginOnly;
for (const [ok, msg] of disc) { failed ||= !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); }
console.log(result.sameOriginOnly ? 'ok   fonts restricted to the same origin' : 'FAIL the build is not marked same-origin');
const inlined = ![...served].some((p) => /pdfjs|pdf\.(worker\.)?min\.js/.test(p));
const previewOk = previewDrawn && inlined && previewWorker; failed ||= !previewOk;
console.log(`${previewOk ? 'ok  ' : 'FAIL'} the Preview draws the PDF with PDF.js inlined in the page, in a worker (drawn: ${previewDrawn}, inlined: ${inlined}, worker: ${previewWorker})`);
for (const [name, pages, warnings] of result.out) {
  const ok = pages > 0 && warnings.length === 0; failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${pages} page(s)${warnings.length ? ' — ' + warnings.join(' | ') : ''}`);
}
if (external.length) { failed = true; console.log('FAIL third-party requests:\n  ' + [...new Set(external)].join('\n  ')); }
else console.log('ok   no third-party requests');
if (errors.length) { failed = true; console.log('FAIL page errors: ' + errors.join(' | ')); }
process.exit(failed ? 1 : 0);
