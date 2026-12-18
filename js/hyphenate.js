/* Hyphenation (Liang–Knuth patterns, as TeX uses them): where a word may break, by the patterns of its language
 * (js/vendor/hyphenation/<tag>.js, made by tools/build-hyphenation.mjs from hyph-utf8; licences in each file).
 * PCV.hyphenation.load(locale) → Promise<tag | null>: loads the patterns of a language that has some (the single-file
 * build inlines them as inert text, run here on first use; otherwise the vendored file next to index.html; never a CDN).
 * PCV.hyphenation.points(word, tag) → the indices i (0 < i < word length, in code points) where the word may break
 * before word[i], or null when the language has no patterns (or they are not loaded). */
(function () {
  'use strict';
  const PCV = window.PCV = window.PCV || {};
  const TAGS = ['en-us', 'en-gb', 'de', 'fr', 'es', 'it', 'nl', 'pt'];
  /** The patterns' tag for a BCP 47 locale ("de-AT" → de, "en-GB" → en-gb, "en" → en-us), or null. */
  const tagOf = (locale) => {
    const l = String(locale || '').toLowerCase(), lang = l.split(/[-_]/)[0];
    if (lang === 'en') return /^en[-_](gb|uk|ie|au|nz|za|in)/.test(l) ? 'en-gb' : 'en-us';
    return TAGS.includes(lang) ? lang : null;
  };
  const tries = {};
  const trieOf = (tag) => {
    if (tries[tag]) return tries[tag];
    const d = (PCV.hyphenationData || {})[tag];
    if (!d) return null;
    const root = {};
    for (const p of d.patterns.split(' ')) {
      const letters = [], digits = [0];
      for (const ch of p) { if (/\d/.test(ch)) digits[digits.length - 1] = +ch; else { letters.push(ch); digits.push(0); } }
      let n = root; for (const ch of letters) n = n[ch] = n[ch] || {};
      n[''] = digits;
    }
    const exceptions = new Map(d.exceptions.split(' ').filter(Boolean).map((w) => {
      const pts = []; let i = 0; for (const ch of w) { if (ch === '-') pts.push(i); else i++; } return [w.replace(/-/g, ''), pts];
    }));
    return (tries[tag] = { root, exceptions, left: d.left, right: d.right });
  };
  function points(word, tag) {
    const t = tag && trieOf(tag);
    if (!t) return null;
    const w = Array.from(String(word).toLowerCase()), n = w.length;
    if (t.exceptions.has(w.join(''))) return t.exceptions.get(w.join(''));
    const W = ['.', ...w, '.'], pts = new Array(W.length + 1).fill(0);
    for (let i = 0; i < W.length; i++) {
      let node = t.root;
      for (let j = i; j < W.length && (node = node[W[j]]); j++) {
        const d = node[''];
        if (d) d.forEach((v, k) => { if (v > pts[i + k]) pts[i + k] = v; });
      }
    }
    const out = [];
    for (let j = Math.max(1, t.left); j <= n - Math.max(1, t.right); j++) if (pts[j + 1] % 2) out.push(j); // before w[j]
    return out;
  }
  function load(locale) {
    const tag = tagOf(locale);
    if (!tag) return Promise.resolve(null);
    if ((PCV.hyphenationData || {})[tag]) return Promise.resolve(tag);
    return new Promise((resolve) => {
      const s = document.createElement('script');
      const el = document.getElementById('pcv-hyph-' + tag); // (the single-file build's inlined copy)
      s.src = el ? URL.createObjectURL(new Blob([el.textContent], { type: 'text/javascript' })) : 'js/vendor/hyphenation/' + tag + '.js';
      s.onload = () => resolve((PCV.hyphenationData || {})[tag] ? tag : null);
      s.onerror = () => resolve(null); // (no patterns: the caller falls back to its own rule)
      document.head.appendChild(s);
    });
  }
  PCV.hyphenation = { TAGS, tagOf, load, points };
})();
