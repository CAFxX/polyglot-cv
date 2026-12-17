// The service worker under Markdown content negotiation: the deployed site answers `/` in Markdown for
// `Accept: text/markdown` and marks it `Vary: Accept` (tools/cf-rules.mjs). Served here by a local server that does
// the same (with per-variant ETags and 304s), the installed app must still work offline (the Cache API honours Vary:
// the copy precached with Accept */* must still answer a navigation), Markdown requests must reach the network, and
// a page must never be cached or served offline as Markdown, even if the server sent Markdown to a navigation.
// Usage: node tests/negotiation.mjs [dir] [indexFile]    default: dist polyglot-cv.html (tools/build-single.mjs);
//        the deploy job runs it on the built site: node tests/negotiation.mjs site index.html
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = resolve(new URL('..', import.meta.url).pathname);
const dir = resolve(root, process.argv[2] || 'dist'), indexFile = process.argv[3] || 'polyglot-cv.html';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown; charset=utf-8' };
const mdFile = existsSync(join(dir, 'index.md')) ? readFileSync(join(dir, 'index.md')) : Buffer.from('# Polyglot CV\n\n(stand-in for site/index.md)\n');
let markdownToEveryone = false; // a misconfigured rule: Markdown even for navigations
const log = [];
const server = createServer((req, res) => {
  const accept = req.headers.accept || '';
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname), body, type;
  const negotiated = p === '/';
  if (negotiated && (markdownToEveryone || /text\/markdown/i.test(accept))) { body = mdFile; type = types['.md']; }
  else {
    if (p.endsWith('/')) p += indexFile;
    const f = join(dir, p);
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    body = readFileSync(f); type = types[extname(f)] || 'application/octet-stream';
  }
  if (negotiated) log.push(`${accept} → ${type}`);
  const h = { 'content-type': type, etag: '"' + createHash('sha1').update(body).digest('hex').slice(0, 20) + '"', 'cache-control': 'public, max-age=0, must-revalidate' };
  if (negotiated) h.vary = 'Accept';
  if (req.headers['if-none-match'] === h.etag) { res.writeHead(304, h); return res.end(); }
  res.writeHead(200, h); res.end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed++; };
const browser = await chromium.launch();
const appUp = (p) => p.waitForFunction(() => window.PCV && window.PCV.app, null, { timeout: 20000 }).then(() => true, () => false);
const cachedMarkdown = (p) => p.evaluate(async () => {
  const out = [];
  for (const k of await caches.keys()) for (const r of await (await caches.open(k)).matchAll(undefined, { ignoreVary: true })) if (/markdown/.test(r.headers.get('content-type') || '')) out.push(k + ' ' + r.url);
  return out;
});
async function fresh() {
  const ctx = await browser.newContext();
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
  const page = await ctx.newPage();
  await page.goto(base); await appUp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  return { ctx, page };
}

try {
  // 1. Offline straight after installing: the only copy of the page is the one precached with Accept */*
  {
    const { ctx, page } = await fresh();
    check(log.some((l) => /^text\/html.*text\/html/.test(l)), 'a navigation asks for text/html and gets the HTML app');
    await ctx.setOffline(true);
    await page.reload().catch(() => {});
    check(await appUp(page), 'with Vary: Accept, the app opens offline from the copy precached at install');
    await page.goto(base + '?from=offline').catch(() => {});
    check(await appUp(page), 'offline, the page with a query string opens too');
    await ctx.setOffline(false);

    // 2. An agent in the page asking for Markdown gets it from the network; nothing Markdown is cached
    const got = await page.evaluate(async () => { const r = await fetch('./', { headers: { accept: 'text/markdown' } }); return { type: r.headers.get('content-type'), vary: r.headers.get('vary'), text: await r.text() }; });
    check(/^text\/markdown/.test(got.type) && got.text.startsWith('# ') && /accept/i.test(got.vary || ''), `fetch with Accept: text/markdown gets Markdown through the service worker (${got.type})`);
    await page.reload(); await appUp(page);
    check((await cachedMarkdown(page)).length === 0, 'the service worker cached no Markdown');
    await ctx.setOffline(true);
    await page.reload().catch(() => {});
    check(await appUp(page) && await page.evaluate(() => document.contentType) === 'text/html', 'offline after a Markdown request, the page is still the HTML app');
    const offMd = await page.evaluate(async () => { try { const r = await fetch('./', { headers: { accept: 'text/markdown' } }); return r.headers.get('content-type'); } catch (e) { return 'network error'; } });
    check(offMd === 'network error', 'offline, a Markdown request is not answered with the cached HTML: ' + offMd);
    await ctx.close();
  }
  // 3. A server that (wrongly) sends Markdown to a navigation: shown, as the network said, but never cached for offline
  {
    const { ctx, page } = await fresh();
    await page.reload(); await appUp(page); // controlled, the app's files cached
    markdownToEveryone = true;
    await page.reload();
    const shown = await page.evaluate(() => document.contentType);
    markdownToEveryone = false;
    check(shown === 'text/markdown', 'online, the network answer wins: ' + shown);
    check((await cachedMarkdown(page)).length === 0, 'a Markdown answer to a navigation is not cached');
    await ctx.setOffline(true);
    await page.reload().catch(() => {});
    check(await appUp(page), 'offline, that page opens as the HTML app, not the Markdown');
    await ctx.close();
  }
} finally {
  await browser.close(); server.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
