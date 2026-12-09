/* JSON Resume (https://jsonresume.org/schema, v1.0.0) — the canonical, lossless format of this app. */
(function () {
  'use strict';
  const PCV = window.PCV, M = PCV.model;
  PCV.formats.jsonresume = {
    id: 'jsonresume', label: 'JSON Resume', filename: 'resume.json', mime: 'application/json',
    export: (m) => JSON.stringify(M.forExport(m), null, 2) + '\n',
    detect: (text, json) => !!(json && (json.basics || json.work || json.education) && !json['@context']),
    import: (text, json) => { const raw = json || JSON.parse(text), s = raw && raw.meta && raw.meta.polyglotcv; return M.imported(raw, s && s.locale); },
    warnings(m) {
      const w = [];
      (m.certificates || []).forEach((c, i) => {
        if (c && c.date && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) w.push({ message: `Certificate “${c.name || '?'}”: JSON Resume 1.0.0 only accepts a full date (YYYY-MM-DD) there, so “${c.date}” is written as certificates[].partialDate (read back by this app; other tools show no date).`, path: M.entryPath('certificates', c, i) + '.date' });
      });
      return w;
    },
  };
})();
