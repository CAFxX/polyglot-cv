// The site's own words and pages, from one catalog per language (site-strings/<lang>.json).
//
// URL scheme (decided now, for proper i18n later): English, the default language, at the root (`/`, `/privacy/`); every
// other language under its BCP 47 tag (`/de/`, `/de/privacy/`, `/ja/…`). Each page names its canonical URL and, with
// <link rel="alternate" hreflang>, every language it exists in plus x-default (the English page). Only `en` exists
// today; adding site-strings/<lang>.json adds that language's static pages. The app page itself (`/`) is English only
// until the app's own interface is translated (APP_LANGS).
//
// Used by tools/build-agent-files.mjs (syncSources: the pitch in index.html, manifest.webmanifest, llms.txt and
// README.md, checked by CI to be up to date) and tools/build-site.mjs (the head of every deployed page, the static pages,
// their Markdown versions).
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_LANG = 'en';
export const APP_LANGS = ['en'];
/** page id → path below the language prefix */
export const PAGES = { app: '/', privacy: '/privacy/' };
export const OG_IMAGE = { file: 'assets/og-image-en.png', width: 1200, height: 630 };
export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

export const langs = () => readdirSync(join(root, 'site-strings')).filter((f) => /^[a-z]{2,3}(-[A-Za-z0-9]+)*\.json$/.test(f)).map((f) => f.slice(0, -5)).sort((a, b) => (a === DEFAULT_LANG ? -1 : b === DEFAULT_LANG ? 1 : a < b ? -1 : 1));
export const strings = (lang = DEFAULT_LANG) => JSON.parse(readFileSync(join(root, 'site-strings', lang + '.json'), 'utf8'));
/** The path of a page in a language: `/` and `/privacy/` for English, `/de/`, `/de/privacy/` for German. */
export const pagePath = (lang, page) => (lang === DEFAULT_LANG ? '' : '/' + lang) + PAGES[page];
/** The languages a page exists in. */
export const pageLangs = (page) => (page === 'app' ? APP_LANGS : langs().filter((l) => strings(l).pages && strings(l).pages[page]));

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsonInHtml = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

/** Title and description of a page. */
export function pageText(s, page) {
  if (page === 'app') return { title: s.title, description: s.description, ogTitle: s.headline };
  const p = s.pages[page];
  return { title: p.title, description: p.description, ogTitle: p.title };
}

/** schema.org WebApplication; origin-dependent fields only with { origin, ogImageUrl }. */
export function jsonLd(s, { origin, ogImageUrl } = {}) {
  const o = {
    '@context': 'https://schema.org', '@type': 'WebApplication', name: s.name,
    applicationCategory: 'BusinessApplication', operatingSystem: 'Any (web browser)',
    browserRequirements: 'A current web browser with JavaScript',
    description: s.description, inLanguage: s.lang, isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    featureList: s.featureList,
  };
  if (origin) o.url = origin + pagePath(s.lang, 'app');
  if (ogImageUrl) o.screenshot = ogImageUrl;
  return o;
}
export const jsonLdScript = (s, opts) => `<script type="application/ld+json">${jsonInHtml(jsonLd(s, opts))}</script>`;

/** The Cloudflare Web Analytics beacon (Cloudflare's snippet as given; deployed site only). */
export function analyticsSnippet(token) {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Error('CFWA token must be 32 hex digits');
  return `<!-- Cloudflare Web Analytics --><script type='module' src='${BEACON_SRC}' data-cf-beacon='{"token": "${token}"}'></script><!-- End Cloudflare Web Analytics -->`;
}

/** canonical, hreflang alternates, Open Graph and Twitter tags of a deployed page. */
export function headTags(s, page, { origin, ogImageUrl }) {
  const t = pageText(s, page), url = origin + pagePath(s.lang, page), others = pageLangs(page);
  const alt = others.map((l) => `<link rel="alternate" hreflang="${l}" href="${origin + pagePath(l, page)}">`);
  if (others.includes(DEFAULT_LANG)) alt.push(`<link rel="alternate" hreflang="x-default" href="${origin + pagePath(DEFAULT_LANG, page)}">`);
  const meta = (k, v, attr = 'property') => `<meta ${attr}="${k}" content="${esc(v)}">`;
  return [
    `<link rel="canonical" href="${url}">`, ...alt,
    meta('og:type', 'website'), meta('og:site_name', s.name), meta('og:locale', s.locale),
    ...others.filter((l) => l !== s.lang).map((l) => meta('og:locale:alternate', strings(l).locale)),
    meta('og:title', t.ogTitle), meta('og:description', t.description), meta('og:url', url),
    meta('og:image', ogImageUrl), meta('og:image:type', 'image/png'), meta('og:image:width', OG_IMAGE.width), meta('og:image:height', OG_IMAGE.height), meta('og:image:alt', s.ogImageAlt),
    meta('twitter:card', 'summary_large_image', 'name'), meta('twitter:title', t.ogTitle, 'name'), meta('twitter:description', t.description, 'name'),
    meta('twitter:image', ogImageUrl, 'name'), meta('twitter:image:alt', s.ogImageAlt, 'name'),
  ].join('\n');
}

/** A static page of the site (no JavaScript; the look of the app: its colours, type and bar). */
export function staticPage(s, page, { head = '', analytics = '' } = {}) {
  const p = s.pages[page], t = pageText(s, page), home = pagePath(s.lang, 'app');
  const body = p.sections.map((x) => `<section>\n<h2>${esc(x.heading)}</h2>\n${x.paragraphs.map((q) => `<p>${esc(q)}</p>`).join('\n')}\n</section>`).join('\n');
  return `<!DOCTYPE html>
<html lang="${s.lang}" dir="${s.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.description)}">
<meta name="theme-color" content="#1f5f6b" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1e2127" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/icons/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="alternate" type="text/markdown" href="${pagePath(s.lang, page)}index.md">
${head}
<style>
:root{color-scheme:light dark;--bg:#f4f2ee;--panel:#fff;--ink:#1d2026;--muted:#666d79;--line:#e1ded8;--accent:#1f5f6b;--accent-2:#e9f1f2;--ui:"Source Sans 3",-apple-system,"Segoe UI",system-ui,"Noto Sans",sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#14161a;--panel:#1e2127;--ink:#e8eaed;--muted:#a3aab6;--line:#363b45;--accent:#6cc4d3;--accent-2:#223a40}}
*{box-sizing:border-box}
body{margin:0;font:16px/1.55 var(--ui);color:var(--ink);background:var(--bg)}
.bar{display:flex;align-items:center;gap:8px;padding:8px 18px;min-height:61px;background:var(--panel);border-bottom:1px solid var(--line)}
.logo{color:var(--accent);font-family:Georgia,serif;font-size:22px;line-height:1}
.brand{font-weight:600;font-size:17px;color:inherit;text-decoration:none}
.spacer{flex:1}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:7px 13px;border-radius:8px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600}
@media (prefers-color-scheme:dark){.btn{color:#0a2227}}
main{max-width:44rem;margin:28px auto;padding:8px 28px 20px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
h1{font-size:28px;margin:18px 0 8px}
h2{font-size:19px;margin:26px 0 6px}
.lead{color:var(--muted)}
a{color:var(--accent)}
footer{max-width:44rem;margin:0 auto 40px;padding:0 28px;color:var(--muted);font-size:14px}
</style>
${analytics}
</head>
<body>
<header class="bar">
<span class="logo" aria-hidden="true">¶</span><a class="brand" href="${home}">${esc(s.name)}</a>
<span class="spacer"></span>
<a class="btn" href="${home}">${esc(s.nav.app)}</a>
</header>
<main>
<h1>${esc(p.heading)}</h1>
<p class="lead">${esc(p.description)}</p>
${body}
</main>
<footer><a href="${home}">${esc(s.name)}</a> · ${esc(s.headline)}</footer>
</body>
</html>
`;
}

/** The Markdown version of a static page (served at its URL for Accept: text/markdown). */
export function staticPageMarkdown(s, page, origin) {
  const p = s.pages[page];
  return `# ${p.heading}

> ${p.description}

${p.sections.map((x) => `## ${x.heading}\n\n${x.paragraphs.join('\n\n')}`).join('\n\n')}

[${s.name}](${origin + pagePath(s.lang, 'app')}): ${s.headline}
`;
}

/** The pitch as Markdown (README, llms.txt). */
export function pitchMarkdown(s) {
  return `> ${s.headline} ${s.description}

${s.proofPoints.map((x) => `- **${x.title}:** ${x.text}`).join('\n')}
- ${s.supporting} ${s.forward}

${s.audience}
`;
}

const replaceOnce = (text, re, to, what) => {
  const n = (text.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
  if (n !== 1) throw new Error(`${what}: expected one match of ${re}, found ${n}`);
  return text.replace(re, () => to);
};
const README_START = '<!-- pitch: generated from site-strings/en.json by tools/build-agent-files.mjs; edit it there -->';
const README_END = '<!-- /pitch -->';

/** The pitch, as each committed source carries it. file → text transformer. */
export function sourceEdits(s = strings(DEFAULT_LANG)) {
  return {
    'index.html': (t) => {
      t = replaceOnce(t, /<title>[^<]*<\/title>/, `<title>${esc(s.title)}</title>`, 'index.html title');
      t = replaceOnce(t, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(s.description)}">`, 'index.html description');
      return replaceOnce(t, /<script type="application\/ld\+json">.*?<\/script>/, jsonLdScript(s), 'index.html JSON-LD');
    },
    'manifest.webmanifest': (t) => replaceOnce(t, /^ {2}"description": "(?:[^"\\]|\\.)*",$/m, `  "description": ${JSON.stringify(s.description)},`, 'manifest description'),
    'llms.txt': (t) => replaceOnce(t, /(?<=^# [^\n]+\n\n)> [^\n]*\n\n(?:- [^\n]*\n)+\n[^\n#][^\n]*\n/, pitchMarkdown(s), 'llms.txt pitch'),
    'README.md': (t) => replaceOnce(t, new RegExp(README_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + README_END), `${README_START}\n${pitchMarkdown(s)}${README_END}`, 'README pitch'),
  };
}

/** Rewrites the pitch in the committed sources from the catalog; returns the files that changed. */
export function syncSources(write) {
  const changed = [];
  for (const [f, edit] of Object.entries(sourceEdits())) {
    const before = readFileSync(join(root, f), 'utf8'), after = edit(before);
    if (after !== before) { changed.push(f); if (write) write(f, after); }
  }
  return changed;
}
