# In-page tools (WebMCP)

When the browser supports WebMCP (`document.modelContext`, W3C Web Machine Learning CG draft; Chrome origin trial,
Edge, some agent browsers), the page registers these 15 tools. The page holds one **master CV** and any number of
**derived CVs** (see `guide.md`); one of them is open, and the tools say which they act on.

| Tool | Input | Effect |
|---|---|---|
| `get_instructions` | — | This guide (Markdown). |
| `get_schema` | — | JSON Schema of the model. |
| `get_model` | `{ master?, ids? }` | The CV that is open (master, or a derived CV as it prints), as plain JSON Resume + extensions: the exported view, privacy-stripped (no sensitive disclosures, application text or fields only other layouts print) and, for a derived CV, without its hidden entries and in its own order. `master: true` returns instead **the master as stored**, whichever CV is open: every field and entry in the master's order, web addresses as typed, its settings in `meta.polyglotcv` (no CVs or translations). **That is the base for `set_model` and for `apply_patch` paths**; it may contain sensitive data: never export or share it. `ids: true` (with either) keeps the internal entry and item ids that `tailor_field` and warning paths use (reading only: never import or set it). User data: untrusted content. |
| `list_formats` | — | Export formats, import-only formats, PDF layouts. |
| `get_warnings` | — | Per format: a list of `{ message, path? }`: what it cannot represent for the CV that is open; `path` names the field the data came from. |
| `set_model` | `{ model }` | Replace the **master**'s content (basics and sections) with this resume; start from `get_model({ master: true })`. Fields that the plain `get_model` view leaves out and `model` omits entirely are kept (sensitive disclosures, application text, readings, citizenship, gender, fields only some layouts print, a photo the master hides, street / postal code / region when it shows city and country only; also in the entries `model` continues), so that view cannot delete them; to delete one, give it explicitly empty or use `apply_patch` `remove`. Kept too: the master's settings (section order, accent, …), derived CVs, translations and the open CV; no CV is created. Of `meta` only `meta.polyglotcv.locale` is read: a language it states becomes the master's (as `import_resume`); an invalid tag is refused. Consequential. |
| `apply_patch` | `{ patch, master? }` (RFC 6902) | Edit the **master** as stored, all-or-nothing, whichever CV is open. Paths are those of `get_model({ master: true })` (`/meta/polyglotcv/…` for its settings). While a derived CV is open, a `path` or `from` with an array index (`/work/0/…`, `/work/1/highlights/2`, `/basics/profiles/0`) is refused unless the call passes `master: true` (the indices come from `get_model({ master: true })`): the CV's view hides entries and has its own order, so its indices may name another master entry. Appending with `-` and paths without an index need nothing. Everything else is kept, web addresses as typed; `remove` deletes any field, private ones too. Consequential. |
| `import_resume` | `{ text }` or `{ base64, filename }` | Import any supported file as the **master**'s content, like *Use as master*: CVs, translations, the master's settings and the open CV are kept; the file's language becomes the master's when it names one. Never creates a CV. Consequential. |
| `set_settings` | `{ locale?, direction?, paper?, layout?, accent? }` | Settings of the **derived CV that is open**. With the master open only `locale` works (the master language); other keys are refused until a CV is open. Consequential. |
| `list_cvs` | — | `{ active, master: { locale }, cvs: [{ id, title, applyingTo, layout, locale }] }`; `active` null = the master. User data: untrusted content. |
| `create_cv` | `{ layout?, locale?, applyingTo? }` | New derived CV starting from the master (shows every entry); returns its `id`. Does not open it. Consequential. |
| `switch_cv` | `{ id }` (a CV id, or `null` for the master) | Open a CV. Reads, exports, `set_settings` and `tailor_field` then act on it. Consequential. |
| `tailor_field` | `{ path, value }` or `{ path, clear: true }` | Write text for ONE field or list item of the open CV only (`basics.summary`, `work[<entry id>].summary`, `work[<entry id>].highlights[<item id>]`). `value` must be a string (a number only for number fields such as `hoursPerWeek`); `null`, booleans, objects and lists are refused. `clear: true` removes the tailoring (the master text shows again). Refused when the master is open (use `apply_patch`) and for a whole entry, a whole list or a section. Consequential. |
| `export_format` | `{ format, layout?, embed? }` | Returns the open CV's file (text, or base64 for `pdf` and `docx`; `md` is text) with warnings and validation; `layout` applies to `pdf`, `docx` and `md`; `embed` (`pdf`, `docx`, `md`): `true` with the five machine-readable files, `false` without (no attachments, Custom XML parts, data definitions or end note), default the person's choice in the app. The file holds only that CV's content: no `cvs`, no other CVs, no internal ids. |
| `download` | `{ format, embed? }` (`pdf`, `docx`, `md`, `zip` or a format id) | Saves a file of the open CV on the person's device; `embed` as for `export_format` (the ZIP always holds the data files on their own). Consequential. |

To change the master: `get_model({ master: true })` → edit → `set_model({ model })`, or build `apply_patch` paths from it
(with `master: true` while a derived CV is open).

Typical flow: `list_cvs` → `create_cv({ layout: "de-lebenslauf", locale: "de", applyingTo: "Example GmbH" })` →
`switch_cv({ id })` → `get_model({ ids: true })` → `tailor_field({ path, value })` → `get_warnings` →
`export_format` / `download`.
