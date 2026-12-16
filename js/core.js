/* Polyglot CV — shared utilities. Classic script (no modules) so the app also works from file://. */
(function () {
  'use strict';
  const PCV = (window.PCV = window.PCV || {});
  PCV.formats = PCV.formats || {};
  /** App version, written into every exported file (semantic versioning). */
  PCV.VERSION = '1.0.0';
  PCV.GENERATOR = 'Polyglot CV ' + PCV.VERSION;

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isBlank = (v) =>
    v == null || (typeof v === 'string' && v.trim() === '') ||
    (Array.isArray(v) && v.every(isBlank)) ||
    (isObj(v) && Object.keys(v).every((k) => isBlank(v[k])));

  /** Characters no XML 1.0 document may hold, even escaped: C0 controls but tab, line feed and carriage return; U+FFFE,
   *  U+FFFF; unpaired surrogates. Pasted or imported text can carry them (\v, \f); every export goes through clean(). */
  const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
  /** Deep-remove empty strings, empty arrays and empty objects. Keeps false/0. Strings lose characters XML cannot hold. */
  function clean(v) {
    if (Array.isArray(v)) {
      const out = v.map(clean).filter((x) => !isBlank(x));
      return out;
    }
    if (isObj(v)) {
      const out = {};
      for (const k of Object.keys(v)) {
        const c = clean(v[k]);
        if (!isBlank(c)) out[k] = c;
      }
      return out;
    }
    return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(NOT_XML, '') : v;
  }

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  // XML 1.0 forbids most C0 controls even when escaped (in HTML they are parse errors too), so escaping drops them.
  const esc = (s) => String(s == null ? '' : s).replace(NOT_XML, '').replace(/[&<>"']/g, (c) => ESC[c]);
  const xmlText = esc;

  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const paragraphs = (s) => String(s || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

  /* ---------- Dates ----------
   * Stored as ISO 8601 with the precision the person actually knows: "YYYY", "YYYY-MM" or "YYYY-MM-DD".
   * No precision is invented. Formatting uses Intl, so the resume locale's calendar and numerals apply. */
  function parseDate(s) {
    const m = /^\s*(-?\d{1,4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?\s*$/.exec(String(s || ''));
    if (!m) return null;
    return { y: +m[1], m: m[2] ? +m[2] : null, d: m[3] ? +m[3] : null };
  }
  function normDate(s) {
    // Accept a few common shapes and return ISO partial date; otherwise return the input unchanged.
    if (!s) return '';
    s = String(s).trim();
    let m;
    if ((m = /^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?:T.*)?$/.exec(s))) {
      return [m[1], m[2] && m[2].padStart(2, '0'), m[3] && m[3].padStart(2, '0')].filter(Boolean).join('-');
    }
    return s;
  }
  function fmtDate(s, locale) {
    const p = parseDate(s);
    if (!p) return String(s || ''); // free text such as "circa 1998" is shown verbatim
    const d = new Date(Date.UTC(p.y, (p.m || 1) - 1, p.d || 1, 12));
    const opt = { timeZone: 'UTC', year: 'numeric' };
    if (p.m) opt.month = 'short';
    if (p.d) opt.day = 'numeric';
    try { return new Intl.DateTimeFormat(locale || undefined, opt).format(d); }
    catch (e) { return s; }
  }
  function fmtRange(start, end, locale, labels, ongoing) {
    const a = start ? fmtDate(start, locale) : '';
    const b = end ? fmtDate(end, locale) : (start && ongoing !== false ? (labels && labels.present) || 'Present' : '');
    if (a && b) return a + ' – ' + b;
    return a || b || '';
  }

  /* ---------- Locale helpers ---------- */
  function displayName(type, code, locale) {
    if (!code) return '';
    try {
      const dn = new Intl.DisplayNames([locale || 'en', 'en'], { type, fallback: 'none' });
      return dn.of(type === 'region' ? String(code).toUpperCase() : code) || code;
    } catch (e) { return code; }
  }
  const RTL_LANGS = /^(ar|arc|ckb|dv|fa|ha-Arab|he|iw|khw|ks|ku-Arab|nqo|ps|sd|syr|ug|ur|yi)(-|$)/i;
  function dirOf(locale, explicit) {
    if (explicit === 'rtl' || explicit === 'ltr') return explicit;
    try {
      const li = new Intl.Locale(locale);
      const info = li.textInfo || (li.getTextInfo && li.getTextInfo());
      if (info && info.direction) return info.direction;
    } catch (e) { /* ignore */ }
    return RTL_LANGS.test(locale || '') ? 'rtl' : 'ltr';
  }

  /** Separator for short inline lists in the resume language. */
  function listSep(locale) {
    const l = String(locale || '').toLowerCase();
    if (/^(ar|fa|ur|ps|sd|ug|ckb|ku-arab)\b/.test(l)) return '، ';
    if (/^(zh|ja)\b/.test(l)) return '、';
    return ', ';
  }

  /** Skills (or interests) in consecutive runs, order kept: a run of names alone (no level, no keywords) is `plain` and prints
   *  as one inline list; each other item keeps its own row. Shared by the PDF, DOCX, Markdown and hResume exports. */
  function skillRuns(items) {
    const out = [];
    (items || []).filter((k) => k && k.name).forEach((k) => {
      const plain = !k.level && !(k.keywords || []).length;
      if (!out.length || out[out.length - 1].plain !== plain) out.push({ plain, items: [] });
      out[out.length - 1].items.push(k);
    });
    return out;
  }

  /* ---------- Telephone links ----------
   * One rule for every document that prints a phone number (PDF, DOCX, Markdown, hResume): the number as written stays the
   * text; the link is an RFC 3966 tel: URI made from it, or none when nothing in it can be dialled (never a broken link). */
  /** Any Unicode decimal digit (full-width ０-９, Arabic-Indic ٠-٩, Devanagari …) → ASCII. Unicode gives every decimal digit
   *  set a run of ten code points, 0 to 9, so a digit's value is its distance from the start of its run, modulo 10. */
  const ND = /\p{Nd}/u;
  const asciiDigits = (s) => s.replace(/\p{Nd}/gu, (c) => {
    const cp = c.codePointAt(0);
    if (cp < 0x80) return c;
    let z = cp;
    while (z > 0 && ND.test(String.fromCodePoint(z - 1))) z--;
    return String((cp - z) % 10);
  });
  // an extension at the end, its mark a whole word: "ext. 12", "extension 12", "x12" / "x 12" / "#12" (not the x of "Fax"),
  // ";ext=12" (RFC 3966), 内線 12 (Japanese, also in brackets: （内線123）), 내선 12 (Korean), Durchwahl / Nebenstelle (German),
  // poste (French), interno / int. (Italian), доб. (Russian)
  const EXT = /^(.*?\d.*?)[\s,;]*\(?\s*(?<![\p{L}\p{Pd}])(?:ext(?:ension)?\.?|x|#|内線|내선|durchwahl|nebenstelle|poste|interno|int\.|доб\.?)(?!\p{L})\s*[:.=]?\s*(\d{1,10})\s*\)?\s*$/iu;
  // marks of layout only: spaces, dashes and hyphens (also − U+2212 and the katakana ー some write for one), dots,
  // brackets, slashes (German "030 / 123456"), middle dots
  const VISUAL = /[\s\p{Pd}−ー.()[\]/·・]/gu;
  // a year, a date or a range of them ("2020-2023", "2023-01-15", "31.12.2023", "2020/21"): not a phone number
  const DATE = '(?:(?:19|20)\\d\\d(?:[-./](?:\\d{1,2}|\\d{4})(?:[-./]\\d{1,2})?)?|\\d{1,2}[-./]\\d{1,2}[-./](?:19|20)\\d\\d)';
  const DATES = new RegExp('^' + DATE + '(?:\\s*[-–—/~〜]\\s*' + DATE + ')*$');
  /** A phone field's value → its tel: URI (RFC 3966), or null. A link only when the whole value is exactly one plausible
   *  phone number — a wrong link that looks right is worse than none, so anything else gets no link (and the form says so,
   *  PCV.model.phoneWarnings): labels ("Tel", "Fax", "Mobile"), notes, two numbers, dates, words.
   *  - Digits of any script become ASCII (full-width ０-９, Arabic-Indic …); bidi and other format marks are dropped;
   *    spaces, dashes, dots, brackets and slashes are separators ("030 / 123456" is one number).
   *  - International: a leading "+" (also "(+82)") and the digits, 7 to 15 (E.164); a "(0)" trunk prefix after the
   *    country code is not dialled ("+44 (0)20 …" → "tel:+4420…").
   *  - National: its digits as written (6 to 15), "tel:0301234567". A deliberate deviation from RFC 3966, whose
   *    local-number must carry a ;phone-context: the dialers of iOS, Android, macOS, Windows and PDF viewers dial the bare
   *    digits as a number of the country the phone is in, while a phone-context is shown or dropped inconsistently; and
   *    no country code is guessed (an address says where someone lives, not where their phone is registered: a wrong
   *    guess rings a stranger). "00…" / "011…" stay as written for the same reason.
   *  - An extension written with a whole-word mark ("ext. 12", "x12", ";ext=12", 内線123 …) → ";ext=N".
   *  - Not one number: two groups of 7+ digits, groups of one dashed shape ("555-0101 555-0102"), two halves of the same
   *    shape and 6+ digits each ("555 0101 555 0102"), a whole number (6+ digits) before a slash ("+49 30 123456 / 78")
   *    or before a spaced dash and up to 4 digits or an en/em dash and up to 3 ("+49 30 123456 - 78", "…123456–78"), years ("2023 2024"), a date among the
   *    groups, single digits ("1-2-3-4-5-6"). The whole value must be the one number: anything left over, no link. */
  function telHref(phone) {
    let s = asciiDigits(String(phone == null ? '' : phone).normalize('NFKC')).replace(/\p{Cf}/gu, '').trim();
    let ext = '';
    const em = EXT.exec(s);
    if (em) { s = em[1].trim(); ext = em[2]; }
    if (DATES.test(s) || !/^[\s\p{Pd}−ー.()[\]/·・\d+]+$/u.test(s)) return null; // dates; letters, labels, commas, notes
    const intl = /^[([]?\s*\+/.test(s);
    if (intl) s = s.replace(/\(\s*0\s*\)/, '');
    if (/\+/.test(s.replace(/^[([]?\s*\+/, ''))) return null; // a "+" inside: a second number
    const slash = s.indexOf('/');
    if (slash >= 0 && s.slice(0, slash).replace(/\D/g, '').length >= 6) return null; // a whole number, then something else
    const groups = s.split(/\s+/).filter((g) => /\d/.test(g));
    const shape = (g) => g.replace(/\d/g, '0'), count = (gs) => gs.join('').replace(/\D/g, '').length;
    if (groups.length > 1 && (groups.every((g) => g.replace(/\D/g, '').length >= 7) || (/[\p{Pd}.]/u.test(groups[0]) && groups.every((g) => shape(g) === shape(groups[0]))))) return null;
    // two numbers of one shape side by side ("555 0101 555 0102"): each half 6+ digits, the same groups
    for (let k = 1; k < groups.length; k++) {
      const a = groups.slice(0, k), b = groups.slice(k);
      if (count(a) >= 6 && count(b) >= 6 && a.map(shape).join(' ') === b.map(shape).join(' ')) return null;
    }
    if (groups.length > 1 && groups.every((g) => /^(?:19|20)\d\d$/.test(g))) return null; // years ("2023 2024")
    if (groups.some((g) => /^(?:\d{1,2}[.-]\d{1,2}[.-](?:19|20)\d\d|(?:19|20)\d\d[.-]\d{1,2}[.-]\d{1,2})$/.test(g))) return null; // a date among them
    const runs = s.split(/\D+/).filter(Boolean);
    if (runs.length >= 5 && runs.every((r) => r.length === 1)) return null; // "1-2-3-4-5-6"
    // a dash set off by spaces, or an en / em dash, after a whole number and before a short tail ("… 123456 - 78"): a
    // range, a direct dial or an extension — not known which
    const dash = /^(.*?)(?:\s+[\p{Pd}−]\s*(\d{1,4})|\s*[–—]\s*(\d{1,3}))$/u.exec(s);
    if (dash && dash[1].replace(/\D/g, '').length >= 6) return null; // (an en dash before 4 digits: a separator, "555–0199")
    const n = s.replace(VISUAL, '');
    if (!/^\+?\d+$/.test(n)) return null;
    const digits = n.replace('+', '').length;
    if (intl ? digits < 7 || digits > 15 : digits < 6 || digits > 15) return null;
    return 'tel:' + n + (ext ? ';ext=' + ext : '');
  }
  /** Links for the phone fields given (their values as written) → [{ text, link }], those with a tel: URI. */
  const telLinks = (...phones) => phones.filter((p) => p != null && String(p).trim()).map((p) => ({ text: String(p).trim(), link: telHref(p) })).filter((l) => l.link);
  /** A copy of a text style whose `links` make each of these phone numbers a tel: link wherever the text holds it
   *  (the PDF's T.layout and the DOCX runs cut styled text with linkSpans). */
  const telStyle = (style, ...phones) => Object.assign({}, style, { links: telLinks(...phones) });
  /** A styled span whose style carries `links` ([{ text, link }]) → spans cut where each link's text stands whole (not
   *  inside a longer word or number), that part carrying `link`; the spans have no `links`. */
  function linkSpans(sp) {
    if (!sp || !sp.links) return [sp];
    const base = Object.assign({}, sp); delete base.links;
    const text = String(sp.text == null ? '' : sp.text), hits = [];
    const word = (c) => !!c && /[\p{L}\p{N}]/u.test(c);
    for (const l of sp.links) {
      if (!l || !l.text || !l.link) continue;
      const at = [];
      for (let i = text.indexOf(l.text); i >= 0; i = text.indexOf(l.text, i + 1)) if (!word(text[i - 1]) && !word(text[i + l.text.length])) at.push(i);
      // (twice in the text: which one is the field's is not known, so neither is a link)
      if (at.length === 1) hits.push({ i: at[0], end: at[0] + l.text.length, link: l.link });
    }
    hits.sort((a, c) => a.i - c.i);
    const out = []; let at = 0;
    for (const h of hits) {
      if (h.i < at) continue;
      if (h.i > at) out.push(Object.assign({}, base, { text: text.slice(at, h.i) }));
      out.push(Object.assign({}, base, { text: text.slice(h.i, h.end), link: h.link }));
      at = h.end;
    }
    if (at < text.length || !out.length) out.push(Object.assign({}, base, { text: text.slice(at) }));
    return out;
  }

  /* ---------- Paths into the model ---------- */
  function getPath(obj, path) {
    return path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }
  function setPath(obj, path, val) {
    let o = obj;
    for (let i = 0; i < path.length - 1; i++) {
      const k = path[i];
      if (o[k] == null) o[k] = typeof path[i + 1] === 'number' ? [] : {};
      o = o[k];
    }
    o[path[path.length - 1]] = val;
  }

  /* ---------- Files ---------- */
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');
  function download(name, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function b64ToBytes(b64) {
    const bin = atob(b64); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- ZIP (store-only writer, store+deflate reader) ---------- */
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  /** ZIP writer. opts.deflate(bytes) → raw Deflate (method 8, readable by every unzip tool); an entry is stored
   *  instead when deflating doesn't make it smaller. opts.comment: archive comment (UTF-8). */
  function zip(files, opts = {}) {
    const parts = []; const central = []; let offset = 0;
    const now = new Date();
    const dosT = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosD = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      let body = data, method = 0;
      if (opts.deflate) { const z = opts.deflate(data); if (z.length < data.length) { body = z; method = 8; } }
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true);
      h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true);
      h.setUint32(18, body.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, body);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
      c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const comment = enc.encode(opts.comment || '').subarray(0, 65535);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true); e.setUint16(20, comment.length, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer), comment], { type: 'application/zip' });
  }
  async function unzip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a ZIP file');
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
      const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      let data = bytes.subarray(ds, ds + csize);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (method !== 0) data = null;
      if (data) out.push({ name, data });
      p += 46 + nl + xl + cl;
    }
    return out;
  }

  /* ---------- XML helpers (namespace-prefix agnostic) ---------- */
  function parseXML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const err = doc.getElementsByTagName('parsererror')[0];
    if (err) throw new Error('Invalid XML: ' + err.textContent.slice(0, 200));
    return doc;
  }
  const kids = (el, name) => (el ? Array.from(el.children).filter((c) => !name || c.localName === name) : []);
  const kid = (el, name) => kids(el, name)[0] || null;
  /** Follow a path of local names, e.g. q(el, 'PersonName/GivenName'). */
  function q(el, path) { return path.split('/').reduce((e, n) => kid(e, n), el); }
  function qa(el, path) {
    const parts = path.split('/'); const last = parts.pop();
    const parent = parts.length ? q(el, parts.join('/')) : el;
    return kids(parent, last);
  }
  const txt = (el, path) => { const e = path ? q(el, path) : el; return e ? e.textContent.trim() : ''; };

  /** Tiny XML tree builder. x('a', {attr}, ...children). Children: nodes or plain strings (text, escaped on output).
   *  null/undefined/'' children are dropped and elements left empty are dropped, unless attrs.$keep. */
  function x(name, attrs, ...children) {
    const flat = children.flat(Infinity).filter((c) => c != null && c !== '' && c !== false);
    if (!flat.length && !(attrs && attrs.$keep)) return null;
    return { name, attrs: attrs || {}, children: flat };
  }
  function serializeXML(node, depth = 0) {
    if (node == null) return '';
    const pad = '  '.repeat(depth);
    const a = Object.keys(node.attrs).filter((k) => k !== '$keep' && node.attrs[k] != null && node.attrs[k] !== '')
      .map((k) => ` ${k}="${xmlText(node.attrs[k])}"`).join('');
    if (!node.children.length) return `${pad}<${node.name}${a}/>`;
    if (node.children.every((c) => typeof c !== 'object')) return `${pad}<${node.name}${a}>${node.children.map(xmlText).join('')}</${node.name}>`;
    const inner = node.children.map((c) => (typeof c === 'object' ? serializeXML(c, depth + 1) : '  '.repeat(depth + 1) + xmlText(c))).join('\n');
    return `${pad}<${node.name}${a}>\n${inner}\n${pad}</${node.name}>`;
  }

  Object.assign(PCV, {
    util: {
      isObj, isBlank, clean, esc, xmlText, lines, paragraphs, parseDate, normDate, fmtDate, fmtRange,
      displayName, dirOf, listSep, skillRuns, telHref, telLinks, telStyle, linkSpans, getPath, setPath, download, b64ToBytes, zip, unzip, crc32,
      parseXML, kids, kid, q, qa, txt, x, serializeXML,
      enc: (s) => enc.encode(s), dec: (b) => dec.decode(b),
      deepCopy: (o) => JSON.parse(JSON.stringify(o)),
    },
  });
})();
