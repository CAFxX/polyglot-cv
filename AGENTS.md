# AGENTS.md — working on Polyglot CV

Instructions for coding agents changing this repository. To *use* the app (as opposed to change it), read
`llms.txt`, the Agent Skill in `skills/polyglot-cv/`, or call the in-page WebMCP tools (`agents/webmcp.md`).

## What this is
A static, backend-less web app: one resume in, many standard formats out (JSON Resume, Europass XML, HR Open 4.3,
schema.org JSON-LD, hResume, tagged PDF/A-3a + PDF/UA-1 with every format attached, national PDF layouts). Plain classic scripts,
no modules, no bundler, so `index.html` also works from `file://`; `tools/build-single.mjs` inlines everything
into `dist/polyglot-cv.html`.

## Layout of the code
- `js/core.js` utilities (dates, XML, ZIP, `PCV.VERSION`); `js/model.js` the canonical model (JSON Resume 1.0.0 +
  optional extensions, documented in its header) and samples; `js/fields.js` the field registry (every form field: group, scope, layouts that print it, translatable, sensitive, placeholder and hint, per-layout hints `layoutHints`); `js/cvs.js` the document model (master CV + derived
  CVs in `meta.polyglotcv.cvs`, internal ids, tailoring: overrides/staleness/show/order/new-item review, `materialize` → plain JSON Resume, import migration, backup); `js/names.js` the family-name choices of a name (grapheme-aware splits, never guessed) and their application; `js/i18n.js` section labels; `js/codes.js` ISO codes,
  phones (libphonenumber), CEFR.
- `js/ui.js` the interface's language (`PCV.ui.t(key, params)`: ICU-style placeholders, plural, select, Intl numbers and
  dates; the language from `?ui-lang=`, the stored choice, the entry page's preset or the browser; pseudo-locales `en-XA`,
  `ar-XB`) and `js/i18n/ui-<lang>.js` its catalogs (`ui-en.js` the source: `{ key: { msg, note } }`); see README.md,
  *Languages of the interface*.
- `js/formats/<id>.js` one file per format: `PCV.formats[id] = { id, label, filename, pdfName?, mime, export(model),
  import(text, json), detect(text, json), warnings?(model) }`. Import-only formats set `importOnly: true`. Warnings are
  `{ message, path? }`: `path` names the field the data came from (`PCV.model.entryPath`), so the form shows it there.
- `js/pdf.js` the PDF engine (fonts, shaping, bidi, line breaking, metadata, PDF/A-3a + PDF/UA-1 with the structure tree
  (`Tagger`, `ctx.tag`), attachments, Zopfli);
  `js/microtype.js` microtypography (microtype's protrusion tables and right-to-left mirroring; pure, unit-tested);
  `js/layouts/<id>.js` page designs registered as `PCV.layouts[id] = { id, label, render(ctx), lang?, fontLocale?, texts?,
  warnings?(model) }` (`lang`: the language of the form's own words; `warnings`: data checks of the layout, shown without
  building the PDF).
- `js/docx.js` the Word document engine (WordprocessingML by hand, run fonts picked per character as the PDF does, font
  subsetting and obfuscation, Custom XML parts with the PDF's five files, `extract` for import) and `js/docx-layouts/<id>.js`
  the same layouts as `PCV.docxLayouts[id] = { id, render(d) }` (they reuse the PDF layouts' words and rows: `T_`,
  `historyRows` …). Keep a DOCX layout in step with its PDF layout: same content, order and look.
- `js/markdown.js` the Markdown export (one renderer per layout, same content and order as the PDF; `esc` escapes the
  person's text, `define` writes each data file as a link reference definition (Base64 in its title), `extract` reads
  them back for import, and the fenced blocks of earlier files). Keep it in step with the layouts too.
- The PDF, DOCX and Markdown engines take `attachments: false` / `embed: false` (the person's *Include machine-readable
  data* choice, `meta.polyglotcv.embedData`): no data files and no end note.
- `js/font-table.js` (generated) which Noto font covers each Unicode script, with mirrors and SRI hashes.
- `js/editor.js` the form, `js/app.js` the shell (also saving: `C.save` with a save stamp `{ rev, by, at }` in the stored document, written 400 ms after an edit and at once on `pagehide` / hidden; a `storage` event or a changed stamp means another tab saved — shown when this tab has nothing unsaved, else a notice asks; the stamp is read again on focus, on showing and before every save; "Keep mine" writes only over the save it was offered against; from `file://`, the empty-storage notices (such a load saves nothing; leaving with edits asks; only "Start fresh here" ends that state; every replacement of the document goes through `setDoc`, which drops the Undo of "Load the other tab's version") and the backup hint), `js/preview.js` the Preview (the PDF drawn by PDF.js on canvases; PDF.js vendored in `js/vendor/pdfjs/`, inlined by the single-file build, loaded on first use), `js/agent.js` WebMCP tools (15; reads and exports act on the open CV, `set_model`/`apply_patch`/`import_resume` on the master; keep `agents/webmcp.md` in step), `js/validate.js` validators. `schemas/polyglot-cv.schema.json` describes the master document and a CV export; `tests/validators/schema-check.py` checks files against it.

## Rules
- Every word the interface shows comes from `js/i18n/ui-en.js` through `PCV.ui.t` (or `data-i18n` / `data-i18n-attr` in
  `index.html`), with a translator's `note`; never a string literal in DOM code, CSS `content` or an `aria-label`. Warnings
  and notices are `PCV.ui.note(key, params, { path })` (English `message` for agents and files, shown with `PCV.ui.text`);
  errors a person reads are `PCV.ui.error`. The person's text and proper names in the page are `translate="no"`. Text the person keeps (a new CV's default title, “(copy)”, an imported CV's title: `PCV.ui.tIn`) is written in the
  CV's language when the app has a catalog for it, else in the interface's language (never English the person may not
  read, never a pseudo-locale); exports never depend on the interface's language (tests/parity.mjs). Words
  printed in a CV are not the interface's (`js/i18n.js`, the layouts). CSS uses logical properties only. Right to left: a message's values come isolated from `PCV.ui.t` (FSI … PDI in an rtl
  interface): put messages into the page with `h()` / `add()` or `PCV.ui.dom` (they become `<bdi>`), not `textContent`; a value that is itself the interface's text (a layout's name, another message) goes in as `PCV.ui.label(text)` (isolated right to left when it holds right-to-left letters), data written in no language (a code a form expects) as a parameter, never as Latin text in an Arabic message;
  catalog warnings take `PCV.ui.dirOfNote(w)`, never `dir="auto"`; code, JSON, addresses, phones, dates and file names
  stay `direction:ltr` (never `unicode-bidi:plaintext` for code); no bidi control characters in catalogs. `tests/i18n.mjs`
  and the e2e groups `i18n` (pseudo-locales), `i18n-ja-de-ko`, `i18n-latin` and `i18n-zh-ar` (zh, zh-Hant and ar; each real language: no text cut, clipped or overlapping at 1280 and 360 px) enforce it. A translation never breaks the layout: shorten the wording first, otherwise fix the layout, never hide text; change a translated message only with its English source.
- Never encode falsehoods about people: never split or reorder a name in code (only explicit `givenName` /
  `familyName` given by the person); every field optional; addresses free-form; dates may be partial; no gender
  binary; no required birth date, photo, nationality or phone country.
- JSON Resume forbids new root keys: put extensions inside `basics`, inside items, or in `meta.polyglotcv`.
- When a target format cannot hold something, add a `warnings(model)` message instead of dropping it silently.
- Exported files carry `PCV.GENERATOR`; keep round trips lossless where the format allows (tests check this).
- Text in the PDF goes through `ctx.T` (fontkit shaping) — never pdf-lib `drawText` — so every script works and
  the output stays PDF/A-3a + PDF/UA-1 valid (embedded fonts, ToUnicode, no `.notdef`).
- A phone field printed anywhere links to `U.telHref(value)` (RFC 3966 `tel:`; null unless the value is exactly one
  phone number — then `PCV.model.phoneWarnings` notes it on the field): give the text's style `U.telStyle(style, value…)`
  (the PDF's `T.layout` and the DOCX runs cut the text with `U.linkSpans`); Markdown `esc(text, { tel: [value] })`;
  hResume `p-tel`. Links come from phone fields only; never build a `tel:` URI by hand or from other text.
- Word documents stay plain and robust: paragraphs, tab stops, simple tables, real lists; line and row heights are minimums
  (`atLeast`), never exact, except for empty spacer paragraphs; no text boxes, frames, floating objects, alternate
  content, complex fields, hidden text or no-break spaces; document order is reading order. For readers without the
  embedded fonts: each language in its script's `w:lang` slot (`langSlot`), the font table names substitutes (`w:altName`,
  `w:panose1`, `w:sig` …); `tools/lo-matrix.sh` renders them in LibreOffice 24.2 / 26.2 with a runner's and a desktop's fonts.
- Vertical spacing is optical: equal gaps of a kind (text → section rule, rule → next line, between entries, between
  paragraphs / around a list / before a meta line, URL or attribution, an entry's head → its text) look equal on the page
  whatever the lines' sizes. The default layout lays gaps from the ink above (`T.inkBottom`) to the capitals below
  (`inkGap`); flow layouts part paragraphs by `PARA`, not a whole blank line (`textBox` / `d.lines` option `blank`).
  `tests/optical.mjs` measures it on pixels (e2e, PDF and DOCX via LibreOffice).
- Layouts tag what they draw (`ctx.tag`: `el(type, attrs, fn)`, `node` + `into` / `rows` for rows a flow draws later,
  `artifact` / `pagination`; `ctx.figure` for the photo): headings `H1`–`H3`, `Sect` / `Div`, `P`, lists
  `L > LI > Lbl + LBody`, form grids `Table > TR > TH (Scope) / TD` (regular: `ColSpan` / `RowSpan`, see `tag.spans`);
  decoration, form instructions and running headers/footers are artifacts (anything pdf-lib draws is one by default;
  text inside `artifact` / `pagination` is drawn as outlines, no text, so extractors never read it), text drawn where
  no element takes content gets a `P`. Draw in reading order (a label before its value, a title before its dates):
  `tests/pdf-text.mjs` reads the content stream without tags, as résumé parsers do, and in tag order.

## Tests
Unit tests (pure data-layer modules, no fonts, offline): `node tests/unit.mjs`. The interface's catalogs and formatter: `node tests/i18n.mjs`. Add cases with `test(name, fn)`; `fn` runs in the page with `PCV`, `assert`, `eq`.

End-to-end:
```bash
node tests/e2e.mjs <outDir> <path to node_modules/@expo-google-fonts>
```
Headless Chromium via Playwright; CDN font requests are served from the local packages. Optional checks run
when these are set: `PDFA_CHECK=<veraPDF wrapper>` (exit 0 = PDF/A-3a and PDF/UA-1 conformant;
`tests/validators/pdfa-check.sh` with `VERAPDF_HOME`) and the validator variables
documented in README.md (`DOCX_CHECK=tests/validators/docx-check.sh` validates every DOCX with the Open XML SDK; LibreOffice,
pandoc, python-docx, docx2txt and mammoth are used where installed; the Markdown file is rendered with the npm dev
dependencies markdown-it, commonmark, marked, micromark and micromark-extension-gfm, and pandoc). Every change must keep `ALL PASSED`.
Test saving across loads or tabs over http (the test serves the app for that): Chromium's `file://` storage now and
then gives a load an empty area of its own, so such checks over `file://` fail at random.

## Generated files
`js/fonts.js` (tools/build-fonts.mjs), `js/font-table.js` (tools/build-font-table.mjs), `js/vendor/zopfli.js`
(tools/build-zopfli.mjs), `js/vendor/hyphenation/` (tools/build-hyphenation.mjs), `js/agent-docs.js` and `schemas/` (tools/build-agent-files.mjs), `dist/`
(tools/build-single.mjs); the pitch in `index.html` (title, description, JSON-LD), `manifest.webmanifest`, `llms.txt` and
`README.md` (tools/build-agent-files.mjs from `site-strings/en.json`); `assets/og-image-*.png` (tools/og-image.mjs; one per form page of `site-strings/`); `assets/proof/` (tools/proof-assets.mjs; CI checks its text against the app's exports). Edit the
sources, then regenerate.
