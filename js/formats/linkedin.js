/* LinkedIn "Get a copy of your data" export (ZIP of CSV files) — import only.
 * LinkedIn cannot import anything back, so there is no exporter. Columns are mapped by header name (their order
 * differs between exports); dates are "Mon YYYY", "YYYY" or "Mon D, YYYY" with English month abbreviations.
 * Files that are absent simply mean the section was empty. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model;

  /** RFC 4180 CSV → array of objects keyed by header. Skips LinkedIn's "Notes:" preamble (Connections.csv). */
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    const rows = []; let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    let h = 0;
    while (h < rows.length && (/^Notes:/.test(rows[h][0] || '') || rows[h].every((x) => !x.trim()))) h++;
    const head = (rows[h] || []).map((x) => x.trim());
    return rows.slice(h + 1).filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] || '').trim()])));
  }
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  /** "Mon YYYY" | "YYYY" | "Mon D, YYYY" | ISO → YYYY[-MM[-DD]] (as precise as given). */
  function date(s) {
    s = String(s || '').trim(); if (!s) return '';
    let m;
    if ((m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(s))) return s.slice(0, m[0].length);
    if ((m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(s)) && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    if ((m = /^([A-Za-z]{3})[a-z]*\.? (\d{4})$/.exec(s)) && MONTHS[m[1].toLowerCase()]) return `${m[2]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}`;
    if ((m = /^(\d{4})$/.exec(s))) return m[1];
    return '';
  }
  const entities = (s) => { if (!/&[#\w]+;/.test(s || '')) return s || ''; const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  /* LinkedIn flattens what people type: a line break becomes a space, so paragraphs arrive separated by runs of two
   * or more spaces and lists as inline " • " items. The functions below restore that structure and change nothing
   * else in the text. */
  const GLYPH = '•▪●◦‣', MARK_LINE = new RegExp(`^\\s*(?:[${GLYPH}]|[-*–]|\\d{1,2}[.)])\\s+`);
  const ABBR = /(?:^|[\s(])(?:Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Mt|vs|etc|e\.g|i\.e|cf|approx|Inc|Ltd|Co|Corp|No|Nr|Fig|Dept|Univ|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.$/i;
  /** Whether a run of spaces between `before` and `after` is a line break LinkedIn removed: it ends a sentence
   * (not an abbreviation such as "Mr.") or a "---" line, or a list item / "---" line follows. Never inside a
   * sentence: not after a comma or a letter, not before a lowercase word. */
  function isBreak(before, after) {
    if (new RegExp(`^[${GLYPH}]`).test(after) || /^([-–—_*=~])\1{2,}(\s|$)/.test(after) || /(^|\s)([-–—_*=~])\2{2,}$/.test(before)) return true;
    if (/^\p{Ll}/u.test(after)) return false;
    return /[.!?:;…"”’)\]»]$/.test(before) && !ABBR.test(before);
  }
  /** Runs of 2+ spaces stand for the line breaks LinkedIn removed (see isBreak); text with two spaces after every
   * sentence and none elsewhere (a typewriter habit) is left alone, as is every run that is not a break. */
  function paragraphs(text) {
    let t = entities(text).replace(/\r\n?/g, '\n');
    if (/\n/.test(t) || !/ {2,}/.test(t)) return t.trim();
    const typewriter = !/ {3,}/.test(t) && !/[.!?;:] (?=\S)/.test(t) && /[.!?] {2}/.test(t);
    if (typewriter && !new RegExp(` {2,}[${GLYPH}]`).test(t)) return t.trim();
    const parts = t.trim().split(/( {2,})/);
    let out = parts[0] || '';
    for (let i = 1; i + 1 < parts.length; i += 2) out += (isBreak(parts[i - 1], parts[i + 1]) ? '\n\n' : parts[i]) + parts[i + 1];
    return out;
  }
  /** One line → [lead, ...items] when it holds an inline list, else null. Glyph bullets (•) always mark items;
   * "- ", "* ", "– " and "1. "/"1) " only when the text is clearly list-shaped: at least two markers, each at the
   * start or after a sentence end or colon (numbers must count 1, 2, 3 …). */
  function inlineList(line) {
    const g = line.split(new RegExp(`(?:^|\\s+)[${GLYPH}]\\s+`));
    if (g.length > 1) return g.map((x) => x.trim());
    // The first marker opens the text or follows a sentence end or a colon. After a colon (or at the start) the
    // later items may end without punctuation; after a sentence end every later marker must follow one too.
    for (const mk of ['-', '*', '–']) {
      const first = new RegExp(`(?:^|(?<=[.!?:;])\\s+)\\${mk}\\s+`).exec(line);
      if (!first) continue;
      const lead = line.slice(0, first.index).trim(), rest = line.slice(first.index + first[0].length);
      const free = !lead || /:$/.test(lead);
      const seps = [...rest.matchAll(new RegExp(`(\\S?)\\s+\\${mk}\\s+`, 'g'))];
      if (!free && seps.some((x) => !/[.!?;]/.test(x[1]))) continue;
      const items = rest.split(new RegExp(`\\s+\\${mk}\\s+`)).map((x) => x.trim());
      if (items.length >= 2 && items.every(Boolean)) return [lead, ...items];
    }
    // "1. … 2. …": counting from 1; "1." opens the text or follows a colon, every later number a sentence end, a
    // colon, a semicolon or (after a colon lead) the previous item.
    const re = /(^|\S?)\s*(?<![\d.])(\d{1,2})[.)]\s+/g, hits = [];
    let mm;
    while ((mm = re.exec(line))) if (!mm.index || /\s/.test(line[mm.index + mm[1].length] || '')) hits.push({ n: +mm[2], prev: mm[1], at: mm.index + mm[1].length, len: mm[0].length - mm[1].length });
    if (hits.length >= 2 && hits.every((h, i) => h.n === i + 1)) {
      const lead = line.slice(0, hits[0].at).trim();
      if (!lead || /:$/.test(lead)) {
        const parts = [lead, ...hits.map((h, i) => line.slice(h.at + h.len, i + 1 < hits.length ? hits[i + 1].at : line.length).trim())];
        if (parts.slice(1).every(Boolean)) return parts;
      }
    }
    return null;
  }
  /** A description → { summary, highlights }: text before the list is the summary, each list item a highlight.
   * When text follows the list, everything stays in the summary in its order, list items as "• " lines. */
  function body(text) {
    const t = paragraphs(text);
    if (!t) return { summary: '', highlights: [] };
    const blocks = []; // { text, item }
    t.split('\n').forEach((line) => {
      if (!line.trim()) { blocks.push({ text: '', item: false, gap: true }); return; }
      const lineMark = MARK_LINE.exec(line);
      const rest = lineMark ? line.slice(lineMark[0].length) : line;
      const inl = /^\s*\d/.test(lineMark ? lineMark[0] : '') ? null : inlineList(rest);
      if (lineMark && !/^\s*\d/.test(lineMark[0])) {
        if (inl) inl.forEach((x, i) => x && blocks.push({ text: x, item: true })); else blocks.push({ text: rest.trim(), item: true });
      } else if (lineMark) blocks.push({ text: rest.trim(), item: true, num: line });
      else if (inl) inl.forEach((x, i) => x && blocks.push({ text: x, item: i > 0 }));
      else blocks.push({ text: line.trim(), item: false });
    });
    // numbered lines count only when they are a list (two or more)
    if (blocks.filter((b2) => b2.num).length < 2) blocks.forEach((b2) => { if (b2.num) { b2.text = b2.num.trim(); b2.item = false; } });
    const items = blocks.filter((b2) => b2.item);
    if (!items.length) return { summary: t, highlights: [] };
    const firstItem = blocks.findIndex((b2) => b2.item);
    const after = blocks.slice(firstItem).some((b2) => !b2.item && !b2.gap);
    if (after) {
      const out = []; let prevItem = false;
      blocks.forEach((b2) => {
        if (b2.gap) return;
        if (b2.item) out.push((prevItem ? '\n' : out.length ? '\n\n' : '') + '• ' + b2.text);
        else out.push((out.length ? '\n\n' : '') + b2.text);
        prevItem = b2.item;
      });
      return { summary: out.join(''), highlights: [] };
    }
    const lead = blocks.slice(0, firstItem).filter((b2) => !b2.gap).map((b2) => b2.text);
    return { summary: lead.join('\n\n'), highlights: items.map((b2) => b2.text) };
  }
  /** "Osaka, Osaka, Japan" → "Osaka, Japan": LinkedIn repeats a city that is also its region. */
  const place = (s) => String(s || '').split(/\s*,\s*/).filter((x, i, a) => x && (!i || x.toLowerCase() !== a[i - 1].toLowerCase())).join(', ');
  let countries = null;
  /** English country name → ISO 3166 code (LinkedIn writes country names in English). */
  function countryCode(name) {
    if (!countries) {
      countries = {};
      try {
        const dn = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
        for (let a = 65; a < 91; a++) for (let c = 65; c < 91; c++) {
          const code = String.fromCharCode(a, c), n = dn.of(code);
          if (n && n !== code && !/^(EU|EZ|UN|QO|XA|XB|ZZ)$/.test(code)) countries[n.toLowerCase()] = code;
        }
      } catch (e) { /* no Intl.DisplayNames: keep the text */ }
      Object.assign(countries, { 'united states of america': 'US', usa: 'US', 'korea, republic of': 'KR', 'republic of korea': 'KR', 'russian federation': 'RU', 'czech republic': 'CZ', 'türkiye': 'TR', turkey: 'TR', 'viet nam': 'VN' });
    }
    return countries[String(name || '').trim().toLowerCase()] || '';
  }
  /** LinkedIn's internal keys of volunteering causes (its API enum) → the labels its profile pages show. */
  const CAUSES = {
    animalrights: 'Animal Welfare', animalwelfare: 'Animal Welfare', artsandculture: 'Arts and Culture', children: 'Children',
    civilrights: 'Civil Rights and Social Action', civilrightsandsocialaction: 'Civil Rights and Social Action',
    economicempowerment: 'Economic Empowerment', education: 'Education', environment: 'Environment', health: 'Health',
    humanrights: 'Human Rights', humanitarianrelief: 'Disaster and Humanitarian Relief', disasterandhumanitarianrelief: 'Disaster and Humanitarian Relief',
    politics: 'Politics', povertyalleviation: 'Poverty Alleviation', scienceandtechnology: 'Science and Technology',
    socialservices: 'Social Services', veteransupport: 'Veteran Support',
  };
  /** A cause as people read it: a known key → its label; another camelCase / UPPER_SNAKE key → words; text as is. */
  function cause(s) {
    s = entities(s).trim();
    if (!s || /\s/.test(s)) return s;
    const k = CAUSES[s.toLowerCase().replace(/[^a-z]/g, '')];
    if (k) return k;
    if (!/[a-z][A-Z]|_/.test(s)) return s;
    const w = s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().trim();
    return w.charAt(0).toUpperCase() + w.slice(1);
  }

  const base = (n) => n.split('/').pop();
  function find(files, name) { const f = files.find((x) => base(x.name).toLowerCase() === name.toLowerCase()); return f ? parseCSV(U.dec(f.data)) : []; }
  const detectFiles = (files) => files.some((f) => /^(Profile|Positions)\.csv$/i.test(base(f.name)));

  function importFiles(files) {
    const m = M.empty(), b = m.basics;
    const p = find(files, 'Profile.csv')[0] || {};
    const given = p['First Name'] || '', family = p['Last Name'] || '';
    // LinkedIn stores first/last only; the display name is composed the way LinkedIn shows it. Edit if needed.
    Object.assign(b, { name: [given, family].filter(Boolean).join(' '), givenName: given, familyName: family, label: p.Headline || '' });
    b.summary = paragraphs(p.Summary || (find(files, 'Profile Summary.csv')[0] || {})['Profile Summary'] || '');
    // Address is what the person typed (kept as is); Geo Location is LinkedIn's "City, Region, Country".
    const geo = place(p['Geo Location']).split(', ').filter(Boolean), cc = geo.length > 1 ? countryCode(geo[geo.length - 1]) : '';
    if (p.Address) b.location = { address: p.Address, postalCode: p['Zip Code'] || '' };
    else if (cc && geo.length <= 3) b.location = { city: geo[0], region: geo.length === 3 ? geo[1] : '', postalCode: p['Zip Code'] || '', countryCode: cc };
    else b.location = { address: geo.join(', '), postalCode: p['Zip Code'] || '' };
    const sites = String(p.Websites || '').replace(/^\[|\]$/g, '').split(/,(?=[A-Za-z_]+:(?!\/\/))/).map((w) => w.trim()).filter(Boolean)
      .map((w) => { const m2 = /^([A-Za-z_]+):(?!\/\/)(.*)$/.exec(w); return m2 ? { type: m2[1].toUpperCase(), url: m2[2].trim() } : { type: '', url: w }; }).filter((w) => w.url);
    const personal = sites.find((w) => /PERSONAL|PORTFOLIO|BLOG/.test(w.type)) || sites[0];
    if (personal) b.url = personal.url;
    sites.filter((w) => w !== personal).forEach((w) => b.profiles.push({ network: w.type ? w.type.charAt(0) + w.type.slice(1).toLowerCase().replace(/_/g, ' ') : '', url: w.url }));
    String(p['Twitter Handles'] || '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim().replace(/^@/, '')).filter(Boolean).forEach((h) => b.profiles.push({ network: 'X', username: h, url: 'https://x.com/' + h }));
    const mails = find(files, 'Email Addresses.csv');
    b.email = ((mails.find((e) => /yes/i.test(e.Primary || '')) || mails.find((e) => /yes/i.test(e.Confirmed || '')) || mails[0]) || {})['Email Address'] || '';
    // A row may hold only a country calling code ("+44"): take the first number with enough digits to dial.
    const phones = find(files, 'PhoneNumbers.csv').filter((x) => (x.Number || '').replace(/\D/g, '').length >= 6);
    const ph = phones[0];
    b.phone = ph ? ph.Number.trim() + (ph.Extension ? ' ext. ' + ph.Extension.trim() : '') : '';

    const col = (r, ...ks) => { for (const k of ks) if (r[k]) return r[k]; return ''; };
    m.work = find(files, 'Positions.csv').map((r) => ({ name: entities(r['Company Name']), position: entities(r.Title), location: place(r.Location), startDate: date(r['Started On']), endDate: date(r['Finished On']), ...body(r.Description) }));
    m.education = find(files, 'Education.csv').map((r) => ({ institution: entities(r['School Name']), studyType: entities(r['Degree Name']), startDate: date(r['Start Date']), endDate: date(r['End Date']), summary: [paragraphs(r.Notes), paragraphs(r.Activities)].filter(Boolean).join('\n\n') }));
    // Courses are not tied to a school in the export: with exactly one school they belong to it; otherwise they get an
    // entry of their own (no institution is made up; layouts head it with their word for "Courses").
    const courses = find(files, 'Courses.csv').map((r) => [entities(r.Name), r.Number ? `(${entities(r.Number)})` : ''].filter(Boolean).join(' ')).filter(Boolean);
    if (courses.length && m.education.length === 1) m.education[0].courses = courses;
    else if (courses.length) m.education.push({ courses });
    m.skills = find(files, 'Skills.csv').map((r) => ({ name: entities(r.Name) })).filter((s) => s.name);
    m.languages = find(files, 'Languages.csv').map((r) => ({ language: r.Name, fluency: /native/i.test(r.Proficiency) ? '' : r.Proficiency, native: /native/i.test(r.Proficiency || '') }));
    m.certificates = find(files, 'Certifications.csv').map((r) => ({ name: entities(r.Name), issuer: entities(r.Authority), url: r.Url || '', date: date(r['Started On']), number: r['License Number'] || '' }));
    m.projects = find(files, 'Projects.csv').map((r) => { const x = body(r.Description); return { name: entities(r.Title), description: x.summary, highlights: x.highlights, url: r.Url || '', startDate: date(r['Started On']), endDate: date(r['Finished On']) }; });
    m.publications = find(files, 'Publications.csv').map((r) => ({ name: entities(r.Name), publisher: entities(r.Publisher), releaseDate: date(r['Published On']), summary: paragraphs(r.Description), url: r.Url || '' }));
    // Patents: JSON Resume has no section for them; a patent is a publication of the patent office.
    m.publications.push(...find(files, 'Patents.csv').map((r) => ({ name: entities(r.Title), publisher: [entities(col(r, 'Patent Office', 'Office')), col(r, 'Patent Number', 'Number', 'Application Number')].filter(Boolean).join(', '), releaseDate: date(col(r, 'Issued On', 'Filed On')), summary: paragraphs(r.Description), url: r.Url || '' })));
    m.awards = find(files, 'Honors.csv').map((r) => ({ title: entities(r.Title), summary: paragraphs(r.Description), date: date(r['Issued On']) }));
    m.awards.push(...find(files, 'Test Scores.csv').map((r) => ({ title: entities(r.Name), summary: [r.Score, paragraphs(r.Description)].filter(Boolean).join('\n\n'), date: date(col(r, 'Date', 'Test Date')) })));
    m.volunteer = find(files, 'Volunteering.csv').map((r) => { const x = body(r.Description); return { organization: entities(r['Company Name']), position: entities(r.Role), startDate: date(r['Started On']), endDate: date(r['Finished On']), summary: x.summary, highlights: [...x.highlights, cause(r.Cause)] }; });
    m.interests = find(files, 'Causes You Care About.csv').map((r) => ({ name: cause(r['Supported Cause']) })).filter((x) => x.name);
    m.references = find(files, 'Recommendations_Received.csv').filter((r) => !r.Status || /visible/i.test(r.Status))
      .map((r) => ({ name: [[r['First Name'], r['Last Name']].filter(Boolean).join(' '), r['Job Title'], r.Company].filter(Boolean).join(', '), reference: paragraphs(r.Text) }));
    return M.imported(U.clean(m), null); // a LinkedIn export states no resume language
  }

  /** What the import leaves out and why, for the person to read (one sentence each). */
  function notices(files) {
    const out = [];
    if (find(files, 'Organizations.csv').length) out.push('Organizations were not imported: JSON Resume has no section for memberships.');
    return out;
  }

  PCV.formats.linkedin = {
    id: 'linkedin', label: 'LinkedIn data export (ZIP)', importOnly: true,
    detectFiles, importFiles, notices, parseCSV, date, body, paragraphs,
  };
})();
