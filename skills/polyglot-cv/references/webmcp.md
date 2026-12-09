# In-page tools (WebMCP)

When the browser supports WebMCP (`document.modelContext`, W3C Web Machine Learning CG draft; Chrome origin trial,
Edge, some agent browsers), the page registers these 15 tools. The page holds one **master CV** and any number of
**derived CVs** (see `guide.md`); one of them is open, and the tools say which they act on.

| Tool | Input | Effect |
|---|---|---|
| `get_instructions` | — | This guide (Markdown). |
| `get_schema` | — | JSON Schema of the model. |
| `get_model` | `{ ids? }` | The CV that is open (master, or a derived CV as it prints), as plain JSON Resume + extensions. `ids: true` keeps the internal entry and item ids that `tailor_field` and warning paths use (reading only: never import or set it). User data: untrusted content. |
| `list_formats` | — | Export formats, import-only formats, PDF layouts. |
| `get_warnings` | — | Per format: a list of `{ message, path? }`: what it cannot represent for the CV that is open; `path` names the field the data came from. |
| `set_model` | `{ model }` | Replace the **master**'s content (basics and sections) with this resume. Kept: the master's settings (language, section order, …), derived CVs, translations and the open CV; no CV is created and the model's `meta` is ignored. Consequential. |
| `apply_patch` | `{ patch }` (RFC 6902) | Edit the **master** as stored, all-or-nothing, whichever CV is open (paths as in `get_model` with the master open; `/meta/polyglotcv/…` for its settings). Everything else is kept, web addresses as typed. Consequential. |
| `import_resume` | `{ text }` or `{ base64, filename }` | Import any supported file as the **master**'s content, like *Use as master*: CVs, translations, the master's settings and the open CV are kept; the file's language becomes the master's when it names one. Never creates a CV. Consequential. |
| `set_settings` | `{ locale?, direction?, paper?, layout?, accent? }` | Settings of the **derived CV that is open**. With the master open only `locale` works (the master language); other keys are refused until a CV is open. Consequential. |
| `list_cvs` | — | `{ active, master: { locale }, cvs: [{ id, title, applyingTo, layout, locale }] }`; `active` null = the master. User data: untrusted content. |
| `create_cv` | `{ layout?, locale?, applyingTo? }` | New derived CV starting from the master (shows every entry); returns its `id`. Does not open it. Consequential. |
| `switch_cv` | `{ id }` (a CV id, or `null` for the master) | Open a CV. Reads, exports, `set_settings` and `tailor_field` then act on it. Consequential. |
| `tailor_field` | `{ path, value }` or `{ path, clear: true }` | Write text for ONE field or list item of the open CV only (`basics.summary`, `work[<entry id>].summary`, `work[<entry id>].highlights[<item id>]`). `value` must be a string (a number only for number fields such as `hoursPerWeek`); `null`, booleans, objects and lists are refused. `clear: true` removes the tailoring (the master text shows again). Refused when the master is open (use `apply_patch`) and for a whole entry, a whole list or a section. Consequential. |
| `export_format` | `{ format, layout? }` | Returns the open CV's file (text, or base64 for `pdf`) with warnings and validation. The file holds only that CV's content: no `cvs`, no other CVs, no internal ids. |
| `download` | `{ format }` (`pdf`, `zip` or a format id) | Saves a file of the open CV on the person's device. Consequential. |

Typical flow: `list_cvs` → `create_cv({ layout: "de-lebenslauf", locale: "de", applyingTo: "Example GmbH" })` →
`switch_cv({ id })` → `get_model({ ids: true })` → `tailor_field({ path, value })` → `get_warnings` →
`export_format` / `download`.
