// Assembles the deployable site in site/ (run tools/build-single.mjs first):
//   index.html, polyglot-cv.html      the single-file app (also offered as a download)
//   <seg>/app/index.html, <seg>/app/manifest.webmanifest (seg: the language in lower case, zh-hant)   the app's entry page in each other language of its
//                                     interface (site-pages.mjs appLangs()): the same app, its interface preset to that
//                                     language (<html lang dir data-ui-lang>, the static text written in it), its own
//                                     title, description, Open Graph and manifest; one hreflang cluster with / (x-default)
//   llms.txt, llms-full.txt, agents/, schemas/, skills/, AGENTS.md   agent-facing files
//   fonts/mirror/<key>/<path>         every font the app can use, verified against its pinned SHA-384, so the
//                                     deployed app loads fonts from its own origin (CDN mirrors stay as fallback)
//   .well-known/agent-skills/, .well-known/ai-catalog.json, .well-known/ard.json   domain-anchored discovery files
//   robots.txt, sitemap.xml           crawler policy (Content Signals) and the list of public URLs actually emitted
//   index.md (one .md per HTML page in the sitemap)   the page described in Markdown for agents; the zone's Transform
//                                     Rules (tools/cf-rules.json) serve it at the page's own URL for Accept: text/markdown
//   _headers                          caching and security headers (Cloudflare static assets)
//   privacy/, ats-friendly-resume/, proof/, the form pages (ja/rirekisho/, de/lebenslauf/, us-federal-resume/ …: every
//                                     static page of tools/site-pages.mjs, per language)   pages without JavaScript, from
//                                     site-strings/; proof/ also serves assets/proof/'s images and PDFs
//   og/en-<hash>.png, og/<form page>-<hash>.png   the link-preview images (assets/og-image-*.png, made by tools/og-image.mjs)
// Every HTML page of the sitemap gets its canonical URL, hreflang alternates, Open Graph and Twitter tags and, when
// CFWA_TOKEN is set, the Cloudflare Web Analytics beacon (this build only: never dist/ or the polyglot-cv.html download).
// Usage: node tools/build-site.mjs <domain> [--out dir] [--no-fonts]     e.g. node tools/build-site.mjs polyglotcv.atarimae.dev
//   --out dir     write the site there instead of site/;  --no-fonts  skip the font mirror (tests of everything else)
// Font downloads are cached in .cache/fonts (npm tarballs from registry.npmjs.org, files from raw.githubusercontent.com).
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uiLangs, tagOf, isTinKey, uiFor, strings, langs, pagePath, pageLangs, appLangs, alternates, localizeHtml, headTags, jsonLdScript, analyticsSnippet, staticPage, staticPageMarkdown, siteFooter, ogImageFile, fontTable, fontSources, mirrorPathOf, PAGES, FORM_PAGES, DEFAULT_LANG, PROOF_DIR } from './site-pages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
const outDir = opt('--out'), noFonts = args.includes('--no-fonts') && !!args.splice(args.indexOf('--no-fonts'), 1);
const domain = args[0];
if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) { console.error('usage: node tools/build-site.mjs <domain>'); process.exit(1); }
// Content Signals (contentsignals.org) published in robots.txt: the owner's policy for what automated systems may do
// with the site's content. Change the values here only.
const CONTENT_SIGNAL = 'search=yes, ai-input=yes, ai-train=no';
// Cloudflare Web Analytics (cookie-less, aggregate; see the privacy page): the site's beacon token (public: it is in every
// page). Empty: no analytics. The environment variable CFWA_TOKEN overrides it (tests build with and without).
const CFWA_TOKEN = process.env.CFWA_TOKEN ?? 'cb437d73b34a4d5f8b7e562fe1efab3c';
const site = outDir ? resolve(outDir) : join(root, 'site'), cache = join(root, '.cache', 'fonts');
rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true }); mkdirSync(cache, { recursive: true });

/* App and agent files */
const dist = readFileSync(join(root, 'dist', 'polyglot-cv.html'), 'utf8');
let html;
/* Link previews and search: the images (content-hashed names, so they can be cached for good): one shared by the app and
   the site's own pages, one per form page; then each page's head */
const origin = `https://${domain}`;
mkdirSync(join(site, 'og'), { recursive: true });
const ogPaths = {};
for (const page of Object.keys(PAGES)) {
  const bytes = readFileSync(join(root, ogImageFile(page)));
  ogPaths[page] = `/og/${FORM_PAGES.includes(page) ? page : DEFAULT_LANG}-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.png`;
  writeFileSync(join(site, ogPaths[page]), bytes);
}
const ogPath = ogPaths.app;
const analytics = CFWA_TOKEN ? analyticsSnippet(CFWA_TOKEN) : '';
const seo = (s, page) => headTags(s, page, { origin, ogImageUrl: origin + ogPaths[page] });
const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
/** The app's entry page in `lang` (the English one at /, every other at /<seg>/app/ (lower case: segOf), which the build writes with its
 *  own manifest next to it; <base href="/"> keeps every other relative address the site's, as at /). */
function appEntry(lang) {
  const s = strings(lang);
  let html = dist;
  // Every entry page (/ too) presets its language: a URL with hreflang shows one language, never adapted to the browser's
  // (Google's guidance); the browser's language, when it has an entry page, is only suggested (js/app.js). The entry pages:
  // data-ui-entries.
  const entries = appLangs().map((l) => `${l}=${pagePath(l, 'app')}`).join(';');
  {
    const n = html.length;
    html = html.replace(/^<!DOCTYPE html>\n<html lang="en">/, lang === DEFAULT_LANG ? `<!DOCTYPE html>\n<html lang="en" data-ui-lang="en" data-ui-entries="${entries}">`
      : `<!DOCTYPE html>\n<html lang="${tagOf(lang)}" dir="${s.dir}" data-ui-lang="${lang}" data-ui-entries="${entries}" data-manifest="${pagePath(lang, 'app')}manifest.webmanifest">`);
    if (html.length === n) throw new Error('index.html: no <html lang="en"> to preset the language on');
  }
  // The interface's catalogs: English and this page's language in full; of every other language only the messages written
  // in a CV's or a suggestion's language (TIN_KEYS), the rest loaded on demand from /js/i18n/ (js/ui.js; precached by
  // the service worker for offline use). The single file keeps every catalog.
  {
    const keep = uiLangs().includes(lang) ? lang : DEFAULT_LANG, all = uiFor(DEFAULT_LANG).messages, load = [];
    let found = 0;
    html = html.replace(/<script>\/\* js\/i18n\/ui-([\w-]+)\.js \*\/\n[\s\S]*?<\/script>/g, (m, l) => {
      found++;
      if (l === DEFAULT_LANG || l === keep) return m;
      load.push(l);
      const sub = Object.fromEntries(Object.entries(all[l]).filter(([k]) => isTinKey(k)));
      return `<script>/* js/i18n/ui-${l}.js: only the messages written in this language's CVs; the rest on demand */\nPCV.ui.partial(${JSON.stringify(l)}, ${JSON.stringify(sub).replace(/</g, '\\u003c')});</script>`;
    });
    if (found !== uiLangs().length) throw new Error(`the single file's catalogs: found ${found}, want ${uiLangs().length}`);
    html = html.replace(/^(<!DOCTYPE html>\n<html [^>]*?)>/, (m, a) => `${a} data-ui-langs="${uiLangs().join(' ')}" data-ui-load="${load.join(' ')}">`);
  }
  if (lang !== DEFAULT_LANG) {
    html = localizeHtml(html, lang);
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">');
    html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(s.title)}</title>`).replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${esc(s.description)}">`);
  }
  html = html.replace('<link rel="describedby"', '<link rel="ai-catalog" href="/.well-known/ai-catalog.json" type="application/json">\n<link rel="ard" href="/.well-known/ard.json" type="application/json">\n<link rel="describedby"');
  // Fonts only from this origin (the mirror below): the deployed app never contacts a CDN.
  html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="pcv-fonts" content="same-origin">');
  // The Markdown version of this page (written below; also served at the page itself for Accept: text/markdown)
  const md = mdPath(pagePath(lang, 'app'));
  html = html.replace('<link rel="describedby"', `<link rel="alternate" type="text/markdown" href="${md}">\n<link rel="describedby"`);
  if (!html.includes(`type="text/markdown" href="${md}"`)) throw new Error('could not link the Markdown version');
  if (!html.includes('name="pcv-fonts"')) throw new Error('could not mark the build as same-origin fonts');
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0 || headEnd > html.indexOf('<body')) throw new Error('index.html: no </head> before <body>');
  let head = html.slice(0, headEnd);
  const ld = /<script type="application\/ld\+json">.*?<\/script>/.exec(head);
  if (!ld || !head.includes(`<meta name="description" content="`)) throw new Error('index.html: no JSON-LD or description in the head (run tools/build-agent-files.mjs)');
  head = head.replace(ld[0], () => jsonLdScript(s, { origin, ogImageUrl: origin + ogPath }));
  head = head.replace(/(<meta name="description" content="[^"]*">)/, (m) => m + '\n' + seo(s, 'app'));
  html = head + (analytics ? analytics + '\n' : '') + html.slice(headEnd);
  // a footer with the site's own pages (crawlable links; the website only: from a file they would be dead links)
  if (!html.includes('\n<nav class="pane-switch"')) throw new Error('index.html: no pane-switch to put the site footer before');
  html = html.replace('\n<nav class="pane-switch"', () => '\n' + siteFooter(s) + '\n<nav class="pane-switch"');
  return html;
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mdPath = (u) => (u.endsWith('/') ? u + 'index' : u.replace(/\.html?$/, '')) + '.md';
html = appEntry(DEFAULT_LANG);
writeFileSync(join(site, 'index.html'), html);
const entryUrls = [];
for (const lang of appLangs().filter((l) => l !== DEFAULT_LANG)) {
  const u = pagePath(lang, 'app'), s = strings(lang);
  mkdirSync(join(site, u), { recursive: true });
  writeFileSync(join(site, u, 'index.html'), appEntry(lang));
  // its manifest: the same app, started at this page, named and described in this language
  writeFileSync(join(site, u, 'manifest.webmanifest'), JSON.stringify(Object.assign({}, manifest, {
    id: u, start_url: u, scope: u, lang: tagOf(lang), dir: s.dir, description: s.description,
    icons: manifest.icons.map((i) => Object.assign({}, i, { src: '/' + i.src })),
    file_handlers: manifest.file_handlers.map((f) => Object.assign({}, f, { action: u })),
    share_target: Object.assign({}, manifest.share_target, { action: u + 'share-target' }),
  }), null, 2) + '\n');
  entryUrls.push(u);
}
cpSync(join(root, 'dist', 'polyglot-cv.html'), join(site, 'polyglot-cv.html'));
for (const f of ['llms.txt', 'llms-full.txt', 'agents', 'schemas', 'skills', 'AGENTS.md', 'icons', 'manifest.webmanifest']) cpSync(join(root, f), join(site, f), { recursive: true });
// the interface's catalogs other than English, loaded on demand by the entry pages (js/ui.js)
mkdirSync(join(site, 'js', 'i18n'), { recursive: true });
const catalogFiles = uiLangs().filter((l) => l !== DEFAULT_LANG).map((l) => `js/i18n/ui-${l}.js`);
for (const f of catalogFiles) cpSync(join(root, f), join(site, f));
// Service worker: a new cache per build, so a deployment replaces the offline copy; it knows every entry page (offline,
// a page of a language falls back to that language's entry page, never another language's).
const swSrc = readFileSync(join(root, 'sw.js'), 'utf8');
if (!swSrc.includes("const ENTRIES = ['./'];")) throw new Error("sw.js: no const ENTRIES = ['./'];");
if (!swSrc.includes('const CATALOGS = [];')) throw new Error('sw.js: no const CATALOGS = [];');
// (the quoted constant: the header comment names BUILD_ID too, and a bare replace() renamed only that, so every
// deployment kept the same cache name)
if (!swSrc.includes("const BUILD = 'BUILD_ID';")) throw new Error("sw.js: no const BUILD = 'BUILD_ID';");
const buildId = createHash('sha256').update(html + entryUrls.join()).digest('hex').slice(0, 16);
writeFileSync(join(site, 'sw.js'), swSrc.replace("const BUILD = 'BUILD_ID';", () => `const BUILD = '${buildId}';`)
  .replace("const ENTRIES = ['./'];", () => `const ENTRIES = ${JSON.stringify(['./', ...entryUrls.map((u) => '.' + u)])};`)
  .replace("const CATALOGS = [];", () => `const CATALOGS = ${JSON.stringify(catalogFiles)};`));

/* Static pages (no JavaScript), from site-strings/<lang>.json, at /privacy/ (English) and /<seg>/privacy/ (segOf) */
const staticUrls = [];
mkdirSync(join(site, 'proof'), { recursive: true });
for (const f of readdirSync(join(root, PROOF_DIR))) if (/\.(webp|pdf)$/.test(f)) cpSync(join(root, PROOF_DIR, f), join(site, 'proof', f));
for (const lang of langs()) {
  const s = strings(lang);
  for (const page of Object.keys(PAGES)) {
    if (page === 'app' || !pageLangs(page).includes(lang)) continue;
    const u = pagePath(lang, page);
    mkdirSync(join(site, u), { recursive: true });
    writeFileSync(join(site, u, 'index.html'), staticPage(s, page, { head: seo(s, page), analytics }));
    writeFileSync(join(site, u, 'index.md'), staticPageMarkdown(s, page, origin));
    staticUrls.push(u);
  }
}

/* Fonts: the first (primary) source of every regular/bold entry, verified by SRI */
const table = fontTable();
const wanted = fontSources();

const tarballs = new Map();
function tarball(pkgAtVer) {
  if (tarballs.has(pkgAtVer)) return tarballs.get(pkgAtVer);
  const [pkg, ver] = pkgAtVer.split('@');
  const file = join(cache, `${pkg}-${ver}.tgz`);
  if (!existsSync(file)) {
    const r = spawnSync('curl', ['-fsSL', '--retry', '3', '-o', file, `https://registry.npmjs.org/@expo-google-fonts/${pkg}/-/${pkg}-${ver}.tgz`], { stdio: 'inherit' });
    if (r.status) throw new Error('download failed: ' + pkgAtVer);
  }
  tarballs.set(pkgAtVer, file); return file;
}
let bytesTotal = 0, n = 0;
if (noFonts) { wanted.clear(); console.log('fonts: skipped (--no-fonts)'); }
for (const [src, sri] of wanted) {
  // Same naming as mirrorPath() in js/pdf.js: plain characters only (Cloudflare redirects paths with "@").
  const key = src[0], path = src.slice(2), out = join(site, mirrorPathOf(src).slice(1));
  mkdirSync(dirname(out), { recursive: true });
  let data;
  if (key === 'e') {
    const [pkgAtVer, ...rest] = path.split('/');
    const r = spawnSync('tar', ['-xzOf', tarball(pkgAtVer), 'package/' + rest.join('/')], { maxBuffer: 64 << 20 });
    if (r.status) throw new Error('not in tarball: ' + src);
    data = r.stdout;
  } else {
    const [repo, sha] = table.pins[key].split('@');
    const f = join(cache, createHash('sha1').update(src).digest('hex') + '.ttf');
    if (!existsSync(f)) {
      const r = spawnSync('curl', ['-fsSL', '--retry', '3', '-o', f, `https://raw.githubusercontent.com/${repo}/${sha}/${path}`], { stdio: 'inherit' });
      if (r.status) throw new Error('download failed: ' + src);
    }
    data = readFileSync(f);
  }
  if (sri) {
    const got = 'sha384-' + createHash('sha384').update(data).digest('base64');
    if (got !== sri) throw new Error(`integrity mismatch for ${src}: ${got} != ${sri}`);
  }
  writeFileSync(out, data);
  bytesTotal += data.length; n++;
}
console.log(`fonts: ${n} files, ${(bytesTotal / 1048576).toFixed(1)} MiB, all integrity-checked`);

/* Domain-anchored discovery files */
const r = spawnSync(process.execPath, [join(root, 'tools', 'build-well-known.mjs'), domain], { stdio: 'inherit' });
if (r.status) process.exit(r.status);
cpSync(join(root, '.well-known'), join(site, '.well-known'), { recursive: true });

/* robots.txt and sitemap.xml: the sitemap lists the public documents that were actually emitted into site/ */
writeFileSync(join(site, 'robots.txt'), `User-agent: *
Content-Signal: ${CONTENT_SIGNAL}
Allow: /

Sitemap: ${origin}/sitemap.xml
`);
const urls = ['/', ...entryUrls, ...staticUrls, '/llms.txt', '/llms-full.txt', '/AGENTS.md'];
for (const f of readdirSync(join(site, 'agents')).sort()) if (f.endsWith('.md')) urls.push('/agents/' + f);
urls.push('/skills/polyglot-cv/SKILL.md', '/schemas/polyglot-cv.schema.json');
for (const u of urls) if (u !== '/' && !existsSync(join(site, u))) throw new Error('sitemap: not emitted: ' + u);
const xml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/* Markdown for agents: every HTML page in the sitemap gets a .md next to it (/ → /index.md, /x.html → /x.md); the
   zone's URL rewrite rule (tools/cf-rules.json, applied by tools/cf-rules.mjs) serves it at the page's own URL when the
   request's Accept header asks for text/markdown. Plain description of the tool, no personal data. */
const pageMarkdown = {
  '/': () => {
    const abs = (md) => md.replace(/\]\((?!https?:|\/|#)([^)]+)\)/g, (m, p) => `](${origin}/${p})`);
    const llms = readFileSync(join(root, 'llms.txt'), 'utf8').replace(/\r/g, '');
    const [, title, intro, rest] = /^# ([^\n]+)\n+(> [^\n]+\n(?:\n?[^#\n][^\n]*\n)*)\n*([\s\S]*)$/.exec(llms) || [];
    if (!title || !rest) throw new Error('index.md: llms.txt does not have the expected "# title, > summary, sections" shape');
    return `# ${title}

${intro.trim()}

This Markdown describes the page at ${origin}/ for agents. That page is an interactive web app: a person opens it in a browser, types or imports their resume, and downloads the files. It works offline after the first visit; a single-file copy of it is at ${origin}/polyglot-cv.html. Nothing typed into it is sent to a server; only font files are downloaded (from this origin). The sample resumes it offers are fictitious.

## How an agent can help a person with it
- **In the page:** in browsers with WebMCP the page registers tools to read the open CV, change it, import and export; see [WebMCP tools](${origin}/agents/webmcp.md).
- **Without the page:** write a JSON Resume file that follows the [JSON Schema](${origin}/schemas/polyglot-cv.schema.json) and tell the person to open it in the app (Import, or drag it onto the page); every format is generated from it.

${abs(rest).trim()}

## More
- [llms.txt](${origin}/llms.txt) and [llms-full.txt](${origin}/llms-full.txt) (every agent document in one file)
- [AGENTS.md](${origin}/AGENTS.md): for agents that change the app's source code
`;
  },
};
// The app's entry page in another language: the same description for agents (agent-facing text stays English), saying
// which language its interface starts in.
for (const u of entryUrls) {
  const lang = appLangs().find((l) => pagePath(l, 'app') === u);
  pageMarkdown[u] = () => pageMarkdown['/']().replace(/\n\nThis Markdown describes the page at [^\n]*/, (m) => `${m}\n\nThis page (${origin}${u}) is the same app with its interface in ${new Intl.DisplayNames(['en'], { type: 'language' }).of(lang.replace(/-X[AB]$/, ''))}${/-X[AB]$/.test(lang) ? ' (a pseudo-locale for testing)' : ''} (language tag ${lang}); the English entry page is ${origin}/.`);
}
const htmlPages = urls.filter((u) => /(?:\/|\.html?)$/.test(u));
for (const u of htmlPages) {
  if (staticUrls.includes(u)) continue; // written with the page
  if (!pageMarkdown[u]) throw new Error('no Markdown version for the sitemap page ' + u + ' (add it to pageMarkdown)');
  writeFileSync(join(site, mdPath(u)), pageMarkdown[u]());
}
// Each HTML page lists its language versions (the same as its head's hreflang links), xhtml:link per Google's sitemap
// format for localized versions.
const pageOf = (u) => (u === '/' || entryUrls.includes(u) ? 'app' : Object.keys(PAGES).find((pg) => pg !== 'app' && pageLangs(pg).some((l) => pagePath(l, pg) === u)));
const sitemapAlt = (u) => { const pg = pageOf(u); return pg ? alternates(pg).map(([l, p]) => `\n    <xhtml:link rel="alternate" hreflang="${l}" href="${xml(origin + p)}"/>`).join('') : ''; };
writeFileSync(join(site, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.map((u) => `  <url><loc>${xml(origin + u)}</loc>${sitemapAlt(u)}${sitemapAlt(u) ? '\n  ' : ''}</url>`).join('\n')}
</urlset>
`);

/* Headers (Cloudflare static assets `_headers`) */
writeFileSync(join(site, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Link: </llms.txt>; rel="describedby"; type="text/markdown"

/fonts/mirror/*
  Cache-Control: public, max-age=31536000, immutable
  Access-Control-Allow-Origin: *

/og/*
  Cache-Control: public, max-age=31536000, immutable

/polyglot-cv.html
  Link: <${origin}/>; rel="canonical"

/sw.js
  Cache-Control: no-cache

/manifest.webmanifest
  Content-Type: application/manifest+json
${entryUrls.map((u) => `
${u}manifest.webmanifest
  Content-Type: application/manifest+json
`).join('')}
/.well-known/ai-catalog.json
  Content-Type: application/json
  Access-Control-Allow-Origin: *

/robots.txt
  Content-Type: text/plain; charset=utf-8

/sitemap.xml
  Content-Type: application/xml; charset=utf-8

/llms.txt
  Content-Type: text/markdown; charset=utf-8

/llms-full.txt
  Content-Type: text/markdown; charset=utf-8
${htmlPages.map((u) => `
${mdPath(u)}
  Content-Type: text/markdown; charset=utf-8
`).join('')}`);
console.log('site/ ready for', domain);
