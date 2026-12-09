/* Europass CV XML — the 2020+ "Candidate" format (ns http://www.europass.eu/1.0) produced and accepted by the
 * Europass online editor. There is no officially published XSD; this follows real editor exports.
 * Rich text fields hold HTML stored as escaped text, as the editor expects. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model, C = PCV.codes;
  const { x } = U;
  const NS = {
    xmlns: 'http://www.europass.eu/1.0', 'xmlns:oa': 'http://www.openapplications.org/oagis/9',
    'xmlns:eures': 'http://www.europass_eures.eu/1.0', 'xmlns:hr': 'http://www.hr-xml.org/3',
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance', 'xsi:schemaLocation': 'http://www.europass.eu/1.0 Candidate.xsd',
  };
  const SOCIAL = ['facebook', 'twitter', 'instagram', 'linkedin', 'youtube', 'pinterest', 'tumblr'];
  const isDate = (d) => /^\d{4}(-\d{2}(-\d{2})?)?$/.test(U.normDate(d || ''));
  const fdt = (d) => (isDate(d) ? x('hr:FormattedDateTime', null, U.normDate(d)) : null);
  const html = (s, items) => {
    const h = PCV.render.rich(s) + (items && items.length ? '<ul>' + items.map((i) => `<li>${U.esc(i)}</li>`).join('') + '</ul>' : '');
    return h || null;
  };
  const absUrl = (u) => (!u ? '' : /^[a-z][\w+.-]*:/i.test(u) ? u : 'https://' + u);
  const cc = (c) => (/^[A-Za-z]{2}$/.test(c || '') ? c.toLowerCase() : null);

  function names(b) {
    if (b.givenName || b.familyName) return { given: b.givenName || '', family: b.familyName || '' };
    // Never split a name: the whole name goes, as written, into the given-name slot.
    return { given: M.displayName(b), family: '' };
  }
  const personName = (b) => { const n = names(b); return x('PersonName', { $keep: true }, x('oa:GivenName', { $keep: true }, n.given), x('hr:FamilyName', { $keep: true }, n.family)); };

  function exportXML(model) {
    const m = U.clean(U.deepCopy(model));
    const b = m.basics || {}, loc = b.location || {}, s = M.settings(model), L = PCV.i18n.labels(model);
    const id = 'pcv-' + Math.random().toString(36).slice(2, 10);
    // languageCode is required by the Europass schema: with no language set, 'und' (undetermined, ISO 639-2), never a guess
    const lang2 = s.locale ? String(s.locale).split('-')[0].toLowerCase() : 'und';

    const comms = [];
    if (b.email) comms.push(x('Communication', null, x('ChannelCode', null, 'Email'), x('oa:URI', null, b.email)));
    const ph = C.splitPhone(b.phone, { country: loc.countryCode, locale: s.locale });
    if (ph) comms.push(x('Communication', null, x('ChannelCode', null, 'Telephone'), x('UseCode', null, 'mobile'), x('CountryDialing', null, ph.cc), x('oa:DialNumber', null, ph.number)));
    if (b.url) comms.push(x('Communication', null, x('ChannelCode', null, 'Web'), x('oa:URI', null, absUrl(b.url))));
    (b.profiles || []).filter((p) => p.url).forEach((p) => {
      const net = String(p.network || '').toLowerCase().replace(/^x$/, 'twitter');
      comms.push(SOCIAL.includes(net)
        ? x('Communication', null, x('ChannelCode', null, 'Social Media'), x('UseCode', null, net), x('oa:URI', null, absUrl(p.url)))
        : x('Communication', null, x('ChannelCode', null, 'Web'), x('oa:URI', null, absUrl(p.url))));
    });
    const addrLine = [...U.lines(loc.address), loc.region].filter(Boolean).join(', ');
    if (addrLine || loc.city || loc.countryCode || loc.postalCode) {
      comms.push(x('Communication', null, x('UseCode', null, 'home'), x('Address', { type: 'home' },
        x('oa:AddressLine', null, addrLine), x('oa:CityName', null, loc.city), x('CountryCode', null, cc(loc.countryCode)), x('oa:PostalCode', null, loc.postalCode))));
    }
    const natives = (m.languages || []).filter((l) => l.native);

    const person = x('CandidatePerson', null, personName(b), comms,
      (b.nationalities || []).map((n) => x('NationalityCode', null, cc(n))),
      isDate(b.birthDate) ? x('hr:BirthDate', null, U.normDate(b.birthDate)) : null,
      natives.map((l) => { const c3 = C.toIso6392(l.code); return c3 ? x('PrimaryLanguageCode', { name: 'NORMAL' }, c3) : x('PrimaryLanguageCode', { name: 'FREE_TEXT' }, l.language); }));

    const supplier = x('CandidateSupplier', null,
      x('hr:PartyID', { schemeID: id, schemeName: 'PartyID', schemeAgencyName: 'EUROPASS', schemeVersionID: '1.0', $keep: true }),
      x('hr:PartyName', null, 'Owner'),
      x('PersonContact', null, personName(b), b.email ? x('Communication', null, x('ChannelCode', null, 'Email'), x('oa:URI', null, b.email)) : null),
      x('hr:PrecedenceCode', null, '1'));

    const employment = (m.work || []).map((w) => {
      const esco = /^https?:\/\/data\.europa\.eu\/esco\/occupation\//.test(w.occupationCode || '');
      return x('EmployerHistory', null,
        x('hr:OrganizationName', null, w.name),
        w.url ? x('OrganizationContact', null, x('Communication', null, x('ChannelCode', null, 'Web'), x('oa:URI', null, absUrl(w.url)))) : null,
        x('PositionHistory', null,
          x('PositionTitle', esco ? { typeCode: 'URI', languageID: w.occupationCode } : { typeCode: 'FREETEXT' }, w.position || w.name || '—'),
          x('eures:EmploymentPeriod', null,
            w.startDate && isDate(w.startDate) ? x('eures:StartDate', null, fdt(w.startDate)) : null,
            w.endDate && isDate(w.endDate) ? x('eures:EndDate', null, fdt(w.endDate)) : null,
            x('hr:CurrentIndicator', null, String(!w.endDate))),
          x('oa:Description', null, html(w.summary || w.description, w.highlights)),
          x('City', null, w.location)));
    });

    const education = (m.education || []).map((e) => x('EducationOrganizationAttendance', null,
      x('hr:OrganizationName', null, e.institution),
      e.url ? x('OrganizationContact', null, x('Communication', null, x('ChannelCode', null, 'Web'), x('oa:URI', null, absUrl(e.url)))) : null,
      x('AttendancePeriod', null,
        isDate(e.startDate) ? x('StartDate', null, fdt(e.startDate)) : null,
        isDate(e.endDate) ? x('EndDate', null, fdt(e.endDate)) : null,
        x('Ongoing', null, String(!!e.startDate && !e.endDate))),
      x('EducationDegree', null,
        x('hr:DegreeName', null, [e.studyType, e.area].filter(Boolean).join(', ') || e.institution || '—'),
        x('OccupationalSkillsCovered', null, html(e.summary, (e.courses || []).length ? e.courses : null)),
        e.score ? x('FinalGrade', null, x('hr:ScoreText', null, e.score)) : null),
      e.url ? x('Link', null, absUrl(e.url)) : null));

    const pubs = (m.publications || []).map((p) => x('Publication', null,
      x('Title', null, p.name || '—'), x('Year', null, (U.normDate(p.releaseDate).match(/^\d{4}/) || [])[0]),
      x('Publisher', null, p.publisher), x('Reference', null, p.url ? absUrl(p.url) : null),
      x('hr:FormattedPublicationDescription', null, html(p.summary))));

    const langs = (m.languages || []).filter((l) => !l.native).map((l) => {
      const c3 = C.toIso6392(l.code);
      const dims = C.CEFR_DIMS.filter(([k]) => l.cefr && C.CEFR.includes(l.cefr[k])).map(([k, code]) =>
        x('eures:CompetencyDimension', null, x('hr:CompetencyDimensionTypeCode', null, code), x('eures:Score', null, x('hr:ScoreText', null, l.cefr[k]))));
      return x('PersonCompetency', null, c3 ? x('CompetencyID', { schemeName: 'NORMAL' }, c3) : x('CompetencyID', { schemeName: 'FREE_TEXT' }, l.language || l.code),
        x('hr:TaxonomyID', null, 'language'), dims);
    });

    const seen = new Set();
    const comp = (name) => { const k = String(name).trim().toLowerCase(); if (!k || seen.has(k)) return null; seen.add(k); return x('PersonCompetency', null, x('hr:TaxonomyID', null, 'Digital_Skill'), x('hr:CompetencyName', null, name)); };
    const skills = (m.skills || []).map((sk) => ((sk.keywords || []).length
      ? x('SkillsGroup', null, x('Title', null, [sk.name, sk.level].filter(Boolean).join(' — ') || '—'), sk.keywords.map(comp))
      : comp([sk.name, sk.level].filter(Boolean).join(' — '))));

    // Sections Europass imports only as custom sections: one <Others> per entry (the editor merges same-titled ones).
    const others = [];
    const other = (title, o) => others.push(x('Others', null, x('Title', null, title), x('Other', null,
      x('Title', null, o.title || '—'),
      o.start || o.end ? x('Date', null, isDate(o.start) ? x('StartDate', null, fdt(o.start)) : null, isDate(o.end) ? x('EndDate', null, fdt(o.end)) : null) : null,
      x('Description', null, o.desc), o.link ? x('Link', null, absUrl(o.link)) : null)));
    (m.certificates || []).forEach((c) => other(L.certificates, { title: c.name, start: c.date, desc: c.issuer ? `<p>${U.esc(c.issuer)}</p>` : null, link: c.url }));
    (m.projects || []).forEach((p) => other(L.projects, { title: p.name, start: p.startDate, end: p.endDate, desc: html([[(p.roles || []).join(', '), p.entity].filter(Boolean).join(' · '), p.description].filter(Boolean).join('\n\n'), p.highlights), link: p.url }));
    (m.awards || []).forEach((a) => other(L.awards, { title: a.title, start: a.date, desc: html([a.awarder, a.summary].filter(Boolean).join('\n\n')) }));
    (m.volunteer || []).forEach((v) => other(L.volunteer, { title: [v.position, v.organization].filter(Boolean).join(' — '), start: v.startDate, end: v.endDate, desc: html(v.summary, v.highlights), link: v.url }));
    (m.interests || []).forEach((i) => other(L.interests, { title: i.name, desc: (i.keywords || []).length ? `<p>${U.esc(i.keywords.join(', '))}</p>` : null }));
    (m.references || []).forEach((r) => other(L.references, { title: r.name, desc: html(r.reference) }));

    const customTitles = [...new Set(others.map((o) => o.children[0].children[0]))];
    const order = [];
    if (employment.length) order.push('work-experience');
    if (education.length) order.push('education-training');
    if ((m.languages || []).length) order.push('language');
    if (skills.length) order.push('profile-skills');
    if (pubs.length) order.push('publication');

    const doc = x('Candidate', NS,
      x('hr:DocumentID', { schemeID: id, schemeName: 'DocumentIdentifier', schemeAgencyName: 'EUROPASS', schemeVersionID: '4.0', $keep: true }),
      supplier, person,
      x('CandidateProfile', { languageCode: lang2, $keep: true },
        x('hr:ID', { schemeID: id, schemeName: 'CandidateProfileID', schemeAgencyName: 'EUROPASS', schemeVersionID: '1.0', $keep: true }),
        x('hr:ExecutiveSummary', null, html(b.summary)),
        employment.length ? x('EmploymentHistory', null, employment) : null,
        education.length ? x('EducationHistory', null, education) : null,
        pubs.length ? x('PublicationHistory', null, pubs) : null,
        langs.length ? x('PersonQualifications', null, langs) : null,
        skills.filter(Boolean).length ? x('Skills', null, skills) : null,
        others),
      x('RenderingInformation', null, x('Design', null,
        x('Template', null, 'Template1'), x('Color', null, 'Default'), x('FontSize', null, 'Medium'), x('Logo', null, 'FirstPage'), x('PageNumbers', null, 'true'),
        x('SectionsOrder', null, order.map((t) => x('Section', null, x('Title', null, t))), customTitles.map((t) => x('Section', null, x('Title', null, t), x('Custom', null, 'true')))))));
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<!-- Generated by ' + PCV.GENERATOR + ' -->\n' + U.serializeXML(doc) + '\n';
  }

  function warnings(model) {
    const b = model.basics || {}, w = [], at = (path) => (message) => w.push({ message, path });
    const phone = at('basics.phone'), name = at('basics.name');
    const ph = b.phone && C.splitPhone(b.phone, { country: (b.location || {}).countryCode, locale: M.settings(model).locale });
    if (b.phone && !ph) phone('Europass needs the country calling code of your phone number and it could not be determined (add your country under Where you live, or write the number as +country code…); the phone number was left out.');
    else if (ph && ph.assumed) phone(`Your phone number has no country code; Europass and HR Open get it as ${ph.international} (assumed from ${U.displayName('region', ph.assumed, 'en') || ph.assumed}). Write it with +country code if that is wrong.`);
    (b.nationalities || []).filter((n) => !/^[A-Za-z]{2}$/.test(n)).forEach((n) => at('basics.nationalities')(`Europass needs ISO country codes for nationality; “${n}” was left out.`));
    if (!M.settings(model).locale) w.push({ message: 'No language is set: Europass requires one, so the Europass file says “und” (undetermined). Set the language to state it.' });
    if (b.pronouns) at('basics.pronouns')('Europass has no field for pronouns; they are left out of the Europass file.');
    if (!b.givenName && !b.familyName && b.name) name('Europass stores a given and a family name separately. Choose below which part of your name is the family name (or “No family name”); until then your full name goes, unsplit, into the given-name field.');
    else if ((b.givenName || b.familyName) && b.name && b.name !== [b.givenName, b.familyName].filter(Boolean).join(' ')) name(`Europass stores only given and family name parts, not how your full name is written; the Europass editor will display it as “${[b.givenName, b.familyName].filter(Boolean).join(' ')}”. Re-importing here restores the order for languages that put the family name first.`);
    ['work', 'education', 'projects', 'volunteer'].forEach((k) => (model[k] || []).forEach((it, i) => ['startDate', 'endDate'].forEach((f) => {
      if (it && it[f] && !isDate(it[f])) w.push({ message: `Europass accepts only YYYY, YYYY-MM or YYYY-MM-DD dates; “${it[f]}” was left out.`, path: M.entryPath(k, it, i) + '.' + f });
    })));
    return w;
  }

  /* ---------- Import ---------- */
  const FAMILY_FIRST = /^(hu|ja|ko|zh|vi|mn|km|my)(-|$)/i;
  function htmlParts(s) {
    if (!s) return { text: '', items: [] };
    const d = new DOMParser().parseFromString(`<body>${s}</body>`, 'text/html').body;
    const items = Array.from(d.querySelectorAll('li')).map((li) => li.textContent.trim()).filter(Boolean);
    d.querySelectorAll('ul,ol').forEach((u) => u.remove());
    d.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    const ps = Array.from(d.querySelectorAll('p')).map((p) => p.textContent.trim()).filter(Boolean);
    return { text: ps.length ? ps.join('\n\n') : d.textContent.trim(), items };
  }
  const htmlText = (s) => { const p = htmlParts(s); return [p.text, ...p.items.map((i) => '- ' + i)].filter(Boolean).join('\n'); };

  function importXML(text) {
    const doc = U.parseXML(text);
    const root = doc.documentElement;
    if (root.localName !== 'Candidate') throw new Error('Not a Europass Candidate document (old Europass v3 “SkillsPassport” XML is not supported).');
    const { q, qa, txt, kids } = U;
    const m = M.empty();
    const person = q(root, 'CandidatePerson') || q(root, 'CandidateSupplier/PersonContact');
    const profile = q(root, 'CandidateProfile');
    const code = profile && profile.getAttribute('languageCode');
    const lang = code && code !== 'und' ? code : ''; // 'und': the file states no language
    if (lang) m.meta.polyglotcv.locale = lang;
    const b = m.basics;
    b.givenName = txt(person, 'PersonName/GivenName'); b.familyName = txt(person, 'PersonName/FamilyName');
    b.name = (FAMILY_FIRST.test(lang || '') ? [b.familyName, b.givenName] : [b.givenName, b.familyName]).filter(Boolean).join(' ');
    if (!b.familyName) { b.name = b.givenName; b.givenName = ''; } // round-trip of an unsplit name
    kids(person, 'Communication').forEach((c) => {
      const ch = txt(c, 'ChannelCode'), uri = txt(c, 'URI');
      if (ch === 'Email' && !b.email) b.email = uri;
      else if (ch === 'Telephone' && !b.phone) b.phone = C.joinPhone(txt(c, 'CountryDialing'), txt(c, 'DialNumber'));
      else if (ch === 'Web') { if (!b.url) b.url = uri; else b.profiles.push({ url: uri }); }
      else if (ch === 'Social Media') { const n = txt(c, 'UseCode'); b.profiles.push({ network: n === 'other' ? txt(c, 'OtherTitle') : n.charAt(0).toUpperCase() + n.slice(1), url: uri }); }
      const a = q(c, 'Address');
      if (a) b.location = { address: txt(a, 'AddressLine'), city: txt(a, 'CityName'), postalCode: txt(a, 'PostalCode'), countryCode: txt(a, 'CountryCode').toUpperCase() };
    });
    b.nationalities = kids(person, 'NationalityCode').map((n) => n.textContent.trim().toUpperCase());
    b.birthDate = txt(person, 'BirthDate');
    kids(person, 'PrimaryLanguageCode').forEach((p) => {
      const v = p.textContent.trim();
      const code = p.getAttribute('name') === 'FREE_TEXT' ? '' : C.fromIso6392(v);
      m.languages.push({ language: code ? U.displayName('language', code, lang || 'en') : v, code, native: true });
    });
    if (!profile) return M.imported(m, lang);
    b.summary = htmlText(txt(profile, 'ExecutiveSummary'));
    qa(profile, 'EmploymentHistory/EmployerHistory').forEach((eh) => {
      kids(eh, 'PositionHistory').forEach((ph) => {
        const d = htmlParts(txt(ph, 'Description'));
        const title = q(ph, 'PositionTitle');
        m.work.push({
          name: txt(eh, 'OrganizationName'), position: txt(ph, 'PositionTitle'),
          occupationCode: title && title.getAttribute('typeCode') === 'URI' ? title.getAttribute('languageID') || '' : '',
          url: (kids(q(eh, 'OrganizationContact'), 'Communication').map((c) => txt(c, 'URI')).find(Boolean)) || '',
          location: [txt(ph, 'City'), txt(ph, 'Country') ? U.displayName('region', txt(ph, 'Country'), lang) : ''].filter(Boolean).join(', '),
          startDate: txt(ph, 'EmploymentPeriod/StartDate/FormattedDateTime'), endDate: txt(ph, 'EmploymentPeriod/EndDate/FormattedDateTime'),
          summary: d.text, highlights: d.items,
        });
      });
    });
    qa(profile, 'EducationHistory/EducationOrganizationAttendance').forEach((ea) => {
      const d = htmlParts(txt(ea, 'EducationDegree/OccupationalSkillsCovered'));
      m.education.push({
        institution: txt(ea, 'OrganizationName'), studyType: txt(ea, 'EducationDegree/DegreeName'),
        startDate: txt(ea, 'AttendancePeriod/StartDate/FormattedDateTime'), endDate: txt(ea, 'AttendancePeriod/EndDate/FormattedDateTime'),
        score: txt(ea, 'EducationDegree/FinalGrade/ScoreText'), url: txt(ea, 'Link'), summary: d.text, courses: d.items,
      });
    });
    qa(profile, 'PublicationHistory/Publication').forEach((p) => m.publications.push({ name: txt(p, 'Title'), publisher: txt(p, 'Publisher') || txt(p, 'Journal'), releaseDate: txt(p, 'Year'), url: txt(p, 'Reference') || txt(p, 'DOI/Link'), summary: htmlText(txt(p, 'FormattedPublicationDescription')) }));
    qa(profile, 'PersonQualifications/PersonCompetency').forEach((pc) => {
      if (txt(pc, 'TaxonomyID') !== 'language') return;
      const id = q(pc, 'CompetencyID'), free = id && id.getAttribute('schemeName') === 'FREE_TEXT';
      const code = free ? '' : C.fromIso6392(txt(pc, 'CompetencyID'));
      const cefr = {};
      kids(pc, 'CompetencyDimension').forEach((d) => { const k = C.CEFR_DIMS.find(([, c]) => c === txt(d, 'CompetencyDimensionTypeCode')); if (k) cefr[k[0]] = txt(d, 'Score/ScoreText'); });
      m.languages.push({ language: free ? txt(pc, 'CompetencyID') : U.displayName('language', code, lang || 'en'), code, cefr });
    });
    const sk = q(profile, 'Skills');
    kids(sk, 'SkillsGroup').forEach((g) => { const [name, level] = txt(g, 'Title').split(' — '); m.skills.push({ name, level: level || '', keywords: kids(g, 'PersonCompetency').map((c) => txt(c, 'CompetencyName')) }); });
    kids(sk, 'PersonCompetency').forEach((c) => { const [name, level] = txt(c, 'CompetencyName').split(' — '); m.skills.push({ name, level: level || '' }); });
    // Legacy digital skills (older editor exports)
    qa(profile, 'DigitalSkills/DigitalSkillsGroup').forEach((g) => m.skills.push({ name: txt(g, 'Title'), keywords: kids(g, 'PersonCompetency').map((c) => txt(c, 'CompetencyName')).filter(Boolean) }));
    // Custom sections → match titles against known labels in every built-in language.
    const T = PCV.i18n.TABLE;
    const which = (title) => ['certificates', 'projects', 'awards', 'volunteer', 'interests', 'references'].find((k) => Object.values(T).some((t) => t[k].toLowerCase() === title.toLowerCase())) || 'projects';
    kids(profile, 'Others').forEach((o) => {
      const sec = which(txt(o, 'Title'));
      kids(o, 'Other').forEach((it) => {
        const title = txt(it, 'Title'), start = txt(it, 'Date/StartDate/FormattedDateTime'), end = txt(it, 'Date/EndDate/FormattedDateTime'), link = txt(it, 'Link');
        const d = htmlParts(txt(it, 'Description'));
        if (sec === 'certificates') m.certificates.push({ name: title, date: start, issuer: d.text, url: link });
        else if (sec === 'awards') { const [awarder, ...rest] = d.text.split('\n\n'); m.awards.push({ title, date: start, awarder: rest.length ? awarder : '', summary: rest.length ? rest.join('\n\n') : awarder }); }
        else if (sec === 'volunteer') { const [position, organization] = title.split(' — '); m.volunteer.push({ position, organization: organization || '', startDate: start, endDate: end, summary: d.text, highlights: d.items, url: link }); }
        else if (sec === 'interests') m.interests.push({ name: title, keywords: d.text ? d.text.split(',').map((s) => s.trim()) : [] });
        else if (sec === 'references') m.references.push({ name: title, reference: d.text });
        else m.projects.push({ name: title, startDate: start, endDate: end, description: d.text, highlights: d.items, url: link });
      });
    });
    return M.imported(m, lang);
  }

  PCV.formats.europass = {
    id: 'europass', label: 'Europass CV (XML)', filename: 'europass-cv.xml', pdfName: 'attachment.xml', mime: 'application/xml', // attachment.xml: the name the Europass editor itself uses inside its PDFs
    export: exportXML, warnings,
    detect: (text) => /<(\w+:)?Candidate[\s>]/.test(text) && /europass/i.test(text),
    import: importXML,
  };
})();
