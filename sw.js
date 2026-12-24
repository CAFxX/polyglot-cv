/* Service worker: offline use after the first visit, and the share target (share a resume file into the app).
 * App files: network first, cached copy when offline. Fonts (fonts/mirror/, immutable): cache first.
 * The build (tools/build-site.mjs) replaces BUILD_ID so each deployment starts a fresh app cache. */
const BUILD = 'BUILD_ID';
const APP = 'polyglot-cv-app-' + BUILD, FONTS = 'polyglot-cv-fonts-v1', INBOX = 'polyglot-cv-share-inbox';
const CORE = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
/** The interface's catalogs the entry pages load on demand (js/ui.js), written in by the build: kept for offline use. */
const CATALOGS = [];
/** The app's entry pages, one per language of its interface ('./' English; './<seg>/app/', the catalog's name in lower case: ./zh-hant/app/), written in by the build. */
const ENTRIES = ['./'];
/** The entry page in the language of a page's address (/<seg>/…, lower case), else the English one: offline, a page that was never
 *  visited falls back to the app in its own language when that entry page is cached, never to another language's. */
function entryFor(url) {
  const m = /^\/([a-z]{2,3}(?:-[A-Za-z0-9]+)*)\//.exec(new URL(url).pathname);
  const own = m && ENTRIES.find((e) => e === './' + m[1] + '/app/');
  return own || './';
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(CORE.concat(CATALOGS))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('polyglot-cv-app-') && k !== APP).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// The site answers some page URLs in Markdown for `Accept: text/markdown` (tools/cf-rules.mjs) and marks them
// `Vary: Accept`. The Cache API honours Vary: a copy stored for one Accept (install: */*) would not match a navigation
// (text/html…), so lookups ignore Vary; in exchange the app cache only ever holds the app's own HTML for a page, never
// its Markdown, and Markdown requests are left to the network.
const wantsMarkdown = (req) => /text\/markdown/i.test(req.headers.get('accept') || '');
const isMarkdown = (r) => /^text\/markdown/i.test(r.headers.get('content-type') || '');
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  // Other origins are never handled or cached: CDNs (the app checks integrity itself) and the website's analytics beacon
  // (static.cloudflareinsights.com, reporting to cloudflareinsights.com). Cloudflare's own endpoints on this origin
  // (/cdn-cgi/…, e.g. the beacon's same-origin reporting) are left to the network too.
  if (url.origin !== location.origin || url.pathname.startsWith('/cdn-cgi/')) return;
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) { e.respondWith(receiveShare(req)); return; }
  if (req.method !== 'GET') return;
  if (wantsMarkdown(req) && req.mode !== 'navigate') return; // an agent asking for Markdown: straight to the network
  if (url.pathname.includes('/fonts/mirror/')) {
    e.respondWith(caches.open(FONTS).then(async (c) => (await c.match(req, { ignoreVary: true })) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  // The website's evidence files (/proof/: page images and sample PDFs) are not the app: never kept in its cache
  if (/^\/(?:[a-z]{2,3}(?:-[A-Za-z0-9]+)*\/)?proof\/[^/]+\.(?:webp|png|pdf)$/.test(url.pathname)) return;
  const page = req.mode === 'navigate';
  e.respondWith(fetch(req).then(async (r) => {
    // a page is cached only as the app (HTML), whatever the server negotiated. The body is read whole first and both the
    // page and the cache get their own copy: a teed stream (clone()) of the large single-file page was now and then cut
    // short under load, and the page then ran a truncated inline script.
    if (!(r.ok && r.type === 'basic' && !r.redirected && !(page && isMarkdown(r)))) return r;
    const body = await r.arrayBuffer(), init = { status: r.status, statusText: r.statusText, headers: r.headers };
    caches.open(APP).then((c) => c.put(req, new Response(body, init)));
    return new Response(body, init);
  }).catch(async () => {
    const hit = await caches.match(req, { ignoreSearch: true, ignoreVary: true });
    if (hit && !(page && isMarkdown(hit))) return hit;
    if (!page) return Response.error();
    // a language's page falls back to that language's app only, never another language's; others to the English one
    return (await caches.match(entryFor(req.url), { ignoreVary: true })) || Response.error();
  }));
});
/** Files shared to the installed app arrive as a POST; keep the first one for the page to import. */
async function receiveShare(req) {
  try {
    const form = await req.formData();
    const file = form.getAll('file').find((f) => f && typeof f !== 'string');
    if (file) {
      const c = await caches.open(INBOX);
      await c.put('shared-file', new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-filename': encodeURIComponent(file.name || 'shared') } }));
    }
  } catch (err) { /* nothing to import */ }
  return Response.redirect(new URL('./?shared=1', req.url).href, 303); // (the entry page the share target belongs to)
}
