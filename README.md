# Polyglot CV

Write your resume once and export it as:

| Format | Download | Name inside the PDF | Notes |
|---|---|---|---|
| **JSON Resume** v1.0.0 | `…-resume.json` | `resume.json` | The canonical model: every other format is derived from it. `resume.json` is the name JSON Resume's own tools expect. |
| **Europass** Candidate XML (2020+) | `…-europass-cv.xml` | `attachment.xml` | Imports into the Europass editor. `attachment.xml` is the name the Europass editor uses for the XML inside its own PDFs. |
| **HR Open Standards** 4.3 Candidate (JSON) | `…-hr-open-candidate.json` | `hr-open-candidate.json` | The successor to HR-XML. Validates against the 4.3 schemas. |
| **JSON-LD** (schema.org `Person`) | `…-schema-org-person.jsonld` | `schema-org-person.jsonld` | Europass has no JSON-LD CV format (see below), so this uses schema.org. |
| **hResume** / microformats2 `h-resume` | `…-hresume.html` | `hresume.html` | A standalone page that also embeds the JSON-LD and the JSON Resume. |
| **PDF/A-3a + PDF/UA-1** | `….pdf` | — | Typeset (default design or a national layout), tagged for accessibility and résumé parsers, with all five files above attached. |
| **Word document** (`.docx`, ISO/IEC 29500) | `….docx` | — | The PDF's layout, content, fonts and end note as an editable Word document, with all five files above as Custom XML parts (see [The Word document](#the-word-document)). |
| **Markdown** (`.md`, CommonMark + GFM) | `….md` | — | The same content in the same order as plain text, with all five files above in fenced code blocks at the end (see [The Markdown file](#the-markdown-file)). |
| **LinkedIn data export** | import only | — | The ZIP from LinkedIn's "Get a copy of your data"; LinkedIn cannot import anything back. Reads the profile and its sections (positions, education, skills, languages, certifications, courses, honors, test scores, projects, publications, patents, volunteering, recommendations received), restores the paragraphs and lists LinkedIn flattens into one line; says that Organizations (memberships) have no JSON Resume section; never reads messages, connections, ads, inferences, logins, verifications or job applications. |

No standard mandates a file name for resume data inside a PDF (unlike `factur-x.xml` for e-invoices), so each attachment uses either the name its own ecosystem uses or a name that contains the standard's name. The note at the bottom of the last page lists the standards by name, as plain text. The files themselves are document-level attachments, which viewers show in their attachments panel (each file once; there are no file-attachment annotations on the page).

The PDF is both a human-readable and a machine-readable resume:
- It conforms to **PDF/A-3a** (ISO 19005-3, level A) and **PDF/UA-1** (ISO 14289-1): fonts embedded, every glyph mapped to Unicode, sRGB output intent, XMP identification (`pdfaid:conformance` A, `pdfuaid:part` 1), and a complete structure tree. veraPDF validates every PDF the tests make against both.
- It is **tagged** (following the PDF Association's Well-Tagged PDF guidance where it adds to PDF/UA-1): a `Document` with headings that never skip a level (`H1` the name or the form's title, `H2` sections, `H3` entries), `Sect` and `Div` groups, `P`, lists (`L` / `LI` / `Lbl` / `LBody`), tables for the forms (履歴書 and 이력서 grids, the Lebenslauf's personal data, the 職務経歴書's 期間 | 業務内容 boxes: `Table` / `TR` / `TH` with `Scope` / `TD`, `ColSpan` and `RowSpan` where cells span), the photo a `Figure` with alternative text ("Photo of …"), links `Link` elements around their annotations (with `Contents`; a phone number links to its `tel:` URI, see [Phone numbers](#phone-numbers)); rules, frames, page numbers and running footers are artifacts; tab order follows the structure; the title shows in the window bar.
- **Languages:** `/Lang` is the CV's language; with none set it is `und` (undetermined: PDF/UA needs the language of all text to be determinable, and RFC 5646 reserves `und` for exactly that case). Text in another language says so: a national form's own words (Japanese, Korean, English, German) when the CV is in another language, built-in headings that fall back to English.
- **Text for résumé parsers:** the content stream holds the text in reading order (name and contact first; an entry's title, then its dates, organisation and text; a list label before its item; a form's labels before their values), so parsers that ignore the tags read it whole. Words are separated by real spaces (no-break spaces map to spaces; the space a line broke at is kept, invisibly; a word gap is always a little wider than 0.2 em, the threshold below which pdftotext 25 and later join words — Source Sans's space is exactly 0.2 em, so the letter after it moves by 0.0005 em); ligatures map to their letters; letter-spaced text (the default design's headings and headline, the forms' spaced titles) carries its spacing in the glyph advances of a font instance of its own, not as gaps (`Tc`), so extractors read `EXPERIENCE`, not `E X P E R I E N C E` (the same holds for the forms' widely set words, 氏名 and 근무처, 제목, 내용, which read whole); running elements (page numbers, running headers and footers, a table header or label drawn again on a later page) and form furniture (the 履歴書's empty photo box instructions) are artifacts drawn as the glyphs' outlines, so they look the same but are no text: extractors that ignore the tags do not read them on every page, in the middle of the content; marks that stand for no character (Arabic dots) are drawn apart from the text, so words are never broken up; right-to-left text is drawn in visual order, as readers expect, and listed in reading order in the structure.
- Its text copies out correctly, including Arabic, Hebrew, Devanagari, Thai, CJK and emoji.
- The five data files are PDF/A-3 associated files, with `AFRelationship` `Source` (JSON Resume) or `Alternative` (the others).
- Sections are kept on one page when they fit on a page; longer sections break between entries, never inside an entry's heading.
- Separator lines sit at fixed distances from the text above and below them, whatever the content.
- Exports are compressed with Zopfli: still ordinary Deflate (readable by every PDF reader and unzip tool), about 4–5 % smaller than zlib's best level. The ZIP uses Deflate per file (stored when that doesn't help) and names the app version in its comment.
- Characters no XML document may hold (C0 controls other than tab and line breaks, such as `\v` and `\f` from pasted text; unpaired surrogates) are dropped from every export, so the PDF's attachments and the Word document's parts stay well-formed and identical.
- Every exported file names the app version that wrote it (`Polyglot CV x.y.z`): JSON Resume `meta.polyglotcv.generator`, HR Open `documentId.schemeVersionId`, Europass an XML comment (its schema has no slot), JSON-LD `jr:meta`, HTML `<meta name="generator">`, PDF Creator / `xmp:CreatorTool`, Word document `docProps/app.xml` `Application` and the `Generator` custom property, Markdown file its last line (`[//]: # "Polyglot CV x.y.z"`, when it carries the data).

Any of these files can be imported again: the PDF, the Word document, the Markdown file, a ZIP of all formats, any single JSON or XML file, or the HTML page. You can then edit the resume and export it again. Importing a PDF, Word document, Markdown file or ZIP made here is lossless, because it reads the embedded `resume.json`. A Word document or Markdown file made elsewhere, or one exported without the machine-readable data, carries no resume data; the app says so.

**Without the machine-readable data.** *Export → Include machine-readable data* (on by default) decides whether the PDF, the Word document and the Markdown file carry the five data files. Switched off, the PDF has no attachments, no `AF` array and no end note (and is still PDF/A-3a + PDF/UA-1), the Word document has no Custom XML parts and no end note, and the Markdown file is the CV's text alone. The choice is kept with your document (`meta.polyglotcv.embedData: false`, in the master document and backups, never in a CV's exports) and applies to every CV, for downloading and sharing alike. The ZIP always holds the five data files on their own; its PDF, Word document and Markdown file follow the choice. Such files cannot be imported back; the app says so.

## The Word document

*Export → Word (.docx)* writes the open CV as a Word document (`js/docx.js`, one `js/docx-layouts/<id>.js` per layout), generated in the browser as hand-written WordprocessingML zipped with the app's own ZIP writer: no library, so it works from `file://` and in the single-file build.

- **Same layout:** the page size, margins, faces, sizes, colours and section order of the PDF. In the default design a section title is a Heading 2 paragraph of its own in the heading column, above the section's content (the PDF sets it beside the first line; a paragraph of its own is what navigation panes, converters and résumé parsers recognise as a section); an entry's dates sit at the end of its title line on a right tab; bullets are real Word lists. The national forms (履歴書, 職務経歴書, 이력서, federal resume, Lebenslauf) are Word tables on the PDF's grids (the forms' column widths, frames, dotted and double rules, shaded label cells, the photo in the photo box).
- **Robust before exact:** no line or table row has a fixed or reduced height, so no engine clips text, whatever font it substitutes: a line is at least the PDF's leading, and taller where the font asks for more (Source Sans 3's own line height is 1.42 em against the federal resume's 1.3; Arabic and CJK fonts ask for 1.45–2.1 em), so a document can run up to a page longer than the PDF in a word processor (the tests allow one page and report which). Tables have fixed column widths and minimum row heights that give back their rules' width (Word, and LibreOffice from 25.8, add a row's borders to its height); the photo is an inline picture (in a borderless table beside the header where the design puts it at the side); the only field is the page number in the footer (a simple field); the end note keeps with a short last paragraph or table row before it, so it does not stand alone on a page.
- **Same content:** exactly what the PDF prints (the same materialised CV and privacy rules), and the same end note, naming this document's format.
- **Same fonts:** each character gets the font the PDF uses (Source Serif 4 / Source Sans 3, the Noto family of its script; Mincho for the Japanese forms). The fonts are embedded (`w:embedTrueTypeFonts`, obfuscated as ECMA-376 Part 1 §17.8.1 requires), so Word and LibreOffice render the document as designed: the app's own Source faces whole, the per-script Noto fonts subset to the document's characters (glyph ids kept, so their OpenType shaping still works; `w:saveSubsetFonts`). Without the fonts the document still reads and lays out with substitutes. Embedding and subsetting are allowed by the SIL Open Font License 1.1 of every font used (each font keeps its own name table, with its copyright and licence; a subset embedded in a document is not a Modified Version that would have to drop a Reserved Font Name).
- **Same machine-readable data:** the five files the PDF attaches, byte for byte, as Custom XML parts (`customXml/item1.xml` … `item5.xml`, related from the main document, each with its `itemProps` part). No standard defines how JSON Resume, Europass or HR Open travel inside OOXML, so this uses ECMA-376's generic Custom XML Data Storage: the Europass XML is a part as it is; the JSON, JSON-LD and HTML files are wrapped as `<pcv:file xmlns:pcv="urn:polyglotcv:file" name="resume.json" mime="application/json" standard="JSON Resume 1.0.0" …><![CDATA[…]]></pcv:file>` (a `]]>` inside is split across two CDATA sections). Word and LibreOffice keep these parts when they save the document. `docProps/app.xml` (`Application`) and `docProps/custom.xml` (`Generator`, and one property per part) name the app version; `docProps/core.xml` has the title, the person as creator and the language.
- **Text for dumb extractors:** document order is reading order; words are separated by real spaces; letter-spacing is a run property (the text holds whole words); headings use Heading 1–3; no text boxes, frames, floating objects, alternate content, complex fields or hidden text; no header, and the footer holds only the page number (not the PDF's running "name — title"), so extractors that read headers and footers repeat nothing; links are hyperlinks with their visible text (a phone number one to its `tel:` URI); languages are set (`w:lang`, East Asian and right-to-left languages, `w:bidi` paragraphs and `w:rtl` runs for right-to-left text). The tests read every DOCX with python-docx, docx2txt, mammoth, pandoc and LibreOffice's text export.

## The Markdown file

*Export → Markdown* writes the open CV as a Markdown file (`js/markdown.js`): UTF-8, LF line ends, CommonMark that every GitHub Flavored Markdown renderer reads the same way.

- **Same content, same order:** each layout's fields in the order its PDF and Word document print them — the default design's sections in the CV's order; the federal resume, Lebenslauf (an entry's dates first, as in its date column), 職務経歴書, 履歴書 and 이력서 in their own order and words. Grids become headings, lists and, where they read well (the 履歴書's year | month | text rows, the 이력서's short tables), pipe tables; rows a form leaves empty for handwriting are left out. No photo (Markdown has nowhere to keep it but a link).
- **For people and plain text readers first:** headings (`#` the name or the form's title, `##` sections, `###` entries), paragraphs and `-` lists; no raw HTML, no emphasis, no hard wrapping (a paragraph is one line). Every character of your text that Markdown would read as syntax is backslash-escaped where it would mean something — `*`, `_`, `` ` ``, `~`, `$` where a line holds two or more of one, `[` `]` where they could make a link, image, footnote, task box or wiki link, `<`, `&` before a character reference, `#` after a space, `==` and `%%` (Obsidian), `:smile:` shortcodes, and at the start of a line `>`, `-` and `+` lists, `1.`, and lines of `-` or `=` that would be a rule or a setext underline (`---`, `-- --`, `===`). A phone number is a link to its `tel:` URI (`[+44 20 7946 0000](tel:+442079460000)`). A web address in your text is written as an autolink (`<https://…>`), with nothing escaped inside it — so a plain text reader sees few backslashes and no renderer changes what you wrote (tested with adversarial text in markdown-it, CommonMark and pandoc).
- **The machine-readable data at the end, clearly apart:** after the CV, a thematic break (`* * *`), the end note ("Machine-readable versions embedded in this Markdown: JSON Resume · Europass · HR Open · schema.org · hResume"), then for each of the PDF's five files a line naming it and a fenced code block whose info string is its language and file name (```` ```json resume.json ````), holding the file byte for byte as the PDF attaches it (compact: one line per JSON file, so plain text readers are not flooded). The photo, a data URL often 100 KB long, is kept in `resume.json` only (the block import reads); the other four blocks leave it out, and the end note says so ("photo kept in resume.json only"). The PDF's and Word document's attachments are unchanged. The fence is one backtick longer than the longest run of backticks in the file (at least three), so nothing inside can close it. The last line, `[//]: # "Polyglot CV x.y.z"`, names the app version; no renderer shows it.
- **Why no YAML front matter:** renderers without front-matter support (CommonMark's own, markdown-it, many viewers) show it as a rule and a heading above your name; and no standard says how résumé data travels in Markdown (JSON Resume and the Markdown résumé tools use separate files). Why no `<details>`: it is raw HTML, shown as text where HTML is off (markdown-it's default, chat apps, plain text). The fenced blocks render as code everywhere and read back exactly.
- **Import:** a Markdown file made here imports losslessly from its `resume.json` block; its text is not read (changes made to it are not imported).

There is no login and no backend. Your data stays in `localStorage` and never leaves the browser. The one exception is fonts for scripts outside Latin, Greek and Cyrillic, which are downloaded automatically (see [Fonts](#fonts)); no resume text is sent with those requests.

**Saving.** Edits are saved in this browser shortly after you type (key `polyglotcv:v2`), and at once when the page is hidden or closed. The stored document carries a save stamp (`meta.polyglotcv.stored`: revision, tab, time; storage only, never in backups or exports), so two open tabs never overwrite each other silently: a tab with no unsaved edits shows what another tab saved; a tab with unsaved edits saves nothing and asks, in a notice that says when the other tab saved, whether to *Load the other tab’s version* (with an *Undo* until the document changes again) or *Keep mine* (which never overwrites a save newer than the one it was offered against: the notice asks again). A tab reads the stamp again before every save and whenever it comes back (focus, shown again, restored from the back/forward cache), since storage events can be missed; two saves of the same revision at once are treated as a conflict too. Leaving a tab during a conflict with unsaved edits asks first. Stored data that cannot be read is copied to `polyglotcv:v2:unreadable` before it is replaced.

**Opened from a file (`file://`).** Chrome, Edge and other Chromium browsers now and then (about one load in 20–40 in our tests) open a local file with an empty storage area of its own: the app then starts as if nothing were saved, and edits made in that load are not kept, while a reload reads the saved CV again. No app can make that storage reliable, so from `file://` the welcome (shown when nothing is stored) says to reload if a CV was saved; a load known to be such an empty one says so in a notice with a *Reload page* button, saves nothing (the status says edits in it are not kept; leaving or reloading with edits asks first and offers *Back up everything*; *Start fresh here*, after a confirmation, is the only way out of this state, for storage that is really empty, e.g. after clearing site data) (known when the tab had a saved CV before, which `sessionStorage` remembers, or when another open tab answers over `BroadcastChannel` that it has one); and the editing bar keeps a quiet *Back up everything* hint. For dependable storage, use the hosted or installed app, or keep a backup.

## Using the app

**One master CV, many CVs.** The *master CV* holds everything about you, in your main language. For each job, country or language you make a *derived CV* (the title menu at the top: **New CV for an application…**, or Duplicate, Rename, Delete under *This CV*). A derived CV starts from the master and:

- **chooses what to show:** each entry and each bullet has *Show in this CV*; entries you add to the master later are offered as *New — show here?* and shown until you decide;
- **tailors fields:** hover or focus a field and press **Tailor** to write a version for this CV only (*Edited for this CV*, with *Use master version* to go back). If the master text changes afterwards, the tailored field is flagged *to review*;
- **translates:** a CV in another language prints the master's translations; **Translate** on a field adds one (untranslated fields show the master text greyed). A translation made from text that has since changed is flagged for review;
- **has its own settings:** the **This CV** panel holds its layout and its options (paper, accent, photo, address detail, section order and headings, the Japanese, Korean, US and German form options), which name comes first, and the sensitive disclosures it may print (off by default: the person decides per CV). The application text (position, motivation, 自己PR, 자기소개서 answers, …) belongs to the CV too: it is edited in the form where the CV's layout prints it, marked *This CV only*.

Typing in the form goes to the master by default, so a fix reaches every CV. Moving an entry or a bullet (↑/↓) in a CV view changes that CV's order only (the master view moves the master's); removing one in a CV view removes it from the master, after you confirm. The master's language is set in the master view.

**Preview.** The *Preview* tab is the PDF itself, drawn with PDF.js and rebuilt after every edit; it keeps its scroll position and zoom. *Formats* shows every file the CV produces, with its validation result and warnings.

**Export panel.** Everything exported is the **open CV** only: its materialised content, never the other CVs, hidden entries, excluded sensitive fields, unused form-specific data or internal ids. Exporting from the master view follows the same rules (its sensitive disclosures are never exported; the master prints in the Default layout). The panel lists every package — *Documents*: the PDF (in the CV's layout), the Word document (same layout) and the Markdown file, with the *Include machine-readable data* switch that applies to these three; *Everything*: a ZIP of all files; *Data files*: each format on its own — each with **Download**, and **Share** where the device can share that kind of file (phones, tablets, some desktops; Android shares PDF, Word and ZIP files but not `.md` or `.json`, so the Markdown file and the data files offer **Share text** there, which shares their text — up to 64 KB: a longer text, as with a large photo, is offered as a file only). **⋯ → Back up everything** saves the master with every CV and translation as one JSON file (valid JSON Resume); *Import* reads it back and asks before replacing. Everything stays in this browser until you export.

**Field hints and warnings.** Every field has a placeholder showing the form to type (with a fictitious example: `2021-04`, `+44 20 7946 0000`, `https://…`, `de-CH`), and most have a hint (the **(i)** button next to it, readable by keyboard and screen reader) saying what it is for, where it prints and what is optional. Warnings about what a format or layout cannot hold ("Europass cannot hold pronouns", "履歴書 has room for 6 history rows", "exceeds 2 pages") appear as a small marked note under the field they come from, with no pop-up and no change of focus; warnings with no single field stay in the Warnings list, which links to the field.

**Dark mode** follows the system setting. Only the app is dark; the preview stays a white sheet. Controls are at least 44 px high and work with the keyboard, screen readers, touch and right-to-left text.

## Running it

- **Single file:** `dist/polyglot-cv.html`, built by `npm run build` (or download the `polyglot-cv` artifact of any CI run). Open it directly or host it anywhere; everything is inlined (about 6.5 MB, 2.3 MB gzipped).
- **From source:** serve the folder with any static server, or open `index.html` from disk. There is no build step.
- **Examples:** `examples/` holds PDFs generated from the built-in samples, one per layout. Each has the five data files attached.
- **Export panel:** the open CV as a PDF in its layout (Default, 履歴書, 職務経歴書, 이력서, US federal or Lebenslauf, chosen in *This CV*), as a Word document in the same layout, as a Markdown file, a ZIP of everything (with that PDF, Word document and Markdown file), or any single format; each can be downloaded, and shared where the device can share it. A non-modal dialog under the Export button (a sheet on phones): Tab or the arrow keys move through it, Space switches the data on or off, Escape closes it.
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

### Phone numbers

A phone field is printed as you wrote it. When its whole value is exactly one phone number it is also a tap-to-call link wherever a document prints it: the PDF (a link annotation in a `Link` structure element) and the Word document (a hyperlink) of every layout, the Markdown file (`[+44 20 7946 0000](tel:+442079460000)`) and hResume (`p-tel`). The phone fields are `basics.phone` (every layout), the 履歴書's 連絡先 phone (`basics.contactAddress.phone`) and the federal resume's supervisor phone (`work[].supervisor.phone`). Links are made from these fields only, never from other text and never from a `tel:` address typed into a web address field. The link is the number's RFC 3966 `tel:` URI, made by one function (`PCV.util.telHref`):

- `+` and the digits (7 to 15, E.164). Spaces, dashes, dots, brackets and slashes are separators (`030 / 123456` is one number). A `(0)` after the country code is dropped (`+44 (0)20 7946 0000` → `tel:+442079460000`). Digits of any script (full-width `０-９`, Arabic-Indic, Devanagari …) count as their ASCII digits, and bidi marks are ignored.
- A number without a country code keeps its digits, 6 to 15 (`(020) 7946 0000` → `tel:02079460000`). Phones, computers and PDF viewers dial it as a number of the country they are in. This deliberately deviates from RFC 3966, which requires a `;phone-context` on local numbers: dialers handle that parameter inconsistently, but they all accept bare digits. No country code is guessed from your address, because where you live does not say where your phone is registered, and a wrong guess would be a link that rings someone else.
- An extension written with a whole-word mark (`ext.`, `extension`, `x`, `#`, `内線`, `내선`, `Durchwahl`, `Nebenstelle`, `poste`, `int.`, or `;ext=` itself) becomes `;ext=…` (`+1 202 555 0143 ext. 12` → `tel:+12025550143;ext=12`). Dialers that ignore the parameter still dial the number.
- Anything else gets no link, because a wrong link that looks right is worse than none. That covers labels (`Tel.`, `Fax`, `Mobile:`), notes (`(mobile)`), two numbers (`555 0101 555 0102`), a short tail after a slash or a spaced dash (`+49 30 123456 / 78`, `+49 30 123456 - 78`), more than 15 digits, years and dates (`2020-2023`, `2023 2024`), and words. The whole value must be the one number; a field value printed twice in one line is not linked (which one is the field is not known). The form then shows a note under the field: put one phone number there to make it a tap-to-call link.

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
| `basics.application` | Data for one application: `position`, `announcementNumber`, `motivation` (志望の動機; 자기소개서 question 1), `requests` (本人希望記入欄), `selfPR` (自己PR), `citizenship`, `veteransPreference`, `federalStatus` (US); for the Korean form `applicantType` (`new` \| `experienced`: 신입/경력), `veteranNumber` (보훈번호), `disability` `{ type, degree, number }` (장애종별, 장애 정도, 장애인 등록번호), `lowIncome` (`basicLivelihood` \| `singleParent`: 저소득층 여부) and `expertise`, `resourcefulness`, `challenge`, `collaboration` (자기소개서 questions 2–5). Printed only as entered. |
| `work[].occupationCode` | ISCO-08 code or ESCO URI. |
| `work[].department`, `.employmentType`, `.payGrade`, `.salary` | Free text (e.g. `正社員`, `GS-2210-12`, `$98,000 per year`). |
| `work[].hoursPerWeek` | Number; US federal resumes require it. |
| `work[].supervisor` | `{ name, phone, mayContact: "yes" \| "no" }`. |
| `work[].startNote`, `.endNote` | Text of the 履歴書's 入社 / 退社 rows (e.g. `入職`, `一身上の都合により退社`). Without them the rows say 入社 / 退社; no reason is added for you. The 職務経歴書 prints `endNote` as its 退職理由. |
| `work[].category` | Free text, the kind of work (e.g. `営業`); the 職務経歴書's キャリア式 groups jobs by it. (JSON Resume's own `work[].description` is printed as its 事業内容.) |
| `education[].status` | `completed`, `expected`, `withdrawn`, `enrolled` or `coursework` (卒業 / 卒業見込み / 中途退学 / 在学中 / 単位取得満期退学; the Korean form's 졸업 / 재학 / 수료). |
| `education[].level` | `secondary`, `shortCycle`, `bachelor`, `master`, `doctorate` (ISCED 2011 levels 3, 5, 6, 7, 8) or `nonFormal` (training, courses): the Korean form's 학력사항 rows (고등학교 … 대학원(박사)) and 직업훈련 및 기타 교육. |
| `education[].location`, `.credits` | Free text (e.g. `Adelphi, MD`, `120 semester hours`). |
| `certificates[].number` | Licence or certificate number. |
| `languages[].code`, `.native`, `.cefr{listening,reading,spokenInteraction,spokenProduction,writing}` | Language code, native flag and CEFR levels. |
| `id`, `_ids` | Internal stable ids of entries and of the strings in their lists, in the master document and backups only (never in a CV's exports). |
| `meta.polyglotcv.cvs[]`, `.i18n`, `.nameSplit` | The derived CVs of the master (settings, selection, order, tailored fields, application text, sensitive-field switches), the master's translations and its family-name choices. Only in the master document ("Back up everything", the stored data), never in a CV's exports. See `agents/data-model.md` and the schema. |
| `meta.polyglotcv` | Presentation settings (the master's; each CV has its own in `cvs[].settings`): `locale`, `direction`, `paper`, `accent`, `headings`, `order`, `hidden`, `showPhoto`, `layout` (PDF layout), `documentDate` (date printed on the forms; default today), `calendar` (`gregorian` or `japanese` era years), `jpOrder` (職務経歴書: `chronological` 編年体式, the default; `reverse` 逆編年体式; `career` キャリア式), `blind` (Korean public-sector blind hiring: no 학력사항), `signature` (`false` hides the German signature line), `signaturePlace`. |

A CV's export (every file the Export panel makes) is that one CV materialised: the master text in the CV's language, with its tailored fields, its selection and order, its application text and settings, and nothing it does not print. A backup is the whole document and is still a valid JSON Resume.

JSON Resume forbids extra keys at the root, but allows them inside `basics`, inside items and inside `meta`, so the exported `resume.json` stays valid. The other formats don't map the fields above; JSON Resume (and so the PDF, ZIP and hResume, which embed it) keeps them.

## PDF layouts

Choose the layout in the *This CV* panel (at the end of the form; the *This CV* button in the bar jumps to it) → *Layout*; the Preview shows its PDF, and the Export panel's PDF, Word document and Markdown file (and the ZIP) use it. A national form's labels are in that form's language, whatever the resume language. Every layout embeds the five data files and keeps the note listing them at the bottom of the last page.

| Layout | What it follows | Never printed |
|---|---|---|
| Default | One column in the resume's language; mirrors for right-to-left scripts. | — |
| 履歴書 (Japan) | The Ministry of Health, Labour and Welfare's model form (厚生労働省履歴書様式例, 2021), A4 × 2: ふりがな, 年月日現在, photo box (sizes left blank, as on the form), dotted ふりがな and 年｜月 rules, 22 rows of 学歴・職歴 (入学 / 卒業 / 入社 / 退社 / 現在に至る / 以上), 6 rows of 免許・資格, 志望の動機, 本人希望記入欄. 性別 is printed only if you fill it in. Western years by default, era years (令和8) as an option. Rows that do not fit continue on an extra sheet, with a warning; the grid is never squeezed. | nationalities, pronouns, family or marital data |
| 職務経歴書 (Japan) | No official form; Hello Work's guide 「職務経歴書の書き方」: A4, 10.5 pt text, wide left margin; 標題, 日付, 氏名 (and phone, e-mail), 応募職種, 職務要約, 職務経歴 (per employer: 期間 with its length, (雇用形態), 事業内容, 所属・役職, 業務内容, 【実績】, 退職理由) as 編年体式 (oldest first, the guide's default), 逆編年体式 or キャリア式 (grouped by kind of work, after a ■略歴), 活かせる能力, 語学力, 資格・免許, プロジェクト経験, 受賞, 自己PR, 以上. | photo, birth date, age, gender |
| 이력서 (Korea) | The Ministry of Employment and Labor's standard forms (기초심사자료 표준양식, 2025): 응시원서[이력서 포함] (구분, 지원직무, 접수번호 left for the employer, 성명 한글/영문, 주소, 연락처, 주요 경력사항, 자격증, 학력사항 as ■ level / 전공 / 재학·수료·졸업 with no school names or dates, 직업훈련 및 기타 교육, 취업지원 대상자 여부, 장애인 여부); 기본 사항 details (근무처(부서), 근무기간 with months worked, newest first); 필요시 추가사항 only where filled in (연구실적, 수상 실적, 기타 실적·능력, 저소득층 여부); 자기소개서 with its five questions. The form has no declaration or signature line. Blind mode (공공기관 블라인드 채용) also leaves out 학력사항. | photo, birth date, gender, nationalities, school names, family, marital, physical or home-region data (채용절차법 Art. 4-3) |
| Federal resume (USA) | USAJOBS guidance: US Letter, 10 pt text, per job MM/YYYY dates, hours per week, series/grade, salary and supervisor (optional). Warns if it exceeds OPM's 2-page limit or a job has no hours per week. | photo, birth date or age, gender, pronouns, nationalities (only your own citizenship statement) |
| Lebenslauf (Germany) | Tabellarischer Lebenslauf: date column (MM/JJJJ – MM/JJJJ, seit MM/JJJJ), newest first, optional photo, optional Ort, Datum and signature line. | — (birth date and nationality only if you entered them) |

## Format mappings and known losses

- **Europass XML**
  - Rich text is stored as escaped HTML, as the Europass editor does.
  - Certificates, projects, awards, volunteering, interests and references become custom "Others" sections, and come back on import.
  - Phones need a country calling code. A number written in national form (`07700 900123`) gets it from your country under Location, else from the resume locale's region, using libphonenumber's metadata (trunk prefixes such as the British `0` are dropped; Italy's leading `0` is kept). A warning shows the number as exported.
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

| Word document | The Open XML SDK's validator (`DocumentFormat.OpenXml` 3.3, Microsoft's reference implementation of ISO/IEC 29500, Transitional schemas plus the semantic constraints) in the test suite (`DOCX_CHECK`); LibreOffice must open and convert it | official reference implementation (test suite only, not in the browser) |

**PDF.js** (`pdfjs-dist` 3.11.174, legacy build, Apache 2.0) draws the Preview on every device (a browser's own PDF viewer would jump back to page 1 on every rebuild). It is copied unmodified from the npm package into `js/vendor/pdfjs/` (`pdf.min.js`, `pdf.worker.min.js`, `LICENSE`) and loaded only on first use: `index.html` loads it from that folder; `tools/build-single.mjs` inlines both files into `dist/polyglot-cv.html` as inert `<script type="text/plain">` blocks that `js/preview.js` runs through a `blob:` URL, so the single file (and the deployed site, which serves it) needs nothing else, offline included. The 3.x line is the last with classic (non-module) scripts, which `file://` needs; documents are opened with `isEvalSupported: false` (the fix for CVE-2024-4367 in that line), and the Preview only ever shows PDFs the app has just made. To update: `npm pack pdfjs-dist@<version>`, copy `legacy/build/pdf.min.js`, `legacy/build/pdf.worker.min.js` and `LICENSE`, and update `VERSION` in `js/preview.js`.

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
- **Microtypography** (after LaTeX's `microtype`, `js/microtype.js`): kerning and ligatures from the fonts; character protrusion at both margins (microtype's default tables: punctuation, quotes, dashes and some Latin and Cyrillic letters hang slightly into the margin; mirrored for right-to-left lines; none in Chinese, Japanese and Korean documents). A line may take in what hangs into the margin, so lines break as before or slightly later, never into more lines. Text is set ragged-right, so microtype's font expansion (which only acts on justified lines) is not used.
- **Self-hosting:** set `PCV.pdf.fontBase` to a folder that mirrors the sources (`e/<npm path>`, `N/<notofonts path>`, …) to try it first.

## Limitations

- Bidi is a simplified UAX #9: embedding levels and L2 reordering, but no isolate or override controls inside text.
- Line breaking uses `Intl.Segmenter`. There is no hyphenation and no justification.
- The PDF is PDF 1.7 (PDF/A-3 is based on it), so it cannot claim Well-Tagged PDF (WTPDF 1.0 is PDF 2.0: namespaces, PDF Declarations); its tagging follows WTPDF's guidance where PDF/UA-1 allows.
- `pdftotext -raw` lists right-to-left text in visual order (the order it is drawn in, as PDF readers expect); its other modes, and readers that use the tags, give reading order.
- Whether the Europass editor imports a PDF made here (it reads `attachment.xml` from its own PDFs) is untested; importing the XML file itself works.
- Ongoing entries are those with no end date; there is no separate "present" flag.
- The Word document is checked with the Open XML SDK, LibreOffice, python-docx, docx2txt, mammoth and pandoc; Word itself is not part of the tests. Word lays text out itself, so line breaks (and, rarely, page breaks) can differ from the PDF; the PDF stays the reference rendering.
- Page numbers in the footer use Western digits in every language (the PDF writes Arabic-Indic ones for Arabic): Word has page-number formats for Arabic-Indic digits but no field switch for the total page count, and mixed digits would be worse.
- Korean text wraps between words (어절), the convention of Word, LibreOffice and Korean typography; the PDF breaks between syllables, so line breaks in Korean answers can differ.
- Word, and LibreOffice from 25.8 (which emulates it), set lines 27 % taller in a font that declares a Chinese, Japanese or Korean code page. The Noto CJK subsets embedded in the Word document do not declare those code pages (OS/2 `ulCodePageRange1` bits 17–21 cleared; nothing else of the font changes, and the Noto fonts carry no Reserved Font Name), so their lines keep the PDF's leading and the forms keep their pages. A word processor that does not use the embedded fonts sets its own CJK font, with its own line height.
- LibreOffice (24.2) ignores `w:autoSpaceDE` / `w:autoSpaceDN` on import and adds a little space between Chinese, Japanese or Korean text and Latin letters or digits (`2026 年`); Word honours the setting, as the PDF does.
- LibreOffice keeps the first embedded copy of a font family for its whole session: a second Word document from the app opened in the same session can show some characters of a per-script (Noto) font in a substitute font. Closing LibreOffice first avoids it.

## Tests

The test runs in headless Chromium through Playwright. For each sample (en, ar, ja, ko, de, us, and "Everything", which fills every field), the English sample with the sections some formats cannot hold as such (pronouns, projects, awards, interests, a national phone number) and two stress cases, it:

- exports every format and round-trips each one;
- imports the PDF and ZIP losslessly;
- builds the Markdown file for every sample in its own layout and the English, Arabic and "Everything" samples in every layout: UTF-8 and LF, the CV first and the data after a thematic break, no raw HTML (markdown-it and its CommonMark preset), every code block holding its file byte for byte (markdown-it, CommonMark, `pandoc -f gfm`), every value the layout prints whole and in order as a plain text reader, markdown-it and `pandoc -t plain` read it (`tests/pdf-text.mjs`), a lossless re-import; and adversarial text (every character Markdown reads as syntax) printing as written in every renderer;
- builds every layout without the machine-readable data: the PDF has no attachments, AF array or end note and stays PDF/A-3a + PDF/UA-1 (veraPDF), the Word document has no Custom XML parts and stays valid (Open XML SDK); importing such files says they carry no data;
- extracts PDF text and attachments;
- builds every PDF layout for suitable samples (plus era years, an overflowing 履歴書, blind mode, an over-long federal resume, right-to-left text and a photo), checks the extracted text for the form's labels, and checks that nothing the form leaves out is printed;
- reads the PDFs as résumé parsers do (`tests/pdf-text.mjs`), for every sample in its own layout and the English, Arabic and "Everything" samples in every layout: `pdftotext -raw` (content-stream order, no tags), PDF.js text in content-stream order, and the text in structure-tree order must each hold every value the layout prints, whole, with real spaces between words, no ligature or control characters, the name and contact first and each entry's values together; checks the elements each layout is tagged with, the form's words' `Lang`, and the photo's `Figure` and alternative text;
- for every sample in every layout, reads the PDF with `pdftotext` (with and without `-raw`), PDF.js and pdfminer.six: none may show a running element (page numbers, running headers and footers, a header drawn again) or a form's printed instructions or letters spaced apart (`E X P E R I E N C E`, `근 무 처`), and letter-spaced labels must read verbatim. `PDFTOTEXT_ALT=/path/to/pdftotext` adds a second pdftotext build (poppler 24 and 26 decide spaces differently; `tests/validators/poppler-alt.sh noble <dir>` fetches Ubuntu 24.04's, as CI does next to the runner's 26.x); pdfminer.six is read through `PDFMINER_PYTHON` (default `python3`), skipped when that Python lacks it (in CI a missing reader fails); the person's own text that looks wide-set ("홍 길 동") keeps its spaces; and every page with its artifacts as outlines is rendered (pdftocairo) against the same page with them as text: each band of the page holds the same ink;
- loads every sample through ⋯ → Samples… and checks that, once its preview PDF is built, it shows no warning, no note under a field and no invalid file. The exceptions are true limits: Europass shows the Japanese and Korean names given name first, and the last sample, "Everything (shows format warnings)", which fills every field, must show exactly its expected warnings (pronouns in Europass; projects, interests and awards in HR Open);
- exercises the UI.

```bash
node tests/e2e.mjs out/ path/to/node_modules/@expo-google-fonts
node tests/e2e.mjs out/ --jobs 4          # the same checks, 4 groups at a time in worker processes
```

The checks come in independent groups (`node tests/e2e.mjs x --list`): each runs in a fresh browser context and makes every file it reads, so any of them can run alone (`--group ui,phones`), in any order or side by side. `--jobs N` runs them in N worker processes (one browser each), the longest first, and prints each group's output when it ends; `--shard i/n` picks the i-th of n balanced, disjoint parts, and `--self-check` checks that every such split covers each group exactly once. `--subset build` picks the groups whose behaviour depends on how the app is built (storage over `file://` and http, the service worker and manifest, the Preview's PDF.js, the stylesheets as applied), which CI runs on the source app next to the full suite on the single file.

`node tests/parity.mjs out/` checks that the source app and the single file make the same files, byte for byte: with a fixed clock and seeded randomness, every sample (and an empty CV) in every layout as PDF, Word and Markdown, without the data and with maximum compression for some, and the five data files; and the same modules, layouts and WebMCP tools. Differences are written to `out/parity/`.

Set `PDFA_CHECK=/path/to/checker` to also validate the PDFs; the checker is called with the PDF paths a group made (several in one call) and must exit 0 when every file conforms to both PDF/A-3a and PDF/UA-1; when it does not, each file is checked on its own to name the ones that fail. `tests/validators/pdfa-check.sh` does that with veraPDF (set `VERAPDF_HOME`; CI installs veraPDF 1.28 through `tests/validators/verapdf-pom.xml`): by default it validates each file against the profiles it claims and requires `3a` and `ua1` among them, all files in one veraPDF run.

The test also validates every exported file in the browser, together with a deliberately broken file per format, which must be reported invalid. Set any of these to also run the reference validators; the in-browser result must then agree with them:

| Variable | Runs |
|---|---|
| `JSONRESUME_VALIDATOR=path/to/node_modules/resume-schema` | the official JSON Resume validator (`resume-schema` 1.0.1 = schema v1.0.0, z-schema) |
| `HROPEN_SCHEMAS=path/to/hropen-4.3-json` | `python3 -I tests/validators/hropen-check.py` (python-jsonschema, with format checks) against the official HR Open 4.3 schemas |
| `EUROPASS_XSD=path/to/europass-cv/schema` | `xmllint --schema europass-candidate.xsd` |
| `VNU_JAR=path/to/vnu.jar` | the W3C Nu HTML Checker (`java -jar vnu.jar --errors-only`) on `hresume.html` |
| `DOCX_CHECK=tests/validators/docx-check.sh` | the Open XML SDK validator on every Word document the test makes (`tests/validators/docx-check/`, built with the .NET 8 SDK on first use into `DOCX_CHECK_HOME`, default `.docx-check/`) |
| `SOFFICE=path/to/soffice` | LibreOffice (found on the `PATH` otherwise): converts each DOCX to PDF (page count, embedded fonts only, nothing substituted), to text, and without its embedded fonts; re-saves one and checks the Custom XML parts survive |

The Word documents are also read as dumb text extractors read them, each where installed: python-docx (document order, and `Document.paragraphs` alone) and docx2txt (`tests/validators/docx-text.py`), mammoth (`npm` dev dependency), `pandoc -t plain` and LibreOffice's text export. Each reading must hold every value the layout prints, whole, in order, with real spaces (the same checks as the PDF's text).

With `JSONRESUME_VALIDATOR` and python-jsonschema the test also validates the samples as documents (with their CVs, translations and ids), a backup and a CV export against `schemas/polyglot-cv.schema.json` (`tests/validators/schema-check.py`), and checks that a broken CV record is rejected.

The optional second argument serves CDN fonts from a local `node_modules/@expo-google-fonts` so the test runs offline; without it the fonts come from the real mirrors, which also checks their integrity hashes (this is what CI does). Set `PCV_PAGE=/abs/path/dist/polyglot-cv.html` to test the single-file build instead.

## Licences

- Vendored libraries: pdf-lib (MIT), @pdf-lib/fontkit (MIT), regenerator-runtime (MIT), libphonenumber-js (MIT, with Google's metadata under Apache 2.0) and PDF.js (Mozilla, Apache 2.0, `js/vendor/pdfjs/LICENSE`).
- Validators: @cfworker/json-schema (MIT); jsonld.js (BSD-3-Clause, with rdf-canonize BSD-3-Clause, canonicalize Apache 2.0, lru-cache and yallist ISC, setimmediate MIT); microformats-parser and parse5 (MIT, with entities BSD-2-Clause); xmllint-wasm and libxml2 (MIT). Each bundle's `*.LICENSE` file lists the packages inside it.
- Schemas: JSON Resume schema (MIT), HR Open Standards 4.3 schemas (HR Open licence agreement, `hropen-schemas.LICENSE.md`), the Europass XSD by Stefano Zeppieri / J0ker98 (CC BY 4.0, unmodified), and schema.org terms (CC BY-SA 3.0; repository Apache 2.0).
- HR Open Standards notices (required by §2.d and §2.e of the HR Open licence agreement; also in `tests/validators/hropen-4.3-json/NOTICE.md`):
  - Copyright (The HR Open Standards Consortium. All Rights Reserved. http://www.hropenstandards.org
  - This product implements and complies with the Version 4.3 Specifications as published by the HR Open Standards Consortium at http://www.hropenstandards.org
- Zopfli (Google, Apache 2.0) via @gfx/zopfli (Apache 2.0), bundled by `tools/build-zopfli.mjs`.
- The sRGB ICC profile in `js/pdf.js` is generated by `tools/make-srgb-icc.py` (CC0). Their licence files are in `js/vendor/`.
- Noto fonts downloaded at run time: SIL OFL 1.1.
- Fonts: SIL OFL 1.1, in `fonts/OFL.txt`. The Word document embeds them (the Noto fonts as subsets), as the OFL allows.
- Test-only: the Open XML SDK (`DocumentFormat.OpenXml`, MIT, fetched from NuGet by the validator build) mammoth (BSD-2-Clause) and markdown-it (MIT), npm dev dependencies.

## For AI agents

The app describes itself to agents in the current conventions:
- **`llms.txt`** (llmstxt.org v2.1) at the app root, linked from the page with `<link rel="describedby">`, plus `llms-full.txt`. It points to `agents/` (guide, data model, formats, tools) and `schemas/polyglot-cv.schema.json` (JSON Schema of the model: the official JSON Resume 1.0.0 schema plus the extensions).
- **WebMCP tools** (`js/agent.js`, W3C Web Machine Learning CG draft): in browsers that support `document.modelContext`, the page registers 15 tools: `get_instructions`, `get_schema`, `get_model`, `list_formats`, `get_warnings` (`{ message, path? }`), `set_model`, `apply_patch` (RFC 6902), `import_resume`, `set_settings`, `list_cvs`, `create_cv`, `switch_cv`, `tailor_field`, `export_format` and `download`. Reads and exports act on the open CV; `set_model`, `apply_patch` and `import_resume` change the master; `set_settings` and `tailor_field` the open derived CV. Tools returning resume content are marked untrusted; tools that change data or download are marked consequential. They also work in the single-file build.
- **Agent Skill** (`skills/polyglot-cv/SKILL.md`, agentskills.io format) for agents that write or convert resumes.
- **`AGENTS.md`** for coding agents working on this repository.
- **schema.org `WebApplication`** metadata in the page head.
- Domain-anchored discovery files (`/.well-known/agent-skills/index.json`, `/.well-known/ai-catalog.json`, plus `ard.json` with the same entries for compatibility) can only be written for a known domain: run `node tools/build-well-known.mjs <domain>` when deploying at a domain root.

Regenerate the agent files after editing `agents/*.md` or the schema with `node tools/build-agent-files.mjs`.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: it installs Chromium, veraPDF (from Maven Central, `tests/validators/verapdf-pom.xml`), the official JSON Resume validator, the W3C Nu HTML Checker and python-jsonschema; checks that generated agent files are up to date; builds the single file; installs the .NET SDK (Open XML SDK validator), LibreOffice, pandoc, python-docx and docx2txt; and runs the whole e2e suite once, on the single-file build, with every reference validator enabled and and, in the same pool of worker processes (`--jobs`, longest first), the unit tests, the build parity check (`tests/parity.mjs`) and the build-dependent groups on the source app (`--source`). The single-file app and the test output (including every generated PDF) are uploaded as artifacts. The reference schemas it uses are in `tests/validators/` (HR Open 4.3 JSON schemas under the HR Open licence; the community Europass XSD, CC BY 4.0).


## Deployment

CI publishes the app at **https://polyglotcv.atarimae.dev** after the tests pass on `main`:

1. `node tools/build-single.mjs` builds the single-file app.
2. `node tools/build-site.mjs polyglotcv.atarimae.dev` assembles `site/`: the app as `index.html` (and `polyglot-cv.html` for download), the agent files, `/.well-known/agent-skills/`, `/.well-known/ai-catalog.json` (linked with `<link rel="ai-catalog">`) and `/.well-known/ard.json` for that domain, `robots.txt` (`User-agent: *`, `Allow: /`, a `Content-Signal` line whose values are the `CONTENT_SIGNAL` constant in `tools/build-site.mjs`, and the sitemap), `sitemap.xml` (generated from the files actually emitted), `_headers`, and **a mirror of every font** the app can use (about 143 MiB, each file checked against its pinned SHA-384). The deployed app is marked `<meta name="pcv-fonts" content="same-origin">`: it loads fonts only from `fonts/mirror/` on its own origin and never contacts a third-party server. The downloadable single file (opened from `file://`), dev servers and deployments without the mirror use the public CDN mirrors instead. Before uploading, CI runs `tests/site-check.mjs`, which serves `site/` with every other host blocked, checks that the Preview draws the PDF (PDF.js inlined in the page, in a worker) and builds PDFs in every layout and many scripts.
3. `wrangler deploy` (configuration in `wrangler.jsonc`) uploads `site/` as Cloudflare static assets on a Worker named `polyglotcv`, with `polyglotcv.atarimae.dev` as its custom domain.
4. **Markdown for agents:** `node tools/cf-rules.mjs apply site` writes two zone Transform Rules (configuration in `tools/cf-rules.json`; wrangler cannot deploy zone rules): a URL rewrite that serves each HTML page's Markdown version (`/` → `/index.md`, written by `build-site.mjs`) at the page's own URL when the request's `Accept` asks for `text/markdown`, on `polyglotcv.atarimae.dev` only, and a response header rule that adds `Vary: Accept` to those URLs. The zone is shared: the script keeps every rule that is not its own (its own have a `ref` starting with `polyglotcv-md-`) and has Cloudflare validate the whole list (`dry_run=true`) before writing, and writes the `Vary` rule before the rewrite; `plan` does only the validation (without a token it prints the rules). The step runs after `wrangler deploy` and never blocks it: if it fails (for example a permission the token lacks, which the error names), the job stays green with an error annotation and a line in the job summary. Rollback: run the CI workflow on `main` by hand with `zone_rules` = `remove`, or locally `CLOUDFLARE_API_TOKEN=… node tools/cf-rules.mjs remove`; either deletes only this repository's rules. The rewrite runs before the Worker, so each variant is its own static asset with its own `Content-Type`, `ETag` and cache entry; `Vary: Accept` tells browsers and other caches the same; the service worker never caches a page as Markdown. After deploying, `node tools/cf-rules.mjs verify` checks the live site (HTML by default, Markdown for `Accept: text/markdown`, `Vary` on both, separate ETags, 304s per variant). Offline tests: `node tests/cf-rules.test.mjs`, `node tests/negotiation.mjs`.

**Cloudflare-managed robots.txt:** if the zone has Cloudflare's *Manage robots.txt* / AI Crawl Control feature on, Cloudflare serves its own robots.txt (a Content Signals comment block and its own rules) and prepends it to, or replaces, the file in `site/`. The built `robots.txt` only takes full effect when that feature is off or set to merge; check the live `/robots.txt` after the first deploy and change the zone setting in the Cloudflare dashboard if the two disagree.

The deploy job needs two repository secrets: `CLOUDFLARE_API_TOKEN` (a token with the *Edit Cloudflare Workers* permissions for the account and the `atarimae.dev` zone, plus *Zone → Transform Rules: Edit* and *Account → Account Rulesets: Read* for the zone rules; the zone is looked up by name, which needs *Zone → Zone: Read*, or set a `CLOUDFLARE_ZONE_ID` secret) and `CLOUDFLARE_ACCOUNT_ID`.

## Phones and installing

- **Phones and tablets:** below 900 px wide, an *Edit / Preview* switch shows one pane at a time, the page preview is scaled to the screen, form fields use one column and 16 px text (no zoom-on-focus), and menus fit the screen. The *Preview* is the PDF itself on every device, drawn by PDF.js at the screen's pixel density, with scrolling and pinch-zoom (Ctrl + wheel on desktop) that stay put while the PDF is rebuilt after each edit. Where the device can share files, *Export → Share* sends the PDF (or the Word document, the ZIP, …) straight to another app.
- **Install:** served over HTTPS, the app is a Progressive Web App (`manifest.webmanifest`, `sw.js`, `icons/`). Browsers offer *Install* / *Add to Home Screen*. Once installed or visited once, it works offline, fonts included.
- **Open and share files into the app:** an installed app opens resume files directly (`.json`, `.jsonld`, `.xml`, `.pdf`, `.docx`, `.md`, `.zip`, `.html`, through the manifest's file handlers), and on Android it appears in the share sheet for those files (share target), e.g. to import a LinkedIn export straight from the Downloads app.
- From `file://` (the downloaded single file) everything works except installing and offline caching, which browsers only allow over HTTPS. Chromium-based browsers keep a local file's storage less reliably (see *Opened from a file* above); keep a backup (⋯ → *Back up everything*).
