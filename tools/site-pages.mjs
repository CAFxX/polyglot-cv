// The site's own words and pages, from one catalog per language (site-strings/<lang>.json).
//
// URL scheme (decided now, for proper i18n later): English, the default language, at the root (`/`, `/privacy/`); every
// other language under its catalog's name in lower case (segOf: `/de/`, `/de/privacy/`, `/ja/…`, `/zh-hant/…`; hreflang and
// lang keep the tag's case, zh-Hant). Each page names its canonical URL and, with
// <link rel="alternate" hreflang>, every language it exists in plus x-default (the English page, or the page itself when
// it exists in one language only). A page exists in the languages whose catalog has it: the form pages (FORM_PAGES) are
// written natively for one audience each (/ja/rirekisho/, /de/lebenslauf/, /us-federal-resume/ …), so each has one
// language. The app has one entry page per language of its interface (appLangs(): a UI catalog js/i18n/ui-<lang>.js and
// a site-strings/<lang>.json with the app's pitch): `/` in English (also x-default), `/<seg>/app/` in every other
// language, each the whole app with its interface preset to that language (tools/build-site.mjs), all in one hreflang
// cluster; pages in a language without an entry page link to the English app.
//
// Used by tools/build-agent-files.mjs (syncSources: the pitch in index.html, manifest.webmanifest, llms.txt and
// README.md, checked by CI to be up to date) and tools/build-site.mjs (the head of every deployed page, the static pages,
// their Markdown versions).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_LANG = 'en';
/** What a site-strings catalog needs for the app's entry page in its language. */
export const APP_KEYS = ['title', 'description', 'headline', 'ogImageAlt', 'featureList', 'locale', 'dir', 'name'];
/** The messages a page needs in a language other than its interface's (PCV.ui.tIn: a new CV's title and the names of
 *  layouts in it, a copy's title, an imported CV's title, written in the CV's language; the suggestion of another entry
 *  page, written in that language): the deployed entry pages carry these of every language, and each language's other
 *  messages only when it is shown (js/ui.js loads js/i18n/ui-<lang>.js). tests/i18n.mjs checks every tIn key is here. */
export const TIN_KEYS = ['cv.titleApplying', 'cv.titleDefault', 'cv.copyTitle', 'import.cvTitle', 'lang.suggest', 'lang.suggestOpen', 'notice.dismiss'];
export const isTinKey = (k) => TIN_KEYS.includes(k) || /^layout\.[\w-]+\.label$/.test(k);
/** The interface's real languages (a catalog js/i18n/ui-<lang>.js each), English first. */
export const uiLangs = () => readdirSync(join(root, 'js', 'i18n')).map((f) => /^ui-([\w-]+)\.js$/.exec(f)).filter(Boolean).map((m) => m[1]).sort((a, b) => (a === DEFAULT_LANG ? -1 : b === DEFAULT_LANG ? 1 : a < b ? -1 : 1));
/** Pseudo-locales (js/ui.js) a test build may add as entry pages (PCV_TEST_APP_LANGS=en-XA,ar-XB): never deployed. */
export const PSEUDO_LANGS = ['en-XA', 'ar-XB'];
const testLangs = () => String(process.env.PCV_TEST_APP_LANGS || '').split(',').map((x) => x.trim()).filter((x) => PSEUDO_LANGS.includes(x));
/** The languages of the app's interface that have an entry page: a UI catalog and the app's pitch in site-strings/. */
export const appLangs = () => langs().filter((l) => (l === DEFAULT_LANG || existsSync(join(root, 'js', 'i18n', `ui-${l}.js`))) && APP_KEYS.every((k) => strings(l)[k] != null))
  .concat(testLangs());
/** page id → path below the language prefix */
export const PAGES = {
  app: '/', privacy: '/privacy/', 'ats-friendly-resume': '/ats-friendly-resume/', proof: '/proof/',
  rirekisho: '/rirekisho/', 'shokumu-keirekisho': '/shokumu-keirekisho/', lebenslauf: '/lebenslauf/', iryeokseo: '/iryeokseo/',
  'us-federal-resume': '/us-federal-resume/', 'europass-cv': '/europass-cv/',
};
/** The static pages about the site and résumé parsing, in the order the footers list them (English). */
export const STATIC_PAGES = ['ats-friendly-resume', 'proof', 'privacy'];
/** The form pages (one per national form or format, each in the language of its audience), in the order the footers'
 *  "Forms" list gives them. Each names the app layout its button opens (`/?layout=<id>`, js/app.js). */
export const FORM_PAGES = ['rirekisho', 'shokumu-keirekisho', 'lebenslauf', 'iryeokseo', 'us-federal-resume', 'europass-cv'];
/** The /proof/ page's evidence (tools/proof-assets.mjs): images, extracted text, the tools' versions. Served at /proof/. */
export const PROOF_DIR = 'assets/proof';
export const OG_IMAGE = { file: 'assets/og-image-en.png', width: 1200, height: 630 };
/** A form page's own link-preview image (tools/og-image.mjs), same size. */
export const ogImageFile = (page) => (FORM_PAGES.includes(page) ? `assets/og-image-${page}.png` : OG_IMAGE.file);
export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

const realLangs = () => readdirSync(join(root, 'site-strings')).filter((f) => /^[a-z]{2,3}(-[A-Za-z0-9]+)*\.json$/.test(f)).map((f) => f.slice(0, -5)).sort((a, b) => (a === DEFAULT_LANG ? -1 : b === DEFAULT_LANG ? 1 : a < b ? -1 : 1));
export const langs = () => realLangs().concat(testLangs());
/** A language's BCP 47 tag in pages and hreflang (its catalog's `tag`, else its name: zh → zh-Hans; paths keep the name). */
export const tagOf = (lang) => strings(lang).tag || lang;
/** A language's site catalog. A pseudo-locale's (test builds) is the English one with the app's pitch pseudo-localized. */
export function strings(lang = DEFAULT_LANG) {
  if (PSEUDO_LANGS.includes(lang)) {
    const en = strings(DEFAULT_LANG), ui = uiFor(lang), ps = (x) => ui.t ? ui.pseudo(lang, x) : x;
    return Object.assign({}, en, { lang, locale: lang.replace('-', '_'), dir: ui.dirOf(lang), pages: {}, nav: en.nav,
      title: ps(en.title), description: ps(en.description), headline: ps(en.headline), ogImageAlt: ps(en.ogImageAlt) });
  }
  if (!stringsCache.has(lang)) stringsCache.set(lang, deepFreeze(JSON.parse(readFileSync(join(root, 'site-strings', lang + '.json'), 'utf8'))));
  return stringsCache.get(lang);
}
/** (read once per process: the site's build asks for a language's catalog thousands of times; frozen, as it is shared) */
const stringsCache = new Map();
const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };
/** A language's path segment: its name in lower case (zh-Hant → /zh-hant/, as URLs are usually written; tags keep their case). */
export const segOf = (lang) => String(lang).toLowerCase();
/** The path of a page in a language: `/` and `/privacy/` for English, `/de/privacy/` for German; the app's entry page in
 *  another language is `/<seg>/app/` (segOf; `/de/` stays free for a German home page). */
export const pagePath = (lang, page) => (page === 'app' && lang !== DEFAULT_LANG ? `/${segOf(lang)}/app/` : (lang === DEFAULT_LANG ? '' : '/' + segOf(lang)) + PAGES[page]);
/** The languages a page exists in. */
export const pageLangs = (page) => (page === 'app' ? appLangs() : realLangs().filter((l) => strings(l).pages && strings(l).pages[page]));
/** The app's address from a page in `lang`: its own entry page once the interface exists in that language, else `/`. */
export const appPath = (lang) => pagePath(appLangs().includes(lang) ? lang : DEFAULT_LANG, 'app');
/** A page's hreflang alternates: [[hreflang, path]] for every language it exists in, then x-default (the English page,
 *  or the page itself when it exists in one language only). The head's <link rel="alternate"> and the sitemap's
 *  <xhtml:link> both list exactly these. */
export function alternates(page) {
  const ls = pageLangs(page), out = ls.map((l) => [tagOf(l), pagePath(l, page)]);
  const xDefault = ls.includes(DEFAULT_LANG) ? DEFAULT_LANG : ls.length === 1 ? ls[0] : null;
  if (xDefault) out.push(['x-default', pagePath(xDefault, page)]);
  return out;
}

/* ---------- the app's interface catalogs (js/ui.js) in Node: words of the entry pages ---------- */
const uiCache = new Map();
/** PCV.ui with every catalog, set to `lang` (a fresh context per language). */
export function uiFor(lang = DEFAULT_LANG) {
  if (uiCache.has(lang)) return uiCache.get(lang);
  const window = {}; window.window = window;
  const ctx = vm.createContext({ window, Intl, console, URLSearchParams });
  vm.runInContext(readFileSync(join(root, 'js', 'ui.js'), 'utf8'), ctx);
  for (const f of readdirSync(join(root, 'js', 'i18n')).filter((x) => /^ui-[\w-]+\.js$/.test(x)).sort()) vm.runInContext(readFileSync(join(root, 'js', 'i18n', f), 'utf8'), ctx);
  const ui = window.PCV.ui;
  ui.setLang(lang);
  uiCache.set(lang, ui);
  return ui;
}
/** A label's colon: French puts a no-break space before it; Chinese and Japanese write it full width. */
const colon = (lang) => { const b = String(lang).split('-')[0]; return b === 'fr' ? '\u00a0:' : b === 'zh' || b === 'ja' ? '：' : ':'; };
const attrEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const textEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** The app's static HTML (index.html) with its [data-i18n] text and [data-i18n-attr] attributes in `lang`, as js/ui.js's
 *  apply() writes them at run time (the elements hold only text). */
export function localizeHtml(html, lang) {
  const ui = uiFor(lang);
  let out = html.replace(/(<(\w+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, key, text, close) => open + textEsc(ui.t(key)) + close);
  out = out.replace(/<\w+\b[^>]*\sdata-i18n-attr="([^"]+)"[^>]*>/g, (tag, spec) => {
    for (const pair of spec.split(';').map((x) => x.trim()).filter(Boolean)) {
      const i = pair.indexOf(':'), name = pair.slice(0, i).trim(), key = pair.slice(i + 1).trim();
      const re = new RegExp(`(\\s${name}=")[^"]*(")`);
      tag = re.test(tag) ? tag.replace(re, (x, a, b) => a + attrEsc(ui.t(key)) + b) : tag.replace(/>$/, ` ${name}="${attrEsc(ui.t(key))}">`);
    }
    return tag;
  });
  return out;
}
/** A form page: { page, lang, s (its catalog), p (its texts), path, layout } (each exists in one language). */
export function formPage(page) {
  const [lang, ...more] = pageLangs(page);
  if (!lang || more.length) throw new Error(`form page ${page}: in ${lang ? [lang, ...more].join(', ') : 'no'} language(s), want exactly one`);
  const s = strings(lang), p = s.pages[page];
  return { page, lang, s, p, path: pagePath(lang, page), layout: p.layout || 'default' };
}
/** The app opened ready for a layout (js/app.js reads ?layout= once and removes it from the address). */
export const layoutHref = (lang, layout) => `${appPath(lang)}?layout=${encodeURIComponent(layout)}`;
/** Every static page of every language: [lang, page, path], in footer order. */
export const staticPaths = () => realLangs().flatMap((l) => Object.keys(PAGES).filter((p) => p !== 'app' && pageLangs(p).includes(l)).map((p) => [l, p, pagePath(l, p)]));
/** The language and page id of a site path ('/' → app), or null. */
export function pageAt(path) {
  const app = appLangs().find((l) => pagePath(l, 'app') === path);
  if (app) return { lang: app, page: 'app' };
  const hit = staticPaths().find(([, , u]) => u === path);
  return hit ? { lang: hit[0], page: hit[1] } : null;
}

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
    description: s.description, inLanguage: tagOf(s.lang), isAccessibleForFree: true,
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
export function headTags(s, page, { origin, ogImageUrl, ogImageAlt = (page !== 'app' && s.pages[page].ogImageAlt) || s.ogImageAlt }) {
  const t = pageText(s, page), url = origin + pagePath(s.lang, page), others = pageLangs(page);
  // every language of the page, then x-default: the English page; a page in one language only is its own default
  const alt = alternates(page).map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${origin + u}">`);
  const meta = (k, v, attr = 'property') => `<meta ${attr}="${k}" content="${esc(v)}">`;
  return [
    `<link rel="canonical" href="${url}">`, ...alt,
    meta('og:type', 'website'), meta('og:site_name', s.name), meta('og:locale', s.locale),
    ...others.filter((l) => l !== s.lang).map((l) => meta('og:locale:alternate', strings(l).locale)),
    meta('og:title', t.ogTitle), meta('og:description', t.description), meta('og:url', url),
    meta('og:image', ogImageUrl), meta('og:image:type', 'image/png'), meta('og:image:width', OG_IMAGE.width), meta('og:image:height', OG_IMAGE.height), meta('og:image:alt', ogImageAlt),
    meta('twitter:card', 'summary_large_image', 'name'), meta('twitter:title', t.ogTitle, 'name'), meta('twitter:description', t.description, 'name'),
    meta('twitter:image', ogImageUrl, 'name'), meta('twitter:image:alt', ogImageAlt, 'name'),
  ].join('\n');
}

/** Inline markup of the catalog's page texts: **bold**, `code`, [text](href); {tool} placeholders from the proof manifest. */
const fill = (t, vars = {}) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
// (short inline code is never split; a run of CJK in a page of another language is kept on one line, as one name)
const CJK_RUN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]{2,12}/g;
/** dir="ltr" for code (and the extracted text) on a right-to-left page: code reads left to right (nothing on a left-to-right one). */
const ltrIn = (lang) => (uiFor(DEFAULT_LANG).dirOf(lang) === 'rtl' ? ' dir="ltr"' : '');
const inline = (t, vars, lang) => esc(fill(t, vars)).replace(CJK_LANGS[lang] ? /(?!)/ : CJK_RUN, (m) => `<span class="nobr">${m}</span>`).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, (m, c) => (c.length <= 24 ? `<code${ltrIn(lang)} class="nobr">${c}</code>` : `<code${ltrIn(lang)}>${c}</code>`)).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, href) => `<a href="${localHref(lang, href)}">${text}</a>`);
const mdInline = (t, vars, origin, lang) => fill(t, vars).replace(/\]\((\/[^)\s]*)\)/g, (m, p) => `](${origin}${localHref(lang, p)})`);
/** A site link (`/proof/`, `/`, `/privacy/#x`) as a page in `lang` links it: that language's version of the page where it
 *  exists (the app: its entry page in that language), else the link as written (files, pages in one language). */
export function localHref(lang, href) {
  if (!lang || lang === DEFAULT_LANG || !href.startsWith('/') || href.startsWith('//')) return href;
  const [, path, rest] = /^([^?#]*)(.*)$/.exec(href);
  const hit = pageAt(path);
  if (!hit || hit.lang !== DEFAULT_LANG) return href;
  if (hit.page === 'app') return appPath(lang) + rest;
  return pageLangs(hit.page).includes(lang) ? pagePath(lang, hit.page) + rest : href;
}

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
  const pre = (tid, label) => `<pre class="extract"${ltrIn(s.lang)} tabindex="0" aria-label="${esc(label + ': ' + f.caption)}"><code>${numbered(proof.text(tid))}</code></pre>`;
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
  for (const q of x.paragraphs || []) out.push(`<p>${inline(q, v, s.lang)}</p>`);
  if (x.figure && proof) out.push(fig(x.figure));
  if (x.listIntro) out.push(`<p>${inline(x.listIntro, v, s.lang)}</p>`);
  if (x.list) out.push(`<ul>\n${x.list.map((q) => `<li>${inline(q, v, s.lang)}</li>`).join('\n')}\n</ul>`);
  if (x.checklist) out.push(`<ul class="checklist">\n${x.checklist.map((q) => `<li>${inline(q, v, s.lang)}</li>`).join('\n')}\n</ul>`);
  for (const q of x.after || []) out.push(`<p>${inline(q, v, s.lang)}</p>`);
  if (x.figures && proof) out.push(`<div class="figures">\n${x.figures.map((id) => fig(id, { small: true })).join('\n')}\n</div>`);
  out.push('</section>');
  return out.join('\n');
}

/* CJK text on the Japanese and Korean pages: the reader's own fonts first (by family, then each face by its full or
 * PostScript name: macOS/iOS, Windows, Android, Noto CJK), the site's own mirror of Noto Sans JP / KR (tools/build-site.mjs,
 * fonts/mirror/) only where none of them is installed; never a third-party font host. Regular weight only (headings are
 * synthesised bold), so at most one file per script. Other pages declare no web font (their footers name the forms in
 * English, and CJK samples on /proof/ use the reader's fonts), so they never download one. */
export const CJK_LANGS = { ja: 'jp', ko: 'kr', zh: 'sc', 'zh-Hant': 'tc' };
/** The faces a CJK page uses, first its own, then the one for the other script it quotes (a Japanese form's kana). */
export const cjkFaces = (lang) => (CJK_LANGS[lang] === 'sc' || CJK_LANGS[lang] === 'tc' ? [CJK_LANGS[lang], 'jp'] : ['jp', 'kr']);
const CJK_FONTS = {
  jp: { face: 'PCV JP', families: ['Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Yu Gothic', 'YuGothic', 'Meiryo', 'Noto Sans CJK JP', 'Noto Sans JP'],
    local: ['Hiragino Sans W3', 'HiraginoSans-W3', 'Hiragino Kaku Gothic ProN W3', 'HiraKakuProN-W3', 'Yu Gothic UI Regular', 'YuGothicUI-Regular', 'Yu Gothic Regular', 'YuGothic-Regular', 'Meiryo', 'Noto Sans CJK JP Regular', 'NotoSansCJKjp-Regular', 'Noto Sans JP Regular', 'NotoSansJP-Regular', 'Source Han Sans JP Regular', 'SourceHanSansJP-Regular'],
    range: 'U+3000-30FF, U+3190-319F, U+31F0-31FF, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF00-FFEF' },
  kr: { face: 'PCV KR', families: ['Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans CJK KR', 'Noto Sans KR'],
    local: ['Apple SD Gothic Neo Regular', 'AppleSDGothicNeo-Regular', 'Malgun Gothic', 'MalgunGothic', 'Noto Sans CJK KR Regular', 'NotoSansCJKkr-Regular', 'Noto Sans KR Regular', 'NotoSansKR-Regular', 'Source Han Sans KR Regular', 'SourceHanSansKR-Regular'],
    range: 'U+1100-11FF, U+3000-303F, U+3130-318F, U+3200-32FF, U+A960-A97F, U+AC00-D7AF, U+D7B0-D7FF, U+4E00-9FFF, U+FF00-FFEF' },
  sc: { face: 'PCV SC', families: ['PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Noto Sans SC', 'Source Han Sans SC'],
    local: ['PingFangSC-Regular', 'PingFang SC Regular', 'Microsoft YaHei UI', 'MicrosoftYaHeiUI', 'Microsoft YaHei', 'MicrosoftYaHei', 'Noto Sans CJK SC Regular', 'NotoSansCJKsc-Regular', 'Noto Sans SC Regular', 'NotoSansSC-Regular', 'Source Han Sans SC Regular', 'SourceHanSansSC-Regular'],
    range: 'U+3000-303F, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF00-FFEF' },
  tc: { face: 'PCV TC', families: ['PingFang TC', 'Microsoft JhengHei UI', 'Microsoft JhengHei', 'Noto Sans CJK TC', 'Noto Sans TC', 'Source Han Sans TC', 'PingFang HK', 'Noto Sans CJK HK'],
    local: ['PingFangTC-Regular', 'PingFang TC Regular', 'Microsoft JhengHei UI', 'MicrosoftJhengHeiUI', 'Microsoft JhengHei', 'MicrosoftJhengHei', 'Noto Sans CJK TC Regular', 'NotoSansCJKtc-Regular', 'Noto Sans TC Regular', 'NotoSansTC-Regular', 'Source Han Sans TC Regular', 'SourceHanSansTC-Regular'],
    range: 'U+3000-303F, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF00-FFEF' },
};
/** js/font-table.js's table. */
export const fontTable = () => JSON.parse(readFileSync(join(root, 'js', 'font-table.js'), 'utf8').match(/PCV\.FONT_TABLE = (\{.*\});/s)[1]);
/** Every font the app can use: its primary source ("e:pkg@ver/…", "N:path" …) → SRI hash or null (the site's mirror). */
export function fontSources() {
  const table = fontTable(), pdfSrc = readFileSync(join(root, 'js', 'pdf.js'), 'utf8'), lists = [];
  for (const e of table.scripts) if (e[1]) lists.push(e[2], e[3] || []);
  for (const v of Object.values(table.cjk)) lists.push(v.r, v.b || []);
  // Specs written directly in js/pdf.js: npm('pkg@ver', 'weight', 'Prefix') helpers and literal ['e:…', 'sha384-…'] pairs
  for (const m of pdfSrc.matchAll(/npm\('([^']+)', '([^']+)', '([^']+)'\)/g)) lists.push([[`e:${m[1]}/${m[2]}/${m[3]}_${m[2]}.ttf`]]);
  for (const m of pdfSrc.matchAll(/\['([eNGC]:[^']+)', '(sha384-[^']+)'\]/g)) lists.push([[m[1], m[2]]]);
  const wanted = new Map();
  for (const l of lists) if (l && l.length) wanted.set(l[0][0], l[0][1] || null);
  return wanted;
}
/** A source's path on the site (/fonts/mirror/…): mirrorPath() in js/pdf.js (plain characters only). */
export const mirrorPathOf = (src) => '/fonts/mirror/' + src[0] + '/' + decodeURIComponent(src.slice(2)).replace(/[^A-Za-z0-9._/-]/g, '_');
/** A source's CDN address (the app's own fallback order, first mirror). */
export function cdnUrlOf(src) {
  const k = src[0], p = src.slice(2);
  if (k === 'e') return 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/' + p;
  const [repo, sha] = fontTable().pins[k].split('@');
  return `https://cdn.jsdelivr.net/gh/${repo}@${sha}/${p}`;
}
/** The mirror path (fonts/mirror/…, as tools/build-site.mjs writes it) of the primary regular source of a CJK font. */
export function cjkFontPath(key) {
  const t = JSON.parse(readFileSync(join(root, 'js', 'font-table.js'), 'utf8').match(/PCV\.FONT_TABLE = (\{.*\});/s)[1]);
  const src = t.cjk[key].r[0][0]; // same naming as mirrorPath() in js/pdf.js
  return '/fonts/mirror/' + src[0] + '/' + decodeURIComponent(src.slice(2)).replace(/[^A-Za-z0-9._/-]/g, '_');
}
const quoteFont = (f) => `"${f}"`;
function cjkCss(lang) {
  if (!CJK_LANGS[lang]) return `:root{--cjk:${[...CJK_FONTS.jp.families, ...CJK_FONTS.kr.families].map(quoteFont).join(',')}}`;
  // (Chinese pages: their script's faces first, Simplified or Traditional, then the Japanese ones for the kana of a Japanese form's name)
  const used = cjkFaces(lang);
  const faces = used.map((k) => [k, CJK_FONTS[k]]).map(([k, f]) => `@font-face{font-family:"${f.face}";font-style:normal;font-weight:400;font-display:swap;src:${f.local.map((n) => `local("${n}")`).join(',')},url("${cjkFontPath(k)}") format("truetype");unicode-range:${f.range}}`);
  const stack = (first, second) => [...first.families, first.face, ...second.families, second.face].map(quoteFont).join(',');
  if (used[1] === 'jp') return [...faces, `:root{--cjk:${stack(CJK_FONTS[used[0]], CJK_FONTS.jp)}}`].join('\n');
  return [...faces,
    `:root{--cjk:${stack(CJK_FONTS.jp, CJK_FONTS.kr)}}`,
    `:lang(ko){--cjk:${stack(CJK_FONTS.kr, CJK_FONTS.jp)}}`].join('\n');
}
const ui = '"Source Sans 3",-apple-system,"Segoe UI",system-ui,"Noto Sans",var(--cjk),sans-serif';

/** The footers' links: the site's own pages (in the footer's language where they exist, else English), then every form page. A form page is named in its own language
 *  on pages of that language, else in the footer's language when its catalog names it, else in English (so a page in
 *  another script never needs a CJK font for its footer). */
function footerLinks(s, current) {
  const en = strings(DEFAULT_LANG);
  const link = (lang, page, label, labelLang) => {
    const u = pagePath(lang, page), l = labelLang === s.lang ? '' : ` lang="${tagOf(labelLang)}"`;
    return u === current ? `<span aria-current="page"${l}>${esc(label)}</span>` : `<a href="${u}"${l}${lang === s.lang ? '' : ` hreflang="${tagOf(lang)}"`}>${esc(label)}</a>`;
  };
  return {
    site: STATIC_PAGES.filter((x) => en.pages[x] && en.nav[x]).map((x) => (pageLangs(x).includes(s.lang) && s.nav[x] ? link(s.lang, x, s.nav[x], s.lang) : link(DEFAULT_LANG, x, en.nav[x], DEFAULT_LANG))),
    forms: FORM_PAGES.map((x) => {
      const f = formPage(x), [label, ll] = f.lang === s.lang ? [f.s.nav[x], f.lang] : s.nav[x] ? [s.nav[x], s.lang] : [en.nav[x], DEFAULT_LANG];
      return link(f.lang, x, label, ll);
    }),
  };
}

/** A static page of the site (no JavaScript; the look of the app: its colours, type and bar). */
export function staticPage(s, page, { head = '', analytics = '' } = {}) {
  const p = s.pages[page], t = pageText(s, page), home = appPath(s.lang), current = pagePath(s.lang, page);
  const proof = p.figures ? proofData() : null, state = { figures: 0 };
  if (p.figures && !proof) throw new Error(`${page}: no ${PROOF_DIR}/manifest.json (run node tools/proof-assets.mjs)`);
  const form = FORM_PAGES.includes(page);
  const cta = form ? `<p class="cta"><a class="btn" href="${esc(layoutHref(s.lang, p.layout || 'default'))}">${esc(p.cta)}</a></p>${p.ctaNote ? `\n<p class="note">${inline(p.ctaNote, {}, s.lang)}</p>` : ''}` : '';
  const faq = p.faq && p.faq.length ? `\n<section class="faq">\n<h2>${esc(s.nav.faq)}</h2>\n${p.faq.map((x) => `<h3>${esc(x.q)}</h3>\n<p>${inline(x.a, {}, s.lang)}</p>`).join('\n')}\n</section>` : '';
  const body = p.sections.map((x) => sectionHtml(s, p, x, proof, state)).join('\n') + faq + (cta ? '\n' + cta : '');
  const f = footerLinks(s, current);
  return `<!DOCTYPE html>
<html lang="${tagOf(s.lang)}" dir="${s.dir}">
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
:root{color-scheme:light dark;--bg:#f4f2ee;--panel:#fff;--ink:#1d2026;--muted:#666d79;--line:#e1ded8;--accent:#1f5f6b;--accent-2:#e9f1f2;--code:#f7f6f3;--mono:ui-monospace,"SFMono-Regular","JetBrains Mono","DejaVu Sans Mono",Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#14161a;--panel:#1e2127;--ink:#e8eaed;--muted:#a3aab6;--line:#363b45;--accent:#6cc4d3;--accent-2:#223a40;--code:#181a1f}}
${cjkCss(s.lang)}
*{box-sizing:border-box}
body{margin:0;font:16px/1.55 ${ui};color:var(--ink);background:var(--bg)}
:lang(ja),:lang(ko),:lang(zh){font-family:${ui};line-break:strict}
:lang(ja) main,:lang(ko) main,:lang(zh) main{line-height:1.75}
:lang(ar){font-family:"Source Sans 3","Segoe UI","Geeza Pro","Noto Sans Arabic","Noto Naskh Arabic",-apple-system,system-ui,"Noto Sans",sans-serif}
:lang(ar) main{line-height:1.7}
:lang(ko){word-break:keep-all;overflow-wrap:anywhere}
:lang(ja){word-break:auto-phrase}
:where(:root:not(:lang(ja)):not(:lang(zh)):not(:lang(ko)) :is(p,li,a,span,strong,em,figcaption,h1,h2,h3,dd,dt,summary,th,td):not(:is(pre,code) *)){word-break:keep-all}
:is(:lang(ja),:lang(ko),:lang(zh),:lang(ar)) code{font-family:var(--mono)}
h1,h2,h3,figcaption,summary{text-wrap:balance}
main p,main li{text-wrap:pretty}
:is(:lang(de),:lang(fr),:lang(es),:lang(it),:lang(pt),:lang(nl)) main{hyphenate-limit-chars:10 5 5}
:is(:lang(de),:lang(fr),:lang(es),:lang(it),:lang(pt),:lang(nl)) main :where(p,li){hyphens:auto;-webkit-hyphens:auto}
:is(:lang(de),:lang(fr),:lang(es),:lang(it),:lang(pt),:lang(nl)) :is(h1,h2,h3,figcaption,a,code,strong,.nobr){hyphens:manual;-webkit-hyphens:manual}
:is(:lang(de),:lang(fr),:lang(es),:lang(it),:lang(pt),:lang(nl)) :is(h1,h2,h3,figcaption){overflow-wrap:anywhere}
code.nobr,.nobr{white-space:nowrap}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 18px;min-height:61px;background:var(--panel);border-bottom:1px solid var(--line)}
.logo{color:var(--accent);font-family:Georgia,serif;font-size:22px;line-height:1}
.brand{font-weight:600;font-size:17px;color:inherit;text-decoration:none;white-space:nowrap}
.spacer{flex:1}
.bar>.btn{margin-inline-start:auto}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:7px 13px;border-radius:8px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600;white-space:nowrap} /* (one line; where the bar has no room, the button goes under the name, end-aligned) */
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
footer .foot-h{font-weight:600}
.cta{margin:24px 0 8px}
.note{font-size:14px;color:var(--muted)}
.faq h3{font-size:16px;line-height:1.4;margin:18px 0 4px}
@media (max-width:560px){.bar .bar-cta{display:none}}
@media (max-width:760px){.pair{grid-template-columns:1fr}pre.extract{max-height:26rem;font-size:12px}main{margin:12px 8px;padding:4px 16px 16px}footer{padding:0 16px}h1{font-size:24px}}
</style>
${analytics}
</head>
<body>
<header class="bar">
<span class="logo" aria-hidden="true">¶</span><a class="brand" href="${home}">${esc(s.name)}</a>
<span class="spacer"></span>
${form ? `<a class="btn bar-cta" href="${esc(layoutHref(s.lang, p.layout || 'default'))}">${esc(p.cta)}</a>` : `<a class="btn" href="${home}">${esc(s.nav.app)}</a>`}
</header>
<main${proof ? ' class="wide"' : ''}>
<h1>${esc(p.heading)}</h1>
<p class="lead">${esc(p.intro || p.description)}</p>
${cta ? cta + '\n' : ''}${body}
</main>
<footer>
<nav aria-label="${esc(s.name)}">${f.site.join('\n')}</nav>
<nav aria-labelledby="foot-forms"><span class="foot-h" id="foot-forms">${esc(s.nav.forms)}${colon(s.lang)}</span>
${f.forms.join('\n')}</nav>
<a href="${home}">${esc(s.name)}</a>${s.headline ? ` · ${esc(s.headline)}` : ''}
</footer>
</body>
</html>
`;
}

/** The deployed app page's footer: links to the static pages (tools/build-site.mjs; css/app.css .site-foot). */
export function siteFooter(s) {
  const f = footerLinks(s, pagePath(s.lang, 'app'));
  return `<footer class="site-foot"><nav aria-label="${esc(s.name)}">${f.site.join(' ')}</nav><nav aria-labelledby="site-forms"><span class="foot-h" id="site-forms">${esc(s.nav.forms)}${colon(s.lang)}</span> ${f.forms.join(' ')}</nav></footer>`;
}

/** The Markdown version of a static page (served at its URL for Accept: text/markdown). */
export function staticPageMarkdown(s, page, origin) {
  const p = s.pages[page], proof = p.figures ? proofData() : null, v = vars(proof), md = (t) => mdInline(t, v, origin, s.lang);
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
  const form = FORM_PAGES.includes(page);
  const cta = form ? `[${p.cta}](${origin}${layoutHref(s.lang, p.layout || 'default')})${p.ctaNote ? '\n\n' + md(p.ctaNote) : ''}\n\n` : '';
  const faq = p.faq && p.faq.length ? `\n\n## ${s.nav.faq}\n\n${p.faq.map((x) => `### ${x.q}\n\n${md(x.a)}`).join('\n\n')}` : '';
  return `# ${p.heading}

> ${p.intro || p.description}

${cta}${p.sections.map(section).join('\n\n')}${faq}

[${s.name}](${origin + appPath(s.lang)})${s.headline ? ': ' + s.headline : ''}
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
