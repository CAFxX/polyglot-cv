/* The CV as a Markdown file (CommonMark + GitHub Flavored Markdown, UTF-8, LF): the same content and order as the PDF and
 * the Word document of the CV's layout, written for people and for plain text readers first.
 *
 * The CV: headings (# the name or the form's title, ## sections, ### entries), paragraphs, "- " lists and, only for the
 * 履歴書's year | month | text rows and the 이력서's short grids, GFM pipe tables. No raw HTML, no emphasis, no hard
 * wrapping (one paragraph is one line), no photo. Every character of the person's text that Markdown could read as
 * syntax is backslash-escaped (`esc`), so "*", "_", "#", "|", "<", "[", "`", "~", "$" … never change meaning.
 *
 * The machine-readable data (unless the export leaves it out) is not shown, as in the PDF (attachments) and the Word
 * document (Custom XML parts): after the CV, a thematic break and the end note (the PDF's and the DOCX's, "This
 * document contains machine-readable versions: JSON Resume · Europass · …", the only words a reader sees), then link
 * reference definitions, which no CommonMark or GFM renderer shows, whether it passes raw HTML on, filters it or
 * escapes it (an HTML comment shows as text where raw HTML is escaped: markdown-it's and micromark's defaults, many
 * sites and forums). One line each, in one block:
 *   [polyglot-cv:about]: urn:polyglot-cv:about "…how the files are written…"
 *   [polyglot-cv:resume.json]: urn:polyglot-cv:resume.json "JSON Resume 1.0.0; application/json; deflate+base64,jVd…"
 *   … one per file the PDF attaches (byte for byte the same text, PCV.pdf.attachmentsFor; line breaks as LF) …
 *   [polyglot-cv:generator]: urn:polyglot-cv:generator "Polyglot CV x.y.z"
 * The title is the file's description, media type, then its UTF-8 bytes, raw DEFLATE-compressed (RFC 1951, Zopfli), in
 * Base64 (RFC 4648; no line breaks; "base64," alone: uncompressed, until Zopfli has started): nothing in a file can end
 * the title or the line, and no escaping is needed. (Not a data: URI as the destination: markdown-it
 * refuses data: links other than images, and would then show the line as text. Not the file's text as the title: a
 * title cannot hold a blank line, and the file's quotes, backslashes and line starts would need escaping.) The data are
 * not readable as they stand (the CV above them is); compressed, the five files, which repeat one another, take a third
 * to a quarter of their size even in Base64 (the English sample's file: 24 KB). The person's text cannot
 * define or use these labels: a "[" before "polyglot-cv:" is escaped (resolve), as are "[" at a line's start and "]:".
 * No YAML front matter: renderers without front-matter support (CommonMark's own, markdown-it, many viewers) turn it into
 * a rule and a heading above the name; the CV comes first and the data stays clearly apart at the end.
 * Import reads the files back (`extract`): resume.json makes the round trip lossless, as for the PDF and DOCX. Files from
 * earlier versions carried them visibly, in fenced code blocks ("```json resume.json"), and named the app version in
 * a last line [//]: # "Polyglot CV x.y.z"; extract still reads those blocks. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model;
  const MIME = 'text/markdown';

  /* ---------------- Escaping ---------------- */
  /* Characters that only mean something in pairs (emphasis * _, code spans `, strikethrough ~, math $) are escaped where
   * a line holds two or more of them: esc() marks them (noncharacters U+FDD0…U+FDD4, which carry no text and are dropped
   * from the person's text), and Doc.text() decides per line. So "C++, R&D, 50 % – $90,000" stays as it is, and
   * "*a* _b_ `c` ~d~ $e$" is escaped. Everything that means something on its own is always escaped. */
  const PAIRS = '*_`~$', MARK = '\ufdd0\ufdd1\ufdd2\ufdd3\ufdd4', LB = '\ufdd5', RB = '\ufdd6';
  /** Inline text: one line (line breaks and tabs become spaces), every Markdown-significant character escaped. Leading
   *  and trailing spaces are dropped (4 spaces would start a code block, 2 at the end a hard break).
   *  o.start: also what means something at the start of a line (default true); o.cell: in a table cell ("|");
   *  o.tel: phone fields printed in this text ([value as written]): each number of theirs is a link to its tel: URI
   *  (only where the field's value stands, never digits elsewhere in the text, never inside a web address). */
  function esc(text, o = true) {
    const { start = true, cell = false, tel = [] } = typeof o === 'object' ? o : { start: o };
    const all = String(text == null ? '' : text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufdd0-\ufdef]/g, '').replace(/[\r\n\t]+/g, ' ').trim();
    // a web address in the text is written as an autolink (<https://…>): renderers read nothing inside one, so it needs no
    // escapes, which some (pandoc) would otherwise keep in the address or cut it at
    const plain = (x) => x.replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\') // a backslash that would escape what follows, or break the line
      .replace(/</g, '\\<') // HTML, autolinks
      .replace(/\[/g, LB).replace(/\]/g, RB) // links, images, footnotes, task lists: decided per line (resolve)
      .replace(cell ? /\|/g : /(?!)/g, '\\|') // table cells
      .replace(/&(?=#?[0-9a-z]+;)/gi, '\\&') // character references
      .replace(/(^|\s)#/g, '$1\\#') // headings, closing sequences, tags
      .replace(/==/g, '\\=\\=').replace(/%%/g, '\\%\\%') // highlights, comments (Obsidian)
      .replace(/(^|\s)(:)(?=[a-z0-9_+-]+:)/gi, '$1\\$2') // :shortcode: emoji
      .replace(/[*_`~$]/g, (c) => MARK[PAIRS.indexOf(c)]);
    const links = U.telLinks(...tel);
    const parts = urlSplit(all).map((x, i) => (i % 2 ? `<${x}>`
      : U.linkSpans({ text: x, links }).map((sp) => (sp.link ? `[${plain(sp.text)}](${dest(sp.link)})` : plain(sp.text))).join('')));
    const s = parts.join('');
    return start ? lead(s) : s;
  }
  /** Text → [text, address, text, address, …]: the http(s) addresses in running text. As GFM's autolinks: an address
   *  ends before trailing sentence punctuation, and before a trailing ")" unless its parentheses are balanced
   *  (https://en.wikipedia.org/wiki/Foo_(bar) keeps it; "(see https://x.example/a)" does not). Characters an autolink
   *  cannot hold, or that would end it in a table cell, end it. */
  const URL_IN_TEXT = /(?<![\w@/])https?:\/\/[^\s<>"`|\\[\]]+/gi;
  function urlSplit(text) {
    const out = []; let at = 0;
    for (const m of text.matchAll(URL_IN_TEXT)) {
      let u = m[0];
      for (;;) {
        if (/[.,;:!?'"]$/.test(u)) u = u.slice(0, -1);
        else if (u.endsWith(')') && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length) u = u.slice(0, -1);
        else break;
      }
      if (!/^https?:\/\/./.test(u)) continue;
      out.push(text.slice(at, m.index), u); at = m.index + u.length;
    }
    out.push(text.slice(at));
    return out;
  }
  /** What only means something at the start of a line (CommonMark's block starts): block quotes, list items, thematic
   *  breaks and setext underlines of "-" (with or without spaces: "---", "-- --"; those of "*" and "_" are pairs, escaped
   *  by resolve), "=" underlines, ordered lists. ATX headings ("#"), fences (``` ~~~: pairs), HTML blocks ("<"), link
   *  reference definitions ("[x]:") and indented code (leading spaces dropped) are escaped by esc() and resolve(). */
  const lead = (s) => s.replace(/^>/, '\\>').replace(/^-(?=[ \t-]*$)/, '\\-').replace(/^([+-])(?=[ \t]|$)/, '\\$1').replace(/^\ufdd0(?=[ \t]|$)/, '\\*').replace(/^(=+\s*)$/, '\\$1').replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2');
  /** A line of escaped text with its marks resolved: a pair character is escaped where the line holds two or more;
   *  brackets where they could make a link, an image, a reference, a footnote, a task box or a wiki link: "[" or "]"
   *  next to "(", "[", ":", "!" or "^", "[//]" (the generator line of earlier files), "[polyglot-cv:" (the data's
   *  labels), or a "[" that starts the line or a list item. */
  function resolve(line) {
    let out = line;
    if (out.includes(LB) || out.includes(RB)) {
      const plain = out.replace(/\ufdd5/g, '[').replace(/\ufdd6/g, ']');
      const risky = /\][([:]|\[\[|!\[|\[\^|\[\s*\/\/\s*\]|\[\s*polyglot-cv:/i.test(plain) || /^(?:[-+*] |\d+[.)] )?\ufdd5/.test(out);
      out = out.replace(/\ufdd5/g, risky ? '\\[' : '[').replace(/\ufdd6/g, risky ? '\\]' : ']');
    }
    for (let i = 0; i < PAIRS.length; i++) {
      const mk = MARK[i], n = out.split(mk).length - 1;
      out = out.split(mk).join(n < 2 ? PAIRS[i] : '\\' + PAIRS[i]);
    }
    return out;
  }
  /** A link destination: backslash-escaped where CommonMark reads it. */
  const dest = (u) => String(u).replace(/[\\()<> ]/g, (c) => (c === ' ' ? '%20' : '\\' + c));
  const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  /** A web address the PDF links (http, https, mailto; tel: links come from phone fields only, U.telHref), else null. */
  function href(u) {
    if (!u) return null;
    const s = String(u).trim();
    const full = /^(https?:|mailto:)/i.test(s) ? s : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(s) ? 'https://' + s : null;
    if (!full) return null;
    try { return new URL(full).href; } catch (e) { return null; }
  }
  /** An e-mail address as an autolink (<a@b.example>) when it is one, else escaped text. */
  const email = (e) => (EMAIL.test(String(e || '').trim()) ? `<${String(e).trim()}>` : esc(e, false));
  /** A web address as an autolink (<https://…>) when it is one, else escaped text. */
  const web = (u) => { const h = href(u); return h && /^https?:/.test(h) && !/[\s<>]/.test(h) ? `<${h}>` : esc(u, false); };
  /** Text that links somewhere: [text](url), or the escaped text alone. */
  const link = (text, u) => { const h = href(u); return h ? `[${esc(text, false)}](${dest(h)})` : esc(text, false); };
  const bare = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/^mailto:/, '').replace(/\/$/, '');
  /** A phone field's value: each number a link to its tel: URI (U.telHref), the text as written. */
  const tel = (p) => esc(p, { start: false, tel: [p] });

  /** A fenced code block that nothing inside can close: one backtick more than the longest run inside (at least 3). */
  function fence(content, info) {
    const text = String(content).replace(/\r\n?/g, '\n');
    const n = Math.max(3, ...(text.match(/`+/g) || []).map((r) => r.length + 1));
    const f = '`'.repeat(n);
    return `${f}${info}\n${text}\n${f}`;
  }

  /** Bytes → Base64 (RFC 4648), and back. */
  function b64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  /** Raw DEFLATE (RFC 1951) of the data files, once the vendored Zopfli has started (js/vendor/zopfli.js; WebAssembly, also
   *  from file:// and in the single-file build): until then (`ready`), build() writes them uncompressed. */
  let deflate = null;
  const ready = (window.zopfli ? window.zopfli.ready : Promise.reject(new Error('no Zopfli'))).then(() => { deflate = (b) => window.zopfli.deflateRawSync(b, b.length > 50000 ? 3 : 15); }, () => {});
  /** A data file as a link reference definition: its name in the label; its description, media type and the file in its
   *  title: its UTF-8 bytes, raw DEFLATE-compressed, in Base64 ("deflate+base64,…"; "base64,…" when uncompressed). */
  function define(f) {
    const bytes = U.enc(String(f.data).replace(/\r\n?/g, '\n')), z = deflate && deflate(bytes);
    const body = z && z.length < bytes.length ? 'deflate+base64,' + b64(z) : 'base64,' + b64(bytes);
    return `[polyglot-cv:${f.name}]: urn:polyglot-cv:${f.name} "${f.description.replace(/["\\]/g, '')}; ${f.mime}; ${body}"`;
  }
  const ABOUT = '[polyglot-cv:about]: urn:polyglot-cv:about "Machine-readable versions of this CV, not shown by Markdown renderers: one definition per file below, labelled polyglot-cv: and the file name. Its title: the file description; its media type; then the marker deflate+base64 and a comma, then the file as UTF-8, compressed with raw DEFLATE (RFC 1951), in Base64 (the marker base64 alone: not compressed)"';
  /** The file in a definition's title ("…; deflate+base64,…" or "…; base64,…"; whitespace and line breaks in the Base64
   *  ignored) → its text, or null. A browser that cannot inflate (no DecompressionStream) throws an Error that says so. */
  async function undefine(title) {
    const m = /;\s*(deflate\+)?base64\s*,([A-Za-z0-9+/=\s]*)$/.exec(title);
    if (!m) return null;
    if (m[1] && typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read the compressed data in this Markdown file (it has no DecompressionStream). Open the file in a current browser to import it.');
    try {
      let bytes = U.b64ToBytes(m[2].replace(/\s+/g, ''));
      if (m[1]) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) { return null; } // not Base64 (of DEFLATE) of UTF-8: not ours
  }

  /* ---------------- Blocks ---------------- */
  /** Collects blocks (each a string of one or more lines); blank lines between them. */
  class Doc {
    constructor() { this.blocks = []; this.verbatim = new Set(); }
    push(...b) { b.flat().forEach((x) => { if (x) this.blocks.push(x); }); return this; }
    h(level, text) { const t = esc(text, false); if (t) this.blocks.push('#'.repeat(level) + ' ' + t); return this; }
    /** A paragraph of escaped parts (already-escaped Markdown when `raw`). */
    p(text, o = {}) { const t = esc(text, o); if (t) this.blocks.push(t); return this; }
    raw(md) { if (md) this.blocks.push(md); return this; }
    /** A block written as it is (the data's link reference definitions). */
    code(md) { this.verbatim.add(this.blocks.length); this.blocks.push(md); return this; }
    /** A bullet list: items are plain text (escaped here) or { md } (already Markdown). */
    list(items) {
      const ls = (items || []).map((x) => (x && typeof x === 'object' ? x.md : esc(x))).filter(Boolean).map((x) => '- ' + x);
      if (ls.length) this.blocks.push(ls.join('\n'));
      return this;
    }
    /** Free text as the national forms print it: each line its own paragraph. */
    lines(text) { U.lines(String(text || '').replace(/\r\n?/g, '\n')).forEach((l) => this.p(l)); return this; }
    /** A GFM pipe table: head [text], rows [[text]] (one line per cell; escaped here). */
    table(head, rows) {
      if (!rows.length) return this;
      const cell = (t) => esc(String(t == null ? '' : t).replace(/\s*\n\s*/g, ' '), { start: false, cell: true }) || ' ';
      const line = (cells) => '| ' + cells.map(cell).join(' | ') + ' |';
      this.blocks.push([line(head), '|' + head.map(() => ' --- ').join('|') + '|', ...rows.map(line)].join('\n'));
      return this;
    }
    text() { return this.blocks.map((b, i) => (this.verbatim.has(i) ? b : b.split('\n').map(resolve).join('\n'))).join('\n\n') + '\n'; }
  }
  /** Text as the default layout prints it (js/docx-layouts/default.js rich()): a paragraph whose lines are all "- …" is a
   *  list; other paragraphs are one line; a separator line (---, ***) is left out. → block strings */
  function rich(text) {
    const out = [];
    U.paragraphs(text).forEach((p) => {
      const ls = p.split('\n').map((l) => l.replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 '));
      if (/^\s*([-–—_*=~·•])(\s*\1){2,}\s*$/.test(p)) return;
      if (ls.every((l) => /^\s*[-•*]\s+/.test(l))) out.push(ls.map((l) => '- ' + esc(l.replace(/^\s*[-•*]\s+/, ''))).join('\n'));
      else out.push(esc(ls.join(' ')));
    });
    return out.filter(Boolean);
  }
  const join = (parts, sep = ' · ') => parts.filter((x) => x != null && x !== '').join(sep);
  const parse = (s) => U.parseDate(s);
  const cmpDate = (a, c) => { const p = parse(a), q = parse(c); if (!p || !q) return p ? -1 : q ? 1 : 0; return p.y - q.y || (p.m || 0) - (q.m || 0) || (p.d || 0) - (q.d || 0); };
  const newest = (list, k1, k2) => (list || []).slice().sort((a, c) => cmpDate(c[k2] || '9999', a[k2] || '9999') || cmpDate(c[k1], a[k1]));
  const hidden = (s, key) => (s.hidden || []).includes(key);
  /** A national form's label without its line breaks and letter spacing (주요\n경력사항, 근 무 처 → 주요 경력사항, 근무처). */
  const label = (t) => String(t || '').split('\n').map((l) => (/^\p{L}(?: +\p{L})+$/u.test(l.trim()) ? l.replace(/ +/g, '') : l.trim())).filter(Boolean).join(' ');

  /* ---------------- Layouts ---------------- */
  const LAYOUTS = {};

  /** Default (js/docx-layouts/default.js): name, other name, headline, contact; the sections in the CV's order. */
  LAYOUTS.default = (md, { m, b, s, L, locale }) => {
    const codes = PCV.codes;
    md.h(1, M.displayName(b));
    md.p(b.altName);
    md.p(join([b.label, b.pronouns && '(' + b.pronouns + ')'], ' '));
    const contact = [];
    if (b.email) contact.push(email(b.email));
    if (b.phone) contact.push(tel(b.phone));
    const loc = M.locationText(b.location, locale);
    if (loc) contact.push(esc(loc, false));
    if (b.url) contact.push(web(b.url));
    (b.profiles || []).forEach((p) => { const t = [p.network, p.username].filter(Boolean).join(': ') || bare(p.url); if (t) contact.push(link(t, p.url)); });
    md.raw(lead(contact.join(' · ')));
    const range = (a, e) => U.fmtRange(a, e, locale, L);
    const SEP = U.listSep(locale);
    const entry = (title, meta, body) => { md.h(3, title); md.p(join(meta)); md.push(body); };
    for (const key of s.order.filter((k) => !hidden(s, k))) {
      const items = key === 'summary' ? (b.summary ? [b.summary] : []) : m[key] || [];
      if (!items.length) continue;
      md.h(2, L[key] || key);
      switch (key) {
        case 'summary': md.push(rich(b.summary)); break;
        case 'work': case 'volunteer': items.forEach((w) => {
          const org = key === 'work' ? w.name : w.organization;
          entry(w.position || org || '', [range(w.startDate, w.endDate), w.position ? org : '', w.location], [...rich(w.summary || w.description), listOf(w.highlights)]);
        }); break;
        case 'education': items.forEach((e) => {
          let title = [e.studyType, e.area].filter(Boolean).join(SEP) || e.institution || '', summary = e.summary || '';
          const first = U.paragraphs(summary)[0] || '';
          if (!title && first && first.length <= 90 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]|\d{1,2}[.)])\s/.test(first)) { title = first; summary = U.paragraphs(summary).slice(1).join('\n\n'); }
          const coursesOnly = !title && (e.courses || []).length;
          if (coursesOnly) title = L.courses;
          entry(title, [range(e.startDate, e.endDate), title === e.institution ? '' : e.institution], [...rich(summary),
            esc(e.score ? `${L.grade}: ${e.score}` : ''), esc((e.courses || []).length ? (coursesOnly ? e.courses.join(SEP) : `${L.courses}: ${e.courses.join(SEP)}`) : '')]);
        }); break;
        case 'projects': items.forEach((p) => entry(p.name || '', [range(p.startDate, p.endDate), (p.roles || []).join(SEP), p.entity],
          [...rich(p.description), listOf(p.highlights), esc((p.keywords || []).join(' · ')), p.url ? web(p.url) : ''])); break;
        case 'certificates': items.forEach((c) => entry(c.name || '', [c.date ? U.fmtDate(c.date, locale) : '', c.issuer], [c.url ? web(c.url) : ''])); break;
        case 'awards': items.forEach((a) => entry(a.title || '', [a.date ? U.fmtDate(a.date, locale) : '', a.awarder], rich(a.summary))); break;
        case 'publications': items.forEach((p) => entry(p.name || '', [p.releaseDate ? U.fmtDate(p.releaseDate, locale) : '', p.publisher], [...rich(p.summary), p.url ? web(p.url) : ''])); break;
        case 'skills': case 'interests': U.skillRuns(items).forEach((run) => {
          if (run.plain) md.p(run.items.map((k) => k.name).join(' · '));
          else md.list(run.items.map((k) => join([join([k.name, k.level], ' — '), (k.keywords || []).join(' · ')], ': ')));
        }); break;
        case 'languages': md.list(items.map((l) => {
          const dims = codes.CEFR_DIMS.filter(([k2]) => l.cefr && l.cefr[k2]).map(([k2]) => `${L[k2]} ${l.cefr[k2]}`);
          return join([join([l.language || l.code, l.native ? L.native : l.fluency], ' — '), dims.join(' · ')], ': ');
        })); break;
        case 'references': items.forEach((r) => { md.push(rich(r.reference)); md.p(r.name ? '— ' + r.name : ''); }); break;
        default: break;
      }
    }
  };
  const listOf = (items) => (items || []).filter((x) => String(x || '').trim()).map((x) => '- ' + esc(x)).join('\n');

  /** Federal resume (USA, js/docx-layouts/us-federal.js). */
  LAYOUTS['us-federal'] = (md, { m, b, s }) => {
    const T_ = PCV.layouts['us-federal'].T_;
    const mmyyyy = (dd) => { const p = parse(dd); return !p ? String(dd || '') : p.m ? `${String(p.m).padStart(2, '0')}/${p.y}` : String(p.y); };
    const range = (a, e) => (a || e ? `${a ? mmyyyy(a) : ''} – ${e ? mmyyyy(e) : T_.present}` : '');
    const section = (key, fn) => { if (hidden(s, key)) return; const sub = new Doc(); fn(sub); if (sub.blocks.length) md.h(2, T_[key]).push(sub.blocks); };
    const loc = b.location || {};
    const addr = [U.lines(loc.address).join(', '), [loc.city, loc.region, loc.postalCode].filter((v) => v && !String(loc.address || '').includes(v)).join(', '), loc.countryCode && loc.countryCode !== 'US' ? U.displayName('region', loc.countryCode, 'en') : ''].filter(Boolean).join(', ');
    const app = b.application || {};
    md.h(1, M.displayName(b));
    md.raw(lead([esc(addr, false), b.phone ? tel(b.phone) : '', b.email ? email(b.email) : '', b.url ? web(b.url) : ''].filter(Boolean).join(' · ')));
    md.p(join([app.citizenship && `${T_.citizenship}: ${app.citizenship}`, app.veteransPreference && `${T_.veterans}: ${app.veteransPreference}`, app.federalStatus && `${T_.federalStatus}: ${app.federalStatus}`]));
    md.p(join([app.position && `${T_.position}: ${app.position}`, app.announcementNumber && `${T_.announcement}: ${app.announcementNumber}`]));
    if (b.summary) section('summary', (d) => d.lines(b.summary));
    section('work', (d) => newest(m.work, 'startDate', 'endDate').forEach((w) => {
      const sup = w.supervisor || {};
      d.h(3, join([w.position || w.name, w.payGrade], ', '));
      d.p(join([range(w.startDate, w.endDate), w.hoursPerWeek != null && w.hoursPerWeek !== '' ? `${w.hoursPerWeek} ${T_.hours}` : '']));
      d.p(join([w.position ? w.name : '', w.department, w.location], ' — '));
      d.p(join([w.employmentType, w.salary && `${T_.salary}: ${w.salary}`, (sup.name || sup.phone) && `${T_.supervisor}: ${[sup.name, sup.phone].filter(Boolean).join(', ')}${sup.mayContact != null && sup.mayContact !== '' ? `; ${T_.mayContact}: ${sup.mayContact === true || sup.mayContact === 'yes' ? T_.yes : T_.no}` : ''}`]), { tel: [sup.phone] });
      d.lines(w.summary).list(w.highlights);
    }));
    section('education', (d) => newest(m.education, 'startDate', 'endDate').forEach((e) => {
      const first = U.paragraphs(e.summary)[0] || '';
      const deg = [e.studyType, e.area].filter(Boolean).join(', ') || e.institution || (first.length <= 90 && !first.includes('\n') && !/^\s*(?:[-–—•▪●◦‣*]|\d{1,2}[.)])\s/.test(first) ? first : '') || ((e.courses || []).length ? T_.courses : '');
      d.h(3, deg);
      d.p(join([e.endDate ? (e.status === 'expected' ? `${T_.expected} ` : '') + mmyyyy(e.endDate) : '', join([deg === e.institution ? '' : e.institution, e.location], ' — ')]));
      d.p(join([e.score && `${T_.gpa}: ${e.score}`, e.credits && `${T_.credits}: ${e.credits}`, (e.status === 'withdrawn' || e.status === 'coursework') && e.startDate ? range(e.startDate, e.endDate) : '']));
      d.p((e.courses || []).join(', '));
    }));
    section('certificates', (d) => newest(m.certificates, 'date', 'date').forEach((c) => { d.h(3, c.name || ''); d.p(join([c.date ? mmyyyy(c.date) : '', c.issuer, c.number && `${T_.number} ${c.number}`])); }));
    section('languages', (d) => d.list((m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      return join([l.language || l.code, l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''], ' — ');
    })));
    section('skills', (d) => d.list(U.skillRuns(m.skills).flatMap((r) => (r.plain ? [r.items.map((k) => k.name).join(' · ')]
      : r.items.map((k) => [k.name, k.level].filter(Boolean).join(' (') + (k.level ? ')' : '') + ((k.keywords || []).length ? ': ' + k.keywords.join(', ') : ''))))));
    section('awards', (d) => newest(m.awards, 'date', 'date').forEach((a) => { d.h(3, join([a.title, a.awarder], ' — ')); d.p(a.date ? mmyyyy(a.date) : ''); d.lines(a.summary); }));
    section('volunteer', (d) => newest(m.volunteer, 'startDate', 'endDate').forEach((v) => { d.h(3, join([v.position, v.organization], ' — ')); d.p(join([range(v.startDate, v.endDate), v.hoursPerWeek ? `${v.hoursPerWeek} ${T_.hours}` : ''])); d.lines(v.summary).list(v.highlights); }));
    section('publications', (d) => d.list((m.publications || []).map((p) => [p.name, p.publisher, p.releaseDate && mmyyyy(p.releaseDate), p.url && bare(p.url)].filter(Boolean).join('. '))));
    section('projects', (d) => newest(m.projects, 'startDate', 'endDate').forEach((p) => { d.h(3, p.name || ''); d.p(range(p.startDate, p.endDate)); d.lines(p.description).list(p.highlights); }));
    section('references', (d) => (m.references || []).forEach((r) => { d.h(3, r.name || ''); d.lines(r.reference); }));
  };

  /** Tabellarischer Lebenslauf (Germany, js/docx-layouts/de-lebenslauf.js): an entry's date comes first, as in its column. */
  LAYOUTS['de-lebenslauf'] = (md, { m, b, s }) => {
    const T_ = PCV.layouts['de-lebenslauf'].T_;
    const mmjjjj = (x) => { const p = parse(x); return !p ? String(x || '') : p.m ? `${String(p.m).padStart(2, '0')}/${p.y}` : String(p.y); };
    const range = (a, e) => (!a && !e ? '' : a && !e ? `${T_.since} ${mmjjjj(a)}` : !a ? mmjjjj(e) : mmjjjj(a) === mmjjjj(e) ? mmjjjj(a) : `${mmjjjj(a)} – ${mmjjjj(e)}`);
    const dmy = (x) => { const p = parse(x); return !p ? String(x || '') : [p.d && String(p.d).padStart(2, '0'), p.m && String(p.m).padStart(2, '0'), p.y].filter(Boolean).join('.'); };
    const section = (key, fn) => { if (hidden(s, key)) return; const sub = new Doc(); fn(sub); if (sub.blocks.length) md.h(2, T_[key]).push(sub.blocks); };
    /** An entry: its date and title as a heading, then its lines. */
    const entry = (d, date, title, rest, bullets) => { d.h(3, join([date, title])); rest.forEach((r) => d.lines(r)); d.list(bullets); };
    md.h(1, T_.title);
    const loc = b.location || {};
    const addr = [...U.lines(loc.address), [loc.postalCode, loc.city].filter((v) => v && !String(loc.address || '').includes(v)).join(' '), loc.countryCode && loc.countryCode !== 'DE' ? U.displayName('region', loc.countryCode, 'de') : ''].filter(Boolean).join(', ');
    const nat = (b.nationalities || []).map((c) => (/^[A-Za-z]{2}$/.test(c) ? U.displayName('region', c.toUpperCase(), 'de') || c : c)).join(', ');
    const pe = (l, v, md2) => (v ? { md: lead(`${esc(l, false)}: ${md2 || esc(v, false)}`) } : null);
    section('personal', (d) => d.list([pe(T_.name, M.displayName(b)), pe(T_.address, addr), pe(T_.phone, b.phone, tel(b.phone)), pe(T_.email, b.email, email(b.email)), pe(T_.web, b.url, web(b.url)),
      pe(T_.born, b.birthDate && dmy(b.birthDate)), pe(T_.nationality, nat)].filter(Boolean)));
    if (b.summary) section('summary', (d) => d.lines(b.summary));
    section('work', (d) => newest(m.work, 'startDate', 'endDate').forEach((w) => entry(d, range(w.startDate, w.endDate), w.position || w.name || '', [join([w.position ? w.name : '', w.department, w.location], ', '), w.summary], w.highlights)));
    section('education', (d) => newest(m.education, 'startDate', 'endDate').forEach((e) => {
      const st2 = e.status === 'expected' ? ` (${T_.expected})` : e.status === 'withdrawn' || e.status === 'coursework' ? ` (${T_.withdrawn})` : e.status === 'enrolled' ? ` (${T_.enrolled})` : '';
      const t = ([e.studyType, e.area].filter(Boolean).join(' ') || e.institution || (e.summary ? '' : (e.courses || []).length ? T_.courses : '')) + st2;
      entry(d, range(e.startDate, e.endDate), t, [join([t.startsWith(e.institution || '\u0000') ? '' : e.institution, e.location], ', '), join([e.score && `${T_.grade}: ${e.score}`, (e.courses || []).join(', ')]), e.summary]);
    }));
    section('certificates', (d) => d.list(newest(m.certificates, 'date', 'date').map((c) => join([c.date ? mmjjjj(c.date) : '', c.name, [c.issuer, c.number].filter(Boolean).join(', ')]))));
    section('skills', (d) => {
      const langs = (m.languages || []).map((l) => {
        const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
        return [l.language || l.code, l.native ? T_.native : dims.length ? `${[...new Set(dims)].join('/')} (${T_.cefr})` : l.fluency].filter(Boolean).join(' – ');
      });
      d.list([langs.length ? `${T_.languages}: ${langs.join(', ')}` : '', ...U.skillRuns(m.skills).flatMap((r) => (r.plain ? [r.items.map((k) => k.name).join(' · ')]
        : r.items.map((k) => join([k.name, [k.level, (k.keywords || []).join(', ')].filter(Boolean).join(' – ')], ': '))))]);
    });
    section('projects', (d) => newest(m.projects, 'startDate', 'endDate').forEach((p) => entry(d, range(p.startDate, p.endDate), p.name || '', [join([(p.roles || []).join(', '), p.entity], ', '), p.description], p.highlights)));
    section('volunteer', (d) => newest(m.volunteer, 'startDate', 'endDate').forEach((v) => entry(d, range(v.startDate, v.endDate), v.position || v.organization || '', [v.position ? v.organization : '', v.summary], v.highlights)));
    section('awards', (d) => d.list(newest(m.awards, 'date', 'date').map((a) => join([a.date ? mmjjjj(a.date) : '', a.title, a.awarder]))));
    section('publications', (d) => d.list(newest(m.publications, 'releaseDate', 'releaseDate').map((p) => join([p.releaseDate ? mmjjjj(p.releaseDate) : '', p.name, [p.publisher, p.url && bare(p.url)].filter(Boolean).join(', ')]))));
    section('interests', (d) => d.p((m.interests || []).map((i) => [i.name, (i.keywords || []).join(', ')].filter(Boolean).join(': ')).join(' · ')));
    section('references', (d) => (m.references || []).forEach((r) => { d.p(r.name); d.lines(r.reference); }));
    if (s.signature !== false) {
      const now = new Date(), dd = parse(s.documentDate) && parse(s.documentDate).d ? s.documentDate : `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      md.p(`${T_.placeDate}: ${[s.signaturePlace, dmy(dd)].filter(Boolean).join(', ')}`);
    }
  };

  /** 職務経歴書 (Japan, js/docx-layouts/jp-shokumu.js). */
  LAYOUTS['jp-shokumu'] = (md, { m, b, s }) => {
    const T_ = PCV.layouts['jp-shokumu'].T_, JP = PCV.layouts['jp-rirekisho'].jp;
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const order = s.jpOrder === 'reverse' || s.jpOrder === 'career' ? s.jpOrder : 'chronological';
    const date = JP.docDate(s);
    const range = (a, e) => (a || e ? `${a ? JP.dateText(a, cal, false) : ''}${T_.tilde}${e ? JP.dateText(e, cal, false) : T_.present}` : '');
    const length = (a, e) => {
      const p = JP.parse(a), q = JP.parse(e || date);
      if (!p || !q || !p.m || !q.m) return '';
      const n = (q.y - p.y) * 12 + q.m - p.m + 1;
      return n <= 0 ? '' : (n >= 12 ? Math.floor(n / 12) + T_.years : '') + (n % 12) + T_.months;
    };
    const section = (t, fn) => { const sub = new Doc(); fn(sub); if (sub.blocks.length) md.h(2, t).push(sub.blocks); };
    md.h(1, T_.title);
    md.p(JP.dateText(date, cal)).p(M.displayName(b)).p([b.phone, b.email].filter(Boolean).join('　'), { tel: [b.phone] });
    const app = b.application || {};
    if (app.position) section(T_.position, (d) => d.lines(app.position));
    if (b.summary) section(T_.summary, (d) => d.lines(b.summary));
    const byDate = (dir) => (a, c) => dir * (JP.cmp(a.startDate, c.startDate) || JP.cmp(a.endDate || '9999', c.endDate || '9999'));
    const work = (m.work || []).slice();
    if (order === 'career') section(T_.brief, (d) => d.list(work.slice().sort(byDate(1)).map((w) => [range(w.startDate, w.endDate), w.name, w.department, w.position].filter(Boolean).join('　'))));
    const groups = [];
    if (order === 'career') {
      for (const w of work) { const k = w.category || ''; let g = groups.find((x) => x.key === k); if (!g) groups.push(g = { key: k, items: [] }); g.items.push(w); }
      const i = groups.findIndex((g) => !g.key); if (i >= 0 && groups.length > 1) { const [g] = groups.splice(i, 1); g.key = T_.other; groups.push(g); }
    } else groups.push({ key: '', items: work.sort(byDate(order === 'reverse' ? -1 : 1)) });
    section(T_.work, (d) => groups.forEach((g) => {
      if (g.key) d.h(3, `【${g.key}】`);
      g.items.forEach((w) => {
        const len = length(w.startDate, w.endDate);
        d.h(g.key ? 4 : 3, (w.name || w.position || '') + (w.employmentType ? `（${w.employmentType}）` : ''));
        d.p(`${T_.period}：${range(w.startDate, w.endDate)}${len ? `（${len}）` : ''}`);
        if (w.description) d.lines(T_.business + w.description);
        d.lines([w.department, w.name ? w.position : ''].filter(Boolean).join('　'));
        d.lines(w.summary);
        if ((w.highlights || []).length) d.p(T_.results).list(w.highlights);
        if (w.endDate && w.endNote) d.lines(T_.leaving + w.endNote);
        d.lines(w.location);
      });
    }));
    section(T_.skills, (d) => d.list(U.skillRuns(m.skills).flatMap((r) => (r.plain ? [r.items.map((k) => k.name).join('、')]
      : r.items.map((k) => [k.name, k.level && `（${k.level}）`].filter(Boolean).join('') + ((k.keywords || []).length ? '：' + k.keywords.join('、') : ''))))));
    section(T_.languages, (d) => d.list((m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      const lvl = [l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join('　');
      return (l.language || l.code || '') + (lvl ? '：' + lvl : '');
    })));
    section(T_.certs, (d) => d.list((m.certificates || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).map((c) => [c.date ? JP.dateText(c.date, cal, false) : '', c.name].filter(Boolean).join('　'))));
    section(T_.projects, (d) => (m.projects || []).forEach((p) => { d.list([[p.name, range(p.startDate, p.endDate) && `（${range(p.startDate, p.endDate)}）`].filter(Boolean).join('')]); d.lines(p.description); }));
    section(T_.awards, (d) => d.list((m.awards || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).map((a) => [a.date ? JP.dateText(a.date, cal, false) : '', [a.title, a.awarder && `（${a.awarder}）`].filter(Boolean).join('')].filter(Boolean).join('　'))));
    if (app.selfPR) section(T_.pr, (d) => d.lines(app.selfPR));
    md.p(T_.end);
  };

  /** 履歴書 (Japan, js/docx-layouts/jp-rirekisho.js): the personal boxes as a list; 学歴・職歴 and 免許・資格 as the form's
   *  year | month | text rows (rows past the form's are not split off: a Markdown table has no pages). */
  LAYOUTS['jp-rirekisho'] = (md, { m, b, s }) => {
    const R = PCV.layouts['jp-rirekisho'], T_ = R.T_, JP = R.jp;
    const cal = s.calendar === 'japanese' ? 'japanese' : 'gregorian';
    const date = JP.docDate(s), dp = JP.parse(date);
    md.h(1, T_.title);
    md.p(`${JP.yearText(dp, cal)}${T_.asOf[0]}${dp.m}${T_.asOf[1]}${dp.d}${T_.asOf[2]}`);
    const bp = JP.parse(b.birthDate);
    const birth = bp ? `${JP.yearText(bp, cal)}${T_.born[0]}${bp.m ? bp.m + T_.born[1] : ''}${bp.d ? bp.d + T_.born[2] : ''}${bp.m && bp.d ? `${T_.born[3]}${JP.age(b.birthDate, date)}${T_.born[4]}` : ''}` : b.birthDate;
    const item = (l, v) => (v ? `${l}：${v}` : '');
    const loc = b.location || {}, alt = b.contactAddress || {};
    const place = (d) => [d.postalCode ? `${T_.postal}${d.postalCode}` : '', String(d.address || '').split('\n').map((x) => x.trim()).filter(Boolean).join(' ')].filter(Boolean).join(' ');
    const home = { postalCode: loc.postalCode, address: R.addressText(loc) };
    md.list([item(T_.reading, b.nameReading), item(T_.name, M.displayName(b)), birth || '', item(T_.gender.replace('※', ''), b.gender),
      item(`${T_.address}（${T_.reading}）`, loc.addressReading), item(T_.address, place(home)), { md: esc(item(T_.phone, [b.phone, b.email].filter(Boolean).join('　')), { tel: [b.phone] }) },
      item(`${T_.contact}（${T_.reading}）`, alt.addressReading), item(T_.contact, place(alt)), { md: esc(item(`${T_.contact}　${T_.phone}`, [alt.phone, alt.email].filter(Boolean).join('　')), { tel: [alt.phone] }) }]);
    const rows = R.historyRows(m, cal, date).map((r) => [r.y, r.m, r.text]);
    md.h(2, T_.history.join('').replace('（各別にまとめて書く）', '')).table([T_.year, T_.month, T_.history.join('').replace('（各別にまとめて書く）', '')], rows);
    const lic = (m.certificates || []).slice().sort((a, c) => JP.cmp(a.date, c.date)).map((c) => { const p = JP.parse(c.date); return [JP.yearText(p, cal), p && p.m ? String(p.m) : '', c.name || '']; });
    if (lic.length) md.h(2, T_.licences.join('')).table([T_.year, T_.month, T_.licences.join('')], lic);
    const app = b.application || {};
    const mot = [app.motivation, app.selfPR].filter(Boolean).join('\n');
    if (mot) md.h(2, T_.motivation).lines(mot);
    if (app.requests) md.h(2, T_.requests).lines(app.requests);
  };

  /** 이력서 (Korea, js/docx-layouts/kr-standard.js): the application form's boxes as lists and short tables, then 기본 사항,
   *  필요시 추가사항 (what was filled in) and the 자기소개서. Rows the form leaves empty for handwriting are left out. */
  LAYOUTS['kr-standard'] = (md, { m, b, s }) => {
    const KR = PCV.layouts['kr-standard'], T_ = KR.T_;
    const blind = !!s.blind, app = b.application || {}, loc = b.location || {};
    const cmp = cmpDate;
    const today = (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; })();
    const docP = parse(s.documentDate) && parse(s.documentDate).d ? parse(s.documentDate) : today;
    const docIso = `${docP.y}-${String(docP.m).padStart(2, '0')}-${String(docP.d).padStart(2, '0')}`;
    const dot = (x) => { const p = parse(x); return p ? `${p.y}.${p.m ? p.m + '.' : ''}${p.m && p.d ? p.d + '.' : ''}` : String(x || ''); };
    const ym = (x) => { const p = parse(x); return p ? `${p.y}${T_.y}${p.m ? ' ' + p.m + T_.m : ''}` : String(x || ''); };
    const span = (fmt, a, e) => (a || e ? `${a ? fmt(a) : ''} ${T_.tilde} ${e ? fmt(e) : T_.present}`.trim() : '');
    const months = (a, e) => { const p = parse(a), q = e ? parse(e) : docP; if (!p || !q || !p.m || !q.m) return ''; const n = (q.y - p.y) * 12 + q.m - p.m + 1; return n > 0 ? n + T_.monthUnit : ''; };
    const work = (m.work || []).slice().sort((a, c) => cmp(c.startDate, a.startDate) || cmp(c.endDate || '9999', a.endDate || '9999'));
    const certs = (m.certificates || []).slice().sort((a, c) => cmp(c.date, a.date));
    const edu = m.education || [];
    const training = edu.filter((e) => e.level === 'nonFormal'), degrees = edu.filter((e) => T_.levels[e.level]);
    const phone = b.phone ? String(b.phone) : '';
    const isMobile = /^(\+?82[\s.-]*|0)1[016789]\b/.test(phone.replace(/[()]/g, '').trim());
    const statusOf = (e) => { let k = e.status; if (!k) k = e.endDate ? (cmp(e.endDate, docIso) > 0 ? 'enrolled' : 'completed') : e.startDate ? 'enrolled' : ''; return k === 'expected' ? 'enrolled' : k; };
    const dis = U.isObj(app.disability) ? app.disability : {};
    const hasDis = ['type', 'degree', 'number'].some((k) => dis[k]);
    const item = (l, v) => (v ? `${label(l)}: ${v}` : '');
    const trainName = (e) => [e.studyType, e.area].filter(Boolean).join(' ') || (blind ? '' : e.institution);
    const trainContent = (e) => [blind ? '' : (trainName(e) !== e.institution ? e.institution : ''), e.summary, (e.courses || []).join(', ')].filter(Boolean).join(' · ');

    /* 응시원서[이력서 포함] */
    md.h(1, T_.title);
    md.list([item(T_.name, join([M.displayName(b) && `${T_.ko} ${M.displayName(b)}`, b.altName && `${T_.en} ${b.altName}`], ' ')),
      item(T_.address, [loc.postalCode ? `(${loc.postalCode})` : '', U.lines(loc.address).join(' ') || M.locationText(loc, 'ko-KR', { withAddress: false })].filter(Boolean).join(' ')),
      item(T_.kind, app.applicantType === 'new' ? T_.newcomer : app.applicantType === 'experienced' ? T_.experienced : ''), item(T_.job, app.position),
      { md: esc(item(T_.contact, join([phone && `${isMobile ? T_.mobile : T_.tel} ${phone}`, b.email && `${T_.email} ${b.email}`], ' · ')), { tel: [phone] }) }]);
    const sect = (title, head, rows) => { if (rows.length) md.h(2, label(title)).table(head.map(label), rows); };
    sect(T_.career, [T_.company, T_.duty, T_.rank, T_.period], work.map((w) => [w.name, w.summary || w.department, w.position, span(ym, w.startDate, w.endDate)]));
    sect(T_.cert, [T_.certName, T_.certNo, T_.issuer, T_.certDate], certs.map((c) => [c.name, c.number, c.issuer, dot(c.date)]));
    if (!blind && degrees.length) {
      md.h(2, T_.edu).list(Object.entries(T_.levels).map(([k, name]) => {
        const at = degrees.filter((e) => e.level === k); if (!at.length) return '';
        const sts = [...new Set(at.map(statusOf))].map((x) => T_.statuses[x]).filter(Boolean);
        return join([name, at.map((e) => e.area).filter(Boolean).join(', '), sts.join(', ')]);
      }));
    }
    sect(T_.training, [T_.trainName, T_.trainContent, T_.trainHours], training.map((e) => [trainName(e), trainContent(e), e.credits]));
    if (app.veteranNumber) md.h(2, label(T_.veteran)).list([item(T_.veteranNo, app.veteranNumber)]);
    if (hasDis) md.h(2, label(T_.disability)).list([item(T_.disType, dis.type), item(T_.disDegree, dis.degree), item(T_.disNo, dis.number)]);

    /* 기본 사항 (details) */
    const num = (i, t) => `${i + 1}. ${t || ''}`.trim();
    const basics = new Doc();
    if (work.length) {
      basics.h(3, T_.s1.trim());
      work.forEach((w, i) => {
        basics.h(4, join([num(i, w.name || ''), w.department && `(${w.department})`], ' '));
        basics.list([item(T_.workPeriod, join([span(dot, w.startDate, w.endDate), months(w.startDate, w.endDate) && `(${months(w.startDate, w.endDate)})`], ' ')), item(T_.position, w.position)]);
        if (w.summary || (w.highlights || []).length) { basics.p(label(T_.results)); basics.lines(w.summary).list(w.highlights); }
      });
    }
    if (certs.length) basics.h(3, T_.s2.trim()).table([T_.certKind, T_.certNo, T_.issuer, T_.passDate].map(label), certs.map((c, i) => [num(i, c.name), c.number, c.issuer, dot(c.date)]));
    if (training.length) basics.h(3, T_.s3.trim()).table([T_.trainName, T_.trainContent, T_.trainHours].map(label), training.map((e) => [trainName(e), trainContent(e), e.credits]));
    if (app.veteranNumber) basics.h(3, T_.s4.trim()).list([item(T_.veteranNo, app.veteranNumber)]);
    if (hasDis) basics.h(3, T_.s5.trim()).list([item(T_.disType, dis.type), item(T_.disDegree, dis.degree), item(T_.disNo, dis.number)]);
    if (basics.blocks.length) md.h(2, T_.basic).push(basics.blocks);

    /* 필요시 추가사항: only what was filled in */
    const extras = new Doc();
    const pubs = (m.publications || []).slice().sort((a, c) => cmp(c.releaseDate, a.releaseDate));
    if (pubs.length) {
      extras.h(3, T_.e1.trim()).p(T_.papers.replace(/^\s*▪\s*/, '')).list(pubs.map((p, i) => join([num(i, p.name), p.publisher, dot(p.releaseDate)])));
      const sums = pubs.filter((p) => p.summary);
      if (sums.length) { extras.h(3, T_.e11.trim()); sums.forEach((p) => { extras.p(T_.bullet + (p.name || '')).lines(p.summary); }); }
    }
    const awards = (m.awards || []).slice().sort((a, c) => cmp(c.date, a.date));
    if (awards.length) { extras.h(3, T_.e3.trim()); awards.forEach((a, i) => { extras.list([join([num(i, a.title), dot(a.date), a.awarder])]); extras.lines(a.summary); }); }
    const langs = (m.languages || []).map((l) => {
      const dims = PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k]) => l.cefr[k]);
      return [l.language || l.code, l.native ? T_.native : l.fluency, dims.length ? 'CEFR ' + [...new Set(dims)].join('/') : ''].filter(Boolean).join(' ');
    });
    const others = [
      langs.length && `${T_.languages}: ${langs.join(', ')}`,
      (m.skills || []).length && `${T_.skills}: ${m.skills.map((k) => [k.name, (k.keywords || []).length ? `(${k.keywords.join(', ')})` : ''].filter(Boolean).join(' ')).join(', ')}`,
      ...(m.projects || []).map((p) => `${T_.projects}: ${[p.name, span(dot, p.startDate, p.endDate) && `(${span(dot, p.startDate, p.endDate)})`].filter(Boolean).join(' ')}${p.description ? ' — ' + p.description : ''}`),
      ...(m.volunteer || []).map((v) => `${T_.volunteer}: ${[v.position, v.organization].filter(Boolean).join(', ')}${span(dot, v.startDate, v.endDate) ? ` (${span(dot, v.startDate, v.endDate)})` : ''}`),
    ].filter(Boolean);
    if (others.length) extras.h(3, T_.e4.trim()).list(others);
    const low = app.lowIncome === 'basicLivelihood' ? T_.lowBasic : app.lowIncome === 'singleParent' ? T_.lowSingle : '';
    if (low) extras.h(3, T_.e5.trim()).list([item(T_.lowApplies, low)]);
    if (extras.blocks.length) md.h(2, T_.extra).push(extras.blocks);

    /* 자기소개서 */
    const answers = KR.ANSWERS.map((k) => app[k] || '');
    if (answers.some(Boolean)) {
      md.h(1, T_.essayTitle).p(T_.essayNote);
      T_.questions.forEach((q, i) => { const [first, ...rest] = q.split('\n'); md.h(3, first); rest.forEach((r) => md.p(r)); md.lines(answers[i]); });
    }
  };

  /* ---------------- Build and read ---------------- */
  /** The end note's words: the PDF's and the Word document's ("This document contains …", in the CV's language). */
  const noteLabel = (L) => String(L.embedded || '');
  /** model: the CV (plain JSON Resume, materialised); opts: { layout, data (the model whose files are embedded; default
   *  `model`), embed (false: no machine-readable data), photo (false: the data without the photo) } → { text, files: [names
   *  embedded] } */
  function build(model, opts = {}) {
    const m = U.clean(U.deepCopy(model)) || {};
    const s = M.settings(model), L = PCV.i18n.labels(model), locale = s.locale || 'en';
    const id = LAYOUTS[opts.layout || s.layout] ? (opts.layout || s.layout) : 'default';
    const md = new Doc();
    LAYOUTS[id](md, { m, b: m.basics || {}, s: Object.assign({ order: M.defaults().order }, s), L, locale });
    // The photo (a data URL, often 100 KB) travels in resume.json only, the file import reads: once, not five times;
    // opts.photo false leaves it out of the data altogether (the text shared where a file cannot be: app.js)
    const given = opts.data || model, had = !!(given.basics && given.basics.image);
    const noPhoto = had ? Object.assign(U.deepCopy(given), { basics: Object.assign(U.deepCopy(given.basics), { image: undefined }) }) : given;
    const data = opts.photo === false ? noPhoto : given, photo = had && opts.photo !== false;
    const without = opts.embed !== false && photo ? PCV.pdf.attachmentsFor(noPhoto) : null;
    const files = opts.embed === false ? [] : PCV.pdf.attachmentsFor(data).map((f, i) => (without && f.id !== 'jsonresume' ? without[i] : f));
    if (files.length) {
      md.raw('* * *');
      md.p(`${noteLabel(L)}: ${files.map((f) => f.standard).join(' · ')}`);
      // (the photo's place is said in the files' descriptions, not in the end note: the PDF and the DOCX say nothing of it either)
      const described = files.map((f) => (!photo ? f : Object.assign({}, f, { description: f.description + (f.id === 'jsonresume' ? '; the only file with the photo' : '; the photo is in resume.json only') })));
      md.code([ABOUT, ...described.map(define), `[polyglot-cv:generator]: urn:polyglot-cv:generator "${PCV.GENERATOR.replace(/["\\]/g, '')}"`].join('\n'));
    }
    return { text: md.text(), files: files.map((f) => f.name), layout: id };
  }
  /** The files a Markdown file carries (async): every link reference definition [polyglot-cv:<file name>] (the file in
   *  its title, `undefine`; also indented up to 3 spaces, with the destination or the title on the next line, the title in
   *  "…", '…' or (…) and spread over lines), and, in files from earlier versions, every fenced code block whose info
   *  string names a file ("```json resume.json"), its text exactly. → Promise<[{ name, data }]> */
  const DEFINED = /^ {0,3}\[polyglot-cv:([\w.-]+\.\w+)\]:[ \t]*\n?[ \t]*(?:<[^<>\n]*>|[^\s<>]+)(?:[ \t]*\n?[ \t]*|[ \t]+)("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\((?:[^()\\]|\\[\s\S])*\))[ \t]*$/gm;
  async function extract(text) {
    const t = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), out = [];
    for (const d of t.matchAll(DEFINED)) {
      if (/\n[ \t]*\n/.test(d[0])) continue; // (a blank line ends a definition)
      const data = await undefine(d[2].slice(1, -1).replace(/\\([!-/:-@[-`{-~])/g, '$1'));
      if (data != null) out.push({ name: d[1], data });
    }
    const lines = t.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const open = /^ {0,3}(`{3,})[ \t]*([\w+-]+)[ \t]+([\w.-]+\.[\w]+)[ \t]*$/.exec(lines[i]);
      if (!open) continue;
      const n = open[1].length, body = [];
      let j = i + 1;
      for (; j < lines.length; j++) { const c = /^ {0,3}(`+)[ \t]*$/.exec(lines[j]); if (c && c[1].length >= n) break; body.push(lines[j]); }
      if (j >= lines.length) break; // never closed: not ours
      out.push({ name: open[3], data: body.join('\n') });
      i = j;
    }
    return out;
  }
  /** Does this text look like a Markdown file (rather than JSON, XML or HTML)? */
  const detect = (text, name) => /\.(md|markdown)$/i.test(name || '') || /^ {0,3}`{3,}[\w+-]+[ \t]+[\w.-]+\.\w+[ \t]*$/m.test(text)
    || ((/^\s*#{1,6} \S/m.test(text) || /^ {0,3}\[polyglot-cv:[\w.-]+\.\w+\]:/m.test(text)) && !/^\s*</.test(text));

  PCV.markdown = { build, extract, detect, esc, fence, ready, compressing: () => !!deflate, mime: MIME, layouts: Object.keys(LAYOUTS) };
})();
