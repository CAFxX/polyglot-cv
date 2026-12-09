# Polyglot CV — UI rework: master CV and derived CVs

Status: design for approval (2026-12-08). Decided with the owner in a design workshop, reviewed by an independent UX
reviewer and a builder check. Items marked *[call]* were settled by Claude and accepted by the owner ("sgtm").

## Intent

Today the app holds one resume whose settings (layout, language) and per-application data live in the same record.
The UI is organised around internals: a settings tab, layout-specific field groups, an export menu that asks for a
layout already chosen, a name widget that is clunky and breaks on unspaced scripts (佐藤花子 split per character), a
mobile header with two rows of buttons, and a PDF preview that needs a button on phones.

The owner's model: **one master CV from which any other CV can be derived.** A CV is derived for one or both of:
1. a **layout** that needs more or different data (履歴書, 職務経歴書, Korean standard form, US federal, Lebenslauf…);
2. **tailoring** to a role — choosing what to show (entries and individual bullets) and rewriting text.

Success: a person keeps one record of their working life, creates a CV per application in a few taps, finds every
field where they would look for it, and the app behaves the same on a phone as on a desktop.

## Goals
- Master CV = facts about the person, possibly in several languages. Derived CV = master + layout/language +
  selection + overrides + application text.
- Layout is chosen first when creating a CV; fields appear where they print, only when relevant.
- One header row; export exports the CV being viewed; exports contain only what that CV prints.
- Name entry: one field plus an explicit, accessible family-name choice that works for every script.
- PDF preview inline on every device, and it previews the real layout (national layouts included).
- Dark mode following the system.

## Non-goals
- Accounts, sync or sharing between devices (still no backend). Multiple people per browser.
- Changing the export formats or the PDF layouts themselves.
- Machine translation.

## Anti-goals (failure even if it "works")
- Guessing anything about a person (splitting names, gender, readings, family-name position, language codes).
- A derived CV silently going stale, or silently diverging from the master.
- Hidden data loss: hiding a field, switching layout or importing must never delete data without an explicit choice.
- Leaking data: an exported CV must never carry other applications, hidden entries or unprinted personal data.
- Desktop-only or phone-only features.

## Constraints
- Static, backend-less, classic scripts (no bundler), works from `file://` and as an installed PWA.
- JSON Resume 1.0.0 stays the canonical file format; no new root keys (extensions inside basics, items or
  `meta.polyglotcv`).
- Every export validates; PDFs stay PDF/A-3u; existing tests keep their guarantees (expectations may change).
- Same-origin-only assets on the deployed site (PDF.js included); CDN fallback only for `file://`/dev.

## Approaches (data model) — owner picked A
- **A. Derived CVs inside the master file (picked).** `meta.polyglotcv.cvs[]`; one file holds everything; overrides
  remember the master value they were made against, which detects "master changed since".
- B. Each derived CV a full copy with a three-way merge on master changes — rejected: merges and conflicts reach the
  user.
- C. Derived CVs as separate browser documents — rejected: backup and import split into many files.
UI technique *[call]*: vanilla classic scripts with a spec-driven form renderer (each field described once: key,
label, scope, which layouts print it, print position, translatable or not).

## Data model
- **Master** = JSON Resume (+ existing extensions). Every array entry and every list item that can be tailored
  (highlights, keywords, courses…) gets a stable id (extension key `id` on objects; lists of strings become
  `{id, text}` internally and are written back as plain strings in exported JSON Resume).
- **Translations (owner picked "master holds text in several languages")**: translatable text fields may carry
  versions per language, e.g. `summary` plus `meta.polyglotcv.i18n[lang][path] = text` *[call: storage shape left to
  the builder, must stay lossless and JSON-Resume-valid]*. The master has a primary language; a CV in another language
  uses that language's text where present and marks fields still untranslated. Names, dates, codes, URLs are not
  translatable.
- **Derived CV** (`meta.polyglotcv.cvs[]`): `{ id, title, applyingTo, createdFrom, settings{layout, locale,
  direction, paper, accent, showPhoto, addressDetail: full|cityCountry, order, hidden, headings, labels, layout
  options}, primaryName: name|altName, nameSplit{…per name}, include{sensitive fields: bool}, show{entryId|itemId:
  bool}, order{section: [ids]}, overrides{id/path: {value, masterAt}}, application{position, motivation, selfPR,
  requests, 자기소개서 answers, applicantType, announcementNumber…} }`.
- **Materialisation**: before rendering or exporting, the active CV is turned into a plain JSON Resume: master text in
  the CV's language → overrides → selection/order → application text → layout data; everything the CV does not print
  (hidden entries, sensitive fields not included, other CVs, unused ◇ data) is stripped. Formats, layouts and
  validators keep working on a plain JSON Resume.
- **Migration**: none — the owner decided old saved browser data is not migrated (it is ignored). Imported files are
  converted as described under Import.

## Editing model — owner picked "typing goes to the master by default"
- A persistent bar shows what is being edited: "Editing: Master CV" or "Editing: Acme · 履歴書 (ja)".
- In a derived CV, typing edits the master (fixes reach every CV). Each field has **Tailor for this CV**, which creates
  an override marked by text (not colour only) with **Use master version**.
- When the master changes under an override: the field shows master-then / master-now / yours with **Keep mine** /
  **Take master**; the CV switcher shows a count ("2 to review").
- New master entries (and new bullets) appear in existing CVs as **"New — show here?"** until decided.
- Per-entry and per-bullet show/hide toggles appear in the form while a derived CV is active; section show/hide and
  rename sit on the section headers.
- Application text (position applied for, 志望動機, 自己PR, 本人希望, 자기소개서 answers) is edited inline where it prints,
  badged **"This CV only"**.
- CV management: New (asks layout → language → "Applying to" → title), Duplicate, Rename, Delete.

## Header and navigation *[call, accepted]*
- One row: `¶  [CV switcher ▾ (menu button, short titles, review counts)]   [⋯]   [Export]`; on wide screens the edit
  and preview panes sit side by side; on narrow screens a sticky bottom bar switches **Edit | Preview**.
- ⋯: Import, Back up everything, Samples, Edit source (JSON), About & agents.
- Export (the CV being viewed): PDF · Everything (.zip) · Data only ▸ the five formats. No layout question.
- Import *[call]*: a full backup asks "Replace everything?"; a single CV file asks "Use as master (keep my CVs) /
  Add as a new CV / Replace everything". Samples load only into an empty app or after "Replace everything".
- First-visit welcome stays (samples offered there).

## Preview *[call, accepted]*
- Preview shows the actual PDF of the active CV, drawn with PDF.js on every device (lazy-loaded; same-origin on the
  deployed site; inlined in the single-file build; fake worker under `file://`), with scroll and pinch-zoom kept
  across rebuilds. National layouts therefore preview correctly everywhere. *(Amended 2026-12-09: the browser's own
  viewer reset to page 1 on every rebuild.)*
- "Share PDF…" in the Export menu wherever the device can share files.
- Formats tab keeps each format with its validation; the HTML page becomes "Web page (hResume)" there. Print is
  dropped (the PDF covers it). The warnings strip stays above the preview.

## Name entry *[decided, refined by review]*
- One field: "Name, as you write it" (any script, any order, mononyms). Optional "Name in another script".
- Family-name choice: a radio list of every allowed split of the chosen name, each shown as
  "Family: 佐藤 · Given: 花子", plus **No family name**. Splits come from grapheme clusters (`Intl.Segmenter`); when
  the name contains spaces or name separators (・ · ‧), only those boundaries are offered. The family name is one run
  at the start or the end. Labels say "family name / surname as on your ID". Hint: keep titles in the headline.
  Bidi-safe rendering (`dir=auto`, `<bdi>`).
- Each derived CV chooses its **primary name** (name or name in another script), with a split per name — e.g. a
  Europass file for a Japanese applicant can say Sato / Hanako.
- Removed: free given/family text boxes. Existing data that does not match an allowed split is kept and shown as a
  "custom split" the user can replace *[call]*.

## Field placement *[accepted; refined by review]*
Rule: the form reads in the order of the printed CV; each field sits next to what it describes. ◇ fields (used by
specific layouts) are hidden only while empty and unused by the active CV; the master shows every field any CV uses,
tagged "used by 履歴書 · Acme".

1. **You**: Name (+ family-name choice), ◇ reading (履歴書), name in another script (◇ visible on Korean form as
   성명(영문)), pronouns, headline, photo slot with its show/hide toggle (and a note when the layout never prints a photo).
2. **Contact**: email; phone — *the country's prefix is pre-filled in an empty field when the country is known, and a
   number typed in national form is rewritten in international form on leaving the field (owner request)*; website;
   online profiles list.
3. **Where you live**: country first; free-form address, postal code, city, region; a **"Printed as:"** line catches
   duplicates; ◇ address reading; ◇ another contact address (履歴書 連絡先). Each derived CV chooses full address or
   city + country.
4. **Personal details** (collapsed; expanded automatically when the active layout prints them): birth date,
   nationalities, ◇ gender (履歴書), ◇ US citizenship statement / federal status.
5. **Sensitive disclosures** (collapsed, master; each derived CV has an include switch, default off): ◇ US veterans'
   preference, ◇ Korean veteran / disability / low-income.
6. **Summary**.
7. **Sections, in the active CV's order**: Experience (title, organisation, ◇ department; dates with ◇ 入社/退社 row
   texts; location, website, what the organisation does — printed by Default and 職務経歴書; what you did, highlights;
   ◇ employment type, hours/week, pay grade/salary, supervisor; advanced: ◇ kind of work, occupation code) ·
   Education (institution, ◇ level, degree, field; dates with status by the end date; location, ◇ credits, grade,
   courses, notes, website) · Skills (name, level, keywords) · Languages (language picked from suggestions → name as
   written + code; native; fluency + CEFR grid when not native) · Certificates (name, issuer, ◇ licence number, date,
   link) · Projects · Awards · Publications · Volunteering · Interests · References.
8. **This CV** panel (derived CVs only): layout, language, layout options (document date, era years, 職務経歴書
   format, blind hiring, signature line/place), paper (Default layout only), accent, primary name, address detail,
   include switches for sensitive data; advanced: text direction, labels.

## Field guidance and inline warnings *[owner request, 2026-12-09]*
- **No guesswork:** every field has a placeholder, a hint, or both, so a reasonable person knows what to type and in
  which form. Placeholders show the expected *form* with a fictitious example (dates `2021-04` or `2021`, phone
  `+44 20 7946 0000`, URLs with `https://`, codes such as `ja` / `de-CH`); hints say what the field is for, where it
  prints and what is optional. Hints are reachable by keyboard, screen reader (`aria-describedby`) and touch (a
  toggletip, not a hover-only `title`). Copy is in the UI language.
- **Warnings where they arise:** format and layout warnings ("Europass cannot hold pronouns", "履歴書 has room for 6
  history rows", "US federal resume exceeds 2 pages") are attached to the field or entry their data came from and
  shown there non-disruptively: a small marked note under the field (icon + text, not colour alone), no toast, no
  focus change, no blocking. Warnings with no single source field stay in the general list, which links each
  field-bound warning to its field. Warnings follow the active CV (materialised content and layout).

## Exports and privacy *[call, accepted]*
A CV's exports (PDF and every embedded or downloaded format) contain only its materialised content. "Back up
everything" (⋯) exports the master file with all CVs and translations; Import reads it back.

## Dark mode *[call, accepted]*
Follows the system (`prefers-color-scheme`), no setting. App chrome only; previews stay white sheets. The accent gets
a lighter variant in dark mode for contrast.

## Agents *[call, accepted]*
WebMCP tools and agent docs change in the same work: tools operate on the active CV (materialised for reads/exports),
`set_model`/`apply_patch` act on the master, plus `list_cvs`, `create_cv`, `switch_cv`, `tailor_field`; llms.txt,
agents/*.md, the skill and the schema describe the master/derived model.

## Accessibility and RTL *[call]*
Keyboard and screen-reader complete (radio lists, menu buttons, live-region announcements on CV switch, focus kept
across re-renders), 44 px touch targets, markers not by colour alone, bidi-safe rendering of names and results.

## Left to the builder
Visual design details; component structure; translation storage shape (within the constraints); how PDF.js is
vendored, mirrored and lazy-loaded; test strategy (extend tests/e2e.mjs; keep every existing guarantee; add tests for
materialisation privacy, overrides and staleness, translations, name splits, phone prefill, mobile preview).
