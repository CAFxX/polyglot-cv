// The deployed site's pages as search engines, link previews and visitors see them (tools/build-site.mjs, tools/site-pages.mjs):
// every HTML page of the sitemap has its title, description, canonical URL, hreflang, Open Graph and Twitter tags,
// the link-preview image is a 1200×630 PNG on the site, the JSON-LD parses with the fields it must have, the words come
// from site-strings/ (and the committed sources carry the same pitch), the analytics beacon is on every page exactly
// when a token is set and never in the single-file app; in a browser, the privacy page reads without JavaScript, the
// service worker never handles or caches the beacon, and the app and the privacy page still open offline.
//   node tests/site-meta.mjs [outDir]   builds the site twice without the font mirror (with the configured token and
//                                       with CFWA_TOKEN=''), into outDir/on and outDir/off, and checks both (needs dist/)
// tests/site-check.mjs runs checkPages and checkBrowser on the real build before it is deployed.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strings, syncSources, pageText, proofData, staticPaths, pageAt, formPage, layoutHref, cjkFontPath, ogImageFile, CJK_LANGS, BEACON_SRC, DEFAULT_LANG, STATIC_PAGES, FORM_PAGES, PAGES } from '../tools/site-pages.mjs';
import { loadConfig, checkSite } from '../tools/cf-rules.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** The token tools/build-site.mjs uses (its CFWA_TOKEN constant, or the environment's). */
export function expectedToken(env = process.env) {
  if (env.CFWA_TOKEN !== undefined) return env.CFWA_TOKEN;
  const m = /^const CFWA_TOKEN = process\.env\.CFWA_TOKEN \?\? '([0-9a-f]*)';$/m.exec(readFileSync(join(root, 'tools', 'build-site.mjs'), 'utf8'));
  if (!m) throw new Error('tools/build-site.mjs: no CFWA_TOKEN constant');
  return m[1];
}

const attr = (html, re) => { const m = re.exec(html); return m ? m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : null; };
const metaP = (head, k) => attr(head, new RegExp(`<meta property="${k.replace(/:/g, ':')}" content="([^"]*)">`));
const metaN = (head, k) => attr(head, new RegExp(`<meta name="${k}" content="([^"]*)">`));
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fileOf = (dir, p) => join(dir, p.endsWith('/') ? p + 'index.html' : p);

/** Static checks of a built site → [[ok, message]] */
export function checkPages(dir, { token = expectedToken() } = {}) {
  const out = [], d = (ok, msg) => out.push([!!ok, msg]);
  const xml = readFileSync(join(dir, 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const origin = new URL(locs[0]).origin;
  const pages = locs.filter((l) => /(?:\/|\.html?)$/.test(new URL(l).pathname));
  const want = ['/', ...staticPaths().map(([, , u]) => u)];
  d(want.length === pages.length && want.every((p) => pages.includes(origin + p)), `the sitemap lists the HTML pages ${want.join(' ')} (${pages.length} HTML pages)`);
  let cf = null; try { cf = checkSite(loadConfig(), dir); } catch (e) { d(false, 'tools/cf-rules.json: ' + e.message); }
  if (cf) d(true, `tools/cf-rules.json negotiates exactly the sitemap's ${cf.length} HTML pages, each with its <page>index.md`);
  const s = strings(DEFAULT_LANG);
  const snippet = token ? `<!-- Cloudflare Web Analytics --><script type='module' src='${BEACON_SRC}' data-cf-beacon='{"token": "${token}"}'></script><!-- End Cloudflare Web Analytics -->` : null;
  const images = new Map(); // image URL → the pages that use it
  for (const loc of pages) {
    const path = new URL(loc).pathname, f = fileOf(dir, path), at = pageAt(path);
    if (!existsSync(f) || !at) { d(false, `${path}: no file, or not a page of site-strings/`); continue; }
    const ls = strings(at.lang), html = readFileSync(f, 'utf8'), head = html.slice(0, html.indexOf('</head>'));
    const miss = [];
    const want = (name, v, test = (x) => !!x && x.trim().length > 0) => { if (!test(v)) miss.push(`${name}=${JSON.stringify(v)}`); return v; };
    const title = want('title', attr(head, /<title>([^<]*)<\/title>/));
    const desc = want('description', metaN(head, 'description'));
    want('html lang', attr(html, /^<!DOCTYPE html>\s*<html lang="([^"]+)"/i), (v) => v === at.lang);
    want('canonical', attr(head, /<link rel="canonical" href="([^"]*)">/), (v) => v === loc);
    // each page exists in one language: hreflang names it and x-default is itself, and nothing else
    want(`hreflang ${at.lang}`, attr(head, new RegExp(`<link rel="alternate" hreflang="${at.lang}" href="([^"]*)">`)), (v) => v === loc);
    want('hreflang x-default', attr(head, /<link rel="alternate" hreflang="x-default" href="([^"]*)">/), (v) => v === loc);
    want('hreflang count', (head.match(/ hreflang="/g) || []).length, (v) => v === 2);
    want('og:locale', metaP(head, 'og:locale'), (v) => v === ls.locale);
    want('og:title', metaP(head, 'og:title')); want('og:description', metaP(head, 'og:description'), (v) => v === desc);
    want('og:url', metaP(head, 'og:url'), (v) => v === loc); want('og:type', metaP(head, 'og:type'), (v) => v === 'website');
    want('og:site_name', metaP(head, 'og:site_name'), (v) => v === s.name); want('og:locale', metaP(head, 'og:locale'), (v) => /^[a-z]{2,3}_[A-Z]{2}$/.test(v || ''));
    const img = want('og:image', metaP(head, 'og:image'), (v) => !!v && v.startsWith(origin + '/') && v.endsWith('.png'));
    want('og:image:width', metaP(head, 'og:image:width'), (v) => v === '1200'); want('og:image:height', metaP(head, 'og:image:height'), (v) => v === '630');
    const altWant = at.page === 'app' ? s.ogImageAlt : ls.pages[at.page].ogImageAlt || ls.ogImageAlt;
    want('og:image:alt', metaP(head, 'og:image:alt'), (v) => v === altWant && v.length > 30);
    want('twitter:card', metaN(head, 'twitter:card'), (v) => v === 'summary_large_image');
    want('twitter:title', metaN(head, 'twitter:title')); want('twitter:description', metaN(head, 'twitter:description'), (v) => v === desc);
    want('twitter:image', metaN(head, 'twitter:image'), (v) => v === img); want('twitter:image:alt', metaN(head, 'twitter:image:alt'), (v) => v === altWant);
    d(!miss.length, `${path}: lang, title, description, canonical, hreflang, Open Graph and Twitter tags` + (miss.length ? ' — wrong or missing: ' + miss.join(', ') : ''));
    if (img) images.set(img, (images.get(img) || []).concat(at.page));
    // the words come from the catalog
    const t = pageText(ls, at.page);
    d(title === t.title && desc === t.description && metaP(head, 'og:title') === t.ogTitle, `${path}: title and description are site-strings/${at.lang}.json's`);
    const n = html.split('static.cloudflareinsights.com').length - 1;
    d(token ? n === 1 && html.includes(snippet) && html.indexOf(snippet) < html.indexOf('</head>') : n === 0, `${path}: ${token ? 'carries the Cloudflare Web Analytics snippet once, in the head' : 'no analytics (no token)'}`);
  }
  // the images: on the site, 1200×630 PNGs, small; one shared by the app and the site's own pages, one per form page
  for (const [u, used] of images) {
    const f = join(dir, new URL(u).pathname), b = existsSync(f) ? readFileSync(f) : null;
    const png = b && b.subarray(1, 4).toString() === 'PNG' && b.subarray(12, 16).toString() === 'IHDR';
    const src = readFileSync(join(root, ogImageFile(used[0])));
    d(png && b.readUInt32BE(16) === 1200 && b.readUInt32BE(20) === 630 && b.length < 300 * 1024 && b.equals(src), `og:image ${new URL(u).pathname} (${used.join(', ')}) is ${ogImageFile(used[0])}, a 1200×630 PNG on the site (${b ? Math.round(b.length / 1024) + ' KB' : 'missing'})`);
  }
  const shared = [...images.values()].find((x) => x.includes('app'));
  d(images.size === FORM_PAGES.length + 1 && shared && STATIC_PAGES.every((x) => shared.includes(x)) && FORM_PAGES.every((x) => [...images.values()].some((v) => v.length === 1 && v[0] === x)),
    `the app and the site's own pages share one link-preview image; each of the ${FORM_PAGES.length} form pages has its own`);
  // JSON-LD of the app page
  const app = readFileSync(join(dir, 'index.html'), 'utf8'), appHead = app.slice(0, app.indexOf('</head>'));
  let ld = null; try { ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(appHead)[1]); } catch (e) { /* reported below */ }
  const ldOk = ld && ld['@context'] === 'https://schema.org' && ld['@type'] === 'WebApplication' && ld.name === s.name && ld.description === s.description &&
    ld.url === origin + '/' && ld.inLanguage === 'en' && ld.isAccessibleForFree === true && ld.offers && ld.offers['@type'] === 'Offer' && ld.offers.price === '0' && ld.offers.priceCurrency &&
    Array.isArray(ld.featureList) && ld.featureList.length >= 5 && images.has(ld.screenshot) && ld.applicationCategory && ld.operatingSystem &&
    !['aggregateRating', 'review', 'mainEntity'].some((k) => k in ld);
  d(ldOk, 'JSON-LD WebApplication parses: name, description, url, inLanguage, isAccessibleForFree, offers (price 0), featureList, screenshot; no ratings or reviews');
  // never in the single-file app; headers for the image and the download
  for (const f of ['polyglot-cv.html']) d(!readFileSync(join(dir, f), 'utf8').includes('cloudflareinsights'), `${f} (the single-file download) has no analytics`);
  const hdr = readFileSync(join(dir, '_headers'), 'utf8');
  d(/\n\/og\/\*\n {2}Cache-Control: public, max-age=31536000, immutable\n/.test(hdr), '_headers: the content-hashed link-preview image is cached for good');
  d(hdr.includes(`\n/polyglot-cv.html\n  Link: <${origin}/>; rel="canonical"\n`), '_headers: the single-file download names / as its canonical URL');
  d(!/Content-Security-Policy/i.test(hdr), '_headers sets no Content-Security-Policy (none to widen for the beacon)');
  // links to the static pages: from the app page's footer, from every static page's footer, from llms.txt
  const llms = readFileSync(join(dir, 'llms.txt'), 'utf8'), all = staticPaths().map(([, , u]) => u);
  const foot = (html) => { const m = /<footer[^>]*>([\s\S]*?)<\/footer>/.exec(html); return m ? m[1] : ''; };
  for (const u of all) {
    const others = all.filter((x) => x !== u), a = new RegExp(`<a href="${u}"[ >]`);
    d(a.test(foot(app)), `${u} is linked from the app page's footer`);
    d(others.every((o) => a.test(foot(readFileSync(fileOf(dir, o), 'utf8')))), `${u} is linked from the footer of every other static page`);
    d(llms.includes(`](${u.slice(1)})`), `${u} is linked from llms.txt`);
  }
  d(/<nav aria-labelledby="site-forms"><span class="foot-h" id="site-forms">Forms:<\/span>/.test(app), 'the app page\'s footer lists the form pages under "Forms"');
  // every link on the static pages that stays on the site reaches a file of the site (and its #anchor)
  const broken = [];
  for (const u of all) {
    const html = readFileSync(fileOf(dir, u), 'utf8');
    for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"]*)"/g)) {
      const x = new URL(href.replace(/&amp;/g, '&'), origin), f = fileOf(dir, x.pathname);
      if (!existsSync(f)) { broken.push(`${u} → ${href}`); continue; }
      if (x.hash && !readFileSync(f, 'utf8').includes(` id="${x.hash.slice(1)}"`)) broken.push(`${u} → ${href} (no such anchor)`);
    }
  }
  d(!broken.length, 'every link of the static pages to the site reaches a page (and its anchor)' + (broken.length ? ': ' + broken.join(', ') : ''));
  // the form pages: their buttons open the app ready for their layout; cross-links; CJK fonts from the site's own mirror
  const layoutIds = new Set(['default', ...readdirSync(join(root, 'js', 'layouts')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3))]);
  for (const id of FORM_PAGES) {
    const f = formPage(id), html = readFileSync(fileOf(dir, f.path), 'utf8'), md = readFileSync(join(dir, f.path, 'index.md'), 'utf8');
    const href = layoutHref(f.lang, f.layout), n = html.split(`href="${esc(href)}"`).length - 1;
    d(layoutIds.has(f.layout) && n >= 2 && md.includes(`](${origin}${href})`), `${f.path}: its button (${n}×, and in its Markdown) opens the app ready for the ${f.layout} layout (${href})`);
    d(!f.p.faq || (f.p.faq.every((x) => html.includes(`<h3>${esc(x.q)}</h3>`) && md.includes(`### ${x.q}`)) && !/FAQPage/.test(html)), `${f.path}: ${f.p.faq ? f.p.faq.length + ' questions as headings' : 'no FAQ'} (no FAQ rich-result markup)`);
  }
  const link = (from, to) => readFileSync(fileOf(dir, from), 'utf8').match(new RegExp(`<main[\\s\\S]*<a href="${to}[#"]`));
  d(link('/ja/rirekisho/', '/ja/shokumu-keirekisho/') && link('/ja/shokumu-keirekisho/', '/ja/rirekisho/'), '/ja/rirekisho/ and /ja/shokumu-keirekisho/ link to each other in their text');
  d(FORM_PAGES.every((id) => link(formPage(id).path, '/proof/')) && ['/us-federal-resume/', '/europass-cv/'].every((u) => link(u, '/ats-friendly-resume/')), 'every form page links to /proof/ in its text; the English ones also to /ats-friendly-resume/');
  const mirror = existsSync(join(dir, 'fonts', 'mirror')), CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  for (const [lang, , u] of staticPaths()) {
    const html = readFileSync(fileOf(dir, u), 'utf8'), urls = [...html.matchAll(/@font-face\{[^}]*\}/g)].map((m) => (/url\("([^"]+)"\)/.exec(m[0]) || [])[1]);
    const third = /fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr|unpkg\.com/.test(html);
    if (CJK_LANGS[lang]) {
      const ok = ['jp', 'kr'].every((k) => urls.includes(cjkFontPath(k))) && urls.every((x) => x && x.startsWith('/fonts/mirror/') && (!mirror || existsSync(join(dir, x))));
      d(ok && !third, `${u}: CJK text falls back to the site's own Noto Sans JP / KR (${mirror ? 'present in' : 'paths of'} the font mirror), never a third-party font host`);
    } else d(!urls.length && !third && !CJK.test(foot(html)), `${u}: no web font (and its footer names the forms without CJK characters)`);
  }
  d(!CJK.test(foot(app)), "the app page's footer names the forms without CJK characters (no CJK font needed)");
  d(readFileSync(join(dir, 'ats-friendly-resume', 'index.html'), 'utf8').includes('<a href="/proof/">'), '/ats-friendly-resume/ links to /proof/ in its text');
  // the proof page shows the committed evidence: every image (with its size, alt text, lazy below the fold) and text
  const proof = proofData(), ph = readFileSync(join(dir, 'proof', 'index.html'), 'utf8'), pm = readFileSync(join(dir, 'proof', 'index.md'), 'utf8');
  const imgs = [...ph.matchAll(/<img src="([^"]+)" width="(\d+)" height="(\d+)" alt="([^"]+)"( loading="lazy")? decoding="async">/g)];
  d(imgs.length === Object.keys(proof.images).length && imgs.every(([, src, w, h], i) => existsSync(join(dir, src)) && proof.images[src.slice(7, -5)].width === +w && proof.images[src.slice(7, -5)].height === +h && statSync(join(dir, src)).size < 160 * 1024),
    `/proof/: ${imgs.length} page images on the site, each with width, height and alt text, each under 160 KB`);
  d(imgs.length && !imgs[0][5] && imgs.slice(1).every((m) => m[5]), '/proof/: the first image loads at once, the others lazily');
  const unesc = (t) => t.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const shown = [...ph.matchAll(/<pre class="extract"[^>]*><code>(.*?)<\/code><\/pre>/gs)].map((m) => [...m[1].matchAll(/<span>(.*?)<\/span>/gs)].map((x) => unesc(x[1])).join('\n'));
  const ids = readdirSync(join(root, 'assets', 'proof')).filter((f) => f.endsWith('.txt')).map((f) => f.slice(0, -4));
  d(ids.length >= 8 && ids.every((id) => shown.includes(proof.text(id)) && pm.includes('```text\n' + proof.text(id) + '\n```')), `/proof/ and its Markdown show the extracted text of assets/proof/ exactly (${ids.length} texts)`);
  const dls = [...ph.matchAll(/<a class="dl" href="\/proof\/([^"]+\.pdf)" aria-label="([^"]+)">PDF<\/a>/g)];
  d(dls.length === 2 && dls.every(([, f, label]) => existsSync(join(dir, 'proof', f)) && /^PDF of \S/.test(label) && proof.images[f.slice(0, -4)]) && new Set(dls.map((x) => x[2])).size === 2,
    '/proof/ offers both compared PDFs for download, each link named after its figure: ' + dls.map((x) => x[2]).join(' | '));
  d(Object.values(proof.tools).every((t) => ph.includes(esc(t))) && /pdftotext \d+\.\d+/.test(ph), '/proof/ names the tools and versions that made the text');
  return out;
}

/** Serves a built site over HTTP (like Cloudflare static assets: /x/ → /x/index.html). */
export async function serve(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown' };
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = join(dir, p);
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/** Browser checks of a built site → [[ok, message]]: privacy page without JS; the beacon and the service worker; offline. */
export async function checkBrowser(dir, { token = expectedToken(), browser: given } = {}) {
  const out = [], d = (ok, msg) => out.push([!!ok, msg]);
  const { server, origin } = await serve(dir);
  const browser = given || await chromium.launch();
  try {
    // 1. The privacy page reads without JavaScript
    {
      const ctx = await browser.newContext({ javaScriptEnabled: false });
      await ctx.route((u) => !u.href.startsWith(origin), (r) => r.abort());
      const p = await ctx.newPage();
      const fontReqs = []; // every font request, by the page that made it
      p.on('request', (q) => { if (/\/fonts\/|\.(ttf|otf|woff2?)(\?|$)/.test(q.url())) fontReqs.push({ page: new URL(p.url()).pathname, url: q.url() }); });
      await p.goto(origin + '/privacy/');
      const s = strings(DEFAULT_LANG).pages.privacy;
      const r = await p.evaluate(() => ({ h1: document.querySelector('h1') && document.querySelector('h1').innerText, h2: [...document.querySelectorAll('h2')].map((x) => x.innerText), text: document.body.innerText, home: !!document.querySelector('a[href="/"]'), visible: document.querySelector('main').getBoundingClientRect().height }));
      d(r.h1 === s.heading && JSON.stringify(r.h2) === JSON.stringify(s.sections.map((x) => x.heading)) && r.home && r.visible > 200, 'the privacy page renders without JavaScript: heading, every section, a link to the app');
      d(/local storage/.test(r.text) && /Cloudflare Web Analytics/.test(r.text) && /no cookies/i.test(r.text) && /offline/.test(r.text) && /Network/.test(r.text), 'it says where the CV is kept, what the analytics collect, and how to check');
      for (const [lang, page, u] of staticPaths().filter(([, x]) => x !== 'privacy')) {
        const ls = strings(lang), sp = ls.pages[page];
        await p.goto(origin + u);
        const q = await p.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelector('h1').innerText, h2: [...document.querySelectorAll('main h2')].map((x) => x.innerText), heads: [...document.querySelectorAll('h1,h2,h3,h4')].map((x) => +x.tagName[1]), home: !!document.querySelector('a[href="/"]'), width: document.documentElement.scrollWidth, imgs: [...document.images].map((i) => ({ ok: i.complete && i.naturalWidth > 0, alt: i.alt })), pres: [...document.querySelectorAll('pre')].map((x) => x.tabIndex),
          font: getComputedStyle(document.body).fontFamily, foot: [...document.querySelectorAll('footer a[lang], footer span[lang]')].map((x) => [x.lang, getComputedStyle(x).fontFamily]) }));
        const h2 = sp.sections.map((x) => x.heading).concat(sp.faq && sp.faq.length ? [ls.nav.faq] : []);
        d(q.lang === lang && q.h1 === sp.heading && JSON.stringify(q.h2) === JSON.stringify(h2) && q.home && q.heads[0] === 1 && q.heads.every((h, i) => !i || h <= q.heads[i - 1] + 1), `${u} renders without JavaScript (lang ${q.lang}): one h1, every section's h2 in order${sp.faq ? ', the questions' : ''}, a link to the app`);
        d(q.imgs.every((i) => i.ok && i.alt.length > 20) && q.pres.every((t) => t === 0), `${u}: ${q.imgs.length} images load and have alt text; extracted text is keyboard-scrollable`);
        // Japanese and Korean pages: the reader's CJK fonts, then the site's own Noto Sans JP / KR (Korean first for
        // Korean); other pages request no font at all
        const jp = q.font.indexOf('PCV JP'), kr = q.font.indexOf('PCV KR');
        if (CJK_LANGS[lang]) d(jp > 0 && kr > 0 && (lang === 'ko' ? kr < jp : jp < kr), `${u}: CJK fonts in the font stack (${lang === 'ko' ? 'Korean' : 'Japanese'} first)`);
        else d(jp < 0 && kr < 0, `${u}: no web font in its font stack`);
        await p.setViewportSize({ width: 360, height: 740 }); await p.reload();
        const w = await p.evaluate(() => document.documentElement.scrollWidth);
        d(w <= 360, `${u}: no sideways scrolling on a 360 px wide phone (${w} px)`);
        await p.setViewportSize({ width: 1280, height: 720 });
      }
      const latin = staticPaths().filter(([l]) => !CJK_LANGS[l]).map(([, , u]) => u), bad = fontReqs.filter((x) => latin.includes(x.page));
      d(bad.length === 0, `the pages in other languages than Japanese and Korean (${latin.length}) request no font, CJK or other` + (bad.length ? ': ' + bad.map((x) => x.page + ' → ' + x.url).join(', ') : ''));
      await ctx.close();
    }
    // 2. The beacon: loaded by the page itself (never through or into the service worker); offline still works
    {
      const ctx = await browser.newContext();
      await ctx.addInitScript(() => { try { localStorage.setItem('polyglotcv:welcomed', '1'); } catch (e) { /* */ } });
      const beacon = [], other = [];
      // a stand-in for Cloudflare's beacon: it loads like theirs and reports to cloudflareinsights.com like theirs
      await ctx.route((u) => !u.href.startsWith(origin), (r) => {
        const u = new URL(r.request().url());
        if (u.href === BEACON_SRC) { beacon.push({ url: u.href, sw: !!r.request().serviceWorker() }); return r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: "window.__beacon=(window.__beacon||0)+1;navigator.sendBeacon('https://cloudflareinsights.com/cdn-cgi/rum',JSON.stringify({pageload:1}));fetch('https://cloudflareinsights.com/cdn-cgi/rum',{method:'POST',body:'{}',mode:'no-cors'}).catch(()=>{});" }); }
        if (u.hostname === 'cloudflareinsights.com') { beacon.push({ url: u.href, sw: !!r.request().serviceWorker() }); return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
        other.push(u.href); return r.abort();
      });
      const swReqs = [];
      ctx.on('request', (q) => { if (q.serviceWorker() && /cloudflareinsights|\/cdn-cgi\//.test(q.url())) swReqs.push(q.url()); });
      const p = await ctx.newPage();
      const fromSw = [];
      p.on('response', (r) => { if (/cloudflareinsights/.test(r.url()) && r.fromServiceWorker()) fromSw.push(r.url()); });
      const up = () => p.waitForFunction(() => window.PCV && window.PCV.app, null, { timeout: 30000 }).then(() => true, () => false);
      await p.goto(origin + '/'); await up();
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.reload(); await up(); // now controlled by the service worker
      await p.goto(origin + '/privacy/');
      await p.goto(origin + '/ja/rirekisho/');
      await p.goto(origin + '/proof/'); await p.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); })));
      await p.goto(origin + '/'); await up();
      await p.waitForTimeout(500);
      const controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
      const ran = await p.evaluate(() => window.__beacon || 0);
      const cached = await p.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) o.push(r.url); return o; });
      if (token) d(ran === 1 && beacon.some((b) => b.url === BEACON_SRC) && beacon.some((b) => /cloudflareinsights\.com\/cdn-cgi\/rum/.test(b.url)), `the page loads the beacon and it reports (${beacon.length} requests)`);
      else d(beacon.length === 0 && ran === 0, 'no token: the page loads no beacon');
      d(controlled && swReqs.length === 0 && fromSw.length === 0 && !beacon.some((b) => b.sw), 'the service worker neither handles nor makes beacon requests' + (swReqs.length + fromSw.length ? ': ' + swReqs.concat(fromSw).join(' ') : ''));
      d(cached.length > 0 && !cached.some((u) => /cloudflareinsights|\/cdn-cgi\//.test(u)), `the service worker's caches hold no beacon or report (${cached.length} entries)`);
      d(cached.some((u) => u.endsWith('/proof/')) && !cached.some((u) => /\/proof\/[^/]+\.(webp|png|pdf)$/.test(u)), "the service worker keeps the /proof/ page but none of its images or PDFs");
      d(other.length === 0, 'no other third-party requests' + (other.length ? ': ' + [...new Set(other)].join(' ') : ''));
      await ctx.setOffline(true);
      await p.reload().catch(() => {});
      d(await up(), 'offline, the app still opens');
      await p.goto(origin + '/privacy/').catch(() => {});
      d(await p.evaluate(() => document.querySelector('h1') && document.querySelector('h1').innerText).catch(() => null) === strings(DEFAULT_LANG).pages.privacy.heading, 'offline, the privacy page (visited before) still opens');
      await ctx.close();
    }
    // 3. Fonts, with JavaScript on as visitors have it: the Japanese and Korean pages may fetch the site's own Noto Sans
    //    JP / KR (when the reader has no CJK font: a headless Chromium on Linux does); every other page fetches no font
    {
      const ctx = await browser.newContext();
      await ctx.route((u) => !u.href.startsWith(origin), (r) => r.abort());
      const p = await ctx.newPage(), reqs = [];
      p.on('request', (q) => { if (/\/fonts\/|\.(ttf|otf|woff2?)(\?|$)/.test(q.url())) reqs.push({ page: new URL(p.url()).pathname, url: new URL(q.url()).pathname }); });
      for (const [, , u] of staticPaths()) { await p.goto(origin + u); await p.evaluate(() => document.fonts.ready); }
      const latin = staticPaths().filter(([l]) => !CJK_LANGS[l]).map(([, , u]) => u), bad = reqs.filter((x) => latin.includes(x.page));
      const cjk = reqs.filter((x) => !latin.includes(x.page));
      d(bad.length === 0 && cjk.every((x) => x.url === cjkFontPath('jp') || x.url === cjkFontPath('kr')),
        `fonts requested: none by the ${latin.length} pages in other languages; by the Japanese and Korean pages only the site's own Noto Sans JP / KR (${cjk.length} requests here)` + (bad.length ? ' — unexpected: ' + bad.map((x) => x.page + ' → ' + x.url).join(', ') : ''));
      await ctx.close();
    }
  } finally {
    if (!given) await browser.close();
    server.close();
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = resolve(process.argv[2] || 'test-out/site-meta');
  let failed = 0;
  const report = (list) => { for (const [ok, msg] of list) { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); } };
  const drift = syncSources(false);
  report([[drift.length === 0, 'index.html, manifest.webmanifest, llms.txt and README.md carry the pitch of site-strings/en.json' + (drift.length ? ' — out of date: ' + drift.join(', ') + ' (run node tools/build-agent-files.mjs)' : '')]]);
  {
    const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8'), loop = /^ +for p in ((?:\/\S*\/ ?)+); do$/m.exec(ci);
    const listed = loop ? loop[1].trim().split(/\s+/) : [], want = staticPaths().map(([, , u]) => u);
    report([[want.every((u) => listed.includes(u)), 'the live smoke test (ci.yml) checks every static page for 200 and analytics once' + (loop ? '' : ': its loop was not found')]]);
  }
  const token = expectedToken();
  report([[/^[0-9a-f]{32}$/.test(token), 'tools/build-site.mjs has a Cloudflare Web Analytics token']]);
  for (const [name, t] of [['on', token], ['off', '']]) {
    console.log(`# site built with ${t ? 'the analytics token' : "CFWA_TOKEN=''"} (no font mirror): ${join(outDir, name)}`);
    const r = spawnSync(process.execPath, [join(root, 'tools', 'build-site.mjs'), 'polyglotcv.atarimae.dev', '--out', join(outDir, name), '--no-fonts'], { cwd: root, env: { ...process.env, CFWA_TOKEN: t }, encoding: 'utf8' });
    if (r.status) { console.log(r.stdout + r.stderr); report([[false, 'tools/build-site.mjs failed']]); continue; }
    report(checkPages(join(outDir, name), { token: t }));
    report(await checkBrowser(join(outDir, name), { token: t }));
  }
  const dist = readFileSync(join(root, 'dist', 'polyglot-cv.html'), 'utf8'), src = readFileSync(join(root, 'index.html'), 'utf8');
  report([[!dist.includes('cloudflareinsights') && !src.includes('cloudflareinsights'), 'neither index.html (file://) nor dist/polyglot-cv.html loads analytics']]);
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
}
