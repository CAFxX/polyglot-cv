// Builds the in-browser validators used by js/validate.js:
//   js/vendor/json-schema.js         @cfworker/json-schema (MIT)                → window.PCVVendor.JsonSchema
//   js/vendor/jsonld.js              jsonld.js (BSD-3-Clause) + its deps         → window.PCVVendor.jsonld
//   js/vendor/microformats.js        microformats-parser + parse5 (MIT)          → window.PCVVendor.mf2 / parseHTML
//   js/vendor/xmllint.js             xmllint-wasm (libxml2, MIT), gzipped wasm   → window.PCVVendor.xmllint(files, args)
//   js/vendor/validation-data.js     the schemas themselves                     → window.PCVVendor.schemas
// Each bundle gets a <name>.LICENSE file listing every package inside it, with its licence text.
//
// Usage:
//   npm install --prefix /tmp/v esbuild@0.24 @cfworker/json-schema@4 jsonld@9 microformats-parser@2 xmllint-wasm@5 resume-schema@1.0.1
//   node tools/build-validators.mjs --modules /tmp/v/node_modules --hropen DIR --europass DIR --schemaorg DIR
// where
//   --hropen    HR Open Standards 4.3 JSON schemas (folders Common/ and Recruiting/, plus LICENSE.md)
//   --europass  the unofficial Europass Candidate XSD set from github.com/J0ker98/europass-cv (schema/*.xsd + LICENSE)
//   --schemaorg schema.org release files from github.com/schemaorg/schemaorg data/releases/<v>/:
//               schemaorg-current-https.jsonld, schemaorgcontext.jsonld (+ the repo's LICENSE); name the release with
//               --schemaorg-release 30.1 unless the folder path contains releases/<version>
// JSON Resume: resume-schema@1.0.1 on npm carries schema.json identical to the v1.0.0 tag of jsonresume/resume-schema.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'js/vendor');
const args = Object.fromEntries(process.argv.slice(2).join(' ').split(/\s*--/).filter(Boolean).map((s) => s.split(/\s+/)));
for (const k of ['modules', 'hropen', 'europass', 'schemaorg']) if (!args[k]) throw new Error(`missing --${k} (see the header of this file)`);
const NM = args.modules;
const require = createRequire(join(NM, 'noop.js'));
const esbuild = require('esbuild');
const pkgJson = (name) => JSON.parse(readFileSync(join(NM, name, 'package.json'), 'utf8'));
const sizes = [];
const out = (file, text) => { writeFileSync(join(vendor, file), text); sizes.push([file, Buffer.byteLength(text), gzipSync(text, { level: 9 }).length]); };

// Licence texts of packages that do not ship one in their npm tarball (copied from their repositories).
const MISSING_LICENCE = {
  '@cfworker/json-schema': 'MIT License\n\nCopyright (c) 2020 Jeremy Danyow\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n',
};
function licenceFile(pkgs) {
  return pkgs.map((name) => {
    const p = pkgJson(name), dir = join(NM, name);
    const lic = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
    const text = lic ? readFileSync(join(dir, lic), 'utf8') : MISSING_LICENCE[name];
    if (!text) throw new Error('no licence text for ' + name);
    return `${'='.repeat(78)}\n${name}@${p.version} — ${p.license}${p.repository ? ' — ' + (p.repository.url || p.repository) : ''}\n${'='.repeat(78)}\n\n${text.trim()}\n`;
  }).join('\n');
}
/** Packages whose files ended up in a bundle (from esbuild's metafile). */
function packagesIn(meta) {
  const names = new Set();
  for (const f of Object.keys(meta.inputs)) {
    const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(f.split('node_modules/').length > 1 ? 'node_modules/' + f.split('node_modules/').pop() : '');
    if (m) names.add(m[1]);
  }
  return [...names].sort();
}
async function bundle(file, global, entry, header) {
  const r = await esbuild.build({
    stdin: { contents: entry, resolveDir: NM, loader: 'js' }, bundle: true, format: 'iife', globalName: '__pcvBundle',
    platform: 'browser', target: 'es2020', minify: true, legalComments: 'none', metafile: true, write: false, nodePaths: [NM],
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  });
  const pkgs = packagesIn(r.metafile);
  const code = r.outputFiles[0].text;
  out(file, `/* ${header}\n * Bundled by tools/build-validators.mjs from: ${pkgs.map((n) => n + '@' + pkgJson(n).version).join(', ')}. Licences: ${file.replace(/\.js$/, '.LICENSE')}. */\n` +
    `${code}window.PCVVendor = window.PCVVendor || {}; Object.assign(window.PCVVendor, ${global});\n`);
  writeFileSync(join(vendor, file.replace(/\.js$/, '.LICENSE')), licenceFile(pkgs));
  return pkgs;
}

/* ---------- JavaScript libraries ---------- */
await bundle('json-schema.js', '{ JsonSchema: __pcvBundle }', `export { Validator } from '@cfworker/json-schema';`,
  'JSON Schema validator (drafts 4, 7, 2019-09, 2020-12; no eval): @cfworker/json-schema.');
await bundle('jsonld.js', '{ jsonld: __pcvBundle.default }', `import jsonld from 'jsonld'; export default jsonld;`,
  'JSON-LD processor: jsonld.js (Digital Bazaar). Used offline only: js/validate.js gives it a document loader that serves the bundled schema.org context and refuses everything else.');
await bundle('microformats.js', '{ mf2: __pcvBundle.mf2, parseHTML: __pcvBundle.parse }', `export { mf2 } from 'microformats-parser'; export { parse } from 'parse5';`,
  'Official microformats2 parser (microformats-parser, microformats.org) and the WHATWG HTML parser it uses (parse5, which also reports HTML parse errors).');

/* xmllint-wasm: keep the Emscripten module factory, drop its Web Worker shim (workers can't start from file:// or an
 * inlined page), and inline the wasm gzip-compressed (DecompressionStream inflates it on first use). */
{
  const dir = join(NM, 'xmllint-wasm'), p = pkgJson('xmllint-wasm');
  let src = readFileSync(join(dir, 'xmllint-browser.mjs'), 'utf8');
  const cut = src.indexOf(';(function initWorker()');
  if (cut < 0) throw new Error('xmllint-wasm layout changed: initWorker not found');
  src = src.slice(0, cut);
  if (/import\.meta|^\s*(export|import)\s/m.test(src)) throw new Error('xmllint-wasm factory still has module syntax');
  const wasm = gzipSync(readFileSync(join(dir, 'xmllint.wasm')), { level: 9 });
  out('xmllint.js', `/* libxml2 ${(/libxml2 version is upgraded to v(\d+\.\d+\.\d+)/.exec(readFileSync(join(dir, 'README.md'), 'utf8')) || [])[1] || ''} xmllint compiled to WebAssembly: xmllint-wasm@${p.version} (MIT). Generated by tools/build-validators.mjs.
 * window.PCVVendor.xmllint(files: {fileName, contents}[], args: string[]) → Promise<{ code, stdout, stderr }> runs
 * one xmllint command on the main thread (no Worker, so it works from file://). Licence: xmllint.LICENSE. */
(function () {
  'use strict';
  var WASM_GZ_B64 = ${JSON.stringify(wasm.toString('base64'))};
  var module = undefined, exports = undefined, define = undefined;
${src}
  var compiled = null;
  function wasmModule() {
    if (!compiled) {
      var bin = atob(WASM_GZ_B64), gz = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
      compiled = new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(function (b) { return WebAssembly.compile(b); });
    }
    return compiled;
  }
  function xmllint(files, args) {
    return wasmModule().then(function (mod) {
      return new Promise(function (resolve, reject) {
        var stdout = '', stderr = '', done = false;
        var finish = function (code) { if (!done) { done = true; resolve({ code: code, stdout: stdout, stderr: stderr }); } };
        Module({
          inputFiles: files, arguments: args,
          print: function (t) { stdout += t + '\\n'; }, printErr: function (t) { stderr += t + '\\n'; },
          onExit: finish, onAbort: function (r) { if (!done) { done = true; reject(new Error('xmllint aborted: ' + r)); } },
          instantiateWasm: function (imports, ok) { WebAssembly.instantiate(mod, imports).then(function (inst) { ok(inst, mod); }, reject); return {}; },
        }).then(function () { finish(0); }, function (e) { if (!done) { done = true; reject(e); } });
      });
    });
  }
  window.PCVVendor = window.PCVVendor || {};
  window.PCVVendor.xmllint = xmllint;
})();
`);
  writeFileSync(join(vendor, 'xmllint.LICENSE'), licenceFile(['xmllint-wasm']));
}

/* ---------- Schemas ---------- */
const data = {};
// JSON Resume v1.0.0 (draft-04).
{
  const p = pkgJson('resume-schema');
  data.jsonresume = { version: '1.0.0', source: `jsonresume/resume-schema v1.0.0 (npm resume-schema@${p.version})`, schema: JSON.parse(readFileSync(join(NM, 'resume-schema/schema.json'), 'utf8')) };
  writeFileSync(join(vendor, 'resume-schema.LICENSE'), readFileSync(join(NM, 'resume-schema/LICENSE.md'), 'utf8'));
}

// HR Open 4.3: every file reachable from CandidateType.json, with $refs made absolute (and the "common"/"Common" case
// mismatch of the official files fixed) under a non-resolvable base, and annotations stripped.
{
  const BASE = 'https://hropen.invalid/4.3/';
  const dir = args.hropen;
  const real = (rel) => { // case-insensitive path lookup (the schemas say ../../common/ but the folder is Common/)
    let cur = dir;
    for (const part of rel.split('/')) { const hit = readdirSync(cur).find((f) => f.toLowerCase() === part.toLowerCase()); if (!hit) throw new Error('missing ' + rel); cur = join(cur, hit); }
    return relative(dir, cur).split('\\').join('/');
  };
  const KEEP = new Set(['$ref', 'type', 'properties', 'patternProperties', 'additionalProperties', 'required', 'items', 'additionalItems', 'minItems', 'maxItems', 'uniqueItems',
    'enum', 'format', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minProperties', 'maxProperties',
    'allOf', 'anyOf', 'oneOf', 'not', 'dependencies', 'definitions']);
  const files = {}, queue = ['Recruiting/json/CandidateType.json'];
  const seen = new Set();
  while (queue.length) {
    const rel = real(queue.shift());
    if (seen.has(rel)) continue;
    seen.add(rel);
    const doc = JSON.parse(readFileSync(join(dir, rel), 'utf8'));
    const ref = (r) => {
      const [path, frag = ''] = r.split('#');
      if (!path) return '#' + frag;
      const target = real(posix.normalize(posix.join(posix.dirname(rel), path)));
      queue.push(target);
      return BASE + target + '#' + frag;
    };
    const schema = (s) => {
      if (typeof s !== 'object' || s === null || Array.isArray(s)) return s;
      const o = {};
      for (const [k, v] of Object.entries(s)) {
        if (!KEEP.has(k)) continue;
        if (k === '$ref') o[k] = ref(v);
        else if (k === 'properties' || k === 'patternProperties' || k === 'definitions') o[k] = Object.fromEntries(Object.entries(v).map(([n, x]) => [n, schema(x)]));
        else if (k === 'allOf' || k === 'anyOf' || k === 'oneOf') o[k] = v.map(schema);
        else if (k === 'items') o[k] = Array.isArray(v) ? v.map(schema) : schema(v);
        else if (k === 'not' || k === 'additionalProperties' || k === 'additionalItems') o[k] = schema(v);
        else if (k === 'dependencies') o[k] = Object.fromEntries(Object.entries(v).map(([n, x]) => [n, Array.isArray(x) ? x : schema(x)]));
        else o[k] = v;
      }
      return o;
    };
    files[BASE + rel] = schema(doc);
  }
  data.hropen = { version: '4.3.0', root: BASE + 'Recruiting/json/CandidateType.json', files };
  writeFileSync(join(vendor, 'hropen-schemas.LICENSE.md'), readFileSync(join(dir, 'LICENSE.md'), 'utf8'));
  console.log(`HR Open: ${Object.keys(files).length} schema files reachable from CandidateType.json`);
}

// Europass: the unofficial XSD set, verbatim.
{
  const dir = args.europass;
  const xsd = readdirSync(dir).filter((f) => f.endsWith('.xsd')).sort();
  if (!xsd.includes('europass-candidate.xsd')) throw new Error('europass-candidate.xsd not found in ' + dir);
  data.europass = { main: 'europass-candidate.xsd', source: 'github.com/J0ker98/europass-cv schema/ (unofficial; CC BY 4.0, Stefano Zeppieri)', files: Object.fromEntries(xsd.map((f) => [f, readFileSync(join(dir, f), 'utf8')])) };
  writeFileSync(join(vendor, 'europass-xsd.LICENSE'), 'Europass Candidate XSD (unofficial) — from https://github.com/J0ker98/europass-cv (schema/), by Stefano Zeppieri.\nLicensed under CC BY 4.0; included unmodified.\n\n' + readFileSync(join(dir, 'LICENSE'), 'utf8'));
}

// schema.org: compact term list (classes with their superclasses, properties with their domains, other terms), from
// which js/validate.js rebuilds the official JSON-LD context; checked here to be identical to schemaorgcontext.jsonld.
{
  const dir = args.schemaorg;
  const vocab = JSON.parse(readFileSync(join(dir, 'schemaorg-current-https.jsonld'), 'utf8'));
  const ctx = JSON.parse(readFileSync(join(dir, 'schemaorgcontext.jsonld'), 'utf8'))['@context'];
  const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const local = (id) => (/^schema:/.test(id) ? id.slice(7) : null);
  const classes = {}, properties = {}, other = [], superseded = {};
  for (const n of vocab['@graph']) {
    const id = local(n['@id']); if (!id) continue;
    const types = arr(n['@type']);
    if (n['schema:supersededBy']) superseded[id] = arr(n['schema:supersededBy']).map((x) => local(x['@id'])).filter(Boolean).join(' / ');
    if (types.includes('rdfs:Class')) classes[id] = arr(n['rdfs:subClassOf']).map((x) => local(x['@id'])).filter(Boolean);
    else if (types.includes('rdf:Property')) properties[id] = arr(n['schema:domainIncludes']).map((x) => local(x['@id'])).filter(Boolean);
    else other.push(id);
  }
  const prefixes = Object.fromEntries(Object.entries(ctx).filter(([k, v]) => typeof v === 'string'));
  const terms = new Set([...Object.keys(classes), ...Object.keys(properties), ...other]);
  // Context entries for terms outside the current vocabulary (rdf:HTML, a few retired "attic" terms).
  const extra = Object.fromEntries(Object.entries(ctx).filter(([k, v]) => typeof v === 'object' && !terms.has(k)));
  // Same construction as js/validate.js:
  const rebuilt = { ...prefixes, ...extra };
  for (const t of [...Object.keys(classes), ...Object.keys(properties), ...other]) if (!(t in rebuilt)) rebuilt[t] = { '@id': 'schema:' + t };
  const norm = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  if (norm(rebuilt) !== norm(ctx)) {
    const a = new Set(Object.keys(rebuilt)), b = new Set(Object.keys(ctx));
    throw new Error('rebuilt schema.org context differs from schemaorgcontext.jsonld: ' + JSON.stringify({ onlyRebuilt: [...a].filter((x) => !b.has(x)).slice(0, 20), onlyOfficial: [...b].filter((x) => !a.has(x)).slice(0, 20) }));
  }
  const release = args['schemaorg-release'] || (/releases\/([\d.]+)/.exec(dir) || [])[1] || '';
  data.schemaorg = { release, prefixes, extra, classes, properties, other, superseded };
  writeFileSync(join(vendor, 'schemaorg.LICENSE'), 'schema.org vocabulary and JSON-LD context — from https://github.com/schemaorg/schemaorg (data/releases/).\nThe schema.org vocabulary is published under CC BY-SA 3.0 (https://schema.org/docs/terms.html); the repository is under the Apache License 2.0, below.\n\n' + readFileSync(join(dir, 'LICENSE'), 'utf8'));
  console.log(`schema.org: ${Object.keys(classes).length} classes, ${Object.keys(properties).length} properties, ${other.length} other terms; rebuilt context = official`);
}

out('validation-data.js', `/* Schemas for js/validate.js. Generated by tools/build-validators.mjs — do not edit.
 * jsonresume: JSON Resume schema v1.0.0 (MIT; resume-schema.LICENSE).
 * hropen:     HR Open Standards 4.3 JSON schemas reachable from Recruiting/json/CandidateType.json; $refs made absolute,
 *             descriptions dropped (HR Open licence: hropen-schemas.LICENSE.md).
 * europass:   unofficial Europass Candidate XSD by J0ker98 (CC BY 4.0; europass-xsd.LICENSE). Europass publishes none.
 * schemaorg:  schema.org vocabulary terms (classes → superclasses, properties → domains) (schemaorg.LICENSE). */
window.PCVVendor = window.PCVVendor || {};
window.PCVVendor.schemas = ${JSON.stringify(data)};
`);

for (const [f, raw, gz] of sizes) console.log(`${f.padEnd(22)} ${(raw / 1024).toFixed(0).padStart(6)} KB  (${(gz / 1024).toFixed(0)} KB gzip)`);
