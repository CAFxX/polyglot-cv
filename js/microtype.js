/* Microtypography for the PDF engine (js/pdf.js), after LaTeX's microtype package (R. Schlicht; settings from
 * microtype.cfg, v3.2): character protrusion (margin kerning), font expansion (hz) and a total-fit (Knuth–Plass)
 * line breaker for justified paragraphs that takes both into account. Pure functions on numbers and characters,
 * so they are unit-tested without fonts; js/pdf.js measures the glyphs and draws the result.
 *
 *  - Protrusion: microtype's default tables (amounts in thousandths of the character's own width; left = at a line's
 *    start, right = at its end). Upright: the `default` set with the T1/TU and T2A (Cyrillic) additions; italic: the
 *    `OT1-it`/`T1-it` set (punctuation only, as microtype's generic italic settings). Accented Latin letters inherit
 *    from their base letter (microtype's \DeclareCharacterInheritance for TU). Right-to-left lines are mirrored: the
 *    logical start of the line (visually its right edge) takes the `left` amount. Arabic comma, semicolon, question
 *    mark and full stop take the amounts of their Latin counterparts. CJK: none (see js/pdf.js).
 *  - Expansion: stretch 20, shrink 20 (±2 %), step 1 (0.1 %), all characters alike (microtype's defaults, `selected`
 *    false). Drawn with the PDF's horizontal scaling (Tz), which keeps every glyph and its text intact.
 *  - Line breaking: TeX's algorithm (pretolerance 100, tolerance 200, then an emergency pass; linepenalty 10,
 *    adjdemerits 10000, doublehyphendemerits 10000, exhyphenpenalty 50), interword glue stretch ½ and shrink ⅓ of the
 *    space (TeX's text fonts), plus the expansion's stretch and shrink of the characters (pdfTeX). */
(function () {
  'use strict';
  const PCV = window.PCV || (window.PCV = {});

  /* ---------------- Protrusion tables ---------------- */
  const T = (s) => { const o = {}; for (const part of s.split('|')) { const m = /^(.+)=(-?\d*),(-?\d*)$/u.exec(part.trim()); if (m) for (const ch of m[1].split(' ')) o[ch] = [+m[2] || 0, +m[3] || 0]; } return o; };
  // microtype.cfg `default` (OT1) + `T1-default` (T1, LY1, EU1, EU2, TU)
  const PUNCT = T(`.=,700 | ,=,500 | :=,500 | ;=,300 | !=,100 | ?=,100 | @=50,50 | ~=200,250 | %=50,50 | *=200,200 | +=250,250 |
    (=100, | )=,200 | /=100,200 | -=500,500 | \u2010 \u2011=500,500 | \u2013=200,200 | \u2014=150,150 |
    \u2018=300,400 | \u2019=300,400 | \u201C=300,300 | \u201D=300,300 | \u201A=400,400 | \u201E=400,400 |
    \u2039=400,300 | \u203A=300,400 | \u00AB=200,200 | \u00BB=200,200 | \u00A1=100, | \u00BF=100, |
    {=400,200 | }=200,400 | <=200,100 | >=100,200 | _=100,100 | \\=100,200 |
    \u060C=,500 | \u061B=,300 | \u061F=,100 | \u06D4=,700`);
  const LATIN = T(`A=50,50 | \u00C6=50, | F=,50 | J=50, | K=,50 | L=,50 | T=50,50 | V=50,50 | W=50,50 | X=50,50 | Y=50,50 |
    k=,50 | r=,50 | v=50,50 | w=50,50 | x=50,50 | y=,50 | 1=50,50 | 4=50,50 | 7=50,50`);
  // microtype.cfg `T2A-default`
  const CYRILLIC = T(`\u0410=50,50 | \u0413=,50 | \u041A=,50 | \u0422=50,50 | \u0425=50,50 | \u0423=50,50 |
    \u043A=,50 | \u0433=,50 | \u0445=50,50 | \u0443=50,50`);
  // microtype.cfg `OT1-it` + `T1-it-default`: punctuation only
  const ITALIC = T(`.=,500 | ,=,500 | :=,300 | ;=,300 | &=50,50 | %=100, | *=200,200 | +=150,200 | @=50,50 | ~=150,150 |
    (=200, | )=,200 | /=100,200 | -=300,300 | \u2010 \u2011=300,300 | \u2013=200,200 | \u2014=150,150 |
    \u2018=400,200 | \u2019=400,200 | \u201C=400,200 | \u201D=400,200 | _=,100 | \\=100,200 | \u201A=300,700 | \u201E=400,500 |
    \u060C=,500 | \u061B=,300 | \u061F=,100 | \u06D4=,700`);
  const RE_LATIN = /\p{Script=Latin}/u;
  /** Protrusion of `ch` at a line's logical start ('l') or end ('r'), as a fraction of the character's width. */
  function protrusion(ch, side, italic) {
    if (!ch) return 0;
    const k = side === 'l' ? 0 : 1;
    if (italic) return ((ITALIC[ch] || [0, 0])[k]) / 1000;
    let v = PUNCT[ch] || LATIN[ch] || CYRILLIC[ch];
    if (!v && RE_LATIN.test(ch)) { const base = ch.normalize('NFD')[0]; if (base !== ch && RE_LATIN.test(base)) v = LATIN[base]; }
    return ((v || [0, 0])[k]) / 1000;
  }

  /** The characters at a line's visual edges, from its runs in visual order ({ text, level }): which character hangs
   *  into each margin and which side of the table applies. Right-to-left runs are mirrored: the logical end of the
   *  text (e.g. a full stop) is at the visual left and takes the table's `right` amount, and vice versa.
   *  → { left: { run, ch, side } | null, right: … } */
  function edges(runs) {
    const at = (r, left) => {
      if (!r) return null;
      const chars = Array.from(r.text), first = left !== (r.level % 2 === 1);
      return { run: r, ch: first ? chars[0] : chars[chars.length - 1], side: first ? 'l' : 'r' };
    };
    return { left: at(runs[0], true), right: at(runs[runs.length - 1], false) };
  }

  /* ---------------- Expansion and glue ---------------- */
  const EXPANSION = { stretch: 0.02, shrink: 0.02, step: 0.001 };
  const GLUE = { stretch: 1 / 2, shrink: 1 / 3 };
  // A line stretched beyond badness 1000 (r > 2.15: what TeX reports as an underfull box at \hbadness 1000, e.g. beside
  // a long unbreakable URL) is left at its natural width instead of gaping.
  const MAX_STRETCH = Math.cbrt(10);
  const KP = { pretolerance: 100, tolerance: 200, linepenalty: 10, adjdemerits: 10000, doublehyphendemerits: 10000, hyphenpenalty: 50 };

  /** Stretch (Y) and shrink (Z) of a line with natural width W, of which S is stretchable spaces. */
  const elasticity = (W, S) => ({ Y: S * GLUE.stretch + (W - S) * EXPANSION.stretch, Z: S * GLUE.shrink + (W - S) * EXPANSION.shrink });
  /** Adjustment ratio of a line set to width L (TeX's r; < -1 = overfull; Infinity = cannot stretch). */
  function ratio(W, S, L, last) {
    const { Y, Z } = elasticity(W, S);
    if (W > L) return Z > 0 ? (L - W) / Z : -Infinity;
    if (last || W === L) return 0;
    return Y > 0 ? (L - W) / Y : Infinity;
  }
  const badness = (r) => (r === Infinity ? 10000 : Math.min(10000, Math.round(100 * Math.abs(r) ** 3)));

  /** How to set a line: natural width W (n stretchable spaces totalling S) at width L.
   *  → { expand (horizontal scale, 1 = none), space (extra width per stretchable space, pt), r }.
   *  As pdfTeX: the characters are expanded by r × the limit (rounded to the step), the spaces take the rest. */
  function setLine(W, S, n, L, last) {
    const r = W > 0 ? ratio(W, S, L, last) : 0;
    if (r === 0 || r > MAX_STRETCH) return { expand: 1, space: 0, r }; // natural; a line that would gape stays ragged
    const c = Math.max(-1, Math.min(1, r)), lim = c > 0 ? EXPANSION.stretch : EXPANSION.shrink;
    let expand = 1 + Math.round((c * lim) / EXPANSION.step) * EXPANSION.step, space = 0;
    if (n) space = Math.max(-(S / n) * GLUE.shrink, (L - expand * W) / n); // never more than the glue's shrink
    else expand = Math.max(1 - EXPANSION.shrink, Math.min(1 + EXPANSION.stretch, L / W));
    return { expand: Math.round(expand * 1e4) / 1e4, space, r };
  }

  /** Total-fit line breaking (Knuth & Plass 1981, as TeX's \linebreak without hyphenation).
   *  units: [{ w (natural width up to the break), sw (width of the discardable space after it; 0 if none),
   *            fs (width of stretchable spaces inside the unit), pl, pr (protrusion in pt if the unit starts / ends a
   *            line), flagged (break after an explicit hyphen or dash) }]; width: the measure.
   *  → indices of the units that end each line (the last is units.length - 1), or null when no line set fits
   *  (a unit wider than the measure): then the caller keeps its own breaks. */
  function totalFit(units, width, o = {}) {
    const N = units.length;
    if (!N) return [];
    const cw = [0], cs = [0];
    for (const u of units) { cw.push(cw[cw.length - 1] + u.w + u.sw); cs.push(cs[cs.length - 1] + u.sw + (u.fs || 0)); }
    const passes = [o.pretolerance ?? KP.pretolerance, o.tolerance ?? KP.tolerance, Infinity];
    for (const tol of passes) {
      let active = [{ pos: 0, demerits: 0, fit: 2, prev: null, flagged: false, end: -1 }];
      let done = null;
      for (let j = 0; j < N && active.length; j++) {
        const last = j === N - 1, u = units[j], flagged = !last && !!u.flagged;
        const best = new Map(), dead = new Set();
        for (const a of active) {
          const i = a.pos;
          const W = cw[j] - cw[i] + u.w, S = cs[j] - cs[i] + (u.fs || 0);
          const L = width + (units[i].pl || 0) + (u.pr || 0);
          const r = ratio(W, S, L, last);
          if (r < -1) { dead.add(a); continue; }
          const b = badness(r);
          if (b > tol) continue;
          const pen = flagged ? KP.hyphenpenalty : 0;
          let d = (KP.linepenalty + b) ** 2 + pen * pen;
          if (flagged && a.flagged) d += KP.doublehyphendemerits;
          const fit = r < -0.5 ? 3 : r <= 0.5 ? 2 : r <= 1 ? 1 : 0;
          if (Math.abs(fit - a.fit) > 1) d += KP.adjdemerits;
          const total = a.demerits + d, cur = best.get(fit);
          if (!cur || total < cur.demerits) best.set(fit, { pos: j + 1, demerits: total, fit, prev: a, flagged, end: j });
        }
        active = active.filter((a) => !dead.has(a));
        if (last) { done = [...best.values()].sort((x, y) => x.demerits - y.demerits)[0] || null; break; }
        active.push(...best.values());
      }
      if (done) { const out = []; for (let n = done; n && n.end >= 0; n = n.prev) out.unshift(n.end); return out; }
    }
    return null;
  }

  /** Scripts whose paragraphs are justified by stretching interword spaces (TeX's model): Latin, Greek, Cyrillic, with
   *  their marks, digits, punctuation and symbols. Everything else keeps the engine's own breaking and stays ragged. */
  const RE_JUSTIFIABLE = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}\p{N}\p{P}\p{Zs}\p{S}​-‍]*$/u;
  const justifiable = (text) => RE_JUSTIFIABLE.test(text) && /\p{L}/u.test(text);

  PCV.micro = { protrusion, edges, EXPANSION, GLUE, KP, MAX_STRETCH, elasticity, ratio, badness, setLine, totalFit, justifiable };
})();
