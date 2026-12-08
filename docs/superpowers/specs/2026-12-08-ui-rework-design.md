# Polyglot CV — UI rework: master CV and derived CVs

Status: draft for review (2026-12-08). Decided with the owner in a design workshop; items marked *[proposal]* were
proposed by Claude and accepted with "sgtm for now"; *[open]* items still need the owner.

## Intent

Today the app holds one resume whose settings (layout, language) and per-application data live in the same record.
That makes the UI feel organised around internals: a settings tab, layout-specific field groups, an export menu
that asks for a layout already chosen, a name widget that is clunky and breaks on unspaced scripts, and a mobile
header with two rows of buttons.

The owner's model: **one master CV from which any other CV can be derived.** A CV is derived for one or both of:
1. a **layout** that needs more or different data (履歴書, 職務経歴書, Korean standard form, US federal, Lebenslauf…);
2. **tailoring** to a specific role — both choosing what to show and rewriting text.

Success: a person keeps one record of their working life, creates a CV per application in a few taps, finds every
field where they would look for it, and the app behaves the same on a phone as on a desktop.

## Goals
- Master CV = facts about the person. Derived CVs = master + layout/language + selection + overrides + application data.
- Layout is the first thing chosen when creating a derived CV; fields appear where they belong, only when the
  current CV's layout uses them.
- One header row on every screen size; export exports the CV being viewed.
- Name entry: one field, plus an optional, explicit family-name marker that works for every script.
- PDF preview inline on every device.
- Dark mode for the app chrome (low priority).

## Non-goals
- Accounts, sync, sharing between devices (still no backend).
- Multiple people per browser (one master per browser profile).
- Changing the export formats or the PDF layouts themselves.

## Anti-goals (failure even if it "works")
- Guessing anything about a person (splitting names, inferring gender, readings, family name position).
- A derived CV silently going stale or silently diverging from the master.
- Hidden data loss: hiding a field must never delete its data; switching layout must never drop data.
- Desktop-only features or phone-only features.

## Constraints
- Static, backend-less, classic scripts (no bundler), must work from `file://` and as an installed PWA.
- JSON Resume 1.0.0 stays the canonical, lossless file; it forbids new root keys (extensions live inside basics,
  items, or `meta.polyglotcv`).
- Every export validates and the PDF stays PDF/A-3u; all existing tests keep passing (update expectations, not
  guarantees).
- Same-origin-only fonts on the deployed site; anything new (PDF.js) follows the same rule.

## Approaches (data model for derived CVs) *[open: to be picked]*

**A. Derived CVs inside the master file (recommended).** `meta.polyglotcv.cvs = [{ id, title, settings{layout,
locale, direction, paper, accent, showPhoto, order, hidden, headings, labels, layout options}, application{…},
show{entryId: bool}, order{section: [entryIds]}, overrides{entryId|"basics": {path: value, masterAtOverride: value}}
}]`. Every array entry gets a stable `id` (extension key inside the item). The active CV is materialised (master +
CV) into a plain JSON Resume before rendering/exporting, so formats, layouts and validators are unchanged.
One file holds everything; import/export of the master round-trips all derived CVs. Override records keep the
master value they were made against, which is how "the master moved on" is detected.

**B. Each derived CV is a full copy** with `basedOn` and a three-way merge when the master changes. Each file stands
alone, but merges are complex and conflicts reach the user.

**C. Derived CVs as separate documents** in browser storage, referencing the master by id. Simpler records, but the
master file no longer carries the CVs, so export/import and backup split into several files.

UI technique: keep vanilla classic scripts with a spec-driven form renderer (every field described once: key,
label, scope master/application, layouts that use it, position in the print order). *[proposal]*

## The design

### Header (all screen sizes) *[proposal, accepted]*
`¶  [CV switcher ▾]   [Edit | Preview]   [⋯]   [Export]`
- CV switcher: Master CV, the derived CVs (title · layout (language)), "+ New CV for an application…".
- Edit | Preview: segmented switch on narrow screens; on wide screens both panes show and the switch hides.
- ⋯: Import, Samples, Appearance (light / dark / system), About & agents.
- Export: PDF · Everything (.zip) · Data only ▸ (JSON Resume, Europass, HR Open, schema.org, hResume). It exports
  the CV being viewed; no layout question.
- The first-visit welcome stays; samples move there and into ⋯.

### Creating a derived CV
"New CV for an application…" asks, in order: layout (with one-line description), language (defaults from layout),
title (defaults to "<position> · <layout>"). It opens the CV's "This CV" panel.

### Preview *[proposal, accepted]*
Page and PDF tabs behave the same everywhere. Where the browser cannot show a PDF inline, pages are drawn with
PDF.js (lazy-loaded, same-origin on the deployed site, CDN fallback only where the font rule allows), with pinch-zoom
and scroll. Desktop keeps the native viewer (search, print).

### Dark mode *[proposal, accepted]*
App chrome only; the page preview stays a white sheet. Setting: light / dark / follow system (default).

### Name entry *[decided]*
- One field: "Name, as you write it" (any script, order, mononyms).
- Under it, one optional step: "Some formats store a family name separately (Europass, HR Open). Mark it:" — the
  name shown as tappable gaps (between characters for unspaced scripts, between words otherwise); the family name is
  one contiguous run at the start or the end; "Single name" button; a result line "Family: X · Given: Y" stating
  exactly what the formats receive. Skipping it: whole name goes to Europass's given name (with the existing warning).
- Removed: the separate given/family text boxes. Known gap accepted: family name in the middle of a name.
- Stored as today (`givenName`/`familyName`), plus enough to redraw the marker (e.g. the split index).

### Field map *[proposal, accepted "for now"]*
Rule: the form reads in the order of the printed CV; each field sits next to what it describes; ◇ = shown only
when the current CV's layout uses it.

MASTER (facts about you)
1. You: Name (+ name-parts step; ◇ reading 履歴書; "+ name in another script" link), Pronouns, Headline, Photo slot
   (with a note when the current layout never prints a photo).
2. Contact: email, phone (shows the country it is assumed from), website, Online profiles list.
3. Where you live: Country first, then free-form address, postal code, city, region; ◇ address reading; ◇ another
   contact address (履歴書 連絡先, collapsed).
4. Personal details (collapsed, "only if customary where you apply"): birth date, nationalities, ◇ gender (履歴書),
   ◇ US federal: citizenship statement, veterans' preference, federal status.
5. Summary.
6. Sections in the current CV's section order:
   - Experience: title, organisation, ◇ department; dates (◇ 履歴書 入社/退社 row texts under them); location,
     organisation website, ◇ what the organisation does (事業内容); what you did, highlights; ◇ employment type,
     ◇ hours/week, ◇ pay grade/salary, ◇ supervisor; advanced fold: ◇ kind of work (キャリア式), occupation code.
   - Education: institution, ◇ level (KR), degree, field; dates with status next to the end date; location,
     ◇ credits, grade, courses, notes, website.
   - Languages: one language field that stores the name as written plus the code; native toggle; when not native:
     fluency text and the CEFR grid.
   - Certificates: name, issuer, ◇ licence number, date, link.
   - Projects, awards, publications, volunteering, interests, references: as today, fields in print order.

DERIVED CV ("This CV" panel)
1. Layout, language, text direction, paper (hidden when the layout fixes it), accent and photo (only if used).
2. Layout options under the layout: document date, era years, 職務経歴書 format, blind hiring, signature line/place.
3. This application: position applied for, ◇ announcement number, ◇ motivation / self-PR / requests (JP), ◇ 구분 and
   the five 자기소개서 answers (KR), ◇ KR veteran / disability / low-income disclosures (per application by design).
4. Sections: order, show/hide, headings, labels. Per-entry show/hide and per-field overrides are made in the main
   form while a derived CV is active, with an "edited for this CV — use master version" marker and a "master changed
   since" notice.

APP-WIDE (⋯): Appearance.

## Left to the builder
Visual design details, component structure, migration of existing saved data (a single saved resume becomes the
master; its layout/settings become one derived CV if they differ from the default), how PDF.js is vendored and
mirrored, test strategy (extend tests/e2e.mjs; keep every existing guarantee).
