/* Stylesheet for the rendered resume (preview, print, and standalone hResume export).
 * Uses logical properties and grid so right-to-left resumes mirror automatically. */
window.PCV = window.PCV || {};
window.PCV.RESUME_CSS = `
.pcv-resume{--accent:#1f5f6b;--ink:#1c1f24;--muted:#5f6673;--rule:#d4d7dd;
  --serif:"PCV Serif",var(--pcv-fallback,"PCV None"),"Source Serif 4","Source Serif Pro","Iowan Old Style","Noto Serif",Georgia,serif;
  --sans:"PCV Sans",var(--pcv-fallback,"PCV None"),"Source Sans 3","Source Sans Pro","Noto Sans",-apple-system,"Segoe UI",system-ui,sans-serif;
  box-sizing:border-box;width:210mm;min-height:297mm;padding:52pt 54pt 58pt;background:#fff;color:var(--ink);
  font:9.4pt/1.42 var(--serif);font-kerning:normal;font-variant-ligatures:common-ligatures;
  text-rendering:optimizeLegibility;hyphens:manual;overflow-wrap:anywhere}
.pcv-resume[data-paper="Letter"]{width:8.5in;min-height:11in}
.pcv-resume *{box-sizing:border-box}
.pcv-resume p,.pcv-resume ul,.pcv-resume h1,.pcv-resume h2,.pcv-resume h3,.pcv-resume dl,.pcv-resume blockquote{margin:0;padding:0}
.pcv-resume a{color:inherit;text-decoration:none}
.pcv-resume a:hover{text-decoration:underline}
.pcv-header{display:flex;gap:16pt;align-items:flex-start;padding-block-end:12pt;border-block-end:.8pt solid var(--accent);margin-block-end:16pt}
.pcv-ident{flex:1;min-width:0}
.pcv-photo{order:2;width:66pt;max-height:88pt;object-fit:cover}
.pcv-header h1{font:300 25pt/1.15 var(--serif);letter-spacing:-.005em}
.pcv-alt{font-size:11pt;color:var(--muted)}
.pcv-label{margin-block-start:2pt;font:600 9pt/1.4 var(--sans);color:var(--accent)}
.pcv-label .title{text-transform:uppercase;letter-spacing:.12em}
.pcv-resume:lang(ar) .pcv-label .title,.pcv-resume:lang(fa) .pcv-label .title,.pcv-resume:lang(he) .pcv-label .title{letter-spacing:0}
.pcv-pronouns{font-weight:400;color:var(--muted);text-transform:none;letter-spacing:0}
.pcv-contact{list-style:none;display:flex;flex-wrap:wrap;margin-block-start:4pt;font:8.4pt/1.5 var(--sans);color:var(--muted)}
.pcv-contact li:not(:last-child)::after{content:"·";padding-inline:.6em;color:#b9bdc5}
.pcv-section{display:grid;grid-template-columns:92pt minmax(0,1fr);column-gap:16pt;padding-block:4pt 8pt}
.pcv-section+.pcv-section{border-block-start:.4pt solid var(--rule);padding-block-start:10pt}
.pcv-section>h2{grid-column:1;grid-row:1/span 99;font:600 7.6pt/1.5 var(--sans);color:var(--accent);text-transform:uppercase;letter-spacing:.15em;padding-block-start:1.5pt}
.pcv-resume:is(:lang(ar),:lang(fa),:lang(he),:lang(ur)) .pcv-section>h2{letter-spacing:0}
.pcv-section>:not(h2){grid-column:2}
.pcv-entry{margin-block-end:9pt;break-inside:avoid-page}
.pcv-head{display:flex;justify-content:space-between;align-items:baseline;gap:12pt}
.pcv-head h3{font:600 10.2pt/1.38 var(--serif)}
.pcv-dates{flex:none;font:8.2pt/1.38 var(--sans);color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.pcv-sub{font-style:italic;color:var(--muted)}
.pcv-resume:is(:lang(ar),:lang(fa),:lang(ur),:lang(ps),:lang(he),:lang(yi),:lang(zh),:lang(ja),:lang(ko),:lang(hi),:lang(mr),:lang(ne),:lang(bn),:lang(ta),:lang(te),:lang(kn),:lang(ml),:lang(gu),:lang(pa),:lang(si),:lang(th),:lang(lo),:lang(km),:lang(my),:lang(am),:lang(ti)) :is(.pcv-sub,.pcv-ref){font-style:normal}
.pcv-contact li{unicode-bidi:isolate}
.pcv-sep{font-style:normal}
.pcv-resume .p-description{margin-block-start:1.5pt}
.pcv-resume .p-description p+p,.pcv-resume .p-summary p+p{margin-block-start:3pt}
.pcv-resume ul:not(.pcv-contact):not(.pcv-rows){list-style:none}
.pcv-resume ul:not(.pcv-contact):not(.pcv-rows)>li{position:relative;padding-inline-start:10pt}
.pcv-resume ul:not(.pcv-contact):not(.pcv-rows)>li::before{content:"–";position:absolute;inset-inline-start:0;color:var(--accent)}
.pcv-meta{font:8.2pt/1.45 var(--sans);color:var(--muted)}
.pcv-rows{list-style:none}
.pcv-rows>li{margin-block-end:5pt}
.pcv-rows .skill,.pcv-langname,.pcv-interest{font-weight:600;font-size:9.6pt}
.pcv-level{font:8.2pt var(--sans);color:var(--muted);margin-inline-start:.6em}
.pcv-kws{display:block;color:var(--muted);font-size:9.2pt}
.pcv-cefr{display:flex;flex-wrap:wrap;font:7.9pt/1.45 var(--sans);color:var(--muted)}
.pcv-cefr div{display:flex;gap:.3em}
.pcv-cefr div:not(:last-child)::after{content:"·";padding-inline:.5em}
.pcv-cefr dd{margin:0;color:var(--ink)}
.pcv-ref{font-style:italic;margin-block-end:7pt}
.pcv-ref footer{font:normal 8.2pt var(--sans);color:var(--muted)}
@page{size:A4;margin:0}
@media print{.pcv-resume{width:auto;min-height:0}}
`;
