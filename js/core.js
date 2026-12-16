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
      displayName, dirOf, listSep, skillRuns, getPath, setPath, download, b64ToBytes, zip, unzip, crc32,
      parseXML, kids, kid, q, qa, txt, x, serializeXML,
      enc: (s) => enc.encode(s), dec: (b) => dec.decode(b),
      deepCopy: (o) => JSON.parse(JSON.stringify(o)),
    },
  });
})();
