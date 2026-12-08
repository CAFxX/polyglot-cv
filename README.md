# Polyglot CV

Write your resume once and export it as:

| Format | Download | Name inside the PDF | Notes |
|---|---|---|---|
| **JSON Resume** v1.0.0 | `…-resume.json` | `resume.json` | The canonical model: every other format is derived from it. `resume.json` is the name JSON Resume's own tools expect. |
| **Europass** Candidate XML (2020+) | `…-europass-cv.xml` | `attachment.xml` | Imports into the Europass editor. `attachment.xml` is the name the Europass editor uses for the XML inside its own PDFs. |
| **HR Open Standards** 4.3 Candidate (JSON) | `…-hr-open-candidate.json` | `hr-open-candidate.json` | The successor to HR-XML. Validates against the 4.3 schemas. |
| **JSON-LD** (schema.org `Person`) | `…-schema-org-person.jsonld` | `schema-org-person.jsonld` | Europass has no JSON-LD CV format (see below), so this uses schema.org. |
| **hResume** / microformats2 `h-resume` | `…-hresume.html` | `hresume.html` | A standalone page that also embeds the JSON-LD and the JSON Resume. |
| **PDF/A-3u** | `….pdf` | — | Typeset (default design or a national layout), with all five files above attached. |
| **LinkedIn data export** | import only | — | The ZIP from LinkedIn's "Get a copy of your data"; LinkedIn cannot import anything back. |

No standard mandates a file name for resume data inside a PDF (unlike `factur-x.xml` for e-invoices), so each attachment uses either the name its own ecosystem uses or a name that contains the standard's name. The note at the bottom of the last page lists the standards by name; each name is a link that opens its attached file in viewers that support file-attachment annotations (Acrobat, Foxit, …).

The PDF is both a human-readable and a machine-readable resume:
- It conforms to **PDF/A-3u** (ISO 19005-3): fonts embedded, every glyph mapped to Unicode, sRGB output intent, XMP identification. veraPDF validates the samples and the stress test.
- Its text copies out correctly, including Arabic, Hebrew, Devanagari, Thai, CJK and emoji.
- The five data files are PDF/A-3 associated files, with `AFRelationship` `Source` (JSON Resume) or `Alternative` (the others).
- Sections are kept on one page when they fit on a page; longer sections break between entries, never inside an entry's heading.
- Separator lines sit at fixed distances from the text above and below them, whatever the content.
- Exports are compressed with Zopfli: still ordinary Deflate (readable by every PDF reader and unzip tool), about 4–5 % smaller than zlib's best level. The ZIP uses Deflate per file (stored when that doesn't help) and names the app version in its comment.
- Every exported file names the app version that wrote it (`Polyglot CV x.y.z`): JSON Resume `meta.polyglotcv.generator`, HR Open `documentId.schemeVersionId`, Europass an XML comment (its schema has no slot), JSON-LD `jr:meta`, HTML `<meta name="generator">`, PDF Creator / `xmp:CreatorTool`.

Any of these files can be imported again: the PDF, a ZIP of all formats, any single JSON or XML file, or the HTML page. You can then edit the resume and export it again. Importing a PDF or ZIP made here is lossless, because it reads the attached `resume.json`.

There is no login and no backend. Your data stays in `localStorage` and never leaves the browser. The one exception is fonts for scripts outside Latin, Greek and Cyrillic, which are downloaded automatically (see [Fonts](#fonts)); no resume text is sent with those requests.

## Running it

- **Single file:** `dist/polyglot-cv.html`, built by `npm run build` (or download the `polyglot-cv` artifact of any CI run). Open it directly or host it anywhere; everything is inlined (about 4.8 MB, 1.8 MB gzipped).
- **From source:** serve the folder with any static server, or open `index.html` from disk. There is no build step.
- **Examples:** `examples/` holds PDFs generated from the built-in samples, one per layout. Each has the five data files attached.
- **Export menu:** one PDF per layout (Default, 履歴書, 職務経歴書, 이력서, US federal, Lebenslauf), a ZIP of everything (with the PDF in the selected layout), or any single format. It works with the keyboard (arrow keys, Escape).
- **Rebuild the single file:**
  ```bash
  node tools/build-single.mjs
  ```

## Avoiding the usual falsehoods

The tool is meant to work for any country, locale, occupation or person. Each assumption it avoids, and how:

| Falsehood | What the app does instead |
|---|---|
| Names have a given and a family part, in that order | `basics.name` is the full name, kept exactly as written and never split. Given and family parts are optional, separate fields used only by formats that demand them. Mononyms work. An `altName` field holds a name in another script. |
| Names are Latin, short, or written in one script | The PDF shapes about 30 scripts and falls back per character. Bidirectional text and complex shaping are handled. |
| Addresses have a street, number, ZIP and state | The address is free-form and multi-line. Every location field is optional, and nothing is reordered into one country's format. |
| Everyone has a phone with a country code, an email, a website or a photo | Every contact field is optional. The photo is off unless you add one, and a hint notes it is discouraged in some countries. |
| Birth date and nationality belong on a CV | Both are optional, and a hint says many countries discourage them. You can list several nationalities. |
| Gender is one of two values, and every form needs it | `basics.gender` is optional free text with no list or default. Only the Japanese 履歴書 prints it, because its 性別 field (itself optional) asks for it. There is no marital-status field. |
| A job has an employer and a start and end month | Organisation and dates are optional. Dates may be just a year, year and month, or a full date. Entries can overlap. Career breaks and caring work can be entered as normal entries. |
| People have one native language | Several languages can be marked native. CEFR self-assessment is per skill. |
| Occupations come from a fixed list | Job titles are free text. An optional ISCO-08 code or ESCO URI can be added. |
| Dates, numbers and country names look the same everywhere | Formatting uses `Intl` with the resume's BCP 47 locale. Country and language names are localised. List separators are locale-aware: `، ` in Arabic and `、` in Chinese and Japanese. |
| Text runs left to right | RTL is detected from the locale or can be forced. Layouts use logical properties, and the PDF sets the R2L viewer preference. Email addresses, phone numbers and URLs are isolated as LTR runs. |
| Headings are in English | Built-in headings cover 21 languages, and each can be overridden. Section order and visibility are configurable. |
| Italics exist in every script | The app never forces italics on scripts that have none (CJK, Arabic, Indic and others). |

When a target format cannot represent something, the app shows a warning instead of silently changing the data. Examples: Europass forcing a given/family split, a phone number without a country code, or HR Open having no place for projects.

## Data model

The model is JSON Resume v1.0.0. The extra properties below are all optional. None is ever derived from another field: names are not split, readings are not generated, gender is not inferred, addresses are not reformatted.

| Property | Meaning |
|---|---|
| `basics.givenName`, `basics.familyName` | Explicit name parts; never derived from `name`. |
| `basics.altName`, `basics.pronouns` | Free text. |
| `basics.nameReading` | Reading of the name as you write it (the 履歴書's ふりがな). |
| `basics.gender` | Free text, no list and no default. Only the 履歴書 prints it (its 性別 field is optional); no other layout does. |
| `basics.birthDate`, `basics.nationalities[]` | Optional. Nationalities use ISO 3166 codes where possible. |
| `basics.location.address` | Free-form, multi-line address. |
| `basics.location.addressReading` | Reading of the address (ふりがな). |
| `basics.contactAddress` | `{ postalCode, address, addressReading, phone, email }`: a second contact address (the 履歴書's 連絡先), only if it differs. |
| `basics.application` | Data for one application: `position`, `announcementNumber`, `motivation` (志望の動機), `requests` (本人希望記入欄), `selfPR` (自己PR), `citizenship`, `veteransPreference`, `federalStatus` (US). |
| `work[].occupationCode` | ISCO-08 code or ESCO URI. |
| `work[].department`, `.employmentType`, `.payGrade`, `.salary` | Free text (e.g. `正社員`, `GS-2210-12`, `$98,000 per year`). |
| `work[].hoursPerWeek` | Number; US federal resumes require it. |
| `work[].supervisor` | `{ name, phone, mayContact: "yes" \| "no" }`. |
| `work[].startNote`, `.endNote` | Text of the 履歴書's 入社 / 退社 rows (e.g. `入職`, `一身上の都合により退社`). Without them the rows say 入社 / 退社; no reason is added for you. |
| `education[].status` | `completed`, `expected`, `withdrawn` or `enrolled` (卒業 / 卒業見込み / 中途退学 / 在学中, 졸업 / 졸업예정 / 중퇴 / 재학). |
| `education[].location`, `.credits` | Free text (e.g. `Adelphi, MD`, `120 semester hours`). |
| `certificates[].number` | Licence or certificate number. |
| `languages[].code`, `.native`, `.cefr{listening,reading,spokenInteraction,spokenProduction,writing}` | Language code, native flag and CEFR levels. |
| `meta.polyglotcv` | Presentation settings: `locale`, `direction`, `paper`, `accent`, `headings`, `order`, `hidden`, `showPhoto`, `layout` (PDF layout), `documentDate` (date printed on the forms; default today), `calendar` (`gregorian` or `japanese` era years), `jpOrder` (`reverse` or `chronological`, 職務経歴書), `blind` (Korean blind hiring: no school names), `signature` (`false` hides the German signature line), `signaturePlace`. |

JSON Resume forbids extra keys at the root, but allows them inside `basics`, inside items and inside `meta`, so the exported `resume.json` stays valid. The other formats don't map the fields above; JSON Resume (and so the PDF, ZIP and hResume, which embed it) keeps them.

## PDF layouts

Choose the layout under *Language & layout → PDF layout*; the PDF tab previews it, and the Export menu has one PDF item per layout (the ZIP contains the selected one). A national form's labels are in that form's language, whatever the resume language. Every layout embeds the five data files and keeps the note listing them at the bottom of the last page.

| Layout | What it follows | Never printed |
|---|---|---|
| Default | One column in the resume's language; mirrors for right-to-left scripts. | — |
| 履歴書 (Japan) | The Ministry of Health, Labour and Welfare's model form (厚生労働省履歴書様式例, 2021), A4 × 2: ふりがな, 年月日現在, photo box, 22 rows of 学歴・職歴 (入学 / 卒業 / 入社 / 退社 / 現在に至る / 以上), 6 rows of 免許・資格, 志望の動機, 本人希望記入欄. 性別 is printed only if you fill it in. Western years by default, era years (令和8) as an option. Rows that do not fit continue on an extra sheet, with a warning; the grid is never squeezed. | nationalities, pronouns, family or marital data |
| 職務経歴書 (Japan) | No official form; the usual order: 職務要約, 職務経歴 (期間 / 業務内容 per employer, newest first by default), 活かせる経験・知識・技術, 語学, 資格・免許, 自己PR, 以上. | photo, birth date, gender |
| 이력서 (Korea) | The standard resume (표준이력서): 인적사항, 주요 경력사항 (with months worked), 자격증 및 특기사항, 학력사항, 자기소개, confirmation line, date and signature. Blind mode (블라인드 채용) leaves out school names. | photo, birth date, gender, nationalities, family, physical or home-region data (채용절차법 Art. 4-3) |
| Federal resume (USA) | USAJOBS guidance: US Letter, 10 pt text, per job MM/YYYY dates, hours per week, series/grade, salary and supervisor (optional). Warns if it exceeds OPM's 2-page limit or a job has no hours per week. | photo, birth date or age, gender, pronouns, nationalities (only your own citizenship statement) |
| Lebenslauf (Germany) | Tabellarischer Lebenslauf: date column (MM/JJJJ – MM/JJJJ, seit MM/JJJJ), newest first, optional photo, optional Ort, Datum and signature line. | — (birth date and nationality only if you entered them) |

## Format mappings and known losses

- **Europass XML**
  - Rich text is stored as escaped HTML, as the Europass editor does.
  - Certificates, projects, awards, volunteering, interests and references become custom "Others" sections, and come back on import.
  - Phones need a country calling code. A number written in national form (`06 1234 5678`) gets it from your country under Location, else from the resume locale's region, using libphonenumber's metadata (trunk prefixes such as the Dutch `0` are dropped; Italy's leading `0` is kept). A warning shows the number as exported.
  - Europass stores only a given and a family name. The editor shows the words of your full name as buttons: tap the family name (or "No family name"). The app never splits a name on its own. Europass always displays "given family", so a family-first name (Japanese, Hungarian, …) shows reversed there; re-importing restores the order for hu, ja, ko, zh, vi, mn, km and my.
  - There is no official XSD. Output is validated against the community schema from [J0ker98/europass-cv](https://github.com/J0ker98/europass-cv) (`schema/`), which follows real editor exports. The official spec also lists `FormattedName` and project, referee and hobby elements, but the editor's importer isn't known to read them, so those items go into "Others" sections, which it does read.
- **Is there a Europass JSON-LD or JSON format?** No, for CVs. The current Europass CV format is the Candidate XML only; its official 160-page schema documentation (v3.0.0, 2020) mentions no JSON. The pre-2020 Europass v3 had a plain JSON format (no `@context`, so not JSON-LD), which the current editor no longer accepts. Europass's only JSON-LD is the European Learning Model used for signed digital credentials; it has no terms for work history, projects, publications, references or CEFR self-assessment.
- **Not supported, on purpose:** EURES CV XML (plain HR-XML 3.2 exchanged between public employment services; no public schema, and jobseekers can no longer upload to EURES since its accounts moved to Europass) and SETU (Dutch staffing messages; the only SETU CV schema is a 2013 draft). Neither can be used by an individual.
- **HR Open 4.3**
  - Languages are qualifications with the CEF dimension codes; the first native language is `person.primaryLanguage`, others are qualifications at level "Native".
  - Awards travel as certifications of type `award`; references as `RefereeType`.
  - 4.3 has nothing for projects, interests, an alternate-script name or pronouns. These are kept under explicitly prefixed keys (`x-projects`, `x-interests`, `x-alternateName`, `x-pronouns`). The schemas allow extra keys, so the file still validates; other software ignores them.
- **JSON-LD (schema.org)**
  - Work is an `EmployeeRole`, credentials are `EducationalOccupationalCredential`, and languages are `knowsLanguage`.
  - CEFR levels are `skills` `DefinedTerm`s (one per language and dimension, coded A1–C2, linked to the CEFR), since `knowsLanguage` has no levels.
  - What schema.org has no term for (interests, references, pronouns, structured awards, skill keywords) uses JSON Resume's property names under a `jr:` prefix in the `@context`, so the round trip is lossless. Structured `jr:` values are JSON literals (`@json`), so their keys don't become schema.org properties.
- **hResume**
  - Uses both microformats2 `h-resume` and the classic hResume classes.
  - Import prefers the embedded JSON and falls back to parsing the microformats.

## Validation

Every generated data file is validated in the browser after it is generated: on every export (PDF, ZIP or single file) and in the Formats tab. The result shows next to the format ("✓ Valid — validator" or the errors) and, when a file is not valid, in the notes above the preview. A failed validation never blocks an export, but you see it.

| Format | Validator | Official? |
|---|---|---|
| JSON Resume | The JSON Resume schema v1.0.0 (tag `v1.0.0` of jsonresume/resume-schema, draft-04), checked with [@cfworker/json-schema](https://github.com/cfworker/cfworker) | official schema |
| HR Open 4.3 | The HR Open Standards 4.3 JSON schemas: `CandidateType.json` and the 111 files it references. References are rewritten to absolute URIs, which also fixes the `../../common` vs `Common/` case mismatch in the official files | official schemas |
| Europass XML | libxml2's `xmllint` (WebAssembly, [xmllint-wasm](https://github.com/noppa/xmllint-wasm)) against the J0ker98 XSD | **unofficial**: Europass publishes no XSD |
| JSON-LD | [jsonld.js](https://github.com/digitalbazaar/jsonld.js) expansion in safe mode, with the schema.org context bundled (rebuilt from the release's term list; nothing is fetched). Then every type and property is checked against the schema.org vocabulary, including whether the property is expected on that type (Role nodes may carry the property they qualify). `jr:` terms are expected extensions | schema.org publishes no offline validator; the online one is validator.schema.org |
| hResume | The official microformats2 parser ([microformats-parser](https://github.com/microformats/microformats-parser)) must find exactly one `h-resume` with a name and contact `h-card`, and the same number of experience, education and skill entries as the embedded JSON Resume. The WHATWG HTML parser (parse5) must report no parse errors | official parser |

The libraries and schemas are vendored in `js/vendor/` (about 0.95 MB in all, 0.4 MB gzipped; the Europass validator is the bulk of it, a 0.78 MB WebAssembly build of libxml2 stored gzipped). They work offline, from `file://` and in the single-file build. To rebuild them:

```bash
npm install --prefix /tmp/v esbuild@0.24 @cfworker/json-schema@4 jsonld@9 microformats-parser@2 xmllint-wasm@5 resume-schema@1.0.1
node tools/build-validators.mjs --modules /tmp/v/node_modules --hropen path/to/hropen-4.3-json \
  --europass path/to/europass-cv/schema --schemaorg path/to/schemaorg/data/releases/30.1
```

`--hropen` is the HR Open 4.3 JSON release (folders `Common/` and `Recruiting/`). `--europass` is the `schema/` folder of J0ker98/europass-cv, with its `LICENSE` copied in. `--schemaorg` holds `schemaorg-current-https.jsonld` and `schemaorgcontext.jsonld` from github.com/schemaorg/schemaorg, plus that repository's `LICENSE`. The script checks that the context it rebuilds equals the official one.

## Fonts

Fonts are provided automatically; there is nothing to upload.
- **Built in:** Source Serif 4 and Source Sans 3, subset to Latin, Latin Extended, Greek and Cyrillic (SIL OFL 1.1).
- **Every other script:** `js/font-table.js` maps each of the 178 Unicode scripts to the Noto family that covers it (166 have one). Fonts are fetched only for the characters actually used, in this order: npm package mirrors (jsDelivr, unpkg) of `@expo-google-fonts/*`, then the pinned `notofonts/notofonts.github.io` build (jsDelivr GitHub, raw.githubusercontent.com). Each download is checked against a pinned SHA-384 (Subresource Integrity), retried once, and kept in the browser's Cache Storage, so after first use it works offline. Han characters use the JP, SC, TC, HK or KR font chosen from the locale.
- **Mincho:** the Japanese 履歴書 and 職務経歴書 are set in Noto Serif JP (a Mincho design) with Source Serif for Latin text, as these forms are customarily printed; other Japanese text uses Noto Sans JP.
- **Prefetch:** fonts are fetched in the background while you type, and the on-screen preview uses the same fonts as the PDF.
- **Bold:** where a script's Noto font has no bold weight, the PDF draws a synthetic bold (outlines filled and stroked).
- **No free font yet:** Garay, Gurung Khema, Kirat Rai, Ol Onal, Tulu-Tigalari, Beria Erfe, Sidetic, Tai Yo, Tolong Siki and the Unicode 18 draft scripts have no Noto font. For those, the app looks for an installed font whose name mentions the script (the browser asks permission first), and otherwise says which characters were left out.
- **Self-hosting:** set `PCV.pdf.fontBase` to a folder that mirrors the sources (`e/<npm path>`, `N/<notofonts path>`, …) to try it first.

## Limitations

- Bidi is a simplified UAX #9: embedding levels and L2 reordering, but no isolate or override controls inside text.
- Line breaking uses `Intl.Segmenter`. There is no hyphenation and no justification.
- The PDF is PDF/A-3**u**, not PDF/A-3**a**: it is not tagged, so it makes no PDF/UA (accessibility) claim either.
- Whether the Europass editor imports a PDF made here (it reads `attachment.xml` from its own PDFs) is untested; importing the XML file itself works.
- Ongoing entries are those with no end date; there is no separate "present" flag.

## Tests

The test runs in headless Chromium through Playwright. For each sample (en, ar, ja, ko, de, us) and two stress cases, it:

- exports every format and round-trips each one;
- imports the PDF and ZIP losslessly;
- extracts PDF text and attachments;
- builds every PDF layout for suitable samples (plus era years, an overflowing 履歴書, blind mode, an over-long federal resume, right-to-left text and a photo), checks the extracted text for the form's labels, and checks that nothing the form leaves out is printed;
- exercises the UI.

```bash
node tests/e2e.mjs out/ path/to/node_modules/@expo-google-fonts
```

Set `PDFA_CHECK=/path/to/checker` to also validate the PDFs; the checker is called with a PDF path and must exit 0 when the file conforms (for example a wrapper around veraPDF with `--flavour 3u`).

The test also validates every exported file in the browser, together with a deliberately broken file per format, which must be reported invalid. Set any of these to also run the reference validators; the in-browser result must then agree with them:

| Variable | Runs |
|---|---|
| `JSONRESUME_VALIDATOR=path/to/node_modules/resume-schema` | the official JSON Resume validator (`resume-schema` 1.0.1 = schema v1.0.0, z-schema) |
| `HROPEN_SCHEMAS=path/to/hropen-4.3-json` | `python3 -I tests/validators/hropen-check.py` (python-jsonschema, with format checks) against the official HR Open 4.3 schemas |
| `EUROPASS_XSD=path/to/europass-cv/schema` | `xmllint --schema europass-candidate.xsd` |
| `VNU_JAR=path/to/vnu.jar` | the W3C Nu HTML Checker (`java -jar vnu.jar --errors-only`) on `hresume.html` |

The optional second argument serves CDN fonts from a local `node_modules/@expo-google-fonts` so the test runs offline; without it the fonts come from the real mirrors, which also checks their integrity hashes (this is what CI does). Set `PCV_PAGE=/abs/path/dist/polyglot-cv.html` to test the single-file build instead.

## Licences

- Vendored libraries: pdf-lib (MIT), @pdf-lib/fontkit (MIT), regenerator-runtime (MIT) and libphonenumber-js (MIT, with Google's metadata under Apache 2.0).
- Validators: @cfworker/json-schema (MIT); jsonld.js (BSD-3-Clause, with rdf-canonize BSD-3-Clause, canonicalize Apache 2.0, lru-cache and yallist ISC, setimmediate MIT); microformats-parser and parse5 (MIT, with entities BSD-2-Clause); xmllint-wasm and libxml2 (MIT). Each bundle's `*.LICENSE` file lists the packages inside it.
- Schemas: JSON Resume schema (MIT), HR Open Standards 4.3 schemas (HR Open licence agreement, `hropen-schemas.LICENSE.md`), the Europass XSD by Stefano Zeppieri / J0ker98 (CC BY 4.0, unmodified), and schema.org terms (CC BY-SA 3.0; repository Apache 2.0).
- Zopfli (Google, Apache 2.0) via @gfx/zopfli (Apache 2.0), bundled by `tools/build-zopfli.mjs`.
- The sRGB ICC profile in `js/pdf.js` is generated by `tools/make-srgb-icc.py` (CC0). Their licence files are in `js/vendor/`.
- Noto fonts downloaded at run time: SIL OFL 1.1.
- Fonts: SIL OFL 1.1, in `fonts/OFL.txt`.

## For AI agents

The app describes itself to agents in the current conventions:
- **`llms.txt`** (llmstxt.org v2.1) at the app root, linked from the page with `<link rel="describedby">`, plus `llms-full.txt`. It points to `agents/` (guide, data model, formats, tools) and `schemas/polyglot-cv.schema.json` (JSON Schema of the model: the official JSON Resume 1.0.0 schema plus the extensions).
- **WebMCP tools** (`js/agent.js`, W3C Web Machine Learning CG draft): in browsers that support `document.modelContext`, the page registers `get_instructions`, `get_schema`, `get_model`, `list_formats`, `get_warnings`, `set_model`, `apply_patch` (RFC 6902), `import_resume`, `set_settings`, `export_format` and `download`. Tools returning resume content are marked untrusted; tools that change data or download are marked consequential. They also work in the single-file build.
- **Agent Skill** (`skills/polyglot-cv/SKILL.md`, agentskills.io format) for agents that write or convert resumes.
- **`AGENTS.md`** for coding agents working on this repository.
- **schema.org `WebApplication`** metadata in the page head.
- Domain-anchored discovery files (`/.well-known/agent-skills/index.json`, `/.well-known/ard.json`) can only be written for a known domain: run `node tools/build-well-known.mjs <domain>` when deploying at a domain root.

Regenerate the agent files after editing `agents/*.md` or the schema with `node tools/build-agent-files.mjs`.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: it installs Chromium, veraPDF (from Maven Central, `tests/validators/verapdf-pom.xml`), the official JSON Resume validator, the W3C Nu HTML Checker and python-jsonschema; checks that generated agent files are up to date; builds the single file; and runs the whole test suite twice (source and single-file build) with every reference validator enabled. The single-file app and the test output (including every generated PDF) are uploaded as artifacts. The reference schemas it uses are in `tests/validators/` (HR Open 4.3 JSON schemas under the HR Open licence; the community Europass XSD, CC BY 4.0).


## Deployment

CI publishes the app at **https://portablecv.atarimae.dev** after the tests pass on `main`:

1. `node tools/build-single.mjs` builds the single-file app.
2. `node tools/build-site.mjs portablecv.atarimae.dev` assembles `site/`: the app as `index.html` (and `polyglot-cv.html` for download), the agent files, `/.well-known/agent-skills/` and `/.well-known/ard.json` for that domain, `_headers`, and **a mirror of every font** the app can use (about 143 MiB, each file checked against its pinned SHA-384). Served over HTTP(S), the app loads fonts from `fonts/mirror/` on its own origin first and only falls back to the public CDNs; from `file://` it uses the CDNs.
3. `wrangler deploy` (configuration in `wrangler.jsonc`) uploads `site/` as Cloudflare static assets on a Worker named `portablecv`, with `portablecv.atarimae.dev` as its custom domain.

The deploy job needs two repository secrets: `CLOUDFLARE_API_TOKEN` (a token with the *Edit Cloudflare Workers* permissions for the account and the `atarimae.dev` zone) and `CLOUDFLARE_ACCOUNT_ID`.
