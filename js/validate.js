/* Validation of every generated data file, in the browser, by the format's official validator where one exists and
 * otherwise the best unofficial one. Libraries and schemas are vendored (js/vendor/, built by tools/build-validators.mjs);
 * nothing is fetched from the network.
 *
 *   PCV.validate(formatId, text) → Promise<{ ok, validator, official, errors: string[] }>
 *
 * | format     | validator                                                                                       |
 * | jsonresume | official JSON Resume schema v1.0.0 (draft-04), with @cfworker/json-schema                       |
 * | hropen     | official HR Open Standards 4.3 JSON schemas (CandidateType.json and every file it references)   |
 * | europass   | libxml2 (xmllint, WebAssembly) against the unofficial XSD by J0ker98 — Europass publishes none  |
 * | jsonld     | jsonld.js expansion in safe mode with the bundled schema.org context, then every type and       |
 * |            | property checked against the schema.org vocabulary (classes, properties, domains)               |
 * | hresume    | the official microformats2 parser (microformats-parser) must find one h-resume with the expected |
 * |            | properties; parse5 (WHATWG HTML parser) must report no parse errors                            |
 */
(function () {
  'use strict';
  const PCV = window.PCV, V = window.PCVVendor || {};
  const MAX_ERRORS = 50;
  const cache = {};
  const once = (k, f) => (k in cache ? cache[k] : (cache[k] = f()));
  /** A validator's name: English for agents and files (validator), and its catalog message for the interface (label). */
  const named = (key, params) => ({ text: PCV.ui ? PCV.ui.en(key, params) : key, label: { key, params } });
  const result = (name, official, errors) => ({ ok: errors.length === 0, validator: name.text, label: name.label, official, errors: errors.slice(0, MAX_ERRORS).concat(errors.length > MAX_ERRORS ? [`… and ${errors.length - MAX_ERRORS} more`] : []) });
  const parseJSON = (text) => { try { return { json: JSON.parse(text) }; } catch (e) { return { error: 'Not well-formed JSON: ' + e.message }; } };

  /* ---------- JSON Schema (JSON Resume, HR Open) ---------- */
  /** cfworker reports the failing leaf and every enclosing keyword ("allOf", "$ref", "properties"…); keep the leaves. */
  function schemaErrors(res) {
    const WRAP = new Set(['properties', 'items', 'allOf', '$ref', 'additionalItems', 'patternProperties', 'dependencies']);
    const errs = res.errors || [];
    const leaves = errs.filter((e) => !WRAP.has(e.keyword));
    const seen = new Set();
    return (leaves.length ? leaves : errs).map((e) => `${(e.instanceLocation || '#').replace(/^#/, '') || '/'}: ${e.error}`).filter((m) => !seen.has(m) && seen.add(m));
  }
  const jrValidator = () => once('jr', () => new V.JsonSchema.Validator(V.schemas.jsonresume.schema, '4', false));
  const hrValidator = () => once('hr', () => {
    const S = V.schemas.hropen;
    const v = new V.JsonSchema.Validator({ ...S.files[S.root], $id: S.root }, '4', false);
    for (const [id, schema] of Object.entries(S.files)) if (id !== S.root) v.addSchema(schema, id);
    return v;
  });
  function jsonSchema(validatorFn, name, text) {
    const p = parseJSON(text);
    if (p.error) return result(name, true, [p.error]);
    return result(name, true, schemaErrors(validatorFn().validate(p.json)));
  }

  /* ---------- Europass: XSD with xmllint ---------- */
  async function europass(text) {
    const NAME = named('validator.europass');
    const S = V.schemas.europass;
    const files = [{ fileName: 'cv.xml', contents: text }, ...Object.entries(S.files).map(([fileName, contents]) => ({ fileName, contents }))];
    const r = await V.xmllint(files, ['--noout', '--nonet', '--schema', S.main, 'cv.xml']);
    const errors = r.stderr.split('\n').map((l) => l.trim()).filter((l) => l && !/^cv\.xml (validates|fails to validate)$/.test(l))
      .map((l) => l.replace(/^cv\.xml:(\d+): (?:Schemas validity error : |parser error : )?/, 'line $1: '));
    if (r.code !== 0 && !errors.length) errors.push(`xmllint exited with code ${r.code}`);
    return result(NAME, false, r.code === 0 ? [] : errors);
  }

  /* ---------- schema.org JSON-LD ---------- */
  const SO = () => once('so', () => {
    const S = V.schemas.schemaorg;
    const context = { ...S.prefixes, ...S.extra };
    const terms = [...Object.keys(S.classes), ...Object.keys(S.properties), ...S.other];
    for (const t of terms) if (!(t in context)) context[t] = { '@id': 'schema:' + t };
    const ancestors = {};
    const up = (c) => {
      if (ancestors[c]) return ancestors[c];
      const set = (ancestors[c] = new Set([c]));
      for (const p of S.classes[c] || []) up(p).forEach((x) => set.add(x));
      return set;
    };
    return { S, context: { '@context': context }, up };
  });
  const SCHEMA_IRI = /^https?:\/\/schema\.org\//;
  const JR_IRI = 'https://jsonresume.org/schema#';
  async function jsonld(text) {
    const { S, context, up } = SO();
    const NAME = named('validator.jsonld', { release: S.release });
    const p = parseJSON(text);
    if (p.error) return result(NAME, false, [p.error]);
    const loader = async (url) => {
      if (/^https?:\/\/schema\.org(\/|\/docs\/jsonldcontext\.jsonld?)?$/.test(url)) return { contextUrl: null, documentUrl: url, document: context };
      throw new Error(`context ${url} is not available offline (only schema.org is bundled)`);
    };
    let expanded;
    try { expanded = await V.jsonld.expand(p.json, { documentLoader: loader, safe: true }); }
    catch (e) {
      const d = e.details || {};
      const what = d.event ? `${d.event.code || ''} ${d.event.message || ''} ${JSON.stringify(d.event.details || {}).slice(0, 200)}` : (e.message || String(e));
      return result(NAME, false, ['JSON-LD expansion failed: ' + what.trim()]);
    }
    const errors = [];
    const local = (iri) => iri.replace(SCHEMA_IRI, '');
    const isRole = (types) => types.some((t) => up(t).has('Role'));
    const visit = (node, path) => {
      if (Array.isArray(node)) { node.forEach((n, i) => visit(n, `${path}[${i}]`)); return; }
      if (!node || typeof node !== 'object' || '@value' in node) return;
      if ('@list' in node) { visit(node['@list'], path); return; }
      const types = [];
      for (const t of node['@type'] || []) {
        if (SCHEMA_IRI.test(t)) {
          const n = local(t);
          if (!S.classes[n]) errors.push(`${path}: "${n}" is not a schema.org type` + (S.properties[n] ? ' (it is a property)' : ''));
          else { types.push(n); if (S.superseded[n]) errors.push(`${path}: type "${n}" is superseded by "${S.superseded[n]}"`); }
        } else if (!t.startsWith(JR_IRI)) errors.push(`${path}: type <${t}> is not in the schema.org vocabulary`);
      }
      for (const [k, v] of Object.entries(node)) {
        if (k.startsWith('@')) continue;
        const here = `${path}/${SCHEMA_IRI.test(k) ? local(k) : k.startsWith(JR_IRI) ? 'jr:' + k.slice(JR_IRI.length) : k}`;
        // JSON Resume extension terms ("jr:") are expected; their structured values must be JSON literals (@json),
        // or their keys would silently turn into (non-existent) schema.org properties.
        if (k.startsWith(JR_IRI)) { visit(v, here); continue; }
        if (!SCHEMA_IRI.test(k)) { errors.push(`${here}: <${k}> is not a schema.org property`); continue; }
        const n = local(k), dom = S.properties[n];
        if (!dom) { errors.push(`${here}: "${n}" is not a schema.org property` + (S.classes[n] ? ' (it is a type)' : '')); continue; }
        if (S.superseded[n]) errors.push(`${here}: "${n}" is superseded by "${S.superseded[n]}"`);
        // Domain: the property must be expected on one of the node's types (or a supertype). A Role node may carry the
        // property it qualifies (schema.org's Role pattern), so it is exempt.
        if (types.length && !isRole(types) && !types.some((t) => dom.some((d) => up(t).has(d))))
          errors.push(`${here}: schema.org does not expect "${n}" on ${types.join('/')} (expected on ${dom.join(', ')})`);
        visit(v, here);
      }
    };
    visit(expanded, '');
    if (!expanded.length) errors.push('The document expands to nothing (no @context or no data).');
    return result(NAME, false, errors);
  }

  /* ---------- hResume: microformats + HTML parse errors ---------- */
  function hresume(text) {
    const NAME = named('validator.hresume');
    const errors = [];
    // HTML syntax: the HTML standard defines "parse errors"; a conforming document has none.
    const lineOf = (e) => (e.startLine ? `line ${e.startLine}:${e.startCol}: ` : '');
    V.parseHTML(text, { onParseError: (e) => errors.push(`${lineOf(e)}HTML parse error "${e.code}"`) });
    let doc;
    try { doc = V.mf2(text, { baseUrl: 'https://example.invalid/' }); } catch (e) { return result(NAME, true, [...errors, 'microformats parser failed: ' + e.message]); }
    const resumes = [];
    const find = (items) => (items || []).forEach((it) => { if ((it.type || []).includes('h-resume')) resumes.push(it); find(it.children); });
    find(doc.items);
    if (resumes.length !== 1) { errors.push(`expected exactly one h-resume, found ${resumes.length}`); return result(NAME, true, errors); }
    const P = resumes[0].properties || {};
    const has = (k) => (P[k] || []).length;
    if (!has('name')) errors.push('h-resume has no p-name');
    const contact = (P.contact || []).find((c) => c && (c.type || []).includes('h-card'));
    if (!contact) errors.push('h-resume has no p-contact h-card');
    // When the page embeds its JSON Resume, the microformats must carry the same entries as the visible sections.
    const embedded = /<script[^>]+id=["']json-resume["'][^>]*>([\s\S]*?)<\/script>/i.exec(text);
    if (embedded && PCV.model) {
      let m = null;
      try { m = PCV.model.normalize(JSON.parse(embedded[1])); } catch (e) { errors.push('embedded JSON Resume is not valid JSON: ' + e.message); }
      if (m) {
        const s = PCV.model.settings(m), shown = (k) => (s.order || []).includes(k) && !(s.hidden || []).includes(k);
        const n = (k) => (shown(k) ? (m[k] || []).length : 0);
        const expect = { experience: n('work') + n('volunteer'), education: n('education'), skill: n('skills') };
        for (const [k, want] of Object.entries(expect)) if (has(k) !== want) errors.push(`h-resume has ${has(k)} p-${k} (expected ${want})`);
        if (shown('summary') && m.basics.summary && !has('summary')) errors.push('h-resume has no p-summary');
        const name = PCV.model.displayName(m.basics);
        const cname = contact && ((contact.properties || {}).name || [])[0];
        if (contact && name && cname !== name) errors.push(`h-card name is “${cname || ''}”, expected “${name}”`);
      }
    }
    return result(NAME, true, errors);
  }

  const RUN = {
    jsonresume: (t) => jsonSchema(jrValidator, named('validator.jsonresume', { version: (V.schemas && V.schemas.jsonresume.version) || '1.0.0' }), t),
    hropen: (t) => jsonSchema(hrValidator, named('validator.hropen', { version: (V.schemas && V.schemas.hropen.version) || '4.3' }), t),
    europass, jsonld, hresume,
  };
  PCV.validate = async function validate(formatId, text) {
    const run = RUN[formatId];
    if (!run) throw new Error('No validator for format ' + formatId);
    if (!V.schemas) return { ok: false, validator: 'none', official: false, errors: ['Validators are not loaded (js/vendor/validation-data.js missing).'] };
    return run(String(text));
  };
  PCV.validate.formats = Object.keys(RUN);
})();
