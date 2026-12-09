/* PDF engine: typeset the resume with pdf-lib + fontkit and embed every machine-readable format as
 * PDF attachments (PDF 2.0 / PDF/A-3 style Associated Files) plus XMP metadata.
 *
 * Typography for every script:
 *  - fontkit shapes each run (GSUB + GPOS: ligatures, kerning, Arabic joining, Indic reordering, mark placement);
 *    glyphs are written with explicit positions (TJ / Tm), which pdf-lib's own drawText would discard.
 *  - Per-character font fallback: bundled Source Serif 4 / Source Sans 3 cover Latin, Greek and Cyrillic;
 *    other scripts load the matching Noto font on demand.
 *  - Bidirectional text (simplified UAX #9: strong types, numbers, neutrals, L2 reordering), RTL page mirroring.
 *  - Line breaking via Intl.Segmenter, so scripts without spaces (CJK, Thai, Khmer, …) wrap correctly.
 *  - Microtypography after LaTeX's microtype (js/microtype.js): character protrusion at both margins, and for justified
 *    paragraphs (opt.justify) total-fit line breaking with font expansion (Tz) and stretched interword spaces. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model;

  /* ---------------- Fonts ----------------
   * Built in: Source Serif 4 / Source Sans 3 (Latin, Greek, Cyrillic). Everything else comes automatically from the
   * Noto family chosen for the character's Unicode script (js/font-table.js, every script that has a Noto font):
   * several mirrors are tried in turn, each download is checked against its pinned SHA-384 (Subresource Integrity),
   * and fonts are kept in the browser's Cache Storage, so after the first use they work offline. Fonts are
   * prefetched while the user types (api.prefetch), so exporting rarely waits. */
  const BASE_FACES = { serifLight: 'serif-light', serif: 'serif-regular', serifItalic: 'serif-italic', serifSemi: 'serif-semibold', sans: 'sans-regular', sansSemi: 'sans-semibold' };
  const BOLD = new Set(['serifSemi', 'sansSemi']);
  const FT = PCV.FONT_TABLE || { pins: {}, scripts: [], cjk: {} };
  const byScript = new Map(FT.scripts.map((e) => [e[0], e]));
  const SCRIPT_TESTS = FT.scripts.filter((e) => e[1] && !['Common', 'Inherited'].includes(e[0]))
    .map((e) => { try { return [new RegExp('\\p{sc=' + e[0] + '}', 'u'), e[0]]; } catch (err) { return null; } }).filter(Boolean);
  const NO_FONT_TESTS = FT.scripts.filter((e) => !e[1]).map((e) => { try { return [new RegExp('\\p{sc=' + e[0] + '}', 'u'), e[0]]; } catch (err) { return null; } }).filter(Boolean);
  const npm = (pkg, weight, prefix) => [`e:${pkg}/${weight}/${prefix}_${weight}.ttf`];
  const spec = (key, family, r, b) => ({ key, family, r: r.map((x) => (Array.isArray(x) ? x : [x])), b: (b || []).map((x) => (Array.isArray(x) ? x : [x])) });
  const fromTable = (e) => (e && e[1] ? spec(e[0], e[1], e[2], e[3]) : null);
  // Generic chain for symbols, arrows, maths, music… (Common script characters missing from the base fonts)
  const GENERIC = [
    fromTable(byScript.get('Common')),
    spec('symbols', 'Noto Sans Symbols', [npm('noto-sans-symbols@0.4.1', '400Regular', 'NotoSansSymbols')], [npm('noto-sans-symbols@0.4.1', '700Bold', 'NotoSansSymbols')]),
    spec('symbols2', 'Noto Sans Symbols 2', [npm('noto-sans-symbols-2@0.4.1', '400Regular', 'NotoSansSymbols2')]),
    spec('math', 'Noto Sans Math', [npm('noto-sans-math@0.4.2', '400Regular', 'NotoSansMath')]),
    spec('music', 'Noto Music', [npm('noto-music@0.4.1', '400Regular', 'NotoMusic')]),
  ].filter(Boolean);
  // Monochrome outlines: colour emoji fonts (bitmap/COLR) cannot be embedded as plain TrueType glyphs.
  const EMOJI = spec('emoji', 'Noto Emoji', [npm('noto-emoji@0.4.8', '400Regular', 'NotoEmoji')], [npm('noto-emoji@0.4.8', '700Bold', 'NotoEmoji')]);
  const RE_EMOJI = /\p{Extended_Pictographic}/u;
  const RE_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u, RE_HANGUL = /[\p{Script=Hangul}]/u;
  const RE_HAN = /[\p{Script=Han}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef\u3200-\u33ff]/u;
  const cjkSpec = (k) => (FT.cjk[k] ? spec('cjk-' + k, FT.cjk[k].family, FT.cjk[k].r, FT.cjk[k].b) : null);
  // Mincho (serif) Japanese, for forms customarily printed in Mincho (履歴書, 職務経歴書): layouts set cjkSerif.
  const CJK_SERIF = {
    jp: spec('cjk-jp-serif', 'Noto Serif JP', [
      ['e:noto-serif-jp@0.4.4/400Regular/NotoSerifJP_400Regular.ttf', 'sha384-O2ENbRLeUEhqCZo64FXkDKjat7o+Ixc7eoftXCcnJ162V9EfWSJ93WRNKdc1/lBr'],
      ['G:ofl/notoserifjp/NotoSerifJP%5Bwght%5D.ttf', 'sha384-alLPWqXty5Myg6mGGbOUDSp8AYbCOQGys1DIn8TlPkGIsTMr/JlONmlAa9rP022g'], // variable: Regular only
    ], [['e:noto-serif-jp@0.4.4/700Bold/NotoSerifJP_700Bold.ttf', 'sha384-IFFEjanRluj2x2JkFKaHipTLZFdO6qdNzWfVczjPUtc5nKB//M61B614atHUqUFL']]),
  };

  function cjkFor(locale) {
    let tag = String(locale || '');
    try { tag = new Intl.Locale(tag).maximize().toString(); } catch (e) { /* raw */ }
    if (/^ja/i.test(tag)) return 'jp';
    if (/^ko/i.test(tag)) return 'kr';
    if (/-(HK|MO)\b/i.test(tag)) return 'hk';
    if (/Hant|-TW\b/i.test(tag)) return 'tc';
    return 'sc';
  }
  function specsFor(ch, locale, opts = {}) {
    if (opts.cjkSerif && (RE_KANA.test(ch) || RE_HAN.test(ch)) && cjkFor(locale) === 'jp') return [CJK_SERIF.jp, cjkSpec('jp')].filter(Boolean);
    if (RE_KANA.test(ch)) return [cjkSpec('jp')].filter(Boolean);
    if (RE_HANGUL.test(ch)) return [cjkSpec('kr')].filter(Boolean);
    if (RE_HAN.test(ch)) return [...new Set([cjkFor(locale), 'sc', 'tc', 'hk', 'jp', 'kr'])].map(cjkSpec).filter(Boolean);
    if (RE_EMOJI.test(ch) && ch.codePointAt(0) > 0x2BFF) return [EMOJI, ...GENERIC];
    const hit = SCRIPT_TESTS.find(([re]) => re.test(ch));
    return hit ? [fromTable(byScript.get(hit[1])), ...GENERIC] : GENERIC;
  }
  const noFontScript = (ch) => (NO_FONT_TESTS.find(([re]) => re.test(ch)) || [])[1];

  const api = {
    /** Same-origin font mirror tried first (built into the deployed site by tools/build-site.mjs as
     *  fonts/mirror/<key>/<path>); absent from file:// and dev servers, where the CDN mirrors are used. */
    fontBase: /^https?:$/.test(location.protocol) ? new URL('fonts/mirror/', location.href).href : null,
    /** The deployed site ships every font (tools/build-site.mjs adds <meta name="pcv-fonts" content="same-origin">):
     *  then fonts come only from its own origin and no third-party server is ever contacted. Elsewhere (file://, dev
     *  servers, deployments without the mirror) the public CDN mirrors are used. */
    sameOriginOnly: !!document.querySelector('meta[name="pcv-fonts"][content="same-origin"]'),
  };
  /** Path of a source in the same-origin mirror: plain characters only (static hosts may redirect paths with "@",
   *  "[" or "%" escapes). tools/build-site.mjs writes the files under the same names. */
  const mirrorPath = (src) => src[0] + '/' + decodeURIComponent(src.slice(2)).replace(/[^A-Za-z0-9._/-]/g, '_');
  /** Expand a compact source ("e:path", "N:path"…) into its mirror URLs. */
  function mirrors(src) {
    const k = src[0], p = src.slice(2), out = [];
    if (api.fontBase) out.push(api.fontBase + mirrorPath(src));
    if (api.sameOriginOnly) return out;
    if (k === 'e') out.push('https://cdn.jsdelivr.net/npm/@expo-google-fonts/' + p, 'https://unpkg.com/@expo-google-fonts/' + p);
    else if (FT.pins[k]) {
      const [repo, sha] = FT.pins[k].split('@');
      out.push(`https://cdn.jsdelivr.net/gh/${repo}@${sha}/${p}`, `https://raw.githubusercontent.com/${repo}/${sha}/${p}`);
    }
    return out;
  }
  const CACHE = 'polyglot-cv-fonts-v1';
  const byteCache = new Map();
  async function cacheGet(key) {
    try { const c = await caches.open(CACHE); const r = await c.match('https://fonts.invalid/' + encodeURIComponent(key)); return r ? new Uint8Array(await r.arrayBuffer()) : null; } catch (e) { return null; }
  }
  async function cachePut(key, bytes) {
    try { const c = await caches.open(CACHE); await c.put('https://fonts.invalid/' + encodeURIComponent(key), new Response(bytes, { headers: { 'content-type': 'font/ttf' } })); } catch (e) { /* no Cache Storage (e.g. private mode) */ }
  }
  async function fetchOnce(url, sri, ms) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { integrity: sri || undefined, signal: ctl.signal, mode: 'cors', credentials: 'omit' });
      if (!r.ok) throw new Error(r.status + ' ' + url);
      return new Uint8Array(await r.arrayBuffer());
    } finally { clearTimeout(t); }
  }
  /** Bytes for one weight of a font spec: cache → every source × every mirror, twice. */
  function fetchFont(sp, bold) {
    const list = bold ? sp.b : sp.r, key = sp.key + (bold ? ':bold' : ':regular');
    if (!list.length) return Promise.resolve(null);
    if (!byteCache.has(key)) {
      byteCache.set(key, (async () => {
        const hit = await cacheGet(key); if (hit) return hit;
        let lastErr;
        for (let attempt = 0; attempt < 2; attempt++) {
          for (const [src, sri] of list) for (const url of mirrors(src)) {
            try { const b = await fetchOnce(url, sri, /cjk/.test(sp.key) ? 120000 : 30000); await cachePut(key, b); return b; }
            catch (e) { lastErr = e; }
          }
          if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
        }
        throw lastErr || new Error('no source');
      })().catch((e) => { byteCache.delete(key); throw e; }));
    }
    return byteCache.get(key);
  }
  let baseBytes = null;
  function getBaseBytes() {
    if (!baseBytes) baseBytes = Object.fromEntries(Object.entries(BASE_FACES).map(([k, f]) => [k, U.b64ToBytes(PCV.FONTS[f])]));
    return baseBytes;
  }
  let baseCmap = null;
  const baseCovers = (cp) => { if (!baseCmap) baseCmap = window.fontkit.create(getBaseBytes().serif); return baseCmap.hasGlyphForCodePoint(cp); };
  /** Characters the built-in fonts lack. */
  function missingChars(strings) {
    const missing = new Set();
    for (const str of strings) for (const ch of str) {
      const cp = ch.codePointAt(0);
      if (cp > 0x20 && !RE_SPACE.test(ch) && !RE_NSM.test(ch) && !RE_BIDI_MARK.test(ch) && !baseCovers(cp)) missing.add(ch);
    }
    return missing;
  }
  /** Decide and fetch the fallback fonts for a set of characters. → [{ spec, regular: bytes, bold: bytes|null }] */
  async function resolveFallbacks(missing, locale, warnings, opts = {}) {
    const chosen = [], tried = new Set(), cmaps = [], uncovered = new Set();
    for (const ch of missing) {
      const cp = ch.codePointAt(0);
      if (cmaps.some((c) => c.hasGlyphForCodePoint(cp))) continue;
      let ok = false;
      for (const sp of specsFor(ch, locale, opts)) {
        if (tried.has(sp.key)) continue; tried.add(sp.key);
        try {
          const regular = await fetchFont(sp, false);
          let bold = null; try { bold = await fetchFont(sp, true); } catch (e) { /* synthetic bold */ }
          const cm = window.fontkit.create(regular); cmaps.push(cm);
          chosen.push({ spec: sp, regular, bold });
          if (cm.hasGlyphForCodePoint(cp)) { ok = true; break; }
        } catch (e) {
          warnings && warnings.push(`The ${sp.family} font could not be downloaded (offline?), so some characters may be missing. It will be retried automatically.`);
        }
      }
      if (!ok && !cmaps.some((c) => c.hasGlyphForCodePoint(cp))) uncovered.add(ch);
    }
    if (uncovered.size) {
      const local = await localFonts(uncovered);
      for (const l of local) { chosen.push(l); cmaps.push(window.fontkit.create(l.regular)); }
      const still = [...uncovered].filter((ch) => !cmaps.some((c) => c.hasGlyphForCodePoint(ch.codePointAt(0))));
      if (still.length && warnings) {
        const scripts = [...new Set(still.map((ch) => noFontScript(ch)).filter(Boolean))];
        warnings.push(scripts.length
          ? `No freely licensed font exists yet for the ${scripts.join(', ').replace(/_/g, ' ')} script, and none is installed on this device; those characters are left out of the PDF.`
          : `No font covers ${still.slice(0, 8).join(' ')}; those characters are left out of the PDF.`);
      }
    }
    return chosen;
  }
  /** Last resort for scripts without any Noto font: a TrueType font installed on this device (Local Font Access API,
   *  asks the user once). Only fonts whose name mentions the script are read, to keep it fast and private. */
  async function localFonts(chars) {
    if (!window.queryLocalFonts) return [];
    const names = [...new Set([...chars].map(noFontScript).filter(Boolean))].map((n) => n.replace(/_/g, ' ').toLowerCase());
    if (!names.length) return [];
    try {
      const out = [];
      for (const fd of await window.queryLocalFonts()) {
        if (!names.some((n) => fd.family.toLowerCase().includes(n))) continue;
        const bytes = new Uint8Array(await (await fd.blob()).arrayBuffer());
        try { const f = window.fontkit.create(bytes); if (f.directory && f.directory.tables && f.directory.tables.glyf) out.push({ spec: spec('local-' + fd.postscriptName, fd.family, []), regular: bytes, bold: null }); } catch (e) { /* unusable */ }
      }
      return out;
    } catch (e) { return []; }
  }
  /** A copy of `model` without entries that hold nothing but internal ids (one just added in the form): U.clean leaves out
   * blank entries, and an id alone must not make one print. */
  function withoutEmpty(model) {
    const c = U.deepCopy(model), empty = (e) => U.isObj(e) && U.isBlank(Object.assign({}, e, { id: null, _ids: null }));
    M.ARRAYS.forEach((k) => { if (Array.isArray(c[k])) c[k] = c[k].filter((e) => !empty(e)); });
    if (U.isObj(c.basics) && Array.isArray(c.basics.profiles)) c.basics.profiles = c.basics.profiles.filter((e) => !empty(e));
    return c;
  }
  /** Fetch (and cache) the fonts a model will need, without building a PDF. */
  async function prefetch(model, layoutId) {
    const L = PCV.i18n.labels(model), s = M.settings(model);
    const layout = PCV.layouts[layoutId || s.layout || 'default'] || PCV.layouts.default;
    const loc = (layout.fontLocale && layout.fontLocale(model)) || s.locale || 'en';
    const texts = collectText(U.clean(U.deepCopy(model))).concat(Object.values(L), (layout.texts && layout.texts(model)) || []);
    const warnings = [];
    const chosen = await resolveFallbacks(missingChars(texts), loc, warnings, { cjkSerif: !!layout.cjkSerif });
    return { fonts: chosen.map((c) => ({ key: c.spec.key, family: c.spec.family, regular: c.regular, bold: c.bold })), warnings };
  }

  /* ---------------- Text classes ---------------- */
  const RE_BIDI_MARK = /[\u200E\u200F\u061C]/u;
  const RE_RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u;
  const RE_DIGIT = /\p{Nd}/u, RE_LETTER = /[\p{L}\p{Mc}]/u, RE_NSM = /[\p{Mn}\p{Me}‌‍︀-️]/u;
  const RE_SPACE = /\s/u, RE_BREAK_SPACE = /[\u0020\u1680\u2000-\u2006\u2008-\u200A\u205F\u3000]/u; // NBSP, U+2007, U+202F never break
  const RE_NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\p{Script=Yi}　-〿＀-￯]/u;
  const RE_CLOSE = /[\p{Pe}\p{Pf}\p{Po}]/u, RE_OPEN = /[\p{Ps}\p{Pi}]/u;
  const RE_CASELESS_LATIN = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Zs}\p{S}]*$/u;
  // Chinese, Japanese and Korean text gets no protrusion: their conventions (JIS X 4051 / JLREQ burasagari) hang only
  // 、。 and only as an option, and the forms that print them (履歴書, 이력서) put text in ruled cells.
  const RE_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef]/u;
  const RE_STRETCH_SPACE = /[ \u00a0]/u; // spaces a justified line may stretch (U+2007, U+202F and the like keep their width)

  function bidiType(ch) {
    if (ch === '\u200E') return 'L';
    if (ch === '\u200F' || ch === '\u061C') return 'R';
    if (RE_DIGIT.test(ch)) return 'EN'; // before the script test: Arabic-Indic digits are Arabic script but run LTR
    if (RE_RTL.test(ch)) return 'R';
    if (RE_NSM.test(ch)) return 'NSM';
    if (RE_LETTER.test(ch)) return 'L';
    return 'N';
  }
  function firstStrong(cps) {
    for (const c of cps) { const t = bidiType(c); if (t === 'R') return 1; if (t === 'L') return 0; }
    return null;
  }
  /** Embedding levels for code points (simplified UAX #9: W1, W7, N1/N2, I1/I2). */
  function bidiLevels(cps, base) {
    const n = cps.length, type = cps.map(bidiType), strong = new Array(n), lv = new Array(n);
    for (let i = 0; i < n; i++) if (type[i] === 'NSM') type[i] = i ? type[i - 1] : base ? 'R' : 'L';
    let last = base ? 'R' : 'L';
    for (let i = 0; i < n; i++) {
      const t = type[i];
      if (t === 'L') { lv[i] = base ? 2 : 0; strong[i] = 'L'; last = 'L'; }
      else if (t === 'R') { lv[i] = 1; strong[i] = 'R'; last = 'R'; }
      else if (t === 'EN') { lv[i] = last === 'R' ? 2 : base ? 2 : 0; strong[i] = last === 'L' ? 'L' : 'R'; }
    }
    for (let i = 0; i < n;) {
      if (type[i] !== 'N') { i++; continue; }
      let j = i; while (j < n && type[j] === 'N') j++;
      const prev = i > 0 ? strong[i - 1] : base ? 'R' : 'L';
      const next = j < n ? strong[j] : base ? 'R' : 'L';
      const level = prev === next ? (prev === 'R' ? 1 : base ? 2 : 0) : base;
      for (let k = i; k < j; k++) lv[k] = level;
      i = j;
    }
    return lv;
  }
  function reorderRuns(runs) {
    if (!runs.length) return runs;
    const maxL = Math.max(...runs.map((r) => r.level));
    const odd = runs.map((r) => r.level).filter((l) => l % 2);
    if (!odd.length && maxL === 0) return runs;
    const minOdd = odd.length ? Math.min(...odd) : 1;
    const out = runs.slice();
    for (let lev = maxL; lev >= minOdd; lev--) {
      for (let i = 0; i < out.length;) {
        if (out[i].level >= lev) { let j = i; while (j < out.length && out[j].level >= lev) j++; const seg = out.slice(i, j).reverse(); out.splice(i, j - i, ...seg); i = j; }
        else i++;
      }
    }
    return out;
  }
  const graphemes = (s, locale) => {
    try { return Array.from(new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(s), (x) => x.segment); }
    catch (e) { return Array.from(s); }
  };

  /* ---------------- Typesetter ---------------- */
  class Typesetter {
    constructor(doc, faces, fallbacks, locale) {
      this.doc = doc; this.faces = faces; this.fallbacks = fallbacks; this.locale = locale;
      this.cover = new Map(); this.layoutCache = new Map(); this.instances = new Map(); this.inkBottom = Infinity;
      this.fakeBold = new Set(fallbacks.filter((f) => f.fakeBold).map((f) => f.regular));
      // Chinese, Japanese and Korean documents: no protrusion at all, also for their Latin fragments (dates, numbers and
      // addresses in the cells of a 履歴書 or 이력서), as in JIS X 4051 composition.
      this.protrude = !/^(ja|ko|zh|yue)\b/i.test(locale || '');
      this.cjkFonts = new Set(fallbacks.filter((f) => /^cjk/.test(f.key || '')).flatMap((f) => [f.regular, f.bold]));
      try { this.wordSeg = new Intl.Segmenter(locale, { granularity: 'word' }); } catch (e) { this.wordSeg = null; }
    }
    covers(font, cp) {
      let m = this.cover.get(font); if (!m) { m = new Map(); this.cover.set(font, m); }
      if (!m.has(cp)) m.set(cp, font.embedder.font.hasGlyphForCodePoint(cp));
      return m.get(cp);
    }
    pick(face, ch, prev) {
      const cp = ch.codePointAt(0), base = this.faces[face];
      if (prev && (RE_NSM.test(ch) || ((RE_SPACE.test(ch) || /\p{P}/u.test(ch)) && this.covers(prev, cp)))) return prev;
      if (this.covers(base, cp)) return base;
      for (const fb of this.fallbacks) { const f = BOLD.has(face) ? fb.bold : fb.regular; if (this.covers(f, cp)) return f; }
      return base;
    }
    /** Shape with fontkit. Direction comes from the bidi level, not from the script: Arabic-Indic digits are
     *  Arabic script but must run left-to-right. */
    shape(font, text, rtl) {
      const key = font.name + (rtl ? '\u0001' : '\u0000') + text;
      let r = this.layoutCache.get(key);
      if (!r) {
        const fk = font.embedder.font, run = fk.layout(text, [], undefined, undefined, rtl ? 'rtl' : 'ltr');
        r = { glyphs: run.glyphs, positions: run.positions, upm: fk.unitsPerEm, adv: run.positions.reduce((s, p) => s + p.xAdvance, 0) };
        this.layoutCache.set(key, r);
      }
      return r;
    }
    runWidth(font, text, size, tracking) { const s = this.shape(font, text, RE_RTL.test(text)); return (s.adv * size) / s.upm + (tracking || 0) * s.glyphs.length; }
    /** Protrusion (pt) of character `ch` at the logical start ('l') or end ('r') of a line (microtype's tables, in
     *  thousandths of the character's width). */
    protrudeAt(ch, font, size, side) {
      if (!ch || this.cjkFonts.has(font)) return 0;
      const f = PCV.micro.protrusion(ch, side, font === this.faces.serifItalic); // fallback fonts have no italic: upright
      return f ? f * this.runWidth(font, ch, size, 0) : 0;
    }

    /** spans: [{ text, face, size, color, tracking, link, upper }] → { lines, height } */
    layout(spans, width, opt = {}) {
      const lead = opt.lead || 1.38, docDir = opt.dir === 'rtl' ? 1 : 0;
      const cps = [], meta = [];
      spans.forEach((sp, si) => {
        let text = String(sp.text == null ? '' : sp.text).replace(/[\t\r\n]+/g, ' ');
        if (sp.upper) text = text.toLocaleUpperCase(this.locale);
        for (const ch of text) { cps.push(ch); meta.push(si); }
      });
      if (!cps.length) return { lines: [], height: 0 };
      const base = firstStrong(cps) ?? docDir;
      let levels = bidiLevels(cps, base);
      // Bidi marks (LRM/RLM/ALM) steer the levels, then are removed: they have no glyph.
      for (let i = cps.length - 1; i >= 0; i--) if (RE_BIDI_MARK.test(cps[i])) { cps.splice(i, 1); meta.splice(i, 1); levels.splice(i, 1); }
      if (!cps.length) return { lines: [], height: 0 };
      const fonts = new Array(cps.length);
      for (let i = 0; i < cps.length; i++) fonts[i] = this.pick(spans[meta[i]].face, cps[i], i && meta[i - 1] === meta[i] ? fonts[i - 1] : null);
      // break opportunities (index = break allowed before cp i)
      const allow = new Array(cps.length + 1).fill(false);
      const str = cps.join(''), u16 = []; let off = 0; cps.forEach((c, i) => { u16[off] = i; off += c.length; });
      const bounds = new Set();
      if (this.wordSeg) for (const seg of this.wordSeg.segment(str)) if (seg.index) bounds.add(u16[seg.index]);
      for (let i = 1; i < cps.length; i++) {
        const p = cps[i - 1], c = cps[i];
        if (RE_BREAK_SPACE.test(p) && !RE_SPACE.test(c)) allow[i] = true;
        else if ((bounds.has(i) || !this.wordSeg) && (RE_NOSPACE.test(p) || RE_NOSPACE.test(c)) && !RE_SPACE.test(c) && !RE_CLOSE.test(c) && !RE_OPEN.test(p)) allow[i] = true;
        else if (/[-‐–—\/]/.test(p) && RE_LETTER.test(c) && i > 1 && RE_LETTER.test(cps[i - 2])) allow[i] = true;
      }
      const styleOf = (i) => spans[meta[i]];
      const measure = (a, b) => { // width of cps[a,b) grouped by span+font
        let w = 0, i = a;
        while (i < b) { let j = i + 1; while (j < b && meta[j] === meta[i] && fonts[j] === fonts[i]) j++; const st = styleOf(i); w += this.runWidth(fonts[i], cps.slice(i, j).join(''), st.size, st.tracking); i = j; }
        return w;
      };
      // units
      const units = []; let start = 0;
      for (let i = 1; i <= cps.length; i++) if (i === cps.length || allow[i]) { units.push([start, i]); start = i; }
      // Protrusion: in left-to-right paragraphs a line may be wider than the measure by what hangs into the margins
      // (right-to-left and mixed lines are only shifted when drawn, so they never get wider than before).
      const ltr = levels.every((l) => l === 0), protrude = this.protrude && opt.protrude !== false && !RE_CJK.test(str);
      const pAt = (i, side) => (protrude && ltr ? this.protrudeAt(cps[i], fonts[i], styleOf(i).size, side) : 0);
      const coreEnd = (a, b) => { let e = b; while (e > a && RE_SPACE.test(cps[e - 1])) e--; return e; };
      const slack = (a, e) => width + (e > a ? pAt(a, 'l') + pAt(e - 1, 'r') : 0);
      const info = units.map(([a, b]) => { const e = coreEnd(a, b), wCore = measure(a, e); return { a, b, e, wCore, wAll: e === b ? wCore : wCore + measure(e, b) }; });
      const lines = []; let cur = null;
      const pushLine = (a, b) => { lines.push([a, b]); };
      for (const { a, b, e, wCore, wAll } of info) {
        if (!cur) {
          if (wCore <= slack(a, e)) { cur = { a, b, w: wAll, wCore }; continue; }
        } else if (cur.w + wCore <= slack(cur.a, e)) { cur.b = b; cur.wCore = cur.w + wCore; cur.w += wAll; continue; }
        else { pushLine(cur.a, cur.b); cur = null; if (wCore <= slack(a, e)) { cur = { a, b, w: wAll, wCore }; continue; } }
        // unit wider than the line: split by grapheme
        let s = a, acc = 0, pos = a;
        for (const g of graphemes(cps.slice(a, b).join(''), this.locale)) {
          const n = Array.from(g).length, gw = measure(pos, pos + n);
          if (acc + gw > width && pos > s) { pushLine(s, pos); s = pos; acc = 0; }
          acc += gw; pos += n;
        }
        cur = { a: s, b, w: measure(s, b), wCore: measure(s, e) };
      }
      if (cur) pushLine(cur.a, cur.b);
      // Justified paragraphs (Latin, Greek, Cyrillic): total-fit breaks when they need no more lines than first-fit.
      const just = !!opt.justify && ltr && lines.length > 1 && PCV.micro.justifiable(str);
      let breaks = lines;
      if (just) {
        const nbsp = (a, e) => { let w = 0; for (let i = a; i < e; i++) if (cps[i] === '\u00a0') w += this.runWidth(fonts[i], cps[i], styleOf(i).size, styleOf(i).tracking); return w; };
        const kp = PCV.micro.totalFit(info.map(({ a, b, e, wCore, wAll }) => ({ w: wCore, sw: wAll - wCore, fs: nbsp(a, e), pl: e > a ? pAt(a, 'l') : 0, pr: e > a ? pAt(e - 1, 'r') : 0, flagged: e === b && e > a && /[-\u2010\u2011\u2013\u2014]/.test(cps[e - 1]) })), width);
        if (kp && kp.length <= lines.length) breaks = kp.map((j, k) => [info[k ? kp[k - 1] + 1 : 0].a, info[j].b]);
      }
      const out = breaks.map(([a, b], li) => {
        while (b > a && RE_SPACE.test(cps[b - 1])) b--;
        const runs = []; let i = a;
        while (i < b) {
          let j = i + 1; while (j < b && levels[j] === levels[i] && meta[j] === meta[i] && fonts[j] === fonts[i]) j++;
          const st = styleOf(i);
          const text = cps.slice(i, j).join('');
          const sh = this.shape(fonts[i], text, levels[i] % 2 === 1);
          runs.push({ text, font: fonts[i], size: st.size, color: st.color, tracking: st.tracking || 0, link: st.link, fake: BOLD.has(st.face) && this.fakeBold.has(fonts[i]), level: levels[i], shaped: sh, width: (sh.adv * st.size) / sh.upm + (st.tracking || 0) * sh.glyphs.length });
          i = j;
        }
        const maxSize = Math.max(...runs.map((r) => r.size), 0) || Math.max(...spans.map((s) => s.size));
        let ratio = null;
        if (just && b > a) { // expansion (Tz) and interword stretch, as pdfTeX: lines end flush at the measure + protrusion
          let S = 0, n = 0;
          for (const r of runs) { r.nsp = 0; for (const ch of r.text) if (RE_STRETCH_SPACE.test(ch)) { r.nsp++; S += this.runWidth(r.font, ch, r.size, r.tracking); } n += r.nsp; }
          const W = runs.reduce((s, r) => s + r.width, 0);
          const set = PCV.micro.setLine(W, S, n, width + pAt(a, 'l') + pAt(b - 1, 'r'), li === breaks.length - 1);
          ratio = set.r;
          if (set.expand !== 1 || set.space) for (const r of runs) { r.expand = set.expand; r.spaceExtra = set.space; r.width = r.width * set.expand + set.space * r.nsp; }
        }
        const vis = reorderRuns(runs), ed = PCV.micro.edges(vis);
        // The characters at the line's visual edges hang into the margins (right-to-left runs mirror the tables).
        const edge = (e) => (e && protrude ? this.protrudeAt(e.ch, e.run.font, e.run.size, e.side) : 0);
        return { runs: vis, width: runs.reduce((s, r) => s + r.width, 0), size: maxSize, height: maxSize * lead, protL: edge(ed.left), protR: edge(ed.right), ratio };
      });
      return { lines: out, height: out.reduce((s, l) => s + l.height, 0) };
    }

    /** Draw one laid-out line. top = y of line box top; box = {x0, x1}; align 'start'|'end'|'center'; dir = page direction.
     *  Protruding characters hang outside the box (line.protL / line.protR). */
    drawLine(page, line, top, box, align, dir) {
      const baseline = top - (line.height - line.size) / 2 - line.size * 0.8;
      const atRight = (align === 'end') !== (dir === 'rtl'), pl = line.protL || 0, pr = line.protR || 0;
      let x = align === 'center' ? (box.x0 + box.x1 - line.width + pr - pl) / 2 : atRight ? box.x1 - line.width + pr : box.x0 - pl;
      for (const r of line.runs) { this.drawRun(page, r, x, baseline); x += r.width; }
      this.inkBottom = Math.min(this.inkBottom, baseline - line.size * 0.22); // lowest descender drawn (for layouts)
      return baseline;
    }
    drawRun(page, r, x, y) {
      const { PDFHexString, PDFOperator, PDFOperatorNames: Op, beginText, endText, setFontAndSize, setTextMatrix, setCharacterSpacing, pushGraphicsState, popGraphicsState, setFillingRgbColor, showText, PDFName, PDFString } = PDFLib;
      const { glyphs, positions, upm } = r.shaped, scale = r.size / upm, ex = r.expand || 1, sx = r.spaceExtra || 0;
      const c = r.color || [0, 0, 0];
      // Left-to-right runs whose glyph order differs from character order (Indic pre-base vowel signs, etc.) or
      // that carry individually positioned marks (Thai, Devanagari…)
      // get ActualText so copy/paste yields logical text. RTL runs are reordered by viewers from ToUnicode.
      const glyphText = glyphs.map((g) => String.fromCodePoint(...(g.codePoints || []))).join('');
      const actual = r.level % 2 === 0 && (glyphText !== r.text || positions.some((p) => p.xOffset || p.yOffset));
      const ops = [pushGraphicsState()];
      if (actual) ops.push(PDFOperator.of(Op.BeginMarkedContentSequence, [PDFName.of('Span'), this.doc.context.obj({ ActualText: PDFHexString.fromText(r.text) })]));
      ops.push(setFillingRgbColor(c[0], c[1], c[2]));
      // Synthetic bold for scripts whose font has no bold weight: fill + stroke the outlines.
      if (r.fake) ops.push(PDFLib.setStrokingRgbColor(c[0], c[1], c[2]), PDFLib.setLineWidth(r.size * 0.035));
      ops.push(beginText());
      if (r.fake) ops.push(PDFLib.setTextRenderingMode(PDFLib.TextRenderingMode.FillAndOutline));
      if (r.tracking) ops.push(setCharacterSpacing(r.tracking));
      if (ex !== 1) ops.push(PDFLib.setCharacterSqueeze(Math.round(ex * 1e4) / 100)); // font expansion: Tz, the glyphs stay text
      ops.push(setTextMatrix(1, 0, 0, 1, x, y));
      let pen = x, arr = [], cur = null;
      const flush = () => { if (arr.length) { ops.push(PDFOperator.of(Op.ShowTextAdjusted, [this.doc.context.obj(arr)])); arr = []; } };
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i], p = positions[i];
        if (!g.id) { this.missing = true; pen += (p.xAdvance * scale + r.tracking) * ex; flush(); ops.push(setTextMatrix(1, 0, 0, 1, pen, y)); continue; } // PDF/A forbids drawing .notdef
        const font = this.instanceFor(r.font, g);
        if (font !== cur) { flush(); page.setFont(font); ops.push(setFontAndSize(page.fontKey, r.size)); cur = font; }
        const hex = this.encode(font, g);
        if (p.xOffset || p.yOffset) {
          flush();
          ops.push(setTextMatrix(1, 0, 0, 1, pen + p.xOffset * scale * ex, y + p.yOffset * scale), showText(hex));
          pen += (p.xAdvance * scale + r.tracking) * ex;
          ops.push(setTextMatrix(1, 0, 0, 1, pen, y));
          continue;
        }
        arr.push(hex);
        const stretch = sx && RE_STRETCH_SPACE.test(String.fromCodePoint(...(g.codePoints || [0]))) ? sx : 0; // justified: wider space
        const adj = ((g.advanceWidth - p.xAdvance) * 1000) / upm - (stretch * 1000) / (r.size * ex);
        if (Math.abs(adj) > 0.01) arr.push(Math.round(adj * 100) / 100);
        pen += (p.xAdvance * scale + r.tracking) * ex + stretch;
      }
      flush();
      ops.push(endText()); if (actual) ops.push(PDFOperator.of(Op.EndMarkedContent)); ops.push(popGraphicsState());
      page.pushOperators(...ops);
      if (r.link) {
        const ctx = this.doc.context;
        const annot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, y - r.size * 0.22, x + r.width, y + r.size * 0.82], F: 4, Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(asciiURI(r.link)) } })); // F 4 = print (PDF/A)
        page.node.addAnnot(annot);
      }
    }
    /** A PDF font maps each glyph to ONE text string (ToUnicode). When a glyph must stand for different characters
     *  (shared Arabic skeletons, for instance), use another embedded instance of the same font for that occurrence. */
    instanceFor(font, glyph) {
      let list = this.instances.get(font);
      if (!list) { list = [{ font, cps: new Map() }]; this.instances.set(font, list); }
      const want = String(glyph.codePoints || []);
      let inst = list.find((i) => { const v = i.cps.get(glyph.id); return v === undefined || v === want; });
      if (!inst) {
        const emb = new PDFLib.CustomFontSubsetEmbedder(font.embedder.font, font.embedder.fontData);
        const f = PDFLib.PDFFont.of(this.doc.context.nextRef(), this.doc, emb);
        this.doc.fonts.push(f);
        inst = { font: padGlyphs(f), cps: new Map() };
        list.push(inst);
      }
      inst.cps.set(glyph.id, want);
      return inst.font;
    }
    encode(font, glyph) {
      const e = font.embedder; let id = glyph.id;
      if (e.subset) { id = e.subset.includeGlyph(glyph); if (!e.glyphs[id - 1]) e.glyphs[id - 1] = glyph; e.glyphIdMap.set(glyph.id, id); e.glyphCache.invalidate(); }
      return PDFLib.PDFHexString.of(id.toString(16).padStart(4, '0'));
    }
  }

  /** For tests: a Typesetter with the built-in faces only (Latin, Greek, Cyrillic; no downloads). */
  api._typesetter = async (locale = 'en') => {
    const doc = await PDFLib.PDFDocument.create(); doc.registerFontkit(window.fontkit);
    const faces = {}; for (const k of Object.keys(BASE_FACES)) faces[k] = await embed(doc, getBaseBytes()[k]);
    return new Typesetter(doc, faces, [], locale);
  };

  /* ---------------- Document layout ---------------- */
  const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || '') || [0, '1f5f6b']; const n = parseInt(m[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const INK = [0.11, 0.12, 0.14], MUTED = [0.38, 0.40, 0.45], RULE = [0.83, 0.84, 0.87];
  const PAPER = { A4: [595.28, 841.89], Letter: [612, 792] };
  const href = (u) => (!u ? null : /^(https?:|mailto:|tel:)/i.test(u) ? u : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(u) ? 'https://' + u : null);
  /* sRGB IEC61966-2.1 ICC v2 profile (CC0, generated by tools/make-srgb-icc.py) for the PDF/A output intent. */
  const SRGB_ICC = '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';
  /** URI actions must be 7-bit ASCII: punycode hosts, percent-encode the rest. */
  const asciiURI = (u) => { try { return new URL(u).href; } catch (e) { return encodeURI(u); } };
  const bare = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/^mailto:/, '').replace(/\/$/, '');

  function collectText(v, out = []) {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => collectText(x, out));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => collectText(x, out));
    return out;
  }

  async function loadImage(src) {
    if (!src) return null;
    let bytes;
    if (src.startsWith('data:')) bytes = U.b64ToBytes(src.split(',')[1] || '');
    else bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50, isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (isPng || isJpg) return { bytes, type: isPng ? 'png' : 'jpg' };
    // anything else (webp, gif, svg…): rasterise through a canvas
    const blob = new Blob([bytes]); const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const cv = document.createElement('canvas'); cv.width = img.naturalWidth || 400; cv.height = img.naturalHeight || 400;
      cv.getContext('2d').drawImage(img, 0, 0);
      return { bytes: U.b64ToBytes(cv.toDataURL('image/jpeg', 0.92).split(',')[1]), type: 'jpg' };
    } finally { URL.revokeObjectURL(url); }
  }

  /** fontkit's TrueType subsetter copies glyph records without padding them; once the subset is small enough
   *  for a short 'loca' table (offsets stored ÷2), glyphs starting at odd offsets are read misaligned and
   *  vanish. Pad every glyph record to 4 bytes (as the OpenType spec recommends). */
  function padGlyphs(font) {
    const sub = font.embedder && font.embedder.subset;
    if (!sub) return font;
    const proto = Object.getPrototypeOf(sub);
    if (proto.__pcvPad || typeof proto._addGlyph !== 'function') return font;
    const orig = proto._addGlyph;
    proto._addGlyph = function (gid) {
      const r = orig.call(this, gid);
      const i = this.glyf.length - 1, buf = this.glyf[i], pad = (4 - (buf.length % 4)) % 4;
      if (pad) { const C = buf.constructor; const nb = C.alloc ? C.alloc(buf.length + pad) : new Uint8Array(buf.length + pad); nb.set(buf); this.glyf[i] = nb; this.offset += pad; }
      return r;
    };
    proto.__pcvPad = true;
    return font;
  }
  /** fontkit caches one Glyph object per glyph id, carrying the code points of its first use. Shaped text reuses
   *  glyphs across characters (e.g. Arabic letters drawn as a shared dotless skeleton + dot marks), so give each
   *  occurrence its own code points; the ToUnicode map is then built from the right characters. */
  function freshCodePoints(fk) {
    if (fk.__pcvCps) return;
    const get = fk.getGlyph.bind(fk);
    fk.getGlyph = (id, cps) => {
      const g = get(id, cps);
      return cps && String(g.codePoints) !== String(cps) ? Object.create(g, { codePoints: { value: cps } }) : g;
    };
    fk.__pcvCps = true;
  }
  const embed = async (doc, bytes) => { const f = padGlyphs(await doc.embedFont(bytes, { subset: true })); freshCodePoints(f.embedder.font); return f; };

  /** opts.compress: 'max' (exports: Zopfli), 'fast' (preview: the browser's native zlib, in parallel), or default.
   * opts.data: the model whose files are embedded, when `model` carries the internal ids of the app (PCV.cvs.materialize
   * with { ids: true }: then warnings name entries by id; ids are never embedded or printed).
   * → { bytes, pages, warnings, typesetWarnings }: warnings = { message, path? }, all of them; typesetWarnings = those only
   * typesetting finds (page counts, overflow, fonts, a photo that cannot be loaded), without the layout's data checks. */
  async function build(model, opts = {}) {
    if (opts.compress !== 'fast' || !window.CompressionStream) return buildDoc(model, opts);
    // Fast mode: pdf-lib's JavaScript deflate is bypassed while building; native zlib compresses before saving.
    const C = PDFLib.PDFContext.prototype, flate = C.flateStream;
    C.flateStream = function (contents, dict) { return this.stream(typeof contents === 'string' ? U.enc(contents) : contents, dict || {}); };
    try { return await buildDoc(model, opts); } finally { C.flateStream = flate; }
  }
  async function buildDoc(model, opts = {}) {
    const { PDFDocument, AFRelationship, PDFName, PDFString, ReadingDirection } = PDFLib;
    const m = U.clean(withoutEmpty(model));
    const s = M.settings(model), L = PCV.i18n.labels(model), locale = s.locale || 'en', dir = M.direction(model);
    const layout = PCV.layouts[opts.layout || s.layout || 'default'] || PCV.layouts.default;
    const fontLocale = (layout.fontLocale && layout.fontLocale(model)) || locale;
    const b = m.basics || {};
    const warnings = [];
    const doc = await PDFDocument.create();
    doc.registerFontkit(window.fontkit);

    const bb = getBaseBytes();
    const faces = {};
    for (const k of Object.keys(BASE_FACES)) faces[k] = await embed(doc, bb[k]);

    // Fonts for characters the built-in faces lack (one Noto family per script; synthetic bold where none exists).
    const labelText = Object.values(L).join(' ') + ' ' + ((layout.texts && layout.texts(model)) || []).join(' ');
    const fallbacks = [];
    for (const c of await resolveFallbacks(missingChars(collectText(m).concat(labelText)), fontLocale, warnings, { cjkSerif: !!layout.cjkSerif })) {
      const regular = await embed(doc, c.regular);
      const bold = c.bold ? await embed(doc, c.bold) : regular;
      fallbacks.push({ regular, bold, key: c.spec.key, fakeBold: !c.bold });
    }

    const T = new Typesetter(doc, faces, fallbacks, fontLocale);
    const files = opts.attachments === false ? [] : attachmentsFor(opts.data || model);
    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
    // The files are document-level attachments only (EmbeddedFiles + AF). No FileAttachment annotation on the page: viewers
    // list those as attachments too, so every file would show up twice.
    for (const f of files) {
      await doc.attach(U.enc(f.data), f.name, { mimeType: f.mime, description: f.description, creationDate: now, modificationDate: now, afRelationship: f.relationship === 'Source' ? AFRelationship.Source : AFRelationship.Alternative });
    }
    const ctx = {
      PDFLib, doc, T, U, M, m, model, b, s, L, locale, dir, warnings, files, PAPER, INK, MUTED, RULE, hex, href, bare, loadImage,
      trackable: (t) => RE_CASELESS_LATIN.test(t),
      nf: (n) => { try { return new Intl.NumberFormat(locale).format(n); } catch (e) { return String(n); } },
      st: (face, size, color, extra) => Object.assign({ face, size, color }, extra || {}),
      P: (text, style) => [Object.assign({ text }, style)],
      pages: [],
      addPage(size) { const pg = doc.addPage(size); ctx.pages.push(pg); return pg; },
      /** The "machine-readable versions" line: the standards' names as plain text (the files are in the attachments panel). */
      noteLayout(width, style) {
        if (!files.length) return null;
        const spans = [Object.assign({ text: L.embedded + ': ' }, style)];
        files.forEach((f, i) => { if (i) spans.push(Object.assign({ text: '  ·  ' }, style)); spans.push(Object.assign({ text: f.standard.replace(/ /g, '\u00a0') }, style)); });
        return T.layout(spans, width, { dir });
      },
      drawNote(pg, note, top, box) { let yy = top; for (const l of note.lines) { T.drawLine(pg, l, yy, box, 'start', dir); yy -= l.height; } },

      /* ---- Helpers for form-style layouts (js/layouts/*): geometry, ruled boxes, text in boxes, page flow. ---- */
      mm: (v) => (v * 72) / 25.4,
      rgb: (c) => PDFLib.rgb(c[0], c[1], c[2]),
      /** Rectangle; x, y = bottom-left, in points. o: { stroke: colour | false, fill: colour, width, dash: [on, off] } */
      rect(pg, x, y, w, h, o = {}) {
        const stroke = o.stroke === false ? null : o.stroke || INK;
        pg.drawRectangle({ x, y, width: w, height: h, color: o.fill ? ctx.rgb(o.fill) : undefined, borderColor: stroke ? ctx.rgb(stroke) : undefined, borderWidth: stroke ? (o.width == null ? 0.5 : o.width) : 0, borderDashArray: o.dash });
      },
      /** Straight rule. o: { width, color, dash } */
      line(pg, x0, y0, x1, y1, o = {}) { pg.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: o.width == null ? 0.5 : o.width, color: ctx.rgb(o.color || INK), dashArray: o.dash }); },
      /** 'rtl' when the first strong character of the text is right-to-left (free text inside a left-to-right form). */
      textDir: (text) => (firstStrong(Array.from(String(text == null ? '' : text))) === 1 ? 'rtl' : 'ltr'),
      /** 'start' or 'end': where a line laid out by textBox sits in a form whose page direction is pageDir (right-to-left
       *  paragraphs go to the right of a left-to-right form). */
      alignFor: (line, pageDir = 'ltr') => ((line.dir || pageDir) === pageDir ? 'start' : 'end'),
      /** Draw already laid-out lines from `top` down; align 'start' | 'end' | 'center'. Returns the y below the last line. */
      drawLines(pg, lines, top, box, align = 'start', pageDir = 'ltr') {
        let yy = top;
        for (const l of lines) {
          T.drawLine(pg, l, yy, box, align, pageDir);
          yy -= l.height;
        }
        return yy;
      },
      /** Lay out text (a string styled by o.style, or spans) in box { x0, x1, top, bottom? } and draw it. In a string,
       *  each "\n" starts a new line (an empty line leaves a blank line).
       *  o: { style, align: 'start' | 'end' | 'center' | 'auto' (the text's own direction; default), valign: 'top' | 'middle' | 'bottom',
       *       lead, pageDir ('ltr'), maxLines, fit (shrink down to o.minScale, default 0.7, until it fits), draw (false = measure only) }.
       *  Lines that do not fit above box.bottom are not drawn but returned in `rest`, so the layout can continue them elsewhere. */
      textBox(pg, text, box, o = {}) {
        const pageDir = o.pageDir || 'ltr', w = box.x1 - box.x0, minScale = o.minScale || 0.7, lead = o.lead || 1.38;
        const isStr = typeof text === 'string' || typeof text === 'number';
        const base = isStr ? [Object.assign({ text: String(text) }, o.style)] : text || [];
        const lay = (k) => {
          const sc = (sp) => (k === 1 ? sp : Object.assign({}, sp, { size: sp.size * k }));
          // every line records the direction of its paragraph (line.dir), for layouts that align free text by it
          if (!isStr) { const r = T.layout(base.map(sc), w, { dir: pageDir, lead }), d = ctx.textDir(base.map((sp) => sp.text).join('')); r.lines.forEach((l) => (l.dir = d)); return r; }
          const lines = [];
          for (const p of String(text).replace(/\r\n?/g, '\n').split('\n')) {
            const st2 = sc(base[0]), d = ctx.textDir(p);
            if (!p.trim()) lines.push({ runs: [], width: 0, size: st2.size, height: st2.size * lead, dir: d });
            else lines.push(...T.layout([Object.assign({}, st2, { text: p })], w, { dir: pageDir, lead }).lines.map((l) => Object.assign(l, { dir: d })));
          }
          while (lines.length && !lines[lines.length - 1].runs.length) lines.pop();
          return { lines, height: lines.reduce((s2, l) => s2 + l.height, 0) };
        };
        const avail = box.bottom == null ? Infinity : box.top - box.bottom;
        const over = (r) => r.height > avail + 0.01 || (o.maxLines && r.lines.length > o.maxLines);
        let k = 1, res = lay(1);
        if (o.fit) while (over(res) && k > minScale + 1e-6) { k = Math.max(minScale, k - 0.05); res = lay(k); }
        let n = 0, h = 0;
        for (const l of res.lines) { if (n && (h + l.height > avail + 0.01 || (o.maxLines && n >= o.maxLines))) break; h += l.height; n++; }
        const auto = !o.align || o.align === 'auto', alignOf = (l) => (auto ? ctx.alignFor(l, pageDir) : o.align);
        const align = auto ? (ctx.textDir(base.map((sp) => sp.text).join('')) === pageDir ? 'start' : 'end') : o.align;
        const off = avail === Infinity ? 0 : o.valign === 'middle' ? Math.max(0, (avail - h) / 2) : o.valign === 'bottom' ? Math.max(0, avail - h) : 0;
        const shown = res.lines.slice(0, n);
        if (o.draw !== false) { let yy = box.top - off; for (const l of shown) yy = ctx.drawLines(pg, [l], yy, box, alignOf(l), pageDir); }
        return { lines: shown, rest: res.lines.slice(n), height: h, scale: k, align, bottom: box.top - off - h };
      },
      /** Page flow for layouts that run over several pages. o: { size: [w, h], top, bottom (margins in pt), onPage(page, index) }.
       *  Rows are { h, draw(page, top, firstOnPage), keepNext }. rows() keeps a whole section on one page when it fits on a page; otherwise
       *  it breaks between rows, never after a row marked keepNext (a heading, an entry title). */
      flow(o) {
        const [W, H] = o.size;
        const f = {
          page: null, y: 0, top: H - o.top, bottom: o.bottom, width: W, height: H,
          newPage() { f.page = ctx.addPage([W, H]); f.y = f.top; T.inkBottom = Infinity; if (o.onPage) o.onPage(f.page, ctx.pages.length - 1); return f.page; },
          atTop: () => !f.page || f.y >= f.top - 0.01,
          ensure(h) { if (!f.page || (f.y - h < f.bottom - 0.01 && !f.atTop())) f.newPage(); },
          gap(g) { if (!f.atTop()) f.y -= g; },
          rows(rows, opt = {}) {
            if (!f.page) f.newPage();
            const total = rows.reduce((s2, r) => s2 + r.h, 0), full = f.top - f.bottom;
            if (opt.keep !== false && total > f.y - f.bottom && total <= full && !f.atTop()) f.newPage();
            rows.forEach((r, i) => {
              let need = r.h;
              for (let j = i; j < rows.length - 1 && rows[j].keepNext; j++) need += rows[j + 1].h;
              f.ensure(Math.min(need, full));
              r.draw(f.page, f.y, f.atTop()); f.y -= r.h;
            });
          },
          /** Lines → rows (for text that may run over a page break). */
          lineRows: (lines, box, align = 'start', pageDir = 'ltr') => lines.map((l) => ({ h: l.height, draw: (pg, top) => ctx.drawLines(pg, [l], top, box, align, pageDir) })),
          /** The embedded-standards note at the bottom of the last page (its last line ends at `bottomY`); new page if no room. */
          note(box, style, bottomY, gap = 10) {
            const n = ctx.noteLayout(box.x1 - box.x0, style);
            if (!n) return;
            if (!f.page || Math.min(f.y, T.inkBottom) - gap - n.height < bottomY) f.newPage();
            ctx.drawNote(f.page, n, bottomY + n.height, box);
          },
        };
        return f;
      },
    };
    await layout.render(ctx);
    const pages = ctx.pages, nameText = M.displayName(b);

    if (T.missing) warnings.push('Some characters have no glyph in any available font and were left out of the PDF. Install a font that covers them on this device (in a browser that can use local fonts, the app then asks to read it), or write that text in another script.');

    /* Metadata */
    const title = [nameText, b.label].filter(Boolean).join(' — ') || 'Resume';
    doc.setTitle(title, { showInWindowTitleBar: true });
    if (nameText) doc.setAuthor(nameText);
    const subject = b.summary ? b.summary.slice(0, 500) : 'Curriculum vitae';
    const keywords = ['resume', 'CV', 'JSON Resume', 'Europass', 'HR Open', 'hResume', ...(m.skills || []).map((k) => k.name).filter(Boolean)];
    doc.setSubject(subject);
    doc.setKeywords(keywords);
    doc.setCreator(PCV.GENERATOR);
    doc.setProducer(PCV.GENERATOR + ' (pdf-lib, fontkit, Zopfli)');
    if (s.locale) doc.setLanguage(s.locale); // no language set: none stated (/Lang is optional in PDF/A-3u); `locale` ('en') only formats
    doc.setCreationDate(now); doc.setModificationDate(now);
    if (dir === 'rtl') doc.catalog.getOrCreateViewerPreferences().setReadingDirection(ReadingDirection.R2L);
    addXMP(doc, { title, author: nameText, description: subject, locale: s.locale, date: now, keywords, keywordText: keywords.join(' ') });
    /* PDF/A-3u: sRGB output intent, document ID (the XMP above declares pdfaid part 3, conformance U). */
    const dc = doc.context;
    const icc = dc.register(dc.flateStream(U.b64ToBytes(SRGB_ICC), { N: 3 }));
    doc.catalog.set(PDFName.of('OutputIntents'), dc.obj([dc.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'), RegistryName: PDFString.of('http://www.color.org'), Info: PDFString.of('sRGB IEC61966-2.1'), DestOutputProfile: icc })]));
    const idHex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('');
    dc.trailerInfo.ID = dc.obj([PDFLib.PDFHexString.of(idHex), PDFLib.PDFHexString.of(idHex)]);
    let bytes;
    if (opts.compress === 'max' && window.zopfli && window.DecompressionStream) {
      await window.zopfli.ready;
      await compressMax(doc);
      bytes = await saveMax(doc);
    } else {
      if (opts.compress === 'fast' && window.CompressionStream) await compressFast(doc);
      bytes = await doc.save({ useObjectStreams: true });
    }
    // warnings: { message, path? } (see PCV.model.entryPath); the engine's own are about no single field
    const typesetWarnings = warnings.map((w) => (typeof w === 'string' ? { message: w } : w));
    const checks = layout.warnings ? layout.warnings(model) : [];
    return { bytes, warnings: typesetWarnings.concat(checks), typesetWarnings, pages: pages.length };
  }

  /* ---------------- Maximum standard compression ----------------
   * Every Flate stream is (re-)encoded with Zopfli: output is ordinary zlib/Deflate that every PDF reader decodes,
   * typically 4–5 % smaller than zlib level 9. Used for exports; the live preview keeps pdf-lib's faster default. */
  const zmax = (bytes) => window.zopfli.zlibSync(bytes, bytes.length > 400000 ? 5 : 15);
  async function inflate(bytes) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  }
  async function compressMax(doc) {
    const { PDFContentStream, PDFRawStream, PDFName } = PDFLib;
    const FILTER = PDFName.of('Filter'), FLATE = PDFName.of('FlateDecode');
    await doc.flush(); // font subsets and attachments become streams here
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      let data = null, current = Infinity;
      if (obj instanceof PDFContentStream) data = obj.getUnencodedContents();
      else if (obj instanceof PDFRawStream) {
        if (obj.dict.get(PDFName.of('Type')) === PDFName.of('Metadata')) continue; // XMP stays plain text
        const f = obj.dict.get(FILTER); current = obj.contents.length;
        if (f === FLATE && !obj.dict.has(PDFName.of('DecodeParms'))) data = await inflate(obj.contents);
        else if (!f) data = obj.contents;
      }
      if (!data || !data.length) continue;
      const z = zmax(data);
      if (z.length >= current) continue;
      const dict = obj.dict.clone(doc.context);
      dict.set(FILTER, FLATE);
      doc.context.assign(ref, PDFRawStream.of(dict, z));
    }
  }
  const nativeDeflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  async function compressFast(doc) {
    const { PDFContentStream, PDFRawStream, PDFName } = PDFLib;
    const FILTER = PDFName.of('Filter'), FLATE = PDFName.of('FlateDecode');
    await doc.flush();
    const jobs = [];
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      let data = null;
      if (obj instanceof PDFContentStream) data = obj.getUnencodedContents();
      else if (obj instanceof PDFRawStream && !obj.dict.get(FILTER) && obj.dict.get(PDFName.of('Type')) !== PDFName.of('Metadata')) data = obj.contents;
      if (!data || data.length < 512) continue;
      jobs.push(nativeDeflate(data).then((z) => {
        if (z.length >= data.length) return;
        const dict = obj.dict.clone(doc.context); dict.set(FILTER, FLATE);
        doc.context.assign(ref, PDFRawStream.of(dict, z));
      }));
    }
    await Promise.all(jobs);
  }
  /** Object streams and the cross-reference stream are built inside save(): swap their encoder while saving. */
  async function saveMax(doc) {
    const { PDFObjectStream, PDFCrossRefStream, Cache } = PDFLib;
    const os = PDFObjectStream.withContextAndObjects, xs = PDFCrossRefStream.create;
    const patch = (st) => { if (st.encode) st.contentsCache = Cache.populatedBy(() => zmax(st.getUnencodedContents())); return st; };
    PDFObjectStream.withContextAndObjects = function () { return patch(os.apply(this, arguments)); };
    PDFCrossRefStream.create = function () { return patch(xs.apply(this, arguments)); };
    try { return await doc.save({ useObjectStreams: true }); }
    finally { PDFObjectStream.withContextAndObjects = os; PDFCrossRefStream.create = xs; }
  }

  /** Embedded copies are minified (the downloadable files stay readable): JSON re-serialised without spaces; XML and
   *  HTML lose only indentation between tags (text content, including Europass's escaped rich text, is untouched). */
  function minify(mime, text) {
    if (/json/.test(mime)) { try { return JSON.stringify(JSON.parse(text)); } catch (e) { return text; } }
    if (/html/.test(mime)) text = text.replace(/(<script type="application\/(?:ld\+)?json"[^>]*>)([\s\S]*?)(<\/script>)/g, (all, a, json, b) => { try { return a + JSON.stringify(JSON.parse(json)).replace(/</g, '\\u003c') + b; } catch (e) { return all; } });
    if (/xml|html/.test(mime)) return text.replace(/>\s*\n\s*</g, '><').replace(/^\s+|\s+$/g, '');
    return text;
  }
  function attachmentsFor(model) {
    const F = PCV.formats;
    return [
      ['jsonresume', 'JSON Resume', 'JSON Resume 1.0.0'],
      ['europass', 'Europass', 'Europass CV (XML)'],
      ['hropen', 'HR Open', 'HR Open Standards 4.3 candidate (JSON)'],
      ['jsonld', 'schema.org', 'schema.org Person (JSON-LD)'],
      ['hresume', 'hResume', 'hResume (HTML with microformats)'],
    ].map(([id, standard, description]) => ({ id, name: F[id].pdfName || F[id].filename, standard, mime: F[id].mime, description, relationship: id === 'jsonresume' ? 'Source' : 'Alternative', data: minify(F[id].mime, F[id].export(model)) }));
  }

  function addXMP(doc, { title, author, description, locale, date, keywords, keywordText }) {
    const x = U.xmlText, iso = date.toISOString().replace(/\.\d+Z$/, 'Z');
    const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <dc:format>application/pdf</dc:format>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${x(title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${x(author)}</rdf:li></rdf:Seq></dc:creator>
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${x(description)}</rdf:li></rdf:Alt></dc:description>
${locale ? `   <dc:language><rdf:Bag><rdf:li>${x(locale)}</rdf:li></rdf:Bag></dc:language>\n` : ''}   <dc:subject><rdf:Bag>${keywords.map((k) => `<rdf:li>${x(k)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>
   <xmp:CreateDate>${iso}</xmp:CreateDate>
   <xmp:ModifyDate>${iso}</xmp:ModifyDate>
   <xmp:CreatorTool>${x(PCV.GENERATOR)}</xmp:CreatorTool>
   <pdf:Producer>${x(PCV.GENERATOR + ' (pdf-lib, fontkit, Zopfli)')}</pdf:Producer>
   <pdf:Keywords>${x(keywordText)}</pdf:Keywords>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>3</pdfaid:part>
   <pdfaid:conformance>U</pdfaid:conformance>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
    const stream = doc.context.stream(U.enc(xmp), { Type: 'Metadata', Subtype: 'XML' });
    doc.catalog.set(PDFLib.PDFName.of('Metadata'), doc.context.register(stream));
  }

  /** Read embedded files from any PDF (ours, or e.g. a Europass PDF that carries its XML). */
  async function extract(bytes) {
    const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } = PDFLib;
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const out = [];
    const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    const ef = names && names.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
    const walk = (node) => {
      if (!node) return;
      const arr = node.lookupMaybe(PDFName.of('Names'), PDFArray);
      if (arr) for (let i = 0; i + 1 < arr.size(); i += 2) {
        const spec = arr.lookup(i + 1, PDFDict);
        const nm = spec.lookup(PDFName.of('UF')) || spec.lookup(PDFName.of('F')) || arr.lookup(i);
        const efd = spec.lookupMaybe(PDFName.of('EF'), PDFDict);
        const st = efd && (efd.lookup(PDFName.of('UF')) || efd.lookup(PDFName.of('F')));
        if (st instanceof PDFRawStream) out.push({ name: nm.decodeText ? nm.decodeText() : String(nm), data: decodePDFRawStream(st).decode() });
      }
      const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
      if (kids) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i, PDFDict));
    };
    walk(ef);
    return out;
  }

  Object.assign(api, { build, extract, attachmentsFor, prefetch, specsFor, mirrors, mirrorPath, _bidiLevels: bidiLevels, _reorderRuns: reorderRuns });
  PCV.pdf = api;
})();
