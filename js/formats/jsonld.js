/* JSON-LD using the schema.org vocabulary (Person, Role, EducationalOccupationalCredential, ...).
 * Europass itself has no JSON-LD CV format; ESCO occupation URIs are linked where the person supplied them. */
(function () {
  'use strict';
  const PCV = window.PCV, U = PCV.util, M = PCV.model;

  function exportLD(model) {
    const m = U.clean(U.deepCopy(model));
    const b = m.basics || {}, loc = b.location || {}, s = M.settings(model);
    const org = (name, url, type = 'Organization') => (name || url ? { '@type': type, name, url } : undefined);
    const occ = (code) => (!code ? undefined : /^https?:/.test(code) ? { '@type': 'Occupation', '@id': code } : { '@type': 'Occupation', occupationalCategory: { '@type': 'CategoryCode', codeValue: code, inCodeSet: 'https://www.ilo.org/public/english/bureau/stat/isco/isco08/' } });
    const role = (it, orgName) => ({
      '@type': 'EmployeeRole', roleName: it.position, startDate: it.startDate, endDate: it.endDate,
      description: [it.summary, ...(it.highlights || []).map((h) => '• ' + h)].filter(Boolean).join('\n') || undefined,
      hasOccupation: occ(it.occupationCode), location: it.location,
      worksFor: org(orgName, it.url),
    });
    const CEFR_URL = 'https://www.coe.int/en/web/common-european-framework-reference-languages';
    const DIM_NAMES = { listening: 'Listening', reading: 'Reading', spokenInteraction: 'Spoken interaction', spokenProduction: 'Spoken production', writing: 'Writing' };
    const lang = (l) => ({ '@type': 'Language', name: l.language, alternateName: l.code });
    // schema.org knowsLanguage has no levels: each CEFR self-assessment is a claimed skill, coded in the CEFR scale.
    const cefrSkills = (m.languages || []).flatMap((l) => PCV.codes.CEFR_DIMS.filter(([k]) => l.cefr && l.cefr[k]).map(([k, code]) => ({
      '@type': 'DefinedTerm', name: `${l.language || l.code} — ${DIM_NAMES[k]}: ${l.cefr[k]}`, termCode: l.cefr[k],
      inDefinedTermSet: { '@type': 'DefinedTermSet', name: 'CEFR self-assessment grid — ' + DIM_NAMES[k], identifier: code, url: CEFR_URL },
      about: lang(l),
    })));
    const person = {
      // "jr:" = JSON Resume property names, for the few things schema.org has no term for (round-trip without loss).
      // JSON Resume objects under "jr:" are JSON literals (@json), so their keys don't turn into schema.org properties.
      '@context': ['https://schema.org', { jr: 'https://jsonresume.org/schema#', 'jr:awards': { '@type': '@json' }, 'jr:interests': { '@type': '@json' }, 'jr:references': { '@type': '@json' }, 'jr:meta': { '@type': '@json' } }],
      '@type': 'Person',
      name: M.displayName(b) || undefined,
      alternateName: b.altName, givenName: b.givenName, familyName: b.familyName,
      jobTitle: b.label, description: b.summary, image: b.image,
      email: b.email ? 'mailto:' + b.email : undefined, telephone: b.phone, url: b.url,
      birthDate: b.birthDate,
      nationality: (b.nationalities || []).map((n) => ({ '@type': 'Country', name: /^[A-Za-z]{2}$/.test(n) ? U.displayName('region', n, 'en') : n, identifier: /^[A-Za-z]{2}$/.test(n) ? n.toUpperCase() : undefined })),
      address: Object.keys(loc).length ? { '@type': 'PostalAddress', streetAddress: loc.address, postalCode: loc.postalCode, addressLocality: loc.city, addressRegion: loc.region, addressCountry: loc.countryCode } : undefined,
      sameAs: (b.profiles || []).map((p) => p.url).filter(Boolean),
      worksFor: (m.work || []).map((w) => role(w, w.name)),
      memberOf: (m.volunteer || []).map((v) => ({ '@type': 'OrganizationRole', roleName: v.position, startDate: v.startDate, endDate: v.endDate, description: [v.summary, ...(v.highlights || []).map((h) => '• ' + h)].filter(Boolean).join('\n') || undefined, memberOf: org(v.organization, v.url) })),
      alumniOf: (m.education || []).map((e) => ({ '@type': 'OrganizationRole', roleName: [e.studyType, e.area].filter(Boolean).join(', ') || undefined, startDate: e.startDate, endDate: e.endDate, alumniOf: org(e.institution, e.url, 'EducationalOrganization') })),
      hasCredential: [
        ...(m.education || []).filter((e) => e.studyType || e.area).map((e) => ({ '@type': 'EducationalOccupationalCredential', credentialCategory: 'degree', name: [e.studyType, e.area].filter(Boolean).join(', '), educationalLevel: e.studyType, about: e.area, recognizedBy: org(e.institution, e.url, 'EducationalOrganization'), dateCreated: e.endDate })),
        ...(m.certificates || []).map((c) => ({ '@type': 'EducationalOccupationalCredential', credentialCategory: 'certificate', name: c.name, recognizedBy: org(c.issuer), dateCreated: c.date, url: c.url })),
      ],
      knowsAbout: (m.skills || []).map((sk) => ({ '@type': 'DefinedTerm', name: sk.name, description: sk.level, 'jr:keywords': (sk.keywords || []).length ? sk.keywords : undefined })), // schema.org has no keywords on DefinedTerm
      knowsLanguage: (m.languages || []).map((l) => ({ ...lang(l), description: l.native ? 'native' : l.fluency })),
      skills: cefrSkills.length ? cefrSkills : undefined,
      'jr:pronouns': b.pronouns,
      'jr:awards': (m.awards || []).length ? m.awards : undefined,
      'jr:interests': (m.interests || []).length ? m.interests : undefined,
      'jr:references': (m.references || []).length ? m.references : undefined,
      award: (m.awards || []).map((a) => [a.title, a.awarder, a.date].filter(Boolean).join(' — ')),
      subjectOf: [
        ...(m.publications || []).map((p) => ({ '@type': 'ScholarlyArticle', name: p.name, publisher: org(p.publisher), datePublished: p.releaseDate, url: p.url, abstract: p.summary })),
        ...(m.projects || []).map((p) => ({ '@type': 'CreativeWork', additionalType: 'Project', name: p.name, description: p.description, url: p.url, keywords: (p.keywords || []).join(', ') || undefined, temporalCoverage: p.startDate ? `${p.startDate}/${p.endDate || '..'}` : undefined })),
      ],
      seeks: undefined,
      inLanguage: s.locale,
    };
    // schema.org has no "inLanguage" on Person; keep it only on the document wrapper.
    delete person.inLanguage;
    const doc = { ...person, mainEntityOfPage: { '@type': 'ProfilePage', inLanguage: s.locale, dateModified: new Date().toISOString().slice(0, 10) }, 'jr:meta': { polyglotcv: { generator: PCV.GENERATOR } } };
    return JSON.stringify(U.clean(doc), null, 2) + '\n';
  }

  function importLD(text, json) {
    let d = json || JSON.parse(text);
    if (Array.isArray(d)) d = d.find((x) => x['@type'] === 'Person') || d[0];
    if (d['@graph']) d = d['@graph'].find((x) => x['@type'] === 'Person') || d['@graph'][0];
    const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
    const name = (o) => (typeof o === 'string' ? o : o && o.name) || '';
    const addr = d.address || {};
    const desc = (s) => { const ls = String(s || '').split('\n'); return { summary: ls.filter((l) => !l.startsWith('• ')).join('\n'), highlights: ls.filter((l) => l.startsWith('• ')).map((l) => l.slice(2)) }; };
    const m = M.empty();
    Object.assign(m.basics, {
      name: d.name || '', altName: d.alternateName || '', givenName: d.givenName || '', familyName: d.familyName || '', label: d.jobTitle || '',
      summary: d.description || '', image: typeof d.image === 'string' ? d.image : (d.image && d.image.url) || '', email: String(d.email || '').replace(/^mailto:/, ''),
      phone: d.telephone || '', url: d.url || '', birthDate: d.birthDate || '',
      nationalities: arr(d.nationality).map((n) => (n && n.identifier) || name(n)).filter(Boolean),
      location: { address: addr.streetAddress || '', postalCode: addr.postalCode || '', city: addr.addressLocality || '', region: addr.addressRegion || '', countryCode: typeof addr.addressCountry === 'string' ? addr.addressCountry : name(addr.addressCountry) },
      profiles: arr(d.sameAs).map((url) => ({ url, network: (/\/\/(?:www\.)?([^./]+)/.exec(url) || [])[1] || '' })),
    });
    m.work = arr(d.worksFor).map((r) => { const o = r.worksFor || r; const x = desc(r.description); return { name: name(o), url: o.url || '', position: r.roleName || '', startDate: r.startDate || '', endDate: r.endDate || '', location: r.location || '', occupationCode: r.hasOccupation ? r.hasOccupation['@id'] || (r.hasOccupation.occupationalCategory || {}).codeValue || '' : '', ...x }; });
    m.volunteer = arr(d.memberOf).map((r) => { const o = r.memberOf || r; return { organization: name(o), url: o.url || '', position: r.roleName || '', startDate: r.startDate || '', endDate: r.endDate || '', ...desc(r.description) }; });
    const creds = arr(d.hasCredential);
    m.education = arr(d.alumniOf).map((r) => {
      const o = r.alumniOf || r; const cred = creds.find((c) => c.credentialCategory === 'degree' && name(c.recognizedBy) === name(o));
      return { institution: name(o), url: o.url || '', studyType: cred ? cred.educationalLevel || '' : r.roleName || '', area: cred ? cred.about || '' : '', startDate: r.startDate || '', endDate: r.endDate || '' };
    });
    m.certificates = creds.filter((c) => c.credentialCategory !== 'degree').map((c) => ({ name: c.name || '', issuer: name(c.recognizedBy), date: c.dateCreated || '', url: c.url || '' }));
    m.skills = arr(d.knowsAbout).map((k) => (typeof k === 'string' ? { name: k } : { name: k.name || '', level: k.description || '', keywords: Array.isArray(k['jr:keywords']) ? k['jr:keywords'] : String(k.keywords || '').split(',').map((s) => s.trim()).filter(Boolean) }));
    m.languages = arr(d.knowsLanguage).map((l) => (typeof l === 'string' ? { language: l } : { language: l.name || '', code: l.alternateName || '', native: l.description === 'native', fluency: l.description === 'native' ? '' : l.description || '' }));
    m.awards = d['jr:awards'] ? arr(d['jr:awards']) : arr(d.award).map((a) => { const [title, awarder, date] = String(a).split(' — '); return { title, awarder: awarder || '', date: date || '' }; });
    m.interests = arr(d['jr:interests']); m.references = arr(d['jr:references']);
    if (d['jr:pronouns']) m.basics.pronouns = d['jr:pronouns'];
    arr(d.skills).forEach((t) => {
      const set = (t && t.inDefinedTermSet) || {}, dim = PCV.codes.CEFR_DIMS.find(([, code]) => code === set.identifier);
      const ab = t && t.about, l = dim && ab && m.languages.find((x) => (ab.alternateName && x.code === ab.alternateName) || x.language === ab.name);
      if (l) { l.cefr = l.cefr || {}; l.cefr[dim[0]] = t.termCode; }
    });
    arr(d.subjectOf).forEach((w) => {
      if (w.additionalType === 'Project') m.projects.push({ name: w.name || '', description: w.description || '', url: w.url || '', keywords: String(w.keywords || '').split(',').map((s) => s.trim()).filter(Boolean), startDate: String(w.temporalCoverage || '').split('/')[0] || '', endDate: (String(w.temporalCoverage || '').split('/')[1] || '').replace('..', '') });
      else m.publications.push({ name: w.name || '', publisher: name(w.publisher), releaseDate: w.datePublished || '', url: w.url || '', summary: w.abstract || '' });
    });
    if (d.mainEntityOfPage && d.mainEntityOfPage.inLanguage) m.meta.polyglotcv.locale = d.mainEntityOfPage.inLanguage;
    return M.normalize(m);
  }

  PCV.formats.jsonld = {
    id: 'jsonld', label: 'JSON-LD (schema.org)', filename: 'schema-org-person.jsonld', mime: 'application/ld+json',
    export: exportLD,
    detect: (text, json) => !!(json && (json['@context'] || json['@graph'])),
    import: importLD,
  };
})();
