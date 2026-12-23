// The layout scan of a translated screen (tests/e2e.mjs groups of I18N_GROUPS, tests/site-meta.mjs on the entry pages and
// the site's pages): run in the page with page.evaluate(layoutScan, opts); returns a list of problems as text. Owner's
// rule: a translation never breaks the interface: no text may be cut, hidden or pushed out of its place.
//   - text wider or taller than its box (cut, ellipsized, line-clamped or spilling out), measured per line of every
//     text node against the box that holds it (also text in inline children: a <span> in a button) and against every
//     ancestor that clips (overflow hidden / clip, or a scrolling box on an axis it does not scroll) and the window;
//     an ellipsis only on the person's own text (inside translate="no": a CV's title, an entry's name), never on the
//     interface's words;
//   - a closed select whose chosen option, or an empty input whose placeholder (the interface's or a default the app
//     writes in the CV's language), does not fit;
//   - a button's label that wraps onto a second line (the menus' two-line items, list dialogs' choices and link
//     buttons are designed to wrap), and an action row whose buttons wrap onto a second row (a row marked
//     data-wrap="groups" may wrap only between its groups, each group on one row);
//   - in an open dialog, a control that is outside the dialog's visible box or the window (on a phone: buttons pushed
//     below the bottom edge);
//   - CJK text in a (synthetic) italic in a CJK interface; automatic hyphenation in headings, controls, links, code or the person's text;
//   - a control lying over another one in the same layer; a page wider than the window;
//   - opts.english: text of the English catalog left in a screen of another language (a message the translation
//     words differently, at least 8 characters, no parameters), outside the person's text and names.
//   - right to left (dir="rtl"; opts.only = 'rtl': these alone): in a pseudo-localized message (ar-XB) every value
//     isolated (FSI … PDI / <bdi>) and the message laid out right to left (no dir="auto", no plaintext); in any
//     right-to-left text (a real catalog too) a phone number or a file name laid out in its own order; code, data,
//     addresses and number fields left to right and never plaintext; no inline element in another direction with its
//     margin on the wrong side; no block in its own direction aligned away from the interface's start; no right-to-left
//     text in a synthetic italic; every part of a scrolling box within reach (a zoomed preview);
// opts.skip: a selector of more parts to leave out (a part already scanned as it is, e.g. the form behind a dialog).
// The CV itself (preview, web page, the formats' code) and hidden things are left out.
export function layoutScan(opts = {}) {
  const SKIP = '#page, #pdf-view, #format-code, .pcv-resume, pre.extract, script, style, noscript, datalist, [hidden], dialog:not([open]), .sr-only, .visually-hidden' + (opts.skip ? ', ' + opts.skip : '');
  const vis = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity !== 0 && !el.closest('details:not([open]) > :not(summary)') && !el.closest(SKIP); };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : el.classList && el.classList.length ? '.' + el.classList[0] : ''} “${(el.textContent || el.getAttribute('placeholder') || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50)}”`;
  const out = new Set(), vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  if (document.documentElement.scrollWidth > vw + 1) out.add(`page scrolls sideways: ${document.documentElement.scrollWidth} px in ${vw}`);
  const ctx = document.createElement('canvas').getContext('2d');
  const textW = (el, t) => { const s = getComputedStyle(el); ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return ctx.measureText(t).width; };
  const pad = (el) => { const s = getComputedStyle(el); return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) + parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth); };
  const person = (el) => !!el.closest('[translate="no"], [data-l10n="intl"]');
  // right to left (the document's dir="rtl"; opts.only = 'rtl': these checks alone, e.g. on every screen of ar-XB)
  if (document.documentElement.dir === 'rtl') rtl();
  if (opts.only === 'rtl') return [...out];
  function rtl() {
    const CV = '#page, .pcv-resume, #pdf-view, script, style, noscript, datalist, template';
    const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('details:not([open]) > :not(summary), [hidden], dialog:not([open])'); };
    const RLO = '\u202e', RTLCHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
    // what is left of a pseudo-localized (ar-XB) text with its own words (RLO … PDF), its isolated values (FSI … PDI,
    // innermost first) and its brackets taken out: a value put into a message without an isolate
    const leftover = (t) => { let r = t, was; do { was = r; r = r.replace(/\u2068[^\u2068\u2069]*\u2069/g, ''); } while (r !== was); r = r.replace(/\u202e[^\u202c]*\u202c/g, '').replace(/[⟦⟧\s]/g, ''); return /[\p{L}\p{N}]/u.test(r) ? r : ''; }; // (a sign alone, “+ Add”, is not a value)
    const dirOf = (el) => (el ? getComputedStyle(el).direction : 'rtl');
    // the person's own text put into a message as a value (a CV's title, a name): it may start with Latin and hold Arabic
    let mineSet = null;
    const personal = () => mineSet || (mineSet = (() => { const d = window.PCV && window.PCV.app && window.PCV.app.doc, o = new Set(); try { if (d) { if (d.basics && d.basics.name) o.add(String(d.basics.name).trim()); ((d.meta && d.meta.polyglotcv && d.meta.polyglotcv.cvs) || []).forEach((c) => c && c.title && o.add(String(c.title).trim())); } } catch (e) { /* none */ } return o; })());
    const ui = /^(ar|fa|he|ur|ckb|ps|sd|ug|yi|dv)\b/.test(document.documentElement.lang) || /-XB$/.test(document.documentElement.lang);
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) {
      const el = n.parentElement, v = n.nodeValue;
      if (!el || !v.trim() || el.closest(CV) || !shown(el)) continue;
      const s = getComputedStyle(el);
      if (v.includes(RLO) && !el.closest('bdi[data-param]')) { // (a value in its own direction: a name, or a message passed as a value)
        const left = leftover(v);
        if (left) out.add(`rtl: a value not isolated in a message (FSI … PDI, or <bdi> in the DOM): “${left.slice(0, 30)}” in ${name(el)}`);
        if (s.direction !== 'rtl') out.add(`rtl: the interface's text laid out left to right (dir="auto" or direction:ltr on a message; it may start with Latin letters): ${name(el)}`);
        else if (s.unicodeBidi === 'plaintext') out.add(`rtl: the interface's text in unicode-bidi:plaintext (its direction from its first letter, Latin for a message that starts with a name): ${name(el)}`);
      }
      if (ui && (v.includes(RLO) || RTLCHAR.test(v)) && s.fontStyle !== 'normal' && !el.closest('.sr-only')) out.add(`rtl: right-to-left text in a synthetic ${s.fontStyle}: ${name(el)}`);
    }
    // a left-to-right value in its order, in real right-to-left text too (no pseudo-locale marker needed): a phone
    // number's digit groups or a file name with spaces put into right-to-left text without an isolate are laid out
    // backwards (“0958 7946 20 44+”); isolated (<bdi>, FSI … PDI) they read as written
    const VALUE = /\+?\d+(?: \d+){2,}|[A-Za-z0-9_.()-]+(?: [A-Za-z0-9_.()-]+)+\.(?:pdf|docx|md|zip|json|xml|html)\b/g;
    const tw2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw2.nextNode());) {
      const el = n.parentElement, v = n.nodeValue;
      if (!el || v.includes(RLO) || !/\d|\./.test(v) || el.closest(CV) || el.closest('input, textarea, select, option') || !shown(el)) continue;
      for (const m of v.matchAll(VALUE)) {
        const at = (i) => { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return r.getBoundingClientRect(); };
        const a = at(m.index), b = at(m.index + m[0].length - 1);
        if (Math.abs(a.top - b.top) < 2 && a.left > b.left + 1) out.add(`rtl: a left-to-right value laid out out of order (not isolated: <bdi> or FSI … PDI): “${m[0].slice(0, 30)}” in ${name(el)}`);
      }
    }
    for (const el of document.querySelectorAll('[title], [aria-label], [placeholder]')) {
      if (el.closest(CV) || !shown(el)) continue;
      for (const a of ['title', 'aria-label', 'placeholder']) { const v = el.getAttribute(a) || ''; if (v.includes(RLO) && leftover(v)) out.add(`rtl: a value not isolated in the ${a} “${leftover(v).slice(0, 30)}” of ${name(el)}`); }
    }
    // code, data and addresses read left to right, line by line (never plaintext: a line that starts with an Arabic
    // value would turn around)
    for (const el of document.querySelectorAll('#format-code, #json-edit, pre, code, kbd, samp, input[type=email], input[type=url], input[type=tel], input[type=number], input[inputmode=url], input[inputmode=numeric], input[inputmode=tel], input[inputmode=email]')) {
      if (!shown(el)) continue;
      const s = getComputedStyle(el);
      if (s.direction !== 'ltr' || s.unicodeBidi === 'plaintext') out.add(`rtl: code, data or an address not left to right (direction ${s.direction}, unicode-bidi ${s.unicodeBidi}): ${name(el)}`);
    }
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest(CV) || el.closest('.sr-only') || !shown(el)) continue;
      const s = getComputedStyle(el), own = s.direction, up = dirOf(el.parentElement);
      // real right-to-left text (no pseudo-locale marker needed): a value or a block that takes its direction from its
      // first letter (<bdi>, dir="auto", plaintext) laid out left to right although it holds the interface's words (a
      // translated layout name that starts with Latin, “(ألمانيا) Lebenslauf”; a message under dir="auto"): PCV.ui.label
      // isolates such a value right to left, and a message keeps the interface's direction. The person's own text
      // (translate="no") may go either way.
      if (ui && own === 'ltr' && up === 'rtl' && (el.localName === 'bdi' || el.getAttribute('dir') === 'auto' || s.unicodeBidi === 'plaintext') && !el.closest('[translate="no"], input, textarea, select, option, pre, code, [dir="ltr"]')) {
        const mine = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join('');
        if (RTLCHAR.test(mine) && !mine.includes(RLO) && !(el.localName === 'bdi' && personal().has(el.textContent.trim()))) out.add(`rtl: the interface's words laid out left to right in a value or block that takes its first letter's direction (PCV.ui.label for a translated value; no dir="auto" on a message): ${name(el)}`);
      }
      // an inline element in another direction than its line: its logical margin lands on the other side (".pdfPDF")
      if (/^inline/.test(s.display) && own !== up && Math.abs(parseFloat(s.marginLeft) - parseFloat(s.marginRight)) > 0.5) out.add(`rtl: an inline element in another direction than its line has its margin on the wrong side (glued to its neighbour): ${name(el)}`);
      // a block in its own direction (dir="auto", direction, plaintext) aligned by it, away from the interface's start
      if (!/^inline/.test(s.display) && up === 'rtl' && (own !== up || s.unicodeBidi === 'plaintext') && /^(start|end)$/.test(s.textAlign) && !el.matches('input, textarea, select, pre, code, #format-code, #json-edit') && !el.closest('pre, code, [dir="ltr"]:not(button)')) {
        const range = document.createRange(); range.selectNodeContents(el);
        const rs = [...range.getClientRects()].filter((r) => r.width > 0.5);
        if (!rs.length) continue;
        const r = el.getBoundingClientRect(), right = r.right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth), left = r.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth);
        const maxR = Math.max(...rs.map((x) => x.right)), minL = Math.min(...rs.map((x) => x.left));
        if (right - maxR > 4 && minL - left < 2) out.add(`rtl: text aligned to the left, away from the interface's start (its own direction; text-align:match-parent or a <bdi> inside): ${name(el)}`);
      }
    }
    // a scrolling box reaches all it holds (a page zoomed from its left edge in a box that scrolls right to left can
    // be scrolled only towards the left: most of it out of reach)
    for (const el of document.body.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      if (!/(auto|scroll)/.test(s.overflowX) || !shown(el)) continue;
      const r = el.getBoundingClientRect(), x0 = r.left + el.clientLeft - (s.direction === 'rtl' ? el.scrollLeft + (el.scrollWidth - el.clientWidth) : el.scrollLeft), x1 = x0 + el.scrollWidth;
      for (const k of el.children) {
        const kr = k.getBoundingClientRect();
        if (kr.width && (kr.left < x0 - 2 || kr.right > x1 + 2)) { out.add(`rtl: part of a scrolling box cannot be scrolled to (${Math.round(kr.left)}…${Math.round(kr.right)} px, reachable ${Math.round(x0)}…${Math.round(x1)}): ${name(el)}`); break; }
      }
    }
  }
  // controls: a select's choice, a placeholder
  for (const el of document.querySelectorAll('select, input')) {
    if (!vis(el)) continue;
    if (el.tagName === 'SELECT') {
      const o = el.selectedOptions[0];
      if (o && textW(el, o.textContent.trim()) > el.clientWidth - pad(el) - 22) out.add('select shows its choice cut: ' + name(o));
    } else if (/^(text|url|email|tel|search|number|)$/.test(el.type) && !el.value && el.placeholder) { // (also a CV-language default in a translate="no" field: the app wrote it)
      if (textW(el, el.placeholder) > el.clientWidth - pad(el) + 1) out.add('placeholder cut: ' + name(el));
    }
  }
  // every line of every text node, against the box that holds it and the boxes that clip it
  const block = (el) => { let b = el; while (b && b !== document.body && getComputedStyle(b).display === 'inline') b = b.parentElement; return b; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement;
    if (!el || !n.nodeValue.trim() || /^(OPTION|SCRIPT|STYLE|TEXTAREA)$/.test(el.tagName) || !vis(el)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5);
    if (!rects.length) continue;
    const holder = block(el), hs = getComputedStyle(holder), hr = holder.getBoundingClientRect();
    if (hs.textOverflow === 'ellipsis' && holder.scrollWidth > holder.clientWidth + 1) { if (!person(el)) out.add(`interface text ellipsized (${holder.scrollWidth} px in ${holder.clientWidth}): ${name(holder)}`); continue; }
    if (hs.webkitLineClamp && hs.webkitLineClamp !== 'none' && hs.webkitLineClamp !== '0') { out.add('line-clamped: ' + name(holder)); continue; }
    const scrollX = (s) => /(auto|scroll)/.test(s.overflowX), scrollY = (s) => /(auto|scroll)/.test(s.overflowY);
    for (const r of rects) {
      if (!scrollX(hs) && (r.right > hr.right + 1.5 || r.left < hr.left - 1.5)) { out.add(`spills out of its box sideways: ${name(holder)}`); break; }
      if (!scrollY(hs) && hs.overflowY !== 'visible' && r.bottom > hr.bottom + 1.5) { out.add(`cut at the bottom: ${name(holder)}`); break; }
      if (r.right > vw + 1 || r.left < -1) { out.add(`outside the window: ${name(holder)}`); break; }
      let clipped = null;
      for (let a = holder.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const as = getComputedStyle(a); if (as.overflowX === 'visible' && as.overflowY === 'visible') continue;
        const ar = a.getBoundingClientRect();
        const cutX = !scrollX(as) && (r.right > ar.right + 1.5 || r.left < ar.left - 1.5), cutY = !scrollY(as) && as.overflowY !== 'visible' && (r.bottom > ar.bottom + 1.5 || r.top < ar.top - 1.5);
        if (cutX || cutY) { clipped = a; break; }
        if (scrollX(as) && scrollY(as)) break; // (inside a scrolling box: what lies beyond its edge is scrolled to)
      }
      if (clipped) { out.add(`text clipped by ${name(clipped).split(' ')[0]}: ${name(holder)}`); break; }
    }
  }
  // type: no synthetic italic on CJK text (CJK fonts have none); no automatic hyphenation where it must not happen
  // (headings, controls, links, code, the person's text and names)
  const NOHYPH = 'h1, h2, h3, h4, button, .btn, label, a, summary, code, pre, input, textarea, select, [translate="no"], bdi, q, .marker';
  const cjkUi = /^(ja|ko|zh)\b/.test(document.documentElement.lang); // (in other interfaces a CJK name in an italic note is as before)
  const tw0 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = tw0.nextNode());) {
    const el = n.parentElement;
    if (!el || !n.nodeValue.trim() || !vis(el)) continue;
    const s = getComputedStyle(el);
    if (cjkUi && /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(n.nodeValue) && s.fontStyle !== 'normal') out.add(`CJK text in a synthetic italic: ${name(el)}`);
    if (s.hyphens === 'auto' && el.closest(NOHYPH)) out.add(`automatic hyphenation in a heading, control, link, code or name: ${name(el.closest(NOHYPH))}`);
  }
  // a button's label on one line; action rows on one row
  const WRAPS = '[role^=menuitem], .ask-actions.list button, .linkbtn, .menu-list button, [data-wrap="ok"], [data-wrap="ok"] *';
  for (const el of document.querySelectorAll('button, a.btn, [role=tab]')) {
    if (!vis(el) || el.matches(WRAPS)) continue;
    const tops = new Set(), tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t; (t = tw.nextNode());) {
      if (!t.nodeValue.trim() || !t.parentElement || !vis(t.parentElement)) continue; // (text for screen readers only: not shown)
      const range = document.createRange(); range.selectNodeContents(t);
      [...range.getClientRects()].filter((r) => r.width > 0.5).forEach((r) => tops.add(Math.round((r.top + r.bottom) / 2 / 6)));
    }
    if (tops.size > 1) out.add(`button label wraps onto ${tops.size} lines: ${name(el)}`);
  }
  for (const row of document.querySelectorAll('.ask-actions:not(.list), .welcome-actions, .welcome-main, .format-bar')) {
    if (!vis(row)) continue;
    const kids = row.getAttribute('data-wrap') === 'groups' ? [] : [...row.children].filter((k) => vis(k) && k.matches('button, a, .btn'));
    if (new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top / 4))).size > 1) out.add(`action row wraps: ${name(row)}`);
  }
  // controls of an open dialog: inside it and on screen
  for (const dlg of document.querySelectorAll('dialog[open]')) {
    const dr = dlg.getBoundingClientRect();
    for (const el of dlg.querySelectorAll('.ask-actions button, .welcome-actions button, .notice-actions button')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > Math.min(dr.bottom, vh) + 1 || r.top < Math.max(dr.top, 0) - 1 || r.right > Math.min(dr.right, vw) + 1 || r.left < Math.max(dr.left, 0) - 1) out.add(`dialog button off screen or outside its dialog: ${name(el)}`);
    }
  }
  // interactive elements over one another: the control under the middle of each one must be itself (or what holds it)
  const ACT = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=menuitem], [role=tab]';
  const layerOf = (el) => el.closest('dialog[open], [role=menu], .menu-list, .export-panel, .toast, #notices, .pane-switch, header, .bar, .editing-bar') || document.body;
  for (const el of document.querySelectorAll(ACT)) {
    if (!vis(el) || (el.tagName === 'INPUT' && el.type === 'file')) continue;
    const r = el.getClientRects()[0] || el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 12); // (a link over two lines: its first line)
    if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
    let shown = true; // (scrolled out of a scrolling box: not on screen, so nothing can lie over it)
    for (let a = el.parentElement; a && a !== document.documentElement && shown; a = a.parentElement) {
      const as = getComputedStyle(a); if (as.overflowX === 'visible' && as.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect(); shown = x >= ar.left && x <= ar.right && y >= ar.top && y <= ar.bottom;
    }
    if (!shown) continue;
    const hit = document.elementFromPoint(x, y), other = hit && hit.closest(ACT);
    if (other && layerOf(other) !== layerOf(el)) continue; // (a menu, dialog, panel or bar over the page: as designed)
    if (other && other !== el && !other.contains(el) && !el.contains(other) && !(other.tagName === 'LABEL' && other.control === el)) out.add(`overlap: ${name(other)} covers ${name(el)}`);
  }
  // English left in a translated screen
  const ui = window.PCV && window.PCV.ui;
  if (opts.english && ui && ui.lang !== 'en' && !ui.isPseudo(ui.lang)) {
    const en = ui.messages.en, mine = ui.messages[ui.lang] || {}, msg = (e) => (typeof e === 'string' ? e : e && e.msg);
    const left = Object.keys(en).map((k) => [msg(en[k]), msg(mine[k])]).filter(([e, m]) => e && m && e.length >= 8 && !/[{}]/.test(e) && /[A-Za-z]{3}/.test(e) && !m.includes(e)).map(([e]) => e);
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const el = n.parentElement;
      if (!el || person(el) || !n.nodeValue.trim() || el.closest('[lang="en"], script, style') || !vis(el)) continue;
      const hit = left.find((e) => n.nodeValue.includes(e));
      if (hit) out.add(`English left in ${ui.lang}: “${hit}” in ${name(el)}`);
    }
  }
  return [...out];
}
