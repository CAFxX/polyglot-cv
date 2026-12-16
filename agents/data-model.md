# Data model

The canonical model is **JSON Resume 1.0.0** (https://jsonresume.org/schema) with optional extensions. JSON Resume
forbids extra keys at the root, so every extension lives inside `basics`, inside items, or in `meta.polyglotcv`.
The machine-readable definition is `../schemas/polyglot-cv.schema.json` (draft-07; `allOf` the official JSON Resume
schema plus the extensions).

| Field | Meaning |
|---|---|
| `basics.name` | Full name exactly as written, any script, any order. Never split by software. |
| `basics.givenName`, `basics.familyName` | Only when the person states them (Europass and HR Open store two parts). |
| `basics.altName`, `basics.nameReading` | Name in another script; reading (e.g. furigana). |
| `basics.pronouns`, `basics.gender` | Free text, optional. Gender is printed only by the Japanese 履歴書 (optional there too). |
| `basics.birthDate`, `basics.nationalities[]` | Optional; leave empty unless customary where the person applies. |
| `basics.location.address`, `.addressReading` | Free-form address (multi-line) and its reading. |
| `basics.contactAddress` | `{ postalCode, address, addressReading, phone, email }` — a second contact address. |
| `basics.application` | `{ position, announcementNumber, motivation, requests, selfPR, citizenship, veteransPreference, federalStatus }`, and for the Korean form `applicantType`, `veteranNumber`, `disability{type,degree,number}`, `lowIncome` and the 자기소개서 answers `expertise`, `resourcefulness`, `challenge`, `collaboration`. |
| `work[].occupationCode` | ISCO-08 code or ESCO occupation URI. |
| `work[].department`, `.employmentType`, `.hoursPerWeek`, `.payGrade`, `.salary`, `.supervisor{name,phone,mayContact}` | Mostly for the US federal resume and Japanese forms. |
| `work[].startNote`, `.endNote` | Text of the 履歴書 入社 / 退社 rows; never invented. |
| `education[].status`, `.location`, `.credits`, `.level` | `status`: completed, expected, withdrawn, enrolled, coursework; `level`: the Korean form's 학력 level. |
| `work[].category` | Kind of work, for the 職務経歴書 キャリア式 (grouped by this text). |
| `certificates[].number` | Licence number. Exported files carry a year-or-month date as `partialDate`. |
| `languages[].code`, `.native`, `.cefr{listening,reading,spokenInteraction,spokenProduction,writing}` | BCP 47 code; several languages may be native; CEFR A1–C2 per skill. |
| `id`, `_ids` (entries) | Internal stable ids of entries and of the strings in their lists (`highlights`, `keywords`, `courses`, `roles`; `_ids` holds one id per string). Present in the master document and in backups, never in a CV's exports. |
| `meta.polyglotcv` | Settings: `locale` (BCP 47), `direction`, `paper`, `accent`, `headings`, `order`, `hidden`, `showPhoto`, `layout`, `documentDate`, `calendar`, `jpOrder` (chronological, reverse, career), `blind`, `signature`, `signaturePlace`, and `generator` (app version that wrote the file). |
| `meta.polyglotcv.cvs[]` | Derived CVs of the master (master document and backups only): `{ id, title, applyingTo, createdFrom, settings{layout, locale, direction, paper, accent, showPhoto, addressDetail, order, hidden, headings, …}, primaryName, nameSplit, include{sensitive fields}, show{id: bool}, order{section: [ids]}, overrides{path: {value, masterAt}}, application{…}, reviewed[] }`. Paths name fields by id: `work[w-abc].highlights[h-xyz]`. |
| `meta.polyglotcv.i18n` | Master text in other languages: `{ "ja-jpan": { path: { text, from } } }`; `from` is the master text it was translated from (a changed original marks the translation for review). |
| `meta.polyglotcv.embedData` | The person's export choice (master document only): `false` = the PDF, DOCX and Markdown files carry no machine-readable data. Absent = they do. Never in a CV's export. |
| `meta.polyglotcv.nameSplit` | The master's choice of family-name split per name (`name`, `altName`); never guessed. |
| `meta.polyglotcv.stored` | The save stamp `{ rev, by, at }` of the document as stored in the browser (`localStorage`, key `polyglotcv:v2`): revision, the tab that saved it, when. Storage only: removed on load and on import (`migrate`), never in the document an agent reads, in backups or in exports. Tabs compare it so that none overwrites another's newer save. |

A *document* (the master with its CVs, ids and translations; what "Back up everything" and the stored data hold) and a
*CV export* (one materialised CV: the master text in the CV's language, its overrides, selection and order, its
application text and settings, without what it does not print) are both valid JSON Resume. Only the document has
`cvs`, `i18n`, `nameSplit` and ids. Importing a CV export gives a master; importing a backup restores everything.
