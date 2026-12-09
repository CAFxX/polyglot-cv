# UI rework — follow-ups (deferred minors)

> Snapshot of 2026-12-09, recovered from the unmerged `ui-rework` branch on 2026-12-24 so it is not lost. Not re-checked against the current code: some items have since been fixed. Treat it as a backlog to triage, not as current state.

Minor findings deferred during implementation and review, plus the final review's "can wait" triage. Not fixed in the merged rework.

## From the task reviews
- Task 2: minor (deferred): _ids position-coupled; Task 7/8 need list helpers (listInsert/listRemove/listMove) or the rule documented.
- Task 2: minor (deferred): materialize's findCV creates meta keys on a doc missing them.
- Task 2: minor (deferred): save() throws without storage — Task 7 relies on it.
- Task 2: minor (deferred): test gaps (hidden sections incl. summary, item ordering, contactAddress/supervisor stripping, delete/duplicate unknown id, mid-list removal then ensureIds).
- Task 2: minor (deferred): third-party integer `id` keys replaced/removed — document in cvs.js header.
- Task 2: minor (deferred): AGENTS.md:14 long line.
- Task 2: minor (deferred): tests/unit.mjs blind-hiring test — trailing // comment swallows two eq() assertions (area, credits).
- Task 3: minor (deferred): staleOverrides locates on raw doc while applyOverrides creates missing parents → override of a removed parent object prints without being reported stale.
- Task 3: minor (deferred): setOverride(value === undefined) differs before/after persistence — normalize to null or refuse.
- Task 3: minor (deferred): unit test at tests/unit.mjs:466 asserts count not path; :509 weak 'pending' string check.
- Task 3: minor (deferred): `reviewed` keeps ids of deleted entries forever (prune later).
- Task 3: minor (deferred): AGENTS.md:14 ~200-char line (also Task 2).
- Task 4: minor (deferred): translations of deleted entries stay in i18n (ignored, never pruned).
- Task 4: minor (deferred): changing the master language doesn't swap in existing translations of the new language.
- Task 4: minor (deferred): setText in primary language with '' writes empty bullet; getText on missing path returns translated:true; applyLanguage duplicates filtering and treats stored '' as a translation; test gap (deleted entry absent from ja materialize); long lines cvs.js:197, :321.
- Task 4: minor (deferred): mapKey ignores a second hand-written map of the same language (ja + ja-JP); unparsable tags fall back to bare language.
- Task 6: minor (deferred): tautological section-order test (tests/unit.mjs:839) — hard-code spec order.
- Task 6: minor (deferred): cvs.js APPLICATION_KEYS / SENSITIVE duplicate registry (derive from PCV.fields).
- Task 6: minor (deferred): usedBy returns null for unknown keys (indistinguishable from "all layouts").
- Task 6: minor (deferred): PCV.fields.list exported mutable (freeze).
- Task 6: minor (deferred): unused `doc` in registry test (tests/unit.mjs).
- Task 7: minor (deferred): two interim settings buttons < 44 px; import dialog doesn't say what "Use as master" replaces; addAsCV not atomic on failure; Edit source applies/saves half-typed JSON (check in final review — possible data loss).
- Task 7: minor (deferred): "Replace everything" with a language-less file gives `en` via migrate; positional fallback in carryIds may pair unrelated entries (surfaced as to-review).
- Task 8: minor (deferred): 8 minors in task-8-review.md (entry move drops focus, render creates empty arrays, …) — final review to triage.
- Task 8b: minor (deferred): sensitive-group hints behind (i); note colours need dark-mode tokens (Task 12); repeated source label in inline notes.
- Task 8b: minor (deferred): rirekisho overflow note binds to selfPR whenever set, even if motivation alone overflows.
- Task 9: minor (deferred): Translate remembered per session only; add "prints the master text" note while a Translate field is empty; 6 more in task-9-review.md.
- Task 10: minor (deferred): shared data-path between the two include switches; dead .order CSS; `und` accepted as a language; order checked only on Default layout; report lacked e2e output.
- Task 10: minor (deferred): focus check accepts either move button; orphaned doc comment editor.js ~872; no e2e for master-view order.
- Task 11: minor (deferred): iOS canvas memory; unversioned PDF.js cache path; SW precache atomic failure; spike esbuild IIFE rebundle of pdfjs-dist 5 (later).
- Task 11: minor (deferred): zoom retention, idle-rebuild path and share-cancel path untested; inline PDF.js text blocks stay in DOM; first-load parse of +1.4 MiB.
- Task 12: minor (deferred): small overlay overlaps (input 9px, summary 14px); phone menu print could print hResume sheet; file:// new-tab PDF untested; no real screen reader.
- Task 12: minor (deferred): bullet Tailor row visual order ≠ tab order (order:1); no RTL e2e for the reveal grid; Ctrl+P on non-Latin layouts; stale page count in preview label; any-pointer:coarse for hybrids.
- Task 13: Ruling (Important 1): tailor_field value must match the registry field type; null/booleans refused; explicit clear:true removes an override. README move-confirm claim corrected. Task 13: minor (deferred): schema-check e2e skipped without validators (CI has them).
- Task 13: minor (deferred): README says a CV-view move "tells you" — no notice found in move handlers (verify); numeric check depends on registry type.
- Minor residuals: set_model ignores a stated locale (import_resume honours it); Europass/hResume/PDF /Lang still fall back to 'en' when the master language is unset.
- Residual re-review: R1, R2, minors ADDRESSED. New narrow Important: get_model→set_model drops photo (showPhoto:false) and cityCountry-stripped address. Ruling: keepPrivate restores every key the master view strips (diff raw vs materialized), plus clear error on invalid locale — dispatched to the same implementer. Minor (can wait): https:// added via plain-view set_model; keepPrivate depends on carryIds pairing; empty supervisor:{}; import_resume of an app export replaces master (UI semantics).
- Residual round 2: ADDRESSED (fed9f6e). Minor (can wait): keepPrivate doesn't descend into arrays (profile/sub-item fields).

## Final review triage
  js/editor.js:766-770. Other CVs may hold tailored text for that item. Can wait: apply the same confirm in CV views,
  or skip the shortcut there.
- **N8. Positional fallback in `carryIds` (Task 7 ruling).** js/cvs.js:786-787. It can attach entry A's overrides and
  translations to an unrelated entry C. They are flagged "to review", but they print in exports until reviewed. Can
  wait: pair by position only when the counts of unpaired entries match and the section has at most one unpaired
  entry, else leave them new.
- **N9. Export gives no hint while a CV has items "to review"** (new master entries print by default, per ruling).
  Can wait: show "n to review" in the Export menu header.
- **N10. The `entryPath` doc comment sits between `displayName`'s comment and `displayName`.** js/model.js:130-139.
  Can wait.
- **N11. `renderPreview` renders the hidden hResume page on every edit** (js/app.js:253-261), on top of the debounced
  PDF rebuild: extra CPU on phones. Can wait: render it only while the Formats tab shows hResume.

## Triage of the ledger's deferred minors

### Fix before merge
- Task 7: Edit source applies and saves half-typed JSON → promoted to **I1**.
- Task 7: import dialog doesn't say what "Use as master" replaces → **N1**.
- Task 7: "Replace everything" with a language-less file gives `en` → **N2**.
- Task 8 #1: entry move drops focus → part of **I3**.
- Task 8 #2: phone prefill + trunk 0 never normalised → **N4**.
- Task 8 #3: editing a language name deletes its code → **N3**.
- Task 2: unit.mjs blind-hiring trailing comment swallows asserts → **N5**.
- Task 13: README claims a CV-view move "tells you" → **I3** / **N6**.

### Can wait (post-merge backlog)
- Task 2: `_ids` position-coupled (documented and helpers exist now); `findCV` creates meta keys; `save()` throws
  without storage (caught by app.js:132); test gaps; third-party integer `id` replaced (document in the cvs.js
  header); AGENTS.md long lines.
- Task 3: removed-parent override not reported stale; `setOverride(undefined)`; weak unit asserts; `reviewed` never
  pruned.
- Task 4: translations of deleted entries never pruned; master-language change doesn't swap translations; `setText ''`
  bullet; `getText` translated:true on missing path; mapKey with two maps of one language.
- Task 5: invisible characters in the names.js:30 regex (escape them); weak fallback grapheme rule; empty `familyName`
  on 'none' (dropped by `U.clean`); half-vacuous surrogate test; invalid-locale fallback untested.
- Task 6: tautological order test; APPLICATION_KEYS / SENSITIVE duplicate the registry; `usedBy` null for unknown
  keys; mutable `PCV.fields.list`; unused `doc` in a test.
- Task 7: interim settings buttons < 44 px (gone with Task 10; e2e checks 44 px); `addAsCV` not atomic on failure
  (pollution, not loss); positional `carryIds` → N8.
- Task 8 #4-#7: render writes empty arrays; live region recreated; country change doesn't refresh the prefix
  until the next structural render; include switch repeats the field hint.
- Task 8b: sensitive hints behind (i); repeated source label; 履歴書 overflow note bound to selfPR whenever set (wrong
  field when only the motivation overflows — fix soon, it misdirects).
- Task 9: Translate remembered per session, and no "prints the master text" note on an empty Translate field (add
  soon); typing into an empty master field in another-language CV writes only the translation; Enter in a tailored
  bullet adds a master bullet; `cvField` writes during render; buttons inside `<summary>`; negative margins on link
  buttons; raw values in the stale panel; e2e gap for Take master.
- Task 10: shared data-path between include switches; dead `.order` CSS; `und` accepted as a language; order checked
  only on Default; focus check accepts either button; orphaned comment editor.js ~872; no e2e for master-view order.
- Task 11: iOS canvas memory (16 MP cap per page, old canvases zeroed; watch reports); unversioned PDF.js path (only
  the source deployment; the site inlines it); SW precache atomicity; zoom, idle-rebuild and share-cancel paths
  untested; inline PDF.js text stays in the DOM; first-load parse of +1.4 MiB; pdfjs-dist 5 spike.
- Task 12: small overlay overlaps; phone menu print; file:// new-tab PDF untested; no real screen-reader run;
  bullet Tailor row visual vs tab order; no RTL e2e for the reveal grid; Ctrl+P on non-Latin layouts; stale page
  count in the preview label; any-pointer:coarse.
- Task 13: schema-check skipped without validators (CI has them); numeric check depends on registry type.

## Rulings that matter to the owner
- **Task 9, "moving entries in a CV view edits the master, with a warning".** The warning was never built for moves,
  and the spec's per-CV `order` exists. Recommend reversing it to per-CV order in CV views (I3), as Task 10 did for
  sections.
- **Task 10, "master view writes the master's order" + Task 7, apply_patch through `PCV.app.master`.** Together they
  produce I2. Each ruling is fine alone; the combination is not.
- **Task 2, "application text kept in master when no CV is created".** It feeds C1: that text is exported from the
  master view.
- **Task 7, positional pairing in `carryIds`.** Acceptable for now; tighten it (N8).
- All other rulings are sound, including: PDF.js everywhere; Ctrl+P → PDF; Tailor revealed on focus; new entries shown
  until decided; translation keys by language+script; backup lossless; the old storage key ignored.

## Recommendations
- Add a privacy e2e that exports from the master and from a CV with every sensitive and ◇ field filled, and asserts on
  every embedded file. Today only CV exports are covered.
- Route every "replace the master" path (agent, import, source) through one function that says what it keeps and
  never converts the current master's own settings into a CV.
- Run `tests/site-check.mjs` once on a built site before merging. It is the only check of the deployed same-origin
  PDF.js worker path, and CI runs it only on the deploy job.

## Declined to judge
- Visual design details and the PDF layouts' own typesetting: spec non-goal / left to the builder.
- The exact official format of Korean 보훈번호 / 장애인 등록번호: owner research ruling exists.
- PDF/A-3u conformance and the CI-only validators (veraPDF, official JSON Resume, HR Open, Europass XSD, vnu,
  schema-check): not installed here; CI enforces them.
- Deployed-site behaviour (`site-check.mjs`, Cloudflare headers): needs the font mirror download; not run.
- Real screen-reader and iOS Safari memory behaviour: no device here; covered only by DOM and a11y checks in e2e.
- Performance of the PDF rebuild on low-end phones: no device measurement; N11 notes one cheap saving.

## Assessment

**Ready to merge?** With fixes. 1 Critical, 3 Important, 11 new Minor (6 of them to fix before merge).

**Reasoning:** The architecture is sound and well tested, and CV exports honour the privacy rules. But the master
view's exports bypass those rules (C1), and three paths change or lose the person's data or order without an explicit
choice (I1-I3). All are contained fixes in cvs.js, app.js, agent.js and editor.js.
