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
  /** Split a description into summary + bullet highlights when it is written as a list. */
  function body(text) {
    const ls = entities(text).split(/\r?\n/);
    const bul = ls.filter((l) => /^\s*[-•*▪●]\s+/.test(l));
    if (bul.length && bul.length >= ls.filter((l) => l.trim()).length - 1) {
      return { summary: ls.filter((l) => l.trim() && !/^\s*[-•*▪●]\s+/.test(l)).join('\n'), highlights: bul.map((l) => l.replace(/^\s*[-•*▪●]\s+/, '').trim()) };
    }
    return { summary: entities(text), highlights: [] };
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
    b.summary = entities(p.Summary || (find(files, 'Profile Summary.csv')[0] || {})['Profile Summary'] || '');
    b.location = { address: p.Address || p['Geo Location'] || '', postalCode: p['Zip Code'] || '' };
    const sites = String(p.Websites || '').replace(/^\[|\]$/g, '').split(/,(?=[A-Z_]+:)/).filter(Boolean).map((w) => { const i = w.indexOf(':'); return { type: w.slice(0, i), url: w.slice(i + 1) }; });
    const personal = sites.find((w) => /PERSONAL|PORTFOLIO|BLOG/.test(w.type)) || sites[0];
    if (personal) b.url = personal.url;
    sites.filter((w) => w !== personal).forEach((w) => b.profiles.push({ network: w.type.charAt(0) + w.type.slice(1).toLowerCase(), url: w.url }));
    String(p['Twitter Handles'] || '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()).filter(Boolean).forEach((h) => b.profiles.push({ network: 'X', username: h.replace(/^@/, ''), url: 'https://x.com/' + h.replace(/^@/, '') }));
    const mails = find(files, 'Email Addresses.csv');
    b.email = ((mails.find((e) => /yes/i.test(e.Primary || '')) || mails[0]) || {})['Email Address'] || '';
    b.phone = (find(files, 'PhoneNumbers.csv').find((x) => x.Number) || {}).Number || '';

    m.work = find(files, 'Positions.csv').map((r) => ({ name: entities(r['Company Name']), position: entities(r.Title), location: r.Location || '', startDate: date(r['Started On']), endDate: date(r['Finished On']), ...body(r.Description) }));
    m.education = find(files, 'Education.csv').map((r) => ({ institution: entities(r['School Name']), studyType: entities(r['Degree Name']), startDate: date(r['Start Date']), endDate: date(r['End Date']), summary: [entities(r.Notes), entities(r.Activities)].filter(Boolean).join('\n\n') }));
    m.skills = find(files, 'Skills.csv').map((r) => ({ name: entities(r.Name) })).filter((s) => s.name);
    m.languages = find(files, 'Languages.csv').map((r) => ({ language: r.Name, fluency: /native/i.test(r.Proficiency) ? '' : r.Proficiency, native: /native/i.test(r.Proficiency || '') }));
    m.certificates = find(files, 'Certifications.csv').map((r) => ({ name: entities(r.Name), issuer: entities(r.Authority), url: r.Url || '', date: date(r['Started On']), number: r['License Number'] || '' }));
    m.projects = find(files, 'Projects.csv').map((r) => ({ name: entities(r.Title), description: entities(r.Description), url: r.Url || '', startDate: date(r['Started On']), endDate: date(r['Finished On']) }));
    m.publications = find(files, 'Publications.csv').map((r) => ({ name: entities(r.Name), publisher: entities(r.Publisher), releaseDate: date(r['Published On']), summary: entities(r.Description), url: r.Url || '' }));
    m.awards = find(files, 'Honors.csv').map((r) => ({ title: entities(r.Title), summary: entities(r.Description), date: date(r['Issued On']) }));
    m.volunteer = find(files, 'Volunteering.csv').map((r) => ({ organization: entities(r['Company Name']), position: entities(r.Role), startDate: date(r['Started On']), endDate: date(r['Finished On']), ...body(r.Description), highlights: r.Cause ? [entities(r.Cause)] : [] }));
    m.interests = find(files, 'Causes You Care About.csv').map((r) => ({ name: r['Supported Cause'] })).filter((x) => x.name);
    m.references = find(files, 'Recommendations_Received.csv').filter((r) => !r.Status || /visible/i.test(r.Status))
      .map((r) => ({ name: [[r['First Name'], r['Last Name']].filter(Boolean).join(' '), r['Job Title'], r.Company].filter(Boolean).join(', '), reference: entities(r.Text) }));
    return M.imported(U.clean(m), null); // a LinkedIn export states no resume language
  }

  PCV.formats.linkedin = {
    id: 'linkedin', label: 'LinkedIn data export (ZIP)', importOnly: true,
    detectFiles, importFiles, parseCSV, date,
  };
})();
