/* Microtypography for the PDF engine (js/pdf.js), after LaTeX's microtype package (R. Schlicht; settings from
 * microtype.cfg, v3.2): character protrusion (margin kerning). Pure functions on characters, so they are unit-tested
 * without fonts; js/pdf.js measures the glyphs and draws the result.
 *
 *  - Protrusion: microtype's default tables (amounts in thousandths of the character's own width; left = at a line's
 *    start, right = at its end). Upright: the `default` set with the T1/TU and T2A (Cyrillic) additions; italic: the
 *    `OT1-it`/`T1-it` set (punctuation only, as microtype's generic italic settings). Accented Latin letters inherit
 *    from their base letter (microtype's \DeclareCharacterInheritance for TU). Right-to-left lines are mirrored: the
 *    logical start of the line (visually its right edge) takes the `left` amount. Arabic comma, semicolon, question
 *    mark and full stop take the amounts of their Latin counterparts. CJK: none (see js/pdf.js).
 *  - Text stays ragged-right (the owner's choice), so font expansion and justification are not used: in microtype
 *    they only act on justified lines. */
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

  PCV.micro = { protrusion, edges };
})();
