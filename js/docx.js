/* DOCX engine: the open CV as a Word document (Office Open XML, ISO/IEC 29500 Transitional), written by hand and zipped
 * with the app's own ZIP writer (no library), so it works from file:// and in the single-file build.
 *
 *  - Same layout: js/docx-layouts/<id>.js mirror js/layouts/<id>.js (the default design with its heading column as a
 *    hanging indent, the national forms as Word tables on the same grids); page size and margins as in the PDF.
 *  - Same contents: the materialised CV the PDF prints (the same cleaning), and the same end note line.
 *  - Same fonts: the faces the PDF uses (Source Serif 4 / Source Sans 3, the Noto family per script), chosen per
 *    character as the PDF does, embedded as subset TrueType fonts (obfuscated as ECMA-376 Part 1 §17.8.1 requires).
 *  - Same machine-readable data: the five files the PDF attaches, as Custom XML parts (see customXml below).
 *  - Text for dumb extractors: no text boxes, frames, shapes, fields or alternate content around real content; document
 *    order is reading order; real spaces (no no-break spaces); letter-spacing is a run property; no hidden text; the
 *    footer holds the page number field only; links are real hyperlinks with their visible text. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model;

  /* ---------------- XML ---------------- */
  const X = (s) => U.xmlText(s); // escaped text / attribute value
  const NS = {
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
    ds: 'http://schemas.openxmlformats.org/officeDocument/2006/customXml',
  };
  const RT = {
    doc: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
    core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
    app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
    custom: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties',
    styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
    settings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
    fontTable: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable',
    numbering: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
    footer: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
    font: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font',
    image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
    link: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
    customXml: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml',
    customXmlProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps',
  };
  const CT = {
    doc: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    styles: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
    settings: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
    fontTable: 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml',
    numbering: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
    footer: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
    core: 'application/vnd.openxmlformats-package.core-properties+xml',
    app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
    custom: 'application/vnd.openxmlformats-officedocument.custom-properties+xml',
    itemProps: 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
    font: 'application/vnd.openxmlformats-officedocument.obfuscatedFont',
  };
  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const tw = (pt) => Math.round(pt * 20); // twentieths of a point
  const emu = (pt) => Math.round(pt * 12700);
  const hexOf = (c) => (Array.isArray(c) ? c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase() : String(c || '000000').replace('#', '').toUpperCase());
  const guid = () => {
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    return `{${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}}`;
  };

  /** Text of a Custom XML part that carries a non-XML file: CDATA, with every "]]>" split across two sections. */
  const cdata = (text) => '<![CDATA[' + String(text).replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';

  /** ECMA-376 Part 1 §17.8.1: an embedded font is obfuscated by XOR-ing its first 32 bytes with the font key (the GUID's
   *  16 bytes in reverse order of their hex pairs). The same operation de-obfuscates. */
  function obfuscate(bytes, key) {
    const hex = key.replace(/[{}-]/g, ''), k = new Uint8Array(16);
    for (let i = 0; i < 16; i++) k[i] = parseInt(hex.substr(30 - 2 * i, 2), 16);
    const out = new Uint8Array(bytes);
    for (let i = 0; i < 32 && i < out.length; i++) out[i] ^= k[i % 16];
    return out;
  }

  /* ---------------- TrueType subsetting ----------------
   * Word lays the text out itself, so an embedded font needs its cmap, metrics and OpenType layout tables (Arabic joining,
   * Indic conjuncts, kerning): the subset keeps every table except vertical metrics and glyph names, keeps glyph ids as
   * they are (GSUB/GPOS stay valid) and empties the outlines of glyphs the document cannot reach: those of its characters,
   * what GSUB can turn them into (closure over every lookup) and composite components. The cmap lists only the document's
   * characters, so anything typed later falls back to another font instead of showing blank. */
  const DROP = new Set(['vhea', 'vmtx', 'VORG', 'DSIG', 'hdmx', 'LTSH', 'VDMX', 'PCLT', 'EBDT', 'EBLC', 'EBSC', 'CBDT', 'CBLC', 'sbix', 'SVG ', 'COLR', 'CPAL', 'MVAR', 'HVAR', 'VVAR', 'fvar', 'gvar', 'avar', 'cvar', 'meta', 'kerx', 'morx', 'feat', 'trak']);
  const arr = (x) => (!x ? [] : typeof x.toArray === 'function' ? x.toArray() : Array.isArray(x) ? x : Array.from(x));
  function coverage(cov) {
    if (!cov) return [];
    if (cov.version === 1) return arr(cov.glyphs);
    const out = [];
    for (const r of arr(cov.rangeRecords)) for (let g = r.start; g <= r.end; g++) out.push(g);
    return out;
  }
  function gsubClosure(fk, keep) {
    let lookups = [];
    try { lookups = fk.GSUB ? arr(fk.GSUB.lookupList) : []; } catch (e) { return; }
    for (let pass = 0; pass < 8; pass++) {
      const before = keep.size;
      for (const lk of lookups) {
        for (let st of arr(lk.subTables)) {
          let type = lk.lookupType;
          if (type === 7) { type = st.lookupType; st = st.extension; }
          if (!st) continue;
          const cov = coverage(st.coverage);
          if (type === 1) cov.forEach((g, i) => { if (keep.has(g)) keep.add(st.version === 1 ? (g + st.deltaGlyphID) & 0xffff : arr(st.substitute)[i]); });
          else if (type === 2) { const seq = arr(st.sequences); cov.forEach((g, i) => { if (keep.has(g)) arr(seq[i]).forEach((x) => keep.add(x)); }); }
          else if (type === 3) { const set = arr(st.alternateSet); cov.forEach((g, i) => { if (keep.has(g)) arr(set[i]).forEach((x) => keep.add(x)); }); }
          else if (type === 4) {
            const sets = arr(st.ligatureSets);
            cov.forEach((g, i) => { if (keep.has(g)) arr(sets[i]).forEach((lig) => { if (arr(lig.components).every((c) => keep.has(c))) keep.add(lig.glyph); }); });
          } else if (type === 8) { const sub = arr(st.substitutes); cov.forEach((g, i) => { if (keep.has(g)) keep.add(sub[i]); }); }
          // 5, 6 (contextual): their nested lookups are in the list and applied to every glyph anyway (a superset)
        }
      }
      if (keep.size === before) break;
    }
  }
  function subsetFont(bytes, codePoints) {
    const fk = window.fontkit.create(bytes);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint16(4), tables = {};
    for (let i = 0; i < n; i++) {
      const o = 12 + i * 16, tag = String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
      tables[tag] = bytes.subarray(dv.getUint32(o + 8), dv.getUint32(o + 8) + dv.getUint32(o + 12));
    }
    if (!tables.glyf || !tables.loca) return bytes; // not TrueType outlines: embedded whole
    const numGlyphs = new DataView(tables.maxp.buffer, tables.maxp.byteOffset).getUint16(4);
    const longLoca = new DataView(tables.head.buffer, tables.head.byteOffset).getInt16(50) === 1;
    const lv = new DataView(tables.loca.buffer, tables.loca.byteOffset, tables.loca.byteLength);
    const off = (g) => (longLoca ? lv.getUint32(g * 4) : lv.getUint16(g * 2) * 2);
    const map = new Map(); // code point → glyph id
    for (const cp of codePoints) { const g = fk.glyphForCodePoint(cp); if (g && g.id) map.set(cp, g.id); }
    const keep = new Set([0, ...map.values()]);
    gsubClosure(fk, keep);
    // composite glyphs: their components too
    const glyf = tables.glyf, gv = new DataView(glyf.buffer, glyf.byteOffset, glyf.byteLength);
    const stack = [...keep];
    while (stack.length) {
      const g = stack.pop(); if (g >= numGlyphs) continue;
      const a = off(g), b = off(g + 1);
      if (b <= a || gv.getInt16(a) >= 0) continue;
      let p = a + 10, flags;
      do {
        flags = gv.getUint16(p); const c = gv.getUint16(p + 2);
        if (!keep.has(c)) { keep.add(c); stack.push(c); }
        p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      } while (flags & 0x20);
    }
    // glyf + long loca, glyph ids unchanged
    let size = 0; for (const g of keep) if (g < numGlyphs) size += ((off(g + 1) - off(g)) + 3) & ~3;
    const nglyf = new Uint8Array(size), nloca = new Uint8Array((numGlyphs + 1) * 4), nl = new DataView(nloca.buffer);
    let pos = 0;
    for (let g = 0; g < numGlyphs; g++) {
      nl.setUint32(g * 4, pos);
      if (!keep.has(g)) continue;
      const a = off(g), b = off(g + 1);
      if (b > a) { nglyf.set(glyf.subarray(a, b), pos); pos += ((b - a) + 3) & ~3; }
    }
    nl.setUint32(numGlyphs * 4, pos);
    const head = new Uint8Array(tables.head); new DataView(head.buffer).setInt16(50, 1); new DataView(head.buffer).setUint32(8, 0);
    // One line height in every engine: Word (and LibreOffice 25.8+, which emulates it: tdf#129808) makes every line set
    // in a font that declares a CJK code page (OS/2 ulCodePageRange1 bits 17–21: JIS, GB 2312, Wansung, Big5, Johab)
    // 27 % taller than the font asks for — the Noto CJK fonts then get 1.84 em lines where the PDF has 1.38–1.6, and the
    // 履歴書 and 이력서 grids no longer fit their pages. The subset embedded here (a subset: the Noto fonts carry no
    // Reserved Font Name) clears those bits; its glyphs, cmap and metrics are the font's own, and the runs name it in
    // all four font slots, so nothing else depends on them.
    const os2 = tables['OS/2'] && new Uint8Array(tables['OS/2']);
    if (os2 && os2.length >= 82) { const o = new DataView(os2.buffer); o.setUint32(78, (o.getUint32(78) & ~0x003E0000) >>> 0); }
    const post = new Uint8Array(32); post.set(tables.post.subarray(0, 32)); new DataView(post.buffer).setUint32(0, 0x00030000);
    const out = Object.assign({}, tables, { glyf: nglyf.subarray(0, pos), loca: nloca, head, post, cmap: buildCmap(map) }, os2 ? { 'OS/2': os2 } : {});
    for (const t of Object.keys(out)) if (DROP.has(t)) delete out[t];
    return writeFont(out);
  }
  /** cmap with format 4 (BMP) and, when needed, format 12 (all planes), for Windows Unicode. */
  function buildCmap(map) {
    const cps = [...map.keys()].sort((a, b) => a - b), bmp = cps.filter((c) => c < 0xffff);
    // format 4: one segment per run of consecutive code points with consecutive glyph ids (else per code point)
    const segs = [];
    for (const c of bmp) {
      const s = segs[segs.length - 1];
      if (s && c === s.end + 1 && map.get(c) === map.get(s.start) + (c - s.start)) s.end = c; else segs.push({ start: c, end: c });
    }
    segs.push({ start: 0xffff, end: 0xffff, last: true });
    const segX2 = segs.length * 2, f4 = new DataView(new ArrayBuffer(16 + segs.length * 8));
    let sr = 1; while (sr * 2 <= segs.length) sr *= 2;
    f4.setUint16(0, 4); f4.setUint16(2, f4.byteLength); f4.setUint16(4, 0); f4.setUint16(6, segX2);
    f4.setUint16(8, sr * 2); f4.setUint16(10, Math.log2(sr)); f4.setUint16(12, segX2 - sr * 2);
    segs.forEach((s, i) => {
      f4.setUint16(14 + i * 2, s.end); f4.setUint16(16 + segX2 + i * 2, s.start);
      f4.setUint16(16 + segX2 * 2 + i * 2, s.last ? 1 : (map.get(s.start) - s.start) & 0xffff); f4.setUint16(16 + segX2 * 3 + i * 2, 0);
    });
    const groups = [];
    for (const c of cps) { const g = groups[groups.length - 1]; if (g && c === g.end + 1 && map.get(c) === g.gid + (c - g.start)) g.end = c; else groups.push({ start: c, end: c, gid: map.get(c) }); }
    const wide = cps.some((c) => c > 0xffff);
    const f12 = wide ? new DataView(new ArrayBuffer(16 + groups.length * 12)) : null;
    if (f12) {
      f12.setUint16(0, 12); f12.setUint32(4, f12.byteLength); f12.setUint32(12, groups.length);
      groups.forEach((g, i) => { f12.setUint32(16 + i * 12, g.start); f12.setUint32(20 + i * 12, g.end); f12.setUint32(24 + i * 12, g.gid); });
    }
    const recs = wide ? 2 : 1, hdr = new DataView(new ArrayBuffer(4 + recs * 8));
    hdr.setUint16(2, recs);
    hdr.setUint16(4, 3); hdr.setUint16(6, 1); hdr.setUint32(8, hdr.byteLength);
    if (wide) { hdr.setUint16(12, 3); hdr.setUint16(14, 10); hdr.setUint32(16, hdr.byteLength + f4.byteLength); }
    const parts = [hdr, f4, f12].filter(Boolean).map((d) => new Uint8Array(d.buffer));
    const outb = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { outb.set(p, o); o += p.length; }
    return outb;
  }
  function checksum(b) { const p = new Uint8Array((b.length + 3) & ~3); p.set(b); const v = new DataView(p.buffer); let s = 0; for (let i = 0; i < p.length; i += 4) s = (s + v.getUint32(i)) >>> 0; return s; }
  function writeFont(tables) {
    const tags = Object.keys(tables).sort(), n = tags.length;
    let sr = 1; while (sr * 2 <= n) sr *= 2;
    let size = 12 + n * 16; for (const t of tags) size += (tables[t].length + 3) & ~3;
    const out = new Uint8Array(size), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x00010000); dv.setUint16(4, n); dv.setUint16(6, sr * 16); dv.setUint16(8, Math.log2(sr)); dv.setUint16(10, n * 16 - sr * 16);
    let pos = 12 + n * 16, headAt = -1;
    tags.forEach((t, i) => {
      const d = tables[t], o = 12 + i * 16;
      for (let k = 0; k < 4; k++) out[o + k] = t.charCodeAt(k);
      dv.setUint32(o + 4, checksum(d)); dv.setUint32(o + 8, pos); dv.setUint32(o + 12, d.length);
      out.set(d, pos); if (t === 'head') headAt = pos;
      pos += (d.length + 3) & ~3;
    });
    if (headAt >= 0) dv.setUint32(headAt + 8, (0xB1B0AFBA - checksum(out)) >>> 0);
    return out;
  }

  /* ---------------- Languages: each in the slot of its script ---------------- */
  // A run has three languages (ECMA-376 Part 1 §17.3.2.20): w:val for Latin-script (and other "ASCII / high ANSI")
  // characters, w:eastAsia for Chinese, Japanese and Korean characters, w:bidi for complex-script characters (Arabic,
  // Hebrew, Thai, the Indic scripts …). An engine picks a substitute for a missing font by the language of the characters'
  // own slot (LibreOffice asks fontconfig for a font of that language), so a language goes only in its script's slot: with
  // ko-KR in w:val, LibreOffice draws Latin text in a Korean font (and Word-compatible engines then give its lines a CJK
  // font's 27 % extra height).
  const CJK_LANG = /^(ja|ko|zh|yue)$/i, COMPLEX_LANG = /^(ar|he|iw|fa|ur|ps|sd|ug|yi|dv|ckb|syr|th|lo|km|my|bo|hi|mr|ne|sa|bn|as|pa|gu|or|ta|te|kn|ml|si)$/i;
  const primaryLang = (t) => String(t || '').split('-')[0];
  /** The w:lang attribute that holds a language tag: w:eastAsia, w:bidi or w:val. */
  const langSlot = (t) => (CJK_LANG.test(primaryLang(t)) ? 'w:eastAsia' : COMPLEX_LANG.test(primaryLang(t)) ? 'w:bidi' : 'w:val');

  /* ---------------- Fonts: the PDF's faces, picked per character as the PDF does ---------------- */
  const BASE = { serifLight: 'serif-light', serif: 'serif-regular', serifItalic: 'serif-italic', serifSemi: 'serif-semibold', sans: 'sans-regular', sansSemi: 'sans-semibold' };
  const BOLD = new Set(['serifSemi', 'sansSemi']);
  const RE_SPACE = /\s/u, RE_NSM = /[\p{Mn}\p{Me}‌‍︀-️]/u, RE_PUNCT = /\p{P}/u, RE_MARK = /[‎‏؜]/u;
  const RE_RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u;
  const RE_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}　-〿＀-￯]/u;
  const RE_CASELESS_LATIN = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Zs}\p{S}]*$/u;
  const RE_NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\p{Script=Yi}　-〿＀-￯]/u;

  class Fonts {
    /** fallbacks: [{ key, family, regular, bold }] as PCV.pdf.prefetch returns them (the PDF's choice for this CV). */
    constructor(fallbacks) {
      this.base = {};
      for (const [face, file] of Object.entries(BASE)) {
        const bytes = U.b64ToBytes(PCV.FONTS[file]), fk = window.fontkit.create(bytes);
        this.base[face] = { bytes, fk, family: fk.familyName, style: face === 'serifItalic' ? 'italic' : 'regular' };
      }
      this.base.serifItalic.family = this.base.serif.family; // Source Serif 4 Italic is the italic of Source Serif 4
      this.fallbacks = fallbacks.map((f) => ({ key: f.key, family: f.family, regular: { bytes: f.regular, fk: window.fontkit.create(f.regular) }, bold: f.bold ? { bytes: f.bold, fk: window.fontkit.create(f.bold) } : null, cjk: /^cjk/.test(f.key || '') }));
      this.used = new Map(); // "family|style" → { family, style, bytes, cps: Set, whole }
      this.cover = new Map();
    }
    covers(fk, cp) { let m = this.cover.get(fk); if (!m) this.cover.set(fk, m = new Map()); if (!m.has(cp)) m.set(cp, fk.hasGlyphForCodePoint(cp)); return m.get(cp); }
    /** The font a character of `face` is drawn with: { family, style, fk, bytes, bold (w:b), cs } */
    pick(face, ch, prev) {
      const cp = ch.codePointAt(0), base = this.base[face] || this.base.serif;
      if (prev && (RE_NSM.test(ch) || RE_MARK.test(ch) || ((RE_SPACE.test(ch) || RE_PUNCT.test(ch)) && this.covers(prev.fk, cp)))) return prev;
      if (this.covers(base.fk, cp)) return { family: base.family, style: base.style, fk: base.fk, bytes: base.bytes, italic: face === 'serifItalic' };
      for (const fb of this.fallbacks) {
        if (!this.covers(fb.regular.fk, cp)) continue;
        const bold = BOLD.has(face);
        const f = bold && fb.bold ? fb.bold : fb.regular;
        return { family: fb.family, style: bold && fb.bold ? 'bold' : 'regular', fk: f.fk, bytes: f.bytes, bold, cjk: fb.cjk };
      }
      return { family: base.family, style: base.style, fk: base.fk, bytes: base.bytes, italic: face === 'serifItalic' };
    }
    use(f, text) {
      const k = f.family + '|' + f.style;
      let u = this.used.get(k); if (!u) this.used.set(k, u = { family: f.family, style: f.style, bytes: f.bytes, cps: new Set(), whole: Object.values(this.base).some((x) => x.bytes === f.bytes) });
      for (const ch of text) u.cps.add(ch.codePointAt(0));
    }
    /** Advance width (pt) of text in one font. */
    width(f, text, size, tracking = 0) {
      if (!text) return 0;
      const run = f.fk.layout(text, [], undefined, undefined, RE_RTL.test(text) ? 'rtl' : 'ltr');
      return (run.advanceWidth * size) / f.fk.unitsPerEm + tracking * run.glyphs.length;
    }
  }

  /* ---------------- The document ---------------- */
  class Docx {
    constructor(env) {
      Object.assign(this, env);
      this.rels = []; this.media = []; this.numbering = []; this.drawingId = 0; this.bookmarks = 0;
      this.sect = null;
    }
    rel(type, target, external) {
      const hit = this.rels.find((r) => r.type === type && r.target === target);
      if (hit) return hit.id;
      const id = 'rId' + (this.rels.length + 1);
      this.rels.push({ id, type, target, external: !!external });
      return id;
    }
    /** Runs of styled spans (as the PDF layouts write them): { text, face, size, color, tracking, upper, link, links, lang } or
     *  { tab: true } / { br: true }. Each character gets the font the PDF would use; runs split where font or direction
     *  changes. */
    runs(spans, o = {}) {
      const out = [];
      for (const sp of spans.flatMap(PCV.util.linkSpans)) { // a style's `links` (U.telStyle): phone numbers become hyperlinks
        if (!sp) continue;
        if (sp.tab) { out.push('<w:r>' + this.rPr(sp, null, false) + '<w:tab/></w:r>'); continue; }
        if (sp.br) { out.push('<w:r><w:br/></w:r>'); continue; }
        let text = String(sp.text == null ? '' : sp.text).replace(/[\t\r\n]+/g, ' ');
        if (sp.upper) text = text.toLocaleUpperCase(this.locale);
        // bidi marks only where they steer something: in a left-to-right paragraph they would be stray characters in
        // the extracted text
        if (!o.bidi) text = text.replace(/[\u200e\u200f\u061c]/g, '');
        if (!text) continue;
        const parts = []; let prev = null;
        for (const ch of text) {
          const f = this.fonts.pick(sp.face || 'serif', ch, prev);
          const rtl = RE_RTL.test(ch) || (RE_NSM.test(ch) && prev && parts.length && parts[parts.length - 1].rtl);
          const last = parts[parts.length - 1];
          if (last && last.f.family === f.family && last.f.style === f.style && (last.rtl === rtl || RE_SPACE.test(ch) || RE_NSM.test(ch))) last.text += ch;
          else parts.push({ f, rtl, text: ch });
          prev = f;
        }
        const rs = parts.map((p) => { this.fonts.use(p.f, p.text); return '<w:r>' + this.rPr(sp, p.f, p.rtl) + '<w:t xml:space="preserve">' + X(p.text) + '</w:t></w:r>'; }).join('');
        const href = sp.link ? (/^tel:/.test(sp.link) ? sp.link : this.href(sp.link)) : null; // (tel: from U.telHref, already ASCII; the layouts' href() takes web addresses only)
        out.push(href ? `<w:hyperlink r:id="${this.rel(RT.link, href, true)}" w:history="1">${rs}</w:hyperlink>` : rs);
      }
      return out.join('');
    }
    href(u) { if (!u) return null; try { return new URL(u).href; } catch (e) { return encodeURI(u); } }
    rPr(sp, f, rtl) {
      const size = sp.size || 10, p = ['<w:rPr>'];
      if (f) p.push(`<w:rFonts w:ascii="${X(f.family)}" w:hAnsi="${X(f.family)}" w:eastAsia="${X(f.family)}" w:cs="${X(f.family)}"${f.cjk ? ' w:hint="eastAsia"' : rtl ? ' w:hint="cs"' : ''}/>`);
      // (no w:b for the Source faces' SemiBold, a family of its own: with the font embedded, an engine may embolden it
      // again (LibreOffice 26.2 does not, Word synthesises bold for a family without a bold face); without it, LibreOffice
      // draws such runs regular, and Word picks the substitute by w:panose1's weight digit)
      if (f && f.bold) p.push('<w:b/><w:bCs/>');
      if (f && f.italic) p.push('<w:i/><w:iCs/>');
      p.push(`<w:color w:val="${hexOf(sp.color || this.INK)}"/>`);
      if (sp.tracking) p.push(`<w:spacing w:val="${tw(sp.tracking)}"/>`);
      p.push(`<w:sz w:val="${Math.max(2, Math.round(size * 2))}"/><w:szCs w:val="${Math.max(2, Math.round(size * 2))}"/>`);
      if (rtl) p.push('<w:rtl/>');
      if (sp.lang) p.push(`<w:lang ${langSlot(sp.lang)}="${X(sp.lang)}"/>`);
      p.push('</w:rPr>');
      return p.join('');
    }
    /** A paragraph. o: { align: 'start' | 'end' | 'center', bidi, ind: { start, end, hanging, first } (pt), before, after,
     *  line (pt, at least), exact (pt), tabs: [{ type: 'start' | 'end' | 'center', pos (pt) }], keepNext, keepLines,
     *  heading (1–3: Heading n style), list ({ numId, ilvl }), border: { top | bottom: { width, color, space } },
     *  shade, pageBreakBefore, widow (false) }. */
    p(spans, o = {}) {
      if (typeof spans === 'string') spans = [Object.assign({ text: spans }, o.style)];
      const bidi = o.bidi != null ? o.bidi : this.paraBidi(spans);
      const pp = [];
      if (o.heading) pp.push(`<w:pStyle w:val="Heading${o.heading}"/>`);
      if (o.keepNext) pp.push('<w:keepNext/>');
      if (o.keepLines) pp.push('<w:keepLines/>');
      if (o.pageBreakBefore) pp.push('<w:pageBreakBefore/>');
      if (o.widow === false) pp.push('<w:widowControl w:val="0"/>');
      if (o.list) pp.push(`<w:numPr><w:ilvl w:val="${o.list.ilvl || 0}"/><w:numId w:val="${o.list.numId}"/></w:numPr>`);
      if (o.border) {
        const b = (k) => { const v = o.border[k]; return v ? `<w:${k} w:val="${v.val || 'single'}" w:sz="${Math.max(2, Math.round((v.width || 0.5) * 8))}" w:space="${Math.round(v.space || 0)}" w:color="${hexOf(v.color || this.INK)}"/>` : ''; };
        pp.push('<w:pBdr>' + b('top') + b('bottom') + '</w:pBdr>');
      }
      if (o.shade) pp.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hexOf(o.shade)}"/>`);
      if (o.tabs && o.tabs.length) {
        const kind = (t) => (t === 'center' ? 'center' : (t === 'end') ? 'right' : 'left');
        pp.push('<w:tabs>' + o.tabs.slice().sort((a, b) => a.pos - b.pos).map((t) => `<w:tab w:val="${kind(t.type)}" w:pos="${tw(t.pos)}"/>`).join('') + '</w:tabs>');
      }
      // no extra space between Chinese, Japanese or Korean and Latin text or digits (the PDF adds none); on the paragraph
      // itself, as LibreOffice ignores it in the defaults
      // East Asian line breaking (kinsoku): off by default outside Chinese, Japanese and Korean documents (see stylesXml),
      // on again for a paragraph mostly in those scripts (a Latin "·" list with one Japanese item keeps Latin breaking)
      const allText = spans.map((x) => (x && x.text) || '').join(''), cjkText = RE_CJK.test(allText);
      if (cjkText && !this.cjkDoc) {
        const letters = [...allText].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
        if (letters.filter((ch) => RE_CJK.test(ch)).length * 2 >= letters.length) pp.push('<w:kinsoku/>');
      }
      if (cjkText) pp.push('<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/>');
      if (bidi) pp.push('<w:bidi/>');
      const sp = [];
      if (o.before) sp.push(`w:before="${tw(o.before)}"`);
      if (o.after) sp.push(`w:after="${tw(o.after)}"`);
      // Line heights are minimums (atLeast): text never clips, whatever font an engine substitutes; only a paragraph
      // without text (a spacer) has an exact height
      const hasText = spans.some((x) => x && (x.tab || (x.text != null && String(x.text) !== '')));
      if (o.exact && !hasText) sp.push(`w:line="${tw(o.exact)}" w:lineRule="exact"`);
      // the PDF's leading as a minimum: a font that asks for more (Source Sans 3 at 1.3, Arabic and CJK fonts) gets its own
      // height, in whichever font an engine uses; never a fixed or reduced height that could clip
      else if (o.exact || o.line) sp.push(`w:line="${tw(o.exact || o.line)}" w:lineRule="atLeast"`);
      if (sp.length) pp.push(`<w:spacing ${sp.join(' ')}/>`);
      if (o.ind) {
        const i = o.ind, a = [];
        if (i.start) a.push(`w:left="${tw(i.start)}"`);
        if (i.end) a.push(`w:right="${tw(i.end)}"`);
        if (i.hanging) a.push(`w:hanging="${tw(i.hanging)}"`); else if (i.first) a.push(`w:firstLine="${tw(i.first)}"`);
        if (a.length) pp.push(`<w:ind ${a.join(' ')}/>`);
      }
      // left / right are the paragraph's leading and trailing edges (in a right-to-left paragraph, right and left)
      if (o.align && o.align !== 'start') pp.push(`<w:jc w:val="${o.align === 'center' ? 'center' : o.align === 'both' ? 'both' : 'right'}"/>`);
      const sz = Math.max(...spans.filter((s) => s && s.size).map((s) => s.size), 0);
      // the paragraph mark: the font of the paragraph's first character (an embedded one; an empty paragraph keeps the
      // text's height) — engines draw field results and empty lines in it
      pp.push(`<w:rPr>${this.fontsAttr(this.markFamily(spans))}${sz ? `<w:sz w:val="${Math.round(sz * 2)}"/><w:szCs w:val="${Math.round(sz * 2)}"/>` : ''}</w:rPr>`);
      return `<w:p>${pp.length ? '<w:pPr>' + pp.join('') + '</w:pPr>' : ''}${this.runs(spans, { bidi })}</w:p>`;
    }
    /** rFonts naming `family` in all four slots (Latin, other Latin, East Asian, complex script). */
    fontsAttr(family) { return `<w:rFonts w:ascii="${X(family)}" w:hAnsi="${X(family)}" w:eastAsia="${X(family)}" w:cs="${X(family)}"/>`; }
    /** The family of the first character of spans (as runs() picks it), else the document's default family. */
    markFamily(spans) {
      for (const sp of spans || []) {
        if (!sp || sp.text == null || !String(sp.text).replace(/[\u200e\u200f\u061c]/g, '')) continue;
        const ch = [...String(sp.text).replace(/[\u200e\u200f\u061c]/g, '')][0];
        return this.fonts.pick(sp.face || this.defaultFace, ch, null).family;
      }
      return this.fonts.base[this.defaultFace].family;
    }
    /** The same paragraph with `pt` of space before it (attr 'after': after it). */
    before(xml, pt, attr = 'before') {
      const v = `w:${attr}="${tw(pt)}"`;
      if (!xml.startsWith('<w:p>')) return xml;
      if (new RegExp(`<w:spacing [^>]*w:${attr}="\\d+"`).test(xml.slice(0, xml.indexOf('</w:pPr>') + 1))) return xml.replace(new RegExp(`(<w:spacing [^>]*)w:${attr}="\\d+"`), `$1${v}`);
      if (/^<w:p><w:pPr>(?:(?!<\/w:pPr>).)*<w:spacing /.test(xml)) return xml.replace('<w:spacing ', `<w:spacing ${v} `);
      if (!xml.startsWith('<w:p><w:pPr>')) return xml.replace('<w:p>', `<w:p><w:pPr><w:spacing ${v}/></w:pPr>`);
      const end = xml.indexOf('</w:pPr>'), head = xml.slice(0, end), at = ['<w:ind ', '<w:jc ', '<w:rPr>'].map((t) => head.indexOf(t)).filter((i) => i >= 0);
      const i = at.length ? Math.min(...at) : end;
      return xml.slice(0, i) + `<w:spacing ${v}/>` + xml.slice(i);
    }
    after(xml, pt) { return this.before(xml, pt, 'after'); }
    /** Right-to-left paragraph: the first strong character of its text is right-to-left (or, with none, the page is). */
    paraBidi(spans) {
      const t = spans.filter((s) => s && s.text).map((s) => s.text).join('');
      for (const ch of t) { if (RE_RTL.test(ch) || ch === '‏') return true; if (/[\p{L}]/u.test(ch) || ch === '‎') return false; }
      return this.dir === 'rtl';
    }
    /** One paragraph per line of `text` ("\n" starts a new one; a blank line stays as an empty paragraph: a whole line high,
     *  or with o.blank (pt) exactly that high, as the PDF's paragraph break; several in a row count as one). The empty
     *  paragraph stays so that plain-text extractors still part the paragraphs with a blank line. */
    lines(text, style, o = {}) {
      if (text == null || text === '') return [];
      let ls = String(text).replace(/\r\n?/g, '\n').split('\n');
      while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
      const blank = o.blank;
      o = Object.assign({}, o); delete o.blank;
      if (blank != null) { while (ls.length && !ls[0].trim()) ls.shift(); ls = ls.filter((l, i) => l.trim() || ls[i - 1].trim()); }
      return ls.map((l, i) => (blank != null && !l.trim() ? this.blank(blank)
        : this.p([Object.assign({ text: l }, style)], Object.assign({}, o, i ? { before: 0 } : {}, i < ls.length - 1 ? { after: 0 } : {}))));
    }
    /** An empty paragraph exactly `pt` high (a paragraph break in the person's text, as the PDF draws it). */
    blank(pt) { return this.p([], { exact: pt }); }
    /** A bullet list (real Word numbering). o: { char, color, face, size (of the bullet), indent (pt: text start), hanging,
     *  plus paragraph options }. → numId */
    bulletList(o) {
      const id = this.numbering.length + 1;
      this.numbering.push({ id, char: o.char || '–', color: o.color || this.INK, face: o.face || 'serif', size: o.size || 10, indent: o.indent || 10, hanging: o.hanging || 10 });
      return id;
    }
    /** Table. t: { cols: [pt], rows: [{ cells: [cell], height, exact, header, cantSplit }], indent, align, borders (table
     *  default), cellMargin: { top, bottom, start, end } }. cell: { content (xml of paragraphs), span, vMerge: 'restart' |
     *  'continue', shade, borders: { top, bottom, start, end: { width, color, val } | 'none' }, valign: 'top' | 'center' |
     *  'bottom', margin }. */
    table(t) {
      const total = t.cols.reduce((a, b) => a + b, 0);
      const bd = (k, v) => (!v ? '' : v === 'none' ? `<w:${k} w:val="nil"/>` : `<w:${k} w:val="${v.val || 'single'}" w:sz="${Math.max(2, Math.round((v.width || 0.5) * 8))}" w:space="0" w:color="${hexOf(v.color || this.INK)}"/>`);
      const borders = (b, inner) => (b ? `<w:${inner ? 'tcBorders' : 'tblBorders'}>${bd('top', b.top)}${bd('left', b.start)}${bd('bottom', b.bottom)}${bd('right', b.end)}${inner ? '' : bd('insideH', b.insideH) + bd('insideV', b.insideV)}</w:${inner ? 'tcBorders' : 'tblBorders'}>` : '');
      const mar = (m, tag) => (m ? `<w:${tag}>${m.top != null ? `<w:top w:w="${tw(m.top)}" w:type="dxa"/>` : ''}${m.start != null ? `<w:left w:w="${tw(m.start)}" w:type="dxa"/>` : ''}${m.bottom != null ? `<w:bottom w:w="${tw(m.bottom)}" w:type="dxa"/>` : ''}${m.end != null ? `<w:right w:w="${tw(m.end)}" w:type="dxa"/>` : ''}</w:${tag}>` : '');
      const none = { top: 'none', start: 'none', bottom: 'none', end: 'none', insideH: 'none', insideV: 'none' };
      // Word (and LibreOffice 25.8+, MinRowHeightInclBorder) add a row's top and bottom borders to its height; the PDF's
      // rows include their rules. So a row's minimum height and the cells' top and bottom margins give the rules' width
      // back (an engine that does not add them gets rows a rule's width shorter: never taller than the PDF's).
      const bw = (b) => (b && b !== 'none' ? b.width || 0.5 : 0);
      const rowRule = (r) => Math.max(0, ...r.cells.map((c) => bw(c.borders && c.borders.top))) + Math.max(0, ...r.cells.map((c) => bw(c.borders && c.borders.bottom)));
      const maxRule = Math.max(0, ...t.rows.map(rowRule));
      if (t.cellMargin && maxRule) t.cellMargin = Object.assign({}, t.cellMargin, { top: Math.max(0, (t.cellMargin.top || 0) - maxRule), bottom: Math.max(0, (t.cellMargin.bottom || 0) - maxRule) });
      const tblPr = `<w:tblPr>${t.bidi ? '<w:bidiVisual/>' : ''}<w:tblW w:w="${tw(total)}" w:type="dxa"/>${t.align === 'center' ? '<w:jc w:val="center"/>' : ''}${t.indent ? `<w:tblInd w:w="${tw(t.indent)}" w:type="dxa"/>` : ''}${borders(t.borders || none)}<w:tblLayout w:type="fixed"/>${mar(t.cellMargin || { top: 0, start: 0, bottom: 0, end: 0 }, 'tblCellMar')}<w:tblLook w:val="0020" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>`;
      const grid = '<w:tblGrid>' + t.cols.map((c) => `<w:gridCol w:w="${tw(c)}"/>`).join('') + '</w:tblGrid>';
      const rows = t.rows.map((r) => {
        let col = 0;
        const trPr = [];
        if (r.cantSplit !== false) trPr.push('<w:cantSplit/>');
        if (r.height) trPr.push(`<w:trHeight w:val="${tw(Math.max(1, r.height - rowRule(r)))}" w:hRule="atLeast"/>`); // a minimum: a row grows rather than clip its text
        if (r.header) trPr.push('<w:tblHeader/>');
        const cells = r.cells.map((c) => {
          const span = c.span || 1, w = t.cols.slice(col, col + span).reduce((a, b) => a + b, 0); col += span;
          const tc = [`<w:tcW w:w="${tw(w)}" w:type="dxa"/>`];
          if (span > 1) tc.push(`<w:gridSpan w:val="${span}"/>`);
          if (c.vMerge) tc.push(c.vMerge === 'restart' ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>');
          if (c.borders) tc.push(borders(c.borders, true));
          if (c.shade) tc.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hexOf(c.shade)}"/>`);
          if (c.margin) tc.push(mar(c.margin, 'tcMar'));
          if (c.valign && c.valign !== 'top') tc.push(`<w:vAlign w:val="${c.valign}"/>`);
          const content = c.content && c.content.length ? (Array.isArray(c.content) ? c.content.join('') : c.content) : this.p([{ text: '', size: c.emptySize || 2 }], { exact: c.emptySize || 1 });
          return `<w:tc><w:tcPr>${tc.join('')}</w:tcPr>${content}</w:tc>`;
        }).join('');
        return `<w:tr>${trPr.length ? '<w:trPr>' + trPr.join('') + '</w:trPr>' : ''}${cells}</w:tr>`;
      }).join('');
      return `<w:tbl>${tblPr}${grid}${rows}</w:tbl>`;
    }
    /** A picture (the photo): an inline drawing, or o.anchor ('start' | 'end' of the margin, at the paragraph's top,
     *  text wrapping beside it). Pictures carry their alternative text (docPr descr). → run xml */
    picture(img, wPt, hPt, o = {}) {
      const id = ++this.drawingId, cx = emu(wPt), cy = emu(hPt), alt = X(o.alt || '');
      const graphic = `<wp:docPr id="${id}" name="Picture ${id}" descr="${alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS.a}" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${NS.pic}"><pic:pic xmlns:pic="${NS.pic}"><pic:nvPicPr><pic:cNvPr id="${id}" name="${X(img.name)}" descr="${alt}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1" noChangeArrowheads="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
      if (!o.anchor) return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${graphic}</wp:inline></w:drawing></w:r>`;
      const right = (o.anchor === 'end') !== (this.dir === 'rtl');
      const gap = emu(o.gap == null ? 12 : o.gap);
      return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="${right ? gap : 0}" distR="${right ? 0 : gap}" simplePos="0" relativeHeight="${id + 1}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>${right ? 'right' : 'left'}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${emu(o.dy || 0)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="${right ? 'left' : 'right'}"/>${graphic}</wp:anchor></w:drawing></w:r>`;
    }
    /** Load the photo (data URL or CORS image; PNG and JPEG as they are, anything else re-encoded as JPEG). → { rId, w, h, name } */
    async image(src) {
      let bytes;
      if (src.startsWith('data:')) bytes = U.b64ToBytes(src.split(',')[1] || '');
      else bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
      let type = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpeg' : null;
      const bmp = await createImageBitmap(new Blob([bytes]));
      const w = bmp.width, h = bmp.height;
      if (!type) {
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(bmp, 0, 0);
        bytes = U.b64ToBytes(cv.toDataURL('image/jpeg', 0.92).split(',')[1]); type = 'jpeg';
      }
      if (bmp.close) bmp.close();
      const name = `image${this.media.length + 1}.${type === 'png' ? 'png' : 'jpeg'}`;
      this.media.push({ name, bytes });
      return { rId: this.rel(RT.image, 'media/' + name), w, h, name };
    }
    /** Width (pt) of spans as the PDF sets them (for layouts that fit text to a cell or a column). */
    measure(spans) {
      let w = 0;
      for (const sp of spans) {
        if (!sp || sp.text == null) continue;
        let text = String(sp.text); if (sp.upper) text = text.toLocaleUpperCase(this.locale);
        let prev = null, cur = null, run = '';
        const flush = () => { if (run) w += this.fonts.width(cur, run, sp.size || 10, sp.tracking || 0); run = ''; };
        for (const ch of text) { const f = this.fonts.pick(sp.face || 'serif', ch, prev); if (cur && f.fk !== cur.fk) flush(); cur = f; run += ch; prev = f; }
        flush();
      }
      return w;
    }
    /** Greedy line breaking of a string (spaces, and between characters of scripts written without spaces) at `width`
     *  pt. → [line text] */
    breakLines(text, style, width) {
      const units = [];
      let seg; try { seg = new Intl.Segmenter(this.locale, { granularity: 'word' }); } catch (e) { seg = null; }
      const s = String(text || '');
      if (seg) { for (const x of seg.segment(s)) { const t = x.segment; if (units.length && (RE_SPACE.test(t) || /^\p{P}+$/u.test(t) && !/^[\p{Ps}\p{Pi}]/u.test(t)) && !RE_NOSPACE.test(t)) units[units.length - 1] += t; else if (units.length && !RE_SPACE.test(units[units.length - 1].slice(-1)) && !RE_NOSPACE.test(t) && !RE_NOSPACE.test(units[units.length - 1].slice(-1))) units[units.length - 1] += t; else units.push(t); } }
      else units.push(...s.split(/(?<=\s)/));
      const lines = []; let cur = '';
      for (const u of units) {
        const next = cur + u;
        if (cur && this.measure([Object.assign({}, style, { text: next.trimEnd() })]) > width) { lines.push(cur.trimEnd()); cur = u.trimStart(); } else cur = next;
      }
      if (cur.trim()) lines.push(cur.trimEnd());
      return lines;
    }
  }

  /* ---------------- Parts ---------------- */
  function stylesXml(d) {
    const lang = d.langs;
    const langAttr = `<w:lang w:val="${X(lang.val)}" w:eastAsia="${X(lang.eastAsia)}" w:bidi="${X(lang.bidi)}"/>`;
    const base = d.fonts.base[d.defaultFace].family; // (embedded: build() marks it used)
    // Kinsoku off outside Chinese, Japanese and Korean documents (ECMA-376 Part 1 §17.3.1.16): with it, Word applies the
    // East Asian language's line-breaking rules to all text, and Chinese forbids a break on either side of "·" (U+00B7),
    // so a "  ·  "-separated list (skills, the contact line) could break only inside its multi-word items.
    // The Footer style has the footer's look: Google Docs draws field results (the page numbers) in the style's look.
    // Normal repeats the defaults' single spacing (the same in Word and LibreOffice; for an engine that reads styles but
    // not the document defaults).
    const fs = d.footerStyle; // (set by footerXml, which build() calls first)
    const footerRPr = fs ? `<w:rPr>${d.fontsAttr(fs.family)}<w:color w:val="${hexOf(fs.color)}"/><w:sz w:val="${fs.sz}"/><w:szCs w:val="${fs.sz}"/></w:rPr>` : '';
    const heading = (n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`;
    return HEAD + `<w:styles xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${X(base)}" w:hAnsi="${X(base)}" w:eastAsia="${X(base)}" w:cs="${X(base)}"/><w:kern w:val="2"/><w:sz w:val="20"/><w:szCs w:val="20"/>${langAttr}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl/><w:kinsoku${d.cjkDoc ? '' : ' w:val="0"'}/><w:wordWrap/><w:overflowPunct w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:snapToGrid w:val="0"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
      + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:style>`
      + `<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>`
      + `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>`
      + `<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>`
      + heading(1) + heading(2) + heading(3) + heading(4)
      + `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/>${footerRPr}</w:style>`
      + `</w:styles>`;
  }
  function numberingXml(d) {
    const abs = d.numbering.map((n) => {
      const f = d.fonts.pick(n.face, n.char, null); d.fonts.use(f, n.char);
      return `<w:abstractNum w:abstractNumId="${n.id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/>${RE_CJK.test(n.char) ? '<w:suff w:val="nothing"/>' : ''}<w:lvlText w:val="${X(n.char)}"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="${tw(n.indent)}"/></w:tabs><w:ind w:left="${tw(n.indent)}" w:hanging="${tw(n.hanging)}"/></w:pPr><w:rPr><w:rFonts w:ascii="${X(f.family)}" w:hAnsi="${X(f.family)}" w:eastAsia="${X(f.family)}" w:cs="${X(f.family)}" w:hint="default"/>${f.bold ? '<w:b/><w:bCs/>' : ''}<w:color w:val="${hexOf(n.color)}"/><w:sz w:val="${Math.round(n.size * 2)}"/><w:szCs w:val="${Math.round(n.size * 2)}"/></w:rPr></w:lvl></w:abstractNum>`;
    }).join('');
    const nums = d.numbering.map((n) => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.id}"/></w:num>`).join('');
    return HEAD + `<w:numbering xmlns:w="${NS.w}">${abs}${nums}</w:numbering>`;
  }
  function settingsXml(d) {
    const cjk = d.cjkDoc;
    return HEAD + `<w:settings xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:embedTrueTypeFonts/><w:saveSubsetFonts/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/>${cjk ? '<w:strictFirstAndLastChars/>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="${X(d.langs.val)}" w:eastAsia="${X(d.langs.eastAsia)}" w:bidi="${X(d.langs.bidi)}"/><w:decimalSymbol w:val="."/><w:listSeparator w:val=","/></w:settings>`;
  }
  function footerXml(d, f) {
    // the page number only (fields with their result as of page 1): nothing that repeats the document's own text
    const ff = d.fonts.base[f.style.face || d.defaultFace].family, sz = Math.round((f.style.size || 8) * 2), color = hexOf(f.style.color || d.INK);
    d.footerStyle = { family: ff, sz, color }; // (the Footer style's look: see stylesXml)
    const field = (instr, val) => `<w:fldSimple w:instr=" ${instr} \\* MERGEFORMAT ">${d.runs([Object.assign({ text: val }, f.style)])}</w:fldSimple>`;
    const parts = f.parts.map((x) => (x === 'PAGE' ? field('PAGE', '1') : x === 'NUMPAGES' ? field('NUMPAGES', '1') : d.runs([Object.assign({ text: x }, f.style)], { bidi: d.dir === 'rtl' }))).join('');
    const bd = f.rule ? `<w:pBdr><w:top w:val="single" w:sz="${Math.max(2, Math.round(f.rule.width * 8))}" w:space="${Math.round(f.rule.space || 4)}" w:color="${hexOf(f.rule.color)}"/></w:pBdr>` : '';
    const jc = f.align === 'center' ? 'center' : f.align === 'start' ? 'left' : 'right';
    return HEAD + `<w:ftr xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:p><w:pPr><w:pStyle w:val="Footer"/>${bd}${d.dir === 'rtl' ? '<w:bidi/>' : ''}<w:jc w:val="${jc}"/><w:rPr>${d.fontsAttr(ff)}<w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:pPr>${parts}</w:p></w:ftr>`;
  }
  /** Family attributes of a font for the font table (generic family, pitch). */
  /** The font's Windows character set (what Word uses to match a font to a script when it is not installed). */
  const charsetOf = (name) => (/\bJP\b/.test(name) ? '80' : /\bKR\b/.test(name) ? '81' : /\bSC\b/.test(name) ? '86' : /\b(TC|HK)\b/.test(name) ? '88' : /Arabic|Naskh/.test(name) ? 'B2' : /Hebrew/.test(name) ? 'B1' : /Thai/.test(name) ? 'DE' : '00');
  /** w:sig: the Unicode ranges and code pages the font says it covers (OS/2 ulUnicodeRange1–4, ulCodePageRange1–2). */
  function sigOf(bytes) {
    try {
      const o = window.fontkit.create(bytes)['OS/2'], u = arr(o.ulCharRange), c = arr(o.codePageRange);
      if (u.length !== 4) return '';
      const h = (v) => ((v || 0) >>> 0).toString(16).toUpperCase().padStart(8, '0');
      return `<w:sig w:usb0="${h(u[0])}" w:usb1="${h(u[1])}" w:usb2="${h(u[2])}" w:usb3="${h(u[3])}" w:csb0="${h(c[0])}" w:csb1="${h(c[1])}"/>`;
    } catch (e) { return ''; }
  }
  const familyOf = (name) => (/serif|naskh|mincho/i.test(name) && !/sans/i.test(name) ? 'roman' : 'swiss');
  /** w:altName: one font a reader without the embedded one should use instead (ECMA-376 Part 1 §17.8.3.1). Word reads one
   *  name of at most 31 characters and replaces it with the font it substitutes (MS-OI29500 §2.1.262), so this is a single
   *  Windows family of about the same width (Calibri is 2 % narrower than Source Sans 3, Georgia about as wide as Source
   *  Serif 4) or of the script's standard Windows font. Other engines and platforms go by the rest of the entry: w:panose1,
   *  w:charset, w:family, w:sig, and the runs' languages (langSlot); LibreOffice ignores altName, panose1 and sig and asks
   *  fontconfig for the font's name with the language of the characters' slot and, for Latin text, a generic serif or
   *  sans (w:family). */
  const ALT_NAMES = [
    [/^Source Sans 3\b/, 'Calibri'], [/^Source Serif 4\b/, 'Georgia'],
    [/^Noto Sans KR$/, 'Malgun Gothic'], [/^Noto Sans JP$/, 'Yu Gothic'], [/^Noto Serif JP$/, 'Yu Mincho'],
    [/^Noto Sans SC$/, 'Microsoft YaHei'], [/^Noto Sans (TC|HK)$/, 'Microsoft JhengHei'],
    [/^Noto (Naskh|Sans|Kufi) Arabic$/, 'Arial'], [/^Noto (Sans|Serif) Hebrew$/, 'Arial'],
    [/^Noto Sans (Devanagari|Bengali|Gujarati|Gurmukhi|Kannada|Malayalam|Oriya|Tamil|Telugu|Sinhala)$/, 'Nirmala UI'],
    [/^Noto Sans (Thai|Lao|Khmer)$/, 'Leelawadee UI'], [/^Noto Sans Myanmar$/, 'Myanmar Text'],
    [/^Noto Sans (Georgian|Armenian)$/, 'Sylfaen'], [/^Noto Sans (Ethiopic|NKo|Tifinagh|Vai|Osmanya)$/, 'Ebrima'],
    [/^Noto Sans (Cherokee|Canadian Aboriginal)$/, 'Gadugi'], [/^Noto Sans Thaana$/, 'MV Boli'], [/^Noto Serif Tibetan$/, 'Microsoft Himalaya'],
    [/^Noto Sans Mongolian$/, 'Mongolian Baiti'], [/^Noto Sans Yi$/, 'Microsoft Yi Baiti'], [/^Noto Sans Syriac$/, 'Estrangelo Edessa'],
    [/^Noto Sans$/, 'Segoe UI'],
  ];
  const altNameOf = (family) => ((ALT_NAMES.find(([re]) => re.test(family)) || [])[1] || '');
  /** w:panose1: the font's PANOSE classification (OS/2), its weight digit taken from the face's weight class (the static
   *  faces of Source Serif 4, Source Sans 3 and the Noto CJK fonts all say "very light" there); none when the font gives
   *  none (Noto Naskh Arabic). Word matches a missing font's substitute by it. */
  function panoseOf(bytes) {
    try {
      const o = window.fontkit.create(bytes)['OS/2'], p = arr(o.panose);
      if (p.length !== 10 || !p[0]) return '';
      p[2] = Math.min(11, Math.max(2, Math.round((o.usWeightClass || 400) / 100) + 1));
      return `<w:panose1 w:val="${p.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('')}"/>`;
    } catch (e) { return ''; }
  }

  /* ---------------- Build ---------------- */
  /** A copy of `model` without entries that hold nothing but internal ids (as the PDF engine does). */
  function withoutEmpty(model) {
    const c = U.deepCopy(model), empty = (e) => U.isObj(e) && U.isBlank(Object.assign({}, e, { id: null, _ids: null }));
    M.ARRAYS.forEach((k) => { if (Array.isArray(c[k])) c[k] = c[k].filter((e) => !empty(e)); });
    if (U.isObj(c.basics) && Array.isArray(c.basics.profiles)) c.basics.profiles = c.basics.profiles.filter((e) => !empty(e));
    return c;
  }

  /** The machine-readable files, exactly as the PDF attaches them (PCV.pdf.attachmentsFor), as Custom XML parts: an XML
   *  file (Europass) is the part itself; any other is wrapped in a pcv:file element (namespace urn:polyglotcv:file) with
   *  its name, MIME type and standard, its text in CDATA. No standard defines how a résumé travels inside OOXML. */
  const FILE_NS = 'urn:polyglotcv:file';
  function customXmlPart(f) {
    if (/xml/.test(f.mime)) return { xml: f.data, ns: (/<(?:[\w.-]+:)?\w+[^>]*\sxmlns="([^"]+)"/.exec(f.data.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, '')) || [])[1] || '' };
    return { xml: HEAD + `<pcv:file xmlns:pcv="${FILE_NS}" name="${X(f.name)}" mime="${X(f.mime)}" standard="${X(f.description)}" relationship="${X(f.relationship)}" generator="${X(PCV.GENERATOR)}">${cdata(f.data)}</pcv:file>`, ns: FILE_NS };
  }

  /** opts: { layout, data (the model whose files are embedded; default `model`), attachments (false: no Custom XML parts and
   *  no end note), compress: 'max' | default }.
   *  → { bytes, warnings: [{ message, path? }] } */
  async function build(model, opts = {}) {
    const m = U.clean(withoutEmpty(model));
    const s = M.settings(model), L = PCV.i18n.labels(model), locale = s.locale || 'en', dir = M.direction(model);
    const layoutId = PCV.docxLayouts[opts.layout || s.layout] ? (opts.layout || s.layout) : 'default';
    const layout = PCV.docxLayouts[layoutId], pdfLayout = PCV.layouts[layoutId] || PCV.layouts.default;
    const warnings = [];
    const pre = await PCV.pdf.prefetch(model, layoutId); // the PDF's fallback fonts for this CV (cached bytes)
    pre.warnings.forEach((w) => warnings.push(w));
    const fonts = new Fonts(pre.fonts);
    const files = opts.attachments === false ? [] : PCV.pdf.attachmentsFor(opts.data || model);
    const docLang = s.locale || '';
    const primary = (t) => String(t || '').split('-')[0].toLowerCase();
    const otherLang = (t) => (t && primary(t) !== primary(docLang || 'und') ? t : undefined);
    const labelLang = otherLang(PCV.i18n.labelLang ? PCV.i18n.labelLang(s.locale) : null);
    const isCJK = /^(ja|zh|ko|yue)$/.test(primary(docLang)), isRTL = /^(ar|he|fa|ur|ps|sd|ug|yi|dv|ckb)$/.test(primary(docLang));
    // the document's languages, each in its script's slot (langSlot): a Chinese, Japanese or Korean CV's Latin-script
    // text gets en-US, as Word's own East Asian and complex-script templates have it
    const slot = langSlot(docLang || 'en-US');
    const langs = { val: slot === 'w:val' ? docLang || 'en-US' : 'en-US', eastAsia: isCJK ? docLang : (pdfLayout.lang && /^(ja|ko)$/.test(pdfLayout.lang) ? (pdfLayout.lang === 'ja' ? 'ja-JP' : 'ko-KR') : 'zh-CN'), bidi: slot === 'w:bidi' ? docLang : 'ar-SA' };
    const INK = [0.11, 0.12, 0.14], MUTED = [0.38, 0.40, 0.45], RULE = [0.83, 0.84, 0.87];
    const hex = (h) => { const x = /^#?([0-9a-f]{6})$/i.exec(h || '') || [0, '1f5f6b']; const n = parseInt(x[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
    // the document's default face (docDefaults, empty paragraphs): the layout's text face, always embedded
    const defaultFace = layout.face || 'serif';
    // East Asian line breaking for Chinese, Japanese and Korean documents and the forms of Japan and Korea (their own
    // words are Japanese or Korean, whatever the CV's language)
    const cjkDoc = isCJK || /^(ja|ko)$/.test(pdfLayout.lang || '');
    const d = new Docx({ fonts, locale, dir, INK, MUTED, RULE, langs, defaultFace, cjkDoc });
    fonts.use(Object.assign({}, fonts.base[defaultFace], { style: fonts.base[defaultFace].style }), ' 0123456789');
    const ctx = Object.assign(d, {
      PCV, U, M, m, model, b: m.basics || {}, s, L, warnings, files, hex, INK, MUTED, RULE,
      PAPER: { A4: [595.28, 841.89], Letter: [612, 792] },
      href: (u) => (!u ? null : /^(https?:|mailto:)/i.test(u) ? u : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(u) ? 'https://' + u : null),
      bare: (u) => String(u || '').replace(/^https?:\/\//, '').replace(/^mailto:/, '').replace(/\/$/, ''),
      nf: (n) => { try { return new Intl.NumberFormat(locale).format(n); } catch (e) { return String(n); } },
      st: (face, size, color, extra) => Object.assign({ face, size, color }, extra || {}),
      P: (text, style) => [Object.assign({ text }, style)],
      mm: (v) => (v * 72) / 25.4,
      trackable: (t) => RE_CASELESS_LATIN.test(t),
      textDir: (t) => (d.paraBidi([{ text: String(t == null ? '' : t) }]) && !/^\s*$/.test(String(t || '')) ? 'rtl' : 'ltr'),
      /** Lang for a built-in label of this CV (headings, "Page" …) when the labels fall back to another language. */
      labelLang: (key) => (key && (s.headings || {})[key] ? undefined : labelLang),
      /** Lang for the fixed texts of a national form when the CV's language differs. */
      formLang: () => otherLang(pdfLayout.lang === 'ja' ? 'ja-JP' : pdfLayout.lang === 'ko' ? 'ko-KR' : pdfLayout.lang === 'de' ? 'de-DE' : pdfLayout.lang === 'en' ? 'en-US' : pdfLayout.lang),
      photoAlt: M.displayName(m.basics || {}) ? 'Photo of ' + M.displayName(m.basics || {}) : 'Photo',
      /** The "machine-readable versions" line, as the PDF prints it: the label ("This document contains machine-readable
       *  versions", in the CV's language; the same words in the PDF, the DOCX and the Markdown file), then the standards'
       *  names as plain text. */
      note(style, o = {}) {
        if (!files.length) return '';
        const label = String(L.embedded || '');
        const spans = [Object.assign({ text: label + ': ', lang: ctx.labelLang('embedded') }, style)];
        files.forEach((f, i) => { if (i) spans.push(Object.assign({ text: '  ·  ' }, style)); spans.push(Object.assign({ text: f.standard }, style)); });
        return d.p(spans, Object.assign({ bidi: dir === 'rtl' }, o));
      },
      body: [],
    });
    await layout.render(ctx);
    // The end note never stands alone on a page: what comes before it keeps with it (the last paragraph, or the last
    // row of a table when that row is short: a long row, a Korean essay answer, is never pulled to the next page).
    const body = ctx.body.filter(Boolean), last = body.length - 1;
    if (files.length && last > 0 && /JSON Resume/.test(body[last])) {
      const keep = (p) => (p.includes('<w:keepNext/>') ? p : /^<w:p><w:pPr><w:pStyle [^>]*\/>/.test(p) ? p.replace(/^(<w:p><w:pPr><w:pStyle [^>]*\/>)/, '$1<w:keepNext/>') : p.startsWith('<w:p><w:pPr>') ? p.replace('<w:p><w:pPr>', '<w:p><w:pPr><w:keepNext/>') : p.replace(/^<w:p>/, '<w:p><w:pPr><w:keepNext/></w:pPr>'));
      const prev = body[last - 1];
      if (prev.startsWith('<w:p>')) body[last - 1] = keep(prev);
      else if (prev.startsWith('<w:tbl>')) {
        const at = prev.lastIndexOf('<w:tr>'), rowXml = prev.slice(at), paras = rowXml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g) || [];
        const text = paras.map((x) => (x.match(/<w:t[^>]*>[^<]*/g) || []).join('')).join('');
        if (paras.length <= 4 && text.length <= 240) body[last - 1] = prev.slice(0, at) + rowXml.replace(/<w:p>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, (x) => keep(x));
      }
      ctx.body = body;
    }
    const sect = ctx.sect || { size: ctx.PAPER.A4, margin: { top: 72, right: 72, bottom: 72, left: 72 } };

    /* parts */
    const parts = [];
    const add = (name, data) => parts.push({ name, data });
    const ftrId = sect.footer ? d.rel(RT.footer, 'footer1.xml') : null;
    const footer = sect.footer ? footerXml(d, sect.footer) : null;
    const [PW, PH] = sect.size, mg = sect.margin;
    const sectPr = `<w:sectPr>${ftrId ? `<w:footerReference w:type="default" r:id="${ftrId}"/>` : ''}<w:pgSz w:w="${tw(PW)}" w:h="${tw(PH)}"/><w:pgMar w:top="${tw(mg.top)}" w:right="${tw(mg.right)}" w:bottom="${tw(mg.bottom)}" w:left="${tw(mg.left)}" w:header="${tw(Math.min(mg.top, 36))}" w:footer="${tw(sect.footerDist || 28)}" w:gutter="0"/><w:cols w:space="720"/>${d.dir === 'rtl' ? '<w:bidi/>' : ''}</w:sectPr>`; // (d.dir: the layout's page; a national form stays left-to-right)
    // custom XML parts (relationships from the main document part, as Word keeps them)
    const items = files.map((f, i) => {
      const n = i + 1, id = guid(), part = customXmlPart(f);
      add(`customXml/item${n}.xml`, part.xml);
      add(`customXml/itemProps${n}.xml`, HEAD + `<ds:datastoreItem ds:itemID="${id}" xmlns:ds="${NS.ds}"><ds:schemaRefs>${part.ns ? `<ds:schemaRef ds:uri="${X(part.ns)}"/>` : ''}</ds:schemaRefs></ds:datastoreItem>`);
      add(`customXml/_rels/item${n}.xml.rels`, HEAD + `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${RT.customXmlProps}" Target="itemProps${n}.xml"/></Relationships>`);
      d.rel(RT.customXml, `../customXml/item${n}.xml`);
      return { n, f };
    });
    const numbering = d.numbering.length ? numberingXml(d) : null; // (before the fonts: bullets use them too)
    const docXml = HEAD + `<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}"><w:body>${ctx.body.join('')}${sectPr}</w:body></w:document>`;
    // fonts: one subset per face used, embedded (obfuscated) in the font table
    const families = new Map();
    for (const u of fonts.used.values()) { if (!families.has(u.family)) families.set(u.family, []); families.get(u.family).push(u); }
    const fontRels = [], fontEntries = [];
    let fn = 0;
    for (const [family, faces] of families) {
      const embeds = [];
      let sig = '', panose = '';
      for (const kind of ['regular', 'bold', 'italic']) {
        const u = faces.find((x) => x.style === kind); if (!u) continue;
        const key = guid(), rid = 'rId' + (++fn);
        // The app's own faces (already reduced to Latin, Greek and Cyrillic) go in whole: the same file in every document,
        // so an engine that keeps the first embedded copy of a family for a whole session (LibreOffice does) still has
        // every glyph; the per-script Noto fonts (CJK ones are megabytes) are subset to the document's characters.
        const fontBytes = u.whole ? u.bytes : subsetFont(u.bytes, u.cps);
        if (!sig) { sig = sigOf(u.bytes); panose = panoseOf(u.bytes); } // (the font as published: what it covers, for font matching; the subset only drops the CJK code-page bits that change line heights)
        add(`word/fonts/font${fn}.odttf`, obfuscate(fontBytes, key));
        fontRels.push(`<Relationship Id="${rid}" Type="${RT.font}" Target="fonts/font${fn}.odttf"/>`);
        embeds.push(`<w:embed${kind[0].toUpperCase() + kind.slice(1)} r:id="${rid}" w:fontKey="${key}"${u.whole ? '' : ' w:subsetted="1"'}/>`);
      }
      const alt = altNameOf(family);
      fontEntries.push(`<w:font w:name="${X(family)}">${alt ? `<w:altName w:val="${X(alt)}"/>` : ''}${panose}<w:charset w:val="${charsetOf(family)}"/><w:family w:val="${familyOf(family)}"/><w:pitch w:val="variable"/>${sig}${embeds.join('')}</w:font>`);
    }
    add('word/fontTable.xml', HEAD + `<w:fonts xmlns:w="${NS.w}" xmlns:r="${NS.r}">${fontEntries.join('')}</w:fonts>`);
    if (fontRels.length) add('word/_rels/fontTable.xml.rels', HEAD + `<Relationships xmlns="${NS.rel}">${fontRels.join('')}</Relationships>`);
    add('word/document.xml', docXml);
    add('word/styles.xml', stylesXml(d));
    add('word/settings.xml', settingsXml(d));
    if (numbering) add('word/numbering.xml', numbering);
    if (footer) add('word/footer1.xml', footer);
    d.media.forEach((x) => add('word/media/' + x.name, x.bytes));
    d.rel(RT.styles, 'styles.xml'); d.rel(RT.settings, 'settings.xml'); d.rel(RT.fontTable, 'fontTable.xml');
    if (numbering) d.rel(RT.numbering, 'numbering.xml');
    add('word/_rels/document.xml.rels', HEAD + `<Relationships xmlns="${NS.rel}">${d.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${X(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);

    /* metadata: title, creator, language, generator */
    const b = m.basics || {}, nameText = M.displayName(b);
    const title = [nameText, b.label].filter(Boolean).join(' — ') || 'Resume';
    const keywords = ['resume', 'CV', ...(files.length ? ['JSON Resume', 'Europass', 'HR Open', 'hResume'] : []), ...(m.skills || []).map((k) => k.name).filter(Boolean)];
    const now = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
    add('docProps/core.xml', HEAD + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${X(title)}</dc:title><dc:subject>${X(b.summary ? b.summary.slice(0, 500) : 'Curriculum vitae')}</dc:subject>${nameText ? `<dc:creator>${X(nameText)}</dc:creator>` : ''}<cp:keywords>${X(keywords.join(', '))}</cp:keywords><dc:description>${X(PCV.GENERATOR + (files.length ? ': ' + files.map((f) => f.standard).join(', ') : ''))}</dc:description>${docLang ? `<dc:language>${X(docLang)}</dc:language>` : ''}<cp:lastModifiedBy>${X(PCV.GENERATOR)}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
    add('docProps/app.xml', HEAD + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>${X(PCV.GENERATOR)}</Application><DocSecurity>0</DocSecurity></Properties>`);
    const props = [['Generator', PCV.GENERATOR], ['PolyglotCV.Layout', layoutId], ...items.map(({ n, f }) => [`PolyglotCV.File.${n}`, `customXml/item${n}.xml: ${f.name} (${f.mime}; ${f.description})`])];
    add('docProps/custom.xml', HEAD + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${props.map(([k, v], i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${X(k)}"><vt:lpwstr>${X(v)}</vt:lpwstr></property>`).join('')}</Properties>`);
    add('_rels/.rels', HEAD + `<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${RT.doc}" Target="word/document.xml"/><Relationship Id="rId2" Type="${RT.core}" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${RT.app}" Target="docProps/app.xml"/><Relationship Id="rId4" Type="${RT.custom}" Target="docProps/custom.xml"/></Relationships>`);
    const over = (p, t) => `<Override PartName="/${p}" ContentType="${t}"/>`;
    const types = HEAD + `<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="odttf" ContentType="${CT.font}"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>`
      + over('word/document.xml', CT.doc) + over('word/styles.xml', CT.styles) + over('word/settings.xml', CT.settings) + over('word/fontTable.xml', CT.fontTable)
      + (numbering ? over('word/numbering.xml', CT.numbering) : '') + (footer ? over('word/footer1.xml', CT.footer) : '')
      + over('docProps/core.xml', CT.core) + over('docProps/app.xml', CT.app) + over('docProps/custom.xml', CT.custom)
      + items.map(({ n }) => over(`customXml/itemProps${n}.xml`, CT.itemProps)).join('') + `</Types>`;
    parts.unshift({ name: '[Content_Types].xml', data: types });

    const bytes = await pack(parts, opts.compress);
    const checks = pdfLayout.warnings ? pdfLayout.warnings(model) : [];
    return { bytes, warnings: warnings.map((w) => (typeof w === 'string' ? { message: w } : w)).concat(checks), parts: parts.map((p) => p.name) };
  }

  /** ZIP with Deflate (Zopfli for exports when loaded, else the browser's own deflate-raw). */
  async function pack(parts, compress) {
    const data = parts.map((p) => (typeof p.data === 'string' ? U.enc(p.data) : p.data));
    let z = null;
    if (compress === 'max' && window.zopfli) { await window.zopfli.ready; z = data.map((x) => window.zopfli.deflateRawSync(x, x.length > 200000 ? 3 : 15)); }
    else if (window.CompressionStream) z = await Promise.all(data.map(async (x) => new Uint8Array(await new Response(new Blob([x]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())));
    const byData = new Map(data.map((x, i) => [x, z ? z[i] : null]));
    const blob = U.zip(parts.map((p, i) => ({ name: p.name, data: data[i] })), { deflate: (x) => byData.get(x) || x, comment: PCV.GENERATOR });
    return new Uint8Array(await blob.arrayBuffer());
  }

  /* ---------------- Reading ---------------- */
  const isDocx = (files) => files.some((f) => f.name === 'word/document.xml') && files.some((f) => f.name === '[Content_Types].xml');
  /** The files a DOCX carries as Custom XML parts: ours (pcv:file wrappers and the Europass XML), and any other
   *  part whose root is a résumé format the app reads. files: the unzipped package. → [{ name, data }] */
  function extractParts(files) {
    const out = [];
    const items = files.filter((f) => /^customXml\/item\d+\.xml$/i.test(f.name)).sort((a, b) => +/(\d+)/.exec(a.name)[1] - +/(\d+)/.exec(b.name)[1]);
    for (const f of items) {
      const text = U.dec(f.data).replace(/^﻿/, '');
      let doc; try { doc = U.parseXML(text); } catch (e) { continue; }
      const root = doc.documentElement;
      if (root.namespaceURI === FILE_NS && root.localName === 'file') out.push({ name: root.getAttribute('name') || f.name, data: root.textContent, mime: root.getAttribute('mime') || '' });
      else if (root.localName === 'Candidate') out.push({ name: 'attachment.xml', data: text, mime: 'application/xml' });
    }
    return out;
  }
  async function extract(bytes) { return extractParts(await U.unzip(bytes)); }

  PCV.docx = { build, extract, extractParts, isDocx, mime: DOCX_MIME, _obfuscate: obfuscate, _cdata: cdata, _subset: subsetFont, _customXmlPart: customXmlPart, FILE_NS };
  PCV.docxLayouts = PCV.docxLayouts || {};
})();
