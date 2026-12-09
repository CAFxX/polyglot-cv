/* The Preview: the PDF of the active CV itself, on every device (so national layouts preview as they print).
 *  - Where the browser shows PDFs inside a page (desktop with a PDF viewer and a fine pointer): its own viewer, in an
 *    <iframe>.
 *  - Everywhere else (phones, tablets, browsers without a viewer): PDF.js draws the pages on <canvas> elements.
 * PDF.js (pdfjs-dist, legacy build: classic scripts, older browsers) is loaded on first use, from js/vendor/pdfjs/ —
 * the same origin, mirrored into the deployed site by tools/build-site.mjs. Only where the page is not restricted to
 * its own origin (file://, dev servers, a lone copy of the single file) does it fall back to jsDelivr, checked against
 * the pinned SHA-384 hashes below. Over http(s) from this origin the parsing runs in a worker; otherwise (file://
 * cannot start workers; a CDN worker could not be integrity-checked) in the page ("fake worker").
 * Pages are sized to the width, drawn lazily (pages in view first) at the device pixel ratio; a pinch (or Ctrl + wheel)
 * zooms them with a CSS transform around the fingers, scrolling so the point under them stays put, then redraws the
 * pages in view sharp. Previews are white sheets whatever the theme. */
(function () {
  'use strict';
  const PCV = window.PCV;
  const VERSION = '3.11.174', LOCAL = 'js/vendor/pdfjs/', CDN = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSION}/legacy/build/`;
  const SRI = {
    'pdf.min.js': 'sha384-OemFRmhjDZwhIKuUld0HJozkF2YErsgDaCL41trxGQZt4/WgnopJQqQl2DvDZ07Z',
    'pdf.worker.min.js': 'sha384-sS8B4COeBqzQV9DaPpp5cbpF+xz2jPcFbN3L8FL3/dx0RMC6WLUwTUOFm0iFb1lw',
  };
  const MIN_ZOOM = 1, MAX_ZOOM = 4, MAX_PIXELS = 16e6, GAP = 12;

  /* ---------- loading PDF.js ---------- */
  function script(src, integrity) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
      s.onload = () => resolve();
      s.onerror = () => { s.remove(); reject(new Error('could not load ' + src)); };
      document.head.append(s);
    });
  }
  /** Loads `file` from this origin, else (unless the build is same-origin only) from the CDN. → the URL that loaded. */
  async function loadFirst(file) {
    const sources = [[LOCAL + file, null]];
    if (!(PCV.pdf && PCV.pdf.sameOriginOnly)) sources.push([CDN + file, SRI[file]]);
    let err;
    for (const [src, sri] of sources) { try { await script(src, sri); return src; } catch (e) { err = e; } }
    throw err;
  }
  let libP = null;
  function lib() {
    return libP || (libP = (async () => {
      const from = await loadFirst('pdf.min.js'), L = window.pdfjsLib;
      if (!L) throw new Error('PDF.js did not load');
      if (/^https?:$/.test(location.protocol) && from === LOCAL + 'pdf.min.js') L.GlobalWorkerOptions.workerSrc = new URL(LOCAL + 'pdf.worker.min.js', location.href).href;
      else await loadFirst('pdf.worker.min.js'); // sets window.pdfjsWorker: PDF.js then parses in the page
      return L;
    })().catch((e) => { libP = null; throw e; }));
  }

  /** The browser's own viewer, where it has one and the pointer is fine (phones' viewers, if any, are not inline). */
  const native = () => navigator.pdfViewerEnabled === true && !matchMedia('(pointer: coarse)').matches;

  /* ---------- native viewer ---------- */
  function showNative(el, bytes) {
    let f = el.querySelector('iframe.pdf-native');
    if (!f) { f = document.createElement('iframe'); f.className = 'pdf-native'; f.title = 'PDF preview'; el.replaceChildren(f); }
    const old = f.dataset.url, url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    f.dataset.url = url;
    f.src = url + '#view=FitH';
    if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
  }

  /* ---------- PDF.js canvases ---------- */
  const views = new WeakMap(); // container → view state
  function view(el) {
    let v = views.get(el);
    if (v) return v;
    el.replaceChildren();
    const pages = document.createElement('div');
    pages.className = 'pdf-pages';
    el.append(pages);
    el.classList.add('pdf-canvas-view');
    v = { el, pages, doc: null, list: [], zoom: 1, width: 0, seq: 0, drawing: false };
    v.io = new IntersectionObserver((entries) => {
      for (const e of entries) { const p = v.list.find((x) => x.wrap === e.target); if (p) p.visible = e.isIntersecting; }
      pump(v);
    }, { root: el, rootMargin: '50% 0px' });
    let rt = null;
    v.ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (!w || Math.abs(w - v.width) < 2) return;
      clearTimeout(rt); rt = setTimeout(() => layout(v), v.width ? 150 : 0);
    });
    v.ro.observe(el);
    pinch(v);
    views.set(el, v);
    return v;
  }
  /** CSS pixels per PDF point at zoom 1: the page fits the width, at most at its real size (96 / 72). */
  function baseScale(v, p) {
    const pad = innerWidth <= 900 ? 8 : 16, avail = Math.max(120, v.el.clientWidth - 2 * pad);
    return Math.min(avail / p.w, 96 / 72);
  }
  function layout(v) {
    v.width = v.el.clientWidth;
    for (const p of v.list) {
      p.scale = baseScale(v, p);
      p.wrap.style.width = Math.round(p.w * p.scale) + 'px';
      p.wrap.style.height = Math.round(p.h * p.scale) + 'px';
    }
    pump(v);
  }
  /** The scale a page is drawn at: its CSS size × zoom × device pixel ratio, within a pixel budget. */
  function target(v, p) {
    const s = p.scale * v.zoom * (window.devicePixelRatio || 1);
    return p.w * p.h * s * s > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / (p.w * p.h)) : s;
  }
  const needs = (v, p) => p.visible && Math.abs((p.drawn || 0) - target(v, p)) > 0.01;
  /** Draws the pages near the view that need it, one at a time, the one nearest the middle of the view first. */
  async function pump(v) {
    if (v.drawing) return;
    v.drawing = true;
    try {
      for (;;) {
        const todo = v.list.filter((p) => needs(v, p));
        if (!todo.length) break;
        const r = v.el.getBoundingClientRect(), mid = r.top + r.height / 2;
        const dist = (p) => { const b = p.wrap.getBoundingClientRect(); return b.bottom < mid ? mid - b.bottom : b.top > mid ? b.top - mid : 0; };
        todo.sort((a, b) => dist(a) - dist(b));
        await draw(v, todo[0]);
      }
    } finally { v.drawing = false; }
  }
  /** Draws a page into a fresh canvas, swapped in when done (the old drawing stays until then: no flash). */
  async function draw(v, p) {
    const s = target(v, p), seq = v.seq;
    try {
      const page = await v.doc.getPage(p.n);
      const vp = page.getViewport({ scale: s });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', `Page ${p.n} of ${v.list.length}`);
      const ctx = c.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      if (seq !== v.seq) return; // a newer PDF arrived meanwhile: drawn again from it
      p.wrap.replaceChildren(c);
      p.drawn = s;
    } catch (e) {
      if (seq !== v.seq) return;
      console.warn('PDF preview: page ' + p.n, e);
      p.drawn = s; // not retried until the PDF, size or zoom changes
    }
  }
  async function showCanvas(el, bytes) {
    const L = await lib(), v = view(el), seq = ++v.seq;
    const doc = await L.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    if (seq !== v.seq) { doc.destroy(); return; }
    const sizes = [];
    for (let n = 1; n <= doc.numPages; n++) { const vp = (await doc.getPage(n)).getViewport({ scale: 1 }); sizes.push([vp.width, vp.height]); }
    if (seq !== v.seq) { doc.destroy(); return; }
    const old = v.doc;
    v.doc = doc;
    // Keep the page boxes (and their old drawings until the new ones are ready): same scroll position, no flash.
    while (v.list.length > sizes.length) { const p = v.list.pop(); v.io.unobserve(p.wrap); p.wrap.remove(); }
    sizes.forEach(([w, h], i) => {
      let p = v.list[i];
      if (!p) {
        const wrap = document.createElement('div');
        wrap.className = 'pdf-page';
        v.pages.append(wrap);
        p = { n: i + 1, wrap, visible: false };
        v.list.push(p);
        v.io.observe(wrap);
      }
      Object.assign(p, { w, h, drawn: 0 });
      if (!p.visible) p.wrap.replaceChildren(); // out of view: drawn from the new PDF when scrolled to
    });
    layout(v);
    if (old) old.destroy();
  }

  /* ---------- zoom ---------- */
  /** Sets the zoom, keeping the content point under (cx, cy) (client coordinates) where it is. */
  function zoomAt(v, z, cx, cy) {
    z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    if (Math.abs(z - v.zoom) < 1e-3) return;
    const r = v.el.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
    const k = z / v.zoom, ux = v.el.scrollLeft + x, uy = v.el.scrollTop + y;
    v.zoom = z;
    v.pages.style.transform = z === 1 ? '' : `scale(${z})`;
    v.el.scrollLeft = ux * k - x;
    v.el.scrollTop = uy * k - y;
  }
  let sharpT = null;
  function sharpenLater(v) {
    clearTimeout(sharpT);
    sharpT = setTimeout(() => pump(v), 200);
  }
  function pinch(v) {
    const el = v.el;
    let start = null;
    const two = (t) => ({ d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
    el.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { const g = two(e.touches); start = { d: g.d || 1, zoom: v.zoom }; } }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault(); // two fingers: zoom the pages, not the app
      const g = two(e.touches);
      zoomAt(v, start.zoom * g.d / start.d, g.x, g.y);
    }, { passive: false });
    const end = (e) => { if (start && e.touches.length < 2) { start = null; sharpenLater(v); } };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    el.addEventListener('wheel', (e) => { // Ctrl + wheel, and trackpad pinches on desktop
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomAt(v, v.zoom * Math.exp(-e.deltaY / 200), e.clientX, e.clientY);
      sharpenLater(v);
    }, { passive: false });
  }

  /* ---------- API ---------- */
  /** Shows the PDF `bytes` in `container` (replacing what it showed). Resolves once the pages are laid out. */
  async function show(container, bytes) {
    if (native()) return showNative(container, bytes);
    return showCanvas(container, bytes);
  }
  PCV.preview = { show, native, load: lib, VERSION };
})();
