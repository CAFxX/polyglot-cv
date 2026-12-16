/* Stylesheet for the rendered resume (preview, print, and standalone hResume export).
 * Uses logical properties and grid so right-to-left resumes mirror automatically.
 *
 * Vertical spacing is optical, as in the PDF: every gap is measured from the descender line of the text above
 * (baseline + 0.22 em) to the cap height of the text below, whatever the font size or line height of either. Each text
 * block (paragraph, list, title, attribution, skill row …) is "trimmed": its margins take off the half-leading and the
 * font's ascent above the cap height (T) and the space under the descender line (B), computed from its line height
 * (--lh) and the font's metrics (--ad: ascent − descent as the browser lays out lines; --cap; --dl), so its box edges
 * are its ink edges and a margin of --g-* is the gap one sees. Containers of such blocks are flex columns (margins add,
 * never collapse). (CSS text-box-trim would measure the font itself, but the W3C Nu checker rejects it as yet.) The gaps:
 *   --g-line   a line break (and a list after its paragraph, the organisation line under a title)
 *   --g-hb     a title (and organisation) to the text under it
 *   --g-para   between paragraphs, meta lines (grade, keywords, link) and a reference's attribution
 *   --g-entry  between entries of a section (jobs, schools, skill and language rows, references)
 *   --g-rule-above / --g-rule-below   last text of a section → rule → heading and first entry of the next
 *   --g-head-rule-above / --g-head-rule-below   the same around the accent rule under the name */
window.PCV = window.PCV || {};
window.PCV.RESUME_CSS = `
.pcv-resume{--accent:#1f5f6b;--ink:#1c1f24;--muted:#5f6673;--rule:#d4d7dd;
  --serif:"PCV Serif",var(--pcv-fallback,"PCV None"),"Source Serif 4","Source Serif Pro","Iowan Old Style","Noto Serif",Georgia,serif;
  --sans:"PCV Sans",var(--pcv-fallback,"PCV None"),"Source Sans 3","Source Sans Pro","Noto Sans",-apple-system,"Segoe UI",system-ui,sans-serif;
  --lh:1.42;--ad:.7;--cap:.67;--dl:.22;
  --g-line:5pt;--g-hb:6.5pt;--g-para:8pt;--g-entry:12pt;--g-rule-above:8pt;--g-rule-below:11pt;--g-head-rule-above:11pt;--g-head-rule-below:17pt;
  box-sizing:border-box;width:210mm;min-height:297mm;padding:52pt 54pt 58pt;background:#fff;color:var(--ink);
  font:9.4pt/var(--lh) var(--serif);font-kerning:normal;font-variant-ligatures:common-ligatures;
  text-rendering:optimizeLegibility;hyphens:manual;overflow-wrap:anywhere}
.pcv-resume[data-paper="Letter"]{width:8.5in;min-height:11in}
.pcv-resume *{box-sizing:border-box}
.pcv-resume p,.pcv-resume ul,.pcv-resume h1,.pcv-resume h2,.pcv-resume h3,.pcv-resume dl,.pcv-resume blockquote{margin:0;padding:0}
.pcv-resume a{color:inherit;text-decoration:none}
.pcv-resume a:hover{text-decoration:underline}
.pcv-header{display:flex;gap:16pt;align-items:flex-start;padding-block-end:var(--g-head-rule-above);border-block-end:.8pt solid var(--accent)}
.pcv-ident{flex:1;min-width:0}
.pcv-photo{order:2;width:66pt;max-height:88pt;object-fit:cover}
.pcv-header h1{--lh:1.15;font:300 25pt/var(--lh) var(--serif);letter-spacing:-.005em}
.pcv-alt{font-size:11pt;color:var(--muted)}
.pcv-label{--lh:1.4;--ad:.62;--cap:.66;margin-block-start:2pt;font:600 9pt/var(--lh) var(--sans);color:var(--accent)}
.pcv-label .title{text-transform:uppercase;letter-spacing:.12em}
.pcv-resume:lang(ar) .pcv-label .title,.pcv-resume:lang(fa) .pcv-label .title,.pcv-resume:lang(he) .pcv-label .title{letter-spacing:0}
.pcv-pronouns{font-weight:400;color:var(--muted);text-transform:none;letter-spacing:0}
.pcv-contact{--lh:1.5;--ad:.62;--cap:.66;list-style:none;display:flex;flex-wrap:wrap;margin-block-start:4pt;font:8.4pt/var(--lh) var(--sans);color:var(--muted)}
.pcv-contact li:not(:last-child)::after{content:"·";padding-inline:.6em;color:#b9bdc5}
.pcv-section{display:grid;grid-template-columns:92pt minmax(0,1fr);column-gap:16pt;padding-block:var(--g-rule-below) var(--g-rule-above)}
.pcv-header+.pcv-section{padding-block-start:var(--g-head-rule-below)}
.pcv-section+.pcv-section{border-block-start:.4pt solid var(--rule)}
.pcv-section>h2{--lh:1.5;--ad:.62;--cap:.66;grid-column:1;grid-row:1/span 99;font:600 7.6pt/var(--lh) var(--sans);color:var(--accent);text-transform:uppercase;letter-spacing:.15em}
.pcv-resume:is(:lang(ar),:lang(fa),:lang(he),:lang(ur)) .pcv-section>h2{letter-spacing:0}
.pcv-section>:not(h2){grid-column:2}
.pcv-entry{break-inside:avoid-page}
.pcv-head{--lh:1.4;font-size:10.2pt;display:flex;justify-content:space-between;align-items:baseline;gap:12pt}
.pcv-head h3{font:600 1em/var(--lh) var(--serif)}
.pcv-dates{flex:none;font:8.2pt/1.38 var(--sans);color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.pcv-sub{font-style:italic;color:var(--muted)}
.pcv-resume:is(:lang(ar),:lang(fa),:lang(ur),:lang(ps),:lang(he),:lang(yi),:lang(zh),:lang(ja),:lang(ko),:lang(hi),:lang(mr),:lang(ne),:lang(bn),:lang(ta),:lang(te),:lang(kn),:lang(ml),:lang(gu),:lang(pa),:lang(si),:lang(th),:lang(lo),:lang(km),:lang(my),:lang(am),:lang(ti)) :is(.pcv-sub,.pcv-ref){font-style:normal}
.pcv-contact li{unicode-bidi:isolate}
.pcv-sep{font-style:normal}
.pcv-resume ul:not(.pcv-contact):not(.pcv-rows){list-style:none}
.pcv-resume ul:not(.pcv-contact):not(.pcv-rows)>li{position:relative;padding-inline-start:10pt}
.pcv-resume ul:not(.pcv-contact):not(.pcv-rows)>li::before{content:"–";position:absolute;inset-inline-start:0;color:var(--accent)}
.pcv-meta{--lh:1.45;--ad:.62;--cap:.66;font:8.2pt/var(--lh) var(--sans);color:var(--muted)}
.pcv-rows{list-style:none}
.pcv-rows>li{--lh:1.5;font-size:9.6pt;line-height:var(--lh)}
.pcv-rows .skill,.pcv-langname,.pcv-interest{font-weight:600}
.pcv-rows>.pcv-run{--lh:1.42;font-size:9.4pt}
.pcv-run .skill,.pcv-run .pcv-interest{font-weight:400}
.pcv-level{font:8.2pt var(--sans);color:var(--muted);margin-inline-start:.6em}
.pcv-kws{--lh:1.42;line-height:var(--lh);display:block;color:var(--muted);font-size:9.2pt}
.pcv-cefr{--lh:1.45;--ad:.62;--cap:.66;display:flex;flex-wrap:wrap;font:7.9pt/var(--lh) var(--sans);color:var(--muted)}
.pcv-cefr div{display:flex;gap:.3em}
.pcv-cefr div:not(:last-child)::after{content:"·";padding-inline:.5em}
.pcv-cefr dd{margin:0;color:var(--ink)}
.pcv-ref{font-style:italic}
.pcv-ref footer{--lh:1.45;--ad:.62;--cap:.66;font:normal 8.2pt/var(--lh) var(--sans);color:var(--muted)}
/* optical spacing (see the head of this file) */
.pcv-resume :is(.pcv-entry,.pcv-ref,.p-summary,.p-description,.pcv-rows){display:flex;flex-direction:column}
.pcv-resume :is(.pcv-entry,.pcv-ref,.p-summary,.p-description,.pcv-rows)>*{--gap:0pt}
.pcv-resume :is(.pcv-entry,.pcv-ref,.p-summary,.p-description)>:is(p,ul,footer,.pcv-head),.pcv-resume .pcv-rows>li,.pcv-resume .pcv-section>h2{
  margin-block:calc(var(--gap,0pt) - (var(--lh) / 2 + var(--ad) / 2 - var(--cap)) * 1em) calc((var(--dl) + var(--ad) / 2 - var(--lh) / 2) * 1em)}
.pcv-resume :is(.pcv-entry,.pcv-ref,.p-summary,.p-description)>*+:is(p,footer){--gap:var(--g-para)}
.pcv-resume :is(.pcv-entry,.pcv-ref,.p-summary,.p-description)>*+ul{--gap:var(--g-line)}
.pcv-resume .pcv-entry>:is(.pcv-head,.pcv-sub)+:not(.pcv-sub){--gap:var(--g-hb)}
.pcv-resume .pcv-entry>.pcv-head+.p-description,.pcv-resume .pcv-entry>.pcv-sub+.p-description{margin-block-start:var(--g-hb)}
.pcv-resume .pcv-entry>.pcv-head+.pcv-sub{--gap:var(--g-line)}
.pcv-resume .pcv-section>:not(h2)+:not(h2){margin-block-start:var(--g-entry)}
.pcv-resume .pcv-rows>li+li{--gap:var(--g-entry)}
/* the second line of a skill or language row (keywords, CEFR levels): its own trim, under the row's first line */
.pcv-resume .pcv-rows :is(.pcv-kws,.pcv-cefr){margin-block:calc(var(--g-hb) - (var(--lh) / 2 + var(--ad) / 2 - var(--cap)) * 1em - (1.5 / 2 - .35 - var(--dl)) * 9.6pt)
  calc((1.5 / 2 - .35 - var(--dl)) * 9.6pt - (var(--lh) / 2 - var(--ad) / 2 - var(--dl)) * 1em)}
.pcv-resume .pcv-ident>:last-child{margin-block-end:calc((var(--dl) + var(--ad) / 2 - var(--lh) / 2) * 1em)}
@page{size:A4;margin:0}
@media print{.pcv-resume{width:auto;min-height:0}}
`;
