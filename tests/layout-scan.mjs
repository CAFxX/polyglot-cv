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
