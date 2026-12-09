# Formats

| Id | Format | File (download) | Name inside the PDF | Validated with |
|---|---|---|---|---|
| `jsonresume` | JSON Resume 1.0.0 (canonical) | `…-resume.json` | `resume.json` | official JSON Resume schema |
| `europass` | Europass CV, Candidate XML (2020+) | `…-europass-cv.xml` | `attachment.xml` (the name the Europass editor uses) | community XSD (Europass publishes none) |
| `hropen` | HR Open Standards 4.3 Candidate (JSON) | `…-hr-open-candidate.json` | `hr-open-candidate.json` | official HR Open 4.3 JSON schemas |
| `jsonld` | schema.org `Person` (JSON-LD) | `…-schema-org-person.jsonld` | `schema-org-person.jsonld` | jsonld.js expansion + schema.org vocabulary |
| `hresume` | hResume / microformats2 `h-resume` (HTML) | `…-hresume.html` | `hresume.html` | official microformats parser + HTML parser |
| `pdf` | PDF/A-3a + PDF/UA-1 (tagged), every format above attached (`AFRelationship` Source/Alternative) | `….pdf` | — | veraPDF (PDF/A-3a and PDF/UA-1 profiles) in the test suite |
| `linkedin` | LinkedIn "Get a copy of your data" ZIP | import only | — | — |

- Importing a PDF or ZIP made by the app is lossless (it reads `resume.json`). Other formats keep less; the app
  reports what each one cannot hold (`get_warnings`).
- There is no Europass JSON-LD or JSON CV format; the schema.org file is the JSON-LD deliverable.
- With no language set (`meta.polyglotcv.locale` empty) no file claims one: hResume and the PDF's `dc:language` state
  none; where a language is required it is `und` (undetermined): Europass's `languageCode` (with a warning) and the
  PDF's `/Lang` (PDF/UA needs the language of all text to be determinable).
- The PDF is tagged (headings, sections, lists, form grids as tables, the photo as a figure with alternative text, links;
  decoration and page numbers are artifacts) and its text is drawn in reading order with real spaces, so résumé
  parsers read it whole with or without the tags.
- Every file names the app version: JSON Resume `meta.polyglotcv.generator`, HR Open `documentId.schemeVersionId`,
  Europass an XML comment, JSON-LD `jr:meta`, HTML `<meta name="generator">`, PDF Creator / `xmp:CreatorTool`,
  ZIP archive comment.
- PDF layouts (`meta.polyglotcv.layout`): `default`, `jp-rirekisho` (MHLW 2021 履歴書 form), `jp-shokumu`
  (職務経歴書), `kr-standard` (표준이력서, blind hiring), `us-federal` (USAJOBS, 2-page limit), `de-lebenslauf`.
