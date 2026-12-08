# In-page tools (WebMCP)

When the browser supports WebMCP (`document.modelContext`, W3C Web Machine Learning CG draft; Chrome origin trial,
Edge, some agent browsers), the page registers these tools. All operate on the resume open in the page.

| Tool | Input | Effect |
|---|---|---|
| `get_instructions` | — | This guide (Markdown). |
| `get_schema` | — | JSON Schema of the model. |
| `get_model` | — | The current resume (JSON Resume + extensions). User data: untrusted content. |
| `list_formats` | — | Export formats, import-only formats, PDF layouts. |
| `get_warnings` | — | Per format: what it cannot represent for this resume. |
| `set_model` | `{ model }` | Replace the resume. Consequential. |
| `apply_patch` | `{ patch }` (RFC 6902) | Edit the resume, all-or-nothing. Consequential. |
| `import_resume` | `{ text }` or `{ base64, filename }` | Import any supported file. Consequential. |
| `set_settings` | `{ locale?, direction?, paper?, layout?, accent? }` | Presentation settings. Consequential. |
| `export_format` | `{ format, layout? }` | Returns the file (text, or base64 for `pdf`) with warnings and validation. |
| `download` | `{ format }` (`pdf`, `zip` or a format id) | Saves a file on the person's device. Consequential. |
