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
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_LANG = 'en';
export const APP_LANGS = ['en'];
/** page id → path below the language prefix */
export const PAGES = { app: '/', privacy: '/privacy/', 'ats-friendly-resume': '/ats-friendly-resume/', proof: '/proof/' };
/** The static pages, in the order the footers list them. */
export const STATIC_PAGES = ['ats-friendly-resume', 'proof', 'privacy'];
/** The /proof/ page's evidence (tools/proof-assets.mjs): images, extracted text, the tools' versions. Served at /proof/. */
export const PROOF_DIR = 'assets/proof';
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

/** Inline markup of the catalog's page texts: **bold**, `code`, [text](href); {tool} placeholders from the proof manifest. */
const fill = (t, vars = {}) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const inline = (t, vars) => esc(fill(t, vars)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
const mdInline = (t, vars, origin) => fill(t, vars).replace(/\]\((\/[^)\s]*)\)/g, (m, p) => `](${origin}${p})`);

/** The evidence of the /proof/ page: { tools, images, text(id) } (null when assets/proof/ is missing). */
export function proofData() {
  const dir = join(root, PROOF_DIR);
  if (!existsSync(join(dir, 'manifest.json'))) return null;
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  return { tools: m.tools, commands: m.commands, images: m.images, text: (id) => readFileSync(join(dir, id + '.txt'), 'utf8').replace(/\n$/, '') };
}
const vars = (proof) => (proof ? { ...proof.tools, pdftotextCommand: proof.commands.pdftotext } : {});
const numbered = (t) => t.split('\n').map((l) => `<span>${esc(l)}</span>`).join('');

function figureHtml(s, p, id, proof, { eager = false, small = false } = {}) {
  const f = p.figures[id], L = p.labels, img = proof.images[id];
  const pre = (tid, label) => `<pre class="extract" tabindex="0" aria-label="${esc(label + ': ' + f.caption)}"><code>${numbered(proof.text(tid))}</code></pre>`;
  if (!img) return `<figure class="proof doc" id="${id}">\n<figcaption>${esc(f.caption)}</figcaption>\n<p class="label">${esc(L.docx)}</p>\n${pre(id, L.docx)}\n</figure>`;
  const image = `<img src="/proof/${id}.webp" width="${img.width}" height="${img.height}" alt="${esc(f.alt)}"${eager ? '' : ' loading="lazy"'} decoding="async">`;
  const raw = existsSync(join(root, PROOF_DIR, id + '.raw.txt')) ? `\n<details><summary>${esc(L.raw)}</summary>\n${pre(id + '.raw', L.raw)}\n</details>` : '';
  if (small) return `<figure class="proof small" id="${id}">\n<figcaption>${esc(f.caption)}</figcaption>\n<div class="sheet">${image}</div>\n<details><summary>${esc(L.text)}</summary>\n${pre(id, L.read)}\n</details>\n</figure>`;
  const pdf = existsSync(join(root, PROOF_DIR, id + '.pdf')) ? ` <a class="dl" href="/proof/${id}.pdf" aria-label="${esc(fill(L.pdfOf, { caption: f.caption }))}">${esc(L.pdf)}</a>` : '';
  return `<figure class="proof" id="${id}">\n<figcaption>${esc(f.caption)}${pdf}</figcaption>\n<div class="pair">\n<div><p class="label">${esc(L.seen)}</p><div class="sheet">${image}</div></div>\n<div><p class="label">${esc(L.read)}</p>${pre(id, L.read)}</div>\n</div>${raw}\n</figure>`;
}

function sectionHtml(s, p, x, proof, state) {
  const v = vars(proof), out = [`<section>`, `<h2>${esc(x.heading)}</h2>`];
  const fig = (id, o) => { const h = figureHtml(s, p, id, proof, { eager: !state.figures++, ...o }); return h; };
  for (const q of x.paragraphs || []) out.push(`<p>${inline(q, v)}</p>`);
  if (x.figure && proof) out.push(fig(x.figure));
  if (x.listIntro) out.push(`<p>${inline(x.listIntro, v)}</p>`);
  if (x.list) out.push(`<ul>\n${x.list.map((q) => `<li>${inline(q, v)}</li>`).join('\n')}\n</ul>`);
  if (x.checklist) out.push(`<ul class="checklist">\n${x.checklist.map((q) => `<li>${inline(q, v)}</li>`).join('\n')}\n</ul>`);
  for (const q of x.after || []) out.push(`<p>${inline(q, v)}</p>`);
  if (x.figures && proof) out.push(`<div class="figures">\n${x.figures.map((id) => fig(id, { small: true })).join('\n')}\n</div>`);
  out.push('</section>');
  return out.join('\n');
}

/** A static page of the site (no JavaScript; the look of the app: its colours, type and bar). */
export function staticPage(s, page, { head = '', analytics = '' } = {}) {
  const p = s.pages[page], t = pageText(s, page), home = pagePath(s.lang, 'app');
  const proof = p.figures ? proofData() : null, state = { figures: 0 };
  if (p.figures && !proof) throw new Error(`${page}: no ${PROOF_DIR}/manifest.json (run node tools/proof-assets.mjs)`);
  const body = p.sections.map((x) => sectionHtml(s, p, x, proof, state)).join('\n');
  const links = STATIC_PAGES.filter((x) => s.pages[x] && s.nav[x]).map((x) => x === page ? `<span aria-current="page">${esc(s.nav[x])}</span>` : `<a href="${pagePath(s.lang, x)}">${esc(s.nav[x])}</a>`);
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
:root{color-scheme:light dark;--bg:#f4f2ee;--panel:#fff;--ink:#1d2026;--muted:#666d79;--line:#e1ded8;--accent:#1f5f6b;--accent-2:#e9f1f2;--code:#f7f6f3;--ui:"Source Sans 3",-apple-system,"Segoe UI",system-ui,"Noto Sans",sans-serif;--mono:ui-monospace,"SFMono-Regular","JetBrains Mono","DejaVu Sans Mono",Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#14161a;--panel:#1e2127;--ink:#e8eaed;--muted:#a3aab6;--line:#363b45;--accent:#6cc4d3;--accent-2:#223a40;--code:#181a1f}}
*{box-sizing:border-box}
body{margin:0;font:16px/1.55 var(--ui);color:var(--ink);background:var(--bg)}
.bar{display:flex;align-items:center;gap:8px;padding:8px 18px;min-height:61px;background:var(--panel);border-bottom:1px solid var(--line)}
.logo{color:var(--accent);font-family:Georgia,serif;font-size:22px;line-height:1}
.brand{font-weight:600;font-size:17px;color:inherit;text-decoration:none}
.spacer{flex:1}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:7px 13px;border-radius:8px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600}
@media (prefers-color-scheme:dark){.btn{color:#0a2227}}
main{max-width:44rem;margin:28px auto;padding:8px 28px 20px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
main.wide{max-width:72rem}
main.wide>h1,main.wide>.lead,main.wide section>h2,main.wide section>p,main.wide section>ul{max-width:44rem}
h1{font-size:28px;line-height:1.2;margin:18px 0 8px}
h2{font-size:19px;line-height:1.3;margin:30px 0 6px}
.lead{color:var(--muted)}
a{color:var(--accent)}
li{margin:0 0 6px}
code{font-family:var(--mono);font-size:.88em;background:var(--code);border:1px solid var(--line);border-radius:4px;padding:0 3px}
.checklist{list-style:none;padding-inline-start:0}
.checklist li{position:relative;padding-inline-start:30px}
.checklist li::before{content:"";position:absolute;inset-inline-start:2px;top:4px;width:15px;height:15px;border:2px solid var(--accent);border-radius:4px}
figure.proof{margin:16px 0 8px;padding:14px 0 4px;border-top:1px solid var(--line)}
figcaption{font-weight:600;font-size:17px;margin-bottom:8px}
figcaption .dl{font-weight:400;font-size:15px;margin-inline-start:8px}
.label{margin:0 0 6px;font-size:14px;font-weight:600;color:var(--muted)}
.pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start}
.sheet{border:1px solid var(--line);border-radius:4px;overflow:hidden;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.06)}
.sheet img{display:block;width:100%;height:auto}
pre.extract{margin:0;max-height:52rem;overflow:auto;background:var(--code);border:1px solid var(--line);border-radius:6px;padding:10px 12px 10px 0;font:13px/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;counter-reset:ln}
pre.extract code{font:inherit;background:none;border:0;padding:0}
pre.extract span{display:block;padding-inline-start:3.4em;text-indent:-3.4em;min-height:1.5em}
pre.extract span::before{counter-increment:ln;content:counter(ln);display:inline-block;width:2.4em;margin-inline-end:1em;text-align:end;color:var(--muted);text-indent:0;user-select:none}
pre.extract:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
details{margin:10px 0 4px}
summary{cursor:pointer;color:var(--accent);font-weight:600;min-height:32px}
details pre.extract{margin-top:6px;max-height:32rem}
.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:20px;align-items:start}
.figures figure.proof{margin:8px 0 0;border-top:0;padding-top:0}
figure.small figcaption{font-size:16px}
footer{max-width:44rem;margin:0 auto 40px;padding:0 28px;color:var(--muted);font-size:14px}
footer nav{display:flex;flex-wrap:wrap;gap:4px 18px;margin-bottom:8px}
footer nav a,footer nav span{display:inline-block;padding:4px 0}
@media (max-width:760px){.pair{grid-template-columns:1fr}pre.extract{max-height:26rem;font-size:12px}main{margin:12px 8px;padding:4px 16px 16px}footer{padding:0 16px}h1{font-size:24px}}
</style>
${analytics}
</head>
<body>
<header class="bar">
<span class="logo" aria-hidden="true">¶</span><a class="brand" href="${home}">${esc(s.name)}</a>
<span class="spacer"></span>
<a class="btn" href="${home}">${esc(s.nav.app)}</a>
</header>
<main${proof ? ' class="wide"' : ''}>
<h1>${esc(p.heading)}</h1>
<p class="lead">${esc(p.description)}</p>
${body}
</main>
<footer>
<nav aria-label="${esc(s.name)}">${links.join('\n')}</nav>
<a href="${home}">${esc(s.name)}</a> · ${esc(s.headline)}
</footer>
</body>
</html>
`;
}

/** The deployed app page's footer: links to the static pages (tools/build-site.mjs; css/app.css .site-foot). */
export function siteFooter(s) {
  return `<footer class="site-foot"><nav aria-label="${esc(s.name)}">${STATIC_PAGES.filter((x) => s.pages[x] && s.nav[x]).map((x) => `<a href="${pagePath(s.lang, x)}">${esc(s.nav[x])}</a>`).join(' ')}</nav></footer>`;
}

/** The Markdown version of a static page (served at its URL for Accept: text/markdown). */
export function staticPageMarkdown(s, page, origin) {
  const p = s.pages[page], proof = p.figures ? proofData() : null, v = vars(proof), md = (t) => mdInline(t, v, origin);
  const fence = (t) => '```text\n' + t + '\n```';
  const fig = (id) => {
    const f = p.figures[id], L = p.labels, img = proof.images[id];
    if (!img) return `**${f.caption}**: ${L.docx}\n\n${fence(proof.text(id))}`;
    const raw = existsSync(join(root, PROOF_DIR, id + '.raw.txt')) ? `\n\n${L.raw}:\n\n${fence(proof.text(id + '.raw'))}` : '';
    const pdf = existsSync(join(root, PROOF_DIR, id + '.pdf')) ? ` ([${fill(L.pdfOf, { caption: f.caption })}](${origin}/proof/${id}.pdf))` : '';
    return `**${f.caption}**${pdf}\n\n![${f.alt}](${origin}/proof/${id}.webp)\n\n${L.read}:\n\n${fence(proof.text(id))}${raw}`;
  };
  const section = (x) => [`## ${x.heading}`, ...(x.paragraphs || []).map(md), ...(x.figure && proof ? [fig(x.figure)] : []),
    ...(x.listIntro ? [md(x.listIntro)] : []), ...(x.list ? [x.list.map((q) => '- ' + md(q)).join('\n')] : []), ...(x.checklist ? [x.checklist.map((q) => '- [ ] ' + md(q)).join('\n')] : []),
    ...(x.after || []).map(md), ...(x.figures && proof ? x.figures.map(fig) : [])].join('\n\n');
  return `# ${p.heading}

> ${p.description}

${p.sections.map(section).join('\n\n')}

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
