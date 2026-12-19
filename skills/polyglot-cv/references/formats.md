# Formats

| Id | Format | File (download) | Name inside the PDF | Validated with |
|---|---|---|---|---|
| `jsonresume` | JSON Resume 1.0.0 (canonical) | `…-resume.json` | `resume.json` | official JSON Resume schema |
| `europass` | Europass CV, Candidate XML (2020+) | `…-europass-cv.xml` | `attachment.xml` (the name the Europass editor uses) | community XSD (Europass publishes none) |
| `hropen` | HR Open Standards 4.3 Candidate (JSON) | `…-hr-open-candidate.json` | `hr-open-candidate.json` | official HR Open 4.3 JSON schemas |
| `jsonld` | schema.org `Person` (JSON-LD) | `…-schema-org-person.jsonld` | `schema-org-person.jsonld` | jsonld.js expansion + schema.org vocabulary |
| `hresume` | hResume / microformats2 `h-resume` (HTML) | `…-hresume.html` | `hresume.html` | official microformats parser + HTML parser |
| `pdf` | PDF/A-3a + PDF/UA-1 (tagged), every format above attached (`AFRelationship` Source/Alternative) | `….pdf` | — | veraPDF (PDF/A-3a and PDF/UA-1 profiles) in the test suite |
| `docx` | Word document (ISO/IEC 29500 Transitional, `.docx`) in the CV's layout, every format above as a Custom XML part | `….docx` | — | Open XML SDK validator in the test suite; LibreOffice opens and converts it |
| `md` | Markdown (CommonMark + GFM, UTF-8, LF): the CV's content in its layout's order, every format above at the end in link reference definitions (not shown) | `….md` | — | markdown-it, its CommonMark preset, commonmark.js, marked, micromark and pandoc in the test suite |
| `linkedin` | LinkedIn "Get a copy of your data" ZIP | import only | — | — |

- Importing a PDF, DOCX, Markdown file or ZIP made by the app is lossless (it reads `resume.json`). Other formats keep less; the app
  reports what each one cannot hold (`get_warnings`).
- There is no Europass JSON-LD or JSON CV format; the schema.org file is the JSON-LD deliverable.
- With no language set (`meta.polyglotcv.locale` empty) no file claims one: hResume and the PDF's `dc:language` state
  none; where a language is required it is `und` (undetermined): Europass's `languageCode` (with a warning) and the
  PDF's `/Lang` (PDF/UA needs the language of all text to be determinable).
- The PDF is tagged (headings, sections, lists, form grids as tables, the photo as a figure with alternative text, links;
  decoration and page numbers are artifacts) and its text is drawn in reading order with real spaces, so résumé
  parsers read it whole with or without the tags.
- A phone field (`basics.phone`; the 履歴書's `basics.contactAddress.phone`; the federal resume's
  `work[].supervisor.phone`) whose whole value is exactly one phone number is a link wherever a document prints it (PDF,
  Word document, Markdown, hResume): the text as written, the link its RFC 3966 `tel:` URI ("+44 20 7946 0000 ext. 12" →
  `tel:+442079460000;ext=12`). A national number keeps its digits (`tel:02079460000`). No country code is guessed, and
  RFC 3966's `;phone-context` is deliberately left out because dialers handle it inconsistently. "/" inside a number is a
  separator ("030 / 123456" is one number), and any script's digits are read. Anything else (labels such as Tel/Fax, two
  numbers, dates, words) gets no link, and the field gets a warning. Links come from phone fields only, never from other
  text or a URL field.
- Every file names the app version: JSON Resume `meta.polyglotcv.generator`, HR Open `documentId.schemeVersionId`,
  Europass an XML comment, JSON-LD `jr:meta`, HTML `<meta name="generator">`, PDF Creator / `xmp:CreatorTool`,
  DOCX `docProps/app.xml` `Application` and the `Generator` custom property, Markdown its last line
  (`[polyglot-cv:generator]: urn:polyglot-cv:generator "Polyglot CV x.y.z"`, a link reference definition no renderer
  shows), ZIP archive comment.
- The Word document (`docx`) has the PDF's layout, content, fonts (subset TrueType fonts embedded, obfuscated as ECMA-376
  requires) and end note. No standard defines how résumé data travels inside OOXML, so the app uses ECMA-376's generic
  Custom XML Data Storage (Part 1 §22.5): `customXml/item1.xml` … `item5.xml`, related from `word/document.xml`, each with
  an `itemProps` part (`ds:datastoreItem`, a GUID, a `ds:schemaRef` with the root namespace). The Europass XML is a part
  as it is; the other files (JSON, JSON-LD, HTML) are wrapped as
  `<pcv:file xmlns:pcv="urn:polyglotcv:file" name="resume.json" mime="application/json" standard="JSON Resume 1.0.0" relationship="Source" generator="Polyglot CV x.y.z"><![CDATA[…]]></pcv:file>`
  (a `]]>` inside is split across two CDATA sections). The data is byte for byte what the PDF attaches. `docProps/custom.xml`
  lists each part (`PolyglotCV.File.n`). Word and LibreOffice keep Custom XML parts when they save the document.
- Text in the DOCX is plain WordprocessingML in reading order: headings are Heading 1–3 paragraphs, an entry's dates follow
  its title (on its line, or the next), never apart at the page's edge, lists are real Word lists, national forms are simple tables; no text boxes, frames,
  floating objects (the photo is inline), complex fields or hidden text; the footer holds only the page number.
- Layouts (`meta.polyglotcv.layout`, for the PDF and the DOCX): `default`, `jp-rirekisho` (MHLW 2021 履歴書 form), `jp-shokumu`
  (職務経歴書), `kr-standard` (표준이력서, blind hiring), `us-federal` (USAJOBS, 2-page limit), `de-lebenslauf`.
- The Markdown file (`md`) has the same content and order as the PDF of its layout (national forms as headings, lists and,
  for the 履歴書's year | month rows and the 이력서's short grids, pipe tables), no raw HTML, no emphasis and no hard
  wrapping; every character of the person's text that Markdown would read as syntax is backslash-escaped where it would
  mean something. Its data are not shown, as in the PDF and the DOCX: after the CV, a thematic break (`* * *`) and the end
  note naming the standards (the only visible part), then one block of link reference definitions, which no CommonMark
  or GFM renderer displays (with raw HTML on, filtered or escaped), one line each:
  `[polyglot-cv:about]: urn:polyglot-cv:about "…"` (what follows), then per file
  `[polyglot-cv:<file name>]: urn:polyglot-cv:<file name> "<description>; <media type>; deflate+base64,<Base64>"`
  (`resume.json`, `attachment.xml`, `hr-open-candidate.json`, `schema-org-person.jsonld`, `hresume.html`), the file byte
  for byte as the PDF attaches it, as UTF-8 compressed with raw DEFLATE (RFC 1951) in Base64 (RFC 4648, one line;
  `base64,` instead: not compressed), and last
  `[polyglot-cv:generator]: urn:polyglot-cv:generator "Polyglot CV x.y.z"`. The photo (`basics.image`) is kept in
  `resume.json` only (the descriptions then say so). The person's text cannot define or use these labels. Files from
  earlier versions carried the data visibly in fenced code blocks (```` ```json resume.json ````); they still import. No
  YAML front matter (renderers without front-matter support show it above the name). To read the data: take the line
  starting `[polyglot-cv:resume.json]: `, the text after `deflate+base64,` up to the closing `"`, Base64-decode it,
  inflate it as raw DEFLATE (Python `zlib.decompress(data, -15)`, Node `zlib.inflateRawSync`) and read it as UTF-8.
- Machine-readable data is the person's choice (`meta.polyglotcv.embedData`, on unless `false`; in the master document
  only): without it the PDF has no attachments, no `AF` array and no end note (still PDF/A-3a + PDF/UA-1), the DOCX no
  Custom XML parts and no end note, the Markdown file only the CV. Such files cannot be imported back. The ZIP always holds
  the five data files on their own. `export_format` and `download` take `embed` to choose per call.
