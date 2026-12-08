/* Family-name choice for a name as the person writes it. Pure data layer (no DOM). Classic script.
 *
 * A name is never split by guessing: splits() lists every allowed choice and the person picks one (or "No family name").
 * The family name is one run at the start or at the end of the name. When the name contains spaces or name separators
 * (・ · ‧), only those boundaries are offered; otherwise every grapheme boundary (Intl.Segmenter), so a combining mark,
 * a variation selector or an emoji sequence always stays with its letter.
 *
 * A split is { family, given, side: 'start' | 'end', at } — side: where the family name is; at: offset (UTF-16) in the
 * name where the first part ends. In stored choices (CV nameSplit) a split may also be 'none' (no family name: the
 * whole name is the given name) or 'custom' (the stored givenName/familyName are not one of the splits: kept as they
 * are).
 */
(function () {
  'use strict';
  const PCV = window.PCV;

  const SEP = /[\s・·‧]+/gu; // whitespace (incl. U+3000) and the name separators ・ (U+30FB) · (U+00B7) ‧ (U+2027)

  /** Grapheme clusters of `s` as [start, end] offsets. */
  function graphemes(s, locale) {
    const out = [];
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      let seg;
      try { seg = new Intl.Segmenter(locale || undefined, { granularity: 'grapheme' }); }
      catch (e) { seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }); } // a tag Intl cannot read
      for (const g of seg.segment(s)) out.push([g.index, g.index + g.segment.length]);
      return out;
    }
    // no Segmenter: a code point with the marks and joiners that follow it
    for (const m of s.matchAll(/(?:\P{M}|^\p{M})[\p{M}‌‍︀-️\u{E0100}-\u{E01EF}]*/gsu)) out.push([m.index, m.index + m[0].length]);
    return out;
  }

  /** The runs a split may fall between: words when the name has separators, else its grapheme clusters. */
  function runs(name, locale) {
    const words = [];
    let last = 0;
    for (const m of name.matchAll(SEP)) { if (m.index > last) words.push([last, m.index]); last = m.index + m[0].length; }
    if (last < name.length) words.push([last, name.length]);
    if (words.length !== 1) return words;
    const [a, b] = words[0];
    return graphemes(name.slice(a, b), locale).map(([x, y]) => [a + x, a + y]);
  }

  /** Every allowed split of `name` (any BCP 47 `locale` for grapheme rules): per boundary, family at the start, then
   * family at the end. [] when the name cannot be split (empty, one word without separators of one grapheme). */
  function splits(name, locale) {
    const s = typeof name === 'string' ? name : '';
    const r = runs(s, locale), out = [];
    for (let i = 1; i < r.length; i++) {
      const first = s.slice(r[0][0], r[i - 1][1]), second = s.slice(r[i][0], r[r.length - 1][1]);
      out.push({ family: first, given: second, side: 'start', at: r[i - 1][1] });
      out.push({ family: second, given: first, side: 'end', at: r[i - 1][1] });
    }
    return out;
  }

  const isSplit = (x) => !!x && typeof x === 'object' && (x.side === 'start' || x.side === 'end') && typeof x.family === 'string' && typeof x.given === 'string';
  const sameSplit = (a, b) => a.side === b.side && a.family === b.family && a.given === b.given;

  /** { givenName, familyName } of `name` with the chosen split; 'none' → the whole name is the given name. null when
   * there is nothing to apply: no split, 'custom', or a split that is not one of this name's (made for an earlier
   * spelling — never adjusted by guessing). */
  function apply(name, split) {
    const s = typeof name === 'string' ? name.trim() : '';
    if (split === 'none') return { givenName: s, familyName: '' };
    if (!isSplit(split)) return null;
    const o = splits(s).find((x) => sameSplit(x, split));
    return o ? { givenName: o.given, familyName: o.family } : null;
  }

  /** Which choice stored parts correspond to: one of the name's splits, 'none' (given = the whole name, no family name),
   * 'custom' (parts that are not one run at the start or end of the name), or null (no parts stored). */
  function match(name, givenName, familyName) {
    const s = typeof name === 'string' ? name.trim() : '';
    const given = String(givenName == null ? '' : givenName).trim(), family = String(familyName == null ? '' : familyName).trim();
    if (!given && !family) return null;
    if (!family && given === s) return 'none';
    return splits(s).find((o) => o.family === family && o.given === given) || 'custom';
  }

  PCV.names = { splits, apply, match };
})();
