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
 *  - Microtypography after LaTeX's microtype (js/microtype.js): character protrusion at both margins. */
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
  /** A line ending in a letter of a script written without spaces (a break inside a word there is ordinary). */
  const RE_UNSPACED_END = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}ー]$/u;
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

  /** The text a glyph stands for in the PDF (its ToUnicode entry). No-break spaces (NBSP, figure space, narrow NBSP)
   *  keep words together on the page; in the text they are a plain space, so that text extraction (and the dumbest
   *  résumé parser) sees words separated by real spaces. A glyph that stands for no character (a mark the font adds,
   *  such as an Arabic dot) is drawn apart from the text (see drawRun) and maps to a space, which every extractor treats
   *  as no text at all (an empty entry would read as a stray control character in some, a visible character would be
   *  placed where the dot is in others). */
  const NB_SPACES = new Set([0xA0, 0x2007, 0x202F]), NO_TEXT = 0x20;
  const plainSpace = (g) => {
    const cps = g.codePoints || [];
    if (!cps.length) return Object.create(g, { codePoints: { value: [NO_TEXT] } });
    return cps.some((c) => NB_SPACES.has(c)) ? Object.create(g, { codePoints: { value: cps.map((c) => (NB_SPACES.has(c) ? 0x20 : c)) } }) : g;
  };
  const noText = (g) => !(g.codePoints || []).length;
  const isWordSpace = (g) => (g.codePoints || []).length === 1 && (g.codePoints[0] === 0x20 || NB_SPACES.has(g.codePoints[0]));
  const SPACE_GAP = 0.2005; // em: the narrowest word space written (see drawRun)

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
      spans = spans.flatMap(U.linkSpans); // a style's `links` (U.telStyle): the phone numbers in the text become links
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
      // soft: after a hyphen inside a word ("help-desk", "IT-Projektleiter"): used only when the word does not fit on a
      // line, as pdftotext's default mode takes a hyphen that ends a line for a hyphenation and drops it ("helpdesk")
      const allow = new Array(cps.length + 1).fill(false), soft = new Array(cps.length + 1).fill(false);
      const str = cps.join(''), u16 = []; let off = 0; cps.forEach((c, i) => { u16[off] = i; off += c.length; });
      const bounds = new Set();
      if (this.wordSeg) for (const seg of this.wordSeg.segment(str)) if (seg.index) bounds.add(u16[seg.index]);
      for (let i = 1; i < cps.length; i++) {
        const p = cps[i - 1], c = cps[i];
        if (RE_BREAK_SPACE.test(p) && !RE_SPACE.test(c)) allow[i] = true;
        else if ((bounds.has(i) || !this.wordSeg) && (RE_NOSPACE.test(p) || RE_NOSPACE.test(c)) && !RE_SPACE.test(c) && !RE_CLOSE.test(c) && !RE_OPEN.test(p)) allow[i] = true;
        else if (/[–—\/]/.test(p) && RE_LETTER.test(c) && i > 1 && RE_LETTER.test(cps[i - 2])) allow[i] = true;
        else if (/[-‐]/.test(p) && RE_LETTER.test(c) && i > 1 && RE_LETTER.test(cps[i - 2])) soft[i] = true;
        if (meta[i - 1] === meta[i] && spans[meta[i]].nobreak) allow[i] = soft[i] = false; // a span that must not break inside (no NBSP in the copied text)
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
      const lines = [], cut = new Set(); let cur = null;
      const pushLine = (a, b) => { lines.push([a, b]); };
      for (const { a, b, e, wCore, wAll } of info) {
        if (!cur) {
          if (wCore <= slack(a, e)) { cur = { a, b, w: wAll, wCore }; continue; }
        } else if (cur.w + wCore <= slack(cur.a, e)) { cur.b = b; cur.wCore = cur.w + wCore; cur.w += wAll; continue; }
        else { pushLine(cur.a, cur.b); cur = null; if (wCore <= slack(a, e)) { cur = { a, b, w: wAll, wCore }; continue; } }
        // unit wider than the line: break it after a hyphen inside it (soft), where a piece fits; a piece still wider than
        // the line is split by grapheme (the line is marked: a word is cut there)
        const pieces = []; let ps = a;
        for (let i = a + 1; i < b; i++) if (soft[i]) { pieces.push([ps, i]); ps = i; }
        pieces.push([ps, b]);
        let s = a, acc = 0;
        for (const [pa, pb] of pieces) {
          const pw = measure(pa, pb);
          if (acc + pw <= width) { acc += pw; continue; }
          if (pa > s) { pushLine(s, pa); s = pa; acc = 0; }
          if (pw <= width) { acc = pw; continue; }
          let pos = pa;
          for (const g of graphemes(cps.slice(pa, pb).join(''), this.locale)) {
            const n = Array.from(g).length, gw = measure(pos, pos + n);
            if (acc + gw > width && pos > s) { cut.add(lines.length); pushLine(s, pos); s = pos; acc = 0; }
            acc += gw; pos += n;
          }
        }
        cur = { a: s, b, w: measure(s, b), wCore: measure(s, e) };
      }
      if (cur) pushLine(cur.a, cur.b);
      const out = lines.map(([a, b], li) => {
        const end = b;
        while (b > a && RE_SPACE.test(cps[b - 1])) b--;
        const trail = b < end && RE_BREAK_SPACE.test(cps[b]); // the line broke at a space (drawn, invisible, so the text keeps it)
        const runs = []; let i = a;
        while (i < b) {
          let j = i + 1; while (j < b && levels[j] === levels[i] && meta[j] === meta[i] && fonts[j] === fonts[i]) j++;
          const st = styleOf(i);
          const text = cps.slice(i, j).join('');
          const sh = this.shape(fonts[i], text, levels[i] % 2 === 1);
          runs.push({ text, font: fonts[i], size: st.size, color: st.color, tracking: st.tracking || 0, link: st.link, invisible: st.invisible, fake: BOLD.has(st.face) && this.fakeBold.has(fonts[i]), level: levels[i], shaped: sh, width: (sh.adv * st.size) / sh.upm + (st.tracking || 0) * sh.glyphs.length, order: runs.length });
          i = j;
        }
        const maxSize = Math.max(...runs.map((r) => r.size), 0) || Math.max(...spans.map((s) => s.size));
        const vis = reorderRuns(runs), ed = PCV.micro.edges(vis);
        // The characters at the line's visual edges hang into the margins (right-to-left runs mirror the tables).
        const edge = (e) => (e && protrude ? this.protrudeAt(e.ch, e.run.font, e.run.size, e.side) : 0);
        return { runs: vis, width: runs.reduce((s, r) => s + r.width, 0), size: maxSize, height: maxSize * lead, protL: edge(ed.left), protR: edge(ed.right), trail, rtl: base === 1, cut: cut.has(li) };
      });
      return { lines: out, height: out.reduce((s, l) => s + l.height, 0) };
    }

    /** Draw one laid-out line. top = y of line box top; box = {x0, x1}; align 'start'|'end'|'center'; dir = page direction.
     *  Protruding characters hang outside the box (line.protL / line.protR). */
    drawLine(page, line, top, box, align, dir) {
      const baseline = top - (line.height - line.size) / 2 - line.size * 0.8;
      const atRight = (align === 'end') !== (dir === 'rtl'), pl = line.protL || 0, pr = line.protR || 0;
      let x = align === 'center' ? (box.x0 + box.x1 - line.width + pr - pl) / 2 : atRight ? box.x1 - line.width + pr : box.x0 - pl;
      const xs = line.runs.map((r) => { const at = x; x += r.width; return at; });
      const tg = this.tagger, kids = [];
      const draw = () => {
        line.runs.forEach((r, i) => { if (tg) tg.lastKid = null; this.drawRun(page, r, xs[i], baseline); if (tg && tg.lastKid) kids.push([tg.lastKid, r.order ?? i]); });
        if (tg && kids.some(([, o], i) => i && o < kids[i - 1][1])) tg.reorder(kids);
        // the space the line broke at, at the line's logical end (no ink): extracted text keeps its word break
        const last = line.runs.reduce((a, r) => (!a || (r.order ?? 0) > (a.order ?? 0) ? r : a), null);
        if (line.trail && last) {
          const font = this.covers(last.font, 32) ? last.font : this.faces.serif, sh = this.shape(font, ' ', last.level % 2 === 1), w = (sh.adv * last.size) / sh.upm;
          const left = Math.min(...xs), right = xs.length ? xs[xs.length - 1] + line.runs[xs.length - 1].width : left;
          this.drawRun(page, { text: ' ', font, size: last.size, color: last.color, tracking: 0, level: last.level, shaped: sh, width: w, trail: true }, line.rtl ? left - w : right, baseline);
        }
      };
      if (this.tagger) this.tagger.line(draw); else draw();
      if (line.cut && this.cuts) { // a word of a spaced script cut at this line's end (no hyphen): reported by build
        const t = line.runs.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((r) => r.text).join('').trim();
        if (!RE_UNSPACED_END.test(t)) this.cuts.push(t);
      }
      this.inkBottom = Math.min(this.inkBottom, baseline - line.size * 0.22); // lowest descender drawn (for layouts)
      return baseline;
    }
    drawRun(page, r, x, y) {
      const { PDFHexString, PDFOperator, PDFOperatorNames: Op, beginText, endText, setFontAndSize, setTextMatrix, setCharacterSpacing, pushGraphicsState, popGraphicsState, setFillingRgbColor, showText, PDFName, PDFString } = PDFLib;
      const { glyphs, positions, upm } = r.shaped, scale = r.size / upm;
      const c = r.color || [0, 0, 0];
      // Left-to-right runs whose glyph order differs from character order (Indic pre-base vowel signs, etc.) or
      // that carry individually positioned marks (Thai, Devanagari…)
      // get ActualText so copy/paste yields logical text. RTL runs are reordered by viewers from ToUnicode.
      const glyphText = glyphs.map((g) => String.fromCodePoint(...(g.codePoints || []))).join('');
      const actual = r.level % 2 === 0 && (glyphText !== r.text || positions.some((p) => p.xOffset || p.yOffset));
      // Tagged: the run is marked content of the open element (a Link of its own when it is a link), or an artifact.
      const tg = this.tagger, link = tg && r.link && !tg.artifacts ? tg.link(page, null, r.text) : null;
      if (tg && tg.artifacts && !this.artifactText && this.outlinable(r)) { this.drawOutlines(page, r, x, y); return; }
      const ops = [];
      if (tg) ops.push(tg.begin(page, actual ? r.text : null, link));
      ops.push(pushGraphicsState());
      if (actual && !tg) ops.push(PDFOperator.of(Op.BeginMarkedContentSequence, [PDFName.of('Span'), this.doc.context.obj({ ActualText: PDFHexString.fromText(r.text) })]));
      ops.push(setFillingRgbColor(c[0], c[1], c[2]));
      // Synthetic bold for scripts whose font has no bold weight: fill + stroke the outlines.
      if (r.fake) ops.push(PDFLib.setStrokingRgbColor(c[0], c[1], c[2]), PDFLib.setLineWidth(r.size * 0.035));
      ops.push(beginText());
      if (r.fake) ops.push(PDFLib.setTextRenderingMode(PDFLib.TextRenderingMode.FillAndOutline));
      if (r.invisible) ops.push(PDFLib.setTextRenderingMode(PDFLib.TextRenderingMode.Invisible)); // (text that is read, not seen: see ctx.readingLine)
      // Letter-spaced text: the spacing is part of each glyph's advance in a font instance of its own (see tracked), so
      // text extraction finds the letters touching and reads whole words, where a Tc gap reads as spaces between letters.
      const base = r.tracking ? this.tracked(r.font, r.size, r.tracking) : r.font;
      if (r.tracking && base === r.font) ops.push(setCharacterSpacing(r.tracking));
      const extra = base === r.font ? 0 : base.__track * scale; // advance added to every glyph by the instance (pt)
      ops.push(setTextMatrix(1, 0, 0, 1, x, y));
      let pen = x, arr = [], cur = null;
      const flush = () => { if (arr.length) { ops.push(PDFOperator.of(Op.ShowTextAdjusted, [this.doc.context.obj(arr)])); arr = []; } };
      // one font instance per word where possible: a word split between instances reads as pieces to text extraction
      const inst = this.wordInstances(base, glyphs), marks = [];
      let shift = 0, lastLetter = 0; // (see the word spaces below)
      for (let i = 0; i < glyphs.length; i++) {
        const g = plainSpace(glyphs[i]), p = positions[i];
        if (!g.id) { this.missing = true; pen += p.xAdvance * scale + r.tracking; flush(); ops.push(setTextMatrix(1, 0, 0, 1, pen, y)); continue; } // PDF/A forbids drawing .notdef
        const font = inst[i] || this.instanceFor(base, g);
        if (noText(glyphs[i])) {
          const hex = this.encode(font, g);
          // a glyph that stands for no character (an Arabic dot, a hamza drawn as a mark): drawn after the run, so that
          // the characters of the run stay one unbroken sequence for text extraction; the flow skips it
          marks.push([font, hex, pen + p.xOffset * scale, y + p.yOffset * scale]);
          const skip = -((p.xAdvance * scale + r.tracking) * 1000) / r.size;
          pen += p.xAdvance * scale + r.tracking;
          if (Math.abs(skip) > 0.01) { if (cur) arr.push(Math.round(skip * 100) / 100); else ops.push(setTextMatrix(1, 0, 0, 1, pen, y)); } // (no font set yet: move)
          continue;
        }
        if (font !== cur) { flush(); page.setFont(font); ops.push(setFontAndSize(page.fontKey, r.size)); cur = font; }
        const hex = this.encode(font, g);
        if (p.xOffset || p.yOffset) {
          flush();
          ops.push(setTextMatrix(1, 0, 0, 1, pen + p.xOffset * scale, y + p.yOffset * scale), showText(hex));
          pen += p.xAdvance * scale + r.tracking;
          ops.push(setTextMatrix(1, 0, 0, 1, pen, y));
          continue;
        }
        arr.push(hex);
        // A word space must leave a gap wider than 0.2 em between the words: poppler (pdftotext -raw, 25.x and later)
        // writes a space only then, and Source Sans's space is exactly 0.2 em. So the first letter after such a space
        // is set 0.0005 em (0.005 pt at 10 pt) further on than the last letter before it; the letters after it are back
        // in place. A letter moves by far less than a pixel, and nothing accumulates along the line.
        const gap = isWordSpace(glyphs[i]) ? p.xAdvance / upm + r.tracking / r.size : 1;
        let next = 0; // shift of the next glyph (pt)
        if (gap >= 0.15 && gap < SPACE_GAP && i + 1 < glyphs.length) next = lastLetter + (SPACE_GAP - gap) * r.size;
        if (!isWordSpace(glyphs[i])) lastLetter = shift;
        const adj = (extra ? ((g.advanceWidth * scale + extra - p.xAdvance * scale - r.tracking) * 1000) / r.size : ((g.advanceWidth - p.xAdvance) * 1000) / upm) - ((next - shift) * 1000) / r.size;
        if (Math.abs(adj) > 0.01) arr.push(Math.round(adj * 100) / 100);
        pen += p.xAdvance * scale + r.tracking + next - shift;
        shift = next;
      }
      flush();
      ops.push(endText()); if (actual && !tg) ops.push(PDFOperator.of(Op.EndMarkedContent)); ops.push(popGraphicsState());
      if (tg) ops.push(tg.end());
      if (marks.length) {
        // The marks without characters: no text of their own, so (tagged) an artifact beside the text they dot.
        if (tg) ops.push(tg.artifactOp(this.doc.context));
        ops.push(pushGraphicsState(), setFillingRgbColor(c[0], c[1], c[2]));
        if (r.fake) ops.push(PDFLib.setStrokingRgbColor(c[0], c[1], c[2]), PDFLib.setLineWidth(r.size * 0.035));
        ops.push(beginText());
        if (r.fake) ops.push(PDFLib.setTextRenderingMode(PDFLib.TextRenderingMode.FillAndOutline));
        cur = null;
        for (const [font, hex, mx, my] of marks) {
          if (font !== cur) { page.setFont(font); ops.push(setFontAndSize(page.fontKey, r.size)); cur = font; }
          ops.push(setTextMatrix(1, 0, 0, 1, mx, my), showText(hex));
        }
        ops.push(endText(), popGraphicsState());
        if (tg) ops.push(tg.end());
      }
      page.pushOperators(...ops);
      // (a link drawn inside tag.artifact gets no annotation: PDF/UA wants every link annotation in a Link element, and an
      // artifact has none; running headers and footers are drawn without links)
      if (r.link && !(tg && tg.artifacts)) {
        const ctx = this.doc.context;
        const annot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, y - r.size * 0.22, x + r.width, y + r.size * 0.82], F: 4, Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(asciiURI(r.link)) } })); // F 4 = print (PDF/A)
        page.node.addAnnot(annot);
        if (link) tg.links[tg.links.length - 1].annot = annot;
      }
    }
    /** Text of an artifact (running elements — page numbers, running headers and footers, a table header or label drawn
     *  again on a later page — and form furniture such as the instructions printed in an empty photo box): drawn as the
     *  glyphs' outlines, filled paths where the glyphs would be, so that it looks the same but holds no text. Text
     *  extractors that ignore the tags (pdftotext, PDF.js, pdfminer…) would otherwise read it, on every page, in the
     *  middle of the content; the tags already leave it out. */
    drawOutlines(page, r, x, y) {
      const { PDFOperator, PDFOperatorNames: Op, pushGraphicsState, popGraphicsState, setFillingRgbColor, concatTransformationMatrix } = PDFLib;
      const { glyphs, positions, upm } = r.shaped, scale = r.size / upm, c = r.color || [0, 0, 0];
      const ops = [this.tagger.artifactOp(this.doc.context), pushGraphicsState(), setFillingRgbColor(c[0], c[1], c[2])];
      if (r.fake) ops.push(PDFLib.setStrokingRgbColor(c[0], c[1], c[2]));
      let pen = x;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i], p = positions[i], gx = pen + p.xOffset * scale, gy = y + p.yOffset * scale;
        pen += p.xAdvance * scale + r.tracking;
        if (!g.id) { this.missing = true; continue; } // (as drawRun: never .notdef)
        const path = this.glyphPath(g);
        if (!path.length) continue;
        // in font units, scaled into place; synthetic bold strokes as drawRun's does (its line width in font units)
        ops.push(pushGraphicsState(), concatTransformationMatrix(scale, 0, 0, scale, Math.round(gx * 1000) / 1000, Math.round(gy * 1000) / 1000));
        if (r.fake) ops.push(PDFLib.setLineWidth(Math.round(0.035 * upm)));
        ops.push(...path, r.fake ? PDFLib.fillAndStroke() : PDFLib.fill(), popGraphicsState()); // nonzero winding, as glyphs are filled
      }
      ops.push(popGraphicsState(), PDFOperator.of(Op.EndMarkedContent));
      page.pushOperators(...ops);
    }
    /** Whether every glyph of run r has its ink in an outline. A font with bitmap or colour glyphs (sbix, CBDT, COLR,
     *  SVG) may draw a glyph without one: such a run stays text, still an artifact, rather than vanish. (In any other
     *  font a glyph without an outline has no ink: a space.) */
    outlinable(r) {
      const t = r.font.embedder.font.directory.tables;
      if (!['sbix', 'CBDT', 'COLR', 'SVG '].some((k) => t[k])) return true;
      return r.shaped.glyphs.every((g) => !g.id || (g.path && g.path.commands.length) || (g.codePoints || []).every((c) => /[\s\p{Cf}]/u.test(String.fromCodePoint(c))));
    }
    /** The outline of fontkit glyph g as path operators, in whole font units (half a unit at most off: invisible). */
    glyphPath(g) {
      const { moveTo, lineTo, appendBezierCurve, closePath } = PDFLib, ops = [], n = Math.round;
      let cx = 0, cy = 0, sx = 0, sy = 0;
      for (const { command, args: a } of (g.path && g.path.commands) || []) {
        if (command === 'moveTo') { ops.push(moveTo(n(a[0]), n(a[1]))); cx = sx = a[0]; cy = sy = a[1]; }
        else if (command === 'lineTo') { ops.push(lineTo(n(a[0]), n(a[1]))); cx = a[0]; cy = a[1]; }
        else if (command === 'quadraticCurveTo') { // as the cubic it is
          const [qx, qy, ex, ey] = a;
          ops.push(appendBezierCurve(n(cx + (2 / 3) * (qx - cx)), n(cy + (2 / 3) * (qy - cy)), n(ex + (2 / 3) * (qx - ex)), n(ey + (2 / 3) * (qy - ey)), n(ex), n(ey)));
          cx = ex; cy = ey;
        } else if (command === 'bezierCurveTo') { ops.push(appendBezierCurve(n(a[0]), n(a[1]), n(a[2]), n(a[3]), n(a[4]), n(a[5]))); cx = a[4]; cy = a[5]; }
        else if (command === 'closePath') { ops.push(closePath()); cx = sx; cy = sy; }
      }
      return ops;
    }
    /** Font instances for the glyphs of a run, chosen per word (between spaces): an instance in which every glyph of the
     *  word keeps its own text (see instanceFor), so that no word changes font midway. → array (null: glyph by glyph). */
    wordInstances(font, glyphs) {
      const out = new Array(glyphs.length).fill(null), list = this.instanceList(font);
      const isSpace = (g) => (g.codePoints || []).some((c) => c === 32 || NB_SPACES.has(c));
      for (let a = 0; a < glyphs.length;) {
        let b = a; while (b < glyphs.length && !isSpace(glyphs[b])) b++; // the word is [a, b)
        const want = new Map(); let ok = b - a > 1;
        for (let i = a; ok && i < b; i++) {
          const g = glyphs[i]; if (!g.id) continue;
          const w = String(plainSpace(g).codePoints || []);
          if (want.has(g.id) && want.get(g.id) !== w) ok = false; // one glyph, two texts in one word: glyph by glyph
          want.set(g.id, w);
        }
        if (ok) {
          const inst = list.find((x) => [...want].every(([id, w]) => { const v = x.cps.get(id); return v === undefined || v === w; })) || this.newInstance(font);
          for (const [id, w] of want) inst.cps.set(id, w);
          for (let i = a; i < b; i++) out[i] = inst.font;
          // the space after the word too, when it can (no font change between words)
          const sp = glyphs[b];
          if (sp && sp.id) { const w = String(plainSpace(sp).codePoints || []), v = inst.cps.get(sp.id); if (v === undefined || v === w) { inst.cps.set(sp.id, w); out[b] = inst.font; } }
        }
        a = b + 1;
      }
      return out;
    }
    instanceList(font) { let list = this.instances.get(font); if (!list) { list = [{ font, cps: new Map() }]; this.instances.set(font, list); } return list; }
    newInstance(font) {
      const inst = { font: this.embedCopy(font, font.__track || 0), cps: new Map() };
      this.instanceList(font).push(inst);
      return inst;
    }
    /** Another embedded subset of `font`; with `track` (font units) added to every glyph's advance, in the font program
     *  (hmtx) and in the PDF widths alike, as PDF/A requires them to agree. */
    embedCopy(font, track) {
      const emb = new PDFLib.CustomFontSubsetEmbedder(font.embedder.font, font.embedder.fontData);
      const f = padGlyphs(PDFLib.PDFFont.of(this.doc.context.nextRef(), this.doc, emb));
      this.doc.fonts.push(f);
      if (track) {
        const sub = emb.subset, add = Object.getPrototypeOf(sub)._addGlyph, widths = emb.computeWidths;
        sub._addGlyph = function (gid) { const r = add.call(this, gid); this.hmtx.metrics[this.hmtx.metrics.length - 1].advance += track; return r; };
        emb.computeWidths = function () { return widths.call(this).map((x) => (Array.isArray(x) ? x.map((w) => w + track * this.scale) : x)); };
        f.__track = track;
      }
      return f;
    }
    /** The instance of `font` for text letter-spaced by `tracking` pt at `size` (null-safe: CFF fonts keep Tc). */
    tracked(font, size, tracking) {
      const fk = font.embedder.font, sub = font.embedder.subset;
      if (!sub || !fk.directory.tables.glyf) return font;
      const track = Math.round((tracking * fk.unitsPerEm) / size);
      if (!track) return font;
      const key = font.name + '|' + track;
      if (!this.trackedFonts) this.trackedFonts = new Map();
      if (!this.trackedFonts.has(key)) this.trackedFonts.set(key, this.embedCopy(font, track));
      return this.trackedFonts.get(key);
    }
    /** A PDF font maps each glyph to ONE text string (ToUnicode). When a glyph must stand for different characters
     *  (shared Arabic skeletons, for instance), use another embedded instance of the same font for that occurrence. */
    instanceFor(font, glyph) {
      const want = String(glyph.codePoints || []);
      const inst = this.instanceList(font).find((i) => { const v = i.cps.get(glyph.id); return v === undefined || v === want; }) || this.newInstance(font);
      inst.cps.set(glyph.id, want);
      return inst.font;
    }
    encode(font, glyph) {
      const e = font.embedder; let id = glyph.id;
      if (e.subset) { id = e.subset.includeGlyph(glyph); if (!e.glyphs[id - 1]) e.glyphs[id - 1] = glyph; e.glyphIdMap.set(glyph.id, id); e.glyphCache.invalidate(); }
      return PDFLib.PDFHexString.of(id.toString(16).padStart(4, '0'));
    }
  }

  /* ---------------- Tagged PDF (PDF/UA-1, PDF/A-3a, WTPDF 1.0) ----------------
   * The logical structure is built while the layout draws: a layout opens elements (Sect, H1…H6, P, L/LI/Lbl/LBody,
   * Table/TR/TH/TD, Figure, …) around what it draws, and every text run drawn inside one becomes a marked-content
   * sequence (BDC/EMC with an MCID) owned by it. Whatever else is drawn on a page (rules, frames, shading) and whatever a
   * layout draws inside tag.artifact() (page numbers, running footers, a repeated table header) is an Artifact.
   * Text drawn where no element takes content directly gets a P of its own (one per line), so nothing is ever untagged. */
  const GROUPING = new Set(['Document', 'Part', 'Art', 'Sect', 'Div', 'L', 'LI', 'Table', 'THead', 'TBody', 'TFoot', 'TR', 'TOC', 'TOCI', 'Index', 'NonStruct', 'Private']);
  const KEEP_EMPTY = new Set(['TD', 'TH']); // a table keeps its blank cells (regular rows and columns)
  const DRAWS = ['drawLine', 'drawRectangle', 'drawSquare', 'drawEllipse', 'drawCircle', 'drawSvgPath', 'drawImage'];
  class Tagger {
    constructor() {
      this.root = { type: 'Document', attrs: {}, kids: [], parent: null };
      this.stack = [this.root]; this.artifacts = 0; this.mcids = new Map(); this.links = []; this.figure = null;
    }
    get cur() { return this.stack[this.stack.length - 1]; }
    /** A detached element; it joins the element open when it is first entered (tag.into) or opened. */
    node(type, attrs) { return { type, attrs: Object.assign({}, attrs || {}), kids: [], parent: null }; }
    attach(n) { if (!n.parent) { n.parent = this.cur; this.cur.kids.push(n); } return n; }
    open(type, attrs) { const n = this.attach(this.node(type, attrs)); this.stack.push(n); return n; }
    close(n) { const i = n ? this.stack.lastIndexOf(n) : this.stack.length - 1; if (i > 0) this.stack.length = i; }
    /** Run fn inside a new element of `type` (child of the open one). */
    el(type, attrs, fn) { const n = this.open(type, attrs); try { return fn ? fn(n) : n; } finally { this.close(n); } }
    /** Run fn inside element n (made earlier with node(), e.g. when a layout prepares rows it draws later). */
    into(n, fn) { if (!n) return fn(); this.attach(n); this.stack.push(n); try { return fn(n); } finally { this.close(n); } }
    /** Run fn with everything it draws marked as an artifact (o: { type: 'Pagination' | 'Layout' | …, subtype }). */
    artifact(fn, o) { const prev = this.artKind; this.artifacts++; this.artKind = o || prev; try { return fn(); } finally { this.artifacts--; this.artKind = prev; } }
    /** Element that takes text directly (one per line where the open element only groups others). */
    line(fn) {
      if (this.artifacts || !GROUPING.has(this.cur.type)) return fn();
      return this.el(this.cur.type === 'LI' ? 'LBody' : 'P', null, fn);
    }
    /** Next MCID on `page` for the open element (or for `owner`). */
    content(page, owner) {
      let n = owner || this.cur;
      if (GROUPING.has(n.type)) n = this.attach(this.node(n.type === 'LI' ? 'LBody' : 'P'));
      let list = this.mcids.get(page); if (!list) this.mcids.set(page, list = []);
      const mcid = list.length, kid = { mcid, page, parent: n }; list.push(n); n.kids.push(kid);
      this.lastKid = n.type === 'Link' && n.kids.length === 1 ? n : kid;
      return { mcid, node: n };
    }
    /** Marked-content operators opening a run on `page`: artifact, or real content with an MCID (+ ActualText). */
    begin(page, actualText, owner) {
      const { PDFOperator, PDFOperatorNames: Op, PDFName, PDFHexString } = PDFLib, ctx = page.doc.context;
      if (this.artifacts) return this.artifactOp(ctx);
      const { mcid, node } = this.content(page, owner);
      const props = { MCID: mcid };
      if (actualText) props.ActualText = PDFHexString.fromText(actualText);
      return PDFOperator.of(Op.BeginMarkedContentSequence, [PDFName.of(/^H\d$|^(P|Span|Lbl|LBody|TD|TH|Link|Figure|Caption|Note|Quote)$/.test(node.type) ? node.type : 'Span'), ctx.obj(props)]);
    }
    artifactOp(ctx) {
      const { PDFOperator, PDFOperatorNames: Op, PDFName } = PDFLib, k = this.artKind;
      if (!k) return PDFOperator.of(Op.BeginMarkedContent, [PDFName.of('Artifact')]);
      return PDFOperator.of(Op.BeginMarkedContentSequence, [PDFName.of('Artifact'), ctx.obj(Object.assign({ Type: k.type || 'Layout' }, k.subtype ? { Subtype: k.subtype } : {}))]);
    }
    end() { return PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.EndMarkedContent); }
    /** The runs of a line are drawn left to right (as PDF readers expect of right-to-left text too); their content
     *  items are put back in reading order in the structure. kids: [[kid, logical index]] in drawing order. */
    reorder(kids) {
      const groups = new Map();
      for (const [k, at] of kids) { const p = k.parent; if (!groups.has(p)) groups.set(p, []); groups.get(p).push([k, at]); }
      for (const [p, list] of groups) {
        const slots = list.map(([k]) => p.kids.indexOf(k)).filter((i) => i >= 0).sort((a, b) => a - b);
        if (slots.length !== list.length) continue;
        list.slice().sort((a, b) => a[1] - b[1]).forEach(([k], i) => { p.kids[slots[i]] = k; });
      }
    }
    /** A link annotation drawn for text of `owner`: it nests in a Link element with that text (PDF/UA 7.18.5). */
    link(page, annot, text) { const n = this.attach(this.node('Link')); this.links.push({ node: n, page, annot, text }); return n; }
    /** Watch a new page: everything pdf-lib draws on it (rules, frames, fills, images) is an artifact unless it is drawn
     *  for a Figure (tag.figure). */
    page(pg) {
      const tg = this;
      for (const k of DRAWS) {
        const orig = pg[k];
        pg[k] = function (...a) {
          const fig = k === 'drawImage' && tg.figure && !tg.artifacts ? tg.figure : null;
          pg.pushOperators(fig ? tg.begin(pg, null, fig) : tg.artifactOp(pg.doc.context));
          try { return orig.apply(this, a); } finally { pg.pushOperators(tg.end()); }
        };
      }
      return pg;
    }
    /** Drop elements without content (a blank table cell stays), then renumber headings so that none skips a level
     *  (PDF/UA-1 7.4.2): the first is H1 and each is at most one level below the one before. */
    normalize() {
      const prune = (n) => { n.kids = n.kids.filter((k) => !k.type || (prune(k), k.kids.length || KEEP_EMPTY.has(k.type))); };
      prune(this.root);
      let prev = 0;
      const walk = (n) => n.kids.forEach((k) => {
        if (!k.type) return;
        const h = /^H([1-6])$/.exec(k.type);
        if (h) { const lv = Math.min(+h[1], prev + 1); k.type = 'H' + lv; prev = lv; }
        walk(k);
      });
      walk(this.root);
      return this.root;
    }
    /** For tests: [type, ...kids] with MCIDs as numbers and link annotations as 'OBJR'. */
    outline(n = this.root) { return [n.type, ...n.kids.map((k) => (k.type ? this.outline(k) : k.annot ? 'OBJR' : k.mcid))]; }
    /** Write the structure tree (StructTreeRoot, ParentTree, MarkInfo, StructParent(s), Tabs) into the document. */
    finalize(doc, pages) {
      const { PDFName, PDFString, PDFHexString, PDFNumber } = PDFLib, c = doc.context;
      this.links.forEach((l) => l.node.kids.push({ annot: l.annot, page: l.page }));
      this.normalize();
      const refs = new Map(), all = [];
      const collect = (n) => { refs.set(n, c.nextRef()); all.push(n); n.kids.forEach((k) => k.type && collect(k)); };
      collect(this.root);
      const rootRef = c.nextRef();
      for (const n of all) {
        const first = n.kids.find((k) => !k.type);
        const pg = first && first.page;
        const K = n.kids.map((k) => {
          if (k.type) return refs.get(k);
          if (k.annot) return c.obj({ Type: 'OBJR', Obj: k.annot, Pg: k.page.ref });
          return k.page === pg ? PDFNumber.of(k.mcid) : c.obj({ Type: 'MCR', Pg: k.page.ref, MCID: k.mcid });
        });
        const d = c.obj({ Type: 'StructElem', S: n.type, P: n.parent ? refs.get(n.parent) : rootRef, K });
        if (pg) d.set(PDFName.of('Pg'), pg.ref);
        const a = n.attrs;
        if (a.lang) d.set(PDFName.of('Lang'), PDFString.of(a.lang));
        if (a.alt) d.set(PDFName.of('Alt'), PDFHexString.fromText(a.alt));
        if (a.actualText) d.set(PDFName.of('ActualText'), PDFHexString.fromText(a.actualText));
        if (a.title) d.set(PDFName.of('T'), PDFHexString.fromText(a.title));
        if (a.A) d.set(PDFName.of('A'), c.obj(a.A));
        c.assign(refs.get(n), d);
      }
      // Parent tree: page i (StructParents i) → its MCIDs' elements; then one key per link annotation (StructParent).
      const nums = [];
      pages.forEach((p, i) => {
        p.node.set(PDFName.of('Tabs'), PDFName.of('S'));
        const list = this.mcids.get(p);
        if (!list) return;
        p.node.set(PDFName.of('StructParents'), PDFNumber.of(i));
        nums.push(PDFNumber.of(i), c.obj(list.map((n) => refs.get(n))));
      });
      let key = pages.length;
      for (const l of this.links) {
        const ad = c.lookup(l.annot);
        ad.set(PDFName.of('StructParent'), PDFNumber.of(key));
        ad.set(PDFName.of('Contents'), PDFHexString.fromText(l.text));
        nums.push(PDFNumber.of(key++), refs.get(l.node));
      }
      c.assign(rootRef, c.obj({ Type: 'StructTreeRoot', K: [refs.get(this.root)], ParentTree: c.obj({ Nums: nums }), ParentTreeNextKey: key }));
      doc.catalog.set(PDFName.of('StructTreeRoot'), rootRef);
      doc.catalog.set(PDFName.of('MarkInfo'), c.obj({ Marked: true }));
    }
  }
  /** Column spans of a ruled table whose rows are given as cell widths: the columns are every cell edge of every row
   *  (so that rows and columns are regular, as PDF/UA asks). → [[colSpan per cell] per row] */
  function tableSpans(rows, eps = 0.5) {
    const edges = [];
    rows.forEach((r) => { let x = 0; r.forEach((w) => { x += w; if (!edges.some((e) => Math.abs(e - x) < eps)) edges.push(x); }); });
    edges.sort((a, b) => a - b);
    const col = (x) => edges.findIndex((e) => Math.abs(e - x) < eps);
    return rows.map((r) => { let x = 0, at = 0; return r.map((w) => { x += w; const to = col(x) + 1, n = to - at; at = to; return n; }); });
  }

  /** For tests: a Typesetter with the built-in faces only (Latin, Greek, Cyrillic; no downloads). */
  api._typesetter = async (locale = 'en', o = {}) => {
    const doc = await PDFLib.PDFDocument.create(); doc.registerFontkit(window.fontkit);
    const faces = {}; for (const k of Object.keys(BASE_FACES)) faces[k] = await embed(doc, getBaseBytes()[k]);
    const T = new Typesetter(doc, faces, [], locale);
    if (o.tagged) T.tagger = new Tagger();
    return T;
  };
  Object.assign(api, { _Tagger: Tagger, _tableSpans: tableSpans, _plainSpace: (cps) => plainSpace({ codePoints: cps }).codePoints });

  /* ---------------- Document layout ---------------- */
  const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || '') || [0, '1f5f6b']; const n = parseInt(m[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const INK = [0.11, 0.12, 0.14], MUTED = [0.38, 0.40, 0.45], RULE = [0.83, 0.84, 0.87];
  const PAPER = { A4: [595.28, 841.89], Letter: [612, 792] };
  const href = (u) => (!u ? null : /^(https?:|mailto:)/i.test(u) ? u : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(u) ? 'https://' + u : null);
  /* sRGB IEC61966-2.1 ICC v2 profile (CC0, generated by tools/make-srgb-icc.py) for the PDF/A output intent. */
  const SRGB_ICC = 'AAAJ8AAAAAACEAAAbW50clJHQiBYWVogB+gAAQABAAAAAAAAYWNzcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJZGVzYwAAAPAAAAB8Y3BydAAAAWwAAAAod3RwdAAAAZQAAAAUclhZWgAAAagAAAAUZ1hZWgAAAbwAAAAUYlhZWgAAAdAAAAAUclRSQwAAAeQAAAgMZ1RSQwAAAeQAAAgMYlRSQwAAAeQAAAgMZGVzYwAAAAAAAAAfc1JHQiBJRUM2MTk2Ni0yLjEgKGNvbXBhY3QgdjIpAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHRleHQAAAAATm8gY29weXJpZ2h0LCB1c2UgZnJlZWx5IChDQzApAABYWVogAAAAAAAA9tYAAQAAAADTLVhZWiAAAAAAAABvowAAOPYAAAORWFlaIAAAAAAAAGKUAAC3hQAAGNxYWVogAAAAAAAAJKEAAA+FAAC21GN1cnYAAAAAAAAEAAAAAAUACgAPABQAGQAeACMAKAAtADIANwA7AEAARQBKAE8AVABZAF4AYwBoAG0AcgB3AHwAgQCGAIsAkACVAJoAnwCkAKkArgCyALcAvADBAMYAywDQANUA2wDgAOUA6wDwAPYA+wEBAQcBDQETARkBHwElASsBMgE4AT4BRQFMAVIBWQFgAWcBbgF1AXwBgwGLAZIBmgGhAakBsQG5AcEByQHRAdkB4QHpAfIB+gIDAgwCFAIdAiYCLwI4AkECSwJUAl0CZwJxAnoChAKOApgCogKsArYCwQLLAtUC4ALrAvUDAAMLAxYDIQMtAzgDQwNPA1oDZgNyA34DigOWA6IDrgO6A8cD0wPgA+wD+QQGBBMEIAQtBDsESARVBGMEcQR+BIwEmgSoBLYExATTBOEE8AT+BQ0FHAUrBToFSQVYBWcFdwWGBZYFpgW1BcUF1QXlBfYGBgYWBicGNwZIBlkGagZ7BowGnQavBsAG0QbjBvUHBwcZBysHPQdPB2EHdAeGB5kHrAe/B9IH5Qf4CAsIHwgyCEYIWghuCIIIlgiqCL4I0gjnCPsJEAklCToJTwlkCXkJjwmkCboJzwnlCfsKEQonCj0KVApqCoEKmAquCsUK3ArzCwsLIgs5C1ELaQuAC5gLsAvIC+EL+QwSDCoMQwxcDHUMjgynDMAM2QzzDQ0NJg1ADVoNdA2ODakNww3eDfgOEw4uDkkOZA5/DpsOtg7SDu4PCQ8lD0EPXg96D5YPsw/PD+wQCRAmEEMQYRB+EJsQuRDXEPURExExEU8RbRGMEaoRyRHoEgcSJhJFEmQShBKjEsMS4xMDEyMTQxNjE4MTpBPFE+UUBhQnFEkUahSLFK0UzhTwFRIVNBVWFXgVmxW9FeAWAxYmFkkWbBaPFrIW1hb6Fx0XQRdlF4kXrhfSF/cYGxhAGGUYihivGNUY+hkgGUUZaxmRGbcZ3RoEGioaURp3Gp4axRrsGxQbOxtjG4obshvaHAIcKhxSHHscoxzMHPUdHh1HHXAdmR3DHeweFh5AHmoelB6+HukfEx8+H2kflB+/H+ogFSBBIGwgmCDEIPAhHCFIIXUhoSHOIfsiJyJVIoIiryLdIwojOCNmI5QjwiPwJB8kTSR8JKsk2iUJJTglaCWXJccl9yYnJlcmhya3JugnGCdJJ3onqyfcKA0oPyhxKKIo1CkGKTgpaymdKdAqAio1KmgqmyrPKwIrNitpK50r0SwFLDksbiyiLNctDC1BLXYtqy3hLhYuTC6CLrcu7i8kL1ovkS/HL/4wNTBsMKQw2zESMUoxgjG6MfIyKjJjMpsy1DMNM0YzfzO4M/E0KzRlNJ402DUTNU01hzXCNf02NzZyNq426TckN2A3nDfXOBQ4UDiMOMg5BTlCOX85vDn5OjY6dDqyOu87LTtrO6o76DwnPGU8pDzjPSI9YT2hPeA+ID5gPqA+4D8hP2E/oj/iQCNAZECmQOdBKUFqQaxB7kIwQnJCtUL3QzpDfUPARANER0SKRM5FEkVVRZpF3kYiRmdGq0bwRzVHe0fASAVIS0iRSNdJHUljSalJ8Eo3Sn1KxEsMS1NLmkviTCpMcky6TQJNSk2TTdxOJU5uTrdPAE9JT5NP3VAnUHFQu1EGUVBRm1HmUjFSfFLHUxNTX1OqU/ZUQlSPVNtVKFV1VcJWD1ZcVqlW91dEV5JX4FgvWH1Yy1kaWWlZuFoHWlZaplr1W0VblVvlXDVchlzWXSddeF3JXhpebF69Xw9fYV+zYAVgV2CqYPxhT2GiYfViSWKcYvBjQ2OXY+tkQGSUZOllPWWSZedmPWaSZuhnPWeTZ+loP2iWaOxpQ2maafFqSGqfavdrT2una/9sV2yvbQhtYG25bhJua27Ebx5veG/RcCtwhnDgcTpxlXHwcktypnMBc11zuHQUdHB0zHUodYV14XY+dpt2+HdWd7N4EXhueMx5KnmJeed6RnqlewR7Y3vCfCF8gXzhfUF9oX4BfmJ+wn8jf4R/5YBHgKiBCoFrgc2CMIKSgvSDV4O6hB2EgITjhUeFq4YOhnKG14c7h5+IBIhpiM6JM4mZif6KZIrKizCLlov8jGOMyo0xjZiN/45mjs6PNo+ekAaQbpDWkT+RqJIRknqS45NNk7aUIJSKlPSVX5XJljSWn5cKl3WX4JhMmLiZJJmQmfyaaJrVm0Kbr5wcnImc951kndKeQJ6unx2fi5/6oGmg2KFHobaiJqKWowajdqPmpFakx6U4pammGqaLpv2nbqfgqFKoxKk3qamqHKqPqwKrdavprFys0K1ErbiuLa6hrxavi7AAsHWw6rFgsdayS7LCszizrrQltJy1E7WKtgG2ebbwt2i34LhZuNG5SrnCuju6tbsuu6e8IbybvRW9j74KvoS+/796v/XAcMDswWfB48JfwtvDWMPUxFHEzsVLxcjGRsbDx0HHv8g9yLzJOsm5yjjKt8s2y7bMNcy1zTXNtc42zrbPN8+40DnQutE80b7SP9LB00TTxtRJ1MvVTtXR1lXW2Ndc1+DYZNjo2WzZ8dp22vvbgNwF3IrdEN2W3hzeot8p36/gNuC94UThzOJT4tvjY+Pr5HPk/OWE5g3mlucf56noMui86Ubp0Opb6uXrcOv77IbtEe2c7ijutO9A78zwWPDl8XLx//KM8xnzp/Q09ML1UPXe9m32+/eK+Bn4qPk4+cf6V/rn+3f8B/yY/Sn9uv5L/tz/bf//';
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
   * opts.attachments: false leaves the machine-readable files out (no attachments, no AF, no end note); the PDF stays
   * PDF/A-3a + PDF/UA-1.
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
    if (opts._artifactText) T.artifactText = true; // (tests: artifacts as text, to compare the outlines with)
    const tg = T.tagger = new Tagger();
    T.cuts = [];
    /* Languages: the document's is the CV's (or "und", undetermined, when none is set: PDF/UA asks that the language of
     * all text be determinable, and RFC 5646 reserves "und" for exactly this case). Text in another language gets its own
     * Lang: built-in headings that fall back to English, and the fixed texts of a national form (layout.lang). */
    const docLang = s.locale || 'und';
    const primary = (t) => String(t || '').split('-')[0].toLowerCase();
    const otherLang = (t) => (t && primary(t) !== primary(docLang) ? t : undefined);
    const labelLang = otherLang(PCV.i18n.labelLang ? PCV.i18n.labelLang(s.locale) : null);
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
      addPage(size) { const pg = tg.page(doc.addPage(size)); ctx.pages.push(pg); return pg; },
      /** Logical structure (see Tagger): el(type, attrs, fn) draws inside a new element; node() + into() for rows drawn
       *  later; rows(node, rows) wraps the rows of a flow; artifact(fn, kind) for decoration and pagination. attrs:
       *  { lang, alt, actualText, A (attribute object, e.g. { O: 'Table', Scope: 'Row' }) }. */
      tag: {
        el: (type, attrs, fn) => tg.el(type, attrs, fn), open: (type, attrs) => tg.open(type, attrs), close: (n) => tg.close(n),
        node: (type, attrs) => tg.node(type, attrs), into: (n, fn) => tg.into(n, fn), artifact: (fn, kind) => tg.artifact(fn, kind),
        pagination: (fn) => tg.artifact(fn, { type: 'Pagination' }),
        rows: (n, rows) => rows.map((r) => Object.assign({}, r, { draw: (pg, top, first) => tg.into(n, () => r.draw(pg, top, first)) })),
        /** Lang for a built-in label (headings, "Page" …) of this CV: set when the labels fall back to another language. */
        label: (key) => (key && (s.headings || {})[key] ? undefined : labelLang),
        /** Lang for the fixed texts of a layout written in one language (a national form): set when the CV's differs. */
        form: () => otherLang(layout.lang),
        spans: tableSpans,
      },
      /** Alternative text of the photo (it shows the person: content, not decoration). */
      photoAlt: (M.displayName(b) ? 'Photo of ' + M.displayName(b) : 'Photo'),
      /** The photo: a Figure with alternative text (PDF/UA 7.3), in English (Lang set when the CV's language differs). */
      figure(pg, image, o, alt) {
        tg.el('Figure', { alt, lang: otherLang('en'), A: { O: 'Layout', Placement: 'Block', BBox: [o.x, o.y, o.x + o.width, o.y + o.height].map((v) => Math.round(v * 100) / 100) } }, (n) => {
          tg.figure = n; try { pg.drawImage(image, o); } finally { tg.figure = null; }
        });
      },
      /** The "machine-readable versions" line: the standards' names as plain text (the files are in the attachments panel). */
      noteLayout(width, style) {
        if (!files.length) return null;
        const spans = [Object.assign({ text: L.embedded + ': ' }, style)];
        files.forEach((f, i) => { if (i) spans.push(Object.assign({ text: '  ·  ' }, style)); spans.push(Object.assign({ text: f.standard.replace(/ /g, '\u00a0') }, style)); });
        return T.layout(spans, width, { dir });
      },
      drawNote(pg, note, top, box) { tg.el('P', { lang: ctx.tag.label('embedded') }, () => { let yy = top; for (const l of note.lines) { T.drawLine(pg, l, yy, box, 'start', dir); yy -= l.height; } }); },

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
       *  A style may carry `links` ([{ text, link }], U.telStyle): where the text holds one, that part is a link.
       *  o: { style, align: 'start' | 'end' | 'center' | 'auto' (the text's own direction; default), valign: 'top' | 'middle' | 'bottom',
       *       lead, pageDir ('ltr'), maxLines, fit (shrink down to o.minScale, default 0.7, until it fits), draw (false = measure only),
       *       blank (pt: the height of a blank line, a paragraph break, instead of a whole empty line; several in a row count as one) }.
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
            if (!p.trim() && o.blank != null) { if (lines.length && lines[lines.length - 1].runs.length) lines.push({ runs: [], width: 0, size: st2.size, height: o.blank * k, dir: d }); }
            else if (!p.trim()) lines.push({ runs: [], width: 0, size: st2.size, height: st2.size * lead, dir: d });
            else lines.push(...T.layout([Object.assign({}, st2, { text: p })], w, { dir: pageDir, lead }).lines.map((l) => Object.assign(l, { dir: d })));
          }
          while (lines.length && !lines[lines.length - 1].runs.length) lines.pop();
          return { lines, height: lines.reduce((s2, l) => s2 + l.height, 0) };
        };
        const avail = box.bottom == null ? Infinity : box.top - box.bottom;
        const over = (r) => r.height > avail + 0.01 || (o.maxLines && r.lines.length > o.maxLines);
        // fitting also sets smaller, down to minScale, text whose line would cut a word of a spaced script in two (an
        // e-mail address in a narrow box): a word cut without a hyphen reads as two words to every extractor
        const cut = (r) => r.lines.some((l) => l.cut && !RE_UNSPACED_END.test(l.runs.map((x) => x.text).join('').trim()));
        let k = 1, res = lay(1);
        if (o.fit) while ((over(res) || cut(res)) && k > minScale + 1e-6) { k = Math.max(minScale, k - 0.05); res = lay(k); }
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
    // a layout that hyphenates (layout.hyphenate): the patterns of the CV's language, loaded first (js/hyphenate.js)
    ctx.hyphenTag = layout.hyphenate && PCV.hyphenation ? await PCV.hyphenation.load(locale) : null;
    await layout.render(ctx);
    const pages = ctx.pages, nameText = M.displayName(b);
    tg.finalize(doc, pages);

    if (T.missing) warnings.push('Some characters have no glyph in any available font and were left out of the PDF. Install a font that covers them on this device (in a browser that can use local fonts, the app then asks to read it), or write that text in another script.');

    /* Metadata */
    const title = [nameText, b.label].filter(Boolean).join(' — ') || 'Resume';
    doc.setTitle(title, { showInWindowTitleBar: true });
    if (nameText) doc.setAuthor(nameText);
    const subject = b.summary ? b.summary.slice(0, 500) : 'Curriculum vitae';
    const keywords = ['resume', 'CV', ...(files.length ? ['JSON Resume', 'Europass', 'HR Open', 'hResume'] : []), ...(m.skills || []).map((k) => k.name).filter(Boolean)];
    doc.setSubject(subject);
    doc.setKeywords(keywords);
    doc.setCreator(PCV.GENERATOR);
    doc.setProducer(PCV.GENERATOR + ' (pdf-lib, fontkit, Zopfli)');
    doc.setLanguage(docLang); // `locale` ('en') only formats; with no language set the PDF says "und" (see docLang)
    doc.setCreationDate(now); doc.setModificationDate(now);
    if (dir === 'rtl') doc.catalog.getOrCreateViewerPreferences().setReadingDirection(ReadingDirection.R2L);
    addXMP(doc, { title, author: nameText, description: subject, locale: s.locale, date: now, keywords, keywordText: keywords.join(' ') });
    /* PDF/A-3a + PDF/UA-1: sRGB output intent, document ID (the XMP above declares pdfaid part 3, conformance A, and
     * pdfuaid part 1); the structure tree is written by tg.finalize. */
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
    return { bytes, warnings: typesetWarnings.concat(checks), typesetWarnings, pages: pages.length, cuts: T.cuts.slice() }; // cuts: lines that end in a word cut in two (too wide for its line)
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
   <pdfaid:conformance>A</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">
   <pdfuaid:part>1</pdfuaid:part>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
   <pdfaExtension:schemas>
    <rdf:Bag>
     <rdf:li rdf:parseType="Resource">
      <pdfaSchema:schema>PDF/UA Universal Accessibility Schema</pdfaSchema:schema>
      <pdfaSchema:namespaceURI>http://www.aiim.org/pdfua/ns/id/</pdfaSchema:namespaceURI>
      <pdfaSchema:prefix>pdfuaid</pdfaSchema:prefix>
      <pdfaSchema:property>
       <rdf:Seq>
        <rdf:li rdf:parseType="Resource">
         <pdfaProperty:name>part</pdfaProperty:name>
         <pdfaProperty:valueType>Integer</pdfaProperty:valueType>
         <pdfaProperty:category>internal</pdfaProperty:category>
         <pdfaProperty:description>Indicates, which part of ISO 14289 standard is followed</pdfaProperty:description>
        </rdf:li>
       </rdf:Seq>
      </pdfaSchema:property>
     </rdf:li>
    </rdf:Bag>
   </pdfaExtension:schemas>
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
